import { MOODS, PATTERN_MOOD, type MoodId } from "./moods.ts";
import { integratedLufs } from "./loudness.ts";
import { PATTERNS, PATTERN_IDS, type PatternId } from "./patterns.ts";

export { PATTERN_IDS };
export type { PatternId };

const FADE_IN = 0.03;
const FADE_OUT = 0.5;
export const TARGET_LUFS = -16;
const TWO_PI = Math.PI * 2;

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296 - 0.5;
  };
}

const hz = (midi: number) => 440 * Math.pow(2, (midi - 69) / 12);

type Ctx = { buf: Float32Array; rate: number; noise: () => number };

function kick(c: Ctx, start: number, gain: number) {
  const n = Math.min(Math.floor(0.4 * c.rate), c.buf.length - start);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / c.rate;
    const f = 48 + 120 * Math.exp(-t * 38);
    phase += (TWO_PI * f) / c.rate;
    c.buf[start + i] += Math.sin(phase) * Math.exp(-t * 9) * gain;
  }
}

function snare(c: Ctx, start: number, gain: number) {
  const n = Math.min(Math.floor(0.22 * c.rate), c.buf.length - start);
  let lp = 0;
  let prev = 0;
  for (let i = 0; i < n; i++) {
    const t = i / c.rate;
    lp += 0.45 * (c.noise() - lp);
    const band = lp - prev * 0.5;
    prev = lp;
    const tone = Math.sin(TWO_PI * 190 * t) * Math.exp(-t * 35);
    c.buf[start + i] += (band * 2.2 * Math.exp(-t * 22) + tone * 0.5) * gain;
  }
}

function clap(c: Ctx, start: number, gain: number) {
  const n = Math.min(Math.floor(0.25 * c.rate), c.buf.length - start);
  let lp = 0;
  for (let i = 0; i < n; i++) {
    const t = i / c.rate;
    lp += 0.4 * (c.noise() - lp);
    const bursts = t < 0.03 ? 0.6 + 0.4 * Math.cos(TWO_PI * (t / 0.01)) : 0;
    const env = bursts * Math.exp(-t * 40) + Math.exp(-t * 18) * 0.7;
    c.buf[start + i] += lp * 2 * env * gain;
  }
}

function hat(c: Ctx, start: number, gain: number, open: boolean) {
  const len = open ? 0.22 : 0.06;
  const n = Math.min(Math.floor(len * c.rate), c.buf.length - start);
  const decay = open ? 16 : 60;
  let prev = 0;
  let prev2 = 0;
  for (let i = 0; i < n; i++) {
    const t = i / c.rate;
    const x = c.noise();
    const hp = x - prev; // high-pass by differencing, twice
    const hp2 = hp - prev2;
    prev = x;
    prev2 = hp;
    c.buf[start + i] += hp2 * 0.7 * Math.exp(-t * decay) * gain;
  }
}

function bassNote(
  c: Ctx,
  start: number,
  length: number,
  midi: number,
  gain: number,
  wave: "sine" | "triangle",
  releaseSeconds = 0.03,
) {
  const n = Math.min(length, c.buf.length - start);
  if (n <= 0) return;
  const f = hz(midi);
  const attack = 0.004 * c.rate;
  const release = Math.min(releaseSeconds * c.rate, n);
  for (let i = 0; i < n; i++) {
    const p = ((f * i) / c.rate) % 1;
    const s =
      wave === "sine"
        ? Math.sin(TWO_PI * p) + 0.18 * Math.sin(TWO_PI * 2 * p)
        : (p < 0.5 ? 4 * p - 1 : 3 - 4 * p) * 0.9 + 0.2 * Math.sin(TWO_PI * p);
    const env =
      Math.min(1, i / attack) *
      Math.min(1, (n - i) / release) *
      (0.75 + 0.25 * Math.exp(-i / (0.2 * c.rate)));
    c.buf[start + i] += s * env * gain;
  }
}

const DETUNE = [-0.12, 0, 0.12]; // semitones

function padSeg(
  pad: Float32Array,
  rate: number,
  start: number,
  length: number,
  notes: number[],
  attackS: number,
  releaseS: number,
) {
  const n = Math.min(length, pad.length - start);
  if (n <= 0) return;
  const attack = Math.min(attackS * rate, n / 2);
  const release = Math.min(releaseS * rate, n);
  for (const m of notes) {
    for (const d of DETUNE) {
      const f = hz(m + d);
      for (let i = 0; i < n; i++) {
        const p = ((f * i) / rate) % 1;
        const env = Math.min(1, i / attack) * Math.min(1, (n - i) / release);
        pad[start + i] += (2 * p - 1) * env;
      }
    }
  }
}

/** Low-pass whose cutoff follows `cutoff(t)` (two poles). */
function sweepLowpass(
  buf: Float32Array,
  rate: number,
  cutoff: (t: number) => number,
) {
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < buf.length; i++) {
    const a = 1 - Math.exp((-TWO_PI * cutoff(i / rate)) / rate);
    y1 += a * (buf[i] - y1);
    y2 += a * (y1 - y2);
    buf[i] = y2;
  }
}

/** Short plucked note (arpeggio, closing stab); `decay` is 1/s. */
function pluck(
  c: Ctx,
  start: number,
  length: number,
  midi: number,
  gain: number,
  decay: number,
) {
  const n = Math.min(length, c.buf.length - start);
  if (n <= 0) return;
  const f = hz(midi);
  for (let i = 0; i < n; i++) {
    const t = i / c.rate;
    const p = TWO_PI * f * t;
    const s = Math.sin(p) + 0.4 * Math.sin(2 * p) + 0.2 * Math.sin(3 * p);
    c.buf[start + i] += s * Math.min(1, i / 40) * Math.exp(-t * decay) * gain;
  }
}

/** Boom (sub drop) and a crash tail on the climax. */
function impact(c: Ctx, start: number, gain: number) {
  const n = Math.min(Math.floor(1.2 * c.rate), c.buf.length - start);
  let phase = 0;
  let prev = 0;
  for (let i = 0; i < n; i++) {
    const t = i / c.rate;
    phase += (TWO_PI * (34 + 40 * Math.exp(-t * 6))) / c.rate;
    const x = c.noise();
    const hp = x - prev;
    prev = x;
    c.buf[start + i] +=
      (Math.sin(phase) * Math.exp(-t * 3.2) * 1.1 +
        hp * 0.9 * Math.exp(-t * 4)) *
      gain;
  }
}

/** Rising noise and tone before the drop. */
function riser(c: Ctx, start: number, length: number, gain: number) {
  const n = Math.min(length, c.buf.length - start);
  let prev = 0;
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const u = i / length;
    const x = c.noise();
    const hp = x - prev;
    prev = x;
    phase += (TWO_PI * (220 + 1600 * u * u)) / c.rate;
    c.buf[start + i] += (hp * 0.9 + Math.sin(phase) * 0.35) * u * u * gain;
  }
}

/** Points [t, v] joined by straight lines; flat outside. */
function curve(points: [number, number][], t: number): number {
  if (t <= points[0][0]) return points[0][1];
  for (let k = 1; k < points.length; k++) {
    const [t1, v1] = points[k];
    if (t <= t1) {
      const [t0, v0] = points[k - 1];
      return t1 === t0 ? v1 : v0 + ((v1 - v0) * (t - t0)) / (t1 - t0);
    }
  }
  return points[points.length - 1][1];
}

export type MusicOptions = {
  mood?: MoodId;
  /** Second of the drop (the cut's climax); default 62% of the length. */
  climax?: number;
};

export type Sections = { intro: number; climax: number; outro: number };

/** Section times in seconds: intro ends, drop starts, outro starts. */
export function planSections(
  seconds: number,
  bpm: number,
  introFrac: number,
  climax?: number,
): Sections {
  const beat = 60 / bpm;
  const outroLen = Math.min(2.2, Math.max(0.9, 0.18 * seconds));
  const outro = seconds - outroLen;
  const want =
    climax !== undefined && Number.isFinite(climax) ? climax : 0.62 * seconds;
  const c = Math.max(0.2 * seconds, Math.min(want, outro - 2 * beat));
  const intro = Math.min(0.6 * c, Math.max(0.4, Math.min(3, introFrac * c)));
  return { intro, climax: c, outro };
}

/**
 * Pure, deterministic structured track, mono int16: intro (filtered pad, soft
 * kick and hats), build (drums, bass, riser, snare roll), drop on `climax`
 * (impact, full beat, arpeggio) and an outro that rings out and fades over
 * the last 0.5 s. Integrated loudness is set to TARGET_LUFS.
 * Length is exactly round(seconds * sampleRate).
 */
export function renderLoop(
  pattern: PatternId,
  bpm: number,
  seconds: number,
  sampleRate: 44100 = 44100,
  options: MusicOptions = {},
): Int16Array {
  const p = PATTERNS[pattern];
  if (!p) throw new Error("Unknown music pattern.");
  if (!Number.isFinite(bpm) || bpm < 40 || bpm > 240)
    throw new Error("Bad bpm.");
  if (!Number.isFinite(seconds) || seconds <= 0 || seconds > 120)
    throw new Error("Bad length.");
  const m = MOODS[options.mood ?? PATTERN_MOOD[pattern]];
  if (!m) throw new Error("Unknown mood.");

  const rate = sampleRate;
  const total = Math.round(seconds * rate);
  const buf = new Float32Array(total);
  const pad = new Float32Array(total);
  const c: Ctx = { buf, rate, noise: mulberry32(p.seed) };
  const beat = 60 / bpm;
  const step = (beat / 4) * rate; // one 16th note in samples
  const sec = planSections(seconds, bpm, m.introFrac, options.climax);
  const gapFrom = sec.climax - beat / 4; // drum and bass onsets drop out for one 16th before the drop (pad, tails and riser keep playing)
  const g = p.gain;
  const barLen = 16 * step;
  const outroStart = Math.round(sec.outro * rate);
  const outroLen = total - outroStart;

  // Pad: one chord per bar (bars overlap a little), the tonic rings through the outro.
  const overlap = 0.12;
  for (let b = 0; b * barLen < outroStart; b++) {
    const start = Math.round(b * barLen);
    const end = Math.min(Math.round((b + 1) * barLen), outroStart);
    const len = end - start + Math.round(overlap * rate);
    padSeg(
      pad,
      rate,
      start,
      len,
      p.chords[b % p.chords.length].notes,
      0.12,
      overlap,
    );
  }
  padSeg(
    pad,
    rate,
    outroStart,
    outroLen,
    p.chords[0].notes,
    0.1,
    (outroLen / rate) * 0.95,
  );
  sweepLowpass(
    pad,
    rate,
    (t) =>
      p.padCutoff *
      curve(
        [
          [0, 0.3],
          [sec.intro, 0.65],
          [sec.climax, 1],
        ],
        t,
      ),
  );

  const hits: number[] = [];
  for (let s = 0; s < 16; s++) if (p.bass[s] === "x") hits.push(s);

  for (let n = 0; n * step < total; n++) {
    const at = Math.round(n * step);
    const t = at / rate;
    if (t >= sec.outro || (t >= gapFrom && t < sec.climax)) continue;
    const s = n % 16;
    const inIntro = t < sec.intro;
    const drum = m.drums * (t >= sec.climax ? 1 : inIntro ? 0.5 : 0.8);
    const kickOn = p.kick[s] === "x" && (!m.thinKick || s % 8 === 0);
    if (kickOn && (!inIntro || s % 4 === 0)) kick(c, at, g.kick * drum);
    if (!inIntro) {
      if (p.snare[s] === "x") snare(c, at, g.snare * drum);
      if (p.clap[s] === "x") clap(c, at, g.clap * drum);
    }
    const hatG = g.hat * m.hats * (inIntro ? 0.6 : 1);
    if (p.hat[s] === "x") hat(c, at, hatG, false);
    if (p.hat[s] === "o") hat(c, at, hatG, true);
    if (m.arp > 0 && t >= sec.climax && s % 2 === 0) {
      const ch = p.chords[Math.floor(n / 16) % p.chords.length].notes;
      const note = ch[(s / 2) % 3] + (s % 8 >= 4 ? 12 : 0);
      pluck(c, at, Math.round(0.2 * rate), note, 0.13 * m.arp, 11);
    }
  }

  // Bass from the build to the outro, then one long root that rings.
  for (let b = 0; b * barLen < outroStart; b++) {
    const chord = p.chords[b % p.chords.length];
    for (let h = 0; h < hits.length; h++) {
      const s = hits[h];
      const next = h + 1 < hits.length ? hits[h + 1] : 16;
      const at = Math.round((b * 16 + s) * step);
      const t = at / rate;
      if (t < sec.intro || t >= sec.outro || (t >= gapFrom && t < sec.climax))
        continue;
      const len = Math.min(
        Math.round((next - s) * step * 0.92),
        outroStart - at,
      );
      bassNote(
        c,
        at,
        len,
        chord.root + (s % 4 === 3 ? 12 : 0),
        g.bass * m.drums,
        p.bassWave,
      );
    }
  }
  const tonic = p.chords[0];
  kick(c, outroStart, g.kick * m.drums * 0.9);
  bassNote(
    c,
    outroStart,
    outroLen,
    tonic.root,
    g.bass * 0.85,
    "sine",
    (outroLen / rate) * 0.9,
  );
  for (const note of tonic.notes)
    pluck(c, outroStart, outroLen, note, 0.1, 2.4);

  // Level over the sections: quiet intro, rising build, full drop, settling outro.
  const lvl: [number, number][] = [
    [0, m.lvlIntro],
    [sec.intro, m.lvlIntro],
    [sec.climax - 0.06, 0.85],
    [sec.climax, 1],
    [sec.outro, 1],
    [seconds, 0.6],
  ];
  const padGain = (g.pad * m.pad) / 3;
  const mix = new Float32Array(total);
  for (let i = 0; i < total; i++)
    mix[i] = (buf[i] + pad[i] * padGain) * curve(lvl, i / rate);

  // Riser, snare roll and impact sit on top of the level curve.
  const top: Ctx = { buf: mix, rate, noise: c.noise };
  if (m.riser > 0 && sec.climax - sec.intro > beat) {
    const len = Math.round(
      Math.min(1.6, 0.8 * (sec.climax - sec.intro)) * rate,
    );
    riser(top, Math.round(sec.climax * rate) - len, len, 0.3 * m.riser);
  }
  if (m.roll) {
    for (let k = 8; k >= 2; k--) {
      const at = Math.round((sec.climax - (k * beat) / 4) * rate);
      if (at > Math.round(sec.intro * rate))
        snare(top, at, 0.12 + g.snare * 1.4 * (0.25 + 0.75 * (1 - k / 8)));
    }
  }
  impact(top, Math.round(sec.climax * rate), 0.5 * m.impact);

  // Fades: 30 ms in, cosine out over the last 0.5 s.
  const fin = Math.min(Math.round(FADE_IN * rate), Math.floor(total / 2));
  const fout = Math.min(Math.round(FADE_OUT * rate), Math.floor(total / 2));
  for (let i = 0; i < fin; i++) mix[i] *= i / fin;
  for (let i = 0; i < fout; i++)
    mix[total - 1 - i] *= 0.5 - 0.5 * Math.cos((Math.PI * i) / fout);
  mix[total - 1] = 0;

  const render = (gain: number) => {
    const out = new Float32Array(total);
    // tanh soft clip, then headroom below int16 full scale.
    for (let i = 0; i < total; i++) out[i] = Math.tanh(mix[i] * gain) * 0.92;
    return out;
  };
  let gain = 1;
  const lufs0 = integratedLufs(render(1), rate);
  if (Number.isFinite(lufs0)) {
    gain = Math.pow(10, (TARGET_LUFS - lufs0) / 20);
    // The soft clip eats a little: one correction pass.
    const lufs1 = integratedLufs(render(gain), rate);
    if (Number.isFinite(lufs1))
      gain *= Math.pow(10, (TARGET_LUFS - lufs1) / 20);
  }
  const done = render(gain);
  const pcm = new Int16Array(total);
  for (let i = 0; i < total; i++) pcm[i] = Math.round(done[i] * 32767);
  return pcm;
}
