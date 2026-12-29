import * as THREE from 'three';
import { TerrainAudio } from './audio';
import { sampleBiomes } from './biomes';
import { ChunkManager } from './chunkManager';
import { LightningAttack } from './lightningAttack';
import { hashSeed } from './noise';
import { EYE_HEIGHT, PlayerController } from './player';
import { createRenderRig, RenderRig } from './rendering';
import { sampleSlope, sampleTerrainFull } from './terrainMath';
import { getSpawnMagicRuin } from './structures/magicRuins';
import { MagicRuinRenderer } from './structures/ruinRenderer';
import { SoulGuardianSystem } from './enemies/soulGuardian';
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
import { WizardHands } from './wizardHands';
import { Damageable, DamageEvent } from './interaction/damageable';
import {
  LightningHitResult,
  RegisteredWorldTarget,
  WorldInteractionSystem,
} from './interaction/interactionSystem';

const FLOATING_ORIGIN_THRESHOLD = 256;

const MAX_LIFE = 100;
const MAX_MANA = 100;
const MANA_DRAIN_PER_SEC = 24;
const MANA_REGEN_PER_SEC = 18;
const MANA_REGEN_DELAY = 0.45;
const MANA_RECOVER_THRESHOLD = 12;
const CAST_PULSE_INTERVAL = 0.24; // spaced ~0.2 s pulses while held so bolts stay crisp

export interface EngineCallbacks {
  onHudUpdate: (state: GameHudState) => void;
  onModeChange: (mode: GameMode) => void;
  onContextLost: (lost: boolean) => void;
}

export class TerrainEngine {
  private readonly container: HTMLElement;
  private readonly callbacks: EngineCallbacks;

  private readonly rig: RenderRig;
  private readonly waterMaterials: WaterMaterialSet;
  private readonly horizonOcean: THREE.Mesh;
  private readonly chunkManager: ChunkManager;
  private readonly vegetation: VegetationRenderer;
  private readonly rocks: RockRenderer;
  private readonly ruins: MagicRuinRenderer;
  private readonly guardians: SoulGuardianSystem;
  private readonly interaction: WorldInteractionSystem;
  private readonly player: PlayerController;
  private readonly wizardHands: WizardHands;
  private readonly lightning: LightningAttack;
  private readonly audio: TerrainAudio;

  private seed = DEFAULT_SEED;
  private seedHash = hashSeed(DEFAULT_SEED);
  private loadRadius = DEFAULT_LOAD_RADIUS;
  private mode: GameMode = 'title';

  // Survival & magic resources
  private life = MAX_LIFE;
  private mana = MAX_MANA;
  private manaRegenCooldown = 0;
  private manaExhausted = false;
  private isCasting = false;
  private pulseCooldown = 0;
  private logToastSeq = 0;
  private logToastText: string | null = null;
  private logToastTimer = 0;

  private spawnX = 0;
  private spawnZ = 0;
  private spawnYaw = 0;
  private spawnPlatformY = 0;
  private ruinCenterX = 0;
  private ruinCenterZ = 0;
  private titleOrbitAngle = 0.65;
  private playerHitShake = 0;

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

    this.audio = new TerrainAudio();
    this.interaction = new WorldInteractionSystem(
      this.rig.scene,
      this.vegetation,
      this.seedHash,
      {
        onLogCollect: () => {
          this.logToastSeq++;
          this.logToastText = '+1 log';
          this.logToastTimer = 1.5;
          this.audio.playLogPickup();
          this.emitHud();
        },
        onShardCollect: () => {
          this.logToastSeq++;
          this.logToastText = '+1 stone shard';
          this.logToastTimer = 1.5;
          this.audio.playLogPickup();
          this.emitHud();
        },
        onWoodHit: (strength) => this.audio.playWoodHit(strength),
        onTreeCrash: (strength) => this.audio.playTreeCrash(strength),
        onStoneHit: (strength) => this.audio.playStoneHit(strength),
        onStoneBreak: (strength) => this.audio.playStoneBreak(strength),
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
      onDamagePlayer: (amount) => {
        this.takeDamage(amount);
        this.playerHitShake = Math.min(1, this.playerHitShake + 0.72);
      },
      onRegisterTarget: (target) => this.interaction.registerDamageable(target),
      onUnregisterTarget: (id) => this.interaction.unregisterDamageable(id),
      onOrbLaunch: () => this.audio.playSoulOrbLaunch(),
      onGuardianHit: (strength) => this.audio.playSoulHit(strength),
      onGuardianDeath: () => this.audio.playSoulDeath(),
      onPlayerImpact: () => this.audio.playPlayerHit(),
    });

    // Mount first-person wizard hands directly onto the camera
    this.wizardHands = new WizardHands();
    this.wizardHands.root.visible = false;
    this.rig.camera.add(this.wizardHands.root);

    // Mount thin 0.2 s dual-hand lightning spell in world scene
    this.lightning = new LightningAttack(this.rig.scene);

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
    this.emitHud();
    this.tick();
  }

  public getEquipSockets(): { left: THREE.Object3D; right: THREE.Object3D } {
    return {
      left: this.wizardHands.leftEquipSocket,
      right: this.wizardHands.rightEquipSocket,
    };
  }

  public takeDamage(amount: number): void {
    this.life = Math.max(0, Math.min(MAX_LIFE, this.life - amount));
    this.emitHud();
  }

  public heal(amount: number): void {
    this.life = Math.max(0, Math.min(MAX_LIFE, this.life + amount));
    this.emitHud();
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

  public isMuted(): boolean {
    return this.audio.isMuted;
  }

  public toggleMute(): boolean {
    this.audio.unlock();
    const next = !this.audio.isMuted;
    this.audio.setMuted(next);
    return next;
  }

  public setMode(nextMode: GameMode, requestLock = false): void {
    this.mode = nextMode;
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
      this.audio.setLightningActive(false, this.elapsed);
      if (nextMode === 'title') {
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
    this.rebaseToWorld(this.spawnX, this.spawnZ);
    this.player.teleport(this.spawnX, this.spawnZ, this.seedHash, this.spawnYaw, -0.06);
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
    this.titleOrbitAngle = spawnRuin.rotationY + Math.PI * 0.85;
    this.playerHitShake = 0;

    const originX = Math.floor(spawnRuin.x / CHUNK_SIZE) * CHUNK_SIZE;
    const originZ = Math.floor(spawnRuin.z / CHUNK_SIZE) * CHUNK_SIZE;

    this.chunkManager.resetSeed(this.seedHash, originX, originZ);
    this.vegetation.resetSeed(this.seedHash);
    this.rocks.resetSeed(this.seedHash);
    this.ruins.resetSeed(this.seedHash);
    this.interaction.resetSeed(this.seedHash);
    this.guardians.resetSeed(this.seedHash);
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
    const wantsCast = this.mode === 'playing' && this.player.wantsCast;
    let shouldTriggerPulse = false;

    this.pulseCooldown = Math.max(0, this.pulseCooldown - dt);

    if (wantsCast && !this.manaExhausted && this.mana > 0.1) {
      this.isCasting = true;
      this.mana = Math.max(0, this.mana - MANA_DRAIN_PER_SEC * dt);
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
      if (this.manaRegenCooldown > 0) {
        this.manaRegenCooldown = Math.max(0, this.manaRegenCooldown - dt);
      } else if (this.mana < MAX_MANA) {
        this.mana = Math.min(MAX_MANA, this.mana + MANA_REGEN_PER_SEC * dt);
        if (this.manaExhausted && this.mana >= MANA_RECOVER_THRESHOLD) {
          this.manaExhausted = false;
        }
      }
    }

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

  private emitHud(): void {
    this.callbacks.onHudUpdate({
      life: Math.round(this.life),
      maxLife: MAX_LIFE,
      mana: Math.round(this.mana),
      maxMana: MAX_MANA,
      isCasting: this.isCasting || this.lightning.isPulseVisible,
      manaExhausted: this.manaExhausted,
      sprinting: this.player.sprinting,
      inWater: this.player.inWater,
      pointerLocked: this.player.pointerLocked,
      logToastSeq: this.logToastSeq,
      logToastText: this.logToastText,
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

    if (this.mode === 'title') {
      this.updateTitleCamera(dt);
      this.lightning.update(dt, this.elapsed, this.rig.camera, this._leftPalm, this._rightPalm, this._targetPt);
    } else if (this.mode === 'playing') {
      const shouldPulse = this.updateManaAndCasting(dt);

      // Subtle light camera kick during lightning pulse, falling-tree impact, or orb impact
      this.playerHitShake = Math.max(0, this.playerHitShake - dt * 2.8);
      const shakeAmp =
        (this.lightning.isPulseVisible ? 0.008 : 0) +
        this.interaction.impactShake * 0.06 +
        this.playerHitShake * 0.095;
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
      );
      this.checkFloatingOrigin();
      this.chunkManager.update(this.player.globalX, this.player.globalZ);

      // Aspect-aware lower-corner wizard hands
      this.wizardHands.addLookInertia(this.player.lastLookDeltaYaw, this.player.lastLookDeltaPitch);
      this.wizardHands.update(
        dt,
        this.elapsed,
        this.rig.camera,
        this.player.isMoving,
        this.player.sprinting,
        this.isCasting || this.lightning.isPulseVisible,
        this.player.inWater,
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
        this.lightning.triggerPulse(this._leftPalm, this._rightPalm, this._targetPt);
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

    this.vegetation.update(
      dt,
      this.elapsed,
      this.rig.camera,
      this.mode === 'title' ? this.spawnX : this.player.globalX,
      this.mode === 'title' ? this.spawnZ : this.player.globalZ,
      this.chunkManager.originX,
      this.chunkManager.originZ,
    );

    this.rocks.update(
      this.rig.camera,
      this.mode === 'title' ? this.spawnX : this.player.globalX,
      this.mode === 'title' ? this.spawnZ : this.player.globalZ,
      this.chunkManager.originX,
      this.chunkManager.originZ,
    );

    this.ruins.update(
      this.elapsed,
      this.mode === 'title' ? this.ruinCenterX : this.player.globalX,
      this.mode === 'title' ? this.ruinCenterZ : this.player.globalZ,
      this.chunkManager.originX,
      this.chunkManager.originZ,
    );

    this.guardians.update(
      dt,
      this.elapsed,
      this.rig.camera,
      this.mode === 'title' ? this.ruinCenterX + 100 : this.player.globalX,
      this.player.globalY,
      this.mode === 'title' ? this.ruinCenterZ + 100 : this.player.globalZ,
      this.chunkManager.originX,
      this.chunkManager.originZ,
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
      const bx = this.mode === 'title' ? this.spawnX : this.player.globalX;
      const bz = this.mode === 'title' ? this.spawnZ : this.player.globalZ;
      const by = this.mode === 'title' ? sampleTerrainFull(bx, bz, this.seedHash).height : this.player.groundY;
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

    this.rig.renderer.render(this.rig.scene, this.rig.camera);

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
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    window.clearTimeout(this.rafId);
    this.resizeObserver.disconnect();
    this.rig.renderer.domElement.removeEventListener('webglcontextlost', this.onContextLostHandler);
    this.rig.renderer.domElement.removeEventListener('webglcontextrestored', this.onContextRestoredHandler);
    this.player.detach();
    this.lightning.dispose();
    this.wizardHands.dispose();
    this.guardians.dispose();
    this.interaction.dispose();
    this.ruins.dispose();
    this.rocks.dispose();
    this.vegetation.dispose();
    this.chunkManager.dispose();
    this.horizonOcean.geometry.dispose();
    this.waterMaterials.dispose();
    this.audio.dispose();
    this.rig.dispose();
  }
}
