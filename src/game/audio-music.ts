import type { MusicBar, MusicTrack, Score } from "./audio-score";

// Keep one full bar in reserve. The audio clock, not the render loop or a JS
// timer, determines the boundaries. Each finished bar requests its replacement.
export class Music {
  private worker?: Worker;
  private bus?: GainNode;
  private readonly sources = new Set<AudioBufferSourceNode>();
  private played = 0;
  energy = 0;

  constructor(private readonly ctx: AudioContext, private readonly master: GainNode, private readonly track: MusicTrack) {}

  play(volume: number) {
    if (this.bus) {
      this.bus.gain.setTargetAtTime(volume, this.ctx.currentTime, 0.016);
      return;
    }
    const bus = this.bus = this.ctx.createGain();
    bus.gain.value = volume;
    bus.connect(this.master);
    let next = 0;
    let bar = this.played;
    let local: Score | undefined;
    const request = () => {
      if (local) schedule(local.render(bar++, this.energy));
      else this.worker?.postMessage({ bar: bar++, energy: this.energy, track: this.track });
    };
    const schedule = (data: MusicBar) => {
      if (bus !== this.bus) return;
      const buffer = this.ctx.createBuffer(2, data.left.length, data.rate);
      buffer.copyToChannel(data.left, 0);
      buffer.copyToChannel(data.right, 1);
      const source = this.ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(bus);
      source.onended = () => {
        source.disconnect();
        this.sources.delete(source);
        if (bus !== this.bus) return;
        this.played++;
        request();
      };
      this.sources.add(source);
      if (next <= this.ctx.currentTime) next = this.ctx.currentTime + 0.025;
      source.start(next);
      next += buffer.duration;
    };

    // Some webviews permit audio but block module workers. Load the same score
    // on demand there, leaving the lobby and normal playback path untouched.
    const fallback = async () => {
      if (bus !== this.bus) return;
      this.worker?.terminate();
      this.worker = undefined;
      try {
        const { Score } = await import("./audio-score");
        if (bus !== this.bus) return;
        local = new Score(this.track);
        bar = this.played + this.sources.size;
        while (this.sources.size < 2) request();
      } catch {
        if (bus === this.bus) this.stop();
      }
    };
    try {
      const worker = new Worker(new URL("./audio-music-worker.ts", import.meta.url), { type: "module" });
      this.worker = worker;
      worker.onmessage = ({ data }: MessageEvent<MusicBar>) => {
        if (worker === this.worker) schedule(data);
      };
      worker.onerror = () => void fallback();
      request();
      request();
    } catch {
      void fallback();
    }
  }

  stop() {
    this.worker?.terminate();
    this.worker = undefined;
    const t = this.ctx.currentTime;
    this.bus?.gain.setTargetAtTime(0, t, 0.006);
    this.bus = undefined;
    for (const source of this.sources) source.stop(t + 0.04);
    this.sources.clear();
  }
}
