/**
 * Definitions for the 6 schools of magic and their visual palettes.
 * Colors match the reference magic circles:
 *  - Elemental (cyan/sky blue)
 *  - Conjuration (amethyst violet)
 *  - Protection (solar gold)
 *  - Transformation (emerald green)
 *  - Enchantment (astral rose pink)
 *  - Necromancy (deep spectral indigo-purple)
 */

export type MagicTypeId =
  | 'elemental'
  | 'conjuration'
  | 'protection'
  | 'transformation'
  | 'enchantment'
  | 'necromancy';

export interface MagicTypeDefinition {
  id: MagicTypeId;
  index: number;
  label: string;
  /** Primary rune & circle glow color (sRGB hex). */
  colorHex: string;
  /** Bright core highlight color for rune strokes & sigil centers (sRGB hex). */
  coreHex: string;
  /** Deeper secondary halo/accent color (sRGB hex). */
  deepHex: string;
  /** Subtle limestone tint so each ruin feels harmonized with its magic school while staying weathered stone. */
  stoneTintHex: string;
  /** Emissive intensity multiplier tuned for ACESFilmicToneMapping. */
  emissiveIntensity: number;
}

export const MAGIC_TYPES: readonly MagicTypeDefinition[] = [
  {
    id: 'elemental',
    index: 0,
    label: 'Elemental',
    colorHex: '#2fc6f6',
    coreHex: '#9beeff',
    deepHex: '#0b6fae',
    stoneTintHex: '#9c9e9a',
    emissiveIntensity: 1.55,
  },
  {
    id: 'conjuration',
    index: 1,
    label: 'Conjuration',
    colorHex: '#a855f7',
    coreHex: '#e4c2ff',
    deepHex: '#5b21b6',
    stoneTintHex: '#99959e',
    emissiveIntensity: 1.6,
  },
  {
    id: 'protection',
    index: 2,
    label: 'Protection',
    colorHex: '#f5b82e',
    coreHex: '#fff0a6',
    deepHex: '#a16207',
    stoneTintHex: '#a19b8e',
    emissiveIntensity: 1.5,
  },
  {
    id: 'transformation',
    index: 3,
    label: 'Transformation',
    colorHex: '#34d399',
    coreHex: '#a7f3d0',
    deepHex: '#047857',
    stoneTintHex: '#949d96',
    emissiveIntensity: 1.5,
  },
  {
    id: 'enchantment',
    index: 4,
    label: 'Enchantment',
    colorHex: '#f472b6',
    coreHex: '#fbcfe8',
    deepHex: '#be185d',
    stoneTintHex: '#a09499',
    emissiveIntensity: 1.55,
  },
  {
    id: 'necromancy',
    index: 5,
    label: 'Necromancy',
    colorHex: '#7c3aed',
    coreHex: '#c4b5fd',
    deepHex: '#3b0764',
    stoneTintHex: '#8d8a96',
    emissiveIntensity: 1.7,
  },
] as const;

export const MAGIC_TYPE_BY_ID: Record<MagicTypeId, MagicTypeDefinition> = {
  elemental: MAGIC_TYPES[0],
  conjuration: MAGIC_TYPES[1],
  protection: MAGIC_TYPES[2],
  transformation: MAGIC_TYPES[3],
  enchantment: MAGIC_TYPES[4],
  necromancy: MAGIC_TYPES[5],
};
