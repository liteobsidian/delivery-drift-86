import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { setTimeout as pause } from "node:timers/promises";

const root = new URL("../", import.meta.url);
const commit = process.argv[2] ?? execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
if (!/^[a-f0-9]{40}$/.test(commit)) throw new Error("Provide a full commit SHA.");
const expected = await readFile(new URL("dist/index.html", root));
const github = new URL("https://api.github.com/repos/liteobsidian/delivery-drift-86/actions/runs");
github.search = new URLSearchParams({ event: "push", head_sha: commit, per_page: "5" });
const site = new URL("https://drift-game.liteobsidian.ru/");
site.searchParams.set("release", commit.slice(0, 7));
const deadline = Date.now() + 33 * 60_000;
let status = "";
let verifiedRun;

while (!verifiedRun && Date.now() < deadline) {
  const response = await fetch(github, { signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new Error(`GitHub Actions returned HTTP ${response.status}.`);
  const { workflow_runs: runs } = await response.json();
  const run = runs.find(run => run.head_sha === commit && run.path === ".github/workflows/ci.yml");
  if (run?.status === "completed" && run.conclusion !== "success") {
    throw new Error(`Release failed: ${run.conclusion}. ${run.html_url}`);
  }
  if (run?.conclusion === "success") verifiedRun = run;
  const next = run?.status ?? "waiting for push workflow";
  if (next !== status) console.log(next, run?.html_url ?? "");
  status = next;
  if (!verifiedRun) await pause(40_000);
}
if (!verifiedRun) throw new Error("The release workflow did not finish in time.");

for (let retry = 0; retry < 5; retry++) {
  const response = await fetch(site, { signal: AbortSignal.timeout(15_000) });
  if (response.ok && expected.equals(Buffer.from(await response.arrayBuffer()))) {
    console.log(`Verified ${commit.slice(0, 7)} on ${site.origin}. ${verifiedRun.html_url}`);
    process.exit(0);
  }
  if (retry < 4) await pause(10_000);
}
throw new Error("The public index differs from the local release build.");
