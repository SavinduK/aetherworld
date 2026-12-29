import * as THREE from 'three';
import { AnimalTextureSet } from './textures';
import { AnimalSpeciesId } from './types';

export interface AnimalModelRig {
  root: THREE.Group;
  /** Pivot lifted/pitched for rearing (bear), sleeping (deer), crouching (wolf), or bobbing (wisp). */
  bodyPivot: THREE.Group;
  neckPivot: THREE.Group | null;
  headPivot: THREE.Group | null;
  tailPivot: THREE.Group | null;
  earLeft: THREE.Object3D | null;
  earRight: THREE.Object3D | null;
  /** [frontLeft, frontRight, backLeft, backRight] */
  legs: THREE.Group[];
  /** Orbiting shards group for Ice Wisp */
  orbitRing: THREE.Group | null;
  /** Ambient halo sprite for magical creatures */
  glowSprite: THREE.Sprite | null;
  /** World-space HP bar anchored above head */
  hpBarGroup: THREE.Group;
  hpFillMesh: THREE.Mesh;
  hpFillMat: THREE.MeshBasicMaterial;
  /** Primary material cloned per instance for clean hit flash / paralysis shimmer */
  primaryMat: THREE.MeshStandardMaterial;
  baseEmissiveHex: number;
  baseEmissiveIntensity: number;
  baseBodyY: number;
  eyeMat: THREE.MeshBasicMaterial | null;
  disposableMats: THREE.Material[];
}

export class AnimalAssetLibrary {
  private readonly sharedGeos: THREE.BufferGeometry[] = [];
  private readonly sharedMats: THREE.Material[] = [];
  private readonly tex: AnimalTextureSet;

  private readonly hpBgGeo: THREE.PlaneGeometry;
  private readonly hpFillGeo: THREE.PlaneGeometry;
  private readonly hpBgMat: THREE.MeshBasicMaterial;

  constructor(tex: AnimalTextureSet) {
    this.tex = tex;
    this.hpBgGeo = this.trackGeo(new THREE.PlaneGeometry(1.0, 0.11));
    this.hpFillGeo = this.trackGeo(new THREE.PlaneGeometry(0.92, 0.064));
    this.hpFillGeo.translate(0.46, 0, 0);
    this.hpBgMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: '#11161c',
        transparent: true,
        opacity: 0.72,
        depthTest: true,
      }),
    );
  }

  private trackGeo<T extends THREE.BufferGeometry>(g: T): T {
    this.sharedGeos.push(g);
    return g;
  }

  private trackMat<T extends THREE.Material>(m: T): T {
    this.sharedMats.push(m);
    return m;
  }

  // Cached shared primitives
  private _box?: THREE.BoxGeometry;
  private _cyl?: THREE.CylinderGeometry;
  private _cone?: THREE.ConeGeometry;
  private _sphere?: THREE.SphereGeometry;
  private _octa?: THREE.OctahedronGeometry;
  private _dodeca?: THREE.DodecahedronGeometry;

  private box(): THREE.BoxGeometry {
    return (this._box ??= this.trackGeo(new THREE.BoxGeometry(1, 1, 1)));
  }
  private cyl(): THREE.CylinderGeometry {
    return (this._cyl ??= this.trackGeo(new THREE.CylinderGeometry(0.5, 0.5, 1, 7)));
  }
  private cone(): THREE.ConeGeometry {
    return (this._cone ??= this.trackGeo(new THREE.ConeGeometry(0.5, 1, 6)));
  }
  private sphere(): THREE.SphereGeometry {
    return (this._sphere ??= this.trackGeo(new THREE.SphereGeometry(0.5, 8, 6)));
  }
  private octa(): THREE.OctahedronGeometry {
    return (this._octa ??= this.trackGeo(new THREE.OctahedronGeometry(0.5, 0)));
  }
  private dodeca(): THREE.DodecahedronGeometry {
    return (this._dodeca ??= this.trackGeo(new THREE.DodecahedronGeometry(0.5, 0)));
  }

  private makeHpBar(y: number, widthScale: number, fillHex: string): {
    hpBarGroup: THREE.Group;
    hpFillMesh: THREE.Mesh;
    hpFillMat: THREE.MeshBasicMaterial;
  } {
    const hpBarGroup = new THREE.Group();
    hpBarGroup.position.set(0, y, 0);
    hpBarGroup.scale.setScalar(widthScale);
    const bg = new THREE.Mesh(this.hpBgGeo, this.hpBgMat);
    hpBarGroup.add(bg);
    const hpFillMat = new THREE.MeshBasicMaterial({ color: fillHex, depthTest: true });
    const hpFillMesh = new THREE.Mesh(this.hpFillGeo, hpFillMat);
    hpFillMesh.position.set(-0.46, 0, 0.01);
    hpBarGroup.add(hpFillMesh);
    hpBarGroup.visible = false;
    return { hpBarGroup, hpFillMesh, hpFillMat };
  }

  private addBox(
    parent: THREE.Object3D,
    mat: THREE.Material,
    sx: number,
    sy: number,
    sz: number,
    px: number,
    py: number,
    pz: number,
    rx = 0,
    ry = 0,
    rz = 0,
    castShadow = true,
  ): THREE.Mesh {
    const m = new THREE.Mesh(this.box(), mat);
    m.scale.set(sx, sy, sz);
    m.position.set(px, py, pz);
    if (rx || ry || rz) m.rotation.set(rx, ry, rz);
    m.castShadow = castShadow;
    m.receiveShadow = false;
    parent.add(m);
    return m;
  }

  public buildModel(species: AnimalSpeciesId, isMale: boolean, scaleJitter = 1.0): AnimalModelRig {
    let rig: AnimalModelRig;
    switch (species) {
      case 'deer':
        rig = this.buildDeer(isMale);
        break;
      case 'wolf':
        rig = this.buildWolf();
        break;
      case 'moss_stag':
        rig = this.buildMossStag();
        break;
      case 'arctic_hare':
        rig = this.buildArcticHare();
        break;
      case 'polar_bear':
        rig = this.buildPolarBear();
        break;
      case 'ice_wisp':
        rig = this.buildIceWisp();
        break;
    }
    rig.root.scale.setScalar(scaleJitter);
    return rig;
  }

  /** 1. Deer — 1.2m shoulder, tan coat, cream belly, white tail patch, thin legs, large ears, forked male antlers. */
  private buildDeer(isMale: boolean): AnimalModelRig {
    const root = new THREE.Group();
    const disposableMats: THREE.Material[] = [];

    const coatMat = new THREE.MeshStandardMaterial({
      color: isMale ? '#a9794c' : '#bd8e5c',
      bumpMap: this.tex.furBump,
      bumpScale: 0.015,
      roughness: 0.88,
      metalness: 0.0,
    });
    const creamMat = new THREE.MeshStandardMaterial({
      color: '#efe2ce',
      roughness: 0.9,
      metalness: 0.0,
    });
    const whiteMat = new THREE.MeshStandardMaterial({
      color: '#f8f6f0',
      roughness: 0.9,
      metalness: 0.0,
    });
    const hoofMat = new THREE.MeshStandardMaterial({
      color: '#2c2520',
      roughness: 0.52,
      metalness: 0.05,
    });
    const antlerMat = new THREE.MeshStandardMaterial({
      color: '#d8c8ae',
      roughness: 0.72,
      metalness: 0.02,
    });
    disposableMats.push(coatMat, creamMat, whiteMat, hoofMat, antlerMat);

    const bodyPivot = new THREE.Group();
    bodyPivot.position.set(0, 1.04, 0);
    root.add(bodyPivot);

    // Primary slender torso
    this.addBox(bodyPivot, coatMat, 0.46, 0.44, 1.18, 0, 0, 0);
    // Slight chest slope & haunches
    this.addBox(bodyPivot, coatMat, 0.42, 0.46, 0.46, 0, 0.03, 0.36);
    // Cream belly plate
    this.addBox(bodyPivot, creamMat, 0.38, 0.14, 0.98, 0, -0.20, 0.02);
    // White rump patch
    this.addBox(bodyPivot, whiteMat, 0.36, 0.28, 0.14, 0, -0.04, -0.57);

    // Thin articulated legs (length 0.90m reaching cleanly to y=0 from bodyPivot at y=1.04)
    const legSpecs: Array<[number, number, number]> = [
      [-0.17, -0.14, 0.42],
      [0.17, -0.14, 0.42],
      [-0.17, -0.12, -0.44],
      [0.17, -0.12, -0.44],
    ];
    const legs: THREE.Group[] = [];
    for (let i = 0; i < 4; i++) {
      const [lx, ly, lz] = legSpecs[i];
      const legPivot = new THREE.Group();
      legPivot.position.set(lx, ly, lz);
      const isBack = i >= 2;
      if (isBack) {
        // Upper thigh taper
        this.addBox(legPivot, coatMat, 0.12, 0.36, 0.16, 0, -0.16, 0);
      } else {
        this.addBox(legPivot, coatMat, 0.095, 0.38, 0.105, 0, -0.18, 0);
      }
      // Lower slender shin
      this.addBox(legPivot, creamMat, 0.068, 0.46, 0.072, 0, -0.56, 0);
      // Dark cloven hoof resting flush at y = 0
      this.addBox(legPivot, hoofMat, 0.078, 0.12, 0.092, 0, -0.84, 0.015);
      bodyPivot.add(legPivot);
      legs.push(legPivot);
    }

    // Tail (lifts up straight when alarmed!)
    const tailPivot = new THREE.Group();
    tailPivot.position.set(0, 0.08, -0.58);
    this.addBox(tailPivot, whiteMat, 0.12, 0.24, 0.07, 0, -0.10, -0.04, 0.3);
    this.addBox(tailPivot, coatMat, 0.09, 0.18, 0.04, 0, -0.08, -0.07, 0.3);
    bodyPivot.add(tailPivot);

    // Graceful slender neck
    const neckPivot = new THREE.Group();
    neckPivot.position.set(0, 0.18, 0.48);
    this.addBox(neckPivot, coatMat, 0.22, 0.62, 0.26, 0, 0.26, 0.08, 0.38);
    this.addBox(neckPivot, creamMat, 0.15, 0.52, 0.08, 0, 0.24, 0.19, 0.38);
    bodyPivot.add(neckPivot);

    // Head + tapered snout + dark nose + eyes + large ears
    const headPivot = new THREE.Group();
    headPivot.position.set(0, 0.56, 0.20);
    neckPivot.add(headPivot);

    this.addBox(headPivot, coatMat, 0.23, 0.22, 0.30, 0, 0.02, 0.06);
    this.addBox(headPivot, coatMat, 0.14, 0.13, 0.24, 0, -0.02, 0.27);
    this.addBox(headPivot, whiteMat, 0.12, 0.06, 0.12, 0, -0.07, 0.28);
    this.addBox(headPivot, hoofMat, 0.075, 0.055, 0.055, 0, 0.01, 0.39);
    // Dark eyes
    this.addBox(headPivot, hoofMat, 0.035, 0.045, 0.045, -0.115, 0.04, 0.12, 0, 0, 0, false);
    this.addBox(headPivot, hoofMat, 0.035, 0.045, 0.045, 0.115, 0.04, 0.12, 0, 0, 0, false);

    // Large expressive cupped ears
    const earLeft = new THREE.Group();
    earLeft.position.set(-0.12, 0.12, -0.01);
    earLeft.rotation.set(-0.2, 0.25, 0.55);
    this.addBox(earLeft, coatMat, 0.09, 0.26, 0.055, 0, 0.12, 0);
    this.addBox(earLeft, creamMat, 0.05, 0.18, 0.02, 0, 0.12, 0.028, 0, 0, 0, false);
    headPivot.add(earLeft);

    const earRight = new THREE.Group();
    earRight.position.set(0.12, 0.12, -0.01);
    earRight.rotation.set(-0.2, -0.25, -0.55);
    this.addBox(earRight, coatMat, 0.09, 0.26, 0.055, 0, 0.12, 0);
    this.addBox(earRight, creamMat, 0.05, 0.18, 0.02, 0, 0.12, 0.028, 0, 0, 0, false);
    headPivot.add(earRight);

    // Forked antlers for bucks
    if (isMale) {
      for (const side of [-1, 1]) {
        const beam = new THREE.Group();
        beam.position.set(side * 0.075, 0.12, 0.02);
        beam.rotation.set(-0.28, side * 0.18, -side * 0.36);
        this.addBox(beam, antlerMat, 0.036, 0.36, 0.036, 0, 0.17, 0);
        // Inner tine
        this.addBox(beam, antlerMat, 0.026, 0.22, 0.026, -side * 0.05, 0.24, 0.09, 0.52, 0, side * 0.32);
        // Outer forked tip
        this.addBox(beam, antlerMat, 0.026, 0.25, 0.026, side * 0.06, 0.36, -0.04, -0.36, 0, -side * 0.38);
        // Brow tine
        this.addBox(beam, antlerMat, 0.022, 0.15, 0.022, side * 0.01, 0.12, 0.07, 0.85, 0, 0);
        headPivot.add(beam);
      }
    }

    const hp = this.makeHpBar(2.05, 0.9, '#e0a960');
    root.add(hp.hpBarGroup);
    disposableMats.push(hp.hpFillMat);

    return {
      root,
      bodyPivot,
      neckPivot,
      headPivot,
      tailPivot,
      earLeft,
      earRight,
      legs,
      orbitRing: null,
      glowSprite: null,
      hpBarGroup: hp.hpBarGroup,
      hpFillMesh: hp.hpFillMesh,
      hpFillMat: hp.hpFillMat,
      primaryMat: coatMat,
      baseEmissiveHex: 0x000000,
      baseEmissiveIntensity: 0,
      baseBodyY: 1.04,
      eyeMat: null,
      disposableMats,
    };
  }

  /** 2. Wolf — 0.8m shoulder, grey with darker back, pale muzzle, yellow eyes, bushy tail. */
  private buildWolf(): AnimalModelRig {
    const root = new THREE.Group();
    const disposableMats: THREE.Material[] = [];

    const greyMat = new THREE.MeshStandardMaterial({
      color: '#7d8389',
      bumpMap: this.tex.furBump,
      bumpScale: 0.02,
      roughness: 0.9,
      metalness: 0.0,
    });
    const darkBackMat = new THREE.MeshStandardMaterial({
      color: '#3c4147',
      roughness: 0.92,
      metalness: 0.0,
    });
    const paleMat = new THREE.MeshStandardMaterial({
      color: '#cfd4d8',
      roughness: 0.88,
      metalness: 0.0,
    });
    const noseMat = new THREE.MeshStandardMaterial({
      color: '#191c20',
      roughness: 0.42,
      metalness: 0.06,
    });
    const eyeMat = new THREE.MeshBasicMaterial({ color: '#f6c82e' });
    disposableMats.push(greyMat, darkBackMat, paleMat, noseMat, eyeMat);

    const bodyPivot = new THREE.Group();
    bodyPivot.position.set(0, 0.72, 0);
    root.add(bodyPivot);

    // Lean torso + darker saddle mantle
    this.addBox(bodyPivot, greyMat, 0.40, 0.36, 0.98, 0, 0, 0);
    this.addBox(bodyPivot, darkBackMat, 0.36, 0.14, 0.86, 0, 0.15, -0.02);
    // Broad chest ruff
    this.addBox(bodyPivot, paleMat, 0.38, 0.32, 0.30, 0, -0.02, 0.36);

    // Legs (0.58m down to ground y=0 from bodyPivot at y=0.72)
    const legSpecs: Array<[number, number, number]> = [
      [-0.14, -0.14, 0.34],
      [0.14, -0.14, 0.34],
      [-0.14, -0.14, -0.35],
      [0.14, -0.14, -0.35],
    ];
    const legs: THREE.Group[] = [];
    for (let i = 0; i < 4; i++) {
      const [lx, ly, lz] = legSpecs[i];
      const legPivot = new THREE.Group();
      legPivot.position.set(lx, ly, lz);
      this.addBox(legPivot, greyMat, 0.11, 0.32, 0.12, 0, -0.14, 0);
      this.addBox(legPivot, paleMat, 0.09, 0.24, 0.10, 0, -0.40, 0);
      this.addBox(legPivot, darkBackMat, 0.105, 0.08, 0.14, 0, -0.54, 0.025);
      bodyPivot.add(legPivot);
      legs.push(legPivot);
    }

    // Bushy tail
    const tailPivot = new THREE.Group();
    tailPivot.position.set(0, 0.06, -0.48);
    this.addBox(tailPivot, darkBackMat, 0.16, 0.16, 0.44, 0, -0.06, -0.22, -0.28);
    this.addBox(tailPivot, greyMat, 0.13, 0.13, 0.22, 0, -0.13, -0.46, -0.35);
    bodyPivot.add(tailPivot);

    // Neck + head (lifts skyward when howling!)
    const neckPivot = new THREE.Group();
    neckPivot.position.set(0, 0.10, 0.42);
    this.addBox(neckPivot, greyMat, 0.28, 0.28, 0.26, 0, 0.08, 0.08, 0.28);
    bodyPivot.add(neckPivot);

    const headPivot = new THREE.Group();
    headPivot.position.set(0, 0.18, 0.18);
    neckPivot.add(headPivot);

    this.addBox(headPivot, greyMat, 0.28, 0.24, 0.26, 0, 0.02, 0.06);
    this.addBox(headPivot, darkBackMat, 0.22, 0.09, 0.20, 0, 0.12, 0.02);
    // Pale muzzle
    this.addBox(headPivot, paleMat, 0.15, 0.12, 0.26, 0, -0.03, 0.26);
    this.addBox(headPivot, noseMat, 0.08, 0.055, 0.055, 0, 0.0, 0.39);
    // Glowing yellow eyes
    this.addBox(headPivot, eyeMat, 0.05, 0.038, 0.035, -0.09, 0.06, 0.18, 0, 0, 0, false);
    this.addBox(headPivot, eyeMat, 0.05, 0.038, 0.035, 0.09, 0.06, 0.18, 0, 0, 0, false);

    // Pointed alert ears
    const earLeft = new THREE.Mesh(this.cone(), darkBackMat);
    earLeft.scale.set(0.10, 0.17, 0.09);
    earLeft.position.set(-0.10, 0.19, 0.02);
    earLeft.rotation.set(0.1, 0, 0.22);
    earLeft.castShadow = true;
    headPivot.add(earLeft);

    const earRight = new THREE.Mesh(this.cone(), darkBackMat);
    earRight.scale.set(0.10, 0.17, 0.09);
    earRight.position.set(0.10, 0.19, 0.02);
    earRight.rotation.set(0.1, 0, -0.22);
    earRight.castShadow = true;
    headPivot.add(earRight);

    const hp = this.makeHpBar(1.38, 0.85, '#e85a5a');
    root.add(hp.hpBarGroup);
    disposableMats.push(hp.hpFillMat);

    return {
      root,
      bodyPivot,
      neckPivot,
      headPivot,
      tailPivot,
      earLeft,
      earRight,
      legs,
      orbitRing: null,
      glowSprite: null,
      hpBarGroup: hp.hpBarGroup,
      hpFillMesh: hp.hpFillMesh,
      hpFillMat: hp.hpFillMat,
      primaryMat: greyMat,
      baseEmissiveHex: 0x000000,
      baseEmissiveIntensity: 0,
      baseBodyY: 0.72,
      eyeMat,
      disposableMats,
    };
  }

  /** 3. Moss Stag — 2m shoulder, bark body, moss fur, branching wooden antlers with leaves, glowing green eyes. */
  private buildMossStag(): AnimalModelRig {
    const root = new THREE.Group();
    const disposableMats: THREE.Material[] = [];

    const barkMat = new THREE.MeshStandardMaterial({
      color: '#5b4533',
      map: this.tex.barkMap,
      roughness: 0.92,
      metalness: 0.02,
    });
    const mossMat = new THREE.MeshStandardMaterial({
      color: '#4e7f3a',
      bumpMap: this.tex.furBump,
      bumpScale: 0.03,
      roughness: 0.95,
      metalness: 0.0,
    });
    const leafMat = new THREE.MeshStandardMaterial({
      color: '#6fb34a',
      emissive: '#1e3c14',
      emissiveIntensity: 0.25,
      roughness: 0.72,
      metalness: 0.0,
    });
    const eyeMat = new THREE.MeshBasicMaterial({ color: '#5dff88' });
    const glowMat = new THREE.SpriteMaterial({
      map: this.tex.glowSprite,
      color: '#63ff8b',
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    disposableMats.push(barkMat, mossMat, leafMat, eyeMat, glowMat);

    const bodyPivot = new THREE.Group();
    bodyPivot.position.set(0, 1.72, 0);
    root.add(bodyPivot);

    // Imposing bark torso + draped lush moss fur mantle
    this.addBox(bodyPivot, barkMat, 0.76, 0.72, 1.88, 0, 0, 0);
    this.addBox(bodyPivot, mossMat, 0.84, 0.34, 1.56, 0, 0.30, 0.06);
    this.addBox(bodyPivot, mossMat, 0.88, 0.48, 0.68, 0, 0.14, 0.66);
    // Hanging mossy shoulder fringes
    this.addBox(bodyPivot, mossMat, 0.16, 0.34, 0.56, -0.44, -0.10, 0.58);
    this.addBox(bodyPivot, mossMat, 0.16, 0.34, 0.56, 0.44, -0.10, 0.58);

    // Sturdy root-like wooden legs (reach down 1.44m from y=1.72 to y=0)
    const legSpecs: Array<[number, number, number]> = [
      [-0.27, -0.28, 0.68],
      [0.27, -0.28, 0.68],
      [-0.27, -0.26, -0.70],
      [0.27, -0.26, -0.70],
    ];
    const legs: THREE.Group[] = [];
    for (let i = 0; i < 4; i++) {
      const [lx, ly, lz] = legSpecs[i];
      const legPivot = new THREE.Group();
      legPivot.position.set(lx, ly, lz);
      this.addBox(legPivot, barkMat, 0.19, 0.68, 0.21, 0, -0.32, 0);
      this.addBox(legPivot, mossMat, 0.22, 0.26, 0.24, 0, -0.12, 0);
      this.addBox(legPivot, barkMat, 0.14, 0.68, 0.15, 0, -0.96, 0);
      this.addBox(legPivot, barkMat, 0.20, 0.18, 0.24, 0, -1.36, 0.03);
      bodyPivot.add(legPivot);
      legs.push(legPivot);
    }

    // Mossy tail tuft
    const tailPivot = new THREE.Group();
    tailPivot.position.set(0, 0.12, -0.94);
    this.addBox(tailPivot, mossMat, 0.24, 0.34, 0.18, 0, -0.14, -0.06, 0.35);
    bodyPivot.add(tailPivot);

    // Towering wooden neck & head
    const neckPivot = new THREE.Group();
    neckPivot.position.set(0, 0.28, 0.80);
    this.addBox(neckPivot, barkMat, 0.36, 1.02, 0.42, 0, 0.42, 0.12, 0.34);
    this.addBox(neckPivot, mossMat, 0.42, 0.72, 0.24, 0, 0.44, -0.04, 0.34);
    bodyPivot.add(neckPivot);

    const headPivot = new THREE.Group();
    headPivot.position.set(0, 0.90, 0.30);
    neckPivot.add(headPivot);

    this.addBox(headPivot, barkMat, 0.38, 0.36, 0.46, 0, 0.04, 0.10);
    this.addBox(headPivot, barkMat, 0.24, 0.22, 0.38, 0, -0.04, 0.42);
    this.addBox(headPivot, mossMat, 0.32, 0.14, 0.28, 0, 0.22, 0.04);
    // Glowing emerald eyes
    this.addBox(headPivot, eyeMat, 0.06, 0.075, 0.075, -0.185, 0.08, 0.20, 0, 0, 0, false);
    this.addBox(headPivot, eyeMat, 0.06, 0.075, 0.075, 0.185, 0.08, 0.20, 0, 0, 0, false);

    // Ears
    const earLeft = new THREE.Mesh(this.box(), barkMat);
    earLeft.scale.set(0.11, 0.30, 0.07);
    earLeft.position.set(-0.22, 0.18, -0.02);
    earLeft.rotation.set(-0.2, 0.2, 0.65);
    headPivot.add(earLeft);

    const earRight = new THREE.Mesh(this.box(), barkMat);
    earRight.scale.set(0.11, 0.30, 0.07);
    earRight.position.set(0.22, 0.18, -0.02);
    earRight.rotation.set(-0.2, -0.2, -0.65);
    headPivot.add(earRight);

    // Majestic branching wooden antlers draped with green leaf clusters!
    for (const side of [-1, 1]) {
      const ant = new THREE.Group();
      ant.position.set(side * 0.14, 0.22, 0.04);
      ant.rotation.set(-0.22, side * 0.25, -side * 0.52);

      this.addBox(ant, barkMat, 0.085, 0.85, 0.085, 0, 0.42, 0);
      this.addBox(ant, barkMat, 0.065, 0.56, 0.065, side * 0.18, 0.72, -0.06, -0.22, 0, -side * 0.58);
      this.addBox(ant, barkMat, 0.055, 0.46, 0.055, -side * 0.12, 0.62, 0.22, 0.55, 0, side * 0.32);
      this.addBox(ant, barkMat, 0.05, 0.44, 0.05, side * 0.28, 1.02, 0.10, 0.28, 0, -side * 0.25);

      const leafOffsets: Array<[number, number, number, number]> = [
        [side * 0.16, 0.92, -0.10, 0.32],
        [-side * 0.18, 0.80, 0.36, 0.26],
        [side * 0.34, 1.24, 0.18, 0.30],
        [0.0, 0.84, 0.02, 0.22],
      ];
      for (const [lx, ly, lz, sc] of leafOffsets) {
        const lf = new THREE.Mesh(this.dodeca(), leafMat);
        lf.scale.set(sc * 1.15, sc * 0.78, sc);
        lf.position.set(lx, ly, lz);
        lf.castShadow = true;
        ant.add(lf);
      }
      headPivot.add(ant);
    }

    const glowSprite = new THREE.Sprite(glowMat);
    glowSprite.scale.set(1.5, 1.5, 1);
    glowSprite.position.set(0, 0.08, 0.32);
    headPivot.add(glowSprite);

    const hp = this.makeHpBar(3.95, 1.35, '#5dff88');
    root.add(hp.hpBarGroup);
    disposableMats.push(hp.hpFillMat);

    return {
      root,
      bodyPivot,
      neckPivot,
      headPivot,
      tailPivot,
      earLeft,
      earRight,
      legs,
      orbitRing: null,
      glowSprite,
      hpBarGroup: hp.hpBarGroup,
      hpFillMesh: hp.hpFillMesh,
      hpFillMat: hp.hpFillMat,
      primaryMat: barkMat,
      baseEmissiveHex: 0x0f2612,
      baseEmissiveIntensity: 0.15,
      baseBodyY: 1.72,
      eyeMat,
      disposableMats,
    };
  }

  /** 4. Arctic Hare — 0.4m, round white body, long black-tipped ears, big hind feet. */
  private buildArcticHare(): AnimalModelRig {
    const root = new THREE.Group();
    const disposableMats: THREE.Material[] = [];

    const whiteMat = new THREE.MeshStandardMaterial({
      color: '#f2f6fa',
      bumpMap: this.tex.furBump,
      bumpScale: 0.012,
      roughness: 0.9,
      metalness: 0.0,
    });
    const blackTipMat = new THREE.MeshStandardMaterial({
      color: '#181c22',
      roughness: 0.7,
      metalness: 0.0,
    });
    const noseMat = new THREE.MeshStandardMaterial({
      color: '#d89fa4',
      roughness: 0.55,
      metalness: 0.0,
    });
    disposableMats.push(whiteMat, blackTipMat, noseMat);

    const bodyPivot = new THREE.Group();
    bodyPivot.position.set(0, 0.24, 0);
    root.add(bodyPivot);

    // Round plump white body
    const body = new THREE.Mesh(this.sphere(), whiteMat);
    body.scale.set(0.32, 0.28, 0.42);
    body.castShadow = true;
    bodyPivot.add(body);

    // Fluffy cotton tail
    const tailPivot = new THREE.Group();
    tailPivot.position.set(0, 0.02, -0.21);
    const puff = new THREE.Mesh(this.sphere(), whiteMat);
    puff.scale.setScalar(0.11);
    tailPivot.add(puff);
    bodyPivot.add(tailPivot);

    // Front small paws & BIG hind feet
    const legs: THREE.Group[] = [];
    const frontOffsets: Array<[number, number, number]> = [
      [-0.08, -0.09, 0.14],
      [0.08, -0.09, 0.14],
    ];
    for (const [lx, ly, lz] of frontOffsets) {
      const lp = new THREE.Group();
      lp.position.set(lx, ly, lz);
      this.addBox(lp, whiteMat, 0.065, 0.14, 0.08, 0, -0.07, 0.02);
      bodyPivot.add(lp);
      legs.push(lp);
    }
    const backOffsets: Array<[number, number, number]> = [
      [-0.12, -0.06, -0.08],
      [0.12, -0.06, -0.08],
    ];
    for (const [lx, ly, lz] of backOffsets) {
      const lp = new THREE.Group();
      lp.position.set(lx, ly, lz);
      const thigh = new THREE.Mesh(this.sphere(), whiteMat);
      thigh.scale.set(0.12, 0.17, 0.18);
      thigh.position.set(0, -0.04, 0);
      thigh.castShadow = true;
      lp.add(thigh);
      // Big oversized snowshoe hind foot
      this.addBox(lp, whiteMat, 0.095, 0.065, 0.24, 0, -0.15, 0.08);
      bodyPivot.add(lp);
      legs.push(lp);
    }

    // Round head + pink nose + dark eyes + long black-tipped ears
    const headPivot = new THREE.Group();
    headPivot.position.set(0, 0.12, 0.18);
    bodyPivot.add(headPivot);

    const head = new THREE.Mesh(this.sphere(), whiteMat);
    head.scale.set(0.22, 0.20, 0.24);
    head.castShadow = true;
    headPivot.add(head);

    this.addBox(headPivot, noseMat, 0.045, 0.036, 0.04, 0, -0.02, 0.12, 0, 0, 0, false);
    this.addBox(headPivot, blackTipMat, 0.032, 0.036, 0.03, -0.08, 0.03, 0.085, 0, 0, 0, false);
    this.addBox(headPivot, blackTipMat, 0.032, 0.036, 0.03, 0.08, 0.03, 0.085, 0, 0, 0, false);

    // Long upright ears with black tips
    const earLeft = new THREE.Group();
    earLeft.position.set(-0.065, 0.08, -0.02);
    earLeft.rotation.set(-0.18, 0, 0.2);
    this.addBox(earLeft, whiteMat, 0.055, 0.22, 0.035, 0, 0.10, 0);
    this.addBox(earLeft, blackTipMat, 0.058, 0.08, 0.038, 0, 0.22, 0);
    headPivot.add(earLeft);

    const earRight = new THREE.Group();
    earRight.position.set(0.065, 0.08, -0.02);
    earRight.rotation.set(-0.18, 0, -0.2);
    this.addBox(earRight, whiteMat, 0.055, 0.22, 0.035, 0, 0.10, 0);
    this.addBox(earRight, blackTipMat, 0.058, 0.08, 0.038, 0, 0.22, 0);
    headPivot.add(earRight);

    const hp = this.makeHpBar(0.95, 0.65, '#8ce8ff');
    root.add(hp.hpBarGroup);
    disposableMats.push(hp.hpFillMat);

    return {
      root,
      bodyPivot,
      neckPivot: null,
      headPivot,
      tailPivot,
      earLeft,
      earRight,
      legs,
      orbitRing: null,
      glowSprite: null,
      hpBarGroup: hp.hpBarGroup,
      hpFillMesh: hp.hpFillMesh,
      hpFillMat: hp.hpFillMat,
      primaryMat: whiteMat,
      baseEmissiveHex: 0x000000,
      baseEmissiveIntensity: 0,
      baseBodyY: 0.24,
      eyeMat: null,
      disposableMats,
    };
  }

  /** 5. Polar Bear — 1.5m shoulder, cream-white, long neck, small ears, black nose, huge paws. */
  private buildPolarBear(): AnimalModelRig {
    const root = new THREE.Group();
    const disposableMats: THREE.Material[] = [];

    const furMat = new THREE.MeshStandardMaterial({
      color: '#eae5d8',
      bumpMap: this.tex.furBump,
      bumpScale: 0.025,
      roughness: 0.91,
      metalness: 0.0,
    });
    const darkMat = new THREE.MeshStandardMaterial({
      color: '#16191f',
      roughness: 0.34,
      metalness: 0.06,
    });
    const pawPadMat = new THREE.MeshStandardMaterial({
      color: '#2c2f34',
      roughness: 0.65,
      metalness: 0.0,
    });
    disposableMats.push(furMat, darkMat, pawPadMat);

    const bodyPivot = new THREE.Group();
    bodyPivot.position.set(0, 1.18, 0);
    root.add(bodyPivot);

    // Massive cream-white torso + shoulder hump
    this.addBox(bodyPivot, furMat, 0.98, 0.86, 1.92, 0, 0, 0);
    this.addBox(bodyPivot, furMat, 0.92, 0.28, 0.72, 0, 0.38, 0.36);
    this.addBox(bodyPivot, furMat, 0.94, 0.36, 0.66, 0, 0.14, -0.72);

    // Huge broad paws & thick legs (reach down 1.02m from y=1.18 to y=0)
    const legSpecs: Array<[number, number, number]> = [
      [-0.36, -0.26, 0.66],
      [0.36, -0.26, 0.66],
      [-0.36, -0.26, -0.68],
      [0.36, -0.26, -0.68],
    ];
    const legs: THREE.Group[] = [];
    for (let i = 0; i < 4; i++) {
      const [lx, ly, lz] = legSpecs[i];
      const legPivot = new THREE.Group();
      legPivot.position.set(lx, ly, lz);
      this.addBox(legPivot, furMat, 0.30, 0.78, 0.34, 0, -0.36, 0);
      // Huge wide polar paw with claws
      this.addBox(legPivot, furMat, 0.36, 0.20, 0.44, 0, -0.82, 0.08);
      this.addBox(legPivot, pawPadMat, 0.06, 0.07, 0.12, -0.11, -0.86, 0.31);
      this.addBox(legPivot, pawPadMat, 0.06, 0.07, 0.12, 0.0, -0.86, 0.32);
      this.addBox(legPivot, pawPadMat, 0.06, 0.07, 0.12, 0.11, -0.86, 0.31);
      bodyPivot.add(legPivot);
      legs.push(legPivot);
    }

    // Stubby bear tail
    const tailPivot = new THREE.Group();
    tailPivot.position.set(0, 0.16, -0.96);
    this.addBox(tailPivot, furMat, 0.18, 0.18, 0.16, 0, -0.06, -0.08);
    bodyPivot.add(tailPivot);

    // Distinctively long polar bear neck
    const neckPivot = new THREE.Group();
    neckPivot.position.set(0, 0.22, 0.86);
    this.addBox(neckPivot, furMat, 0.56, 0.52, 0.62, 0, 0.16, 0.22, -0.14);
    bodyPivot.add(neckPivot);

    // Head + small rounded ears + glossy black nose
    const headPivot = new THREE.Group();
    headPivot.position.set(0, 0.26, 0.52);
    neckPivot.add(headPivot);

    this.addBox(headPivot, furMat, 0.48, 0.42, 0.46, 0, 0.02, 0.12);
    this.addBox(headPivot, furMat, 0.28, 0.24, 0.34, 0, -0.05, 0.44);
    // Glossy black nose
    this.addBox(headPivot, darkMat, 0.15, 0.11, 0.08, 0, 0.01, 0.62);
    // Small dark eyes
    this.addBox(headPivot, darkMat, 0.06, 0.06, 0.05, -0.16, 0.09, 0.33, 0, 0, 0, false);
    this.addBox(headPivot, darkMat, 0.06, 0.06, 0.05, 0.16, 0.09, 0.33, 0, 0, 0, false);

    // Small rounded ears
    const earLeft = new THREE.Mesh(this.sphere(), furMat);
    earLeft.scale.set(0.14, 0.14, 0.09);
    earLeft.position.set(-0.20, 0.24, 0.06);
    headPivot.add(earLeft);

    const earRight = new THREE.Mesh(this.sphere(), furMat);
    earRight.scale.set(0.14, 0.14, 0.09);
    earRight.position.set(0.20, 0.24, 0.06);
    headPivot.add(earRight);

    const hp = this.makeHpBar(2.65, 1.35, '#ff685c');
    root.add(hp.hpBarGroup);
    disposableMats.push(hp.hpFillMat);

    return {
      root,
      bodyPivot,
      neckPivot,
      headPivot,
      tailPivot,
      earLeft,
      earRight,
      legs,
      orbitRing: null,
      glowSprite: null,
      hpBarGroup: hp.hpBarGroup,
      hpFillMesh: hp.hpFillMesh,
      hpFillMat: hp.hpFillMat,
      primaryMat: furMat,
      baseEmissiveHex: 0x000000,
      baseEmissiveIntensity: 0,
      baseBodyY: 1.18,
      eyeMat: null,
      disposableMats,
    };
  }

  /** 6. Ice Wisp — 0.5m floating blue-white crystal core, orbiting shards, frost glow. */
  private buildIceWisp(): AnimalModelRig {
    const root = new THREE.Group();
    const disposableMats: THREE.Material[] = [];

    const coreMat = new THREE.MeshStandardMaterial({
      color: '#ccf7ff',
      emissive: '#47c8ff',
      emissiveIntensity: 1.25,
      roughness: 0.14,
      metalness: 0.25,
    });
    const shardMat = new THREE.MeshStandardMaterial({
      color: '#a8ecff',
      emissive: '#3bb8f5',
      emissiveIntensity: 0.72,
      roughness: 0.2,
      metalness: 0.3,
    });
    const haloMat = new THREE.MeshBasicMaterial({
      color: '#7ee6ff',
      transparent: true,
      opacity: 0.38,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const glowMat = new THREE.SpriteMaterial({
      map: this.tex.glowSprite,
      color: '#88ecff',
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    disposableMats.push(coreMat, shardMat, haloMat, glowMat);

    const bodyPivot = new THREE.Group();
    bodyPivot.position.set(0, 1.35, 0);
    root.add(bodyPivot);

    // Core faceted crystal (~0.5m tall)
    const core = new THREE.Mesh(this.octa(), coreMat);
    core.scale.set(0.36, 0.52, 0.36);
    bodyPivot.add(core);

    const halo = new THREE.Mesh(this.octa(), haloMat);
    halo.scale.set(0.56, 0.72, 0.56);
    bodyPivot.add(halo);

    // Orbiting jagged ice shards
    const orbitRing = new THREE.Group();
    bodyPivot.add(orbitRing);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      const sh = new THREE.Mesh(this.octa(), shardMat);
      sh.scale.set(0.11, 0.26, 0.11);
      sh.position.set(Math.cos(a) * 0.56, Math.sin(i * 1.7) * 0.12, Math.sin(a) * 0.56);
      sh.rotation.set(0.4 + i * 0.6, a, 0.3);
      orbitRing.add(sh);
    }

    const glowSprite = new THREE.Sprite(glowMat);
    glowSprite.scale.set(1.85, 1.85, 1);
    bodyPivot.add(glowSprite);

    const hp = this.makeHpBar(2.15, 0.8, '#66e0ff');
    root.add(hp.hpBarGroup);
    disposableMats.push(hp.hpFillMat);

    return {
      root,
      bodyPivot,
      neckPivot: null,
      headPivot: null,
      tailPivot: null,
      earLeft: null,
      earRight: null,
      legs: [],
      orbitRing,
      glowSprite,
      hpBarGroup: hp.hpBarGroup,
      hpFillMesh: hp.hpFillMesh,
      hpFillMat: hp.hpFillMat,
      primaryMat: coreMat,
      baseEmissiveHex: 0x47c8ff,
      baseEmissiveIntensity: 1.25,
      baseBodyY: 1.35,
      eyeMat: null,
      disposableMats,
    };
  }

  public dispose(): void {
    for (const g of this.sharedGeos) g.dispose();
    for (const m of this.sharedMats) m.dispose();
  }
}
