import * as THREE from 'three';
import {
  AshRecord,
  LogPickupRecord,
  ScorchRecord,
  StoneShardRecord,
  StumpRecord,
} from './worldState';

const MAX_STUMPS = 140;
const MAX_SCORCH = 180;
const MAX_ASH = 160;
const MAX_LOGS = 120;
const MAX_SHARDS = 160;
const MAX_FLASHES = 8;
const MAX_FLAMES = 120;
const MAX_SMOKE = 120;
const MAX_CHIPS = 56;

interface HitFlashSlot {
  active: boolean;
  gx: number;
  gy: number;
  gz: number;
  age: number;
  duration: number;
  baseScale: number;
  color: THREE.Color;
}

interface ParticleSlot {
  active: boolean;
  gx: number;
  gy: number;
  gz: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  size0: number;
  size1: number;
  rotZ: number;
  spin: number;
  tint: number;
}

interface ChipSlot {
  active: boolean;
  gx: number;
  gy: number;
  gz: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  rotX: number;
  rotY: number;
  spinX: number;
  spinY: number;
  size: number;
  color: THREE.Color;
}

function makeRadialTexture(
  size: number,
  stops: Array<[number, string]>,
  jagged = false,
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const half = size * 0.5;

  if (jagged) {
    // Organic irregular scorch/ash edge
    ctx.clearRect(0, 0, size, size);
    const grad = ctx.createRadialGradient(half, half, size * 0.04, half, half, half * 0.92);
    for (const [t, col] of stops) grad.addColorStop(t, col);
    ctx.fillStyle = grad;
    ctx.beginPath();
    const pts = 20;
    for (let i = 0; i <= pts; i++) {
      const a = (i / pts) * Math.PI * 2;
      const w = 0.72 + Math.sin(a * 3 + 0.8) * 0.14 + Math.cos(a * 7 - 0.5) * 0.09;
      const r = half * 0.92 * w;
      const x = half + Math.cos(a) * r;
      const y = half + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
  } else {
    const grad = ctx.createRadialGradient(half, half, size * 0.04, half, half, half * 0.94);
    for (const [t, col] of stops) grad.addColorStop(t, col);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function makeFlameTexture(): THREE.CanvasTexture {
  const s = 64;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, s, s);

  const grad = ctx.createRadialGradient(s * 0.5, s * 0.66, 3, s * 0.5, s * 0.52, s * 0.44);
  grad.addColorStop(0, 'rgba(255, 250, 200, 1)');
  grad.addColorStop(0.32, 'rgba(255, 196, 62, 0.96)');
  grad.addColorStop(0.68, 'rgba(242, 92, 24, 0.78)');
  grad.addColorStop(1, 'rgba(180, 32, 8, 0)');

  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(s * 0.5, s * 0.06);
  ctx.bezierCurveTo(s * 0.74, s * 0.34, s * 0.88, s * 0.66, s * 0.5, s * 0.94);
  ctx.bezierCurveTo(s * 0.12, s * 0.66, s * 0.26, s * 0.34, s * 0.5, s * 0.06);
  ctx.closePath();
  ctx.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function makeWoodRingTexture(): THREE.CanvasTexture {
  const s = 128;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  const half = s * 0.5;
  ctx.fillStyle = '#c8a878';
  ctx.fillRect(0, 0, s, s);

  for (let r = half * 0.95; r > 4; r -= 5.5) {
    ctx.strokeStyle = r > half * 0.82 ? '#7c5c3e' : (Math.floor(r) % 2 === 0 ? '#b48f5f' : '#9c784b');
    ctx.lineWidth = r > half * 0.82 ? 4 : 1.6;
    ctx.beginPath();
    ctx.arc(half, half, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.fillStyle = '#8b6840';
  ctx.beginPath();
  ctx.arc(half, half, 6, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function makeLogBarkTexture(): THREE.CanvasTexture {
  const s = 128;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#826043';
  ctx.fillRect(0, 0, s, s);
  for (let i = 0; i < 48; i++) {
    const x = (i * 29) % s;
    const w = 2 + (i % 4);
    ctx.fillStyle = i % 2 === 0 ? '#6e4f36' : '#967152';
    ctx.fillRect(x, 0, w, s);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Pooled GPU effects manager for Stage 2, 3 & 4:
 * stumps, scorch marks, ash patches, hit flashes, flames, smoke, wood chips, and log pickups.
 * Uses InstancedMesh pools and zero per-frame allocations for 30+ fps on mobile.
 */
export class InteractionEffectsPool {
  private readonly scene: THREE.Scene;

  private readonly stumpSideMesh: THREE.InstancedMesh;
  private readonly stumpTopMesh: THREE.InstancedMesh;
  private readonly scorchMesh: THREE.InstancedMesh;
  private readonly ashMesh: THREE.InstancedMesh;
  private readonly logSideMesh: THREE.InstancedMesh;
  private readonly logEndAMesh: THREE.InstancedMesh;
  private readonly logEndBMesh: THREE.InstancedMesh;
  private readonly shardMesh: THREE.InstancedMesh;
  private readonly flameMesh: THREE.InstancedMesh;
  private readonly smokeMesh: THREE.InstancedMesh;
  private readonly chipMesh: THREE.InstancedMesh;
  private readonly flashMeshes: THREE.Mesh[] = [];
  private readonly flashMats: THREE.MeshBasicMaterial[] = [];

  private readonly flashes: HitFlashSlot[] = [];
  private readonly flames: ParticleSlot[] = [];
  private readonly smokes: ParticleSlot[] = [];
  private readonly chips: ChipSlot[] = [];

  private flameCursor = 0;
  private smokeCursor = 0;
  private chipCursor = 0;
  private flashCursor = 0;
  private rngState = 1337;

  private readonly textures: THREE.Texture[] = [];
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];

  // Scratch math objects
  private readonly _mat4 = new THREE.Matrix4();
  private readonly _pos = new THREE.Vector3();
  private readonly _quat = new THREE.Quaternion();
  private readonly _scale = new THREE.Vector3();
  private readonly _euler = new THREE.Euler();
  private readonly _up = new THREE.Vector3(0, 1, 0);
  private readonly _normal = new THREE.Vector3();
  private readonly _color = new THREE.Color();
  private readonly _camQuat = new THREE.Quaternion();
  private readonly _rotQuat = new THREE.Quaternion();

  constructor(scene: THREE.Scene) {
    this.scene = scene;

    const ringTex = makeWoodRingTexture();
    const logBarkTex = makeLogBarkTexture();
    const scorchTex = makeRadialTexture(
      128,
      [
        [0, 'rgba(18, 13, 10, 0.94)'],
        [0.45, 'rgba(38, 25, 16, 0.78)'],
        [0.8, 'rgba(72, 46, 26, 0.25)'],
        [1, 'rgba(72, 46, 26, 0)'],
      ],
      true,
    );
    const ashTex = makeRadialTexture(
      128,
      [
        [0, 'rgba(42, 40, 38, 0.94)'],
        [0.52, 'rgba(66, 62, 58, 0.72)'],
        [0.84, 'rgba(92, 86, 78, 0.28)'],
        [1, 'rgba(92, 86, 78, 0)'],
      ],
      true,
    );
    const flameTex = makeFlameTexture();
    const smokeTex = makeRadialTexture(64, [
      [0, 'rgba(118, 114, 110, 0.62)'],
      [0.55, 'rgba(96, 94, 92, 0.36)'],
      [1, 'rgba(78, 76, 74, 0)'],
    ]);
    this.textures.push(ringTex, logBarkTex, scorchTex, ashTex, flameTex, smokeTex);

    // 1. Cut tree stumps (bark side + pale wood-ring top)
    const stumpSideGeo = new THREE.CylinderGeometry(0.84, 1.18, 1.0, 9, 1, true);
    stumpSideGeo.translate(0, 0.36, 0); // sinks base slightly into slopes
    const stumpTopGeo = new THREE.CircleGeometry(0.84, 9);
    stumpTopGeo.rotateX(-Math.PI / 2);
    stumpTopGeo.translate(0, 0.86, 0);

    const stumpSideMat = new THREE.MeshStandardMaterial({
      map: logBarkTex,
      roughness: 0.92,
      metalness: 0.0,
    });
    const stumpTopMat = new THREE.MeshStandardMaterial({
      map: ringTex,
      roughness: 0.84,
      metalness: 0.0,
    });

    this.stumpSideMesh = this.makeInstanced(stumpSideGeo, stumpSideMat, MAX_STUMPS, true, true);
    this.stumpTopMesh = this.makeInstanced(stumpTopGeo, stumpTopMat, MAX_STUMPS, false, true);

    // 2. Scorch marks on trunks / ground
    const scorchGeo = new THREE.PlaneGeometry(1, 1);
    const scorchMat = new THREE.MeshBasicMaterial({
      map: scorchTex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      side: THREE.DoubleSide,
    });
    this.scorchMesh = this.makeInstanced(scorchGeo, scorchMat, MAX_SCORCH, false, false);
    this.scorchMesh.renderOrder = 3;

    // 3. Ash patches left after bushes burn out
    const ashGeo = new THREE.PlaneGeometry(1, 1);
    ashGeo.rotateX(-Math.PI / 2);
    const ashMat = new THREE.MeshStandardMaterial({
      map: ashTex,
      transparent: true,
      depthWrite: false,
      roughness: 1.0,
      metalness: 0.0,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    this.ashMesh = this.makeInstanced(ashGeo, ashMat, MAX_ASH, false, true);
    this.ashMesh.renderOrder = 2;

    // 4. Collectible log pickups (horizontal bark cylinder + 2 wood-ring caps)
    const logSideGeo = new THREE.CylinderGeometry(1, 1, 1, 8, 1, true);
    logSideGeo.rotateZ(Math.PI / 2);
    const logEndAGeo = new THREE.CircleGeometry(1, 8);
    logEndAGeo.rotateY(Math.PI / 2);
    logEndAGeo.translate(0.5, 0, 0);
    const logEndBGeo = new THREE.CircleGeometry(1, 8);
    logEndBGeo.rotateY(-Math.PI / 2);
    logEndBGeo.translate(-0.5, 0, 0);

    const logSideMat = new THREE.MeshStandardMaterial({
      map: logBarkTex,
      roughness: 0.88,
      metalness: 0.0,
      emissive: new THREE.Color('#2b1f10'),
      emissiveIntensity: 0.25,
    });
    const logEndMat = new THREE.MeshStandardMaterial({
      map: ringTex,
      roughness: 0.78,
      metalness: 0.0,
      emissive: new THREE.Color('#3b2d18'),
      emissiveIntensity: 0.22,
    });

    this.logSideMesh = this.makeInstanced(logSideGeo, logSideMat, MAX_LOGS, true, true);
    this.logEndAMesh = this.makeInstanced(logEndAGeo, logEndMat, MAX_LOGS, false, true);
    this.logEndBMesh = this.makeInstanced(logEndBGeo, logEndMat, MAX_LOGS, false, true);

    // 4b. Collectible faceted stone shard pieces (slightly stretched angular rock chunks)
    const shardGeo = new THREE.DodecahedronGeometry(1, 0);
    shardGeo.scale(1.18, 0.62, 0.88);
    const shardMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.72,
      metalness: 0.08,
      emissive: new THREE.Color('#1d242a'),
      emissiveIntensity: 0.24,
    });
    this.shardMesh = this.makeInstanced(shardGeo, shardMat, MAX_SHARDS, true, true);

    // 5. Pooled flame billboards (additive warm flicker)
    const flameGeo = new THREE.PlaneGeometry(1, 1);
    const flameMat = new THREE.MeshBasicMaterial({
      map: flameTex,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    this.flameMesh = this.makeInstanced(flameGeo, flameMat, MAX_FLAMES, false, false);
    this.flameMesh.renderOrder = 10;

    // 6. Pooled smoke puffs (soft feathered grey)
    const smokeGeo = new THREE.PlaneGeometry(1, 1);
    const smokeMat = new THREE.MeshBasicMaterial({
      map: smokeTex,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.smokeMesh = this.makeInstanced(smokeGeo, smokeMat, MAX_SMOKE, false, false);
    this.smokeMesh.renderOrder = 9;

    // 7. Pooled tumbling wood chips / debris splinters
    const chipGeo = new THREE.BoxGeometry(1, 0.42, 0.34);
    const chipMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.85,
      metalness: 0.0,
    });
    this.chipMesh = this.makeInstanced(chipGeo, chipMat, MAX_CHIPS, false, false);

    // 8. Hit flash spheres (pooled, max 8)
    const flashGeo = new THREE.IcosahedronGeometry(1, 1);
    this.geometries.push(
      stumpSideGeo,
      stumpTopGeo,
      scorchGeo,
      ashGeo,
      logSideGeo,
      logEndAGeo,
      logEndBGeo,
      shardGeo,
      flameGeo,
      smokeGeo,
      chipGeo,
      flashGeo,
    );
    this.materials.push(
      stumpSideMat,
      stumpTopMat,
      scorchMat,
      ashMat,
      logSideMat,
      logEndMat,
      shardMat,
      flameMat,
      smokeMat,
      chipMat,
    );

    for (let i = 0; i < MAX_FLASHES; i++) {
      const m = new THREE.MeshBasicMaterial({
        color: '#e8fbff',
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(flashGeo, m);
      mesh.visible = false;
      mesh.renderOrder = 12;
      mesh.frustumCulled = false;
      this.scene.add(mesh);
      this.flashMeshes.push(mesh);
      this.flashMats.push(m);
      this.flashes.push({
        active: false,
        gx: 0,
        gy: 0,
        gz: 0,
        age: 0,
        duration: 0.14,
        baseScale: 0.6,
        color: new THREE.Color('#e8fbff'),
      });
    }

    for (let i = 0; i < MAX_FLAMES; i++) {
      this.flames.push({
        active: false, gx: 0, gy: 0, gz: 0, vx: 0, vy: 0, vz: 0,
        age: 0, life: 1, size0: 0.4, size1: 0.1, rotZ: 0, spin: 0, tint: 1,
      });
    }
    for (let i = 0; i < MAX_SMOKE; i++) {
      this.smokes.push({
        active: false, gx: 0, gy: 0, gz: 0, vx: 0, vy: 0, vz: 0,
        age: 0, life: 1, size0: 0.4, size1: 1.4, rotZ: 0, spin: 0, tint: 0.7,
      });
    }
    for (let i = 0; i < MAX_CHIPS; i++) {
      this.chips.push({
        active: false, gx: 0, gy: 0, gz: 0, vx: 0, vy: 0, vz: 0,
        age: 0, life: 1, rotX: 0, rotY: 0, spinX: 0, spinY: 0, size: 0.12,
        color: new THREE.Color('#b58d5b'),
      });
    }
  }

  private makeInstanced(
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    maxCount: number,
    castShadow: boolean,
    receiveShadow: boolean,
  ): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(geo, mat, maxCount);
    mesh.count = 0;
    mesh.visible = false;
    mesh.frustumCulled = false;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    // Ensure instanceColor buffer exists upfront for safe setColorAt updates
    const col = new THREE.Color(1, 1, 1);
    for (let i = 0; i < maxCount; i++) {
      mesh.setColorAt(i, col);
    }
    this.scene.add(mesh);
    return mesh;
  }

  /** Fast deterministic PRNG for visual sparks/flames/smoke without Math.random(). */
  private rand(): number {
    let x = this.rngState;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.rngState = x >>> 0;
    return (this.rngState & 0xfffffff) / 0x10000000;
  }

  public clearTransient(): void {
    for (let i = 0; i < this.flashes.length; i++) {
      this.flashes[i].active = false;
      this.flashMeshes[i].visible = false;
    }
    for (let i = 0; i < this.flames.length; i++) this.flames[i].active = false;
    for (let i = 0; i < this.smokes.length; i++) this.smokes[i].active = false;
    for (let i = 0; i < this.chips.length; i++) this.chips[i].active = false;
    this.flameMesh.count = 0;
    this.flameMesh.visible = false;
    this.smokeMesh.count = 0;
    this.smokeMesh.visible = false;
    this.chipMesh.count = 0;
    this.chipMesh.visible = false;
  }

  public spawnHitFlash(gx: number, gy: number, gz: number, radius = 0.65, hex = '#e6fbff', duration = 0.16): void {
    const slot = this.flashes[this.flashCursor];
    this.flashCursor = (this.flashCursor + 1) % MAX_FLASHES;
    slot.active = true;
    slot.gx = gx;
    slot.gy = gy;
    slot.gz = gz;
    slot.age = 0;
    slot.duration = duration;
    slot.baseScale = radius;
    slot.color.set(hex);
  }

  public spawnFlame(gx: number, gy: number, gz: number, spread = 0.45, scale = 0.65): void {
    const p = this.flames[this.flameCursor];
    this.flameCursor = (this.flameCursor + 1) % MAX_FLAMES;
    p.active = true;
    p.gx = gx + (this.rand() - 0.5) * spread * 2;
    p.gy = gy + this.rand() * 0.25;
    p.gz = gz + (this.rand() - 0.5) * spread * 2;
    p.vx = (this.rand() - 0.5) * 0.55;
    p.vy = 1.15 + this.rand() * 1.45;
    p.vz = (this.rand() - 0.5) * 0.55;
    p.age = 0;
    p.life = 0.45 + this.rand() * 0.38;
    p.size0 = scale * (0.65 + this.rand() * 0.45);
    p.size1 = scale * 0.14;
    p.rotZ = (this.rand() - 0.5) * 0.35;
    p.spin = (this.rand() - 0.5) * 0.8;
    p.tint = 0.85 + this.rand() * 0.25;
  }

  public spawnSmoke(gx: number, gy: number, gz: number, spread = 0.42, scale = 0.55): void {
    const p = this.smokes[this.smokeCursor];
    this.smokeCursor = (this.smokeCursor + 1) % MAX_SMOKE;
    p.active = true;
    p.gx = gx + (this.rand() - 0.5) * spread * 2;
    p.gy = gy + 0.5 + this.rand() * 0.4;
    p.gz = gz + (this.rand() - 0.5) * spread * 2;
    p.vx = 0.25 + (this.rand() - 0.5) * 0.45;
    p.vy = 1.35 + this.rand() * 1.15;
    p.vz = (this.rand() - 0.5) * 0.45;
    p.age = 0;
    p.life = 1.4 + this.rand() * 1.1;
    p.size0 = scale * 0.55;
    p.size1 = scale * (1.85 + this.rand() * 0.9);
    p.rotZ = this.rand() * Math.PI * 2;
    p.spin = (this.rand() - 0.5) * 0.7;
    p.tint = 0.48 + this.rand() * 0.32;
  }

  public spawnWoodBurst(gx: number, gy: number, gz: number, count: number, hex = '#a98256', speed = 4.2): void {
    for (let i = 0; i < count; i++) {
      const c = this.chips[this.chipCursor];
      this.chipCursor = (this.chipCursor + 1) % MAX_CHIPS;
      c.active = true;
      c.gx = gx + (this.rand() - 0.5) * 0.35;
      c.gy = gy + (this.rand() - 0.5) * 0.35;
      c.gz = gz + (this.rand() - 0.5) * 0.35;
      const ang = this.rand() * Math.PI * 2;
      const horiz = (0.35 + this.rand() * 0.75) * speed;
      c.vx = Math.cos(ang) * horiz;
      c.vy = (0.45 + this.rand() * 0.85) * speed;
      c.vz = Math.sin(ang) * horiz;
      c.age = 0;
      c.life = 0.55 + this.rand() * 0.45;
      c.rotX = this.rand() * 6;
      c.rotY = this.rand() * 6;
      c.spinX = (this.rand() - 0.5) * 14;
      c.spinY = (this.rand() - 0.5) * 14;
      c.size = 0.14 + this.rand() * 0.16;
      c.color.set(hex).offsetHSL(0, 0, (this.rand() - 0.5) * 0.12);
    }
  }

  /** Sync all static world decals/props (stumps, scorch, ash, log pickups, stone shards) around player. */
  public syncStaticRecords(
    stumps: readonly StumpRecord[],
    scorchMarks: readonly ScorchRecord[],
    ashPatches: readonly AshRecord[],
    logs: readonly LogPickupRecord[],
    shards: readonly StoneShardRecord[],
    originX: number,
    originZ: number,
    elapsed: number,
  ): void {
    // 1. Stumps
    const stumpCount = Math.min(MAX_STUMPS, stumps.length);
    for (let i = 0; i < stumpCount; i++) {
      const s = stumps[i];
      this._pos.set(s.x - originX, s.y - 0.12, s.z - originZ);
      this._quat.identity();
      this._scale.set(s.radius, s.height, s.radius);
      this._mat4.compose(this._pos, this._quat, this._scale);
      this.stumpSideMesh.setMatrixAt(i, this._mat4);
      this.stumpTopMesh.setMatrixAt(i, this._mat4);
      this._color.set(s.barkHex);
      this.stumpSideMesh.setColorAt(i, this._color);
      this._color.setRGB(1, 1, 1);
      this.stumpTopMesh.setColorAt(i, this._color);
    }
    this.stumpSideMesh.count = stumpCount;
    this.stumpTopMesh.count = stumpCount;
    this.stumpSideMesh.visible = stumpCount > 0;
    this.stumpTopMesh.visible = stumpCount > 0;
    if (stumpCount > 0) {
      this.stumpSideMesh.instanceMatrix.needsUpdate = true;
      this.stumpTopMesh.instanceMatrix.needsUpdate = true;
      if (this.stumpSideMesh.instanceColor) this.stumpSideMesh.instanceColor.needsUpdate = true;
      if (this.stumpTopMesh.instanceColor) this.stumpTopMesh.instanceColor.needsUpdate = true;
    }

    // 2. Scorch marks
    const scorchCount = Math.min(MAX_SCORCH, scorchMarks.length);
    for (let i = 0; i < scorchCount; i++) {
      const sc = scorchMarks[i];
      this._normal.set(sc.nx, sc.ny, sc.nz).normalize();
      this._pos.set(
        sc.x - originX + this._normal.x * 0.035,
        sc.y + this._normal.y * 0.035,
        sc.z - originZ + this._normal.z * 0.035,
      );
      this._quat.setFromUnitVectors(new THREE.Vector3(0, 0, 1), this._normal);
      this._scale.setScalar(sc.radius * 2);
      this._mat4.compose(this._pos, this._quat, this._scale);
      this.scorchMesh.setMatrixAt(i, this._mat4);
    }
    this.scorchMesh.count = scorchCount;
    this.scorchMesh.visible = scorchCount > 0;
    if (scorchCount > 0) {
      this.scorchMesh.instanceMatrix.needsUpdate = true;
    }

    // 3. Ash patches
    const ashCount = Math.min(MAX_ASH, ashPatches.length);
    for (let i = 0; i < ashCount; i++) {
      const a = ashPatches[i];
      this._pos.set(a.x - originX, a.y + 0.05, a.z - originZ);
      this._quat.setFromAxisAngle(this._up, a.rotY);
      this._scale.set(a.radius * 2.1, 1, a.radius * 2.1);
      this._mat4.compose(this._pos, this._quat, this._scale);
      this.ashMesh.setMatrixAt(i, this._mat4);
    }
    this.ashMesh.count = ashCount;
    this.ashMesh.visible = ashCount > 0;
    if (ashCount > 0) {
      this.ashMesh.instanceMatrix.needsUpdate = true;
    }

    // 4. Collectible log pickups (gentle bob + subtle spin shimmer)
    const logCount = Math.min(MAX_LOGS, logs.length);
    for (let i = 0; i < logCount; i++) {
      const l = logs[i];
      const bob = Math.sin(elapsed * 2.8 + l.id * 1.37) * 0.045;
      this._pos.set(l.x - originX, l.y + bob, l.z - originZ);
      this._quat.setFromAxisAngle(this._up, l.rotY + Math.sin(elapsed * 0.65 + l.id) * 0.06);
      this._scale.set(l.length, l.radius, l.radius);
      this._mat4.compose(this._pos, this._quat, this._scale);
      this.logSideMesh.setMatrixAt(i, this._mat4);
      this.logEndAMesh.setMatrixAt(i, this._mat4);
      this.logEndBMesh.setMatrixAt(i, this._mat4);
      this._color.set(l.barkHex);
      this.logSideMesh.setColorAt(i, this._color);
    }
    this.logSideMesh.count = logCount;
    this.logEndAMesh.count = logCount;
    this.logEndBMesh.count = logCount;
    this.logSideMesh.visible = logCount > 0;
    this.logEndAMesh.visible = logCount > 0;
    this.logEndBMesh.visible = logCount > 0;
    if (logCount > 0) {
      this.logSideMesh.instanceMatrix.needsUpdate = true;
      this.logEndAMesh.instanceMatrix.needsUpdate = true;
      this.logEndBMesh.instanceMatrix.needsUpdate = true;
      if (this.logSideMesh.instanceColor) this.logSideMesh.instanceColor.needsUpdate = true;
    }

    // 5. Stone shard pieces (flying or resting settled pickups with gentle bob once settled)
    const shardCount = Math.min(MAX_SHARDS, shards.length);
    for (let i = 0; i < shardCount; i++) {
      const sh = shards[i];
      const bob = sh.settled ? Math.sin(elapsed * 3.1 + sh.id * 1.7) * 0.035 : 0;
      this._pos.set(sh.x - originX, sh.y + bob, sh.z - originZ);
      this._euler.set(sh.rotX, sh.rotY + (sh.settled ? Math.sin(elapsed * 0.9 + sh.id) * 0.12 : 0), sh.rotZ);
      this._quat.setFromEuler(this._euler);
      this._scale.setScalar(sh.scale);
      this._mat4.compose(this._pos, this._quat, this._scale);
      this.shardMesh.setMatrixAt(i, this._mat4);
      this._color.set(sh.colorHex);
      this.shardMesh.setColorAt(i, this._color);
    }
    this.shardMesh.count = shardCount;
    this.shardMesh.visible = shardCount > 0;
    if (shardCount > 0) {
      this.shardMesh.instanceMatrix.needsUpdate = true;
      if (this.shardMesh.instanceColor) this.shardMesh.instanceColor.needsUpdate = true;
    }
  }

  public updateParticles(
    dt: number,
    camera: THREE.PerspectiveCamera,
    originX: number,
    originZ: number,
  ): void {
    this._camQuat.copy(camera.quaternion);

    // Hit flashes
    for (let i = 0; i < MAX_FLASHES; i++) {
      const f = this.flashes[i];
      const mesh = this.flashMeshes[i];
      if (!f.active) continue;
      f.age += dt;
      if (f.age >= f.duration) {
        f.active = false;
        mesh.visible = false;
        continue;
      }
      const u = f.age / f.duration;
      const fade = 1 - u;
      mesh.visible = true;
      mesh.position.set(f.gx - originX, f.gy, f.gz - originZ);
      mesh.scale.setScalar(f.baseScale * (0.75 + u * 0.85));
      this.flashMats[i].color.copy(f.color);
      this.flashMats[i].opacity = 0.85 * fade * fade;
    }

    // Flames
    let fCount = 0;
    for (let i = 0; i < MAX_FLAMES; i++) {
      const p = this.flames[i];
      if (!p.active) continue;
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        continue;
      }
      const u = p.age / p.life;
      p.gx += p.vx * dt;
      p.gy += p.vy * dt;
      p.gz += p.vz * dt;
      p.rotZ += p.spin * dt;
      const sz = p.size0 + (p.size1 - p.size0) * u;

      this._pos.set(p.gx - originX, p.gy, p.gz - originZ);
      this._rotQuat.setFromAxisAngle(new THREE.Vector3(0, 0, 1), p.rotZ);
      this._quat.copy(this._camQuat).multiply(this._rotQuat);
      this._scale.set(sz * 0.85, sz * 1.25, sz);
      this._mat4.compose(this._pos, this._quat, this._scale);
      this.flameMesh.setMatrixAt(fCount, this._mat4);
      const b = p.tint * (1 - u * 0.35);
      this._color.setRGB(b, b * (0.96 - u * 0.3), b * 0.72);
      this.flameMesh.setColorAt(fCount, this._color);
      fCount++;
    }
    this.flameMesh.count = fCount;
    this.flameMesh.visible = fCount > 0;
    if (fCount > 0) {
      this.flameMesh.instanceMatrix.needsUpdate = true;
      if (this.flameMesh.instanceColor) this.flameMesh.instanceColor.needsUpdate = true;
    }

    // Smoke
    let sCount = 0;
    for (let i = 0; i < MAX_SMOKE; i++) {
      const p = this.smokes[i];
      if (!p.active) continue;
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        continue;
      }
      const u = p.age / p.life;
      p.gx += p.vx * dt;
      p.gy += p.vy * dt;
      p.gz += p.vz * dt;
      p.rotZ += p.spin * dt;
      const sz = p.size0 + (p.size1 - p.size0) * u;
      const shrink = u > 0.7 ? (1 - (u - 0.7) / 0.3) : 1;

      this._pos.set(p.gx - originX, p.gy, p.gz - originZ);
      this._rotQuat.setFromAxisAngle(new THREE.Vector3(0, 0, 1), p.rotZ);
      this._quat.copy(this._camQuat).multiply(this._rotQuat);
      this._scale.setScalar(sz * shrink);
      this._mat4.compose(this._pos, this._quat, this._scale);
      this.smokeMesh.setMatrixAt(sCount, this._mat4);
      const shade = p.tint * (0.72 + u * 0.25);
      this._color.setRGB(shade, shade, shade);
      this.smokeMesh.setColorAt(sCount, this._color);
      sCount++;
    }
    this.smokeMesh.count = sCount;
    this.smokeMesh.visible = sCount > 0;
    if (sCount > 0) {
      this.smokeMesh.instanceMatrix.needsUpdate = true;
      if (this.smokeMesh.instanceColor) this.smokeMesh.instanceColor.needsUpdate = true;
    }

    // Wood chips / splinters
    let cCount = 0;
    for (let i = 0; i < MAX_CHIPS; i++) {
      const c = this.chips[i];
      if (!c.active) continue;
      c.age += dt;
      if (c.age >= c.life) {
        c.active = false;
        continue;
      }
      const u = c.age / c.life;
      c.vy -= 14.0 * dt;
      c.gx += c.vx * dt;
      c.gy += c.vy * dt;
      c.gz += c.vz * dt;
      c.rotX += c.spinX * dt;
      c.rotY += c.spinY * dt;

      this._pos.set(c.gx - originX, c.gy, c.gz - originZ);
      this._euler.set(c.rotX, c.rotY, 0);
      this._quat.setFromEuler(this._euler);
      this._scale.setScalar(c.size * (1 - u * 0.7));
      this._mat4.compose(this._pos, this._quat, this._scale);
      this.chipMesh.setMatrixAt(cCount, this._mat4);
      this.chipMesh.setColorAt(cCount, c.color);
      cCount++;
    }
    this.chipMesh.count = cCount;
    this.chipMesh.visible = cCount > 0;
    if (cCount > 0) {
      this.chipMesh.instanceMatrix.needsUpdate = true;
      if (this.chipMesh.instanceColor) this.chipMesh.instanceColor.needsUpdate = true;
    }
  }

  public dispose(): void {
    this.scene.remove(
      this.stumpSideMesh,
      this.stumpTopMesh,
      this.scorchMesh,
      this.ashMesh,
      this.logSideMesh,
      this.logEndAMesh,
      this.logEndBMesh,
      this.shardMesh,
      this.flameMesh,
      this.smokeMesh,
      this.chipMesh,
    );
    for (const m of this.flashMeshes) {
      this.scene.remove(m);
    }
    for (const m of this.flashMats) m.dispose();
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    for (const t of this.textures) t.dispose();
  }
}
