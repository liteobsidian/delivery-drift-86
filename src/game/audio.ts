import type { MusicTrack } from "./audio-score";
import { Engine } from "./audio-engine";
import { Music } from "./audio-music";
import type { SceneId } from "./story/types";

const level = (value: number) => Math.min(1, Math.max(0, value));

export class AudioSystem {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private engineBus?: GainNode;
  private engine?: Engine;
  private music?: Music;
  private musicWanted = false;
  private track: MusicTrack = "rock";
  private storyBed?: AudioBufferSourceNode;
  private engineLevel = 1;
  private musicLevel = 1;
  private masterLevel = 1;
  private isMuted = false;
  storyVolume = 1;

  get engineVolume() { return this.engineLevel; }
  set engineVolume(value: number) {
    this.engineLevel = level(value);
    if (this.ctx) this.engineBus?.gain.setTargetAtTime(this.engineLevel, this.ctx.currentTime, 0.016);
  }

  get musicVolume() { return this.musicLevel; }
  set musicVolume(value: number) {
    this.musicLevel = level(value);
    this.syncMusic();
  }

  get volume() { return this.masterLevel; }
  set volume(value: number) {
    this.masterLevel = level(value);
    this.applyGain();
  }

  get muted() { return this.isMuted; }
  set muted(value: boolean) {
    this.isMuted = value;
    this.applyGain();
  }

  setMuted(value: boolean): void { this.muted = value; }
  setVolume(value: number): void { this.volume = value; }

  ensure(): void {
    if (this.ctx) {
      this.resume();
      return;
    }
    try {
      const AC = window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = this.ctx = new AC();
      this.master = ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.5 * this.volume;
      this.master.connect(ctx.destination);
      this.engineBus = ctx.createGain();
      this.engineBus.gain.value = this.engineVolume;
      this.engineBus.connect(this.master);
      ctx.onstatechange = this.contextChanged;
      this.contextChanged();
      this.resume();
    } catch {
      this.dispose();
    }
  }

  private resume = () => {
    if (this.ctx && this.ctx.state !== "running") void this.ctx.resume().catch(() => {});
  };

  // Recovery can enter a race after asynchronous work has consumed the gesture.
  private contextChanged = () => {
    window.removeEventListener("pointerup", this.resume, true);
    window.removeEventListener("keydown", this.resume, true);
    if (!this.ctx || this.ctx.state === "closed") return;
    if (this.ctx.state === "running") this.syncMusic();
    else {
      window.addEventListener("pointerup", this.resume, true);
      window.addEventListener("keydown", this.resume, true);
    }
  };

  private applyGain(): void {
    if (!this.master || !this.ctx) return;
    this.master.gain.setTargetAtTime(this.muted ? 0 : 0.5 * this.volume, this.ctx.currentTime, 0.012);
    this.syncMusic();
  }

  startMusic(track: MusicTrack = "rock"): void {
    if (track !== this.track) {
      this.music?.stop();
      this.music = undefined;
      this.track = track;
    } else if (this.musicWanted) return;
    this.musicWanted = true;
    this.ensure();
    this.syncMusic();
  }

  private syncMusic() {
    if (!this.musicWanted || !this.musicVolume || this.muted || !this.volume) {
      this.music?.stop();
      return;
    }
    if (!this.ctx || !this.master || this.ctx.state !== "running") return;
    this.music ??= new Music(this.ctx, this.master, this.track);
    this.music.play(this.musicVolume);
  }

  stopMusic(): void {
    this.musicWanted = false;
    this.music?.stop();
  }

  /** Signed speed / top speed, pedal load and lateral slip (0..1), optional nitro. */
  updateEngine(speed: number, load: number, drift: number, boost = false): void {
    if (!this.ctx || !this.engineBus) return;
    const slip = level(drift);
    if (this.music) this.music.energy = level(Math.abs(speed) * 0.72 + slip * 0.55 + (boost ? 0.55 : 0));
    if (this.muted || !this.volume || !this.engineVolume || (!this.musicWanted && !speed && !load && !slip)) {
      this.stopEngine();
      return;
    }
    this.engine ??= new Engine(this.ctx, this.engineBus);
    this.engine.update(Math.min(1.32, Math.max(-0.5, speed)), level(load), slip, boost);
  }

  private stopEngine() {
    this.engine?.stop();
    this.engine = undefined;
  }

  silenceDriving(): void {
    this.stopMusic();
    this.stopEngine();
  }

  startStoryAmbience(sceneId: SceneId): void {
    this.stopStoryAmbience();
    if (this.storyVolume === 0 || this.muted) return;
    this.ensure();
    if (!this.ctx || !this.master) return;
    const night = sceneId.endsWith("-B") || sceneId.endsWith("-D");
    const dayBands = { K: [140, 950], S: [65, 570], Q: [75, 415], P: [170, 1900], Y: [125, 1250], T: [100, 735] };
    const [low, high] = dayBands[sceneId[0] as keyof typeof dayBands];
    const duration = 3;
    const { sampleRate } = this.ctx;
    const length = duration * sampleRate;
    const buffer = this.ctx.createBuffer(1, length, sampleRate);
    const samples = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      const sway = 0.62 + 0.38 * Math.sin(i / length * Math.PI * 2);
      samples[i] = (Math.random() * 2 - 1) * sway;
    }
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const floor = this.ctx.createBiquadFilter();
    floor.type = "highpass";
    floor.frequency.value = night ? low * 0.55 : low;
    const ceiling = this.ctx.createBiquadFilter();
    ceiling.type = "lowpass";
    ceiling.frequency.value = night ? high * 0.72 : high;
    const gain = this.ctx.createGain();
    gain.gain.value = this.storyVolume * (night ? 0.047 : 0.034);
    source.connect(floor).connect(ceiling).connect(gain).connect(this.master);
    source.start();
    this.storyBed = source;
  }

  stopStoryAmbience(): void {
    this.storyBed?.stop();
    this.storyBed?.disconnect();
    this.storyBed = undefined;
  }

  storyCue(gesture: string): void {
    if (this.storyVolume === 0 || this.muted) return;
    this.ensure();
    const volume = this.storyVolume * 0.1;
    if (gesture === "S-C") this.blip(570, 0.16, "sine", volume, 180);
    else this.noise(gesture === "K-A" ? 0.15 : 0.28, volume, gesture === "P-D" ? 1300 : 680);
  }

  private blip(freq: number, dur: number, type: OscillatorType, vol: number, slide = 0, delay = 0): void {
    if (!this.ctx || !this.master || vol <= 0) return;
    const ctx = this.ctx;
    const start = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, start);
    if (slide !== 0) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq + slide), start + dur);
    g.gain.setValueAtTime(vol, start);
    g.gain.exponentialRampToValueAtTime(0.001, start + dur);
    o.connect(g);
    g.connect(this.master);
    o.start(start);
    o.stop(start + dur + 0.02);
  }

  private noise(dur: number, vol: number, cutoff: number): void {
    if (!this.ctx || !this.master) return;
    const ctx = this.ctx;
    const len = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const f = ctx.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.value = cutoff;
    const g = ctx.createGain();
    g.gain.value = vol;
    src.connect(f);
    f.connect(g);
    g.connect(this.master);
    src.start();
  }

  uiClick(): void {
    this.blip(660, 0.07, "triangle", 0.18);
  }
  cash(): void {
    this.blip(880, 0.1, "triangle", 0.22);
    this.blip(1320, 0.16, "triangle", 0.22, 0, 0.09);
  }
  success(): void {
    [523, 659, 784, 1046].forEach((f, i) =>
      this.blip(f, 0.22, "triangle", 0.2, 0, i * 0.11)
    );
  }
  fail(): void {
    [392, 330, 262].forEach((f, i) =>
      this.blip(f, 0.3, "sawtooth", 0.14, 0, i * 0.16)
    );
  }
  fine(): void {
    this.blip(220, 0.25, "square", 0.2, -120);
    this.blip(180, 0.3, "square", 0.18, -80, 0.14);
  }
  glassBreak(): void {
    this.noise(.045, .18, 6600);
    for (const [i, hz] of [3580, 2230, 4290, 2700, 5100].entries()) {
      this.blip(hz, .06 + i * .018, "sine", .042 / (1 + i), -hz * .04, i * i * .012);
    }
  }
  thud(strength: number): void {
    this.noise(0.18, Math.min(0.5, 0.12 + strength * 0.3), 500);
    this.blip(70, 0.15, "sine", 0.25, -30);
  }
  splash(): void {
    this.noise(0.35, 0.2, 2400);
  }
  crack(): void {
    this.noise(0.12, 0.3, 3500);
    this.blip(1400, 0.08, "square", 0.1, -600);
  }

  dispose(): void {
    this.silenceDriving();
    this.stopStoryAmbience();
    const ctx = this.ctx;
    this.ctx = null;
    this.master?.disconnect();
    this.master = null;
    this.engineBus = undefined;
    this.music = undefined;
    if (ctx) {
      ctx.onstatechange = null;
      this.contextChanged();
      if (ctx.state !== "closed") void ctx.close().catch(() => {});
    }
  }
}
