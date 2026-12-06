import { PerspectiveCamera, Vector3 } from "three";

export interface ReplayPose {
  x: number;
  y: number;
  z: number;
  heading: number;
  pitch: number;
  roll: number;
  suspension: number;
  wheelSpin: number;
  wheelSteer: number;
}

export interface ReplayVehicle {
  readonly vel: Vector3;
  readonly airY: number;
  readReplayPose(): ReplayPose;
  applyReplayPose(pose: ReplayPose): void;
}

type Frame = ReplayPose & { time: number };
interface ReplayTerrain {
  coastAt(position: Vector3, velocity: Vector3): boolean;
  cameraAt(x: number, z: number): boolean;
}

const HISTORY_SECONDS = 6;
const SAMPLE_SECONDS = 1 / 20;
const COAST_SECONDS = 1.1;

function mix(from: number, to: number, fraction: number): number {
  return from + (to - from) * fraction;
}

function mixAngle(from: number, to: number, fraction: number): number {
  const turn = to - from;
  return from + Math.atan2(Math.sin(turn), Math.cos(turn)) * fraction;
}

function poseAt(frames: readonly Frame[], time: number): ReplayPose {
  const first = frames[0];
  const last = frames[frames.length - 1];
  if (time <= first.time) return first;
  if (time >= last.time) return last;

  let low = 0;
  let high = frames.length - 1;
  while (low + 1 < high) {
    const mid = (low + high) >>> 1;
    if (frames[mid].time <= time) low = mid;
    else high = mid;
  }
  const a = frames[low];
  const b = frames[high];
  const f = (time - a.time) / (b.time - a.time);
  return {
    x: mix(a.x, b.x, f), y: mix(a.y, b.y, f), z: mix(a.z, b.z, f),
    heading: mixAngle(a.heading, b.heading, f), pitch: mixAngle(a.pitch, b.pitch, f),
    roll: mixAngle(a.roll, b.roll, f), suspension: mix(a.suspension, b.suspension, f),
    wheelSpin: mix(a.wheelSpin, b.wheelSpin, f), wheelSteer: mix(a.wheelSteer, b.wheelSteer, f),
  };
}

function coastFrames(pose: ReplayPose, velocity: Vector3, probe: ReplayTerrain["coastAt"]): Frame[] {
  const frames: Frame[] = [{ ...pose, time: 0 }];
  const position = new Vector3(pose.x, pose.y, pose.z);
  const motion = new Vector3(velocity.x, 0, velocity.z);
  let wheelSpin = pose.wheelSpin;
  const direction = Math.sign(motion.x * Math.sin(pose.heading) + motion.z * Math.cos(pose.heading));
  for (let frame = 1; frame <= Math.round(COAST_SECONDS / SAMPLE_SECONDS); frame++) {
    motion.multiplyScalar(Math.exp(-3.2 * SAMPLE_SECONDS));
    const previousX = position.x;
    const previousZ = position.z;
    position.addScaledVector(motion, SAMPLE_SECONDS);
    if (!probe(position, motion)) break;
    wheelSpin += Math.hypot(position.x - previousX, position.z - previousZ) * 1.6 * direction;
    const time = frame * SAMPLE_SECONDS;
    frames.push({ ...pose, time, x: position.x, z: position.z, wheelSpin,
      suspension: pose.suspension * Math.exp(-4 * time),
      roll: pose.roll * Math.exp(-4 * time), wheelSteer: pose.wheelSteer * Math.exp(-6 * time) });
  }
  return frames;
}

/** A short visual recording. Playback never advances the race simulation. */
export class RaceReplay {
  private frames: Frame[] = [];
  private playback?: {
    car: ReplayVehicle; finish: ReplayPose; coast: Frame[]; hasClip: boolean;
    time: number; cameraShot: number; terrain: ReplayTerrain;
  };
  private readonly cameraTarget = new Vector3();
  private readonly focus = new Vector3();

  reset(): void {
    this.stop();
    this.frames = [];
  }

  capture(car: ReplayVehicle, time: number, force = false): void {
    const last = this.frames.at(-1);
    if (!force && last && time - last.time < SAMPLE_SECONDS - 1e-6) return;
    const pose = car.readReplayPose();
    // Discard the prior segment when a recovery or teleport jumps the car.
    if (last && Math.hypot(pose.x - last.x, pose.z - last.z) > 1.5 + 90 * Math.max(0, time - last.time)) {
      this.frames = [];
    } else if (last && last.time === time) {
      this.frames.pop();
    }
    this.frames.push({ ...pose, time });
    while (this.frames.length > 1 && this.frames[1].time < time - HISTORY_SECONDS) this.frames.shift();
  }

  begin(car: ReplayVehicle, time: number, coast: boolean, terrain: ReplayTerrain): void {
    this.capture(car, time, true);
    const first = this.frames[0];
    const finish = this.frames.at(-1)!;
    this.playback = {
      car, finish, time: 0, cameraShot: 0, terrain,
      coast: coast && car.airY < 0.15 && car.vel.lengthSq() > 2
        ? coastFrames(finish, car.vel, terrain.coastAt) : [{ ...finish, time: 0 }],
      hasClip: finish.time - first.time > 0.35
        && this.frames.some(frame => Math.hypot(frame.x - first.x, frame.z - first.z) > 1.5),
    };
  }

  stop(): void {
    const playing = this.playback;
    if (!playing) return;
    playing.car.applyReplayPose(playing.finish);
    this.playback = undefined;
  }

  render(dt: number, camera: PerspectiveCamera): boolean {
    const playback = this.playback;
    if (!playback) return false;
    playback.time += dt;
    const first = this.frames[0];
    const start = Math.max(first.time, this.frames.at(-1)!.time - HISTORY_SECONDS);
    const clipLength = this.frames.at(-1)!.time - start;
    const clipTime = playback.time - COAST_SECONDS;
    const reviewing = playback.hasClip && clipTime >= 0;
    const shot = reviewing ? (clipTime >= clipLength * 0.52 ? 2 : 1) : 0;
    const pose = reviewing ? poseAt(this.frames, start + clipTime) : poseAt(playback.coast, playback.time);
    playback.car.applyReplayPose(pose);

    const angle = shot === 1 ? -0.58 : shot === 2 ? 1.97 : mix(0, -0.24, Math.min(1, playback.time / COAST_SECONDS));
    const distance = shot === 1 ? 8.6 : shot === 2 ? 7.5 : 9.5;
    const height = shot === 2 ? 4.7 : 3.6;
    let yaw = pose.heading + angle;
    this.placeCamera(pose, yaw, distance, height);
    if (!playback.terrain.cameraAt(this.cameraTarget.x, this.cameraTarget.z)) {
      yaw = pose.heading - angle;
      this.placeCamera(pose, yaw, distance, height);
      if (!playback.terrain.cameraAt(this.cameraTarget.x, this.cameraTarget.z)) {
        yaw = pose.heading;
        this.placeCamera(pose, yaw, 4.4, 6);
      }
    }
    const cut = shot !== playback.cameraShot;
    playback.cameraShot = shot;
    camera.position.lerp(this.cameraTarget, cut ? 1 : 1 - Math.exp(-dt * 6));
    // Keep the car on the left side, clear of the results panel.
    this.focus.set(pose.x - Math.cos(yaw) * 1.65, pose.y + 0.75, pose.z + Math.sin(yaw) * 1.65);
    camera.lookAt(this.focus);
    camera.fov = mix(camera.fov, 58, 1 - Math.exp(-dt * 5));
    camera.updateProjectionMatrix();
    return true;
  }

  private placeCamera(pose: ReplayPose, yaw: number, distance: number, height: number): void {
    this.cameraTarget.set(pose.x - Math.sin(yaw) * distance, pose.y + height, pose.z - Math.cos(yaw) * distance);
  }
}
