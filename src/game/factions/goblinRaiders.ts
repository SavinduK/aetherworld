import * as THREE from 'three';
import { LootDropEntry } from '../animals/lootDrops';
import { OrbPlayerOutcome } from '../enemies/soulGuardian';
import { Damageable, DamageEvent } from '../interaction/damageable';
import { RegisteredWorldTarget } from '../interaction/interactionSystem';
import { ItemId } from '../crafting/inventory';
import { mix32 } from '../noise';
import { getMagicRuinsNearBounds } from '../structures/magicRuins';
import { sampleSlope, sampleTerrainFull } from '../terrainMath';
import { SEA_LEVEL } from '../types';

export interface FactionTargetInfo {
  id: number;
  x: number;
  y: number;
  z: number;
  hp: number;
}

export interface GoblinCallbacks {
  onRegisterTarget: (target: RegisteredWorldTarget) => void;
  onUnregisterTarget: (id: number) => void;
  onDamagePlayer: (amount: number, dirX: number, dirZ: number, unblockable: boolean) => OrbPlayerOutcome;
  onGoblinHit: (strength: number) => void;
  onGoblinDefeated: (
    isLeader: boolean,
    x: number,
    y: number,
    z: number,
    drops: LootDropEntry[],
    xpReward: number,
  ) => void;
  onFindElementalTarget: (x: number, z: number, radius: number) => FactionTargetInfo | null;
  onDamageElemental: (elementalId: number, amount: number, hitX: number, hitY: number, hitZ: number, dirX: number, dirZ: number) => void;
  onTryHuntPrey: (x: number, z: number, radius: number) => boolean;
}

type GoblinState = 'underground' | 'emerge' | 'patrol' | 'hunt' | 'combat' | 'retreat_day' | 'panic_retreat' | 'dead';

interface GoblinRig {
  root: THREE.Group;
  body: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  spearMesh: THREE.Group;
  hpBarGroup: THREE.Group;
  hpFill: THREE.Mesh;
  skinMat: THREE.MeshStandardMaterial;
}

interface GoblinInstance {
  entityId: number;
  burrowId: number;
  isLeader: boolean;
  rig: GoblinRig;
  damageable: Damageable;
  target: RegisteredWorldTarget;

  x: number;
  y: number;
  z: number;
  yaw: number;
  targetX: number;
  targetZ: number;
  slotAngleOffset: number;
  state: GoblinState;
  stateTimer: number;
  attackCooldown: number;
  jabTimer: number;
  hitFlashTimer: number;
  walkPhase: number;
  collectedMeat: number;
  deathTimer: number;
  registered: boolean;
  huntCooldown: number;
}

interface GoblinBurrow {
  id: number;
  cellKey: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  entranceX: number;
  entranceZ: number;
  territoryRadius: number;
  root: THREE.Group;
  leaderAlive: boolean;
  leaderId: number;
  goblins: GoblinInstance[];
  respawnTimer: number;
}

interface SpearProjectile {
  group: THREE.Group;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  damage: number;
  targetKind: 'player' | 'elemental';
  targetElementalId: number;
}

const CELL_SIZE = 76;
const LOAD_RADIUS = 135;
const DESPAWN_RADIUS = 175;
const TERRITORY_RADIUS = 26;
const MAX_BURROWS_DESKTOP = 3;
const MAX_BURROWS_MOBILE = 2;
const HIDE_ARMOR_POOL: readonly ItemId[] = [
  'hide_helm',
  'hide_chest',
  'hide_gloves',
  'hide_legs',
  'hide_boots',
];

function makeRng(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class GoblinRaiderSystem {
  private readonly scene: THREE.Scene;
  private readonly callbacks: GoblinCallbacks;
  private readonly isMobile: boolean;
  private readonly maxBurrows: number;
  private seedHash: number;
  private safeZoneX = 0;
  private safeZoneZ = 0;

  private readonly burrows = new Map<number, GoblinBurrow>();
  private readonly spawnedCells = new Set<string>();
  private readonly spears: SpearProjectile[] = [];
  private readonly sharedGeos: THREE.BufferGeometry[] = [];
  private readonly sharedMats: THREE.Material[] = [];

  private nextBurrowId = 1;
  private nextEntityId = 90000;
  private lastOriginX = 0;
  private lastOriginZ = 0;
  private scanTimer = 0;
  private visible = true;

  // Shared materials
  private readonly moundMat: THREE.MeshStandardMaterial;
  private readonly mossCapMat: THREE.MeshStandardMaterial;
  private readonly tunnelMat: THREE.MeshBasicMaterial;
  private readonly woodMat: THREE.MeshStandardMaterial;
  private readonly leatherMat: THREE.MeshStandardMaterial;
  private readonly leatherDarkMat: THREE.MeshStandardMaterial;
  private readonly furMat: THREE.MeshStandardMaterial;
  private readonly boneMat: THREE.MeshStandardMaterial;
  private readonly stoneMat: THREE.MeshStandardMaterial;
  private readonly eyeMat: THREE.MeshBasicMaterial;
  private readonly paintMat: THREE.MeshStandardMaterial;
  private readonly hpBgMat: THREE.MeshBasicMaterial;
  private readonly hpFillMat: THREE.MeshBasicMaterial;

  // Shared geometries
  private readonly moundGeo: THREE.BufferGeometry;
  private readonly capGeo: THREE.BufferGeometry;
  private readonly tunnelGeo: THREE.BufferGeometry;
  private readonly spikeGeo: THREE.BufferGeometry;
  private readonly poleGeo: THREE.BufferGeometry;
  private readonly tarpGeo: THREE.BufferGeometry;
  private readonly torsoGeo: THREE.BufferGeometry;
  private readonly headGeo: THREE.BufferGeometry;
  private readonly earGeo: THREE.BufferGeometry;
  private readonly eyeGeo: THREE.BufferGeometry;
  private readonly limbGeo: THREE.BufferGeometry;
  private readonly boneGeo: THREE.BufferGeometry;
  private readonly vestGeo: THREE.BufferGeometry;
  private readonly helmGeo: THREE.BufferGeometry;
  private readonly hornGeo: THREE.BufferGeometry;
  private readonly cloakGeo: THREE.BufferGeometry;
  private readonly spearShaftGeo: THREE.BufferGeometry;
  private readonly spearTipGeo: THREE.BufferGeometry;
  private readonly hpBgGeo: THREE.BufferGeometry;
  private readonly hpFillGeo: THREE.BufferGeometry;

  constructor(
    scene: THREE.Scene,
    seedHash: number,
    isMobile: boolean,
    callbacks: GoblinCallbacks,
  ) {
    this.scene = scene;
    this.seedHash = seedHash;
    this.isMobile = isMobile;
    this.maxBurrows = isMobile ? MAX_BURROWS_MOBILE : MAX_BURROWS_DESKTOP;
    this.callbacks = callbacks;

    this.moundMat = new THREE.MeshStandardMaterial({ color: '#5c4936', roughness: 0.96 });
    this.mossCapMat = new THREE.MeshStandardMaterial({ color: '#4c663a', roughness: 0.92 });
    this.tunnelMat = new THREE.MeshBasicMaterial({ color: '#14100d' });
    this.woodMat = new THREE.MeshStandardMaterial({ color: '#6b4d32', roughness: 0.9 });
    this.leatherMat = new THREE.MeshStandardMaterial({ color: '#785638', roughness: 0.88, side: THREE.DoubleSide });
    this.leatherDarkMat = new THREE.MeshStandardMaterial({ color: '#4f3825', roughness: 0.9 });
    this.furMat = new THREE.MeshStandardMaterial({ color: '#3b332d', roughness: 0.96 });
    this.boneMat = new THREE.MeshStandardMaterial({ color: '#e5dcc8', roughness: 0.72 });
    this.stoneMat = new THREE.MeshStandardMaterial({ color: '#8a929c', roughness: 0.65 });
    this.eyeMat = new THREE.MeshBasicMaterial({ color: '#f5e142' });
    this.paintMat = new THREE.MeshStandardMaterial({ color: '#bf2e28', roughness: 0.78 });
    this.hpBgMat = new THREE.MeshBasicMaterial({ color: '#1a1a1f', side: THREE.DoubleSide });
    this.hpFillMat = new THREE.MeshBasicMaterial({ color: '#7bc950', side: THREE.DoubleSide });

    this.moundGeo = new THREE.SphereGeometry(4.6, 10, 7, 0, Math.PI * 2, 0, Math.PI * 0.55);
    this.moundGeo.scale(1.15, 0.58, 1.0);
    this.capGeo = new THREE.SphereGeometry(4.1, 9, 5, 0, Math.PI * 2, 0, Math.PI * 0.36);
    this.capGeo.scale(1.12, 0.54, 0.96);
    this.tunnelGeo = new THREE.BoxGeometry(1.75, 1.65, 0.85);
    this.spikeGeo = new THREE.ConeGeometry(0.14, 1.65, 5);
    this.poleGeo = new THREE.CylinderGeometry(0.06, 0.08, 2.35, 5);
    this.tarpGeo = new THREE.PlaneGeometry(2.6, 2.1);

    // Goblin body parts (1.1 m hunched figure)
    this.torsoGeo = new THREE.BoxGeometry(0.42, 0.48, 0.30);
    this.headGeo = new THREE.SphereGeometry(0.20, 7, 6);
    this.headGeo.scale(1.02, 0.92, 1.08);
    this.earGeo = new THREE.ConeGeometry(0.075, 0.34, 4);
    this.eyeGeo = new THREE.SphereGeometry(0.036, 5, 4);
    this.limbGeo = new THREE.CylinderGeometry(0.065, 0.055, 0.42, 5);
    this.boneGeo = new THREE.CylinderGeometry(0.025, 0.025, 0.16, 4);
    this.vestGeo = new THREE.BoxGeometry(0.45, 0.34, 0.33);
    this.helmGeo = new THREE.SphereGeometry(0.22, 7, 5, 0, Math.PI * 2, 0, Math.PI * 0.62);
    this.hornGeo = new THREE.ConeGeometry(0.048, 0.24, 5);
    this.cloakGeo = new THREE.BoxGeometry(0.56, 0.72, 0.08);

    this.spearShaftGeo = new THREE.CylinderGeometry(0.025, 0.028, 1.65, 5);
    this.spearTipGeo = new THREE.ConeGeometry(0.068, 0.26, 4);
    this.spearTipGeo.scale(0.55, 1.0, 1.15);

    this.hpBgGeo = new THREE.PlaneGeometry(0.85, 0.1);
    this.hpFillGeo = new THREE.PlaneGeometry(0.79, 0.06);

    this.sharedGeos.push(
      this.moundGeo, this.capGeo, this.tunnelGeo, this.spikeGeo, this.poleGeo, this.tarpGeo,
      this.torsoGeo, this.headGeo, this.earGeo, this.eyeGeo, this.limbGeo, this.boneGeo,
      this.vestGeo, this.helmGeo, this.hornGeo, this.cloakGeo,
      this.spearShaftGeo, this.spearTipGeo, this.hpBgGeo, this.hpFillGeo,
    );
    this.sharedMats.push(
      this.moundMat, this.mossCapMat, this.tunnelMat, this.woodMat, this.leatherMat,
      this.leatherDarkMat, this.furMat, this.boneMat, this.stoneMat, this.eyeMat,
      this.paintMat, this.hpBgMat, this.hpFillMat,
    );
  }

  public setSafeZone(x: number, z: number): void {
    this.safeZoneX = x;
    this.safeZoneZ = z;
  }

  public resetSeed(seedHash: number): void {
    this.seedHash = seedHash;
    this.clearAll();
    this.spawnedCells.clear();
    this.nextBurrowId = 1;
    this.nextEntityId = 90000;
    this.scanTimer = 0;
  }

  private clearAll(): void {
    for (const b of this.burrows.values()) {
      for (const g of b.goblins) {
        if (g.registered) {
          this.callbacks.onUnregisterTarget(g.entityId);
          g.registered = false;
        }
        g.rig.skinMat.dispose();
      }
      this.scene.remove(b.root);
    }
    this.burrows.clear();
    for (const s of this.spears) {
      this.scene.remove(s.group);
    }
    this.spears.length = 0;
  }

  private buildBurrowMesh(yaw: number): THREE.Group {
    const grp = new THREE.Group();
    grp.rotation.y = yaw;

    // Earth mound + mossy cap
    const mound = new THREE.Mesh(this.moundGeo, this.moundMat);
    mound.position.y = -0.15;
    grp.add(mound);

    const cap = new THREE.Mesh(this.capGeo, this.mossCapMat);
    cap.position.y = 0.25;
    grp.add(cap);

    // Dark recessed tunnel mouth facing local +Z
    const tunnel = new THREE.Mesh(this.tunnelGeo, this.tunnelMat);
    tunnel.position.set(0, 0.78, 4.15);
    grp.add(tunnel);

    // Timber entrance arch
    const postL = new THREE.Mesh(this.poleGeo, this.woodMat);
    postL.position.set(-0.98, 0.95, 4.48);
    grp.add(postL);
    const postR = new THREE.Mesh(this.poleGeo, this.woodMat);
    postR.position.set(0.98, 0.95, 4.48);
    grp.add(postR);
    const lintel = new THREE.Mesh(this.poleGeo, this.woodMat);
    lintel.rotation.z = Math.PI * 0.5;
    lintel.position.set(0, 1.85, 4.48);
    grp.add(lintel);

    // Ring of sharpened wooden spikes pointing outward
    const spikeCount = this.isMobile ? 8 : 11;
    for (let i = 0; i < spikeCount; i++) {
      const ang = (i / spikeCount) * Math.PI * 2;
      // Leave clear doorway gap facing +Z (ang ~ 0)
      const sinA = Math.sin(ang);
      const cosA = Math.cos(ang);
      if (cosA > 0.78 && Math.abs(sinA) < 0.55) continue;
      const dist = 5.65;
      const spike = new THREE.Mesh(this.spikeGeo, this.woodMat);
      spike.position.set(sinA * dist, 0.52, cosA * dist);
      spike.rotation.set(cosA * 0.62, 0, -sinA * 0.62);
      grp.add(spike);
    }

    // 2 makeshift leather shelters stretched over wooden poles
    const shelterConfigs = [
      { x: -5.4, z: 4.8, ry: 0.45 },
      { x: 5.5, z: 4.3, ry: -0.55 },
    ];
    for (const sc of shelterConfigs) {
      const sh = new THREE.Group();
      sh.position.set(sc.x, 0, sc.z);
      sh.rotation.y = sc.ry;

      const p1 = new THREE.Mesh(this.poleGeo, this.woodMat);
      p1.scale.set(0.85, 0.85, 0.85);
      p1.position.set(-1.15, 0.85, -0.75);
      sh.add(p1);
      const p2 = new THREE.Mesh(this.poleGeo, this.woodMat);
      p2.scale.set(0.85, 0.85, 0.85);
      p2.position.set(1.15, 0.85, -0.75);
      sh.add(p2);

      const p3 = new THREE.Mesh(this.poleGeo, this.woodMat);
      p3.scale.set(0.75, 0.55, 0.75);
      p3.position.set(-1.15, 0.42, 0.82);
      sh.add(p3);
      const p4 = new THREE.Mesh(this.poleGeo, this.woodMat);
      p4.scale.set(0.75, 0.55, 0.75);
      p4.position.set(1.15, 0.42, 0.82);
      sh.add(p4);

      const tarp = new THREE.Mesh(this.tarpGeo, this.leatherMat);
      tarp.position.set(0, 1.32, 0.04);
      tarp.rotation.x = -Math.PI * 0.34;
      sh.add(tarp);

      grp.add(sh);
    }

    return grp;
  }

  private buildGoblinRig(isLeader: boolean): GoblinRig {
    const root = new THREE.Group();
    const scale = isLeader ? 1.24 : 1.0; // leader is taller (~1.4m vs 1.1m)

    const body = new THREE.Group();
    body.scale.setScalar(scale);
    body.position.y = 0.52 * scale;
    root.add(body);

    const skinMat = new THREE.MeshStandardMaterial({
      color: isLeader ? '#4f6e39' : '#5e7e44',
      roughness: 0.78,
    });

    // Hunched torso
    const torso = new THREE.Mesh(this.torsoGeo, skinMat);
    torso.rotation.x = 0.28;
    body.add(torso);

    // Patched leather vest & bone charms
    const vest = new THREE.Mesh(this.vestGeo, isLeader ? this.leatherDarkMat : this.leatherMat);
    vest.position.set(0, -0.02, 0);
    vest.rotation.x = 0.28;
    body.add(vest);

    const charmL = new THREE.Mesh(this.boneGeo, this.boneMat);
    charmL.position.set(-0.11, -0.05, 0.17);
    charmL.rotation.z = 0.35;
    body.add(charmL);
    const charmR = new THREE.Mesh(this.boneGeo, this.boneMat);
    charmR.position.set(0.11, -0.06, 0.17);
    charmR.rotation.z = -0.35;
    body.add(charmR);

    // Head forward (hunched posture)
    const head = new THREE.Mesh(this.headGeo, skinMat);
    head.position.set(0, 0.34, 0.14);
    body.add(head);

    // Long pointed ears flaring out
    const earL = new THREE.Mesh(this.earGeo, skinMat);
    earL.position.set(-0.26, 0.36, 0.08);
    earL.rotation.z = 1.25;
    body.add(earL);
    const earR = new THREE.Mesh(this.earGeo, skinMat);
    earR.position.set(0.26, 0.36, 0.08);
    earR.rotation.z = -1.25;
    body.add(earR);

    // Glowing yellow eyes
    const eyeL = new THREE.Mesh(this.eyeGeo, this.eyeMat);
    eyeL.position.set(-0.078, 0.36, 0.31);
    body.add(eyeL);
    const eyeR = new THREE.Mesh(this.eyeGeo, this.eyeMat);
    eyeR.position.set(0.078, 0.36, 0.31);
    body.add(eyeR);

    if (isLeader) {
      // Red war paint across brow & chest
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.045, 0.04), this.paintMat);
      stripe.position.set(0, 0.42, 0.32);
      body.add(stripe);
      const chestPaint = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.06, 0.04), this.paintMat);
      chestPaint.position.set(0, 0.08, 0.18);
      body.add(chestPaint);

      // Horned leather helmet
      const helm = new THREE.Mesh(this.helmGeo, this.leatherDarkMat);
      helm.position.set(0, 0.38, 0.13);
      body.add(helm);
      const hornL = new THREE.Mesh(this.hornGeo, this.boneMat);
      hornL.position.set(-0.21, 0.56, 0.14);
      hornL.rotation.z = 0.72;
      body.add(hornL);
      const hornR = new THREE.Mesh(this.hornGeo, this.boneMat);
      hornR.position.set(0.21, 0.56, 0.14);
      hornR.rotation.z = -0.72;
      body.add(hornR);

      // Dark fur cloak
      const cloak = new THREE.Mesh(this.cloakGeo, this.furMat);
      cloak.position.set(0, -0.05, -0.22);
      cloak.rotation.x = 0.18;
      body.add(cloak);
    }

    // Legs
    const leftLeg = new THREE.Group();
    leftLeg.position.set(-0.12, -0.18, -0.02);
    const llMesh = new THREE.Mesh(this.limbGeo, skinMat);
    llMesh.position.y = -0.20;
    leftLeg.add(llMesh);
    body.add(leftLeg);

    const rightLeg = new THREE.Group();
    rightLeg.position.set(0.12, -0.18, -0.02);
    const rlMesh = new THREE.Mesh(this.limbGeo, skinMat);
    rlMesh.position.y = -0.20;
    rightLeg.add(rlMesh);
    body.add(rightLeg);

    // Arms + stone-tipped wooden spear
    const leftArm = new THREE.Group();
    leftArm.position.set(-0.26, 0.14, 0.08);
    const laMesh = new THREE.Mesh(this.limbGeo, skinMat);
    laMesh.position.y = -0.18;
    leftArm.add(laMesh);
    body.add(leftArm);

    const rightArm = new THREE.Group();
    rightArm.position.set(0.26, 0.14, 0.08);
    const raMesh = new THREE.Mesh(this.limbGeo, skinMat);
    raMesh.position.y = -0.18;
    rightArm.add(raMesh);

    const spearMesh = new THREE.Group();
    const shaft = new THREE.Mesh(this.spearShaftGeo, this.woodMat);
    spearMesh.add(shaft);
    const tip = new THREE.Mesh(this.spearTipGeo, this.stoneMat);
    tip.position.y = 0.88;
    spearMesh.add(tip);
    spearMesh.position.set(0.05, -0.22, 0.12);
    spearMesh.rotation.x = Math.PI * 0.44;
    rightArm.add(spearMesh);
    body.add(rightArm);

    // Billboard HP bar (hidden until injured)
    const hpBarGroup = new THREE.Group();
    hpBarGroup.position.set(0, 1.48 * scale, 0);
    hpBarGroup.visible = false;
    const bg = new THREE.Mesh(this.hpBgGeo, this.hpBgMat);
    const hpFill = new THREE.Mesh(this.hpFillGeo, this.hpFillMat);
    hpFill.position.z = 0.006;
    hpBarGroup.add(bg, hpFill);
    root.add(hpBarGroup);

    return {
      root,
      body,
      leftLeg,
      rightLeg,
      leftArm,
      rightArm,
      spearMesh,
      hpBarGroup,
      hpFill,
      skinMat,
    };
  }

  private spawnBurrowInCell(cx: number, cz: number, isNightOrDusk: boolean): void {
    const key = `${cx},${cz}`;
    if (this.spawnedCells.has(key)) return;
    this.spawnedCells.add(key);

    if (this.burrows.size >= this.maxBurrows) return;
    const rng = makeRng(mix32(this.seedHash ^ Math.imul(cx, 73856093) ^ Math.imul(cz, 19349663)));
    if (rng() > 0.62) return;

    const gx = cx * CELL_SIZE + (0.2 + rng() * 0.6) * CELL_SIZE;
    const gz = cz * CELL_SIZE + (0.2 + rng() * 0.6) * CELL_SIZE;

    // Stay clear of spawn ruin safe zone
    const rdx = gx - this.safeZoneX;
    const rdz = gz - this.safeZoneZ;
    if (rdx * rdx + rdz * rdz < 36 * 36) return;

    const nearRuins = getMagicRuinsNearBounds(gx - 18, gz - 18, gx + 18, gz + 18, this.seedHash);
    if (nearRuins.length > 0) return;

    const sample = sampleTerrainFull(gx, gz, this.seedHash);
    if (sample.inLake || sample.height < SEA_LEVEL + 1.4) return;
    if (sampleSlope(gx, gz, this.seedHash, 4) > 0.28) return;

    const id = this.nextBurrowId++;
    const yaw = rng() * Math.PI * 2;
    const root = this.buildBurrowMesh(yaw);
    root.position.set(gx - this.lastOriginX, sample.height, gz - this.lastOriginZ);
    this.scene.add(root);

    const entranceX = gx + Math.sin(yaw) * 4.9;
    const entranceZ = gz + Math.cos(yaw) * 4.9;

    const burrow: GoblinBurrow = {
      id,
      cellKey: key,
      x: gx,
      y: sample.height,
      z: gz,
      yaw,
      entranceX,
      entranceZ,
      territoryRadius: TERRITORY_RADIUS,
      root,
      leaderAlive: true,
      leaderId: -1,
      goblins: [],
      respawnTimer: 0,
    };

    const groupSize = 3 + Math.floor(rng() * 3); // 3-5 with 1 leader
    for (let i = 0; i < groupSize; i++) {
      const isLeader = i === 0;
      const g = this.spawnGoblin(burrow, isLeader, i, groupSize, isNightOrDusk);
      burrow.goblins.push(g);
      if (isLeader) burrow.leaderId = g.entityId;
    }

    this.burrows.set(id, burrow);
  }

  private spawnGoblin(
    burrow: GoblinBurrow,
    isLeader: boolean,
    idx: number,
    total: number,
    emergeNow: boolean,
  ): GoblinInstance {
    const entityId = this.nextEntityId++;
    const maxHp = isLeader ? 95 : 52;
    const rig = this.buildGoblinRig(isLeader);
    const angle = (idx / Math.max(1, total)) * Math.PI * 2;
    const dist = emergeNow ? 7 + Math.random() * 5 : 0;
    const gx = emergeNow ? burrow.entranceX + Math.cos(angle) * dist : burrow.entranceX;
    const gz = emergeNow ? burrow.entranceZ + Math.sin(angle) * dist : burrow.entranceZ;
    const gy = sampleTerrainFull(gx, gz, this.seedHash).height;

    rig.root.position.set(gx - this.lastOriginX, gy, gz - this.lastOriginZ);
    rig.root.visible = emergeNow;
    this.scene.add(rig.root);

    let inst!: GoblinInstance;
    const damageable: Damageable = {
      id: entityId,
      kind: 'enemy',
      maxHealth: maxHp,
      health: maxHp,
      get destroyed() {
        return inst.state === 'dead';
      },
      takeDamage: (event: DamageEvent): number => {
        if (inst.state === 'dead' || inst.state === 'underground') return 0;
        const before = damageable.health;
        damageable.health = Math.max(0, damageable.health - event.amount);
        const dealt = before - damageable.health;
        if (dealt <= 0) return 0;

        inst.hitFlashTimer = 0.14;
        this.callbacks.onGoblinHit(Math.min(1, 0.5 + event.amount / 40));

        if (damageable.health <= 0) {
          this.killGoblin(burrow, inst);
        } else if (inst.state !== 'panic_retreat') {
          inst.state = 'combat';
          // Alert pack mates to defend
          for (const mate of burrow.goblins) {
            if (mate.state === 'patrol' || mate.state === 'hunt' || mate.state === 'retreat_day') {
              mate.state = 'combat';
            }
          }
        }
        return dealt;
      },
    };

    const target: RegisteredWorldTarget = {
      damageable,
      getPosition: (out: THREE.Vector3) => out.set(inst.x, inst.y, inst.z),
      radius: isLeader ? 0.55 : 0.46,
      height: isLeader ? 1.48 : 1.18,
    };

    inst = {
      entityId,
      burrowId: burrow.id,
      isLeader,
      rig,
      damageable,
      target,
      x: gx,
      y: gy,
      z: gz,
      yaw: burrow.yaw,
      targetX: gx,
      targetZ: gz,
      slotAngleOffset: angle,
      state: emergeNow ? 'patrol' : 'underground',
      stateTimer: 1.5 + Math.random() * 2.5,
      attackCooldown: 0.6 + Math.random() * 0.9,
      jabTimer: 0,
      hitFlashTimer: 0,
      walkPhase: Math.random() * Math.PI * 2,
      collectedMeat: Math.random() < 0.55 ? 1 : 0,
      deathTimer: 0,
      registered: false,
      huntCooldown: 4 + Math.random() * 6,
    };

    if (emergeNow) {
      this.callbacks.onRegisterTarget(target);
      inst.registered = true;
    }

    return inst;
  }

  private killGoblin(burrow: GoblinBurrow, g: GoblinInstance): void {
    g.state = 'dead';
    g.deathTimer = 0;
    g.rig.hpBarGroup.visible = false;
    if (g.registered) {
      this.callbacks.onUnregisterTarget(g.entityId);
      g.registered = false;
    }

    // Build loot drops: wooden spear, collected meat, rare leather armor piece
    const drops: LootDropEntry[] = [];
    if (g.isLeader || Math.random() < 0.65) {
      drops.push({ itemId: 'wooden_spear', count: 1 });
    }
    const meatCount = Math.max(g.isLeader ? 1 : 0, g.collectedMeat);
    if (meatCount > 0) {
      drops.push({ itemId: g.isLeader ? 'raw_meat' : 'small_meat', count: meatCount });
    }
    const armorChance = g.isLeader ? 0.28 : 0.15;
    if (Math.random() < armorChance) {
      const piece = HIDE_ARMOR_POOL[Math.floor(Math.random() * HIDE_ARMOR_POOL.length)];
      drops.push({ itemId: piece, count: 1 });
    }
    if (Math.random() < (g.isLeader ? 0.65 : 0.35)) {
      drops.push({ itemId: 'rune_shock', count: 1 });
    }
    if (g.isLeader && Math.random() < 0.25) {
      drops.push({ itemId: 'rune_earth', count: 1 });
    }

    this.callbacks.onGoblinDefeated(
      g.isLeader,
      g.x,
      g.y,
      g.z,
      drops,
      g.isLeader ? 24 : 12,
    );

    // If the leader dies, surviving raiders panic and retreat!
    if (g.isLeader) {
      burrow.leaderAlive = false;
      for (const mate of burrow.goblins) {
        if (mate.state !== 'dead' && mate.state !== 'underground') {
          mate.state = 'panic_retreat';
          mate.stateTimer = 0;
        }
      }
    }
  }

  private spawnSpear(
    fromX: number,
    fromY: number,
    fromZ: number,
    toX: number,
    toY: number,
    toZ: number,
    damage: number,
    targetKind: 'player' | 'elemental',
    targetElementalId = -1,
  ): void {
    const grp = new THREE.Group();
    const shaft = new THREE.Mesh(this.spearShaftGeo, this.woodMat);
    shaft.rotation.x = Math.PI * 0.5;
    grp.add(shaft);
    const tip = new THREE.Mesh(this.spearTipGeo, this.stoneMat);
    tip.rotation.x = Math.PI * 0.5;
    tip.position.z = 0.88;
    grp.add(tip);

    const dx = toX - fromX;
    const dy = toY - fromY;
    const dz = toZ - fromZ;
    const dist = Math.hypot(dx, dy, dz) || 1;
    const speed = 18.5;
    const vx = (dx / dist) * speed;
    const vy = (dy / dist) * speed + Math.min(2.6, dist * 0.12);
    const vz = (dz / dist) * speed;

    grp.position.set(fromX - this.lastOriginX, fromY, fromZ - this.lastOriginZ);
    grp.lookAt(toX - this.lastOriginX, toY, toZ - this.lastOriginZ);
    this.scene.add(grp);

    this.spears.push({
      group: grp,
      x: fromX,
      y: fromY,
      z: fromZ,
      vx,
      vy,
      vz,
      age: 0,
      damage,
      targetKind,
      targetElementalId,
    });
  }

  public applyDamageNear(
    gx: number,
    gz: number,
    radius: number,
    amount: number,
  ): void {
    const rSq = radius * radius;
    for (const burrow of this.burrows.values()) {
      for (const g of burrow.goblins) {
        if (g.state === 'dead' || g.state === 'underground') continue;
        const dx = g.x - gx;
        const dz = g.z - gz;
        if (dx * dx + dz * dz <= rSq) {
          const dLen = Math.hypot(dx, dz) || 1;
          g.damageable.takeDamage({
            amount,
            kind: 'energy_orb',
            hitX: g.x,
            hitY: g.y + 0.6,
            hitZ: g.z,
            dirX: dx / dLen,
            dirY: 0,
            dirZ: dz / dLen,
          });
        }
      }
    }
  }

  public findNearestGoblin(x: number, z: number, radius: number): FactionTargetInfo | null {
    let best: GoblinInstance | null = null;
    let bestDistSq = radius * radius;
    for (const burrow of this.burrows.values()) {
      for (const g of burrow.goblins) {
        if (g.state === 'dead' || g.state === 'underground') continue;
        const dx = g.x - x;
        const dz = g.z - z;
        const dSq = dx * dx + dz * dz;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          best = g;
        }
      }
    }
    return best ? { id: best.entityId, x: best.x, y: best.y, z: best.z, hp: best.damageable.health } : null;
  }

  public damageGoblinById(
    entityId: number,
    amount: number,
    hitX: number,
    hitY: number,
    hitZ: number,
    dirX: number,
    dirZ: number,
  ): void {
    for (const burrow of this.burrows.values()) {
      for (const g of burrow.goblins) {
        if (g.entityId === entityId && g.state !== 'dead' && g.state !== 'underground') {
          const dLen = Math.hypot(dirX, dirZ) || 1;
          g.damageable.takeDamage({
            amount,
            kind: 'energy_orb',
            hitX,
            hitY,
            hitZ,
            dirX: dirX / dLen,
            dirY: 0,
            dirZ: dirZ / dLen,
          });
          return;
        }
      }
    }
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
    isNight: boolean,
    timePhase: 'dawn' | 'day' | 'dusk' | 'night',
    playerCrouching = false,
  ): void {
    this.lastOriginX = originX;
    this.lastOriginZ = originZ;

    const isNightOrDusk = isNight || timePhase === 'dusk';

    // Hide while player is underground in secret chambers
    if (!combatActive && this.burrows.size > 0 && playerY < -10) {
      if (this.visible) {
        for (const b of this.burrows.values()) b.root.visible = false;
        this.visible = false;
      }
      return;
    }
    this.visible = true;

    this.scanTimer += dt;
    if (this.scanTimer >= 1.5) {
      this.scanTimer = 0;
      const pcx = Math.floor(playerX / CELL_SIZE);
      const pcz = Math.floor(playerZ / CELL_SIZE);
      for (let dz = -2; dz <= 2; dz++) {
        for (let dx = -2; dx <= 2; dx++) {
          const cx = pcx + dx;
          const cz = pcz + dz;
          const centerDist = Math.hypot((cx + 0.5) * CELL_SIZE - playerX, (cz + 0.5) * CELL_SIZE - playerZ);
          if (centerDist <= LOAD_RADIUS) {
            this.spawnBurrowInCell(cx, cz, isNightOrDusk);
          }
        }
      }
    }

    // Despawn very far burrows
    const despawnSq = DESPAWN_RADIUS * DESPAWN_RADIUS;
    for (const [id, b] of this.burrows) {
      const dx = b.x - playerX;
      const dz = b.z - playerZ;
      if (dx * dx + dz * dz > despawnSq) {
        for (const g of b.goblins) {
          if (g.registered) this.callbacks.onUnregisterTarget(g.entityId);
          g.rig.skinMat.dispose();
          this.scene.remove(g.rig.root);
        }
        this.scene.remove(b.root);
        this.spawnedCells.delete(b.cellKey);
        this.burrows.delete(id);
        continue;
      }
      b.root.visible = true;
      b.root.position.set(b.x - originX, b.y, b.z - originZ);

      // Respawn cleared burrows after a long delay at night
      const livingCount = b.goblins.filter((g) => g.state !== 'dead').length;
      if (livingCount === 0) {
        b.respawnTimer += dt;
        if (b.respawnTimer > 120 && isNightOrDusk && Math.hypot(dx, dz) > 45) {
          b.respawnTimer = 0;
          b.leaderAlive = true;
          b.goblins = [];
          const count = 3 + Math.floor(Math.random() * 3);
          for (let i = 0; i < count; i++) {
            const spawned = this.spawnGoblin(b, i === 0, i, count, true);
            if (i === 0) b.leaderId = spawned.entityId;
            b.goblins.push(spawned);
          }
        }
      }

      const playerDistToBurrow = Math.hypot(playerX - b.x, playerZ - b.z);

      for (const g of b.goblins) {
        if (g.state === 'dead') {
          g.deathTimer += dt;
          if (g.deathTimer < 1.2) {
            g.rig.root.rotation.x = Math.min(Math.PI * 0.48, g.deathTimer * 2.2);
            g.rig.root.position.set(g.x - originX, g.y - Math.max(0, (g.deathTimer - 0.5) * 0.6), g.z - originZ);
          } else {
            g.rig.root.visible = false;
          }
          continue;
        }

        if (g.state === 'underground') {
          g.rig.root.visible = false;
          if (g.registered) {
            this.callbacks.onUnregisterTarget(g.entityId);
            g.registered = false;
          }
          // Emerge at night/dusk, or if player intrudes very close to burrow mouth
          const playerAtDoor = combatActive && playerDistToBurrow < (playerCrouching ? 4.8 : 11.5);
          if ((isNightOrDusk && b.leaderAlive) || playerAtDoor) {
            g.state = 'patrol';
            g.x = b.entranceX;
            g.z = b.entranceZ;
            g.y = sampleTerrainFull(g.x, g.z, this.seedHash).height;
            g.rig.root.visible = true;
            g.rig.root.rotation.x = 0;
            this.callbacks.onRegisterTarget(g.target);
            g.registered = true;
          }
          continue;
        }

        g.rig.root.visible = true;
        g.attackCooldown = Math.max(0, g.attackCooldown - dt);
        g.jabTimer = Math.max(0, g.jabTimer - dt);
        g.hitFlashTimer = Math.max(0, g.hitFlashTimer - dt);
        g.huntCooldown = Math.max(0, g.huntCooldown - dt);
        g.stateTimer -= dt;

        // Hit flash & HP bar
        g.rig.skinMat.emissive.set(g.hitFlashTimer > 0 ? '#ffe6a3' : '#000000');
        g.rig.skinMat.emissiveIntensity = g.hitFlashTimer > 0 ? 0.85 : 0;
        if (g.damageable.health < g.damageable.maxHealth) {
          g.rig.hpBarGroup.visible = true;
          g.rig.hpBarGroup.lookAt(camera.position);
          const pct = Math.max(0.01, g.damageable.health / g.damageable.maxHealth);
          g.rig.hpFill.scale.x = pct;
          g.rig.hpFill.position.x = -(1 - pct) * 0.395;
        }

        // Daybreak return underground (unless panicked or actively fighting nearby)
        if (!isNightOrDusk && g.state !== 'panic_retreat' && g.state !== 'retreat_day' && playerDistToBurrow > 12) {
          g.state = 'retreat_day';
        }

        let moveX = g.x;
        let moveZ = g.z;
        let speed = 3.6;

        if (g.state === 'panic_retreat' || g.state === 'retreat_day') {
          speed = g.state === 'panic_retreat' ? 6.8 : 4.2;
          moveX = b.entranceX;
          moveZ = b.entranceZ;
          if (Math.hypot(g.x - b.entranceX, g.z - b.entranceZ) < 1.6) {
            g.state = 'underground';
            continue;
          }
        } else {
          // Priority 1: Attack elementals on sight!
          const elem = this.callbacks.onFindElementalTarget(g.x, g.z, 26);
          const detectRad = playerCrouching ? b.territoryRadius * 0.42 : b.territoryRadius;
          const playerInTerritory = combatActive && playerDistToBurrow <= detectRad;
          const distPlayer = Math.hypot(playerX - g.x, playerZ - g.z);

          let targetX: number | null = null;
          let targetY = 0;
          let targetZ: number | null = null;
          let targetKind: 'player' | 'elemental' | null = null;
          let targetElemId = -1;

          if (elem) {
            targetX = elem.x;
            targetY = elem.y + 1.45;
            targetZ = elem.z;
            targetKind = 'elemental';
            targetElemId = elem.id;
          } else if (playerInTerritory || (g.state === 'combat' && combatActive && distPlayer < 32)) {
            targetX = playerX;
            targetY = playerY - 0.35;
            targetZ = playerZ;
            targetKind = 'player';
          }

          if (targetX !== null && targetZ !== null && targetKind !== null) {
            g.state = 'combat';
            const distToTarget = Math.hypot(targetX - g.x, targetZ - g.z);
            const desiredRange = g.isLeader ? 2.4 : (g.slotAngleOffset > Math.PI ? 9.5 : 2.3);
            const flankX = targetX + Math.cos(g.slotAngleOffset + elapsed * 0.22) * desiredRange;
            const flankZ = targetZ + Math.sin(g.slotAngleOffset + elapsed * 0.22) * desiredRange;
            moveX = flankX;
            moveZ = flankZ;
            speed = g.isLeader ? 5.2 : 4.9;

            // Face target smoothly
            const targetYaw = Math.atan2(targetX - g.x, targetZ - g.z);
            g.yaw = targetYaw;

            if (distToTarget <= 2.75 && g.attackCooldown <= 0) {
              // Close-range spear jab
              g.jabTimer = 0.28;
              g.attackCooldown = 1.35 + Math.random() * 0.4;
              const dmg = g.isLeader ? 18 : 11;
              if (targetKind === 'player') {
                this.callbacks.onDamagePlayer(dmg, targetX - g.x, targetZ - g.z, false);
              } else {
                this.callbacks.onDamageElemental(targetElemId, dmg, targetX, targetY, targetZ, targetX - g.x, targetZ - g.z);
              }
            } else if (distToTarget >= 6.0 && distToTarget <= 19.5 && g.attackCooldown <= 0) {
              // Ranged spear throw!
              g.attackCooldown = 2.6 + Math.random() * 1.1;
              const dmg = g.isLeader ? 16 : 10;
              this.spawnSpear(
                g.x,
                g.y + 1.0,
                g.z,
                targetX,
                targetY,
                targetZ,
                dmg,
                targetKind,
                targetElemId,
              );
            }
          } else {
            // Roam territory & hunt small animals at night for meat
            if (g.huntCooldown <= 0 && isNightOrDusk) {
              g.huntCooldown = 7.5 + Math.random() * 6.0;
              if (this.callbacks.onTryHuntPrey(g.x, g.z, 10)) {
                g.collectedMeat = Math.min(3, g.collectedMeat + 1);
              }
            }
            if (g.stateTimer <= 0 || Math.hypot(g.targetX - g.x, g.targetZ - g.z) < 1.2) {
              g.stateTimer = 3.0 + Math.random() * 3.5;
              const a = Math.random() * Math.PI * 2;
              const r = 6 + Math.random() * (b.territoryRadius - 8);
              g.targetX = b.x + Math.cos(a) * r;
              g.targetZ = b.z + Math.sin(a) * r;
            }
            moveX = g.targetX;
            moveZ = g.targetZ;
            speed = 3.2;
          }
        }

        const dxm = moveX - g.x;
        const dzm = moveZ - g.z;
        const dMag = Math.hypot(dxm, dzm);
        if (dMag > 0.35) {
          const step = Math.min(dMag, speed * dt);
          g.x += (dxm / dMag) * step;
          g.z += (dzm / dMag) * step;
          if (g.state !== 'combat') {
            g.yaw = Math.atan2(dxm, dzm);
          }
          g.walkPhase += dt * speed * 2.4;
        }
        g.y = sampleTerrainFull(g.x, g.z, this.seedHash).height;

        // Limb & spear jab animation
        const swing = dMag > 0.35 ? Math.sin(g.walkPhase) * 0.55 : 0;
        g.rig.leftLeg.rotation.x = swing;
        g.rig.rightLeg.rotation.x = -swing;
        g.rig.leftArm.rotation.x = -swing * 0.6;
        g.rig.rightArm.rotation.x = g.jabTimer > 0 ? -Math.sin((g.jabTimer / 0.28) * Math.PI) * 1.15 : swing * 0.5;
        g.rig.root.position.set(g.x - originX, g.y, g.z - originZ);
        g.rig.root.rotation.y = g.yaw;
      }
    }

    // Update thrown wooden spear projectiles
    for (let i = this.spears.length - 1; i >= 0; i--) {
      const s = this.spears[i];
      s.age += dt;
      s.vy -= 9.2 * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;
      s.group.position.set(s.x - originX, s.y, s.z - originZ);
      s.group.lookAt(s.x + s.vx - originX, s.y + s.vy, s.z + s.vz - originZ);

      let remove = s.age > 3.2;
      const gY = sampleTerrainFull(s.x, s.z, this.seedHash).height;
      if (s.y <= gY + 0.08) remove = true;

      if (!remove && s.targetKind === 'player' && combatActive) {
        if (Math.hypot(s.x - playerX, s.z - playerZ) < 1.1 && Math.abs(s.y - (playerY - 0.5)) < 1.45) {
          this.callbacks.onDamagePlayer(s.damage, s.vx, s.vz, false);
          remove = true;
        }
      } else if (!remove && s.targetKind === 'elemental') {
        const el = this.callbacks.onFindElementalTarget(s.x, s.z, 2.2);
        if (el && Math.abs(s.y - (el.y + 1.5)) < 2.2) {
          this.callbacks.onDamageElemental(el.id, s.damage, s.x, s.y, s.z, s.vx, s.vz);
          remove = true;
        }
      }

      if (remove) {
        this.scene.remove(s.group);
        this.spears.splice(i, 1);
      }
    }
  }

  public dispose(): void {
    this.clearAll();
    for (const g of this.sharedGeos) g.dispose();
    for (const m of this.sharedMats) m.dispose();
  }
}
