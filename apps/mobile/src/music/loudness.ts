/**
 * ITU-R BS.1770 integrated loudness (K-weighting, 400 ms blocks, absolute and
 * relative gates), mono. Used to give every mood the same level.
 */
type Biquad = [b0: number, b1: number, b2: number, a1: number, a2: number];

function kFilters(rate: number): [Biquad, Biquad] {
  const shelf = (): Biquad => {
    const f0 = 1681.974450955533;
    const q = 0.7071752369554196;
    const vh = Math.pow(10, 3.999843853973347 / 20);
    const vb = Math.pow(vh, 0.4996667741545416);
    const k = Math.tan((Math.PI * f0) / rate);
    const a0 = 1 + k / q + k * k;
    return [
      (vh + (vb * k) / q + k * k) / a0,
      (2 * (k * k - vh)) / a0,
      (vh - (vb * k) / q + k * k) / a0,
      (2 * (k * k - 1)) / a0,
      (1 - k / q + k * k) / a0,
    ];
  };
  const high = (): Biquad => {
    const f0 = 38.13547087602444;
    const q = 0.5003270373238773;
    const k = Math.tan((Math.PI * f0) / rate);
    const a0 = 1 + k / q + k * k;
    return [1, -2, 1, (2 * (k * k - 1)) / a0, (1 - k / q + k * k) / a0];
  };
  return [shelf(), high()];
}

function run(x: Float64Array, [b0, b1, b2, a1, a2]: Biquad): Float64Array {
  const y = new Float64Array(x.length);
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1;
    x1 = x[i];
    y2 = y1;
    y1 = v;
    y[i] = v;
  }
  return y;
}

/** Integrated loudness in LUFS of samples in -1..1; -Infinity when silent. */
export function integratedLufs(
  samples: ArrayLike<number>,
  rate: number,
): number {
  const x = Float64Array.from(samples as ArrayLike<number>);
  const [s1, s2] = kFilters(rate);
  const y = run(run(x, s1), s2);
  const block = Math.min(Math.round(0.4 * rate), y.length);
  const hop = Math.max(1, Math.round(0.1 * rate));
  const sq = new Float64Array(y.length + 1); // prefix sums of y^2
  for (let i = 0; i < y.length; i++) sq[i + 1] = sq[i] + y[i] * y[i];
  const z: number[] = [];
  for (let s = 0; s + block <= y.length; s += hop)
    z.push((sq[s + block] - sq[s]) / block);
  const lu = (m: number) => -0.691 + 10 * Math.log10(m);
  const mean = (a: number[]) => a.reduce((p, v) => p + v, 0) / a.length;
  const loud = z.filter((m) => m > 0 && lu(m) > -70);
  if (!loud.length) return -Infinity;
  const rel = lu(mean(loud)) - 10;
  const kept = loud.filter((m) => lu(m) > rel);
  return lu(mean(kept.length ? kept : loud));
}
