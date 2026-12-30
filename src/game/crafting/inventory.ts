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
  | 'fruit_snow_berry';

export type ItemCategory = 'material' | 'tool' | 'fruit';
export type CarryMode = 'inventory' | 'mainhand';

export interface ItemDefinition {
  id: ItemId;
  name: string;
  category: ItemCategory;
  carryMode: CarryMode;
  maxStack: number;
  maxDurability?: number;
  hungerRestore?: number;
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
  | { kind: 'tool'; slotIndex: number; id: 'flint_knife' | 'flint_axe'; durability: number; maxDurability: number };

export interface CraftingRecipe {
  id: 'sticks' | 'flint_knife' | 'flint_axe';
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
    name: 'Sticks',
    outputId: 'stick',
    outputCount: 8,
    requiresMainHandLog: true,
    ingredients: [],
    description: 'Split 1 carried log into 8 sturdy sticks.',
  },
  {
    id: 'flint_knife',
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
];

export interface InventorySnapshot {
  slots: Array<InventorySlot | null>;
  holdingLog: boolean;
  equippedSlot: number | null;
  mainHand: EquippedMainHand;
  hunger: number;
  maxHunger: number;
  counts: {
    stick: number;
    stone_shard: number;
    freeSlots: number;
  };
}

export class InventoryStore {
  public readonly slots: Array<InventorySlot | null> = new Array(INVENTORY_SLOT_COUNT).fill(null);
  public holdingLog = false;
  public equippedSlot: number | null = null;
  public hunger = MAX_HUNGER;

  public reset(): void {
    this.slots.fill(null);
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
    if (def.category !== 'fruit' || !def.hungerRestore) return null;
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
      if (s && (s.id === 'flint_knife' || s.id === 'flint_axe')) {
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

  public getSnapshot(): InventorySnapshot {
    return {
      slots: this.slots.map((s) => (s ? { ...s } : null)),
      holdingLog: this.holdingLog,
      equippedSlot: this.equippedSlot,
      mainHand: this.getMainHand(),
      hunger: this.hunger,
      maxHunger: MAX_HUNGER,
      counts: {
        stick: this.countItem('stick'),
        stone_shard: this.countItem('stone_shard'),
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
