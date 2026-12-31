import { ArmorSlotKey, InventorySlot, MAX_HUNGER } from '../crafting/inventory';
import { ChamberSpawnPoint } from '../structures/secretChamber';

const WORLDS_STORAGE_KEY = 'aetherworld_saved_worlds_v1';
const SKILL_PREFIX = 'aetherworld_skills_v1_';

export interface SavedInventoryState {
  slots: Array<InventorySlot | null>;
  armor?: Partial<Record<ArmorSlotKey, InventorySlot | null>>;
  spellSlots?: Array<InventorySlot | null>;
  activeSpellSlot?: 0 | 1 | 2;
  holdingLog: boolean;
  equippedSlot: number | null;
  hunger: number;
}

export interface SavedWorld {
  id: string;
  name: string;
  seed: string;
  createdAt: number;
  lastPlayedAt: number;
  playTimeSec: number;
  clockText: string;
  biomeLabel: string;
  life: number;
  maxLife: number;
  mana: number;
  hunger: number;
  timeOfDay: number;
  playerX: number;
  playerY: number;
  playerZ: number;
  playerYaw: number;
  undergroundFactor: number;
  customSpawn: ChamberSpawnPoint | null;
  defeatedRuinIds?: number[];
  inventory?: SavedInventoryState;
  hasPlayerState: boolean;
}

const SEED_WORDS = [
  'embervale',
  'sunspire',
  'frostpine',
  'mistglen',
  'oakhollow',
  'dawnridge',
  'starfall',
  'windmere',
  'briarwood',
  'goldcrest',
  'mossvale',
  'amberdune',
];

export function generateRandomSeed(): string {
  const word = SEED_WORDS[Math.floor(Math.random() * SEED_WORDS.length)];
  const num = 100 + Math.floor(Math.random() * 899);
  return `${word}-${num}`;
}

function makeWorldId(): string {
  return `w_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function listSavedWorlds(): SavedWorld[] {
  try {
    const raw = window.localStorage.getItem(WORLDS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return (parsed as SavedWorld[])
      .filter((w) => w && typeof w.id === 'string' && typeof w.seed === 'string')
      .sort((a, b) => (b.lastPlayedAt || 0) - (a.lastPlayedAt || 0));
  } catch {
    return [];
  }
}

function persistWorlds(worlds: SavedWorld[]): void {
  try {
    window.localStorage.setItem(WORLDS_STORAGE_KEY, JSON.stringify(worlds));
  } catch {
    // Ignore storage quota errors silently in restricted iframes
  }
}

export function createSavedWorld(name: string, seedInput?: string): SavedWorld {
  const trimmedName = name.trim() || 'New Realm';
  const trimmedSeed = seedInput?.trim() || generateRandomSeed();
  const now = Date.now();
  const world: SavedWorld = {
    id: makeWorldId(),
    name: trimmedName.slice(0, 32),
    seed: trimmedSeed.slice(0, 36),
    createdAt: now,
    lastPlayedAt: now,
    playTimeSec: 0,
    clockText: '14:30',
    biomeLabel: 'Forest',
    life: 100,
    maxLife: 100,
    mana: 100,
    hunger: MAX_HUNGER,
    timeOfDay: 14.5 / 24,
    playerX: 0,
    playerY: 0,
    playerZ: 0,
    playerYaw: 0,
    undergroundFactor: 0,
    customSpawn: null,
    hasPlayerState: false,
  };
  const existing = listSavedWorlds();
  existing.unshift(world);
  persistWorlds(existing);
  return world;
}

export function upsertSavedWorld(world: SavedWorld): SavedWorld[] {
  const list = listSavedWorlds();
  const idx = list.findIndex((w) => w.id === world.id);
  if (idx >= 0) {
    list[idx] = world;
  } else {
    list.unshift(world);
  }
  list.sort((a, b) => (b.lastPlayedAt || 0) - (a.lastPlayedAt || 0));
  persistWorlds(list);
  return list;
}

export function deleteSavedWorld(worldId: string): SavedWorld[] {
  const list = listSavedWorlds();
  const target = list.find((w) => w.id === worldId);
  const next = list.filter((w) => w.id !== worldId);
  persistWorlds(next);
  if (target) {
    try {
      window.localStorage.removeItem(`${SKILL_PREFIX}${target.seed}`);
    } catch {
      // Ignore storage errors
    }
  }
  return next;
}

export function formatRelativeTime(timestamp: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSec < 45) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 30) return `${diffDays}d ago`;
  return new Date(timestamp).toLocaleDateString();
}
