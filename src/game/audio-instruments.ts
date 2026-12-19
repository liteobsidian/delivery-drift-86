// Short, mono takes at half the usual hardware rate. The sequencer reuses the
// same fret positions at different pitches; no recordings or network assets.
export const RATE = 24000;
const TAU = 2 * Math.PI;

function skin(kind: "kick" | "snare" | "tom", noise: () => number) {
  const kick = kind === "kick";
  const snare = kind === "snare";
  const head = kick ? 54 : snare ? 183 : 124;
  const samples = new Float32Array(RATE * 0.45);
  let phase = 0, wire = 0, stick = 0;
  for (let i = 0; i < samples.length; i++) {
    const t = i / RATE;
    phase += TAU / RATE * (head + (kick ? 145 : 80) * Math.exp(-t * (kick ? 72 : 105)));
    stick += 0.71 * (noise() - stick);
    wire += 0.23 * (stick - wire);
    const drum = Math.sin(phase) + Math.sin(phase * 1.81) * (kick ? 0.08 : 0.38)
      + 0.21 * Math.sin(phase * 2.37) * Math.exp(-t * 35);
    const body = drum * Math.exp(-t * (snare ? 19 : 11));
    const rattle = (stick - wire) * Math.exp(-t * 15) * (snare ? 2 : 0.11);
    samples[i] = Math.tanh(body * 1.28 + rattle + stick * Math.exp(-t * 190) * 1.3);
  }
  return samples;
}

function cymbal(crash: boolean, noise: () => number) {
  const samples = new Float32Array(RATE * (crash ? 1.48 : 0.41));
  // A noisy strike reflected at several inharmonic periods under the wash.
  let low = 0, high = 0;
  for (let i = 0; i < samples.length; i++) {
    const strike = noise();
    low += (crash ? 0.43 : 0.62) * (strike - low);
    high += 0.59 * (strike - low - high);
    let metal = high * (crash ? 1.55 : 2.45);
    if (i > 43) metal += 0.33 * samples[i - 13] - 0.28 * samples[i - 24] + 0.21 * samples[i - 43];
    samples[i] = metal;
  }
  for (let i = 0; i < samples.length; i++) {
    const t = i / RATE;
    samples[i] *= (crash ? (0.76 + Math.sin(t * 41) * 0.09) * Math.exp(-t * 3.1) : Math.exp(-t * 12)) + 0.47 * Math.exp(-t * 140);
  }
  return samples;
}

// Fractional-delay plucked string. The pick position shapes the initial
// displacement, then a loss filter in the feedback path damps high partials.
function pluck(out: Float32Array, hz: number, offset: number, pick: number, loss: number, noise: () => number, gain = 1) {
  const period = RATE / hz;
  const delay = Math.floor(period - 0.5);
  const fraction = period - 0.5 - delay;
  const string = new Float32Array(delay + 2);
  let previous = 0;
  for (let i = 0; i + offset < out.length; i++) {
    const cursor = i % string.length;
    let y: number;
    if (i < string.length) {
      const x = i / string.length;
      y = 2 * Math.min(x / pick, (1 - x) / (1 - pick)) - 1 + noise() * 0.55;
    } else {
      const a = string[(cursor + 2) % string.length];
      const b = string[(cursor + 1) % string.length];
      const echo = a + (b - a) * fraction;
      y = (echo + previous) * 0.5 * loss;
      previous = echo;
    }
    string[cursor] = y;
    out[i + offset] += y * gain;
  }
}

function strings(kind: "left" | "right" | "mute" | "bass" | "lead", noise: () => number) {
  const bass = kind === "bass", lead = kind === "lead", muted = kind === "mute";
  const right = kind === "right";
  const samples = new Float32Array(RATE * (muted ? 0.24 : lead ? 1.45 : 1.1));
  // E1 bass, B4 lead and two independently strummed A5 power chords.
  if (bass) pluck(samples, 41.2, 0, 0.24, 0.985, noise);
  else if (lead) {
    pluck(samples, 493.88, 0, 0.094, 0.9993, noise);
    pluck(samples, 989.1, 45, 0.18, 0.9995, noise, 0.34);
  } else {
    const hz = right ? 110.36 : 109.83;
    const loss = muted ? 0.82 : 0.992;
    pluck(samples, hz, 0, right ? 0.19 : 0.12, loss, noise);
    pluck(samples, hz * 1.497, right ? 158 : 86, 0.17, loss, noise);
    pluck(samples, hz * 2.006, right ? 227 : 165, 0.21, loss, noise);
  }

  // Bass cut before the amp, asymmetric overdrive, then cabinet roll-off.
  let dc = 0, cone = 0, treble = 0, floor = 0, middle = 0;
  for (let i = 0; i < samples.length; i++) {
    const t = i / RATE;
    const input = samples[i] + noise() * 0.38 * Math.exp(-t * 275);
    dc += (input - dc) * (bass ? 0.008 : 0.034);
    const drive = (input - dc) * (bass ? 1.92 : lead ? 8.5 : 4.7);
    const hot = Math.tanh(drive);
    const amp = hot + 0.29 * hot * hot;
    cone += (amp - cone) * (bass ? 0.33 : muted ? 0.45 : 0.69);
    treble += (cone - treble) * 0.59;
    middle += (treble - middle) * 0.23;
    floor += (treble - floor) * (bass ? 0.007 : 0.028);
    const cabinet = treble - floor + (treble - middle) * (bass ? 0.22 : 0.83);
    samples[i] = cabinet * Math.min(1, i / 32) * Math.exp(-t * (muted ? 9 : 0.97));
  }
  return samples;
}

export function renderBand() {
  let seed = 86;
  const noise = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0x80000000 - 1;
  };
  return {
    kick: skin("kick", noise), snare: skin("snare", noise), tom: skin("tom", noise),
    hat: cymbal(false, noise), crash: cymbal(true, noise),
    bass: strings("bass", noise), mute: strings("mute", noise),
    left: strings("left", noise), right: strings("right", noise), lead: strings("lead", noise),
  };
}

export type Band = ReturnType<typeof renderBand>;
