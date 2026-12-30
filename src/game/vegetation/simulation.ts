/**
 * Pure vegetation placement, suitability, growth, and death simulation.
 * Intentionally contains ZERO Three.js imports so it can run headless or inside Web Workers.
 */

import { getLakesNearBounds } from '../lakes';
import { clamp01, fbm2D, hash2D, mix32, smoothstep } from '../noise';
import { sampleBaseHeightOnly, sampleTerrainFull } from '../terrainMath';
import {
  getMagicRuinsNearBounds,
  RUIN_GRASS_CLEARING_RADIUS,
  RUIN_PROP_CLEARING_RADIUS,
  RUIN_TREE_CLEARING_RADIUS,
} from '../structures/magicRuins';
import { CHUNK_SIZE, SEA_LEVEL } from '../types';
import {
  buildChunkEnvironment,
  ChunkEnvironmentGrid,
  getCellEnvironment,
  SNOW_LINE_ELEVATION,
  VEG_CELL_SIZE,
  VEG_GRID_DIM,
} from './environment';
import {
  CANOPY_SPECIES,
  EnvRange,
  GrowthStage,
  SPECIES_BY_ID,
  SpeciesDefinition,
  SpeciesId,
  UNDERSTORY_SPECIES,
} from './species';

export interface PlantInstance {
  id: number;
  speciesId: SpeciesId;
  /** Visual mesh variation index (0, 1, or 2). */
  variation: 0 | 1 | 2;
  /** Global world position in metres. */
  x: number;
  y: number;
  z: number;
  /** Deterministic Y rotation in radians [0, 2π). */
  rotationY: number;
  /** Base natural scale multiplier (around 0.80..1.25). */
  baseScale: number;
  /** Current stage-adjusted scale multiplier (used by renderer). */
  scale: number;
  /** Slight natural lean in radians for organic variation. */
  tiltX: number;
  tiltZ: number;
  /** Age in game days. */
  ageDays: number;
  /** Current growth stage. */
  stage: GrowthStage;
  /** Cached limiting environmental suitability [0..1] (lowest factor). */
  suitability: number;
  /** Individual factor scores stored for debugging / future weather shifts. */
  sunSuitability: number;
  moistureSuitability: number;
  tempSuitability: number;
  /** Accumulated consecutive stress days while suitability is near 0. */
  stressDays: number;
  /** Deterministic color tint variance [-1..1]. */
  tintOffset: number;
  /** Source 2 m cell index inside the chunk environment grid. */
  cellIndex: number;
  /** Reserved hook for future stage (seed dispersal, grass spread, fruit). */
  reproCooldownDays: number;
  /** Days spent dead before decaying back into soil so seedlings can take its place. */
  deadDays?: number;
  /** True if this plant germinated dynamically from a fallen fruit or seed disperser. */
  isDynamic?: boolean;
}

export interface ChunkVegetationState {
  cx: number;
  cz: number;
  seedHash: number;
  env: ChunkEnvironmentGrid;
  plants: PlantInstance[];
  /** True when growth/death modified any plant since last render sync. */
  dirty: boolean;
}

export interface SuitabilityBreakdown {
  sunlight: number;
  moisture: number;
  temperature: number;
  /** Limiting factor (lowest of sunlight, moisture, temperature) — drives growth. */
  limiting: number;
}

/**
 * Evaluate how well a single scalar factor satisfies a species' ideal/tolerated range.
 * Returns 1 inside ideal, 0 outside tolerated, smooth ramp in between.
 */
export function evaluateRangeSuitability(value: number, range: EnvRange): number {
  const [idealMin, idealMax] = range.ideal;
  const [tolMin, tolMax] = range.tolerated;
  if (value >= idealMin && value <= idealMax) return 1;
  if (value < idealMin) {
    if (value <= tolMin) return 0;
    return smoothstep(tolMin, idealMin, value);
  }
  if (value >= tolMax) return 0;
  return 1 - smoothstep(idealMax, tolMax, value);
}

/**
 * Compute suitability [0..1] for sunlight, soil moisture, and temperature.
 * Growth uses the LOWEST score (Liebig's law of the minimum).
 */
export function computeSuitability(
  species: SpeciesDefinition,
  sunlight: number,
  soilMoisture: number,
  temperature: number,
): SuitabilityBreakdown {
  const sunS = evaluateRangeSuitability(sunlight, species.sunlight);
  const moistS = evaluateRangeSuitability(soilMoisture, species.moisture);
  const tempS = evaluateRangeSuitability(temperature, species.temperature);
  return {
    sunlight: sunS,
    moisture: moistS,
    temperature: tempS,
    limiting: Math.min(sunS, moistS, tempS),
  };
}

/** Map a plant's ageDays and lifespan to its lifecycle stage. */
export function computeGrowthStage(
  ageDays: number,
  species: SpeciesDefinition,
  stressDays: number,
): GrowthStage {
  if (stressDays >= species.maxStressDays || ageDays >= species.lifespan) {
    return 'dead';
  }
  const mature = species.growthDays;
  const progress = ageDays / Math.max(1e-4, mature);
  if (progress < 0.10) return 'seed';
  if (progress < 0.30) return 'sapling';
  if (progress < 0.68) return 'young';
  if (ageDays < species.lifespan * 0.78) return 'mature';
  return 'old';
}

/** Smoothly interpolate visual scale across growth stages based on age progress. */
export function computeStageScale(ageDays: number, species: SpeciesDefinition, stage: GrowthStage): number {
  const s = species.stageScales;
  if (stage === 'dead') return s.dead;
  if (stage === 'old') return s.old;

  const mature = Math.max(1e-4, species.growthDays);
  const p = ageDays / mature;
  if (p < 0.10) return s.seed + (s.sapling - s.seed) * (p / 0.10) * 0.45;
  if (p < 0.30) return s.sapling + (s.young - s.sapling) * ((p - 0.10) / 0.20) * 0.6;
  if (p < 0.68) return s.young + (s.mature - s.young) * ((p - 0.30) / 0.38) * 0.85;
  const oldStart = species.lifespan * 0.78;
  const t = clamp01((ageDays - mature) / Math.max(1, oldStart - mature));
  return s.mature + (s.old - s.mature) * t * 0.6;
}

/** Returns true if a cell passes hard physical placement rules (water, cliffs, snow line). */
function passesHardPlacementRules(
  species: SpeciesDefinition,
  height: number,
  slope: number,
  inWater: boolean,
  snowWeight: number,
): boolean {
  if (inWater) return false;
  if (height < SEA_LEVEL + species.minAboveWater) return false;
  if (slope > species.maxSlope) return false;
  if (height > species.maxHeight) return false;

  // Hard global snowline cap — keep bare snowy peaks & high rock ridges clear
  const snowCap = species.biomes.includes('snow') ? SNOW_LINE_ELEVATION : SNOW_LINE_ELEVATION - 8;
  if (height > snowCap) return false;

  // Prevent non-snow plants from creeping into deep snowpack
  if (!species.biomes.includes('snow') && snowWeight > 0.72) return false;

  return true;
}

/**
 * Compute blended selection weight for a species at a cell so species naturally
 * mingle at biome borders based on biome weights, suitability, and grove clustering.
 */
function speciesWeightForCell(
  species: SpeciesDefinition,
  env: ChunkEnvironmentGrid,
  ci: number,
  groveFactor: number,
): { weight: number; suit: SuitabilityBreakdown } | null {
  const h = env.height[ci];
  const sl = env.slope[ci];
  const wet = env.inWater[ci] === 1;
  if (!passesHardPlacementRules(species, h, sl, wet, env.wSnow[ci])) {
    return null;
  }

  const bioAff =
    env.wForest[ci] * (species.biomeAffinity.forest ?? 0) +
    env.wDesert[ci] * (species.biomeAffinity.desert ?? 0) +
    env.wMountain[ci] * (species.biomeAffinity.mountain ?? 0) +
    env.wSnow[ci] * (species.biomeAffinity.snow ?? 0);

  if (bioAff < 0.08) return null;

  const suit = computeSuitability(
    species,
    env.sunlight[ci],
    env.soilMoisture[ci],
    env.temperature[ci],
  );

  // Need enough suitability to take root naturally
  if (suit.limiting < 0.14) return null;

  // Clustering pulls grove-loving species toward grove centers while leaving open clearings
  const clusterMod = 1 - species.groveClustering * 0.55 + species.groveClustering * 0.9 * groveFactor;
  const weight = bioAff * suit.limiting * species.density * clusterMod;
  if (weight <= 0.01) return null;

  return { weight, suit };
}

/** Deterministic mixed initial age so freshly streamed chunks already feel alive. */
function rollInitialAge(species: SpeciesDefinition, r0: number, r1: number): { ageDays: number; stressDays: number } {
  const mature = species.growthDays;
  const life = species.lifespan;
  let ageDays: number;
  let stressDays = 0;

  if (r0 < 0.06) {
    // Seed
    ageDays = mature * r1 * 0.09;
  } else if (r0 < 0.19) {
    // Sapling
    ageDays = mature * (0.10 + r1 * 0.19);
  } else if (r0 < 0.44) {
    // Young
    ageDays = mature * (0.30 + r1 * 0.37);
  } else if (r0 < 0.85) {
    // Mature
    ageDays = mature + (life * 0.78 - mature) * r1;
  } else if (r0 < 0.965) {
    // Old
    ageDays = life * (0.78 + r1 * 0.21);
  } else {
    // Occasional dead snag / dry tuft for natural ecosystem storytelling
    ageDays = life + 1 + r1 * 6;
    stressDays = species.maxStressDays;
  }

  return { ageDays, stressDays };
}

/** Lightweight spatial occupancy hash for Poisson-like minimum-spacing enforcement inside a chunk. */
class SpacingGrid {
  private readonly cellSize: number;
  private readonly dim: number;
  private readonly heads: Int32Array;
  private readonly xs: number[] = [];
  private readonly zs: number[] = [];
  private readonly rs: number[] = [];
  private readonly next: number[] = [];

  constructor(cellSize: number) {
    this.cellSize = cellSize;
    this.dim = Math.ceil(CHUNK_SIZE / cellSize) + 1;
    this.heads = new Int32Array(this.dim * this.dim);
    this.heads.fill(-1);
  }

  public canPlace(lx: number, lz: number, minRadius: number): boolean {
    const gx = Math.floor(lx / this.cellSize);
    const gz = Math.floor(lz / this.cellSize);
    const reach = Math.ceil(minRadius / this.cellSize);

    for (let dz = -reach; dz <= reach; dz++) {
      const nz = gz + dz;
      if (nz < 0 || nz >= this.dim) continue;
      for (let dx = -reach; dx <= reach; dx++) {
        const nx = gx + dx;
        if (nx < 0 || nx >= this.dim) continue;
        let idx = this.heads[nz * this.dim + nx];
        while (idx !== -1) {
          const ddx = lx - this.xs[idx];
          const ddz = lz - this.zs[idx];
          const req = Math.max(minRadius, this.rs[idx]);
          if (ddx * ddx + ddz * ddz < req * req) {
            return false;
          }
          idx = this.next[idx];
        }
      }
    }
    return true;
  }

  public insert(lx: number, lz: number, minRadius: number): void {
    const gx = Math.max(0, Math.min(this.dim - 1, Math.floor(lx / this.cellSize)));
    const gz = Math.max(0, Math.min(this.dim - 1, Math.floor(lz / this.cellSize)));
    const hIdx = gz * this.dim + gx;
    const id = this.xs.length;
    this.xs.push(lx);
    this.zs.push(lz);
    this.rs.push(minRadius);
    this.next.push(this.heads[hIdx]);
    this.heads[hIdx] = id;
  }
}

export function generateChunkVegetation(
  cx: number,
  cz: number,
  seedHash: number,
): ChunkVegetationState {
  const env = buildChunkEnvironment(cx, cz, seedHash);
  const plants: PlantInstance[] = [];

  const worldOriginX = env.worldOriginX;
  const worldOriginZ = env.worldOriginZ;

  // Query chunk lakes once so every placed plant snaps to the exact terrain height (zero floating)
  const chunkLakes = getLakesNearBounds(
    worldOriginX - 4,
    worldOriginX + CHUNK_SIZE + 4,
    worldOriginZ - 4,
    worldOriginZ + CHUNK_SIZE + 4,
    seedHash,
    sampleBaseHeightOnly,
  );

  // Query nearby Magic Ruins once per chunk so trees/shrubs/grass leave clean sunlit clearings
  const chunkRuins = getMagicRuinsNearBounds(
    worldOriginX - RUIN_TREE_CLEARING_RADIUS,
    worldOriginX + CHUNK_SIZE + RUIN_TREE_CLEARING_RADIUS,
    worldOriginZ - RUIN_TREE_CLEARING_RADIUS,
    worldOriginZ + CHUNK_SIZE + RUIN_TREE_CLEARING_RADIUS,
    seedHash,
  );
  const insideRuinClearing = (wx: number, wz: number, radius: number): boolean => {
    const rSq = radius * radius;
    for (let i = 0; i < chunkRuins.length; i++) {
      const dx = wx - chunkRuins[i].x;
      const dz = wz - chunkRuins[i].z;
      if (dx * dx + dz * dz < rSq) return true;
    }
    return false;
  };

  const groveSeed = mix32(seedHash ^ 0x39e4a11b);
  const clearingSeed = mix32(seedHash ^ 0x72c08d5f);
  const canopyHashSeed = mix32(seedHash ^ 0x91827364);
  const underHashSeed = mix32(seedHash ^ 0x19283746);

  const canopySpacer = new SpacingGrid(6);
  const underSpacer = new SpacingGrid(2.5);

  const baseId = mix32((cx * 73856093) ^ (cz * 19349663) ^ seedHash);
  let nextPlantId = 1;

  // Global helper evaluating organic grove density (0 = clearing, 1 = dense grove core)
  const sampleGrove = (wx: number, wz: number): number => {
    const macro = fbm2D(wx * 0.011, wz * 0.011, groveSeed, 2, 2.0, 0.5) * 0.5 + 0.5;
    const clearings = fbm2D(wx * 0.0058 + 23.1, wz * 0.0058 - 17.4, clearingSeed, 2, 2.0, 0.5) * 0.5 + 0.5;
    // Create inviting sunlit clearings between wooded groves
    const clearingCut = smoothstep(0.58, 0.80, clearings);
    return clamp01(smoothstep(0.28, 0.78, macro) * (1.0 - clearingCut * 0.88));
  };

  // =========================================================================
  // PASS 1: CANOPY LAYER (trees & saguaro cacti) — jittered Poisson-disk grid
  // =========================================================================
  const canopyStep = 5.5; // base candidate lattice spacing; species.spacing enforces exact clearance
  const canopyCols = Math.floor(CHUNK_SIZE / canopyStep);

  for (let gz = 0; gz < canopyCols; gz++) {
    for (let gx = 0; gx < canopyCols; gx++) {
      const gxGlobal = cx * canopyCols + gx;
      const gzGlobal = cz * canopyCols + gz;

      const jx = hash2D(gxGlobal, gzGlobal, canopyHashSeed + 11);
      const jz = hash2D(gxGlobal, gzGlobal, canopyHashSeed + 23);
      const lx = gx * canopyStep + (0.14 + jx * 0.72) * canopyStep;
      const lz = gz * canopyStep + (0.14 + jz * 0.72) * canopyStep;
      if (lx < 0.8 || lx > CHUNK_SIZE - 0.8 || lz < 0.8 || lz > CHUNK_SIZE - 0.8) continue;

      const wx = worldOriginX + lx;
      const wz = worldOriginZ + lz;
      const cellX = Math.max(0, Math.min(VEG_GRID_DIM - 1, Math.floor(lx / VEG_CELL_SIZE)));
      const cellZ = Math.max(0, Math.min(VEG_GRID_DIM - 1, Math.floor(lz / VEG_CELL_SIZE)));
      const ci = cellZ * VEG_GRID_DIM + cellX;

      if (env.inWater[ci] === 1) continue;
      if (chunkRuins.length > 0 && insideRuinClearing(wx, wz, RUIN_TREE_CLEARING_RADIUS)) continue;

      const grove = sampleGrove(wx, wz);
      const chanceRoll = hash2D(gxGlobal, gzGlobal, canopyHashSeed + 37);

      // Keep open meadows/clearings sunlit while groves stay rich and wooded
      const groveAccept = 0.08 + grove * 0.82;
      if (chanceRoll > groveAccept) continue;

      // Collect weighted valid canopy candidates (naturally blends biome borders!)
      let totalW = 0;
      const candidates: Array<{ sp: SpeciesDefinition; w: number; suit: SuitabilityBreakdown }> = [];
      for (let i = 0; i < CANOPY_SPECIES.length; i++) {
        const sp = CANOPY_SPECIES[i];
        const res = speciesWeightForCell(sp, env, ci, grove);
        if (res) {
          candidates.push({ sp, w: res.weight, suit: res.suit });
          totalW += res.weight;
        }
      }
      if (candidates.length === 0 || totalW <= 0) continue;

      // Deterministic weighted pick
      const pickRoll = hash2D(gxGlobal, gzGlobal, canopyHashSeed + 53) * totalW;
      let acc = 0;
      let chosen = candidates[candidates.length - 1];
      for (let i = 0; i < candidates.length; i++) {
        acc += candidates[i].w;
        if (pickRoll <= acc) {
          chosen = candidates[i];
          break;
        }
      }

      const sp = chosen.sp;
      if (!canopySpacer.canPlace(lx, lz, sp.spacing * 0.92)) continue;
      canopySpacer.insert(lx, lz, sp.spacing * 0.92);

      // Extra desert cactus thinning so deserts feel arid & spacious rather than crowded
      if (sp.id === 'saguaro_cactus' && hash2D(gxGlobal, gzGlobal, canopyHashSeed + 91) > 0.56) {
        continue;
      }

      const exactSample = sampleTerrainFull(wx, wz, seedHash, chunkLakes);
      if (exactSample.inLake || exactSample.height < SEA_LEVEL + sp.minAboveWater) {
        continue;
      }
      const y = exactSample.height;
      const rot = hash2D(gxGlobal, gzGlobal, canopyHashSeed + 67) * Math.PI * 2;
      const variation = Math.floor(hash2D(gxGlobal, gzGlobal, canopyHashSeed + 79) * 3) as 0 | 1 | 2;
      const baseScale = 0.82 + hash2D(gxGlobal, gzGlobal, canopyHashSeed + 83) * 0.36;
      const ageRoll0 = hash2D(gxGlobal, gzGlobal, canopyHashSeed + 101);
      const ageRoll1 = hash2D(gxGlobal, gzGlobal, canopyHashSeed + 113);
      const { ageDays, stressDays } = rollInitialAge(sp, ageRoll0, ageRoll1);
      const stage = computeGrowthStage(ageDays, sp, stressDays);
      const scale = baseScale * computeStageScale(ageDays, sp, stage);

      plants.push({
        id: (baseId ^ (nextPlantId++ * 2654435761)) >>> 0,
        speciesId: sp.id,
        variation,
        x: wx,
        y,
        z: wz,
        rotationY: rot,
        baseScale,
        scale,
        tiltX: (hash2D(gxGlobal, gzGlobal, canopyHashSeed + 127) - 0.5) * 0.09,
        tiltZ: (hash2D(gxGlobal, gzGlobal, canopyHashSeed + 131) - 0.5) * 0.09,
        ageDays,
        stage,
        suitability: chosen.suit.limiting,
        sunSuitability: chosen.suit.sunlight,
        moistureSuitability: chosen.suit.moisture,
        tempSuitability: chosen.suit.temperature,
        stressDays,
        tintOffset: hash2D(gxGlobal, gzGlobal, canopyHashSeed + 139) * 2 - 1,
        cellIndex: ci,
        reproCooldownDays: 0,
      });
    }
  }

  // =========================================================================
  // PASS 2: UNDERSTORY LAYER (ferns, shrubs, meadow/alpine/tundra grass)
  // =========================================================================
  const underStep = 4.2; // tuned for lush natural tufts while keeping mobile 30+ fps effortless
  const underCols = Math.floor(CHUNK_SIZE / underStep);

  for (let gz = 0; gz < underCols; gz++) {
    for (let gx = 0; gx < underCols; gx++) {
      const gxGlobal = cx * underCols + gx;
      const gzGlobal = cz * underCols + gz;

      const jx = hash2D(gxGlobal, gzGlobal, underHashSeed + 13);
      const jz = hash2D(gxGlobal, gzGlobal, underHashSeed + 29);
      const lx = gx * underStep + (0.12 + jx * 0.76) * underStep;
      const lz = gz * underStep + (0.12 + jz * 0.76) * underStep;
      if (lx < 0.5 || lx > CHUNK_SIZE - 0.5 || lz < 0.5 || lz > CHUNK_SIZE - 0.5) continue;

      const wx = worldOriginX + lx;
      const wz = worldOriginZ + lz;
      const cellX = Math.max(0, Math.min(VEG_GRID_DIM - 1, Math.floor(lx / VEG_CELL_SIZE)));
      const cellZ = Math.max(0, Math.min(VEG_GRID_DIM - 1, Math.floor(lz / VEG_CELL_SIZE)));
      const ci = cellZ * VEG_GRID_DIM + cellX;

      if (env.inWater[ci] === 1) continue;
      if (chunkRuins.length > 0 && insideRuinClearing(wx, wz, RUIN_GRASS_CLEARING_RADIUS)) continue;

      // Avoid spawning grass/shrubs right inside a tree trunk base
      if (!canopySpacer.canPlace(lx, lz, 1.35)) continue;

      const grove = sampleGrove(wx, wz);
      const clumpNoise = fbm2D(wx * 0.042 - 4.1, wz * 0.042 + 8.3, underHashSeed, 2, 2.0, 0.5) * 0.5 + 0.5;

      // Skip sparse bare soil patches so grassy meadows have natural texture
      const spawnRoll = hash2D(gxGlobal, gzGlobal, underHashSeed + 41);
      if (spawnRoll > 0.24 + clumpNoise * 0.56) continue;

      let totalW = 0;
      const candidates: Array<{ sp: SpeciesDefinition; w: number; suit: SuitabilityBreakdown }> = [];
      for (let i = 0; i < UNDERSTORY_SPECIES.length; i++) {
        const sp = UNDERSTORY_SPECIES[i];
        // Ferns thrive under grove shade; meadow grasses thrive in sunlit clearings
        const shadePref = sp.id === 'fern' ? (0.45 + grove * 0.85) : (0.95 - grove * 0.25);
        const res = speciesWeightForCell(sp, env, ci, shadePref);
        if (res) {
          const w = res.weight * shadePref;
          if (w > 0.01) {
            candidates.push({ sp, w, suit: res.suit });
            totalW += w;
          }
        }
      }
      if (candidates.length === 0 || totalW <= 0) continue;

      const pickRoll = hash2D(gxGlobal, gzGlobal, underHashSeed + 59) * totalW;
      let acc = 0;
      let chosen = candidates[candidates.length - 1];
      for (let i = 0; i < candidates.length; i++) {
        acc += candidates[i].w;
        if (pickRoll <= acc) {
          chosen = candidates[i];
          break;
        }
      }

      const sp = chosen.sp;
      if (
        chunkRuins.length > 0 &&
        (sp.category === 'shrub' || sp.category === 'fern') &&
        insideRuinClearing(wx, wz, RUIN_PROP_CLEARING_RADIUS)
      ) {
        continue;
      }
      if (!underSpacer.canPlace(lx, lz, Math.max(1.8, sp.spacing * 0.82))) continue;
      underSpacer.insert(lx, lz, Math.max(1.8, sp.spacing * 0.82));

      const exactSample = sampleTerrainFull(wx, wz, seedHash, chunkLakes);
      if (exactSample.inLake || exactSample.height < SEA_LEVEL + sp.minAboveWater) {
        continue;
      }
      const y = exactSample.height;
      const rot = hash2D(gxGlobal, gzGlobal, underHashSeed + 71) * Math.PI * 2;
      const variation = Math.floor(hash2D(gxGlobal, gzGlobal, underHashSeed + 83) * 3) as 0 | 1 | 2;
      const baseScale = 0.78 + hash2D(gxGlobal, gzGlobal, underHashSeed + 97) * 0.44;
      const ageRoll0 = hash2D(gxGlobal, gzGlobal, underHashSeed + 109);
      const ageRoll1 = hash2D(gxGlobal, gzGlobal, underHashSeed + 127);
      const { ageDays, stressDays } = rollInitialAge(sp, ageRoll0, ageRoll1);
      const stage = computeGrowthStage(ageDays, sp, stressDays);
      const scale = baseScale * computeStageScale(ageDays, sp, stage);

      plants.push({
        id: (baseId ^ (nextPlantId++ * 2654435761)) >>> 0,
        speciesId: sp.id,
        variation,
        x: wx,
        y,
        z: wz,
        rotationY: rot,
        baseScale,
        scale,
        tiltX: (hash2D(gxGlobal, gzGlobal, underHashSeed + 149) - 0.5) * 0.14,
        tiltZ: (hash2D(gxGlobal, gzGlobal, underHashSeed + 157) - 0.5) * 0.14,
        ageDays,
        stage,
        suitability: chosen.suit.limiting,
        sunSuitability: chosen.suit.sunlight,
        moistureSuitability: chosen.suit.moisture,
        tempSuitability: chosen.suit.temperature,
        stressDays,
        tintOffset: hash2D(gxGlobal, gzGlobal, underHashSeed + 163) * 2 - 1,
        cellIndex: ci,
        reproCooldownDays: 0,
      });
    }
  }

  return {
    cx,
    cz,
    seedHash,
    env,
    plants,
    dirty: true,
  };
}

/**
 * Advance growth, stress, senescence, and death for all living plants in a chunk.
 * Growth rate equals the LOWEST suitability score among sunlight, moisture, and temperature.
 * Long periods near 0 suitability kill the plant.
 */
export function stepChunkVegetation(chunk: ChunkVegetationState, dtDays: number): boolean {
  if (dtDays <= 0) return false;
  let changed = false;
  const { env, plants } = chunk;

  for (let i = plants.length - 1; i >= 0; i--) {
    const p = plants[i];
    const sp = SPECIES_BY_ID[p.speciesId];

    if (p.stage === 'dead') {
      const deadDays = (p.deadDays ?? 0) + dtDays;
      p.deadDays = deadDays;
      const decayLimit = sp.layer === 'canopy' ? 16 : 8;
      if (deadDays >= decayLimit) {
        plants.splice(i, 1);
        changed = true;
      }
      continue;
    }

    const ci = p.cellIndex;
    const suit = computeSuitability(
      sp,
      env.sunlight[ci],
      env.soilMoisture[ci],
      env.temperature[ci],
    );

    p.sunSuitability = suit.sunlight;
    p.moistureSuitability = suit.moisture;
    p.tempSuitability = suit.temperature;
    p.suitability = suit.limiting;

    // Sustained near-zero suitability accumulates stress and kills the plant
    if (suit.limiting < 0.08) {
      p.stressDays += dtDays;
    } else if (p.stressDays > 0) {
      p.stressDays = Math.max(0, p.stressDays - dtDays * 0.35);
    }

    // Age progresses at the limiting factor rate (with tiny baseline metabolic aging)
    p.ageDays += dtDays * (0.04 + 0.96 * suit.limiting);

    const nextStage = computeGrowthStage(p.ageDays, sp, p.stressDays);
    const nextScale = p.baseScale * computeStageScale(p.ageDays, sp, nextStage);

    if (nextStage !== p.stage || Math.abs(nextScale - p.scale) > 0.015) {
      p.stage = nextStage;
      p.scale = nextScale;
      if (nextStage === 'dead') {
        p.deadDays = 0;
      }
      changed = true;
    }
  }

  if (changed) {
    chunk.dirty = true;
  }
  return changed;
}

/**
 * Create a new living seedling dynamically inside a loaded chunk (from a fallen fruit
 * or a seed-dispersing animal) after verifying environmental suitability & spacing.
 */
export function tryCreateDynamicPlant(
  chunk: ChunkVegetationState,
  speciesId: SpeciesId,
  wx: number,
  wz: number,
  wy: number,
  id: number,
  initialAgeDays = 0.25,
  minSuitability = 0.30,
  spacingFactor = 0.56,
  moistureBonus = 0,
): PlantInstance | null {
  const sp = SPECIES_BY_ID[speciesId];
  const lx = wx - chunk.env.worldOriginX;
  const lz = wz - chunk.env.worldOriginZ;
  if (lx < 0.6 || lx > CHUNK_SIZE - 0.6 || lz < 0.6 || lz > CHUNK_SIZE - 0.6) return null;

  const cellX = Math.max(0, Math.min(VEG_GRID_DIM - 1, Math.floor(lx / VEG_CELL_SIZE)));
  const cellZ = Math.max(0, Math.min(VEG_GRID_DIM - 1, Math.floor(lz / VEG_CELL_SIZE)));
  const ci = cellZ * VEG_GRID_DIM + cellX;

  if (chunk.env.inWater[ci] === 1) return null;
  if (
    !passesHardPlacementRules(
      sp,
      wy,
      chunk.env.slope[ci],
      false,
      chunk.env.wSnow[ci],
    )
  ) {
    return null;
  }

  const effectiveMoisture = clamp01(chunk.env.soilMoisture[ci] + moistureBonus);
  const suit = computeSuitability(
    sp,
    chunk.env.sunlight[ci],
    effectiveMoisture,
    chunk.env.temperature[ci],
  );
  if (suit.limiting < minSuitability) return null;

  // Enforce spacing against existing same-layer living plants inside this chunk
  const reqRadius = Math.max(sp.layer === 'canopy' ? 3.8 : 1.5, sp.spacing * spacingFactor);
  const reqSq = reqRadius * reqRadius;
  const plants = chunk.plants;
  let dynamicCount = 0;
  for (let i = 0; i < plants.length; i++) {
    const other = plants[i];
    if (other.isDynamic) dynamicCount++;
    if (other.stage === 'dead') continue;
    const otherSp = SPECIES_BY_ID[other.speciesId];
    if (otherSp.layer !== sp.layer) continue;
    const dx = other.x - wx;
    const dz = other.z - wz;
    if (dx * dx + dz * dz < reqSq) return null;
  }

  // Cap dynamic plants per chunk so long sessions stay fast on mobile
  if (dynamicCount >= 36) return null;

  const rRot = ((mix32(id ^ 0x51a7f3) >>> 0) / 4294967296);
  const rScale = ((mix32(id ^ 0x9e3779) >>> 0) / 4294967296);
  const rTiltX = ((mix32(id ^ 0x2c1b3c) >>> 0) / 4294967296);
  const rTiltZ = ((mix32(id ^ 0x6f2d11) >>> 0) / 4294967296);
  const rTint = ((mix32(id ^ 0xa41c27) >>> 0) / 4294967296);

  const baseScale = 0.84 + rScale * 0.30;
  const stage = computeGrowthStage(initialAgeDays, sp, 0);
  const scale = baseScale * computeStageScale(initialAgeDays, sp, stage);

  const plant: PlantInstance = {
    id: id >>> 0,
    speciesId,
    variation: (id % 3) as 0 | 1 | 2,
    x: wx,
    y: wy,
    z: wz,
    rotationY: rRot * Math.PI * 2,
    baseScale,
    scale,
    tiltX: (rTiltX - 0.5) * 0.08,
    tiltZ: (rTiltZ - 0.5) * 0.08,
    ageDays: initialAgeDays,
    stage,
    suitability: suit.limiting,
    sunSuitability: suit.sunlight,
    moistureSuitability: suit.moisture,
    tempSuitability: suit.temperature,
    stressDays: 0,
    tintOffset: rTint * 2 - 1,
    cellIndex: ci,
    reproCooldownDays: 0,
    deadDays: 0,
    isDynamic: true,
  };

  plants.push(plant);
  chunk.dirty = true;
  return plant;
}

/**
 * Helper to query a chunk's 2 m environment cell directly through the simulation module.
 * Useful for future weather/dispersal UI or tools.
 */
export function getChunkCellEnvironment(
  chunk: ChunkVegetationState,
  cellX: number,
  cellZ: number,
) {
  return getCellEnvironment(chunk.env, cellX, cellZ);
}
