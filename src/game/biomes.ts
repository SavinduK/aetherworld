import { clamp01, fbm2D, lerp, mix32, simplex2D, smoothstep } from './noise';
import { BiomeId, BiomeWeights, SEA_LEVEL } from './types';

export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

/**
 * Sample raw continuous temperature [0..1] and moisture [0..1] at global coordinates.
 * Temperature decreases steadily with elevation (lapse rate) and adds slight organic wobble.
 */
export function sampleClimate(
  x: number,
  z: number,
  height: number,
  seedHash: number,
): { temperature: number; moisture: number; borderJitter: number } {
  const sTemp = mix32(seedHash ^ 0x77112233);
  const sMoist = mix32(seedHash ^ 0x44556677);
  const sJitter = mix32(seedHash ^ 0x8899aabb);

  // Broad climate bands spanning ~1.4–2.4 km
  const tempBase = fbm2D(x * 0.00058 + 13.1, z * 0.00058 - 7.9, sTemp, 3, 2.0, 0.5) * 0.5 + 0.5;
  const moistBase = fbm2D(x * 0.00068 - 21.4, z * 0.00068 + 19.3, sMoist, 3, 2.0, 0.5) * 0.5 + 0.5;
  const borderJitter = simplex2D(x * 0.0045, z * 0.0045, sJitter) * 0.065;

  // Height lapse rate: cooling steadily as altitude rises toward alpine snowlines
  const elevationAboveSea = Math.max(0, height - SEA_LEVEL);
  const lapse = elevationAboveSea * 0.0044;

  const temperature = clamp01(tempBase * 1.12 - 0.04 - lapse + borderJitter * 0.45);
  const moisture = clamp01(moistBase * 1.15 - 0.06 - borderJitter * 0.35);

  return { temperature, moisture, borderJitter };
}

/**
 * Compute continuous blended biome weights so borders are gradual and slightly irregular.
 * Rules:
 *  - Snow: cold or very high
 *  - Mountain: high or steep
 *  - Desert: hot and dry
 *  - Forest: everything else
 */
export function sampleBiomes(
  x: number,
  z: number,
  height: number,
  slope: number,
  seedHash: number,
): BiomeWeights {
  const { temperature, moisture, borderJitter } = sampleClimate(x, z, height, seedHash);
  const hJ = height + borderJitter * 145;

  // Snow weight: cold temperature or very high elevation
  const snowByTemp = 1.0 - smoothstep(0.16, 0.34, temperature);
  const snowByHeight = smoothstep(108, 146, hJ);
  // Steep sheer cliffs shed snow so rock strata peek through dramatic peaks
  const snowSlopeKeep = 1.0 - smoothstep(0.42, 0.72, slope);
  const rawSnow = Math.max(snowByTemp, snowByHeight) * (0.28 + 0.72 * snowSlopeKeep);

  // Mountain weight: high elevation or steep slope
  const mtnByHeight = smoothstep(46, 94, hJ);
  const mtnBySlope = smoothstep(0.22, 0.46, slope);
  const rawMountain = Math.max(mtnByHeight, mtnBySlope) * (1.0 - rawSnow * 0.62);

  // Desert weight: hot and dry (and not too steep or alpine)
  const desertTemp = smoothstep(0.54, 0.70, temperature);
  const desertDry = 1.0 - smoothstep(0.30, 0.48, moisture);
  const desertLow = 1.0 - smoothstep(52, 88, hJ);
  const rawDesert = desertTemp * desertDry * desertLow * (1.0 - rawSnow);

  // Forest gets everything else smoothly
  const rawForest = Math.max(0.02, 1.0 - Math.min(1, rawSnow + rawMountain * 0.92 + rawDesert * 0.95));

  const sum = rawSnow + rawMountain + rawDesert + rawForest;
  const snow = rawSnow / sum;
  const mountain = rawMountain / sum;
  const desert = rawDesert / sum;
  const forest = rawForest / sum;

  let dominant: BiomeId = 'forest';
  let maxW = forest;
  if (desert > maxW) {
    dominant = 'desert';
    maxW = desert;
  }
  if (mountain > maxW) {
    dominant = 'mountain';
    maxW = mountain;
  }
  if (snow > maxW) {
    dominant = 'snow';
  }

  return {
    forest,
    desert,
    mountain,
    snow,
    dominant,
    temperature,
    moisture,
    tempCelsius: Math.round(lerp(-18, 38, temperature)),
  };
}

// Rich sunlit storybook palette constants (sRGB normalized 0..1 — calibrated for ACES + low fill)
const COL_FOREST_RICH: RgbColor = { r: 0.25, g: 0.47, b: 0.19 };
const COL_FOREST_MEADOW: RgbColor = { r: 0.36, g: 0.56, b: 0.22 };
const COL_FOREST_DEEP: RgbColor = { r: 0.17, g: 0.35, b: 0.16 };
const COL_FOREST_SOIL: RgbColor = { r: 0.45, g: 0.36, b: 0.24 };
const COL_FOREST_SOIL_DARK: RgbColor = { r: 0.33, g: 0.26, b: 0.17 };

const COL_DESERT_SAND: RgbColor = { r: 0.87, g: 0.72, b: 0.42 };
const COL_DESERT_WARM: RgbColor = { r: 0.79, g: 0.61, b: 0.32 };
const COL_DESERT_TERRA: RgbColor = { r: 0.67, g: 0.38, b: 0.25 };

const COL_MTN_GRASS: RgbColor = { r: 0.36, g: 0.49, b: 0.24 };
const COL_MTN_ROCK: RgbColor = { r: 0.48, g: 0.46, b: 0.41 };
const COL_MTN_ROCK_WARM: RgbColor = { r: 0.58, g: 0.53, b: 0.44 };

const COL_SNOW_BRIGHT: RgbColor = { r: 0.93, g: 0.95, b: 0.98 };
const COL_SNOW_SHADOW: RgbColor = { r: 0.68, g: 0.78, b: 0.90 };

const COL_BEACH_DRY: RgbColor = { r: 0.88, g: 0.78, b: 0.53 };
const COL_BEACH_WET: RgbColor = { r: 0.66, g: 0.55, b: 0.36 };
const COL_SEABED: RgbColor = { r: 0.36, g: 0.52, b: 0.48 };
const COL_LAKEBED: RgbColor = { r: 0.43, g: 0.48, b: 0.37 };

function mixCol(a: RgbColor, b: RgbColor, t: number, out: RgbColor): void {
  out.r = a.r + (b.r - a.r) * t;
  out.g = a.g + (b.g - a.g) * t;
  out.b = a.b + (b.b - a.b) * t;
}

/**
 * Compute linear RGB vertex color for a smooth-shaded terrain vertex.
 * Sampled smoothly in global coordinates with zero per-triangle hash jitter so
 * hills, meadows, soil patches, and alpine slopes blend continuously.
 */
export function computeFacetColor(
  cx: number,
  cy: number,
  cz: number,
  nx: number,
  ny: number,
  nz: number,
  seedHash: number,
  inLake: boolean,
  lakeWaterLevel: number | null,
  lakeShoreFactor: number,
  out: RgbColor,
): RgbColor {
  const slope = clamp01(1 - ny);
  const weights = sampleBiomes(cx, cz, cy, slope, seedHash);

  // Smooth multi-scale organic ground patches (soft rolling meadows, sunlit grass, earthy soil)
  const broadPatch = simplex2D(cx * 0.011, cz * 0.011, mix32(seedHash ^ 0x13579bdf)) * 0.5 + 0.5;
  const fineMottle = simplex2D(cx * 0.036, cz * 0.036, mix32(seedHash ^ 0x5f3759df)) * 0.5 + 0.5;
  const soilCluster = simplex2D(cx * 0.019 + 17.3, cz * 0.019 - 9.1, mix32(seedHash ^ 0x3c6ef372)) * 0.5 + 0.5;
  const rockNoise = simplex2D(cx * 0.022, cz * 0.022, mix32(seedHash ^ 0x2468ace0)) * 0.5 + 0.5;

  // Forest: silky deep emerald, meadow olive-green, and soft warm earth/soil patches
  const forestCol: RgbColor = { r: 0, g: 0, b: 0 };
  mixCol(COL_FOREST_DEEP, COL_FOREST_RICH, smoothstep(0.14, 0.74, weights.moisture), forestCol);
  mixCol(forestCol, COL_FOREST_MEADOW, smoothstep(0.32, 0.80, broadPatch * 0.72 + fineMottle * 0.28) * 0.68, forestCol);

  const soilTone: RgbColor = { r: 0, g: 0, b: 0 };
  mixCol(COL_FOREST_SOIL_DARK, COL_FOREST_SOIL, smoothstep(0.22, 0.82, fineMottle), soilTone);

  const soilPatch = Math.max(
    smoothstep(0.18, 0.36, slope) * 0.72,
    smoothstep(0.68, 0.90, soilCluster * 0.76 + fineMottle * 0.24) * (1.0 - weights.moisture * 0.35) * 0.55,
  );
  mixCol(forestCol, soilTone, clamp01(soilPatch), forestCol);

  // Desert: golden sand with warm dune shifts and soft terracotta rock on slopes
  const desertCol: RgbColor = { r: 0, g: 0, b: 0 };
  mixCol(COL_DESERT_SAND, COL_DESERT_WARM, smoothstep(0.22, 0.78, broadPatch * 0.72 + fineMottle * 0.28), desertCol);
  const terraMask = Math.max(
    smoothstep(0.16, 0.36, slope),
    smoothstep(0.68, 0.92, rockNoise) * 0.52,
  );
  mixCol(desertCol, COL_DESERT_TERRA, clamp01(terraMask), desertCol);

  // Mountain: olive grass blending gracefully into warm weathered limestone/taupe rock
  const mtnCol: RgbColor = { r: 0, g: 0, b: 0 };
  const rockBase: RgbColor = { r: 0, g: 0, b: 0 };
  mixCol(COL_MTN_ROCK, COL_MTN_ROCK_WARM, smoothstep(0.20, 0.80, rockNoise * 0.68 + broadPatch * 0.32), rockBase);
  const lowGround: RgbColor = { r: 0, g: 0, b: 0 };
  mixCol(COL_MTN_GRASS, COL_FOREST_SOIL, smoothstep(0.56, 0.88, soilCluster) * 0.45, lowGround);
  const rockFactor = clamp01(
    Math.max(
      smoothstep(0.16, 0.36, slope),
      smoothstep(54, 108, cy + (broadPatch - 0.5) * 18),
    ),
  );
  mixCol(lowGround, rockBase, rockFactor, mtnCol);

  // Snow: soft sunlit ivory-white with cool blue ambient tint on shaded slopes
  const snowCol: RgbColor = { r: 0, g: 0, b: 0 };
  const shadeBias = clamp01(0.5 - (nx * 0.62 + ny * 0.38 + nz * 0.54) * 0.52 + slope * 0.42);
  mixCol(COL_SNOW_BRIGHT, COL_SNOW_SHADOW, shadeBias * 0.70, snowCol);

  // Weighted biome blend
  out.r = forestCol.r * weights.forest + desertCol.r * weights.desert + mtnCol.r * weights.mountain + snowCol.r * weights.snow;
  out.g = forestCol.g * weights.forest + desertCol.g * weights.desert + mtnCol.g * weights.mountain + snowCol.g * weights.snow;
  out.b = forestCol.b * weights.forest + desertCol.b * weights.desert + mtnCol.b * weights.mountain + snowCol.b * weights.snow;

  // Coastlines & sandy beaches near sea level
  if (cy < 4.4 && weights.snow < 0.6) {
    const beachMask = (1.0 - smoothstep(1.2, 4.4 + (broadPatch - 0.5) * 1.4, cy)) * (1.0 - smoothstep(0.25, 0.55, slope));
    if (beachMask > 0.001) {
      const shoreCol: RgbColor = { r: 0, g: 0, b: 0 };
      if (cy >= SEA_LEVEL - 0.2) {
        mixCol(COL_BEACH_WET, COL_BEACH_DRY, smoothstep(SEA_LEVEL - 0.2, 1.35, cy), shoreCol);
      } else {
        mixCol(COL_SEABED, COL_BEACH_WET, smoothstep(-5.5, SEA_LEVEL - 0.2, cy), shoreCol);
      }
      mixCol(out, shoreCol, beachMask, out);
    }
  }

  // Inland lake sandy/pebble shore & lakebed tint
  if (inLake && lakeWaterLevel !== null) {
    const depth = lakeWaterLevel - cy;
    const bedCol: RgbColor = { r: 0, g: 0, b: 0 };
    mixCol(COL_BEACH_WET, COL_LAKEBED, smoothstep(0.4, 4.2, depth), bedCol);
    mixCol(out, bedCol, clamp01(0.75 + smoothstep(0.0, 2.0, depth) * 0.25), out);
  } else if (lakeShoreFactor > 0.01 && slope < 0.35) {
    const rimSand = lakeShoreFactor * (1.0 - smoothstep(0.18, 0.35, slope)) * 0.72;
    mixCol(out, COL_BEACH_DRY, rimSand, out);
  }

  // Subtle smooth organic luminance flow (no per-triangle mosaic jitter)
  const gentleTone = 0.96 + (broadPatch - 0.5) * 0.08 + (fineMottle - 0.5) * 0.04;
  out.r = clamp01(out.r * gentleTone);
  out.g = clamp01(out.g * gentleTone);
  out.b = clamp01(out.b * gentleTone);

  // Convert sRGB palette colors to linear working space for ACESFilmicToneMapping + correct sRGB output
  out.r = srgbToLinear(out.r);
  out.g = srgbToLinear(out.g);
  out.b = srgbToLinear(out.b);

  return out;
}

function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

/** Fast sRGB hex color for 2D debug map rendering. */
export function biomeDebugRgb(biome: BiomeId): [number, number, number] {
  switch (biome) {
    case 'forest': return [64, 134, 56];
    case 'desert': return [220, 178, 94];
    case 'mountain': return [132, 126, 116];
    case 'snow': return [236, 244, 252];
  }
}

/** LOD debug color (linear RGB) for visualizing 1 / 2 / 4 / 8 / 16 m spacing rings. */
export function getLodLinearColor(lod: number): RgbColor {
  switch (lod) {
    case 0: return { r: 0.05, g: 0.55, b: 0.30 }; // 1m Bright Mint
    case 1: return { r: 0.06, g: 0.45, b: 0.18 }; // 2m Emerald
    case 2: return { r: 0.06, g: 0.36, b: 0.65 }; // 4m Sky
    case 3: return { r: 0.72, g: 0.38, b: 0.05 }; // 8m Amber
    default: return { r: 0.62, g: 0.12, b: 0.22 }; // 16m Rose
  }
}
