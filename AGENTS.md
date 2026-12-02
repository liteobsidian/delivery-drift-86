# Delivery Drift 86

- Use RTK for routine shell commands with noisy output. For navigation, use `codegraph node <symbol>` to find a definition and its callers. Use `codegraph sync` after larger edits and `rg` for literals and assets.
- Keep repeatable work in scripts. Rebuild the garage cards with `rtk node scripts/vehicles/render-options.mjs <car-id>`. Check the compact garage with `rtk node scripts/check-garage.mjs`, or pass the deployed URL to check production.
- Spend local review time on the changed game interaction and its design. Run targeted checks for regressions and use the existing CI suite for the release. Publish each major finished update to GitHub and confirm its deploy with `rtk node scripts/check-deploy.mjs <release-sha>` after building the release locally.
- Use [the roadmap](docs/superpowers/plans/2026-11-29-handling-and-levels-roadmap.md) for priorities and racing references. Compare Asphalt Legends, Need for Speed No Limits and CarX Drift Racing 2 for garage, progression and driving feedback. Follow [the vehicle asset guide](docs/vehicle-assets.md) for original geometry, paint, wraps and wheel fit.
