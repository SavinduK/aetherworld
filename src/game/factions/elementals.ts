import * as THREE from 'three';
import { sampleBiomes } from '../biomes';
import { LootDropEntry } from '../animals/lootDrops';
import { OrbPlayerOutcome } from '../enemies/soulGuardian';
import { Damageable, DamageEvent } from '../interaction/damageable';
import { RegisteredWorldTarget } from '../interaction/interactionSystem';
import { mix32 } from '../noise';
import { sampleSlope, sampleTerrainFull } from '../terrainMath';
import { SEA_LEVEL } from '../types';
import { FactionTargetInfo } from './goblinRaiders';

export type ElementalKind = 'ice' | 'fire' | 'rock';

export interface ElementalCallbacks {
  onRegisterTarget: (target: RegisteredWorldTarget) => void;
  onUnregisterTarget: (id: number) => void;
  onDamagePlayer: (
    amount: number,
    dirX: number,
    dirZ: number,
    unblockable: boolean,
    slowDuration?: number,
    slowMult?: number,
  ) => OrbPlayerOutcome;
  onKnockbackPlayer: (dirX: number, dirZ: number, strength: number, lift?: number) => void;
  onIgniteBush: (gx: number, gz: number, radius: number) => void;
  onElementalHit: (strength: number) => void;
  onElementalSlam: () => void;
  onElementalDefeated: (kind: ElementalKind, x: number, y: number, z: number, drops: LootDropEntry[], xpReward: number) => void;
  onFindGoblinTarget: (x: number, z: number, radius: number) => FactionTargetInfo | null;
  onDamageGoblin: (goblinId: number, amount: number, hitX: number, hitY: number, hitZ: number, dirX: number, dirZ: number) => void;
  onDamageGoblinsInRadius: (gx: number, gz: number, radius: number, amount: number) => void;
}

type ElementalState = 'wander' | 'chase' | 'windup' | 'recover' | 'dead';

interface ElementalRig {
  root: THREE.Group;
  body: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  coreMesh: THREE.Mesh;
  coreMat: THREE.MeshStandardMaterial;
  bodyMat: THREE.MeshStandardMaterial;
  hpBarGroup: THREE.Group;
  hpFill: THREE.Mesh;
  orbitShards?: THREE.Group;
}

interface ElementalInstance {
  entityId: number;
  kind: ElementalKind;
  cellKey: string;
  rig: ElementalRig;
  damageable: Damageable;
  target: RegisteredWorldTarget;

  x: number;
  y: number;
  z: number;
  yaw: number;
  targetX: number;
  targetZ: number;
  state: ElementalState;
  stateTimer: number;
  windupDuration: number;
  pendingAttack: 'ranged' | 'slam';
  attackCooldown: number;
  provoked: boolean;
  hitFlashTimer: number;
  walkPhase: number;
  deathTimer: number;
  targetGoblinId: number;
  mistAccum: number;
}

interface ElementalProjectile {
  kind: ElementalKind;
  mesh: THREE.Mesh;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  damage: number;
  targetKind: 'player' | 'goblin';
  targetGoblinId: number;
}

interface SlamRing {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  x: number;
  y: number;
  z: number;
  age: number;
  maxAge: number;
}

interface MistParticle {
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
}

const CELL_SIZE = 86;
const LOAD_RADIUS = 148;
const DESPAWN_RADIUS = 188;
const MAX_ACTIVE_DESKTOP = 6;
const MAX_ACTIVE_MOBILE = 4;
const MAX_PARTICLES = 40;

function makeRng(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class ElementalSystem {
  private readonly scene: THREE.Scene;
  private readonly callbacks: ElementalCallbacks;
  private readonly maxActive: number;
  private seedHash: number;
  private safeZoneX = 0;
  private safeZoneZ = 0;

  private readonly elementals = new Map<number, ElementalInstance>();
  private readonly spawnedCells = new Set<string>();
  private readonly projectiles: ElementalProjectile[] = [];
  private readonly slamRings: SlamRing[] = [];
  private readonly particles: MistParticle[] = [];
  private readonly sharedGeos: THREE.BufferGeometry[] = [];
  private readonly sharedMats: THREE.Material[] = [];

  private nextEntityId = 110000;
  private lastOriginX = 0;
  private lastOriginZ = 0;
  private scanTimer = 0;

  // Shared geometries
  private readonly torsoGeo: THREE.BufferGeometry;
  private readonly shoulderGeo: THREE.BufferGeometry;
  private readonly armUpperGeo: THREE.BufferGeometry;
  private readonly fistGeo: THREE.BufferGeometry;
  private readonly legGeo: THREE.BufferGeometry;
  private readonly headGeo: THREE.BufferGeometry;
  private readonly coreGeo: THREE.BufferGeometry;
  private readonly shardGeo: THREE.BufferGeometry;
  private readonly crackGeo: THREE.BufferGeometry;
  private readonly mossGeo: THREE.BufferGeometry;
  private readonly iceSpikeGeo: THREE.BufferGeometry;
  private readonly fireballGeo: THREE.BufferGeometry;
  private readonly rockProjGeo: THREE.BufferGeometry;
  private readonly slamRingGeo: THREE.RingGeometry;
  private readonly hpBgGeo: THREE.BufferGeometry;
  private readonly hpFillGeo: THREE.BufferGeometry;

  private readonly iceProjMat: THREE.MeshStandardMaterial;
  private readonly fireProjMat: THREE.MeshStandardMaterial;
  private readonly rockProjMat: THREE.MeshStandardMaterial;
  private readonly crackMat: THREE.MeshBasicMaterial;
  private readonly mossMat: THREE.MeshStandardMaterial;
  private readonly hpBgMat: THREE.MeshBasicMaterial;
  private readonly hpFillMat: THREE.MeshBasicMaterial;

  constructor(
    scene: THREE.Scene,
    seedHash: number,
    isMobile: boolean,
    callbacks: ElementalCallbacks,
  ) {
    this.scene = scene;
    this.seedHash = seedHash;
    this.maxActive = isMobile ? MAX_ACTIVE_MOBILE : MAX_ACTIVE_DESKTOP;
    this.callbacks = callbacks;

    // Towering 3.0 m golem-like proportions
    this.torsoGeo = new THREE.DodecahedronGeometry(0.92, 0);
    this.torsoGeo.scale(1.18, 1.15, 0.78);
    this.shoulderGeo = new THREE.DodecahedronGeometry(0.55, 0);
    this.armUpperGeo = new THREE.BoxGeometry(0.46, 0.95, 0.46);
    this.fistGeo = new THREE.DodecahedronGeometry(0.44, 0);
    this.legGeo = new THREE.BoxGeometry(0.52, 1.05, 0.56);
    this.headGeo = new THREE.OctahedronGeometry(0.42, 0);
    this.coreGeo = new THREE.OctahedronGeometry(0.32, 0);
    this.shardGeo = new THREE.ConeGeometry(0.16, 0.62, 5);
    this.crackGeo = new THREE.BoxGeometry(0.12, 0.78, 0.85);
    this.mossGeo = new THREE.SphereGeometry(0.28, 6, 5);
    this.mossGeo.scale(1.4, 0.5, 1.2);

    this.iceSpikeGeo = new THREE.ConeGeometry(0.18, 1.15, 5);
    this.iceSpikeGeo.rotateX(Math.PI * 0.5);
    this.fireballGeo = new THREE.SphereGeometry(0.38, 8, 7);
    this.rockProjGeo = new THREE.DodecahedronGeometry(0.44, 0);
    this.slamRingGeo = new THREE.RingGeometry(0.8, 1.4, 24);
    this.slamRingGeo.rotateX(-Math.PI * 0.5);

    this.hpBgGeo = new THREE.PlaneGeometry(1.75, 0.16);
    this.hpFillGeo = new THREE.PlaneGeometry(1.66, 0.10);

    this.iceProjMat = new THREE.MeshStandardMaterial({
      color: '#7ee6ff',
      emissive: '#3bb8f5',
      emissiveIntensity: 0.75,
      transparent: true,
      opacity: 0.86,
      roughness: 0.15,
    });
    this.fireProjMat = new THREE.MeshStandardMaterial({
      color: '#ff962b',
      emissive: '#ff4912',
      emissiveIntensity: 1.15,
      roughness: 0.35,
    });
    this.rockProjMat = new THREE.MeshStandardMaterial({
      color: '#6b6e68',
      roughness: 0.94,
    });
    this.crackMat = new THREE.MeshBasicMaterial({ color: '#ff6e21' });
    this.mossMat = new THREE.MeshStandardMaterial({ color: '#4d733d', roughness: 0.94 });
    this.hpBgMat = new THREE.MeshBasicMaterial({ color: '#14151a', side: THREE.DoubleSide });
    this.hpFillMat = new THREE.MeshBasicMaterial({ color: '#f0b84b', side: THREE.DoubleSide });

    this.sharedGeos.push(
      this.torsoGeo, this.shoulderGeo, this.armUpperGeo, this.fistGeo, this.legGeo, this.headGeo,
      this.coreGeo, this.shardGeo, this.crackGeo, this.mossGeo,
      this.iceSpikeGeo, this.fireballGeo, this.rockProjGeo, this.slamRingGeo,
      this.hpBgGeo, this.hpFillGeo,
    );
    this.sharedMats.push(
      this.iceProjMat, this.fireProjMat, this.rockProjMat, this.crackMat, this.mossMat,
      this.hpBgMat, this.hpFillMat,
    );

    // Pre-allocated mist/ember sprites
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const mat = new THREE.SpriteMaterial({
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
        sprite: sp, active: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, age: 0, maxAge: 1,
      });
    }
  }

  public setSafeZone(x: number, z: number): void {
    this.safeZoneX = x;
    this.safeZoneZ = z;
  }

  public resetSeed(seedHash: number): void {
    this.seedHash = seedHash;
    this.clearAll();
    this.spawnedCells.clear();
    this.nextEntityId = 110000;
    this.scanTimer = 0;
  }

  private clearAll(): void {
    for (const el of this.elementals.values()) {
      if (el.state !== 'dead') this.callbacks.onUnregisterTarget(el.entityId);
      el.rig.coreMat.dispose();
      el.rig.bodyMat.dispose();
      this.scene.remove(el.rig.root);
    }
    this.elementals.clear();
    for (const p of this.projectiles) this.scene.remove(p.mesh);
    this.projectiles.length = 0;
    for (const r of this.slamRings) {
      this.scene.remove(r.mesh);
      r.mat.dispose();
    }
    this.slamRings.length = 0;
    for (const pt of this.particles) {
      pt.active = false;
      pt.sprite.visible = false;
    }
  }

  private spawnParticle(gx: number, gy: number, gz: number, colorHex: string, scale: number, vy = 0.9): void {
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (p.active) continue;
      p.active = true;
      p.age = 0;
      p.maxAge = 0.95;
      p.x = gx;
      p.y = gy;
      p.z = gz;
      p.vx = (Math.random() - 0.5) * 0.7;
      p.vy = vy + Math.random() * 0.5;
      p.vz = (Math.random() - 0.5) * 0.7;
      p.sprite.material.color.set(colorHex);
      p.sprite.material.opacity = 0.55;
      p.sprite.scale.setScalar(scale);
      p.sprite.position.set(gx - this.lastOriginX, gy, gz - this.lastOriginZ);
      p.sprite.visible = true;
      return;
    }
  }

  private spawnSlamRing(gx: number, gy: number, gz: number): void {
    const mat = new THREE.MeshBasicMaterial({
      color: '#e8b658',
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(this.slamRingGeo, mat);
    mesh.position.set(gx - this.lastOriginX, gy + 0.14, gz - this.lastOriginZ);
    this.scene.add(mesh);
    this.slamRings.push({ mesh, mat, x: gx, y: gy, z: gz, age: 0, maxAge: 0.65 });
  }

  private buildRig(kind: ElementalKind): ElementalRig {
    const root = new THREE.Group();
    const body = new THREE.Group();
    body.position.y = 1.9;
    root.add(body);

    const bodyMat =
      kind === 'ice'
        ? new THREE.MeshStandardMaterial({
            color: '#69d4ff',
            roughness: 0.14,
            metalness: 0.15,
            transparent: true,
            opacity: 0.78,
          })
        : kind === 'fire'
          ? new THREE.MeshStandardMaterial({
              color: '#241f20',
              roughness: 0.85,
              metalness: 0.1,
            })
          : new THREE.MeshStandardMaterial({
              color: '#6b6e68',
              roughness: 0.94,
            });

    const coreColor = kind === 'ice' ? '#c8f6ff' : kind === 'fire' ? '#ff6a1a' : '#f2b844';
    const coreMat = new THREE.MeshStandardMaterial({
      color: coreColor,
      emissive: coreColor,
      emissiveIntensity: 1.25,
      roughness: 0.18,
    });

    // Broad golem torso
    const torso = new THREE.Mesh(this.torsoGeo, bodyMat);
    body.add(torso);

    // Glowing core embedded in chest
    const coreMesh = new THREE.Mesh(this.coreGeo, coreMat);
    coreMesh.position.set(0, 0.08, 0.68);
    body.add(coreMesh);

    // Distinct surface details per element
    let orbitShards: THREE.Group | undefined;
    if (kind === 'ice') {
      orbitShards = new THREE.Group();
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2;
        const sh = new THREE.Mesh(this.shardGeo, bodyMat);
        sh.position.set(Math.cos(a) * 1.48, 0.25 + (i % 2) * 0.35, Math.sin(a) * 1.48);
        sh.rotation.set(0.25, a, 0.45);
        orbitShards.add(sh);
      }
      body.add(orbitShards);
    } else if (kind === 'fire') {
      // Molten glowing cracks on charred plates
      const c1 = new THREE.Mesh(this.crackGeo, this.crackMat);
      c1.position.set(-0.36, 0.05, 0.34);
      c1.rotation.z = 0.28;
      body.add(c1);
      const c2 = new THREE.Mesh(this.crackGeo, this.crackMat);
      c2.position.set(0.36, -0.05, 0.34);
      c2.rotation.z = -0.32;
      body.add(c2);
    } else {
      // Mossy tufts on boulder shoulders/back
      const m1 = new THREE.Mesh(this.mossGeo, this.mossMat);
      m1.position.set(-0.65, 0.92, -0.05);
      body.add(m1);
      const m2 = new THREE.Mesh(this.mossGeo, this.mossMat);
      m2.position.set(0.55, 0.85, 0.12);
      body.add(m2);
    }

    // Small faceted head
    const head = new THREE.Mesh(this.headGeo, bodyMat);
    head.position.set(0, 1.24, 0.10);
    body.add(head);

    // Broad shoulders & heavy swinging arms
    const leftArm = new THREE.Group();
    leftArm.position.set(-1.32, 0.65, 0);
    leftArm.add(new THREE.Mesh(this.shoulderGeo, bodyMat));
    const la = new THREE.Mesh(this.armUpperGeo, bodyMat);
    la.position.y = -0.62;
    leftArm.add(la);
    const lf = new THREE.Mesh(this.fistGeo, bodyMat);
    lf.position.y = -1.25;
    leftArm.add(lf);
    body.add(leftArm);

    const rightArm = new THREE.Group();
    rightArm.position.set(1.32, 0.65, 0);
    rightArm.add(new THREE.Mesh(this.shoulderGeo, bodyMat));
    const ra = new THREE.Mesh(this.armUpperGeo, bodyMat);
    ra.position.y = -0.62;
    rightArm.add(ra);
    const rf = new THREE.Mesh(this.fistGeo, bodyMat);
    rf.position.y = -1.25;
    rightArm.add(rf);
    body.add(rightArm);

    // Sturdy legs
    const leftLeg = new THREE.Group();
    leftLeg.position.set(-0.48, -0.92, 0);
    const ll = new THREE.Mesh(this.legGeo, bodyMat);
    ll.position.y = -0.45;
    leftLeg.add(ll);
    body.add(leftLeg);

    const rightLeg = new THREE.Group();
    rightLeg.position.set(0.48, -0.92, 0);
    const rl = new THREE.Mesh(this.legGeo, bodyMat);
    rl.position.y = -0.45;
    rightLeg.add(rl);
    body.add(rightLeg);

    // Billboard HP bar
    const hpBarGroup = new THREE.Group();
    hpBarGroup.position.set(0, 3.85, 0);
    hpBarGroup.visible = false;
    const bg = new THREE.Mesh(this.hpBgGeo, this.hpBgMat);
    const hpFill = new THREE.Mesh(this.hpFillGeo, this.hpFillMat);
    hpFill.position.z = 0.008;
    hpBarGroup.add(bg, hpFill);
    root.add(hpBarGroup);

    return {
      root,
      body,
      leftArm,
      rightArm,
      leftLeg,
      rightLeg,
      coreMesh,
      coreMat,
      bodyMat,
      hpBarGroup,
      hpFill,
      orbitShards,
    };
  }

  private pickElementalKind(x: number, z: number, rng: () => number): ElementalKind {
    const h = sampleTerrainFull(x, z, this.seedHash).height;
    const bw = sampleBiomes(x, z, h, sampleSlope(x, z, this.seedHash, 4), this.seedHash);
    if (bw.snow >= 0.42) return 'ice';
    if (bw.desert >= 0.42) return 'fire';
    if (bw.mountain >= 0.45) {
      return rng() < 0.5 ? 'rock' : 'fire';
    }
    const r = rng();
    if (r < 0.50) return 'rock';
    if (r < 0.78) return 'fire';
    return 'ice';
  }

  private spawnInCell(cx: number, cz: number): void {
    const key = `${cx},${cz}`;
    if (this.spawnedCells.has(key)) return;
    this.spawnedCells.add(key);

    if (this.elementals.size >= this.maxActive) return;
    const rng = makeRng(mix32(this.seedHash ^ Math.imul(cx, 524287) ^ Math.imul(cz, 2718281)));
    if (rng() > 0.60) return;

    const gx = cx * CELL_SIZE + (0.2 + rng() * 0.6) * CELL_SIZE;
    const gz = cz * CELL_SIZE + (0.2 + rng() * 0.6) * CELL_SIZE;

    const rdx = gx - this.safeZoneX;
    const rdz = gz - this.safeZoneZ;
    if (rdx * rdx + rdz * rdz < 40 * 40) return;

    const sample = sampleTerrainFull(gx, gz, this.seedHash);
    if (sample.inLake || sample.height < SEA_LEVEL + 1.2) return;
    if (sampleSlope(gx, gz, this.seedHash, 4) > 0.34) return;

    const kind = this.pickElementalKind(gx, gz, rng);
    const maxHp = kind === 'rock' ? 420 : kind === 'fire' ? 380 : 340;
    const entityId = this.nextEntityId++;
    const rig = this.buildRig(kind);

    rig.root.position.set(gx - this.lastOriginX, sample.height, gz - this.lastOriginZ);
    this.scene.add(rig.root);

    let inst!: ElementalInstance;
    const damageable: Damageable = {
      id: entityId,
      kind: 'enemy',
      maxHealth: maxHp,
      health: maxHp,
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
        this.callbacks.onElementalHit(Math.min(1, 0.5 + event.amount / 60));

        if (damageable.health <= 0) {
          this.killElemental(inst);
        } else if (inst.state === 'wander') {
          inst.state = 'chase';
        }
        return dealt;
      },
    };

    const target: RegisteredWorldTarget = {
      damageable,
      getPosition: (out: THREE.Vector3) => out.set(inst.x, inst.y, inst.z),
      radius: 1.28,
      height: 3.15,
    };

    inst = {
      entityId,
      kind,
      cellKey: key,
      rig,
      damageable,
      target,
      x: gx,
      y: sample.height,
      z: gz,
      yaw: rng() * Math.PI * 2,
      targetX: gx,
      targetZ: gz,
      state: 'wander',
      stateTimer: 2 + rng() * 3,
      windupDuration: 0.95,
      pendingAttack: 'ranged',
      attackCooldown: 1.5,
      provoked: false,
      hitFlashTimer: 0,
      walkPhase: rng() * Math.PI * 2,
      deathTimer: 0,
      targetGoblinId: -1,
      mistAccum: 0.2,
    };

    this.callbacks.onRegisterTarget(target);
    this.elementals.set(entityId, inst);
  }

  private killElemental(el: ElementalInstance): void {
    el.state = 'dead';
    el.deathTimer = 0;
    el.rig.hpBarGroup.visible = false;
    this.callbacks.onUnregisterTarget(el.entityId);

    const coreId = el.kind === 'ice' ? 'ice_core' : el.kind === 'fire' ? 'fire_core' : 'rock_core';
    const runeId = el.kind === 'ice' ? 'rune_frost' : el.kind === 'fire' ? 'rune_flame' : 'rune_earth';
    const drops: LootDropEntry[] = [
      { itemId: coreId, count: 1 },
      { itemId: runeId, count: Math.random() < 0.45 ? 2 : 1 },
    ];
    if (Math.random() < 0.35) {
      drops.push({ itemId: 'magic_crystal', count: 1 });
    }
    this.callbacks.onElementalDefeated(
      el.kind,
      el.x,
      el.y + 1.4,
      el.z,
      drops,
      45,
    );
  }

  private launchProjectile(
    el: ElementalInstance,
    toX: number,
    toY: number,
    toZ: number,
    targetKind: 'player' | 'goblin',
    targetGoblinId = -1,
  ): void {
    const geo = el.kind === 'ice' ? this.iceSpikeGeo : el.kind === 'fire' ? this.fireballGeo : this.rockProjGeo;
    const mat = el.kind === 'ice' ? this.iceProjMat : el.kind === 'fire' ? this.fireProjMat : this.rockProjMat;
    const mesh = new THREE.Mesh(geo, mat);

    const fromX = el.x;
    const fromY = el.y + 2.3;
    const fromZ = el.z;
    const dx = toX - fromX;
    const dy = toY - fromY;
    const dz = toZ - fromZ;
    const dist = Math.hypot(dx, dy, dz) || 1;
    const speed = el.kind === 'ice' ? 16.5 : el.kind === 'fire' ? 14.5 : 13.5;

    mesh.position.set(fromX - this.lastOriginX, fromY, fromZ - this.lastOriginZ);
    mesh.lookAt(toX - this.lastOriginX, toY, toZ - this.lastOriginZ);
    this.scene.add(mesh);

    this.projectiles.push({
      kind: el.kind,
      mesh,
      x: fromX,
      y: fromY,
      z: fromZ,
      vx: (dx / dist) * speed,
      vy: (dy / dist) * speed + (el.kind === 'rock' ? Math.min(3.5, dist * 0.16) : 0.4),
      vz: (dz / dist) * speed,
      age: 0,
      damage: el.kind === 'ice' ? 18 : el.kind === 'fire' ? 22 : 24,
      targetKind,
      targetGoblinId,
    });
  }

  public findNearestElemental(x: number, z: number, radius: number): FactionTargetInfo | null {
    let best: ElementalInstance | null = null;
    let bestDistSq = radius * radius;
    for (const el of this.elementals.values()) {
      if (el.state === 'dead') continue;
      const dx = el.x - x;
      const dz = el.z - z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        best = el;
      }
    }
    return best ? { id: best.entityId, x: best.x, y: best.y, z: best.z, hp: best.damageable.health } : null;
  }

  public damageElementalById(
    entityId: number,
    amount: number,
    hitX: number,
    hitY: number,
    hitZ: number,
    dirX: number,
    dirZ: number,
  ): void {
    const el = this.elementals.get(entityId);
    if (!el || el.state === 'dead') return;
    const dLen = Math.hypot(dirX, dirZ) || 1;
    el.damageable.takeDamage({
      amount,
      kind: 'energy_orb',
      hitX,
      hitY,
      hitZ,
      dirX: dirX / dLen,
      dirY: 0,
      dirZ: dirZ / dLen,
    });
  }

  public update(
    dt: number,
    elapsed: number,
    camera: THREE.PerspectiveCamera,
    playerX: number,
    playerY: number,
    playerZ: number,
    originX: number,
    originZ: number,
    combatActive: boolean,
    playerCrouching = false,
  ): void {
    this.lastOriginX = originX;
    this.lastOriginZ = originZ;

    this.scanTimer += dt;
    if (this.scanTimer >= 1.8) {
      this.scanTimer = 0;
      const pcx = Math.floor(playerX / CELL_SIZE);
      const pcz = Math.floor(playerZ / CELL_SIZE);
      for (let dz = -2; dz <= 2; dz++) {
        for (let dx = -2; dx <= 2; dx++) {
          const cx = pcx + dx;
          const cz = pcz + dz;
          const dist = Math.hypot((cx + 0.5) * CELL_SIZE - playerX, (cz + 0.5) * CELL_SIZE - playerZ);
          if (dist <= LOAD_RADIUS) this.spawnInCell(cx, cz);
        }
      }
    }

    const despawnSq = DESPAWN_RADIUS * DESPAWN_RADIUS;
    for (const [id, el] of this.elementals) {
      const dxp = el.x - playerX;
      const dzp = el.z - playerZ;
      if (dxp * dxp + dzp * dzp > despawnSq) {
        if (el.state !== 'dead') this.callbacks.onUnregisterTarget(id);
        el.rig.coreMat.dispose();
        el.rig.bodyMat.dispose();
        this.scene.remove(el.rig.root);
        this.spawnedCells.delete(el.cellKey);
        this.elementals.delete(id);
        continue;
      }

      if (el.state === 'dead') {
        el.deathTimer += dt;
        if (el.deathTimer < 1.35) {
          el.rig.root.position.set(el.x - originX, el.y - el.deathTimer * 1.6, el.z - originZ);
          el.rig.root.scale.setScalar(Math.max(0.05, 1 - el.deathTimer * 0.72));
        } else {
          el.rig.root.visible = false;
        }
        continue;
      }

      el.attackCooldown = Math.max(0, el.attackCooldown - dt);
      el.hitFlashTimer = Math.max(0, el.hitFlashTimer - dt);
      el.stateTimer -= dt;

      // Ambient elemental mist / ember particles
      el.mistAccum -= dt;
      if (el.mistAccum <= 0 && el.kind !== 'rock') {
        el.mistAccum = el.kind === 'ice' ? 0.38 : 0.32;
        const px = el.x + (Math.random() - 0.5) * 1.6;
        const py = el.y + 0.6 + Math.random() * 2.2;
        const pz = el.z + (Math.random() - 0.5) * 1.6;
        this.spawnParticle(px, py, pz, el.kind === 'ice' ? '#c9f5ff' : '#ff8a2e', el.kind === 'ice' ? 0.75 : 0.45);
      }

      if (el.rig.orbitShards) {
        el.rig.orbitShards.rotation.y += dt * 0.9;
      }

      // Flash on hit + pulsing core intensity during attack windup
      const windupGlow = el.state === 'windup' ? 2.6 + Math.sin(elapsed * 26) * 0.9 : 1.1 + Math.sin(elapsed * 3) * 0.2;
      el.rig.coreMat.emissiveIntensity = el.hitFlashTimer > 0 ? 3.5 : windupGlow;

      if (el.damageable.health < el.damageable.maxHealth) {
        el.rig.hpBarGroup.visible = true;
        el.rig.hpBarGroup.lookAt(camera.position);
        const pct = Math.max(0.01, el.damageable.health / el.damageable.maxHealth);
        el.rig.hpFill.scale.x = pct;
        el.rig.hpFill.position.x = -(1 - pct) * 0.83;
      }

      // Target selection: fight back against nearby goblins, or player if provoked/approached (< 11 m)
      const gob = this.callbacks.onFindGoblinTarget(el.x, el.z, 22);
      const distPlayer = Math.hypot(dxp, dzp);
      let targetX: number | null = null;
      let targetY = 0;
      let targetZ: number | null = null;
      let targetKind: 'player' | 'goblin' | null = null;
      let targetGobId = -1;

      if (gob && (el.provoked || Math.hypot(gob.x - el.x, gob.z - el.z) < 20)) {
        targetX = gob.x;
        targetY = gob.y + 0.75;
        targetZ = gob.z;
        targetKind = 'goblin';
        targetGobId = gob.id;
      } else if (combatActive && (el.provoked || distPlayer < (playerCrouching ? 4.8 : 11.5))) {
        targetX = playerX;
        targetY = playerY - 0.35;
        targetZ = playerZ;
        targetKind = 'player';
      }

      if (el.state === 'windup') {
        // Clear telegraph: raise heavy arms high before firing/slamming!
        const p = 1 - Math.max(0, el.stateTimer) / el.windupDuration;
        el.rig.leftArm.rotation.x = -Math.PI * (0.65 + p * 0.45);
        el.rig.rightArm.rotation.x = -Math.PI * (0.65 + p * 0.45);

        if (targetX !== null && targetZ !== null) {
          el.yaw = Math.atan2(targetX - el.x, targetZ - el.z);
        }

        if (el.stateTimer <= 0) {
          if (el.pendingAttack === 'slam') {
            this.spawnSlamRing(el.x, el.y, el.z);
            this.callbacks.onElementalSlam();
            // Damage & knock back player + nearby goblins
            if (combatActive && distPlayer <= 6.8) {
              this.callbacks.onDamagePlayer(26, dxp, dzp, true);
              this.callbacks.onKnockbackPlayer(dxp, dzp, 16.5, 6.2);
            }
            this.callbacks.onDamageGoblinsInRadius(el.x, el.z, 7.0, 28);
            el.attackCooldown = 3.2;
          } else if (targetX !== null && targetZ !== null && targetKind !== null) {
            this.launchProjectile(el, targetX, targetY, targetZ, targetKind, targetGobId);
            el.attackCooldown = el.kind === 'ice' ? 2.4 : 2.9;
          }
          el.state = 'recover';
          el.stateTimer = 0.45;
        }
      } else if (el.state === 'recover') {
        el.rig.leftArm.rotation.x = -0.35;
        el.rig.rightArm.rotation.x = -0.35;
        if (el.stateTimer <= 0) {
          el.state = targetX !== null ? 'chase' : 'wander';
        }
      } else if (targetX !== null && targetZ !== null && targetKind !== null) {
        const distT = Math.hypot(targetX - el.x, targetZ - el.z);
        el.yaw = Math.atan2(targetX - el.x, targetZ - el.z);

        // Move slowly toward target if out of range
        if (distT > (el.kind === 'rock' ? 4.8 : 11.5)) {
          const step = 1.95 * dt;
          el.x += ((targetX - el.x) / distT) * step;
          el.z += ((targetZ - el.z) / distT) * step;
          el.walkPhase += dt * 3.1;
        }

        if (el.attackCooldown <= 0 && distT <= 24) {
          el.state = 'windup';
          el.windupDuration = 0.95;
          el.stateTimer = el.windupDuration;
          el.pendingAttack = el.kind === 'rock' && distT <= 6.2 ? 'slam' : 'ranged';
        }
      } else {
        // Slow peaceful wandering alone
        if (el.stateTimer <= 0 || Math.hypot(el.targetX - el.x, el.targetZ - el.z) < 1.5) {
          el.stateTimer = 5.0 + Math.random() * 5.0;
          const a = Math.random() * Math.PI * 2;
          const r = 8 + Math.random() * 14;
          el.targetX = el.x + Math.cos(a) * r;
          el.targetZ = el.z + Math.sin(a) * r;
        }
        const dmx = el.targetX - el.x;
        const dmz = el.targetZ - el.z;
        const dm = Math.hypot(dmx, dmz);
        if (dm > 0.6) {
          const step = Math.min(dm, 1.35 * dt);
          el.x += (dmx / dm) * step;
          el.z += (dmz / dm) * step;
          el.yaw = Math.atan2(dmx, dmz);
          el.walkPhase += dt * 2.2;
        }
      }

      el.y = sampleTerrainFull(el.x, el.z, this.seedHash).height;
      const swing = Math.sin(el.walkPhase) * 0.34;
      if (el.state !== 'windup' && el.state !== 'recover') {
        el.rig.leftArm.rotation.x = -swing * 0.6;
        el.rig.rightArm.rotation.x = swing * 0.6;
      }
      el.rig.leftLeg.rotation.x = swing;
      el.rig.rightLeg.rotation.x = -swing;
      el.rig.root.position.set(el.x - originX, el.y, el.z - originZ);
      el.rig.root.rotation.y = el.yaw;
    }

    // Update elemental projectiles
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.age += dt;
      if (p.kind === 'rock') p.vy -= 9.5 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.mesh.position.set(p.x - originX, p.y, p.z - originZ);
      if (p.kind === 'rock') {
        p.mesh.rotation.x += dt * 4.2;
        p.mesh.rotation.y += dt * 3.1;
      }

      let hit = p.age > 3.5;
      const gY = sampleTerrainFull(p.x, p.z, this.seedHash).height;
      if (p.y <= gY + 0.15) hit = true;

      if (!hit && p.targetKind === 'player' && combatActive) {
        if (Math.hypot(p.x - playerX, p.z - playerZ) < 1.35 && Math.abs(p.y - (playerY - 0.5)) < 1.55) {
          if (p.kind === 'ice') {
            this.callbacks.onDamagePlayer(p.damage, p.vx, p.vz, false, 3.2, 0.52);
          } else {
            this.callbacks.onDamagePlayer(p.damage, p.vx, p.vz, false);
          }
          hit = true;
        }
      } else if (!hit && p.targetKind === 'goblin') {
        const gHit = this.callbacks.onFindGoblinTarget(p.x, p.z, 1.8);
        if (gHit && Math.abs(p.y - (gHit.y + 0.7)) < 1.5) {
          this.callbacks.onDamageGoblin(gHit.id, p.damage, p.x, p.y, p.z, p.vx, p.vz);
          hit = true;
        }
      }

      if (hit) {
        if (p.kind === 'fire') {
          this.callbacks.onIgniteBush(p.x, p.z, 4.2);
          this.spawnParticle(p.x, p.y, p.z, '#ff7721', 1.25, 1.6);
        } else if (p.kind === 'ice') {
          this.spawnParticle(p.x, p.y, p.z, '#a6f0ff', 0.95, 0.8);
        }
        this.scene.remove(p.mesh);
        this.projectiles.splice(i, 1);
      }
    }

    // Update expanding Rock Elemental slam rings
    for (let i = this.slamRings.length - 1; i >= 0; i--) {
      const r = this.slamRings[i];
      r.age += dt;
      if (r.age >= r.maxAge) {
        this.scene.remove(r.mesh);
        r.mat.dispose();
        this.slamRings.splice(i, 1);
        continue;
      }
      const t = r.age / r.maxAge;
      r.mesh.position.set(r.x - originX, r.y + 0.14, r.z - originZ);
      r.mesh.scale.setScalar(1 + t * 5.2);
      r.mat.opacity = (1 - t) * 0.78;
    }

    // Update mist / ember sprites
    for (let i = 0; i < this.particles.length; i++) {
      const pt = this.particles[i];
      if (!pt.active) continue;
      pt.age += dt;
      if (pt.age >= pt.maxAge) {
        pt.active = false;
        pt.sprite.visible = false;
        continue;
      }
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.z += pt.vz * dt;
      pt.sprite.position.set(pt.x - originX, pt.y, pt.z - originZ);
      pt.sprite.material.opacity = (1 - pt.age / pt.maxAge) * 0.52;
    }
  }

  public dispose(): void {
    this.clearAll();
    for (const g of this.sharedGeos) g.dispose();
    for (const m of this.sharedMats) m.dispose();
    for (const pt of this.particles) {
      pt.sprite.material.dispose();
      this.scene.remove(pt.sprite);
    }
    this.particles.length = 0;
  }
}
