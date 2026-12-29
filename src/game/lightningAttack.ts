import * as THREE from 'three';

const BOLT_SEGMENTS = 12;
const SPARK_COUNT = 16;
const PULSE_DURATION = 0.2; // crisp ~0.2 s lightning flash per cast

interface BoltRibbon {
  mesh: THREE.Mesh;
  positions: Float32Array;
  baseWidth: number;
  tipScale: number;
  side: -1 | 1;
  kind: 'core' | 'arc' | 'fork';
  startT: number;
  endT: number;
  seedOffset: number;
}

/**
 * Thin, tapered, jagged low-poly lightning spell from both wizard hands to the target point.
 * - Fires crisp ~0.2 s bursts with delicate spark particles and subtle soft glow.
 * - Never covers the center crosshair or washes out the viewport.
 * - Zero per-frame allocations.
 */
export class LightningAttack {
  public readonly group: THREE.Group;

  private readonly ribbons: BoltRibbon[] = [];
  private readonly coreMat: THREE.MeshBasicMaterial;
  private readonly arcMat: THREE.MeshBasicMaterial;
  private readonly forkMat: THREE.MeshBasicMaterial;
  private readonly glowMat: THREE.MeshBasicMaterial;
  private readonly sparkMat: THREE.MeshBasicMaterial;

  private readonly leftGlow: THREE.Mesh;
  private readonly rightGlow: THREE.Mesh;
  private readonly targetGlow: THREE.Mesh;
  private readonly sparkMeshes: THREE.Mesh[] = [];
  private readonly sparkVels: THREE.Vector3[] = [];
  private readonly sparkAges: Float32Array;
  private readonly flashLight: THREE.PointLight;
  private readonly chainGeo: THREE.BufferGeometry;
  private readonly chainPositions: Float32Array;
  private readonly chainMat: THREE.MeshBasicMaterial;
  private readonly chainMesh: THREE.Mesh;
  private readonly chainStart = new THREE.Vector3();
  private readonly chainEnd = new THREE.Vector3();
  private chainAge = 1;
  private chainSeed = 7;

  private pulseAge = PULSE_DURATION + 1; // starts inactive
  private pulseSeed = 1;
  private pulseActive = false;
  private pulseDualHand = true;

  private readonly _pA = new THREE.Vector3();
  private readonly _mid = new THREE.Vector3();
  private readonly _dir = new THREE.Vector3();
  private readonly _toCam = new THREE.Vector3();
  private readonly _perp = new THREE.Vector3();
  private readonly _sideVec = new THREE.Vector3();
  private readonly _upVec = new THREE.Vector3();
  private readonly _curr = new THREE.Vector3();
  private readonly _next = new THREE.Vector3();
  private readonly _forkEnd = new THREE.Vector3();
  private readonly _pts: THREE.Vector3[] = Array.from({ length: BOLT_SEGMENTS + 1 }, () => new THREE.Vector3());

  private readonly sharedGlowGeo: THREE.BufferGeometry;
  private readonly sharedTargetGlowGeo: THREE.BufferGeometry;
  private readonly sharedSparkGeo: THREE.BufferGeometry;

  constructor(scene: THREE.Scene) {
    this.group = new THREE.Group();
    this.group.name = 'WizardLightningSpell';
    this.group.visible = false;
    scene.add(this.group);

    this.coreMat = new THREE.MeshBasicMaterial({
      color: '#f4feff',
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    this.arcMat = new THREE.MeshBasicMaterial({
      color: '#4fd4ff',
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    this.forkMat = new THREE.MeshBasicMaterial({
      color: '#88e4ff',
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    this.glowMat = new THREE.MeshBasicMaterial({
      color: '#5ad6ff',
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    this.sparkMat = new THREE.MeshBasicMaterial({
      color: '#d8f8ff',
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    // Build thin, tapered core bolts, secondary crackling arcs, and small side forks for each hand
    for (const side of [-1, 1] as const) {
      this.addRibbon(side, 'core', 0.022, 0.16, 0, 1, side * 11.3);
      this.addRibbon(side, 'arc', 0.013, 0.14, 0, 1, side * 27.9 + 5.1);
      this.addRibbon(side, 'fork', 0.009, 0.10, 0.28, 0.62, side * 43.7 + 2.4);
      this.addRibbon(side, 'fork', 0.008, 0.08, 0.52, 0.84, side * 59.1 + 9.8);
    }

    // Subtle soft glow points (never large blinding spheres covering the screen)
    this.sharedGlowGeo = new THREE.SphereGeometry(0.052, 8, 6);
    this.sharedTargetGlowGeo = new THREE.SphereGeometry(0.095, 8, 6);
    this.sharedSparkGeo = new THREE.OctahedronGeometry(0.022, 0);

    this.leftGlow = new THREE.Mesh(this.sharedGlowGeo, this.glowMat);
    this.rightGlow = new THREE.Mesh(this.sharedGlowGeo, this.glowMat);
    this.targetGlow = new THREE.Mesh(this.sharedTargetGlowGeo, this.glowMat);
    this.leftGlow.renderOrder = 14;
    this.rightGlow.renderOrder = 14;
    this.targetGlow.renderOrder = 14;
    this.group.add(this.leftGlow, this.rightGlow, this.targetGlow);

    // Small crisp pooled spark particles
    this.sparkAges = new Float32Array(SPARK_COUNT);
    for (let i = 0; i < SPARK_COUNT; i++) {
      const sp = new THREE.Mesh(this.sharedSparkGeo, this.sparkMat);
      sp.frustumCulled = false;
      sp.visible = false;
      sp.renderOrder = 15;
      this.group.add(sp);
      this.sparkMeshes.push(sp);
      this.sparkVels.push(new THREE.Vector3());
      this.sparkAges[i] = 1;
    }

    // Subtle dynamic light bounce illuminating wizard hands & nearby ground
    this.flashLight = new THREE.PointLight('#6fd9ff', 0, 11, 2.0);
    this.group.add(this.flashLight);

    // Chain lightning jump arc (independent of primary hand pulse visibility)
    this.chainGeo = new THREE.BufferGeometry();
    this.chainPositions = new Float32Array(BOLT_SEGMENTS * 6 * 3);
    this.chainGeo.setAttribute('position', new THREE.BufferAttribute(this.chainPositions, 3));
    this.chainMat = new THREE.MeshBasicMaterial({
      color: '#7ee6ff',
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.chainMesh = new THREE.Mesh(this.chainGeo, this.chainMat);
    this.chainMesh.frustumCulled = false;
    this.chainMesh.visible = false;
    this.chainMesh.renderOrder = 15;
    scene.add(this.chainMesh);
  }

  private addRibbon(
    side: -1 | 1,
    kind: 'core' | 'arc' | 'fork',
    baseWidth: number,
    tipScale: number,
    startT: number,
    endT: number,
    seedOffset: number,
  ): void {
    const geo = new THREE.BufferGeometry();
    const positions = new Float32Array(BOLT_SEGMENTS * 6 * 3);
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = kind === 'core' ? this.coreMat : kind === 'arc' ? this.arcMat : this.forkMat;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = kind === 'core' ? 14 : 13;
    this.group.add(mesh);

    this.ribbons.push({
      mesh,
      positions,
      baseWidth,
      tipScale,
      side,
      kind,
      startT,
      endT,
      seedOffset,
    });
  }

  private hashNoise(n: number, seed: number): number {
    const s = Math.sin(n * 127.1 + seed * 311.7) * 43758.5453123;
    return (s - Math.floor(s)) * 2 - 1;
  }

  /**
   * Triggers a fresh crisp ~0.2 s lightning bolt pulse from both hands (or right main hand only).
   */
  public triggerPulse(
    leftPalm: THREE.Vector3,
    rightPalm: THREE.Vector3,
    targetPoint: THREE.Vector3,
    dualHand = true,
  ): void {
    this.pulseAge = 0;
    this.pulseActive = true;
    this.pulseDualHand = dualHand;
    this.pulseSeed = (this.pulseSeed + 3.17) % 1000;
    this.group.visible = true;

    // Seed small crisp spark particles at active palm(s) & target point
    for (let i = 0; i < SPARK_COUNT; i++) {
      this.sparkAges[i] = Math.abs(this.hashNoise(i * 4.3, this.pulseSeed)) * 0.22;
      const sp = this.sparkMeshes[i];
      if (i < 3) {
        sp.position.copy(dualHand ? leftPalm : rightPalm);
      } else if (i < 6) {
        sp.position.copy(rightPalm);
      } else {
        sp.position.copy(targetPoint);
      }
      sp.visible = true;
      const vel = this.sparkVels[i];
      const speed = i < 6 ? 1.4 + Math.abs(this.hashNoise(i * 9.1, this.pulseSeed)) * 1.8 : 2.6 + Math.abs(this.hashNoise(i * 7.7, this.pulseSeed)) * 3.8;
      vel.set(
        this.hashNoise(i * 11.3 + 2, this.pulseSeed),
        this.hashNoise(i * 17.9 + 5, this.pulseSeed) + 0.25,
        this.hashNoise(i * 23.1 + 9, this.pulseSeed),
      ).normalize().multiplyScalar(speed);
    }
  }

  public triggerChainArc(fromLocal: THREE.Vector3, toLocal: THREE.Vector3): void {
    this.chainStart.copy(fromLocal);
    this.chainEnd.copy(toLocal);
    this.chainAge = 0;
    this.chainSeed = (this.chainSeed + 4.91) % 1000;
    this.chainMesh.visible = true;
  }

  private updateChainArc(dt: number, camera: THREE.PerspectiveCamera): void {
    if (this.chainAge >= 0.24) {
      this.chainMesh.visible = false;
      return;
    }
    this.chainAge += dt;
    const t = this.chainAge / 0.24;
    if (t >= 1) {
      this.chainMesh.visible = false;
      return;
    }
    const fade = 1 - t * t;
    this.chainMat.opacity = 0.92 * fade;
    const subSeed = this.chainSeed + Math.floor(this.chainAge * 26) * 2.13;

    this._dir.subVectors(this.chainEnd, this.chainStart);
    const len = this._dir.length() || 1;
    this._dir.divideScalar(len);
    this._upVec.set(0, 1, 0);
    if (Math.abs(this._dir.dot(this._upVec)) > 0.9) this._upVec.set(1, 0, 0);
    this._sideVec.crossVectors(this._dir, this._upVec).normalize();
    this._upVec.crossVectors(this._sideVec, this._dir).normalize();

    for (let i = 0; i <= BOLT_SEGMENTS; i++) {
      const u = i / BOLT_SEGMENTS;
      const env = Math.sin(u * Math.PI);
      const pt = this._pts[i];
      pt.lerpVectors(this.chainStart, this.chainEnd, u);
      pt.addScaledVector(this._sideVec, this.hashNoise(i * 3.1 + 2.4, subSeed) * 0.42 * env);
      pt.addScaledVector(this._upVec, this.hashNoise(i * 2.7 + 9.2, subSeed) * 0.34 * env);
    }

    const arr = this.chainPositions;
    let o = 0;
    const camPos = camera.position;
    const wBase = 0.058 * fade;
    for (let i = 0; i < BOLT_SEGMENTS; i++) {
      const c = this._pts[i];
      const n = this._pts[i + 1];
      const segDir = this._pA.subVectors(n, c);
      this._toCam.subVectors(camPos, c);
      this._perp.crossVectors(segDir, this._toCam).normalize();
      const px = this._perp.x * wBase;
      const py = this._perp.y * wBase;
      const pz = this._perp.z * wBase;
      arr[o++] = c.x - px; arr[o++] = c.y - py; arr[o++] = c.z - pz;
      arr[o++] = c.x + px; arr[o++] = c.y + py; arr[o++] = c.z + pz;
      arr[o++] = n.x + px; arr[o++] = n.y + py; arr[o++] = n.z + pz;

      arr[o++] = c.x - px; arr[o++] = c.y - py; arr[o++] = c.z - pz;
      arr[o++] = n.x + px; arr[o++] = n.y + py; arr[o++] = n.z + pz;
      arr[o++] = n.x - px; arr[o++] = n.y - py; arr[o++] = n.z - pz;
    }
    (this.chainGeo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
  }

  public get isPulseVisible(): boolean {
    return this.pulseActive;
  }

  public update(
    dt: number,
    elapsed: number,
    camera: THREE.PerspectiveCamera,
    leftPalm: THREE.Vector3,
    rightPalm: THREE.Vector3,
    targetPoint: THREE.Vector3,
  ): void {
    this.updateChainArc(dt, camera);
    if (!this.pulseActive) {
      this.group.visible = false;
      this.flashLight.intensity = 0;
      return;
    }

    this.pulseAge += dt;
    if (this.pulseAge >= PULSE_DURATION) {
      this.pulseActive = false;
      this.group.visible = false;
      this.flashLight.intensity = 0;
      return;
    }

    // Normalized lifetime t in [0, 1] over 0.2 s
    const tLife = this.pulseAge / PULSE_DURATION;
    // Snappy rise in first 12%, crisp tapering fade through end of 0.2 s pulse
    const fade = tLife < 0.12
      ? tLife / 0.12
      : Math.pow(1 - (tLife - 0.12) / 0.88, 1.45);

    // Quick jagged reach expansion over first 30% of the 0.2 s pulse
    const reach = THREE.MathUtils.clamp(tLife / 0.26, 0.22, 1.0);
    // Subtle micro-flicker mid-bolt (1-2 sharp re-jags inside 0.2 s)
    const subSeed = this.pulseSeed + Math.floor(this.pulseAge * 24) * 1.91;

    this.coreMat.opacity = 0.96 * fade;
    this.arcMat.opacity = 0.68 * fade;
    this.forkMat.opacity = 0.56 * fade;
    this.glowMat.opacity = 0.34 * fade;
    this.sparkMat.opacity = 0.9 * fade;

    // Subtle localized glow points
    this.leftGlow.visible = this.pulseDualHand;
    this.leftGlow.position.copy(leftPalm);
    this.rightGlow.position.copy(rightPalm);
    this.targetGlow.position.copy(targetPoint);

    const gScale = (0.75 + 0.35 * fade);
    this.leftGlow.scale.setScalar(gScale);
    this.rightGlow.scale.setScalar(gScale);
    this.targetGlow.scale.setScalar(gScale * THREE.MathUtils.smoothstep(reach, 0.6, 1.0));

    // Gentle dynamic light flash
    if (this.pulseDualHand) {
      this._mid.lerpVectors(leftPalm, rightPalm, 0.5).lerp(targetPoint, 0.55);
    } else {
      this._mid.copy(rightPalm).lerp(targetPoint, 0.55);
    }
    this.flashLight.position.copy(this._mid);
    this.flashLight.intensity = (this.pulseDualHand ? 1.65 : 1.15) * fade;

    const camPos = camera.position;

    for (let r = 0; r < this.ribbons.length; r++) {
      const bolt = this.ribbons[r];
      if (!this.pulseDualHand && bolt.side === -1) {
        bolt.mesh.visible = false;
        continue;
      }
      bolt.mesh.visible = true;
      const start = bolt.side === -1 ? leftPalm : rightPalm;

      this._dir.subVectors(targetPoint, start);
      const fullLen = this._dir.length() || 1;
      this._dir.divideScalar(fullLen);
      this._upVec.set(0, 1, 0);
      if (Math.abs(this._dir.dot(this._upVec)) > 0.9) this._upVec.set(1, 0, 0);
      this._sideVec.crossVectors(this._dir, this._upVec).normalize();
      this._upVec.crossVectors(this._sideVec, this._dir).normalize();

      if (bolt.kind === 'fork') {
        // Fork splits off outward from the main bolt path into empty air
        const originT = bolt.startT * reach;
        const forkBase = this._curr.lerpVectors(start, targetPoint, originT);
        const forkLen = (bolt.endT - bolt.startT) * fullLen * 0.62 * reach;
        const fSide = this.hashNoise(bolt.seedOffset + 1, subSeed) * 0.85;
        const fUp = this.hashNoise(bolt.seedOffset + 7, subSeed) * 0.65;
        this._forkEnd.copy(forkBase)
          .addScaledVector(this._dir, forkLen * 0.72)
          .addScaledVector(this._sideVec, fSide + bolt.side * 0.34)
          .addScaledVector(this._upVec, fUp);

        for (let i = 0; i <= BOLT_SEGMENTS; i++) {
          const u = i / BOLT_SEGMENTS;
          const pt = this._pts[i];
          pt.lerpVectors(forkBase, this._forkEnd, u);
          const env = Math.sin(u * Math.PI);
          pt.addScaledVector(this._sideVec, this.hashNoise(i * 2.3 + bolt.seedOffset, subSeed) * 0.14 * env);
          pt.addScaledVector(this._upVec, this.hashNoise(i * 3.7 + bolt.seedOffset, subSeed) * 0.12 * env);
        }
      } else {
        const spread = bolt.kind === 'core' ? 0.16 : 0.28;
        const bow = bolt.kind === 'arc' ? bolt.side * 0.22 : bolt.side * 0.08;

        for (let i = 0; i <= BOLT_SEGMENTS; i++) {
          const u = i / BOLT_SEGMENTS;
          const distT = u * reach;
          const pt = this._pts[i];
          pt.lerpVectors(start, targetPoint, distT);
          const env = Math.sin(u * Math.PI);
          pt.addScaledVector(
            this._sideVec,
            this.hashNoise(i * 2.1 + bolt.seedOffset, subSeed) * spread * env + bow * env,
          );
          pt.addScaledVector(
            this._upVec,
            this.hashNoise(i * 3.4 + bolt.seedOffset + 17.5, subSeed) * spread * 0.8 * env,
          );
        }
      }

      // Emit tapered camera-aligned ribbon quads (wide near hand -> razor-thin tip)
      const arr = bolt.positions;
      let o = 0;
      const wBase = bolt.baseWidth * (0.65 + 0.35 * fade);

      for (let i = 0; i < BOLT_SEGMENTS; i++) {
        const u0 = i / BOLT_SEGMENTS;
        const u1 = (i + 1) / BOLT_SEGMENTS;
        const w0 = wBase * THREE.MathUtils.lerp(1.0, bolt.tipScale, u0);
        const w1 = wBase * THREE.MathUtils.lerp(1.0, bolt.tipScale, u1);

        this._curr.copy(this._pts[i]);
        this._next.copy(this._pts[i + 1]);
        const segDir = this._pA.subVectors(this._next, this._curr);
        this._toCam.subVectors(camPos, this._curr);
        this._perp.crossVectors(segDir, this._toCam).normalize();

        const p0x = this._perp.x * w0;
        const p0y = this._perp.y * w0;
        const p0z = this._perp.z * w0;
        const p1x = this._perp.x * w1;
        const p1y = this._perp.y * w1;
        const p1z = this._perp.z * w1;

        const c = this._curr;
        const n = this._next;

        arr[o++] = c.x - p0x; arr[o++] = c.y - p0y; arr[o++] = c.z - p0z;
        arr[o++] = c.x + p0x; arr[o++] = c.y + p0y; arr[o++] = c.z + p0z;
        arr[o++] = n.x + p1x; arr[o++] = n.y + p1y; arr[o++] = n.z + p1z;

        arr[o++] = c.x - p0x; arr[o++] = c.y - p0y; arr[o++] = c.z - p0z;
        arr[o++] = n.x + p1x; arr[o++] = n.y + p1y; arr[o++] = n.z + p1z;
        arr[o++] = n.x - p1x; arr[o++] = n.y - p1y; arr[o++] = n.z - p1z;
      }

      (bolt.mesh.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    }

    // Drift tiny spark flecks outward over the 0.2 s pulse
    for (let i = 0; i < SPARK_COUNT; i++) {
      this.sparkAges[i] += dt / PULSE_DURATION;
      const sp = this.sparkMeshes[i];
      if (this.sparkAges[i] >= 1) {
        sp.visible = false;
        continue;
      }
      const spLife = 1 - this.sparkAges[i];
      sp.position.addScaledVector(this.sparkVels[i], dt);
      sp.scale.setScalar(spLife * fade * 0.95);
      sp.rotation.set(elapsed * 16 + i, elapsed * 11, i);
    }
  }

  public dispose(): void {
    this.group.parent?.remove(this.group);
    this.chainMesh.parent?.remove(this.chainMesh);
    for (const r of this.ribbons) {
      r.mesh.geometry.dispose();
    }
    this.chainGeo.dispose();
    this.chainMat.dispose();
    this.sharedGlowGeo.dispose();
    this.sharedTargetGlowGeo.dispose();
    this.sharedSparkGeo.dispose();
    this.coreMat.dispose();
    this.arcMat.dispose();
    this.forkMat.dispose();
    this.glowMat.dispose();
    this.sparkMat.dispose();
  }
}
