import { expect, it } from "vitest";
import { CARS, SEASON_STARTER_CAR, tunedSpec } from "../config";
import { CAR_CATALOG } from "./catalog";
import { GARAGE_ROLES, runGarageTrial } from "./trials";

const stock = { engine: 0, tires: 0, turbo: 0, suspension: 0 };
it("covers every catalog model with a distinct physical measurement and a descriptive role", () => {
  const values = new Set<string>();
  for (const { id } of CAR_CATALOG) {
    const car = id === "vaz2107turbo" ? SEASON_STARTER_CAR : CARS.find(spec => spec.glb === id)!;
    const runs = ["slalom", "brake", "cargo"] as const;
    expect(GARAGE_ROLES[id].length).toBeGreaterThan(15);
    values.add(JSON.stringify(runs.map(trial => runGarageTrial(car, trial))));
  }
  expect(values.size).toBe(13);
});

it("uses the same physical exercises to expose engine, tyre, suspension and mount changes", () => {
  const model = SEASON_STARTER_CAR;
  const slalom = runGarageTrial(model, "slalom");
  const brake = runGarageTrial(model, "brake");
  const cargo = runGarageTrial(model, "cargo");
  expect(brake.value).toBeGreaterThan(0);
  expect(runGarageTrial(tunedSpec(model, { ...stock, engine: 1 }), "slalom").secondary).toBeGreaterThan(slalom.secondary);
  expect(runGarageTrial(tunedSpec(model, { ...stock, tires: 1 }), "slalom").value).not.toBe(slalom.value);
  expect(runGarageTrial(tunedSpec(model, { ...stock, suspension: 1 }), "cargo").value).toBeGreaterThan(cargo.value);
  expect(runGarageTrial(tunedSpec(model, stock, 1), "cargo").value).toBeGreaterThan(cargo.value);
});
