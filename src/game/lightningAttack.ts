import * as THREE from 'three';

const BOLT_SEGMENTS = 14;
const ARCS_PER_HAND = 3; // 1 bold core arc + 2 thinner jagged outer arcs per hand
const SPARK_COUNT = 22;

interface BoltRibbon {
  mesh: THREE.Mesh;
  positions: Float32Array;
  width: number;
  side: -1 | 1;
  arcIndex: number;
  isCore: boolean;
}

/**
 * Stylized low-poly lightning spell expanding from both wizard hands to a focal point ahead.
 * Uses real 3D camera-aligned ribbon geometry (so bolts look thick & luminous on all GPUs,
 * unlike 1px WebGL lines) with zero per-frame allocations.
 */
export class LightningAttack {
  public readonly group: THREE.Group;

  private readonly ribbons: BoltRibbon[] = [];
  private readonly coreMat: THREE.MeshBasicMaterial;
  private readonly outerMat: THREE.MeshBasicMaterial;
  private readonly orbCoreMat: THREE.MeshBasicMaterial;
  private readonly orbHaloMat: THREE.MeshBasicMaterial;
  private readonly sparkMat: THREE.MeshBasicMaterial;

  private readonly leftOrb: THREE.Group;
  private readonly rightOrb: THREE.Group;
  private readonly focalBurst: THREE.Group;
  private readonly sparkMeshes: THREE.Mesh[] = [];
  private readonly sparkVels: THREE.Vector3[] = [];
  private readonly sparkAges: Float32Array;
  private readonly flashLight: THREE.PointLight;

  private active = false;
  private expandProgress = 0; // 0 -> 1 quick snap expansion outward from hands
  private intensity = 0;      // smooth fade in/out glow
  private rejitterTimer = 0;
  private flickerSeed = 1;

  // Pre-allocated scratch vectors (zero GC in render loop)
  private readonly _pA = new THREE.Vector3();
  private readonly _mid = new THREE.Vector3();
  private readonly _dir = new THREE.Vector3();
  private readonly _toCam = new THREE.Vector3();
  private readonly _perp = new THREE.Vector3();
  private readonly _sideVec = new THREE.Vector3();
  private readonly _upVec = new THREE.Vector3();
  private readonly _curr = new THREE.Vector3();
  private readonly _next = new THREE.Vector3();
  private readonly _pts: THREE.Vector3[] = Array.from({ length: BOLT_SEGMENTS + 1 }, () => new THREE.Vector3());

  private readonly sharedOctGeo: THREE.BufferGeometry;
  private readonly sharedHaloGeo: THREE.BufferGeometry;
  private readonly sharedRingGeo: THREE.BufferGeometry;
  private readonly sharedSparkGeo: THREE.BufferGeometry;

  constructor(scene: THREE.Scene) {
    this.group = new THREE.Group();
    this.group.name = 'WizardLightningSpell';
    this.group.visible = false;
    scene.add(this.group);

    this.coreMat = new THREE.MeshBasicMaterial({
      color: '#f2fdff',
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    this.outerMat = new THREE.MeshBasicMaterial({
      color: '#4cd2ff',
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    this.orbCoreMat = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    this.orbHaloMat = new THREE.MeshBasicMaterial({
      color: '#3ec7ff',
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    this.sparkMat = new THREE.MeshBasicMaterial({
      color: '#c9f5ff',
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    // Build bolt ribbons for left & right hands
    for (const side of [-1, 1] as const) {
      for (let a = 0; a < ARCS_PER_HAND; a++) {
        const isCore = a === 0;
        const geo = new THREE.BufferGeometry();
        const positions = new Float32Array(BOLT_SEGMENTS * 6 * 3);
        geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
        const mesh = new THREE.Mesh(geo, isCore ? this.coreMat : this.outerMat);
        mesh.frustumCulled = false;
        mesh.renderOrder = isCore ? 14 : 12;
        this.group.add(mesh);
        this.ribbons.push({
          mesh,
          positions,
          width: isCore ? 0.044 : 0.026,
          side,
          arcIndex: a,
          isCore,
        });
      }
    }

    // Palm charge orbs
    this.sharedOctGeo = new THREE.IcosahedronGeometry(0.058, 0);
    this.sharedHaloGeo = new THREE.IcosahedronGeometry(0.105, 0);
    this.sharedRingGeo = new THREE.TorusGeometry(0.26, 0.018, 5, 10);
    this.sharedSparkGeo = new THREE.OctahedronGeometry(0.042, 0);

    this.leftOrb = this.createPalmOrb();
    this.rightOrb = this.createPalmOrb();
    this.group.add(this.leftOrb, this.rightOrb);

    // Focal convergence burst where both hands' lightning meets in front of player
    this.focalBurst = new THREE.Group();
    const fCore = new THREE.Mesh(new THREE.IcosahedronGeometry(0.19, 0), this.orbCoreMat);
    const fHalo = new THREE.Mesh(new THREE.IcosahedronGeometry(0.36, 0), this.orbHaloMat);
    const fRing1 = new THREE.Mesh(this.sharedRingGeo, this.outerMat);
    const fRing2 = new THREE.Mesh(this.sharedRingGeo, this.coreMat);
    fRing2.rotation.x = Math.PI * 0.42;
    fRing2.scale.setScalar(0.82);
    this.focalBurst.add(fCore, fHalo, fRing1, fRing2);
    this.focalBurst.renderOrder = 15;
    this.group.add(this.focalBurst);

    // Pooled crackling sparks radiating from focal point
    this.sparkAges = new Float32Array(SPARK_COUNT);
    for (let i = 0; i < SPARK_COUNT; i++) {
      const sp = new THREE.Mesh(this.sharedSparkGeo, this.sparkMat);
      sp.frustumCulled = false;
      sp.renderOrder = 16;
      this.group.add(sp);
      this.sparkMeshes.push(sp);
      this.sparkVels.push(new THREE.Vector3());
      this.sparkAges[i] = 1;
    }

    // Dynamic cyan-white point light illuminating wizard hands and nearby ground
    this.flashLight = new THREE.PointLight('#7ce0ff', 0, 18, 1.8);
    this.group.add(this.flashLight);
  }

  private createPalmOrb(): THREE.Group {
    const g = new THREE.Group();
    const core = new THREE.Mesh(this.sharedOctGeo, this.orbCoreMat);
    const halo = new THREE.Mesh(this.sharedHaloGeo, this.orbHaloMat);
    g.add(core, halo);
    g.renderOrder = 15;
    return g;
  }

  private pseudoNoise(n: number): number {
    const s = Math.sin(n * 127.1 + this.flickerSeed * 311.7) * 43758.5453123;
    return (s - Math.floor(s)) * 2 - 1;
  }

  public update(
    dt: number,
    elapsed: number,
    isCasting: boolean,
    camera: THREE.PerspectiveCamera,
    leftPalm: THREE.Vector3,
    rightPalm: THREE.Vector3,
    targetPoint: THREE.Vector3,
  ): void {
    if (isCasting && !this.active) {
      this.active = true;
      this.expandProgress = 0.08; // starts expanding outward from hands on cast start!
    } else if (!isCasting) {
      this.active = false;
    }

    this.intensity = THREE.MathUtils.damp(this.intensity, isCasting ? 1 : 0, isCasting ? 22 : 12, dt);

    if (this.intensity < 0.02 && !isCasting) {
      this.group.visible = false;
      this.flashLight.intensity = 0;
      this.expandProgress = 0;
      return;
    }

    this.group.visible = true;

    if (isCasting) {
      // Expand rapidly from 0 -> 1 over ~0.16s so arcs visibly shoot from hands to focal point
      this.expandProgress = Math.min(1, this.expandProgress + dt * 6.5);
    }

    this.rejitterTimer -= dt;
    if (this.rejitterTimer <= 0) {
      this.rejitterTimer = 0.036;
      this.flickerSeed = (this.flickerSeed + 1.37) % 1000;
    }

    // Interpolate current animated bolt reach so start feels explosive
    const reach = this.expandProgress;
    this.leftOrb.position.copy(leftPalm);
    this.rightOrb.position.copy(rightPalm);

    const orbScale = this.intensity * (0.85 + Math.sin(elapsed * 48) * 0.22);
    this.leftOrb.scale.setScalar(orbScale);
    this.rightOrb.scale.setScalar(orbScale);
    this.leftOrb.rotation.set(elapsed * 7, elapsed * 11, 0);
    this.rightOrb.rotation.set(-elapsed * 8, elapsed * 9, 0);

    // Focal burst sits at targetPoint (scales up once expanding arcs reach it)
    const arrivalScale = THREE.MathUtils.smoothstep(reach, 0.45, 1.0) * this.intensity;
    this.focalBurst.position.copy(targetPoint);
    this.focalBurst.scale.setScalar(arrivalScale * (0.9 + Math.sin(elapsed * 40) * 0.2));
    this.focalBurst.rotation.set(elapsed * 6.5, elapsed * 9.2, elapsed * 4.1);

    // Update dynamic light halfway between palms and target for magical terrain bounce
    this._mid.lerpVectors(leftPalm, rightPalm, 0.5).lerp(targetPoint, 0.65);
    this.flashLight.position.copy(this._mid);
    this.flashLight.intensity = this.intensity * (3.6 + Math.sin(elapsed * 52) * 0.9);

    // Material opacity fades cleanly on release
    this.coreMat.opacity = 0.96 * this.intensity;
    this.outerMat.opacity = 0.72 * this.intensity;
    this.orbCoreMat.opacity = 0.95 * this.intensity;
    this.orbHaloMat.opacity = 0.52 * this.intensity;
    this.sparkMat.opacity = 0.9 * this.intensity;

    // Update all 3D jagged lightning bolt ribbons
    const camPos = camera.position;
    for (let r = 0; r < this.ribbons.length; r++) {
      const bolt = this.ribbons[r];
      const start = bolt.side === -1 ? leftPalm : rightPalm;

      // Compute perpendicular basis for lateral arc jitter
      this._dir.subVectors(targetPoint, start);
      const fullLen = this._dir.length() || 1;
      this._dir.divideScalar(fullLen);
      this._upVec.set(0, 1, 0);
      if (Math.abs(this._dir.dot(this._upVec)) > 0.9) this._upVec.set(1, 0, 0);
      this._sideVec.crossVectors(this._dir, this._upVec).normalize();
      this._upVec.crossVectors(this._sideVec, this._dir).normalize();

      // Build polyline points from hand toward expanded focal point
      const spreadAmp = bolt.isCore ? 0.22 : 0.42;
      const bowDir = bolt.arcIndex === 1 ? 0.34 : bolt.arcIndex === 2 ? -0.34 : 0.08;
      const seedOffset = bolt.side * 19.3 + bolt.arcIndex * 7.1;

      for (let i = 0; i <= BOLT_SEGMENTS; i++) {
        const t = i / BOLT_SEGMENTS;
        const distT = t * reach;
        const pt = this._pts[i];
        pt.lerpVectors(start, targetPoint, distT);

        // Zero jitter at endpoints; maximum crackling arc in the middle
        const envelope = Math.sin(t * Math.PI);
        const jSide = this.pseudoNoise(i * 1.9 + seedOffset) * spreadAmp * envelope;
        const jUp = this.pseudoNoise(i * 3.1 + seedOffset + 41.2) * spreadAmp * 0.85 * envelope;
        const outwardBow = bowDir * envelope * bolt.side * (bolt.isCore ? 0.3 : 1.0);

        pt.addScaledVector(this._sideVec, jSide + outwardBow);
        pt.addScaledVector(this._upVec, jUp);
      }

      // Emit camera-facing ribbon triangles
      const arr = bolt.positions;
      let o = 0;
      const baseW = bolt.width * (0.75 + 0.35 * this.intensity);

      for (let i = 0; i < BOLT_SEGMENTS; i++) {
        this._curr.copy(this._pts[i]);
        this._next.copy(this._pts[i + 1]);

        const segDir = this._pA.subVectors(this._next, this._curr);
        this._toCam.subVectors(camPos, this._curr);
        this._perp.crossVectors(segDir, this._toCam).normalize();
        const w = baseW * (1 - (i / BOLT_SEGMENTS) * 0.28);
        this._perp.multiplyScalar(w);

        const c = this._curr;
        const n = this._next;
        const p = this._perp;

        // Triangle 1
        arr[o++] = c.x - p.x; arr[o++] = c.y - p.y; arr[o++] = c.z - p.z;
        arr[o++] = c.x + p.x; arr[o++] = c.y + p.y; arr[o++] = c.z + p.z;
        arr[o++] = n.x + p.x; arr[o++] = n.y + p.y; arr[o++] = n.z + p.z;

        // Triangle 2
        arr[o++] = c.x - p.x; arr[o++] = c.y - p.y; arr[o++] = c.z - p.z;
        arr[o++] = n.x + p.x; arr[o++] = n.y + p.y; arr[o++] = n.z + p.z;
        arr[o++] = n.x - p.x; arr[o++] = n.y - p.y; arr[o++] = n.z - p.z;
      }

      const posAttr = bolt.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
      posAttr.needsUpdate = true;
    }

    // Update radial sparks bursting off the focal impact point
    for (let i = 0; i < SPARK_COUNT; i++) {
      this.sparkAges[i] += dt * 3.8;
      const sp = this.sparkMeshes[i];

      if (this.sparkAges[i] >= 1) {
        if (isCasting && reach > 0.65) {
          this.sparkAges[i] = this.pseudoNoise(i * 5.7) * 0.15;
          sp.position.copy(targetPoint);
          const vel = this.sparkVels[i];
          vel.set(
            this.pseudoNoise(i * 11.3 + 2),
            this.pseudoNoise(i * 17.9 + 5) + 0.3,
            this.pseudoNoise(i * 23.1 + 9),
          ).normalize().multiplyScalar(3.5 + Math.abs(this.pseudoNoise(i * 3.3)) * 5.5);
          sp.visible = true;
        } else {
          sp.visible = false;
          continue;
        }
      }

      const life = Math.max(0, 1 - this.sparkAges[i]);
      sp.position.addScaledVector(this.sparkVels[i], dt);
      sp.scale.setScalar(life * this.intensity * 1.15);
      sp.rotation.set(elapsed * 12 + i, elapsed * 9, i);
    }
  }

  public dispose(): void {
    this.group.parent?.remove(this.group);
    for (const r of this.ribbons) {
      r.mesh.geometry.dispose();
    }
    this.sharedOctGeo.dispose();
    this.sharedHaloGeo.dispose();
    this.sharedRingGeo.dispose();
    this.sharedSparkGeo.dispose();
    for (const child of this.focalBurst.children) {
      if (child instanceof THREE.Mesh) {
        child.geometry.dispose();
      }
    }
    this.coreMat.dispose();
    this.outerMat.dispose();
    this.orbCoreMat.dispose();
    this.orbHaloMat.dispose();
    this.sparkMat.dispose();
  }
}
