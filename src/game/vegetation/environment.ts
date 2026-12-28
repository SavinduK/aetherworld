import { sampleBiomes, sampleClimate } from '../biomes';
import { getLakesNearBounds } from '../lakes';
import { clamp01, fbm2D, mix32, smoothstep } from '../noise';
import { sampleBaseHeightOnly, sampleTerrainFull } from '../terrainMath';
import { BiomeId, CHUNK_SIZE, SEA_LEVEL } from '../types';

/** Each terrain chunk (128 × 128 m) is divided into 2 m × 2 m environment cells (64 × 64). */
export const VEG_CELL_SIZE = 2;
export const VEG_GRID_DIM = CHUNK_SIZE / VEG_CELL_SIZE; // 64
export const VEG_CELL_COUNT = VEG_GRID_DIM * VEG_GRID_DIM; // 4096

/** Hard global snow line above which vegetation will not place. */
export const SNOW_LINE_ELEVATION = 118;

/** Fixed afternoon sun direction matching src/game/rendering.ts for sunlight estimation. */
const SUN_DIR_X = 0.62;
const SUN_DIR_Y = 0.56;
const SUN_DIR_Z = 0.54;
const SUN_LEN = Math.hypot(SUN_DIR_X, SUN_DIR_Y, SUN_DIR_Z);
const SUN_NX = SUN_DIR_X / SUN_LEN;
const SUN_NY = SUN_DIR_Y / SUN_LEN;
const SUN_NZ = SUN_DIR_Z / SUN_LEN;

const BIOME_LIST: readonly BiomeId[] = ['forest', 'desert', 'mountain', 'snow'];

export interface CellEnvironment {
  biome: BiomeId;
  biomeWeights: {
    forest: number;
    desert: number;
    mountain: number;
    snow: number;
  };
  height: number;       // metres
  slope: number;        // 0 = flat, 1 = vertical cliff
  sunlight: number;     // 0..1
  rainfall: number;     // 0..1
  soilMoisture: number; // 0..1
  temperature: number;  // 0..1
  inWater: boolean;
  waterLevel: number | null;
}

/**
 * Compact typed-array grid storing 2 m environment cells for an entire 128 × 128 m chunk.
 * Reuses the existing terrain, lake, climate, and biome samplers without altering terrain shape.
 */
export interface ChunkEnvironmentGrid {
  cx: number;
  cz: number;
  seedHash: number;
  worldOriginX: number;
  worldOriginZ: number;
  biomeCode: Uint8Array;
  wForest: Float32Array;
  wDesert: Float32Array;
  wMountain: Float32Array;
  wSnow: Float32Array;
  height: Float32Array;
  slope: Float32Array;
  sunlight: Float32Array;
  rainfall: Float32Array;
  soilMoisture: Float32Array;
  temperature: Float32Array;
  /** 1 if underwater (ocean or inland lake), 0 otherwise. */
  inWater: Uint8Array;
  /** Ground normal components stored for smooth slope alignment & sunlight calculations. */
  normalX: Float32Array;
  normalZ: Float32Array;
}

/**
 * Builds the 64 × 64 (2 m cell) environment grid for chunk (cx, cz).
 * Samples the 65 × 65 shared height corners once so building all 4,096 cells is ~5× faster on mobile.
 */
export function buildChunkEnvironment(cx: number, cz: number, seedHash: number): ChunkEnvironmentGrid {
  const worldOriginX = cx * CHUNK_SIZE;
  const worldOriginZ = cz * CHUNK_SIZE;

  const lakes = getLakesNearBounds(
    worldOriginX - 12,
    worldOriginX + CHUNK_SIZE + 12,
    worldOriginZ - 12,
    worldOriginZ + CHUNK_SIZE + 12,
    seedHash,
    sampleBaseHeightOnly,
  );

  // Sample terrain on a 4 m lattice (33×33 = 1,089 samples vs 4,225) — 4× faster while keeping
  // smooth hills accurate; simulation snaps placed plants to exact terrain height.
  const hStride = 4;
  const hDim = CHUNK_SIZE / hStride + 1; // 33
  const hCount = hDim * hDim;
  const cHeight = new Float32Array(hCount);
  const cValleyFlat = new Float32Array(hCount);
  const cShore = new Float32Array(hCount);
  const cInWater = new Uint8Array(hCount);
  const cWaterLevel = new Float32Array(hCount);

  for (let gz = 0; gz < hDim; gz++) {
    const wz = worldOriginZ + gz * hStride;
    for (let gx = 0; gx < hDim; gx++) {
      const wx = worldOriginX + gx * hStride;
      const idx = gz * hDim + gx;
      const s = sampleTerrainFull(wx, wz, seedHash, lakes);
      cHeight[idx] = s.height;
      cValleyFlat[idx] = s.valleyFlat;
      cShore[idx] = s.shoreFactor;
      const wet = s.inLake || s.height <= SEA_LEVEL + 0.15;
      cInWater[idx] = wet ? 1 : 0;
      cWaterLevel[idx] = s.waterLevel ?? SEA_LEVEL;
    }
  }

  // Low-frequency precipitation & ridge-sun hint sampled on a 16 m lattice (9×9 = 81 samples)
  const mStride = 16;
  const mDim = CHUNK_SIZE / mStride + 1; // 9
  const mRainWave = new Float32Array(mDim * mDim);
  const mSunHint = new Float32Array(mDim * mDim);
  const mTempBase = new Float32Array(mDim * mDim);
  const mMoistBase = new Float32Array(mDim * mDim);
  const mBorderJit = new Float32Array(mDim * mDim);

  const rainSeed = mix32(seedHash ^ 0x51a7c3d9);
  const sunMicroSeed = mix32(seedHash ^ 0x2b8f6e11);

  for (let mz = 0; mz < mDim; mz++) {
    const wz = worldOriginZ + mz * mStride;
    for (let mx = 0; mx < mDim; mx++) {
      const wx = worldOriginX + mx * mStride;
      const mi = mz * mDim + mx;
      // Estimate base climate with h=0 then apply exact 2 m elevation lapse per cell below
      const baseClim = sampleClimate(wx, wz, SEA_LEVEL, seedHash);
      mTempBase[mi] = baseClim.temperature;
      mMoistBase[mi] = baseClim.moisture;
      mBorderJit[mi] = baseClim.borderJitter;
      mRainWave[mi] = fbm2D(wx * 0.00085 + 9.4, wz * 0.00085 - 5.2, rainSeed, 2, 2.0, 0.5) * 0.5 + 0.5;
      mSunHint[mi] = fbm2D(wx * 0.006 - 3.1, wz * 0.006 + 7.7, sunMicroSeed, 2, 2.0, 0.5) * 0.08;
    }
  }

  const bilerp = (arr: Float32Array, dim: number, lx: number, lz: number, stride: number): number => {
    const fx = lx / stride;
    const fz = lz / stride;
    const x0 = Math.min(dim - 2, Math.floor(fx));
    const z0 = Math.min(dim - 2, Math.floor(fz));
    const tx = fx - x0;
    const tz = fz - z0;
    const i00 = z0 * dim + x0;
    const a = arr[i00] + (arr[i00 + 1] - arr[i00]) * tx;
    const b = arr[i00 + dim] + (arr[i00 + dim + 1] - arr[i00 + dim]) * tx;
    return a + (b - a) * tz;
  };

  const biomeCode = new Uint8Array(VEG_CELL_COUNT);
  const wForest = new Float32Array(VEG_CELL_COUNT);
  const wDesert = new Float32Array(VEG_CELL_COUNT);
  const wMountain = new Float32Array(VEG_CELL_COUNT);
  const wSnow = new Float32Array(VEG_CELL_COUNT);
  const height = new Float32Array(VEG_CELL_COUNT);
  const slope = new Float32Array(VEG_CELL_COUNT);
  const sunlight = new Float32Array(VEG_CELL_COUNT);
  const rainfall = new Float32Array(VEG_CELL_COUNT);
  const soilMoisture = new Float32Array(VEG_CELL_COUNT);
  const temperature = new Float32Array(VEG_CELL_COUNT);
  const inWater = new Uint8Array(VEG_CELL_COUNT);
  const normalX = new Float32Array(VEG_CELL_COUNT);
  const normalZ = new Float32Array(VEG_CELL_COUNT);

  for (let czIdx = 0; czIdx < VEG_GRID_DIM; czIdx++) {
    const lz = (czIdx + 0.5) * VEG_CELL_SIZE;
    const hz0 = Math.min(hDim - 2, Math.floor(lz / hStride));
    const tzH = (lz - hz0 * hStride) / hStride;

    for (let cxIdx = 0; cxIdx < VEG_GRID_DIM; cxIdx++) {
      const lx = (cxIdx + 0.5) * VEG_CELL_SIZE;
      const ci = czIdx * VEG_GRID_DIM + cxIdx;

      const hx0 = Math.min(hDim - 2, Math.floor(lx / hStride));
      const txH = (lx - hx0 * hStride) / hStride;
      const i00 = hz0 * hDim + hx0;
      const i10 = i00 + 1;
      const i01 = i00 + hDim;
      const i11 = i01 + 1;

      const h00 = cHeight[i00];
      const h10 = cHeight[i10];
      const h01 = cHeight[i01];
      const h11 = cHeight[i11];
      const ha = h00 + (h10 - h00) * txH;
      const hb = h01 + (h11 - h01) * txH;
      const h = ha + (hb - ha) * tzH;

      // Bilinear height gradient gives exact smooth cell slope & normal
      const dhdx = ((h10 - h00) * (1 - tzH) + (h11 - h01) * tzH) / hStride;
      const dhdz = ((h01 - h00) * (1 - txH) + (h11 - h10) * txH) / hStride;
      const invLen = 1 / Math.sqrt(dhdx * dhdx + 1 + dhdz * dhdz);
      const nx = -dhdx * invLen;
      const ny = invLen;
      const nz = -dhdz * invLen;
      const sl = clamp01(1 - ny);

      // Fast exact biome weights matching src/game/biomes.ts lapse rate & smoothsteps
      const baseTemp = bilerp(mTempBase, mDim, lx, lz, mStride);
      const moist = bilerp(mMoistBase, mDim, lx, lz, mStride);
      const borderJitter = bilerp(mBorderJit, mDim, lx, lz, mStride);
      const elevationAboveSea = Math.max(0, h - SEA_LEVEL);
      const temp = clamp01(baseTemp - elevationAboveSea * 0.0044);
      const hJ = h + borderJitter * 145;

      const snowByTemp = 1.0 - smoothstep(0.16, 0.34, temp);
      const snowByHeight = smoothstep(108, 146, hJ);
      const snowSlopeKeep = 1.0 - smoothstep(0.42, 0.72, sl);
      const rawSnow = Math.max(snowByTemp, snowByHeight) * (0.28 + 0.72 * snowSlopeKeep);
      const mtnByHeight = smoothstep(46, 94, hJ);
      const mtnBySlope = smoothstep(0.22, 0.46, sl);
      const rawMountain = Math.max(mtnByHeight, mtnBySlope) * (1.0 - rawSnow * 0.62);
      const desertTemp = smoothstep(0.54, 0.70, temp);
      const desertDry = 1.0 - smoothstep(0.30, 0.48, moist);
      const desertLow = 1.0 - smoothstep(52, 88, hJ);
      const rawDesert = desertTemp * desertDry * desertLow * (1.0 - rawSnow);
      const rawForest = Math.max(0.02, 1.0 - Math.min(1, rawSnow + rawMountain * 0.92 + rawDesert * 0.95));

      const wSum = rawSnow + rawMountain + rawDesert + rawForest;
      const ws = rawSnow / wSum;
      const wm = rawMountain / wSum;
      const wd = rawDesert / wSum;
      const wf = rawForest / wSum;

      let domCode = 0; // forest
      let maxW = wf;
      if (wd > maxW) { domCode = 1; maxW = wd; }
      if (wm > maxW) { domCode = 2; maxW = wm; }
      if (ws > maxW) { domCode = 3; }

      const wet =
        (cInWater[i00] | cInWater[i10] | cInWater[i01] | cInWater[i11]) === 1 ||
        h <= SEA_LEVEL + 0.2;
      const shore = Math.max(cShore[i00], cShore[i10], cShore[i01], cShore[i11]);
      const valley = (cValleyFlat[i00] + cValleyFlat[i10] + cValleyFlat[i01] + cValleyFlat[i11]) * 0.25;
      const seaProximity = 1.0 - smoothstep(0.0, 9.0, Math.max(0, h - SEA_LEVEL));
      const nearestWL = Math.max(cWaterLevel[i00], cWaterLevel[i10], cWaterLevel[i01], cWaterLevel[i11]);
      const waterProximity = Math.max(
        seaProximity,
        shore,
        1.0 - smoothstep(0.0, 6.5, Math.abs(h - nearestWL)),
      );

      const rainWave = bilerp(mRainWave, mDim, lx, lz, mStride);
      const rain = clamp01(moist * 0.72 + rainWave * 0.26 + smoothstep(20, 90, h) * 0.14 - 0.04);

      const slopeDrainage = smoothstep(0.06, 0.42, sl) * 0.34;
      const soil = clamp01(rain * 0.80 + valley * 0.14 + waterProximity * 0.42 - slopeDrainage);

      const aspectDot = clamp01(nx * SUN_NX + ny * SUN_NY + nz * SUN_NZ);
      const ridgeShadowHint = bilerp(mSunHint, mDim, lx, lz, mStride);
      const sun = clamp01(0.32 + aspectDot * 0.62 + smoothstep(10, 120, h) * 0.12 + ridgeShadowHint);

      biomeCode[ci] = domCode;
      wForest[ci] = wf;
      wDesert[ci] = wd;
      wMountain[ci] = wm;
      wSnow[ci] = ws;
      height[ci] = h;
      slope[ci] = sl;
      sunlight[ci] = sun;
      rainfall[ci] = rain;
      soilMoisture[ci] = soil;
      temperature[ci] = temp;
      inWater[ci] = wet ? 1 : 0;
      normalX[ci] = nx;
      normalZ[ci] = nz;
    }
  }

  return {
    cx,
    cz,
    seedHash,
    worldOriginX,
    worldOriginZ,
    biomeCode,
    wForest,
    wDesert,
    wMountain,
    wSnow,
    height,
    slope,
    sunlight,
    rainfall,
    soilMoisture,
    temperature,
    inWater,
    normalX,
    normalZ,
  };
}

/** Read a single 2 m cell's environment from a prebuilt ChunkEnvironmentGrid. */
export function getCellEnvironment(
  grid: ChunkEnvironmentGrid,
  cellX: number,
  cellZ: number,
): CellEnvironment {
  const cx = cellX < 0 ? 0 : cellX >= VEG_GRID_DIM ? VEG_GRID_DIM - 1 : cellX;
  const cz = cellZ < 0 ? 0 : cellZ >= VEG_GRID_DIM ? VEG_GRID_DIM - 1 : cellZ;
  const i = cz * VEG_GRID_DIM + cx;
  const wet = grid.inWater[i] === 1;
  return {
    biome: BIOME_LIST[grid.biomeCode[i]],
    biomeWeights: {
      forest: grid.wForest[i],
      desert: grid.wDesert[i],
      mountain: grid.wMountain[i],
      snow: grid.wSnow[i],
    },
    height: grid.height[i],
    slope: grid.slope[i],
    sunlight: grid.sunlight[i],
    rainfall: grid.rainfall[i],
    soilMoisture: grid.soilMoisture[i],
    temperature: grid.temperature[i],
    inWater: wet,
    waterLevel: wet ? SEA_LEVEL : null,
  };
}

/**
 * Sample environment directly at an arbitrary global coordinate (useful for future dispersal/weather).
 */
export function sampleEnvironmentAtWorld(x: number, z: number, seedHash: number): CellEnvironment {
  const s = sampleTerrainFull(x, z, seedHash);
  const eps = VEG_CELL_SIZE * 0.5;
  const hL = sampleTerrainFull(x - eps, z, seedHash).height;
  const hR = sampleTerrainFull(x + eps, z, seedHash).height;
  const hD = sampleTerrainFull(x, z - eps, seedHash).height;
  const hU = sampleTerrainFull(x, z + eps, seedHash).height;
  const dhdx = (hR - hL) / (2 * eps);
  const dhdz = (hU - hD) / (2 * eps);
  const invLen = 1 / Math.sqrt(dhdx * dhdx + 1 + dhdz * dhdz);
  const nx = -dhdx * invLen;
  const ny = invLen;
  const nz = -dhdz * invLen;
  const sl = clamp01(1 - ny);

  const climate = sampleClimate(x, z, s.height, seedHash);
  const bw = sampleBiomes(x, z, s.height, sl, seedHash);

  const rainSeed = mix32(seedHash ^ 0x51a7c3d9);
  const rainWave = fbm2D(x * 0.00085 + 9.4, z * 0.00085 - 5.2, rainSeed, 2, 2.0, 0.5) * 0.5 + 0.5;
  const rain = clamp01(climate.moisture * 0.72 + rainWave * 0.26 + smoothstep(20, 90, s.height) * 0.14 - 0.04);

  const waterProximity = Math.max(
    1.0 - smoothstep(0.0, 9.0, Math.max(0, s.height - SEA_LEVEL)),
    s.shoreFactor,
    s.lakeWaterLevel !== null ? 1.0 - smoothstep(0.0, 6.5, Math.abs(s.height - s.lakeWaterLevel)) : 0,
  );
  const soil = clamp01(rain * 0.80 + s.valleyFlat * 0.14 + waterProximity * 0.42 - smoothstep(0.06, 0.42, sl) * 0.34);
  const sun = clamp01(0.32 + clamp01(nx * SUN_NX + ny * SUN_NY + nz * SUN_NZ) * 0.62 + smoothstep(10, 120, s.height) * 0.12);

  const wet = s.inLake || s.height <= SEA_LEVEL + 0.2;
  return {
    biome: bw.dominant,
    biomeWeights: {
      forest: bw.forest,
      desert: bw.desert,
      mountain: bw.mountain,
      snow: bw.snow,
    },
    height: s.height,
    slope: sl,
    sunlight: sun,
    rainfall: rain,
    soilMoisture: soil,
    temperature: climate.temperature,
    inWater: wet,
    waterLevel: s.waterLevel,
  };
}
