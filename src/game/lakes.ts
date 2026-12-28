import { clamp01, hash2D, mix32, simplex2D, smoothstep } from './noise';
import { LakeBasin, SEA_LEVEL } from './types';

/** Macro-grid cell size in metres. Lakes are generated deterministically per cell. */
export const LAKE_CELL_SIZE = 512;

/**
 * Returns a deterministic inland lake basin for a macro-grid cell, or null if that cell
 * has no lake or fails the elevation check (must sit on dry land below high mountain crests).
 */
export function getLakeForCell(
  cellX: number,
  cellZ: number,
  seedHash: number,
  sampleBaseLandHeight: (x: number, z: number, seed: number) => number,
): LakeBasin | null {
  const lakeSeed = mix32(seedHash ^ 0x4b91e3a5);
  const spawnRoll = hash2D(cellX, cellZ, lakeSeed);

  // ~44% of macro-cells attempt a lake basin
  if (spawnRoll > 0.44) {
    return null;
  }

  // Keep lake centers inside the cell with padding so outer rims stay bounded within +-1 cell
  const margin = 128;
  const span = LAKE_CELL_SIZE - margin * 2;
  const cx = cellX * LAKE_CELL_SIZE + margin + hash2D(cellX, cellZ, lakeSeed + 17) * span;
  const cz = cellZ * LAKE_CELL_SIZE + margin + hash2D(cellX, cellZ, lakeSeed + 31) * span;

  const baseCenter = sampleBaseLandHeight(cx, cz, seedHash);
  // Inland lakes live in gentle valleys, coastal basins, or foothills — not ocean or razor peaks
  if (baseCenter < 7.5 || baseCenter > 105) {
    return null;
  }

  const radiusX = 44 + hash2D(cellX, cellZ, lakeSeed + 53) * 48; // 44..92 m
  const radiusZ = 38 + hash2D(cellX, cellZ, lakeSeed + 71) * 44; // 38..82 m
  const angle = hash2D(cellX, cellZ, lakeSeed + 89) * Math.PI * 2;
  const rimWidth = 24 + hash2D(cellX, cellZ, lakeSeed + 101) * 20;
  const rimHeight = 3.2 + hash2D(cellX, cellZ, lakeSeed + 127) * 3.8;
  const maxDepth = 4.5 + hash2D(cellX, cellZ, lakeSeed + 149) * 5.0;

  // Check cardinal points on the basin edge to choose a single realistic fixed water level
  const rProbe = Math.max(radiusX, radiusZ) * 0.92;
  const h0 = sampleBaseLandHeight(cx + rProbe, cz, seedHash);
  const h1 = sampleBaseLandHeight(cx - rProbe, cz, seedHash);
  const h2 = sampleBaseLandHeight(cx, cz + rProbe, seedHash);
  const h3 = sampleBaseLandHeight(cx, cz - rProbe, seedHash);

  const avgEdge = (h0 + h1 + h2 + h3) * 0.25;
  const minEdge = Math.min(h0, h1, h2, h3);

  // Reject lakes sitting on steep mountain cliffs where a flat water surface would look absurd
  if (avgEdge - minEdge > 26 || minEdge < 3.5) {
    return null;
  }

  const waterLevel = Math.max(SEA_LEVEL + 2.8, Math.min(baseCenter, avgEdge) - 0.8 + rimHeight * 0.22);

  return {
    id: mix32((cellX * 73856093) ^ (cellZ * 19349663) ^ lakeSeed),
    cx,
    cz,
    radiusX,
    radiusZ,
    angle,
    cosA: Math.cos(-angle),
    sinA: Math.sin(-angle),
    waterLevel,
    maxDepth,
    rimWidth,
    rimHeight,
    warpSeed: mix32(lakeSeed + cellX * 37 + cellZ * 91),
  };
}

/**
 * Returns all active LakeBasins that could influence or overlap the axis-aligned rectangle
 * [minX, maxX] x [minZ, maxZ]. Guaranteed consistent across chunk borders.
 */
export function getLakesNearBounds(
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
  seedHash: number,
  sampleBaseLandHeight: (x: number, z: number, seed: number) => number,
): LakeBasin[] {
  const pad = 160;
  const cMinX = Math.floor((minX - pad) / LAKE_CELL_SIZE);
  const cMaxX = Math.floor((maxX + pad) / LAKE_CELL_SIZE);
  const cMinZ = Math.floor((minZ - pad) / LAKE_CELL_SIZE);
  const cMaxZ = Math.floor((maxZ + pad) / LAKE_CELL_SIZE);

  const lakes: LakeBasin[] = [];
  for (let cz = cMinZ; cz <= cMaxZ; cz++) {
    for (let cx = cMinX; cx <= cMaxX; cx++) {
      const lake = getLakeForCell(cx, cz, seedHash, sampleBaseLandHeight);
      if (!lake) continue;
      const maxExtent = Math.max(lake.radiusX, lake.radiusZ) + lake.rimWidth + 24;
      if (
        lake.cx + maxExtent >= minX &&
        lake.cx - maxExtent <= maxX &&
        lake.cz + maxExtent >= minZ &&
        lake.cz - maxExtent <= maxZ
      ) {
        lakes.push(lake);
      }
    }
  }
  return lakes;
}

/**
 * Normalized radial distance inside a lake footprint (0 = center, 1 = shoreline rim, >1 = outside).
 * Warps radius organically using global simplex noise so basins read as natural lakes.
 */
export function lakeNormalizedDist(lake: LakeBasin, x: number, z: number): number {
  const dx = x - lake.cx;
  const dz = z - lake.cz;
  const rx = dx * lake.cosA - dz * lake.sinA;
  const rz = dx * lake.sinA + dz * lake.cosA;

  const ex = rx / lake.radiusX;
  const ez = rz / lake.radiusZ;
  const baseR = Math.sqrt(ex * ex + ez * ez);

  if (baseR > 2.2) return baseR;

  const warp = simplex2D(x * 0.011, z * 0.011, lake.warpSeed) * 0.19 +
    simplex2D(x * 0.024, z * 0.024, lake.warpSeed + 19) * 0.07;

  return Math.max(0, baseR + warp * smoothstep(0.15, 0.85, baseR));
}

export interface LakeInfluence {
  /** Adjusted terrain height after carving basin bowl and raising rim. */
  height: number;
  /** True if coordinate lies inside the lake water surface. */
  inWater: boolean;
  /** Closest active lake water level if inside water or rim apron. */
  lakeWaterLevel: number | null;
  /** 0..1 shoreline proximity factor (1 at water edge, fading outward). */
  shoreFactor: number;
}

/**
 * Applies deterministic lake basin carving and raised natural rim to a base terrain height.
 */
export function applyLakesToHeight(
  x: number,
  z: number,
  baseHeight: number,
  lakes: readonly LakeBasin[],
): LakeInfluence {
  let height = baseHeight;
  let lakeWaterLevel: number | null = null;
  let inWater = false;
  let shoreFactor = 0;

  for (let i = 0; i < lakes.length; i++) {
    const lake = lakes[i];
    const nd = lakeNormalizedDist(lake, x, z);
    const outerReach = 1.0 + lake.rimWidth / Math.min(lake.radiusX, lake.radiusZ);

    if (nd >= outerReach) continue;

    if (nd < 1.0) {
      // Smooth carved bowl below the fixed waterLevel
      const bowl = 1.0 - smoothstep(0.0, 1.0, nd);
      const bedDepth = lake.maxDepth * Math.pow(bowl, 0.78);
      const targetBed = lake.waterLevel - bedDepth;
      // Blend toward a shallow sandy shelf right at the rim
      const shelfBlend = smoothstep(0.55, 1.0, nd);
      const rimTarget = lake.waterLevel + 0.55;
      const desired = targetBed * (1 - shelfBlend) + rimTarget * shelfBlend * 0.45 + lake.waterLevel * (shelfBlend * 0.55 - 0.12);
      const blend = 1.0 - smoothstep(0.75, 1.0, nd);
      height = height * (1 - blend) + Math.min(height, desired) * blend;

      // Ensure interior stays cleanly submerged
      if (nd < 0.88) {
        height = Math.min(height, targetBed);
      }

      if (height < lake.waterLevel) {
        inWater = true;
        lakeWaterLevel = lake.waterLevel;
      }
      shoreFactor = Math.max(shoreFactor, smoothstep(0.72, 1.0, nd));
    }

    // Raised natural rim ring surrounding the lake so its fixed water level always sits inside a basin
    const rimDist = Math.abs(nd - 1.08);
    const rimSpan = Math.max(0.32, (lake.rimWidth / Math.min(lake.radiusX, lake.radiusZ)) * 0.85);
    if (rimDist < rimSpan) {
      const rimBell = 1.0 - smoothstep(0.0, rimSpan, rimDist);
      const targetRim = lake.waterLevel + lake.rimHeight * (0.45 + 0.55 * rimBell);
      // Raise low terrain up to hold water; softly blend higher terrain into the basin shoulder
      const lifted = Math.max(height + rimBell * lake.rimHeight * 0.55, targetRim);
      height = height * (1 - rimBell * 0.78) + lifted * (rimBell * 0.78);
      if (nd >= 1.0) {
        shoreFactor = Math.max(shoreFactor, clamp01(1.0 - (nd - 1.0) / 0.34));
      }
    }
  }

  return { height, inWater, lakeWaterLevel, shoreFactor };
}
