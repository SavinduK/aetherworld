/**
 * Pure deterministic noise & hashing module.
 * Zero Math.random() calls — identical seed and coordinates always return identical results.
 */

const F2 = 0.5 * (Math.sqrt(3.0) - 1.0);
const G2 = (3.0 - Math.sqrt(3.0)) / 6.0;

const GRAD3: ReadonlyArray<readonly [number, number]> = [
  [1, 1], [-1, 1], [1, -1], [-1, -1],
  [1, 0], [-1, 0], [1, 0], [-1, 0],
  [0, 1], [0, -1], [0, 1], [0, -1],
];

/** Hash an arbitrary string or number seed into an unsigned 32-bit integer. */
export function hashSeed(seed: string | number): number {
  const s = String(seed);
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return mix32(h || 0x9e3779b9);
}

/** Fast avalanche integer mixer (Murmur3 finalizer). */
export function mix32(x: number): number {
  let h = x | 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h = h ^ (h >>> 16);
  return h >>> 0;
}

/** Deterministic 2D integer lattice hash returning [0, 1). */
export function hash2D(ix: number, iz: number, seed: number): number {
  let h = (Math.imul(ix | 0, 374761393) + Math.imul(iz | 0, 668265263) + Math.imul(seed | 0, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967296;
}

/** Deterministic 2D integer lattice hash returning [-1, 1]. */
export function hash2DSigned(ix: number, iz: number, seed: number): number {
  return hash2D(ix, iz, seed) * 2 - 1;
}

/** Deterministic 2D float coordinate hash returning [0, 1) for per-facet jitter. */
export function hashFloat2D(x: number, z: number, seed: number): number {
  const ix = Math.floor(x * 13.73) | 0;
  const iz = Math.floor(z * 13.73) | 0;
  return hash2D(ix, iz, seed);
}

/** Deterministic gradient selector index in [0, 11]. */
function gradIndex(ix: number, iz: number, seed: number): number {
  let h = (Math.imul(ix | 0, 0x27d4eb2d) ^ Math.imul(iz | 0, 0x165667b1) ^ Math.imul(seed | 0, 0x9e3779b9)) | 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = h ^ (h >>> 13);
  return ((h >>> 0) % 12);
}

/**
 * 2D Simplex gradient noise returning approximately [-1, 1].
 * Evaluated directly in global coordinates without large permutation tables so every
 * worker and frame is stateless and perfectly deterministic for any seed.
 */
export function simplex2D(x: number, y: number, seed: number): number {
  const s = (x + y) * F2;
  const i = Math.floor(x + s);
  const j = Math.floor(y + s);
  const t = (i + j) * G2;
  const x0 = x - (i - t);
  const y0 = y - (j - t);

  const i1 = x0 > y0 ? 1 : 0;
  const j1 = x0 > y0 ? 0 : 1;

  const x1 = x0 - i1 + G2;
  const y1 = y0 - j1 + G2;
  const x2 = x0 - 1.0 + 2.0 * G2;
  const y2 = y0 - 1.0 + 2.0 * G2;

  let n0 = 0;
  let n1 = 0;
  let n2 = 0;

  let t0 = 0.5 - x0 * x0 - y0 * y0;
  if (t0 > 0) {
    t0 *= t0;
    const g = GRAD3[gradIndex(i, j, seed)];
    n0 = t0 * t0 * (g[0] * x0 + g[1] * y0);
  }

  let t1 = 0.5 - x1 * x1 - y1 * y1;
  if (t1 > 0) {
    t1 *= t1;
    const g = GRAD3[gradIndex(i + i1, j + j1, seed)];
    n1 = t1 * t1 * (g[0] * x1 + g[1] * y1);
  }

  let t2 = 0.5 - x2 * x2 - y2 * y2;
  if (t2 > 0) {
    t2 *= t2;
    const g = GRAD3[gradIndex(i + 1, j + 1, seed)];
    n2 = t2 * t2 * (g[0] * x2 + g[1] * y2);
  }

  return 70.0 * (n0 + n1 + n2);
}

/** Normalized fBM returning approximately [-1, 1]. */
export function fbm2D(
  x: number,
  y: number,
  seed: number,
  octaves: number,
  lacunarity = 2.04,
  gain = 0.5,
): number {
  let value = 0;
  let amplitude = 1;
  let frequency = 1;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    value += amplitude * simplex2D(x * frequency, y * frequency, (seed + o * 7919) | 0);
    norm += amplitude;
    amplitude *= gain;
    frequency *= lacunarity;
  }
  return value / (norm || 1);
}

/**
 * Ridged multifractal noise returning [0, 1].
 * Sharpens mountain crests and natural ridge spines.
 */
export function ridged2D(
  x: number,
  y: number,
  seed: number,
  octaves: number,
  lacunarity = 2.12,
  gain = 0.52,
): number {
  let value = 0;
  let amplitude = 1;
  let frequency = 1;
  let weight = 1;
  let norm = 0;

  for (let o = 0; o < octaves; o++) {
    let n = 1.0 - Math.abs(simplex2D(x * frequency, y * frequency, (seed + 131 + o * 6151) | 0));
    n = n * n;
    n *= weight;
    weight = clamp01(n * 1.85);
    value += n * amplitude;
    norm += amplitude;
    amplitude *= gain;
    frequency *= lacunarity;
  }
  return clamp01(value / (norm || 1));
}

export function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0 || 1e-6));
  return t * t * (3 - 2 * t);
}

export function smootherstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0 || 1e-6));
  return t * t * t * (t * (t * 6 - 15) + 10);
}
