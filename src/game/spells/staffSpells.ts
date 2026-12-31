import * as THREE from 'three';
import { sampleTerrainFull } from '../terrainMath';

export type StaffProjectileKind = 'frost' | 'fireball' | 'quake';

export interface StaffSpellSpec {
  id: 'spell_shock' | 'spell_frost' | 'spell_fireball' | 'spell_quake';
  name: string;
  color: string;
  manaCost: number;
  cooldown: number;
  damage: number;
  radius: number;
  speed: number;
}

export const STAFF_SPELL_SPECS: Record<StaffSpellSpec['id'], StaffSpellSpec> = {
  spell_shock: {
    id: 'spell_shock',
    name: 'Storm Staff',
    color: '#2fc6f6',
    manaCost: 0,
    cooldown: 0.24,
    damage: 35,
    radius: 0,
    speed: 0,
  },
  spell_frost: {
    id: 'spell_frost',
    name: 'Frost Lance',
    color: '#5ad2ff',
    manaCost: 24,
    cooldown: 0.46,
    damage: 42,
    radius: 1.5,
    speed: 28,
  },
  spell_fireball: {
    id: 'spell_fireball',
    name: 'Ember Orb',
    color: '#ff6321',
    manaCost: 28,
    cooldown: 0.52,
    damage: 48,
    radius: 2.3,
    speed: 23,
  },
  spell_quake: {
    id: 'spell_quake',
    name: 'Earth Pulse',
    color: '#d49a3a',
    manaCost: 26,
    cooldown: 0.56,
    damage: 40,
    radius: 4.0,
    speed: 19,
  },
};

interface ActiveProjectile {
  kind: StaffProjectileKind;
  mesh: THREE.Mesh;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  maxAge: number;
  damage: number;
  radius: number;
}

interface ActiveRing {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  x: number;
  y: number;
  z: number;
  age: number;
  duration: number;
  maxRadius: number;
}

export interface StaffSpellCallbacks {
  onHitEntities: (
    kind: StaffProjectileKind,
    gx: number,
    gy: number,
    gz: number,
    radius: number,
    damage: number,
    dirX: number,
    dirZ: number,
    stopOnFirst: boolean,
  ) => number;
  onFireballImpact: (gx: number, gz: number, radius: number) => void;
  onImpactSound: (kind: StaffProjectileKind) => void;
}

/**
 * Lightweight projectile & shockwave ring system for crafted Magic Staff spells:
 *  - Frost Lance: fast piercing ice shard
 *  - Ember Orb: blazing fireball that ignites nearby bushes
 *  - Earth Pulse: earthen bolt that bursts into a wide AoE ring
 */
export class StaffSpellSystem {
  private readonly scene: THREE.Scene;
  private readonly callbacks: StaffSpellCallbacks;
  private seedHash: number;

  private readonly projectiles: ActiveProjectile[] = [];
  private readonly rings: ActiveRing[] = [];
  private readonly frostGeo: THREE.BufferGeometry;
  private readonly fireGeo: THREE.BufferGeometry;
  private readonly quakeGeo: THREE.BufferGeometry;
  private readonly ringGeo: THREE.RingGeometry;
  private readonly frostMat: THREE.MeshStandardMaterial;
  private readonly fireMat: THREE.MeshStandardMaterial;
  private readonly quakeMat: THREE.MeshStandardMaterial;

  constructor(scene: THREE.Scene, seedHash: number, callbacks: StaffSpellCallbacks) {
    this.scene = scene;
    this.seedHash = seedHash;
    this.callbacks = callbacks;

    this.frostGeo = new THREE.ConeGeometry(0.14, 0.72, 6);
    this.frostGeo.rotateX(Math.PI * 0.5);
    this.fireGeo = new THREE.OctahedronGeometry(0.26, 1);
    this.quakeGeo = new THREE.DodecahedronGeometry(0.28, 0);
    this.ringGeo = new THREE.RingGeometry(0.65, 1.0, 24);
    this.ringGeo.rotateX(-Math.PI * 0.5);

    this.frostMat = new THREE.MeshStandardMaterial({
      color: '#9ee8ff',
      emissive: '#3bc4ff',
      emissiveIntensity: 2.0,
      roughness: 0.15,
    });
    this.fireMat = new THREE.MeshStandardMaterial({
      color: '#ff9642',
      emissive: '#ff4800',
      emissiveIntensity: 2.4,
      roughness: 0.25,
    });
    this.quakeMat = new THREE.MeshStandardMaterial({
      color: '#d8aa54',
      emissive: '#8f5d1e',
      emissiveIntensity: 1.2,
      roughness: 0.6,
      flatShading: true,
    });
  }

  public resetSeed(seedHash: number): void {
    this.seedHash = seedHash;
    for (const p of this.projectiles) this.scene.remove(p.mesh);
    this.projectiles.length = 0;
    for (const r of this.rings) {
      this.scene.remove(r.mesh);
      r.mat.dispose();
    }
    this.rings.length = 0;
  }

  public castProjectile(
    spellId: 'spell_frost' | 'spell_fireball' | 'spell_quake',
    startGX: number,
    startY: number,
    startGZ: number,
    dirX: number,
    dirY: number,
    dirZ: number,
    originX: number,
    originZ: number,
    damageMult = 1.0,
  ): void {
    const spec = STAFF_SPELL_SPECS[spellId];
    const kind: StaffProjectileKind =
      spellId === 'spell_frost' ? 'frost' : spellId === 'spell_fireball' ? 'fireball' : 'quake';
    const geo = kind === 'frost' ? this.frostGeo : kind === 'fireball' ? this.fireGeo : this.quakeGeo;
    const mat = kind === 'frost' ? this.frostMat : kind === 'fireball' ? this.fireMat : this.quakeMat;

    const len = Math.hypot(dirX, dirY, dirZ) || 1;
    const nx = dirX / len;
    const ny = dirY / len;
    const nz = dirZ / len;

    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(startGX - originX, startY, startGZ - originZ);
    mesh.lookAt(startGX - originX + nx * 4, startY + ny * 4, startGZ - originZ + nz * 4);
    this.scene.add(mesh);

    this.projectiles.push({
      kind,
      mesh,
      x: startGX,
      y: startY,
      z: startGZ,
      vx: nx * spec.speed,
      vy: ny * spec.speed,
      vz: nz * spec.speed,
      age: 0,
      maxAge: 2.2,
      damage: Math.max(1, Math.round(spec.damage * damageMult)),
      radius: spec.radius,
    });
  }

  private spawnRing(gx: number, gy: number, gz: number, maxRadius: number, color: string, originX: number, originZ: number): void {
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(this.ringGeo, mat);
    mesh.position.set(gx - originX, gy + 0.14, gz - originZ);
    mesh.scale.setScalar(0.35);
    this.scene.add(mesh);
    this.rings.push({
      mesh,
      mat,
      x: gx,
      y: gy,
      z: gz,
      age: 0,
      duration: 0.38,
      maxRadius,
    });
  }

  public update(dt: number, originX: number, originZ: number): void {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.age += dt;
      if (p.age >= p.maxAge) {
        this.scene.remove(p.mesh);
        this.projectiles.splice(i, 1);
        continue;
      }

      if (p.kind === 'quake') {
        p.vy -= 6.5 * dt;
      } else if (p.kind === 'fireball') {
        p.vy -= 1.8 * dt;
      }

      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.mesh.position.set(p.x - originX, p.y, p.z - originZ);
      if (p.kind !== 'frost') {
        p.mesh.rotation.x += dt * 5.2;
        p.mesh.rotation.y += dt * 4.4;
      }

      const groundY = sampleTerrainFull(p.x, p.z, this.seedHash).height;
      const hitGround = p.y <= groundY + 0.16;
      const entityCheckRadius = p.kind === 'frost' ? 0.95 : p.radius * 0.55;
      const hits = this.callbacks.onHitEntities(
        p.kind,
        p.x,
        p.y,
        p.z,
        hitGround ? p.radius : entityCheckRadius,
        p.damage,
        p.vx,
        p.vz,
        p.kind === 'frost' && !hitGround,
      );

      if (hitGround || hits > 0) {
        if (p.kind === 'fireball') {
          this.callbacks.onFireballImpact(p.x, p.z, 3.2);
          this.spawnRing(p.x, Math.max(groundY, p.y - 0.1), p.z, 2.8, '#ff7b29', originX, originZ);
        } else if (p.kind === 'quake') {
          this.spawnRing(p.x, groundY, p.z, 4.4, '#e3ae4f', originX, originZ);
        } else {
          this.spawnRing(p.x, Math.max(groundY, p.y - 0.1), p.z, 1.4, '#7be0ff', originX, originZ);
        }
        this.callbacks.onImpactSound(p.kind);
        this.scene.remove(p.mesh);
        this.projectiles.splice(i, 1);
      }
    }

    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.age += dt;
      if (r.age >= r.duration) {
        this.scene.remove(r.mesh);
        r.mat.dispose();
        this.rings.splice(i, 1);
        continue;
      }
      const t = r.age / r.duration;
      const s = 0.4 + t * (r.maxRadius - 0.4);
      r.mesh.position.set(r.x - originX, r.y + 0.14, r.z - originZ);
      r.mesh.scale.setScalar(s);
      r.mat.opacity = 0.78 * (1 - t);
    }
  }

  public dispose(): void {
    this.resetSeed(this.seedHash);
    this.frostGeo.dispose();
    this.fireGeo.dispose();
    this.quakeGeo.dispose();
    this.ringGeo.dispose();
    this.frostMat.dispose();
    this.fireMat.dispose();
    this.quakeMat.dispose();
  }
}
