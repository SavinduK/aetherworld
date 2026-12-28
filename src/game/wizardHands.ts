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
 * Displays ONLY the hands, forearms, and ornate wizard robe cuffs anchored to the camera.
 * Exposes `leftEquipSocket` and `rightEquipSocket` so a future inventory system can attach
 * staves, wands, crystals, or arcane shields directly to either hand.
 */
export class WizardHands {
  public readonly root: THREE.Group;
  public readonly leftHand: HandRigParts;
  public readonly rightHand: HandRigParts;
  public readonly leftEquipSocket: THREE.Object3D;
  public readonly rightEquipSocket: THREE.Object3D;

  private readonly skinMat: THREE.MeshStandardMaterial;
  private readonly sleeveMat: THREE.MeshStandardMaterial;
  private readonly trimMat: THREE.MeshStandardMaterial;
  private readonly linerMat: THREE.MeshStandardMaterial;
  private readonly geometries: THREE.BufferGeometry[] = [];

  private castBlend = 0;
  private swayTime = 0;
  private bobX = 0;
  private bobY = 0;
  private lookLagX = 0;
  private lookLagY = 0;

  private readonly _worldPos = new THREE.Vector3();

  constructor() {
    this.root = new THREE.Group();
    this.root.name = 'WizardFirstPersonHands';

    // Warm, crisp storybook materials with varied roughness/metalness contrast
    this.skinMat = new THREE.MeshStandardMaterial({
      color: '#e8b995',
      roughness: 0.68,
      metalness: 0.02,
      flatShading: true,
    });
    this.sleeveMat = new THREE.MeshStandardMaterial({
      color: '#2e3f63',
      roughness: 0.9,
      metalness: 0.04,
      flatShading: true,
    });
    this.trimMat = new THREE.MeshStandardMaterial({
      color: '#e0b35a',
      roughness: 0.34,
      metalness: 0.72,
      flatShading: true,
    });
    this.linerMat = new THREE.MeshStandardMaterial({
      color: '#e6dcc8',
      roughness: 0.85,
      metalness: 0.0,
      flatShading: true,
    });

    this.leftHand = this.buildHand(-1);
    this.rightHand = this.buildHand(1);

    this.leftEquipSocket = this.leftHand.equipSocket;
    this.rightEquipSocket = this.rightHand.equipSocket;

    this.root.add(this.leftHand.root);
    this.root.add(this.rightHand.root);
  }

  private trackGeo<T extends THREE.BufferGeometry>(geo: T): T {
    this.geometries.push(geo);
    return geo;
  }

  private buildHand(side: -1 | 1): HandRigParts {
    const handRoot = new THREE.Group();
    handRoot.name = side === -1 ? 'LeftWizardArm' : 'RightWizardArm';

    // 1. Primary silhouette: flared indigo wizard robe sleeve extending from bottom edge
    const sleeveGeo = this.trackGeo(new THREE.CylinderGeometry(0.068, 0.095, 0.34, 7, 1));
    sleeveGeo.rotateX(Math.PI / 2);
    const sleeveMesh = new THREE.Mesh(sleeveGeo, this.sleeveMat);
    sleeveMesh.position.set(0, -0.01, 0.19);
    sleeveMesh.castShadow = false;
    sleeveMesh.receiveShadow = true;
    handRoot.add(sleeveMesh);

    // 2. Secondary read: antique gold embroidered cuff band
    const cuffGeo = this.trackGeo(new THREE.CylinderGeometry(0.072, 0.075, 0.042, 7, 1));
    cuffGeo.rotateX(Math.PI / 2);
    const cuffMesh = new THREE.Mesh(cuffGeo, this.trimMat);
    cuffMesh.position.set(0, -0.008, 0.032);
    cuffMesh.receiveShadow = true;
    handRoot.add(cuffMesh);

    // 3. Accent detail: crisp cream linen inner cuff lining peeking out
    const linerGeo = this.trackGeo(new THREE.CylinderGeometry(0.062, 0.066, 0.03, 7, 1));
    linerGeo.rotateX(Math.PI / 2);
    const linerMesh = new THREE.Mesh(linerGeo, this.linerMat);
    linerMesh.position.set(0, -0.006, 0.018);
    handRoot.add(linerMesh);

    // Wrist & hand assembly
    const wrist = new THREE.Group();
    wrist.position.set(0, -0.004, 0.01);
    handRoot.add(wrist);

    // Tapered faceted wrist bone bridge
    const wristGeo = this.trackGeo(new THREE.CylinderGeometry(0.036, 0.042, 0.075, 6, 1));
    wristGeo.rotateX(Math.PI / 2);
    const wristMesh = new THREE.Mesh(wristGeo, this.skinMat);
    wristMesh.position.set(0, 0, -0.028);
    wrist.add(wristMesh);

    // Sculpted low-poly palm (slightly flattened box tapered with chamfered bevel illusion)
    const palmGeo = this.trackGeo(new THREE.BoxGeometry(0.076, 0.036, 0.088));
    const palmMesh = new THREE.Mesh(palmGeo, this.skinMat);
    palmMesh.position.set(0, 0.002, -0.088);
    wrist.add(palmMesh);

    // Gold arcane signet band orbiting subtly on the back of the wrist (glows when casting)
    const sigilMat = new THREE.MeshStandardMaterial({
      color: '#f2ca74',
      emissive: '#38c8ff',
      emissiveIntensity: 0.12,
      roughness: 0.28,
      metalness: 0.82,
      flatShading: true,
    });
    const sigilGeo = this.trackGeo(new THREE.TorusGeometry(0.042, 0.0055, 5, 8));
    const sigilRing = new THREE.Mesh(sigilGeo, sigilMat);
    sigilRing.position.set(0, 0.004, -0.032);
    wrist.add(sigilRing);

    // Articulated fingers (index, middle, ring, pinky)
    const fingers: THREE.Group[] = [];
    const fingerSpecs = [
      { x: -0.027 * side, len1: 0.044, len2: 0.034, w: 0.017, splay: 0.16 * -side }, // index (closest to inner side)
      { x: -0.009 * side, len1: 0.050, len2: 0.038, w: 0.018, splay: 0.03 * -side }, // middle
      { x: 0.010 * side, len1: 0.046, len2: 0.035, w: 0.017, splay: 0.09 * side },   // ring
      { x: 0.028 * side, len1: 0.036, len2: 0.027, w: 0.015, splay: 0.20 * side },   // pinky
    ];

    for (let i = 0; i < fingerSpecs.length; i++) {
      const spec = fingerSpecs[i];
      const fGroup = new THREE.Group();
      fGroup.position.set(spec.x, 0.004, -0.128);
      fGroup.rotation.y = spec.splay;

      const seg1Geo = this.trackGeo(new THREE.BoxGeometry(spec.w, spec.w * 0.92, spec.len1));
      const seg1 = new THREE.Mesh(seg1Geo, this.skinMat);
      seg1.position.set(0, 0, -spec.len1 * 0.5);
      fGroup.add(seg1);

      const knuckle = new THREE.Group();
      knuckle.position.set(0, 0, -spec.len1 * 0.96);
      knuckle.rotation.x = -0.34;

      const seg2Geo = this.trackGeo(new THREE.BoxGeometry(spec.w * 0.86, spec.w * 0.8, spec.len2));
      const seg2 = new THREE.Mesh(seg2Geo, this.skinMat);
      seg2.position.set(0, 0, -spec.len2 * 0.48);
      knuckle.add(seg2);

      fGroup.add(knuckle);
      wrist.add(fGroup);
      fingers.push(fGroup);
    }

    // Articulated thumb facing inward toward the focal point
    const thumb = new THREE.Group();
    thumb.position.set(-0.040 * side, -0.006, -0.072);
    thumb.rotation.set(-0.18, 0.72 * side, -0.25 * side);

    const tSeg1Geo = this.trackGeo(new THREE.BoxGeometry(0.021, 0.019, 0.042));
    const tSeg1 = new THREE.Mesh(tSeg1Geo, this.skinMat);
    tSeg1.position.set(0, 0, -0.02);
    thumb.add(tSeg1);

    const tTipGeo = this.trackGeo(new THREE.BoxGeometry(0.017, 0.016, 0.032));
    const tTip = new THREE.Mesh(tTipGeo, this.skinMat);
    tTip.position.set(0, 0.004, -0.05);
    tTip.rotation.x = -0.28;
    thumb.add(tTip);

    wrist.add(thumb);

    // Future inventory equip socket right inside the palm grip
    const equipSocket = new THREE.Object3D();
    equipSocket.name = side === -1 ? 'LeftHandEquipSocket' : 'RightHandEquipSocket';
    equipSocket.position.set(-0.01 * side, 0.024, -0.105);
    wrist.add(equipSocket);

    // Lightning arc emission anchor hovering right off the center of the open palm
    const palmOrigin = new THREE.Object3D();
    palmOrigin.position.set(-0.018 * side, 0.028, -0.155);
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
    this.lookLagX = THREE.MathUtils.clamp(this.lookLagX + deltaYaw * 0.65, -0.055, 0.055);
    this.lookLagY = THREE.MathUtils.clamp(this.lookLagY + deltaPitch * 0.65, -0.045, 0.045);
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
    isMoving: boolean,
    sprinting: boolean,
    isCasting: boolean,
    inWater: boolean,
  ): void {
    this.swayTime += dt * (isMoving ? (sprinting ? 11.2 : inWater ? 4.8 : 7.8) : 1.7);

    // Smoothly damp casting pose transition
    this.castBlend = THREE.MathUtils.damp(this.castBlend, isCasting ? 1 : 0, isCasting ? 14 : 9, dt);

    // Damp look inertia back to neutral
    this.lookLagX = THREE.MathUtils.damp(this.lookLagX, 0, 10, dt);
    this.lookLagY = THREE.MathUtils.damp(this.lookLagY, 0, 10, dt);

    const ampX = isMoving ? (sprinting ? 0.026 : 0.014) : 0.004;
    const ampY = isMoving ? (sprinting ? 0.032 : 0.016) : 0.006;
    const targetBobX = Math.cos(this.swayTime * 0.5) * ampX;
    const targetBobY = Math.sin(this.swayTime) * ampY;
    this.bobX = THREE.MathUtils.damp(this.bobX, targetBobX, 12, dt);
    this.bobY = THREE.MathUtils.damp(this.bobY, targetBobY, 12, dt);

    // Electric tremor when channeling lightning
    const tremor = this.castBlend * 0.0085;
    const tremX = Math.sin(elapsed * 58) * tremor;
    const tremY = Math.cos(elapsed * 67) * tremor;

    this.applyHandPose(this.leftHand, -1, this.castBlend, elapsed, tremX, tremY);
    this.applyHandPose(this.rightHand, 1, this.castBlend, elapsed, -tremX, tremY);
  }

  private applyHandPose(
    hand: HandRigParts,
    side: -1 | 1,
    c: number,
    elapsed: number,
    tremX: number,
    tremY: number,
  ): void {
    // Resting wizard hand posture -> Raised forward channeling pose framing the focal arc
    const baseX = side * 0.34;
    const baseY = -0.27;
    const baseZ = -0.50;

    const castX = side * 0.28;
    const castY = -0.15;
    const castZ = -0.59;

    const breathe = Math.sin(elapsed * 1.9 + side * 0.7) * 0.005 * (1 - c * 0.6);

    hand.root.position.set(
      THREE.MathUtils.lerp(baseX, castX, c) + this.bobX + this.lookLagX * 0.5 + tremX,
      THREE.MathUtils.lerp(baseY, castY, c) + this.bobY + breathe + this.lookLagY * 0.5 + tremY,
      THREE.MathUtils.lerp(baseZ, castZ, c),
    );

    // Rotate palms subtly inward toward the center convergence point while casting
    hand.root.rotation.set(
      THREE.MathUtils.lerp(-0.18, 0.04, c) + this.lookLagY * 0.8,
      THREE.MathUtils.lerp(side * 0.16, side * 0.34, c) + this.lookLagX * 0.9,
      THREE.MathUtils.lerp(side * -0.16, side * -1.18, c),
    );

    // Relaxed natural curl -> wide open energized spread while channeling lightning
    for (let i = 0; i < hand.fingers.length; i++) {
      const f = hand.fingers[i];
      const restCurl = -0.42 - i * 0.08;
      const castSpread = 0.08 + Math.sin(elapsed * 22 + i * 1.4 + side) * 0.06;
      f.rotation.x = THREE.MathUtils.lerp(restCurl, castSpread, c);
    }
    hand.thumb.rotation.x = THREE.MathUtils.lerp(-0.22, 0.16, c);

    // Wrist arcane ring pulses brightly with cyan lightning energy while channeling
    hand.sigilMat.emissiveIntensity = THREE.MathUtils.lerp(
      0.16 + Math.sin(elapsed * 2.4) * 0.06,
      2.1 + Math.sin(elapsed * 32) * 0.45,
      c,
    );
    hand.sigilRing.rotation.z = elapsed * (0.4 + c * 4.5) * side;
  }

  public dispose(): void {
    for (const g of this.geometries) g.dispose();
    this.skinMat.dispose();
    this.sleeveMat.dispose();
    this.trimMat.dispose();
    this.linerMat.dispose();
    this.leftHand.sigilMat.dispose();
    this.rightHand.sigilMat.dispose();
  }
}
