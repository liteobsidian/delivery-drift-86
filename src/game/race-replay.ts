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
  readonly airV: number;
  readonly replayAirborne: boolean;
  readReplayPose(): ReplayPose;
  applyReplayPose(pose: ReplayPose): void;
}

type Shot = "follow" | "jump" | "drift";
type Frame = ReplayPose & { time: number; slip: number; shot: Shot };
interface Clip { from: number; to: number; shot: Shot; side: number; rate: number }
interface ReplayTerrain {
  coastAt(position: Vector3, velocity: Vector3): boolean;
  cameraAt(x: number, z: number): boolean;
}

const HISTORY_SECONDS = 150;
const SAMPLE_SECONDS = 1 / 20;
const COAST_SECONDS = 1.1;
const CUT_SECONDS = 0.18;

function mix(from: number, to: number, fraction: number): number {
  return from + (to - from) * fraction;
}

function mixAngle(from: number, to: number, fraction: number): number {
  const turn = to - from;
  return from + Math.atan2(Math.sin(turn), Math.cos(turn)) * fraction;
}

function smoothstep(t: number): number {
  return t * t * (3 - 2 * t);
}

function poseAt(frames: readonly Frame[], time: number): Frame {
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
    time, shot: f < 0.5 ? a.shot : b.shot, slip: mix(a.slip, b.slip, f),
    x: mix(a.x, b.x, f), y: mix(a.y, b.y, f), z: mix(a.z, b.z, f),
    heading: mixAngle(a.heading, b.heading, f), pitch: mixAngle(a.pitch, b.pitch, f),
    roll: mixAngle(a.roll, b.roll, f), suspension: mix(a.suspension, b.suspension, f),
    wheelSpin: mix(a.wheelSpin, b.wheelSpin, f), wheelSteer: mix(a.wheelSteer, b.wheelSteer, f),
  };
}

function highlightClips(frames: readonly Frame[]): Clip[] {
  const first = frames[0];
  const last = frames[frames.length - 1];
  if (last.time - first.time < 0.35 ||
      !frames.some(frame => Math.hypot(frame.x - first.x, frame.z - first.z) > 1.5)) return [];

  const best = new Map<Shot, { clip: Clip; score: number; actionStart: number; actionEnd: number }>();
  for (let start = 0; start < frames.length;) {
    const shot = frames[start].shot;
    let end = start + 1;
    let peak = frames[start];
    const strength = (frame: Frame) => shot === "jump" ? frame.y : Math.abs(frame.slip);
    while (end < frames.length && frames[end].shot === shot) {
      if (strength(frames[end]) > strength(peak)) peak = frames[end];
      end++;
    }
    const actionStart = frames[start].time;
    const actionEnd = frames[end - 1].time;
    const length = actionEnd - actionStart;
    if (shot !== "follow" && length + 1e-6 >= (shot === "jump" ? 0.15 : 0.3)) {
      const score = length + strength(peak) * (shot === "jump" ? 0.2 : 1);
      const from = Math.max(first.time, actionStart - 0.65, peak.time - 2.4);
      const to = Math.min(last.time, actionEnd + 0.65, peak.time + 2.1);
      if (score > (best.get(shot)?.score ?? 0)) {
        best.set(shot, { score, actionStart, actionEnd, clip: {
          from, to, shot, side: shot === "drift" ? -Math.sign(peak.slip) : 1,
          rate: shot === "jump" ? 0.78 : 0.92,
        } });
      }
    }
    start = end;
  }

  const highlights = [...best.values()].sort((a, b) => a.actionStart - b.actionStart);
  const clips = highlights.map(item => item.clip);
  if (clips.length === 2 && clips[0].to > clips[1].from) {
    const betweenActions = (highlights[0].actionEnd + highlights[1].actionStart) / 2;
    const seam = Math.max(clips[1].from, Math.min(clips[0].to, betweenActions));
    clips[0].to = clips[1].from = seam;
  }
  const from = Math.max(first.time, last.time - (clips.length ? 3.2 : 6), clips.at(-1)?.to ?? first.time);
  if (last.time - from > 0.35) clips.push({ from, to: last.time, shot: "follow", side: -1, rate: 1 });
  return clips;
}

function coastFrames(pose: Frame, car: ReplayVehicle, probe: ReplayTerrain["coastAt"]): Frame[] {
  const frames: Frame[] = [{ ...pose, time: 0 }];
  const position = new Vector3(pose.x, pose.y, pose.z);
  const motion = new Vector3(car.vel.x, 0, car.vel.z);
  let wheelSpin = pose.wheelSpin;
  let blocked = false;
  const direction = Math.sign(motion.x * Math.sin(pose.heading) + motion.z * Math.cos(pose.heading));
  for (let frame = 1; frame <= Math.round(COAST_SECONDS / SAMPLE_SECONDS); frame++) {
    const time = frame * SAMPLE_SECONDS;
    motion.multiplyScalar(Math.exp(-3.2 * SAMPLE_SECONDS));
    const previousX = position.x;
    const previousZ = position.z;
    position.addScaledVector(motion, SAMPLE_SECONDS);
    if (car.replayAirborne) position.y = Math.max(0, pose.y + car.airV * time - 15 * time * time);
    if (!blocked && !probe(position, motion)) {
      if (!car.replayAirborne) break;
      // Let the car descend even if it cannot keep coasting horizontally.
      position.x = previousX;
      position.z = previousZ;
      motion.set(0, 0, 0);
      blocked = true;
    }
    wheelSpin += Math.hypot(position.x - previousX, position.z - previousZ) * 1.6 * direction;
    frames.push({ ...pose, time, x: position.x, y: position.y, z: position.z, wheelSpin,
      suspension: pose.suspension * Math.exp(-4 * time),
      roll: pose.roll * Math.exp(-4 * time), wheelSteer: pose.wheelSteer * Math.exp(-6 * time) });
  }
  return frames;
}

function cutFade(elapsed: number, duration: number, fadesIn: boolean, fadesOut: boolean): number {
  const start = fadesIn ? 1 - elapsed / CUT_SECONDS : 0;
  const end = fadesOut ? 1 - (duration - elapsed) / CUT_SECONDS : 0;
  return Math.max(0, start, end) * 0.82;
}

/** Records poses and directs a short visual replay without advancing the simulation. */
export class RaceReplay {
  private frames: Frame[] = [];
  private playback?: {
    car: ReplayVehicle; finish: Frame; coast: Frame[]; clips: Clip[];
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
    // A recovery or teleport starts a new continuous recording.
    if (last && Math.hypot(pose.x - last.x, pose.z - last.z) > 1.5 + 90 * Math.max(0, time - last.time)) {
      this.frames = [];
    } else if (last && last.time === time) {
      this.frames.pop();
    }
    const forward = car.vel.x * Math.sin(pose.heading) + car.vel.z * Math.cos(pose.heading);
    const lateral = car.vel.x * Math.cos(pose.heading) - car.vel.z * Math.sin(pose.heading);
    const slip = forward > 4 && Math.hypot(forward, lateral) > 8 ? Math.atan2(lateral, forward) : 0;
    const shot = car.replayAirborne ? "jump" : Math.abs(slip) >= 0.23 ? "drift" : "follow";
    this.frames.push({ ...pose, time, slip, shot });
    while (this.frames.length > 1 && this.frames[1].time < time - HISTORY_SECONDS) this.frames.shift();
  }

  begin(car: ReplayVehicle, time: number, coast: boolean, terrain: ReplayTerrain): void {
    this.capture(car, time, true);
    const finish = this.frames.at(-1)!;
    this.playback = {
      car, finish, time: 0, cameraShot: -1, terrain,
      coast: coast && car.vel.lengthSq() > 2 ? coastFrames(finish, car, terrain.coastAt) : [{ ...finish, time: 0 }],
      clips: highlightClips(this.frames),
    };
  }

  stop(): void {
    const playing = this.playback;
    if (!playing) return;
    playing.car.applyReplayPose(playing.finish);
    this.playback = undefined;
  }

  /** Render the current shot and return how much to dim the canvas at a cut. */
  render(dt: number, camera: PerspectiveCamera): number | undefined {
    const playback = this.playback;
    if (!playback) return undefined;
    playback.time += dt;
    let clipTime = playback.time - COAST_SECONDS;
    let index = -1;
    let clip: Clip | undefined;
    for (let i = 0; clipTime >= 0 && i < playback.clips.length; i++) {
      clip = playback.clips[i];
      index = i;
      const duration = (clip.to - clip.from) / clip.rate;
      if (clipTime <= duration || i === playback.clips.length - 1) break;
      clipTime -= duration;
    }
    const length = clip ? (clip.to - clip.from) / clip.rate : COAST_SECONDS;
    const time = Math.min(length, clip ? clipTime : playback.time);
    const pose = clip ? poseAt(this.frames, clip.from + time * clip.rate) : poseAt(playback.coast, time);
    playback.car.applyReplayPose(pose);

    const eased = smoothstep(time / length);
    const side = clip?.side ?? -1;
    const shot = clip?.shot;
    let angle = clip ? mix(0.18, 0.82, eased) : mix(0, 0.23, eased);
    let distance = clip ? mix(10.3, 6.7, eased) : 9.5;
    let height = 3.6;
    let fov = mix(62, 54, eased);
    if (shot === "jump") {
      angle = mix(1.02, 1.85, eased);
      distance = mix(7.5, 6.3, eased);
      height = mix(1.55, 4.65, eased) - pose.y * 0.28;
      fov = 58;
    } else if (shot === "drift") {
      angle = mix(0.92, 1.45, eased);
      distance = mix(7.9, 6.4, eased);
      height = mix(3.2, 2.7, eased);
    }
    const direction = pose.heading + (shot === "drift" ? pose.slip * 0.55 : 0);
    let yaw = direction + angle * side;
    this.placeCamera(pose, yaw, distance, height);
    if (!playback.terrain.cameraAt(this.cameraTarget.x, this.cameraTarget.z)) {
      yaw = direction - angle * side;
      this.placeCamera(pose, yaw, distance, height);
      if (!playback.terrain.cameraAt(this.cameraTarget.x, this.cameraTarget.z)) {
        yaw = direction;
        this.placeCamera(pose, yaw, 4.4, 6);
      }
    }
    const cut = index !== playback.cameraShot;
    playback.cameraShot = index;
    camera.position.lerp(this.cameraTarget, cut ? 1 : 1 - Math.exp(-dt * 6));
    // Keep the car on the left side, clear of the results panel.
    this.focus.set(pose.x - Math.cos(yaw) * 1.65, pose.y + 0.75, pose.z + Math.sin(yaw) * 1.65);
    camera.lookAt(this.focus);
    camera.fov = mix(camera.fov, fov, cut ? 1 : 1 - Math.exp(-dt * 5));
    camera.updateProjectionMatrix();
    return cutFade(time, length, !!clip, index < playback.clips.length - 1);
  }

  private placeCamera(pose: ReplayPose, yaw: number, distance: number, height: number): void {
    this.cameraTarget.set(pose.x - Math.sin(yaw) * distance, pose.y + height, pose.z - Math.cos(yaw) * distance);
  }
}
