import { readFile } from "node:fs/promises";
import { setTimeout as pause } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { resolve, join } from "node:path";
import { verifyPublishedFiles } from "./verify-published-files.mjs";

const root = new URL("../", import.meta.url);
const commit = process.argv[2] ?? "";
if (!/^[a-f0-9]{40}$/.test(commit)) throw new Error("Provide a full commit SHA.");
const dist = resolve(fileURLToPath(root), process.argv[3] ?? "dist");
const expected = await readFile(join(dist, "index.html"));
const runId = process.argv[4];
if (runId && !/^\d+$/.test(runId)) throw new Error("Provide a numeric workflow run ID.");
const github = new URL("https://api.github.com/repos/liteobsidian/delivery-drift-86/actions/workflows/ci.yml/runs");
if (runId) github.pathname = github.pathname.replace(/workflows\/ci\.yml\/runs$/, "runs/" + runId);
else github.search = new URLSearchParams({ per_page: "20" });
const site = new URL("https://drift-game.liteobsidian.ru/");
site.searchParams.set("release", commit.slice(0, 7));
const deadline = Date.now() + 75 * 60_000;
let status = "";
let verifiedRun;

while (!verifiedRun && Date.now() < deadline) {
  github.searchParams.set("_refresh", String(Date.now()));
  const response = await fetch(github, { cache: "no-store", signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new Error(`GitHub Actions returned HTTP ${response.status}.`);
  const result = await response.json();
  const run = runId ? result : result.workflow_runs.find(run => run.event === "push" && run.head_sha === commit);
  if (runId && (run.event !== "workflow_dispatch" || run.head_branch !== "main" || run.path !== ".github/workflows/ci.yml")) throw new Error("Expected a manually published main CI run.");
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
    const count = await verifyPublishedFiles(site, dist, commit);
    console.log(`Verified ${count} files of ${commit.slice(0, 7)} on ${site.origin}. ${verifiedRun.html_url}`);
    process.exit(0);
  }
  if (retry < 4) await pause(10_000);
}
throw new Error("The public index differs from the local release build.");
