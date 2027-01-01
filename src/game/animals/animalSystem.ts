import * as THREE from 'three';
import { sampleBiomes } from '../biomes';
import { Damageable, DamageEvent } from '../interaction/damageable';
import { RegisteredWorldTarget } from '../interaction/interactionSystem';
import { OrbPlayerOutcome } from '../enemies/soulGuardian';
import { mix32 } from '../noise';
import { getMagicRuinsNearBounds } from '../structures/magicRuins';
import { sampleSlope, sampleTerrainFull } from '../terrainMath';
import { SEA_LEVEL } from '../types';
import { AnimalAssetLibrary, AnimalModelRig } from './models';
import { createAnimalTextures, AnimalTextureSet } from './textures';
import { ANIMAL_SPECS, AnimalSpeciesId, FireHazard } from './types';
import {
  BABY_GROWTH_SECONDS,
  BREED_COOLDOWN_SEC,
  BREED_HUNGER_COST,
  BREED_HUNGER_MIN,
  getPackMaxCapacity,
  VirtualAnimalMember,
  VirtualPackManager,
} from './virtualPacks';

const LOAD_RADIUS = 104;
const DESPAWN_RADIUS = 136;
const MAX_ACTIVE_ANIMALS = 28;
const MAX_SPROUTS = 42;
const MAX_ROOT_SPIRES = 12;
const MAX_PARTICLES = 64;

type AnimalState =
  | 'idle'
  | 'wander'
  | 'graze'
  | 'eat_fruit'
  | 'browse_bush'
  | 'dig'
  | 'sniff'
  | 'sleep'
  | 'howl'
  | 'freeze'
  | 'stalk'
  | 'circle'
  | 'charge_windup'
  | 'charge'
  | 'rear_windup'
  | 'attack'
  | 'root_cast'
  | 'flee'
  | 'dead';

export interface AnimalSystemCallbacks {
  onDamagePlayer: (
    amount: number,
    dirX: number,
    dirZ: number,
    unblockable: boolean,
    slowDuration?: number,
    slowMult?: number,
  ) => OrbPlayerOutcome;
  onRegisterTarget: (target: RegisteredWorldTarget) => void;
  onUnregisterTarget: (id: number) => void;
  onAnimalHit: (strength: number) => void;
  onAnimalBite: () => void;
  onWolfHowl: () => void;
  onBearRoar: () => void;
  onStagRoots: () => void;
  onIceShardLaunch: () => void;
  onAnimalDefeated: (
    species: AnimalSpeciesId,
    xpReward: number,
    x: number,
    y: number,
    z: number,
    isMale: boolean,
  ) => void;
  onEnemyParalysed?: () => void;
  onFindFoodFruit?: (x: number, z: number, radius: number) => { id: number; x: number; y: number; z: number } | null;
  onEatFruit?: (fruitId: number) => boolean;
  onFindBush?: (x: number, z: number, radius: number) => { id: number; x: number; y: number; z: number } | null;
  onBrowseBush?: (plantId: number) => boolean;
}

interface AnimalInstance {
  entityId: number;
  species: AnimalSpeciesId;
  groupId: number;
  cellKey: string;
  slotAngleOffset: number; // Wolves circle from different sides!
  isMale: boolean;

  rig: AnimalModelRig;
  damageable: Damageable;
  target: RegisteredWorldTarget;

  x: number;
  y: number;
  z: number;
  homeX: number;
  homeZ: number;
  yaw: number;
  targetX: number;
  targetZ: number;
  moveSpeed: number;
  walkPhase: number;
  phase: number;

  state: AnimalState;
  stateTimer: number;
  cooldownTimer: number;
  specialCooldown: number;
  provoked: boolean;
  alarmTimer: number;
  zigzagPhase: number;
  zigzagSign: number;
  hitFlashTimer: number;
  deathTimer: number;

  // Lightning skill status synergy
  paralyseTimer: number;
  shockedTimer: number;
  consecutiveShockHits: number;
  shockDecayTimer: number;
  sparkAccum: number;
  trailAccum: number;
  attackDidHit: boolean;
  howlCooldown: number;

  // Individual survival, foraging & territory state
  hunger: number; // 0..100
  threatX: number;
  threatZ: number;
  hasThreat: boolean;
  foodTargetId: number;
  foodTargetKind: 'none' | 'fruit' | 'bush';
  foodSearchCooldown: number;
  targetEntityId: number; // prey or rival predator entityId
  territoryOwnerId: number; // pack groupId for wolves; own entityId for solo polar bears
  territoryX: number;
  territoryZ: number;
  territoryRadius: number;
  // Reproduction & growth state
  growth: number; // 0..1 (<1 baby, 1 adult)
  baseScaleJitter: number;
  breedCooldown: number;
  parentEntityId: number;
  reproCheckTimer: number;
}

interface IceShardProjectile {
  group: THREE.Group;
  mat: THREE.MeshBasicMaterial;
  spMat: THREE.SpriteMaterial;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  ownerId: number;
}

interface SproutInstance {
  group: THREE.Group;
  x: number;
  y: number;
  z: number;
  age: number;
  maxAge: number;
  targetScale: number;
}

interface RisingRootInstance {
  mesh: THREE.Mesh;
  x: number;
  baseY: number;
  z: number;
  age: number;
  maxAge: number;
  maxHeight: number;
  didHit: boolean;
}

interface AnimalParticle {
  sprite: THREE.Sprite;
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  maxAge: number;
  startScale: number;
  endScale: number;
}

function makeRng(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function angleDiff(target: number, current: number): number {
  let d = target - current;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export class AnimalSystem {
  private readonly scene: THREE.Scene;
  private readonly callbacks: AnimalSystemCallbacks;
  private readonly textures: AnimalTextureSet;
  private readonly assets: AnimalAssetLibrary;

  private readonly animals = new Map<number, AnimalInstance>();
  private readonly spawnedCells = new Set<string>();
  private readonly virtualPacks: VirtualPackManager;
  private readonly projectiles: IceShardProjectile[] = [];
  private readonly sprouts: SproutInstance[] = [];
  private readonly roots: RisingRootInstance[] = [];
  private readonly particles: AnimalParticle[] = [];

  // Shared geometries & materials for projectiles, sprouts, and rising roots
  private readonly shardGeo: THREE.OctahedronGeometry;
  private readonly sproutBladeGeo: THREE.ConeGeometry;
  private readonly flowerHeadGeo: THREE.DodecahedronGeometry;
  private readonly sproutGrassMat: THREE.MeshStandardMaterial;
  private readonly flowerMats: THREE.MeshStandardMaterial[];
  private readonly rootGeo: THREE.ConeGeometry;
  private readonly rootMat: THREE.MeshStandardMaterial;

  private seedHash: number;
  private nextEntityId = 40000;
  private nextGroupId = 1;
  private lastScanX = Number.NaN;
  private lastScanZ = Number.NaN;
  private lastOriginX = 0;
  private lastOriginZ = 0;
  private starterHerdSpawned = false;
  private safeZoneX = 0;
  private safeZoneZ = 0;
  private globalHowlCooldown = 4.0;
  private readonly _fireBuf: FireHazard[] = [];

  constructor(scene: THREE.Scene, seedHash: number, callbacks: AnimalSystemCallbacks) {
    this.scene = scene;
    this.seedHash = seedHash;
    this.callbacks = callbacks;

    this.textures = createAnimalTextures();
    this.assets = new AnimalAssetLibrary(this.textures);
    this.virtualPacks = new VirtualPackManager(seedHash);

    this.shardGeo = new THREE.OctahedronGeometry(0.16, 0);
    this.shardGeo.scale(0.65, 0.65, 1.9);

    this.sproutBladeGeo = new THREE.ConeGeometry(0.08, 0.34, 4);
    this.sproutBladeGeo.translate(0, 0.17, 0);
    this.flowerHeadGeo = new THREE.DodecahedronGeometry(0.09, 0);
    this.sproutGrassMat = new THREE.MeshStandardMaterial({
      color: '#5ca842',
      roughness: 0.85,
      metalness: 0.0,
    });
    this.flowerMats = [
      new THREE.MeshStandardMaterial({ color: '#ffd95e', emissive: '#3d3000', emissiveIntensity: 0.15, roughness: 0.72 }),
      new THREE.MeshStandardMaterial({ color: '#ff8fb8', emissive: '#360c1f', emissiveIntensity: 0.12, roughness: 0.72 }),
      new THREE.MeshStandardMaterial({ color: '#b59aff', emissive: '#1e1040', emissiveIntensity: 0.12, roughness: 0.72 }),
      new THREE.MeshStandardMaterial({ color: '#f7f8ff', roughness: 0.78 }),
    ];

    this.rootGeo = new THREE.ConeGeometry(0.24, 1.95, 6);
    this.rootGeo.translate(0, 0.92, 0);
    this.rootMat = new THREE.MeshStandardMaterial({
      color: '#4e3928',
      map: this.textures.barkMap,
      emissive: '#225e2c',
      emissiveIntensity: 0.45,
      roughness: 0.88,
      metalness: 0.0,
    });

    for (let i = 0; i < MAX_PARTICLES; i++) {
      const mat = new THREE.SpriteMaterial({
        map: this.textures.glowSprite,
        color: '#ffffff',
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const sp = new THREE.Sprite(mat);
      sp.visible = false;
      this.scene.add(sp);
      this.particles.push({
        sprite: sp,
        active: false,
        x: 0, y: 0, z: 0,
        vx: 0, vy: 0, vz: 0,
        age: 0, maxAge: 0.8,
        startScale: 0.25, endScale: 0.75,
      });
    }
  }

  public resetSeed(seedHash: number): void {
    this.seedHash = seedHash;
    this.clearAll();
    this.spawnedCells.clear();
    this.virtualPacks.resetSeed(seedHash);
    this.starterHerdSpawned = false;
    this.lastScanX = Number.NaN;
    this.lastScanZ = Number.NaN;
    this.globalHowlCooldown = 4.0;
  }

  public setSafeZone(x: number, z: number): void {
    this.safeZoneX = x;
    this.safeZoneZ = z;
  }

  private clearAll(): void {
    for (const a of this.animals.values()) {
      this.callbacks.onUnregisterTarget(a.entityId);
      this.scene.remove(a.rig.root);
      for (const m of a.rig.disposableMats) m.dispose();
    }
    this.animals.clear();

    for (const p of this.projectiles) {
      this.scene.remove(p.group);
      p.mat.dispose();
      p.spMat.dispose();
    }
    this.projectiles.length = 0;

    for (const s of this.sprouts) {
      this.scene.remove(s.group);
    }
    this.sprouts.length = 0;

    for (const r of this.roots) {
      this.scene.remove(r.mesh);
    }
    this.roots.length = 0;

    for (const pt of this.particles) {
      pt.active = false;
      pt.sprite.visible = false;
    }
  }

  private spawnParticle(
    gx: number,
    gy: number,
    gz: number,
    vx: number,
    vy: number,
    vz: number,
    colorHex: string,
    startScale: number,
    endScale: number,
    maxAge: number,
    opacity = 0.72,
  ): void {
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (p.active) continue;
      p.active = true;
      p.age = 0;
      p.maxAge = maxAge;
      p.x = gx;
      p.y = gy;
      p.z = gz;
      p.vx = vx;
      p.vy = vy;
      p.vz = vz;
      p.startScale = startScale;
      p.endScale = endScale;
      p.sprite.material.color.set(colorHex);
      p.sprite.material.opacity = opacity;
      p.sprite.scale.setScalar(startScale);
      p.sprite.position.set(gx - this.lastOriginX, gy, gz - this.lastOriginZ);
      p.sprite.visible = true;
      return;
    }
  }

  private spawnBurst(gx: number, gy: number, gz: number, count: number, colorHex: string, speed: number, scale = 0.35): void {
    for (let i = 0; i < count; i++) {
      const ang = (i / Math.max(1, count)) * Math.PI * 2 + (i * 0.53);
      const spd = speed * (0.65 + (i % 3) * 0.22);
      this.spawnParticle(
        gx, gy, gz,
        Math.cos(ang) * spd,
        1.1 + (i % 4) * 0.55,
        Math.sin(ang) * spd,
        colorHex,
        scale,
        scale * 2.1,
        0.48 + (i % 3) * 0.14,
      );
    }
  }

  private spawnSprout(gx: number, gy: number, gz: number, seed: number): void {
    if (this.sprouts.length >= MAX_SPROUTS) {
      const old = this.sprouts.shift()!;
      this.scene.remove(old.group);
    }
    const g = new THREE.Group();
    const bladeCount = 3 + (seed % 3);
    for (let i = 0; i < bladeCount; i++) {
      const ang = (i / bladeCount) * Math.PI * 2 + (seed * 0.3);
      const b = new THREE.Mesh(this.sproutBladeGeo, this.sproutGrassMat);
      b.position.set(Math.cos(ang) * 0.16, 0, Math.sin(ang) * 0.16);
      b.rotation.set(Math.sin(ang) * 0.25, ang, -Math.cos(ang) * 0.25);
      b.scale.setScalar(0.85 + ((i * 37 + seed) % 5) * 0.14);
      g.add(b);
    }
    // Add 1-2 blossoms on most sprouts
    if (seed % 5 !== 0) {
      const fMat = this.flowerMats[seed % this.flowerMats.length];
      const fl = new THREE.Mesh(this.flowerHeadGeo, fMat);
      fl.position.set(((seed % 7) - 3) * 0.04, 0.32, ((seed % 5) - 2) * 0.04);
      g.add(fl);
    }
    g.scale.setScalar(0.05);
    g.position.set(gx - this.lastOriginX, gy, gz - this.lastOriginZ);
    this.scene.add(g);
    this.sprouts.push({
      group: g,
      x: gx,
      y: gy,
      z: gz,
      age: 0,
      maxAge: 26.0,
      targetScale: 0.9 + (seed % 5) * 0.14,
    });
  }

  private spawnRisingRootsAround(tx: number, tz: number): void {
    const count = 4;
    for (let i = 0; i < count; i++) {
      if (this.roots.length >= MAX_ROOT_SPIRES) {
        const old = this.roots.shift()!;
        this.scene.remove(old.mesh);
      }
      const ang = (i / count) * Math.PI * 2 + 0.4;
      const dist = 0.8 + (i % 2) * 0.9;
      const rx = tx + Math.cos(ang) * dist;
      const rz = tz + Math.sin(ang) * dist;
      const ry = sampleTerrainFull(rx, rz, this.seedHash).height;
      const mesh = new THREE.Mesh(this.rootGeo, this.rootMat);
      mesh.rotation.set(Math.sin(ang) * 0.24, ang, -Math.cos(ang) * 0.24);
      mesh.scale.set(1, 0.05, 1);
      mesh.position.set(rx - this.lastOriginX, ry - 0.15, rz - this.lastOriginZ);
      mesh.castShadow = true;
      this.scene.add(mesh);
      this.roots.push({
        mesh,
        x: rx,
        baseY: ry - 0.15,
        z: rz,
        age: 0,
        maxAge: 2.35,
        maxHeight: 0.95 + (i % 2) * 0.35,
        didHit: false,
      });
    }
    this.callbacks.onStagRoots();
  }

  private fireIceShard(a: AnimalInstance, targetX: number, targetY: number, targetZ: number): void {
    const launchX = a.x;
    const launchY = a.y + 1.35;
    const launchZ = a.z;
    let dx = targetX - launchX;
    let dy = targetY - 0.28 - launchY;
    let dz = targetZ - launchZ;
    const len = Math.hypot(dx, dy, dz) || 1;
    dx /= len;
    dy /= len;
    dz /= len;

    const grp = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({ color: '#b8f4ff' });
    const mesh = new THREE.Mesh(this.shardGeo, mat);
    grp.add(mesh);

    const spMat = new THREE.SpriteMaterial({
      map: this.textures.glowSprite,
      color: '#63dcff',
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const sp = new THREE.Sprite(spMat);
    sp.scale.setScalar(0.85);
    grp.add(sp);

    grp.position.set(launchX - this.lastOriginX, launchY, launchZ - this.lastOriginZ);
    grp.lookAt(targetX - this.lastOriginX, targetY - 0.28, targetZ - this.lastOriginZ);
    this.scene.add(grp);

    const speed = 13.5;
    this.projectiles.push({
      group: grp,
      mat,
      spMat,
      x: launchX,
      y: launchY,
      z: launchZ,
      vx: dx * speed,
      vy: dy * speed,
      vz: dz * speed,
      age: 0,
      ownerId: a.entityId,
    });
    this.callbacks.onIceShardLaunch();
  }

  private spawnAnimal(
    species: AnimalSpeciesId,
    x: number,
    z: number,
    groupId: number,
    cellKey: string,
    slotAngleOffset: number,
    rng: () => number,
    territoryCenterX?: number,
    territoryCenterZ?: number,
    memberOverride?: {
      isMale?: boolean;
      hunger?: number;
      health?: number;
      growth?: number;
      breedCooldown?: number;
      parentEntityId?: number;
    },
  ): AnimalInstance | null {
    if (this.animals.size >= MAX_ACTIVE_ANIMALS) return null;
    const sample = sampleTerrainFull(x, z, this.seedHash);
    if (sample.height < SEA_LEVEL + 0.35) return null;
    if (sample.waterLevel !== null && sample.height < sample.waterLevel - 0.1) return null;
    const slope = sampleSlope(x, z, this.seedHash, 2.5);
    if (slope > 0.40) return null;

    const spec = ANIMAL_SPECS[species];
    const isMale =
      memberOverride?.isMale !== undefined
        ? memberOverride.isMale
        : species === 'deer'
          ? rng() < 0.48
          : rng() < 0.5;
    const growth = Math.max(0.05, Math.min(1, memberOverride?.growth ?? 1.0));
    const growthScale = 0.48 + growth * 0.52;
    const scaleJitter = 0.94 + rng() * 0.13;
    const rig = this.assets.buildModel(species, isMale, scaleJitter);
    rig.root.scale.setScalar(growthScale);
    const entityId = this.nextEntityId++;

    const initYaw = rng() * Math.PI * 2;
    rig.root.position.set(x - this.lastOriginX, sample.height, z - this.lastOriginZ);
    rig.root.rotation.y = initYaw;
    this.scene.add(rig.root);

    const initHp =
      memberOverride?.health !== undefined
        ? Math.max(1, Math.min(spec.maxHp, memberOverride.health))
        : growth < 1
          ? Math.max(8, Math.round(spec.maxHp * (0.4 + growth * 0.6)))
          : spec.maxHp;

    let inst!: AnimalInstance;
    const damageable: Damageable = {
      id: entityId,
      kind: 'enemy',
      maxHealth: spec.maxHp,
      health: initHp,
      get destroyed() {
        return inst.state === 'dead';
      },
      takeDamage: (event: DamageEvent): number => {
        if (inst.state === 'dead') return 0;
        const before = damageable.health;
        damageable.health = Math.max(0, damageable.health - event.amount);
        const dealt = before - damageable.health;
        if (dealt <= 0) return 0;

        inst.hitFlashTimer = 0.14;
        inst.provoked = true;
        this.callbacks.onAnimalHit(Math.min(1, 0.5 + event.amount / 45));
        this.spawnBurst(
          event.hitX,
          event.hitY,
          event.hitZ,
          5,
          spec.magicalGlowHex ?? '#ffe4b8',
          2.8,
          0.26,
        );

        if (damageable.health <= 0) {
          this.killAnimal(inst);
        } else {
          if (species === 'deer') {
            this.alarmGroup(inst.groupId, event.hitX - event.dirX * 3, event.hitZ - event.dirZ * 3);
          } else if (species === 'arctic_hare') {
            inst.state = 'flee';
            inst.stateTimer = 0;
            inst.alarmTimer = 5.0;
          } else if (species === 'wolf') {
            if (damageable.health <= spec.maxHp * 0.30) {
              inst.state = 'flee';
              inst.alarmTimer = 7.0;
            } else {
              this.provokeGroup(inst.groupId);
              if (inst.state === 'patrol' as AnimalState || inst.state === 'wander' || inst.state === 'idle' || inst.state === 'howl') {
                inst.state = 'stalk';
                inst.stateTimer = 0;
              }
            }
          } else if (species === 'moss_stag') {
            if (inst.state === 'wander' || inst.state === 'idle') {
              inst.state = 'charge_windup';
              inst.stateTimer = 0;
            }
          } else if (species === 'polar_bear') {
            if (inst.state === 'wander' || inst.state === 'idle' || inst.state === 'sniff') {
              inst.state = 'charge';
              inst.stateTimer = 0;
            }
          } else if (species === 'ice_wisp') {
            this.provokeGroup(inst.groupId);
          }
        }
        return dealt;
      },
    };

    const target: RegisteredWorldTarget = {
      damageable,
      getPosition: (out: THREE.Vector3) => out.set(inst.x, inst.y, inst.z),
      radius: spec.hitRadius * scaleJitter * growthScale,
      height: spec.hitHeight * scaleJitter * growthScale,
    };
    this.callbacks.onRegisterTarget(target);

    inst = {
      entityId,
      species,
      groupId,
      cellKey,
      slotAngleOffset,
      isMale,
      rig,
      damageable,
      target,
      x,
      y: sample.height,
      z,
      homeX: x,
      homeZ: z,
      yaw: initYaw,
      targetX: x,
      targetZ: z,
      moveSpeed: 0,
      walkPhase: rng() * Math.PI * 2,
      phase: rng() * Math.PI * 2,
      state: 'wander',
      stateTimer: rng() * 2.5,
      cooldownTimer: 0.4 + rng() * 0.8,
      specialCooldown: 2.5 + rng() * 3.0,
      provoked: false,
      alarmTimer: 0,
      zigzagPhase: rng() * Math.PI * 2,
      zigzagSign: rng() < 0.5 ? -1 : 1,
      hitFlashTimer: 0,
      deathTimer: 0,
      paralyseTimer: 0,
      shockedTimer: 0,
      consecutiveShockHits: 0,
      shockDecayTimer: 0,
      sparkAccum: 0,
      trailAccum: 0.1 + rng() * 0.2,
      attackDidHit: false,
      howlCooldown: 4 + rng() * 14,
      hunger: memberOverride?.hunger ?? (68 + rng() * 26),
      threatX: x,
      threatZ: z,
      hasThreat: false,
      foodTargetId: -1,
      foodTargetKind: 'none',
      foodSearchCooldown: 0.6 + rng() * 2.0,
      targetEntityId: -1,
      territoryOwnerId: species === 'wolf' ? groupId : entityId,
      territoryX: territoryCenterX ?? x,
      territoryZ: territoryCenterZ ?? z,
      territoryRadius: species === 'wolf' ? 24 : species === 'polar_bear' ? 28 : 0,
      growth,
      baseScaleJitter: scaleJitter,
      breedCooldown: memberOverride?.breedCooldown ?? (16 + rng() * 28),
      parentEntityId: memberOverride?.parentEntityId ?? -1,
      reproCheckTimer: 1.5 + rng() * 2.5,
    };

    this.animals.set(entityId, inst);
    return inst;
  }

  private killAnimal(a: AnimalInstance): void {
    a.state = 'dead';
    a.deathTimer = 0;
    a.rig.hpBarGroup.visible = false;
    this.callbacks.onUnregisterTarget(a.entityId);
    const spec = ANIMAL_SPECS[a.species];
    this.callbacks.onAnimalDefeated(a.species, spec.xpReward, a.x, a.y, a.z, a.isMale);
    // If all members of this pack are now dead, remove the virtual pack too
    let survivors = 0;
    for (const other of this.animals.values()) {
      if (other.cellKey === a.cellKey && other.state !== 'dead') survivors++;
    }
    if (survivors === 0 && !a.cellKey.startsWith('starter')) {
      this.virtualPacks.removePack(a.cellKey);
    }
    this.spawnBurst(
      a.x,
      a.y + spec.shoulderHeight * 0.6,
      a.z,
      a.species === 'ice_wisp' ? 16 : 10,
      spec.magicalGlowHex ?? '#ffe5c4',
      4.2,
      0.34,
    );
  }

  private alarmGroup(groupId: number, threatX: number, threatZ: number): void {
    for (const a of this.animals.values()) {
      if (a.groupId !== groupId || a.state === 'dead') continue;
      if (a.species === 'deer') {
        a.state = 'flee';
        a.stateTimer = 0;
        a.alarmTimer = 6.5;
        a.threatX = threatX;
        a.threatZ = threatZ;
        a.hasThreat = true;
        a.foodTargetKind = 'none';
        a.foodTargetId = -1;
      }
    }
  }

  private findNearestPredator(x: number, z: number, radius: number): AnimalInstance | null {
    const rSq = radius * radius;
    let best: AnimalInstance | null = null;
    let bestDSq = rSq;
    for (const other of this.animals.values()) {
      if (other.state === 'dead') continue;
      if (ANIMAL_SPECS[other.species].role !== 'predator') continue;
      const dx = other.x - x;
      const dz = other.z - z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDSq) {
        bestDSq = dSq;
        best = other;
      }
    }
    return best;
  }

  private findNearestRivalPredator(a: AnimalInstance, radius: number): AnimalInstance | null {
    const rSq = radius * radius;
    let best: AnimalInstance | null = null;
    let bestDSq = rSq;
    for (const other of this.animals.values()) {
      if (other.state === 'dead' || other.entityId === a.entityId) continue;
      if (ANIMAL_SPECS[other.species].role !== 'predator') continue;
      if (other.territoryOwnerId === a.territoryOwnerId) continue;
      const dx = other.x - a.x;
      const dz = other.z - a.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDSq) {
        bestDSq = dSq;
        best = other;
      }
    }
    return best;
  }

  private isInsideRivalTerritory(a: AnimalInstance, px: number, pz: number): { x: number; z: number; radius: number } | null {
    for (const other of this.animals.values()) {
      if (other.state === 'dead' || other.territoryRadius <= 0) continue;
      if (other.territoryOwnerId === a.territoryOwnerId) continue;
      if (ANIMAL_SPECS[other.species].role !== 'predator') continue;
      const dx = px - other.territoryX;
      const dz = pz - other.territoryZ;
      if (dx * dx + dz * dz < other.territoryRadius * other.territoryRadius) {
        return { x: other.territoryX, z: other.territoryZ, radius: other.territoryRadius };
      }
    }
    return null;
  }

  private findNearestHuntablePrey(a: AnimalInstance, radius: number, allowTrespass: boolean): AnimalInstance | null {
    const rSq = radius * radius;
    let best: AnimalInstance | null = null;
    let bestDSq = rSq;
    for (const other of this.animals.values()) {
      if (other.state === 'dead') continue;
      if (ANIMAL_SPECS[other.species].role !== 'prey') continue;
      const dx = other.x - a.x;
      const dz = other.z - a.z;
      const dSq = dx * dx + dz * dz;
      if (dSq >= bestDSq) continue;
      if (!allowTrespass && this.isInsideRivalTerritory(a, other.x, other.z)) continue;
      bestDSq = dSq;
      best = other;
    }
    return best;
  }

  private feedPredator(killer: AnimalInstance, amount: number): void {
    killer.hunger = Math.min(100, killer.hunger + amount);
    if (killer.species === 'wolf') {
      // Nearby wolf packmates share the meal
      for (const mate of this.animals.values()) {
        if (mate.state === 'dead' || mate.entityId === killer.entityId) continue;
        if (mate.groupId === killer.groupId && Math.hypot(mate.x - killer.x, mate.z - killer.z) < 11) {
          mate.hunger = Math.min(100, mate.hunger + Math.round(amount * 0.45));
        }
      }
    }
  }

  private dealPredatorDamageToAnimal(
    attacker: AnimalInstance,
    victim: AnimalInstance,
    amount: number,
    distToPlayer: number,
  ): void {
    if (victim.state === 'dead') return;
    const dx = victim.x - attacker.x;
    const dz = victim.z - attacker.z;
    const dLen = Math.hypot(dx, dz) || 1;
    const victimRole = ANIMAL_SPECS[victim.species].role;
    const prevHp = victim.damageable.health;
    victim.damageable.takeDamage({
      amount,
      kind: 'energy_orb',
      hitX: victim.x,
      hitY: victim.y + ANIMAL_SPECS[victim.species].shoulderHeight * 0.6,
      hitZ: victim.z,
      dirX: dx / dLen,
      dirY: 0,
      dirZ: dz / dLen,
      sourceId: attacker.entityId,
    });
    if (distToPlayer < 34) {
      this.callbacks.onAnimalBite();
    }
    if (victim.damageable.health <= 0 && prevHp > 0) {
      const meal = victim.species === 'deer' ? 38 : victim.species === 'arctic_hare' ? 22 : victimRole === 'predator' ? 30 : 20;
      this.feedPredator(attacker, meal);
      attacker.targetEntityId = -1;
    } else if (victimRole === 'predator') {
      victim.targetEntityId = attacker.entityId;
    }
  }

  private provokeGroup(groupId: number): void {
    for (const a of this.animals.values()) {
      if (a.groupId !== groupId || a.state === 'dead') continue;
      a.provoked = true;
    }
  }

  public registerLightningShock(
    entityId: number,
    allowParalyse: boolean,
    paralyseDur: number,
  ): { wasShocked: boolean; triggeredParalyse: boolean } {
    const a = this.animals.get(entityId);
    if (!a || a.state === 'dead') return { wasShocked: false, triggeredParalyse: false };

    const wasShocked = a.shockedTimer > 0 || a.paralyseTimer > 0;
    a.shockedTimer = 1.65;
    a.shockDecayTimer = 1.8;
    a.consecutiveShockHits = Math.min(8, a.consecutiveShockHits + 1);

    let triggeredParalyse = false;
    if (allowParalyse) {
      const chance = Math.min(0.68, 0.24 + a.consecutiveShockHits * 0.08);
      const hash = Math.abs(Math.sin((a.consecutiveShockHits * 37.3 + a.damageable.health * 0.71) * 12.9898));
      if (hash < chance) {
        a.paralyseTimer = Math.max(a.paralyseTimer, paralyseDur);
        triggeredParalyse = true;
        this.callbacks.onEnemyParalysed?.();
        this.spawnBurst(a.x, a.y + 0.8, a.z, 8, '#7be6ff', 3.4, 0.30);
      }
    }
    return { wasShocked, triggeredParalyse };
  }

  private spawnStarterDeerHerd(playerGX: number, playerGZ: number): void {
    if (this.starterHerdSpawned) return;
    this.starterHerdSpawned = true;
    const rng = makeRng(mix32(this.seedHash ^ 0x51a7beef));

    // Find a guaranteed clear meadow spot ~20-38m from spawn for a friendly Deer herd (or Arctic Hares in snow)
    let chosenX = Number.NaN;
    let chosenZ = Number.NaN;
    let chosenSnow = false;
    let bestScore = -999;

    for (let attempt = 0; attempt < 24; attempt++) {
      const ang = (attempt / 24) * Math.PI * 2 + 0.35;
      const dist = 20 + (attempt % 4) * 5.2;
      const cx = playerGX + Math.cos(ang) * dist;
      const cz = playerGZ + Math.sin(ang) * dist;
      const sample = sampleTerrainFull(cx, cz, this.seedHash);
      if (sample.height < SEA_LEVEL + 0.6) continue;
      if (sample.waterLevel !== null && sample.height < sample.waterLevel) continue;
      const slope = sampleSlope(cx, cz, this.seedHash, 3);
      if (slope > 0.34) continue;
      const bw = sampleBiomes(cx, cz, sample.height, slope, this.seedHash);
      const score = (bw.forest >= 0.25 ? 2 : 0) + (bw.snow >= 0.32 ? 2 : 0) - slope * 3 - Math.abs(dist - 25) * 0.04;
      if (score > bestScore) {
        bestScore = score;
        chosenX = cx;
        chosenZ = cz;
        chosenSnow = bw.snow >= 0.35 || bw.dominant === 'snow';
      }
    }

    if (!Number.isNaN(chosenX)) {
      const groupId = this.nextGroupId++;
      if (chosenSnow) {
        const members: VirtualAnimalMember[] = [];
        for (let i = 0; i < 2; i++) {
          const isMale = i === 0;
          this.spawnAnimal('arctic_hare', chosenX + (i - 0.5) * 2.8, chosenZ + (rng() - 0.5) * 2.4, groupId, 'starter', 0, rng, undefined, undefined, {
            isMale,
            hunger: 86,
            breedCooldown: 10,
          });
          members.push({ isMale, hunger: 86, health: ANIMAL_SPECS.arctic_hare.maxHp, growth: 1, breedCooldown: 10, offsetX: (i - 0.5) * 2.8, offsetZ: 0 });
        }
        this.virtualPacks.registerLivePack('starter', 'arctic_hare', groupId, chosenX, chosenZ, members);
      } else {
        const count = 3;
        const members: VirtualAnimalMember[] = [];
        for (let i = 0; i < count; i++) {
          const oa = (i / count) * Math.PI * 2 + rng() * 0.4;
          const r = 1.8 + rng() * 2.4;
          const isMale = i === 0 ? true : i === 1 ? false : rng() < 0.5;
          this.spawnAnimal('deer', chosenX + Math.cos(oa) * r, chosenZ + Math.sin(oa) * r, groupId, 'starter', 0, rng, undefined, undefined, {
            isMale,
            hunger: 84,
            breedCooldown: 14,
          });
          members.push({ isMale, hunger: 84, health: ANIMAL_SPECS.deer.maxHp, growth: 1, breedCooldown: 14, offsetX: Math.cos(oa) * r, offsetZ: Math.sin(oa) * r });
        }
        this.virtualPacks.registerLivePack('starter', 'deer', groupId, chosenX, chosenZ, members);
      }
    }

    // Place a smaller starter Wolf pair (male + female) and Moss Stag further out
    if (!chosenSnow && !Number.isNaN(chosenX)) {
      const baseAng = Math.atan2(chosenZ - playerGZ, chosenX - playerGX) + Math.PI;
      const wx = playerGX + Math.cos(baseAng + 0.55) * 48;
      const wz = playerGZ + Math.sin(baseAng + 0.55) * 48;
      const wGroup = this.nextGroupId++;
      for (let i = 0; i < 2; i++) {
        this.spawnAnimal('wolf', wx + (i - 0.5) * 3.4, wz + (rng() - 0.5) * 2.5, wGroup, 'starter_wolf', i * Math.PI, rng, wx, wz, {
          isMale: i === 0,
          hunger: 82,
          breedCooldown: 24,
        });
      }

      const sx = playerGX + Math.cos(baseAng - 0.6) * 52;
      const sz = playerGZ + Math.sin(baseAng - 0.6) * 52;
      this.spawnAnimal('moss_stag', sx, sz, this.nextGroupId++, 'starter_stag', 0, rng, sx, sz);
    }
  }

  private streamWildlifeAround(playerGX: number, playerGZ: number, isNight: boolean): void {
    const ruins = getMagicRuinsNearBounds(
      playerGX - 360,
      playerGX + 360,
      playerGZ - 360,
      playerGZ + 360,
      this.seedHash,
    );

    // 1. Discover & maintain lightweight virtual packs in nearby unloaded chunks
    this.virtualPacks.discoverAround(playerGX, playerGZ, ruins, isNight);

    // 2. Dehydrate distant live packs back into VirtualPack records (preserving members, hunger, babies, growth!)
    const despawnSq = DESPAWN_RADIUS * DESPAWN_RADIUS;
    const liveByCell = new Map<string, AnimalInstance[]>();
    for (const a of this.animals.values()) {
      if (a.state === 'dead' || a.cellKey.startsWith('starter')) continue;
      let list = liveByCell.get(a.cellKey);
      if (!list) {
        list = [];
        liveByCell.set(a.cellKey, list);
      }
      list.push(a);
    }

    for (const [cellKey, members] of liveByCell) {
      let avgX = 0;
      let avgZ = 0;
      for (let i = 0; i < members.length; i++) {
        avgX += members[i].x;
        avgZ += members[i].z;
      }
      avgX /= members.length;
      avgZ /= members.length;
      if ((avgX - playerGX) ** 2 + (avgZ - playerGZ) ** 2 > despawnSq) {
        const snapshot: VirtualAnimalMember[] = [];
        for (let i = 0; i < members.length; i++) {
          const m = members[i];
          snapshot.push({
            isMale: m.isMale,
            hunger: m.hunger,
            health: m.damageable.health,
            growth: m.growth,
            breedCooldown: m.breedCooldown,
            offsetX: Math.max(-8, Math.min(8, m.x - avgX)),
            offsetZ: Math.max(-8, Math.min(8, m.z - avgZ)),
          });
          this.callbacks.onUnregisterTarget(m.entityId);
          this.scene.remove(m.rig.root);
          for (const mat of m.rig.disposableMats) mat.dispose();
          this.animals.delete(m.entityId);
        }
        this.spawnedCells.delete(cellKey);
        this.virtualPacks.dehydratePack(cellKey, avgX, avgZ, snapshot);
      }
    }

    // 3. Hydrate nearest unloaded virtual packs inside LIVE_LOAD_RADIUS into actual 3D mobs
    const loadSq = LOAD_RADIUS * LOAD_RADIUS;
    const toHydrate: Array<{ pack: ReturnType<VirtualPackManager['getPack']> & object; dSq: number }> = [];
    for (const pack of this.virtualPacks.getAllPacks()) {
      if (pack.liveLoaded || pack.members.length === 0 || pack.cellKey.startsWith('starter')) continue;
      if (this.spawnedCells.has(pack.cellKey)) continue;
      const dSq = (pack.x - playerGX) ** 2 + (pack.z - playerGZ) ** 2;
      if (dSq > loadSq || dSq < 14 * 14) continue;
      toHydrate.push({ pack, dSq });
    }
    toHydrate.sort((a, b) => a.dSq - b.dSq);

    for (let pi = 0; pi < toHydrate.length; pi++) {
      if (this.animals.size >= MAX_ACTIVE_ANIMALS) break;
      const pack = toHydrate[pi].pack;
      const cellHash = mix32(pack.groupId * 2654435761 ^ this.seedHash);
      const rng = makeRng(cellHash);
      let hydratedAny = false;

      for (let i = 0; i < pack.members.length; i++) {
        if (this.animals.size >= MAX_ACTIVE_ANIMALS) break;
        const m = pack.members[i];
        const spawned = this.spawnAnimal(
          pack.species,
          pack.x + m.offsetX,
          pack.z + m.offsetZ,
          pack.groupId,
          pack.cellKey,
          (i / Math.max(1, pack.members.length)) * Math.PI * 2,
          rng,
          pack.x,
          pack.z,
          {
            isMale: m.isMale,
            hunger: m.hunger,
            health: m.health,
            growth: m.growth,
            breedCooldown: m.breedCooldown,
          },
        );
        if (spawned) hydratedAny = true;
      }

      if (hydratedAny) {
        pack.liveLoaded = true;
        this.spawnedCells.add(pack.cellKey);
      }
    }
  }

  public update(
    dt: number,
    elapsed: number,
    camera: THREE.PerspectiveCamera,
    playerGX: number,
    playerGY: number,
    playerGZ: number,
    playerSprinting: boolean,
    originX: number,
    originZ: number,
    combatActive: boolean,
    isNight: boolean,
    getActiveFires?: (out: FireHazard[]) => number,
    playerCrouching = false,
    weatherKind: 'clear' | 'rain' | 'snow_storm' = 'clear',
    weatherIntensity = 0,
  ): void {
    this.lastOriginX = originX;
    this.lastOriginZ = originZ;

    this.spawnStarterDeerHerd(playerGX, playerGZ);

    // Stream biome wildlife around player
    if (
      Number.isNaN(this.lastScanX) ||
      this.animals.size < 10 ||
      Math.hypot(playerGX - this.lastScanX, playerGZ - this.lastScanZ) > 18
    ) {
      this.lastScanX = playerGX;
      this.lastScanZ = playerGZ;
      this.streamWildlifeAround(playerGX, playerGZ, isNight);
    }

    // Tick headless virtual packs in nearby unloaded chunks (~1 Hz batched)
    this.virtualPacks.tickVirtualPacks(dt, playerGX, playerGZ, weatherIntensity);

    const fireCount = getActiveFires ? getActiveFires(this._fireBuf) : 0;
    this.globalHowlCooldown = Math.max(0, this.globalHowlCooldown - dt);

    // Update each living or dying animal
    for (const [id, a] of this.animals) {
      if (a.state === 'dead') {
        a.deathTimer += dt;
        const p = Math.min(1, a.deathTimer / 1.4);
        if (a.species === 'ice_wisp') {
          a.rig.bodyPivot.scale.setScalar(Math.max(0.01, 1 - p));
        } else {
          // Collapse sideways smoothly and sink slightly before despawning
          const tip = Math.min(1, a.deathTimer / 0.42);
          a.rig.bodyPivot.rotation.z = tip * (Math.PI * 0.48);
          a.rig.bodyPivot.position.y = a.rig.baseBodyY * (1 - tip * 0.58) - Math.max(0, p - 0.55) * 0.9;
        }
        a.rig.root.position.set(a.x - originX, a.y, a.z - originZ);
        if (p >= 1) {
          this.scene.remove(a.rig.root);
          for (const m of a.rig.disposableMats) m.dispose();
          this.animals.delete(id);
        }
        continue;
      }

      const spec = ANIMAL_SPECS[a.species];
      const dxP = playerGX - a.x;
      const dzP = playerGZ - a.z;
      const distToPlayer = Math.hypot(dxP, dzP);

      // Lightning skill status timers
      if (a.shockedTimer > 0) a.shockedTimer = Math.max(0, a.shockedTimer - dt);
      if (a.shockDecayTimer > 0) {
        a.shockDecayTimer = Math.max(0, a.shockDecayTimer - dt);
        if (a.shockDecayTimer <= 0) a.consecutiveShockHits = 0;
      }
      const isParalysed = a.paralyseTimer > 0;
      if (isParalysed) {
        a.paralyseTimer = Math.max(0, a.paralyseTimer - dt);
        a.sparkAccum -= dt;
        if (a.sparkAccum <= 0) {
          a.sparkAccum = 0.25;
          this.spawnParticle(a.x, a.y + spec.shoulderHeight * 0.6, a.z, (Math.random() - 0.5) * 1.4, 1.5, (Math.random() - 0.5) * 1.4, '#7be6ff', 0.2, 0.45, 0.35);
        }
      }
      const speedMult = isParalysed ? 0.30 : 1.0;
      const actionDt = dt * speedMult;

      // Hit flash / paralysis / Ice Wisp night glow
      if (a.hitFlashTimer > 0) {
        a.hitFlashTimer = Math.max(0, a.hitFlashTimer - dt);
        a.rig.primaryMat.emissive.set('#ffffff');
        a.rig.primaryMat.emissiveIntensity = (a.hitFlashTimer / 0.14) * 1.35;
      } else if (isParalysed) {
        a.rig.primaryMat.emissive.set('#2fc6f6');
        a.rig.primaryMat.emissiveIntensity = 0.3 + Math.abs(Math.sin(elapsed * 26)) * 0.4;
      } else {
        a.rig.primaryMat.emissive.setHex(a.rig.baseEmissiveHex);
        const wispStormBoost = weatherKind === 'snow_storm' ? weatherIntensity * 0.65 : 0;
        a.rig.primaryMat.emissiveIntensity =
          a.species === 'ice_wisp'
            ? (isNight ? 1.55 : 0.72) + wispStormBoost
            : a.rig.baseEmissiveIntensity;
      }

      if (a.cooldownTimer > 0) a.cooldownTimer = Math.max(0, a.cooldownTimer - actionDt);
      if (a.specialCooldown > 0) a.specialCooldown = Math.max(0, a.specialCooldown - actionDt);
      if (a.alarmTimer > 0) a.alarmTimer = Math.max(0, a.alarmTimer - dt);
      if (a.howlCooldown > 0) a.howlCooldown = Math.max(0, a.howlCooldown - dt);
      if (a.foodSearchCooldown > 0) a.foodSearchCooldown = Math.max(0, a.foodSearchCooldown - dt);

      // Individual hunger drain (faster when running/chasing/fleeing; magical beings drain slowly)
      const baseDrain =
        spec.role === 'magical' ? 0.12 : spec.role === 'predator' ? 0.42 : 0.48;
      const activeFactor = a.moveSpeed > spec.walkSpeed * 1.4 ? 1.55 : a.state === 'sleep' ? 0.35 : 1.0;
      a.hunger = Math.max(0, a.hunger - baseDrain * activeFactor * dt);

      // Baby growth & breeding cooldowns
      if (a.growth < 1) {
        const growthRate =
          a.hunger >= 40 ? 1 / BABY_GROWTH_SECONDS : a.hunger >= 15 ? 0.35 / BABY_GROWTH_SECONDS : 0;
        if (growthRate > 0) {
          a.growth = Math.min(1, a.growth + growthRate * dt);
          const growthScale = 0.48 + a.growth * 0.52;
          a.rig.root.scale.setScalar(growthScale);
          a.target.radius = spec.hitRadius * a.baseScaleJitter * growthScale;
          a.target.height = spec.hitHeight * a.baseScaleJitter * growthScale;
          if (a.growth >= 1) {
            a.damageable.health = Math.max(a.damageable.health, spec.maxHp);
            a.breedCooldown = 25;
            a.parentEntityId = -1;
            this.spawnBurst(a.x, a.y + spec.shoulderHeight * 0.7, a.z, 6, '#ffe89c', 2.4, 0.25);
          }
        }
      } else if (a.breedCooldown > 0) {
        a.breedCooldown = Math.max(0, a.breedCooldown - dt);
      }

      // Live reproduction: adult male + female of same species with high hunger make a baby!
      if (
        a.growth >= 1 &&
        a.isMale &&
        a.hunger >= BREED_HUNGER_MIN &&
        a.breedCooldown <= 0 &&
        this.animals.size < MAX_ACTIVE_ANIMALS &&
        a.state !== 'flee' &&
        a.state !== 'attack' &&
        a.state !== 'charge' &&
        a.state !== 'rear_windup' &&
        a.state !== 'charge_windup'
      ) {
        a.reproCheckTimer -= dt;
        if (a.reproCheckTimer <= 0) {
          a.reproCheckTimer = 2.0;
          let packCount = 0;
          let mate: AnimalInstance | null = null;
          let bestDist = 18;
          for (const other of this.animals.values()) {
            if (other.state === 'dead') continue;
            if (other.cellKey === a.cellKey && other.species === a.species) packCount++;
            if (
              other.species === a.species &&
              !other.isMale &&
              other.growth >= 1 &&
              other.hunger >= BREED_HUNGER_MIN &&
              other.breedCooldown <= 0 &&
              other.state !== 'flee' &&
              other.state !== 'attack'
            ) {
              const md = Math.hypot(other.x - a.x, other.z - a.z);
              if (md < bestDist) {
                bestDist = md;
                mate = other;
              }
            }
          }
          if (mate && packCount < getPackMaxCapacity(a.species)) {
            if (bestDist <= 3.0) {
              a.breedCooldown = BREED_COOLDOWN_SEC;
              mate.breedCooldown = BREED_COOLDOWN_SEC;
              a.hunger = Math.max(0, a.hunger - BREED_HUNGER_COST);
              mate.hunger = Math.max(0, mate.hunger - BREED_HUNGER_COST);
              const bx = (a.x + mate.x) * 0.5;
              const bz = (a.z + mate.z) * 0.5;
              const birthRng = makeRng(mix32(a.entityId * 73856093 ^ Math.floor(elapsed * 1000)));
              this.spawnAnimal(
                a.species,
                bx,
                bz,
                mate.groupId,
                mate.cellKey,
                birthRng() * Math.PI * 2,
                birthRng,
                mate.territoryX,
                mate.territoryZ,
                {
                  isMale: birthRng() < 0.5,
                  hunger: 84,
                  growth: 0.08,
                  breedCooldown: 0,
                  parentEntityId: mate.entityId,
                },
              );
              this.spawnBurst(bx, a.y + spec.shoulderHeight * 0.65, bz, 8, '#ff9ec7', 2.6, 0.3);
            } else if (a.state === 'wander' || a.state === 'idle' || a.state === 'graze') {
              a.targetX = mate.x;
              a.targetZ = mate.z;
            }
          }
        }
      }

      // Babies loosely follow their parent when calm
      if (
        a.growth < 1 &&
        a.parentEntityId !== -1 &&
        (a.state === 'wander' || a.state === 'idle' || a.state === 'graze')
      ) {
        const parent = this.animals.get(a.parentEntityId);
        if (parent && parent.state !== 'dead') {
          if (Math.hypot(parent.x - a.x, parent.z - a.z) > 3.4) {
            a.targetX = parent.x;
            a.targetZ = parent.z;
          }
        }
      }

      // Show HP bar only when injured or actively provoked
      const showHp = a.damageable.health < a.damageable.maxHealth || (a.provoked && distToPlayer < 28);
      a.rig.hpBarGroup.visible = showHp;
      if (showHp) {
        a.rig.hpBarGroup.quaternion.copy(camera.quaternion);
        a.rig.hpFillMesh.scale.x = Math.max(0.01, a.damageable.health / a.damageable.maxHealth);
      }

      // Check nearest active fire hazard (wolves flee from fire!)
      let nearFireX = 0;
      let nearFireZ = 0;
      let nearFireDist = 999;
      if (a.species === 'wolf' && fireCount > 0) {
        for (let fi = 0; fi < fireCount; fi++) {
          const f = this._fireBuf[fi];
          const fd = Math.hypot(a.x - f.x, a.z - f.z);
          if (fd < nearFireDist) {
            nearFireDist = fd;
            nearFireX = f.x;
            nearFireZ = f.z;
          }
        }
      }

      // Run species AI state machine
      this.stepAnimalAI(
        a, spec, actionDt, dt, elapsed,
        playerGX, playerGY, playerGZ, distToPlayer, playerSprinting, playerCrouching,
        combatActive, isNight,
        nearFireDist, nearFireX, nearFireZ,
        weatherKind, weatherIntensity,
      );

      // Terrain grounding & smooth facing
      if (a.moveSpeed > 0.05) {
        const vx = Math.sin(a.yaw) * a.moveSpeed * speedMult;
        const vz = Math.cos(a.yaw) * a.moveSpeed * speedMult;
        let nx = a.x + vx * dt;
        let nz = a.z + vz * dt;
        // Predators avoid crossing into another predator's territory unless very hungry (< 30)
        if (spec.role === 'predator' && a.hunger >= 30 && a.state !== 'flee') {
          const rivalTerr = this.isInsideRivalTerritory(a, nx, nz);
          if (rivalTerr && !this.isInsideRivalTerritory(a, a.x, a.z)) {
            const awayX = a.territoryX - a.x;
            const awayZ = a.territoryZ - a.z;
            const desired = Math.atan2(awayX, awayZ);
            a.yaw += angleDiff(desired, a.yaw) * (1 - Math.exp(-6 * dt));
            nx = a.x + Math.sin(a.yaw) * a.moveSpeed * 0.4 * dt;
            nz = a.z + Math.cos(a.yaw) * a.moveSpeed * 0.4 * dt;
          }
        }
        const ns = sampleTerrainFull(nx, nz, this.seedHash);
        const canCross =
          a.species === 'ice_wisp' ||
          (ns.height >= SEA_LEVEL + 0.18 && (ns.waterLevel === null || ns.height >= ns.waterLevel - 0.15));
        if (canCross) {
          a.x = nx;
          a.z = nz;
          if (a.species !== 'ice_wisp') {
            a.y = THREE.MathUtils.damp(a.y, ns.height, 14, dt);
          } else {
            a.y = THREE.MathUtils.damp(a.y, Math.max(ns.height, SEA_LEVEL), 6, dt);
          }
        } else {
          // Turn away gently from water edges
          a.yaw += Math.PI * 0.65 * dt;
        }
      } else {
        const gy = sampleTerrainFull(a.x, a.z, this.seedHash).height;
        a.y = THREE.MathUtils.damp(a.y, a.species === 'ice_wisp' ? Math.max(gy, SEA_LEVEL) : gy, 10, dt);
      }

      const jitter = isParalysed ? Math.sin(elapsed * 60 + a.phase) * 0.04 : 0;
      a.rig.root.position.set(a.x - originX + jitter, a.y, a.z - originZ);
      a.rig.root.rotation.y = a.yaw;

      // Animate body, limbs, ears, tails, rearing, sleeping, howling, digging, orbiting shards
      this.animateAnimal(a, spec, actionDt, elapsed, isNight, weatherKind, weatherIntensity);
    }

    this.updateProjectiles(dt, playerGX, playerGY, playerGZ, originX, originZ, combatActive);
    this.updateSprouts(dt, originX, originZ);
    this.updateRoots(dt, playerGX, playerGY, playerGZ, originX, originZ, combatActive);
    this.updateParticles(dt, originX, originZ);
  }

  private steerToward(a: AnimalInstance, tx: number, tz: number, speed: number, turnRate: number, dt: number): void {
    const dx = tx - a.x;
    const dz = tz - a.z;
    if (dx * dx + dz * dz < 0.04) {
      a.moveSpeed = 0;
      return;
    }
    const desired = Math.atan2(dx, dz);
    a.yaw += angleDiff(desired, a.yaw) * (1 - Math.exp(-turnRate * dt));
    a.moveSpeed = speed;
  }

  private pickWanderPoint(a: AnimalInstance, radius: number, elapsed: number): void {
    const seed = Math.sin(elapsed * 12.7 + a.entityId * 3.13 + a.stateTimer * 7.1) * 43758.5453;
    const r1 = seed - Math.floor(seed);
    const seed2 = Math.sin(elapsed * 7.9 + a.entityId * 9.71) * 23421.631;
    const r2 = seed2 - Math.floor(seed2);
    const ang = r1 * Math.PI * 2;
    const d = (0.3 + r2 * 0.7) * radius;
    a.targetX = a.homeX + Math.cos(ang) * d;
    a.targetZ = a.homeZ + Math.sin(ang) * d;
  }

  private stepAnimalAI(
    a: AnimalInstance,
    spec: typeof ANIMAL_SPECS[AnimalSpeciesId],
    dt: number,
    _rawDt: number,
    elapsed: number,
    playerGX: number,
    playerGY: number,
    playerGZ: number,
    distToPlayer: number,
    playerSprinting: boolean,
    playerCrouching: boolean,
    combatActive: boolean,
    isNight: boolean,
    nearFireDist: number,
    nearFireX: number,
    nearFireZ: number,
    weatherKind: 'clear' | 'rain' | 'snow_storm',
    weatherIntensity: number,
  ): void {
    a.stateTimer += dt;
    const dxP = playerGX - a.x;
    const dzP = playerGZ - a.z;
    const inRain = weatherKind === 'rain' && weatherIntensity > 0.25;
    const inStorm = weatherKind === 'snow_storm' && weatherIntensity > 0.25;
    const rainWalkMult = inRain ? 1 - weatherIntensity * 0.24 : inStorm ? 1 - weatherIntensity * 0.28 : 1.0;
    const detectMult = inStorm ? 1 - weatherIntensity * 0.36 : inRain ? 1 - weatherIntensity * 0.22 : 1.0;

    // ─── 1. DEER (herds, eats fruits & bushes when hungry, flees predators & player in zigzags, sleeps at night or shelters in heavy rain) ───
    if (a.species === 'deer') {
      const nearPred = this.findNearestPredator(a.x, a.z, 19 * detectMult);
      if (nearPred) {
        const shouldAlarm =
          a.state !== 'flee' || Math.hypot(nearPred.x - a.x, nearPred.z - a.z) < 12;
        if (shouldAlarm) {
          this.alarmGroup(a.groupId, nearPred.x, nearPred.z);
        }
      } else {
        const alarmDist = (playerSprinting ? 14.5 : playerCrouching ? 3.8 : 9.0) * detectMult;
        if (combatActive && distToPlayer < alarmDist && a.state !== 'flee') {
          this.alarmGroup(a.groupId, playerGX, playerGZ);
        }
      }

      if (a.state === 'flee') {
        a.zigzagPhase += dt * 4.2;
        const txThreat = nearPred ? nearPred.x : a.hasThreat ? a.threatX : playerGX;
        const tzThreat = nearPred ? nearPred.z : a.hasThreat ? a.threatZ : playerGZ;
        const awayX = a.x - txThreat;
        const awayZ = a.z - tzThreat;
        const awayLen = Math.hypot(awayX, awayZ) || 1;
        const nx = awayX / awayLen;
        const nz = awayZ / awayLen;
        const zig = Math.sin(a.zigzagPhase) * 0.75 * a.zigzagSign;
        this.steerToward(a, a.x + (nx - nz * zig) * 10, a.z + (nz + nx * zig) * 10, spec.fastSpeed, 6.5, dt);
        if (a.alarmTimer <= 0 && !nearPred && distToPlayer > 24) {
          a.state = 'graze';
          a.stateTimer = 0;
          a.hasThreat = false;
        }
        return;
      }

      // Rest/bed down at night or during heavy rain when not starving
      if ((isNight && a.hunger >= 32) || (inRain && weatherIntensity > 0.58 && a.hunger >= 48)) {
        a.state = 'sleep';
        a.moveSpeed = 0;
        a.foodTargetKind = 'none';
        return;
      }

      if (a.state === 'sleep') {
        a.state = 'graze';
        a.stateTimer = 0;
      }

      // Active eating state for fruit or bush
      if (a.state === 'eat_fruit' || a.state === 'browse_bush') {
        const dFood = Math.hypot(a.targetX - a.x, a.targetZ - a.z);
        if (dFood > 1.35) {
          this.steerToward(a, a.targetX, a.targetZ, spec.walkSpeed * 1.15, 4.0, dt);
          if (a.stateTimer > 12) {
            a.foodTargetKind = 'none';
            a.foodTargetId = -1;
            a.state = 'graze';
            a.stateTimer = 0;
          }
          return;
        }
        a.moveSpeed = 0;
        if (a.stateTimer > (a.state === 'eat_fruit' ? 0.85 : 1.2)) {
          if (a.state === 'eat_fruit' && a.foodTargetId >= 0) {
            if (this.callbacks.onEatFruit?.(a.foodTargetId)) {
              a.hunger = Math.min(100, a.hunger + 28);
              this.spawnBurst(a.targetX, a.y + 0.35, a.targetZ, 5, '#ffd46e', 1.8, 0.2);
            }
          } else if (a.state === 'browse_bush' && a.foodTargetId >= 0) {
            if (this.callbacks.onBrowseBush?.(a.foodTargetId)) {
              a.hunger = Math.min(100, a.hunger + 22);
              this.spawnBurst(a.targetX, a.y + 0.55, a.targetZ, 6, '#76c959', 2.0, 0.24);
            }
          }
          a.foodTargetKind = 'none';
          a.foodTargetId = -1;
          a.foodSearchCooldown = 4.0;
          a.state = 'graze';
          a.stateTimer = 0;
        }
        return;
      }

      // Seek fallen fruits first, then edible bushes when hungry
      if (a.hunger < 68 && a.foodSearchCooldown <= 0) {
        a.foodSearchCooldown = 2.6;
        const fruit = this.callbacks.onFindFoodFruit?.(a.x, a.z, 22);
        if (fruit) {
          a.foodTargetKind = 'fruit';
          a.foodTargetId = fruit.id;
          a.targetX = fruit.x;
          a.targetZ = fruit.z;
          a.state = 'eat_fruit';
          a.stateTimer = 0;
          return;
        }
        if (a.hunger < 60) {
          const bush = this.callbacks.onFindBush?.(a.x, a.z, 18);
          if (bush) {
            a.foodTargetKind = 'bush';
            a.foodTargetId = bush.id;
            a.targetX = bush.x;
            a.targetZ = bush.z;
            a.state = 'browse_bush';
            a.stateTimer = 0;
            return;
          }
        }
      }

      if (a.state === 'graze' || a.state === 'idle') {
        a.moveSpeed = 0;
        if (a.stateTimer > (inRain ? 7.8 : 5.2) + (a.entityId % 3)) {
          a.state = 'wander';
          a.stateTimer = 0;
          this.pickWanderPoint(a, inRain ? 9 : 14, elapsed);
        }
      } else {
        this.steerToward(a, a.targetX, a.targetZ, spec.walkSpeed * rainWalkMult, 3.0, dt);
        if (Math.hypot(a.targetX - a.x, a.targetZ - a.z) < 1.4 || a.stateTimer > 6.5) {
          a.state = 'graze';
          a.stateTimer = 0;
        }
      }
      return;
    }

    // ─── 2. WOLF (packs, territories, hunts prey when hungry, fights close rival predators, flees fire/low HP) ───
    if (a.species === 'wolf') {
      const fleeFire = nearFireDist < 12.5;
      const fleeLowHp = a.damageable.health <= spec.maxHp * 0.30;
      if (fleeFire || fleeLowHp) {
        a.state = 'flee';
        const fx = fleeFire ? a.x - nearFireX : a.x - playerGX;
        const fz = fleeFire ? a.z - nearFireZ : a.z - playerGZ;
        const fl = Math.hypot(fx, fz) || 1;
        this.steerToward(a, a.x + (fx / fl) * 14, a.z + (fz / fl) * 14, spec.fastSpeed, 6.2, dt);
        return;
      }

      if (a.state === 'flee' && nearFireDist >= 15 && !fleeLowHp) {
        a.state = 'wander';
        a.stateTimer = 0;
      }

      const isVeryHungry = a.hunger < 30;

      // Priority 1: Fight any rival predator close by (different pack or polar bear!)
      const rival = this.findNearestRivalPredator(a, 12.5);
      if (rival) {
        a.targetEntityId = rival.entityId;
        const distR = Math.hypot(rival.x - a.x, rival.z - a.z);
        if (a.state === 'attack') {
          this.steerToward(a, rival.x, rival.z, spec.fastSpeed * 1.05, 8.0, dt);
          if (!a.attackDidHit && distR <= spec.attackRange + 0.8) {
            a.attackDidHit = true;
            this.dealPredatorDamageToAnimal(a, rival, spec.attackDamage, distToPlayer);
          }
          if (a.stateTimer > 0.62) {
            a.state = 'circle';
            a.stateTimer = 0;
            a.cooldownTimer = 1.6 + (a.entityId % 3) * 0.4;
            a.attackDidHit = false;
          }
          return;
        }
        if (a.state === 'circle') {
          const desiredAng = a.slotAngleOffset + elapsed * 0.72;
          this.steerToward(a, rival.x + Math.cos(desiredAng) * 4.8, rival.z + Math.sin(desiredAng) * 4.8, spec.walkSpeed * 2.0, 5.5, dt);
          if (a.cooldownTimer <= 0 && a.stateTimer > 1.05) {
            a.state = 'attack';
            a.stateTimer = 0;
            a.attackDidHit = false;
          }
          return;
        }
        this.steerToward(a, rival.x, rival.z, spec.fastSpeed * 0.85, 6.0, dt);
        if (distR < 6.8) {
          a.state = 'attack';
          a.stateTimer = 0;
          a.attackDidHit = false;
        }
        return;
      }

      const inSpawnSafeZone = Math.hypot(playerGX - this.safeZoneX, playerGZ - this.safeZoneZ) < 13.5;
      const sameHeight = Math.abs(playerGY - 1.7 - a.y) < 4.2;
      const wolfDetectDist = (playerCrouching ? 6.5 : 18) * detectMult;
      const playerEngaged =
        combatActive &&
        sameHeight &&
        ((!inSpawnSafeZone && distToPlayer < wolfDetectDist) || a.provoked);

      // Priority 2: Engage player if provoked or close
      if (playerEngaged) {
        if ((distToPlayer > 28 && !a.provoked) || (inSpawnSafeZone && !a.provoked)) {
          a.state = 'wander';
        } else if (a.state === 'attack') {
          this.steerToward(a, playerGX, playerGZ, spec.fastSpeed * 1.05, 8.0, dt);
          if (!a.attackDidHit && distToPlayer <= spec.attackRange && Math.abs(playerGY - 1.7 - a.y) < 2.8) {
            a.attackDidHit = true;
            const dLen = distToPlayer || 1;
            this.callbacks.onDamagePlayer(spec.attackDamage, dxP / dLen, dzP / dLen, false);
            this.callbacks.onAnimalBite();
          }
          if (a.stateTimer > 0.62) {
            a.state = 'circle';
            a.stateTimer = 0;
            a.cooldownTimer = 2.0 + (a.entityId % 3) * 0.55;
            a.attackDidHit = false;
          }
          return;
        } else if (a.state === 'circle') {
          const orbitR = 6.2;
          const desiredAng = a.slotAngleOffset + elapsed * 0.65;
          const ox = playerGX + Math.cos(desiredAng) * orbitR;
          const oz = playerGZ + Math.sin(desiredAng) * orbitR;
          this.steerToward(a, ox, oz, spec.walkSpeed * 2.05, 5.5, dt);
          if (a.cooldownTimer <= 0 && a.stateTimer > 1.35) {
            a.state = 'attack';
            a.stateTimer = 0;
            a.attackDidHit = false;
          }
          return;
        } else {
          this.steerToward(a, playerGX, playerGZ, spec.walkSpeed * 1.4, 4.5, dt);
          if (distToPlayer < 9.5) {
            a.state = 'circle';
            a.stateTimer = 0;
            a.cooldownTimer = 1.0 + (a.entityId % 3) * 0.5;
          }
          return;
        }
      }

      // Priority 3: Hunt prey when hungry (respects rival territories unless very hungry!)
      if (a.hunger < 76) {
        const prey = this.findNearestHuntablePrey(a, isVeryHungry ? 38 : 28, isVeryHungry);
        if (prey) {
          a.targetEntityId = prey.entityId;
          const distPrey = Math.hypot(prey.x - a.x, prey.z - a.z);
          if (distPrey <= spec.attackRange + 0.55 && a.cooldownTimer <= 0) {
            a.cooldownTimer = 1.15;
            a.state = 'attack';
            a.stateTimer = 0;
            this.dealPredatorDamageToAnimal(a, prey, spec.attackDamage, distToPlayer);
          } else {
            a.state = distPrey < 14 ? 'attack' : 'stalk';
            this.steerToward(
              a,
              prey.x,
              prey.z,
              distPrey < 14 ? spec.fastSpeed * 0.98 : spec.walkSpeed * 1.55,
              6.2,
              dt,
            );
          }
          return;
        }
      }

      if (isNight && a.howlCooldown <= 0 && a.state !== 'howl') {
        a.state = 'howl';
        a.stateTimer = 0;
        a.howlCooldown = 18 + (a.entityId % 7) * 2.5;
        if (this.globalHowlCooldown <= 0 && distToPlayer < 85) {
          this.globalHowlCooldown = 9.0;
          this.callbacks.onWolfHowl();
        }
      }

      if (a.state === 'howl') {
        a.moveSpeed = 0;
        if (a.stateTimer > 2.6) {
          a.state = 'wander';
          a.stateTimer = 0;
        }
        return;
      }

      // Keep wandering inside pack territory unless very hungry
      const dTerr = Math.hypot(a.x - a.territoryX, a.z - a.territoryZ);
      if (!isVeryHungry && dTerr > a.territoryRadius * 0.95) {
        this.steerToward(a, a.territoryX, a.territoryZ, spec.walkSpeed, 3.6, dt);
        return;
      }

      if (a.state === 'idle') {
        a.moveSpeed = 0;
        if (a.stateTimer > (inRain || inStorm ? 4.8 : 3.0)) {
          a.state = 'wander';
          a.stateTimer = 0;
          this.pickWanderPoint(a, Math.min(inRain ? 12 : 18, a.territoryRadius * 0.8), elapsed);
        }
      } else {
        this.steerToward(a, a.targetX, a.targetZ, spec.walkSpeed * rainWalkMult, 3.2, dt);
        if (Math.hypot(a.targetX - a.x, a.targetZ - a.z) < 1.5 || a.stateTimer > 6.5) {
          a.state = 'idle';
          a.stateTimer = 0;
        }
      }
      return;
    }

    // ─── 3. MOSS STAG (peaceful magical, sprouts grass & flowers; if hurt charges & raises roots) ───
    if (a.species === 'moss_stag') {
      if (a.provoked && combatActive) {
        if (a.state === 'root_cast') {
          a.moveSpeed = 0;
          a.yaw += angleDiff(Math.atan2(dxP, dzP), a.yaw) * (1 - Math.exp(-5 * dt));
          if (!a.attackDidHit && a.stateTimer > 0.38) {
            a.attackDidHit = true;
            this.spawnRisingRootsAround(playerGX, playerGZ);
          }
          if (a.stateTimer > 1.25) {
            a.state = 'charge_windup';
            a.stateTimer = 0;
            a.specialCooldown = 5.5;
          }
          return;
        }
        if (a.state === 'charge_windup') {
          a.moveSpeed = 0;
          a.yaw += angleDiff(Math.atan2(dxP, dzP), a.yaw) * (1 - Math.exp(-6 * dt));
          if (a.stateTimer > 0.65) {
            a.state = 'charge';
            a.stateTimer = 0;
            a.attackDidHit = false;
          }
          return;
        }
        if (a.state === 'charge') {
          this.steerToward(a, playerGX, playerGZ, spec.fastSpeed, 4.2, dt);
          if (!a.attackDidHit && distToPlayer <= spec.attackRange && Math.abs(playerGY - 1.7 - a.y) < 3.4) {
            a.attackDidHit = true;
            const dLen = distToPlayer || 1;
            this.callbacks.onDamagePlayer(spec.attackDamage, dxP / dLen, dzP / dLen, false);
            this.callbacks.onAnimalBite();
          }
          if (a.stateTimer > 1.8 || distToPlayer < 2.2) {
            if (a.specialCooldown <= 0 && distToPlayer < 22) {
              a.state = 'root_cast';
              a.stateTimer = 0;
              a.attackDidHit = false;
            } else {
              a.state = 'charge_windup';
              a.stateTimer = 0;
            }
          }
          return;
        }
        a.state = 'charge_windup';
        a.stateTimer = 0;
        return;
      }

      // Peaceful slow walk sprouting grass and wildflowers in its path!
      this.steerToward(a, a.targetX, a.targetZ, spec.walkSpeed, 1.8, dt);
      a.trailAccum -= dt;
      if (a.trailAccum <= 0 && a.moveSpeed > 0.4) {
        a.trailAccum = 0.95;
        const seed = Math.floor(elapsed * 13 + a.entityId * 17);
        this.spawnSprout(
          a.x + (Math.sin(elapsed * 4.3 + a.phase) * 0.7),
          a.y,
          a.z + (Math.cos(elapsed * 3.9 + a.phase) * 0.7),
          seed,
        );
      }
      if (Math.hypot(a.targetX - a.x, a.targetZ - a.z) < 2.0 || a.stateTimer > 9.0) {
        a.stateTimer = 0;
        this.pickWanderPoint(a, 24, elapsed);
      }
      return;
    }

    // ─── 4. ARCTIC HARE (eats fruits & bushes, freezes & bolts from predators/player) ───
    if (a.species === 'arctic_hare') {
      const nearPred = this.findNearestPredator(a.x, a.z, 15.5);
      if (nearPred && a.state !== 'flee' && a.state !== 'freeze') {
        a.threatX = nearPred.x;
        a.threatZ = nearPred.z;
        a.hasThreat = true;
        a.foodTargetKind = 'none';
        a.foodTargetId = -1;
        a.state = Math.hypot(nearPred.x - a.x, nearPred.z - a.z) < 6.5 ? 'flee' : 'freeze';
        a.stateTimer = 0;
        a.alarmTimer = 5.5;
        return;
      }

      const hareAlarmDist = (playerSprinting ? 14.5 : playerCrouching ? 4.2 : 10.5) * detectMult;
      if (combatActive && distToPlayer < hareAlarmDist && a.state !== 'flee' && a.state !== 'freeze') {
        a.threatX = playerGX;
        a.threatZ = playerGZ;
        a.hasThreat = true;
        a.foodTargetKind = 'none';
        a.foodTargetId = -1;
        a.state = 'freeze';
        a.stateTimer = 0;
        a.alarmTimer = 5.5;
        a.moveSpeed = 0;
        return;
      }

      if (a.state === 'freeze') {
        a.moveSpeed = 0;
        const tX = nearPred ? nearPred.x : a.hasThreat ? a.threatX : playerGX;
        const tZ = nearPred ? nearPred.z : a.hasThreat ? a.threatZ : playerGZ;
        if (a.stateTimer > 0.65 || Math.hypot(tX - a.x, tZ - a.z) < 6.0) {
          a.state = 'flee';
          a.stateTimer = 0;
          a.alarmTimer = 5.0;
        }
        return;
      }

      if (a.state === 'flee') {
        a.zigzagPhase += dt * 7.4;
        const tX = nearPred ? nearPred.x : a.hasThreat ? a.threatX : playerGX;
        const tZ = nearPred ? nearPred.z : a.hasThreat ? a.threatZ : playerGZ;
        const awayX = a.x - tX;
        const awayZ = a.z - tZ;
        const awayLen = Math.hypot(awayX, awayZ) || 1;
        const nx = awayX / awayLen;
        const nz = awayZ / awayLen;
        const zig = Math.sin(a.zigzagPhase) > 0 ? 1.1 : -1.1;
        this.steerToward(a, a.x + (nx - nz * zig) * 9, a.z + (nz + nx * zig) * 9, spec.fastSpeed, 9.0, dt);
        if (a.alarmTimer <= 0 && !nearPred && distToPlayer > 22) {
          a.state = 'dig';
          a.stateTimer = 0;
          a.hasThreat = false;
        }
        return;
      }

      if (a.state === 'eat_fruit' || a.state === 'browse_bush') {
        const dFood = Math.hypot(a.targetX - a.x, a.targetZ - a.z);
        if (dFood > 1.1) {
          this.steerToward(a, a.targetX, a.targetZ, spec.walkSpeed * 1.25, 5.0, dt);
          if (a.stateTimer > 10) {
            a.foodTargetKind = 'none';
            a.foodTargetId = -1;
            a.state = 'dig';
            a.stateTimer = 0;
          }
          return;
        }
        a.moveSpeed = 0;
        if (a.stateTimer > (a.state === 'eat_fruit' ? 0.8 : 1.15)) {
          if (a.state === 'eat_fruit' && a.foodTargetId >= 0) {
            if (this.callbacks.onEatFruit?.(a.foodTargetId)) {
              a.hunger = Math.min(100, a.hunger + 26);
              this.spawnBurst(a.targetX, a.y + 0.25, a.targetZ, 4, '#ffd46e', 1.6, 0.16);
            }
          } else if (a.state === 'browse_bush' && a.foodTargetId >= 0) {
            if (this.callbacks.onBrowseBush?.(a.foodTargetId)) {
              a.hunger = Math.min(100, a.hunger + 22);
              this.spawnBurst(a.targetX, a.y + 0.4, a.targetZ, 5, '#76c959', 1.8, 0.18);
            }
          }
          a.foodTargetKind = 'none';
          a.foodTargetId = -1;
          a.foodSearchCooldown = 4.0;
          a.state = 'dig';
          a.stateTimer = 0;
        }
        return;
      }

      if (a.hunger < 68 && a.foodSearchCooldown <= 0) {
        a.foodSearchCooldown = 2.6;
        const fruit = this.callbacks.onFindFoodFruit?.(a.x, a.z, 16);
        if (fruit) {
          a.foodTargetKind = 'fruit';
          a.foodTargetId = fruit.id;
          a.targetX = fruit.x;
          a.targetZ = fruit.z;
          a.state = 'eat_fruit';
          a.stateTimer = 0;
          return;
        }
        if (a.hunger < 60) {
          const bush = this.callbacks.onFindBush?.(a.x, a.z, 14);
          if (bush) {
            a.foodTargetKind = 'bush';
            a.foodTargetId = bush.id;
            a.targetX = bush.x;
            a.targetZ = bush.z;
            a.state = 'browse_bush';
            a.stateTimer = 0;
            return;
          }
        }
      }

      if (a.state === 'dig') {
        a.moveSpeed = 0;
        a.trailAccum -= dt;
        if (a.trailAccum <= 0) {
          a.trailAccum = 0.22;
          this.spawnParticle(
            a.x + Math.sin(a.yaw) * 0.28,
            a.y + 0.08,
            a.z + Math.cos(a.yaw) * 0.28,
            (Math.random() - 0.5) * 1.4,
            1.2,
            (Math.random() - 0.5) * 1.4,
            '#edf5fc',
            0.14,
            0.34,
            0.42,
            0.55,
          );
        }
        if (a.stateTimer > 3.8) {
          a.state = 'wander';
          a.stateTimer = 0;
          this.pickWanderPoint(a, 10, elapsed);
        }
        return;
      }

      this.steerToward(a, a.targetX, a.targetZ, spec.walkSpeed * rainWalkMult, 4.5, dt);
      if (Math.hypot(a.targetX - a.x, a.targetZ - a.z) < 1.0 || a.stateTimer > 5.0) {
        a.state = 'dig';
        a.stateTimer = 0;
      }
      return;
    }

    // ─── 5. POLAR BEAR (solo territory, hunts prey when hungry, fights close rival predators) ───
    if (a.species === 'polar_bear') {
      const isVeryHungry = a.hunger < 30;

      // Priority 1: Fight any rival predator close by (another polar bear or wolf!)
      const rival = this.findNearestRivalPredator(a, 12.5);
      if (rival) {
        a.targetEntityId = rival.entityId;
        const distR = Math.hypot(rival.x - a.x, rival.z - a.z);
        if (a.state === 'rear_windup') {
          a.moveSpeed = 0;
          a.yaw += angleDiff(Math.atan2(rival.x - a.x, rival.z - a.z), a.yaw) * (1 - Math.exp(-5 * dt));
          if (a.stateTimer > 0.72) {
            a.state = 'attack';
            a.stateTimer = 0;
            a.attackDidHit = false;
          }
          return;
        }
        if (a.state === 'attack') {
          a.moveSpeed = 0;
          if (!a.attackDidHit && a.stateTimer > 0.16) {
            a.attackDidHit = true;
            if (distR <= spec.attackRange + 1.0) {
              this.dealPredatorDamageToAnimal(a, rival, spec.attackDamage, distToPlayer);
            }
          }
          if (a.stateTimer > 0.56) {
            a.state = 'charge';
            a.stateTimer = 0;
          }
          return;
        }
        this.steerToward(a, rival.x, rival.z, spec.fastSpeed, 4.8, dt);
        if (distR <= spec.attackRange + 0.3) {
          a.state = 'rear_windup';
          a.stateTimer = 0;
          if (distToPlayer < 36) this.callbacks.onBearRoar();
        }
        return;
      }

      const bearDetectDist = (playerCrouching ? 8.0 : 22) * detectMult;
      if (combatActive && Math.abs(playerGY - 1.7 - a.y) < 4.5 && (distToPlayer < bearDetectDist || a.provoked)) {
        if (a.state === 'rear_windup') {
          a.moveSpeed = 0;
          a.yaw += angleDiff(Math.atan2(dxP, dzP), a.yaw) * (1 - Math.exp(-5 * dt));
          if (a.stateTimer > 0.72) {
            a.state = 'attack';
            a.stateTimer = 0;
            a.attackDidHit = false;
          }
          return;
        }
        if (a.state === 'attack') {
          a.moveSpeed = 0;
          if (!a.attackDidHit && a.stateTimer > 0.16) {
            a.attackDidHit = true;
            if (distToPlayer <= spec.attackRange + 0.9 && Math.abs(playerGY - 1.7 - a.y) < 3.4) {
              const dLen = distToPlayer || 1;
              this.callbacks.onDamagePlayer(spec.attackDamage, dxP / dLen, dzP / dLen, false);
              this.callbacks.onAnimalBite();
            }
          }
          if (a.stateTimer > 0.56) {
            a.state = 'stalk';
            a.stateTimer = 0;
            a.cooldownTimer = 1.6;
          }
          return;
        }
        if (a.state === 'charge') {
          this.steerToward(a, playerGX, playerGZ, spec.fastSpeed, 4.8, dt);
          if (distToPlayer <= spec.attackRange) {
            a.state = 'rear_windup';
            a.stateTimer = 0;
            this.callbacks.onBearRoar();
          }
          return;
        }
        this.steerToward(a, playerGX, playerGZ, spec.walkSpeed * 1.15, 3.6, dt);
        if (a.stateTimer > 2.2 || distToPlayer < (playerCrouching ? 6.5 : 11.5)) {
          a.state = 'charge';
          a.stateTimer = 0;
        }
        return;
      }

      // Priority 3: Hunt prey when hungry (respects rival territories unless very hungry!)
      if (a.hunger < 76) {
        const prey = this.findNearestHuntablePrey(a, isVeryHungry ? 38 : 26, isVeryHungry);
        if (prey) {
          a.targetEntityId = prey.entityId;
          const distPrey = Math.hypot(prey.x - a.x, prey.z - a.z);
          if (a.state === 'rear_windup') {
            a.moveSpeed = 0;
            a.yaw += angleDiff(Math.atan2(prey.x - a.x, prey.z - a.z), a.yaw) * (1 - Math.exp(-5 * dt));
            if (a.stateTimer > 0.65) {
              a.state = 'attack';
              a.stateTimer = 0;
              a.attackDidHit = false;
            }
            return;
          }
          if (a.state === 'attack') {
            a.moveSpeed = 0;
            if (!a.attackDidHit && a.stateTimer > 0.14) {
              a.attackDidHit = true;
              if (distPrey <= spec.attackRange + 0.9) {
                this.dealPredatorDamageToAnimal(a, prey, spec.attackDamage, distToPlayer);
              }
            }
            if (a.stateTimer > 0.5) {
              a.state = 'charge';
              a.stateTimer = 0;
            }
            return;
          }
          this.steerToward(
            a,
            prey.x,
            prey.z,
            distPrey < 14 ? spec.fastSpeed : spec.walkSpeed * 1.25,
            4.5,
            dt,
          );
          if (distPrey <= spec.attackRange + 0.25) {
            a.state = 'rear_windup';
            a.stateTimer = 0;
            if (distToPlayer < 36) this.callbacks.onBearRoar();
          }
          return;
        }
      }

      // Keep wandering inside own territory unless very hungry
      const dTerr = Math.hypot(a.x - a.territoryX, a.z - a.territoryZ);
      if (!isVeryHungry && dTerr > a.territoryRadius * 0.95) {
        this.steerToward(a, a.territoryX, a.territoryZ, spec.walkSpeed, 2.8, dt);
        return;
      }

      if (a.state === 'sniff') {
        a.moveSpeed = 0;
        if (a.stateTimer > 3.2) {
          a.state = 'wander';
          a.stateTimer = 0;
          this.pickWanderPoint(a, Math.min(20, a.territoryRadius * 0.8), elapsed);
        }
        return;
      }

      this.steerToward(a, a.targetX, a.targetZ, spec.walkSpeed * rainWalkMult, 2.2, dt);
      if (Math.hypot(a.targetX - a.x, a.targetZ - a.z) < 2.0 || a.stateTimer > 7.5) {
        a.state = 'sniff';
        a.stateTimer = 0;
      }
      return;
    }

    // ─── 6. ICE WISP (drifts in groups, curious circles player, frost trail, slows with ice shards if attacked) ───
    if (a.species === 'ice_wisp') {
      a.trailAccum -= dt;
      if (a.trailAccum <= 0) {
        a.trailAccum = 0.22;
        this.spawnParticle(
          a.x + (Math.random() - 0.5) * 0.35,
          a.y + 1.25 + (Math.random() - 0.5) * 0.3,
          a.z + (Math.random() - 0.5) * 0.35,
          (Math.random() - 0.5) * 0.4,
          -0.25,
          (Math.random() - 0.5) * 0.4,
          '#9beeff',
          0.18,
          0.42,
          0.75,
          isNight ? 0.65 : 0.38,
        );
      }

      if (combatActive && distToPlayer < (playerCrouching ? 8.0 : 20)) {
        // Curious: gracefully circle around the player
        const orbitR = 5.6 + (a.entityId % 3) * 1.1;
        const desiredAng = a.slotAngleOffset + elapsed * 0.72;
        const ox = playerGX + Math.cos(desiredAng) * orbitR;
        const oz = playerGZ + Math.sin(desiredAng) * orbitR;
        this.steerToward(a, ox, oz, spec.walkSpeed * 1.25, 4.0, dt);

        if (a.provoked && a.cooldownTimer <= 0 && distToPlayer <= spec.attackRange) {
          a.cooldownTimer = 2.6 + (a.entityId % 3) * 0.45;
          this.fireIceShard(a, playerGX, playerGY, playerGZ);
        }
        return;
      }

      this.steerToward(a, a.targetX, a.targetZ, spec.walkSpeed * 0.7, 2.0, dt);
      if (Math.hypot(a.targetX - a.x, a.targetZ - a.z) < 1.8 || a.stateTimer > 6.5) {
        a.stateTimer = 0;
        this.pickWanderPoint(a, 14, elapsed);
      }
    }
  }

  private animateAnimal(
    a: AnimalInstance,
    _spec: typeof ANIMAL_SPECS[AnimalSpeciesId],
    dt: number,
    elapsed: number,
    isNight: boolean,
    weatherKind: 'clear' | 'rain' | 'snow_storm',
    weatherIntensity: number,
  ): void {
    const r = a.rig;
    const moving = a.moveSpeed > 0.2;
    if (moving) {
      a.walkPhase += dt * (a.moveSpeed * 1.75 + 1.8);
    }

    // Ice Wisp bob & shard orbit (glows brighter during snow storms!)
    if (a.species === 'ice_wisp') {
      r.bodyPivot.position.y = r.baseBodyY + Math.sin(elapsed * 2.5 + a.phase) * 0.22;
      if (r.orbitRing) {
        r.orbitRing.rotation.y += dt * (a.provoked ? 2.6 : 1.15);
        r.orbitRing.rotation.x = Math.sin(elapsed * 1.3 + a.phase) * 0.25;
      }
      if (r.glowSprite) {
        const stormGlow = weatherKind === 'snow_storm' ? weatherIntensity * 0.55 : 0;
        const s = (isNight ? 2.05 : 1.35) + stormGlow + Math.sin(elapsed * 3.4 + a.phase) * 0.16;
        r.glowSprite.scale.setScalar(s);
      }
      return;
    }

    // Limb swing (quadruped diagonal trot / hare hop)
    if (r.legs.length === 4) {
      if (a.species === 'arctic_hare') {
        const hop = moving ? Math.sin(a.walkPhase) : 0;
        r.bodyPivot.position.y = r.baseBodyY + Math.max(0, hop) * 0.22;
        r.bodyPivot.rotation.x = moving ? -hop * 0.24 : 0;
        r.legs[0].rotation.x = a.state === 'dig' ? Math.sin(elapsed * 24) * 0.65 : moving ? hop * 0.75 : 0;
        r.legs[1].rotation.x = a.state === 'dig' ? Math.sin(elapsed * 24 + Math.PI) * 0.65 : moving ? hop * 0.75 : 0;
        r.legs[2].rotation.x = moving ? -hop * 0.9 : 0;
        r.legs[3].rotation.x = moving ? -hop * 0.9 : 0;
      } else {
        const amp = moving ? Math.min(0.62, 0.2 + a.moveSpeed * 0.048) : 0;
        const s0 = Math.sin(a.walkPhase) * amp;
        r.legs[0].rotation.x = s0;
        r.legs[1].rotation.x = -s0;
        r.legs[2].rotation.x = -s0 * 0.92;
        r.legs[3].rotation.x = s0 * 0.92;
      }
    }

    // Species posture overrides
    if (a.species === 'deer') {
      const sleeping = a.state === 'sleep';
      const targetBodyY = sleeping ? r.baseBodyY * 0.42 : r.baseBodyY;
      r.bodyPivot.position.y = THREE.MathUtils.damp(r.bodyPivot.position.y, targetBodyY, 5, dt);
      if (r.neckPivot) {
        let targetNeckX = 0.0;
        if (sleeping) targetNeckX = 0.85;
        else if (a.state === 'eat_fruit' || a.state === 'browse_bush') {
          targetNeckX = a.moveSpeed > 0.2 ? 0.35 : 1.05 + Math.sin(elapsed * 8.5 + a.phase) * 0.14;
        } else if (a.state === 'graze') {
          // Periodically lifts head up while grazing to watch for predators!
          targetNeckX = Math.sin(elapsed * 0.75 + a.phase) > 0.35 ? -0.1 : 1.05;
        }
        r.neckPivot.rotation.x = THREE.MathUtils.damp(r.neckPivot.rotation.x, targetNeckX, 5, dt);
      }
      if (r.tailPivot) {
        // Tail snaps straight up when fleeing!
        const tailX = a.state === 'flee' ? -2.35 : 0;
        r.tailPivot.rotation.x = THREE.MathUtils.damp(r.tailPivot.rotation.x, tailX, 12, dt);
      }
    } else if (a.species === 'wolf') {
      const stalkCrouch = a.state === 'stalk' ? -0.16 : 0;
      r.bodyPivot.position.y = THREE.MathUtils.damp(r.bodyPivot.position.y, r.baseBodyY + stalkCrouch, 8, dt);
      if (r.neckPivot) {
        const neckX = a.state === 'howl' ? -0.95 : a.state === 'stalk' ? 0.35 : 0;
        r.neckPivot.rotation.x = THREE.MathUtils.damp(r.neckPivot.rotation.x, neckX, 5, dt);
      }
      if (r.tailPivot) {
        r.tailPivot.rotation.x = a.state === 'flee' ? 0.45 : Math.sin(elapsed * 4 + a.phase) * 0.1;
      }
    } else if (a.species === 'moss_stag') {
      if (r.neckPivot) {
        const nx = a.state === 'charge_windup' || a.state === 'charge' ? 0.65 : a.state === 'root_cast' ? -0.35 : Math.sin(elapsed * 0.9 + a.phase) * 0.08;
        r.neckPivot.rotation.x = THREE.MathUtils.damp(r.neckPivot.rotation.x, nx, 6, dt);
      }
    } else if (a.species === 'arctic_hare') {
      if (r.headPivot) {
        r.headPivot.rotation.x =
          a.state === 'eat_fruit' || a.state === 'browse_bush'
            ? a.moveSpeed > 0.2
              ? 0.15
              : 0.58 + Math.sin(elapsed * 12 + a.phase) * 0.12
            : a.state === 'dig'
              ? 0.65
              : a.state === 'freeze'
                ? -0.12
                : 0;
      }
    } else if (a.species === 'polar_bear') {
      let targetPitch = 0;
      let targetBodyY = r.baseBodyY;
      if (a.state === 'rear_windup') {
        targetPitch = -0.95; // Rears majestically up on hind legs!
        targetBodyY = r.baseBodyY + 0.56;
      } else if (a.state === 'attack') {
        targetPitch = 0.25; // Slams forward swiping!
        targetBodyY = r.baseBodyY - 0.1;
      }
      r.bodyPivot.rotation.x = THREE.MathUtils.damp(r.bodyPivot.rotation.x, targetPitch, 8, dt);
      r.bodyPivot.position.y = THREE.MathUtils.damp(r.bodyPivot.position.y, targetBodyY, 8, dt);
      if (r.neckPivot) {
        const nx = a.state === 'sniff' ? -0.45 + Math.sin(elapsed * 4.5) * 0.12 : 0;
        r.neckPivot.rotation.x = THREE.MathUtils.damp(r.neckPivot.rotation.x, nx, 6, dt);
      }
    }
  }

  private updateProjectiles(
    dt: number,
    playerGX: number,
    playerGY: number,
    playerGZ: number,
    originX: number,
    originZ: number,
    combatActive: boolean,
  ): void {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.age += dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.group.position.set(p.x - originX, p.y, p.z - originZ);
      p.group.rotation.z += dt * 7;

      const gY = sampleTerrainFull(p.x, p.z, this.seedHash).height;
      const distP = Math.hypot(p.x - playerGX, p.y - (playerGY - 0.3), p.z - playerGZ);
      let remove = p.age > 3.6 || p.y <= gY + 0.08;

      if (combatActive && distP < 1.05) {
        const len = Math.hypot(p.vx, p.vz) || 1;
        // Deals 8 damage AND slows player (can be blocked/parried with Q Shield!)
        this.callbacks.onDamagePlayer(8, p.vx / len, p.vz / len, false, 3.0, 0.55);
        this.spawnBurst(p.x, p.y, p.z, 7, '#8ceeff', 3.2, 0.25);
        remove = true;
      }

      if (remove) {
        this.scene.remove(p.group);
        p.mat.dispose();
        p.spMat.dispose();
        this.projectiles.splice(i, 1);
      }
    }
  }

  private updateSprouts(dt: number, originX: number, originZ: number): void {
    for (let i = this.sprouts.length - 1; i >= 0; i--) {
      const s = this.sprouts[i];
      s.age += dt;
      s.group.position.set(s.x - originX, s.y, s.z - originZ);
      if (s.age < 0.7) {
        s.group.scale.setScalar(s.targetScale * (s.age / 0.7));
      } else if (s.age > s.maxAge - 2.0) {
        s.group.scale.setScalar(s.targetScale * Math.max(0.01, (s.maxAge - s.age) / 2.0));
      }
      if (s.age >= s.maxAge) {
        this.scene.remove(s.group);
        this.sprouts.splice(i, 1);
      }
    }
  }

  private updateRoots(
    dt: number,
    playerGX: number,
    _playerGY: number,
    playerGZ: number,
    originX: number,
    originZ: number,
    combatActive: boolean,
  ): void {
    for (let i = this.roots.length - 1; i >= 0; i--) {
      const rt = this.roots[i];
      rt.age += dt;
      rt.mesh.position.set(rt.x - originX, rt.baseY, rt.z - originZ);
      if (rt.age < 0.35) {
        const k = rt.age / 0.35;
        rt.mesh.scale.y = Math.max(0.05, rt.maxHeight * (1 - (1 - k) * (1 - k)));
      } else if (rt.age > rt.maxAge - 0.55) {
        rt.mesh.scale.y = Math.max(0.05, rt.maxHeight * ((rt.maxAge - rt.age) / 0.55));
      }

      if (combatActive && !rt.didHit && rt.age > 0.16 && rt.age < 0.85) {
        const d = Math.hypot(playerGX - rt.x, playerGZ - rt.z);
        const dy = Math.abs(_playerGY - 1.7 - rt.baseY);
        if (d < 1.15 && dy < 2.8) {
          rt.didHit = true;
          this.callbacks.onDamagePlayer(12, 0, 0, false, 1.4, 0.45);
        }
      }

      if (rt.age >= rt.maxAge) {
        this.scene.remove(rt.mesh);
        this.roots.splice(i, 1);
      }
    }
  }

  private updateParticles(dt: number, originX: number, originZ: number): void {
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      p.age += dt;
      if (p.age >= p.maxAge) {
        p.active = false;
        p.sprite.visible = false;
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      const t = p.age / p.maxAge;
      p.sprite.position.set(p.x - originX, p.y, p.z - originZ);
      p.sprite.scale.setScalar(p.startScale + (p.endScale - p.startScale) * t);
      p.sprite.material.opacity = (1 - t) * 0.72;
    }
  }

  public tryHuntPreyNear(x: number, z: number, radius: number): boolean {
    const rSq = radius * radius;
    let best: AnimalInstance | null = null;
    let bestDSq = rSq;
    for (const a of this.animals.values()) {
      if (a.state === 'dead') continue;
      if (a.species !== 'deer' && a.species !== 'arctic_hare') continue;
      const dx = a.x - x;
      const dz = a.z - z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDSq) {
        bestDSq = dSq;
        best = a;
      }
    }
    if (!best) return false;
    best.damageable.health = 0;
    this.killAnimal(best);
    return true;
  }

  public dispose(): void {
    this.clearAll();
    this.shardGeo.dispose();
    this.sproutBladeGeo.dispose();
    this.flowerHeadGeo.dispose();
    this.sproutGrassMat.dispose();
    for (const m of this.flowerMats) m.dispose();
    this.rootGeo.dispose();
    this.rootMat.dispose();
    for (const p of this.particles) {
      this.scene.remove(p.sprite);
      p.sprite.material.dispose();
    }
    this.assets.dispose();
    this.textures.dispose();
  }
}
