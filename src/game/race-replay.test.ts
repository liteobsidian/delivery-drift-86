import { PerspectiveCamera, Vector3 } from "three";
import { expect, it } from "vitest";
import { RaceReplay, SeasonReplay, type ReplayPose, type ReplayVehicle } from "./race-replay";

function carForReplay() {
  const racePose: ReplayPose = {
    x: 0, y: 0, z: 0, heading: Math.PI / 2, pitch: 0, roll: 0,
    suspension: 0, bodyOffset: 0, shadowY: 0, wheelSpin: 0, wheelSteer: 0,
  };
  let shown = racePose;
  const state = { airborne: false };
  const car: ReplayVehicle = {
    vel: new Vector3(12, 0, 0), airV: 0,
    get replayAirborne() { return state.airborne; },
    readReplayPose: () => ({ ...racePose }),
    applyReplayPose: pose => { shown = pose; },
  };
  return { car, racePose, state, get shown() { return shown; } };
}

it("coasts, pushes the camera in during a straight run, and restores the finish pose", () => {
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
  const initialFov = camera.fov;

  replay.render(3.2, camera);
  expect(vehicle.shown.x).toBeCloseTo(75.6);
  expect(camera.fov).toBeLessThan(initialFov);

  replay.stop();
  expect(vehicle.shown.x).toBe(108);
  expect(replay.render(0.1, camera)).toBeUndefined();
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
  expect(replay.render(0.1, camera)).toBeUndefined();
});

it("finds a jump and a drift earlier in the race and directs different moving shots", () => {
  const replay = new RaceReplay();
  const vehicle = carForReplay();
  const camera = new PerspectiveCamera();
  for (let frame = 0; frame <= 400; frame++) {
    const time = frame / 20;
    vehicle.racePose.x = time * 12;
    vehicle.state.airborne = time >= 3 && time <= 4;
    vehicle.racePose.y = vehicle.state.airborne ? Math.sin(Math.PI * (time - 3)) * 3 : 0;
    vehicle.car.vel.z = time >= 9 && time <= 10.4 ? -7 : 0;
    replay.capture(vehicle.car, time);
  }
  replay.begin(vehicle.car, 20, true, { coastAt: () => true, cameraAt: () => true });
  const firstFade = replay.render(1.13, camera)!;
  const low = camera.position.y;
  expect(firstFade).toBeGreaterThan(0.4);
  expect(vehicle.shown.x).toBeLessThan(36);

  replay.render(1.8, camera);
  expect(vehicle.shown.x).toBeGreaterThan(40);
  expect(vehicle.shown.y).toBeGreaterThan(1);
  expect(camera.position.y).toBeGreaterThan(low + 1);

  replay.render(2.4, camera);
  expect(vehicle.shown.x).toBeGreaterThan(108);
  expect(vehicle.shown.x).toBeLessThan(126);
  expect(Math.abs(vehicle.shown.z - camera.position.z)).toBeGreaterThan(5);
  expect(vehicle.racePose.x).toBe(240);
});

it("keeps the end of a drift in its tracking shot when takeoff follows immediately", () => {
  const replay = new RaceReplay();
  const vehicle = carForReplay();
  const camera = new PerspectiveCamera();
  for (let frame = 0; frame <= 25; frame++) {
    const time = frame / 20;
    vehicle.racePose.x = time * 12;
    vehicle.state.airborne = frame >= 21;
    vehicle.racePose.y = vehicle.state.airborne ? time - 1 : 0;
    vehicle.car.vel.z = frame >= 11 && frame <= 20 ? -7 : 0;
    replay.capture(vehicle.car, time);
  }
  replay.begin(vehicle.car, 1.25, true, { coastAt: () => true, cameraAt: () => true });
  replay.render(1.1 + 0.96 / 0.92, camera);
  expect(vehicle.shown.x).toBeCloseTo(0.96 * 12);
  expect(camera.position.y).toBeGreaterThan(2.6);
});

it("plays the recorded season timeline from start to finish with both cars and supports seeking and reopening", () => {
  const replay = new SeasonReplay();
  const player = carForReplay();
  const rival = carForReplay();
  const camera = new PerspectiveCamera();
  for (let frame = 0; frame <= 60; frame++) {
    const time = frame / 20;
    player.racePose.x = time * 12;
    player.racePose.y = time >= 1 ? 4 : 0;
    rival.racePose.x = time * 11 + 4;
    rival.racePose.y = time >= 1 ? 3 : 0;
    rival.racePose.z = 3;
    replay.capture(time, player.car, rival.car);
  }
  expect(replay.begin(() => true)).toBe(true);
  replay.render(0, camera);
  expect(player.shown.x).toBe(0);
  expect(rival.shown.x).toBe(4);

  replay.seek(1.025);
  replay.render(0, camera);
  expect(player.shown.x).toBeCloseTo(12.3);
  expect(player.shown.y).toBe(4);
  expect(rival.shown.y).toBe(3);
  expect(rival.shown.x).toBeCloseTo(15.275);
  expect(camera.position.y).toBeGreaterThan(player.shown.y);

  replay.render(15, camera);
  expect(replay.time).toBe(3);
  expect(player.shown.x).toBe(36);
  expect(rival.shown.x).toBe(37);
  replay.seek(0);
  replay.render(0, camera);
  replay.stop();
  expect(player.shown.x).toBe(36);
  expect(rival.shown.x).toBe(37);
  expect(replay.begin(() => true)).toBe(true);
  replay.render(0, camera);
  expect(player.shown.x).toBe(0);
});

it("cuts across a real round reset without drawing intermediate movement", () => {
  const replay = new SeasonReplay();
  const player = carForReplay();
  const camera = new PerspectiveCamera();
  replay.capture(0, player.car);
  player.racePose.x = 6;
  replay.capture(0.5, player.car);
  player.racePose.x = 0;
  replay.capture(0.55, player.car, undefined, { cut: true });
  player.racePose.x = 24;
  replay.capture(2.55, player.car);
  replay.begin(() => true);
  replay.seek(0.54);
  replay.render(0, camera);
  expect(player.shown.x).toBe(6);
  replay.seek(0.55);
  replay.render(0, camera);
  expect(player.shown.x).toBe(0);
});

it("loops the live result through recorded highlights, then opens the full tape from zero", () => {
  const replay = new SeasonReplay();
  const vehicle = carForReplay();
  const camera = new PerspectiveCamera();
  let restored = false;
  let trafficX = 0;
  replay.reset({
    readReplayFrame: () => Float32Array.of(vehicle.racePose.x),
    applyReplayFrame: (a, b, t) => { trafficX = a[0] + (b[0] - a[0]) * t; },
    restoreReplayFrame: () => { restored = true; },
  });
  for (let frame = 0; frame <= 500; frame++) {
    vehicle.state.airborne = frame >= 70 && frame < 88;
    vehicle.racePose.x = Math.min(140, Math.max(0, frame - 40) * .5);
    replay.capture(frame / 20, vehicle.car);
  }
  expect(replay.beginPreview(() => true)).toBe(true);
  let wraps = 0;
  for (let i = 0; i < 320; i++) {
    const time = replay.time;
    const fade = replay.renderPreview(.1, camera);
    expect(fade).toBeGreaterThanOrEqual(0);
    expect(fade).toBeLessThanOrEqual(1);
    expect(trafficX).toBeCloseTo(vehicle.shown.x);
    if (replay.time < time) wraps++;
    expect(replay.time).toBeLessThan(17);
  }
  expect(wraps).toBeGreaterThan(1);
  replay.stop();
  expect(replay.previewing).toBe(false);
  expect(restored).toBe(true);
  expect(vehicle.shown.x).toBe(140);
  replay.begin(() => true);
  replay.render(0, camera);
  expect(vehicle.shown.x).toBe(0);
  expect(replay.duration).toBe(25);
});

it("leaves a stationary finish still, with manual playback available", () => {
  const replay = new SeasonReplay();
  const vehicle = carForReplay();
  replay.capture(0, vehicle.car);
  replay.capture(15, vehicle.car);
  expect(replay.beginPreview(() => true)).toBe(false);
  expect(replay.available).toBe(true);
});

it("opens both the result and full replay in front and holds a selected angle while paused or seeking", () => {
  const replay = new SeasonReplay();
  const vehicle = carForReplay();
  const camera = new PerspectiveCamera();
  for (let frame = 0; frame <= 240; frame++) {
    vehicle.racePose.x = frame * 2.5;
    replay.capture(frame / 20, vehicle.car);
  }
  expect(replay.beginPreview(() => true)).toBe(true);
  replay.renderPreview(0.3, camera);
  expect(camera.position.x).toBeGreaterThan(vehicle.shown.x + 3);
  replay.stop();
  replay.begin(() => true);
  replay.render(0, camera);
  expect(camera.position.x).toBeGreaterThan(5);
  replay.seek(7);
  replay.render(0, camera);
  expect(camera.position.x).toBeLessThan(vehicle.shown.x);
  replay.setView("front");
  replay.render(0, camera);
  expect(replay.time).toBe(7);
  for (let i = 0; i < 30; i++) {
    replay.render(0.05, camera);
    expect(camera.position.x - vehicle.shown.x).toBeGreaterThan(5);
  }
  replay.seek(9);
  replay.render(0, camera);
  expect(camera.position.x - vehicle.shown.x).toBeGreaterThan(5);
  replay.setView("rear");
  replay.render(0, camera);
  expect(replay.time).toBe(9);
  expect(camera.position.x).toBeLessThan(vehicle.shown.x - 4);
  replay.stop();
  expect(vehicle.shown.x).toBe(600);
});

it("keeps the player in front view through a tandem cut and mirrors a blocked camera angle", () => {
  const replay = new SeasonReplay();
  const player = carForReplay(), rival = carForReplay();
  const camera = new PerspectiveCamera();
  rival.racePose.x = -20;
  replay.capture(0, player.car, rival.car);
  player.racePose.heading = Math.PI;
  player.racePose.z = 100;
  replay.capture(1, player.car, rival.car, { cut: true });
  replay.begin(position => position.z >= 0);
  replay.render(0, camera);
  expect(camera.position.x).toBeGreaterThan(4);
  expect(camera.position.z).toBeGreaterThan(3);
  replay.seek(1);
  replay.render(0, camera);
  expect(camera.position.z).toBeLessThan(95);
  expect(camera.position.z).toBeGreaterThan(92);
});
