import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

/** Verify the public response bodies against the manifest from the exact tested build. */
export async function verifyPublishedFiles(site, dist, revision) {
  const manifest = await readFile(join(dist, "SHA256SUMS"), "utf8");
  const files = manifest.trimEnd().split("\n").map(line => {
    const match = /^([a-f0-9]{64})  ([A-Za-z0-9._/-]+)$/.exec(line);
    if (!match || match[2].startsWith("/") || match[2].split("/").includes("..")) throw new Error("Invalid release manifest");
    return { digest: match[1], file: match[2] };
  });
  if (!["index.html", "asset-worker.js"].every(name => files.some(row => row.file === name))) throw new Error("Incomplete manifest");
  for (let start = 0; start < files.length; start += 4) {
    await Promise.all(files.slice(start, start + 4).map(async ({ digest, file }) => {
      const url = new URL(file === "index.html" ? "./" : file, site);
      url.searchParams.set("release", revision);
      const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(20000) });
      if (!response.ok) throw new Error(`${file}: HTTP ${response.status}`);
      if (createHash("sha256").update(new Uint8Array(await response.arrayBuffer())).digest("hex") !== digest) {
        throw new Error(`The public bytes for ${file} differ from the verified release`);
      }
    }));
  }
  return files.length;
}
