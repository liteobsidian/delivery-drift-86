import { PerspectiveCamera, Vector3 } from "three";
import { expect, it } from "vitest";
import { RaceReplay, type ReplayPose, type ReplayVehicle } from "./race-replay";

function carForReplay() {
  const racePose: ReplayPose = {
    x: 0, y: 0, z: 0, heading: Math.PI / 2, pitch: 0, roll: 0,
    suspension: 0, wheelSpin: 0, wheelSteer: 0,
  };
  let shown = racePose;
  const car: ReplayVehicle = {
    vel: new Vector3(12, 0, 0), airY: 0,
    readReplayPose: () => ({ ...racePose }),
    applyReplayPose: pose => { shown = pose; },
  };
  return { car, racePose, get shown() { return shown; } };
}

it("coasts, replays the last six seconds from two angles, and restores the finish pose", () => {
  const replay = new RaceReplay();
  const vehicle = carForReplay();
  const camera = new PerspectiveCamera();
  for (let frame = 0; frame <= 180; frame++) {
    vehicle.racePose.x = frame * 0.6;
    replay.capture(vehicle.car, frame / 20);
  }
  replay.begin(vehicle.car, 9, true, { coastAt: () => true, cameraAt: () => true });
  replay.render(0.5, camera);
  expect(vehicle.shown.x).toBeGreaterThan(108);
  expect(vehicle.racePose.x).toBe(108);

  replay.render(0.7, camera);
  expect(vehicle.shown.x).toBeCloseTo(37.2);
  expect(camera.position.x).toBeLessThan(vehicle.shown.x);

  replay.render(3.2, camera);
  expect(vehicle.shown.x).toBeCloseTo(75.6);
  expect(camera.position.x).toBeGreaterThan(vehicle.shown.x);

  replay.stop();
  expect(vehicle.shown.x).toBe(108);
  expect(replay.render(0.1, camera)).toBe(false);
});

it("drops a teleported route segment and stops coasting before an obstruction", () => {
  const replay = new RaceReplay();
  const { car, racePose } = carForReplay();
  const camera = new PerspectiveCamera();
  const visible = new Vector3();
  car.applyReplayPose = pose => { visible.set(pose.x, pose.y, pose.z); };
  replay.capture(car, 0);
  racePose.x = 40;
  replay.begin(car, 0.05, true, { coastAt: position => position.x < 41, cameraAt: () => true });
  replay.render(0.9, camera);
  expect(visible.x).toBeGreaterThan(40);
  expect(visible.x).toBeLessThan(41);
  replay.render(1.5, camera);
  expect(visible.x).toBeLessThan(41);
  replay.reset();
  expect(visible.x).toBe(40);
  expect(replay.render(0.1, camera)).toBe(false);
});
