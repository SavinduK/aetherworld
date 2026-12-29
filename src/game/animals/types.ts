export type AnimalSpeciesId =
  | 'deer'
  | 'wolf'
  | 'moss_stag'
  | 'arctic_hare'
  | 'polar_bear'
  | 'ice_wisp';

export type AnimalBiome = 'forest' | 'snow';
export type AnimalRole = 'prey' | 'predator' | 'magical';

export interface AnimalSpeciesSpec {
  id: AnimalSpeciesId;
  name: string;
  biome: AnimalBiome;
  role: AnimalRole;
  shoulderHeight: number;
  maxHp: number;
  walkSpeed: number;
  fastSpeed: number;
  attackDamage: number;
  attackRange: number;
  hitRadius: number;
  hitHeight: number;
  groupMin: number;
  groupMax: number;
  xpReward: number;
  /** Whether the animal triggers aggro/combat automatically or only if provoked. */
  hostileOnSight: boolean;
  /** Active night visual/behavior flag. */
  magicalGlowHex?: string;
}

export const ANIMAL_SPECS: Record<AnimalSpeciesId, AnimalSpeciesSpec> = {
  deer: {
    id: 'deer',
    name: 'Deer',
    biome: 'forest',
    role: 'prey',
    shoulderHeight: 1.2,
    maxHp: 50,
    walkSpeed: 2.5,
    fastSpeed: 10.6,
    attackDamage: 0,
    attackRange: 0,
    hitRadius: 0.72,
    hitHeight: 1.65,
    groupMin: 3,
    groupMax: 6,
    xpReward: 0,
    hostileOnSight: false,
  },
  wolf: {
    id: 'wolf',
    name: 'Wolf',
    biome: 'forest',
    role: 'predator',
    shoulderHeight: 0.8,
    maxHp: 70,
    walkSpeed: 3.1,
    fastSpeed: 9.8,
    attackDamage: 12,
    attackRange: 1.95,
    hitRadius: 0.62,
    hitHeight: 1.05,
    groupMin: 2,
    groupMax: 4,
    xpReward: 10,
    hostileOnSight: true,
  },
  moss_stag: {
    id: 'moss_stag',
    name: 'Moss Stag',
    biome: 'forest',
    role: 'magical',
    shoulderHeight: 2.0,
    maxHp: 250,
    walkSpeed: 2.2,
    fastSpeed: 7.4,
    attackDamage: 30,
    attackRange: 2.8,
    hitRadius: 1.05,
    hitHeight: 2.55,
    groupMin: 1,
    groupMax: 1,
    xpReward: 20,
    hostileOnSight: false,
    magicalGlowHex: '#63ff8b',
  },
  arctic_hare: {
    id: 'arctic_hare',
    name: 'Arctic Hare',
    biome: 'snow',
    role: 'prey',
    shoulderHeight: 0.4,
    maxHp: 15,
    walkSpeed: 2.2,
    fastSpeed: 12.2,
    attackDamage: 0,
    attackRange: 0,
    hitRadius: 0.46,
    hitHeight: 0.72,
    groupMin: 1,
    groupMax: 2,
    xpReward: 0,
    hostileOnSight: false,
  },
  polar_bear: {
    id: 'polar_bear',
    name: 'Polar Bear',
    biome: 'snow',
    role: 'predator',
    shoulderHeight: 1.5,
    maxHp: 200,
    walkSpeed: 2.6,
    fastSpeed: 6.9,
    attackDamage: 35,
    attackRange: 2.65,
    hitRadius: 1.02,
    hitHeight: 1.95,
    groupMin: 1,
    groupMax: 1,
    xpReward: 20,
    hostileOnSight: true,
  },
  ice_wisp: {
    id: 'ice_wisp',
    name: 'Ice Wisp',
    biome: 'snow',
    role: 'magical',
    shoulderHeight: 0.5,
    maxHp: 40,
    walkSpeed: 3.0,
    fastSpeed: 5.8,
    attackDamage: 8,
    attackRange: 14.0,
    hitRadius: 0.58,
    hitHeight: 1.25,
    groupMin: 2,
    groupMax: 4,
    xpReward: 8,
    hostileOnSight: false,
    magicalGlowHex: '#7be8ff',
  },
};

export interface FireHazard {
  x: number;
  z: number;
  radius: number;
}
