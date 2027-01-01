import * as THREE from 'three';
import { TerrainAudio } from './audio';
import { sampleBiomes } from './biomes';
import { ChunkManager } from './chunkManager';
import { LightningAttack } from './lightningAttack';
import { hashSeed } from './noise';
import { EYE_HEIGHT, PlayerController } from './player';
import { createRenderRig, RenderRig } from './rendering';
import { ShieldSpellVisual } from './shieldSpell';
import {
  OffHandSpell,
  PARALYSE_DURATION,
  PERFECT_PARRY_WINDOW,
  SkillNodeId,
  SkillProgressionStore,
  SkillTreeSnapshot,
  XP_REWARDS,
} from './skills/skillTree';
import { sampleSlope, sampleTerrainFull } from './terrainMath';
import { getMagicRuinsNearBounds, getSpawnMagicRuin } from './structures/magicRuins';
import { MagicRuinRenderer } from './structures/ruinRenderer';
import { ChamberInteractTarget, ChamberSpawnPoint, SecretChamberSystem } from './structures/secretChamber';
import { AnimalSystem } from './animals/animalSystem';
import { SeedDisperserSystem } from './animals/dispersers';
import { LootDropSystem, rollAnimalDrops, rollDisperserDrops } from './animals/lootDrops';
import { GoblinRaiderSystem } from './factions/goblinRaiders';
import { ElementalSystem } from './factions/elementals';
import {
  ARMOR_SLOT_KEYS,
  ArmorSlotKey,
  CraftingRecipe,
  INVENTORY_SLOT_COUNT,
  InventorySlot,
  InventorySnapshot,
  InventoryStore,
  ITEM_DEFS,
  ItemId,
  MAX_HUNGER,
  SPECIES_TO_FRUIT_ITEM,
  SPELL_SLOT_COUNT,
} from './crafting/inventory';
import { STAFF_SPELL_SPECS, StaffSpellSystem } from './spells/staffSpells';
import { SavedWorld, upsertSavedWorld } from './worlds/worldStorage';
import { OrbPlayerOutcome, SoulGuardianSystem } from './enemies/soulGuardian';
import {
  CHUNK_SIZE,
  DEFAULT_LOAD_RADIUS,
  DEFAULT_SEED,
  GameHudState,
  GameMode,
  SolidCollider,
} from './types';
import { createHorizonOceanMesh, createWaterMaterials, WaterMaterialSet } from './water';
import { RockRenderer } from './rocks';
import { VegetationRenderer } from './vegetation/renderer';
import { EcosystemSystem } from './vegetation/fruits';
import { WizardHands } from './wizardHands';
import { Damageable, DamageEvent } from './interaction/damageable';
import {
  LightningHitResult,
  RegisteredWorldTarget,
  WorldInteractionSystem,
} from './interaction/interactionSystem';
import { WeatherSystem } from './weather';

const FLOATING_ORIGIN_THRESHOLD = 256;

const MAX_LIFE = 100;
const MAX_MANA = 100;
const MANA_DRAIN_PER_SEC = 36; // 1.5x previous drain (24/s)
const MANA_REGEN_PER_SEC = 18;
const MANA_REGEN_DELAY = 0.45;
const MANA_RECOVER_THRESHOLD = 12;
const CAST_PULSE_INTERVAL = 0.24; // spaced ~0.2 s pulses while held so bolts stay crisp
const DAY_CYCLE_DURATION_SEC = 720; // 12-minute full 24h cycle (~7m day, ~5m night)

export interface EngineCallbacks {
  onHudUpdate: (state: GameHudState) => void;
  onModeChange: (mode: GameMode) => void;
  onContextLost: (lost: boolean) => void;
  onSkillUpdate?: (snapshot: SkillTreeSnapshot, shieldJustUnlocked?: boolean) => void;
  onInventoryUpdate?: (snapshot: InventorySnapshot) => void;
}

export class TerrainEngine {
  private readonly container: HTMLElement;
  private readonly callbacks: EngineCallbacks;

  private readonly rig: RenderRig;
  private readonly waterMaterials: WaterMaterialSet;
  private readonly horizonOcean: THREE.Mesh;
  private readonly chunkManager: ChunkManager;
  private readonly vegetation: VegetationRenderer;
  private readonly ecosystem: EcosystemSystem;
  private readonly rocks: RockRenderer;
  private readonly ruins: MagicRuinRenderer;
  private readonly chambers: SecretChamberSystem;
  private readonly guardians: SoulGuardianSystem;
  private readonly animals: AnimalSystem;
  private readonly goblins: GoblinRaiderSystem;
  private readonly elementals: ElementalSystem;
  private readonly dispersers: SeedDisperserSystem;
  private readonly lootDrops: LootDropSystem;
  private readonly interaction: WorldInteractionSystem;
  private readonly player: PlayerController;
  private readonly wizardHands: WizardHands;
  private readonly lightning: LightningAttack;
  private readonly staffSpells: StaffSpellSystem;
  private readonly shieldVisual: ShieldSpellVisual;
  private readonly skills: SkillProgressionStore;
  private readonly inventory = new InventoryStore();
  private readonly weather: WeatherSystem;
  private readonly audio: TerrainAudio;

  private seed = DEFAULT_SEED;
  private seedHash = hashSeed(DEFAULT_SEED);
  private loadRadius = DEFAULT_LOAD_RADIUS;
  private mode: GameMode = 'title';
  private menuBackdropActive = true;
  private activeWorld: SavedWorld | null = null;
  private worldPlayTime = 0;
  private autoSaveTimer = 0;
  private readonly onBeforeUnloadHandler: () => void;

  // Survival & magic resources
  private life = MAX_LIFE;
  private mana = MAX_MANA;
  private manaRegenCooldown = 0;
  private manaExhausted = false;
  private isCasting = false;
  private isBlocking = false;
  private blockHeldTime = 0;
  private shieldBreakLock = 0;
  private shieldCastRejected = false;
  private pulseCooldown = 0;
  private staffCastCooldown = 0;
  private toolSwingCooldown = 0;
  private starveToastCooldown = 0;
  private logHandsToastCooldown = 0;
  private logToastSeq = 0;
  private logToastText: string | null = null;
  private logToastTimer = 0;

  private spawnX = 0;
  private spawnZ = 0;
  private spawnYaw = 0;
  private spawnPlatformY = 0;
  private spawnRuinId = -1;
  private customSpawn: ChamberSpawnPoint | null = null;
  private activeInteract: ChamberInteractTarget | null = null;
  private nearbyFruit: { id: number; speciesId: import('./vegetation/species').SpeciesId; name: string; x: number; y: number; z: number } | null = null;
  private undergroundFactor = 0;
  private ruinCenterX = 0;
  private ruinCenterZ = 0;
  private titleOrbitAngle = 0.65;
  private playerHitShake = 0;
  private chamberRumbleShake = 0;
  private timeOfDay = 14.5 / 24; // starts crisp sunny afternoon (14:30)
  private timePhase: 'dawn' | 'day' | 'dusk' | 'night' = 'day';
  private isNight = false;

  private rafId = 0;
  private disposed = false;
  private lastTime = 0;
  private elapsed = 0;
  private hudTimer = 0;
  private audioTimer = 0;

  // Pre-allocated scratch vectors for zero-GC spell math
  private readonly _leftPalm = new THREE.Vector3();
  private readonly _rightPalm = new THREE.Vector3();
  private readonly _camForward = new THREE.Vector3();
  private readonly _camUp = new THREE.Vector3();
  private readonly _targetPt = new THREE.Vector3();
  private readonly _chainFrom = new THREE.Vector3();
  private readonly _chainTo = new THREE.Vector3();
  private _biomeWForest = 1;
  private _biomeWDesert = 0;
  private _biomeWMountain = 0;
  private _biomeWSnow = 0;
  private readonly _colliderPool: SolidCollider[] = [];
  private readonly _rayHit: LightningHitResult = {
    hit: false,
    dist: 24,
    hitX: 0,
    hitY: 0,
    hitZ: 0,
    nx: 0,
    ny: 1,
    nz: 0,
    targetKind: 'none',
    plantId: -1,
    fallenTrunkId: -1,
    rockId: -1,
    entityId: -1,
  };

  private readonly resizeObserver: ResizeObserver;
  private readonly onContextLostHandler: (e: Event) => void;
  private readonly onContextRestoredHandler: () => void;

  constructor(container: HTMLElement, callbacks: EngineCallbacks) {
    this.container = container;
    this.callbacks = callbacks;

    this.rig = createRenderRig(container);
    const fogRange = this.rig.updateFogForRadius(this.loadRadius);

    this.waterMaterials = createWaterMaterials(
      this.rig.fogColor,
      fogRange.near,
      fogRange.far,
      this.rig.sunDir,
    );

    this.horizonOcean = createHorizonOceanMesh(this.waterMaterials.horizonMaterial);
    this.rig.scene.add(this.horizonOcean);

    this.chunkManager = new ChunkManager(
      this.rig.scene,
      this.rig.terrainMaterial,
      this.waterMaterials,
      this.seedHash,
      this.loadRadius,
      this.rig.isMobile,
    );

    this.vegetation = new VegetationRenderer(
      this.rig.scene,
      this.seedHash,
      this.loadRadius,
      this.rig.isMobile,
      this.rig.renderer.capabilities.getMaxAnisotropy(),
    );

    this.ecosystem = new EcosystemSystem(
      this.rig.scene,
      this.vegetation,
      this.seedHash,
      this.rig.isMobile,
    );

    this.weather = new WeatherSystem(this.rig.scene, this.seedHash);

    this.lootDrops = new LootDropSystem(this.rig.scene, this.seedHash, {
      canCollect: (itemId, count) => this.inventory.canAddItem(itemId, count),
      onCollect: (itemId, count) => {
        const added = this.inventory.addItem(itemId, count);
        if (added > 0) {
          this.notifyInventory();
          this.audio.playLogPickup();
          const def = ITEM_DEFS[itemId];
          const label =
            added > 1 && itemId !== 'raw_meat' && itemId !== 'small_meat'
              ? def.name.endsWith('y')
                ? `${def.name.slice(0, -1)}ies`
                : `${def.name}s`
              : def.name;
          this.showToast(`+${added} ${label}`, 1.8);
          this.emitHud();
        }
      },
      onBagFull: () => {
        this.showToast('Inventory full', 1.6);
      },
    });

    this.dispersers = new SeedDisperserSystem(
      this.rig.scene,
      this.ecosystem,
      this.seedHash,
      this.rig.isMobile,
      {
        onRegisterTarget: (target) => this.interaction.registerDamageable(target),
        onUnregisterTarget: (id) => this.interaction.unregisterDamageable(id),
        onDisperserHit: (strength) => this.audio.playAnimalHit(strength),
        onDisperserDefeated: (kind, x, y, z, carriedSpecies) => {
          const drops = rollDisperserDrops(kind, carriedSpecies);
          this.lootDrops.spawnDrops(
            x,
            y,
            z,
            drops,
            this.chunkManager.originX,
            this.chunkManager.originZ,
          );
          this.audio.playAnimalHit(0.9);
        },
      },
    );

    this.rocks = new RockRenderer(
      this.rig.scene,
      this.seedHash,
      this.loadRadius,
      this.rig.isMobile,
    );

    this.ruins = new MagicRuinRenderer(
      this.rig.scene,
      this.seedHash,
      this.rig.renderer.capabilities.getMaxAnisotropy(),
    );

    this.chambers = new SecretChamberSystem(
      this.rig.scene,
      this.rig.renderer.capabilities.getMaxAnisotropy(),
    );

    this.audio = new TerrainAudio();
    this.skills = new SkillProgressionStore(this.seed);
    this.interaction = new WorldInteractionSystem(
      this.rig.scene,
      this.vegetation,
      this.seedHash,
      {
        canCollectLog: () => !this.inventory.isHoldingLog(),
        onLogHandsFull: () => {
          this.showToast('Hands full · press G to drop log', 1.8);
        },
        onLogCollect: () => {
          this.inventory.pickUpLog();
          this.syncMainHandVisual();
          this.notifyInventory();
          this.showToast('+1 Wood Log (Main Hand)', 1.8);
          this.audio.playLogPickup();
          this.emitHud();
        },
        canCollectShard: () => this.inventory.canAddItem('stone_shard', 1),
        onShardBagFull: () => {
          this.showToast('Inventory full', 1.6);
        },
        onShardCollect: () => {
          this.inventory.addItem('stone_shard', 1);
          this.notifyInventory();
          this.showToast('+1 Stone Shard', 1.5);
          this.audio.playLogPickup();
          this.emitHud();
        },
        onWoodHit: (strength) => this.audio.playWoodHit(strength),
        onTreeCrash: (strength) => this.audio.playTreeCrash(strength),
        onStoneHit: (strength) => this.audio.playStoneHit(strength),
        onStoneBreak: (strength) => this.audio.playStoneBreak(strength),
        onEntityLightningHit: (entityId) => {
          const stats = this.skills.getCombatStats();
          const gRes = this.guardians.registerLightningShock(entityId, stats.shockParalyseEnabled, PARALYSE_DURATION);
          if (gRes.wasShocked || gRes.triggeredParalyse) return true;
          const aRes = this.animals.registerLightningShock(entityId, stats.shockParalyseEnabled, PARALYSE_DURATION);
          return aRes.wasShocked || aRes.triggeredParalyse;
        },
        onChainArc: (fx, fy, fz, tx, ty, tz) => {
          this._chainFrom.set(fx - this.chunkManager.originX, fy, fz - this.chunkManager.originZ);
          this._chainTo.set(tx - this.chunkManager.originX, ty, tz - this.chunkManager.originZ);
          this.lightning.triggerChainArc(this._chainFrom, this._chainTo);
          this.audio.playChainLightning();
        },
      },
    );
    this.interaction.setRockRenderer(this.rocks);

    const selfEngine = this;
    const playerDamageable: Damageable = {
      id: 0,
      kind: 'player',
      maxHealth: MAX_LIFE,
      get health() {
        return selfEngine.life;
      },
      set health(v: number) {
        selfEngine.life = Math.max(0, Math.min(MAX_LIFE, v));
      },
      get destroyed() {
        return selfEngine.life <= 0;
      },
      takeDamage(event: DamageEvent): number {
        const before = selfEngine.life;
        selfEngine.takeDamage(event.amount);
        return before - selfEngine.life;
      },
    };
    this.interaction.setPlayerDamageable(playerDamageable);

    this.guardians = new SoulGuardianSystem(this.rig.scene, this.seedHash, {
      onDamagePlayer: (amount, _dirX, _dirZ, unblockable): OrbPlayerOutcome =>
        this.handleIncomingPlayerDamage(amount, unblockable),
      onRegisterTarget: (target) => this.interaction.registerDamageable(target),
      onUnregisterTarget: (id) => this.interaction.unregisterDamageable(id),
      onOrbLaunch: () => this.audio.playSoulOrbLaunch(),
      onGuardianHit: (strength) => this.audio.playSoulHit(strength),
      onGuardianDeath: () => this.audio.playSoulDeath(),
      onPlayerImpact: () => this.audio.playPlayerHit(),
      onRuinDefeated: (ruin) => {
        this.ruins.unlockRuin(ruin.id);
        this.chambers.unlockChamber(ruin, this.chunkManager.originX, this.chunkManager.originZ);
        if (ruin.magicType === 'protection') {
          this.skills.markYellowRuinCleared();
        }
        this.awardXp(XP_REWARDS.guardianKill, `+${XP_REWARDS.guardianKill} XP`);
        this.lootDrops.spawnDrops(
          ruin.x,
          ruin.platformY + 0.6,
          ruin.z + 2.2,
          [
            { itemId: 'ruin_staff', count: 1 },
            { itemId: 'magic_crystal', count: 1 },
            { itemId: 'rune_shock', count: 1 },
          ],
          this.chunkManager.originX,
          this.chunkManager.originZ,
        );
        this.audio.playChamberOpen();
        this.chamberRumbleShake = 0.85;
        this.saveActiveWorld();
      },
      onEnemyParalysed: () => {
        this.showToast('Paralysed!', 1.1);
      },
    });

    this.animals = new AnimalSystem(this.rig.scene, this.seedHash, {
      onDamagePlayer: (amount, _dirX, _dirZ, unblockable, slowDuration, slowMult): OrbPlayerOutcome =>
        this.handleIncomingPlayerDamage(amount, unblockable, slowDuration, slowMult),
      onRegisterTarget: (target) => this.interaction.registerDamageable(target),
      onUnregisterTarget: (id) => this.interaction.unregisterDamageable(id),
      onAnimalHit: (strength) => this.audio.playAnimalHit(strength),
      onAnimalBite: () => this.audio.playAnimalBite(),
      onWolfHowl: () => this.audio.playWolfHowl(),
      onBearRoar: () => this.audio.playBearRoar(),
      onStagRoots: () => this.audio.playStagRoots(),
      onIceShardLaunch: () => this.audio.playIceShard(),
      onAnimalDefeated: (species, xpReward, x, y, z, isMale) => {
        if (xpReward > 0) {
          this.awardXp(xpReward, `+${xpReward} XP`);
        }
        const drops = rollAnimalDrops(species, isMale);
        if (drops.length > 0) {
          this.lootDrops.spawnDrops(
            x,
            y,
            z,
            drops,
            this.chunkManager.originX,
            this.chunkManager.originZ,
          );
        }
      },
      onEnemyParalysed: () => {
        this.showToast('Paralysed!', 1.1);
      },
      onFindFoodFruit: (x, z, radius) => this.ecosystem.findNearestFallenFruit(x, z, radius),
      onEatFruit: (fruitId) => this.ecosystem.takeFruit(fruitId),
      onFindBush: (x, z, radius) => this.interaction.findNearestEdibleBush(x, z, radius),
      onBrowseBush: (plantId) => this.interaction.browseBush(plantId),
    });

    this.goblins = new GoblinRaiderSystem(this.rig.scene, this.seedHash, this.rig.isMobile, {
      onRegisterTarget: (target) => this.interaction.registerDamageable(target),
      onUnregisterTarget: (id) => this.interaction.unregisterDamageable(id),
      onDamagePlayer: (amount, _dirX, _dirZ, unblockable): OrbPlayerOutcome =>
        this.handleIncomingPlayerDamage(amount, unblockable),
      onGoblinHit: (strength) => this.audio.playAnimalHit(strength),
      onGoblinDefeated: (_isLeader, x, y, z, drops, xpReward) => {
        if (xpReward > 0) {
          this.awardXp(xpReward, `+${xpReward} XP`);
        }
        if (drops.length > 0) {
          this.lootDrops.spawnDrops(
            x,
            y,
            z,
            drops,
            this.chunkManager.originX,
            this.chunkManager.originZ,
          );
        }
        this.audio.playAnimalHit(0.85);
      },
      onFindElementalTarget: (x, z, radius) => this.elementals.findNearestElemental(x, z, radius),
      onDamageElemental: (elementalId, amount, hitX, hitY, hitZ, dirX, dirZ) =>
        this.elementals.damageElementalById(elementalId, amount, hitX, hitY, hitZ, dirX, dirZ),
      onTryHuntPrey: (x, z, radius) => this.animals.tryHuntPreyNear(x, z, radius),
    });

    this.elementals = new ElementalSystem(this.rig.scene, this.seedHash, this.rig.isMobile, {
      onRegisterTarget: (target) => this.interaction.registerDamageable(target),
      onUnregisterTarget: (id) => this.interaction.unregisterDamageable(id),
      onDamagePlayer: (amount, _dirX, _dirZ, unblockable, slowDuration, slowMult): OrbPlayerOutcome =>
        this.handleIncomingPlayerDamage(amount, unblockable, slowDuration, slowMult),
      onKnockbackPlayer: (dirX, dirZ, strength, lift) => {
        this.player.applyKnockback(dirX, dirZ, strength, lift);
        this.playerHitShake = Math.min(1, this.playerHitShake + 0.65);
      },
      onIgniteBush: (gx, gz, radius) => {
        this.interaction.igniteBushesNear(gx, gz, radius);
      },
      onElementalHit: (strength) => this.audio.playStoneHit(strength),
      onElementalSlam: () => {
        this.audio.playTreeCrash(0.85);
        this.chamberRumbleShake = Math.max(this.chamberRumbleShake, 0.7);
      },
      onElementalDefeated: (_kind, x, y, z, drops, xpReward) => {
        if (xpReward > 0) {
          this.awardXp(xpReward, `+${xpReward} XP`);
        }
        if (drops.length > 0) {
          this.lootDrops.spawnDrops(
            x,
            y,
            z,
            drops,
            this.chunkManager.originX,
            this.chunkManager.originZ,
          );
        }
        this.audio.playStoneBreak(0.9);
      },
      onFindGoblinTarget: (x, z, radius) => this.goblins.findNearestGoblin(x, z, radius),
      onDamageGoblin: (goblinId, amount, hitX, hitY, hitZ, dirX, dirZ) =>
        this.goblins.damageGoblinById(goblinId, amount, hitX, hitY, hitZ, dirX, dirZ),
      onDamageGoblinsInRadius: (gx, gz, radius, amount) =>
        this.goblins.applyDamageNear(gx, gz, radius, amount),
    });

    // Mount first-person wizard hands directly onto the camera
    this.wizardHands = new WizardHands();
    this.wizardHands.root.visible = false;
    this.rig.camera.add(this.wizardHands.root);

    // Mount translucent golden Shield Spell visual onto the camera
    this.shieldVisual = new ShieldSpellVisual(this.rig.camera);

    // Mount thin 0.2 s dual-hand lightning spell in world scene
    this.lightning = new LightningAttack(this.rig.scene);
    this.staffSpells = new StaffSpellSystem(this.rig.scene, this.seedHash, {
      onHitEntities: (kind, gx, gy, gz, radius, damage, dirX, dirZ, stopOnFirst) =>
        this.interaction.damageEntitiesInRadius(
          gx,
          gy,
          gz,
          radius,
          damage,
          dirX,
          dirZ,
          kind === 'fireball' ? 'fire' : 'energy_orb',
          stopOnFirst,
        ),
      onFireballImpact: (gx, gz, radius) => {
        this.interaction.igniteBushesNear(gx, gz, radius);
      },
      onImpactSound: (kind) => {
        if (kind === 'quake') {
          this.audio.playTreeCrash(0.65);
          this.chamberRumbleShake = Math.max(this.chamberRumbleShake, 0.45);
        } else if (kind === 'fireball') {
          this.audio.playStoneBreak(0.5);
        } else {
          this.audio.playIceShard();
        }
      },
    });
    this.syncCombatStats();

    this.player = new PlayerController();
    this.player.setCallbacks(
      (locked) => {
        if (!locked && this.mode === 'playing') {
          this.setMode('paused');
        }
        this.emitHud();
      },
      (inWater, strength) => {
        this.audio.playFootstep(inWater, strength);
      },
    );
    this.player.attach(this.rig.renderer.domElement);

    this.onContextLostHandler = (e: Event) => {
      e.preventDefault();
      this.callbacks.onContextLost(true);
    };
    this.onContextRestoredHandler = () => {
      this.callbacks.onContextLost(false);
    };
    this.onBeforeUnloadHandler = () => {
      this.saveActiveWorld();
    };
    window.addEventListener('beforeunload', this.onBeforeUnloadHandler);
    this.rig.renderer.domElement.addEventListener('webglcontextlost', this.onContextLostHandler);
    this.rig.renderer.domElement.addEventListener('webglcontextrestored', this.onContextRestoredHandler);

    this.resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      this.rig.resize(entry.contentRect.width, entry.contentRect.height);
    });
    this.resizeObserver.observe(container);

    this.applySeedInternal(this.seed);

    if (!this.rig.isSoftwareGl) {
      this.rig.renderer.compile(this.rig.scene, this.rig.camera);
    }

    this.lastTime = performance.now();
    this.callbacks.onSkillUpdate?.(this.skills.getSnapshot(), false);
    this.notifyInventory();
    this.emitHud();
    this.tick();
  }

  private syncMainHandVisual(): void {
    const hand = this.inventory.getMainHand();
    if (hand.kind === 'log') {
      this.wizardHands.setMainHandItem('log');
    } else if (hand.kind === 'tool') {
      this.wizardHands.setMainHandItem(hand.id);
      if (hand.id === 'magic_staff' || hand.id === 'ruin_staff') {
        const active = this.inventory.getActiveSpell();
        const spec =
          active === 'spell_shock' || active === 'spell_frost' || active === 'spell_fireball' || active === 'spell_quake'
            ? STAFF_SPELL_SPECS[active]
            : STAFF_SPELL_SPECS.spell_shock;
        this.wizardHands.setStaffColor(spec.color);
      }
    } else {
      this.wizardHands.setMainHandItem('none');
    }
    this.syncCombatStats();
  }

  private notifyInventory(): void {
    this.syncMainHandVisual();
    this.callbacks.onInventoryUpdate?.(this.inventory.getSnapshot());
  }

  public getInventorySnapshot(): InventorySnapshot {
    return this.inventory.getSnapshot();
  }

  public eatInventorySlot(slotIndex: number): void {
    const res = this.inventory.eatFromSlot(slotIndex);
    if (!res) return;
    if (!res.ate) {
      this.showToast('Already full', 1.4);
      return;
    }
    this.audio.playLogPickup();
    this.notifyInventory();
    this.showToast(`Ate ${res.itemName} · +${Math.round(res.restored)}% hunger`, 1.8);
    this.saveActiveWorld();
    this.emitHud();
  }

  public toggleEquipInventorySlot(slotIndex: number): void {
    const res = this.inventory.toggleEquipTool(slotIndex);
    if (!res) return;
    this.audio.playCrystalChime();
    this.notifyInventory();
    const def = ITEM_DEFS[res.id];
    this.showToast(res.equipped ? `Equipped ${def.name}` : `Stowed ${def.name}`, 1.6);
    this.emitHud();
  }

  public equipArmorSlot(slotIndex: number): void {
    const res = this.inventory.equipArmorFromSlot(slotIndex);
    if (!res) return;
    this.audio.playCrystalChime();
    this.notifyInventory();
    this.showToast(`Equipped ${res.name} (${this.inventory.getTotalArmorDefense()}% DEF)`, 1.8);
    this.saveActiveWorld();
    this.emitHud();
  }

  public unequipArmorSlot(part: ArmorSlotKey): void {
    const res = this.inventory.unequipArmor(part);
    if (!res.ok) {
      if (res.reason) this.showToast(res.reason, 1.6);
      return;
    }
    this.audio.playLogPickup();
    this.notifyInventory();
    this.showToast(`Removed ${res.name}`, 1.5);
    this.saveActiveWorld();
    this.emitHud();
  }

  public selectSpellSlot(slot: 0 | 1 | 2): void {
    this.inventory.setActiveSpellSlot(slot);
    this.notifyInventory();
    const active = this.inventory.getActiveSpell();
    this.audio.playCrystalChime();
    if (active) {
      this.showToast(`Spell ${slot + 1}: ${ITEM_DEFS[active].name}`, 1.4);
    } else {
      this.showToast(`Spell Slot ${slot + 1}: Storm (Default)`, 1.2);
    }
    this.saveActiveWorld();
    this.emitHud();
  }

  public equipSpellSlot(slotIndex: number): void {
    const res = this.inventory.equipSpellFromSlot(slotIndex);
    if (!res) return;
    this.audio.playCrystalChime();
    this.notifyInventory();
    this.showToast(`Equipped ${res.name} (Slot ${res.slot + 1})`, 1.7);
    this.saveActiveWorld();
    this.emitHud();
  }

  public unequipSpellSlot(slot: 0 | 1 | 2): void {
    const res = this.inventory.unequipSpellSlot(slot);
    if (!res.ok) {
      if (res.reason) this.showToast(res.reason, 1.6);
      return;
    }
    this.audio.playLogPickup();
    this.notifyInventory();
    this.showToast(`Removed ${res.name}`, 1.4);
    this.saveActiveWorld();
    this.emitHud();
  }

  public dropInventorySlotOne(slotIndex: number): void {
    const id = this.inventory.dropSlotOne(slotIndex);
    if (!id) return;
    this.notifyInventory();
    this.showToast(`Dropped 1 ${ITEM_DEFS[id].name}`, 1.4);
    this.emitHud();
  }

  /** Drop carried log onto the ground in front of the player (G key or Inventory button). */
  public dropHeldItem(): void {
    if (this.inventory.isHoldingLog()) {
      this.inventory.dropLog();
      const fwdX = Math.sin(this.player.yaw);
      const fwdZ = -Math.cos(this.player.yaw);
      this.interaction.spawnDroppedLog(
        this.player.globalX + fwdX * 1.9,
        this.player.globalZ + fwdZ * 1.9,
        this.player.yaw,
      );
      this.audio.playWoodHit(0.45);
      this.notifyInventory();
      this.showToast('Dropped Wood Log', 1.5);
      this.emitHud();
      return;
    }
    const hand = this.inventory.getMainHand();
    if (hand.kind === 'tool') {
      this.inventory.toggleEquipTool(hand.slotIndex);
      this.notifyInventory();
      this.showToast(`Stowed ${ITEM_DEFS[hand.id].name}`, 1.4);
      this.emitHud();
    }
  }

  public craftRecipe(recipeId: CraftingRecipe['id']): void {
    const res = this.inventory.craft(recipeId);
    if (!res.ok || !res.recipe) {
      this.audio.playManaFizzle();
      this.showToast(res.reason ?? 'Cannot craft', 1.8);
      return;
    }
    this.audio.playSkillUnlock();
    this.notifyInventory();
    const label =
      res.recipe.outputCount > 1
        ? `Crafted ${res.recipe.outputCount} ${res.recipe.name}`
        : `Crafted ${res.recipe.name}`;
    this.showToast(label, 2.2);
    this.saveActiveWorld();
    this.emitHud();
  }

  private syncCombatStats(): void {
    const stats = this.skills.getCombatStats();
    const hand = this.inventory.getMainHand();
    const staffScale =
      hand.kind === 'tool' && hand.id === 'magic_staff'
        ? 1.0
        : hand.kind === 'tool' && hand.id === 'ruin_staff'
          ? 0.5
          : 0.2;
    // Bare-hand Shock is 20%, Guardian Staff is 50%, Magic Staff is 100%
    const shockDmg = Math.max(1, Math.round(stats.shockDamage * staffScale));
    this.interaction.setShockConfig(shockDmg, stats.shockChainEnabled);
  }

  private awardXp(amount: number, toast?: string): void {
    this.skills.addXp(amount);
    this.callbacks.onSkillUpdate?.(this.skills.getSnapshot(), false);
    if (toast) {
      this.showToast(toast, 2.2);
    } else {
      this.emitHud();
    }
  }

  public getSkillSnapshot(): SkillTreeSnapshot {
    return this.skills.getSnapshot();
  }

  public unlockSkill(id: SkillNodeId): boolean {
    const ok = this.skills.unlockWithXp(id);
    if (!ok) return false;
    this.syncCombatStats();
    this.audio.playSkillUnlock();
    this.callbacks.onSkillUpdate?.(this.skills.getSnapshot(), false);
    this.emitHud();
    return true;
  }

  public setOffHandSpell(spell: OffHandSpell): boolean {
    const changed = this.skills.setOffHand(spell);
    if (!changed) return false;
    if (spell !== 'shield') {
      this.isBlocking = false;
      this.blockHeldTime = 0;
      this.shieldCastRejected = false;
    }
    this.syncCombatStats();
    this.audio.playCrystalChime();
    this.callbacks.onSkillUpdate?.(this.skills.getSnapshot(), false);
    this.emitHud();
    return true;
  }

  public toggleOffHandSpell(): OffHandSpell {
    const next = this.skills.toggleOffHand();
    if (next !== 'shield') {
      this.isBlocking = false;
      this.blockHeldTime = 0;
      this.shieldCastRejected = false;
    }
    this.syncCombatStats();
    this.audio.playCrystalChime();
    this.callbacks.onSkillUpdate?.(this.skills.getSnapshot(), false);
    this.emitHud();
    return next;
  }

  public getEquipSockets(): { left: THREE.Object3D; right: THREE.Object3D } {
    return {
      left: this.wizardHands.leftEquipSocket,
      right: this.wizardHands.rightEquipSocket,
    };
  }

  public takeDamage(amount: number): void {
    if (this.mode !== 'playing' || amount <= 0) return;
    this.life = Math.max(0, Math.min(MAX_LIFE, this.life - amount));
    if (this.life <= 0) {
      this.respawnOnDefeat();
      return;
    }
    this.emitHud();
  }

  private respawnOnDefeat(): void {
    this.life = Math.round(MAX_LIFE * 0.5);
    this.mana = MAX_MANA;
    this.inventory.hunger = Math.max(this.inventory.hunger, 30);
    this.notifyInventory();
    this.manaExhausted = false;
    this.manaRegenCooldown = 0;
    this.isCasting = false;
    this.isBlocking = false;
    this.blockHeldTime = 0;
    this.shieldBreakLock = 0;
    this.pulseCooldown = 0;
    this.playerHitShake = 0;
    if (this.customSpawn) {
      this.rebaseToWorld(this.customSpawn.x, this.customSpawn.z);
      this.player.teleport(
        this.customSpawn.x,
        this.customSpawn.z,
        this.seedHash,
        this.customSpawn.yaw,
        -0.04,
        this.customSpawn.y,
      );
      this.undergroundFactor = 1;
    } else {
      this.rebaseToWorld(this.spawnX, this.spawnZ);
      this.player.teleport(this.spawnX, this.spawnZ, this.seedHash, this.spawnYaw, -0.06);
      this.undergroundFactor = 0;
    }
    this.chunkManager.update(this.player.globalX, this.player.globalZ);
    this.audio.playCrystalChime();
    this.saveActiveWorld();
    this.showToast('Defeated · Returned to spawn (50% HP)', 2.8);
  }

  public heal(amount: number): void {
    this.life = Math.max(0, Math.min(MAX_LIFE, this.life + amount));
    this.emitHud();
  }

  private showToast(text: string, duration = 2.0): void {
    this.logToastSeq++;
    this.logToastText = text;
    this.logToastTimer = duration;
    this.emitHud();
  }

  private applyCombatDamageWithArmor(amount: number): void {
    const defPct = this.inventory.getTotalArmorDefense();
    const mitigated = defPct > 0 ? Math.max(1, amount * (1 - defPct / 100)) : amount;
    if (defPct > 0) {
      const broken = this.inventory.damageEquippedArmor(1);
      this.notifyInventory();
      if (broken.length > 0) {
        this.showToast(`${broken[0]} broke!`, 2.0);
      }
    }
    this.takeDamage(mitigated);
  }

  private handleIncomingPlayerDamage(
    amount: number,
    unblockable: boolean,
    slowDuration?: number,
    slowMult?: number,
  ): OrbPlayerOutcome {
    if (this.mode !== 'playing' || this.undergroundFactor >= 0.45) {
      return 'blocked';
    }
    const stats = this.skills.getCombatStats();
    if (this.isBlocking) {
      if (unblockable && !stats.canBlockUnblockable) {
        this.isBlocking = false;
        this.shieldBreakLock = 0.7;
        this.shieldVisual.triggerShatter();
        this.audio.playShieldBreak();
        this.applyCombatDamageWithArmor(amount);
        if (slowDuration && slowDuration > 0) {
          this.player.applySlow(slowDuration, slowMult ?? 0.55);
        }
        this.playerHitShake = Math.min(1, this.playerHitShake + 0.85);
        this.showToast('Guard broken!', 1.6);
        return 'broken';
      }
      if (this.blockHeldTime <= PERFECT_PARRY_WINDOW) {
        this.mana = Math.max(0, this.mana - stats.shieldParryManaCost);
        this.manaRegenCooldown = MANA_REGEN_DELAY;
        this.shieldVisual.triggerParryFlash();
        this.audio.playPerfectParry();
        if (stats.vitalParryHeal > 0) {
          this.heal(stats.vitalParryHeal);
          this.showToast(`Perfect Parry! +${stats.vitalParryHeal} HP`, 1.7);
        } else {
          this.showToast('Perfect Parry!', 1.4);
        }
        return 'parried';
      }
      this.mana = Math.max(0, this.mana - stats.shieldBlockManaCost);
      this.manaRegenCooldown = MANA_REGEN_DELAY;
      if (this.mana <= 0) {
        this.manaExhausted = true;
        this.isBlocking = false;
      }
      this.shieldVisual.triggerBlockFlash();
      this.audio.playShieldBlock();
      this.emitHud();
      return 'blocked';
    }
    this.applyCombatDamageWithArmor(amount);
    if (slowDuration && slowDuration > 0) {
      this.player.applySlow(slowDuration, slowMult ?? 0.55);
    }
    this.audio.playPlayerHit();
    this.playerHitShake = Math.min(1, this.playerHitShake + 0.72);
    return 'hit';
  }

  public interact(): void {
    if (this.mode !== 'playing') return;
    if (!this.activeInteract && this.nearbyFruit) {
      const f = this.nearbyFruit;
      const itemId = SPECIES_TO_FRUIT_ITEM[f.speciesId];
      if (!itemId) return;
      if (!this.inventory.canAddItem(itemId, 1)) {
        this.showToast('Inventory full', 1.6);
        return;
      }
      if (this.ecosystem.takeFruit(f.id)) {
        this.inventory.addItem(itemId, 1);
        this.audio.playLogPickup();
        this.notifyInventory();
        this.showToast(`+1 ${f.name}`, 1.6);
        this.nearbyFruit = null;
        this.emitHud();
      }
      return;
    }
    if (!this.activeInteract) return;
    const t = this.activeInteract;
    if (t.kind === 'enter') {
      const sp = this.chambers.getEnterSpawnPoint(t.ruinId);
      if (sp) {
        this.rebaseToWorld(sp.x, sp.z);
        this.player.teleport(sp.x, sp.z, this.seedHash, sp.yaw, -0.04, sp.y);
        this.undergroundFactor = 1;
        this.chunkManager.update(this.player.globalX, this.player.globalZ);
        this.audio.playCrystalChime();
        this.emitHud();
      }
    } else if (t.kind === 'exit') {
      const sp = this.chambers.getExitSpawnPoint(t.ruinId);
      if (sp) {
        this.rebaseToWorld(sp.x, sp.z);
        this.player.teleport(sp.x, sp.z, this.seedHash, sp.yaw, -0.04, sp.y);
        this.undergroundFactor = 0;
        this.chunkManager.update(this.player.globalX, this.player.globalZ);
        this.audio.playCrystalChime();
        this.emitHud();
      }
    } else if (t.kind === 'bed') {
      if (!this.isNight) {
        this.audio.playManaFizzle();
        this.showToast('You can only rest at night', 2.2);
        return;
      }
      this.heal(20);
      this.inventory.hunger = Math.max(0, this.inventory.hunger - 6);
      this.notifyInventory();
      const sp = this.chambers.getBedSpawnPoint(t.ruinId);
      if (sp) this.customSpawn = sp;
      // Advance smoothly to crisp morning (06:30) and nudge ecosystem growth
      this.timeOfDay = 6.5 / 24;
      this.vegetation.advanceDays(6);
      this.ecosystem.advanceTime(25);
      const ws = this.weather.getWeatherState();
      const tod = this.rig.updateTimeOfDay(
        this.timeOfDay,
        this.undergroundFactor,
        ws.intensity,
        ws.isSnowStorm,
      );
      this.isNight = tod.isNight;
      this.timePhase = tod.phase;
      this.audio.playBedRest();
      this.saveActiveWorld();
      this.showToast('Morning · +20 HP · Spawn set', 2.6);
    } else if (t.kind === 'chest') {
      if (this.chambers.openChest(t.ruinId)) {
        const parts: string[] = [];
        const addAndLog = (id: ItemId, qty: number, label: string) => {
          const added = this.inventory.addItem(id, qty);
          if (added > 0) parts.push(`+${added} ${label}`);
        };
        if (t.ruinId === this.spawnRuinId) {
          addAndLog('magic_crystal', 1, 'Magic Crystal');
          addAndLog('stone_shard', 2, 'stone shards');
          addAndLog('fruit_apple', 2, 'apples');
          addAndLog('rune_shock', 1, 'Shock Rune');
        } else {
          const pool: Array<{ spell: ItemId; rune: ItemId; label: string; rLabel: string }> = [
            { spell: 'spell_shock', rune: 'rune_shock', label: 'Storm Spell', rLabel: 'Shock Runes' },
            { spell: 'spell_frost', rune: 'rune_frost', label: 'Frost Lance', rLabel: 'Frost Runes' },
            { spell: 'spell_fireball', rune: 'rune_flame', label: 'Ember Orb', rLabel: 'Flame Runes' },
            { spell: 'spell_quake', rune: 'rune_earth', label: 'Earth Pulse', rLabel: 'Earth Runes' },
          ];
          const pick = pool[Math.abs(t.ruinId) % pool.length];
          addAndLog('magic_crystal', 1, 'Magic Crystal');
          addAndLog(pick.spell, 1, pick.label);
          addAndLog(pick.rune, 2, pick.rLabel);
        }
        this.notifyInventory();
        this.audio.playChestOpen();
        this.showToast(parts.length > 0 ? `Chest · ${parts.join(', ')}` : 'Chest opened', 2.8);
        this.emitHud();
      }
    } else if (t.kind === 'crafting') {
      this.audio.playCrystalChime();
      this.notifyInventory();
      this.setMode('crafting');
    } else if (t.kind === 'spellcraft') {
      this.audio.playCrystalChime();
      this.notifyInventory();
      this.setMode('spellcraft');
    } else if (t.kind === 'crystal') {
      const unlockedShield = this.skills.touchCrystal();
      this.syncCombatStats();
      if (unlockedShield) {
        this.audio.playSkillUnlock();
      } else {
        this.audio.playCrystalChime();
      }
      this.callbacks.onSkillUpdate?.(this.skills.getSnapshot(), unlockedShield);
      this.setMode('skilltree');
    }
  }

  /** Register a future animal/entity so falling trees and spells can damage it cleanly. */
  public registerDamageable(target: RegisteredWorldTarget): void {
    this.interaction.registerDamageable(target);
  }

  public unregisterDamageable(id: number): void {
    this.interaction.unregisterDamageable(id);
  }

  public setTouchMove(x: number, z: number): void {
    this.player.setTouchMove(x, z);
  }

  public setTouchSprint(active: boolean): void {
    this.player.setTouchSprint(active);
  }

  public setTouchJump(active: boolean): void {
    this.player.setTouchJump(active);
  }

  public setTouchAction(active: boolean): void {
    this.audio.unlock();
    this.player.setTouchAction(active);
  }

  public setTouchBlock(active: boolean): void {
    this.audio.unlock();
    this.player.setTouchBlock(active);
  }

  public setTouchCrouch(active: boolean): void {
    this.player.setTouchCrouch(active);
  }

  public isMuted(): boolean {
    return this.audio.isMuted;
  }

  public toggleMute(): boolean {
    this.audio.unlock();
    const next = !this.audio.isMuted;
    this.audio.setMuted(next);
    return next;
  }

  private getCurrentBiomeLabel(): string {
    const entries: Array<[string, number]> = [
      ['Forest', this._biomeWForest],
      ['Desert', this._biomeWDesert],
      ['Mountain', this._biomeWMountain],
      ['Snow', this._biomeWSnow],
    ];
    let best = entries[0];
    for (let i = 1; i < entries.length; i++) {
      if (entries[i][1] > best[1]) best = entries[i];
    }
    return best[0];
  }

  public saveActiveWorld(): SavedWorld | null {
    if (!this.activeWorld) return null;
    const saved: SavedWorld = {
      ...this.activeWorld,
      lastPlayedAt: Date.now(),
      playTimeSec: Math.round(this.worldPlayTime),
      clockText: this.formatClockText(this.timeOfDay),
      biomeLabel: this.getCurrentBiomeLabel(),
      life: Math.round(this.life),
      maxLife: MAX_LIFE,
      mana: Math.round(this.mana),
      hunger: Math.round(this.inventory.hunger),
      timeOfDay: this.timeOfDay,
      playerX: this.player.globalX,
      playerY: this.player.getFeetY(),
      playerZ: this.player.globalZ,
      playerYaw: this.player.yaw,
      undergroundFactor: this.undergroundFactor,
      customSpawn: this.customSpawn ? { ...this.customSpawn } : null,
      defeatedRuinIds: this.guardians.getDefeatedRuinIds(),
      inventory: {
        slots: this.inventory.slots.map((s) => (s ? { ...s } : null)),
        armor: {
          head: this.inventory.armor.head ? { ...this.inventory.armor.head } : null,
          chest: this.inventory.armor.chest ? { ...this.inventory.armor.chest } : null,
          hands: this.inventory.armor.hands ? { ...this.inventory.armor.hands } : null,
          legs: this.inventory.armor.legs ? { ...this.inventory.armor.legs } : null,
          boots: this.inventory.armor.boots ? { ...this.inventory.armor.boots } : null,
        },
        spellSlots: this.inventory.spellSlots.map((s) => (s ? { ...s } : null)),
        activeSpellSlot: this.inventory.activeSpellSlot,
        holdingLog: this.inventory.holdingLog,
        equippedSlot: this.inventory.equippedSlot,
        hunger: this.inventory.hunger,
      },
      hasPlayerState: true,
    };
    this.activeWorld = saved;
    upsertSavedWorld(saved);
    return saved;
  }

  public loadWorld(world: SavedWorld): void {
    this.activeWorld = { ...world };
    this.worldPlayTime = world.playTimeSec || 0;
    this.autoSaveTimer = 0;

    this.applySeedInternal(world.seed);

    if (world.hasPlayerState) {
      this.life = Math.max(1, Math.min(MAX_LIFE, world.life));
      this.mana = Math.max(0, Math.min(MAX_MANA, world.mana));
      this.manaExhausted = false;
      this.manaRegenCooldown = 0;
      this.timeOfDay = typeof world.timeOfDay === 'number' ? world.timeOfDay : 14.5 / 24;
      this.undergroundFactor = Math.max(0, Math.min(1, world.undergroundFactor || 0));
      this.customSpawn = world.customSpawn ? { ...world.customSpawn } : null;

      if (world.inventory) {
        const savedSlots = world.inventory.slots;
        for (let i = 0; i < INVENTORY_SLOT_COUNT; i++) {
          const s = savedSlots?.[i] as InventorySlot | null | undefined;
          this.inventory.slots[i] = s && ITEM_DEFS[s.id] ? { ...s } : null;
        }
        const savedArmor = world.inventory.armor;
        for (const key of ARMOR_SLOT_KEYS) {
          const piece = savedArmor?.[key];
          this.inventory.armor[key] = piece && ITEM_DEFS[piece.id] ? { ...piece } : null;
        }
        const savedSpells = world.inventory.spellSlots;
        for (let i = 0; i < SPELL_SLOT_COUNT; i++) {
          const sp = savedSpells?.[i] as InventorySlot | null | undefined;
          this.inventory.spellSlots[i] = sp && ITEM_DEFS[sp.id] ? { ...sp } : null;
        }
        const activeSp = world.inventory.activeSpellSlot;
        this.inventory.activeSpellSlot = activeSp === 1 || activeSp === 2 ? activeSp : 0;
        this.inventory.holdingLog = Boolean(world.inventory.holdingLog);
        const eq = world.inventory.equippedSlot;
        this.inventory.equippedSlot =
          typeof eq === 'number' && eq >= 0 && eq < INVENTORY_SLOT_COUNT && this.inventory.slots[eq]
            ? eq
            : null;
        this.inventory.hunger = Math.max(
          0,
          Math.min(MAX_HUNGER, typeof world.inventory.hunger === 'number' ? world.inventory.hunger : world.hunger),
        );
      } else {
        this.inventory.hunger = Math.max(0, Math.min(MAX_HUNGER, world.hunger));
      }
      this.notifyInventory();

      const ws = this.weather.getWeatherState();
      const tod = this.rig.updateTimeOfDay(
        this.timeOfDay,
        this.undergroundFactor,
        ws.intensity,
        ws.isSnowStorm,
      );
      this.isNight = tod.isNight;
      this.timePhase = tod.phase;

      this.rebaseToWorld(world.playerX, world.playerZ);
      const ruinFloor = this.ruins.getSupportFloorY(world.playerX, world.playerZ, world.playerY);
      const floorOverride =
        this.undergroundFactor >= 0.35 ? world.playerY : (ruinFloor ?? undefined);
      this.player.teleport(
        world.playerX,
        world.playerZ,
        this.seedHash,
        world.playerYaw,
        -0.04,
        floorOverride,
      );
    } else {
      this.life = MAX_LIFE;
      this.mana = MAX_MANA;
      this.manaExhausted = false;
      this.manaRegenCooldown = 0;
    }

    const bw = sampleBiomes(
      this.player.globalX,
      this.player.globalZ,
      this.player.groundY,
      sampleSlope(this.player.globalX, this.player.globalZ, this.seedHash, 4),
      this.seedHash,
    );
    this._biomeWForest = bw.forest;
    this._biomeWDesert = bw.desert;
    this._biomeWMountain = bw.mountain;
    this._biomeWSnow = bw.snow;

    if (world.defeatedRuinIds && world.defeatedRuinIds.length > 0) {
      this.guardians.setDefeatedRuinIds(world.defeatedRuinIds);
      const defeatedSet = new Set(world.defeatedRuinIds);
      for (let i = 0; i < world.defeatedRuinIds.length; i++) {
        this.ruins.unlockRuin(world.defeatedRuinIds[i]);
      }
      const spawnRuin = getSpawnMagicRuin(this.seedHash);
      if (spawnRuin && defeatedSet.has(spawnRuin.id)) {
        this.chambers.unlockChamber(spawnRuin, this.chunkManager.originX, this.chunkManager.originZ);
      }
      const nearbyDefeated = getMagicRuinsNearBounds(
        this.player.globalX - 360,
        this.player.globalX + 360,
        this.player.globalZ - 360,
        this.player.globalZ + 360,
        this.seedHash,
      );
      for (let i = 0; i < nearbyDefeated.length; i++) {
        if (defeatedSet.has(nearbyDefeated[i].id)) {
          this.chambers.unlockChamber(
            nearbyDefeated[i],
            this.chunkManager.originX,
            this.chunkManager.originZ,
          );
        }
      }
    }

    this.chunkManager.update(this.player.globalX, this.player.globalZ);
    this.saveActiveWorld();
    this.setMode('playing', true);
  }

  public setMode(nextMode: GameMode, requestLock = false): void {
    const prevMode = this.mode;
    if (prevMode === 'playing' && (nextMode === 'paused' || nextMode === 'title')) {
      this.saveActiveWorld();
    }

    this.mode = nextMode;
    if (nextMode === 'title' || nextMode === 'worlds') {
      this.menuBackdropActive = true;
    } else if (nextMode !== 'controls') {
      this.menuBackdropActive = false;
    }

    this.callbacks.onModeChange(nextMode);

    if (nextMode === 'playing') {
      this.audio.unlock();
      this.player.setEnabled(true);
      this.wizardHands.root.visible = true;
      if (requestLock) {
        this.player.requestPointerLock();
      }
    } else {
      this.player.setEnabled(false);
      this.isCasting = false;
      this.isBlocking = false;
      this.blockHeldTime = 0;
      this.shieldVisual.update(0.016, this.elapsed, false, this.skills.hasSkill('shield_t3'));
      this.audio.setLightningActive(false, this.elapsed);
      if (this.menuBackdropActive) {
        this.wizardHands.root.visible = false;
        this.player.exitPointerLock();
      } else {
        this.wizardHands.root.visible = true;
        this.player.exitPointerLock();
      }
    }
    this.emitHud();
  }

  public startExploration(): void {
    this.setMode('playing', true);
  }

  public resumeExploration(): void {
    this.setMode('playing', true);
  }

  public resetToSpawn(): void {
    this.life = MAX_LIFE;
    this.mana = MAX_MANA;
    this.manaExhausted = false;
    this.manaRegenCooldown = 0;
    this.isCasting = false;
    this.pulseCooldown = 0;
    if (this.customSpawn) {
      this.rebaseToWorld(this.customSpawn.x, this.customSpawn.z);
      this.player.teleport(
        this.customSpawn.x,
        this.customSpawn.z,
        this.seedHash,
        this.customSpawn.yaw,
        -0.04,
        this.customSpawn.y,
      );
    } else {
      this.rebaseToWorld(this.spawnX, this.spawnZ);
      this.player.teleport(this.spawnX, this.spawnZ, this.seedHash, this.spawnYaw, -0.06);
    }
    this.chunkManager.update(this.player.globalX, this.player.globalZ);
    this.emitHud();
  }

  private applySeedInternal(seedStr: string): void {
    this.seed = seedStr;
    this.seedHash = hashSeed(seedStr);

    const spawnRuin = getSpawnMagicRuin(this.seedHash);
    this.ruinCenterX = spawnRuin.x;
    this.ruinCenterZ = spawnRuin.z;
    this.spawnX = spawnRuin.spawnPlayerX;
    this.spawnZ = spawnRuin.spawnPlayerZ;
    this.spawnYaw = spawnRuin.spawnPlayerYaw;
    this.spawnPlatformY = spawnRuin.platformY;
    this.spawnRuinId = spawnRuin.id;
    this.customSpawn = null;
    this.activeInteract = null;
    this.nearbyFruit = null;
    this.inventory.reset();
    this.notifyInventory();
    this.undergroundFactor = 0;
    this.timeOfDay = 14.5 / 24;
    this.timePhase = 'day';
    this.isNight = false;
    this.titleOrbitAngle = spawnRuin.rotationY + Math.PI * 0.85;
    this.playerHitShake = 0;
    this.chamberRumbleShake = 0;

    const originX = Math.floor(spawnRuin.x / CHUNK_SIZE) * CHUNK_SIZE;
    const originZ = Math.floor(spawnRuin.z / CHUNK_SIZE) * CHUNK_SIZE;

    this.chunkManager.resetSeed(this.seedHash, originX, originZ);
    this.vegetation.resetSeed(this.seedHash);
    this.ecosystem.resetSeed(this.seedHash);
    this.weather.resetSeed(this.seedHash);
    this.rocks.resetSeed(this.seedHash);
    this.ruins.resetSeed(this.seedHash);
    this.chambers.resetSeed();
    this.skills.resetSeed(this.seed);
    this.syncCombatStats();
    this.rig.setRuinHoles([]);
    this.interaction.resetSeed(this.seedHash);
    this.staffSpells.resetSeed(this.seedHash);
    this.guardians.resetSeed(this.seedHash);
    this.animals.resetSeed(this.seedHash);
    this.animals.setSafeZone(this.ruinCenterX, this.ruinCenterZ);
    this.goblins.resetSeed(this.seedHash);
    this.goblins.setSafeZone(this.ruinCenterX, this.ruinCenterZ);
    this.elementals.resetSeed(this.seedHash);
    this.elementals.setSafeZone(this.ruinCenterX, this.ruinCenterZ);
    this.dispersers.resetSeed(this.seedHash);
    this.dispersers.setSafeZone(this.ruinCenterX, this.ruinCenterZ);
    this.lootDrops.resetSeed(this.seedHash);
    this.callbacks.onSkillUpdate?.(this.skills.getSnapshot(), false);
    this.player.teleport(this.spawnX, this.spawnZ, this.seedHash, this.spawnYaw, -0.06);
    this.ruins.update(this.elapsed, this.ruinCenterX, this.ruinCenterZ, originX, originZ);
    this.guardians.update(
      0.016,
      this.elapsed,
      this.rig.camera,
      this.player.globalX,
      this.player.globalY,
      this.player.globalZ,
      originX,
      originZ,
      false,
    );
    this.animals.update(
      0.016,
      this.elapsed,
      this.rig.camera,
      this.spawnX,
      this.player.globalY,
      this.spawnZ,
      false,
      originX,
      originZ,
      false,
      this.isNight,
    );
    this.chunkManager.update(this.player.globalX, this.player.globalZ);

    this.rig.updateSunFollow(
      this.player.globalX - this.chunkManager.originX,
      this.player.globalY,
      this.player.globalZ - this.chunkManager.originZ,
    );
  }

  private rebaseToWorld(gx: number, gz: number): void {
    const targetOX = Math.floor(gx / CHUNK_SIZE) * CHUNK_SIZE;
    const targetOZ = Math.floor(gz / CHUNK_SIZE) * CHUNK_SIZE;
    const dx = targetOX - this.chunkManager.originX;
    const dz = targetOZ - this.chunkManager.originZ;
    if (dx !== 0 || dz !== 0) {
      this.chunkManager.rebaseOrigin(dx, dz);
    }
  }

  private checkFloatingOrigin(): void {
    const localX = this.player.globalX - this.chunkManager.originX;
    const localZ = this.player.globalZ - this.chunkManager.originZ;
    if (Math.abs(localX) > FLOATING_ORIGIN_THRESHOLD || Math.abs(localZ) > FLOATING_ORIGIN_THRESHOLD) {
      const shiftX = Math.trunc(localX / CHUNK_SIZE) * CHUNK_SIZE;
      const shiftZ = Math.trunc(localZ / CHUNK_SIZE) * CHUNK_SIZE;
      if (shiftX !== 0 || shiftZ !== 0) {
        this.chunkManager.rebaseOrigin(shiftX, shiftZ);
      }
    }
  }

  private updateTitleCamera(dt: number): void {
    this.titleOrbitAngle += dt * 0.085;
    const orbitRadius = 26;
    const gx = this.ruinCenterX + Math.cos(this.titleOrbitAngle) * orbitRadius;
    const gz = this.ruinCenterZ + Math.sin(this.titleOrbitAngle) * orbitRadius;
    const localX = gx - this.chunkManager.originX;
    const localZ = gz - this.chunkManager.originZ;
    const camGround = sampleTerrainFull(gx, gz, this.seedHash).height;
    const camY = Math.max(camGround + 7.5, this.spawnPlatformY + 9.5);

    const lookX = this.ruinCenterX - this.chunkManager.originX;
    const lookZ = this.ruinCenterZ - this.chunkManager.originZ;
    const lookY = this.spawnPlatformY + 1.6;

    this.rig.camera.position.set(localX, camY, localZ);
    this.rig.camera.lookAt(lookX, lookY, lookZ);
    this.rig.updateSunFollow(lookX, lookY, lookZ);
  }

  private updateManaAndCasting(dt: number): boolean {
    const stats = this.skills.getCombatStats();
    const wantsCast = this.mode === 'playing' && this.player.wantsCast;
    const wantsBlock = this.mode === 'playing' && stats.shieldEquipped && this.player.wantsBlock;
    let shouldTriggerPulse = false;

    this.pulseCooldown = Math.max(0, this.pulseCooldown - dt);
    this.shieldBreakLock = Math.max(0, this.shieldBreakLock - dt);

    // Shield Spell guard (Q / Touch Shield button) — Off Hand only
    const prevBlocking = this.isBlocking;
    if (!wantsBlock) {
      this.shieldCastRejected = false;
    }
    if (wantsBlock && this.shieldBreakLock <= 0 && !this.manaExhausted && !this.shieldCastRejected) {
      if (!prevBlocking) {
        if (this.mana >= stats.shieldCastManaCost) {
          this.mana = Math.max(0, this.mana - stats.shieldCastManaCost);
          this.manaRegenCooldown = MANA_REGEN_DELAY;
          this.isBlocking = true;
          this.blockHeldTime = 0;
          if (this.mana <= 0) {
            this.manaExhausted = true;
            this.isBlocking = false;
            this.audio.playManaFizzle();
          }
        } else {
          this.shieldCastRejected = true;
          this.isBlocking = false;
          this.blockHeldTime = 0;
          this.audio.playManaFizzle();
        }
      } else if (this.mana > 0.1) {
        this.isBlocking = true;
        this.blockHeldTime += dt;
        this.mana = Math.max(0, this.mana - stats.shieldHoldManaPerSec * dt);
        this.manaRegenCooldown = Math.max(this.manaRegenCooldown, 0.28);
        if (this.mana <= 0) {
          this.manaExhausted = true;
          this.isBlocking = false;
          this.audio.playManaFizzle();
        }
      } else {
        this.isBlocking = false;
        this.blockHeldTime = 0;
      }
    } else {
      this.isBlocking = false;
      this.blockHeldTime = 0;
    }

    const hand = this.inventory.getMainHand();
    this.toolSwingCooldown = Math.max(0, this.toolSwingCooldown - dt);
    this.staffCastCooldown = Math.max(0, this.staffCastCooldown - dt);
    this.logHandsToastCooldown = Math.max(0, this.logHandsToastCooldown - dt);

    // If holding a Wood Log, Melee Tool, or Magic Staff in main hand
    if (hand.kind === 'log') {
      this.isCasting = false;
      if (wantsCast && !this.isBlocking && this.logHandsToastCooldown <= 0) {
        this.logHandsToastCooldown = 2.0;
        this.showToast('Carrying Wood Log · press G to drop', 1.6);
      }
    } else if (hand.kind === 'tool' && (hand.id === 'magic_staff' || hand.id === 'ruin_staff')) {
      const staffDmgMult = hand.id === 'ruin_staff' ? 0.5 : 1.0;
      const activeSpell = this.inventory.getActiveSpell();
      const isProjectileSpell =
        activeSpell === 'spell_frost' ||
        activeSpell === 'spell_fireball' ||
        activeSpell === 'spell_quake';

      if (isProjectileSpell) {
        this.isCasting = false;
        const spec = STAFF_SPELL_SPECS[activeSpell];
        if (wantsCast && !this.isBlocking && !this.manaExhausted && this.staffCastCooldown <= 0) {
          if (this.mana >= spec.manaCost) {
            this.mana = Math.max(0, this.mana - spec.manaCost);
            this.manaRegenCooldown = MANA_REGEN_DELAY;
            this.staffCastCooldown = spec.cooldown;
            this.wizardHands.triggerToolSwing();
            this.rig.camera.getWorldDirection(this._camForward);
            const sx = this.player.globalX + this._camForward.x * 0.85;
            const sy = this.player.globalY - 0.14 + this._camForward.y * 0.85;
            const sz = this.player.globalZ + this._camForward.z * 0.85;
            this.staffSpells.castProjectile(
              activeSpell,
              sx,
              sy,
              sz,
              this._camForward.x,
              this._camForward.y,
              this._camForward.z,
              this.chunkManager.originX,
              this.chunkManager.originZ,
              staffDmgMult,
            );
            this.audio.playCrystalChime();
            const wear = this.inventory.damageEquippedTool(1);
            this.notifyInventory();
            if (wear?.broke) {
              this.audio.playStoneBreak(0.6);
              this.showToast(`${wear.name} broke!`, 2.0);
            }
            if (this.mana <= 0) {
              this.manaExhausted = true;
              this.audio.playManaFizzle();
            }
            this.emitHud();
          } else {
            this.staffCastCooldown = 0.35;
            this.audio.playManaFizzle();
          }
        }
      } else if (wantsCast && !this.isBlocking && !this.manaExhausted && this.mana > 0.1) {
        // Default or Storm Staff Spell: 100% power on Magic Staff, 50% on Guardian Staff + durability wear
        this.isCasting = true;
        this.mana = Math.max(0, this.mana - stats.shockManaDrainPerSec * dt);
        this.manaRegenCooldown = MANA_REGEN_DELAY;
        if (this.pulseCooldown <= 0) {
          shouldTriggerPulse = true;
          this.pulseCooldown = CAST_PULSE_INTERVAL;
          const wear = this.inventory.damageEquippedTool(1);
          this.notifyInventory();
          if (wear?.broke) {
            this.audio.playStoneBreak(0.6);
            this.showToast(`${wear.name} broke!`, 2.0);
          }
        }
        if (this.mana <= 0) {
          this.manaExhausted = true;
          this.isCasting = false;
          this.audio.playManaFizzle();
        }
      } else {
        this.isCasting = false;
      }
    } else if (hand.kind === 'tool' && hand.id !== 'magic_staff' && hand.id !== 'ruin_staff') {
      this.isCasting = false;
      if (wantsCast && !this.isBlocking && this.toolSwingCooldown <= 0) {
        this.toolSwingCooldown = hand.id === 'flint_knife' ? 0.28 : hand.id === 'wooden_spear' ? 0.34 : 0.42;
        this.wizardHands.triggerToolSwing();
        const res = this.interaction.swingToolAtCrosshair(
          hand.id,
          this.rig.camera,
          this.chunkManager.originX,
          this.chunkManager.originZ,
          this.player.globalX,
          this.player.globalZ,
        );
        if (res.hit) {
          const wear = this.inventory.damageEquippedTool(1);
          this.notifyInventory();
          if (wear?.broke) {
            this.audio.playStoneBreak(0.6);
            this.showToast(`${wear.name} broke!`, 2.0);
          }
          this.emitHud();
        }
      }
    } else if (wantsCast && !this.isBlocking && !this.manaExhausted && this.mana > 0.1) {
      this.isCasting = true;
      this.mana = Math.max(0, this.mana - stats.shockManaDrainPerSec * dt);
      this.manaRegenCooldown = MANA_REGEN_DELAY;

      if (this.pulseCooldown <= 0) {
        shouldTriggerPulse = true;
        this.pulseCooldown = CAST_PULSE_INTERVAL;
      }

      if (this.mana <= 0) {
        this.manaExhausted = true;
        this.isCasting = false;
        this.audio.playManaFizzle();
      }
    } else {
      this.isCasting = false;
    }

    if (!this.isCasting && !this.isBlocking) {
      if (this.manaRegenCooldown > 0) {
        this.manaRegenCooldown = Math.max(0, this.manaRegenCooldown - dt);
      } else if (this.mana < MAX_MANA) {
        this.mana = Math.min(MAX_MANA, this.mana + MANA_REGEN_PER_SEC * dt);
        if (this.manaExhausted && this.mana >= MANA_RECOVER_THRESHOLD) {
          this.manaExhausted = false;
        }
      }
    }

    // Reduced hunger drain rate while actively exploring
    if (this.mode === 'playing') {
      const drain = this.player.sprinting ? 0.42 : this.player.isMoving ? 0.22 : 0.12;
      this.inventory.hunger = Math.max(0, this.inventory.hunger - drain * dt);
      if (this.inventory.hunger <= 0) {
        this.takeDamage(1.6 * dt);
        this.starveToastCooldown -= dt;
        if (this.starveToastCooldown <= 0) {
          this.starveToastCooldown = 4.0;
          this.showToast('Hungry · eat a fruit from Inventory (I)', 2.2);
        }
      } else if (this.starveToastCooldown > 0) {
        this.starveToastCooldown = 0;
      }
    }

    this.shieldVisual.update(dt, this.elapsed, this.isBlocking, stats.canBlockUnblockable);
    this.audio.setLightningActive(this.lightning.isPulseVisible || this.isCasting, this.elapsed);
    return shouldTriggerPulse;
  }

  private computeLightningTarget(out: THREE.Vector3): THREE.Vector3 {
    const cam = this.rig.camera;
    cam.getWorldDirection(this._camForward);
    this._camUp.set(0, 1, 0).applyQuaternion(cam.quaternion);

    // Aim slightly beneath eye-center so lightning arcs frame the lower sightline & never block the crosshair
    const maxDist = 6.2;
    const stepCount = 10;
    const ox = this.chunkManager.originX;
    const oz = this.chunkManager.originZ;

    let hitDist = maxDist;
    for (let i = 2; i <= stepCount; i++) {
      const d = (i / stepCount) * maxDist;
      const lx = cam.position.x + this._camForward.x * d + this._camUp.x * (-0.34);
      const ly = cam.position.y + this._camForward.y * d + this._camUp.y * (-0.34);
      const lz = cam.position.z + this._camForward.z * d + this._camUp.z * (-0.34);
      const gY = sampleTerrainFull(lx + ox, lz + oz, this.seedHash).height;
      if (ly <= gY + 0.16) {
        hitDist = d;
        break;
      }
    }

    out.copy(cam.position)
      .addScaledVector(this._camForward, hitDist)
      .addScaledVector(this._camUp, -0.34);
    return out;
  }

  private formatClockText(tod: number): string {
    const totalMinutes = Math.floor((((tod % 1) + 1) % 1) * 24 * 60) % (24 * 60);
    const hh = String(Math.floor(totalMinutes / 60)).padStart(2, '0');
    const mm = String(Math.floor(totalMinutes % 60 / 5) * 5).padStart(2, '0');
    return `${hh}:${mm}`;
  }

  private emitHud(): void {
    const snap = this.skills.getSnapshot();
    const hand = this.inventory.getMainHand();
    const usedSlots = INVENTORY_SLOT_COUNT - this.inventory.freeSlotCount();
    const prompt =
      this.activeInteract?.label ?? (this.nearbyFruit ? `Pick up ${this.nearbyFruit.name}` : null);
    const promptKey = this.activeInteract?.key ?? (this.nearbyFruit ? 'E' : null);
    this.callbacks.onHudUpdate({
      life: Math.round(this.life),
      maxLife: MAX_LIFE,
      mana: Math.round(this.mana),
      maxMana: MAX_MANA,
      isCasting: this.isCasting || this.lightning.isPulseVisible,
      manaExhausted: this.manaExhausted,
      sprinting: this.player.sprinting,
      crouching: this.player.crouching,
      inWater: this.player.inWater,
      pointerLocked: this.player.pointerLocked,
      logToastSeq: this.logToastSeq,
      logToastText: this.logToastText,
      interactPrompt: prompt,
      interactKey: promptKey,
      xp: snap.xp,
      shieldUnlocked: this.skills.hasSkill('shield_base'),
      isBlocking: this.isBlocking,
      mainHandSpell: snap.mainHand,
      offHandSpell: snap.offHand,
      timeOfDay: this.timeOfDay,
      clockText: this.formatClockText(this.timeOfDay),
      timePhase: this.timePhase,
      isNight: this.isNight,
      hunger: Math.round(this.inventory.hunger),
      maxHunger: MAX_HUNGER,
      heldLog: hand.kind === 'log',
      heldToolName: hand.kind === 'tool' ? ITEM_DEFS[hand.id].name : null,
      heldToolDurPct:
        hand.kind === 'tool' ? (hand.durability / Math.max(1, hand.maxDurability)) * 100 : null,
      bagUsedSlots: usedSlots,
      bagTotalSlots: INVENTORY_SLOT_COUNT,
      holdingStaff: hand.kind === 'tool' && (hand.id === 'magic_staff' || hand.id === 'ruin_staff'),
      activeSpellSlot: this.inventory.activeSpellSlot,
      activeSpellName: this.inventory.getActiveSpell()
        ? ITEM_DEFS[this.inventory.getActiveSpell()!].name
        : 'Storm (Default)',
    });
  }

  private afterDraw(cb: () => void): void {
    const gl = this.rig.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== 'function') {
      this.rafId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = (): void => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.rafId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.rafId = window.setTimeout(cb, 80);
      }
    };
    this.rafId = window.setTimeout(poll, 5);
  }

  private tick = (): void => {
    if (this.disposed) return;

    const now = performance.now();
    const rawDt = (now - this.lastTime) / 1000;
    this.lastTime = now;
    const dt = Math.min(Math.max(rawDt, 0.001), 0.05);
    this.elapsed += dt;

    const useMenuCamera = this.menuBackdropActive;

    if (useMenuCamera) {
      this.updateTitleCamera(dt);
      this.lightning.update(dt, this.elapsed, this.rig.camera, this._leftPalm, this._rightPalm, this._targetPt);
    } else if (this.mode === 'playing') {
      const shouldPulse = this.updateManaAndCasting(dt);

      // Subtle light camera kick during lightning pulse, falling-tree impact, orb hit, or chamber rumble
      this.playerHitShake = Math.max(0, this.playerHitShake - dt * 2.8);
      this.chamberRumbleShake = Math.max(0, this.chamberRumbleShake - dt * 0.48);
      const shakeAmp =
        (this.lightning.isPulseVisible ? 0.008 : 0) +
        this.interaction.impactShake * 0.06 +
        this.playerHitShake * 0.095 +
        this.chamberRumbleShake * 0.032;
      const shakeX = Math.sin(this.elapsed * 58) * shakeAmp;
      const shakeY = Math.cos(this.elapsed * 67) * shakeAmp;

      let colliderCount = this.vegetation.getNearbyColliders(
        this.player.globalX,
        this.player.globalZ,
        6.0,
        this._colliderPool,
      );
      colliderCount = this.interaction.appendStumpColliders(
        this.player.globalX,
        this.player.globalZ,
        6.0,
        this._colliderPool,
        colliderCount,
      );
      colliderCount = this.rocks.appendColliders(
        this.player.globalX,
        this.player.globalZ,
        6.0,
        this._colliderPool,
        colliderCount,
      );
      colliderCount = this.ruins.appendColliders(
        this.player.globalX,
        this.player.globalZ,
        6.0,
        this._colliderPool,
        colliderCount,
      );
      colliderCount = this.chambers.appendColliders(
        this.player.globalX,
        this.player.globalZ,
        this.player.globalY - EYE_HEIGHT,
        this._colliderPool,
        colliderCount,
      );

      this.player.update(
        dt,
        this.seedHash,
        this.rig.camera,
        this.chunkManager.originX,
        this.chunkManager.originZ,
        shakeX,
        shakeY,
        this._colliderPool,
        colliderCount,
        (gx, gz, feetY) => {
          const rockY = this.rocks.getTopSurfaceY(gx, gz, feetY);
          const ruinY = this.ruins.getSupportFloorY(gx, gz, feetY);
          if (rockY === null) return ruinY;
          if (ruinY === null) return rockY;
          return Math.max(rockY, ruinY);
        },
        (gx, gz, feetY, radius) =>
          this.chambers.queryFloorAndContainment(gx, gz, feetY, radius),
      );
      this.checkFloatingOrigin();
      this.chunkManager.update(this.player.globalX, this.player.globalZ);

      // Track underground depth for cozy cavern lighting & contextual interact prompts
      const curCh = this.chambers.queryFloorAndContainment(
        this.player.globalX,
        this.player.globalZ,
        this.player.globalY - EYE_HEIGHT,
        0.42,
      );
      const targetUnderground = curCh ? curCh.undergroundFactor : 0;
      this.undergroundFactor = THREE.MathUtils.damp(this.undergroundFactor, targetUnderground, 5.5, dt);
      const prevInteractKind = this.activeInteract?.kind ?? null;
      const prevInteractRuin = this.activeInteract?.ruinId ?? -1;
      const prevFruitId = this.nearbyFruit?.id ?? -1;
      this.activeInteract = this.chambers.findNearestInteractable(
        this.player.globalX,
        this.player.globalZ,
        this.player.globalY - EYE_HEIGHT,
      );
      this.nearbyFruit =
        !this.activeInteract && this.undergroundFactor < 0.35
          ? this.ecosystem.findNearestFallenFruit(this.player.globalX, this.player.globalZ, 2.55)
          : null;
      if (
        (this.activeInteract?.kind ?? null) !== prevInteractKind ||
        (this.activeInteract?.ruinId ?? -1) !== prevInteractRuin ||
        (this.nearbyFruit?.id ?? -1) !== prevFruitId
      ) {
        this.emitHud();
      }

      // Aspect-aware lower-corner wizard hands
      const combatStats = this.skills.getCombatStats();
      this.wizardHands.addLookInertia(this.player.lastLookDeltaYaw, this.player.lastLookDeltaPitch);
      this.wizardHands.update(
        dt,
        this.elapsed,
        this.rig.camera,
        this.player.isMoving,
        this.player.sprinting,
        this.isCasting || this.lightning.isPulseVisible,
        this.player.inWater,
        combatStats.offHand,
        this.isBlocking,
      );

      // Sync world transforms BEFORE reading palm positions & crosshair raycast
      this.rig.camera.updateMatrixWorld(true);
      this.wizardHands.getLeftPalmWorldPosition(this._leftPalm);
      this.wizardHands.getRightPalmWorldPosition(this._rightPalm);

      if (shouldPulse || this.lightning.isPulseVisible || this.isCasting) {
        this.interaction.raycastCrosshair(
          this.rig.camera,
          this.chunkManager.originX,
          this.chunkManager.originZ,
          this._rayHit,
        );
        this._targetPt.set(
          this._rayHit.hitX - this.chunkManager.originX,
          this._rayHit.hitY,
          this._rayHit.hitZ - this.chunkManager.originZ,
        );
      } else {
        this.computeLightningTarget(this._targetPt);
      }

      if (shouldPulse) {
        this.lightning.triggerPulse(
          this._leftPalm,
          this._rightPalm,
          this._targetPt,
          combatStats.dualShock,
        );
        this.interaction.applyLightningHit(this._rayHit, this.player.globalX, this.player.globalZ);
      }

      this.lightning.update(
        dt,
        this.elapsed,
        this.rig.camera,
        this._leftPalm,
        this._rightPalm,
        this._targetPt,
      );
      this.staffSpells.update(dt, this.chunkManager.originX, this.chunkManager.originZ);

      const lx = this.player.globalX - this.chunkManager.originX;
      const lz = this.player.globalZ - this.chunkManager.originZ;
      this.rig.updateSunFollow(lx, this.player.globalY, lz);
    } else {
      this.lightning.update(dt, this.elapsed, this.rig.camera, this._leftPalm, this._rightPalm, this._targetPt);
    }

    this.rig.skyMesh.position.set(
      this.rig.camera.position.x,
      this.rig.camera.position.y * 0.15,
      this.rig.camera.position.z,
    );
    this.horizonOcean.position.x = this.rig.camera.position.x;
    this.horizonOcean.position.z = this.rig.camera.position.z;

    this.waterMaterials.update(
      this.elapsed,
      this.chunkManager.originX,
      this.chunkManager.originZ,
      this.rig.sunDir,
    );

    // Update dynamic weather cycle (rain in temperate/desert biomes, snow storms in cold biomes)
    const ug = this.undergroundFactor;
    const weatherState = this.weather.update(
      this.mode === 'playing' ? dt : 0,
      this.elapsed,
      this.rig.camera.position.x,
      this.rig.camera.position.y,
      this.rig.camera.position.z,
      this._biomeWSnow,
      ug,
    );
    const rainGrowthBoost =
      weatherState.kind === 'rain' ? 1.0 + weatherState.intensity * 1.6 : 1.0;

    this.vegetation.update(
      dt,
      this.elapsed,
      this.rig.camera,
      useMenuCamera ? this.spawnX : this.player.globalX,
      useMenuCamera ? this.spawnZ : this.player.globalZ,
      this.chunkManager.originX,
      this.chunkManager.originZ,
      rainGrowthBoost,
    );

    this.rocks.update(
      this.rig.camera,
      useMenuCamera ? this.spawnX : this.player.globalX,
      useMenuCamera ? this.spawnZ : this.player.globalZ,
      this.chunkManager.originX,
      this.chunkManager.originZ,
    );

    this.ruins.update(
      this.elapsed,
      useMenuCamera ? this.ruinCenterX : this.player.globalX,
      useMenuCamera ? this.ruinCenterZ : this.player.globalZ,
      this.chunkManager.originX,
      this.chunkManager.originZ,
      dt,
    );

    this.chambers.update(
      this.elapsed,
      dt,
      this.chunkManager.originX,
      this.chunkManager.originZ,
    );

    // Flow day/night cycle and autosave active world while playing (720 s = 12-min full 24h in-game day)
    if (this.mode === 'playing') {
      this.timeOfDay = (this.timeOfDay + dt / DAY_CYCLE_DURATION_SEC) % 1;
      this.worldPlayTime += dt;
      this.autoSaveTimer += dt;
      if (this.autoSaveTimer >= 10) {
        this.autoSaveTimer = 0;
        this.saveActiveWorld();
      }
    }

    // Smooth day/night lighting + weather overcast + subterranean secret room fog/bloom transition
    const tod = this.rig.updateTimeOfDay(
      this.timeOfDay,
      ug,
      weatherState.intensity,
      weatherState.isSnowStorm,
    );
    this.isNight = tod.isNight;
    this.timePhase = tod.phase;

    const surfaceCombatActive = this.mode === 'playing' && ug < 0.35;

    this.guardians.update(
      dt,
      this.elapsed,
      this.rig.camera,
      useMenuCamera ? this.ruinCenterX + 100 : this.player.globalX,
      this.player.globalY,
      useMenuCamera ? this.ruinCenterZ + 100 : this.player.globalZ,
      this.chunkManager.originX,
      this.chunkManager.originZ,
      surfaceCombatActive,
      this.player.crouching,
    );

    this.ecosystem.update(
      dt,
      this.elapsed,
      useMenuCamera ? this.spawnX : this.player.globalX,
      useMenuCamera ? this.spawnZ : this.player.globalZ,
      this.chunkManager.originX,
      this.chunkManager.originZ,
      ug,
      rainGrowthBoost,
    );

    this.dispersers.update(
      dt,
      this.elapsed,
      useMenuCamera ? this.spawnX : this.player.globalX,
      useMenuCamera ? this.spawnZ : this.player.globalZ,
      this.chunkManager.originX,
      this.chunkManager.originZ,
      ug,
      this.isNight,
    );

    this.animals.update(
      dt,
      this.elapsed,
      this.rig.camera,
      useMenuCamera ? this.spawnX : this.player.globalX,
      this.player.globalY,
      useMenuCamera ? this.spawnZ : this.player.globalZ,
      this.player.sprinting,
      this.chunkManager.originX,
      this.chunkManager.originZ,
      surfaceCombatActive,
      this.isNight,
      (out) => this.interaction.getActiveFires(out),
      this.player.crouching,
      weatherState.kind,
      weatherState.intensity,
    );

    this.goblins.update(
      dt,
      this.elapsed,
      this.rig.camera,
      useMenuCamera ? this.spawnX : this.player.globalX,
      this.player.globalY,
      useMenuCamera ? this.spawnZ : this.player.globalZ,
      this.chunkManager.originX,
      this.chunkManager.originZ,
      surfaceCombatActive,
      this.isNight,
      this.timePhase,
      this.player.crouching,
    );

    this.elementals.update(
      dt,
      this.elapsed,
      this.rig.camera,
      useMenuCamera ? this.spawnX : this.player.globalX,
      this.player.globalY,
      useMenuCamera ? this.spawnZ : this.player.globalZ,
      this.chunkManager.originX,
      this.chunkManager.originZ,
      surfaceCombatActive,
      this.player.crouching,
    );

    this.lootDrops.update(
      dt,
      this.elapsed,
      this.player.globalX,
      this.player.globalY,
      this.player.globalZ,
      this.chunkManager.originX,
      this.chunkManager.originZ,
      ug,
      this.mode === 'playing',
    );

    this.interaction.update(
      dt,
      this.elapsed,
      this.rig.camera,
      this.player.globalX,
      this.player.globalY,
      this.player.globalZ,
      this.chunkManager.originX,
      this.chunkManager.originZ,
      this.mode === 'playing',
    );

    if (this.logToastTimer > 0) {
      this.logToastTimer -= dt;
      if (this.logToastTimer <= 0) {
        this.logToastTimer = 0;
        this.logToastText = null;
        this.emitHud();
      }
    }

    this.audioTimer += dt;
    if (this.audioTimer >= 0.25) {
      this.audioTimer = 0;
      this.audio.updateAmbience(this.player.groundY, this.player.inWater);
      const bx = useMenuCamera ? this.spawnX : this.player.globalX;
      const bz = useMenuCamera ? this.spawnZ : this.player.globalZ;
      const by = useMenuCamera ? sampleTerrainFull(bx, bz, this.seedHash).height : this.player.groundY;
      const bw = sampleBiomes(bx, bz, by, sampleSlope(bx, bz, this.seedHash, 4), this.seedHash);
      this._biomeWForest = bw.forest;
      this._biomeWDesert = bw.desert;
      this._biomeWMountain = bw.mountain;
      this._biomeWSnow = bw.snow;
    }

    this.rig.updateBiomeGroundBounce(
      this._biomeWForest,
      this._biomeWDesert,
      this._biomeWMountain,
      this._biomeWSnow,
      dt,
    );

    this.rig.renderFrame();

    this.hudTimer += dt;
    if (this.hudTimer >= 0.065) {
      this.hudTimer = 0;
      this.emitHud();
    }

    if (this.rig.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.rafId = requestAnimationFrame(this.tick);
    }
  };

  public dispose(): void {
    this.saveActiveWorld();
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    window.clearTimeout(this.rafId);
    window.removeEventListener('beforeunload', this.onBeforeUnloadHandler);
    this.resizeObserver.disconnect();
    this.rig.renderer.domElement.removeEventListener('webglcontextlost', this.onContextLostHandler);
    this.rig.renderer.domElement.removeEventListener('webglcontextrestored', this.onContextRestoredHandler);
    this.player.detach();
    this.shieldVisual.dispose();
    this.lightning.dispose();
    this.staffSpells.dispose();
    this.wizardHands.dispose();
    this.lootDrops.dispose();
    this.dispersers.dispose();
    this.animals.dispose();
    this.goblins.dispose();
    this.elementals.dispose();
    this.guardians.dispose();
    this.interaction.dispose();
    this.chambers.dispose();
    this.ruins.dispose();
    this.rocks.dispose();
    this.ecosystem.dispose();
    this.weather.dispose();
    this.vegetation.dispose();
    this.chunkManager.dispose();
    this.horizonOcean.geometry.dispose();
    this.waterMaterials.dispose();
    this.audio.dispose();
    this.rig.dispose();
  }
}
