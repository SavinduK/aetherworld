import * as THREE from 'three';
import { getLakesNearBounds } from './lakes';
import { sampleBaseHeightOnly, sampleTerrainFull } from './terrainMath';
import { ChamberFloorResult } from './structures/secretChamber';
import { LakeBasin, SEA_LEVEL, SolidCollider } from './types';

export const EYE_HEIGHT = 1.7;
export const CROUCH_EYE_HEIGHT = 1.08;
export const PLAYER_RADIUS = 0.42;

const WALK_SPEED = 8.4;
const CROUCH_SPEED_MULT = 0.52;
const SPRINT_SPEED = 18.8;
const SWIM_SPEED = 5.6;
const JUMP_VELOCITY = 8.2;
const RUN_JUMP_VELOCITY = 9.0;
const GRAVITY = 21.0;

/** Walkable slope limit (~48°) with generous sliding start (~52°) so modest hills never block or stick. */
const MAX_WALK_SLOPE_TAN = Math.tan((48 * Math.PI) / 180);
const MAX_WALK_SLOPE_COS = Math.cos((48 * Math.PI) / 180);
const SLIDE_START_COS = Math.cos((52 * Math.PI) / 180);
const SLOPE_PROBE_EPS = 0.85;

/** Running-jump climb reach & upward scramble assist when pushing into ledges/slopes in mid-air. */
const WALK_CLIMB_REACH = 0.95;
const RUN_CLIMB_REACH = 1.55;
const MAX_CLIMB_SLOPE_COS = Math.cos((68 * Math.PI) / 180);

const SLIDE_ACCEL_SCALE = 0.92;
const SLIDE_MAX_SPEED = 13.5;
const SLIDE_FRICTION = 3.6;
const JUMP_BUFFER_SEC = 0.14;
const COYOTE_TIME_SEC = 0.14;

interface SlopeSample {
  height: number;
  waterLevel: number | null;
  dhdx: number;
  dhdz: number;
  gradMag: number;
  normalY: number;
}

/**
 * Sample terrain height, water level, and local surface gradient/normal in one call
 * using a precomputed chunk-local lake list.
 */
function sampleSlopePlane(
  x: number,
  z: number,
  seedHash: number,
  lakes: readonly LakeBasin[],
  out: SlopeSample,
): void {
  const center = sampleTerrainFull(x, z, seedHash, lakes);
  const hL = sampleTerrainFull(x - SLOPE_PROBE_EPS, z, seedHash, lakes).height;
  const hR = sampleTerrainFull(x + SLOPE_PROBE_EPS, z, seedHash, lakes).height;
  const hD = sampleTerrainFull(x, z - SLOPE_PROBE_EPS, seedHash, lakes).height;
  const hU = sampleTerrainFull(x, z + SLOPE_PROBE_EPS, seedHash, lakes).height;

  const dhdx = (hR - hL) / (2 * SLOPE_PROBE_EPS);
  const dhdz = (hU - hD) / (2 * SLOPE_PROBE_EPS);
  const gradMag = Math.hypot(dhdx, dhdz);
  const normalY = 1 / Math.sqrt(gradMag * gradMag + 1);

  out.height = center.height;
  out.waterLevel = center.waterLevel;
  out.dhdx = dhdx;
  out.dhdz = dhdz;
  out.gradMag = gradMag;
  out.normalY = normalY;
}

/**
 * Remove the uphill horizontal velocity component along a slope gradient so the
 * player slides smoothly along steep cliff contours instead of sticking.
 */
function stripUphillComponent(
  vx: number,
  vz: number,
  dhdx: number,
  dhdz: number,
  gradMag: number,
): [number, number] {
  if (gradMag < 1e-4) return [vx, vz];
  const gx = dhdx / gradMag;
  const gz = dhdz / gradMag;
  const uphill = vx * gx + vz * gz;
  if (uphill <= 0) return [vx, vz];
  return [vx - gx * uphill, vz - gz * uphill];
}

/**
 * First-person wizard controller supporting:
 *  - Pointer-lock mouse look (plus smooth click/touch drag-look fallback)
 *  - Keyboard WASD / Arrows + Shift sprint + Space jump
 *  - Touch controls: directional arrows, sprint button, jump button, action button
 *  - Right-click hold (or touch Action button) to channel lightning attack
 *  - Slope limit (> 45°): blocks walking uphill, slides along contours, slides down steep ground
 *  - Gravity and grounded-only jumping (jumping cannot climb steep cliffs)
 *  - Solid circle collision against tree trunks, cacti, and rocks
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
  public crouching = false;
  public isMoving = false;
  public isGrounded = true;
  public isSliding = false;
  public pointerLocked = false;
  public wantsCast = false;
  public wantsBlock = false;

  public yaw = 0;
  public pitch = -0.05;
  public lastLookDeltaYaw = 0;
  public lastLookDeltaPitch = 0;

  private verticalVel = 0;
  private slideVelX = 0;
  private slideVelZ = 0;
  private jumpBufferTimer = 0;
  private coyoteTimer = 0;
  private jumpWasSprinting = false;
  private slowTimer = 0;
  private slowMult = 1.0;

  private walkBobPhase = 0;
  private horizontalSpeed = 0;
  private stepAccum = 0;

  private readonly keys = new Set<string>();
  private touchMoveX = 0;
  private touchMoveZ = 0;
  private currentEyeHeight = EYE_HEIGHT;
  private touchCrouch = false;
  private crouchToggled = false;
  private touchSprint = false;
  private touchJumpHeld = false;
  private touchAction = false;
  private touchBlock = false;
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

  // Scratch slope samples to avoid per-frame allocations
  private readonly _curSlope: SlopeSample = { height: 0, waterLevel: null, dhdx: 0, dhdz: 0, gradMag: 0, normalY: 1 };
  private readonly _candSlope: SlopeSample = { height: 0, waterLevel: null, dhdx: 0, dhdz: 0, gradMag: 0, normalY: 1 };
  private readonly _finalSlope: SlopeSample = { height: 0, waterLevel: null, dhdx: 0, dhdz: 0, gradMag: 0, normalY: 1 };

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

  public setTouchJump(active: boolean): void {
    if (active && !this.touchJumpHeld) {
      this.jumpBufferTimer = JUMP_BUFFER_SEC;
    }
    this.touchJumpHeld = active;
  }

  public setTouchAction(active: boolean): void {
    this.touchAction = active;
  }

  public setTouchBlock(active: boolean): void {
    this.touchBlock = active;
  }

  public setTouchCrouch(active: boolean): void {
    this.touchCrouch = active;
    this.crouching = this.crouchToggled || this.touchCrouch;
  }

  public toggleCrouch(): void {
    this.crouchToggled = !this.crouchToggled;
    this.crouching = this.crouchToggled || this.touchCrouch;
  }

  public getFeetY(): number {
    return this.globalY - this.currentEyeHeight;
  }

  public applySlow(duration: number, mult = 0.55): void {
    this.slowTimer = Math.max(this.slowTimer, duration);
    this.slowMult = Math.min(this.slowMult, mult);
  }

  public applyKnockback(dirX: number, dirZ: number, strength: number, lift = 5.2): void {
    const len = Math.hypot(dirX, dirZ) || 1;
    this.slideVelX += (dirX / len) * strength;
    this.slideVelZ += (dirZ / len) * strength;
    if (this.isGrounded && lift > 0) {
      this.verticalVel = Math.max(this.verticalVel, lift);
      this.isGrounded = false;
    }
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
      this.touchCrouch = false;
      this.touchJumpHeld = false;
      this.touchAction = false;
      this.touchBlock = false;
      this.touchMoveX = 0;
      this.touchMoveZ = 0;
      this.touchLookId = null;
      this.jumpBufferTimer = 0;
      this.sprinting = false;
      this.crouching = this.crouchToggled;
      this.isMoving = false;
      this.wantsCast = false;
      this.wantsBlock = false;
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

  public teleport(
    x: number,
    z: number,
    seedHash: number,
    yaw = 0,
    pitch = -0.05,
    overrideFloorY?: number,
  ): void {
    const sample = sampleTerrainFull(x, z, seedHash);
    const surfaceY =
      overrideFloorY !== undefined
        ? overrideFloorY
        : Math.max(sample.height, sample.waterLevel ?? SEA_LEVEL);
    this.globalX = x;
    this.globalZ = z;
    this.groundY = overrideFloorY !== undefined ? overrideFloorY : sample.height;
    this.waterY = overrideFloorY !== undefined ? null : sample.waterLevel;
    this.inWater =
      overrideFloorY === undefined &&
      sample.waterLevel !== null &&
      sample.height < sample.waterLevel - 0.15;
    this.crouchToggled = false;
    this.crouching = this.touchCrouch;
    this.currentEyeHeight = this.crouching ? CROUCH_EYE_HEIGHT : EYE_HEIGHT;
    this.globalY = surfaceY + this.currentEyeHeight;
    this.verticalVel = 0;
    this.slideVelX = 0;
    this.slideVelZ = 0;
    this.jumpBufferTimer = 0;
    this.coyoteTimer = 0;
    this.jumpWasSprinting = false;
    this.slowTimer = 0;
    this.slowMult = 1.0;
    this.isGrounded = true;
    this.isSliding = false;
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
    colliders?: readonly SolidCollider[],
    colliderCount = 0,
    getSupportFloorY?: (gx: number, gz: number, feetY: number) => number | null,
    getChamberFloor?: (gx: number, gz: number, feetY: number, radius: number) => ChamberFloorResult | null,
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

    const hasMoveInput = Math.abs(forwardInput) > 0.01 || Math.abs(strafeInput) > 0.01;
    this.isMoving = hasMoveInput;
    this.crouching = this.crouchToggled || this.touchCrouch;
    const prevEyeHeight = this.currentEyeHeight;
    const targetEyeHeight = this.crouching ? CROUCH_EYE_HEIGHT : EYE_HEIGHT;
    this.currentEyeHeight = THREE.MathUtils.damp(this.currentEyeHeight, targetEyeHeight, 10, dt);
    this.globalY += this.currentEyeHeight - prevEyeHeight;

    const sprintHeld =
      this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.touchSprint;
    this.sprinting = hasMoveInput && sprintHeld && !this.crouching;

    // Right-click OR Touch Action button channels the wizard's lightning attack
    this.wantsCast = this.rightMouseHeld || this.touchAction;
    // Q OR Touch Shield button raises the yellow arcane Shield Spell (Off Hand)
    this.wantsBlock = this.keys.has('KeyQ') || this.touchBlock;

    // Fetch local lakes once per physics step so slope probes stay fast & consistent
    const probePad = 14;
    const lakes = getLakesNearBounds(
      this.globalX - probePad,
      this.globalX + probePad,
      this.globalZ - probePad,
      this.globalZ + probePad,
      seedHash,
      sampleBaseHeightOnly,
    );

    sampleSlopePlane(this.globalX, this.globalZ, seedHash, lakes, this._curSlope);

    const curSurfaceWater = this._curSlope.waterLevel ?? SEA_LEVEL;
    let curFloor =
      this._curSlope.waterLevel !== null && this._curSlope.height < curSurfaceWater - 1.15
        ? curSurfaceWater - 0.55
        : this._curSlope.height;
    const feetY = this.globalY - this.currentEyeHeight;
    const curChamber = getChamberFloor
      ? getChamberFloor(this.globalX, this.globalZ, feetY, PLAYER_RADIUS)
      : null;
    const curSupportY = getSupportFloorY ? getSupportFloorY(this.globalX, this.globalZ, feetY) : null;
    const onSupportNow =
      curChamber !== null ||
      (curSupportY !== null && curSupportY >= curFloor - 0.05);
    if (curChamber) {
      curFloor = curChamber.floorY;
    } else if (onSupportNow && curSupportY !== null) {
      curFloor = curSupportY;
    }

    const onSteepNow =
      !this.inWater &&
      !onSupportNow &&
      this._curSlope.normalY < SLIDE_START_COS &&
      feetY <= this._curSlope.height + 0.35;

    if (this.slowTimer > 0) {
      this.slowTimer = Math.max(0, this.slowTimer - dt);
      if (this.slowTimer <= 0) {
        this.slowMult = 1.0;
      }
    }

    // Compute desired horizontal velocity from input
    const baseSpeed = this.inWater
      ? SWIM_SPEED * (this.sprinting ? 1.35 : 1)
      : this.sprinting
        ? SPRINT_SPEED
        : WALK_SPEED;
    const crouchMult = this.crouching ? CROUCH_SPEED_MULT : 1.0;
    const targetSpeed = baseSpeed * crouchMult * (this.slowTimer > 0 ? this.slowMult : 1.0);

    let moveVx = 0;
    let moveVz = 0;
    if (hasMoveInput) {
      const len = Math.hypot(forwardInput, strafeInput);
      const nf = forwardInput / (len > 1 ? len : 1);
      const ns = strafeInput / (len > 1 ? len : 1);
      const sinY = Math.sin(this.yaw);
      const cosY = Math.cos(this.yaw);
      moveVx = (-sinY * nf + cosY * ns) * targetSpeed;
      moveVz = (-cosY * nf - sinY * ns) * targetSpeed;
    }

    this.horizontalSpeed = THREE.MathUtils.damp(
      this.horizontalSpeed,
      hasMoveInput ? targetSpeed : 0,
      11,
      dt,
    );
    const moveScale = this.horizontalSpeed / (targetSpeed || 1);
    moveVx *= moveScale;
    moveVz *= moveScale;

    // Steep-ground downhill sliding acceleration (only on genuinely steep cliffs > 52°)
    if (onSteepNow && this._curSlope.gradMag > 1e-4) {
      this.isSliding = true;
      this.isGrounded = false;
      const gx = this._curSlope.dhdx / this._curSlope.gradMag;
      const gz = this._curSlope.dhdz / this._curSlope.gradMag;
      const sinSlope = this._curSlope.gradMag * this._curSlope.normalY;
      const slideAccel = GRAVITY * sinSlope * SLIDE_ACCEL_SCALE;
      this.slideVelX += -gx * slideAccel * dt;
      this.slideVelZ += -gz * slideAccel * dt;

      const sMag = Math.hypot(this.slideVelX, this.slideVelZ);
      if (sMag > SLIDE_MAX_SPEED) {
        const k = SLIDE_MAX_SPEED / sMag;
        this.slideVelX *= k;
        this.slideVelZ *= k;
      }

      // Block uphill player input while sliding; allow smooth sideways steering along the cliff contour
      [moveVx, moveVz] = stripUphillComponent(
        moveVx,
        moveVz,
        this._curSlope.dhdx,
        this._curSlope.dhdz,
        this._curSlope.gradMag,
      );
      moveVx *= 0.80;
      moveVz *= 0.80;
    } else {
      this.isSliding = false;
      const damp = Math.exp(-SLIDE_FRICTION * 2.8 * dt);
      this.slideVelX *= damp;
      this.slideVelZ *= damp;
      if (Math.hypot(this.slideVelX, this.slideVelZ) < 0.05) {
        this.slideVelX = 0;
        this.slideVelZ = 0;
      }
    }

    let vx = moveVx + this.slideVelX;
    let vz = moveVz + this.slideVelZ;

    // Candidate horizontal step + slope contour sliding + airborne run-jump climbing
    let candX = this.globalX + vx * dt;
    let candZ = this.globalZ + vz * dt;
    const stepDist = Math.hypot(candX - this.globalX, candZ - this.globalZ);
    let jumpClimbAssist = false;

    if (stepDist > 1e-5) {
      sampleSlopePlane(candX, candZ, seedHash, lakes, this._candSlope);
      const candSupportY = getSupportFloorY ? getSupportFloorY(candX, candZ, feetY) : null;
      const movingOnSupport = onSupportNow || (candSupportY !== null && candSupportY >= this._candSlope.height - 0.15);

      if (!movingOnSupport) {
        const isCandSteep = this._candSlope.normalY < MAX_WALK_SLOPE_COS;
        const rise = this._candSlope.height - this._curSlope.height;
        // Small allowance prevents natural hill undulations or ripples from blocking normal walking
        const chordSteep = rise > stepDist * MAX_WALK_SLOPE_TAN + 0.14;
        const goingUphill =
          vx * this._candSlope.dhdx + vz * this._candSlope.dhdz > 0 ||
          vx * this._curSlope.dhdx + vz * this._curSlope.dhdz > 0;

        // While airborne (jumping while running), allow climbing steeper slopes & ledges within reach!
        const climbActive = !this.isGrounded && hasMoveInput && goingUphill;
        const climbReach = (this.sprinting || this.jumpWasSprinting) ? RUN_CLIMB_REACH : WALK_CLIMB_REACH;
        const canJumpClimb =
          climbActive &&
          this._candSlope.normalY >= MAX_CLIMB_SLOPE_COS &&
          feetY + climbReach >= this._candSlope.height;

        if (canJumpClimb && (isCandSteep || chordSteep)) {
          // Scramble smoothly up the surface while retaining forward jump momentum
          jumpClimbAssist = true;
        } else if (
          ((isCandSteep && goingUphill) || chordSteep) &&
          (this.isGrounded || (!this.isGrounded && feetY <= this._candSlope.height + 0.45 && this._candSlope.normalY < MAX_CLIMB_SLOPE_COS))
        ) {
          // Slide cleanly along truly steep cliff faces (> 48° grounded, or sheer > 68° walls airborne)
          const useCand = this._candSlope.gradMag >= this._curSlope.gradMag;
          const dhdx = useCand ? this._candSlope.dhdx : this._curSlope.dhdx;
          const dhdz = useCand ? this._candSlope.dhdz : this._curSlope.dhdz;
          const gradMag = useCand ? this._candSlope.gradMag : this._curSlope.gradMag;

          [vx, vz] = stripUphillComponent(vx, vz, dhdx, dhdz, gradMag);
          candX = this.globalX + vx * dt;
          candZ = this.globalZ + vz * dt;

          sampleSlopePlane(candX, candZ, seedHash, lakes, this._candSlope);
          const slidRise = this._candSlope.height - this._curSlope.height;
          const slidDist = Math.hypot(candX - this.globalX, candZ - this.globalZ);
          if (slidDist > 1e-5 && slidRise > slidDist * MAX_WALK_SLOPE_TAN + 0.14) {
            const [vx2, vz2] = stripUphillComponent(
              vx,
              vz,
              this._candSlope.dhdx,
              this._candSlope.dhdz,
              this._candSlope.gradMag,
            );
            const tx = this.globalX + vx2 * dt;
            const tz = this.globalZ + vz2 * dt;
            const tH = sampleTerrainFull(tx, tz, seedHash, lakes).height;
            const tDist = Math.hypot(tx - this.globalX, tz - this.globalZ);
            if (tDist > 1e-5 && tH - this._curSlope.height <= tDist * MAX_WALK_SLOPE_TAN + 0.14) {
              candX = tx;
              candZ = tz;
              vx = vx2;
              vz = vz2;
            } else {
              candX = this.globalX;
              candZ = this.globalZ;
              vx = 0;
              vz = 0;
            }
          }
        }
      }
    }

    // Solid circle-vs-circle resolution against tree trunks, cacti, and rocks (2 solver passes)
    if (colliders && colliderCount > 0) {
      const pFeetY = feetY;
      for (let pass = 0; pass < 2; pass++) {
        for (let i = 0; i < colliderCount; i++) {
          const c = colliders[i];
          // Allow stepping/jumping onto the top of rocks and passing above short stumps
          const stepClearance = c.kind === 'rock' ? 0.62 : 0.0;
          if (pFeetY >= c.baseY + c.height - stepClearance) continue;
          const dx = candX - c.x;
          const dz = candZ - c.z;
          const minDist = PLAYER_RADIUS + c.radius;
          const dSq = dx * dx + dz * dz;
          if (dSq >= minDist * minDist) continue;

          if (dSq > 1e-8) {
            const dist = Math.sqrt(dSq);
            const nx = dx / dist;
            const nz = dz / dist;
            const push = minDist - dist;
            candX += nx * push;
            candZ += nz * push;

            // Cancel slide velocity heading into the trunk so you wrap cleanly around it
            const vn = this.slideVelX * nx + this.slideVelZ * nz;
            if (vn < 0) {
              this.slideVelX -= nx * vn;
              this.slideVelZ -= nz * vn;
            }
          } else {
            // Exact center overlap fallback: push along player back vector
            candX += Math.sin(this.yaw) * minDist;
            candZ += Math.cos(this.yaw) * minDist;
          }
        }
      }

      // Guard: trunk push-out must never snap the player through a sheer vertical cliff
      if (!onSupportNow && !jumpClimbAssist) {
        const postH = sampleTerrainFull(candX, candZ, seedHash, lakes).height;
        const postDist = Math.hypot(candX - this.globalX, candZ - this.globalZ);
        if (postDist > 0.01 && postH - curFloor > Math.max(0.75, postDist * MAX_WALK_SLOPE_TAN * 1.25)) {
          candX = this.globalX;
          candZ = this.globalZ;
        }
      }
    }

    // Enforce underground staircase & secret chamber wall containment cleanly
    const candChamber = getChamberFloor
      ? getChamberFloor(candX, candZ, feetY, PLAYER_RADIUS)
      : null;
    if (candChamber && candChamber.didClamp) {
      candX = candChamber.clampedX;
      candZ = candChamber.clampedZ;
    }

    this.globalX = candX;
    this.globalZ = candZ;

    // Sample final terrain beneath player in global coordinates
    sampleSlopePlane(this.globalX, this.globalZ, seedHash, lakes, this._finalSlope);
    this.groundY = this._finalSlope.height;
    this.waterY = this._finalSlope.waterLevel;

    const surfaceWater = this._finalSlope.waterLevel ?? SEA_LEVEL;
    let standingFloor =
      this._finalSlope.waterLevel !== null && this._finalSlope.height < surfaceWater - 1.15
        ? surfaceWater - 0.55
        : this._finalSlope.height;

    const finalChamber = getChamberFloor
      ? getChamberFloor(this.globalX, this.globalZ, feetY, PLAYER_RADIUS)
      : null;

    let onStone = false;
    if (finalChamber && finalChamber.forceFloor) {
      standingFloor = finalChamber.floorY;
      this.groundY = finalChamber.floorY;
      onStone = true;
    } else if (getSupportFloorY) {
      const stoneTopY = getSupportFloorY(this.globalX, this.globalZ, feetY);
      if (stoneTopY !== null && stoneTopY > standingFloor) {
        standingFloor = stoneTopY;
        onStone = true;
      }
    }

    this.inWater =
      !onStone &&
      this._finalSlope.waterLevel !== null &&
      this._finalSlope.height < surfaceWater - 0.25;
    const steepUnderfoot =
      !onStone && !this.inWater && this._finalSlope.normalY < SLIDE_START_COS;

    const targetEyeY = standingFloor + this.currentEyeHeight;

    // Advance jump buffer & coyote time for crisp jumping while running up slopes
    if (this.jumpBufferTimer > 0) {
      this.jumpBufferTimer = Math.max(0, this.jumpBufferTimer - dt);
    }
    if (this.isGrounded && !steepUnderfoot) {
      this.coyoteTimer = COYOTE_TIME_SEC;
    } else if (this.coyoteTimer > 0) {
      this.coyoteTimer = Math.max(0, this.coyoteTimer - dt);
    }

    // Jump when grounded, within brief coyote time, or in water (also allow scramble jump off slope lip while running)
    const canJumpNow =
      this.isGrounded ||
      this.coyoteTimer > 0 ||
      this.inWater ||
      (this.sprinting && feetY <= standingFloor + 0.55 && this._finalSlope.normalY >= MAX_CLIMB_SLOPE_COS);

    if (this.jumpBufferTimer > 0 && canJumpNow) {
      this.verticalVel = this.inWater
        ? JUMP_VELOCITY * 0.72
        : this.sprinting
          ? RUN_JUMP_VELOCITY
          : JUMP_VELOCITY;
      this.jumpWasSprinting = this.sprinting;
      this.isGrounded = false;
      this.isSliding = false;
      this.coyoteTimer = 0;
      this.jumpBufferTimer = 0;
    }

    // Gentle upward scramble boost when running & jumping into a climbable slope/ledge
    if (jumpClimbAssist && !this.isGrounded) {
      const climbLift = (this.sprinting || this.jumpWasSprinting) ? 5.8 : 4.2;
      if (this.verticalVel < climbLift) {
        this.verticalVel = climbLift;
      }
    }

    // Gravity & ground landing
    if (!this.isGrounded) {
      this.verticalVel -= GRAVITY * dt;
      this.globalY += this.verticalVel * dt;

      if (this.globalY <= targetEyeY) {
        this.globalY = targetEyeY;
        if (steepUnderfoot && !(this.sprinting && hasMoveInput)) {
          // Slide on sheer slopes (> 52°) unless actively running up via climb
          this.verticalVel = 0;
          this.isGrounded = false;
          this.isSliding = true;
        } else {
          this.verticalVel = 0;
          this.isGrounded = true;
          this.isSliding = false;
          this.jumpWasSprinting = false;
        }
      }
    } else if (steepUnderfoot && !(this.sprinting && hasMoveInput)) {
      this.isGrounded = false;
      this.isSliding = true;
      this.verticalVel = 0;
      this.globalY = THREE.MathUtils.damp(this.globalY, targetEyeY, 16, dt);
    } else {
      // Snap cleanly if walking off a sharp ledge so gravity takes over naturally
      if (this.globalY - targetEyeY > 0.75) {
        this.isGrounded = false;
        this.verticalVel = 0;
      } else {
        const followRate = this.sprinting ? 16 : 12;
        this.globalY = THREE.MathUtils.damp(this.globalY, targetEyeY, followRate, dt);
      }
      if (this.globalY < standingFloor + 0.72) {
        this.globalY = standingFloor + 0.72;
      }
    }

    // Subtle organic head bob & footstep trigger (only while grounded and not sliding)
    let bobOffset = 0;
    if (hasMoveInput && this.isGrounded && !this.isSliding) {
      const freq = this.inWater ? 5.2 : this.sprinting ? 11.5 : this.crouching ? 5.8 : 8.2;
      const amp = this.inWater ? 0.05 : this.sprinting ? 0.09 : this.crouching ? 0.024 : 0.05;
      this.walkBobPhase += dt * freq;
      bobOffset = Math.sin(this.walkBobPhase) * amp;

      this.stepAccum += dt * (this.sprinting ? 2.8 : this.inWater ? 1.45 : this.crouching ? 1.15 : 1.9);
      if (this.stepAccum >= 1) {
        this.stepAccum -= 1;
        this.onFootstepCb?.(this.inWater, this.sprinting ? 1 : this.crouching ? 0.22 : 0.55);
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

    if (e.code === 'Space' && !e.repeat && this.enabled) {
      this.jumpBufferTimer = JUMP_BUFFER_SEC;
    }
    if (e.code === 'KeyC' && !e.repeat && this.enabled) {
      this.toggleCrouch();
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
    this.touchBlock = false;
    this.touchSprint = false;
    this.touchJumpHeld = false;
    this.touchMoveX = 0;
    this.touchMoveZ = 0;
    this.touchLookId = null;
    this.jumpBufferTimer = 0;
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
