/**
 * Shared damage contract used by lightning spells, burning bushes, falling trees,
 * fallen trunks, the player, and future animals/entities.
 */

export type DamageKind = 'lightning' | 'falling_tree' | 'fire' | 'energy_orb';

export type DamageTargetKind = 'tree' | 'bush' | 'fallen_trunk' | 'rock' | 'player' | 'animal' | 'enemy';

export interface DamageEvent {
  amount: number;
  kind: DamageKind;
  hitX: number;
  hitY: number;
  hitZ: number;
  /** Normalized direction travelling away from the damage source. */
  dirX: number;
  dirY: number;
  dirZ: number;
  /** Optional unique ID of the source object (e.g. falling tree id). */
  sourceId?: number;
}

export interface Damageable {
  readonly id: number;
  readonly kind: DamageTargetKind;
  readonly maxHealth: number;
  health: number;
  readonly destroyed: boolean;
  /** Apply damage and return the actual amount dealt. */
  takeDamage(event: DamageEvent): number;
}
