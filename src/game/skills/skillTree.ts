export type SkillTreeId = 'shield' | 'shock';
export type MainHandSpell = 'shock';
export type OffHandSpell = 'shock' | 'shield';

export type SkillNodeId =
  | 'shield_base'
  | 'shield_t1'
  | 'shield_t2'
  | 'shield_t3'
  | 'shock_base'
  | 'shock_t1'
  | 'shock_t2'
  | 'shock_t3_damage'
  | 'shock_t3_mana';

export type SkillIconKind =
  | 'shield'
  | 'shield_mana'
  | 'heart_parry'
  | 'aegis'
  | 'bolt'
  | 'paralyse'
  | 'chain'
  | 'overcharge'
  | 'conduit';

export interface SkillNodeDef {
  id: SkillNodeId;
  tree: SkillTreeId;
  tierLabel: 'Base Skill' | 'T1' | 'T2' | 'T3';
  name: string;
  shortDesc: string;
  effectText: string;
  /** Event-unlocked base skills have xpCost 0 and unlock via gameplay milestones. */
  xpCost: number;
  unlockMethod: 'start' | 'event' | 'xp';
  eventRequirement?: string;
  parentId: SkillNodeId | null;
  icon: SkillIconKind;
  /** Normalized position within each mini-tree canvas (0..100). */
  posX: number;
  posY: number;
}

export interface SkillTreeSnapshot {
  xp: number;
  totalXpEarned: number;
  unlocked: SkillNodeId[];
  yellowRuinCleared: boolean;
  crystalTouched: boolean;
  mainHand: MainHandSpell;
  offHand: OffHandSpell;
}

export const SHIELD_TREE_COLOR = {
  primary: '#f5b82e',
  core: '#fff0a6',
  deep: '#a16207',
  surface: 'rgba(245, 184, 46, 0.14)',
  glow: 'rgba(245, 184, 46, 0.42)',
} as const;

export const SHOCK_TREE_COLOR = {
  primary: '#2fc6f6',
  core: '#9beeff',
  deep: '#0b6fae',
  surface: 'rgba(47, 198, 246, 0.14)',
  glow: 'rgba(47, 198, 246, 0.42)',
} as const;

/** Balanced combat constants derived from unlocked skills. */
export const BASE_SHOCK_DAMAGE = 35; // Reduced by 25% from 47
export const BASE_SHOCK_MANA_DRAIN = 36;
export const BASE_SHIELD_CAST_MANA = 15;
export const BASE_SHIELD_HOLD_MANA = 17;
export const BASE_SHIELD_BLOCK_MANA = 18;
export const BASE_SHIELD_PARRY_MANA = 8;
export const PERFECT_PARRY_WINDOW = 0.28;
export const VITAL_PARRY_HEAL = 12;
export const PARALYSE_DURATION = 2.6;
export const PARALYSE_SPEED_MULT = 0.30;
export const CHAIN_LIGHTNING_ENEMY_RADIUS = 15.0;
export const CHAIN_LIGHTNING_PROP_RADIUS = 9.0;
export const CHAIN_LIGHTNING_DAMAGE_MULT = 0.62;

/** XP rewards granted solely by defeating enemies. */
export const XP_REWARDS = {
  guardianKill: 20,
} as const;

export const SKILL_NODES: readonly SkillNodeDef[] = [
  // Shield Spell Mini-Tree (Yellow / Protection) — matches reference layout
  {
    id: 'shield_base',
    tree: 'shield',
    tierLabel: 'Base Skill',
    name: 'Shield Spell',
    shortDesc: 'Equip on your Off Hand to conjure a golden ward. Hold Q or tap Shield to block and parry orbs.',
    effectText: 'Off Hand only · 15 mana to cast, 17/sec while held · Blocks standard orbs.',
    xpCost: 0,
    unlockMethod: 'event',
    eventRequirement: 'Unlock the first yellow ruin and touch the central crystal.',
    parentId: null,
    icon: 'shield',
    posX: 50,
    posY: 16,
  },
  {
    id: 'shield_t1',
    tree: 'shield',
    tierLabel: 'T1',
    name: 'Ward Efficiency',
    shortDesc: 'Reduce mana consumed when casting, holding, blocking, and parrying with the shield.',
    effectText: '-35% mana cost for shield cast, hold, blocks, and parries.',
    xpCost: 500,
    unlockMethod: 'xp',
    parentId: 'shield_base',
    icon: 'shield_mana',
    posX: 28,
    posY: 50,
  },
  {
    id: 'shield_t2',
    tree: 'shield',
    tierLabel: 'T2',
    name: 'Vital Parry',
    shortDesc: 'Perfect parries channel rebounding ward energy back into your body.',
    effectText: 'Perfect parries restore +12 HP and reflect orbs.',
    xpCost: 750,
    unlockMethod: 'xp',
    parentId: 'shield_base',
    icon: 'heart_parry',
    posX: 72,
    posY: 50,
  },
  {
    id: 'shield_t3',
    tree: 'shield',
    tierLabel: 'T3',
    name: 'Aegis Guard',
    shortDesc: 'Reinforce your barrier to withstand even unblockable crimson soul orbs.',
    effectText: 'Allows blocking and parrying unblockable attacks.',
    xpCost: 1100,
    unlockMethod: 'xp',
    parentId: 'shield_t1',
    icon: 'aegis',
    posX: 28,
    posY: 82,
  },

  // Shock Spell Mini-Tree (Blue / Elemental) — matches reference layout
  {
    id: 'shock_base',
    tree: 'shock',
    tierLabel: 'Base Skill',
    name: 'Shock Spell',
    shortDesc: 'Equip on Main Hand (50% damage) or both hands (100% damage) to cast arcing lightning.',
    effectText: '35 damage/pulse (both hands) · 18 (main hand only) · 36 mana/sec drain.',
    xpCost: 0,
    unlockMethod: 'start',
    parentId: null,
    icon: 'bolt',
    posX: 50,
    posY: 14,
  },
  {
    id: 'shock_t1',
    tree: 'shock',
    tierLabel: 'T1',
    name: 'Paralysing Surge',
    shortDesc: 'Continuous lightning attacks can paralyse enemies, slowing their movement and casts.',
    effectText: 'Chance (ramping on consecutive hits) to slow enemies to 30% speed for 2.6s.',
    xpCost: 500,
    unlockMethod: 'xp',
    parentId: 'shock_base',
    icon: 'paralyse',
    posX: 50,
    posY: 38,
  },
  {
    id: 'shock_t2',
    tree: 'shock',
    tierLabel: 'T2',
    name: 'Chain Lightning',
    shortDesc: 'Hitting a shocked enemy leaps electric arcs straight to a nearby target.',
    effectText: 'Chains 62% lightning damage to a close enemy (or nearby prop).',
    xpCost: 800,
    unlockMethod: 'xp',
    parentId: 'shock_t1',
    icon: 'chain',
    posX: 50,
    posY: 61,
  },
  {
    id: 'shock_t3_damage',
    tree: 'shock',
    tierLabel: 'T3',
    name: 'Overcharge',
    shortDesc: 'Condense voltage inside each arc for devastating burst power.',
    effectText: '+35% Shock Spell damage (47 dual / 24 main hand).',
    xpCost: 1100,
    unlockMethod: 'xp',
    parentId: 'shock_t2',
    icon: 'overcharge',
    posX: 28,
    posY: 84,
  },
  {
    id: 'shock_t3_mana',
    tree: 'shock',
    tierLabel: 'T3',
    name: 'Arcane Conduit',
    shortDesc: 'Stabilise the spell stream to sustain lightning casts far longer.',
    effectText: '-30% Shock Spell mana drain (25.2/sec).',
    xpCost: 1100,
    unlockMethod: 'xp',
    parentId: 'shock_t2',
    icon: 'conduit',
    posX: 72,
    posY: 84,
  },
] as const;

export const SKILL_NODE_BY_ID: Record<SkillNodeId, SkillNodeDef> = Object.fromEntries(
  SKILL_NODES.map((n) => [n.id, n]),
) as Record<SkillNodeId, SkillNodeDef>;

export interface ComputedCombatStats {
  shieldUnlocked: boolean;
  shieldEquipped: boolean;
  shieldCastManaCost: number;
  shieldHoldManaPerSec: number;
  shieldBlockManaCost: number;
  shieldParryManaCost: number;
  vitalParryHeal: number;
  canBlockUnblockable: boolean;

  mainHand: MainHandSpell;
  offHand: OffHandSpell;
  dualShock: boolean;
  shockDamage: number;
  shockManaDrainPerSec: number;
  shockParalyseEnabled: boolean;
  shockChainEnabled: boolean;
}

export class SkillProgressionStore {
  private xp = 0;
  private totalXpEarned = 0;
  private readonly unlocked = new Set<SkillNodeId>(['shock_base']);
  private yellowRuinCleared = false;
  private crystalTouched = false;
  private mainHand: MainHandSpell = 'shock';
  private offHand: OffHandSpell = 'shock';
  private storageKey: string;

  constructor(seed: string) {
    this.storageKey = `aetherworld_skills_${seed}`;
    this.loadFromStorage();
  }

  public resetSeed(seed: string): void {
    this.storageKey = `aetherworld_skills_${seed}`;
    this.xp = 0;
    this.totalXpEarned = 0;
    this.unlocked.clear();
    this.unlocked.add('shock_base');
    this.yellowRuinCleared = false;
    this.crystalTouched = false;
    this.mainHand = 'shock';
    this.offHand = 'shock';
    this.loadFromStorage();
  }

  private loadFromStorage(): void {
    try {
      const raw = window.localStorage.getItem(this.storageKey);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<SkillTreeSnapshot>;
      if (typeof parsed.xp === 'number' && Number.isFinite(parsed.xp) && parsed.xp >= 0) {
        this.xp = Math.floor(parsed.xp);
      }
      if (typeof parsed.totalXpEarned === 'number' && Number.isFinite(parsed.totalXpEarned)) {
        this.totalXpEarned = Math.max(this.xp, Math.floor(parsed.totalXpEarned));
      }
      if (Array.isArray(parsed.unlocked)) {
        this.unlocked.add('shock_base');
        for (const id of parsed.unlocked) {
          if (id in SKILL_NODE_BY_ID) {
            this.unlocked.add(id as SkillNodeId);
          }
        }
      }
      this.yellowRuinCleared = Boolean(parsed.yellowRuinCleared);
      this.crystalTouched = Boolean(parsed.crystalTouched);
      this.mainHand = 'shock';
      if (parsed.offHand === 'shield' && this.unlocked.has('shield_base')) {
        this.offHand = 'shield';
      } else {
        this.offHand = 'shock';
      }
    } catch {
      // Ignore storage access errors in restricted sandboxes
    }
  }

  private saveToStorage(): void {
    try {
      window.localStorage.setItem(this.storageKey, JSON.stringify(this.getSnapshot()));
    } catch {
      // Ignore storage quota or sandbox errors
    }
  }

  public getSnapshot(): SkillTreeSnapshot {
    return {
      xp: this.xp,
      totalXpEarned: this.totalXpEarned,
      unlocked: Array.from(this.unlocked),
      yellowRuinCleared: this.yellowRuinCleared,
      crystalTouched: this.crystalTouched,
      mainHand: this.mainHand,
      offHand: this.offHand,
    };
  }

  public hasSkill(id: SkillNodeId): boolean {
    return this.unlocked.has(id);
  }

  public getXp(): number {
    return this.xp;
  }

  public getOffHand(): OffHandSpell {
    return this.offHand;
  }

  public setOffHand(spell: OffHandSpell): boolean {
    if (spell === 'shield' && !this.unlocked.has('shield_base')) return false;
    if (this.offHand === spell) return false;
    this.offHand = spell;
    this.saveToStorage();
    return true;
  }

  public toggleOffHand(): OffHandSpell {
    if (!this.unlocked.has('shield_base')) return 'shock';
    this.offHand = this.offHand === 'shield' ? 'shock' : 'shield';
    this.saveToStorage();
    return this.offHand;
  }

  public addXp(amount: number): number {
    const clean = Math.max(0, Math.round(amount));
    if (clean <= 0) return this.xp;
    this.xp += clean;
    this.totalXpEarned += clean;
    this.saveToStorage();
    return this.xp;
  }

  public markYellowRuinCleared(): void {
    if (this.yellowRuinCleared) return;
    this.yellowRuinCleared = true;
    this.saveToStorage();
  }

  /**
   * Called when the player interacts with the central sanctuary crystal.
   * Unlocks the Shield Spell base node the first time the crystal is touched
   * and equips Shield to the Off Hand.
   */
  public touchCrystal(): boolean {
    this.crystalTouched = true;
    const newlyUnlocked = !this.unlocked.has('shield_base');
    if (newlyUnlocked) {
      this.unlocked.add('shield_base');
      this.offHand = 'shield';
    }
    this.saveToStorage();
    return newlyUnlocked;
  }

  public canUnlockWithXp(id: SkillNodeId): boolean {
    const def = SKILL_NODE_BY_ID[id];
    if (!def || def.unlockMethod !== 'xp') return false;
    if (this.unlocked.has(id)) return false;
    if (def.parentId && !this.unlocked.has(def.parentId)) return false;
    return this.xp >= def.xpCost;
  }

  public unlockWithXp(id: SkillNodeId): boolean {
    if (!this.canUnlockWithXp(id)) return false;
    const def = SKILL_NODE_BY_ID[id];
    this.xp -= def.xpCost;
    this.unlocked.add(id);
    this.saveToStorage();
    return true;
  }

  public getCombatStats(): ComputedCombatStats {
    const eff = this.unlocked.has('shield_t1') ? 0.65 : 1.0;
    const dmgMult = this.unlocked.has('shock_t3_damage') ? 1.35 : 1.0;
    const manaMult = this.unlocked.has('shock_t3_mana') ? 0.70 : 1.0;
    const dualShock = this.offHand === 'shock';
    const handDamageMult = dualShock ? 1.0 : 0.5;

    return {
      shieldUnlocked: this.unlocked.has('shield_base'),
      shieldEquipped: this.unlocked.has('shield_base') && this.offHand === 'shield',
      shieldCastManaCost: BASE_SHIELD_CAST_MANA * eff,
      shieldHoldManaPerSec: BASE_SHIELD_HOLD_MANA * eff,
      shieldBlockManaCost: BASE_SHIELD_BLOCK_MANA * eff,
      shieldParryManaCost: BASE_SHIELD_PARRY_MANA * eff,
      vitalParryHeal: this.unlocked.has('shield_t2') ? VITAL_PARRY_HEAL : 0,
      canBlockUnblockable: this.unlocked.has('shield_t3'),

      mainHand: this.mainHand,
      offHand: this.offHand,
      dualShock,
      shockDamage: Math.round(BASE_SHOCK_DAMAGE * dmgMult * handDamageMult),
      shockManaDrainPerSec: BASE_SHOCK_MANA_DRAIN * manaMult,
      shockParalyseEnabled: this.unlocked.has('shock_t1'),
      shockChainEnabled: this.unlocked.has('shock_t2'),
    };
  }
}
