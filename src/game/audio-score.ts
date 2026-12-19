import { RATE, renderBand, type Band } from "./audio-instruments";

export type MusicTrack = "rock" | "phonk";
export const SONG_BARS = 64;
type Line = readonly (readonly [step: number, midi: number, length: number])[];

// "Разлом" — 160 BPM in C minor. Syncopated low strings answer the keys
// in the verses. The chorus opens the fifths out under a high octave line.
const chugs = [
  [0, 3, 5, 6, 10, 12, 13],
  [0, 2, 3, 7, 10, 11, 14],
  [0, 1, 4, 6, 9, 10, 13, 15],
  [0, 3, 6, 10, 11, 12],
];
const keys: Line[] = [
  [[0, 79, 5], [6, 75, 4], [10, 74, 3], [13, 72, 4]],
  [[2, 67, 4], [6, 70, 5], [12, 72, 5]],
  [[0, 79, 6], [7, 77, 2], [9, 75, 4], [14, 70, 3]],
  [[3, 72, 3], [6, 74, 6], [14, 67, 2]],
];
const chorus: Line[] = [
  [[0, 75, 5.8], [6, 79, 6.8], [13, 77, 3]],
  [[0, 74, 6.6], [7, 72, 2.5], [10, 70, 6.5]],
  [[0, 67, 2.8], [3, 72, 6], [10, 75, 2.6], [13, 79, 3]],
  [[0, 77, 7.8], [8, 75, 3], [12, 74, 4.5]],
  [[0, 75, 3.6], [4, 79, 5], [9, 82, 7]],
  [[0, 80, 5.4], [6, 79, 3], [9, 77, 5.2], [14, 75, 1.8]],
  [[0, 72, 8.5], [9, 70, 3], [12, 67, 4]],
  [[0, 70, 5.5], [6, 74, 3], [9, 72, 6.6]],
];

// "Южное кольцо" — 128 BPM in F minor. Two variations of the bell
// answer each other over a sliding sub. Every other sixteenth swings late.
const bells: Line[] = [
  [[0, 65, 2], [3, 72, 2], [6, 68, 2], [8, 65, 2], [11, 63, 2], [14, 65, 2]],
  [[0, 60, 2], [2, 65, 1], [4, 68, 3], [9, 67, 2], [12, 63, 3]],
  [[0, 65, 2], [3, 72, 2], [6, 68, 2], [8, 72, 2], [10, 75, 1], [11, 77, 2], [14, 72, 2]],
  [[0, 70, 3], [4, 67, 2], [7, 63, 2], [10, 60, 2], [13, 64, 3]],
  [[0, 77, 3], [4, 72, 2], [6, 68, 3], [10, 65, 2], [13, 68, 2]],
  [[0, 72, 1], [1, 72, 1], [3, 68, 3], [8, 65, 2], [11, 60, 3]],
  [[0, 63, 2], [3, 65, 3], [7, 68, 2], [10, 70, 2], [12, 72, 3]],
  [[0, 67, 3], [3, 63, 2], [6, 60, 3], [12, 64, 3]],
];

export class Score {
  private readonly band = renderBand();
  private readonly step: number;
  private readonly barSize: number;
  private readonly left: Float32Array;
  private readonly right: Float32Array;

  constructor(readonly track: MusicTrack = "rock") {
    this.step = RATE * 60 / (track === "rock" ? 160 : 128) / 4;
    this.barSize = this.step * 16;
    // Keep ringing strings, room reflections and delay taps across bars.
    this.left = new Float32Array(2 * this.barSize);
    this.right = new Float32Array(2 * this.barSize);
  }

  private play(voice: keyof Band, step: number, gain: number, pitch = 0, length = 16, pan = 0) {
    const source = this.band[voice];
    const start = Math.round(step * this.step);
    const rate = 2 ** (pitch / 12);
    const lead = voice === "lead";
    const count = Math.min(Math.floor(length * this.step), Math.floor((source.length - 2) / rate), this.left.length - start);
    const left = gain * Math.sqrt(1 - pan), right = gain * Math.sqrt(1 + pan);
    const fade = Math.min(lead ? 1150 : 360, count / 3);
    let cursor = 0;
    for (let i = 0; i < count; i++) {
      const index = Math.floor(cursor);
      if (index + 1 >= source.length) break;
      const sample = source[index] + (source[index + 1] - source[index]) * (cursor - index);
      const value = sample * Math.min(1, i / 20, (count - i) / fade);
      this.left[start + i] += value * left;
      this.right[start + i] += value * right;
      // Slide into longer notes, then add fretting-hand vibrato.
      if (lead && length >= 2.5) {
        const t = i / RATE;
        cursor += rate * (1 - 0.07 * Math.max(0, 1 - t * 26) + Math.sin(t * 34) * Math.min(0.009, t * 0.04));
      } else cursor += rate;
    }
  }

  private sub(at: number, midi: number, length: number, gain: number, slide = 0) {
    const start = Math.round(at * this.step);
    const count = Math.floor(length * this.step);
    const frequency = 440 * 2 ** ((midi - 69) / 12);
    let phase = 0;
    for (let i = 0; i < count; i++) {
      const t = i / RATE;
      const bend = slide * Math.max(0, 1 - (count - i) / (.15 * RATE));
      phase += 2 * Math.PI * frequency / RATE * (2 ** (bend / 12) + .55 * Math.exp(-t * 95));
      const body = Math.sin(phase) + .2 * Math.sin(phase * 2) + .15 * Math.sin(phase * 3);
      const envelope = Math.min(1, i / 145, (count - i) / 340) * Math.exp(-t * .84);
      const sample = gain * envelope * Math.tanh(body * 1.8);
      this.left[start + i] += sample;
      this.right[start + i] += sample;
    }
  }

  private chord(root: number, third: number, gain: number) {
    this.play("pad", 0, gain, root - 36, 16.8, -.72);
    this.play("pad", .1, gain * .8, root + third - 36, 16.6, .76);
    this.play("pad", .2, gain * .65, root + 7 - 36, 16.9, -.25);
  }

  private snare(at: number, gain: number) {
    this.play("snare", at + .028, gain, -.6);
    this.play("clap", at + .065, gain * .42, -1.5);
    this.play("snare", at + .32, gain * .18, -.95, 4, -.7);
    this.play("snare", at + .55, gain * .14, .2, 4, .75);
  }

  private rock(bar: number, energy: number) {
    const i = bar % 8, j = bar % 4;
    const block = Math.floor(bar / 8);
    const wide = block === 2 || block === 4 || block === 7;
    const build = (block === 1 || block === 3 || block === 6) && i >= 4;
    const breakdown = block === 5;
    const clean = block === 6 && i < 4;
    const fill = i === 7;
    const root = wide ? [44, 46, 36, 39, 44, 41, 36, 46][i]
      : build ? [41, 44, 46, 46][j]
      : breakdown ? [36, 36, 37, 36][j] : [36, 44, 39, 46][j];
    const hits = wide ? (i % 2 ? [0, 3, 6, 8, 12, 14] : [0, 6, 8, 11, 14])
      : breakdown ? [[0, 1, 6, 10, 11], [0, 3, 9, 10, 13], [0, 1, 4, 6, 11, 12], [0, 6, 10]][j]
      : build ? [0, 2, 4, 6, 8, 10, 12, 14] : chugs[j];

    if (!breakdown) this.chord(root, root === 36 || root === 41 ? 3 : 4, clean ? .14 : .069);
    if (!wide && !breakdown) {
      for (const [at, note, length] of keys[j]) {
        const gain = clean || block === 0 ? .19 : .125;
        this.play("keys", at, gain, note - 60, length + 1, -.2);
        this.play("keys", at + 3, gain * .4, note - 60.08, length, .83);
        this.play("keys", at + 6, gain * .2, note - 59.91, length, -.84);
      }
    }
    if (clean) {
      this.play("kick", 0, .45, -2);
      this.sub(0, root - 12, 13, .22);
      if (j === 3) for (const at of [10, 12, 14, 15]) this.snare(at, .32);
      return;
    }

    for (const [n, at] of hits.entries()) {
      if (fill && at >= 12) continue;
      const gap = (hits[n + 1] ?? 16) - at;
      const accent = !at || gap >= 3 || wide || (build && j > 1);
      const note = breakdown && at > 8 ? root + (j === 2 ? 6 : 1)
        : !wide && !build && at >= 10 && j === 0 ? 39 : root;
      const length = accent ? gap - (wide ? .02 : .37) : .87;
      if (accent && (!breakdown || gap > 2)) {
        this.play("left", at, .158, note - 36, length, -.91);
        this.play("right", at + .067, .15, note - 36, length, .91);
      } else {
        this.play("mute", at, .21, note - 36, .86, -.68);
        this.play("mute", at + .046, .17, note - 35.88, .8, .68);
      }
      this.play("bass", at + .017, .195, note - 40, length);
      this.sub(at, note - 12, length, .13);
      if (!build || at % 4 === 0) this.play("kick", at, accent ? .62 : .46, .22 * j);
    }

    for (const at of wide || build ? [4, 12] : [8]) this.snare(at, .53);
    if (i % 2 && !fill) this.snare(7, .1);
    if (j === 0 || wide && j === 2) this.play("crash", 0, .28, j ? -2 : 0, 16, j ? -.55 : .52);
    for (let at = 0; at < (fill ? 12 : 16); at += breakdown ? 4 : 2) {
      const strong = !(at % 4);
      this.play("hat", at + (strong ? 0 : .045), (strong ? .19 : .13) + energy * .055,
        strong ? -.5 : .6, wide ? 3 : 1.4, -.38);
      if (strong && energy > .4) this.play("crash", at, .09 * energy, 3, 4, .67);
    }
    if (fill) {
      for (let n = 0; n < 4; n++) this.play("tom", 12 + n, .34 + n * .03, 5 - 3 * n, 4, n * .4 - .6);
      this.play("kick", 14, .54);
    }
    if (wide) {
      for (const [at, note, length] of chorus[i]) {
        this.play("lead", at, .14, note - 71, length, .08);
        this.play("lead", at + 3, .044, note - 71.06, length, -.76);
        this.play("keys", at + .08, .08 + energy * .09, note - 72, length, .65);
      }
    } else if (breakdown && i % 2) {
      this.play("lead", 6, .1, 1, 4, .25);
      this.play("lead", 9, .06, 1.05, 4, -.8);
    }
  }

  private phonk(bar: number, energy: number) {
    const i = bar % 8, j = bar % 4;
    const block = Math.floor(bar / 8);
    const drop = [0, 2, 4, 7].includes(block);
    const bridge = block === 5;
    const root = (block === 3 || block === 6 ? [37, 39, 41, 36] : [41, 37, 39, 36])[j];
    const swing = (at: number) => at + (at % 2 ? .093 : 0);
    const kicks = drop ? [0, 4, 8, 12] : bridge ? [0, 10] : i % 2 ? [0, 3, 10, 14] : [0, 6, 11];
    this.chord(root, root === 41 ? 3 : 4, bridge ? .15 : .086);
    const line = bells[(block === 2 || block === 6 ? i + 4 : i) % 8];
    for (const [at, note, length] of line) {
      const t = swing(at);
      if (bridge || block === 1 && j === 3) {
        this.play("keys", t, .19, note - 60, length + 2, .28);
        this.play("keys", t + 3, .086, note - 60.08, length + 2, -.8);
      } else {
        this.play("bell", t, .166 + .035 * energy, note - 60, length, -.12);
        this.play("bell", t + 3, .053, note - 60.09, length, .81);
        this.play("bell", t + 6, .033, note - 59.87, length, -.8);
        if (drop && i > 3) this.play("keys", t, .11, note - 72, length, .41);
      }
    }
    const bass = bridge ? [0, 9] : i % 2 ? [0, 3, 6, 11, 14] : [0, 6, 10, 12];
    for (const [n, at] of bass.entries()) {
      const length = (bass[n + 1] ?? 16) - at;
      const note = root - 12 + (at === 10 || at === 11 ? 7 : 0);
      this.sub(at, note, length, bridge ? .24 : .345, at === 14 ? 12 : at === 6 && i > 3 ? -5 : 0);
    }
    // Duck the tonal parts under each kick. Leave the attack and hats intact.
    for (const at of kicks) {
      const start = Math.round(at * this.step);
      for (let n = 0; n < this.step * 1.15; n++) {
        const gain = 1 - .69 * Math.min(1, n / 40) * (1 - n / (this.step * 1.15));
        this.left[start + n] *= gain;
        this.right[start + n] *= gain;
      }
    }
    for (const at of kicks) this.play("kick", at, .73, -1.5);
    for (const at of drop ? [4, 12] : [8]) {
      this.play("clap", at + .055, .53, -.8, 4, .45);
      this.play("clap", at + .18, .32, .5, 4, -.7);
      this.play("snare", at, .29, 3.5);
    }
    if (!i && drop) this.play("crash", 0, .28, -2, 12, .5);
    if (!bridge || i >= 4) {
      for (let at = 0; at < 16; at += 2) {
        const open = drop && at % 4;
        this.play("hat", at + .02, open ? .23 : .135, open ? -3 : 1, open ? 2 : .82, -.46);
        if (energy > .45 || block === 7) this.play("hat", swing(at + 1), .11 * energy, 3, .6, .62);
      }
    }
    if (j === 3) for (let k = 0; k < 6; k++) this.play("hat", 14 + k / 3, .18, k - 2, .32, k / 4 - .7);
    if (i === 7) for (let k = 0; k < 4; k++) this.play("snare", 12 + k, .13 + k * .055, k, 1.2);
  }

  render(bar: number, energy: number) {
    for (const channel of [this.left, this.right]) {
      channel.copyWithin(0, this.barSize);
      channel.fill(0, this.barSize);
    }
    if (this.track === "rock") this.rock(bar % SONG_BARS, energy);
    else this.phonk(bar % SONG_BARS, energy);
    const mix = (channel: Float32Array) => {
      const pcm = new Float32Array(this.barSize);
      for (let i = 0; i < pcm.length; i++) pcm[i] = .8 * Math.tanh(1.38 * channel[i]);
      return pcm;
    };
    return { left: mix(this.left), right: mix(this.right), rate: RATE };
  }
}

export type MusicBar = ReturnType<Score["render"]>;
