export const CHUNK_SIZE = 128; // 1 unit = 1 metre
export const SEA_LEVEL = 0;
export const DEFAULT_LOAD_RADIUS = 6;
export const MIN_LOAD_RADIUS = 3;
export const MAX_LOAD_RADIUS = 9;
export const DEFAULT_SEED = 'embervale-742';

/** LOD vertex spacings in metres (1, 2, 4, 8, 16). */
export const LOD_SPACINGS = [1, 2, 4, 8, 16] as const;
export type LodLevel = 0 | 1 | 2 | 3 | 4;

export type BiomeId = 'forest' | 'desert' | 'mountain' | 'snow';
export type DebugMapMode = 'biome' | 'temperature' | 'moisture';
export type GameMode = 'title' | 'worlds' | 'controls' | 'playing' | 'paused' | 'skilltree' | 'inventory' | 'crafting' | 'spellcraft';

export interface BiomeWeights {
  forest: number;
  desert: number;
  mountain: number;
  snow: number;
  dominant: BiomeId;
  temperature: number; // 0..1 (normalized; 0 freezing, 1 hot)
  moisture: number;    // 0..1 (0 arid, 1 lush/wet)
  tempCelsius: number; // approximate real-feeling celsius readout
}

export interface LakeBasin {
  id: number;
  cx: number;
  cz: number;
  radiusX: number;
  radiusZ: number;
  angle: number;
  cosA: number;
  sinA: number;
  waterLevel: number;
  maxDepth: number;
  rimWidth: number;
  rimHeight: number;
  warpSeed: number;
}

export interface WaterMeshPayload {
  positions: Float32Array;
  normals: Float32Array;
  depths: Float32Array;
  /** 0 = ocean, 1 = inland lake */
  kind: 0 | 1;
  waterLevel: number;
}

export interface ChunkBuildRequest {
  id: number;
  seedHash: number;
  cx: number;
  cz: number;
  lod: LodLevel;
}

export interface ChunkBuildResult {
  id: number;
  cx: number;
  cz: number;
  lod: LodLevel;
  positions: Float32Array;
  normals: Float32Array;
  colors: Float32Array;
  lodColors: Float32Array;
  uvs: Float32Array;
  indices: Uint16Array;
  minY: number;
  maxY: number;
  waterMeshes: WaterMeshPayload[];
}

export interface TelemetrySnapshot {
  seed: string;
  loadRadius: number;
  x: number;
  y: number;
  z: number;
  groundY: number;
  waterY: number | null;
  chunkX: number;
  chunkZ: number;
  headingDeg: number;
  biome: BiomeId;
  biomeWeights: {
    forest: number;
    desert: number;
    mountain: number;
    snow: number;
  };
  tempCelsius: number;
  moisturePct: number;
  fps: number;
  loadedChunks: number;
  pendingChunks: number;
  lodCounts: [number, number, number, number];
  triangles: number;
  inWater: boolean;
  sprinting: boolean;
  pointerLocked: boolean;
}

export interface GameHudState {
  life: number;
  maxLife: number;
  mana: number;
  maxMana: number;
  isCasting: boolean;
  manaExhausted: boolean;
  sprinting: boolean;
  crouching?: boolean;
  inWater: boolean;
  pointerLocked: boolean;
  logToastSeq: number;
  logToastText: string | null;
  interactPrompt: string | null;
  interactKey: string | null;
  xp: number;
  shieldUnlocked: boolean;
  isBlocking: boolean;
  mainHandSpell: 'shock';
  offHandSpell: 'shock' | 'shield';
  timeOfDay: number;
  clockText: string;
  timePhase: 'dawn' | 'day' | 'dusk' | 'night';
  isNight: boolean;
  hunger: number;
  maxHunger: number;
  heldLog: boolean;
  heldToolName: string | null;
  heldToolDurPct: number | null;
  bagUsedSlots: number;
  bagTotalSlots: number;
  activeSpellName?: string | null;
  activeSpellSlot?: 0 | 1 | 2;
  holdingStaff?: boolean;
}

export interface SolidCollider {
  x: number;
  z: number;
  baseY: number;
  height: number;
  radius: number;
  kind: 'tree' | 'rock' | 'cactus';
}
