// Run public interaction checks against the same campaign players start.
import { execFileSync } from "node:child_process";

for (const script of ["check-profile-transactions", "check-season-gameplay", "check-garage"]) {
  execFileSync(process.execPath, [`scripts/${script}.mjs`], { stdio: "inherit" });
}
