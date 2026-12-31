import * as THREE from 'three';
import { clamp01, smoothstep } from '../noise';
import { sampleTerrainFull } from '../terrainMath';
import { CHUNK_SIZE, SolidCollider } from '../types';
import { RockInstance, RockRenderer } from '../rocks';
import { VegetationRenderer } from '../vegetation/renderer';
import { PlantInstance } from '../vegetation/simulation';
import { SPECIES_BY_ID, SpeciesId } from '../vegetation/species';
import { Damageable, DamageEvent } from './damageable';
import { InteractionEffectsPool } from './effectsPool';
import {
  AshRecord,
  FallenTrunkRecord,
  LogPickupRecord,
  ScorchRecord,
  StoneShardRecord,
  StumpRecord,
  WorldInteractionStore,
} from './worldState';

export const LIGHTNING_RANGE = 24.0;
const LIGHTNING_DAMAGE_PER_PULSE = 47; // +80% (1.8x previous 26)
const GRAVITY = 21.0;

const MAX_ACTIVE_FALLING_TREES = 6;
const MAX_ACTIVE_FIRES = 12;
const MAX_ACTIVE_FLYING_SHARDS = 32;
const MAX_SPREAD_PER_CHAIN = 4;
const MAX_SPREAD_HOPS = 2;
const FIRE_SPREAD_RADIUS = 5.0;
const LOG_COLLECT_RADIUS = 1.65;
const SHARD_COLLECT_RADIUS = 1.65;
const SYNC_RENDER_RADIUS = 190;
const MAX_TRUNK_MESHES = 28;

export interface RegisteredWorldTarget {
  damageable: Damageable;
  getPosition(out: THREE.Vector3): THREE.Vector3;
  radius: number;
  height: number;
}

export interface LightningHitResult {
  hit: boolean;
  dist: number;
  hitX: number;
  hitY: number;
  hitZ: number;
  nx: number;
  ny: number;
  nz: number;
  targetKind: 'none' | 'terrain' | 'tree' | 'bush' | 'fallen_trunk' | 'rock' | 'entity';
  plantId: number;
  fallenTrunkId: number;
  rockId: number;
  entityId: number;
}

interface ActiveFire {
  plantId: number;
  x: number;
  y: number;
  z: number;
  radius: number;
  age: number;
  duration: number;
  emitAccum: number;
  smokeAccum: number;
  spreadTimer: number;
  chainId: number;
  hops: number;
  barkHex: string;
}

interface ActiveFallingTree {
  record: FallenTrunkRecord;
  angle: number;
  omega: number;
  bounced: boolean;
  hitTargets: Set<string>;
}

interface TrunkMeshSlot {
  recordId: number;
  group: THREE.Group;
  woodMesh: THREE.Mesh | null;
  leafMesh: THREE.Mesh | null;
  speciesId: SpeciesId | null;
  variation: number;
}

interface FlyingShard {
  record: StoneShardRecord;
  vx: number;
  vy: number;
  vz: number;
  spinX: number;
  spinY: number;
  spinZ: number;
  bounced: boolean;
}

export interface InteractionCallbacks {
  onLogCollect: (logId: number, totalCollected: number) => void;
  onLogHandsFull?: () => void;
  canCollectLog?: () => boolean;
  onShardCollect: (shardId: number, totalCollected: number) => void;
  onShardBagFull?: () => void;
  canCollectShard?: () => boolean;
  onWoodHit: (strength: number) => void;
  onTreeCrash: (strength: number) => void;
  onStoneHit: (strength: number) => void;
  onStoneBreak: (strength: number) => void;
  onTreeFelled?: () => void;
  onStoneDestroyed?: () => void;
  onEntityLightningHit?: (entityId: number, hitX: number, hitY: number, hitZ: number) => boolean;
  onChainArc?: (fromGX: number, fromY: number, fromGZ: number, toGX: number, toY: number, toGZ: number) => void;
}

function isFlammablePlant(p: PlantInstance): boolean {
  const cat = SPECIES_BY_ID[p.speciesId].category;
  return cat === 'shrub' || cat === 'fern';
}

function computeTreeMaxHealth(height: number, trunkRadius: number): number {
  return Math.round(42 + height * 7.2 + trunkRadius * 62);
}

function computeTrunkMaxHealth(length: number, trunkRadius: number): number {
  return Math.round(30 + length * 3.6 + trunkRadius * 42);
}

/**
 * Ray-vs-vertical-cylinder intersection returning entry distance & surface normal.
 */
function intersectVerticalCylinder(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  cx: number,
  cz: number,
  baseY: number,
  topY: number,
  radius: number,
  maxDist: number,
): { t: number; nx: number; ny: number; nz: number } | null {
  const rx = ox - cx;
  const rz = oz - cz;
  const a = dx * dx + dz * dz;
  if (a < 1e-6) return null;
  const b = 2 * (rx * dx + rz * dz);
  const c = rx * rx + rz * rz - radius * radius;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return null;
  const sq = Math.sqrt(disc);
  let t = (-b - sq) / (2 * a);
  if (t < 0.1 || t > maxDist) {
    t = (-b + sq) / (2 * a);
    if (t < 0.1 || t > maxDist) return null;
  }
  const hy = oy + dy * t;
  if (hy < baseY - 0.1 || hy > topY) return null;
  const hx = ox + dx * t;
  const hz = oz + dz * t;
  const invR = 1 / Math.max(1e-4, Math.hypot(hx - cx, hz - cz));
  return { t, nx: (hx - cx) * invR, ny: 0, nz: (hz - cz) * invR };
}

/**
 * Ray-vs-sphere intersection returning entry distance & outward normal.
 */
function intersectSphere(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  cx: number,
  cy: number,
  cz: number,
  radius: number,
  maxDist: number,
): { t: number; nx: number; ny: number; nz: number } | null {
  const rx = ox - cx;
  const ry = oy - cy;
  const rz = oz - cz;
  const b = rx * dx + ry * dy + rz * dz;
  const c = rx * rx + ry * ry + rz * rz - radius * radius;
  const disc = b * b - c;
  if (disc < 0) return null;
  const t = -b - Math.sqrt(disc);
  if (t < 0.1 || t > maxDist) return null;
  const hx = ox + dx * t;
  const hy = oy + dy * t;
  const hz = oz + dz * t;
  const len = Math.max(1e-4, Math.hypot(hx - cx, hy - cy, hz - cz));
  return { t, nx: (hx - cx) / len, ny: (hy - cy) / len, nz: (hz - cz) / len };
}

/**
 * Closest distance squared from point P to segment AB, also returning parametric u in [0, 1].
 */
function pointToSegmentDistSq(
  px: number,
  py: number,
  pz: number,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
): { distSq: number; u: number; cx: number; cy: number; cz: number } {
  const abx = bx - ax;
  const aby = by - ay;
  const abz = bz - az;
  const abLenSq = abx * abx + aby * aby + abz * abz;
  let u = 0;
  if (abLenSq > 1e-6) {
    u = ((px - ax) * abx + (py - ay) * aby + (pz - az) * abz) / abLenSq;
    u = u < 0 ? 0 : u > 1 ? 1 : u;
  }
  const cx = ax + abx * u;
  const cy = ay + aby * u;
  const cz = az + abz * u;
  const dx = px - cx;
  const dy = py - cy;
  const dz = pz - cz;
  return { distSq: dx * dx + dy * dy + dz * dz, u, cx, cy, cz };
}

/**
 * Distance between ray (origin O, unit dir D, length 0..maxDist) and finite segment AB.
 */
function raySegmentApproxHit(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  maxDist: number,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  radius: number,
): { t: number; nx: number; ny: number; nz: number } | null {
  // Fast parametric march along the trunk segment (7 sample points) -> analytical sphere check
  let bestT = maxDist + 1;
  let bestNx = 0;
  let bestNy = 1;
  let bestNz = 0;
  const segLen = Math.hypot(bx - ax, by - ay, bz - az);
  const steps = Math.max(4, Math.min(12, Math.ceil(segLen / Math.max(0.5, radius * 1.6))));
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const sx = ax + (bx - ax) * u;
    const sy = ay + (by - ay) * u;
    const sz = az + (bz - az) * u;
    const hit = intersectSphere(ox, oy, oz, dx, dy, dz, sx, sy, sz, radius * 1.25, bestT);
    if (hit && hit.t < bestT) {
      bestT = hit.t;
      bestNx = hit.nx;
      bestNy = hit.ny;
      bestNz = hit.nz;
    }
  }
  if (bestT <= maxDist) {
    return { t: bestT, nx: bestNx, ny: bestNy, nz: bestNz };
  }
  return null;
}

/**
 * Player-world interaction system covering:
 *  - Stage 2: Crosshair lightning raycast, tree health, hit flash, scorch marks, bush fires + limited biome-aware spread + ash
 *  - Stage 3: Hinged falling trees leaving stumps, settling on terrain, damaging player/trees/bushes/future animals once per target
 *  - Stage 4: Damageable fallen trunks breaking into collectible ground-resting log pickups with "+1 log" collect event
 *  - Persistent per-chunk state so changes never reset when returning to unloaded chunks
 */
export class WorldInteractionSystem {
  private readonly scene: THREE.Scene;
  private readonly vegetation: VegetationRenderer;
  private rocks: RockRenderer | null = null;
  private readonly effects: InteractionEffectsPool;
  private readonly store = new WorldInteractionStore();
  private readonly callbacks: InteractionCallbacks;

  private seedHash: number;
  private playerDamageable: Damageable | null = null;
  private readonly extraTargets: RegisteredWorldTarget[] = [];

  private readonly plantHealth = new Map<number, number>();
  private readonly rockHealth = new Map<number, number>();
  private readonly activeFires: ActiveFire[] = [];
  private readonly firePlantIds = new Set<number>();
  private readonly chainSpreadCounts = new Map<number, number>();
  private nextChainId = 1;

  private readonly activeFalling: ActiveFallingTree[] = [];
  private readonly fallingByRecordId = new Map<number, ActiveFallingTree>();
  private readonly flyingShards: FlyingShard[] = [];
  private readonly trunkMeshSlots: TrunkMeshSlot[] = [];

  // Reused per-frame buffers (zero GC)
  private readonly _nearbyPlants: PlantInstance[] = [];
  private readonly _nearbyRocks: RockInstance[] = [];
  private readonly _stumpBuf: StumpRecord[] = [];
  private readonly _scorchBuf: ScorchRecord[] = [];
  private readonly _ashBuf: AshRecord[] = [];
  private readonly _logBuf: LogPickupRecord[] = [];
  private readonly _shardBuf: StoneShardRecord[] = [];
  private readonly _trunkBuf: FallenTrunkRecord[] = [];
  private readonly _tmpPos = new THREE.Vector3();
  private readonly _tmpHit = new THREE.Vector3();
  private readonly _fallAxis = new THREE.Vector3();

  public totalLogsCollected = 0;
  public totalShardsCollected = 0;
  public impactShake = 0;
  private shockDamage = LIGHTNING_DAMAGE_PER_PULSE;
  private chainEnabled = false;
  private rngState = 9001;
  private fullNoticeCooldown = 0;

  constructor(
    scene: THREE.Scene,
    vegetation: VegetationRenderer,
    seedHash: number,
    callbacks: InteractionCallbacks,
  ) {
    this.scene = scene;
    this.vegetation = vegetation;
    this.seedHash = seedHash;
    this.callbacks = callbacks;
    this.effects = new InteractionEffectsPool(scene);

    this.vegetation.setRemovedPlantFilter((plantId) => this.store.isPlantRemoved(plantId));

    // Pre-allocate falling/resting trunk mesh pool (reuses VegetationRenderer's geometries)
    for (let i = 0; i < MAX_TRUNK_MESHES; i++) {
      const group = new THREE.Group();
      group.visible = false;
      this.scene.add(group);
      this.trunkMeshSlots.push({
        recordId: -1,
        group,
        woodMesh: null,
        leafMesh: null,
        speciesId: null,
        variation: -1,
      });
    }
  }

  public setRockRenderer(rocks: RockRenderer): void {
    this.rocks = rocks;
    rocks.setRemovedRockFilter((rockId) => this.store.isRockRemoved(rockId));
  }

  public setPlayerDamageable(target: Damageable): void {
    this.playerDamageable = target;
  }

  public setShockConfig(damagePerPulse: number, chainEnabled: boolean): void {
    this.shockDamage = Math.max(1, damagePerPulse);
    this.chainEnabled = chainEnabled;
  }

  /** Place a dropped wood log gently onto the terrain in front of the player. */
  public spawnDroppedLog(gx: number, gz: number, yaw: number): void {
    const gY = sampleTerrainFull(gx, gz, this.seedHash).height;
    const radius = 0.24;
    const length = 1.65;
    this.store.addLog({
      id: this.store.allocateId(),
      x: gx,
      y: gY + radius * 0.85,
      z: gz,
      rotY: yaw + Math.PI * 0.5,
      radius,
      length,
      barkHex: '#856347',
      collected: false,
    });
  }

  /**
   * Perform a close-range melee strike with a Flint Knife or Flint Axe.
   * Returns `{ hit: boolean, targetKind }` so durability drops only on real strikes.
   */
  public swingToolAtCrosshair(
    toolId: 'flint_knife' | 'flint_axe' | 'wooden_spear',
    camera: THREE.PerspectiveCamera,
    originX: number,
    originZ: number,
    playerGX: number,
    playerGZ: number,
  ): { hit: boolean; targetKind: LightningHitResult['targetKind'] } {
    const tmpHit: LightningHitResult = {
      hit: false,
      dist: 0,
      hitX: 0,
      hitY: 0,
      hitZ: 0,
      nx: 0,
      ny: 1,
      nz: 0,
      targetKind: 'none',
      plantId: -1,
      fallenTrunkId: -1,
      rockId: -1,
      entityId: -1,
    };
    this.raycastCrosshair(camera, originX, originZ, tmpHit);
    const reach = toolId === 'wooden_spear' ? 5.6 : toolId === 'flint_axe' ? 4.35 : 3.65;
    if (!tmpHit.hit || tmpHit.dist > reach || tmpHit.targetKind === 'terrain' || tmpHit.targetKind === 'none') {
      return { hit: false, targetKind: 'none' };
    }

    const prevShock = this.shockDamage;
    const prevChain = this.chainEnabled;
    this.chainEnabled = false;
    if (toolId === 'wooden_spear') {
      this.shockDamage = tmpHit.targetKind === 'entity' ? 52 : 24;
    } else if (toolId === 'flint_axe') {
      this.shockDamage =
        tmpHit.targetKind === 'tree' || tmpHit.targetKind === 'fallen_trunk'
          ? 64
          : tmpHit.targetKind === 'rock'
            ? 42
            : 34;
    } else {
      this.shockDamage = tmpHit.targetKind === 'entity' ? 44 : 26;
    }
    this.applyLightningHit(tmpHit, playerGX, playerGZ);
    this.shockDamage = prevShock;
    this.chainEnabled = prevChain;
    return { hit: true, targetKind: tmpHit.targetKind };
  }

  /** Register a future animal/creature so falling trees & spells can damage it via the shared interface. */
  public registerDamageable(target: RegisteredWorldTarget): void {
    this.extraTargets.push(target);
  }

  public unregisterDamageable(id: number): void {
    for (let i = this.extraTargets.length - 1; i >= 0; i--) {
      if (this.extraTargets[i].damageable.id === id) {
        this.extraTargets.splice(i, 1);
      }
    }
  }

  public getActiveFires(out: Array<{ x: number; z: number; radius: number }>): number {
    out.length = 0;
    for (let i = 0; i < this.activeFires.length; i++) {
      const f = this.activeFires[i];
      out.push({ x: f.x, z: f.z, radius: f.radius });
    }
    return out.length;
  }

  /** Ignite flammable bushes near a Fire Elemental fireball impact. */
  public igniteBushesNear(gx: number, gz: number, radius = 3.8): number {
    const nearCount = this.vegetation.getPlantsInRadius(gx, gz, radius, this._nearbyPlants);
    let ignited = 0;
    const chainId = this.nextChainId++;
    for (let i = 0; i < nearCount && ignited < 2; i++) {
      const p = this._nearbyPlants[i];
      if (!isFlammablePlant(p)) continue;
      if (this.igniteBush(p, chainId, 0)) {
        ignited++;
      }
    }
    if (ignited === 0) {
      this.effects.spawnFlame(gx, sampleTerrainFull(gx, gz, this.seedHash).height + 0.35, gz, 0.45, 0.85);
    }
    return ignited;
  }

  /** Apply spell damage to all registered entities inside a sphere around `(gx, gy, gz)`. */
  public damageEntitiesInRadius(
    gx: number,
    gy: number,
    gz: number,
    radius: number,
    amount: number,
    dirX: number,
    dirZ: number,
    kind: DamageEvent['kind'] = 'energy_orb',
    stopOnFirst = false,
  ): number {
    let hitCount = 0;
    const len = Math.hypot(dirX, dirZ) || 1;
    const nx = dirX / len;
    const nz = dirZ / len;
    for (let i = 0; i < this.extraTargets.length; i++) {
      const target = this.extraTargets[i];
      if (target.damageable.destroyed) continue;
      target.getPosition(this._tmpPos);
      const centerY = this._tmpPos.y + target.height * 0.5;
      const dist = Math.hypot(this._tmpPos.x - gx, centerY - gy, this._tmpPos.z - gz);
      if (dist > radius + target.radius) continue;
      target.damageable.takeDamage({
        amount,
        kind,
        hitX: this._tmpPos.x,
        hitY: centerY,
        hitZ: this._tmpPos.z,
        dirX: nx,
        dirY: 0,
        dirZ: nz,
      });
      hitCount++;
      if (stopOnFirst) break;
    }
    return hitCount;
  }

  /** Find the nearest unburned edible bush or fern within `radius` metres for foraging prey. */
  public findNearestEdibleBush(
    gx: number,
    gz: number,
    radius: number,
  ): { id: number; x: number; y: number; z: number } | null {
    const nearCount = this.vegetation.getPlantsInRadius(gx, gz, radius, this._nearbyPlants);
    let bestId = -1;
    let bestX = 0;
    let bestY = 0;
    let bestZ = 0;
    let bestDistSq = radius * radius;
    for (let i = 0; i < nearCount; i++) {
      const p = this._nearbyPlants[i];
      if (!isFlammablePlant(p)) continue;
      if (this.firePlantIds.has(p.id)) continue;
      const dx = p.x - gx;
      const dz = p.z - gz;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestId = p.id;
        bestX = p.x;
        bestY = p.y;
        bestZ = p.z;
      }
    }
    if (bestId === -1) return null;
    return { id: bestId, x: bestX, y: bestY, z: bestZ };
  }

  /** Consume a bush or fern when grazed by a hungry prey animal. */
  public browseBush(plantId: number): boolean {
    if (this.firePlantIds.has(plantId)) return false;
    const p = this.vegetation.getPlantById(plantId);
    if (!p || !isFlammablePlant(p)) return false;
    if (this.store.isPlantRemoved(p.id)) return false;
    this.store.markPlantRemoved(p.id, p.x, p.z);
    this.plantHealth.delete(p.id);
    this.vegetation.markDirty();
    return true;
  }

  public resetSeed(seedHash: number): void {
    this.seedHash = seedHash;
    this.store.clear();
    this.plantHealth.clear();
    this.rockHealth.clear();
    this.activeFires.length = 0;
    this.firePlantIds.clear();
    this.chainSpreadCounts.clear();
    this.activeFalling.length = 0;
    this.fallingByRecordId.clear();
    this.flyingShards.length = 0;
    this.totalLogsCollected = 0;
    this.totalShardsCollected = 0;
    this.impactShake = 0;
    this.effects.clearTransient();
    for (const slot of this.trunkMeshSlots) {
      slot.recordId = -1;
      slot.group.visible = false;
    }
    this.vegetation.markDirty();
    this.rocks?.markDirty();
  }

  private rand(): number {
    let x = this.rngState;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.rngState = x >>> 0;
    return (this.rngState & 0xfffffff) / 0x10000000;
  }

  /**
   * Append solid cut-stump colliders near `(gx, gz)` into `out` starting at `offset`.
   */
  public appendStumpColliders(
    gx: number,
    gz: number,
    radius: number,
    out: SolidCollider[],
    offset: number,
  ): number {
    let count = offset;
    const minCx = Math.floor((gx - radius - 2) / CHUNK_SIZE);
    const maxCx = Math.floor((gx + radius + 2) / CHUNK_SIZE);
    const minCz = Math.floor((gz - radius - 2) / CHUNK_SIZE);
    const maxCz = Math.floor((gz + radius + 2) / CHUNK_SIZE);

    for (let cz = minCz; cz <= maxCz; cz++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const st = this.store.getChunk(cx, cz);
        if (!st || st.stumps.length === 0) continue;
        for (let i = 0; i < st.stumps.length; i++) {
          const s = st.stumps[i];
          const dx = s.x - gx;
          const dz = s.z - gz;
          const sumR = radius + s.radius * 1.1;
          if (dx * dx + dz * dz > sumR * sumR) continue;
          if (count < out.length) {
            const slot = out[count];
            slot.x = s.x;
            slot.z = s.z;
            slot.baseY = s.y;
            slot.height = s.height;
            slot.radius = s.radius * 1.1;
            slot.kind = 'tree';
          } else {
            out.push({ x: s.x, z: s.z, baseY: s.y, height: s.height, radius: s.radius * 1.1, kind: 'tree' });
          }
          count++;
        }
      }
    }
    return count;
  }

  /**
   * Crosshair raycast from camera straight forward up to `LIGHTNING_RANGE` (24 m).
   * Tests fallen trunks, standing trees/cacti, bushes/ferns, and terrain surface.
   */
  public raycastCrosshair(
    camera: THREE.PerspectiveCamera,
    originX: number,
    originZ: number,
    out: LightningHitResult,
  ): LightningHitResult {
    camera.getWorldDirection(this._tmpPos);
    const dx = this._tmpPos.x;
    const dy = this._tmpPos.y;
    const dz = this._tmpPos.z;
    const ox = camera.position.x + originX;
    const oy = camera.position.y;
    const oz = camera.position.z + originZ;

    let bestDist = LIGHTNING_RANGE;
    let bestKind: LightningHitResult['targetKind'] = 'none';
    let bestNx = -dx;
    let bestNy = -dy;
    let bestNz = -dz;
    let bestPlantId = -1;
    let bestTrunkId = -1;

    // 1. Check nearby fallen trunks (Stage 4)
    const minCx = Math.floor((ox - LIGHTNING_RANGE) / CHUNK_SIZE);
    const maxCx = Math.floor((ox + LIGHTNING_RANGE) / CHUNK_SIZE);
    const minCz = Math.floor((oz - LIGHTNING_RANGE) / CHUNK_SIZE);
    const maxCz = Math.floor((oz + LIGHTNING_RANGE) / CHUNK_SIZE);

    for (let cz = minCz; cz <= maxCz; cz++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const st = this.store.getChunk(cx, cz);
        if (!st || st.fallenTrunks.length === 0) continue;
        for (let i = 0; i < st.fallenTrunks.length; i++) {
          const rec = st.fallenTrunks[i];
          if (rec.broken) continue;
          const active = this.fallingByRecordId.get(rec.id);
          const ang = active ? active.angle : rec.restAngle;
          const sinA = Math.sin(ang);
          const cosA = Math.cos(ang);
          const tipX = rec.baseX + rec.fallDirX * sinA * rec.length;
          const tipY = rec.baseY + cosA * rec.length;
          const tipZ = rec.baseZ + rec.fallDirZ * sinA * rec.length;

          const hit = raySegmentApproxHit(
            ox, oy, oz, dx, dy, dz, bestDist,
            rec.baseX, rec.baseY + rec.trunkRadius * 0.6, rec.baseZ,
            tipX, tipY + rec.trunkRadius * 0.4, tipZ,
            Math.max(0.32, rec.trunkRadius * 1.15),
          );
          if (hit && hit.t < bestDist) {
            bestDist = hit.t;
            bestKind = 'fallen_trunk';
            bestNx = hit.nx;
            bestNy = hit.ny;
            bestNz = hit.nz;
            bestTrunkId = rec.id;
            bestPlantId = -1;
          }
        }
      }
    }

    // 2. Check standing vegetation within ray range
    const midX = ox + dx * (LIGHTNING_RANGE * 0.5);
    const midZ = oz + dz * (LIGHTNING_RANGE * 0.5);
    const pCount = this.vegetation.getPlantsInRadius(
      midX,
      midZ,
      LIGHTNING_RANGE * 0.62,
      this._nearbyPlants,
    );

    for (let i = 0; i < pCount; i++) {
      const p = this._nearbyPlants[i];
      const sp = SPECIES_BY_ID[p.speciesId];

      if (sp.layer === 'canopy') {
        const h = sp.visuals.matureHeight * p.scale;
        const tr = Math.max(0.24, sp.visuals.trunkRadius * p.scale * 1.25);
        // Prefer exact trunk hit
        const trunkHit = intersectVerticalCylinder(
          ox, oy, oz, dx, dy, dz,
          p.x, p.z, p.y, p.y + h * 0.85, tr, bestDist,
        );
        if (trunkHit && trunkHit.t < bestDist) {
          bestDist = trunkHit.t;
          bestKind = 'tree';
          bestNx = trunkHit.nx;
          bestNy = trunkHit.ny;
          bestNz = trunkHit.nz;
          bestPlantId = p.id;
          bestTrunkId = -1;
          continue;
        }
        // Also allow striking the tree's upper canopy crown
        const cr = sp.visuals.canopyRadius * p.scale * 0.72;
        if (cr > 0.45) {
          const crownHit = intersectSphere(
            ox, oy, oz, dx, dy, dz,
            p.x, p.y + h * 0.68, p.z, cr, bestDist,
          );
          if (crownHit && crownHit.t < bestDist) {
            bestDist = crownHit.t;
            bestKind = 'tree';
            bestNx = crownHit.nx;
            bestNy = crownHit.ny;
            bestNz = crownHit.nz;
            bestPlantId = p.id;
            bestTrunkId = -1;
          }
        }
      } else if (isFlammablePlant(p)) {
        const r = Math.max(0.55, sp.visuals.canopyRadius * p.scale * 0.85);
        const h = Math.max(0.65, sp.visuals.matureHeight * p.scale);
        const bushHit = intersectSphere(
          ox, oy, oz, dx, dy, dz,
          p.x, p.y + h * 0.46, p.z, r, bestDist,
        );
        if (bushHit && bushHit.t < bestDist) {
          bestDist = bushHit.t;
          bestKind = 'bush';
          bestNx = bushHit.nx;
          bestNy = bushHit.ny;
          bestNz = bushHit.nz;
          bestPlantId = p.id;
          bestTrunkId = -1;
        }
      }
    }

    // 2b. Check procedural biome-matched stones/boulders within ray range
    let bestRockId = -1;
    if (this.rocks) {
      const rCount = this.rocks.getRocksInRadius(midX, midZ, LIGHTNING_RANGE * 0.65, this._nearbyRocks);
      for (let i = 0; i < rCount; i++) {
        const r = this._nearbyRocks[i];
        const hitR = Math.max(0.32, Math.max(r.scaleX, r.scaleY, r.scaleZ) * 0.96);
        const rHit = intersectSphere(ox, oy, oz, dx, dy, dz, r.x, r.y + r.scaleY * 0.12, r.z, hitR, bestDist);
        if (rHit && rHit.t < bestDist) {
          bestDist = rHit.t;
          bestKind = 'rock';
          bestNx = rHit.nx;
          bestNy = rHit.ny;
          bestNz = rHit.nz;
          bestRockId = r.id;
          bestPlantId = -1;
          bestTrunkId = -1;
        }
      }
    }

    // 2c. Check registered Damageable entities (Soul Guardians & future enemies/animals)
    let bestEntityId = -1;
    for (let i = 0; i < this.extraTargets.length; i++) {
      const et = this.extraTargets[i];
      if (et.damageable.destroyed) continue;
      et.getPosition(this._tmpHit);
      const eHit = intersectVerticalCylinder(
        ox, oy, oz, dx, dy, dz,
        this._tmpHit.x, this._tmpHit.z,
        this._tmpHit.y, this._tmpHit.y + et.height,
        et.radius,
        bestDist,
      );
      if (eHit && eHit.t < bestDist) {
        bestDist = eHit.t;
        bestKind = 'entity';
        bestNx = eHit.nx;
        bestNy = eHit.ny;
        bestNz = eHit.nz;
        bestEntityId = et.damageable.id;
        bestRockId = -1;
        bestPlantId = -1;
        bestTrunkId = -1;
      }
    }

    // 3. March terrain surface up to current bestDist (with binary refinement)
    const step = 0.85;
    let prevT = 0.5;
    for (let t = 1.0; t <= bestDist; t += step) {
      const rx = ox + dx * t;
      const ry = oy + dy * t;
      const rz = oz + dz * t;
      const gY = sampleTerrainFull(rx, rz, this.seedHash).height;
      if (ry <= gY) {
        let lo = prevT;
        let hi = t;
        for (let b = 0; b < 5; b++) {
          const mid = (lo + hi) * 0.5;
          const mY = oy + dy * mid;
          const mgY = sampleTerrainFull(ox + dx * mid, oz + dz * mid, this.seedHash).height;
          if (mY <= mgY) hi = mid;
          else lo = mid;
        }
        bestDist = hi;
        bestKind = 'terrain';
        bestNx = 0;
        bestNy = 1;
        bestNz = 0;
        bestPlantId = -1;
        bestTrunkId = -1;
        bestRockId = -1;
        bestEntityId = -1;
        break;
      }
      prevT = t;
    }

    out.hit = bestKind !== 'none';
    out.dist = bestDist;
    out.hitX = ox + dx * bestDist;
    out.hitY = oy + dy * bestDist;
    out.hitZ = oz + dz * bestDist;
    out.nx = bestNx;
    out.ny = bestNy;
    out.nz = bestNz;
    out.targetKind = bestKind;
    out.plantId = bestPlantId;
    out.fallenTrunkId = bestTrunkId;
    out.rockId = bestRockId;
    out.entityId = bestEntityId;
    return out;
  }

  /**
   * Apply lightning pulse impact to whatever the crosshair raycast struck.
   */
  public applyLightningHit(hit: LightningHitResult, playerGX: number, playerGZ: number): void {
    if (!hit.hit) return;

    if (hit.targetKind === 'terrain') {
      this.effects.spawnHitFlash(hit.hitX, hit.hitY + 0.08, hit.hitZ, 0.42, '#c8f3ff', 0.14);
      this.effects.spawnWoodBurst(hit.hitX, hit.hitY + 0.1, hit.hitZ, 3, '#7d6e58', 2.8);
      return;
    }

    if (hit.targetKind === 'entity' && hit.entityId > 0) {
      for (let i = 0; i < this.extraTargets.length; i++) {
        const et = this.extraTargets[i];
        if (et.damageable.id !== hit.entityId || et.damageable.destroyed) continue;
        const dirX = hit.hitX - playerGX;
        const dirZ = hit.hitZ - playerGZ;
        const dLen = Math.hypot(dirX, dirZ) || 1;
        et.damageable.takeDamage({
          amount: this.shockDamage,
          kind: 'lightning',
          hitX: hit.hitX,
          hitY: hit.hitY,
          hitZ: hit.hitZ,
          dirX: dirX / dLen,
          dirY: 0.2,
          dirZ: dirZ / dLen,
        });
        this.effects.spawnHitFlash(hit.hitX, hit.hitY, hit.hitZ, 0.56, '#c8f3ff', 0.14);

        const wasShocked = this.callbacks.onEntityLightningHit?.(et.damageable.id, hit.hitX, hit.hitY, hit.hitZ) ?? false;
        if (this.chainEnabled && wasShocked) {
          this.triggerChainLightning(et.damageable.id, hit.hitX, hit.hitY, hit.hitZ, playerGX, playerGZ);
        }
        break;
      }
      return;
    }

    if (hit.targetKind === 'rock' && hit.rockId > 0 && this.rocks) {
      const rock = this.rocks.getRockById(hit.rockId);
      if (rock && !this.store.isRockRemoved(rock.id)) {
        const dmgTarget = this.makeRockDamageable(rock);
        let dirX = hit.nx;
        let dirZ = hit.nz;
        if (Math.hypot(dirX, dirZ) < 0.1) {
          dirX = hit.hitX - playerGX;
          dirZ = hit.hitZ - playerGZ;
        }
        dmgTarget.takeDamage({
          amount: this.shockDamage,
          kind: 'lightning',
          hitX: hit.hitX,
          hitY: hit.hitY,
          hitZ: hit.hitZ,
          dirX,
          dirY: Math.max(0.25, hit.ny),
          dirZ,
        });
      }
      return;
    }

    if (hit.targetKind === 'fallen_trunk' && hit.fallenTrunkId > 0) {
      const rec = this.findFallenTrunkById(hit.fallenTrunkId);
      if (rec && !rec.broken) {
        const dmgTarget = this.makeFallenTrunkDamageable(rec);
        dmgTarget.takeDamage({
          amount: this.shockDamage,
          kind: 'lightning',
          hitX: hit.hitX,
          hitY: hit.hitY,
          hitZ: hit.hitZ,
          dirX: (hit.hitX - playerGX) || 1,
          dirY: 0,
          dirZ: hit.hitZ - playerGZ,
        });
      }
      return;
    }

    if (hit.plantId <= 0 || this.store.isPlantRemoved(hit.plantId)) return;
    const plant = this.vegetation.getPlantById(hit.plantId);
    if (!plant) return;

    if (hit.targetKind === 'tree') {
      let fx = plant.x - playerGX;
      let fz = plant.z - playerGZ;
      const fl = Math.hypot(fx, fz);
      if (fl > 1e-4) {
        fx /= fl;
        fz /= fl;
      } else {
        fx = 1;
        fz = 0;
      }

      const dmgTarget = this.makePlantDamageable(plant);
      dmgTarget.takeDamage({
        amount: this.shockDamage,
        kind: 'lightning',
        hitX: hit.hitX,
        hitY: hit.hitY,
        hitZ: hit.hitZ,
        dirX: fx,
        dirY: 0,
        dirZ: fz,
      });
    } else if (hit.targetKind === 'bush') {
      this.effects.spawnHitFlash(hit.hitX, hit.hitY, hit.hitZ, 0.55, '#ffd080', 0.16);
      this.igniteBush(plant, this.nextChainId++, 0);
    }
  }

  private triggerChainLightning(
    sourceEntityId: number,
    srcX: number,
    srcY: number,
    srcZ: number,
    playerGX: number,
    playerGZ: number,
  ): void {
    const chainDmg = Math.round(this.shockDamage * 0.62);
    // 1. Prefer chaining to nearest other live enemy within 15m
    let bestEnemy: RegisteredWorldTarget | null = null;
    let bestDistSq = 15 * 15;
    for (let i = 0; i < this.extraTargets.length; i++) {
      const et = this.extraTargets[i];
      if (et.damageable.id === sourceEntityId || et.damageable.destroyed) continue;
      et.getPosition(this._tmpPos);
      const dx = this._tmpPos.x - srcX;
      const dz = this._tmpPos.z - srcZ;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestEnemy = et;
      }
    }
    if (bestEnemy) {
      bestEnemy.getPosition(this._tmpPos);
      const tx = this._tmpPos.x;
      const ty = this._tmpPos.y + bestEnemy.height * 0.55;
      const tz = this._tmpPos.z;
      bestEnemy.damageable.takeDamage({
        amount: chainDmg,
        kind: 'lightning',
        hitX: tx,
        hitY: ty,
        hitZ: tz,
        dirX: tx - srcX,
        dirY: 0.1,
        dirZ: tz - srcZ,
      });
      this.effects.spawnHitFlash(tx, ty, tz, 0.54, '#7ee6ff', 0.16);
      this.callbacks.onChainArc?.(srcX, srcY, srcZ, tx, ty, tz);
      return;
    }

    // 2. Otherwise chain to nearest rock within 9m so solo fights still spark dramatically
    if (this.rocks) {
      const rCount = this.rocks.getRocksInRadius(srcX, srcZ, 9, this._nearbyRocks);
      let bestRock: RockInstance | null = null;
      let rBest = 9 * 9;
      for (let i = 0; i < rCount; i++) {
        const r = this._nearbyRocks[i];
        if (this.store.isRockRemoved(r.id)) continue;
        const dSq = (r.x - srcX) ** 2 + (r.z - srcZ) ** 2;
        if (dSq < rBest) {
          rBest = dSq;
          bestRock = r;
        }
      }
      if (bestRock) {
        const ty = bestRock.y + bestRock.scaleY * 0.5;
        this.makeRockDamageable(bestRock).takeDamage({
          amount: chainDmg,
          kind: 'lightning',
          hitX: bestRock.x,
          hitY: ty,
          hitZ: bestRock.z,
          dirX: bestRock.x - playerGX,
          dirY: 0.3,
          dirZ: bestRock.z - playerGZ,
        });
        this.effects.spawnHitFlash(bestRock.x, ty, bestRock.z, 0.48, '#7ee6ff', 0.15);
        this.callbacks.onChainArc?.(srcX, srcY, srcZ, bestRock.x, ty, bestRock.z);
        return;
      }
    }

    // 3. Fallback: nearest tree within 9m
    const pCount = this.vegetation.getPlantsInRadius(srcX, srcZ, 9, this._nearbyPlants);
    for (let i = 0; i < pCount; i++) {
      const p = this._nearbyPlants[i];
      const sp = SPECIES_BY_ID[p.speciesId];
      if (sp.layer !== 'canopy' || this.store.isPlantRemoved(p.id)) continue;
      const ty = p.y + sp.visuals.matureHeight * p.scale * 0.45;
      this.makePlantDamageable(p).takeDamage({
        amount: chainDmg,
        kind: 'lightning',
        hitX: p.x,
        hitY: ty,
        hitZ: p.z,
        dirX: p.x - srcX,
        dirY: 0,
        dirZ: p.z - srcZ,
      });
      this.effects.spawnHitFlash(p.x, ty, p.z, 0.48, '#7ee6ff', 0.15);
      this.callbacks.onChainArc?.(srcX, srcY, srcZ, p.x, ty, p.z);
      break;
    }
  }

  private getOrInitPlantHealth(p: PlantInstance): number {
    let hp = this.plantHealth.get(p.id);
    if (hp === undefined) {
      const sp = SPECIES_BY_ID[p.speciesId];
      hp = sp.layer === 'canopy'
        ? computeTreeMaxHealth(sp.visuals.matureHeight * p.scale, sp.visuals.trunkRadius * p.scale)
        : 24;
      this.plantHealth.set(p.id, hp);
    }
    return hp;
  }

  private makePlantDamageable(p: PlantInstance): Damageable {
    const sp = SPECIES_BY_ID[p.speciesId];
    const maxHp = sp.layer === 'canopy'
      ? computeTreeMaxHealth(sp.visuals.matureHeight * p.scale, sp.visuals.trunkRadius * p.scale)
      : 24;
    const self = this;
    return {
      id: p.id,
      kind: sp.layer === 'canopy' ? 'tree' : 'bush',
      maxHealth: maxHp,
      get health() {
        return self.getOrInitPlantHealth(p);
      },
      set health(v: number) {
        self.plantHealth.set(p.id, Math.max(0, v));
      },
      get destroyed() {
        return self.store.isPlantRemoved(p.id);
      },
      takeDamage(event: DamageEvent): number {
        if (self.store.isPlantRemoved(p.id)) return 0;
        const cur = self.getOrInitPlantHealth(p);
        const dealt = Math.min(cur, Math.max(0, event.amount));
        const next = cur - dealt;
        self.plantHealth.set(p.id, next);

        if (sp.layer === 'canopy') {
          self.effects.spawnHitFlash(event.hitX, event.hitY, event.hitZ, 0.72, '#e6fbff', 0.16);
          self.effects.spawnWoodBurst(event.hitX, event.hitY, event.hitZ, 5, sp.visuals.barkColor, 4.4);
          self.callbacks.onWoodHit(event.kind === 'falling_tree' ? 0.95 : 0.65);

          // Stamp permanent scorch mark on lightning hits
          if (event.kind === 'lightning') {
            let nx = event.hitX - p.x;
            let nz = event.hitZ - p.z;
            const nl = Math.hypot(nx, nz);
            if (nl > 0.05) {
              nx /= nl;
              nz /= nl;
            } else {
              nx = -event.dirX;
              nz = -event.dirZ;
            }
            const tr = Math.max(0.2, sp.visuals.trunkRadius * p.scale);
            const scorchX = p.x + nx * (tr * 0.98);
            const scorchY = Math.max(p.y + 0.5, Math.min(p.y + sp.visuals.matureHeight * p.scale * 0.65, event.hitY));
            const scorchZ = p.z + nz * (tr * 0.98);
            self.store.addScorch({
              plantId: p.id,
              x: scorchX,
              y: scorchY,
              z: scorchZ,
              nx,
              ny: 0.1,
              nz,
              radius: Math.max(0.32, tr * 0.95),
            });
          }

          if (next <= 0) {
            self.fellTree(p, event.dirX, event.dirZ);
          }
        } else {
          // Bush/fern crushed or ignited
          if (event.kind === 'lightning' || event.kind === 'fire') {
            self.igniteBush(p, self.nextChainId++, 0);
          } else if (next <= 0) {
            self.turnBushToAsh(p);
          }
        }
        return dealt;
      },
    };
  }

  private makeFallenTrunkDamageable(rec: FallenTrunkRecord): Damageable {
    const self = this;
    return {
      id: rec.id,
      kind: 'fallen_trunk',
      maxHealth: rec.maxHealth,
      get health() {
        return rec.health;
      },
      set health(v: number) {
        rec.health = Math.max(0, v);
      },
      get destroyed() {
        return rec.broken;
      },
      takeDamage(event: DamageEvent): number {
        if (rec.broken) return 0;
        const dealt = Math.min(rec.health, Math.max(0, event.amount));
        rec.health -= dealt;
        self.effects.spawnHitFlash(event.hitX, event.hitY, event.hitZ, 0.62, '#e6fbff', 0.15);
        self.effects.spawnWoodBurst(event.hitX, event.hitY, event.hitZ, 6, rec.barkHex, 4.6);
        self.callbacks.onWoodHit(0.75);

        if (rec.health <= 0) {
          self.breakFallenTrunkIntoLogs(rec);
        }
        return dealt;
      },
    };
  }

  private getOrInitRockHealth(r: RockInstance): number {
    let hp = this.rockHealth.get(r.id);
    if (hp === undefined) {
      hp = r.sizeTier === 'small' ? 38 : r.sizeTier === 'medium' ? 78 : 132;
      this.rockHealth.set(r.id, hp);
    }
    return hp;
  }

  private makeRockDamageable(r: RockInstance): Damageable {
    const maxHp = r.sizeTier === 'small' ? 38 : r.sizeTier === 'medium' ? 78 : 132;
    const self = this;
    return {
      id: r.id,
      kind: 'rock',
      maxHealth: maxHp,
      get health() {
        return self.getOrInitRockHealth(r);
      },
      set health(v: number) {
        self.rockHealth.set(r.id, Math.max(0, v));
      },
      get destroyed() {
        return self.store.isRockRemoved(r.id);
      },
      takeDamage(event: DamageEvent): number {
        if (self.store.isRockRemoved(r.id)) return 0;
        const cur = self.getOrInitRockHealth(r);
        const dealt = Math.min(cur, Math.max(0, event.amount));
        const next = cur - dealt;
        self.rockHealth.set(r.id, next);

        self.effects.spawnHitFlash(event.hitX, event.hitY, event.hitZ, 0.58, '#e8f6ff', 0.14);
        self.effects.spawnWoodBurst(event.hitX, event.hitY, event.hitZ, 6, r.colorHex, 5.2);
        self.callbacks.onStoneHit(r.sizeTier === 'large' ? 0.9 : 0.7);

        // Throw off 1-2 physical tumbling stone shard pieces toward outside of hit
        const chipCount = r.sizeTier === 'large' ? 2 : 1;
        for (let i = 0; i < chipCount; i++) {
          self.spawnFlyingStoneShard(event.hitX, event.hitY + 0.12, event.hitZ, event.dirX, event.dirZ, r.colorHex, 0.17 + self.rand() * 0.08);
        }

        if (next <= 0) {
          self.store.markRockRemoved(r.id, r.x, r.z);
          self.rockHealth.delete(r.id);
          self.rocks?.markDirty();
          self.callbacks.onStoneBreak(r.sizeTier === 'large' ? 1.0 : 0.75);
          self.callbacks.onStoneDestroyed?.();
          self.effects.spawnSmoke(r.x, r.y + r.scaleY * 0.35, r.z, r.radius * 0.6, 0.78);
          const bonusShards = r.sizeTier === 'large' ? 4 : r.sizeTier === 'medium' ? 3 : 2;
          for (let i = 0; i < bonusShards; i++) {
            const ang = (i / bonusShards) * Math.PI * 2 + self.rand() * 0.8;
            self.spawnFlyingStoneShard(
              r.x + Math.cos(ang) * r.radius * 0.3,
              r.y + Math.max(0.35, r.scaleY * 0.55),
              r.z + Math.sin(ang) * r.radius * 0.3,
              Math.cos(ang),
              Math.sin(ang),
              r.colorHex,
              0.18 + self.rand() * 0.09,
            );
          }
        }
        return dealt;
      },
    };
  }

  private spawnFlyingStoneShard(
    gx: number,
    gy: number,
    gz: number,
    dirX: number,
    dirZ: number,
    colorHex: string,
    scale: number,
  ): void {
    // Keep flying physics count capped for smooth phone framerates
    if (this.flyingShards.length >= MAX_ACTIVE_FLYING_SHARDS) {
      const oldest = this.flyingShards.shift()!;
      const groundY = sampleTerrainFull(oldest.record.x, oldest.record.z, this.seedHash).height;
      oldest.record.y = groundY + oldest.record.scale * 0.62;
      oldest.record.settled = true;
    }

    let nx = dirX;
    let nz = dirZ;
    const nl = Math.hypot(nx, nz);
    if (nl < 1e-3) {
      const a = this.rand() * Math.PI * 2;
      nx = Math.cos(a);
      nz = Math.sin(a);
    } else {
      nx /= nl;
      nz /= nl;
    }
    // Slight angular scatter so pieces fly out convincingly
    const spread = (this.rand() - 0.5) * 1.15;
    const cosS = Math.cos(spread);
    const sinS = Math.sin(spread);
    const vxDir = nx * cosS - nz * sinS;
    const vzDir = nx * sinS + nz * cosS;
    const horizSpeed = 2.6 + this.rand() * 3.4;

    const record: StoneShardRecord = {
      id: this.store.allocateId(),
      x: gx,
      y: gy,
      z: gz,
      rotX: this.rand() * Math.PI * 2,
      rotY: this.rand() * Math.PI * 2,
      rotZ: this.rand() * Math.PI * 2,
      scale,
      colorHex,
      settled: false,
      collected: false,
    };
    this.store.addShard(record);

    this.flyingShards.push({
      record,
      vx: vxDir * horizSpeed,
      vy: 3.6 + this.rand() * 2.8,
      vz: vzDir * horizSpeed,
      spinX: (this.rand() - 0.5) * 12,
      spinY: (this.rand() - 0.5) * 12,
      spinZ: (this.rand() - 0.5) * 10,
      bounced: false,
    });
  }

  private igniteBush(p: PlantInstance, chainId: number, hops: number): boolean {
    if (this.store.isPlantRemoved(p.id) || this.firePlantIds.has(p.id)) return false;
    if (this.activeFires.length >= MAX_ACTIVE_FIRES) return false;
    if (hops > MAX_SPREAD_HOPS) return false;

    const sp = SPECIES_BY_ID[p.speciesId];
    const duration = 4.2 + this.rand() * 1.6;
    this.firePlantIds.add(p.id);
    this.activeFires.push({
      plantId: p.id,
      x: p.x,
      y: p.y,
      z: p.z,
      radius: Math.max(0.55, sp.visuals.canopyRadius * p.scale),
      age: 0,
      duration,
      emitAccum: 0.12,
      smokeAccum: 0.18,
      spreadTimer: 1.1 + this.rand() * 0.85,
      chainId,
      hops,
      barkHex: sp.visuals.barkColor,
    });
    this.effects.spawnFlame(p.x, p.y + 0.3, p.z, 0.35, 0.72);
    this.effects.spawnSmoke(p.x, p.y + 0.5, p.z, 0.32, 0.55);
    return true;
  }

  private turnBushToAsh(p: { id: number; x: number; y: number; z: number }, radius = 0.85): void {
    if (this.store.isPlantRemoved(p.id)) return;
    this.store.markPlantRemoved(p.id, p.x, p.z);
    this.store.addAsh({
      plantId: p.id,
      x: p.x,
      y: p.y,
      z: p.z,
      radius,
      rotY: this.rand() * Math.PI * 2,
    });
    this.plantHealth.delete(p.id);
    this.vegetation.markDirty();
    this.effects.spawnSmoke(p.x, p.y + 0.25, p.z, radius * 0.6, 0.72);
  }

  private computeRestingAngle(
    bx: number,
    by: number,
    bz: number,
    dirX: number,
    dirZ: number,
    length: number,
    trunkRadius: number,
  ): number {
    // Sample ground height at mid and far trunk so felled timber settles flush along hills/valleys
    const s1 = sampleTerrainFull(bx + dirX * length * 0.55, bz + dirZ * length * 0.55, this.seedHash).height;
    const s2 = sampleTerrainFull(bx + dirX * length * 0.90, bz + dirZ * length * 0.90, this.seedHash).height;
    const hDiff1 = (s1 + trunkRadius * 0.65) - by;
    const hDiff2 = (s2 + trunkRadius * 0.45) - by;
    const slopeTan = Math.max(hDiff1 / (length * 0.55), hDiff2 / (length * 0.90));
    const groundTilt = Math.atan(slopeTan); // positive = uphill
    // Clamp resting angle so trees can lean naturally uphill or dip into valleys
    return Math.max(Math.PI * 0.30, Math.min(Math.PI * 0.68, Math.PI * 0.5 - groundTilt));
  }

  private fellTree(p: PlantInstance, dirX: number, dirZ: number): void {
    if (this.store.isPlantRemoved(p.id)) return;
    const sp = SPECIES_BY_ID[p.speciesId];

    // Enforce active falling physics budget by snapping oldest mid-fall tree straight to rest
    if (this.activeFalling.length >= MAX_ACTIVE_FALLING_TREES) {
      const oldest = this.activeFalling.shift()!;
      oldest.angle = oldest.record.restAngle;
      oldest.omega = 0;
      oldest.record.settled = true;
      this.fallingByRecordId.delete(oldest.record.id);
    }

    let fx = dirX;
    let fz = dirZ;
    const fl = Math.hypot(fx, fz);
    if (fl < 1e-3) {
      const a = this.rand() * Math.PI * 2;
      fx = Math.cos(a);
      fz = Math.sin(a);
    } else {
      fx /= fl;
      fz /= fl;
    }

    const trunkRadius = Math.max(0.18, sp.visuals.trunkRadius * p.scale);
    const length = Math.max(3.4, sp.visuals.matureHeight * p.scale);
    const restAngle = this.computeRestingAngle(p.x, p.y, p.z, fx, fz, length, trunkRadius);

    // Remove standing tree from instanced vegetation mesh & clear its lingering scorch marks
    this.store.removeScorchForPlant(p.id, p.x, p.z);
    this.store.markPlantRemoved(p.id, p.x, p.z);
    this.plantHealth.delete(p.id);
    this.vegetation.markDirty();

    // Leave solid stump at base
    this.store.addStump({
      plantId: p.id,
      x: p.x,
      y: p.y,
      z: p.z,
      radius: trunkRadius,
      height: Math.min(0.85, Math.max(0.45, trunkRadius * 1.45)),
      barkHex: sp.visuals.barkColor,
    });

    const maxHp = computeTrunkMaxHealth(length, trunkRadius);
    const record: FallenTrunkRecord = {
      id: this.store.allocateId(),
      plantId: p.id,
      speciesId: p.speciesId,
      baseX: p.x,
      baseY: p.y + 0.14,
      baseZ: p.z,
      fallDirX: fx,
      fallDirZ: fz,
      restAngle,
      length,
      trunkRadius,
      scale: p.scale,
      barkHex: sp.visuals.barkColor,
      health: maxHp,
      maxHealth: maxHp,
      broken: false,
      settled: false,
    };
    this.store.addFallenTrunk(record);

    const active: ActiveFallingTree = {
      record,
      angle: 0.04,
      omega: 0.58, // crisp initial push away from hit
      bounced: false,
      hitTargets: new Set<string>([`p:${p.id}`]),
    };
    this.activeFalling.push(active);
    this.fallingByRecordId.set(record.id, active);

    this.effects.spawnWoodBurst(p.x, p.y + 1.0, p.z, 8, sp.visuals.barkColor, 4.8);
    this.callbacks.onWoodHit(0.9);
    this.callbacks.onTreeFelled?.();
  }

  private breakFallenTrunkIntoLogs(rec: FallenTrunkRecord): void {
    if (rec.broken) return;
    rec.broken = true;
    const active = this.fallingByRecordId.get(rec.id);
    if (active) {
      this.fallingByRecordId.delete(rec.id);
      const idx = this.activeFalling.indexOf(active);
      if (idx >= 0) this.activeFalling.splice(idx, 1);
    }

    const sinA = Math.sin(rec.restAngle);
    const cosA = Math.cos(rec.restAngle);
    const logCount = Math.max(2, Math.min(7, Math.round(rec.length / 2.6 + rec.trunkRadius * 1.8)));
    const logRadius = Math.max(0.16, Math.min(0.32, rec.trunkRadius * 0.72));
    const logLength = Math.max(0.85, Math.min(1.45, (rec.length / logCount) * 0.58));

    for (let i = 0; i < logCount; i++) {
      const frac = (i + 0.5) / logCount;
      const d = rec.length * (0.14 + frac * 0.78);
      const lx = rec.baseX + rec.fallDirX * sinA * d + (this.rand() - 0.5) * 0.35;
      const lz = rec.baseZ + rec.fallDirZ * sinA * d + (this.rand() - 0.5) * 0.35;
      const gy = sampleTerrainFull(lx, lz, this.seedHash).height;
      const ly = Math.max(gy + logRadius * 0.92, rec.baseY + cosA * d * 0.1 + logRadius * 0.92);

      this.store.addLog({
        id: this.store.allocateId(),
        x: lx,
        y: gy + logRadius * 0.92,
        z: lz,
        rotY: Math.atan2(rec.fallDirZ, rec.fallDirX) + (this.rand() - 0.5) * 0.7,
        radius: logRadius,
        length: logLength,
        barkHex: rec.barkHex,
        collected: false,
      });

      this.effects.spawnWoodBurst(lx, ly + 0.2, lz, 4, rec.barkHex, 4.2);
    }

    this.callbacks.onTreeCrash(0.65);
  }

  private findFallenTrunkById(id: number): FallenTrunkRecord | null {
    for (const st of this.store.values()) {
      for (let i = 0; i < st.fallenTrunks.length; i++) {
        if (st.fallenTrunks[i].id === id) return st.fallenTrunks[i];
      }
    }
    return null;
  }

  private updateFires(dt: number): void {
    for (let i = this.activeFires.length - 1; i >= 0; i--) {
      const f = this.activeFires[i];
      f.age += dt;
      f.emitAccum -= dt;
      f.smokeAccum -= dt;
      f.spreadTimer -= dt;

      if (f.emitAccum <= 0) {
        f.emitAccum = 0.08 + this.rand() * 0.05;
        const intensity = 1 - Math.max(0, (f.age / f.duration - 0.72) / 0.28);
        this.effects.spawnFlame(f.x, f.y + 0.24, f.z, f.radius * 0.55, 0.58 + intensity * 0.36);
      }

      if (f.smokeAccum <= 0) {
        f.smokeAccum = 0.22 + this.rand() * 0.14;
        this.effects.spawnSmoke(f.x, f.y + 0.55, f.z, f.radius * 0.45, 0.55);
      }

      // Limited biome-aware fire spreading to nearby bushes
      if (f.spreadTimer <= 0 && this.activeFires.length < MAX_ACTIVE_FIRES && f.hops < MAX_SPREAD_HOPS) {
        f.spreadTimer = 1.4 + this.rand() * 1.1;
        const chainUsed = this.chainSpreadCounts.get(f.chainId) ?? 0;
        if (chainUsed < MAX_SPREAD_PER_CHAIN) {
          const env = this.vegetation.getEnvironmentAt(f.x, f.z);
          let spreadChance = 0.52;
          if (env) {
            const snowDamp = 1 - smoothstep(0.18, 0.72, env.wSnow) * 0.90;
            const rainDamp = 1 - smoothstep(0.42, 0.92, env.rainfall) * 0.72;
            const moistDamp = 1 - smoothstep(0.50, 0.95, env.soilMoisture) * 0.45;
            spreadChance = clamp01(spreadChance * snowDamp * rainDamp * moistDamp);
          }

          if (this.rand() < spreadChance) {
            const nearCount = this.vegetation.getPlantsInRadius(f.x, f.z, FIRE_SPREAD_RADIUS, this._nearbyPlants);
            for (let j = 0; j < nearCount; j++) {
              const cand = this._nearbyPlants[j];
              if (cand.id === f.plantId || !isFlammablePlant(cand)) continue;
              if (this.firePlantIds.has(cand.id) || this.store.isPlantRemoved(cand.id)) continue;
              if (this.igniteBush(cand, f.chainId, f.hops + 1)) {
                this.chainSpreadCounts.set(f.chainId, chainUsed + 1);
                break;
              }
            }
          }
        }
      }

      if (f.age >= f.duration) {
        this.activeFires.splice(i, 1);
        this.firePlantIds.delete(f.plantId);
        this.turnBushToAsh({ id: f.plantId, x: f.x, y: f.y, z: f.z }, f.radius * 0.95);
      }
    }
  }

  private updateFallingTrees(dt: number, playerGX: number, playerGY: number, playerGZ: number): void {
    this.impactShake = Math.max(0, this.impactShake - dt * 2.8);

    for (let i = this.activeFalling.length - 1; i >= 0; i--) {
      const f = this.activeFalling[i];
      const rec = f.record;
      const angularAccel = ((GRAVITY * 1.48) / Math.max(2.5, rec.length)) * Math.sin(Math.max(0.08, f.angle));
      f.omega += angularAccel * dt;
      f.angle += f.omega * dt;

      // Damage player, other trees, bushes, and future animals while falling fast
      const sinA = Math.sin(f.angle);
      const cosA = Math.cos(f.angle);
      const tipX = rec.baseX + rec.fallDirX * sinA * rec.length;
      const tipY = rec.baseY + cosA * rec.length;
      const tipZ = rec.baseZ + rec.fallDirZ * sinA * rec.length;

      if (f.omega > 0.65 && f.angle > 0.16) {
        // 1. Player check
        if (this.playerDamageable && !f.hitTargets.has('player')) {
          const hit = pointToSegmentDistSq(
            playerGX, playerGY - 0.85, playerGZ,
            rec.baseX, rec.baseY, rec.baseZ,
            tipX, tipY, tipZ,
          );
          const hitR = rec.trunkRadius + 0.65;
          if (hit.distSq <= hitR * hitR) {
            f.hitTargets.add('player');
            const speed = f.omega * rec.length * hit.u;
            const dmg = Math.max(6, Math.round(rec.length * 1.15 + speed * 1.8));
            this.playerDamageable.takeDamage({
              amount: dmg,
              kind: 'falling_tree',
              hitX: hit.cx,
              hitY: hit.cy,
              hitZ: hit.cz,
              dirX: rec.fallDirX,
              dirY: -0.25,
              dirZ: rec.fallDirZ,
              sourceId: rec.id,
            });
            this.impactShake = Math.max(this.impactShake, 0.35);
          }
        }

        // 2. Nearby trees & bushes check
        const midX = (rec.baseX + tipX) * 0.5;
        const midZ = (rec.baseZ + tipZ) * 0.5;
        const searchR = rec.length * 0.65 + 1.5;
        const pCount = this.vegetation.getPlantsInRadius(midX, midZ, searchR, this._nearbyPlants);
        for (let j = 0; j < pCount; j++) {
          const p = this._nearbyPlants[j];
          const key = `p:${p.id}`;
          if (f.hitTargets.has(key)) continue;
          const sp = SPECIES_BY_ID[p.speciesId];
          const targetH = sp.visuals.matureHeight * p.scale;
          const hit = pointToSegmentDistSq(
            p.x, p.y + Math.min(2.2, targetH * 0.4), p.z,
            rec.baseX, rec.baseY, rec.baseZ,
            tipX, tipY, tipZ,
          );
          const tr = sp.layer === 'canopy'
            ? rec.trunkRadius + Math.max(0.28, sp.visuals.trunkRadius * p.scale * 1.4)
            : rec.trunkRadius + Math.max(0.55, sp.visuals.canopyRadius * p.scale);
          if (hit.distSq <= tr * tr) {
            f.hitTargets.add(key);
            const speed = f.omega * rec.length * hit.u;
            const dmg = sp.layer === 'canopy'
              ? Math.max(12, Math.round(rec.length * 1.9 + speed * 2.6))
              : 100;
            this.makePlantDamageable(p).takeDamage({
              amount: dmg,
              kind: 'falling_tree',
              hitX: hit.cx,
              hitY: hit.cy,
              hitZ: hit.cz,
              dirX: rec.fallDirX,
              dirY: -0.2,
              dirZ: rec.fallDirZ,
              sourceId: rec.id,
            });
          }
        }

        // 3. Future animals / registered entities
        for (let j = 0; j < this.extraTargets.length; j++) {
          const t = this.extraTargets[j];
          if (t.damageable.destroyed) continue;
          const key = `e:${t.damageable.id}`;
          if (f.hitTargets.has(key)) continue;
          t.getPosition(this._tmpPos);
          const hit = pointToSegmentDistSq(
            this._tmpPos.x, this._tmpPos.y + t.height * 0.5, this._tmpPos.z,
            rec.baseX, rec.baseY, rec.baseZ,
            tipX, tipY, tipZ,
          );
          const hr = rec.trunkRadius + t.radius;
          if (hit.distSq <= hr * hr) {
            f.hitTargets.add(key);
            const speed = f.omega * rec.length * hit.u;
            const dmg = Math.max(8, Math.round(rec.length * 1.4 + speed * 2.2));
            t.damageable.takeDamage({
              amount: dmg,
              kind: 'falling_tree',
              hitX: hit.cx,
              hitY: hit.cy,
              hitZ: hit.cz,
              dirX: rec.fallDirX,
              dirY: -0.2,
              dirZ: rec.fallDirZ,
              sourceId: rec.id,
            });
          }
        }
      }

      // Impact & settle on terrain
      if (f.angle >= rec.restAngle) {
        f.angle = rec.restAngle;
        if (!f.bounced && f.omega > 0.85) {
          f.bounced = true;
          f.omega = -f.omega * 0.16;
          this.impactShake = Math.max(this.impactShake, 0.28);
          this.callbacks.onTreeCrash(Math.min(1, rec.length / 12));
          this.effects.spawnWoodBurst(tipX, Math.max(tipY, sampleTerrainFull(tipX, tipZ, this.seedHash).height), tipZ, 7, rec.barkHex, 4.5);
          this.effects.spawnSmoke(
            rec.baseX + rec.fallDirX * rec.length * 0.65,
            sampleTerrainFull(rec.baseX + rec.fallDirX * rec.length * 0.65, rec.baseZ + rec.fallDirZ * rec.length * 0.65, this.seedHash).height,
            rec.baseZ + rec.fallDirZ * rec.length * 0.65,
            0.9,
            0.85,
          );
        } else {
          f.omega = 0;
          rec.settled = true;
          this.fallingByRecordId.delete(rec.id);
          this.activeFalling.splice(i, 1);
        }
      }
    }
  }

  private collectNearbyLogs(playerGX: number, playerGY: number, playerGZ: number): void {
    const minCx = Math.floor((playerGX - 4) / CHUNK_SIZE);
    const maxCx = Math.floor((playerGX + 4) / CHUNK_SIZE);
    const minCz = Math.floor((playerGZ - 4) / CHUNK_SIZE);
    const maxCz = Math.floor((playerGZ + 4) / CHUNK_SIZE);
    const rSq = LOG_COLLECT_RADIUS * LOG_COLLECT_RADIUS;

    for (let cz = minCz; cz <= maxCz; cz++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const st = this.store.getChunk(cx, cz);
        if (!st || st.logs.length === 0) continue;
        for (let i = 0; i < st.logs.length; i++) {
          const l = st.logs[i];
          if (l.collected) continue;
          const dx = l.x - playerGX;
          const dz = l.z - playerGZ;
          if (dx * dx + dz * dz > rSq) continue;
          if (Math.abs(l.y - (playerGY - 1.1)) > 2.2) continue;

          if (this.callbacks.canCollectLog && !this.callbacks.canCollectLog()) {
            if (this.fullNoticeCooldown <= 0) {
              this.fullNoticeCooldown = 2.0;
              this.callbacks.onLogHandsFull?.();
            }
            continue;
          }

          l.collected = true;
          this.totalLogsCollected++;
          this.callbacks.onLogCollect(l.id, this.totalLogsCollected);
          window.dispatchEvent(
            new CustomEvent('aetherworld:log-collected', {
              detail: { logId: l.id, total: this.totalLogsCollected },
            }),
          );
        }
      }
    }
  }

  private updateFlyingShards(dt: number): void {
    for (let i = this.flyingShards.length - 1; i >= 0; i--) {
      const f = this.flyingShards[i];
      const rec = f.record;
      f.vy -= GRAVITY * 0.72 * dt;
      rec.x += f.vx * dt;
      rec.y += f.vy * dt;
      rec.z += f.vz * dt;
      rec.rotX += f.spinX * dt;
      rec.rotY += f.spinY * dt;
      rec.rotZ += f.spinZ * dt;

      const groundY = sampleTerrainFull(rec.x, rec.z, this.seedHash).height;
      const restY = groundY + rec.scale * 0.62;
      if (rec.y <= restY) {
        rec.y = restY;
        if (!f.bounced && Math.abs(f.vy) > 1.8) {
          f.bounced = true;
          f.vy = Math.abs(f.vy) * 0.34;
          f.vx *= 0.48;
          f.vz *= 0.48;
          f.spinX *= 0.45;
          f.spinY *= 0.45;
          f.spinZ *= 0.45;
        } else {
          rec.settled = true;
          rec.rotX = 0;
          rec.rotZ = 0;
          this.flyingShards.splice(i, 1);
        }
      }
    }
  }

  private collectNearbyShards(playerGX: number, playerGY: number, playerGZ: number): void {
    const minCx = Math.floor((playerGX - 4) / CHUNK_SIZE);
    const maxCx = Math.floor((playerGX + 4) / CHUNK_SIZE);
    const minCz = Math.floor((playerGZ - 4) / CHUNK_SIZE);
    const maxCz = Math.floor((playerGZ + 4) / CHUNK_SIZE);
    const rSq = SHARD_COLLECT_RADIUS * SHARD_COLLECT_RADIUS;

    for (let cz = minCz; cz <= maxCz; cz++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const st = this.store.getChunk(cx, cz);
        if (!st || st.shards.length === 0) continue;
        for (let i = 0; i < st.shards.length; i++) {
          const sh = st.shards[i];
          if (sh.collected || !sh.settled) continue;
          const dx = sh.x - playerGX;
          const dz = sh.z - playerGZ;
          if (dx * dx + dz * dz > rSq) continue;
          if (Math.abs(sh.y - (playerGY - 1.1)) > 2.2) continue;

          if (this.callbacks.canCollectShard && !this.callbacks.canCollectShard()) {
            if (this.fullNoticeCooldown <= 0) {
              this.fullNoticeCooldown = 2.0;
              this.callbacks.onShardBagFull?.();
            }
            continue;
          }

          sh.collected = true;
          this.totalShardsCollected++;
          this.callbacks.onShardCollect(sh.id, this.totalShardsCollected);
          window.dispatchEvent(
            new CustomEvent('aetherworld:shard-collected', {
              detail: { shardId: sh.id, total: this.totalShardsCollected },
            }),
          );
        }
      }
    }
  }

  private syncTrunkMeshes(originX: number, originZ: number): void {
    // Re-bind pool slots to visible fallen/falling trunks
    const needed = Math.min(MAX_TRUNK_MESHES, this._trunkBuf.length);
    for (let i = 0; i < MAX_TRUNK_MESHES; i++) {
      const slot = this.trunkMeshSlots[i];
      if (i >= needed) {
        slot.recordId = -1;
        slot.group.visible = false;
        continue;
      }
      const rec = this._trunkBuf[i];
      slot.recordId = rec.id;
      slot.group.visible = true;

      // Lazily attach/swap procedural meshes matching the felled tree species
      const variation = rec.plantId & 3;
      if (slot.speciesId !== rec.speciesId || slot.variation !== variation) {
        if (slot.woodMesh) {
          slot.group.remove(slot.woodMesh);
          slot.woodMesh = null;
        }
        if (slot.leafMesh) {
          slot.group.remove(slot.leafMesh);
          slot.leafMesh = null;
        }
        const parts = this.vegetation.getSpeciesMeshParts(rec.speciesId, variation);
        if (parts?.woodGeo && parts.woodMat) {
          const wm = new THREE.Mesh(parts.woodGeo, parts.woodMat);
          wm.castShadow = true;
          wm.receiveShadow = true;
          slot.group.add(wm);
          slot.woodMesh = wm;
        }
        if (parts?.leafGeo && parts.leafMat) {
          const lm = new THREE.Mesh(parts.leafGeo, parts.leafMat);
          lm.castShadow = true;
          lm.receiveShadow = false;
          slot.group.add(lm);
          slot.leafMesh = lm;
        }
        slot.speciesId = rec.speciesId;
        slot.variation = variation;
      }

      const active = this.fallingByRecordId.get(rec.id);
      const angle = active ? active.angle : rec.restAngle;

      // Pivot neatly at trunk base, tilting around horizontal axis perpendicular to fallDir
      slot.group.position.set(rec.baseX - originX, rec.baseY, rec.baseZ - originZ);
      this._fallAxis.set(-rec.fallDirZ, 0, rec.fallDirX).normalize();
      slot.group.quaternion.setFromAxisAngle(this._fallAxis, -angle);
      slot.group.scale.setScalar(rec.scale);
    }
  }

  public update(
    dt: number,
    elapsed: number,
    camera: THREE.PerspectiveCamera,
    playerGX: number,
    playerGY: number,
    playerGZ: number,
    originX: number,
    originZ: number,
    isPlaying: boolean,
  ): void {
    this.updateFires(dt);
    this.updateFallingTrees(dt, playerGX, playerGY, playerGZ);
    this.updateFlyingShards(dt);
    if (isPlaying) {
      if (this.fullNoticeCooldown > 0) this.fullNoticeCooldown -= dt;
      this.collectNearbyLogs(playerGX, playerGY, playerGZ);
      this.collectNearbyShards(playerGX, playerGY, playerGZ);
    }

    // Gather visible chunk records near player into reused buffers
    this._stumpBuf.length = 0;
    this._scorchBuf.length = 0;
    this._ashBuf.length = 0;
    this._logBuf.length = 0;
    this._shardBuf.length = 0;
    this._trunkBuf.length = 0;

    const rSq = SYNC_RENDER_RADIUS * SYNC_RENDER_RADIUS;
    const minCx = Math.floor((playerGX - SYNC_RENDER_RADIUS) / CHUNK_SIZE);
    const maxCx = Math.floor((playerGX + SYNC_RENDER_RADIUS) / CHUNK_SIZE);
    const minCz = Math.floor((playerGZ - SYNC_RENDER_RADIUS) / CHUNK_SIZE);
    const maxCz = Math.floor((playerGZ + SYNC_RENDER_RADIUS) / CHUNK_SIZE);

    for (let cz = minCz; cz <= maxCz; cz++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const st = this.store.getChunk(cx, cz);
        if (!st) continue;
        for (let i = 0; i < st.stumps.length; i++) {
          const s = st.stumps[i];
          if ((s.x - playerGX) ** 2 + (s.z - playerGZ) ** 2 <= rSq) this._stumpBuf.push(s);
        }
        for (let i = 0; i < st.scorchMarks.length; i++) {
          const sc = st.scorchMarks[i];
          if ((sc.x - playerGX) ** 2 + (sc.z - playerGZ) ** 2 <= rSq) this._scorchBuf.push(sc);
        }
        for (let i = 0; i < st.ashPatches.length; i++) {
          const a = st.ashPatches[i];
          if ((a.x - playerGX) ** 2 + (a.z - playerGZ) ** 2 <= rSq) this._ashBuf.push(a);
        }
        for (let i = 0; i < st.logs.length; i++) {
          const l = st.logs[i];
          if (!l.collected && (l.x - playerGX) ** 2 + (l.z - playerGZ) ** 2 <= rSq) this._logBuf.push(l);
        }
        for (let i = 0; i < st.shards.length; i++) {
          const sh = st.shards[i];
          if (!sh.collected && (sh.x - playerGX) ** 2 + (sh.z - playerGZ) ** 2 <= rSq) this._shardBuf.push(sh);
        }
        for (let i = 0; i < st.fallenTrunks.length; i++) {
          const tr = st.fallenTrunks[i];
          if (!tr.broken && (tr.baseX - playerGX) ** 2 + (tr.baseZ - playerGZ) ** 2 <= rSq) {
            this._trunkBuf.push(tr);
          }
        }
      }
    }

    this.effects.syncStaticRecords(
      this._stumpBuf,
      this._scorchBuf,
      this._ashBuf,
      this._logBuf,
      this._shardBuf,
      originX,
      originZ,
      elapsed,
    );
    this.syncTrunkMeshes(originX, originZ);
    this.effects.updateParticles(dt, camera, originX, originZ);
  }

  public dispose(): void {
    for (const slot of this.trunkMeshSlots) {
      this.scene.remove(slot.group);
    }
    this.effects.dispose();
  }
}
