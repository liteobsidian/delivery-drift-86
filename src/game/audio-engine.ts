// The car simulation supplies road speed, not crankshaft RPM. Hysteresis keeps
// a slide across a shift point from repeatedly cutting the ignition.
const shiftSpeeds = [0.21, 0.36, 0.53, 0.72, 0.92, 1.32];

export class Gearbox {
  private gear = 0;
  private shiftedAt = -Infinity;

  drive(time: number, speed: number, throttle: number, slip: number, boost: boolean) {
    const previous = this.gear;
    if (speed < 0.02) {
      this.gear = 0;
      this.shiftedAt = -Infinity;
    } else if (time - this.shiftedAt > 0.2) {
      while (this.gear < shiftSpeeds.length - 1 && speed >= shiftSpeeds[this.gear]) this.gear++;
      while (this.gear > 0 && speed < shiftSpeeds[this.gear - 1] * 0.76) this.gear--;
      if (this.gear !== previous) this.shiftedAt = time;
    }

    const fraction = Math.abs(speed) / (speed < 0 ? 0.5 : shiftSpeeds[this.gear]);
    const shift = Math.max(0, 1 - (time - this.shiftedAt) / 0.15);
    const load = throttle * (1 - 0.88 * shift);
    // Slip the clutch on launch and let the driven wheels spin up on slides.
    const revs = Math.max(950 + 1850 * load, 850 + 6550 * fraction);
    const rpm = Math.min(7950, revs + load * (180 + slip * 1250 + (boost ? 300 : 0)));
    return { rpm, load, shift };
  }
}

const RATE = 24000;
const REFERENCE_RPM = 3000;
const PERIOD = RATE * 30 / REFERENCE_RPM; // two firings per revolution

// Render several cycles of an inline four. Each port has its own pressure,
// timing and ring. Both mics share the same combustion events and shaft speed.
function combustion(ctx: BaseAudioContext) {
  const size = PERIOD * 64;
  const exhaust = ctx.createBuffer(1, size, RATE);
  const intake = ctx.createBuffer(1, size, RATE);
  const tail = exhaust.getChannelData(0);
  const throat = intake.getChannelData(0);
  const pressure = [1, 0.77, 0.91, 0.69];
  const timing = [0, 0.018, -0.024, -0.01];
  for (let fire = 0; fire < 64; fire++) {
    const port = fire % 4;
    const start = Math.round((fire + timing[port] + Math.random() * 0.025) * PERIOD);
    const power = pressure[port] * (0.82 + Math.random() * 0.3);
    const ring = 4.7 + 0.38 * port + Math.random() * 0.4;
    let puff = 0;
    for (let j = 0; j < PERIOD * 2; j++) {
      const i = (start + j) % size;
      const t = j / PERIOD;
      const phase = t * Math.PI * 2;
      puff = puff * 0.76 + (Math.random() - 0.5) * 0.48;
      const envelope = power * Math.exp(-3.8 * t) * Math.min(1, j / 5);
      tail[i] += envelope * (Math.sin(phase * 1.18) + 0.55 * Math.sin(phase * 2.45) + puff);
      throat[i] += envelope * (Math.sin(phase * ring) * 0.6 + Math.sin(phase * 9.3) * 0.34 + 1.65 * puff);
    }
  }
  // Pressure pulses have an asymmetric waveform. Remove the DC component
  // before changing rate, so throttle movements never push a speaker off centre.
  for (const samples of [tail, throat]) {
    const dc = samples.reduce((sum, value) => sum + value, 0) / size;
    for (let i = 0; i < size; i++) samples[i] -= dc;
  }
  return { exhaust, intake };
}

function loop(ctx: BaseAudioContext, buffer: AudioBuffer, output: AudioNode) {
  const source = ctx.createBufferSource();
  const level = ctx.createGain();
  source.buffer = buffer;
  source.loop = true;
  level.gain.value = 0;
  source.connect(level).connect(output);
  source.start();
  return { source, level: level.gain };
}

export class Engine {
  private readonly gearbox = new Gearbox();
  private readonly exhaust;
  private readonly intake;
  private readonly air;
  private readonly breath;
  private readonly tires;
  private readonly squeal;

  constructor(private readonly ctx: BaseAudioContext, output: AudioNode) {
    const { exhaust, intake } = combustion(ctx);
    const body = ctx.createBiquadFilter();
    body.type = "peaking";
    body.frequency.value = 155;
    body.gain.value = 4;
    body.connect(output);
    this.exhaust = loop(ctx, exhaust, body);
    this.intake = loop(ctx, intake, output);

    const wind = ctx.createBuffer(1, RATE, RATE);
    const samples = wind.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
    this.breath = ctx.createBiquadFilter();
    this.breath.type = "bandpass";
    this.breath.connect(output);
    this.air = loop(ctx, wind, this.breath);
    this.squeal = ctx.createBiquadFilter();
    this.squeal.type = "bandpass";
    this.squeal.Q.value = 6;
    this.squeal.connect(output);
    this.tires = loop(ctx, wind, this.squeal);
  }

  update(speed: number, throttle: number, slip: number, boost: boolean) {
    const t = this.ctx.currentTime;
    const { rpm, load, shift } = this.gearbox.drive(t, speed, throttle, slip, boost);
    const rev = rpm / 8000;
    const rate = rpm / REFERENCE_RPM;
    const response = shift ? 0.034 : 0.065;
    this.exhaust.source.playbackRate.setTargetAtTime(rate, t, response);
    this.intake.source.playbackRate.setTargetAtTime(rate, t, response);
    this.exhaust.level.setTargetAtTime((0.105 + rev * 0.16 + load * 0.16) * (1 - shift * 0.63), t, 0.025);
    this.intake.level.setTargetAtTime((0.05 + rev * 0.26) * (0.15 + load), t, 0.032);
    this.breath.frequency.setTargetAtTime(380 + rev * 850 + (boost ? 1500 : 0), t, 0.09);
    this.air.level.setTargetAtTime(0.055 * Math.abs(speed) + (boost ? 0.12 : 0) + shift * 0.13, t, 0.06);
    this.squeal.frequency.setTargetAtTime(690 + slip * 570 + Math.sin(t * 36) * 45, t, 0.035);
    this.tires.level.setTargetAtTime(slip * slip * 0.58, t, 0.045);
  }

  stop() {
    for (const voice of [this.exhaust, this.intake, this.air, this.tires]) {
      voice.level.setTargetAtTime(0, this.ctx.currentTime, 0.009);
      voice.source.stop(this.ctx.currentTime + 0.05);
    }
  }
}
