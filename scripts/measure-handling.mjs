import assert from "node:assert/strict";
import { chromium } from "playwright";
import { createServer } from "vite";

// Replay fixed inputs against the real road geometry and car physics without NPC traffic.
const server = await createServer({ server: { host: "127.0.0.1", port: 0, hmr: false } });
let browser;
try {
  await server.listen();
  browser = await chromium.launch();
  const page = await browser.newPage();
  await page.route("**/handling-probe", (route) => route.fulfill({
    contentType: "text/html",
    body: "<!doctype html><title>Handling measurements</title>",
  }));
  const { port } = server.httpServer.address();
  await page.goto(`http://127.0.0.1:${port}/handling-probe`);

  const results = await page.evaluate(async () => {
    const [{ Car }, { CARS, DT, tunedSpec }, { World }, { driftTip, isControlledDrift }] = await Promise.all([
      import("/src/game/car.ts"), import("/src/game/config.ts"),
      import("/src/game/world.ts"), import("/src/game/drift-pay.ts"),
    ]);
    const round = (value, digits = 2) => Number(value.toFixed(digits));
    const routes = [
      { map: "tokyo", roadId: "drift-ring", steer: 0.38 },
      { map: "yokohama", roadId: "port-roundabout", steer: 0.55 },
    ];
    const tokyo = routes[0];
    routes.push({ ...tokyo, wet: true }, { ...tokyo, carId: "vaz2107turbo" }, { ...tokyo, carId: "vaz2107turbo", tires: 3 });

    return routes.map(({ map, roadId, steer, carId = "ae86", tires = 0, wet = false }) => {
      const world = new World(map);
      if (wet) world.puddleAt = (x, z) => ({ x, z, r: 1 });
      const stock = CARS.find(({ id }) => id === carId);
      const car = new Car(tunedSpec(stock, { engine: 0, suspension: 0, turbo: 0, tires }));
      try {
        const road = world.layout.roads.find(({ id }) => id === roadId);
        const [start, next] = road.points;
        const heading = Math.atan2(next.x - start.x, next.z - start.z);
        const entrySpeed = 12;
        const steerStart = 12;
        const handbrakeRelease = 57;
        const lastTick = 117;

        const run = () => {
          car.resetPose(start.x, start.z, heading);
          car.vel.copy(car.forwardVec).multiplyScalar(entrySpeed);
          let peakSlip = 0;
          let recovery = null;
          let controlledTicks = 0;
          let impactTicks = 0;
          let offRoadTicks = 0;
          let puddleTicks = 0;
          let cobbleTicks = 0;
          for (let tick = 0; tick < lastTick; tick++) {
            const handbrake = tick >= steerStart && tick < handbrakeRelease;
            const steering = tick < steerStart ? 0 : handbrake ? steer : tick < handbrakeRelease + 10 ? -0.17 : 0;
            const state = car.step(DT, { steer: steering, throttle: 0.45, brake: 0, reverse: 0, handbrake, nitro: false }, world);
            const slip = Math.atan2(state.drift, Math.abs(state.speed)) * 180 / Math.PI;
            peakSlip = Math.max(peakSlip, slip);
            if (tick >= handbrakeRelease && recovery === null && slip <= 5) recovery = (tick - handbrakeRelease + 1) * DT;
            if (isControlledDrift(handbrake, steering, state.drift, state.speed, !state.airborne && !state.rolled && !car.isFlipping && state.impact <= 0)) controlledTicks++;
            if (state.impact > 0) impactTicks++;
            if (state.offRoad) offRoadTicks++;
            if (state.inPuddle) puddleTicks++;
            if (state.onCobble) cobbleTicks++;
          }
          return {
            peakSlipDeg: round(peakSlip),
            recoverySeconds: recovery === null ? null : round(recovery, 3),
            tipEstimate: driftTip(controlledTicks * DT),
            controlledTicks, impactTicks, offRoadTicks, puddleTicks, cobbleTicks,
            exitSpeed: round(car.speed),
            exitPosition: { x: round(car.pos.x), z: round(car.pos.z) },
          };
        };
        return {
          map, roadId, start, entrySpeed, steer, carId, tires, wet,
          runs: Array.from({ length: 5 }, run),
        };
      } finally {
        car.dispose();
        world.dispose();
      }
    });
  });

  for (const { runs, ...route } of results) {
    for (const run of runs.slice(1)) assert.deepEqual(run, runs[0], `${route.roadId} replay must be repeatable`);
    console.log(JSON.stringify({ ...route, identicalRuns: runs.length, ...runs[0] }));
  }
} finally {
  await browser?.close();
  await server.close();
}
