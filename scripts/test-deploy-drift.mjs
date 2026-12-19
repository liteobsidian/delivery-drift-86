// Run with node --test scripts/test-deploy-drift.mjs. No credentials or external network needed.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { gzipSync } from "node:zlib";

const script = join(import.meta.dirname, "deploy-drift.sh");
const entry = { "index.html": "new page", "asset-worker.js": "new worker" };
const car = "assets/car-A_Bc-d01.glb";
const route = "assets/route-12345678.js";
const build = { ...entry, [car]: "mesh", [route]: "code" };

function manifest(files) {
  return Object.entries(files).map(([name, data]) =>
    `${createHash("sha256").update(data).digest("hex")}  ${name}\n`).join("");
}

function writeFiles(dir, files) {
  mkdirSync(join(dir, "assets"), { recursive: true });
  for (const [name, data] of Object.entries(files)) writeFileSync(join(dir, name), data);
}

// Keep real curl's parallel scheduling, decompression, output files and exit codes.
const curl = `#!/usr/bin/env bash
set -eu
args=()
site=https://drift-game.liteobsidian.ru
for arg; do
  args+=("\${arg/#$site/$ORIGIN}")
done
exec /usr/bin/curl -q --proto =http --noproxy '*' "\${args[@]}"
`;

const sftp = `#!/usr/bin/env bash
set -eu
[[ "$*" == *-oStrictHostKeyChecking=yes* && "$*" == *-oIdentitiesOnly=yes* ]]
[[ "$*" == *-oHostKeyAlgorithms=ssh-ed25519* && "$*" == *-oGlobalKnownHostsFile=/dev/null* ]]
while [[ "$1" != -b ]]; do shift; done
while read -r op src dst; do
  [[ "$dst" != /* && "$dst" != *..* ]]
  case "$op" in
    cd) [[ "$src" == /public ]] ;;
    -mkdir) [[ "$src" == assets ]]; mkdir -p "$LIVE/assets" ;;
    put) [[ "$dst" == *.upload ]]; cp -- "$src" "$LIVE/$dst" ;;
    rename)
      [[ "$src" == *.upload && "$src" != /* && "$src" != *..* ]]
      [[ "$dst" != "\${FAIL_RENAME:-}" ]] || exit 1
      mv -- "$LIVE/$src" "$LIVE/$dst"
      echo "rename $dst" >> "$EVENTS" ;;
    *) exit 1 ;;
  esac
done < <(tr -d '"' < "$2")
`;

async function fixture(t, files = build) {
  const tmp = mkdtempSync(join(import.meta.dirname, ".deploy-test-"));
  const dist = join(tmp, "dist");
  const live = join(tmp, "public");
  const events = join(tmp, "events");
  t.after(() => rmSync(tmp, { recursive: true, force: true }));
  writeFiles(dist, { ...files, SHA256SUMS: manifest(files) });
  writeFiles(live, { "index.html": "old page" });
  writeFileSync(events, "");
  for (const [name, shim] of Object.entries({ curl, sftp })) {
    writeFileSync(join(tmp, name), shim, { mode: 0o700 });
  }
  const override = {};
  const sockets = new Set();
  let active = 0, peak = 0;
  const server = createServer((req, res) => {
    const name = new URL(req.url, "http://localhost").pathname.slice(1) || "index.html";
    writeFileSync(events, `GET ${name}\n`, { flag: "a" });
    sockets.add(req.socket);
    peak = Math.max(peak, ++active);
    const file = join(live, name);
    const status = override[name]?.status ?? (existsSync(file) ? 200 : 404);
    const body = override[name]?.body ?? (status === 200 ? readFileSync(file) : "missing");
    if (override[name]?.once) delete override[name];
    setTimeout(() => {
      active--;
      res.writeHead(status, { "Content-Encoding": "gzip" }).end(gzipSync(body));
    }, 5);
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  return {
    dist, live, override, sockets, peak: () => peak,
    events: () => readFileSync(events, "utf8").trim().split("\n").filter(Boolean),
    deploy: (env = {}, dir = dist) => promisify(execFile)("bash", [script, dir, "unused-key"], {
      cwd: tmp, timeout: 15_000,
      env: {
        PATH: `${tmp}:${process.env.PATH}`, TMPDIR: tmp, LIVE: live, EVENTS: events,
        ORIGIN: `http://127.0.0.1:${server.address().port}`, ...env,
      },
    }),
  };
}

test("reuse only verified live bytes, repair missing and corrupt files, then switch HTML last", async t => {
  const extra = "assets/music-87654321.mp3";
  const fresh = "assets/map-00000000.css";
  const retired = "assets/old-00000000.css";
  const files = { ...build, [extra]: "sound", [fresh]: "style", "ASSET-CREDITS.txt": "credits" };
  const f = await fixture(t, files);
  const old = { ...build, "index.html": "old page", [extra]: "sound", [retired]: "keep" };
  writeFiles(f.live, { ...old, SHA256SUMS: manifest(old), [car]: "bad!" });
  rmSync(join(f.live, extra));
  await f.deploy();
  const events = f.events();
  const writes = events.filter(e => e.startsWith("rename ")).map(e => e.slice(7));
  assert.deepEqual(writes.slice(0, 3).sort(), [car, extra, fresh].sort());
  assert.deepEqual(writes.slice(3), ["asset-worker.js", "ASSET-CREDITS.txt", "SHA256SUMS", "index.html"]);
  for (const name of [car, extra, fresh, route]) {
    const reads = events.filter(e => e === `GET ${name}`);
    assert.equal(reads.length, [car, extra].includes(name) ? 2 : 1);
    assert.ok(events.lastIndexOf(`GET ${name}`) < events.indexOf("rename asset-worker.js"));
  }
  assert.equal(events.at(-1), "GET index.html");
  for (const [name, data] of Object.entries({ ...files, SHA256SUMS: manifest(files), [retired]: "keep" })) {
    assert.equal(readFileSync(join(f.live, name), "utf8"), data);
  }
});

test("an unchanged release uses bounded concurrent HTTPS requests and no asset uploads", async t => {
  const files = { ...build };
  for (let i = 0; i < 24; i++) files[`assets/model-${String(i).padStart(8, "0")}.glb`] = "mesh";
  const f = await fixture(t, files);
  writeFiles(f.live, { ...files, SHA256SUMS: manifest(files) });
  await f.deploy();
  assert.ok(!f.events().some(e => e.startsWith("rename assets/")));
  assert.ok(f.peak() > 1 && f.peak() < 24);
  assert.ok(f.sockets.size < 24);
});

test("legacy marker and missing live manifest allow a complete verified upload", async t => {
  const f = await fixture(t, { ...build, "asset-worker.js": "delivery-drift-staging" });
  await f.deploy();
  for (const name of Object.keys(build)) {
    assert.ok(f.events().includes(`rename ${name}`));
    assert.ok(f.events().includes(`GET ${name}`));
  }
});

test("a legacy build without local sums does not trust an earlier release's manifest", async t => {
  const f = await fixture(t);
  rmSync(join(f.dist, "SHA256SUMS"));
  writeFiles(f.live, { ...build, SHA256SUMS: manifest(build) });
  await f.deploy();
  for (const name of [car, route]) {
    assert.ok(f.events().includes(`rename ${name}`));
    assert.ok(f.events().includes(`GET ${name}`));
  }
});

test("only exact local digest and path pairs can become reuse candidates", async t => {
  const f = await fixture(t);
  const remote = { ...build, [car]: "wrong", "assets/other-12345678.glb": "mesh", "../escape": "code" };
  writeFiles(f.live, { ...build, SHA256SUMS: manifest(remote) });
  await f.deploy();
  const events = f.events();
  assert.ok(events.indexOf(`rename ${car}`) >= 0);
  assert.ok(events.indexOf(`rename ${car}`) < events.indexOf(`GET ${car}`));
  assert.ok(!events.some(line => /other|escape/.test(line)));
});

test("a relative build path always publishes the directory checked by the production boundary", async t => {
  const f = await fixture(t);
  writeFiles(join(f.live, "dist"), { ...build, "index.html": "unverified" });
  await f.deploy({ CDPATH: f.live }, "dist");
  assert.equal(readFileSync(join(f.live, "index.html"), "utf8"), entry["index.html"]);
});

test("reject malformed, incomplete or stale local release manifests before transfers", async t => {
  const f = await fixture(t);
  for (const sums of ["", manifest(entry), manifest(build) + manifest(entry),
    manifest({ ...build, [car]: "wrong" }), manifest({ ...build, "../escape": "x" })]) {
    writeFileSync(join(f.dist, "SHA256SUMS"), sums);
    await assert.rejects(f.deploy());
    assert.deepEqual(f.events(), []);
  }
});

test("reject staging code and unsafe asset names before transfers", async t => {
  const f = await fixture(t);
  writeFiles(f.dist, { "asset-worker.js": "staging-profile-tools" });
  await assert.rejects(f.deploy(), /Production boundary detected/);
  writeFiles(f.dist, { ...build, "assets/no-fingerprint.js": "x" });
  await assert.rejects(f.deploy(), /fingerprinted/);
  assert.deepEqual(f.events(), []);
});

test("legacy entry files must be regular files before any upload", async t => {
  const f = await fixture(t);
  rmSync(join(f.dist, "SHA256SUMS"));
  rmSync(join(f.dist, "index.html"));
  mkdirSync(join(f.dist, "index.html"));
  await assert.rejects(f.deploy());
  assert.deepEqual(f.events(), []);
});

test("a failed SFTP rename or failed repair leaves the old worker and HTML in place", async t => {
  const f = await fixture(t);
  writeFiles(f.live, { SHA256SUMS: manifest(build), "asset-worker.js": "old worker" });
  await assert.rejects(f.deploy({ FAIL_RENAME: car }));
  f.override[car] = { body: "bad!" };
  await assert.rejects(f.deploy());
  assert.equal(readFileSync(join(f.live, "asset-worker.js"), "utf8"), "old worker");
  assert.equal(readFileSync(join(f.live, "index.html"), "utf8"), "old page");
});

test("a non-200 response with matching bytes cannot pass the publication gate", async t => {
  const f = await fixture(t);
  f.override["asset-worker.js"] = { status: 302, body: entry["asset-worker.js"] };
  await assert.rejects(f.deploy());
  assert.equal(readFileSync(join(f.live, "index.html"), "utf8"), "old page");
});

test("a transient HTTPS error is retried without reuploading a valid asset", async t => {
  const f = await fixture(t);
  writeFiles(f.live, { ...build, SHA256SUMS: manifest(build) });
  f.override[car] = { status: 503, once: true };
  await f.deploy();
  assert.equal(f.events().filter(e => e === `GET ${car}`).length, 2);
  assert.equal(f.events().filter(e => e === `GET ${route}`).length, 1);
  assert.ok(!f.events().includes(`rename ${car}`));
});

test("a persistent 503 blocks promotion even if the body matches", async t => {
  const f = await fixture(t);
  writeFiles(f.live, { ...build, "index.html": "old page", SHA256SUMS: manifest(build) });
  f.override[car] = { status: 503, body: build[car] };
  await assert.rejects(f.deploy(), /HTTP 503/);
  assert.equal(f.events().filter(e => e === `GET ${car}`).length, 4);
  assert.ok(!f.events().some(e => e.startsWith("rename ")));
});

test("a stale public entry page fails the final HTTPS check", async t => {
  const f = await fixture(t);
  f.override["index.html"] = { body: "old page" };
  await assert.rejects(f.deploy());
  assert.equal(f.events().at(-1), "GET index.html");
});
