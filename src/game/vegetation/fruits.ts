import * as THREE from 'three';
import { mix32 } from '../noise';
import { sampleTerrainFull } from '../terrainMath';
import { PlantInstance } from './simulation';
import { VegetationRenderer } from './renderer';
import { SPECIES_BY_ID, SpeciesId } from './species';

export type FruitShape = 'round' | 'cone' | 'acorn' | 'cluster';

export interface FruitSpec {
  speciesId: SpeciesId;
  name: string;
  shape: FruitShape;
  unripeColor: string;
  ripeColor: string;
  decayColor: string;
  /** Visual radius/scale in metres when fully ripe. */
  size: number;
  /** Average seconds to grow from tiny bud to fully ripe on the tree. */
  growSec: number;
  /** Average seconds a ripe fruit lingers before detaching & falling. */
  hangRipeSec: number;
  /** Average seconds sitting on ground before testing optimal germination conditions. */
  germinateCheckSec: number;
  /** Seconds before an ungerminated/suboptimal fallen fruit decays away. */
  decaySec: number;
  /** Maximum concurrent hanging fruits per mature tree/shrub. */
  maxPerTree: number;
  /** Minimum Liebig environmental suitability [0..1] required to germinate into a new plant. */
  germinateThreshold: number;
  /** Fraction of canopy height where fruits hang [min, max]. */
  heightFrac: readonly [number, number];
  /** Fraction of canopy radius where fruits hang [min, max]. */
  radiusFrac: readonly [number, number];
}

export const FRUIT_SPECS: Partial<Record<SpeciesId, FruitSpec>> = {
  // Forest
  apple_tree: {
    speciesId: 'apple_tree',
    name: 'Apple',
    shape: 'round',
    unripeColor: '#6fa838',
    ripeColor: '#e03e38',
    decayColor: '#6b4730',
    size: 0.24,
    growSec: 12,
    hangRipeSec: 10,
    germinateCheckSec: 9,
    decaySec: 26,
    maxPerTree: 4,
    germinateThreshold: 0.34,
    heightFrac: [0.56, 0.84],
    radiusFrac: [0.46, 0.84],
  },
  oak: {
    speciesId: 'oak',
    name: 'Acorn',
    shape: 'acorn',
    unripeColor: '#76913d',
    ripeColor: '#966437',
    decayColor: '#4e3926',
    size: 0.21,
    growSec: 14,
    hangRipeSec: 11,
    germinateCheckSec: 10,
    decaySec: 28,
    maxPerTree: 4,
    germinateThreshold: 0.34,
    heightFrac: [0.56, 0.82],
    radiusFrac: [0.44, 0.86],
  },
  birch: {
    speciesId: 'birch',
    name: 'Birch Catkin',
    shape: 'cone',
    unripeColor: '#7da140',
    ripeColor: '#cfc553',
    decayColor: '#6e6437',
    size: 0.20,
    growSec: 13,
    hangRipeSec: 10,
    germinateCheckSec: 10,
    decaySec: 25,
    maxPerTree: 3,
    germinateThreshold: 0.34,
    heightFrac: [0.58, 0.85],
    radiusFrac: [0.38, 0.78],
  },
  // Mountain
  pine: {
    speciesId: 'pine',
    name: 'Pinecone',
    shape: 'cone',
    unripeColor: '#5c7a3b',
    ripeColor: '#8d5b34',
    decayColor: '#4d3724',
    size: 0.23,
    growSec: 15,
    hangRipeSec: 12,
    germinateCheckSec: 11,
    decaySec: 30,
    maxPerTree: 3,
    germinateThreshold: 0.34,
    heightFrac: [0.48, 0.82],
    radiusFrac: [0.36, 0.78],
  },
  fir: {
    speciesId: 'fir',
    name: 'Fir Cone',
    shape: 'cone',
    unripeColor: '#507240',
    ripeColor: '#785a3a',
    decayColor: '#463829',
    size: 0.23,
    growSec: 15,
    hangRipeSec: 12,
    germinateCheckSec: 11,
    decaySec: 30,
    maxPerTree: 3,
    germinateThreshold: 0.34,
    heightFrac: [0.50, 0.84],
    radiusFrac: [0.36, 0.78],
  },
  // Desert
  date_palm: {
    speciesId: 'date_palm',
    name: 'Date',
    shape: 'cluster',
    unripeColor: '#a89f38',
    ripeColor: '#e39a28',
    decayColor: '#694423',
    size: 0.27,
    growSec: 14,
    hangRipeSec: 11,
    germinateCheckSec: 10,
    decaySec: 26,
    maxPerTree: 4,
    germinateThreshold: 0.32,
    heightFrac: [0.76, 0.88],
    radiusFrac: [0.22, 0.42],
  },
  saguaro_cactus: {
    speciesId: 'saguaro_cactus',
    name: 'Prickly Pear',
    shape: 'round',
    unripeColor: '#7d8f3f',
    ripeColor: '#df427e',
    decayColor: '#6e2d44',
    size: 0.22,
    growSec: 16,
    hangRipeSec: 12,
    germinateCheckSec: 12,
    decaySec: 28,
    maxPerTree: 2,
    germinateThreshold: 0.32,
    heightFrac: [0.80, 0.96],
    radiusFrac: [0.16, 0.42],
  },
  // Snow
  spruce: {
    speciesId: 'spruce',
    name: 'Spruce Cone',
    shape: 'cone',
    unripeColor: '#4b6e58',
    ripeColor: '#82573c',
    decayColor: '#493529',
    size: 0.23,
    growSec: 16,
    hangRipeSec: 12,
    germinateCheckSec: 12,
    decaySec: 32,
    maxPerTree: 3,
    germinateThreshold: 0.32,
    heightFrac: [0.46, 0.82],
    radiusFrac: [0.36, 0.78],
  },
  dwarf_willow: {
    speciesId: 'dwarf_willow',
    name: 'Snow Berry',
    shape: 'round',
    unripeColor: '#6d9070',
    ripeColor: '#cc3f6d',
    decayColor: '#5e2c3e',
    size: 0.14,
    growSec: 11,
    hangRipeSec: 10,
    germinateCheckSec: 9,
    decaySec: 24,
    maxPerTree: 3,
    germinateThreshold: 0.30,
    heightFrac: [0.50, 0.86],
    radiusFrac: [0.42, 0.84],
  },
};

export type FruitState = 'hanging' | 'falling' | 'fallen';

export interface ActiveFruit {
  id: number;
  plantId: number;
  speciesId: SpeciesId;
  shape: FruitShape;
  state: FruitState;
  /** World coordinates (global, pre-floating-origin). */
  x: number;
  y: number;
  z: number;
  vy: number;
  vx: number;
  vz: number;
  groundY: number;
  bounced: boolean;
  /** Local attachment offset relative to tree base at scale=1 (scaled by tree.scale). */
  offsetX: number;
  offsetY: number;
  offsetZ: number;
  /** Growth progress 0..1 on the tree. */
  growth: number;
  /** Time spent ripe while still hanging. */
  ripeAge: number;
  /** Target ripe duration before detaching. */
  hangRipeSec: number;
  /** Time spent resting on ground. */
  groundAge: number;
  /** True once germination check has fired. */
  checkedGermination: boolean;
  /** Rotation & sway phase. */
  rotY: number;
  rotZ: number;
  phase: number;
  /** Extra moisture bonus when buried by a seed-dispersing squirrel. */
  moistureBonus: number;
  /** True if planted by an animal disperser (skips hanging/falling). */
  fromDisperser: boolean;
}

export interface FruitTargetInfo {
  id: number;
  speciesId: SpeciesId;
  x: number;
  y: number;
  z: number;
  state: FruitState;
  color: string;
}

interface SproutEffect {
  x: number;
  y: number;
  z: number;
  age: number;
  duration: number;
  isDisperser: boolean;
}

const MAX_ROUND = 160;
const MAX_CONE = 180;
const MAX_ACORN = 130;
const MAX_CLUSTER = 96;
const MAX_SPROUTS = 24;
const MAX_ACTIVE_FRUITS = 260;

const _mat4 = new THREE.Matrix4();
const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler();
const _scale = new THREE.Vector3();
const _color = new THREE.Color();
const _tmpColorA = new THREE.Color();
const _tmpColorB = new THREE.Color();
const _sproutGreen = new THREE.Color('#6ee86b');
const _disperserGold = new THREE.Color('#f4d268');

function hashRand(seed: number): number {
  return (mix32(seed) >>> 0) / 4294967296;
}

/**
 * Build a soft low-poly geometry matching each biome fruit silhouette.
 */
function buildFruitGeometry(shape: FruitShape): THREE.BufferGeometry {
  if (shape === 'round') {
    const geo = new THREE.IcosahedronGeometry(1, 1);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      // Slight dimple on top/bottom for an unmistakable apple/berry silhouette
      const pole = Math.abs(y);
      const squashY = y * 0.90 - (pole > 0.72 ? Math.sign(y) * 0.08 : 0);
      pos.setXYZ(i, x, squashY, z);
    }
    geo.computeVertexNormals();
    return geo;
  }
  if (shape === 'cone') {
    const geo = new THREE.ConeGeometry(0.68, 2.05, 7, 2);
    // Point cone downward so pine/spruce/fir cones & birch catkins hang naturally
    geo.rotateX(Math.PI);
    geo.computeVertexNormals();
    return geo;
  }
  if (shape === 'acorn') {
    const geo = new THREE.SphereGeometry(0.85, 8, 7);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const taper = y < 0 ? 0.74 + (y + 0.85) * 0.28 : 1.08;
      pos.setXYZ(i, x * taper, y * 1.18, z * taper);
    }
    geo.computeVertexNormals();
    return geo;
  }
  // Date cluster (plump teardrop bunch)
  const geo = new THREE.OctahedronGeometry(0.95, 1);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const flare = y > 0 ? 0.65 : 1.05;
    pos.setXYZ(i, x * 0.82 * flare, y * 1.42, z * 0.82 * flare);
  }
  geo.computeVertexNormals();
  return geo;
}

export class EcosystemSystem {
  private readonly scene: THREE.Scene;
  private readonly vegetation: VegetationRenderer;
  private readonly isMobile: boolean;
  private seedHash: number;

  private readonly meshes: Record<FruitShape, THREE.InstancedMesh>;
  private readonly capacities: Record<FruitShape, number> = {
    round: MAX_ROUND,
    cone: MAX_CONE,
    acorn: MAX_ACORN,
    cluster: MAX_CLUSTER,
  };
  private readonly fruitMat: THREE.MeshStandardMaterial;
  private readonly sproutGeo: THREE.OctahedronGeometry;
  private readonly sproutMat: THREE.MeshBasicMaterial;
  private readonly sproutMesh: THREE.InstancedMesh;

  private readonly fruits: ActiveFruit[] = [];
  private readonly treeFruitCount = new Map<number, number>();
  private readonly sprouts: SproutEffect[] = [];
  private readonly nearbyPlantsBuf: PlantInstance[] = [];

  private nextFruitId = 1;
  private spawnTimer = 0;
  private lastRadiusCheckX = Number.NaN;
  private lastRadiusCheckZ = Number.NaN;
  private starterSeeded = false;
  private visible = true;
  private rainGrowthBoost = 1.0;

  private readonly activeRadius: number;
  private readonly maxFruits: number;

  constructor(
    scene: THREE.Scene,
    vegetation: VegetationRenderer,
    seedHash: number,
    isMobile: boolean,
  ) {
    this.scene = scene;
    this.vegetation = vegetation;
    this.seedHash = seedHash;
    this.isMobile = isMobile;
    this.activeRadius = isMobile ? 54 : 72;
    this.maxFruits = isMobile ? 165 : MAX_ACTIVE_FRUITS;

    this.fruitMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.44,
      metalness: 0.04,
      emissive: new THREE.Color('#282018'),
      emissiveIntensity: 0.16,
    });

    const roundGeo = buildFruitGeometry('round');
    const coneGeo = buildFruitGeometry('cone');
    const acornGeo = buildFruitGeometry('acorn');
    const clusterGeo = buildFruitGeometry('cluster');

    const makePool = (geo: THREE.BufferGeometry, cap: number) => {
      const m = new THREE.InstancedMesh(geo, this.fruitMat, cap);
      m.count = 0;
      m.visible = false;
      m.castShadow = false;
      m.receiveShadow = true;
      m.frustumCulled = false;
      scene.add(m);
      return m;
    };

    this.meshes = {
      round: makePool(roundGeo, MAX_ROUND),
      cone: makePool(coneGeo, MAX_CONE),
      acorn: makePool(acornGeo, MAX_ACORN),
      cluster: makePool(clusterGeo, MAX_CLUSTER),
    };

    this.sproutGeo = new THREE.OctahedronGeometry(0.22, 0);
    this.sproutMat = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });
    this.sproutMesh = new THREE.InstancedMesh(this.sproutGeo, this.sproutMat, MAX_SPROUTS);
    this.sproutMesh.count = 0;
    this.sproutMesh.visible = false;
    this.sproutMesh.frustumCulled = false;
    scene.add(this.sproutMesh);
  }

  public resetSeed(seedHash: number): void {
    this.seedHash = seedHash;
    this.fruits.length = 0;
    this.treeFruitCount.clear();
    this.sprouts.length = 0;
    this.nextFruitId = 1;
    this.spawnTimer = 0;
    this.lastRadiusCheckX = Number.NaN;
    this.lastRadiusCheckZ = Number.NaN;
    this.starterSeeded = false;
    this.hideAllMeshes();
  }

  private hideAllMeshes(): void {
    (Object.keys(this.meshes) as FruitShape[]).forEach((k) => {
      this.meshes[k].count = 0;
      this.meshes[k].visible = false;
    });
    this.sproutMesh.count = 0;
    this.sproutMesh.visible = false;
  }

  /**
   * Fast-forward fruit ripening, dropping, and germination when the player sleeps to morning.
   */
  public advanceTime(seconds: number): void {
    if (seconds <= 0) return;
    const steps = Math.min(10, Math.max(1, Math.ceil(seconds / 3)));
    const stepDt = seconds / steps;
    for (let s = 0; s < steps; s++) {
      this.stepSimulation(stepDt, this.lastRadiusCheckX || 0, this.lastRadiusCheckZ || 0, true);
    }
  }

  /**
   * Let a seed-dispersing bird or squirrel drop/bury a real seed on the ground.
   * Squirrels pass `moistureBonus > 0` because burying improves germination odds.
   */
  public plantDispersedSeed(
    speciesId: SpeciesId,
    gx: number,
    gz: number,
    moistureBonus = 0,
  ): boolean {
    const spec = FRUIT_SPECS[speciesId];
    if (!spec) return false;
    const groundY = sampleTerrainFull(gx, gz, this.seedHash).height;

    // Emit a golden seed-drop shimmer
    this.emitSprout(gx, groundY + 0.2, gz, true);

    if (this.fruits.length >= this.maxFruits) {
      // Directly try sprouting if fruit pool is full
      const created = this.vegetation.spawnDynamicPlant(
        speciesId,
        gx,
        gz,
        0.35,
        spec.germinateThreshold - moistureBonus * 0.5,
        0.54,
        moistureBonus,
      );
      if (created) {
        this.emitSprout(gx, groundY + 0.35, gz, false);
        return true;
      }
      return false;
    }

    const id = this.nextFruitId++;
    this.fruits.push({
      id,
      plantId: -1,
      speciesId,
      shape: spec.shape,
      state: 'fallen',
      x: gx,
      y: groundY + spec.size * 0.45,
      z: gz,
      vy: 0,
      vx: 0,
      vz: 0,
      groundY,
      bounced: true,
      offsetX: 0,
      offsetY: 0,
      offsetZ: 0,
      growth: 1,
      ripeAge: 0,
      hangRipeSec: spec.hangRipeSec,
      groundAge: Math.max(0, spec.germinateCheckSec - 4.0),
      checkedGermination: false,
      rotY: hashRand(id * 31) * Math.PI * 2,
      rotZ: (hashRand(id * 47) - 0.5) * 0.6,
      phase: hashRand(id * 59) * Math.PI * 2,
      moistureBonus,
      fromDisperser: true,
    });
    return true;
  }

  /**
   * Find the nearest ripe hanging or fallen fruit matching optional species filter
   * for seed-dispersing wildlife.
   */
  public findFruitTarget(
    gx: number,
    gz: number,
    radius: number,
    preferFallen: boolean,
    allowedSpecies?: ReadonlySet<SpeciesId>,
  ): FruitTargetInfo | null {
    const rSq = radius * radius;
    let best: ActiveFruit | null = null;
    let bestScore = Number.POSITIVE_INFINITY;

    for (let i = 0; i < this.fruits.length; i++) {
      const f = this.fruits[i];
      if (f.state === 'falling') continue;
      if (f.state === 'hanging' && f.growth < 0.85) continue;
      if (f.fromDisperser) continue; // Don't steal seeds just planted by animals
      if (allowedSpecies && !allowedSpecies.has(f.speciesId)) continue;
      const dx = f.x - gx;
      const dz = f.z - gz;
      const dSq = dx * dx + dz * dz;
      if (dSq > rSq) continue;

      let score = dSq;
      if (preferFallen && f.state === 'fallen') score *= 0.35;
      else if (!preferFallen && f.state === 'hanging') score *= 0.55;

      if (score < bestScore) {
        bestScore = score;
        best = f;
      }
    }

    if (!best) return null;
    const spec = FRUIT_SPECS[best.speciesId];
    return {
      id: best.id,
      speciesId: best.speciesId,
      x: best.x,
      y: best.y,
      z: best.z,
      state: best.state,
      color: spec?.ripeColor ?? '#d94c3e',
    };
  }

  /** Remove a fruit when plucked/gathered by a bird or squirrel. */
  public takeFruit(fruitId: number): boolean {
    for (let i = 0; i < this.fruits.length; i++) {
      const f = this.fruits[i];
      if (f.id !== fruitId) continue;
      this.removeFruitAt(i);
      return true;
    }
    return false;
  }

  /** Find the nearest fallen fruit within `radius` metres for player pickup. */
  public findNearestFallenFruit(
    gx: number,
    gz: number,
    radius: number,
  ): { id: number; speciesId: SpeciesId; name: string; x: number; y: number; z: number } | null {
    const rSq = radius * radius;
    let best: ActiveFruit | null = null;
    let bestDistSq = rSq;
    for (let i = 0; i < this.fruits.length; i++) {
      const f = this.fruits[i];
      if (f.state !== 'fallen') continue;
      const dx = f.x - gx;
      const dz = f.z - gz;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        best = f;
      }
    }
    if (!best) return null;
    const spec = FRUIT_SPECS[best.speciesId];
    return {
      id: best.id,
      speciesId: best.speciesId,
      name: spec?.name ?? 'Fruit',
      x: best.x,
      y: best.y,
      z: best.z,
    };
  }

  private removeFruitAt(index: number): void {
    const f = this.fruits[index];
    if (f.state === 'hanging' && f.plantId !== -1) {
      const prev = this.treeFruitCount.get(f.plantId) ?? 0;
      if (prev <= 1) this.treeFruitCount.delete(f.plantId);
      else this.treeFruitCount.set(f.plantId, prev - 1);
    }
    const last = this.fruits.length - 1;
    if (index !== last) this.fruits[index] = this.fruits[last];
    this.fruits.pop();
  }

  private emitSprout(x: number, y: number, z: number, isDisperser: boolean): void {
    if (this.sprouts.length >= MAX_SPROUTS) {
      this.sprouts.shift();
    }
    this.sprouts.push({
      x,
      y,
      z,
      age: 0,
      duration: isDisperser ? 1.1 : 1.8,
      isDisperser,
    });
  }

  private spawnFruitOnPlant(
    plant: PlantInstance,
    initialGrowth: number,
  ): ActiveFruit | null {
    const spec = FRUIT_SPECS[plant.speciesId];
    if (!spec) return null;
    const current = this.treeFruitCount.get(plant.id) ?? 0;
    if (current >= spec.maxPerTree) return null;
    if (this.fruits.length >= this.maxFruits) return null;

    const sp = SPECIES_BY_ID[plant.speciesId];
    const id = this.nextFruitId++;
    const seed = mix32(plant.id ^ (id * 2654435761) ^ this.seedHash);

    const angle = hashRand(seed + 11) * Math.PI * 2;
    const rFrac = spec.radiusFrac[0] + hashRand(seed + 23) * (spec.radiusFrac[1] - spec.radiusFrac[0]);
    const hFrac = spec.heightFrac[0] + hashRand(seed + 37) * (spec.heightFrac[1] - spec.heightFrac[0]);

    const ox = Math.cos(angle) * sp.visuals.canopyRadius * rFrac;
    const oz = Math.sin(angle) * sp.visuals.canopyRadius * rFrac;
    const oy = sp.visuals.matureHeight * hFrac;

    const wx = plant.x + ox * plant.scale;
    const wy = plant.y + oy * plant.scale;
    const wz = plant.z + oz * plant.scale;

    const f: ActiveFruit = {
      id,
      plantId: plant.id,
      speciesId: plant.speciesId,
      shape: spec.shape,
      state: 'hanging',
      x: wx,
      y: wy,
      z: wz,
      vy: 0,
      vx: 0,
      vz: 0,
      groundY: plant.y,
      bounced: false,
      offsetX: ox,
      offsetY: oy,
      offsetZ: oz,
      growth: initialGrowth,
      ripeAge: initialGrowth >= 1 ? hashRand(seed + 71) * spec.hangRipeSec * 0.55 : 0,
      hangRipeSec: spec.hangRipeSec * (0.72 + hashRand(seed + 83) * 0.65),
      groundAge: 0,
      checkedGermination: false,
      rotY: hashRand(seed + 97) * Math.PI * 2,
      rotZ: (hashRand(seed + 109) - 0.5) * 0.35,
      phase: hashRand(seed + 127) * Math.PI * 2,
      moistureBonus: 0,
      fromDisperser: false,
    };

    this.fruits.push(f);
    this.treeFruitCount.set(plant.id, current + 1);
    return f;
  }

  private populateNearbyTrees(gx: number, gz: number, seedStarter: boolean): void {
    const count = this.vegetation.getLoadedFruitingPlantsNear(
      gx,
      gz,
      this.activeRadius,
      this.nearbyPlantsBuf,
    );
    if (count === 0) return;

    // Limit scan budget per tick
    const maxAttempts = seedStarter ? Math.min(count, 58) : Math.min(count, 10);
    const startIdx = seedStarter ? 0 : Math.floor(Math.random() * count);

    for (let k = 0; k < maxAttempts; k++) {
      if (this.fruits.length >= this.maxFruits) break;
      const p = this.nearbyPlantsBuf[(startIdx + k) % count];
      const spec = FRUIT_SPECS[p.speciesId];
      if (!spec) continue;
      const existing = this.treeFruitCount.get(p.id) ?? 0;
      if (existing >= spec.maxPerTree) continue;

      if (seedStarter) {
        // Give nearby spawn trees a natural mix of growing and ripe hanging fruits right away
        const toAdd = Math.min(spec.maxPerTree - existing, 2);
        for (let j = 0; j < toAdd; j++) {
          const initialGrowth = j === 0 ? 0.88 + Math.random() * 0.12 : 0.32 + Math.random() * 0.55;
          const created = this.spawnFruitOnPlant(p, initialGrowth);
          // Also drop a few starter fallen fruits beneath nearby trees
          if (created && j === 0 && k < 10 && Math.random() < 0.45 && this.fruits.length < this.maxFruits) {
            const dropAngle = Math.random() * Math.PI * 2;
            const dropDist = 1.6 + Math.random() * 2.8;
            const dx = p.x + Math.cos(dropAngle) * dropDist;
            const dz = p.z + Math.sin(dropAngle) * dropDist;
            const gy = sampleTerrainFull(dx, dz, this.seedHash).height;
            const id = this.nextFruitId++;
            this.fruits.push({
              id,
              plantId: -1,
              speciesId: p.speciesId,
              shape: spec.shape,
              state: 'fallen',
              x: dx,
              y: gy + spec.size * 0.55,
              z: dz,
              vy: 0,
              vx: 0,
              vz: 0,
              groundY: gy,
              bounced: true,
              offsetX: 0,
              offsetY: 0,
              offsetZ: 0,
              growth: 1,
              ripeAge: 0,
              hangRipeSec: spec.hangRipeSec,
              groundAge: Math.random() * spec.germinateCheckSec * 0.4,
              checkedGermination: false,
              rotY: Math.random() * Math.PI * 2,
              rotZ: (Math.random() - 0.5) * 0.8,
              phase: Math.random() * Math.PI * 2,
              moistureBonus: 0,
              fromDisperser: false,
            });
          }
        }
      } else if (Math.random() < 0.55) {
        this.spawnFruitOnPlant(p, 0.16);
      }
    }

    if (seedStarter && count > 0) {
      this.starterSeeded = true;
    }
  }

  private stepSimulation(dt: number, gx: number, gz: number, skipFarCull = false): void {
    const cullSq = (this.activeRadius + 18) * (this.activeRadius + 18);

    for (let i = this.fruits.length - 1; i >= 0; i--) {
      const f = this.fruits[i];
      const spec = FRUIT_SPECS[f.speciesId];
      if (!spec) {
        this.removeFruitAt(i);
        continue;
      }

      if (!skipFarCull) {
        const dx = f.x - gx;
        const dz = f.z - gz;
        if (dx * dx + dz * dz > cullSq) {
          this.removeFruitAt(i);
          continue;
        }
      }

      if (f.state === 'hanging') {
        const plant = this.vegetation.getPlantById(f.plantId);
        if (!plant || plant.stage === 'dead') {
          // Tree died or was felled -> detach and fall naturally!
          const prev = this.treeFruitCount.get(f.plantId) ?? 0;
          if (prev <= 1) this.treeFruitCount.delete(f.plantId);
          else this.treeFruitCount.set(f.plantId, prev - 1);
          f.plantId = -1;
          f.state = 'falling';
          f.groundY = sampleTerrainFull(f.x, f.z, this.seedHash).height;
          f.vy = -0.3;
          f.vx = (Math.random() - 0.5) * 1.1;
          f.vz = (Math.random() - 0.5) * 1.1;
          continue;
        }

        // Keep fruit anchored to living tree's current scale/position
        f.x = plant.x + f.offsetX * plant.scale;
        f.y = plant.y + f.offsetY * plant.scale;
        f.z = plant.z + f.offsetZ * plant.scale;

        if (f.growth < 1) {
          f.growth = Math.min(1, f.growth + (dt * this.rainGrowthBoost) / spec.growSec);
        } else {
          f.ripeAge += dt;
          if (f.ripeAge >= f.hangRipeSec) {
            const prev = this.treeFruitCount.get(f.plantId) ?? 0;
            if (prev <= 1) this.treeFruitCount.delete(f.plantId);
            else this.treeFruitCount.set(f.plantId, prev - 1);
            f.plantId = -1;
            f.state = 'falling';
            f.groundY = sampleTerrainFull(f.x, f.z, this.seedHash).height;
            f.vy = -0.4;
            const driftA = hashRand(f.id * 73) * Math.PI * 2;
            const driftSpd = 0.55 + hashRand(f.id * 89) * 0.95;
            f.vx = Math.cos(driftA) * driftSpd;
            f.vz = Math.sin(driftA) * driftSpd;
          }
        }
      } else if (f.state === 'falling') {
        f.vy -= 9.8 * dt;
        f.x += f.vx * dt;
        f.y += f.vy * dt;
        f.z += f.vz * dt;
        f.rotZ += dt * 2.4;

        const restY = f.groundY + spec.size * 0.52;
        if (f.y <= restY) {
          f.y = restY;
          if (!f.bounced && Math.abs(f.vy) > 2.2) {
            f.bounced = true;
            f.vy = Math.abs(f.vy) * 0.28;
            f.vx *= 0.45;
            f.vz *= 0.45;
            f.groundY = sampleTerrainFull(f.x, f.z, this.seedHash).height;
          } else {
            f.state = 'fallen';
            f.vy = 0;
            f.vx = 0;
            f.vz = 0;
            f.groundAge = 0;
          }
        }
      } else {
        // Resting on ground — test optimal conditions & germinate or decay
        f.groundAge += dt;
        if (!f.checkedGermination && f.groundAge >= spec.germinateCheckSec) {
          f.checkedGermination = true;
          const threshold = Math.max(0.24, spec.germinateThreshold - f.moistureBonus * 0.55);
          const suit = this.vegetation.getSuitabilityAt(f.speciesId, f.x, f.z, f.moistureBonus);
          if (suit !== null && suit >= threshold) {
            const seedling = this.vegetation.spawnDynamicPlant(
              f.speciesId,
              f.x,
              f.z,
              0.25,
              threshold,
              0.55,
              f.moistureBonus,
            );
            if (seedling) {
              this.emitSprout(f.x, f.groundY + 0.3, f.z, false);
              this.removeFruitAt(i);
              continue;
            }
          }
        }

        if (f.groundAge >= spec.decaySec) {
          this.removeFruitAt(i);
        }
      }
    }

    // Update sprout bursts
    for (let i = this.sprouts.length - 1; i >= 0; i--) {
      this.sprouts[i].age += dt;
      if (this.sprouts[i].age >= this.sprouts[i].duration) {
        this.sprouts.splice(i, 1);
      }
    }
  }

  public update(
    dt: number,
    elapsed: number,
    playerX: number,
    playerZ: number,
    originX: number,
    originZ: number,
    undergroundFactor: number,
    rainBoost = 1.0,
  ): void {
    this.rainGrowthBoost = Math.max(1, rainBoost);
    const isHidden = undergroundFactor >= 0.35;
    if (isHidden) {
      if (this.visible) {
        this.hideAllMeshes();
        this.visible = false;
      }
      return;
    }
    this.visible = true;

    this.lastRadiusCheckX = playerX;
    this.lastRadiusCheckZ = playerZ;

    // Seed initial hanging & fallen fruits once chunks near spawn finish loading
    this.spawnTimer += dt * this.rainGrowthBoost;
    if (!this.starterSeeded) {
      if (this.spawnTimer >= 0.25) {
        this.spawnTimer = 0;
        this.populateNearbyTrees(playerX, playerZ, true);
      }
    } else if (this.spawnTimer >= 1.2) {
      this.spawnTimer = 0;
      this.populateNearbyTrees(playerX, playerZ, false);
    }

    this.stepSimulation(dt, playerX, playerZ, false);

    // Pack instanced fruit meshes
    const counts: Record<FruitShape, number> = {
      round: 0,
      cone: 0,
      acorn: 0,
      cluster: 0,
    };

    for (let i = 0; i < this.fruits.length; i++) {
      const f = this.fruits[i];
      const spec = FRUIT_SPECS[f.speciesId];
      if (!spec) continue;
      const cap = this.capacities[f.shape];
      const idx = counts[f.shape];
      if (idx >= cap) continue;

      let scale = spec.size;
      if (f.state === 'hanging') {
        scale *= 0.28 + 0.72 * f.growth;
        _tmpColorA.set(spec.unripeColor);
        _tmpColorB.set(spec.ripeColor);
        _color.copy(_tmpColorA).lerp(_tmpColorB, Math.min(1, f.growth * 1.15));
      } else if (f.state === 'falling') {
        _color.set(spec.ripeColor);
      } else {
        const decayStart = spec.decaySec * 0.55;
        if (f.groundAge > decayStart) {
          const t = Math.min(1, (f.groundAge - decayStart) / (spec.decaySec - decayStart));
          _tmpColorA.set(spec.ripeColor);
          _tmpColorB.set(spec.decayColor);
          _color.copy(_tmpColorA).lerp(_tmpColorB, t);
          scale *= Math.max(0.32, 1 - t * 0.65);
        } else {
          _color.set(spec.ripeColor);
        }
      }

      const sway =
        f.state === 'hanging' ? Math.sin(elapsed * 2.1 + f.phase) * 0.08 : 0;

      _pos.set(f.x - originX, f.y, f.z - originZ);
      _euler.set(sway * 0.6, f.rotY, f.rotZ + sway, 'YXZ');
      _quat.setFromEuler(_euler);
      _scale.setScalar(scale);
      _mat4.compose(_pos, _quat, _scale);

      const mesh = this.meshes[f.shape];
      mesh.setMatrixAt(idx, _mat4);
      mesh.setColorAt(idx, _color);
      counts[f.shape] = idx + 1;
    }

    (Object.keys(this.meshes) as FruitShape[]).forEach((shape) => {
      const m = this.meshes[shape];
      m.count = counts[shape];
      m.visible = m.count > 0;
      if (m.count > 0) {
        m.instanceMatrix.needsUpdate = true;
        if (m.instanceColor) m.instanceColor.needsUpdate = true;
      }
    });

    // Pack sprout / seed-drop shimmers
    let sc = 0;
    for (let i = 0; i < this.sprouts.length && sc < MAX_SPROUTS; i++) {
      const s = this.sprouts[i];
      const t = s.age / s.duration;
      const lift = t * (s.isDisperser ? 0.8 : 1.7);
      const pulse = Math.sin(t * Math.PI) * (s.isDisperser ? 0.7 : 1.25);
      _pos.set(s.x - originX, s.y + lift, s.z - originZ);
      _euler.set(elapsed * 1.8, elapsed * 2.4 + i, 0);
      _quat.setFromEuler(_euler);
      _scale.setScalar(Math.max(0.01, pulse));
      _mat4.compose(_pos, _quat, _scale);
      this.sproutMesh.setMatrixAt(sc, _mat4);
      this.sproutMesh.setColorAt(sc, s.isDisperser ? _disperserGold : _sproutGreen);
      sc++;
    }
    this.sproutMesh.count = sc;
    this.sproutMesh.visible = sc > 0;
    if (sc > 0) {
      this.sproutMesh.instanceMatrix.needsUpdate = true;
      if (this.sproutMesh.instanceColor) this.sproutMesh.instanceColor.needsUpdate = true;
    }
  }

  public dispose(): void {
    (Object.keys(this.meshes) as FruitShape[]).forEach((k) => {
      const m = this.meshes[k];
      this.scene.remove(m);
      m.geometry.dispose();
    });
    this.fruitMat.dispose();
    this.scene.remove(this.sproutMesh);
    this.sproutGeo.dispose();
    this.sproutMat.dispose();
    this.fruits.length = 0;
    this.treeFruitCount.clear();
    this.sprouts.length = 0;
  }
}
