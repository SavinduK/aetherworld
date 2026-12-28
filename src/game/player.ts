import * as THREE from 'three';
import { sampleTerrainFull } from './terrainMath';
import { SEA_LEVEL } from './types';

export const EYE_HEIGHT = 1.7;
const WALK_SPEED = 8.4;
const SPRINT_SPEED = 18.8;
const SWIM_SPEED = 5.6;
const JUMP_VELOCITY = 7.4;
const GRAVITY = 19.8;

/**
 * First-person wizard controller supporting:
 *  - Pointer-lock mouse look (plus smooth click/touch drag-look fallback)
 *  - Keyboard WASD / Arrows + Shift sprint + Space jump
 *  - Touch controls: directional arrows, sprint button, action button
 *  - Right-click hold (or touch Action button) to channel lightning attack
 *  - Eye height 1.7 m with smooth damped ground following
 *  - Double-precision global coordinates aligned with floating-origin shifts
 */
export class PlayerController {
  public globalX = 0;
  public globalY = 20;
  public globalZ = 0;
  public groundY = 18;
  public waterY: number | null = null;
  public inWater = false;
  public sprinting = false;
  public isMoving = false;
  public pointerLocked = false;
  public wantsCast = false;

  public yaw = 0;
  public pitch = -0.05;
  public lastLookDeltaYaw = 0;
  public lastLookDeltaPitch = 0;

  private verticalVel = 0;
  private isGrounded = true;
  private walkBobPhase = 0;
  private horizontalSpeed = 0;
  private stepAccum = 0;

  private readonly keys = new Set<string>();
  private touchMoveX = 0;
  private touchMoveZ = 0;
  private touchSprint = false;
  private touchAction = false;
  private rightMouseHeld = false;

  private dragging = false;
  private lastDragX = 0;
  private lastDragY = 0;
  private touchLookId: number | null = null;
  private lastTouchLookX = 0;
  private lastTouchLookY = 0;

  private domElement: HTMLElement | null = null;
  private enabled = false;
  private onPointerLockChangeCb: ((locked: boolean) => void) | null = null;
  private onFootstepCb: ((inWater: boolean, speedNorm: number) => void) | null = null;

  public setCallbacks(
    onPointerLockChange: (locked: boolean) => void,
    onFootstep: (inWater: boolean, speedNorm: number) => void,
  ): void {
    this.onPointerLockChangeCb = onPointerLockChange;
    this.onFootstepCb = onFootstep;
  }

  public setTouchMove(x: number, z: number): void {
    this.touchMoveX = THREE.MathUtils.clamp(x, -1, 1);
    this.touchMoveZ = THREE.MathUtils.clamp(z, -1, 1);
  }

  public setTouchSprint(active: boolean): void {
    this.touchSprint = active;
  }

  public setTouchAction(active: boolean): void {
    this.touchAction = active;
  }

  public attach(domElement: HTMLElement): void {
    this.domElement = domElement;
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);
    document.addEventListener('pointerlockchange', this.handlePointerLockChange);
    document.addEventListener('mousemove', this.handleMouseMove);
    domElement.addEventListener('mousedown', this.handleMouseDown);
    window.addEventListener('mouseup', this.handleMouseUp);
    domElement.addEventListener('contextmenu', this.handleContextMenu);
    domElement.addEventListener('touchstart', this.handleTouchStart, { passive: false });
    domElement.addEventListener('touchmove', this.handleTouchMove, { passive: false });
    domElement.addEventListener('touchend', this.handleTouchEnd);
    domElement.addEventListener('touchcancel', this.handleTouchEnd);
  }

  public detach(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);
    document.removeEventListener('pointerlockchange', this.handlePointerLockChange);
    document.removeEventListener('mousemove', this.handleMouseMove);
    if (this.domElement) {
      this.domElement.removeEventListener('mousedown', this.handleMouseDown);
      this.domElement.removeEventListener('contextmenu', this.handleContextMenu);
      this.domElement.removeEventListener('touchstart', this.handleTouchStart);
      this.domElement.removeEventListener('touchmove', this.handleTouchMove);
      this.domElement.removeEventListener('touchend', this.handleTouchEnd);
      this.domElement.removeEventListener('touchcancel', this.handleTouchEnd);
    }
    window.removeEventListener('mouseup', this.handleMouseUp);
    this.domElement = null;
  }

  public setEnabled(active: boolean): void {
    this.enabled = active;
    if (!active) {
      this.keys.clear();
      this.dragging = false;
      this.rightMouseHeld = false;
      this.touchSprint = false;
      this.touchAction = false;
      this.touchMoveX = 0;
      this.touchMoveZ = 0;
      this.touchLookId = null;
      this.sprinting = false;
      this.isMoving = false;
      this.wantsCast = false;
    }
  }

  public requestPointerLock(): void {
    if (!this.domElement) return;
    // Skip pointer lock on coarse-pointer touch devices so touch controls stay responsive
    if (window.matchMedia?.('(pointer: coarse)').matches) return;
    try {
      const req = this.domElement.requestPointerLock?.();
      if (req && typeof (req as Promise<void>).catch === 'function') {
        (req as Promise<void>).catch(() => {});
      }
    } catch {
      // Drag-look fallback remains active.
    }
  }

  public exitPointerLock(): void {
    if (document.pointerLockElement) {
      document.exitPointerLock?.();
    }
  }

  public teleport(x: number, z: number, seedHash: number, yaw = 0, pitch = -0.05): void {
    const sample = sampleTerrainFull(x, z, seedHash);
    const surfaceY = Math.max(sample.height, sample.waterLevel ?? SEA_LEVEL);
    this.globalX = x;
    this.globalZ = z;
    this.groundY = sample.height;
    this.waterY = sample.waterLevel;
    this.inWater = sample.waterLevel !== null && sample.height < sample.waterLevel - 0.15;
    this.globalY = surfaceY + EYE_HEIGHT;
    this.verticalVel = 0;
    this.isGrounded = true;
    this.yaw = yaw;
    this.pitch = pitch;
    this.walkBobPhase = 0;
    this.horizontalSpeed = 0;
  }

  public getHeadingDeg(): number {
    const raw = ((-this.yaw * 180) / Math.PI) % 360;
    return (raw + 360) % 360;
  }

  public update(
    dt: number,
    seedHash: number,
    camera: THREE.PerspectiveCamera,
    originX: number,
    originZ: number,
    shakeX: number,
    shakeY: number,
  ): void {
    this.lastLookDeltaYaw = 0;
    this.lastLookDeltaPitch = 0;

    if (!this.enabled) return;

    const kbForward =
      (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0) -
      (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0);
    const kbStrafe =
      (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0) -
      (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0);

    const forwardInput = THREE.MathUtils.clamp(kbForward + this.touchMoveZ, -1, 1);
    const strafeInput = THREE.MathUtils.clamp(kbStrafe + this.touchMoveX, -1, 1);

    const isMoving = Math.abs(forwardInput) > 0.01 || Math.abs(strafeInput) > 0.01;
    this.isMoving = isMoving;
    this.sprinting =
      isMoving && (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.touchSprint);

    // Right-click OR Touch Action button channels the wizard's lightning attack
    this.wantsCast = this.rightMouseHeld || this.touchAction;

    const targetSpeed = this.inWater
      ? SWIM_SPEED * (this.sprinting ? 1.35 : 1)
      : this.sprinting
        ? SPRINT_SPEED
        : WALK_SPEED;

    let vx = 0;
    let vz = 0;
    if (isMoving) {
      const len = Math.hypot(forwardInput, strafeInput);
      const nf = forwardInput / (len > 1 ? len : 1);
      const ns = strafeInput / (len > 1 ? len : 1);
      const sinY = Math.sin(this.yaw);
      const cosY = Math.cos(this.yaw);
      vx = (-sinY * nf + cosY * ns) * targetSpeed;
      vz = (-cosY * nf - sinY * ns) * targetSpeed;
    }

    this.horizontalSpeed = THREE.MathUtils.damp(
      this.horizontalSpeed,
      isMoving ? targetSpeed : 0,
      11,
      dt,
    );

    const moveScale = this.horizontalSpeed / (targetSpeed || 1);
    if (isMoving) {
      this.globalX += vx * moveScale * dt;
      this.globalZ += vz * moveScale * dt;
    }

    // Sample terrain beneath player in global coordinates
    const sample = sampleTerrainFull(this.globalX, this.globalZ, seedHash);
    this.groundY = sample.height;
    this.waterY = sample.waterLevel;

    const surfaceWater = sample.waterLevel ?? SEA_LEVEL;
    const standingFloor =
      sample.waterLevel !== null && sample.height < surfaceWater - 1.15
        ? surfaceWater - 0.55
        : sample.height;

    this.inWater = sample.waterLevel !== null && sample.height < surfaceWater - 0.25;

    const targetEyeY = standingFloor + EYE_HEIGHT;

    if (this.keys.has('Space') && (this.isGrounded || this.inWater)) {
      this.verticalVel = this.inWater ? JUMP_VELOCITY * 0.7 : JUMP_VELOCITY;
      this.isGrounded = false;
    }

    if (!this.isGrounded) {
      this.verticalVel -= GRAVITY * dt;
      this.globalY += this.verticalVel * dt;
      if (this.globalY <= targetEyeY) {
        this.globalY = targetEyeY;
        this.verticalVel = 0;
        this.isGrounded = true;
      }
    } else {
      const followRate = this.sprinting ? 14 : 11;
      this.globalY = THREE.MathUtils.damp(this.globalY, targetEyeY, followRate, dt);
      if (this.globalY < sample.height + 0.95) {
        this.globalY = sample.height + 0.95;
      }
    }

    // Subtle organic head bob & footstep trigger
    let bobOffset = 0;
    if (isMoving && this.isGrounded) {
      const freq = this.inWater ? 5.2 : this.sprinting ? 11.5 : 8.2;
      const amp = this.inWater ? 0.05 : this.sprinting ? 0.09 : 0.05;
      this.walkBobPhase += dt * freq;
      bobOffset = Math.sin(this.walkBobPhase) * amp;

      this.stepAccum += dt * (this.sprinting ? 2.8 : this.inWater ? 1.45 : 1.9);
      if (this.stepAccum >= 1) {
        this.stepAccum -= 1;
        this.onFootstepCb?.(this.inWater, this.sprinting ? 1 : 0.55);
      }
    } else {
      this.walkBobPhase = THREE.MathUtils.damp(this.walkBobPhase, 0, 8, dt);
    }

    const targetFov = this.sprinting ? 67 : 62;
    if (Math.abs(camera.fov - targetFov) > 0.04) {
      camera.fov = THREE.MathUtils.damp(camera.fov, targetFov, 7, dt);
      camera.updateProjectionMatrix();
    }

    camera.position.set(
      this.globalX - originX + shakeX,
      this.globalY + bobOffset + shakeY,
      this.globalZ - originZ,
    );
    camera.rotation.order = 'YXZ';
    camera.rotation.y = this.yaw;
    camera.rotation.x = this.pitch;
    camera.rotation.z = 0;
  }

  private applyLookDelta(dx: number, dy: number, sensitivity = 0.0022): void {
    const dYaw = -dx * sensitivity;
    const dPitch = -dy * sensitivity;
    this.yaw += dYaw;
    this.pitch = THREE.MathUtils.clamp(
      this.pitch + dPitch,
      -Math.PI * 0.46,
      Math.PI * 0.46,
    );
    this.lastLookDeltaYaw += dYaw;
    this.lastLookDeltaPitch += dPitch;
  }

  private handleKeyDown = (e: KeyboardEvent): void => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;

    if (
      e.code === 'Space' ||
      e.code === 'ArrowUp' ||
      e.code === 'ArrowDown' ||
      e.code === 'ArrowLeft' ||
      e.code === 'ArrowRight'
    ) {
      if (this.enabled) e.preventDefault();
    }
    this.keys.add(e.code);
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private handleBlur = (): void => {
    this.keys.clear();
    this.dragging = false;
    this.rightMouseHeld = false;
    this.touchAction = false;
    this.touchSprint = false;
    this.touchMoveX = 0;
    this.touchMoveZ = 0;
    this.touchLookId = null;
  };

  private handlePointerLockChange = (): void => {
    const locked = document.pointerLockElement === this.domElement;
    this.pointerLocked = locked;
    this.onPointerLockChangeCb?.(locked);
  };

  private handleContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
  };

  private handleMouseDown = (e: MouseEvent): void => {
    if (!this.enabled) return;

    if (e.button === 2) {
      // Right-click casts lightning immediately
      e.preventDefault();
      this.rightMouseHeld = true;
      return;
    }

    if (e.button === 0 && !this.pointerLocked) {
      this.dragging = true;
      this.lastDragX = e.clientX;
      this.lastDragY = e.clientY;
      this.requestPointerLock();
    }
  };

  private handleMouseUp = (e: MouseEvent): void => {
    if (e.button === 2) {
      this.rightMouseHeld = false;
    }
    if (e.button === 0) {
      this.dragging = false;
    }
  };

  private handleMouseMove = (e: MouseEvent): void => {
    if (!this.enabled) return;
    if (this.pointerLocked) {
      this.applyLookDelta(e.movementX, e.movementY);
    } else if (this.dragging) {
      const dx = e.clientX - this.lastDragX;
      const dy = e.clientY - this.lastDragY;
      this.lastDragX = e.clientX;
      this.lastDragY = e.clientY;
      this.applyLookDelta(dx, dy);
    }
  };

  // Single-finger drag on canvas looks around on touch screens
  private handleTouchStart = (e: TouchEvent): void => {
    if (!this.enabled) return;
    if (this.touchLookId !== null) return;
    const t = e.changedTouches[0];
    if (!t) return;
    this.touchLookId = t.identifier;
    this.lastTouchLookX = t.clientX;
    this.lastTouchLookY = t.clientY;
  };

  private handleTouchMove = (e: TouchEvent): void => {
    if (!this.enabled || this.touchLookId === null) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      if (t.identifier === this.touchLookId) {
        e.preventDefault();
        const dx = t.clientX - this.lastTouchLookX;
        const dy = t.clientY - this.lastTouchLookY;
        this.lastTouchLookX = t.clientX;
        this.lastTouchLookY = t.clientY;
        this.applyLookDelta(dx, dy, 0.0046);
        break;
      }
    }
  };

  private handleTouchEnd = (e: TouchEvent): void => {
    if (this.touchLookId === null) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i].identifier === this.touchLookId) {
        this.touchLookId = null;
        break;
      }
    }
  };
}
