import { SpeciesId } from '../vegetation/species';

export const INVENTORY_SLOT_COUNT = 16;
export const MAX_STACK_SIZE = 8;
export const MAX_HUNGER = 100;
export const FRUIT_HUNGER_RESTORE = 10; // exact 1/10th of hunger bar

export type ItemId =
  | 'log'
  | 'stick'
  | 'stone_shard'
  | 'flint_knife'
  | 'flint_axe'
  | 'fruit_apple'
  | 'fruit_acorn'
  | 'fruit_catkin'
  | 'fruit_pinecone'
  | 'fruit_fir_cone'
  | 'fruit_date'
  | 'fruit_cactus_fruit'
  | 'fruit_spruce_cone'
  | 'fruit_snow_berry'
  | 'raw_meat'
  | 'small_meat'
  | 'hide'
  | 'wolf_fang'
  | 'antler'
  | 'moss_core'
  | 'frost_shard'
  | 'feather'
  | 'hide_helm'
  | 'hide_chest'
  | 'hide_gloves'
  | 'hide_legs'
  | 'hide_boots'
  | 'wooden_spear'
  | 'ice_core'
  | 'fire_core'
  | 'rock_core'
  | 'magic_crystal'
  | 'magic_staff'
  | 'ruin_staff'
  | 'rune_shock'
  | 'rune_frost'
  | 'rune_flame'
  | 'rune_earth'
  | 'spell_shock'
  | 'spell_frost'
  | 'spell_fireball'
  | 'spell_quake';

export type ArmorSlotKey = 'head' | 'chest' | 'hands' | 'legs' | 'boots';
export const ARMOR_SLOT_KEYS: readonly ArmorSlotKey[] = ['head', 'chest', 'hands', 'legs', 'boots'];
export const SPELL_SLOT_COUNT = 3;

export type ItemCategory = 'material' | 'tool' | 'fruit' | 'food' | 'armor' | 'spell';
export type CarryMode = 'inventory' | 'mainhand';

export interface ItemDefinition {
  id: ItemId;
  name: string;
  category: ItemCategory;
  carryMode: CarryMode;
  maxStack: number;
  maxDurability?: number;
  hungerRestore?: number;
  armorSlot?: ArmorSlotKey;
  defense?: number;
  color: string;
  accentColor?: string;
  description: string;
}

export const ITEM_DEFS: Record<ItemId, ItemDefinition> = {
  log: {
    id: 'log',
    name: 'Wood Log',
    category: 'material',
    carryMode: 'mainhand',
    maxStack: 1,
    color: '#8c613c',
    accentColor: '#c9a278',
    description: 'Too heavy for the bag. Carry one in your main hand.',
  },
  stick: {
    id: 'stick',
    name: 'Stick',
    category: 'material',
    carryMode: 'inventory',
    maxStack: MAX_STACK_SIZE,
    color: '#a3784a',
    accentColor: '#d0a875',
    description: 'Crafted from logs. Used for handles and tools.',
  },
  stone_shard: {
    id: 'stone_shard',
    name: 'Stone Shard',
    category: 'material',
    carryMode: 'inventory',
    maxStack: MAX_STACK_SIZE,
    color: '#8c96a2',
    accentColor: '#c3ccd6',
    description: 'Sharp chipped flint from shattered rocks.',
  },
  flint_knife: {
    id: 'flint_knife',
    name: 'Flint Knife',
    category: 'tool',
    carryMode: 'inventory',
    maxStack: 1,
    maxDurability: 32,
    color: '#6e7782',
    accentColor: '#b3895b',
    description: 'Quick flint blade. Equip in main hand to strike.',
  },
  flint_axe: {
    id: 'flint_axe',
    name: 'Flint Axe',
    category: 'tool',
    carryMode: 'inventory',
    maxStack: 1,
    maxDurability: 48,
    color: '#5f6873',
    accentColor: '#9e7045',
    description: 'Sturdy axe for chopping trees and breaking trunks.',
  },
  fruit_apple: {
    id: 'fruit_apple',
    name: 'Apple',
    category: 'fruit',
    carryMode: 'inventory',
    maxStack: MAX_STACK_SIZE,
    hungerRestore: FRUIT_HUNGER_RESTORE,
    color: '#e03e38',
    accentColor: '#76ab3c',
    description: 'Crisp forest fruit. Restores 1/10 hunger.',
  },
  fruit_acorn: {
    id: 'fruit_acorn',
    name: 'Acorn',
    category: 'fruit',
    carryMode: 'inventory',
    maxStack: MAX_STACK_SIZE,
    hungerRestore: FRUIT_HUNGER_RESTORE,
    color: '#966437',
    accentColor: '#c29258',
    description: 'Roasted-nutty oak acorn. Restores 1/10 hunger.',
  },
  fruit_catkin: {
    id: 'fruit_catkin',
    name: 'Birch Catkin',
    category: 'fruit',
    carryMode: 'inventory',
    maxStack: MAX_STACK_SIZE,
    hungerRestore: FRUIT_HUNGER_RESTORE,
    color: '#cfc553',
    accentColor: '#8aa144',
    description: 'Mild birch seed cone. Restores 1/10 hunger.',
  },
  fruit_pinecone: {
    id: 'fruit_pinecone',
    name: 'Pinecone',
    category: 'fruit',
    carryMode: 'inventory',
    maxStack: MAX_STACK_SIZE,
    hungerRestore: FRUIT_HUNGER_RESTORE,
    color: '#8d5b34',
    accentColor: '#ba8c5d',
    description: 'Packed with edible pine nuts. Restores 1/10 hunger.',
  },
  fruit_fir_cone: {
    id: 'fruit_fir_cone',
    name: 'Fir Cone',
    category: 'fruit',
    carryMode: 'inventory',
    maxStack: MAX_STACK_SIZE,
    hungerRestore: FRUIT_HUNGER_RESTORE,
    color: '#785a3a',
    accentColor: '#ad8d62',
    description: 'Resinous mountain cone seeds. Restores 1/10 hunger.',
  },
  fruit_date: {
    id: 'fruit_date',
    name: 'Date',
    category: 'fruit',
    carryMode: 'inventory',
    maxStack: MAX_STACK_SIZE,
    hungerRestore: FRUIT_HUNGER_RESTORE,
    color: '#e39a28',
    accentColor: '#ffd06b',
    description: 'Sweet oasis palm date. Restores 1/10 hunger.',
  },
  fruit_cactus_fruit: {
    id: 'fruit_cactus_fruit',
    name: 'Prickly Pear',
    category: 'fruit',
    carryMode: 'inventory',
    maxStack: MAX_STACK_SIZE,
    hungerRestore: FRUIT_HUNGER_RESTORE,
    color: '#df427e',
    accentColor: '#f79ab8',
    description: 'Juicy desert cactus fruit. Restores 1/10 hunger.',
  },
  fruit_spruce_cone: {
    id: 'fruit_spruce_cone',
    name: 'Spruce Cone',
    category: 'fruit',
    carryMode: 'inventory',
    maxStack: MAX_STACK_SIZE,
    hungerRestore: FRUIT_HUNGER_RESTORE,
    color: '#82573c',
    accentColor: '#a6c1d6',
    description: 'Frosty spruce cone seeds. Restores 1/10 hunger.',
  },
  fruit_snow_berry: {
    id: 'fruit_snow_berry',
    name: 'Snow Berry',
    category: 'fruit',
    carryMode: 'inventory',
    maxStack: MAX_STACK_SIZE,
    hungerRestore: FRUIT_HUNGER_RESTORE,
    color: '#cc3f6d',
    accentColor: '#e8a8bd',
    description: 'Tart arctic willow berry. Restores 1/10 hunger.',
  },
  raw_meat: {
    id: 'raw_meat',
    name: 'Raw Meat',
    category: 'food',
    carryMode: 'inventory',
    maxStack: MAX_STACK_SIZE,
    hungerRestore: 20,
    color: '#c44945',
    accentColor: '#f2d3c4',
    description: 'Hearty wild meat. Restores 2/10 hunger.',
  },
  small_meat: {
    id: 'small_meat',
    name: 'Small Meat',
    category: 'food',
    carryMode: 'inventory',
    maxStack: MAX_STACK_SIZE,
    hungerRestore: 10,
    color: '#d46b5c',
    accentColor: '#f4dfd4',
    description: 'Tender small cut. Restores 1/10 hunger.',
  },
  hide: {
    id: 'hide',
    name: 'Animal Hide',
    category: 'material',
    carryMode: 'inventory',
    maxStack: MAX_STACK_SIZE,
    color: '#8f6743',
    accentColor: '#c9a47a',
    description: 'Tough furred pelt dropped by forest and snow beasts.',
  },
  wolf_fang: {
    id: 'wolf_fang',
    name: 'Wolf Fang',
    category: 'material',
    carryMode: 'inventory',
    maxStack: MAX_STACK_SIZE,
    color: '#e6dfd0',
    accentColor: '#b5ab98',
    description: 'Razor-sharp predator tooth.',
  },
  antler: {
    id: 'antler',
    name: 'Antler',
    category: 'material',
    carryMode: 'inventory',
    maxStack: MAX_STACK_SIZE,
    color: '#a68b67',
    accentColor: '#d9c4a3',
    description: 'Branching bone horn from a stag or buck.',
  },
  moss_core: {
    id: 'moss_core',
    name: 'Moss Heart',
    category: 'material',
    carryMode: 'inventory',
    maxStack: MAX_STACK_SIZE,
    color: '#3eb867',
    accentColor: '#98ffad',
    description: 'Living forest relic humming with Moss Stag magic.',
  },
  frost_shard: {
    id: 'frost_shard',
    name: 'Frost Shard',
    category: 'material',
    carryMode: 'inventory',
    maxStack: MAX_STACK_SIZE,
    color: '#63d2f5',
    accentColor: '#d4f7ff',
    description: 'Ever-cold crystal core from a shattered Ice Wisp.',
  },
  feather: {
    id: 'feather',
    name: 'Feather',
    category: 'material',
    carryMode: 'inventory',
    maxStack: MAX_STACK_SIZE,
    color: '#5a94d6',
    accentColor: '#e8eef5',
    description: 'Light plume dropped by woodland and sky birds.',
  },
  hide_helm: {
    id: 'hide_helm',
    name: 'Hide Hood',
    category: 'armor',
    carryMode: 'inventory',
    maxStack: 1,
    maxDurability: 40,
    armorSlot: 'head',
    defense: 8,
    color: '#8f6743',
    accentColor: '#d1ad84',
    description: 'Stitched hide hood. +8% defense (Head).',
  },
  hide_chest: {
    id: 'hide_chest',
    name: 'Hide Tunic',
    category: 'armor',
    carryMode: 'inventory',
    maxStack: 1,
    maxDurability: 60,
    armorSlot: 'chest',
    defense: 18,
    color: '#845b39',
    accentColor: '#c9a47a',
    description: 'Thick layered pelt tunic. +18% defense (Chest).',
  },
  hide_gloves: {
    id: 'hide_gloves',
    name: 'Hide Gloves',
    category: 'armor',
    carryMode: 'inventory',
    maxStack: 1,
    maxDurability: 36,
    armorSlot: 'hands',
    defense: 6,
    color: '#996f49',
    accentColor: '#d8b78e',
    description: 'Supple hand armor wraps. +6% defense (Hands).',
  },
  hide_legs: {
    id: 'hide_legs',
    name: 'Hide Leggings',
    category: 'armor',
    carryMode: 'inventory',
    maxStack: 1,
    maxDurability: 52,
    armorSlot: 'legs',
    defense: 12,
    color: '#7d5636',
    accentColor: '#c49d72',
    description: 'Reinforced hide leg guards. +12% defense (Legs).',
  },
  hide_boots: {
    id: 'hide_boots',
    name: 'Hide Boots',
    category: 'armor',
    carryMode: 'inventory',
    maxStack: 1,
    maxDurability: 44,
    armorSlot: 'boots',
    defense: 6,
    color: '#6b472b',
    accentColor: '#bd966b',
    description: 'Sturdy fur-lined boots. +6% defense (Boots).',
  },
  wooden_spear: {
    id: 'wooden_spear',
    name: 'Wooden Spear',
    category: 'tool',
    carryMode: 'inventory',
    maxStack: 1,
    maxDurability: 36,
    color: '#8c613c',
    accentColor: '#98a3ad',
    description: 'Stone-tipped goblin spear. Long reach melee weapon.',
  },
  ice_core: {
    id: 'ice_core',
    name: 'Ice Core',
    category: 'material',
    carryMode: 'inventory',
    maxStack: MAX_STACK_SIZE,
    color: '#5ad2ff',
    accentColor: '#d9f8ff',
    description: 'Frozen crystalline heart of an Ice Elemental.',
  },
  fire_core: {
    id: 'fire_core',
    name: 'Fire Core',
    category: 'material',
    carryMode: 'inventory',
    maxStack: MAX_STACK_SIZE,
    color: '#ff6321',
    accentColor: '#ffd470',
    description: 'Seething molten core from a Fire Elemental.',
  },
  rock_core: {
    id: 'rock_core',
    name: 'Rock Core',
    category: 'material',
    carryMode: 'inventory',
    maxStack: MAX_STACK_SIZE,
    color: '#d49a3a',
    accentColor: '#ffe094',
    description: 'Ancient earthen relic from a Rock Elemental.',
  },
  magic_crystal: {
    id: 'magic_crystal',
    name: 'Magic Crystal',
    category: 'material',
    carryMode: 'inventory',
    maxStack: MAX_STACK_SIZE,
    color: '#7c6cff',
    accentColor: '#e0d9ff',
    description: 'Pure arcane prism used to craft staves and spells.',
  },
  magic_staff: {
    id: 'magic_staff',
    name: 'Magic Staff',
    category: 'tool',
    carryMode: 'inventory',
    maxStack: 1,
    maxDurability: 60,
    color: '#735136',
    accentColor: '#8d7dff',
    description: 'Channels staff spells at full power. Equip in main hand (60 durability).',
  },
  ruin_staff: {
    id: 'ruin_staff',
    name: 'Guardian Staff',
    category: 'tool',
    carryMode: 'inventory',
    maxStack: 1,
    maxDurability: 45,
    color: '#4e5b68',
    accentColor: '#7be3f5',
    description: 'Ancient staff dropped by the Ruin Guardian. 50% power of elemental staves (45 durability).',
  },
  rune_shock: {
    id: 'rune_shock',
    name: 'Shock Rune',
    category: 'material',
    carryMode: 'inventory',
    maxStack: MAX_STACK_SIZE,
    color: '#2fc6f6',
    accentColor: '#b5f3ff',
    description: 'Crackling storm rune dropped by raiders and guardians.',
  },
  rune_frost: {
    id: 'rune_frost',
    name: 'Frost Rune',
    category: 'material',
    carryMode: 'inventory',
    maxStack: MAX_STACK_SIZE,
    color: '#5ad2ff',
    accentColor: '#d9f8ff',
    description: 'Chilled glyph rune dropped by Ice Elementals and wisps.',
  },
  rune_flame: {
    id: 'rune_flame',
    name: 'Flame Rune',
    category: 'material',
    carryMode: 'inventory',
    maxStack: MAX_STACK_SIZE,
    color: '#ff6e24',
    accentColor: '#ffd982',
    description: 'Ember-carved rune dropped by Fire Elementals.',
  },
  rune_earth: {
    id: 'rune_earth',
    name: 'Earth Rune',
    category: 'material',
    carryMode: 'inventory',
    maxStack: MAX_STACK_SIZE,
    color: '#d49a3a',
    accentColor: '#ffe4a3',
    description: 'Stone-bound rune dropped by Rock Elementals and goblin leaders.',
  },
  spell_shock: {
    id: 'spell_shock',
    name: 'Storm Staff Spell',
    category: 'spell',
    carryMode: 'inventory',
    maxStack: 1,
    color: '#2fc6f6',
    accentColor: '#b5f3ff',
    description: 'Equip in a spell slot. Restores Shock to full 100% power with a staff.',
  },
  spell_frost: {
    id: 'spell_frost',
    name: 'Frost Lance Spell',
    category: 'spell',
    carryMode: 'inventory',
    maxStack: 1,
    color: '#5ad2ff',
    accentColor: '#e0faff',
    description: 'Staff spell. Launches a piercing ice shard (42 dmg, 24 mana).',
  },
  spell_fireball: {
    id: 'spell_fireball',
    name: 'Ember Orb Spell',
    category: 'spell',
    carryMode: 'inventory',
    maxStack: 1,
    color: '#ff6321',
    accentColor: '#ffd978',
    description: 'Staff spell. Fires a blazing orb that ignites bushes (48 dmg, 28 mana).',
  },
  spell_quake: {
    id: 'spell_quake',
    name: 'Earth Pulse Spell',
    category: 'spell',
    carryMode: 'inventory',
    maxStack: 1,
    color: '#d49a3a',
    accentColor: '#ffe8a8',
    description: 'Staff spell. Hurls an earthen wave that hits an area (40 dmg, 26 mana).',
  },
};

export const SPECIES_TO_FRUIT_ITEM: Partial<Record<SpeciesId, ItemId>> = {
  apple_tree: 'fruit_apple',
  oak: 'fruit_acorn',
  birch: 'fruit_catkin',
  pine: 'fruit_pinecone',
  fir: 'fruit_fir_cone',
  date_palm: 'fruit_date',
  saguaro_cactus: 'fruit_cactus_fruit',
  spruce: 'fruit_spruce_cone',
  dwarf_willow: 'fruit_snow_berry',
};

export interface InventorySlot {
  id: ItemId;
  count: number;
  durability?: number;
  maxDurability?: number;
}

export type EquippedMainHand =
  | { kind: 'none' }
  | { kind: 'log' }
  | {
      kind: 'tool';
      slotIndex: number;
      id: 'flint_knife' | 'flint_axe' | 'wooden_spear' | 'magic_staff' | 'ruin_staff';
      durability: number;
      maxDurability: number;
    };

export interface CraftingRecipe {
  id:
    | 'sticks'
    | 'flint_knife'
    | 'flint_axe'
    | 'magic_staff'
    | 'hide_helm'
    | 'hide_chest'
    | 'hide_gloves'
    | 'hide_legs'
    | 'hide_boots'
    | 'spell_shock'
    | 'spell_frost'
    | 'spell_fireball'
    | 'spell_quake';
  group: 'tools' | 'armor' | 'spells';
  name: string;
  outputId: ItemId;
  outputCount: number;
  requiresMainHandLog: boolean;
  ingredients: ReadonlyArray<{ id: ItemId; count: number }>;
  description: string;
}

export const CRAFTING_RECIPES: readonly CraftingRecipe[] = [
  {
    id: 'sticks',
    group: 'tools',
    name: 'Sticks',
    outputId: 'stick',
    outputCount: 8,
    requiresMainHandLog: true,
    ingredients: [],
    description: 'Split 1 carried log into 8 sturdy sticks.',
  },
  {
    id: 'flint_knife',
    group: 'tools',
    name: 'Flint Knife',
    outputId: 'flint_knife',
    outputCount: 1,
    requiresMainHandLog: false,
    ingredients: [
      { id: 'stone_shard', count: 1 },
      { id: 'stick', count: 1 },
    ],
    description: 'Light blade for fast strikes (32 durability).',
  },
  {
    id: 'flint_axe',
    group: 'tools',
    name: 'Flint Axe',
    outputId: 'flint_axe',
    outputCount: 1,
    requiresMainHandLog: false,
    ingredients: [
      { id: 'stone_shard', count: 2 },
      { id: 'stick', count: 1 },
    ],
    description: 'Heavy axe for chopping wood & stone (48 durability).',
  },
  {
    id: 'magic_staff',
    group: 'tools',
    name: 'Magic Staff',
    outputId: 'magic_staff',
    outputCount: 1,
    requiresMainHandLog: false,
    ingredients: [
      { id: 'magic_crystal', count: 1 },
      { id: 'stick', count: 2 },
    ],
    description: 'Focuses staff spells at full power (60 durability).',
  },
  {
    id: 'hide_helm',
    group: 'armor',
    name: 'Hide Hood',
    outputId: 'hide_helm',
    outputCount: 1,
    requiresMainHandLog: false,
    ingredients: [{ id: 'hide', count: 3 }],
    description: 'Head armor · +8% damage reduction.',
  },
  {
    id: 'hide_chest',
    group: 'armor',
    name: 'Hide Tunic',
    outputId: 'hide_chest',
    outputCount: 1,
    requiresMainHandLog: false,
    ingredients: [{ id: 'hide', count: 5 }],
    description: 'Chest armor · +18% damage reduction.',
  },
  {
    id: 'hide_gloves',
    group: 'armor',
    name: 'Hide Gloves',
    outputId: 'hide_gloves',
    outputCount: 1,
    requiresMainHandLog: false,
    ingredients: [{ id: 'hide', count: 2 }],
    description: 'Hand armor · +6% damage reduction.',
  },
  {
    id: 'hide_legs',
    group: 'armor',
    name: 'Hide Leggings',
    outputId: 'hide_legs',
    outputCount: 1,
    requiresMainHandLog: false,
    ingredients: [{ id: 'hide', count: 4 }],
    description: 'Leg armor · +12% damage reduction.',
  },
  {
    id: 'hide_boots',
    group: 'armor',
    name: 'Hide Boots',
    outputId: 'hide_boots',
    outputCount: 1,
    requiresMainHandLog: false,
    ingredients: [{ id: 'hide', count: 3 }],
    description: 'Boot armor · +6% damage reduction.',
  },
  {
    id: 'spell_shock',
    group: 'spells',
    name: 'Storm Staff Spell',
    outputId: 'spell_shock',
    outputCount: 1,
    requiresMainHandLog: false,
    ingredients: [
      { id: 'rune_shock', count: 2 },
      { id: 'magic_crystal', count: 1 },
    ],
    description: 'Empowered staff Shock lightning (100% power vs 20% by hand).',
  },
  {
    id: 'spell_frost',
    group: 'spells',
    name: 'Frost Lance Spell',
    outputId: 'spell_frost',
    outputCount: 1,
    requiresMainHandLog: false,
    ingredients: [
      { id: 'rune_frost', count: 2 },
      { id: 'ice_core', count: 1 },
    ],
    description: 'Fires a piercing shard of ice (42 damage).',
  },
  {
    id: 'spell_fireball',
    group: 'spells',
    name: 'Ember Orb Spell',
    outputId: 'spell_fireball',
    outputCount: 1,
    requiresMainHandLog: false,
    ingredients: [
      { id: 'rune_flame', count: 2 },
      { id: 'fire_core', count: 1 },
    ],
    description: 'Hurls an explosive fireball that ignites bushes (48 damage).',
  },
  {
    id: 'spell_quake',
    group: 'spells',
    name: 'Earth Pulse Spell',
    outputId: 'spell_quake',
    outputCount: 1,
    requiresMainHandLog: false,
    ingredients: [
      { id: 'rune_earth', count: 2 },
      { id: 'rock_core', count: 1 },
    ],
    description: 'Sends an earthen wave hitting nearby foes (40 AoE damage).',
  },
];

export interface InventorySnapshot {
  slots: Array<InventorySlot | null>;
  armor: Record<ArmorSlotKey, InventorySlot | null>;
  armorDefense: number;
  spellSlots: [InventorySlot | null, InventorySlot | null, InventorySlot | null];
  activeSpellSlot: 0 | 1 | 2;
  holdingLog: boolean;
  equippedSlot: number | null;
  mainHand: EquippedMainHand;
  hunger: number;
  maxHunger: number;
  counts: {
    stick: number;
    stone_shard: number;
    hide: number;
    magic_crystal: number;
    freeSlots: number;
  };
}

export class InventoryStore {
  public readonly slots: Array<InventorySlot | null> = new Array(INVENTORY_SLOT_COUNT).fill(null);
  public readonly armor: Record<ArmorSlotKey, InventorySlot | null> = {
    head: null,
    chest: null,
    hands: null,
    legs: null,
    boots: null,
  };
  public readonly spellSlots: [InventorySlot | null, InventorySlot | null, InventorySlot | null] = [null, null, null];
  public activeSpellSlot: 0 | 1 | 2 = 0;
  public holdingLog = false;
  public equippedSlot: number | null = null;
  public hunger = MAX_HUNGER;

  public reset(): void {
    this.slots.fill(null);
    this.armor.head = null;
    this.armor.chest = null;
    this.armor.hands = null;
    this.armor.legs = null;
    this.armor.boots = null;
    this.spellSlots[0] = null;
    this.spellSlots[1] = null;
    this.spellSlots[2] = null;
    this.activeSpellSlot = 0;
    this.holdingLog = false;
    this.equippedSlot = null;
    this.hunger = MAX_HUNGER;
  }

  public isHoldingLog(): boolean {
    return this.holdingLog;
  }

  public pickUpLog(): boolean {
    if (this.holdingLog) return false;
    this.holdingLog = true;
    // Carrying a heavy log puts away any equipped tool temporarily
    return true;
  }

  public dropLog(): boolean {
    if (!this.holdingLog) return false;
    this.holdingLog = false;
    return true;
  }

  public countItem(id: ItemId): number {
    let total = 0;
    for (let i = 0; i < INVENTORY_SLOT_COUNT; i++) {
      const s = this.slots[i];
      if (s && s.id === id) total += s.count;
    }
    return total;
  }

  public freeSlotCount(): number {
    let n = 0;
    for (let i = 0; i < INVENTORY_SLOT_COUNT; i++) {
      if (this.slots[i] === null) n++;
    }
    return n;
  }

  public canAddItem(id: ItemId, amount = 1): boolean {
    const def = ITEM_DEFS[id];
    if (def.carryMode === 'mainhand') {
      return amount === 1 && !this.holdingLog;
    }
    let capacity = 0;
    for (let i = 0; i < INVENTORY_SLOT_COUNT; i++) {
      const s = this.slots[i];
      if (!s) {
        capacity += def.maxStack;
      } else if (s.id === id && s.count < def.maxStack) {
        capacity += def.maxStack - s.count;
      }
      if (capacity >= amount) return true;
    }
    return false;
  }

  /**
   * Add `amount` items of `id` into inventory slots (max 8 per stackable slot, 1 per tool slot).
   * Returns how many items were actually added.
   */
  public addItem(id: ItemId, amount = 1): number {
    const def = ITEM_DEFS[id];
    if (def.carryMode === 'mainhand') {
      return this.pickUpLog() ? 1 : 0;
    }

    let remaining = amount;

    // 1. Fill existing matching stacks first (only for stackable items)
    if (def.maxStack > 1) {
      for (let i = 0; i < INVENTORY_SLOT_COUNT && remaining > 0; i++) {
        const s = this.slots[i];
        if (!s || s.id !== id || s.count >= def.maxStack) continue;
        const add = Math.min(remaining, def.maxStack - s.count);
        s.count += add;
        remaining -= add;
      }
    }

    // 2. Place remainder in empty slots
    for (let i = 0; i < INVENTORY_SLOT_COUNT && remaining > 0; i++) {
      if (this.slots[i] !== null) continue;
      const add = Math.min(remaining, def.maxStack);
      const slot: InventorySlot = { id, count: add };
      if (def.maxDurability !== undefined) {
        slot.durability = def.maxDurability;
        slot.maxDurability = def.maxDurability;
      }
      this.slots[i] = slot;
      remaining -= add;
    }

    return amount - remaining;
  }

  public removeItem(id: ItemId, amount: number): boolean {
    if (this.countItem(id) < amount) return false;
    let remaining = amount;
    for (let i = INVENTORY_SLOT_COUNT - 1; i >= 0 && remaining > 0; i--) {
      const s = this.slots[i];
      if (!s || s.id !== id) continue;
      if (s.count <= remaining) {
        remaining -= s.count;
        this.slots[i] = null;
        if (this.equippedSlot === i) this.equippedSlot = null;
      } else {
        s.count -= remaining;
        remaining = 0;
      }
    }
    return true;
  }

  public dropSlotOne(slotIndex: number): ItemId | null {
    if (slotIndex < 0 || slotIndex >= INVENTORY_SLOT_COUNT) return null;
    const s = this.slots[slotIndex];
    if (!s) return null;
    const id = s.id;
    s.count -= 1;
    if (s.count <= 0) {
      this.slots[slotIndex] = null;
      if (this.equippedSlot === slotIndex) this.equippedSlot = null;
    }
    return id;
  }

  public eatFromSlot(slotIndex: number): { ate: boolean; restored: number; itemName: string } | null {
    if (slotIndex < 0 || slotIndex >= INVENTORY_SLOT_COUNT) return null;
    const s = this.slots[slotIndex];
    if (!s) return null;
    const def = ITEM_DEFS[s.id];
    if (!def.hungerRestore) return null;
    if (this.hunger >= MAX_HUNGER) {
      return { ate: false, restored: 0, itemName: def.name };
    }
    const before = this.hunger;
    this.hunger = Math.min(MAX_HUNGER, this.hunger + def.hungerRestore);
    s.count -= 1;
    if (s.count <= 0) this.slots[slotIndex] = null;
    return { ate: true, restored: this.hunger - before, itemName: def.name };
  }

  public toggleEquipTool(slotIndex: number): { equipped: boolean; id: ItemId } | null {
    if (slotIndex < 0 || slotIndex >= INVENTORY_SLOT_COUNT) return null;
    const s = this.slots[slotIndex];
    if (!s) return null;
    const def = ITEM_DEFS[s.id];
    if (def.category !== 'tool') return null;
    if (this.equippedSlot === slotIndex) {
      this.equippedSlot = null;
      return { equipped: false, id: s.id };
    }
    this.equippedSlot = slotIndex;
    return { equipped: true, id: s.id };
  }

  public getMainHand(): EquippedMainHand {
    if (this.holdingLog) return { kind: 'log' };
    if (this.equippedSlot !== null) {
      const s = this.slots[this.equippedSlot];
      if (s && (s.id === 'flint_knife' || s.id === 'flint_axe' || s.id === 'wooden_spear' || s.id === 'magic_staff' || s.id === 'ruin_staff')) {
        return {
          kind: 'tool',
          slotIndex: this.equippedSlot,
          id: s.id,
          durability: s.durability ?? 0,
          maxDurability: s.maxDurability ?? ITEM_DEFS[s.id].maxDurability ?? 1,
        };
      }
      this.equippedSlot = null;
    }
    return { kind: 'none' };
  }

  public getActiveSpell(): ItemId | null {
    const s = this.spellSlots[this.activeSpellSlot];
    return s && ITEM_DEFS[s.id]?.category === 'spell' ? s.id : null;
  }

  public setActiveSpellSlot(slot: 0 | 1 | 2): void {
    this.activeSpellSlot = slot;
  }

  public equipSpellFromSlot(slotIndex: number): { slot: 0 | 1 | 2; name: string; swapped: boolean } | null {
    if (slotIndex < 0 || slotIndex >= INVENTORY_SLOT_COUNT) return null;
    const item = this.slots[slotIndex];
    if (!item || ITEM_DEFS[item.id].category !== 'spell') return null;

    let target: 0 | 1 | 2 = this.activeSpellSlot;
    for (let i = 0; i < SPELL_SLOT_COUNT; i++) {
      if (this.spellSlots[i] === null) {
        target = i as 0 | 1 | 2;
        break;
      }
    }
    const prev = this.spellSlots[target];
    this.spellSlots[target] = item;
    this.slots[slotIndex] = prev;
    this.activeSpellSlot = target;
    return { slot: target, name: ITEM_DEFS[item.id].name, swapped: prev !== null };
  }

  public unequipSpellSlot(slot: 0 | 1 | 2): { ok: boolean; name?: string; reason?: string } {
    const equipped = this.spellSlots[slot];
    if (!equipped) return { ok: false };
    const freeIdx = this.slots.findIndex((s) => s === null);
    if (freeIdx === -1) return { ok: false, reason: 'Inventory full' };
    this.slots[freeIdx] = equipped;
    this.spellSlots[slot] = null;
    return { ok: true, name: ITEM_DEFS[equipped.id].name };
  }

  /**
   * Wear down the currently equipped tool by `amount`.
   * Returns `{ broke: true, name }` if durability hits 0.
   */
  public damageEquippedTool(amount = 1): { broke: boolean; name: string } | null {
    if (this.holdingLog || this.equippedSlot === null) return null;
    const s = this.slots[this.equippedSlot];
    if (!s || ITEM_DEFS[s.id].category !== 'tool') return null;
    const maxD = s.maxDurability ?? ITEM_DEFS[s.id].maxDurability ?? 32;
    const next = Math.max(0, (s.durability ?? maxD) - amount);
    s.durability = next;
    const name = ITEM_DEFS[s.id].name;
    if (next <= 0) {
      this.slots[this.equippedSlot] = null;
      this.equippedSlot = null;
      return { broke: true, name };
    }
    return { broke: false, name };
  }

  public canCraft(recipeId: CraftingRecipe['id']): { ok: boolean; reason?: string } {
    return checkSnapshotCanCraft(this.slots, this.holdingLog, recipeId);
  }

  public craft(recipeId: CraftingRecipe['id']): { ok: boolean; recipe?: CraftingRecipe; reason?: string } {
    const check = this.canCraft(recipeId);
    if (!check.ok) return { ok: false, reason: check.reason };
    const recipe = CRAFTING_RECIPES.find((r) => r.id === recipeId)!;

    if (recipe.requiresMainHandLog) {
      this.holdingLog = false;
    }
    for (const ing of recipe.ingredients) {
      this.removeItem(ing.id, ing.count);
    }
    this.addItem(recipe.outputId, recipe.outputCount);
    return { ok: true, recipe };
  }

  public equipArmorFromSlot(slotIndex: number): { slot: ArmorSlotKey; name: string; swapped: boolean } | null {
    if (slotIndex < 0 || slotIndex >= INVENTORY_SLOT_COUNT) return null;
    const item = this.slots[slotIndex];
    if (!item) return null;
    const def = ITEM_DEFS[item.id];
    if (def.category !== 'armor' || !def.armorSlot) return null;
    const targetKey = def.armorSlot;
    const prev = this.armor[targetKey];
    this.armor[targetKey] = item;
    this.slots[slotIndex] = prev;
    if (this.equippedSlot === slotIndex) this.equippedSlot = null;
    return { slot: targetKey, name: def.name, swapped: prev !== null };
  }

  public unequipArmor(part: ArmorSlotKey): { ok: boolean; name?: string; reason?: string } {
    const worn = this.armor[part];
    if (!worn) return { ok: false };
    const freeIdx = this.slots.findIndex((s) => s === null);
    if (freeIdx === -1) {
      return { ok: false, reason: 'Inventory full' };
    }
    this.slots[freeIdx] = worn;
    this.armor[part] = null;
    return { ok: true, name: ITEM_DEFS[worn.id].name };
  }

  public getTotalArmorDefense(): number {
    let total = 0;
    for (const key of ARMOR_SLOT_KEYS) {
      const piece = this.armor[key];
      if (!piece) continue;
      total += ITEM_DEFS[piece.id].defense ?? 0;
    }
    return Math.min(75, total);
  }

  /** Wear down every equipped armor piece on incoming combat damage. Returns names of pieces that broke. */
  public damageEquippedArmor(amount = 1): string[] {
    const broken: string[] = [];
    for (const key of ARMOR_SLOT_KEYS) {
      const piece = this.armor[key];
      if (!piece) continue;
      const def = ITEM_DEFS[piece.id];
      const maxD = piece.maxDurability ?? def.maxDurability ?? 40;
      const next = Math.max(0, (piece.durability ?? maxD) - amount);
      piece.durability = next;
      if (next <= 0) {
        broken.push(def.name);
        this.armor[key] = null;
      }
    }
    return broken;
  }

  public getSnapshot(): InventorySnapshot {
    return {
      slots: this.slots.map((s) => (s ? { ...s } : null)),
      armor: {
        head: this.armor.head ? { ...this.armor.head } : null,
        chest: this.armor.chest ? { ...this.armor.chest } : null,
        hands: this.armor.hands ? { ...this.armor.hands } : null,
        legs: this.armor.legs ? { ...this.armor.legs } : null,
        boots: this.armor.boots ? { ...this.armor.boots } : null,
      },
      armorDefense: this.getTotalArmorDefense(),
      spellSlots: [
        this.spellSlots[0] ? { ...this.spellSlots[0] } : null,
        this.spellSlots[1] ? { ...this.spellSlots[1] } : null,
        this.spellSlots[2] ? { ...this.spellSlots[2] } : null,
      ],
      activeSpellSlot: this.activeSpellSlot,
      holdingLog: this.holdingLog,
      equippedSlot: this.equippedSlot,
      mainHand: this.getMainHand(),
      hunger: this.hunger,
      maxHunger: MAX_HUNGER,
      counts: {
        stick: this.countItem('stick'),
        stone_shard: this.countItem('stone_shard'),
        hide: this.countItem('hide'),
        magic_crystal: this.countItem('magic_crystal'),
        freeSlots: this.freeSlotCount(),
      },
    };
  }
}

export function checkSnapshotCanCraft(
  slots: ReadonlyArray<InventorySlot | null>,
  holdingLog: boolean,
  recipeId: CraftingRecipe['id'],
): { ok: boolean; reason?: string } {
  const recipe = CRAFTING_RECIPES.find((r) => r.id === recipeId);
  if (!recipe) return { ok: false, reason: 'Unknown recipe' };
  if (recipe.requiresMainHandLog && !holdingLog) {
    return { ok: false, reason: 'Hold 1 log in main hand' };
  }

  // Clone counts to simulate ingredient consumption before testing output fit
  const sim = slots.map((s) => (s ? { id: s.id, count: s.count } : null));
  for (const ing of recipe.ingredients) {
    let have = 0;
    for (let i = 0; i < sim.length; i++) {
      if (sim[i]?.id === ing.id) have += sim[i]!.count;
    }
    if (have < ing.count) {
      return { ok: false, reason: `Need ${ing.count} ${ITEM_DEFS[ing.id].name}${ing.count > 1 ? 's' : ''}` };
    }
    let rem = ing.count;
    for (let i = sim.length - 1; i >= 0 && rem > 0; i--) {
      const s = sim[i];
      if (!s || s.id !== ing.id) continue;
      if (s.count <= rem) {
        rem -= s.count;
        sim[i] = null;
      } else {
        s.count -= rem;
        rem = 0;
      }
    }
  }

  const outDef = ITEM_DEFS[recipe.outputId];
  let capacity = 0;
  for (let i = 0; i < sim.length; i++) {
    const s = sim[i];
    if (!s) {
      capacity += outDef.maxStack;
    } else if (outDef.maxStack > 1 && s.id === recipe.outputId && s.count < outDef.maxStack) {
      capacity += outDef.maxStack - s.count;
    }
    if (capacity >= recipe.outputCount) return { ok: true };
  }
  return { ok: false, reason: 'Inventory full' };
}
