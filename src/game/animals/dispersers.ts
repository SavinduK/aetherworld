import * as THREE from 'three';
import { sampleBiomes } from '../biomes';
import { mix32 } from '../noise';
import { sampleSlope, sampleTerrainFull } from '../terrainMath';
import { SEA_LEVEL } from '../types';
import { EcosystemSystem } from '../vegetation/fruits';
import { Damageable, DamageEvent } from '../interaction/damageable';
import { RegisteredWorldTarget } from '../interaction/interactionSystem';
import { SpeciesId } from '../vegetation/species';

export type DisperserKind = 'songbird' | 'squirrel' | 'desert_finch' | 'snow_bird';

export interface SeedDisperserCallbacks {
  onRegisterTarget?: (target: RegisteredWorldTarget) => void;
  onUnregisterTarget?: (id: number) => void;
  onDisperserHit?: (strength: number) => void;
  onDisperserDefeated?: (
    kind: DisperserKind,
    x: number,
    y: number,
    z: number,
    carriedSpecies: SpeciesId | null,
  ) => void;
}

type DisperserAIState = 'roam' | 'seek_fruit' | 'carry' | 'plant' | 'rest';

interface DisperserEntity {
  id: number;
  entityId: number;
  kind: DisperserKind;
  isBird: boolean;
  dead: boolean;
  damageable: Damageable;
  target: RegisteredWorldTarget;
  root: THREE.Group;
  leftWing?: THREE.Group;
  rightWing?: THREE.Group;
  tail?: THREE.Group;
  body?: THREE.Group;
  seedMesh: THREE.Mesh;
  seedMat: THREE.MeshStandardMaterial;

  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
  phase: number;
  state: DisperserAIState;
  stateTimer: number;

  targetX: number;
  targetY: number;
  targetZ: number;
  targetFruitId: number;
  carriedSpecies: SpeciesId | null;
}

const BIRD_SPECIES: Record<DisperserKind, ReadonlySet<SpeciesId>> = {
  songbird: new Set<SpeciesId>(['apple_tree', 'oak', 'birch']),
  squirrel: new Set<SpeciesId>(['oak', 'apple_tree', 'pine', 'fir', 'birch']),
  desert_finch: new Set<SpeciesId>(['date_palm', 'saguaro_cactus']),
  snow_bird: new Set<SpeciesId>(['spruce', 'dwarf_willow', 'pine', 'fir']),
};

const MAX_DISPERSERS_DESKTOP = 14;
const MAX_DISPERSERS_MOBILE = 9;
const SPAWN_RING_MIN = 11;
const SPAWN_RING_MAX = 42;
const DESPAWN_DIST = 68;

function randHash(seed: number): number {
  return (mix32(seed) >>> 0) / 4294967296;
}

export class SeedDisperserSystem {
  private readonly scene: THREE.Scene;
  private readonly ecosystem: EcosystemSystem;
  private readonly isMobile: boolean;
  private seedHash: number;
  private safeZoneX = 0;
  private safeZoneZ = 0;

  private readonly entities: DisperserEntity[] = [];
  private readonly sharedGeos: THREE.BufferGeometry[] = [];
  private readonly sharedMats: THREE.Material[] = [];

  private readonly maxActive: number;
  private readonly callbacks?: SeedDisperserCallbacks;
  private nextId = 1;
  private nextEntityId = 70000;
  private spawnCheckTimer = 0;
  private starterSpawned = false;
  private visible = true;

  // Shared bird & squirrel geometries
  private readonly birdBodyGeo: THREE.BufferGeometry;
  private readonly birdHeadGeo: THREE.BufferGeometry;
  private readonly birdBeakGeo: THREE.BufferGeometry;
  private readonly birdWingGeo: THREE.BufferGeometry;
  private readonly birdTailGeo: THREE.BufferGeometry;
  private readonly birdBellyGeo: THREE.BufferGeometry;
  private readonly sqBodyGeo: THREE.BufferGeometry;
  private readonly sqHeadGeo: THREE.BufferGeometry;
  private readonly sqEarGeo: THREE.BufferGeometry;
  private readonly sqTailGeo: THREE.BufferGeometry;
  private readonly sqPawGeo: THREE.BufferGeometry;
  private readonly seedPelletGeo: THREE.BufferGeometry;
  private readonly eyeGeo: THREE.BufferGeometry;
  private readonly eyeMat: THREE.MeshStandardMaterial;

  constructor(
    scene: THREE.Scene,
    ecosystem: EcosystemSystem,
    seedHash: number,
    isMobile: boolean,
    callbacks?: SeedDisperserCallbacks,
  ) {
    this.scene = scene;
    this.ecosystem = ecosystem;
    this.seedHash = seedHash;
    this.isMobile = isMobile;
    this.callbacks = callbacks;
    this.maxActive = isMobile ? MAX_DISPERSERS_MOBILE : MAX_DISPERSERS_DESKTOP;

    // Bird primitives
    this.birdBodyGeo = new THREE.SphereGeometry(0.18, 7, 6);
    this.birdBodyGeo.scale(0.85, 0.85, 1.38);
    this.birdBellyGeo = new THREE.SphereGeometry(0.145, 7, 6);
    this.birdBellyGeo.scale(0.82, 0.78, 1.15);
    this.birdHeadGeo = new THREE.SphereGeometry(0.125, 7, 6);
    this.birdBeakGeo = new THREE.ConeGeometry(0.036, 0.14, 5);
    this.birdBeakGeo.rotateX(Math.PI * 0.5);
    this.birdWingGeo = new THREE.BoxGeometry(0.36, 0.032, 0.18);
    this.birdTailGeo = new THREE.BoxGeometry(0.14, 0.025, 0.28);

    // Squirrel primitives
    this.sqBodyGeo = new THREE.SphereGeometry(0.18, 7, 6);
    this.sqBodyGeo.scale(0.85, 0.88, 1.35);
    this.sqHeadGeo = new THREE.SphereGeometry(0.125, 7, 6);
    this.sqEarGeo = new THREE.ConeGeometry(0.038, 0.095, 5);
    this.sqTailGeo = new THREE.SphereGeometry(0.17, 7, 6);
    this.sqTailGeo.scale(0.68, 1.48, 0.92);
    this.sqPawGeo = new THREE.BoxGeometry(0.06, 0.14, 0.07);

    // Shared eye & carried seed pellet
    this.eyeGeo = new THREE.SphereGeometry(0.022, 5, 4);
    this.seedPelletGeo = new THREE.OctahedronGeometry(0.085, 0);
    this.eyeMat = new THREE.MeshStandardMaterial({ color: '#1a1a1f', roughness: 0.25 });

    this.sharedGeos.push(
      this.birdBodyGeo,
      this.birdBellyGeo,
      this.birdHeadGeo,
      this.birdBeakGeo,
      this.birdWingGeo,
      this.birdTailGeo,
      this.sqBodyGeo,
      this.sqHeadGeo,
      this.sqEarGeo,
      this.sqTailGeo,
      this.sqPawGeo,
      this.seedPelletGeo,
      this.eyeGeo,
    );
    this.sharedMats.push(this.eyeMat);
  }

  public setSafeZone(x: number, z: number): void {
    this.safeZoneX = x;
    this.safeZoneZ = z;
  }

  public resetSeed(seedHash: number): void {
    this.seedHash = seedHash;
    for (let i = 0; i < this.entities.length; i++) {
      const e = this.entities[i];
      this.callbacks?.onUnregisterTarget?.(e.entityId);
      this.scene.remove(e.root);
      e.seedMat.dispose();
    }
    this.entities.length = 0;
    this.nextId = 1;
    this.nextEntityId = 70000;
    this.spawnCheckTimer = 0;
    this.starterSpawned = false;
  }

  private buildBirdRig(
    kind: DisperserKind,
  ): {
    root: THREE.Group;
    leftWing: THREE.Group;
    rightWing: THREE.Group;
    tail: THREE.Group;
    body: THREE.Group;
    seedMesh: THREE.Mesh;
    seedMat: THREE.MeshStandardMaterial;
  } {
    const palette =
      kind === 'songbird'
        ? { main: '#3876c9', belly: '#ebeef2', accent: '#1e3557', beak: '#d99e3c' }
        : kind === 'desert_finch'
          ? { main: '#d9a44c', belly: '#f2e4c4', accent: '#b85b37', beak: '#87482c' }
          : { main: '#ebf0f5', belly: '#ffffff', accent: '#3d4854', beak: '#d48d3b' };

    const mainMat = new THREE.MeshStandardMaterial({ color: palette.main, roughness: 0.72 });
    const bellyMat = new THREE.MeshStandardMaterial({ color: palette.belly, roughness: 0.80 });
    const accentMat = new THREE.MeshStandardMaterial({ color: palette.accent, roughness: 0.76 });
    const beakMat = new THREE.MeshStandardMaterial({ color: palette.beak, roughness: 0.6 });
    this.sharedMats.push(mainMat, bellyMat, accentMat, beakMat);

    const root = new THREE.Group();
    const body = new THREE.Group();
    root.add(body);

    const torso = new THREE.Mesh(this.birdBodyGeo, mainMat);
    body.add(torso);

    const belly = new THREE.Mesh(this.birdBellyGeo, bellyMat);
    belly.position.set(0, -0.04, 0.03);
    body.add(belly);

    const head = new THREE.Mesh(this.birdHeadGeo, mainMat);
    head.position.set(0, 0.11, 0.21);
    body.add(head);

    const crest = new THREE.Mesh(this.birdEarGeoPlaceholder(), accentMat);
    crest.position.set(0, 0.21, 0.19);
    crest.rotation.x = -0.35;
    body.add(crest);

    const beak = new THREE.Mesh(this.birdBeakGeo, beakMat);
    beak.position.set(0, 0.095, 0.355);
    body.add(beak);

    const eyeL = new THREE.Mesh(this.eyeGeo, this.eyeMat);
    eyeL.position.set(-0.078, 0.135, 0.285);
    body.add(eyeL);
    const eyeR = new THREE.Mesh(this.eyeGeo, this.eyeMat);
    eyeR.position.set(0.078, 0.135, 0.285);
    body.add(eyeR);

    const leftWing = new THREE.Group();
    leftWing.position.set(-0.14, 0.04, 0.0);
    const lwMesh = new THREE.Mesh(this.birdWingGeo, accentMat);
    lwMesh.position.set(-0.16, 0, -0.01);
    leftWing.add(lwMesh);
    body.add(leftWing);

    const rightWing = new THREE.Group();
    rightWing.position.set(0.14, 0.04, 0.0);
    const rwMesh = new THREE.Mesh(this.birdWingGeo, accentMat);
    rwMesh.position.set(0.16, 0, -0.01);
    rightWing.add(rwMesh);
    body.add(rightWing);

    const tail = new THREE.Group();
    tail.position.set(0, 0.03, -0.22);
    const tailMesh = new THREE.Mesh(this.birdTailGeo, accentMat);
    tailMesh.position.set(0, 0, -0.12);
    tail.add(tailMesh);
    body.add(tail);

    const seedMat = new THREE.MeshStandardMaterial({
      color: '#e03e38',
      roughness: 0.45,
      emissive: '#332211',
      emissiveIntensity: 0.25,
    });
    const seedMesh = new THREE.Mesh(this.seedPelletGeo, seedMat);
    seedMesh.position.set(0, 0.07, 0.43);
    seedMesh.visible = false;
    body.add(seedMesh);

    return { root, leftWing, rightWing, tail, body, seedMesh, seedMat };
  }

  private birdEarGeoPlaceholder(): THREE.BufferGeometry {
    return this.sqEarGeo;
  }

  private buildSquirrelRig(): {
    root: THREE.Group;
    tail: THREE.Group;
    body: THREE.Group;
    seedMesh: THREE.Mesh;
    seedMat: THREE.MeshStandardMaterial;
  } {
    const coatMat = new THREE.MeshStandardMaterial({ color: '#b85a2b', roughness: 0.85 });
    const bellyMat = new THREE.MeshStandardMaterial({ color: '#eeddc4', roughness: 0.9 });
    const tailMat = new THREE.MeshStandardMaterial({ color: '#c96832', roughness: 0.92 });
    this.sharedMats.push(coatMat, bellyMat, tailMat);

    const root = new THREE.Group();
    const body = new THREE.Group();
    body.position.y = 0.22;
    root.add(body);

    const torso = new THREE.Mesh(this.sqBodyGeo, coatMat);
    body.add(torso);

    const belly = new THREE.Mesh(this.birdBellyGeo, bellyMat);
    belly.position.set(0, -0.04, 0.03);
    body.add(belly);

    const head = new THREE.Mesh(this.sqHeadGeo, coatMat);
    head.position.set(0, 0.13, 0.23);
    body.add(head);

    const earL = new THREE.Mesh(this.sqEarGeo, coatMat);
    earL.position.set(-0.075, 0.25, 0.20);
    body.add(earL);
    const earR = new THREE.Mesh(this.sqEarGeo, coatMat);
    earR.position.set(0.075, 0.25, 0.20);
    body.add(earR);

    const eyeL = new THREE.Mesh(this.eyeGeo, this.eyeMat);
    eyeL.position.set(-0.08, 0.155, 0.305);
    body.add(eyeL);
    const eyeR = new THREE.Mesh(this.eyeGeo, this.eyeMat);
    eyeR.position.set(0.08, 0.155, 0.305);
    body.add(eyeR);

    const pawPositions = [
      [-0.09, -0.14, 0.12],
      [0.09, -0.14, 0.12],
      [-0.10, -0.14, -0.12],
      [0.10, -0.14, -0.12],
    ];
    for (const [px, py, pz] of pawPositions) {
      const paw = new THREE.Mesh(this.sqPawGeo, coatMat);
      paw.position.set(px, py, pz);
      body.add(paw);
    }

    const tail = new THREE.Group();
    tail.position.set(0, 0.06, -0.19);
    const tailMesh = new THREE.Mesh(this.sqTailGeo, tailMat);
    tailMesh.position.set(0, 0.16, -0.09);
    tailMesh.rotation.x = -0.35;
    tail.add(tailMesh);
    body.add(tail);

    const seedMat = new THREE.MeshStandardMaterial({
      color: '#966437',
      roughness: 0.45,
      emissive: '#332211',
      emissiveIntensity: 0.25,
    });
    const seedMesh = new THREE.Mesh(this.seedPelletGeo, seedMat);
    seedMesh.position.set(0, 0.08, 0.37);
    seedMesh.visible = false;
    body.add(seedMesh);

    return { root, tail, body, seedMesh, seedMat };
  }

  private pickBiomeKind(x: number, z: number): DisperserKind {
    const h = sampleTerrainFull(x, z, this.seedHash).height;
    const bw = sampleBiomes(x, z, h, sampleSlope(x, z, this.seedHash, 4), this.seedHash);
    if (bw.desert >= 0.45) return 'desert_finch';
    if (bw.snow >= 0.45) return 'snow_bird';
    if (bw.mountain >= 0.5) {
      return Math.random() < 0.5 ? 'squirrel' : 'snow_bird';
    }
    return Math.random() < 0.52 ? 'songbird' : 'squirrel';
  }

  private spawnEntity(kind: DisperserKind, gx: number, gz: number): DisperserEntity | null {
    const sample = sampleTerrainFull(gx, gz, this.seedHash);
    if (sample.inLake || sample.height < SEA_LEVEL + 0.8) return null;

    const isBird = kind !== 'squirrel';
    const id = this.nextId++;
    const y = isBird ? sample.height + 5.2 + Math.random() * 4.2 : sample.height;

    let root: THREE.Group;
    let leftWing: THREE.Group | undefined;
    let rightWing: THREE.Group | undefined;
    let tail: THREE.Group;
    let body: THREE.Group;
    let seedMesh: THREE.Mesh;
    let seedMat: THREE.MeshStandardMaterial;

    if (isBird) {
      const rig = this.buildBirdRig(kind);
      root = rig.root;
      leftWing = rig.leftWing;
      rightWing = rig.rightWing;
      tail = rig.tail;
      body = rig.body;
      seedMesh = rig.seedMesh;
      seedMat = rig.seedMat;
    } else {
      const rig = this.buildSquirrelRig();
      root = rig.root;
      tail = rig.tail;
      body = rig.body;
      seedMesh = rig.seedMesh;
      seedMat = rig.seedMat;
    }

    this.scene.add(root);

    const entityId = this.nextEntityId++;
    const maxHp = isBird ? 10 : 12;
    let entity!: DisperserEntity;

    const damageable: Damageable = {
      id: entityId,
      kind: 'enemy',
      maxHealth: maxHp,
      health: maxHp,
      get destroyed() {
        return entity.dead;
      },
      takeDamage: (event: DamageEvent): number => {
        if (entity.dead) return 0;
        const before = damageable.health;
        damageable.health = Math.max(0, damageable.health - event.amount);
        const dealt = before - damageable.health;
        if (dealt <= 0) return 0;

        this.callbacks?.onDisperserHit?.(Math.min(1, 0.45 + event.amount / 25));

        if (damageable.health <= 0) {
          entity.dead = true;
          this.callbacks?.onUnregisterTarget?.(entity.entityId);
          this.callbacks?.onDisperserDefeated?.(
            entity.kind,
            entity.x,
            entity.y,
            entity.z,
            entity.carriedSpecies,
          );
        } else {
          // Flee sharply away from threat if hit and still alive
          const fleeX = entity.x + event.dirX * (entity.isBird ? 18 : 12);
          const fleeZ = entity.z + event.dirZ * (entity.isBird ? 18 : 12);
          const fs = sampleTerrainFull(fleeX, fleeZ, this.seedHash);
          entity.targetX = fleeX;
          entity.targetZ = fleeZ;
          entity.targetY = entity.isBird ? fs.height + 7.5 : fs.height;
          entity.state = 'roam';
          entity.stateTimer = 4.0;
        }
        return dealt;
      },
    };

    const target: RegisteredWorldTarget = {
      damageable,
      getPosition: (out: THREE.Vector3) =>
        out.set(entity.x, entity.y - (entity.isBird ? 0.25 : 0), entity.z),
      radius: isBird ? 0.52 : 0.48,
      height: isBird ? 0.72 : 0.65,
    };

    entity = {
      id,
      entityId,
      kind,
      isBird,
      dead: false,
      damageable,
      target,
      root,
      leftWing,
      rightWing,
      tail,
      body,
      seedMesh,
      seedMat,
      x: gx,
      y,
      z: gz,
      yaw: randHash(id * 23) * Math.PI * 2,
      speed: isBird ? 6.8 + Math.random() * 1.8 : 4.2 + Math.random() * 1.1,
      phase: randHash(id * 41) * Math.PI * 2,
      state: 'seek_fruit',
      stateTimer: 1.5 + Math.random() * 2.5,
      targetX: gx,
      targetY: y,
      targetZ: gz,
      targetFruitId: -1,
      carriedSpecies: null,
    };

    this.callbacks?.onRegisterTarget?.(target);
    this.pickRoamTarget(entity, gx, gz);
    this.entities.push(entity);
    return entity;
  }

  private pickRoamTarget(e: DisperserEntity, anchorX: number, anchorZ: number): void {
    for (let attempt = 0; attempt < 6; attempt++) {
      const angle = Math.random() * Math.PI * 2;
      const dist = e.isBird ? 14 + Math.random() * 20 : 8 + Math.random() * 14;
      const tx = anchorX + Math.cos(angle) * dist;
      const tz = anchorZ + Math.sin(angle) * dist;
      const s = sampleTerrainFull(tx, tz, this.seedHash);
      if (s.inLake || s.height < SEA_LEVEL + 0.9) continue;
      e.targetX = tx;
      e.targetZ = tz;
      e.targetY = e.isBird ? s.height + 4.4 + Math.random() * 5.2 : s.height;
      return;
    }
    e.targetX = e.x;
    e.targetZ = e.z;
    e.targetY = e.y;
  }

  private pickDispersalSite(e: DisperserEntity): void {
    for (let attempt = 0; attempt < 8; attempt++) {
      const angle = Math.random() * Math.PI * 2;
      const dist = e.isBird ? 15 + Math.random() * 18 : 10 + Math.random() * 14;
      const tx = e.x + Math.cos(angle) * dist;
      const tz = e.z + Math.sin(angle) * dist;
      // Avoid dropping seeds right inside the spawn ruin stone circle
      const rdx = tx - this.safeZoneX;
      const rdz = tz - this.safeZoneZ;
      if (rdx * rdx + rdz * rdz < 14 * 14) continue;
      const s = sampleTerrainFull(tx, tz, this.seedHash);
      if (s.inLake || s.height < SEA_LEVEL + 1.0) continue;
      e.targetX = tx;
      e.targetZ = tz;
      e.targetY = s.height + (e.isBird ? 0.65 : 0);
      return;
    }
    this.pickRoamTarget(e, e.x, e.z);
  }

  private ensurePopulation(px: number, pz: number): void {
    if (!this.starterSpawned) {
      this.starterSpawned = true;
      const biomeKind = this.pickBiomeKind(px + 18, pz + 18);
      const starterKinds: DisperserKind[] =
        biomeKind === 'desert_finch'
          ? ['desert_finch', 'desert_finch', 'desert_finch']
          : biomeKind === 'snow_bird'
            ? ['snow_bird', 'snow_bird', 'squirrel']
            : ['songbird', 'songbird', 'squirrel', 'squirrel'];

      for (let i = 0; i < starterKinds.length && this.entities.length < this.maxActive; i++) {
        const angle = (i / starterKinds.length) * Math.PI * 2 + 0.5;
        const dist = 14 + i * 3.5;
        this.spawnEntity(starterKinds[i], px + Math.cos(angle) * dist, pz + Math.sin(angle) * dist);
      }
      return;
    }

    if (this.entities.length >= this.maxActive) return;

    const angle = Math.random() * Math.PI * 2;
    const dist = SPAWN_RING_MIN + Math.random() * (SPAWN_RING_MAX - SPAWN_RING_MIN);
    const sx = px + Math.cos(angle) * dist;
    const sz = pz + Math.sin(angle) * dist;
    const kind = this.pickBiomeKind(sx, sz);
    this.spawnEntity(kind, sx, sz);
  }

  public update(
    dt: number,
    elapsed: number,
    playerX: number,
    playerZ: number,
    originX: number,
    originZ: number,
    undergroundFactor: number,
    isNight: boolean,
  ): void {
    const isHidden = undergroundFactor >= 0.35;
    if (isHidden) {
      if (this.visible) {
        for (let i = 0; i < this.entities.length; i++) {
          this.entities[i].root.visible = false;
        }
        this.visible = false;
      }
      return;
    }
    this.visible = true;

    this.spawnCheckTimer += dt;
    if (!this.starterSpawned || this.spawnCheckTimer >= 2.2) {
      this.spawnCheckTimer = 0;
      this.ensurePopulation(playerX, playerZ);
    }

    const despawnSq = DESPAWN_DIST * DESPAWN_DIST;

    for (let i = this.entities.length - 1; i >= 0; i--) {
      const e = this.entities[i];
      e.root.visible = true;

      const pdx = e.x - playerX;
      const pdz = e.z - playerZ;
      if (e.dead || pdx * pdx + pdz * pdz > despawnSq) {
        if (!e.dead) {
          this.callbacks?.onUnregisterTarget?.(e.entityId);
        }
        this.scene.remove(e.root);
        e.seedMat.dispose();
        const last = this.entities.length - 1;
        if (i !== last) this.entities[i] = this.entities[last];
        this.entities.pop();
        continue;
      }

      e.stateTimer -= dt;
      const speedMult = isNight ? 0.52 : 1.0;

      if (e.state === 'seek_fruit') {
        if (e.targetFruitId === -1) {
          const fruit = this.ecosystem.findFruitTarget(
            e.x,
            e.z,
            34,
            !e.isBird,
            BIRD_SPECIES[e.kind],
          );
          if (fruit) {
            e.targetFruitId = fruit.id;
            e.targetX = fruit.x;
            e.targetY = e.isBird ? fruit.y + 0.15 : sampleTerrainFull(fruit.x, fruit.z, this.seedHash).height;
            e.targetZ = fruit.z;
            e.carriedSpecies = fruit.speciesId;
            e.seedMat.color.set(fruit.color);
          } else {
            e.state = 'roam';
            e.stateTimer = 2.6 + Math.random() * 2.5;
            this.pickRoamTarget(e, playerX, playerZ);
          }
        }
      }

      if (e.state === 'plant') {
        // Bob briefly while burying / dropping the seed
        if (e.body) {
          e.body.rotation.x = Math.sin(elapsed * 16 + e.phase) * (e.isBird ? 0.25 : 0.42);
        }
        if (e.stateTimer <= 0) {
          if (e.carriedSpecies) {
            // Squirrels bury nuts into soil, giving a germination moisture bonus!
            const moistureBonus = e.isBird ? 0.04 : 0.14;
            this.ecosystem.plantDispersedSeed(e.carriedSpecies, e.x, e.z, moistureBonus);
          }
          e.carriedSpecies = null;
          e.seedMesh.visible = false;
          e.state = 'rest';
          e.stateTimer = 1.6 + Math.random() * 2.2;
          if (e.body) e.body.rotation.x = 0;
        }
      } else if (e.state === 'rest') {
        if (e.body) e.body.rotation.x = 0;
        if (e.stateTimer <= 0) {
          e.state = 'seek_fruit';
          e.targetFruitId = -1;
          e.stateTimer = 2.0;
        }
      } else {
        // Move toward target
        const dx = e.targetX - e.x;
        const dz = e.targetZ - e.z;
        const horizDist = Math.hypot(dx, dz);
        const moveStep = e.speed * speedMult * dt;

        if (horizDist > 0.12) {
          const targetYaw = Math.atan2(dx, dz);
          let diff = targetYaw - e.yaw;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          e.yaw += diff * Math.min(1, dt * 6.5);

          const ratio = Math.min(1, moveStep / horizDist);
          e.x += dx * ratio;
          e.z += dz * ratio;
        }

        const groundY = sampleTerrainFull(e.x, e.z, this.seedHash).height;
        if (e.isBird) {
          const desiredY = Math.max(groundY + 0.5, e.targetY);
          e.y += (desiredY - e.y) * Math.min(1, dt * 3.8);
          e.y += Math.sin(elapsed * 5.2 + e.phase) * dt * 0.45;
        } else {
          const hop = Math.abs(Math.sin(elapsed * 12.5 + e.phase)) * 0.16;
          e.y = groundY + (horizDist > 0.8 ? hop : 0);
        }

        const reached = horizDist < 1.15 && (!e.isBird || Math.abs(e.targetY - e.y) < 1.4);
        if (reached || e.stateTimer <= -5.5) {
          if (e.state === 'seek_fruit' && e.targetFruitId !== -1) {
            const took = this.ecosystem.takeFruit(e.targetFruitId);
            e.targetFruitId = -1;
            if (took && e.carriedSpecies) {
              e.seedMesh.visible = true;
              e.state = 'carry';
              e.stateTimer = 8.0;
              this.pickDispersalSite(e);
            } else {
              e.carriedSpecies = null;
              e.state = 'roam';
              e.stateTimer = 2.4 + Math.random() * 2.0;
              this.pickRoamTarget(e, playerX, playerZ);
            }
          } else if (e.state === 'carry') {
            e.state = 'plant';
            e.stateTimer = e.isBird ? 0.55 : 1.15;
          } else {
            e.state = 'seek_fruit';
            e.targetFruitId = -1;
            e.stateTimer = 2.0;
          }
        }
      }

      // Procedural animation
      if (e.isBird && e.leftWing && e.rightWing && e.tail) {
        const flapping = e.state !== 'plant' && e.state !== 'rest';
        const flap = flapping
          ? Math.sin(elapsed * 18.5 + e.phase) * 0.72
          : 0.12 + Math.sin(elapsed * 3.0 + e.phase) * 0.06;
        e.leftWing.rotation.z = flap;
        e.rightWing.rotation.z = -flap;
        e.tail.rotation.x = Math.sin(elapsed * 6.0 + e.phase) * 0.08;
      } else if (!e.isBird && e.tail) {
        e.tail.rotation.x = Math.sin(elapsed * 7.5 + e.phase) * 0.16;
      }

      e.root.position.set(e.x - originX, e.y, e.z - originZ);
      e.root.rotation.y = e.yaw;
    }
  }

  public dispose(): void {
    for (let i = 0; i < this.entities.length; i++) {
      const e = this.entities[i];
      this.callbacks?.onUnregisterTarget?.(e.entityId);
      this.scene.remove(e.root);
      e.seedMat.dispose();
    }
    this.entities.length = 0;
    for (let i = 0; i < this.sharedGeos.length; i++) {
      this.sharedGeos[i].dispose();
    }
    for (let i = 0; i < this.sharedMats.length; i++) {
      this.sharedMats[i].dispose();
    }
  }
}
