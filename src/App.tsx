import { useCallback, useEffect, useRef, useState } from 'react';
import { CraftingModal } from './components/CraftingModal';
import { HudOverlay } from './components/HudOverlay';
import { InventoryModal } from './components/InventoryModal';
import { PauseModal } from './components/PauseModal';
import { SkillTreeModal } from './components/SkillTreeModal';
import { TitleOverlay } from './components/TitleOverlay';
import { TouchControls } from './components/TouchControls';
import {
  CraftingRecipe,
  INVENTORY_SLOT_COUNT,
  InventorySnapshot,
  MAX_HUNGER,
} from './game/crafting/inventory';
import { TerrainEngine } from './game/engine';
import { OffHandSpell, SkillNodeId, SkillTreeSnapshot } from './game/skills/skillTree';
import { GameHudState, GameMode } from './game/types';

const INITIAL_HUD: GameHudState = {
  life: 100,
  maxLife: 100,
  mana: 100,
  maxMana: 100,
  isCasting: false,
  manaExhausted: false,
  sprinting: false,
  inWater: false,
  pointerLocked: false,
  logToastSeq: 0,
  logToastText: null,
  interactPrompt: null,
  interactKey: null,
  xp: 0,
  shieldUnlocked: false,
  isBlocking: false,
  mainHandSpell: 'shock',
  offHandSpell: 'shock',
  timeOfDay: 14.5 / 24,
  clockText: '14:30',
  timePhase: 'day',
  isNight: false,
  hunger: MAX_HUNGER,
  maxHunger: MAX_HUNGER,
  heldLog: false,
  heldToolName: null,
  heldToolDurPct: null,
  bagUsedSlots: 0,
  bagTotalSlots: INVENTORY_SLOT_COUNT,
};

const INITIAL_INVENTORY: InventorySnapshot = {
  slots: new Array(INVENTORY_SLOT_COUNT).fill(null),
  holdingLog: false,
  equippedSlot: null,
  mainHand: { kind: 'none' },
  hunger: MAX_HUNGER,
  maxHunger: MAX_HUNGER,
  counts: { stick: 0, stone_shard: 0, freeSlots: INVENTORY_SLOT_COUNT },
};

const INITIAL_SKILLS: SkillTreeSnapshot = {
  xp: 0,
  totalXpEarned: 0,
  unlocked: ['shock_base'],
  yellowRuinCleared: false,
  crystalTouched: false,
  mainHand: 'shock',
  offHand: 'shock',
};

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<TerrainEngine | null>(null);

  const [mode, setMode] = useState<GameMode>('title');
  const [hud, setHud] = useState<GameHudState>(INITIAL_HUD);
  const [skills, setSkills] = useState<SkillTreeSnapshot>(INITIAL_SKILLS);
  const [inventory, setInventory] = useState<InventorySnapshot>(INITIAL_INVENTORY);
  const [shieldJustUnlocked, setShieldJustUnlocked] = useState(false);
  const [muted, setMuted] = useState(false);
  const [contextLost, setContextLost] = useState(false);

  // Mount Three.js engine once inside an isolated container so React updates never disturb WebGL
  useEffect(() => {
    const mount = canvasMountRef.current;
    if (!mount) return;

    const engine = new TerrainEngine(mount, {
      onHudUpdate: (state) => setHud(state),
      onModeChange: (nextMode) => setMode(nextMode),
      onContextLost: (lost) => setContextLost(lost),
      onSkillUpdate: (snap, justUnlocked) => {
        setSkills(snap);
        if (justUnlocked) {
          setShieldJustUnlocked(true);
        }
      },
      onInventoryUpdate: (snap) => setInventory(snap),
    });
    engineRef.current = engine;

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (mode === 'title' && (e.code === 'Enter' || e.code === 'Space')) {
        e.preventDefault();
        engineRef.current?.startExploration();
        return;
      }

      if (e.code === 'Escape' && mode === 'playing') {
        engineRef.current?.setMode('paused');
        return;
      }

      if (e.code === 'Escape' && (mode === 'skilltree' || mode === 'inventory' || mode === 'crafting')) {
        setShieldJustUnlocked(false);
        engineRef.current?.resumeExploration();
        return;
      }

      if ((e.code === 'KeyI' || e.code === 'Tab') && !e.repeat) {
        if (mode === 'playing') {
          e.preventDefault();
          engineRef.current?.setMode('inventory');
          return;
        }
        if (mode === 'inventory') {
          e.preventDefault();
          engineRef.current?.resumeExploration();
          return;
        }
      }

      if (e.code === 'KeyG' && !e.repeat && mode === 'playing') {
        engineRef.current?.dropHeldItem();
        return;
      }

      if (e.code === 'KeyE' && !e.repeat && mode === 'playing') {
        engineRef.current?.interact();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mode]);

  const handleStart = useCallback(() => {
    engineRef.current?.startExploration();
  }, []);

  const handleResume = useCallback(() => {
    engineRef.current?.resumeExploration();
  }, []);

  const handlePause = useCallback(() => {
    engineRef.current?.setMode('paused');
  }, []);

  const handleResetSpawn = useCallback(() => {
    engineRef.current?.resetToSpawn();
    engineRef.current?.resumeExploration();
  }, []);

  const handleToggleMute = useCallback(() => {
    if (!engineRef.current) return;
    setMuted(engineRef.current.toggleMute());
  }, []);

  const handleInteract = useCallback(() => {
    engineRef.current?.interact();
  }, []);

  const handleTouchMove = useCallback((x: number, z: number) => {
    engineRef.current?.setTouchMove(x, z);
  }, []);

  const handleTouchSprint = useCallback((active: boolean) => {
    engineRef.current?.setTouchSprint(active);
  }, []);

  const handleTouchJump = useCallback((active: boolean) => {
    engineRef.current?.setTouchJump(active);
  }, []);

  const handleTouchAction = useCallback((active: boolean) => {
    engineRef.current?.setTouchAction(active);
  }, []);

  const handleTouchBlock = useCallback((active: boolean) => {
    engineRef.current?.setTouchBlock(active);
  }, []);

  const handleUnlockSkill = useCallback((id: SkillNodeId): boolean => {
    return engineRef.current?.unlockSkill(id) ?? false;
  }, []);

  const handleSetOffHand = useCallback((spell: OffHandSpell) => {
    engineRef.current?.setOffHandSpell(spell);
  }, []);

  const handleCloseSkillTree = useCallback(() => {
    setShieldJustUnlocked(false);
    engineRef.current?.resumeExploration();
  }, []);

  const handleOpenInventory = useCallback(() => {
    engineRef.current?.setMode('inventory');
  }, []);

  const handleEatSlot = useCallback((idx: number) => {
    engineRef.current?.eatInventorySlot(idx);
  }, []);

  const handleEquipSlot = useCallback((idx: number) => {
    engineRef.current?.toggleEquipInventorySlot(idx);
  }, []);

  const handleDropSlotOne = useCallback((idx: number) => {
    engineRef.current?.dropInventorySlotOne(idx);
  }, []);

  const handleDropLog = useCallback(() => {
    engineRef.current?.dropHeldItem();
  }, []);

  const handleCraft = useCallback((recipeId: CraftingRecipe['id']) => {
    engineRef.current?.craftRecipe(recipeId);
  }, []);

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#cde3f2]">
      {/* Isolated full-viewport WebGL canvas mount */}
      <div ref={canvasMountRef} className="absolute inset-0 h-full w-full" />

      {contextLost && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#142028]/92 p-6 text-center text-white">
          <div className="max-w-sm">
            <h2 className="text-xl font-semibold" style={{ fontFamily: 'var(--font-display)' }}>
              Graphics paused
            </h2>
            <p className="mt-2 text-sm text-[#c5d4dc]">
              Your browser released the WebGL context. Click back into the window to continue.
            </p>
          </div>
        </div>
      )}

      {mode === 'title' && <TitleOverlay onStart={handleStart} />}

      {mode === 'playing' && (
        <>
          <HudOverlay
            hud={hud}
            muted={muted}
            onToggleMute={handleToggleMute}
            onPause={handlePause}
            onOpenInventory={handleOpenInventory}
            onInteract={handleInteract}
          />
          <TouchControls
            manaExhausted={hud.manaExhausted}
            isCasting={hud.isCasting}
            shieldUnlocked={hud.shieldUnlocked}
            offHandSpell={hud.offHandSpell}
            isBlocking={hud.isBlocking}
            onMoveChange={handleTouchMove}
            onSprintChange={handleTouchSprint}
            onJumpChange={handleTouchJump}
            onActionChange={handleTouchAction}
            onBlockChange={handleTouchBlock}
          />
        </>
      )}

      {mode === 'paused' && (
        <PauseModal onResume={handleResume} onResetSpawn={handleResetSpawn} />
      )}

      {mode === 'skilltree' && (
        <SkillTreeModal
          snapshot={skills}
          shieldJustUnlocked={shieldJustUnlocked}
          onUnlock={handleUnlockSkill}
          onSetOffHand={handleSetOffHand}
          onClose={handleCloseSkillTree}
        />
      )}

      {mode === 'inventory' && (
        <InventoryModal
          snapshot={inventory}
          onEatSlot={handleEatSlot}
          onEquipSlot={handleEquipSlot}
          onDropSlotOne={handleDropSlotOne}
          onDropLog={handleDropLog}
          onClose={handleResume}
        />
      )}

      {mode === 'crafting' && (
        <CraftingModal
          snapshot={inventory}
          onCraft={handleCraft}
          onClose={handleResume}
        />
      )}
    </div>
  );
}
