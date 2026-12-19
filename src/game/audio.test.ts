import { afterEach, describe, expect, it, vi } from "vitest";
import { AudioSystem } from "./audio";
import { Gearbox } from "./audio-engine";
import { Score, SONG_BARS, type MusicBar } from "./audio-score";

describe("driving soundtrack", () => {
  it.each([["rock", 1.5], ["phonk", 1.875]] as const)("renders %s through its loop with stereo width and headroom", (track, seconds) => {
    const score = new Score(track);
    let peak = 0, quietest = Infinity, stereo = 0;
    const phrases = new Set<number>();
    for (let bar = 0; bar <= SONG_BARS; bar++) {
      const { left, right, rate } = score.render(bar, bar % 2);
      expect(left.length).toBe(seconds * rate);
      expect(right.length).toBe(left.length);
      let power = 0;
      for (let i = 0; i < left.length; i++) {
        power += left[i] ** 2 + right[i] ** 2;
        peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
        stereo += Math.abs(left[i] - right[i]);
      }
      quietest = Math.min(quietest, Math.sqrt(power / (2 * left.length)));
      phrases.add(Math.round(power));
    }
    expect(quietest).toBeGreaterThan(0.08);
    expect(peak).toBeLessThan(0.81);
    expect(stereo).toBeGreaterThan(1000);
    expect(phrases.size).toBeGreaterThan(24);
  });

  it.each(["rock", "phonk"] as const)("changes %s instrumentation with driving intensity, keeping the same pulse", track => {
    const a = new Score(track).render(16, 0);
    const b = new Score(track).render(16, 1);
    expect(a.left.length).toBe(b.left.length);
    expect(a.left.some((sample, i) => Math.abs(sample - b.left[i]) > 0.05)).toBe(true);
  });
});

describe("engine load and transmission", () => {
  it("climbs, cuts torque, drops revs and holds the new gear across small speed fluctuations", () => {
    const car = new Gearbox();
    const low = car.drive(0, 0.08, 1, 0, false);
    const high = car.drive(1, 0.20, 1, 0, false);
    const shift = car.drive(1.1, 0.215, 1, 0, false);
    expect(high.rpm).toBeGreaterThan(low.rpm + 2500);
    expect(shift.rpm).toBeLessThan(high.rpm * 0.8);
    expect(shift.load).toBeLessThan(0.2);
    expect(car.drive(1.5, 0.19, 1, 0, false)).toMatchObject({ load: 1, shift: 0 });
    expect(car.drive(2, 0.14, 0, 0, false).shift).toBe(1);
    expect(car.drive(2.01, 0, 0, 0, false).shift).toBe(0);
  });

  it("lets wheelspin and boost raise revs and keeps reverse in its own range", () => {
    const car = new Gearbox();
    const cruise = car.drive(0, 0.1, 1, 0, false);
    const slide = car.drive(0.3, 0.1, 1, 1, false);
    expect(slide.rpm).toBeGreaterThan(cruise.rpm);
    expect(car.drive(0.6, 0.1, 1, 1, true).rpm).toBeGreaterThan(slide.rpm);
    expect(car.drive(1, -0.3, 1, 0, false).shift).toBe(0);
    expect(car.drive(2, -0.5, 1, 0, false).rpm).toBeGreaterThan(7000);
    expect(car.drive(3, 1.32, 1, 1, true).rpm).toBeLessThan(8000);
  });
});

class MockWorker {
  static instances: MockWorker[] = [];
  constructor() { MockWorker.instances.push(this); }
  postMessage = vi.fn();
  terminate = vi.fn();
  onmessage?: (event: { data: MusicBar }) => void;
  deliver() {
    this.onmessage?.({ data: { left: new Float32Array(36000), right: new Float32Array(36000), rate: 24000 } });
  }
}

const param = () => ({ value: 0, setTargetAtTime: vi.fn() });
const node = () => ({ connect: (target: unknown) => target, disconnect: vi.fn() });
const source = () => ({
  ...node(), playbackRate: param(), start: vi.fn(), stop: vi.fn(), onended: null as (() => void) | null,
});

function setup(state = "running") {
  const sources: ReturnType<typeof source>[] = [];
  const gains: ReturnType<typeof param>[] = [];
  const ctx = {
    currentTime: 1,
    state,
    onstatechange: null as (() => void) | null,
    resume: vi.fn(async () => {}),
    close: vi.fn(async () => {}),
    createGain() {
      const gain = param();
      gains.push(gain);
      return { ...node(), gain };
    },
    createBufferSource() {
      const voice = source();
      sources.push(voice);
      return voice;
    },
    createBuffer: (_channels: number, size: number, rate: number) => ({
      duration: size / rate, getChannelData: () => new Float32Array(size), copyToChannel: vi.fn(),
    }),
    createBiquadFilter: () => ({ ...node(), frequency: param(), gain: param(), Q: param() }),
  };
  vi.stubGlobal("window", Object.assign(new EventTarget(), { AudioContext: function () { return ctx; } }));
  vi.stubGlobal("Worker", MockWorker);
  return { audio: new AudioSystem(), ctx, gains, sources, workers: MockWorker.instances };
}

afterEach(() => {
  vi.unstubAllGlobals();
  MockWorker.instances = [];
});

describe("audio lifecycle", () => {
  it("drops queued audio from the old genre when the driver changes music", () => {
    const { audio, workers, sources } = setup();
    audio.startMusic("rock");
    workers[0].deliver();
    audio.startMusic("phonk");
    audio.startMusic("phonk");
    expect(workers[0].terminate).toHaveBeenCalledOnce();
    expect(sources[0].stop).toHaveBeenCalledOnce();
    expect(workers).toHaveLength(2);
    expect(workers[1].postMessage).toHaveBeenCalledWith({ bar: 0, energy: 0, track: "phonk" });
  });

  it("keeps the lobby light, starts once on unlock, schedules contiguous bars and bounds the queue", () => {
    const { audio, workers, sources, ctx } = setup("suspended");
    audio.ensure();
    expect(sources).toHaveLength(0);
    audio.startMusic();
    audio.startMusic();
    expect(workers).toHaveLength(0);
    ctx.resume.mockClear();
    window.dispatchEvent(new Event("pointerup"));
    expect(ctx.resume).toHaveBeenCalledOnce();
    ctx.state = "running";
    ctx.onstatechange!();
    audio.startMusic();
    expect(workers).toHaveLength(1);
    const worker = workers[0];
    expect(worker.postMessage).toHaveBeenCalledTimes(2);
    worker.deliver();
    ctx.currentTime += 0.2;
    worker.deliver();
    expect(sources[1].start.mock.calls[0][0] - sources[0].start.mock.calls[0][0]).toBeCloseTo(1.5);
    expect(worker.postMessage).toHaveBeenCalledTimes(2);
    sources[0].onended!();
    expect(worker.postMessage).toHaveBeenCalledTimes(3);
    audio.silenceDriving();
    worker.deliver();
    expect(sources).toHaveLength(2);
    expect(worker.terminate).toHaveBeenCalledOnce();
    expect(sources[1].stop).toHaveBeenCalledOnce();
    audio.dispose();
    audio.dispose();
    expect(ctx.close).toHaveBeenCalledOnce();
  });

  it("plays without module workers and ignores pending imports after a stop", async () => {
    const { audio, sources } = setup();
    vi.stubGlobal("Worker", undefined);
    audio.startMusic();
    audio.silenceDriving();
    await vi.dynamicImportSettled();
    expect(sources).toHaveLength(0);
    audio.startMusic();
    await vi.dynamicImportSettled();
    expect(sources).toHaveLength(2);
    sources[0].onended!();
    expect(sources).toHaveLength(3);
    audio.dispose();
  });

  it("keeps the music, driving and master levels independent and releases active sources", () => {
    const { audio, workers, sources, gains } = setup();
    audio.musicVolume = 0;
    audio.startMusic();
    audio.updateEngine(0.15, 1, 0);
    expect(workers).toHaveLength(0);
    expect(sources).toHaveLength(4);
    audio.musicVolume = 0.6;
    workers[0].deliver();
    audio.engineVolume = 0.25;
    audio.musicVolume = 0.3;
    audio.volume = 0.8;
    expect(gains[0].setTargetAtTime).toHaveBeenLastCalledWith(0.4, 1, expect.any(Number));
    expect(gains[1].setTargetAtTime).toHaveBeenLastCalledWith(0.25, 1, expect.any(Number));
    expect(gains.at(-1)!.setTargetAtTime).toHaveBeenLastCalledWith(0.3, 1, expect.any(Number));
    audio.setMuted(true);
    expect(workers[0].terminate).toHaveBeenCalledOnce();
    expect(gains[0].setTargetAtTime).toHaveBeenLastCalledWith(0, 1, expect.any(Number));
    audio.setMuted(false);
    expect(workers).toHaveLength(2);
    audio.dispose();
    expect(workers[1].terminate).toHaveBeenCalledOnce();
    for (const voice of sources) expect(voice.stop).toHaveBeenCalledOnce();
  });
});
