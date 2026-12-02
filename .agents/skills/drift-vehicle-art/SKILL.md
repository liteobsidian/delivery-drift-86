---
name: drift-vehicle-art
description: Model and verify Delivery Drift 86 vehicles from photos or measured references. Prepare vehicle GLBs, paint masks, UV liveries, interchangeable wheels and exterior parts for garage and race visuals.
---

# Delivery Drift 86 vehicle art

Read `docs/vehicle-assets.md` before changing a mesh or approving a livery. Identify the vehicle ID and the exact source GLB first. Keep original GLBs for regeneration and register only the approved outputs in the game.

For a new body or a complaint about proportions, start with [photo-based body modeling](references/photo-body.md). Confirm the untextured silhouette and sections before building lights, trim or a game rig.

## Choose the supported path

- For a body already registered in `src/game/vehicle-customization.ts`, reuse its material and UV contract. Artwork may go straight to an existing approved atlas. A new pattern does not need a new model.
- For a baked generated model, inspect front, rear, both sides, top and three-quarter views. Verify which texels and polygons are body paint. Build an explicit paint mask, give the next editable source shared panel UVs, and identify independent wheel, glass, lamp, trim and attachment surfaces. For a legacy atlas bridge, bake graphics into its existing UV0 and pad the UV edges. Calibrate per model.
- For a modeled body such as the LADA, work on the separate paint material. Preserve its other materials, UVs and joints. Paint outside of the intended panels belongs in its own material.
- For new wheels, verify the factory wheel polygons have been removed from the body, that all four pivots sit on the axles, and that tires, rims and proper fixed brake details are separate. Verify steer about Y and spin about X in the game frame. Named meshes must match the runtime lookup. The old automatic splitter can take chassis polygons along with the wheels.

## Batch wraps on the Skyline

1. Produce one JSON array matching `scripts/vehicles/skyline-liveries.json`. Use stable IDs, original words or short race numbers, and contrasting palettes. Keep existing product IDs stable. Choose distinct layout treatments when designs must be more than recolors.
2. Run `python3 scripts/vehicles/bake-skyline-wraps.py --styles <json> --out <directory>` from the project. This reads the audited Skyline model, maps its UVs once and bakes the whole batch. Render contact sheets for the sample selection before registering files. Typical first acceptance compares both sides, hood, roof and rear against stock.
3. Register approved assets in `src/game/vehicle-customization.ts`. Garage and race must share the same saved look and material logic. Optional images must load on use. A paint selection can change visuals while the existing stats and upgrade data stay independent.

For new artwork across the fleet, make left/right/top panels and one JSON list using the batch manifest example in `docs/vehicle-assets.md`. Generate transparent tracing guides for each masked body with `python3 scripts/vehicles/bake-street-wraps.py --guides supra r34 --out <guides-directory>`. Run `python3 scripts/vehicles/bake-street-wraps.py --manifest <batch.json> --out <review-directory>` to reuse each model's calibrated projection and paint mask. For LADA, pass its finished opaque `bodypaint` atlas. Review the projected assets before registering them.

## Before publishing

After changing a hub, rim, fender or wheelhouse, run the Blender clearance check on the exact exported rigs. Replace the sample path with each changed `chassis`/`hub_center_*` rig. The same check supports the LADA 2107 factory wheel hierarchy. `--roll` sweeps the game's full front steering range at five wheel phases for every rim option. Require zero chassis or liner overlaps, then compare the openings and body paint in actual garage renders. For other hierarchies, use the model's assembly names when building an equivalent clearance probe.

```bash
blender -b -t 3 --factory-startup --python-exit-code 1 \
  --python scripts/vehicles/check-wheel-clearance.py -- \
  src/assets/vehicles2/supra-rig.glb --roll
```

Check factory blue or white, one alternate body color, one full wrap and both rim choices where supported. Inspect windows, badges, headlamps, cabin, fender edges, UV seams and lettering from both sides. Check the lowest landscape layout, a normal desktop and actual garage-to-race transition. Refresh the browser to test saved choices; switch cars to detect shared material contamination. Run the asset check, TypeScript, unit tests and Chromium verification. Report which cars were individually verified and scope of any unconverted assets.
