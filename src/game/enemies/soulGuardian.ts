import * as THREE from 'three';
import { sampleTerrainFull } from '../terrainMath';
import { Damageable, DamageEvent } from '../interaction/damageable';
import { RegisteredWorldTarget } from '../interaction/interactionSystem';
import { getMagicRuinsNearBounds, MagicRuinData } from '../structures/magicRuins';
import { MAGIC_TYPE_BY_ID, MagicTypeDefinition, MagicTypeId } from '../structures/magicTypes';

const GUARDIAN_MAX_HP = 300;
const ORB_PLAYER_DAMAGE = 15;
const ORB_SPEED = 9.8;
const ORB_MAX_LIFE = 4.2;
const ORB_HIT_RADIUS = 1.12;

const AGGRO_RANGE = 25.0;
const DISENGAGE_RANGE = 32.0;
const RUIN_TETHER_RADIUS = 4.2;
const LOAD_RADIUS = 220;

const WINDUP_DURATION = 0.50;
const RELEASE_DURATION = 0.24;
const RECOVER_DURATION = 0.44;
const ATTACK_COOLDOWN = 2.35;
const INITIAL_WAKE_DELAY = 1.55;
const DEATH_RECOIL_END = 0.38;
const DEATH_TOTAL_DURATION = 1.85;

type GuardianState = 'idle' | 'engaged' | 'windup' | 'release' | 'recover' | 'dead';

export type OrbPlayerOutcome = 'hit' | 'blocked' | 'parried' | 'broken';

export interface SoulGuardianCallbacks {
  onDamagePlayer: (amount: number, dirX: number, dirZ: number, unblockable: boolean) => OrbPlayerOutcome;
  onRegisterTarget: (target: RegisteredWorldTarget) => void;
  onUnregisterTarget: (id: number) => void;
  onOrbLaunch: () => void;
  onGuardianHit: (strength: number) => void;
  onGuardianDeath: () => void;
  onPlayerImpact: () => void;
  onRuinDefeated?: (ruin: MagicRuinData) => void;
  onEnemyParalysed?: () => void;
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

/** Smooth weathered dark slate-cloth texture for the Soul Guardian's hood, robe, and claws. */
function createGuardianArmorTextures(): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  dispose: () => void;
} {
  const s = 256;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#3c434c';
  ctx.fillRect(0, 0, s, s);

  const bc = document.createElement('canvas');
  bc.width = s;
  bc.height = s;
  const bctx = bc.getContext('2d')!;
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, s, s);

  const rng = makeRng(441923);
  for (let i = 0; i < 95; i++) {
    const x = rng() * s;
    const y = rng() * s;
    const r = 16 + rng() * 34;
    const lum = 54 + Math.floor((rng() - 0.5) * 28);
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(${lum},${lum + 5},${lum + 10},0.22)`);
    g.addColorStop(1, `rgba(${lum},${lum + 5},${lum + 10},0)`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();

    const bv = 128 + Math.floor((rng() - 0.5) * 38);
    const bg = bctx.createRadialGradient(x, y, 0, x, y, r);
    bg.addColorStop(0, `rgba(${bv},${bv},${bv},0.16)`);
    bg.addColorStop(1, `rgba(${bv},${bv},${bv},0)`);
    bctx.fillStyle = bg;
    bctx.beginPath();
    bctx.arc(x, y, r, 0, Math.PI * 2);
    bctx.fill();
  }

  // Subtle vertical cloth/plate striations
  for (let i = 0; i < 28; i++) {
    const x = rng() * s;
    ctx.fillStyle = rng() > 0.5 ? 'rgba(92,102,114,0.08)' : 'rgba(20,24,29,0.12)';
    ctx.fillRect(x, 0, 2 + rng() * 5, s);
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.needsUpdate = true;

  const bumpMap = new THREE.CanvasTexture(bc);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.needsUpdate = true;

  return {
    map,
    bumpMap,
    dispose: () => {
      map.dispose();
      bumpMap.dispose();
    },
  };
}

/** Soft flame/soul wisp sprite texture tinted by vertex/material color. */
function createSoulWispTexture(): THREE.CanvasTexture {
  const s = 128;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(s * 0.5, s * 0.5, 2, s * 0.5, s * 0.5, s * 0.48);
  g.addColorStop(0, 'rgba(255,255,255,1.0)');
  g.addColorStop(0.28, 'rgba(255,255,255,0.72)');
  g.addColorStop(0.62, 'rgba(255,255,255,0.22)');
  g.addColorStop(1, 'rgba(255,255,255,0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Tall wispy spectral energy plume texture hanging down from inside the tattered cloak. */
function createSoulTailTexture(): THREE.CanvasTexture {
  const w = 128;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);

  // Soft vertical teardrop flame core
  const g = ctx.createRadialGradient(w * 0.5, h * 0.28, 6, w * 0.5, h * 0.46, w * 0.58);
  g.addColorStop(0, 'rgba(255,255,255,0.95)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.60)');
  g.addColorStop(0.75, 'rgba(255,255,255,0.16)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(w * 0.5, 6);
  ctx.bezierCurveTo(w * 0.92, h * 0.25, w * 0.85, h * 0.72, w * 0.5, h * 0.96);
  ctx.bezierCurveTo(w * 0.15, h * 0.72, w * 0.08, h * 0.25, w * 0.5, 6);
  ctx.fill();

  // Secondary wispy tendrils
  ctx.strokeStyle = 'rgba(255,255,255,0.45)';
  ctx.lineWidth = 9;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(w * 0.35, h * 0.28);
  ctx.quadraticCurveTo(w * 0.16, h * 0.58, w * 0.32, h * 0.86);
  ctx.moveTo(w * 0.65, h * 0.30);
  ctx.quadraticCurveTo(w * 0.84, h * 0.60, w * 0.68, h * 0.88);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Build a sculpted tattered angular robe strip pointing downward (pivot at top). */
function buildTatteredFinGeo(
  topW: number,
  midW: number,
  len: number,
  thickness: number,
  curveBack: number,
  skewX: number,
): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-topW * 0.5, 0);
  shape.lineTo(topW * 0.5, 0);
  shape.lineTo(midW * 0.5 + skewX * 0.35, -len * 0.56);
  shape.lineTo(midW * 0.22 + skewX * 0.75, -len * 0.82);
  shape.lineTo(skewX, -len);
  shape.lineTo(-midW * 0.26 + skewX * 0.65, -len * 0.78);
  shape.lineTo(-midW * 0.5 + skewX * 0.25, -len * 0.54);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: 0.018,
    bevelSize: 0.014,
    bevelSegments: 1,
  });
  geo.translate(0, 0, -thickness * 0.5);

  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const t = Math.max(0, Math.min(1, -y / Math.max(0.1, len)));
    pos.setZ(i, pos.getZ(i) + curveBack * t * t);
  }
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

/** Build a sculpted pointed armored cowl hood with shadowy interior recess. */
function buildHoodGeo(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0.52);        // sharp hood peak
  shape.lineTo(0.36, 0.08);
  shape.lineTo(0.42, -0.24);
  shape.lineTo(0.28, -0.34);
  shape.lineTo(-0.28, -0.34);
  shape.lineTo(-0.42, -0.24);
  shape.lineTo(-0.36, 0.08);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.56,
    bevelEnabled: true,
    bevelThickness: 0.06,
    bevelSize: 0.05,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -0.28);

  // Pull peak slightly forward and taper back into a draped cowl tail
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const z = pos.getZ(i);
    if (y > 0.25) {
      const t = (y - 0.25) / 0.30;
      pos.setZ(i, z + (z >= 0 ? t * 0.16 : -t * 0.24));
    }
    if (z < -0.15) {
      const bt = (-z - 0.15) / 0.20;
      pos.setX(i, pos.getX(i) * (1 - bt * 0.24));
      pos.setY(i, y - bt * 0.06);
    }
  }
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

/** Build a sharp angled shoulder pauldron blade matching the reference silhouette. */
function buildPauldronGeo(side: 1 | -1): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0.24);
  shape.lineTo(side * 0.62, 0.16);
  shape.lineTo(side * 0.72, -0.06);
  shape.lineTo(side * 0.34, -0.24);
  shape.lineTo(0, -0.12);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.44,
    bevelEnabled: true,
    bevelThickness: 0.045,
    bevelSize: 0.035,
    bevelSegments: 1,
  });
  geo.translate(0, 0, -0.22);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

/** Build an articulated dark clawed gauntleted hand (palm + thumb + 3 curved claws). */
function buildClawedHandGroup(
  side: 1 | -1,
  armorMat: THREE.MeshStandardMaterial,
  wispTex: THREE.CanvasTexture,
  schoolDef: MagicTypeDefinition,
  geometriesOut: THREE.BufferGeometry[],
): { group: THREE.Group; auraSprite: THREE.Sprite } {
  const g = new THREE.Group();

  // Armored wrist cuff
  const cuffGeo = new THREE.CylinderGeometry(0.15, 0.17, 0.18, 6);
  cuffGeo.rotateX(Math.PI / 2);
  geometriesOut.push(cuffGeo);
  const cuff = new THREE.Mesh(cuffGeo, armorMat);
  cuff.position.set(0, 0, -0.16);
  cuff.castShadow = true;
  g.add(cuff);

  // Palm block
  const palmGeo = new THREE.BoxGeometry(0.28, 0.20, 0.28);
  geometriesOut.push(palmGeo);
  const palm = new THREE.Mesh(palmGeo, armorMat);
  palm.position.set(0, 0.02, 0.02);
  palm.castShadow = true;
  g.add(palm);

  // 3 menacing curved claws
  const clawSegGeo = new THREE.BoxGeometry(0.068, 0.072, 0.16);
  const clawTipGeo = new THREE.ConeGeometry(0.045, 0.17, 5);
  clawTipGeo.rotateX(Math.PI / 2);
  geometriesOut.push(clawSegGeo, clawTipGeo);

  const offsets = [-0.105, 0, 0.105];
  for (let i = 0; i < 3; i++) {
    const f = new THREE.Group();
    f.position.set(offsets[i], 0.055, 0.14);
    f.rotation.set(0.32 + (i === 1 ? -0.06 : 0.04), offsets[i] * 1.4, 0);

    const seg = new THREE.Mesh(clawSegGeo, armorMat);
    seg.position.set(0, 0, 0.07);
    seg.castShadow = true;
    f.add(seg);

    const tipGroup = new THREE.Group();
    tipGroup.position.set(0, 0, 0.14);
    tipGroup.rotation.x = 0.62; // curled menacingly inward
    const tip = new THREE.Mesh(clawTipGeo, armorMat);
    tip.position.set(0, 0, 0.08);
    tip.castShadow = true;
    tipGroup.add(tip);
    f.add(tipGroup);

    g.add(f);
  }

  // Opposable thumb claw
  const thumb = new THREE.Group();
  thumb.position.set(-side * 0.15, -0.04, 0.06);
  thumb.rotation.set(0.28, -side * 0.72, -side * 0.35);
  const tSeg = new THREE.Mesh(clawSegGeo, armorMat);
  tSeg.scale.set(0.95, 0.95, 0.85);
  tSeg.position.set(0, 0, 0.06);
  thumb.add(tSeg);
  const tTip = new THREE.Mesh(clawTipGeo, armorMat);
  tTip.position.set(0, -0.04, 0.16);
  tTip.rotation.x = 0.55;
  thumb.add(tTip);
  g.add(thumb);

  // Soft wispy school-colored energy aura hugging the detached hand
  const auraMat = new THREE.SpriteMaterial({
    map: wispTex,
    color: schoolDef.colorHex,
    transparent: true,
    opacity: 0.52,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const auraSprite = new THREE.Sprite(auraMat);
  auraSprite.scale.set(0.86, 0.86, 1);
  auraSprite.position.set(0, 0.02, 0.08);
  g.add(auraSprite);

  return { group: g, auraSprite };
}

interface ShardDebris {
  mesh: THREE.Object3D;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  origScale: THREE.Vector3;
}

interface SoulParticle {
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

interface ActiveEnergyOrb {
  group: THREE.Group;
  coreMat: THREE.MeshBasicMaterial;
  haloMat: THREE.MeshBasicMaterial;
  spriteMat: THREE.SpriteMaterial;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  colorHex: string;
  schoolType: MagicTypeId;
  unblockable: boolean;
  reflected: boolean;
  ownerEntityId: number;
}

interface GuardianInstance {
  ruin: MagicRuinData;
  entityId: number;
  school: MagicTypeDefinition;
  damageable: Damageable;
  target: RegisteredWorldTarget;

  root: THREE.Group;
  bodyGroup: THREE.Group;
  hoodGroup: THREE.Group;
  torsoGroup: THREE.Group;
  leftHand: THREE.Group;
  rightHand: THREE.Group;
  leftAura: THREE.Sprite;
  rightAura: THREE.Sprite;
  crystalMesh: THREE.Mesh;
  soulTail: THREE.Group;
  shardRing: THREE.Group;
  shardMeshes: THREE.Mesh[];
  cloakFins: THREE.Mesh[];
  chargeOrb: THREE.Group;
  hpBarGroup: THREE.Group;
  hpFillMesh: THREE.Mesh;
  hpFillMat: THREE.MeshBasicMaterial;

  armorMat: THREE.MeshStandardMaterial;
  glowMat: THREE.MeshBasicMaterial;
  eyeMat: THREE.MeshBasicMaterial;
  tailMat: THREE.MeshBasicMaterial;
  localGeos: THREE.BufferGeometry[];
  localMats: THREE.Material[];

  worldX: number;
  worldY: number;
  worldZ: number;
  yaw: number;
  phase: number;

  state: GuardianState;
  stateTimer: number;
  cooldownTimer: number;
  wakeDelay: number;
  attackHand: 1 | -1; // 1 = right, -1 = left
  firedThisCast: boolean;
  hitFlashTimer: number;
  recoilTilt: number;
  shotsFired: number;
  paralyseTimer: number;
  shockedTimer: number;
  consecutiveShockHits: number;
  shockDecayTimer: number;
  sparkAccum: number;

  deathTimer: number;
  deathDebris: ShardDebris[];
  deathFinished: boolean;
  debrisInit: boolean;
}

const _tmpVec = new THREE.Vector3();

/**
 * Manages procedural Soul Guardian enemies spawned at Magic Ruins across the world.
 * Each guardian matches its ruin's magic color, floats idle when the player is far,
 * fires glowing energy orbs (-15 HP) when close, takes magic damage (150 HP),
 * and plays full casting & shatter-dissolve death animations.
 */
export class SoulGuardianSystem {
  private readonly scene: THREE.Scene;
  private readonly callbacks: SoulGuardianCallbacks;
  private readonly armorTex: { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture; dispose: () => void };
  private readonly wispTex: THREE.CanvasTexture;
  private readonly tailTex: THREE.CanvasTexture;

  private readonly guardians = new Map<number, GuardianInstance>();
  private readonly defeatedRuinIds = new Set<number>();
  private readonly orbs: ActiveEnergyOrb[] = [];
  private readonly orbCoreGeo: THREE.SphereGeometry;
  private readonly orbHaloGeo: THREE.SphereGeometry;
  private readonly hpBgGeo: THREE.PlaneGeometry;
  private readonly hpFillGeo: THREE.PlaneGeometry;
  private readonly hpBgMat: THREE.MeshBasicMaterial;
  private readonly particles: SoulParticle[] = [];

  private seedHash: number;
  private lastScanX = Number.NaN;
  private lastScanZ = Number.NaN;
  private lastOriginX = 0;
  private lastOriginZ = 0;
  private nextEntityId = 10000;

  constructor(
    scene: THREE.Scene,
    seedHash: number,
    callbacks: SoulGuardianCallbacks,
  ) {
    this.scene = scene;
    this.seedHash = seedHash;
    this.callbacks = callbacks;

    this.armorTex = createGuardianArmorTextures();
    this.wispTex = createSoulWispTexture();
    this.tailTex = createSoulTailTexture();

    this.orbCoreGeo = new THREE.SphereGeometry(0.24, 14, 12);
    this.orbHaloGeo = new THREE.SphereGeometry(0.36, 14, 12);

    this.hpBgGeo = new THREE.PlaneGeometry(1.18, 0.14);
    this.hpFillGeo = new THREE.PlaneGeometry(1.08, 0.08);
    this.hpFillGeo.translate(0.54, 0, 0); // anchor left edge at x = 0 for clean scale.x
    this.hpBgMat = new THREE.MeshBasicMaterial({
      color: '#11161c',
      transparent: true,
      opacity: 0.72,
      depthTest: true,
    });

    // Lightweight pooled soul spark/wisp sprites for hits, orb impacts, and death bursts
    for (let i = 0; i < 64; i++) {
      const mat = new THREE.SpriteMaterial({
        map: this.wispTex,
        color: '#ffffff',
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      this.scene.add(sprite);
      this.particles.push({
        sprite,
        active: false,
        x: 0, y: 0, z: 0,
        vx: 0, vy: 0, vz: 0,
        age: 0, maxAge: 0.6,
        startScale: 0.3, endScale: 0.9,
      });
    }
  }

  public resetSeed(seedHash: number): void {
    this.seedHash = seedHash;
    this.defeatedRuinIds.clear();
    this.clearGuardians();
    this.clearOrbs();
    for (const p of this.particles) {
      p.active = false;
      p.sprite.visible = false;
    }
    this.lastScanX = Number.NaN;
    this.lastScanZ = Number.NaN;
  }

  public getDefeatedRuinIds(): number[] {
    return Array.from(this.defeatedRuinIds);
  }

  public setDefeatedRuinIds(ids: readonly number[]): void {
    this.defeatedRuinIds.clear();
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i];
      if (!Number.isFinite(id)) continue;
      this.defeatedRuinIds.add(id);
      const existing = this.guardians.get(id);
      if (existing) {
        this.callbacks.onUnregisterTarget(existing.entityId);
        this.scene.remove(existing.root);
        for (const geo of existing.localGeos) geo.dispose();
        for (const mat of existing.localMats) mat.dispose();
        this.guardians.delete(id);
      }
    }
    this.lastScanX = Number.NaN;
    this.lastScanZ = Number.NaN;
  }

  private clearOrbs(): void {
    for (const o of this.orbs) {
      this.scene.remove(o.group);
      o.coreMat.dispose();
      o.haloMat.dispose();
      o.spriteMat.dispose();
    }
    this.orbs.length = 0;
  }

  private clearGuardians(): void {
    for (const g of this.guardians.values()) {
      this.callbacks.onUnregisterTarget(g.entityId);
      this.scene.remove(g.root);
      for (const geo of g.localGeos) geo.dispose();
      for (const mat of g.localMats) mat.dispose();
    }
    this.guardians.clear();
  }

  private spawnSoulBurst(
    gx: number,
    gy: number,
    gz: number,
    count: number,
    colorHex: string,
    speed: number,
    originX: number,
    originZ: number,
    sizeScale = 1.0,
  ): void {
    let spawned = 0;
    for (let i = 0; i < this.particles.length && spawned < count; i++) {
      const p = this.particles[i];
      if (p.active) continue;
      p.active = true;
      p.age = 0;
      p.maxAge = 0.42 + ((i * 37) % 100) * 0.0045;
      p.x = gx;
      p.y = gy;
      p.z = gz;
      const a = (spawned / Math.max(1, count)) * Math.PI * 2 + (i * 0.41);
      const elev = 0.2 + (((i * 19) % 10) * 0.09);
      const sp = speed * (0.65 + ((i * 13) % 10) * 0.07);
      p.vx = Math.cos(a) * sp;
      p.vy = elev * sp + 0.8;
      p.vz = Math.sin(a) * sp;
      p.startScale = 0.34 * sizeScale;
      p.endScale = 0.95 * sizeScale;
      p.sprite.material.color.set(colorHex);
      p.sprite.material.opacity = 0.88;
      p.sprite.position.set(gx - originX, gy, gz - originZ);
      p.sprite.scale.setScalar(p.startScale);
      p.sprite.visible = true;
      spawned++;
    }
  }

  private buildGuardian(ruin: MagicRuinData, originX: number, originZ: number): GuardianInstance {
    const school = MAGIC_TYPE_BY_ID[ruin.magicType];
    const entityId = this.nextEntityId++;
    const localGeos: THREE.BufferGeometry[] = [];
    const localMats: THREE.Material[] = [];

    const armorMat = new THREE.MeshStandardMaterial({
      color: '#464e57',
      map: this.armorTex.map,
      bumpMap: this.armorTex.bumpMap,
      bumpScale: 0.025,
      roughness: 0.78,
      metalness: 0.14,
      side: THREE.DoubleSide,
    });
    const voidMat = new THREE.MeshStandardMaterial({
      color: '#10141a',
      roughness: 0.96,
      metalness: 0.0,
    });
    const glowMat = new THREE.MeshBasicMaterial({
      color: school.coreHex,
    });
    const eyeMat = new THREE.MeshBasicMaterial({
      color: school.coreHex,
    });
    const tailMat = new THREE.MeshBasicMaterial({
      map: this.tailTex,
      color: school.colorHex,
      transparent: true,
      opacity: 0.82,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    localMats.push(armorMat, voidMat, glowMat, eyeMat, tailMat);

    const root = new THREE.Group();
    const bodyGroup = new THREE.Group();
    root.add(bodyGroup);

    const torsoGroup = new THREE.Group();
    torsoGroup.position.set(0, 0.45, 0);
    bodyGroup.add(torsoGroup);

    // Core dark chest block
    const chestGeo = new THREE.CylinderGeometry(0.42, 0.28, 0.78, 6);
    localGeos.push(chestGeo);
    const chestMesh = new THREE.Mesh(chestGeo, armorMat);
    chestMesh.castShadow = true;
    torsoGroup.add(chestMesh);

    // Broad armored shoulder mantle & sharp pauldrons
    const mantleGeo = new THREE.CylinderGeometry(0.56, 0.42, 0.30, 6);
    localGeos.push(mantleGeo);
    const mantleMesh = new THREE.Mesh(mantleGeo, armorMat);
    mantleMesh.position.set(0, 0.32, 0);
    mantleMesh.castShadow = true;
    torsoGroup.add(mantleMesh);

    const pLeftGeo = buildPauldronGeo(-1);
    const pRightGeo = buildPauldronGeo(1);
    localGeos.push(pLeftGeo, pRightGeo);

    const leftPauldron = new THREE.Mesh(pLeftGeo, armorMat);
    leftPauldron.position.set(-0.22, 0.36, 0.04);
    leftPauldron.rotation.set(0.08, -0.14, 0.14);
    leftPauldron.castShadow = true;
    torsoGroup.add(leftPauldron);

    const rightPauldron = new THREE.Mesh(pRightGeo, armorMat);
    rightPauldron.position.set(0.22, 0.36, 0.04);
    rightPauldron.rotation.set(0.08, 0.14, -0.14);
    rightPauldron.castShadow = true;
    torsoGroup.add(rightPauldron);

    // Glowing diamond soul crystal embedded on chest
    const crystalGeo = new THREE.OctahedronGeometry(0.18, 0);
    crystalGeo.scale(0.85, 1.38, 0.55);
    localGeos.push(crystalGeo);
    const crystalMesh = new THREE.Mesh(crystalGeo, glowMat);
    crystalMesh.position.set(0, 0.12, 0.35);
    torsoGroup.add(crystalMesh);

    // Pointed hood + shadowed void face + glowing twin eyes
    const hoodGroup = new THREE.Group();
    hoodGroup.position.set(0, 0.62, 0.02);
    torsoGroup.add(hoodGroup);

    const hoodGeo = buildHoodGeo();
    localGeos.push(hoodGeo);
    const hoodMesh = new THREE.Mesh(hoodGeo, armorMat);
    hoodMesh.castShadow = true;
    hoodGroup.add(hoodMesh);

    const voidGeo = new THREE.BoxGeometry(0.46, 0.44, 0.24);
    localGeos.push(voidGeo);
    const voidMesh = new THREE.Mesh(voidGeo, voidMat);
    voidMesh.position.set(0, -0.05, 0.22);
    hoodGroup.add(voidMesh);

    // Glowing slanted spectral eyes + tiny inverted nasal glow
    const eyeGeo = new THREE.ConeGeometry(0.068, 0.15, 3);
    eyeGeo.scale(1.0, 0.65, 0.4);
    localGeos.push(eyeGeo);
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(eyeGeo, eyeMat);
      eye.position.set(side * 0.11, -0.02, 0.355);
      eye.rotation.z = side * 2.1;
      hoodGroup.add(eye);
    }
    const noseGeo = new THREE.OctahedronGeometry(0.036, 0);
    localGeos.push(noseGeo);
    const nose = new THREE.Mesh(noseGeo, eyeMat);
    nose.position.set(0, -0.13, 0.355);
    hoodGroup.add(nose);

    // Layered tattered angular robe/cloak strips hanging downward around torso
    const cloakFins: THREE.Mesh[] = [];
    const finSpecs = [
      // Front flanking strips (leave glowing soul energy gap in front center!)
      { a: -0.45, r: 0.30, w1: 0.26, w2: 0.30, len: 1.18, back: 0.14, skew: -0.16, tiltX: -0.08 },
      { a: 0.45, r: 0.30, w1: 0.26, w2: 0.30, len: 1.14, back: 0.14, skew: 0.16, tiltX: -0.08 },
      // Wide flaring side strips
      { a: -1.18, r: 0.33, w1: 0.32, w2: 0.42, len: 1.38, back: 0.26, skew: -0.34, tiltX: 0.08 },
      { a: 1.18, r: 0.33, w1: 0.32, w2: 0.42, len: 1.34, back: 0.26, skew: 0.34, tiltX: 0.08 },
      // Side-back sweeping fins
      { a: -2.05, r: 0.32, w1: 0.34, w2: 0.44, len: 1.46, back: 0.22, skew: -0.22, tiltX: 0.12 },
      { a: 2.05, r: 0.32, w1: 0.34, w2: 0.44, len: 1.42, back: 0.22, skew: 0.22, tiltX: 0.12 },
      // Long draped back cape tails (matching bottom-right reference back view)
      { a: -2.68, r: 0.29, w1: 0.34, w2: 0.40, len: 1.54, back: 0.18, skew: -0.12, tiltX: 0.14 },
      { a: 2.68, r: 0.29, w1: 0.34, w2: 0.40, len: 1.52, back: 0.18, skew: 0.12, tiltX: 0.14 },
      { a: Math.PI, r: 0.32, w1: 0.42, w2: 0.50, len: 1.62, back: 0.20, skew: 0.04, tiltX: 0.15 },
    ];
    for (let i = 0; i < finSpecs.length; i++) {
      const fs = finSpecs[i];
      const fg = buildTatteredFinGeo(fs.w1, fs.w2, fs.len, 0.065, fs.back, fs.skew);
      localGeos.push(fg);
      const fm = new THREE.Mesh(fg, armorMat);
      fm.position.set(Math.sin(fs.a) * fs.r, 0.02, Math.cos(fs.a) * fs.r);
      fm.rotation.set(fs.tiltX, fs.a, 0, 'YXZ');
      fm.castShadow = true;
      torsoGroup.add(fm);
      cloakFins.push(fm);
    }

    // Inner glowing soul energy plume fading downward inside the robe
    const soulTail = new THREE.Group();
    soulTail.position.set(0, -0.58, 0);
    const tailPlaneGeo = new THREE.PlaneGeometry(0.95, 1.95);
    localGeos.push(tailPlaneGeo);
    for (let i = 0; i < 2; i++) {
      const tp = new THREE.Mesh(tailPlaneGeo, tailMat);
      tp.rotation.y = i * (Math.PI * 0.5);
      soulTail.add(tp);
    }
    torsoGroup.add(soulTail);

    // Detached floating clawed hands (matching wizard hands & reference image)
    const leftBuilt = buildClawedHandGroup(-1, armorMat, this.wispTex, school, localGeos);
    const rightBuilt = buildClawedHandGroup(1, armorMat, this.wispTex, school, localGeos);
    localMats.push(leftBuilt.auraSprite.material, rightBuilt.auraSprite.material);
    leftBuilt.group.position.set(-1.12, 0.56, 0.46);
    rightBuilt.group.position.set(1.12, 0.56, 0.46);
    bodyGroup.add(leftBuilt.group, rightBuilt.group);

    // Orbiting dark slate floating rock shards below & flanking the robe
    const shardRing = new THREE.Group();
    shardRing.position.set(0, -0.45, 0);
    root.add(shardRing);
    const shardMeshes: THREE.Mesh[] = [];
    const shardGeo = new THREE.DodecahedronGeometry(0.14, 0);
    localGeos.push(shardGeo);
    const shardSpecs = [
      { a: 0.4, r: 0.72, y: -0.15, sx: 0.9, sy: 1.5, sz: 0.8 },
      { a: 2.3, r: 0.82, y: 0.08, sx: 1.1, sy: 1.6, sz: 0.9 },
      { a: 4.1, r: 0.68, y: -0.35, sx: 0.8, sy: 1.4, sz: 0.8 },
      { a: 5.5, r: 0.55, y: -0.58, sx: 0.95, sy: 1.3, sz: 0.8 },
      { a: 1.4, r: 0.34, y: -0.78, sx: 0.75, sy: 1.15, sz: 0.7 },
      { a: 3.3, r: 0.28, y: -0.96, sx: 0.65, sy: 1.05, sz: 0.65 },
      { a: 4.9, r: 0.92, y: 0.32, sx: 0.85, sy: 1.4, sz: 0.7 },
    ];
    for (let i = 0; i < shardSpecs.length; i++) {
      const ss = shardSpecs[i];
      const sm = new THREE.Mesh(shardGeo, armorMat);
      sm.position.set(Math.cos(ss.a) * ss.r, ss.y, Math.sin(ss.a) * ss.r);
      sm.scale.set(ss.sx, ss.sy, ss.sz);
      sm.rotation.set(i * 0.7, i * 1.1, i * 0.4);
      sm.castShadow = true;
      shardRing.add(sm);
      shardMeshes.push(sm);
    }

    // Charging orb preview held at the casting hand during attack wind-up
    const chargeOrb = new THREE.Group();
    const cCoreMat = new THREE.MeshBasicMaterial({ color: school.deepHex });
    const cHaloMat = new THREE.MeshBasicMaterial({
      color: school.colorHex,
      transparent: true,
      opacity: 0.56,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const cSpMat = new THREE.SpriteMaterial({
      map: this.wispTex,
      color: school.coreHex,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    localMats.push(cCoreMat, cHaloMat, cSpMat);
    chargeOrb.add(new THREE.Mesh(this.orbCoreGeo, cCoreMat));
    chargeOrb.add(new THREE.Mesh(this.orbHaloGeo, cHaloMat));
    const cSp = new THREE.Sprite(cSpMat);
    cSp.scale.set(1.25, 1.25, 1);
    chargeOrb.add(cSp);
    chargeOrb.visible = false;
    root.add(chargeOrb);

    // Subtle world-space HP bar (shown when engaged or damaged)
    const hpBarGroup = new THREE.Group();
    hpBarGroup.position.set(0, 2.02, 0);
    const hpBg = new THREE.Mesh(this.hpBgGeo, this.hpBgMat);
    hpBarGroup.add(hpBg);
    const hpFillMat = new THREE.MeshBasicMaterial({
      color: school.colorHex,
      depthTest: true,
    });
    localMats.push(hpFillMat);
    const hpFillMesh = new THREE.Mesh(this.hpFillGeo, hpFillMat);
    hpFillMesh.position.set(-0.54, 0, 0.01);
    hpBarGroup.add(hpFillMesh);
    hpBarGroup.visible = false;
    root.add(hpBarGroup);

    const worldX = ruin.x;
    const worldY = ruin.platformY + 1.55;
    const worldZ = ruin.z;
    root.position.set(worldX - originX, worldY, worldZ - originZ);
    // Idle facing matches ruin opening so it greets the player dramatically
    const initYaw = ruin.rotationY + Math.PI;
    root.rotation.y = initYaw;
    this.scene.add(root);

    let inst!: GuardianInstance;
    const damageable: Damageable = {
      id: entityId,
      kind: 'enemy',
      maxHealth: GUARDIAN_MAX_HP,
      health: GUARDIAN_MAX_HP,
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
        inst.recoilTilt = Math.min(0.45, inst.recoilTilt + 0.24);
        this.spawnSoulBurst(
          event.hitX,
          event.hitY,
          event.hitZ,
          8,
          school.coreHex,
          4.2,
          this.lastOriginX,
          this.lastOriginZ,
          0.95,
        );
        this.callbacks.onGuardianHit(Math.min(1, 0.55 + event.amount / 45));

        if (damageable.health <= 0) {
          this.triggerDeath(inst);
        } else if (inst.state === 'idle') {
          inst.state = 'engaged';
          inst.wakeDelay = 0.4;
        }
        return dealt;
      },
    };

    const target: RegisteredWorldTarget = {
      damageable,
      getPosition: (out: THREE.Vector3) => out.set(inst.worldX, inst.worldY - 1.15, inst.worldZ),
      radius: 0.95,
      height: 2.55,
    };

    inst = {
      ruin,
      entityId,
      school,
      damageable,
      target,
      root,
      bodyGroup,
      hoodGroup,
      torsoGroup,
      leftHand: leftBuilt.group,
      rightHand: rightBuilt.group,
      leftAura: leftBuilt.auraSprite,
      rightAura: rightBuilt.auraSprite,
      crystalMesh,
      soulTail,
      shardRing,
      shardMeshes,
      cloakFins,
      chargeOrb,
      hpBarGroup,
      hpFillMesh,
      hpFillMat,
      armorMat,
      glowMat,
      eyeMat,
      tailMat,
      localGeos,
      localMats,
      worldX,
      worldY,
      worldZ,
      yaw: initYaw,
      phase: (ruin.id % 628) * 0.01,
      state: 'idle',
      stateTimer: 0,
      cooldownTimer: 0,
      wakeDelay: INITIAL_WAKE_DELAY,
      attackHand: 1,
      firedThisCast: false,
      hitFlashTimer: 0,
      recoilTilt: 0,
      shotsFired: 0,
      paralyseTimer: 0,
      shockedTimer: 0,
      consecutiveShockHits: 0,
      shockDecayTimer: 0,
      sparkAccum: 0,
      deathTimer: 0,
      deathDebris: [],
      deathFinished: false,
      debrisInit: false,
    };

    this.callbacks.onRegisterTarget(target);
    return inst;
  }

  private triggerDeath(g: GuardianInstance): void {
    g.state = 'dead';
    g.deathTimer = 0;
    g.chargeOrb.visible = false;
    g.hpBarGroup.visible = false;
    this.defeatedRuinIds.add(g.ruin.id);
    this.callbacks.onUnregisterTarget(g.entityId);
    this.callbacks.onGuardianDeath();
    this.callbacks.onRuinDefeated?.(g.ruin);
    this.spawnSoulBurst(
      g.worldX,
      g.worldY + 0.3,
      g.worldZ,
      18,
      g.school.coreHex,
      5.2,
      this.lastOriginX,
      this.lastOriginZ,
      1.35,
    );
  }

  private initDeathDebris(g: GuardianInstance): void {
    if (g.debrisInit) return;
    g.debrisInit = true;
    const parts: THREE.Object3D[] = [
      g.hoodGroup,
      g.leftHand,
      g.rightHand,
      g.crystalMesh,
      ...g.cloakFins,
      ...g.shardMeshes,
    ];
    for (let i = 0; i < parts.length; i++) {
      const m = parts[i];
      const ang = (i / parts.length) * Math.PI * 2 + g.phase;
      const spd = 2.0 + ((i * 19) % 10) * 0.32;
      g.deathDebris.push({
        mesh: m,
        vx: Math.cos(ang) * spd,
        vy: 1.8 + ((i * 11) % 7) * 0.48,
        vz: Math.sin(ang) * spd,
        rx: (((i * 23) % 11) - 5) * 0.9,
        ry: (((i * 17) % 11) - 5) * 0.9,
        rz: (((i * 29) % 11) - 5) * 0.9,
        origScale: m.scale.clone(),
      });
    }
    this.spawnSoulBurst(
      g.worldX,
      g.worldY + 0.25,
      g.worldZ,
      20,
      g.school.colorHex,
      6.4,
      this.lastOriginX,
      this.lastOriginZ,
      1.55,
    );
  }

  private fireOrb(
    g: GuardianInstance,
    launchX: number,
    launchY: number,
    launchZ: number,
    playerGX: number,
    playerGY: number,
    playerGZ: number,
    originX: number,
    originZ: number,
  ): void {
    g.shotsFired++;
    const unblockable = g.shotsFired % 4 === 0;
    const coreColor = unblockable ? '#3a040a' : g.school.deepHex;
    const haloColor = unblockable ? '#ff3344' : g.school.colorHex;
    const spriteColor = unblockable ? '#ff9aa4' : g.school.coreHex;

    const coreMat = new THREE.MeshBasicMaterial({ color: coreColor });
    const haloMat = new THREE.MeshBasicMaterial({
      color: haloColor,
      transparent: true,
      opacity: unblockable ? 0.80 : 0.62,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const spriteMat = new THREE.SpriteMaterial({
      map: this.wispTex,
      color: spriteColor,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const grp = new THREE.Group();
    grp.add(new THREE.Mesh(this.orbCoreGeo, coreMat));
    grp.add(new THREE.Mesh(this.orbHaloGeo, haloMat));
    const sp = new THREE.Sprite(spriteMat);
    sp.scale.set(unblockable ? 1.78 : 1.42, unblockable ? 1.78 : 1.42, 1);
    grp.add(sp);
    if (unblockable) {
      grp.scale.setScalar(1.22);
    }
    grp.position.set(launchX - originX, launchY, launchZ - originZ);
    this.scene.add(grp);

    // Aim at player chest height at launch (fair & dodgeable)
    const tx = playerGX;
    const ty = playerGY - 0.35;
    const tz = playerGZ;
    let dx = tx - launchX;
    let dy = ty - launchY;
    let dz = tz - launchZ;
    const len = Math.hypot(dx, dy, dz) || 1;
    dx /= len;
    dy /= len;
    dz /= len;

    this.orbs.push({
      group: grp,
      coreMat,
      haloMat,
      spriteMat,
      x: launchX,
      y: launchY,
      z: launchZ,
      vx: dx * (unblockable ? ORB_SPEED * 0.92 : ORB_SPEED),
      vy: dy * (unblockable ? ORB_SPEED * 0.92 : ORB_SPEED),
      vz: dz * (unblockable ? ORB_SPEED * 0.92 : ORB_SPEED),
      age: 0,
      colorHex: haloColor,
      schoolType: g.school.id,
      unblockable,
      reflected: false,
      ownerEntityId: g.entityId,
    });

    this.spawnSoulBurst(launchX, launchY, launchZ, unblockable ? 10 : 6, spriteColor, unblockable ? 3.5 : 2.8, originX, originZ, unblockable ? 0.95 : 0.72);
    this.callbacks.onOrbLaunch();
  }

  /**
   * Registers a lightning spell hit against a guardian by entityId.
   * Tracks consecutive hits to trigger Paralysing Surge slowdown (when unlocked)
   * and returns whether the enemy is currently shocked (for Chain Lightning).
   */
  public registerLightningShock(entityId: number, allowParalyse: boolean, paralyseDur: number): { wasShocked: boolean; triggeredParalyse: boolean } {
    for (const g of this.guardians.values()) {
      if (g.entityId !== entityId || g.state === 'dead') continue;
      const wasShocked = g.shockedTimer > 0 || g.paralyseTimer > 0;
      g.shockedTimer = 1.65;
      g.shockDecayTimer = 1.8;
      g.consecutiveShockHits = Math.min(8, g.consecutiveShockHits + 1);

      let triggeredParalyse = false;
      if (allowParalyse) {
        const chance = Math.min(0.68, 0.24 + g.consecutiveShockHits * 0.08);
        const hash = Math.abs(Math.sin((g.consecutiveShockHits * 37.3 + g.damageable.health * 0.71) * 12.9898));
        if (hash < chance) {
          g.paralyseTimer = Math.max(g.paralyseTimer, paralyseDur);
          triggeredParalyse = true;
          this.callbacks.onEnemyParalysed?.();
          this.spawnSoulBurst(g.worldX, g.worldY + 0.5, g.worldZ, 10, '#6ce2ff', 4.0, this.lastOriginX, this.lastOriginZ, 0.9);
        }
      }
      return { wasShocked, triggeredParalyse };
    }
    return { wasShocked: false, triggeredParalyse: false };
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
    combatActive: boolean,
    playerCrouching = false,
  ): void {
    this.lastOriginX = originX;
    this.lastOriginZ = originZ;

    // 1. Stream Soul Guardians at nearby ruins
    if (
      Number.isNaN(this.lastScanX) ||
      Math.hypot(playerGX - this.lastScanX, playerGZ - this.lastScanZ) > 48
    ) {
      this.lastScanX = playerGX;
      this.lastScanZ = playerGZ;
      const nearby = getMagicRuinsNearBounds(
        playerGX - LOAD_RADIUS,
        playerGX + LOAD_RADIUS,
        playerGZ - LOAD_RADIUS,
        playerGZ + LOAD_RADIUS,
        this.seedHash,
      );
      const keepIds = new Set<number>();
      for (let i = 0; i < nearby.length; i++) {
        const r = nearby[i];
        if (this.defeatedRuinIds.has(r.id)) continue;
        keepIds.add(r.id);
        if (!this.guardians.has(r.id)) {
          this.guardians.set(r.id, this.buildGuardian(r, originX, originZ));
        }
      }
      for (const [id, g] of this.guardians) {
        if (!keepIds.has(id) && g.state !== 'dead') {
          this.callbacks.onUnregisterTarget(g.entityId);
          this.scene.remove(g.root);
          for (const geo of g.localGeos) geo.dispose();
          for (const mat of g.localMats) mat.dispose();
          this.guardians.delete(id);
        }
      }
    }

    // 2. Update each guardian AI & animation
    for (const [id, g] of this.guardians) {
      if (g.state === 'dead') {
        g.deathTimer += dt;
        const p = g.deathTimer / DEATH_TOTAL_DURATION;
        if (g.deathTimer < DEATH_RECOIL_END) {
          // Phase 1: dramatic hit freeze recoil + blinding glow flare
          const k = g.deathTimer / DEATH_RECOIL_END;
          g.bodyGroup.rotation.x = -0.58 * k;
          g.bodyGroup.position.y = k * 0.28;
          g.leftHand.position.set(-1.12 - k * 0.55, 0.56 + k * 0.35, 0.46 - k * 0.28);
          g.rightHand.position.set(1.12 + k * 0.55, 0.56 + k * 0.35, 0.46 - k * 0.28);
          g.glowMat.color.set('#ffffff');
          g.eyeMat.color.set('#ffffff');
          g.armorMat.emissive.set(g.school.colorHex);
          g.armorMat.emissiveIntensity = 0.8 + k * 1.4;
          g.soulTail.scale.setScalar(1 + k * 0.65);
        } else {
          // Phase 2: shatter outward & dissolve
          this.initDeathDebris(g);
          const fadeT = Math.min(1, (g.deathTimer - DEATH_RECOIL_END) / (DEATH_TOTAL_DURATION - DEATH_RECOIL_END));
          const remain = Math.max(0.001, 1 - fadeT * fadeT);
          g.soulTail.scale.set(1.25 * remain, 1.5 * remain, 1.25 * remain);
          g.tailMat.opacity = 0.85 * remain;
          g.armorMat.emissiveIntensity = 0.9 * remain;
          for (let i = 0; i < g.deathDebris.length; i++) {
            const d = g.deathDebris[i];
            d.vy -= 12.5 * dt;
            d.mesh.position.x += d.vx * dt;
            d.mesh.position.y += d.vy * dt;
            d.mesh.position.z += d.vz * dt;
            d.mesh.rotation.x += d.rx * dt;
            d.mesh.rotation.y += d.ry * dt;
            d.mesh.rotation.z += d.rz * dt;
            d.mesh.scale.copy(d.origScale).multiplyScalar(remain);
          }
        }
        g.root.position.set(g.worldX - originX, g.worldY, g.worldZ - originZ);

        if (p >= 1 && !g.deathFinished) {
          g.deathFinished = true;
          this.scene.remove(g.root);
          for (const geo of g.localGeos) geo.dispose();
          for (const mat of g.localMats) mat.dispose();
          this.guardians.delete(id);
        }
        continue;
      }

      const dxP = playerGX - g.worldX;
      const dzP = playerGZ - g.worldZ;
      const distToPlayer = Math.hypot(dxP, dzP);
      const bob = Math.sin(elapsed * 2.1 + g.phase) * 0.16;
      const sway = Math.sin(elapsed * 1.35 + g.phase) * 0.08;

      // Paralysis & shock status timers
      if (g.shockedTimer > 0) g.shockedTimer = Math.max(0, g.shockedTimer - dt);
      if (g.shockDecayTimer > 0) {
        g.shockDecayTimer = Math.max(0, g.shockDecayTimer - dt);
        if (g.shockDecayTimer <= 0) g.consecutiveShockHits = 0;
      }
      const isParalysed = g.paralyseTimer > 0;
      if (isParalysed) {
        g.paralyseTimer = Math.max(0, g.paralyseTimer - dt);
        g.sparkAccum -= dt;
        if (g.sparkAccum <= 0) {
          g.sparkAccum = 0.24;
          this.spawnSoulBurst(g.worldX, g.worldY + 0.35, g.worldZ, 3, '#7ce6ff', 2.4, originX, originZ, 0.55);
        }
      }
      const speedMult = isParalysed ? 0.30 : 1.0;
      const actionDt = dt * speedMult;

      // Hit flash & paralysis cyan shimmer
      if (g.hitFlashTimer > 0) {
        g.hitFlashTimer = Math.max(0, g.hitFlashTimer - dt);
        const ft = g.hitFlashTimer / 0.14;
        g.armorMat.emissive.set('#ffffff');
        g.armorMat.emissiveIntensity = ft * 1.35;
      } else if (isParalysed) {
        g.armorMat.emissive.set('#2fc6f6');
        g.armorMat.emissiveIntensity = 0.32 + Math.abs(Math.sin(elapsed * 28)) * 0.42;
      } else {
        g.armorMat.emissive.set('#000000');
        g.armorMat.emissiveIntensity = 0;
      }
      g.recoilTilt = THREE.MathUtils.damp(g.recoilTilt, 0, 10, dt);

      // Orbiting rock shards gently swirl (slowed while paralysed)
      g.shardRing.rotation.y += actionDt * (g.state === 'idle' ? 0.52 : 1.05);
      for (let i = 0; i < g.shardMeshes.length; i++) {
        g.shardMeshes[i].rotation.x += actionDt * 0.45;
        g.shardMeshes[i].position.y += Math.sin(elapsed * 2.4 + i + g.phase) * 0.0008;
      }

      // Gentle breathing pulse on glowing soul tail & hand auras
      const auraPulse = 0.85 + Math.sin(elapsed * 3.8 + g.phase) * 0.16;
      g.tailMat.opacity = 0.68 + 0.18 * auraPulse;
      g.leftAura.scale.setScalar(0.84 * auraPulse);
      g.rightAura.scale.setScalar(0.84 * auraPulse);

      if (g.cooldownTimer > 0) {
        g.cooldownTimer = Math.max(0, g.cooldownTimer - actionDt);
      }

      // State transitions
      const effectiveAggro = playerCrouching ? AGGRO_RANGE * 0.4 : AGGRO_RANGE;
      if (!combatActive) {
        if (g.state !== 'idle') g.state = 'idle';
      } else if (g.state === 'idle') {
        if (distToPlayer <= effectiveAggro) {
          g.state = 'engaged';
          g.wakeDelay = Math.min(g.wakeDelay, INITIAL_WAKE_DELAY);
        }
      } else if (g.state === 'engaged') {
        if (distToPlayer > DISENGAGE_RANGE) {
          g.state = 'idle';
          g.wakeDelay = INITIAL_WAKE_DELAY;
        } else {
          if (g.wakeDelay > 0) g.wakeDelay = Math.max(0, g.wakeDelay - actionDt);
          if (g.wakeDelay <= 0 && g.cooldownTimer <= 0 && distToPlayer <= effectiveAggro) {
            g.state = 'windup';
            g.stateTimer = 0;
            g.firedThisCast = false;
            g.attackHand = g.attackHand === 1 ? -1 : 1;
          }
        }
      } else if (g.state === 'windup') {
        g.stateTimer += actionDt;
        if (g.stateTimer >= WINDUP_DURATION) {
          g.state = 'release';
          g.stateTimer = 0;
        }
      } else if (g.state === 'release') {
        g.stateTimer += actionDt;
        if (!g.firedThisCast && g.stateTimer >= 0.05) {
          g.firedThisCast = true;
          const hand = g.attackHand === 1 ? g.rightHand : g.leftHand;
          hand.getWorldPosition(_tmpVec);
          const launchGX = _tmpVec.x + originX;
          const launchGY = _tmpVec.y;
          const launchGZ = _tmpVec.z + originZ;
          this.fireOrb(g, launchGX, launchGY, launchGZ, playerGX, playerGY, playerGZ, originX, originZ);
        }
        if (g.stateTimer >= RELEASE_DURATION) {
          g.state = 'recover';
          g.stateTimer = 0;
        }
      } else if (g.state === 'recover') {
        g.stateTimer += actionDt;
        if (g.stateTimer >= RECOVER_DURATION) {
          g.state = 'engaged';
          g.cooldownTimer = ATTACK_COOLDOWN;
        }
      }

      // Position & facing (slowed while paralysed)
      let targetX = g.ruin.x;
      let targetZ = g.ruin.z;
      let targetYaw = g.ruin.rotationY + Math.PI;
      if (g.state !== 'idle' && distToPlayer > 0.5) {
        const ndx = dxP / distToPlayer;
        const ndz = dzP / distToPlayer;
        const tether = Math.min(RUIN_TETHER_RADIUS, Math.max(0, distToPlayer - 5.5) * 0.45);
        targetX = g.ruin.x + ndx * tether;
        targetZ = g.ruin.z + ndz * tether;
        targetYaw = Math.atan2(dxP, dzP);
      }

      g.worldX = THREE.MathUtils.damp(g.worldX, targetX, (g.state === 'idle' ? 1.8 : 2.6) * speedMult, dt);
      g.worldZ = THREE.MathUtils.damp(g.worldZ, targetZ, (g.state === 'idle' ? 1.8 : 2.6) * speedMult, dt);
      g.worldY = g.ruin.platformY + 1.58 + bob;

      let yawDiff = targetYaw - g.yaw;
      while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
      while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
      g.yaw += yawDiff * (1 - Math.exp(-(g.state === 'idle' ? 1.6 : 5.2) * actionDt));

      const jitterX = isParalysed ? Math.sin(elapsed * 65 + g.phase) * 0.06 : 0;
      g.root.position.set(g.worldX - originX + jitterX, g.worldY, g.worldZ - originZ);
      g.root.rotation.y = g.yaw;

      // Pose hands, torso, and charging orb
      let bodyTwist = 0;
      let bodyLeanX = 0;
      let bodyPushZ = 0;
      let castHandFwd = 0.46;
      let castHandY = 0.56;
      let castHandX = 1.12;
      let offHandFwd = 0.46;
      let offHandY = 0.56;

      if (g.state === 'windup') {
        const t = Math.min(1, g.stateTimer / WINDUP_DURATION);
        const e = t * t;
        bodyTwist = -g.attackHand * 0.36 * e;
        bodyLeanX = -0.18 * e;
        castHandFwd = 0.46 - 0.35 * e;
        castHandY = 0.56 + 0.34 * e;
        castHandX = 1.12 + 0.24 * e;
        offHandFwd = 0.46 + 0.16 * e;
        offHandY = 0.56 - 0.14 * e;

        g.chargeOrb.visible = true;
        const hand = g.attackHand === 1 ? g.rightHand : g.leftHand;
        g.chargeOrb.position.set(hand.position.x, hand.position.y + 0.04, hand.position.z + 0.46);
        g.chargeOrb.scale.setScalar(0.18 + 0.92 * e);
      } else if (g.state === 'release') {
        const t = Math.min(1, g.stateTimer / RELEASE_DURATION);
        const lunge = Math.sin(t * Math.PI);
        bodyTwist = g.attackHand * 0.34 * (1 - t * 0.3);
        bodyLeanX = 0.26 * (1 - t * 0.4);
        bodyPushZ = 0.55 * lunge;
        castHandFwd = 0.95 + 0.52 * lunge;
        castHandY = 0.62;
        castHandX = 0.85;
        offHandFwd = 0.22;
        offHandY = 0.48;
        g.chargeOrb.visible = false;
      } else if (g.state === 'recover') {
        const t = 1 - Math.min(1, g.stateTimer / RECOVER_DURATION);
        bodyTwist = g.attackHand * 0.22 * t;
        bodyLeanX = 0.14 * t;
        castHandFwd = 0.46 + 0.45 * t;
        castHandY = 0.56 + 0.08 * t;
        g.chargeOrb.visible = false;
      } else {
        g.chargeOrb.visible = false;
      }

      const hBobL = Math.sin(elapsed * 2.4 + g.phase + 0.8) * 0.09;
      const hBobR = Math.sin(elapsed * 2.4 + g.phase + 2.2) * 0.09;
      if (g.attackHand === 1) {
        g.rightHand.position.set(castHandX, castHandY + hBobR, castHandFwd);
        g.leftHand.position.set(-1.12, offHandY + hBobL, offHandFwd);
      } else {
        g.leftHand.position.set(-castHandX, castHandY + hBobL, castHandFwd);
        g.rightHand.position.set(1.12, offHandY + hBobR, offHandFwd);
      }

      g.bodyGroup.rotation.set(bodyLeanX - g.recoilTilt, bodyTwist, sway);
      g.bodyGroup.position.set(0, 0, bodyPushZ);

      // Update floating world-space HP bar when damaged or engaged
      const showHp = combatActive && (g.damageable.health < g.damageable.maxHealth || (g.state !== 'idle' && distToPlayer <= AGGRO_RANGE));
      g.hpBarGroup.visible = showHp;
      if (showHp) {
        g.hpBarGroup.lookAt(camera.position);
        const frac = Math.max(0.001, g.damageable.health / g.damageable.maxHealth);
        g.hpFillMesh.scale.x = frac;
      }
    }

    // 3. Update active floating energy orb projectiles
    for (let i = this.orbs.length - 1; i >= 0; i--) {
      const o = this.orbs[i];
      o.age += dt;
      o.x += o.vx * dt;
      o.y += o.vy * dt;
      o.z += o.vz * dt;
      o.group.position.set(o.x - originX, o.y, o.z - originZ);
      o.group.rotation.y += dt * 4.2;
      const pulse = 0.92 + Math.sin(elapsed * 18 + i) * 0.14;
      o.group.scale.setScalar(pulse);

      // Hit player check (or reflected orb hitting Soul Guardians!)
      let remove = o.age >= ORB_MAX_LIFE;
      if (!remove && o.reflected) {
        for (const g of this.guardians.values()) {
          if (g.state === 'dead') continue;
          const dx = o.x - g.worldX;
          const dy = o.y - (g.worldY + 0.15);
          const dz = o.z - g.worldZ;
          if (dx * dx + dy * dy + dz * dz <= 1.55 * 1.55) {
            remove = true;
            g.damageable.takeDamage({
              amount: 75,
              kind: 'lightning',
              hitX: o.x,
              hitY: o.y,
              hitZ: o.z,
              dirX: o.vx / Math.max(1, ORB_SPEED),
              dirY: 0.15,
              dirZ: o.vz / Math.max(1, ORB_SPEED),
            });
            this.spawnSoulBurst(o.x, o.y, o.z, 14, '#ffe88a', 5.4, originX, originZ, 1.25);
            break;
          }
        }
      } else if (!remove && combatActive) {
        const dx = o.x - playerGX;
        const dy = o.y - (playerGY - 0.55);
        const dz = o.z - playerGZ;
        if (dx * dx + dy * dy + dz * dz <= ORB_HIT_RADIUS * ORB_HIT_RADIUS) {
          const hLen = Math.hypot(o.vx, o.vz) || 1;
          const dmg = o.unblockable ? 24 : ORB_PLAYER_DAMAGE;
          const outcome = this.callbacks.onDamagePlayer(dmg, o.vx / hLen, o.vz / hLen, o.unblockable);

          if (outcome === 'parried') {
            // Reflect orb straight back toward its owning guardian!
            o.reflected = true;
            o.age = 0;
            o.colorHex = '#ffe07a';
            o.coreMat.color.set('#fff9dc');
            o.haloMat.color.set('#f5b82e');
            o.spriteMat.color.set('#fff0a6');
            let tx = o.x - o.vx;
            let ty = o.y - o.vy;
            let tz = o.z - o.vz;
            for (const g of this.guardians.values()) {
              if (g.entityId === o.ownerEntityId && g.state !== 'dead') {
                tx = g.worldX;
                ty = g.worldY + 0.2;
                tz = g.worldZ;
                break;
              }
            }
            let rdx = tx - o.x;
            let rdy = ty - o.y;
            let rdz = tz - o.z;
            const rLen = Math.hypot(rdx, rdy, rdz) || 1;
            rdx /= rLen;
            rdy /= rLen;
            rdz /= rLen;
            const reflectSpeed = ORB_SPEED * 1.95;
            o.vx = rdx * reflectSpeed;
            o.vy = rdy * reflectSpeed;
            o.vz = rdz * reflectSpeed;
            this.spawnSoulBurst(o.x, o.y, o.z, 12, '#ffe88a', 5.2, originX, originZ, 1.15);
          } else if (outcome === 'blocked') {
            remove = true;
            this.spawnSoulBurst(o.x, o.y, o.z, 10, '#f5c768', 4.6, originX, originZ, 1.0);
          } else {
            remove = true;
            this.callbacks.onPlayerImpact();
            this.spawnSoulBurst(o.x, o.y, o.z, 10, o.colorHex, 4.6, originX, originZ, 1.0);
          }
        }
      }

      // Hit terrain check
      if (!remove) {
        const gY = sampleTerrainFull(o.x, o.z, this.seedHash).height;
        if (o.y <= gY + 0.16) {
          remove = true;
          this.spawnSoulBurst(o.x, gY + 0.2, o.z, 7, o.colorHex, 3.4, originX, originZ, 0.85);
        }
      }

      if (remove) {
        this.scene.remove(o.group);
        o.coreMat.dispose();
        o.haloMat.dispose();
        o.spriteMat.dispose();
        this.orbs.splice(i, 1);
      }
    }

    // 4. Update pooled soul spark/wisp particles
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      p.age += dt;
      if (p.age >= p.maxAge) {
        p.active = false;
        p.sprite.visible = false;
        continue;
      }
      const t = p.age / p.maxAge;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.vx *= 0.94;
      p.vz *= 0.94;
      p.sprite.position.set(p.x - originX, p.y, p.z - originZ);
      p.sprite.scale.setScalar(p.startScale + (p.endScale - p.startScale) * t);
      p.sprite.material.opacity = (1 - t) * 0.88;
    }
  }

  public dispose(): void {
    this.clearGuardians();
    this.clearOrbs();
    for (const p of this.particles) {
      this.scene.remove(p.sprite);
      p.sprite.material.dispose();
    }
    this.particles.length = 0;
    this.orbCoreGeo.dispose();
    this.orbHaloGeo.dispose();
    this.hpBgGeo.dispose();
    this.hpFillGeo.dispose();
    this.hpBgMat.dispose();
    this.armorTex.dispose();
    this.wispTex.dispose();
    this.tailTex.dispose();
  }
}
