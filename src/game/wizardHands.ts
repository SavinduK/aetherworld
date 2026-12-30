import * as THREE from 'three';

export interface HandRigParts {
  root: THREE.Group;
  wrist: THREE.Group;
  /** Attachment point for future inventory items (wands, staves, runes, potions). */
  equipSocket: THREE.Object3D;
  /** Origin point of lightning arcs emerging from the palm center. */
  palmOrigin: THREE.Object3D;
  fingers: THREE.Group[];
  thumb: THREE.Group;
  sigilRing: THREE.Mesh;
  sigilMat: THREE.MeshStandardMaterial;
}

/**
 * First-person low-poly storybook wizard hands rig.
 * Dynamically frames both hands and gold-trimmed sleeves cleanly inside the lower-left
 * and lower-right corners (compact silhouette occupying well under a quarter of the screen
 * on both desktop and mobile viewports).
 */
export class WizardHands {
  public readonly root: THREE.Group;
  public readonly leftHand: HandRigParts;
  public readonly rightHand: HandRigParts;
  public readonly leftEquipSocket: THREE.Object3D;
  public readonly rightEquipSocket: THREE.Object3D;

  private readonly skinMat: THREE.MeshStandardMaterial;
  private readonly skinShadeMat: THREE.MeshStandardMaterial;
  private readonly geometries: THREE.BufferGeometry[] = [];

  private leftSpellBlend = 0;
  private rightCastBlend = 0;
  private swayTime = 0;
  private bobX = 0;
  private bobY = 0;
  private lookLagX = 0;
  private lookLagY = 0;
  private swingTimer = 0;
  private heldVisualKind: 'none' | 'log' | 'flint_knife' | 'flint_axe' = 'none';
  private heldLogGroup!: THREE.Group;
  private heldKnifeGroup!: THREE.Group;
  private heldAxeGroup!: THREE.Group;
  private readonly extraMats: THREE.Material[] = [];

  private readonly _worldPos = new THREE.Vector3();

  constructor() {
    this.root = new THREE.Group();
    this.root.name = 'WizardFirstPersonHands';

    // Crisp storybook low-poly hand materials with warm sunlit contrast
    this.skinMat = new THREE.MeshStandardMaterial({
      color: '#e5b28b',
      roughness: 0.72,
      metalness: 0.0,
      flatShading: true,
    });
    this.skinShadeMat = new THREE.MeshStandardMaterial({
      color: '#d49d78',
      roughness: 0.74,
      metalness: 0.0,
      flatShading: true,
    });

    this.leftHand = this.buildHand(-1);
    this.rightHand = this.buildHand(1);

    this.leftEquipSocket = this.leftHand.equipSocket;
    this.rightEquipSocket = this.rightHand.equipSocket;

    this.root.add(this.leftHand.root);
    this.root.add(this.rightHand.root);
    this.buildMainHandProps();
  }

  private buildMainHandProps(): void {
    const barkMat = new THREE.MeshStandardMaterial({ color: '#7d5636', roughness: 0.92, flatShading: true });
    const woodEndMat = new THREE.MeshStandardMaterial({ color: '#c49d70', roughness: 0.88, flatShading: true });
    const handleMat = new THREE.MeshStandardMaterial({ color: '#8f653c', roughness: 0.84, flatShading: true });
    const lashMat = new THREE.MeshStandardMaterial({ color: '#4d3624', roughness: 0.9, flatShading: true });
    const flintMat = new THREE.MeshStandardMaterial({ color: '#6b7480', roughness: 0.42, metalness: 0.15, flatShading: true });
    this.extraMats.push(barkMat, woodEndMat, handleMat, lashMat, flintMat);

    // 1. Carried Wood Log (heavy, chunky silhouette across lower-right main hand)
    const logGroup = new THREE.Group();
    const logCylGeo = this.trackGeo(new THREE.CylinderGeometry(0.052, 0.058, 0.34, 8));
    const logCapGeo = this.trackGeo(new THREE.CylinderGeometry(0.044, 0.044, 0.008, 8));
    const logBody = new THREE.Mesh(logCylGeo, barkMat);
    logGroup.add(logBody);
    const capTop = new THREE.Mesh(logCapGeo, woodEndMat);
    capTop.position.y = 0.17;
    logGroup.add(capTop);
    const capBot = new THREE.Mesh(logCapGeo, woodEndMat);
    capBot.position.y = -0.17;
    logGroup.add(capBot);
    logGroup.position.set(-0.02, 0.04, -0.02);
    logGroup.rotation.set(0.35, 0.25, 1.05);
    logGroup.visible = false;
    this.rightEquipSocket.add(logGroup);
    this.heldLogGroup = logGroup;

    // 2. Flint Knife
    const knifeGroup = new THREE.Group();
    const kHandleGeo = this.trackGeo(new THREE.CylinderGeometry(0.011, 0.013, 0.11, 6));
    const kBladeGeo = this.trackGeo(new THREE.ConeGeometry(0.019, 0.14, 4));
    kBladeGeo.scale(0.45, 1.0, 1.25);
    const kHandle = new THREE.Mesh(kHandleGeo, handleMat);
    knifeGroup.add(kHandle);
    const kBlade = new THREE.Mesh(kBladeGeo, flintMat);
    kBlade.position.set(0, 0.125, -0.002);
    knifeGroup.add(kBlade);
    knifeGroup.position.set(-0.005, 0.02, -0.02);
    knifeGroup.rotation.set(0.95, 0.15, -0.15);
    knifeGroup.visible = false;
    this.rightEquipSocket.add(knifeGroup);
    this.heldKnifeGroup = knifeGroup;

    // 3. Flint Axe
    const axeGroup = new THREE.Group();
    const aHaftGeo = this.trackGeo(new THREE.CylinderGeometry(0.012, 0.015, 0.28, 6));
    const aLashGeo = this.trackGeo(new THREE.BoxGeometry(0.036, 0.036, 0.036));
    const aHeadGeo = this.trackGeo(new THREE.BoxGeometry(0.028, 0.072, 0.115));
    const aHaft = new THREE.Mesh(aHaftGeo, handleMat);
    aHaft.position.y = 0.06;
    axeGroup.add(aHaft);
    const aLash = new THREE.Mesh(aLashGeo, lashMat);
    aLash.position.y = 0.175;
    axeGroup.add(aLash);
    const aHead = new THREE.Mesh(aHeadGeo, flintMat);
    aHead.position.set(0, 0.175, -0.048);
    aHead.rotation.x = 0.12;
    axeGroup.add(aHead);
    axeGroup.position.set(-0.005, 0.02, -0.02);
    axeGroup.rotation.set(0.92, 0.2, -0.18);
    axeGroup.visible = false;
    this.rightEquipSocket.add(axeGroup);
    this.heldAxeGroup = axeGroup;
  }

  public setMainHandItem(kind: 'none' | 'log' | 'flint_knife' | 'flint_axe'): void {
    this.heldVisualKind = kind;
    this.heldLogGroup.visible = kind === 'log';
    this.heldKnifeGroup.visible = kind === 'flint_knife';
    this.heldAxeGroup.visible = kind === 'flint_axe';
  }

  public triggerToolSwing(): void {
    this.swingTimer = 0.24;
  }

  private trackGeo<T extends THREE.BufferGeometry>(geo: T): T {
    this.geometries.push(geo);
    return geo;
  }

  private buildHand(side: -1 | 1): HandRigParts {
    const handRoot = new THREE.Group();
    handRoot.name = side === -1 ? 'LeftWizardHand' : 'RightWizardHand';

    // Hands-only rig (no arms/sleeves) — wrist sits neatly at the root
    const wrist = new THREE.Group();
    wrist.position.set(0, 0, 0.045);
    handRoot.add(wrist);

    // Tapered faceted wrist bridge
    const wristGeo = this.trackGeo(new THREE.CylinderGeometry(0.024, 0.029, 0.056, 6, 1));
    wristGeo.rotateX(Math.PI / 2);
    const wristMesh = new THREE.Mesh(wristGeo, this.skinShadeMat);
    wristMesh.position.set(0, 0, -0.022);
    wrist.add(wristMesh);

    // Sculpted compact low-poly palm
    const palmGeo = this.trackGeo(new THREE.BoxGeometry(0.054, 0.024, 0.064));
    const palmMesh = new THREE.Mesh(palmGeo, this.skinMat);
    palmMesh.position.set(0, 0.002, -0.066);
    wrist.add(palmMesh);

    // Subtle slender arcane wrist ring (glows gently during cast pulses)
    const sigilMat = new THREE.MeshStandardMaterial({
      color: '#f2ca74',
      emissive: '#47d4ff',
      emissiveIntensity: 0.14,
      roughness: 0.25,
      metalness: 0.85,
      flatShading: true,
    });
    const sigilGeo = this.trackGeo(new THREE.TorusGeometry(0.029, 0.0038, 5, 8));
    const sigilRing = new THREE.Mesh(sigilGeo, sigilMat);
    sigilRing.position.set(0, 0.003, -0.024);
    wrist.add(sigilRing);

    // Four articulated tapered fingers
    const fingers: THREE.Group[] = [];
    const fingerSpecs = [
      { x: -0.019 * side, len1: 0.032, len2: 0.024, w: 0.012, splay: 0.15 * -side },
      { x: -0.006 * side, len1: 0.036, len2: 0.027, w: 0.013, splay: 0.03 * -side },
      { x: 0.007 * side, len1: 0.034, len2: 0.025, w: 0.012, splay: 0.08 * side },
      { x: 0.020 * side, len1: 0.026, len2: 0.020, w: 0.0105, splay: 0.18 * side },
    ];

    for (let i = 0; i < fingerSpecs.length; i++) {
      const spec = fingerSpecs[i];
      const fGroup = new THREE.Group();
      fGroup.position.set(spec.x, 0.003, -0.096);
      fGroup.rotation.y = spec.splay;

      const seg1Geo = this.trackGeo(new THREE.BoxGeometry(spec.w, spec.w * 0.9, spec.len1));
      const seg1 = new THREE.Mesh(seg1Geo, this.skinMat);
      seg1.position.set(0, 0, -spec.len1 * 0.48);
      fGroup.add(seg1);

      const knuckle = new THREE.Group();
      knuckle.position.set(0, 0, -spec.len1 * 0.94);
      knuckle.rotation.x = -0.32;

      const seg2Geo = this.trackGeo(new THREE.BoxGeometry(spec.w * 0.85, spec.w * 0.8, spec.len2));
      const seg2 = new THREE.Mesh(seg2Geo, this.skinShadeMat);
      seg2.position.set(0, 0, -spec.len2 * 0.48);
      knuckle.add(seg2);

      fGroup.add(knuckle);
      wrist.add(fGroup);
      fingers.push(fGroup);
    }

    // Articulated thumb facing inward
    const thumb = new THREE.Group();
    thumb.position.set(-0.029 * side, -0.004, -0.054);
    thumb.rotation.set(-0.18, 0.68 * side, -0.22 * side);

    const tSeg1Geo = this.trackGeo(new THREE.BoxGeometry(0.015, 0.013, 0.030));
    const tSeg1 = new THREE.Mesh(tSeg1Geo, this.skinMat);
    tSeg1.position.set(0, 0, -0.014);
    thumb.add(tSeg1);

    const tTipGeo = this.trackGeo(new THREE.BoxGeometry(0.012, 0.011, 0.022));
    const tTip = new THREE.Mesh(tTipGeo, this.skinShadeMat);
    tTip.position.set(0, 0.003, -0.036);
    tTip.rotation.x = -0.26;
    thumb.add(tTip);

    wrist.add(thumb);

    // Future inventory equipment socket in palm grip
    const equipSocket = new THREE.Object3D();
    equipSocket.name = side === -1 ? 'LeftHandEquipSocket' : 'RightHandEquipSocket';
    equipSocket.position.set(-0.008 * side, 0.018, -0.075);
    wrist.add(equipSocket);

    // Lightning arc emission anchor hovering right off the fingertips/palm
    const palmOrigin = new THREE.Object3D();
    palmOrigin.position.set(-0.012 * side, 0.018, -0.118);
    wrist.add(palmOrigin);

    return {
      root: handRoot,
      wrist,
      equipSocket,
      palmOrigin,
      fingers,
      thumb,
      sigilRing,
      sigilMat,
    };
  }

  public addLookInertia(deltaYaw: number, deltaPitch: number): void {
    this.lookLagX = THREE.MathUtils.clamp(this.lookLagX + deltaYaw * 0.45, -0.032, 0.032);
    this.lookLagY = THREE.MathUtils.clamp(this.lookLagY + deltaPitch * 0.45, -0.026, 0.026);
  }

  public getLeftPalmWorldPosition(out: THREE.Vector3): THREE.Vector3 {
    this.leftHand.palmOrigin.getWorldPosition(this._worldPos);
    return out.copy(this._worldPos);
  }

  public getRightPalmWorldPosition(out: THREE.Vector3): THREE.Vector3 {
    this.rightHand.palmOrigin.getWorldPosition(this._worldPos);
    return out.copy(this._worldPos);
  }

  public update(
    dt: number,
    elapsed: number,
    camera: THREE.PerspectiveCamera,
    isMoving: boolean,
    sprinting: boolean,
    isCasting: boolean,
    inWater: boolean,
    offHandSpell: 'shock' | 'shield' = 'shock',
    isBlocking = false,
  ): void {
    this.swayTime += dt * (isMoving ? (sprinting ? 11.0 : inWater ? 4.8 : 7.6) : 1.6);
    const leftActive = offHandSpell === 'shield' ? isBlocking : isCasting;
    this.leftSpellBlend = THREE.MathUtils.damp(this.leftSpellBlend, leftActive ? 1 : 0, leftActive ? 20 : 12, dt);
    this.rightCastBlend = THREE.MathUtils.damp(this.rightCastBlend, isCasting ? 1 : 0, isCasting ? 20 : 12, dt);
    this.lookLagX = THREE.MathUtils.damp(this.lookLagX, 0, 11, dt);
    this.lookLagY = THREE.MathUtils.damp(this.lookLagY, 0, 11, dt);

    const ampX = isMoving ? (sprinting ? 0.016 : 0.009) : 0.0025;
    const ampY = isMoving ? (sprinting ? 0.02 : 0.011) : 0.0038;
    const targetBobX = Math.cos(this.swayTime * 0.5) * ampX;
    const targetBobY = Math.sin(this.swayTime) * ampY;
    this.bobX = THREE.MathUtils.damp(this.bobX, targetBobX, 12, dt);
    this.bobY = THREE.MathUtils.damp(this.bobY, targetBobY, 12, dt);

    // Exact camera frustum half-extents at hand plane so wrist bases anchor firmly to the screen edges
    const handDepth = 0.44;
    const halfH = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5)) * handDepth;
    const halfW = halfH * camera.aspect;

    const rTremor = this.rightCastBlend * 0.0045;
    const lTremor = offHandSpell === 'shock' ? this.leftSpellBlend * 0.0045 : this.leftSpellBlend * 0.002;
    const tremX = Math.sin(elapsed * 64) * rTremor;
    const tremY = Math.cos(elapsed * 73) * rTremor;
    const ltX = Math.sin(elapsed * 64) * lTremor;
    const ltY = Math.cos(elapsed * 73) * lTremor;

    if (this.swingTimer > 0) {
      this.swingTimer = Math.max(0, this.swingTimer - dt);
    }
    this.applyHandPose(this.leftHand, -1, halfW, halfH, handDepth, this.leftSpellBlend, elapsed, -ltX, ltY, offHandSpell === 'shield');
    this.applyHandPose(this.rightHand, 1, halfW, halfH, handDepth, this.rightCastBlend, elapsed, tremX, tremY, false);

    // Punchy downward chop/slash when swinging flint knife or axe
    if (this.swingTimer > 0 && (this.heldVisualKind === 'flint_knife' || this.heldVisualKind === 'flint_axe')) {
      const t = 1 - this.swingTimer / 0.24;
      const swing = Math.sin(t * Math.PI);
      this.rightHand.root.rotation.x -= swing * 0.92;
      this.rightHand.root.rotation.z -= swing * 0.45;
      this.rightHand.root.position.y -= swing * 0.04;
    } else if (this.heldVisualKind === 'log') {
      this.rightHand.root.position.y += 0.03;
      this.rightHand.root.position.x -= 0.05;
    }
  }

  private applyHandPose(
    hand: HandRigParts,
    side: -1 | 1,
    halfW: number,
    halfH: number,
    depth: number,
    c: number,
    elapsed: number,
    tremX: number,
    tremY: number,
    isShieldHand: boolean,
  ): void {
    // Larger natural first-person hands anchored directly at the bottom-outer corners (never floating mid-air)
    const handScale = THREE.MathUtils.clamp(halfW / (halfH * 0.85), 1.08, 1.65);
    hand.root.scale.setScalar(handScale);

    // Keep the wrist base permanently pinned to the bottom-outer corner during both idle & casting
    const anchorX = side * (halfW * (isShieldHand ? THREE.MathUtils.lerp(0.85, 0.62, c) : 0.85));
    const anchorY = -halfH * (isShieldHand ? THREE.MathUtils.lerp(0.90, 0.68, c) : 0.90);
    const anchorZ = -depth;

    const breathe = Math.sin(elapsed * 1.85 + side * 0.7) * 0.0025 * (1 - c * 0.5);
    // Tiny constrained bob clamped downward/outward so the cut wrist never exposes inside the frame
    const safeBobY = Math.min(0, this.bobY * 0.55) + breathe;
    const safeLookY = Math.min(0.006, this.lookLagY * 0.3);

    hand.root.position.set(
      anchorX + this.bobX * 0.5 + this.lookLagX * 0.35 + tremX,
      anchorY + safeBobY + safeLookY + tremY,
      anchorZ,
    );

    // Animate the attack/guard through wrist pitch/yaw/roll rather than translating away from the edge
    hand.root.rotation.set(
      THREE.MathUtils.lerp(0.16, isShieldHand ? 0.58 : 0.34, c) + this.lookLagY * 0.65,
      THREE.MathUtils.lerp(side * 0.34, isShieldHand ? side * 0.72 : side * 0.48, c) + this.lookLagX * 0.7,
      THREE.MathUtils.lerp(side * -0.26, isShieldHand ? side * -1.05 : side * -0.78, c),
    );

    // Slightly curled relaxed fingers -> poised open casting/guarding spread
    for (let i = 0; i < hand.fingers.length; i++) {
      const f = hand.fingers[i];
      const restCurl = -0.34 - i * 0.06;
      const castSpread = isShieldHand
        ? 0.16
        : 0.08 + Math.sin(elapsed * 30 + i * 1.3 + side) * 0.04;
      f.rotation.x = THREE.MathUtils.lerp(restCurl, castSpread, c);
    }
    hand.thumb.rotation.x = THREE.MathUtils.lerp(-0.18, 0.14, c);

    // Blue glow for Shock hand, solar-gold glow for Shield hand
    hand.sigilMat.emissive.set(isShieldHand ? '#f5b82e' : '#47d4ff');
    hand.sigilMat.emissiveIntensity = THREE.MathUtils.lerp(
      isShieldHand ? 0.32 + Math.sin(elapsed * 2.6) * 0.08 : 0.12 + Math.sin(elapsed * 2.2) * 0.04,
      isShieldHand ? 1.8 + Math.sin(elapsed * 16) * 0.2 : 1.6 + Math.sin(elapsed * 42) * 0.3,
      c,
    );
    hand.sigilRing.rotation.z = elapsed * (0.35 + c * (isShieldHand ? 1.8 : 3.8)) * side;
  }

  public dispose(): void {
    for (const g of this.geometries) g.dispose();
    this.skinMat.dispose();
    this.skinShadeMat.dispose();
    this.leftHand.sigilMat.dispose();
    this.rightHand.sigilMat.dispose();
    for (const m of this.extraMats) m.dispose();
  }
}
