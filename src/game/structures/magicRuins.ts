/**
 * Pure deterministic placement & stone-layout generator for procedural Magic Ruins.
 * Intentionally contains ZERO Three.js imports so terrain, vegetation, and rock modules
 * can query ruin clearings cleanly without rendering dependencies.
 */

import { hash2D, mix32 } from '../noise';
import { findScenicSpawn, sampleSlope, sampleTerrainFull } from '../terrainMath';
import { SEA_LEVEL } from '../types';
import { MAGIC_TYPES, MagicTypeId } from './magicTypes';

/** Macro-grid spacing (metres) keeping procedural ruins far apart across the world. */
export const RUIN_CELL_SIZE = 680;
/** Minimum exclusion distance (metres) between spawn ruin and any regional ruin. */
export const SPAWN_RUIN_EXCLUSION_DIST = 440;
/** Inner glowing magic circle stone disc radius (metres). */
export const RUIN_INNER_RADIUS = 3.55;
/** Outer curb stone ring radius (metres). */
export const RUIN_CURB_OUTER_RADIUS = 4.48;
/** Radius cleared of trees so each ruin sits in a natural sunlit clearing (metres). */
export const RUIN_TREE_CLEARING_RADIUS = 13.5;
/** Radius cleared of random boulders & tall shrubs (metres). */
export const RUIN_PROP_CLEARING_RADIUS = 9.5;
/** Inner radius cleared of grass tufts so the glowing stone floor stays crisp (metres). */
export const RUIN_GRASS_CLEARING_RADIUS = 5.6;

/** Secret underground chamber & central staircase dimensions (ruin-local coords: +Z toward spawn, -Z forward). */
export const STAIR_HALF_WIDTH = 1.42;
export const STAIR_OPEN_Z_NEAR = 1.38;
export const STAIR_OPEN_Z_FAR = -2.42;
export const STAIR_STEP_COUNT = 16;
export const STAIR_STEP_RUN = 0.56;
export const STAIR_STEP_RISE = 0.40;
export const STAIR_TOTAL_RUN = STAIR_STEP_COUNT * STAIR_STEP_RUN; // 8.96 m
export const STAIR_TOTAL_DROP = STAIR_STEP_COUNT * STAIR_STEP_RISE; // 6.40 m
export const STAIR_END_LZ = STAIR_OPEN_Z_NEAR - STAIR_TOTAL_RUN; // -7.58 m
export const CHAMBER_FLOOR_DROP = 15.0; // 15 m below platformY so ceiling stays fully buried underground
export const CHAMBER_RADIUS = 9.2;
export const CHAMBER_WALK_RADIUS = 7.95;
export const CHAMBER_HEIGHT = 5.35;
export const CHAMBER_CENTER_LZ = STAIR_END_LZ - CHAMBER_RADIUS + 0.65; // -16.13 m (same horizontal layout)

/** Transform world (gx, gz) offset from ruin center into ruin-local (lx, lz). */
export function worldDeltaToRuinLocal(
  dx: number,
  dz: number,
  rotationY: number,
): [number, number] {
  const c = Math.cos(rotationY);
  const s = Math.sin(rotationY);
  return [dx * c - dz * s, dx * s + dz * c];
}

/** Transform ruin-local (lx, lz) into world offset (dx, dz) from ruin center. */
export function ruinLocalToWorldDelta(
  lx: number,
  lz: number,
  rotationY: number,
): [number, number] {
  const c = Math.cos(rotationY);
  const s = Math.sin(rotationY);
  return [lx * c + lz * s, -lx * s + lz * c];
}

export type RuinPillarKind = 'tall' | 'medium' | 'short' | 'stump';

export interface RuinCurbStone {
  angleStart: number;
  angleEnd: number;
  innerR: number;
  outerR: number;
  height: number;
  sinkDepth: number;
  radialOffset: number;
  tiltX: number;
  tiltZ: number;
  seed: number;
  shade: number;
}

export interface RuinPillarPlacement {
  kind: RuinPillarKind;
  /** Global position (metres). */
  x: number;
  /** Exact terrain height beneath plinth center (metres). */
  groundY: number;
  z: number;
  /** Facing angle pointing roughly inward toward circle center. */
  rotY: number;
  /** Subtle weathering lean in radians. */
  tiltX: number;
  tiltZ: number;
  width: number;
  depth: number;
  /** Shaft height above plinth top (metres). */
  shaftHeight: number;
  plinthSize: number;
  plinthHeight: number;
  /** Depth to extend the lower plinth foundation downward so downhill corners never float. */
  sinkDepth: number;
  hasCap: boolean;
  capTiltX: number;
  capTiltZ: number;
  capOffsetX: number;
  capOffsetZ: number;
  runeVariant: 0 | 1 | 2 | 3;
  showRuneFront: boolean;
  showRuneBack: boolean;
  /** Solid cylinder collision radius (metres). */
  colliderRadius: number;
  /** Total height from groundY to top (metres). */
  totalHeight: number;
  seed: number;
  shade: number;
}

export interface RuinFallenPillar {
  x: number;
  groundY: number;
  z: number;
  rotY: number;
  /** Pitch resting against terrain slope (radians). */
  pitch: number;
  roll: number;
  length: number;
  width: number;
  depth: number;
  runeVariant: 0 | 1 | 2 | 3;
  seed: number;
  shade: number;
}

export interface RuinSlabStone {
  x: number;
  groundY: number;
  z: number;
  rotY: number;
  tiltX: number;
  tiltZ: number;
  /** Extra vertical sink added on sloped ground so no corner hovers. */
  extraSink: number;
  scaleX: number;
  scaleY: number;
  scaleZ: number;
  /** 'slab' = flat stepping stone/broken plate, 'chunk' = angular rubble boulder */
  kind: 'slab' | 'chunk';
  seed: number;
  shade: number;
}

export interface RuinGrassTuft {
  x: number;
  groundY: number;
  z: number;
  rotY: number;
  scale: number;
  shade: number;
}

export interface MagicRuinData {
  id: number;
  cellX: number;
  cellZ: number;
  isSpawn: boolean;
  magicType: MagicTypeId;
  x: number;
  z: number;
  /** Ground height at center of the ruin (metres). */
  centerGroundY: number;
  /** Top elevation of the flat circular magic floor disc (metres). */
  platformY: number;
  /** Depth to extend the main stone dais skirt downward past the lowest ground under the ring. */
  platformFoundationDepth: number;
  /** Local forward/facing rotation of the ruin layout (radians). */
  rotationY: number;
  /** Suggested player spawn position standing on the magic circle facing the twin pillars. */
  spawnPlayerX: number;
  spawnPlayerZ: number;
  spawnPlayerYaw: number;
  curbStones: RuinCurbStone[];
  pillars: RuinPillarPlacement[];
  fallenPillars: RuinFallenPillar[];
  slabs: RuinSlabStone[];
  grassTufts: RuinGrassTuft[];
}

interface SeedRuinCache {
  seedHash: number;
  spawnRuin: MagicRuinData;
  cellCache: Map<string, MagicRuinData | null>;
}

let activeCache: SeedRuinCache | null = null;

function cellKey(cx: number, cz: number): string {
  return `${cx},${cz}`;
}

interface FootprintFlatness {
  centerH: number;
  minH: number;
  maxH: number;
  avgH: number;
  spread: number;
}

/** Measure true elevation spread across the entire ruin footprint (pillars + outer slabs). */
function measureFootprintFlatness(cx: number, cz: number, seedHash: number): FootprintFlatness {
  const centerS = sampleTerrainFull(cx, cz, seedHash);
  let minH = centerS.height;
  let maxH = centerS.height;
  let sumH = centerS.height;
  let count = 1;

  for (const rad of [4.2, 6.2]) {
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const s = sampleTerrainFull(cx + Math.cos(a) * rad, cz + Math.sin(a) * rad, seedHash);
      if (s.inLake || s.height < SEA_LEVEL + 2.5) {
        return { centerH: centerS.height, minH: s.height, maxH: s.height, avgH: s.height, spread: 999 };
      }
      if (s.height < minH) minH = s.height;
      if (s.height > maxH) maxH = s.height;
      sumH += s.height;
      count++;
    }
  }
  return {
    centerH: centerS.height,
    minH,
    maxH,
    avgH: sumH / count,
    spread: maxH - minH,
  };
}

/** Deterministically search outward from the scenic spawn point to find the flattest meadow site. */
function findFlattestSpawnSite(seedHash: number): { x: number; z: number } {
  const scenic = findScenicSpawn(seedHash);
  let bestX = scenic.x;
  let bestZ = scenic.z;
  let bestScore = Infinity;

  // Scan rings up to ~280 m around scenic spawn to pick genuinely flat land for the magic circle
  const step = 20;
  for (let ring = 0; ring <= 14; ring++) {
    const count = ring === 0 ? 1 : ring * 8;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      const dist = ring * step;
      const x = Math.round(scenic.x + Math.cos(a) * dist);
      const z = Math.round(scenic.z + Math.sin(a) * dist);
      const s = sampleTerrainFull(x, z, seedHash);
      if (s.inLake || s.height < SEA_LEVEL + 4.5 || s.height > 58) continue;

      const flat = measureFootprintFlatness(x, z, seedHash);
      if (flat.spread > 4.5) continue;

      // Strongly minimize elevation spread with only tiny distance preference
      const score = flat.spread * 6.0 + dist * 0.008;
      if (score < bestScore) {
        bestScore = score;
        bestX = x;
        bestZ = z;
      }
    }
    if (bestScore < 3.6 && ring >= 3) break;
  }

  return { x: bestX, z: bestZ };
}

function getCache(seedHash: number): SeedRuinCache {
  if (activeCache && activeCache.seedHash === seedHash) {
    return activeCache;
  }
  const spawn = findFlattestSpawnSite(seedHash);
  const spawnRuin = buildRuinLayout(
    spawn.x,
    spawn.z,
    seedHash,
    true,
    0,
    0,
    pickSpawnMagicType(seedHash),
  );
  activeCache = {
    seedHash,
    spawnRuin,
    cellCache: new Map<string, MagicRuinData | null>(),
  };
  return activeCache;
}

function pickSpawnMagicType(_seedHash: number): MagicTypeId {
  // Always spawn the starting ruin in solar yellow (Protection school)
  return 'protection';
}

function pickRegionalMagicType(cellX: number, cellZ: number, seedHash: number): MagicTypeId {
  // Deterministic offset mixed with cell parity so neighboring ruins vary smoothly across all 6 schools
  const baseOffset = mix32(seedHash ^ 0x2468ace1) % MAGIC_TYPES.length;
  const parity = (((cellX * 2 + cellZ * 3) % MAGIC_TYPES.length) + MAGIC_TYPES.length) % MAGIC_TYPES.length;
  const jitter = Math.floor(hash2D(cellX, cellZ, mix32(seedHash ^ 0x77b139d5)) * 2);
  const idx = (baseOffset + parity + jitter) % MAGIC_TYPES.length;
  return MAGIC_TYPES[idx].id;
}

/** Deterministic PRNG helper strictly for ruin stone variation. */
function makeRng(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildRuinLayout(
  cx: number,
  cz: number,
  seedHash: number,
  isSpawn: boolean,
  cellX: number,
  cellZ: number,
  magicType: MagicTypeId,
): MagicRuinData {
  const ruinSeed = mix32(
    (isSpawn ? 0x9e3779b9 : ((cellX * 73856093) ^ (cellZ * 19349663))) ^
      seedHash ^
      0x4f1bbcdc,
  );
  const rng = makeRng(ruinSeed);

  const centerGroundY = sampleTerrainFull(cx, cz, seedHash).height;

  // Sample inner disc & outer dais apron so platform stays 100% visible uphill and deeply anchored downhill
  let maxInnerY = centerGroundY;
  let minDaisY = centerGroundY;
  let sumInnerY = centerGroundY;
  let innerCount = 1;
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const hInner = sampleTerrainFull(
      cx + Math.cos(a) * (RUIN_INNER_RADIUS + 0.15),
      cz + Math.sin(a) * (RUIN_INNER_RADIUS + 0.15),
      seedHash,
    ).height;
    const hOuter = sampleTerrainFull(
      cx + Math.cos(a) * (RUIN_CURB_OUTER_RADIUS + 0.45),
      cz + Math.sin(a) * (RUIN_CURB_OUTER_RADIUS + 0.45),
      seedHash,
    ).height;
    if (hInner > maxInnerY) maxInnerY = hInner;
    if (hInner < minDaisY) minDaisY = hInner;
    if (hOuter < minDaisY) minDaisY = hOuter;
    sumInnerY += hInner;
    innerCount++;
  }
  const avgInnerY = sumInnerY / innerCount;
  // Sit close to ground (slightly sunk into uphill turf if needed, never soaring high)
  const platformY = Math.max(avgInnerY + 0.12, maxInnerY + 0.02);
  const platformFoundationDepth = Math.max(2.6, platformY - minDaisY + 1.5);

  // Align ruin facing with organic deterministic rotation
  const rotationY = rng() * Math.PI * 2;
  const fwdX = -Math.sin(rotationY);
  const fwdZ = -Math.cos(rotationY);

  // Player spawns just outside the ruin entrance (11.4 m back along -fwd), safe from the hovering
  // Soul Guardian inside the circle while looking straight across the magic circle & twin monoliths.
  const spawnDist = 11.4;
  const spawnPlayerX = cx - fwdX * spawnDist;
  const spawnPlayerZ = cz - fwdZ * spawnDist;
  const spawnPlayerYaw = rotationY;

  // ---------------------------------------------------------------------------
  // 1. Segmented outer stone curb ring (14–16 carved wedge blocks with natural gaps)
  // ---------------------------------------------------------------------------
  const curbCount = 14 + Math.floor(rng() * 3);
  const curbStones: RuinCurbStone[] = [];
  const gapIndexA = Math.floor(rng() * curbCount);
  const gapIndexB = (gapIndexA + 5 + Math.floor(rng() * 5)) % curbCount;
  const segStep = (Math.PI * 2) / curbCount;

  for (let i = 0; i < curbCount; i++) {
    if (i === gapIndexA && rng() < 0.75) continue;
    if (i === gapIndexB && rng() < 0.45) continue;
    const a0 = i * segStep + 0.03 + (rng() - 0.5) * 0.02;
    const a1 = (i + 1) * segStep - 0.03 + (rng() - 0.5) * 0.02;
    const innerR = RUIN_INNER_RADIUS - 0.06 + (rng() - 0.5) * 0.08;
    const outerR = RUIN_CURB_OUTER_RADIUS + (rng() - 0.5) * 0.22;
    const radialOffset = (rng() - 0.5) * 0.12;
    const midA = (a0 + a1) * 0.5;
    const checkR = outerR + radialOffset;
    // Match ExtrudeGeometry rotateX(-PI/2) mapping: (cos a, -sin a)
    const minCurbGround = Math.min(
      sampleTerrainFull(cx + Math.cos(a0) * checkR, cz - Math.sin(a0) * checkR, seedHash).height,
      sampleTerrainFull(cx + Math.cos(midA) * checkR, cz - Math.sin(midA) * checkR, seedHash).height,
      sampleTerrainFull(cx + Math.cos(a1) * checkR, cz - Math.sin(a1) * checkR, seedHash).height,
    );
    const sinkDepth = Math.max(1.5, platformY - minCurbGround + 1.15);

    curbStones.push({
      angleStart: a0,
      angleEnd: Math.max(a0 + 0.12, a1),
      innerR,
      outerR,
      height: 0.24 + rng() * 0.14,
      sinkDepth,
      radialOffset,
      tiltX: (rng() - 0.5) * 0.045,
      tiltZ: (rng() - 0.5) * 0.045,
      seed: Math.floor(rng() * 99999),
      shade: 0.88 + rng() * 0.20,
    });
  }

  // ---------------------------------------------------------------------------
  // 2. Standing rune pillars on stepped plinths (image 1 inspired composition)
  // ---------------------------------------------------------------------------
  // Relative angles around forward axis (0 = straight ahead through the vista, PI = behind spawn)
  // Left/right tall monoliths frame the forward view while shorter broken pillars sit behind/side.
  const baseAngles: Array<{ ang: number; kind: RuinPillarKind }> = [
    { ang: -Math.PI * 0.42, kind: 'tall' },   // hero left monolith
    { ang: Math.PI * 0.42, kind: 'tall' },    // hero right monolith
    { ang: -Math.PI * 0.16, kind: 'medium' }, // back-left flanking pillar
    { ang: Math.PI * 0.16, kind: 'medium' },  // back-right flanking pillar
    { ang: -Math.PI * 0.68, kind: 'short' },  // near-left broken pillar
    { ang: Math.PI * 0.68, kind: rng() < 0.55 ? 'stump' : 'short' }, // near-right stump or short
  ];

  // Give each ruin individual pillar layout variety while preserving the dramatic silhouette
  const flipSide = rng() < 0.5 ? -1 : 1;
  const variantRoll = rng();
  if (variantRoll < 0.35) {
    // Slightly asymmetric tall monolith placement
    baseAngles[0].ang += flipSide * 0.12;
    baseAngles[2].kind = 'short';
    baseAngles[4].kind = 'medium';
  } else if (variantRoll > 0.72) {
    // One rear pillar crumbled completely (becomes extra fallen pillar!)
    baseAngles[3].kind = 'stump';
    baseAngles[5].kind = 'short';
  }

  const pillars: RuinPillarPlacement[] = [];
  for (let i = 0; i < baseAngles.length; i++) {
    const slot = baseAngles[i];
    const relAng = slot.ang + (rng() - 0.5) * 0.16;
    const worldAng = rotationY + relAng;
    const ringR = 5.15 + (slot.kind === 'tall' ? 0.12 : 0) + (rng() - 0.5) * 0.52;
    const px = cx - Math.sin(worldAng) * ringR;
    const pz = cz - Math.cos(worldAng) * ringR;
    const groundY = sampleTerrainFull(px, pz, seedHash).height;

    const plinthHeight = slot.kind === 'tall' ? 0.72 + rng() * 0.18 : 0.56 + rng() * 0.16;
    const plinthSize = slot.kind === 'tall' ? 1.56 + rng() * 0.18 : 1.24 + rng() * 0.18;
    const width = slot.kind === 'tall' ? 0.96 + rng() * 0.16 : 0.80 + rng() * 0.14;
    const depth = width * (0.86 + rng() * 0.22);

    let shaftHeight: number;
    let hasCap = false;
    if (slot.kind === 'tall') {
      shaftHeight = 3.55 + rng() * 0.95;
      hasCap = rng() < 0.88;
    } else if (slot.kind === 'medium') {
      shaftHeight = 1.65 + rng() * 0.75;
      hasCap = false;
    } else if (slot.kind === 'short') {
      shaftHeight = 0.95 + rng() * 0.58;
      hasCap = false;
    } else {
      shaftHeight = 0.32 + rng() * 0.34;
      hasCap = false;
    }

    // Rotate inner face toward center of the magic circle with subtle angle jitter
    const inwardYaw = Math.atan2(cx - px, cz - pz) + (rng() - 0.5) * 0.22;

    // Sample all 4 corners of the plinth base so foundation reaches past the lowest slope corner
    const pHalf = plinthSize * 0.58;
    const c1 = sampleTerrainFull(px - pHalf, pz - pHalf, seedHash).height;
    const c2 = sampleTerrainFull(px + pHalf, pz - pHalf, seedHash).height;
    const c3 = sampleTerrainFull(px - pHalf, pz + pHalf, seedHash).height;
    const c4 = sampleTerrainFull(px + pHalf, pz + pHalf, seedHash).height;
    const minCornerY = Math.min(groundY, c1, c2, c3, c4);
    const maxCornerY = Math.max(groundY, c1, c2, c3, c4);
    const seatedY = groundY - 0.12 - Math.min(0.45, (maxCornerY - minCornerY) * 0.25);
    const sinkDepth = Math.max(1.35, seatedY - minCornerY + 1.05);

    pillars.push({
      kind: slot.kind,
      x: px,
      groundY: seatedY,
      z: pz,
      rotY: inwardYaw,
      tiltX: (rng() - 0.5) * (slot.kind === 'tall' ? 0.05 : 0.08),
      tiltZ: (rng() - 0.5) * (slot.kind === 'tall' ? 0.05 : 0.08),
      width,
      depth,
      shaftHeight,
      plinthSize,
      plinthHeight,
      sinkDepth,
      hasCap,
      capTiltX: (rng() - 0.5) * 0.14,
      capTiltZ: (rng() - 0.5) * 0.14,
      capOffsetX: (rng() - 0.5) * 0.10,
      capOffsetZ: (rng() - 0.5) * 0.10,
      runeVariant: Math.floor(rng() * 4) as 0 | 1 | 2 | 3,
      showRuneFront: slot.kind !== 'stump' || rng() < 0.45,
      showRuneBack: slot.kind === 'tall' || (slot.kind === 'medium' && rng() < 0.6),
      colliderRadius: Math.max(plinthSize * 0.44, width * 0.58),
      totalHeight: plinthHeight + shaftHeight + (hasCap ? 0.55 : 0),
      seed: Math.floor(rng() * 99999),
      shade: 0.91 + rng() * 0.16,
    });
  }

  // ---------------------------------------------------------------------------
  // 3. Fallen / toppled rune pillar segments near the perimeter
  // ---------------------------------------------------------------------------
  const fallenCount = 1 + (rng() < 0.72 ? 1 : 0);
  const fallenPillars: RuinFallenPillar[] = [];
  for (let i = 0; i < fallenCount; i++) {
    // Default foreground-right & optional foreground-left framing positions
    const baseRel = i === 0 ? Math.PI * 0.80 : -Math.PI * 0.84;
    const relAng = baseRel + (rng() - 0.5) * 0.34;
    const worldAng = rotationY + relAng;
    const dist = 5.45 + rng() * 1.15;
    const fx = cx - Math.sin(worldAng) * dist;
    const fz = cz - Math.cos(worldAng) * dist;
    const fgY = sampleTerrainFull(fx, fz, seedHash).height;

    // Slight radial/diagonal resting angle so the glowing side runes catch the player's eye
    const radialYaw = Math.atan2(cx - fx, cz - fz) + (i === 0 ? 0.58 : -0.52) + (rng() - 0.5) * 0.35;
    const fLen = 2.15 + rng() * 0.95;
    const fWid = 0.74 + rng() * 0.18;
    const fDep = 0.68 + rng() * 0.16;

    // Sample terrain beneath BOTH ends & sides so the fallen pillar hugs the slope cleanly
    const dirX = Math.sin(radialYaw);
    const dirZ = Math.cos(radialYaw);
    const halfL = fLen * 0.45;
    const endNegY = sampleTerrainFull(fx - dirX * halfL, fz - dirZ * halfL, seedHash).height;
    const endPosY = sampleTerrainFull(fx + dirX * halfL, fz + dirZ * halfL, seedHash).height;
    // Ry(yaw) maps local +X to world (+dirZ, -dirX)
    const sideLeftY = sampleTerrainFull(fx - dirZ * 0.35, fz + dirX * 0.35, seedHash).height;
    const sideRightY = sampleTerrainFull(fx + dirZ * 0.35, fz - dirX * 0.35, seedHash).height;
    const slopePitch = Math.atan2(endNegY - endPosY, Math.max(0.5, fLen * 0.9));
    const slopeRoll = Math.atan2(sideRightY - sideLeftY, 0.7);
    const embeddedY = Math.min(fgY, (endNegY + endPosY) * 0.5) - Math.abs(endPosY - endNegY) * 0.08;

    fallenPillars.push({
      x: fx,
      groundY: embeddedY,
      z: fz,
      rotY: radialYaw,
      pitch: Math.max(-0.52, Math.min(0.52, slopePitch)),
      roll: Math.max(-0.42, Math.min(0.42, slopeRoll)) + (rng() - 0.5) * 0.14,
      length: fLen,
      width: fWid,
      depth: fDep,
      runeVariant: Math.floor(rng() * 4) as 0 | 1 | 2 | 3,
      seed: Math.floor(rng() * 99999),
      shade: 0.90 + rng() * 0.16,
    });
  }

  // Helper to ground & tilt slabs/chunks flush against uneven slopes
  const makeGroundedSlab = (
    sx: number,
    sz: number,
    rotY: number,
    scaleX: number,
    scaleY: number,
    scaleZ: number,
    kind: 'slab' | 'chunk',
    extraJitter: number,
  ): RuinSlabStone => {
    const sgy = sampleTerrainFull(sx, sz, seedHash).height;
    const probe = Math.max(0.32, Math.max(scaleX, scaleZ) * 0.45);
    const hL = sampleTerrainFull(sx - probe, sz, seedHash).height;
    const hR = sampleTerrainFull(sx + probe, sz, seedHash).height;
    const hD = sampleTerrainFull(sx, sz - probe, seedHash).height;
    const hU = sampleTerrainFull(sx, sz + probe, seedHash).height;
    const slopeX = -Math.atan2(hU - hD, probe * 2);
    const slopeZ = Math.atan2(hR - hL, probe * 2);
    const minY = Math.min(sgy, hL, hR, hD, hU);
    const maxY = Math.max(sgy, hL, hR, hD, hU);
    const extraSink = Math.max(0, (maxY - minY) * 0.52);

    return {
      x: sx,
      groundY: sgy,
      z: sz,
      rotY,
      tiltX: slopeX + (rng() - 0.5) * extraJitter,
      tiltZ: slopeZ + (rng() - 0.5) * extraJitter,
      extraSink,
      scaleX,
      scaleY,
      scaleZ,
      kind,
      seed: Math.floor(rng() * 99999),
      shade: 0.84 + rng() * 0.24,
    };
  };

  // ---------------------------------------------------------------------------
  // 4. Scattered flat stepping slabs & angular rubble chunks around rim & plinths
  // ---------------------------------------------------------------------------
  const slabs: RuinSlabStone[] = [];
  // Plinth-hugging rubble clusters
  for (let p = 0; p < pillars.length; p++) {
    const pil = pillars[p];
    const clusterN = pil.kind === 'tall' ? 4 : 2 + Math.floor(rng() * 2);
    for (let j = 0; j < clusterN; j++) {
      const ang = rng() * Math.PI * 2;
      const dist = pil.plinthSize * 0.58 + 0.18 + rng() * 0.68;
      const sx = pil.x + Math.cos(ang) * dist;
      const sz = pil.z + Math.sin(ang) * dist;
      const isFlat = rng() < 0.35;
      slabs.push(
        makeGroundedSlab(
          sx,
          sz,
          rng() * Math.PI * 2,
          isFlat ? 0.55 + rng() * 0.45 : 0.24 + rng() * 0.30,
          isFlat ? 0.18 + rng() * 0.12 : 0.26 + rng() * 0.26,
          isFlat ? 0.48 + rng() * 0.38 : 0.24 + rng() * 0.28,
          isFlat ? 'slab' : 'chunk',
          0.14,
        ),
      );
    }
  }

  // Loose ring of stepping stones & broken slabs around perimeter (r = 4.9..8.4 m)
  const looseCount = 14 + Math.floor(rng() * 8);
  for (let i = 0; i < looseCount; i++) {
    const ang = (i / looseCount) * Math.PI * 2 + (rng() - 0.5) * 0.32;
    const dist = 4.85 + rng() * 3.4;
    const sx = cx + Math.cos(ang) * dist;
    const sz = cz + Math.sin(ang) * dist;
    let blocked = false;
    for (let p = 0; p < pillars.length; p++) {
      const dx = sx - pillars[p].x;
      const dz = sz - pillars[p].z;
      if (dx * dx + dz * dz < 1.25 * 1.25) {
        blocked = true;
        break;
      }
    }
    if (blocked) continue;
    const isSlab = rng() < 0.56;
    slabs.push(
      makeGroundedSlab(
        sx,
        sz,
        rng() * Math.PI * 2,
        isSlab ? 0.62 + rng() * 0.68 : 0.24 + rng() * 0.36,
        isSlab ? 0.18 + rng() * 0.14 : 0.24 + rng() * 0.28,
        isSlab ? 0.48 + rng() * 0.52 : 0.22 + rng() * 0.34,
        isSlab ? 'slab' : 'chunk',
        0.10,
      ),
    );
  }

  // ---------------------------------------------------------------------------
  // 5. Small grass tufts nestled beside the curb seams & pedestals
  // ---------------------------------------------------------------------------
  const grassTufts: RuinGrassTuft[] = [];
  const tuftCount = 16 + Math.floor(rng() * 8);
  for (let i = 0; i < tuftCount; i++) {
    const ang = rng() * Math.PI * 2;
    const dist = RUIN_CURB_OUTER_RADIUS - 0.15 + rng() * 2.55;
    const gx = cx + Math.cos(ang) * dist;
    const gz = cz + Math.sin(ang) * dist;
    const gy = sampleTerrainFull(gx, gz, seedHash).height;
    grassTufts.push({
      x: gx,
      groundY: gy,
      z: gz,
      rotY: rng() * Math.PI * 2,
      scale: 0.72 + rng() * 0.55,
      shade: 0.86 + rng() * 0.24,
    });
  }

  return {
    id: ruinSeed,
    cellX,
    cellZ,
    isSpawn,
    magicType,
    x: cx,
    z: cz,
    centerGroundY,
    platformY,
    platformFoundationDepth,
    rotationY,
    spawnPlayerX,
    spawnPlayerZ,
    spawnPlayerYaw,
    curbStones,
    pillars,
    fallenPillars,
    slabs,
    grassTufts,
  };
}

/** Generate or retrieve the regional magic ruin inside macro cell `(cellX, cellZ)`, if valid land exists. */
function getRegionalRuinForCell(
  cellX: number,
  cellZ: number,
  cache: SeedRuinCache,
): MagicRuinData | null {
  const k = cellKey(cellX, cellZ);
  if (cache.cellCache.has(k)) {
    return cache.cellCache.get(k) ?? null;
  }

  const seedHash = cache.seedHash;
  const rSeed = mix32(seedHash ^ 0x8d5f1c37);
  const pad = 110;
  const usable = RUIN_CELL_SIZE - pad * 2;

  const baseX = cellX * RUIN_CELL_SIZE + pad + hash2D(cellX, cellZ, rSeed + 11) * usable;
  const baseZ = cellZ * RUIN_CELL_SIZE + pad + hash2D(cellX, cellZ, rSeed + 29) * usable;

  // Coarse 7×7 scan for the flattest possible meadow/plateau in this macro cell
  let chosenX = 0;
  let chosenZ = 0;
  let bestSpread = Infinity;
  let bestScore = Infinity;

  for (let oz = -3; oz <= 3; oz++) {
    for (let ox = -3; ox <= 3; ox++) {
      const x = baseX + ox * 44;
      const z = baseZ + oz * 44;
      const dxSpawn = x - cache.spawnRuin.x;
      const dzSpawn = z - cache.spawnRuin.z;
      if (dxSpawn * dxSpawn + dzSpawn * dzSpawn < SPAWN_RUIN_EXCLUSION_DIST * SPAWN_RUIN_EXCLUSION_DIST) {
        continue;
      }

      const sample = sampleTerrainFull(x, z, seedHash);
      if (sample.inLake || sample.height < SEA_LEVEL + 4.0 || sample.height > 78) continue;

      const flat = measureFootprintFlatness(x, z, seedHash);
      if (flat.spread > 3.6) continue;

      const slope = sampleSlope(x, z, seedHash, 4.5);
      const score = flat.spread * 8.0 + slope * 40.0 + (Math.abs(ox) + Math.abs(oz)) * 0.25;
      if (score < bestScore) {
        bestScore = score;
        bestSpread = flat.spread;
        chosenX = x;
        chosenZ = z;
      }
    }
  }

  // Fine local refinement around the flattest coarse candidate
  if (bestSpread < Infinity) {
    const refineX = chosenX;
    const refineZ = chosenZ;
    for (let oz = -1; oz <= 1; oz++) {
      for (let ox = -1; ox <= 1; ox++) {
        if (ox === 0 && oz === 0) continue;
        const x = refineX + ox * 14;
        const z = refineZ + oz * 14;
        const flat = measureFootprintFlatness(x, z, seedHash);
        if (flat.spread < bestSpread) {
          bestSpread = flat.spread;
          chosenX = x;
          chosenZ = z;
        }
      }
    }
  }

  let result: MagicRuinData | null = null;
  if (bestSpread < Infinity) {
    result = buildRuinLayout(
      chosenX,
      chosenZ,
      seedHash,
      false,
      cellX,
      cellZ,
      pickRegionalMagicType(cellX, cellZ, seedHash),
    );
  }

  cache.cellCache.set(k, result);
  return result;
}

/** Return the guaranteed spawn Magic Ruin where the player begins their journey. */
export function getSpawnMagicRuin(seedHash: number): MagicRuinData {
  return getCache(seedHash).spawnRuin;
}

/**
 * Return all Magic Ruins whose clearing radius can overlap the given world XZ bounding box.
 * Fast cached macro-grid lookup safe to call from vegetation/rock generators and renderers.
 */
export function getMagicRuinsNearBounds(
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
  seedHash: number,
): MagicRuinData[] {
  const cache = getCache(seedHash);
  const pad = RUIN_TREE_CLEARING_RADIUS + 4;
  const results: MagicRuinData[] = [];

  const sp = cache.spawnRuin;
  if (
    sp.x + pad >= minX &&
    sp.x - pad <= maxX &&
    sp.z + pad >= minZ &&
    sp.z - pad <= maxZ
  ) {
    results.push(sp);
  }

  const cMinX = Math.floor((minX - pad) / RUIN_CELL_SIZE);
  const cMaxX = Math.floor((maxX + pad) / RUIN_CELL_SIZE);
  const cMinZ = Math.floor((minZ - pad) / RUIN_CELL_SIZE);
  const cMaxZ = Math.floor((maxZ + pad) / RUIN_CELL_SIZE);

  for (let cz = cMinZ; cz <= cMaxZ; cz++) {
    for (let cx = cMinX; cx <= cMaxX; cx++) {
      const r = getRegionalRuinForCell(cx, cz, cache);
      if (!r) continue;
      if (
        r.x + pad >= minX &&
        r.x - pad <= maxX &&
        r.z + pad >= minZ &&
        r.z - pad <= maxZ
      ) {
        results.push(r);
      }
    }
  }

  return results;
}
