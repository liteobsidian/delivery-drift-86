import { execFileSync, spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { platform, release, arch } from "node:os";
import { resolve } from "node:path";
import { verifyReloads } from "./verify-qa02-reload.mjs";

process.env.VITE_GAME_RELEASE = "season";
process.env.VITE_SEASON_FIXTURE = "0";

const ids = ["K", "S", "Q", "P", "Y", "T"].flatMap(prefix =>
  Array.from({ length: 6 }, (_, index) => `${prefix}0${index + 1}`));
const args = process.argv.slice(2);
const out = resolve(args.find(arg => arg.startsWith("--out="))?.slice(6) ?? `/tmp/dd86-qa02-${Date.now()}`);
const stages = args.find(arg => arg.startsWith("--stages="))?.slice(9);
const selected = stages?.split(",") ?? ids;
if (selected.some(id => !ids.includes(id)) || selected.length !== new Set(selected).size) throw new Error(`Invalid mission filter ${stages}`);
const wantsReload = !stages && !args.includes("--skip-reload");
const git = (...args) => execFileSync("git", args, { encoding: "utf8" });
const sha = git("rev-parse", "HEAD").trim();

function localEvidence() {
  const paths = new Set([
    ...git("diff", "--name-only", "-z", "HEAD").split("\0"),
    ...git("ls-files", "-z", "--others", "--exclude-standard").split("\0"),
  ].filter(Boolean));
  const evidence = createHash("sha256").update(sha);
  for (const path of [...paths].sort()) {
    evidence.update(path).update("\0");
    if (existsSync(path)) evidence.update(readFileSync(path));
    evidence.update("\0");
  }
  return { dirtyWorktree: paths.size > 0, sourceDigest: evidence.digest("hex") };
}
const { dirtyWorktree, sourceDigest } = localEvidence();
mkdirSync(out, { recursive: true });
const runnerRecord = resolve(out, `vitest-${stages ?? "all"}.json`);
let runner = existsSync(runnerRecord) ? JSON.parse(readFileSync(runnerRecord, "utf8")) : undefined;

if (!args.includes("--skip-drive")) {
  const runId = randomUUID();
  const run = spawnSync(process.execPath, ["node_modules/vitest/vitest.mjs", "run", "--maxWorkers=1",
    "src/game/missions/content", "-t", "QA-02", "--reporter=dot"], {
    env: { ...process.env, QA02: "1", QA02_NEGATIVES: "1", QA02_OUT: out, QA02_SHA: sha, QA02_DIRTY: dirtyWorktree ? "1" : "0",
      QA02_RUN: runId, QA02_STAGES: stages ?? "" },
    encoding: "utf8", maxBuffer: 32 * 1024 * 1024,
  });
  writeFileSync(resolve(out, "vitest.log"), `${run.stdout ?? ""}\n${run.stderr ?? ""}`);
  runner = { exitCode: run.status, signal: run.signal, sourceCommit: sha, dirtyWorktree, sourceDigest, runId };
  writeFileSync(runnerRecord, JSON.stringify(runner));
  if (run.error) throw run.error;
}

const belongsToRun = row => row.sha === sha && row.dirtyWorktree === dirtyWorktree
  && typeof row.runId === "string" && row.runId === runner?.runId;
function track(series, columns, fixedTicks) {
  return Array.isArray(series) && series.length >= 2 && series[0][0] === 1
    && series.every((sample, index) => sample.length === columns && sample.every(Number.isFinite)
      && Number.isInteger(sample[0]) && sample[0] <= fixedTicks && (!index || sample[0] > series[index - 1][0]));
}
const expected = new Set(selected.flatMap(id => ["stock", "mid"].flatMap(variant => ["keyboard", "touch"]
  .map(device => `${id}-${variant}-${device}`))));
const drives = [];
const invalidEvidence = [];
const keys = new Set();
for (const name of readdirSync(out).filter(name => /^\w\d\d-(stock|mid)-(keyboard|touch)\.json$/.test(name))) {
  if (!selected.includes(name.slice(0, 3))) continue;
  const row = JSON.parse(readFileSync(resolve(out, name), "utf8"));
  const key = `${row.missionId}-${row.variant}-${row.device}`;
  if (!belongsToRun(row) || name !== `${key}.json` || !expected.has(key) || keys.has(key)
    || !Number.isInteger(row.routeVersion) || row.routeVersion < 1 || row.tickRate !== 60
    || !Number.isInteger(row.fixedTicks) || !track(row.commands, 7, row.fixedTicks)
    || !track(row.motion, 8, row.fixedTicks) || !Number.isFinite(row.travelled) || row.travelled <= 10
    || !(row.adapterEvents > 0) || !row.gates?.length || row.result?.missionId !== row.missionId
    || row.result?.routeVersion !== row.routeVersion || !Number.isFinite(row.result?.elapsedTicks)
    || !Number.isSafeInteger(row.receipt?.walletDelta) || (row.result.family !== "delivery" && !row.rivalPath?.length)) {
    invalidEvidence.push(name);
    continue;
  }
  keys.add(key);
  drives.push(row);
}
const failed = drives.filter(row => !row.passed);
const isolated = drives.filter(row => row.variant === "stock" && row.device === "keyboard" && row.negative);
const negativeKeys = ["wrong", "crash", "repeat"];
const negatives = isolated.flatMap(row => negativeKeys.map(kind => ({
  missionId: row.missionId, kind, passed: row.negative[kind]?.passed === true && (kind === "repeat"
    ? row.negative.repeat.sameDriving && row.negative.repeat.result?.lines.length === 0
    : Array.isArray(row.negative[kind]?.trace) && row.negative[kind].trace.length > 1),
})));
const missing = [...expected].filter(key => !keys.has(key));
const currentSource = () => runner?.sourceCommit === sha && runner?.dirtyWorktree === dirtyWorktree && runner?.sourceDigest === sourceDigest
  && git("rev-parse", "HEAD").trim() === sha && localEvidence().sourceDigest === sourceDigest;
let reloadError;
if (wantsReload && currentSource() && runner?.exitCode === 0 && !failed.length && !missing.length
  && isolated.length === ids.length && isolated.every(row => row.negative.repeat.passed)) {
  try {
    await verifyReloads(out, ids);
  } catch (error) { reloadError = error instanceof Error ? error.message : String(error); }
}

const reloads = [];
const reloadKeys = new Set();
if (wantsReload) for (const name of readdirSync(out).filter(name => /^\w\d\d-reload\.json$/.test(name))) {
  const result = JSON.parse(readFileSync(resolve(out, name), "utf8"));
  if (name !== `${result.missionId}-reload.json` || !selected.includes(result.missionId) || !belongsToRun(result)
    || reloadKeys.has(result.missionId) || typeof result.chromium !== "string") {
    invalidEvidence.push(name);
    continue;
  }
  reloadKeys.add(result.missionId);
  reloads.push(result);
}
const currentEvidence = currentSource();
const summary = {
  sourceCommit: sha, sourceDigest, dirtyWorktree, currentEvidence, artifactDirectory: out, selected, runner,
  environment: { system: `${platform()} ${release()} ${arch()}`, node: process.version,
    driving: "Node fixed-step simulation with keyboard and touch events dispatched to game Input",
    persistence: "Chromium IndexedDB and page reload" },
  successes: drives.length - failed.length, driveTarget: selected.length * 4, missing, invalidEvidence,
  failures: failed.map(row => ({ missionId: row.missionId, variant: row.variant, device: row.device,
    status: row.result?.status, reason: row.result?.reason, checkError: row.checkError })),
  wrongFinishCrashRepeat: { passed: negatives.filter(test => test.passed).length, target: selected.length * 3,
    failed: negatives.filter(test => !test.passed) },
  reload: { passed: reloads.filter(test => test.passed).length, target: wantsReload ? selected.length : 0, error: reloadError },
};
writeFileSync(resolve(out, "summary.json"), JSON.stringify(summary, null, 2));
console.log(JSON.stringify(summary, null, 2));
if (runner?.exitCode !== 0 || !currentEvidence || invalidEvidence.length || missing.length || summary.successes !== summary.driveTarget
  || summary.wrongFinishCrashRepeat.passed !== summary.wrongFinishCrashRepeat.target
  || (wantsReload && summary.reload.passed !== summary.reload.target)) process.exitCode = 1;
