import { interpolateBumpers, type BumperPose } from "./vehicle/bumpers";
import { PerspectiveCamera, Vector3 } from "three";

export interface ReplayPose {
  x: number;
  y: number;
  z: number;
  heading: number;
  pitch: number;
  roll: number;
  suspension: number;
  bodyOffset: number;
  shadowY: number;
  bumpers?: BumperPose;
  impactCount?: number;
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

function frameBefore(frames: readonly { time: number }[], time: number): number {
  let low = 0;
  let high = frames.length;
  while (low + 1 < high) {
    const mid = (low + high) >>> 1;
    if (frames[mid].time <= time) low = mid;
    else high = mid;
  }
  return low;
}

function interpolatePose(a: ReplayPose, b: ReplayPose, f: number): ReplayPose {
  return {
    x: mix(a.x, b.x, f), y: mix(a.y, b.y, f), z: mix(a.z, b.z, f),
    heading: mixAngle(a.heading, b.heading, f), pitch: mixAngle(a.pitch, b.pitch, f),
    roll: mixAngle(a.roll, b.roll, f), suspension: mix(a.suspension, b.suspension, f),
    impactCount: f < 1 ? a.impactCount : b.impactCount,
    ...(a.bumpers && { bumpers: interpolateBumpers(a.bumpers, b.bumpers, f) }),
    bodyOffset: mix(a.bodyOffset, b.bodyOffset, f), shadowY: mix(a.shadowY, b.shadowY, f),
    wheelSpin: mix(a.wheelSpin, b.wheelSpin, f), wheelSteer: mix(a.wheelSteer, b.wheelSteer, f),
  };
}

function poseAt(frames: readonly Frame[], time: number): Frame {
  const index = frameBefore(frames, time);
  const a = frames[index];
  const b = frames[index + 1];
  if (!b || time <= a.time) return a;
  const f = (time - a.time) / (b.time - a.time);
  return { ...interpolatePose(a, b, f), time, shot: f < 0.5 ? a.shot : b.shot, slip: mix(a.slip, b.slip, f) };
}

function vehicleAction(car: ReplayVehicle, heading: number): { shot: Shot; slip: number } {
  const forward = car.vel.x * Math.sin(heading) + car.vel.z * Math.cos(heading);
  const lateral = car.vel.x * Math.cos(heading) - car.vel.z * Math.sin(heading);
  const slip = forward > 4 && Math.hypot(forward, lateral) > 8 ? Math.atan2(lateral, forward) : 0;
  return { slip, shot: car.replayAirborne ? "jump" : Math.abs(slip) >= 0.23 ? "drift" : "follow" };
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
    this.frames.push({ ...pose, time, ...vehicleAction(car, pose.heading) });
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

interface ReplayTraffic {
  readReplayFrame(): Float32Array;
  applyReplayFrame(frame: Float32Array, next: Float32Array, fraction: number): void;
  restoreReplayFrame(): void;
}

interface SeasonFrame {
  time: number;
  player: ReplayPose;
  rival?: ReplayPose;
  traffic?: Float32Array;
  shot: Shot;
  slip: number;
  segment: number;
}

// Pick real action and the approach to the finish, excluding countdowns, long
// stationary tails and teleports between tandem rounds. Keep the full tape intact.
function resultClips(frames: readonly SeasonFrame[]): Clip[] {
  const clips: Clip[] = [];
  for (let first = 0; first < frames.length;) {
    let end = first + 1;
    while (end < frames.length && frames[end].segment === frames[first].segment) end++;
    const segment = frames.slice(first, end);
    const origin = segment[0].player;
    const finish = segment[segment.length - 1].player;
    const start = segment.findIndex(({ player }) => Math.hypot(player.x - origin.x, player.z - origin.z) > .3);
    if (start >= 0) {
      let last = segment.length - 1;
      while (last > start && Math.hypot(segment[last].player.x - finish.x, segment[last].player.z - finish.z) < .3) last--;
      const poses = segment.slice(Math.max(0, start - 4), last + 11)
        .map(({ player, time, slip, shot }) => ({ ...player, time, slip, shot }));
      clips.push(...highlightClips(poses).filter(clip => clip.to - clip.from >= .65));
    }
    first = end;
  }
  return clips.slice(-5);
}

export type ReplayView = "auto" | "front" | "rear";
type CameraProbe = (position: Vector3, front: boolean) => boolean;
const FRONT_SECONDS = 4.8;
const SHOT_CYCLE = 12;

export class SeasonReplay {
  private montage?: { clips: Clip[]; index: number; elapsed: number; front: boolean };
  private view: ReplayView = "auto";
  private facingFront = false;
  private cameraYaw = 0;
  private cameraHeight = 0;

  private frames: SeasonFrame[] = [];
  private player?: ReplayVehicle;
  private rival?: ReplayVehicle;
  private traffic?: ReplayTraffic;
  private cameraAt?: CameraProbe;
  private cameraSegment = -1;
  private readonly cameraTarget = new Vector3();
  private readonly focus = new Vector3();
  time = 0;

  get duration(): number { return this.frames.at(-1)?.time ?? 0; }
  get available(): boolean { return this.frames.length > 1 && this.duration > 0; }

  setView(view: ReplayView): void {
    if (view === this.view) return;
    this.view = view;
    this.cameraSegment = -1;
  }

  reset(traffic?: ReplayTraffic): void {
    this.stop();
    this.traffic = traffic;
    this.frames = [];
    this.player = undefined;
    this.rival = undefined;
    this.time = 0;
  }

  capture(time: number, car: ReplayVehicle, rival?: ReplayVehicle, options?: { cut?: boolean; force?: boolean }): void {
    const last = this.frames.at(-1);
    if (!options?.cut && !options?.force && last && time - last.time < SAMPLE_SECONDS - 1e-6) return;
    this.player = car;
    this.rival = rival;
    const player = car.readReplayPose();
    const rivalPose = rival?.readReplayPose();
    const cut = options?.cut || (last && Math.hypot(player.x - last.player.x, player.y - last.player.y, player.z - last.player.z)
      > 1.5 + 90 * Math.max(0, time - last.time));
    if (last?.time === time) this.frames.pop();
    this.frames.push({
      time, player, rival: rivalPose, traffic: this.traffic?.readReplayFrame(),
      ...vehicleAction(car, player.heading),
      segment: (last?.segment ?? 0) + (cut ? 1 : 0),
    });
  }

  begin(cameraAt: CameraProbe): boolean {
    if (!this.available) return false;
    this.montage = undefined;
    this.cameraAt = cameraAt;
    this.view = "auto";
    this.seek(0);
    return true;
  }

  beginPreview(cameraAt: CameraProbe): boolean {
    const clips = resultClips(this.frames);
    if (!clips.length || !this.begin(cameraAt)) return false;
    this.montage = { clips, index: 0, elapsed: 0, front: true };
    this.seek(clips[0].from);
    return true;
  }

  get previewing(): boolean { return !!this.montage; }

  renderPreview(dt: number, camera: PerspectiveCamera): number {
    const reel = this.montage;
    if (!reel) return 0;
    let clip = reel.clips[reel.index];
    const rate = clip.rate * .82;
    if (this.time + dt * rate >= clip.to) {
      reel.index = (reel.index + 1) % reel.clips.length;
      clip = reel.clips[reel.index];
      reel.elapsed = 0;
      reel.front = !reel.front;
      this.seek(clip.from);
    }
    const step = dt * clip.rate * .82;
    reel.elapsed += step;
    this.render(step, camera);
    return cutFade(reel.elapsed, clip.to - clip.from, true, true);
  }

  seek(time: number): void {
    this.time = Math.min(this.duration, Math.max(0, time));
    this.cameraSegment = -1;
  }

  stop(): void {
    if (!this.cameraAt) return;
    this.montage = undefined;
    const finish = this.frames.at(-1)!;
    this.player?.applyReplayPose(finish.player);
    if (finish.rival) this.rival?.applyReplayPose(finish.rival);
    this.traffic?.restoreReplayFrame();
    this.cameraAt = undefined;
  }

  render(dt: number, camera: PerspectiveCamera): void {
    if (!this.cameraAt) return;
    this.time = Math.min(this.duration, this.time + dt);
    const index = frameBefore(this.frames, this.time);
    const a = this.frames[index];
    const b = this.frames[index + 1];
    const continuous = b?.segment === a.segment;
    const blend = continuous ? (this.time - a.time) / (b.time - a.time) : 0;
    const player = continuous ? interpolatePose(a.player, b.player, blend) : a.player;
    const rival = continuous && a.rival && b.rival ? interpolatePose(a.rival, b.rival, blend) : a.rival;
    this.player?.applyReplayPose(player);
    if (rival) this.rival?.applyReplayPose(rival);
    if (a.traffic) this.traffic?.applyReplayFrame(a.traffic, b?.traffic ?? a.traffic, blend);

    const reel = this.montage;
    const clip = reel?.clips[reel.index];
    const front = reel?.front ?? (this.view === "front" || (this.view === "auto" && this.time % SHOT_CYCLE < FRONT_SECONDS));
    // Cut on a change of side. Interpolating through the car would put the lens inside the cockpit.
    const cut = a.segment !== this.cameraSegment || front !== this.facingFront;
    this.cameraSegment = a.segment;
    this.facingFront = front;
    const easing = cut ? 1 : 1 - Math.exp(-dt * 7);
    const sweep = 0.5 + 0.5 * Math.sin(this.time * 0.62);
    this.focus.set(player.x, player.y + 0.8, player.z);
    let yaw: number, distance: number, height: number, fov: number;
    if (front) {
      // Open on the grille, then track the outside front wheel. Anchor the rig to
      // the recorded car, so a nitro run cannot overtake the camera between frames.
      const progress = clip ? (this.time - clip.from) / (clip.to - clip.from) : (this.time % SHOT_CYCLE) / FRONT_SECONDS;
      const push = this.view === "front" ? sweep : smoothstep(Math.min(1, Math.max(0, progress)));
      const side = clip?.side ?? (Math.floor(this.time / SHOT_CYCLE) % 2 ? -1 : 1);
      const turn = this.view === "front" ? 0.22 * Math.sin(this.time * 0.55) : side * mix(0.06, 0.79, push);
      yaw = player.heading + Math.PI + turn;
      distance = mix(6.7, 6.05, push);
      const grade = a.shot === "jump" ? 0 : Math.max(-0.09, Math.min(0.35, player.pitch));
      height = mix(0.51, 1.12, push) + grade * distance * Math.cos(turn);
      fov = mix(39, 45, push);
    } else {
      const span = rival ? Math.hypot(rival.x - player.x, rival.y - player.y, rival.z - player.z) : 0;
      if (rival) this.focus.lerp(this.cameraTarget.set(rival.x, rival.y + 0.8, rival.z),
        Math.min(1, 24 / Math.max(1, span)) / 2);
      const drift = a.shot === "drift";
      const angle = a.shot === "jump" ? mix(0.85, 1.20, sweep)
        : drift ? 1.08 : reel ? mix(0.55, 1.28, sweep) : mix(0.2, 0.65, sweep);
      yaw = player.heading + (drift ? a.slip * 0.55 - Math.sign(a.slip) * angle : angle);
      const push = reel && !rival ? 0.77 : 1;
      distance = (mix(10.3, 7.5, sweep) + Math.min(span, 24) * 0.65) * push;
      height = ((a.shot === "jump" ? 2.5 : 3.8) + Math.min(span, 24) * 0.23) * push;
      fov = mix(62, 54, sweep);
    }
    this.cameraYaw = mixAngle(this.cameraYaw, yaw, easing);
    this.cameraHeight = mix(this.cameraHeight, height, easing);
    this.placeCamera(this.cameraYaw, distance, this.cameraHeight);
    if (!this.cameraAt(this.cameraTarget, front)) {
      const axis = player.heading + (front ? Math.PI : 0);
      // A lead car directly in front blocks both near-centre angles. Try the
      // opposite quarter, then a raised shot on the same end of the player.
      const offset = Math.atan2(Math.sin(this.cameraYaw - axis), Math.cos(this.cameraYaw - axis));
      const alternate = front ? (offset < 0 ? 1 : -1) * Math.max(0.7, Math.abs(offset)) : -offset;
      this.placeCamera(axis + alternate, distance, this.cameraHeight);
      if (!this.cameraAt(this.cameraTarget, front)) this.placeCamera(axis, distance * 0.77, this.cameraHeight + 2.5);
    }
    camera.position.copy(this.cameraTarget);
    camera.lookAt(this.focus);
    camera.fov = mix(camera.fov, fov, easing);
    camera.updateProjectionMatrix();
  }

  private placeCamera(yaw: number, distance: number, height: number): void {
    this.cameraTarget.set(
      this.focus.x - Math.sin(yaw) * distance, this.focus.y + height, this.focus.z - Math.cos(yaw) * distance,
    );
  }
}
