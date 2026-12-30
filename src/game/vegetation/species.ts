import { BiomeId } from '../types';

export type SpeciesId =
  // Forest
  | 'oak'
  | 'birch'
  | 'apple_tree'
  | 'fern'
  | 'meadow_grass'
  // Mountain
  | 'pine'
  | 'fir'
  | 'alpine_grass'
  // Desert
  | 'saguaro_cactus'
  | 'date_palm'
  | 'dry_shrub'
  // Snow
  | 'spruce'
  | 'dwarf_willow'
  | 'tundra_grass';

export type PlantCategory = 'tree' | 'cactus' | 'shrub' | 'fern' | 'grass';

export type GrowthStage = 'seed' | 'sapling' | 'young' | 'mature' | 'old' | 'dead';

export interface EnvRange {
  ideal: readonly [number, number];
  tolerated: readonly [number, number];
}

/**
 * Reserved metadata hooks for future stages (seed dispersal, grass spread, fruit, weather).
 * Not executed yet — present so species definitions remain forward-compatible.
 */
export interface FutureSpeciesHooks {
  canDisperseSeeds: boolean;
  canSpreadVegetatively: boolean;
  fruitKind:
    | 'apple'
    | 'acorn'
    | 'catkin'
    | 'pinecone'
    | 'fir_cone'
    | 'date'
    | 'cactus_fruit'
    | 'spruce_cone'
    | 'snow_berry'
    | null;
  weatherSensitivity: number; // 0..1 future wind/storm/drought sensitivity
}

export interface SpeciesVisualConfig {
  matureHeight: number;     // metres (average mature height before per-instance variance)
  canopyRadius: number;     // metres (visual crown radius at mature stage)
  trunkRadius: number;      // metres at base
  barkColor: string;        // sRGB hex (warm medium brown, never near black)
  barkColorAlt: string;     // sRGB hex (subtle variation)
  foliageColors: readonly [string, string, string]; // deep, mid, sunlit highlight sRGB hex
  accentColor?: string;     // subtle blossom/berry/highlight tint for future fruit hooks
  branchLevels: 1 | 2 | 3;  // branching recursion/hierarchy depth per species
  variations: 3 | 4;
}

export interface SpeciesDefinition {
  id: SpeciesId;
  name: string;
  category: PlantCategory;
  /** Primary and secondary biomes where this species naturally occurs. */
  biomes: readonly BiomeId[];
  /** Biome affinity multiplier (used when blending species across biome borders). */
  biomeAffinity: Partial<Record<BiomeId, number>>;
  sunlight: EnvRange;
  moisture: EnvRange;
  temperature: EnvRange;
  /** Maximum surface slope (0 = flat, 1 = vertical cliff). */
  maxSlope: number;
  /** Maximum terrain elevation in metres. */
  maxHeight: number;
  /** Minimum elevation above water level in metres. */
  minAboveWater: number;
  /** Game days required to progress from seed to mature. */
  growthDays: number;
  /** Total lifespan in game days before natural senescence & death. */
  lifespan: number;
  /** Minimum spacing in metres between same-layer neighbors. */
  spacing: number;
  /** Relative placement density (0..1). */
  density: number;
  /** 0 = scattered evenly, 1 = tightly clustered into groves/clumps. */
  groveClustering: number;
  /** Hardiness in stress days before sustained near-0 suitability kills the plant. */
  maxStressDays: number;
  /** Placement layer: canopy plants space against each other; understory grows beneath them. */
  layer: 'canopy' | 'understory';
  /** Relative height scale across growth stages [seed, sapling, young, mature, old, dead]. */
  stageScales: Record<GrowthStage, number>;
  visuals: SpeciesVisualConfig;
  future: FutureSpeciesHooks;
}

const TREE_STAGE_SCALES: Record<GrowthStage, number> = {
  seed: 0.14,
  sapling: 0.34,
  young: 0.68,
  mature: 1.0,
  old: 1.08,
  dead: 0.92,
};

const UNDERSTORY_STAGE_SCALES: Record<GrowthStage, number> = {
  seed: 0.22,
  sapling: 0.48,
  young: 0.78,
  mature: 1.0,
  old: 0.94,
  dead: 0.76,
};

export const ALL_SPECIES: readonly SpeciesDefinition[] = [
  // =========================================================================
  // FOREST
  // =========================================================================
  {
    id: 'oak',
    name: 'Oak',
    category: 'tree',
    biomes: ['forest'],
    biomeAffinity: { forest: 1.0, mountain: 0.14 },
    sunlight: { ideal: [0.55, 0.95], tolerated: [0.28, 1.0] },
    moisture: { ideal: [0.42, 0.80], tolerated: [0.20, 0.98] },
    temperature: { ideal: [0.38, 0.72], tolerated: [0.20, 0.88] },
    maxSlope: 0.26,
    maxHeight: 82,
    minAboveWater: 0.9,
    growthDays: 42,
    lifespan: 240,
    spacing: 8.6,
    density: 0.78,
    groveClustering: 0.72,
    maxStressDays: 28,
    layer: 'canopy',
    stageScales: TREE_STAGE_SCALES,
    visuals: {
      matureHeight: 11.5,
      canopyRadius: 4.8,
      trunkRadius: 0.56,
      barkColor: '#856347',
      barkColorAlt: '#725239',
      foliageColors: ['#2e6325', '#427f2e', '#65a23a'],
      accentColor: '#8c6239',
      branchLevels: 3,
      variations: 4,
    },
    future: { canDisperseSeeds: true, canSpreadVegetatively: false, fruitKind: 'acorn', weatherSensitivity: 0.45 },
  },
  {
    id: 'birch',
    name: 'Birch',
    category: 'tree',
    biomes: ['forest'],
    biomeAffinity: { forest: 0.85, mountain: 0.28, snow: 0.10 },
    sunlight: { ideal: [0.50, 0.95], tolerated: [0.30, 1.0] },
    moisture: { ideal: [0.38, 0.78], tolerated: [0.22, 0.95] },
    temperature: { ideal: [0.30, 0.64], tolerated: [0.16, 0.82] },
    maxSlope: 0.28,
    maxHeight: 94,
    minAboveWater: 0.85,
    growthDays: 28,
    lifespan: 145,
    spacing: 7.2,
    density: 0.64,
    groveClustering: 0.82,
    maxStressDays: 22,
    layer: 'canopy',
    stageScales: TREE_STAGE_SCALES,
    visuals: {
      matureHeight: 10.6,
      canopyRadius: 3.3,
      trunkRadius: 0.30,
      barkColor: '#ede7da',
      barkColorAlt: '#d9d1c2',
      foliageColors: ['#51852e', '#72a538', '#98c448'],
      accentColor: '#c4be58',
      branchLevels: 3,
      variations: 4,
    },
    future: { canDisperseSeeds: true, canSpreadVegetatively: false, fruitKind: 'catkin', weatherSensitivity: 0.55 },
  },
  {
    id: 'apple_tree',
    name: 'Apple Tree',
    category: 'tree',
    biomes: ['forest'],
    biomeAffinity: { forest: 0.52 },
    sunlight: { ideal: [0.60, 0.98], tolerated: [0.38, 1.0] },
    moisture: { ideal: [0.46, 0.78], tolerated: [0.28, 0.92] },
    temperature: { ideal: [0.44, 0.70], tolerated: [0.28, 0.84] },
    maxSlope: 0.20,
    maxHeight: 62,
    minAboveWater: 1.0,
    growthDays: 30,
    lifespan: 120,
    spacing: 7.8,
    density: 0.34,
    groveClustering: 0.58,
    maxStressDays: 18,
    layer: 'canopy',
    stageScales: TREE_STAGE_SCALES,
    visuals: {
      matureHeight: 6.8,
      canopyRadius: 3.4,
      trunkRadius: 0.34,
      barkColor: '#8c6749',
      barkColorAlt: '#78573d',
      foliageColors: ['#346926', '#4d8a30', '#7aac3e'],
      accentColor: '#d9534f',
      branchLevels: 3,
      variations: 4,
    },
    future: { canDisperseSeeds: true, canSpreadVegetatively: false, fruitKind: 'apple', weatherSensitivity: 0.6 },
  },
  {
    id: 'fern',
    name: 'Fern',
    category: 'fern',
    biomes: ['forest'],
    biomeAffinity: { forest: 0.92, mountain: 0.24 },
    sunlight: { ideal: [0.28, 0.78], tolerated: [0.12, 0.95] },
    moisture: { ideal: [0.50, 0.92], tolerated: [0.28, 1.0] },
    temperature: { ideal: [0.32, 0.72], tolerated: [0.18, 0.86] },
    maxSlope: 0.32,
    maxHeight: 88,
    minAboveWater: 0.5,
    growthDays: 8,
    lifespan: 45,
    spacing: 2.3,
    density: 0.56,
    groveClustering: 0.68,
    maxStressDays: 12,
    layer: 'understory',
    stageScales: UNDERSTORY_STAGE_SCALES,
    visuals: {
      matureHeight: 0.95,
      canopyRadius: 0.85,
      trunkRadius: 0.05,
      barkColor: '#567536',
      barkColorAlt: '#47612b',
      foliageColors: ['#2d6424', '#448530', '#68a63c'],
      branchLevels: 1,
      variations: 4,
    },
    future: { canDisperseSeeds: true, canSpreadVegetatively: true, fruitKind: null, weatherSensitivity: 0.7 },
  },
  {
    id: 'meadow_grass',
    name: 'Meadow Grass',
    category: 'grass',
    biomes: ['forest'],
    biomeAffinity: { forest: 1.0, mountain: 0.22 },
    sunlight: { ideal: [0.45, 1.0], tolerated: [0.20, 1.0] },
    moisture: { ideal: [0.34, 0.86], tolerated: [0.16, 1.0] },
    temperature: { ideal: [0.34, 0.78], tolerated: [0.18, 0.92] },
    maxSlope: 0.30,
    maxHeight: 86,
    minAboveWater: 0.45,
    growthDays: 5,
    lifespan: 30,
    spacing: 2.0,
    density: 0.88,
    groveClustering: 0.38,
    maxStressDays: 14,
    layer: 'understory',
    stageScales: UNDERSTORY_STAGE_SCALES,
    visuals: {
      matureHeight: 0.68,
      canopyRadius: 0.58,
      trunkRadius: 0.02,
      barkColor: '#5d8231',
      barkColorAlt: '#72943a',
      foliageColors: ['#3a6b24', '#548e2c', '#82b03d'],
      branchLevels: 1,
      variations: 4,
    },
    future: { canDisperseSeeds: true, canSpreadVegetatively: true, fruitKind: null, weatherSensitivity: 0.65 },
  },

  // =========================================================================
  // MOUNTAIN
  // =========================================================================
  {
    id: 'pine',
    name: 'Pine',
    category: 'tree',
    biomes: ['mountain'],
    biomeAffinity: { mountain: 1.0, forest: 0.24, snow: 0.22 },
    sunlight: { ideal: [0.45, 1.0], tolerated: [0.24, 1.0] },
    moisture: { ideal: [0.30, 0.76], tolerated: [0.15, 0.96] },
    temperature: { ideal: [0.22, 0.58], tolerated: [0.10, 0.76] },
    maxSlope: 0.34,
    maxHeight: 112,
    minAboveWater: 0.9,
    growthDays: 38,
    lifespan: 260,
    spacing: 7.4,
    density: 0.82,
    groveClustering: 0.74,
    maxStressDays: 30,
    layer: 'canopy',
    stageScales: TREE_STAGE_SCALES,
    visuals: {
      matureHeight: 13.5,
      canopyRadius: 3.1,
      trunkRadius: 0.42,
      barkColor: '#815f42',
      barkColorAlt: '#6e5037',
      foliageColors: ['#224e2b', '#306936', '#468642'],
      accentColor: '#7f5634',
      branchLevels: 2,
      variations: 4,
    },
    future: { canDisperseSeeds: true, canSpreadVegetatively: false, fruitKind: 'pinecone', weatherSensitivity: 0.35 },
  },
  {
    id: 'fir',
    name: 'Fir',
    category: 'tree',
    biomes: ['mountain'],
    biomeAffinity: { mountain: 0.92, snow: 0.34, forest: 0.16 },
    sunlight: { ideal: [0.40, 0.95], tolerated: [0.20, 1.0] },
    moisture: { ideal: [0.38, 0.84], tolerated: [0.18, 0.98] },
    temperature: { ideal: [0.18, 0.52], tolerated: [0.06, 0.70] },
    maxSlope: 0.35,
    maxHeight: 116,
    minAboveWater: 0.9,
    growthDays: 44,
    lifespan: 280,
    spacing: 7.2,
    density: 0.76,
    groveClustering: 0.78,
    maxStressDays: 32,
    layer: 'canopy',
    stageScales: TREE_STAGE_SCALES,
    visuals: {
      matureHeight: 14.2,
      canopyRadius: 3.3,
      trunkRadius: 0.44,
      barkColor: '#7b5d47',
      barkColorAlt: '#694f3c',
      foliageColors: ['#1f4a31', '#2c623d', '#427c4a'],
      accentColor: '#6c5938',
      branchLevels: 2,
      variations: 4,
    },
    future: { canDisperseSeeds: true, canSpreadVegetatively: false, fruitKind: 'fir_cone', weatherSensitivity: 0.30 },
  },
  {
    id: 'alpine_grass',
    name: 'Alpine Grass',
    category: 'grass',
    biomes: ['mountain'],
    biomeAffinity: { mountain: 0.95, snow: 0.20, forest: 0.12 },
    sunlight: { ideal: [0.48, 1.0], tolerated: [0.22, 1.0] },
    moisture: { ideal: [0.26, 0.78], tolerated: [0.12, 0.95] },
    temperature: { ideal: [0.18, 0.56], tolerated: [0.06, 0.74] },
    maxSlope: 0.36,
    maxHeight: 118,
    minAboveWater: 0.5,
    growthDays: 6,
    lifespan: 34,
    spacing: 2.0,
    density: 0.76,
    groveClustering: 0.46,
    maxStressDays: 18,
    layer: 'understory',
    stageScales: UNDERSTORY_STAGE_SCALES,
    visuals: {
      matureHeight: 0.58,
      canopyRadius: 0.54,
      trunkRadius: 0.02,
      barkColor: '#69803f',
      barkColorAlt: '#7e8c45',
      foliageColors: ['#4a682e', '#688339', '#94a24d'],
      branchLevels: 1,
      variations: 4,
    },
    future: { canDisperseSeeds: true, canSpreadVegetatively: true, fruitKind: null, weatherSensitivity: 0.40 },
  },

  // =========================================================================
  // DESERT
  // =========================================================================
  {
    id: 'saguaro_cactus',
    name: 'Saguaro Cactus',
    category: 'cactus',
    biomes: ['desert'],
    biomeAffinity: { desert: 1.0 },
    sunlight: { ideal: [0.72, 1.0], tolerated: [0.48, 1.0] },
    moisture: { ideal: [0.05, 0.28], tolerated: [0.0, 0.44] },
    temperature: { ideal: [0.62, 0.98], tolerated: [0.44, 1.0] },
    maxSlope: 0.24,
    maxHeight: 74,
    minAboveWater: 1.1,
    growthDays: 65,
    lifespan: 320,
    spacing: 10.5,
    density: 0.52,
    groveClustering: 0.48,
    maxStressDays: 42,
    layer: 'canopy',
    stageScales: TREE_STAGE_SCALES,
    visuals: {
      matureHeight: 6.4,
      canopyRadius: 1.4,
      trunkRadius: 0.34,
      barkColor: '#58824e',
      barkColorAlt: '#4b7042',
      foliageColors: ['#47703e', '#58854d', '#729e60'],
      accentColor: '#cf4678',
      branchLevels: 2,
      variations: 4,
    },
    future: { canDisperseSeeds: true, canSpreadVegetatively: false, fruitKind: 'cactus_fruit', weatherSensitivity: 0.15 },
  },
  {
    id: 'date_palm',
    name: 'Date Palm',
    category: 'tree',
    biomes: ['desert'],
    biomeAffinity: { desert: 0.65, forest: 0.10 },
    sunlight: { ideal: [0.68, 1.0], tolerated: [0.45, 1.0] },
    moisture: { ideal: [0.36, 0.82], tolerated: [0.20, 0.98] },
    temperature: { ideal: [0.60, 0.96], tolerated: [0.46, 1.0] },
    maxSlope: 0.20,
    maxHeight: 54,
    minAboveWater: 0.6,
    growthDays: 36,
    lifespan: 185,
    spacing: 8.8,
    density: 0.62,
    groveClustering: 0.80,
    maxStressDays: 24,
    layer: 'canopy',
    stageScales: TREE_STAGE_SCALES,
    visuals: {
      matureHeight: 10.2,
      canopyRadius: 3.9,
      trunkRadius: 0.32,
      barkColor: '#9e7c5a',
      barkColorAlt: '#89694b',
      foliageColors: ['#3e6c2e', '#588c38', '#83ab46'],
      accentColor: '#c98834',
      branchLevels: 1,
      variations: 4,
    },
    future: { canDisperseSeeds: true, canSpreadVegetatively: false, fruitKind: 'date', weatherSensitivity: 0.42 },
  },
  {
    id: 'dry_shrub',
    name: 'Dry Shrub',
    category: 'shrub',
    biomes: ['desert'],
    biomeAffinity: { desert: 0.95, mountain: 0.10 },
    sunlight: { ideal: [0.60, 1.0], tolerated: [0.35, 1.0] },
    moisture: { ideal: [0.06, 0.36], tolerated: [0.0, 0.56] },
    temperature: { ideal: [0.52, 0.96], tolerated: [0.34, 1.0] },
    maxSlope: 0.30,
    maxHeight: 78,
    minAboveWater: 0.6,
    growthDays: 10,
    lifespan: 58,
    spacing: 2.8,
    density: 0.56,
    groveClustering: 0.52,
    maxStressDays: 30,
    layer: 'understory',
    stageScales: UNDERSTORY_STAGE_SCALES,
    visuals: {
      matureHeight: 1.05,
      canopyRadius: 0.92,
      trunkRadius: 0.08,
      barkColor: '#8f795c',
      barkColorAlt: '#7a664d',
      foliageColors: ['#747744', '#929152', '#b0a761'],
      branchLevels: 2,
      variations: 4,
    },
    future: { canDisperseSeeds: true, canSpreadVegetatively: false, fruitKind: null, weatherSensitivity: 0.20 },
  },

  // =========================================================================
  // SNOW
  // =========================================================================
  {
    id: 'spruce',
    name: 'Spruce',
    category: 'tree',
    biomes: ['snow'],
    biomeAffinity: { snow: 0.92, mountain: 0.36 },
    sunlight: { ideal: [0.38, 0.92], tolerated: [0.18, 1.0] },
    moisture: { ideal: [0.32, 0.80], tolerated: [0.14, 0.96] },
    temperature: { ideal: [0.08, 0.34], tolerated: [0.0, 0.52] },
    maxSlope: 0.32,
    maxHeight: 112, // Keep clear of high rocky/bare snowline peaks
    minAboveWater: 0.9,
    growthDays: 48,
    lifespan: 300,
    spacing: 7.8,
    density: 0.68,
    groveClustering: 0.76,
    maxStressDays: 34,
    layer: 'canopy',
    stageScales: TREE_STAGE_SCALES,
    visuals: {
      matureHeight: 12.8,
      canopyRadius: 2.9,
      trunkRadius: 0.40,
      barkColor: '#775c48',
      barkColorAlt: '#664e3c',
      foliageColors: ['#244d41', '#326654', '#638880'],
      accentColor: '#714f38',
      branchLevels: 2,
      variations: 4,
    },
    future: { canDisperseSeeds: true, canSpreadVegetatively: false, fruitKind: 'spruce_cone', weatherSensitivity: 0.25 },
  },
  {
    id: 'dwarf_willow',
    name: 'Dwarf Willow',
    category: 'shrub',
    biomes: ['snow'],
    biomeAffinity: { snow: 0.86, mountain: 0.20 },
    sunlight: { ideal: [0.40, 0.95], tolerated: [0.18, 1.0] },
    moisture: { ideal: [0.30, 0.84], tolerated: [0.14, 0.98] },
    temperature: { ideal: [0.04, 0.32], tolerated: [0.0, 0.48] },
    maxSlope: 0.30,
    maxHeight: 114,
    minAboveWater: 0.6,
    growthDays: 18,
    lifespan: 90,
    spacing: 3.4,
    density: 0.52,
    groveClustering: 0.64,
    maxStressDays: 26,
    layer: 'understory',
    stageScales: UNDERSTORY_STAGE_SCALES,
    visuals: {
      matureHeight: 1.45,
      canopyRadius: 1.25,
      trunkRadius: 0.10,
      barkColor: '#817061',
      barkColorAlt: '#6e5f52',
      foliageColors: ['#4f6b5a', '#69866e', '#92a88f'],
      accentColor: '#bc4669',
      branchLevels: 2,
      variations: 4,
    },
    future: { canDisperseSeeds: true, canSpreadVegetatively: true, fruitKind: 'snow_berry', weatherSensitivity: 0.28 },
  },
  {
    id: 'tundra_grass',
    name: 'Tundra Grass',
    category: 'grass',
    biomes: ['snow'],
    biomeAffinity: { snow: 0.88, mountain: 0.16 },
    sunlight: { ideal: [0.42, 1.0], tolerated: [0.20, 1.0] },
    moisture: { ideal: [0.22, 0.78], tolerated: [0.08, 0.96] },
    temperature: { ideal: [0.04, 0.34], tolerated: [0.0, 0.50] },
    maxSlope: 0.34,
    maxHeight: 116,
    minAboveWater: 0.5,
    growthDays: 7,
    lifespan: 36,
    spacing: 2.2,
    density: 0.64,
    groveClustering: 0.48,
    maxStressDays: 22,
    layer: 'understory',
    stageScales: UNDERSTORY_STAGE_SCALES,
    visuals: {
      matureHeight: 0.48,
      canopyRadius: 0.50,
      trunkRadius: 0.02,
      barkColor: '#8e8864',
      barkColorAlt: '#7a7555',
      foliageColors: ['#687250', '#889065', '#b0ae82'],
      branchLevels: 1,
      variations: 4,
    },
    future: { canDisperseSeeds: true, canSpreadVegetatively: true, fruitKind: null, weatherSensitivity: 0.22 },
  },
];

export const SPECIES_BY_ID: Record<SpeciesId, SpeciesDefinition> = ALL_SPECIES.reduce(
  (acc, sp) => {
    acc[sp.id] = sp;
    return acc;
  },
  {} as Record<SpeciesId, SpeciesDefinition>,
);

export const CANOPY_SPECIES: readonly SpeciesDefinition[] = ALL_SPECIES.filter(
  (s) => s.layer === 'canopy',
);

export const UNDERSTORY_SPECIES: readonly SpeciesDefinition[] = ALL_SPECIES.filter(
  (s) => s.layer === 'understory',
);
