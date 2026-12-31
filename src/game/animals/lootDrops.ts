import * as THREE from 'three';
import { ITEM_DEFS, ItemId, SPECIES_TO_FRUIT_ITEM } from '../crafting/inventory';
import { sampleTerrainFull } from '../terrainMath';
import { SpeciesId } from '../vegetation/species';
import { DisperserKind } from './dispersers';
import { AnimalSpeciesId } from './types';

export interface LootDropEntry {
  itemId: ItemId;
  count: number;
}

interface ActiveLootDrop {
  id: number;
  itemId: ItemId;
  count: number;
  root: THREE.Group;
  mesh: THREE.Mesh;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  groundY: number;
  settled: boolean;
  age: number;
  phase: number;
}

const MAX_ACTIVE_DROPS = 64;
const PICKUP_RADIUS = 2.15;
const MAGNET_RADIUS = 3.2;
const DROP_LIFETIME_SEC = 180;
const GRAVITY = 17.5;

export interface LootDropCallbacks {
  canCollect: (itemId: ItemId, count: number) => boolean;
  onCollect: (itemId: ItemId, count: number) => void;
  onBagFull: () => void;
}

function randRange(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

function randInt(min: number, max: number): number {
  return min + Math.floor(Math.random() * (max - min + 1));
}

export function rollAnimalDrops(species: AnimalSpeciesId, isMale: boolean): LootDropEntry[] {
  const drops: LootDropEntry[] = [];
  switch (species) {
    case 'deer':
      drops.push({ itemId: 'raw_meat', count: 2 });
      drops.push({ itemId: 'hide', count: randInt(1, 2) });
      if (isMale && Math.random() < 0.7) {
        drops.push({ itemId: 'antler', count: 1 });
      }
      break;
    case 'wolf':
      drops.push({ itemId: 'raw_meat', count: randInt(1, 2) });
      drops.push({ itemId: 'hide', count: 1 });
      drops.push({ itemId: 'wolf_fang', count: randInt(1, 2) });
      break;
    case 'moss_stag':
      drops.push({ itemId: 'raw_meat', count: 2 });
      drops.push({ itemId: 'antler', count: randInt(1, 2) });
      drops.push({ itemId: 'moss_core', count: 1 });
      break;
    case 'arctic_hare':
      drops.push({ itemId: 'small_meat', count: 1 });
      drops.push({ itemId: 'hide', count: 1 });
      break;
    case 'polar_bear':
      drops.push({ itemId: 'raw_meat', count: randInt(2, 3) });
      drops.push({ itemId: 'hide', count: randInt(2, 3) });
      break;
    case 'ice_wisp':
      drops.push({ itemId: 'frost_shard', count: randInt(1, 2) });
      break;
  }
  return drops;
}

export function rollDisperserDrops(
  kind: DisperserKind,
  carriedSpecies: SpeciesId | null,
): LootDropEntry[] {
  const drops: LootDropEntry[] = [];

  if (kind === 'squirrel') {
    drops.push({ itemId: 'small_meat', count: 1 });
    drops.push({ itemId: 'fruit_acorn', count: 1 });
    if (Math.random() < 0.5) {
      drops.push({ itemId: 'hide', count: 1 });
    }
  } else {
    drops.push({ itemId: 'feather', count: randInt(1, 2) });
    if (Math.random() < 0.65) {
      drops.push({ itemId: 'small_meat', count: 1 });
    }
    if (Math.random() < 0.55) {
      if (kind === 'songbird') {
        drops.push({ itemId: 'fruit_apple', count: 1 });
      } else if (kind === 'desert_finch') {
        drops.push({ itemId: 'fruit_date', count: 1 });
      } else {
        drops.push({ itemId: 'fruit_snow_berry', count: 1 });
      }
    }
  }

  // If the animal was carrying a fruit/seed, always drop it too!
  if (carriedSpecies) {
    const carriedItem = SPECIES_TO_FRUIT_ITEM[carriedSpecies];
    if (carriedItem) {
      const existing = drops.find((d) => d.itemId === carriedItem);
      if (existing) {
        existing.count += 1;
      } else {
        drops.push({ itemId: carriedItem, count: 1 });
      }
    }
  }

  return drops;
}

export class LootDropSystem {
  private readonly scene: THREE.Scene;
  private readonly callbacks: LootDropCallbacks;
  private seedHash: number;

  private readonly drops: ActiveLootDrop[] = [];
  private readonly sharedGeos: THREE.BufferGeometry[] = [];
  private readonly sharedMats: THREE.Material[] = [];
  private readonly itemMatCache = new Map<ItemId, THREE.MeshStandardMaterial>();
  private readonly ringGeo: THREE.RingGeometry;
  private readonly ringMat: THREE.MeshBasicMaterial;

  private readonly meatGeo: THREE.BufferGeometry;
  private readonly hideGeo: THREE.BufferGeometry;
  private readonly shardGeo: THREE.BufferGeometry;
  private readonly featherGeo: THREE.BufferGeometry;
  private readonly antlerGeo: THREE.BufferGeometry;
  private readonly fruitGeo: THREE.BufferGeometry;

  private nextId = 1;
  private bagFullCooldown = 0;
  private visible = true;

  constructor(
    scene: THREE.Scene,
    seedHash: number,
    callbacks: LootDropCallbacks,
  ) {
    this.scene = scene;
    this.seedHash = seedHash;
    this.callbacks = callbacks;

    this.meatGeo = new THREE.BoxGeometry(0.28, 0.14, 0.22);
    this.hideGeo = new THREE.CylinderGeometry(0.14, 0.14, 0.34, 7);
    this.hideGeo.rotateZ(Math.PI * 0.5);
    this.shardGeo = new THREE.OctahedronGeometry(0.18, 0);
    this.shardGeo.scale(0.75, 1.3, 0.75);
    this.featherGeo = new THREE.BoxGeometry(0.32, 0.035, 0.12);
    this.antlerGeo = new THREE.ConeGeometry(0.065, 0.34, 5);
    this.antlerGeo.rotateZ(0.45);
    this.fruitGeo = new THREE.SphereGeometry(0.14, 7, 6);

    this.ringGeo = new THREE.RingGeometry(0.19, 0.26, 16);
    this.ringGeo.rotateX(-Math.PI * 0.5);
    this.ringMat = new THREE.MeshBasicMaterial({
      color: '#ffe89c',
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    this.sharedGeos.push(
      this.meatGeo,
      this.hideGeo,
      this.shardGeo,
      this.featherGeo,
      this.antlerGeo,
      this.fruitGeo,
      this.ringGeo,
    );
    this.sharedMats.push(this.ringMat);
  }

  public resetSeed(seedHash: number): void {
    this.seedHash = seedHash;
    for (let i = 0; i < this.drops.length; i++) {
      this.scene.remove(this.drops[i].root);
    }
    this.drops.length = 0;
    this.nextId = 1;
    this.bagFullCooldown = 0;
  }

  private getGeoForItem(itemId: ItemId): THREE.BufferGeometry {
    switch (itemId) {
      case 'raw_meat':
      case 'small_meat':
        return this.meatGeo;
      case 'hide':
        return this.hideGeo;
      case 'moss_core':
      case 'frost_shard':
      case 'stone_shard':
      case 'ice_core':
      case 'fire_core':
      case 'rock_core':
      case 'magic_crystal':
      case 'rune_shock':
      case 'rune_frost':
      case 'rune_flame':
      case 'rune_earth':
      case 'spell_shock':
      case 'spell_frost':
      case 'spell_fireball':
      case 'spell_quake':
        return this.shardGeo;
      case 'feather':
        return this.featherGeo;
      case 'wolf_fang':
      case 'antler':
      case 'wooden_spear':
      case 'magic_staff':
      case 'ruin_staff':
        return this.antlerGeo;
      default:
        return this.fruitGeo;
    }
  }

  private getMatForItem(itemId: ItemId): THREE.MeshStandardMaterial {
    const cached = this.itemMatCache.get(itemId);
    if (cached) return cached;

    const def = ITEM_DEFS[itemId];
    const isMagic =
      itemId === 'moss_core' ||
      itemId === 'frost_shard' ||
      itemId === 'ice_core' ||
      itemId === 'fire_core' ||
      itemId === 'rock_core' ||
      itemId === 'magic_crystal' ||
      itemId === 'ruin_staff' ||
      itemId.startsWith('rune_') ||
      itemId.startsWith('spell_');
    const mat = new THREE.MeshStandardMaterial({
      color: def.color,
      roughness: isMagic ? 0.22 : 0.62,
      metalness: isMagic ? 0.18 : 0.02,
      emissive: isMagic ? def.color : def.accentColor ?? def.color,
      emissiveIntensity: isMagic ? 0.72 : 0.14,
    });
    this.itemMatCache.set(itemId, mat);
    this.sharedMats.push(mat);
    return mat;
  }

  public spawnDrops(
    gx: number,
    gy: number,
    gz: number,
    entries: readonly LootDropEntry[],
    originX: number,
    originZ: number,
  ): void {
    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      if (entry.count <= 0) continue;

      if (this.drops.length >= MAX_ACTIVE_DROPS) {
        const old = this.drops.shift()!;
        this.scene.remove(old.root);
      }

      const angle = (i / Math.max(1, entries.length)) * Math.PI * 2 + Math.random() * 0.65;
      const speed = randRange(1.4, 2.7);
      const startY = Math.max(sampleTerrainFull(gx, gz, this.seedHash).height + 0.35, gy + 0.35);

      const root = new THREE.Group();
      const mesh = new THREE.Mesh(this.getGeoForItem(entry.itemId), this.getMatForItem(entry.itemId));
      mesh.position.y = 0.24;
      mesh.rotation.y = Math.random() * Math.PI * 2;
      root.add(mesh);

      const ring = new THREE.Mesh(this.ringGeo, this.ringMat);
      ring.position.y = 0.04;
      root.add(ring);

      root.position.set(gx - originX, startY, gz - originZ);
      this.scene.add(root);

      this.drops.push({
        id: this.nextId++,
        itemId: entry.itemId,
        count: entry.count,
        root,
        mesh,
        x: gx,
        y: startY,
        z: gz,
        vx: Math.cos(angle) * speed,
        vy: randRange(3.2, 4.8),
        vz: Math.sin(angle) * speed,
        groundY: sampleTerrainFull(gx, gz, this.seedHash).height,
        settled: false,
        age: 0,
        phase: Math.random() * Math.PI * 2,
      });
    }
  }

  public update(
    dt: number,
    elapsed: number,
    playerX: number,
    playerY: number,
    playerZ: number,
    originX: number,
    originZ: number,
    undergroundFactor: number,
    canAutoCollect: boolean,
  ): void {
    const hidden = undergroundFactor >= 0.35;
    if (hidden) {
      if (this.visible) {
        for (let i = 0; i < this.drops.length; i++) {
          this.drops[i].root.visible = false;
        }
        this.visible = false;
      }
      return;
    }
    this.visible = true;

    if (this.bagFullCooldown > 0) this.bagFullCooldown -= dt;

    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i];
      d.age += dt;
      if (d.age > DROP_LIFETIME_SEC) {
        this.scene.remove(d.root);
        this.drops.splice(i, 1);
        continue;
      }

      if (!d.settled) {
        d.vy -= GRAVITY * dt;
        d.x += d.vx * dt;
        d.y += d.vy * dt;
        d.z += d.vz * dt;
        d.groundY = sampleTerrainFull(d.x, d.z, this.seedHash).height;
        if (d.y <= d.groundY + 0.04) {
          d.y = d.groundY + 0.04;
          if (Math.abs(d.vy) > 1.7) {
            d.vy = -d.vy * 0.36;
            d.vx *= 0.52;
            d.vz *= 0.52;
          } else {
            d.vy = 0;
            d.vx = 0;
            d.vz = 0;
            d.settled = true;
          }
        }
      }

      // Gentle magnetic pull & auto-pickup when player walks close
      if (canAutoCollect && d.age > 0.25) {
        const dx = playerX - d.x;
        const dz = playerZ - d.z;
        const horizDist = Math.hypot(dx, dz);
        const vertDist = Math.abs(playerY - 1.0 - d.y);

        if (horizDist <= MAGNET_RADIUS && vertDist <= 3.0) {
          if (this.callbacks.canCollect(d.itemId, d.count)) {
            if (horizDist <= PICKUP_RADIUS) {
              this.callbacks.onCollect(d.itemId, d.count);
              this.scene.remove(d.root);
              this.drops.splice(i, 1);
              continue;
            }
            const pull = Math.min(1, dt * 7.5);
            d.x += dx * pull;
            d.z += dz * pull;
            d.groundY = sampleTerrainFull(d.x, d.z, this.seedHash).height;
            d.y = d.groundY + 0.16;
          } else if (horizDist <= PICKUP_RADIUS && this.bagFullCooldown <= 0) {
            this.bagFullCooldown = 2.6;
            this.callbacks.onBagFull();
          }
        }
      }

      d.root.visible = true;
      d.root.position.set(d.x - originX, d.y, d.z - originZ);
      d.mesh.position.y = 0.24 + Math.sin(elapsed * 2.8 + d.phase) * 0.055;
      d.mesh.rotation.y += dt * 1.35;
    }
  }

  public dispose(): void {
    for (let i = 0; i < this.drops.length; i++) {
      this.scene.remove(this.drops[i].root);
    }
    this.drops.length = 0;
    for (let i = 0; i < this.sharedGeos.length; i++) {
      this.sharedGeos[i].dispose();
    }
    for (let i = 0; i < this.sharedMats.length; i++) {
      this.sharedMats[i].dispose();
    }
    this.itemMatCache.clear();
  }
}
