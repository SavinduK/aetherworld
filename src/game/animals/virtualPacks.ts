import { sampleBiomes } from '../biomes';
import { mix32 } from '../noise';
import { MagicRuinData } from '../structures/magicRuins';
import { sampleSlope, sampleTerrainFull } from '../terrainMath';
import { SEA_LEVEL } from '../types';
import { ANIMAL_SPECS, AnimalSpeciesId } from './types';

/** Sparse chunk-cell sizing for lower animal density across the world. */
export const PACK_CELL_SIZE = 72;
export const PACK_SPAWN_CHANCE = 0.46;
export const PACK_VIRTUAL_RADIUS = 340;
export const PACK_FORGET_RADIUS = 460;

export const BREED_HUNGER_MIN = 72;
export const BREED_HUNGER_COST = 18;
export const BREED_COOLDOWN_SEC = 75;
export const BABY_GROWTH_SECONDS = 90;

export function getPackMaxCapacity(species: AnimalSpeciesId): number {
  switch (species) {
    case 'deer':
      return 6;
    case 'wolf':
      return 5;
    case 'arctic_hare':
      return 4;
    case 'polar_bear':
      return 2;
    case 'moss_stag':
      return 2;
    case 'ice_wisp':
      return 3;
  }
}

export interface VirtualAnimalMember {
  isMale: boolean;
  hunger: number;
  health: number;
  /** 0..1 (< 1 = baby, 1 = adult). */
  growth: number;
  breedCooldown: number;
  offsetX: number;
  offsetZ: number;
}

export interface VirtualPack {
  cellKey: string;
  species: AnimalSpeciesId;
  groupId: number;
  homeX: number;
  homeZ: number;
  x: number;
  z: number;
  territoryRadius: number;
  members: VirtualAnimalMember[];
  maxCapacity: number;
  state: 'graze' | 'forage' | 'hunt' | 'flee' | 'wander';
  targetX: number;
  targetZ: number;
  liveLoaded: boolean;
  simAccum: number;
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

/**
 * Lightweight headless animal pack simulator for nearby unloaded chunks.
 * Manages herd/pack movement, hunger/foraging, predator-prey hunting,
 * territorial spacing, reproduction, and baby growth with zero Three.js objects.
 */
export class VirtualPackManager {
  private readonly packs = new Map<string, VirtualPack>();
  private readonly emptyCells = new Set<string>();
  private seedHash: number;
  private nextGroupId = 100;
  private lastDiscoverX = Number.NaN;
  private lastDiscoverZ = Number.NaN;
  private simTimer = 0;
  private roundRobinCursor = 0;

  constructor(seedHash: number) {
    this.seedHash = seedHash;
  }

  public resetSeed(seedHash: number): void {
    this.seedHash = seedHash;
    this.packs.clear();
    this.emptyCells.clear();
    this.lastDiscoverX = Number.NaN;
    this.lastDiscoverZ = Number.NaN;
    this.simTimer = 0;
    this.roundRobinCursor = 0;
    this.nextGroupId = 100;
  }

  public getPack(cellKey: string): VirtualPack | undefined {
    return this.packs.get(cellKey);
  }

  public getAllPacks(): IterableIterator<VirtualPack> {
    return this.packs.values();
  }

  public removePack(cellKey: string): void {
    this.packs.delete(cellKey);
    // Mark cell empty so wiped-out packs don't instantaneously reappear on return
    this.emptyCells.add(cellKey);
  }

  public registerLivePack(
    cellKey: string,
    species: AnimalSpeciesId,
    groupId: number,
    homeX: number,
    homeZ: number,
    members: VirtualAnimalMember[],
  ): void {
    this.emptyCells.delete(cellKey);
    this.packs.set(cellKey, {
      cellKey,
      species,
      groupId,
      homeX,
      homeZ,
      x: homeX,
      z: homeZ,
      territoryRadius: species === 'wolf' ? 24 : species === 'polar_bear' ? 28 : 0,
      members,
      maxCapacity: getPackMaxCapacity(species),
      state: 'wander',
      targetX: homeX,
      targetZ: homeZ,
      liveLoaded: true,
      simAccum: 0,
    });
  }

  public dehydratePack(
    cellKey: string,
    x: number,
    z: number,
    members: VirtualAnimalMember[],
  ): void {
    const existing = this.packs.get(cellKey);
    if (!existing) return;
    if (members.length === 0) {
      this.removePack(cellKey);
      return;
    }
    existing.x = x;
    existing.z = z;
    existing.members = members;
    existing.liveLoaded = false;
    existing.simAccum = 0;
  }

  public discoverAround(
    playerGX: number,
    playerGZ: number,
    ruins: readonly MagicRuinData[],
    isNight: boolean,
  ): void {
    if (
      !Number.isNaN(this.lastDiscoverX) &&
      Math.hypot(playerGX - this.lastDiscoverX, playerGZ - this.lastDiscoverZ) < 28
    ) {
      return;
    }
    this.lastDiscoverX = playerGX;
    this.lastDiscoverZ = playerGZ;

    const minCx = Math.floor((playerGX - PACK_VIRTUAL_RADIUS) / PACK_CELL_SIZE);
    const maxCx = Math.floor((playerGX + PACK_VIRTUAL_RADIUS) / PACK_CELL_SIZE);
    const minCz = Math.floor((playerGZ - PACK_VIRTUAL_RADIUS) / PACK_CELL_SIZE);
    const maxCz = Math.floor((playerGZ + PACK_VIRTUAL_RADIUS) / PACK_CELL_SIZE);

    const maxDistSq = PACK_VIRTUAL_RADIUS * PACK_VIRTUAL_RADIUS;

    for (let cz = minCz; cz <= maxCz; cz++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const key = `${cx},${cz}`;
        if (this.packs.has(key) || this.emptyCells.has(key)) continue;

        const centerX = (cx + 0.5) * PACK_CELL_SIZE;
        const centerZ = (cz + 0.5) * PACK_CELL_SIZE;
        const dSq = (centerX - playerGX) ** 2 + (centerZ - playerGZ) ** 2;
        if (dSq > maxDistSq) continue;

        const cellHash = mix32(
          Math.imul(cx | 0, 374761393) +
            Math.imul(cz | 0, 668265263) +
            Math.imul(this.seedHash ^ 0x3b8f2c11, 1442695041),
        );
        const rng = makeRng(cellHash);

        // Reduced animal density per chunk
        if (rng() > PACK_SPAWN_CHANCE) {
          this.emptyCells.add(key);
          continue;
        }

        const wx = (cx + 0.22 + rng() * 0.56) * PACK_CELL_SIZE;
        const wz = (cz + 0.22 + rng() * 0.56) * PACK_CELL_SIZE;

        let nearRuin = false;
        for (let i = 0; i < ruins.length; i++) {
          if (Math.hypot(wx - ruins[i].x, wz - ruins[i].z) < 18) {
            nearRuin = true;
            break;
          }
        }
        if (nearRuin) {
          this.emptyCells.add(key);
          continue;
        }

        const sample = sampleTerrainFull(wx, wz, this.seedHash);
        if (
          sample.height < SEA_LEVEL + 0.45 ||
          (sample.waterLevel !== null && sample.height < sample.waterLevel)
        ) {
          this.emptyCells.add(key);
          continue;
        }
        const slope = sampleSlope(wx, wz, this.seedHash, 3);
        if (slope > 0.36) {
          this.emptyCells.add(key);
          continue;
        }

        const bw = sampleBiomes(wx, wz, sample.height, slope, this.seedHash);
        const roll = rng();
        let species: AnimalSpeciesId | null = null;
        if (bw.snow >= 0.28 || bw.dominant === 'snow') {
          if (isNight ? roll < 0.34 : roll < 0.14) species = 'ice_wisp';
          else if (roll < 0.72) species = 'arctic_hare';
          else species = 'polar_bear';
        } else if (bw.forest >= 0.22 || bw.dominant === 'forest' || bw.desert < 0.55) {
          if (roll < 0.52) species = 'deer';
          else if (roll < 0.86) species = 'wolf';
          else species = 'moss_stag';
        }

        if (!species) {
          this.emptyCells.add(key);
          continue;
        }

        const spec = ANIMAL_SPECS[species];
        const count =
          spec.groupMin + Math.floor(rng() * (spec.groupMax - spec.groupMin + 1));
        const members: VirtualAnimalMember[] = [];
        for (let i = 0; i < count; i++) {
          const ang = (i / Math.max(1, count)) * Math.PI * 2 + rng() * 0.5;
          const spread = count === 1 ? 0 : 1.8 + rng() * 3.2;
          // Ensure packs of 2+ always begin with at least one male and one female
          const isMale =
            count >= 2 && i === 0
              ? true
              : count >= 2 && i === 1
                ? false
                : species === 'deer'
                  ? rng() < 0.48
                  : rng() < 0.5;
          members.push({
            isMale,
            hunger: 68 + rng() * 24,
            health: spec.maxHp,
            growth: 1.0,
            breedCooldown: 18 + rng() * 32,
            offsetX: Math.cos(ang) * spread,
            offsetZ: Math.sin(ang) * spread,
          });
        }

        this.packs.set(key, {
          cellKey: key,
          species,
          groupId: this.nextGroupId++,
          homeX: wx,
          homeZ: wz,
          x: wx,
          z: wz,
          territoryRadius: species === 'wolf' ? 24 : species === 'polar_bear' ? 28 : 0,
          members,
          maxCapacity: getPackMaxCapacity(species),
          state: 'wander',
          targetX: wx,
          targetZ: wz,
          liveLoaded: false,
          simAccum: 0,
        });
      }
    }

    // Forget very distant unloaded packs so memory remains strictly bounded
    const forgetSq = PACK_FORGET_RADIUS * PACK_FORGET_RADIUS;
    for (const [key, pack] of this.packs) {
      if (pack.liveLoaded || key.startsWith('starter')) continue;
      if ((pack.x - playerGX) ** 2 + (pack.z - playerGZ) ** 2 > forgetSq) {
        this.packs.delete(key);
        this.emptyCells.delete(key);
      }
    }
    if (this.emptyCells.size > 480) {
      for (const key of this.emptyCells) {
        const [cxStr, czStr] = key.split(',');
        const cx = Number(cxStr);
        const cz = Number(czStr);
        if (!Number.isFinite(cx) || !Number.isFinite(cz)) {
          this.emptyCells.delete(key);
          continue;
        }
        const dx = (cx + 0.5) * PACK_CELL_SIZE - playerGX;
        const dz = (cz + 0.5) * PACK_CELL_SIZE - playerGZ;
        if (dx * dx + dz * dz > forgetSq) {
          this.emptyCells.delete(key);
        }
      }
    }
  }

  /**
   * Step unloaded virtual packs in small round-robin batches (~1 Hz per pack)
   * so background herds/packs behave naturally at virtually zero CPU cost.
   */
  public tickVirtualPacks(
    dt: number,
    playerGX: number,
    playerGZ: number,
    weatherIntensity = 0,
  ): void {
    this.simTimer += dt;
    if (this.simTimer < 0.25) return;
    const stepWall = this.simTimer;
    this.simTimer = 0;

    const list: VirtualPack[] = [];
    for (const p of this.packs.values()) {
      if (p.liveLoaded || p.members.length === 0) continue;
      p.simAccum += stepWall;
      const dSq = (p.x - playerGX) ** 2 + (p.z - playerGZ) ** 2;
      if (dSq <= PACK_VIRTUAL_RADIUS * PACK_VIRTUAL_RADIUS) {
        list.push(p);
      }
    }
    if (list.length === 0) return;

    const batchSize = Math.min(8, list.length);
    for (let b = 0; b < batchSize; b++) {
      const idx = (this.roundRobinCursor + b) % list.length;
      const pack = list[idx];
      if (pack.simAccum < 0.9 || pack.members.length === 0) continue;
      const simDt = Math.min(pack.simAccum, 4.0);
      pack.simAccum = 0;
      this.stepOnePack(pack, simDt, list, weatherIntensity);
    }
    this.roundRobinCursor = (this.roundRobinCursor + batchSize) % list.length;
  }

  private stepOnePack(
    pack: VirtualPack,
    dt: number,
    allVirtual: readonly VirtualPack[],
    weatherIntensity = 0,
  ): void {
    const spec = ANIMAL_SPECS[pack.species];
    let avgHunger = 0;
    let adultMale: VirtualAnimalMember | null = null;
    let adultFemale: VirtualAnimalMember | null = null;

    for (let i = 0; i < pack.members.length; i++) {
      const m = pack.members[i];
      // Hunger drain (slower offscreen than sprinting live)
      const drain = spec.role === 'magical' ? 0.08 : spec.role === 'predator' ? 0.24 : 0.26;
      m.hunger = Math.max(0, m.hunger - drain * dt);

      if (m.growth < 1) {
        const growthRate = m.hunger >= 40 ? 1 / BABY_GROWTH_SECONDS : 0.35 / BABY_GROWTH_SECONDS;
        m.growth = Math.min(1, m.growth + growthRate * dt);
        if (m.growth >= 1) {
          m.health = spec.maxHp;
          m.breedCooldown = 25;
        }
      } else if (m.breedCooldown > 0) {
        m.breedCooldown = Math.max(0, m.breedCooldown - dt);
      }

      if (spec.role === 'prey' && pack.state !== 'flee') {
        // Prey forage offscreen vegetation & fallen fruits slowly
        m.hunger = Math.min(100, m.hunger + 0.95 * dt);
      } else if (spec.role === 'magical') {
        m.hunger = Math.min(100, m.hunger + 0.45 * dt);
      }

      avgHunger += m.hunger;
      if (m.growth >= 1 && m.hunger >= BREED_HUNGER_MIN && m.breedCooldown <= 0) {
        if (m.isMale && !adultMale) adultMale = m;
        else if (!m.isMale && !adultFemale) adultFemale = m;
      }
    }
    avgHunger /= Math.max(1, pack.members.length);

    // Offscreen reproduction when adult male & female are well-fed
    if (
      adultMale &&
      adultFemale &&
      pack.members.length < pack.maxCapacity &&
      pack.state !== 'flee'
    ) {
      adultMale.breedCooldown = BREED_COOLDOWN_SEC;
      adultFemale.breedCooldown = BREED_COOLDOWN_SEC;
      adultMale.hunger = Math.max(0, adultMale.hunger - BREED_HUNGER_COST);
      adultFemale.hunger = Math.max(0, adultFemale.hunger - BREED_HUNGER_COST);
      pack.members.push({
        isMale: Math.random() < 0.5,
        hunger: 82,
        health: Math.max(8, Math.round(spec.maxHp * 0.42)),
        growth: 0.08,
        breedCooldown: 0,
        offsetX: (Math.random() - 0.5) * 3.0,
        offsetZ: (Math.random() - 0.5) * 3.0,
      });
    }

    // Pack behavior: hunting, fleeing, territory spacing, or grazing/wandering
    if (spec.role === 'predator') {
      const isVeryHungry = avgHunger < 30;
      let chasedPrey: VirtualPack | null = null;
      let bestPreyDist = 85;
      let repelX = 0;
      let repelZ = 0;

      for (let i = 0; i < allVirtual.length; i++) {
        const other = allVirtual[i];
        if (other === pack || other.members.length === 0) continue;
        const oSpec = ANIMAL_SPECS[other.species];
        const dx = other.x - pack.x;
        const dz = other.z - pack.z;
        const dist = Math.hypot(dx, dz);

        if (oSpec.role === 'predator' && dist < 44 && !isVeryHungry && dist > 0.1) {
          repelX -= dx / dist;
          repelZ -= dz / dist;
        } else if (oSpec.role === 'prey' && avgHunger < 68 && dist < bestPreyDist) {
          bestPreyDist = dist;
          chasedPrey = other;
        }
      }

      if (chasedPrey) {
        pack.state = 'hunt';
        pack.targetX = chasedPrey.x;
        pack.targetZ = chasedPrey.z;
        if (bestPreyDist < 16) {
          // Virtual hunt success: consume one prey member and share the meal
          chasedPrey.members.pop();
          const meal = chasedPrey.species === 'deer' ? 38 : 24;
          for (let i = 0; i < pack.members.length; i++) {
            pack.members[i].hunger = Math.min(100, pack.members[i].hunger + meal);
          }
          if (chasedPrey.members.length === 0) {
            this.removePack(chasedPrey.cellKey);
          } else {
            chasedPrey.state = 'flee';
            const fx = chasedPrey.x - pack.x;
            const fz = chasedPrey.z - pack.z;
            const fl = Math.hypot(fx, fz) || 1;
            chasedPrey.targetX = chasedPrey.x + (fx / fl) * 32;
            chasedPrey.targetZ = chasedPrey.z + (fz / fl) * 32;
          }
          pack.state = 'wander';
        }
      } else if (repelX !== 0 || repelZ !== 0) {
        pack.state = 'wander';
        pack.targetX = pack.x + repelX * 18;
        pack.targetZ = pack.z + repelZ * 18;
      } else {
        pack.state = 'wander';
      }
    } else if (spec.role === 'prey') {
      let nearestPred: VirtualPack | null = null;
      let nearestPredDist = 36;
      for (let i = 0; i < allVirtual.length; i++) {
        const other = allVirtual[i];
        if (other === pack || other.members.length === 0) continue;
        if (ANIMAL_SPECS[other.species].role !== 'predator') continue;
        const dist = Math.hypot(other.x - pack.x, other.z - pack.z);
        if (dist < nearestPredDist) {
          nearestPredDist = dist;
          nearestPred = other;
        }
      }
      if (nearestPred) {
        pack.state = 'flee';
        const fx = pack.x - nearestPred.x;
        const fz = pack.z - nearestPred.z;
        const fl = Math.hypot(fx, fz) || 1;
        pack.targetX = pack.x + (fx / fl) * 28;
        pack.targetZ = pack.z + (fz / fl) * 28;
      } else {
        pack.state = avgHunger < 65 ? 'forage' : 'graze';
      }
    }

    // Move pack center gently toward target (keeping within ~42 m of home cell)
    const dxT = pack.targetX - pack.x;
    const dzT = pack.targetZ - pack.z;
    const distT = Math.hypot(dxT, dzT);
    if (distT < 3.5) {
      const ang = Math.random() * Math.PI * 2;
      const r = 8 + Math.random() * 24;
      pack.targetX = pack.homeX + Math.cos(ang) * r;
      pack.targetZ = pack.homeZ + Math.sin(ang) * r;
    } else {
      const stormSlow = 1 - Math.min(1, Math.max(0, weatherIntensity)) * 0.28;
      const speed =
        (pack.state === 'hunt' || pack.state === 'flee' ? spec.walkSpeed * 1.35 : spec.walkSpeed * 0.55) *
        stormSlow;
      const step = Math.min(distT, speed * dt);
      const nx = pack.x + (dxT / distT) * step;
      const nz = pack.z + (dzT / distT) * step;
      const dHome = Math.hypot(nx - pack.homeX, nz - pack.homeZ);
      if (dHome <= 42) {
        pack.x = nx;
        pack.z = nz;
      } else {
        pack.targetX = pack.homeX;
        pack.targetZ = pack.homeZ;
      }
    }
  }
}
