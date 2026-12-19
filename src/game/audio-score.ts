import { RATE, renderBand, type Band } from "./audio-instruments";

// "Overpass" — original instrumental, 4/4 at 160 BPM. Each step is a 16th.
// Chord roots and the top line are MIDI note numbers.
const STEP = RATE * 60 / 160 / 4;
const BAR = 16 * STEP;
const E = 40, G = 43, A = 45, B = 47, C = 48, D = 50;
const hook = [E, G, D, A];
const lift = [C, D, E, B];
const chorus = [G, D, A, C, G, D, C, B];
const form = [
  ["intro", hook],
  ["verse", [E, E, C, A, E, G, C, D]],
  ["lift", lift],
  ["chorus", chorus],
  ["verse", [E, G, C, A, E, B, C, D]],
  ["lift", lift],
  ["chorus", chorus],
  ["bridge", [C, E, D, A, C, E, B, B]],
  ["chorus", chorus],
  ["tag", hook],
] as const;
export const SONG_BARS = form.reduce((n, [, roots]) => n + roots.length, 0);

// [start, fret pitch, sustain]. The opening pickup returns after the last chorus.
type Melody = [number, number, number][][];
const riff: Melody = [
  [[2, 71, 1.6], [4, 76, 2.8], [7, 74, 1], [8, 71, 3.7], [12, 67, 1.5], [14, 69, 2]],
  [[0, 71, 5], [6, 74, 1.7], [8, 79, 3], [11, 78, 1], [12, 74, 3]],
  [[0, 69, 2.6], [3, 74, 2.8], [6, 76, 1.7], [8, 78, 3.6], [12, 74, 2], [14, 71, 1.8]],
  [[0, 69, 7], [9, 64, 1], [10, 67, 1.6], [12, 69, 2.7]],
];
const refrain: Melody = [
  [[0, 79, 5.6], [6, 78, 1.6], [8, 74, 2.6], [11, 71, 2], [14, 74, 2]],
  [[0, 76, 3.6], [4, 74, 1.4], [6, 69, 5.6], [12, 74, 1.6], [14, 76, 2]],
  [[0, 76, 2], [3, 76, 2.6], [6, 72, 1.7], [8, 69, 5.5], [14, 71, 2]],
  [[0, 72, 6], [7, 74, 1], [8, 76, 4.7], [13, 74, 1], [14, 72, 1.7]],
  [[0, 71, 4], [4, 74, 2.6], [7, 79, 5.8], [14, 78, 1.8]],
  [[0, 74, 3.5], [4, 69, 1.8], [6, 74, 2.7], [9, 76, 2.8], [12, 78, 3.7]],
  [[0, 79, 3.7], [4, 76, 1.6], [6, 72, 5.7], [12, 71, 2], [14, 67, 1.8]],
  [[0, 66, 4.7], [6, 71, 3.7], [10, 75, 2], [12, 76, 1.6], [14, 78, 1.6]],
];
const replies: Melody = [
  [[6, 67, 1.5], [8, 71, 2.8], [11, 74, 1], [12, 71, 3]],
  [[2, 69, 3.5], [6, 72, 1.4], [8, 71, 2.8], [11, 69, 2.8]],
  [[8, 66, 1.5], [10, 67, 1.6], [12, 71, 2.9]],
  [[0, 74, 3.7], [4, 69, 1.6], [6, 66, 4.8]],
];

function sectionAt(bar: number) {
  let index = bar % SONG_BARS;
  for (const [section, roots] of form) {
    if (index < roots.length) return { section, index, roots };
    index -= roots.length;
  }
  throw new Error("Invalid song position");
}

export class Score {
  private readonly band = renderBand();
  // Retain the tails of late hits and delay taps across buffer boundaries.
  private readonly left = new Float32Array(2 * BAR);
  private readonly right = new Float32Array(2 * BAR);

  private play(voice: keyof Band, step: number, gain: number, pitch = 0, length = 16, pan = 0) {
    const source = this.band[voice];
    const start = Math.round(step * STEP);
    const rate = 2 ** (pitch / 12);
    const lead = voice === "lead";
    const count = Math.min(Math.floor(length * STEP), Math.floor((source.length - 2) / rate), 2 * BAR - start);
    const left = gain * Math.sqrt(1 - pan), right = gain * Math.sqrt(1 + pan);
    const fade = Math.min(lead ? 1150 : 360, count / 3);
    let cursor = 0;
    for (let i = 0; i < count; i++) {
      const index = Math.floor(cursor);
      if (index + 1 >= source.length) break;
      const sample = source[index] + (source[index + 1] - source[index]) * (cursor - index);
      const value = sample * Math.min(1, (count - i) / fade);
      this.left[start + i] += value * left;
      this.right[start + i] += value * right;
      // Slide into longer notes, then add fretting-hand vibrato.
      if (lead && length >= 2.5) {
        const t = i / RATE;
        cursor += rate * (1 - 0.07 * Math.max(0, 1 - t * 26) + Math.sin(t * 34) * Math.min(0.009, t * 0.04));
      } else cursor += rate;
    }
  }

  private line(notes: Melody[number], double: boolean) {
    for (const [at, note, duration] of notes) {
      const accent = duration < 1.8 ? 0.76 : at % 4 === 0 ? 1.08 : 0.93;
      this.play("lead", at + 0.025, 0.147 * accent, note - 71, duration, 0.1);
      this.play("lead", at + 3, 0.037 * accent, note - 71.06, duration, -0.65);
      if (double) this.play("lead", at + 0.08, 0.071 * accent, note - 83.04, duration, 0.48);
    }
  }

  render(bar: number, energy: number) {
    const { section, roots, index } = sectionAt(bar);
    const root = roots[index];
    const next = sectionAt(bar + 1);
    const nextRoot = next.roots[next.index];
    const wide = section === "chorus" || section === "intro" || section === "tag";
    const halftime = section === "bridge" && index < 4;
    const build = section === "lift" || (section === "bridge" && index >= 4);
    const fill = index === roots.length - 1;
    const odd = index % 2 === 1;
    const second = bar % SONG_BARS >= 24;
    for (const channel of [this.left, this.right]) {
      channel.copyWithin(0, BAR);
      channel.fill(0, BAR);
    }

    // Kick locks to the bass. Snare sits slightly behind it, with quiet room
    // reflections on opposite sides and a short roll into each new section.
    const kicks = halftime ? [0, 6, 11] : wide
      ? odd ? [0, 3, 6, 8, 10, 14] : [0, 2, 6, 8, 11]
      : odd ? [0, 3, 7, 8, 10] : [0, 6, 8, 11, 14];
    for (const at of kicks) {
      if (!fill || at < 12) this.play("kick", at, at % 4 ? 0.38 : 0.48, at % 3 * 0.09);
    }
    const snare = (at: number, gain: number) => {
      this.play("snare", at + 0.045, gain, at % 3 * 0.18);
      this.play("snare", at + 0.32, gain * 0.19, -0.6, 4, -0.65);
      this.play("snare", at + 0.56, gain * 0.13, 0.5, 4, 0.65);
    };
    for (const at of halftime ? [8] : [4, 12]) snare(at, 0.48);
    if (odd && !halftime) snare(7, 0.11);
    if (!odd && (second || energy > 0.6)) snare(15, 0.125);
    if (!index || (wide && index === 4)) this.play("crash", 0, 0.29, index ? -1 : 0, 16, 0.48);
    for (let at = 0; at < (fill ? 12 : 16); at += halftime ? 4 : 2) {
      const open = at === 14 || (wide && at % 4 === 2) || (build && index >= 2);
      this.play("hat", at + (at % 4 ? 0.025 : 0), at % 4 ? 0.14 : 0.2,
        (at % 6) * 0.13 - (open ? 2 : 0), open ? 2.75 : 0.86, -0.44);
      if (wide && energy > 0.54 && at % 4 === 2) this.play("crash", at, 0.088, 3, 3.6, 0.66);
    }
    if (fill) {
      if (build || second) { snare(10, 0.32); snare(11, 0.22); }
      snare(13, 0.29);
      this.play("tom", 14, 0.39, 3, 3, -0.35);
      this.play("tom", 15, 0.46, -3, 4, 0.42);
    } else if (index % 4 === 3) {
      this.play("tom", 14, 0.32, 1, 4, 0.28);
      snare(15, 0.23);
    }

    // Pedal eighths give way to ringing, syncopated chords. Leave space for
    // the toms at turnarounds. The bass walks into the next root on beat four.
    const strokes = halftime ? [0, 6, 11] : wide
      ? odd ? [0, 3, 6, 8, 10, 12, 14] : [0, 4, 6, 9, 12, 14]
      : [0, 2, 4, 6, 8, 10, 12, 14];
    for (const [i, at] of strokes.entries()) {
      if (fill && at > 10) continue;
      const length = (strokes[i + 1] ?? 16) - at;
      const open = wide || halftime || (build && index % 4 > 1) || at === 0 || at === (odd ? 6 : 10);
      const accent = at % 4 ? 0.83 : 1;
      if (open) {
        this.play("left", at, 0.14 * accent, root - 45, length + 0.18, -0.91);
        this.play("right", at + 0.063, 0.135 * accent, root - 45, length + 0.12, 0.91);
      } else {
        this.play("mute", at + 0.03, 0.23 * accent, root - 45, 1.6, -0.26);
      }
    }
    for (let at = 0; at < 16; at += halftime ? 4 : 2) {
      const note = at === 14 && odd ? nextRoot + (root > nextRoot ? 1 : -1)
        : at === 10 && !fill ? root + (wide ? 12 : 7) : root;
      this.play("bass", at + 0.015, at % 4 ? 0.246 : 0.31, note - 40, halftime ? 3.9 : 2.02);
    }
    if (section === "chorus") this.line(refrain[index], second || energy > 0.7);
    else if (wide) this.line(riff[index], section === "tag");
    else if (section === "verse" && odd) this.line(replies[index >> 1], second);
    else if (build || halftime) {
      const third = [E, A].includes(root) ? 3 : 4;
      this.line([[0, root + 24, 3.6], [4, root + 24 + third, 2],
        [6, root + 31, 5], [12, root + 24 + third, 3.4]], !halftime && index % 4 > 1);
    }

    // Round transient peaks before the independent music fader.
    const mix = (channel: Float32Array) => {
      const pcm = new Float32Array(BAR);
      for (let i = 0; i < BAR; i++) pcm[i] = channel[i] / (1 + 0.4 * channel[i] ** 2);
      return pcm;
    };
    return { left: mix(this.left), right: mix(this.right), rate: RATE };
  }
}

export type MusicBar = ReturnType<Score["render"]>;
