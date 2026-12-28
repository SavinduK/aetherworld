import { applyLakesToHeight, getLakesNearBounds } from './lakes';
import { clamp01, fbm2D, mix32, ridged2D, simplex2D, smoothstep } from './noise';
import { sampleRiver } from './rivers';
import { LakeBasin, SEA_LEVEL } from './types';

/**
 * Pure global-coordinate heightfield generator.
 * Frequencies match the specification:
 *  - Continents: ~0.0004
 *  - Hills & valleys (fBM): ~0.004
 *  - Mountains (ridged noise): ~0.0015, gated by separate low-frequency mask, peaks up to 220 m
 *  - Detail: ~0.03 (small amplitude)
 */
export function sampleBaseTerrain(
  x: number,
  z: number,
  seedHash: number,
): { height: number; continent: number; mountainMask: number; valleyFlat: number } {
  const sCont = mix32(seedHash ^ 0x1a2b3c4d);
  const sHills = mix32(seedHash ^ 0x5e6f7081);
  const sMtnMask = mix32(seedHash ^ 0x92a3b4c5);
  const sMtn = mix32(seedHash ^ 0xd6e7f809);
  const sDetail = mix32(seedHash ^ 0x31415927);
  const sWarp = mix32(seedHash ^ 0x27182818);

  // Subtle low-frequency domain warp keeps coastlines and valleys organic
  const wx = x + simplex2D(x * 0.00055, z * 0.00055, sWarp) * 95;
  const wz = z + simplex2D(x * 0.00055 + 31.7, z * 0.00055 - 18.3, sWarp + 11) * 95;

  // 1. Continents (~0.0004)
  const contRaw = fbm2D(wx * 0.0004, wz * 0.0004, sCont, 3, 2.0, 0.48);
  // Slight coastal bias so broad land masses, bays, and oceans all appear naturally
  const continent = contRaw + 0.14;

  // Convert continental noise to smooth seabed -> sandy beach shelf -> upland plain
  let baseHeight: number;
  if (continent < 0) {
    // Ocean floor curving smoothly down to ~-30m
    baseHeight = -Math.pow(Math.abs(continent) * 1.65, 1.18) * 28.0;
  } else {
    // Gentle sandy coastal rise and broad rolling interior plains (0..38 m)
    baseHeight = Math.pow(continent * 1.25, 1.12) * 32.0;
  }

  // 2. Broad valley & flat meadow mask (future campable areas and wildlife clearings)
  const meadowNoise = fbm2D(x * 0.0011, z * 0.0011, sMtnMask + 53, 2, 2.0, 0.5);
  const landMask = smoothstep(-0.04, 0.14, continent);
  const valleyFlat = smoothstep(-0.15, 0.48, meadowNoise) * landMask;

  // 3. Hills and valleys: smooth rolling fractal noise (~0.0036)
  const hillsRaw = fbm2D(x * 0.0036, z * 0.0036, sHills, 4, 2.0, 0.48);
  const hillAmp = (17.5 - valleyFlat * 11.0) * smoothstep(-0.18, 0.18, continent);
  const hills = hillsRaw * hillAmp;

  // 4. Mountains: blend broad smooth alpine domes with gentle ridged crests (peaks up to ~215 m)
  const mtnMaskNoise = fbm2D(wx * 0.00058 + 7.4, wz * 0.00058 - 4.2, sMtnMask, 3, 2.0, 0.5);
  // Keep mountains well inland from coastlines and suppress them in flat meadow valleys
  const inlandGate = smoothstep(0.06, 0.28, continent);
  const mountainMask = smoothstep(0.08, 0.56, mtnMaskNoise) * inlandGate * (1.0 - valleyFlat * 0.65);

  const broadDome = fbm2D(x * 0.00125 + 19.3, z * 0.00125 - 11.7, sMtn + 73, 4, 1.98, 0.48) * 0.5 + 0.5;
  const ridged = ridged2D(x * 0.00135, z * 0.00135, sMtn, 4, 1.98, 0.46);
  // Gentle shaping gives majestic flowing mountain silhouettes without razor-sharp sawtooth spikes
  const softRidge = Math.pow(ridged, 1.15);
  const mtnShape = broadDome * 0.54 + softRidge * 0.52;
  const mountains = Math.pow(mtnShape, 1.24) * mountainMask * 190.0;

  // 5. Gentle low-alias surface undulation (~0.018) so close hills stay organic without Nyquist spikes
  const detailRaw = fbm2D(x * 0.018, z * 0.018, sDetail, 2, 1.95, 0.45);
  const microRaw = simplex2D(x * 0.009 + 11.4, z * 0.009 - 5.2, sDetail + 41);
  const detailAmp = 0.28 + mountainMask * 0.58;
  const microAmp = (0.45 + mountainMask * 0.65) * smoothstep(-0.1, 0.15, continent);
  const detail = detailRaw * detailAmp + microRaw * microAmp;

  let height = baseHeight + hills + mountains + detail;

  // Gently terrace broad meadow floors slightly above sea level for clean storybook flats
  if (height > 2.5 && height < 24 && valleyFlat > 0.45 && mountainMask < 0.08) {
    const targetFlat = 7.5 + (height - 2.5) * 0.34;
    const flatStrength = smoothstep(0.45, 0.85, valleyFlat) * (1.0 - smoothstep(14, 24, height));
    height = height * (1 - flatStrength * 0.52) + targetFlat * (flatStrength * 0.52);
  }

  // Soft coastal beach shelf smoothing between -3m and +3.6m so beaches feel wide and welcoming
  const beachBand = 1.0 - smoothstep(0.0, 1.0, Math.abs(height - 0.8) / 4.2);
  if (beachBand > 0 && mountainMask < 0.15) {
    const gentleShore = Math.max(-3.0, Math.min(3.5, height * 0.68));
    height = height * (1 - beachBand * 0.38) + gentleShore * (beachBand * 0.38);
  }

  // Clamp peak ceiling gracefully at ~220 m
  if (height > 220) {
    height = 220 - Math.exp(-(height - 220) * 0.05) * 0.5 + 0.5;
  }

  return { height, continent, mountainMask, valleyFlat };
}

/** Fast bare height function passed into lake elevation probes (avoids circular recursion). */
export function sampleBaseHeightOnly(x: number, z: number, seedHash: number): number {
  return sampleBaseTerrain(x, z, seedHash).height;
}

export interface TerrainSample {
  height: number;
  baseHeight: number;
  continent: number;
  mountainMask: number;
  valleyFlat: number;
  inLake: boolean;
  lakeWaterLevel: number | null;
  shoreFactor: number;
  waterLevel: number | null;
}

/**
 * Full terrain sampler including inland lake basins (with rims and fixed water level)
 * and the reserved future river carving hook.
 */
export function sampleTerrainFull(
  x: number,
  z: number,
  seedHash: number,
  precomputedLakes?: readonly LakeBasin[],
): TerrainSample {
  const base = sampleBaseTerrain(x, z, seedHash);
  const lakes = precomputedLakes ?? getLakesNearBounds(x, x, z, z, seedHash, sampleBaseHeightOnly);
  const lakeResult = applyLakesToHeight(x, z, base.height, lakes);

  // Reserved river hook (currently zero carve / null water level)
  const river = sampleRiver(x, z, seedHash);
  const height = lakeResult.height - river.carveDepth;

  let waterLevel: number | null = null;
  if (lakeResult.inWater && lakeResult.lakeWaterLevel !== null) {
    waterLevel = lakeResult.lakeWaterLevel;
  } else if (river.waterLevel !== null && height < river.waterLevel) {
    waterLevel = river.waterLevel;
  } else if (height < SEA_LEVEL) {
    waterLevel = SEA_LEVEL;
  }

  return {
    height,
    baseHeight: base.height,
    continent: base.continent,
    mountainMask: base.mountainMask,
    valleyFlat: base.valleyFlat,
    inLake: lakeResult.inWater,
    lakeWaterLevel: lakeResult.lakeWaterLevel,
    shoreFactor: lakeResult.shoreFactor,
    waterLevel,
  };
}

/** Fast height-only wrapper for player ground following and slope probing. */
export function sampleHeight(x: number, z: number, seedHash: number): number {
  return sampleTerrainFull(x, z, seedHash).height;
}

/** Finite-difference surface slope magnitude (0 = flat, 1 = vertical cliff). */
export function sampleSlope(
  x: number,
  z: number,
  seedHash: number,
  eps = 2.0,
  precomputedLakes?: readonly LakeBasin[],
): number {
  const hL = sampleTerrainFull(x - eps, z, seedHash, precomputedLakes).height;
  const hR = sampleTerrainFull(x + eps, z, seedHash, precomputedLakes).height;
  const hD = sampleTerrainFull(x, z - eps, seedHash, precomputedLakes).height;
  const hU = sampleTerrainFull(x, z + eps, seedHash, precomputedLakes).height;
  const dx = (hR - hL) / (2 * eps);
  const dz = (hU - hD) / (2 * eps);
  const ny = 1 / Math.sqrt(dx * dx + 1 + dz * dz);
  return clamp01(1 - ny);
}

/**
 * Deterministically find a scenic dry starting location near (0, 0) for any seed.
 * Prefers gentle rolling meadows between 7m and 28m overlooking varied terrain & water.
 */
export function findScenicSpawn(seedHash: number): { x: number; z: number; y: number } {
  let bestX = 0;
  let bestZ = 0;
  let bestY = 12;
  let bestScore = -Infinity;

  // Spiral scan out to ~960 m in 48 m increments
  const step = 48;
  for (let ring = 0; ring <= 20; ring++) {
    const count = ring === 0 ? 1 : ring * 8;
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2;
      const dist = ring * step;
      const x = Math.round(Math.cos(angle) * dist);
      const z = Math.round(Math.sin(angle) * dist);
      const sample = sampleTerrainFull(x, z, seedHash);

      if (sample.height < 6.5 || sample.height > 36 || sample.inLake) continue;
      const slope = sampleSlope(x, z, seedHash, 4.0);
      if (slope > 0.14) continue;

      // Measure surrounding elevation variance so spawn looks out over hills/peaks/water
      const hN = sampleHeight(x, z - 160, seedHash);
      const hS = sampleHeight(x, z + 160, seedHash);
      const hE = sampleHeight(x + 160, z, seedHash);
      const hW = sampleHeight(x - 160, z, seedHash);
      const nearWater = (hN < 1 || hS < 1 || hE < 1 || hW < 1) ? 14 : 0;
      const hasVista = Math.max(hN, hS, hE, hW) - sample.height;
      const score =
        nearWater +
        Math.min(hasVista, 85) * 0.45 +
        (sample.valleyFlat * 8) -
        ring * 0.9 -
        slope * 45;

      if (score > bestScore) {
        bestScore = score;
        bestX = x;
        bestZ = z;
        bestY = sample.height;
      }
    }
    if (bestScore > 32 && ring >= 4) break;
  }

  // Fallback check if entire region is deep ocean
  if (bestScore === -Infinity) {
    const h0 = Math.max(SEA_LEVEL + 4, sampleHeight(0, 0, seedHash));
    return { x: 0, z: 0, y: h0 };
  }

  return { x: bestX, z: bestZ, y: bestY };
}
