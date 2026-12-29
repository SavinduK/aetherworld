import * as THREE from 'three';
import { SolidCollider } from '../types';
import {
  getMagicRuinsNearBounds,
  MagicRuinData,
  RUIN_CURB_OUTER_RADIUS,
  RUIN_INNER_RADIUS,
  RuinFallenPillar,
  RuinPillarPlacement,
} from './magicRuins';
import { MAGIC_TYPE_BY_ID, MagicTypeId } from './magicTypes';
import {
  CircleTextureSet,
  createMagicCircleTextures,
  createPillarRuneTexture,
  createRuinStoneTextures,
  RunePanelTextureSet,
  StoneTextureSet,
} from './runeTextures';

const LOAD_RUIN_RADIUS = 560; // load distant ruins early so monolith silhouettes frame the horizon

function makeRng(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Build a chamfered/weathered stone monolith shaft or plinth block with clean UVs,
 * subtle edge wear, vertical taper, and optional fractured angled top.
 * Bottom sits flush at y = 0; top reaches y = height.
 */
function buildSculptedMonolithGeo(
  widthBottom: number,
  depthBottom: number,
  widthTop: number,
  depthTop: number,
  height: number,
  bevel: number,
  seed: number,
  fracturedTop: boolean,
  fractureSlopeX = 0,
  fractureSlopeZ = 0,
): THREE.BufferGeometry {
  const rng = makeRng(seed);
  // 8-corner chamfered rectangle profile in XZ
  const makeOctRing = (w: number, d: number, b: number, y: number, chipAmp: number): Array<[number, number, number]> => {
    const hw = w * 0.5;
    const hd = d * 0.5;
    const bx = Math.min(b, hw * 0.42);
    const bz = Math.min(b, hd * 0.42);
    const pts: Array<[number, number]> = [
      [-hw + bx, hd],
      [hw - bx, hd],
      [hw, hd - bz],
      [hw, -hd + bz],
      [hw - bx, -hd],
      [-hw + bx, -hd],
      [-hw, -hd + bz],
      [-hw, hd - bz],
    ];
    return pts.map(([px, pz]) => {
      const chip = chipAmp > 0 ? 1 + (rng() - 0.5) * chipAmp : 1;
      const fx = px * chip;
      const fz = pz * chip;
      let fy = y;
      if (fracturedTop && y > height * 0.72) {
        fy += fx * fractureSlopeX + fz * fractureSlopeZ + (rng() - 0.5) * 0.14;
      }
      return [fx, fy, fz];
    });
  };

  const rings = fracturedTop ? 4 : 3;
  const ringPts: Array<Array<[number, number, number]>> = [];
  for (let r = 0; r <= rings; r++) {
    const t = r / rings;
    const w = widthBottom + (widthTop - widthBottom) * t;
    const d = depthBottom + (depthTop - depthBottom) * t;
    const b = bevel * (0.9 + 0.15 * t);
    const chip = r === 0 ? 0.04 : r === rings && fracturedTop ? 0.16 : 0.08;
    const y = height * t;
    ringPts.push(makeOctRing(w, d, b, y, chip));
  }

  // Emit crisp side quads + top cap with flat-ish bevel normals so carved edges catch sunlight nicely
  const pos: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];

  const pushTri = (
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
    ua: [number, number],
    ub: [number, number],
    uc: [number, number],
    ca: number,
    cb: number,
    cc: number,
  ): void => {
    pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    uv.push(ua[0], ua[1], ub[0], ub[1], uc[0], uc[1]);
    col.push(ca, ca, ca, cb, cb, cb, cc, cc, cc);
  };

  const n = 8;
  for (let r = 0; r < rings; r++) {
    const lo = ringPts[r];
    const hi = ringPts[r + 1];
    const v0 = r / rings;
    const v1 = (r + 1) / rings;
    const cLo = 0.78 + v0 * 0.24;
    const cHi = 0.78 + v1 * 0.24;

    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const u0 = i / n;
      const u1 = (i + 1) / n;
      pushTri(lo[i], lo[j], hi[j], [u0 * 2, v0 * Math.max(0.6, height * 0.45)], [u1 * 2, v0 * Math.max(0.6, height * 0.45)], [u1 * 2, v1 * Math.max(0.6, height * 0.45)], cLo, cLo, cHi);
      pushTri(lo[i], hi[j], hi[i], [u0 * 2, v0 * Math.max(0.6, height * 0.45)], [u1 * 2, v1 * Math.max(0.6, height * 0.45)], [u0 * 2, v1 * Math.max(0.6, height * 0.45)], cLo, cHi, cHi);
    }
  }

  // Top fractured cap
  const topRing = ringPts[rings];
  let cx = 0;
  let cy = 0;
  let cz = 0;
  for (let i = 0; i < n; i++) {
    cx += topRing[i][0];
    cy += topRing[i][1];
    cz += topRing[i][2];
  }
  cx /= n;
  cy = cy / n + (fracturedTop ? 0.14 + rng() * 0.18 : 0.03);
  cz /= n;
  const center: [number, number, number] = [cx, cy, cz];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    pushTri(topRing[i], topRing[j], center, [topRing[i][0] + 0.5, topRing[i][2] + 0.5], [topRing[j][0] + 0.5, topRing[j][2] + 0.5], [0.5, 0.5], 1.0, 1.0, 1.04);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Build a carved curved stone curb wedge slab extruded downward so it hugs uneven ground with no gaps.
 */
function buildCurbWedgeGeo(
  innerR: number,
  outerR: number,
  a0: number,
  a1: number,
  topHeight: number,
  sinkDepth: number,
): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  const segs = 5;

  for (let i = 0; i <= segs; i++) {
    const a = a0 + ((a1 - a0) * i) / segs;
    const x = Math.cos(a) * outerR;
    const y = Math.sin(a) * outerR;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  for (let i = segs; i >= 0; i--) {
    const a = a0 + ((a1 - a0) * i) / segs;
    const x = Math.cos(a) * innerR;
    const y = Math.sin(a) * innerR;
    shape.lineTo(x, y);
  }
  shape.closePath();

  const totalDepth = topHeight + sinkDepth;
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: totalDepth,
    bevelEnabled: true,
    bevelThickness: 0.045,
    bevelSize: 0.04,
    bevelSegments: 2,
    curveSegments: 4,
  });

  // Rotate from XY+Z extrude to XZ+Y upright, with top surface at +topHeight
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, -sinkDepth, 0);

  // Subtle vertex color ambient occlusion (darker bottom skirt, brighter top lip)
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const cols = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const py = pos.getY(i);
    const t = Math.max(0, Math.min(1, (py + sinkDepth * 0.45) / Math.max(0.1, totalDepth * 0.55)));
    const shade = 0.72 + t * 0.30;
    cols[i * 3] = shade;
    cols[i * 3 + 1] = shade;
    cols[i * 3 + 2] = shade;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Build a chiseled irregular stone slab or angular rubble chunk matching Image 1's foreground stones.
 */
function buildAngularStoneGeo(seed: number, isSlab: boolean): THREE.BufferGeometry {
  const rng = makeRng(seed);
  const sides = isSlab ? 6 : 6;
  const shape = new THREE.Shape();

  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2 + (rng() - 0.5) * 0.35;
    const rad = isSlab ? 0.48 + rng() * 0.24 : 0.42 + rng() * 0.26;
    const x = Math.cos(a) * rad;
    const y = Math.sin(a) * rad;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: isSlab ? 0.65 : 0.95,
    bevelEnabled: true,
    bevelThickness: isSlab ? 0.14 : 0.22,
    bevelSize: isSlab ? 0.12 : 0.18,
    bevelSegments: isSlab ? 2 : 1,
  });
  geo.rotateX(-Math.PI / 2);
  geo.center();

  // Gentle top bevel irregularity for natural broken limestone feel
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const cols = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const wobble = (Math.sin(x * 3.1 + seed) * Math.cos(z * 2.9 - seed)) * (isSlab ? 0.04 : 0.11);
    pos.setY(i, y + wobble);
    const shade = 0.78 + Math.max(0, Math.min(1, y + 0.55)) * 0.26;
    cols[i * 3] = shade;
    cols[i * 3 + 1] = shade;
    cols[i * 3 + 2] = shade;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Simple crossed olive grass blades for tiny tufts tucked along the ruin stone seams.
 */
function buildGrassTuftGeo(): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const bladeSpecs = [
    { ang: 0, h: 0.34, lean: 0.14, w: 0.05 },
    { ang: 1.1, h: 0.42, lean: 0.18, w: 0.055 },
    { ang: 2.3, h: 0.29, lean: 0.15, w: 0.048 },
    { ang: 3.4, h: 0.38, lean: 0.16, w: 0.052 },
    { ang: 4.7, h: 0.31, lean: 0.12, w: 0.045 },
    { ang: 5.5, h: 0.40, lean: 0.20, w: 0.05 },
  ];

  for (const b of bladeSpecs) {
    const ca = Math.cos(b.ang);
    const sa = Math.sin(b.ang);
    const tx = -sa * b.w;
    const tz = ca * b.w;
    const tipX = ca * b.lean;
    const tipZ = sa * b.lean;
    pos.push(
      -tx, 0, -tz,
      tx, 0, tz,
      tipX, b.h, tipZ,
    );
    // Darker olive at roots, warm sunlit sage at tips
    col.push(
      0.28, 0.36, 0.17,
      0.28, 0.36, 0.17,
      0.56, 0.64, 0.30,
    );
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

interface LoadedRuinInstance {
  data: MagicRuinData;
  group: THREE.Group;
  portalRing: THREE.Mesh;
  portalRingMat: THREE.MeshBasicMaterial;
  localGeos: THREE.BufferGeometry[];
  circleMat: THREE.MeshStandardMaterial;
  runeMats: THREE.MeshStandardMaterial[];
  baseEmissive: number;
  phase: number;
  unlocked: boolean;
}

/**
 * Manages procedural 3D Magic Ruins streamed around the player, matching Image 1
 * with 6 distinct magic school colors & sigils matching Image 2.
 */
export class MagicRuinRenderer {
  private readonly scene: THREE.Scene;
  private readonly maxAnisotropy: number;
  private readonly stoneTex: StoneTextureSet;
  private readonly slabGeos: THREE.BufferGeometry[] = [];
  private readonly chunkGeos: THREE.BufferGeometry[] = [];
  private readonly grassGeo: THREE.BufferGeometry;
  private readonly grassMat: THREE.MeshStandardMaterial;

  private readonly stoneMats = new Map<MagicTypeId, THREE.MeshStandardMaterial>();
  private readonly circleTexCache = new Map<MagicTypeId, CircleTextureSet>();
  private readonly runeTexCache = new Map<string, RunePanelTextureSet>();
  private readonly loaded = new Map<number, LoadedRuinInstance>();

  private readonly unlockedRuinIds = new Set<number>();

  private seedHash: number;
  private lastScanX = Number.NaN;
  private lastScanZ = Number.NaN;
  private lastOriginX = 0;
  private lastOriginZ = 0;

  constructor(scene: THREE.Scene, seedHash: number, maxAnisotropy: number) {
    this.scene = scene;
    this.seedHash = seedHash;
    this.maxAnisotropy = maxAnisotropy;

    this.stoneTex = createRuinStoneTextures(maxAnisotropy);

    for (let i = 0; i < 4; i++) {
      this.slabGeos.push(buildAngularStoneGeo(4100 + i * 71, true));
      this.chunkGeos.push(buildAngularStoneGeo(9200 + i * 83, false));
    }

    this.grassGeo = buildGrassTuftGeo();
    this.grassMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      vertexColors: true,
      roughness: 0.92,
      metalness: 0.0,
      side: THREE.DoubleSide,
    });
  }

  private getStoneMaterial(type: MagicTypeId): THREE.MeshStandardMaterial {
    let mat = this.stoneMats.get(type);
    if (!mat) {
      const def = MAGIC_TYPE_BY_ID[type];
      mat = new THREE.MeshStandardMaterial({
        color: def.stoneTintHex,
        map: this.stoneTex.map,
        bumpMap: this.stoneTex.bumpMap,
        bumpScale: 0.036,
        vertexColors: true,
        roughness: 0.88,
        metalness: 0.03,
      });
      this.stoneMats.set(type, mat);
    }
    return mat;
  }

  private getCircleTextures(type: MagicTypeId): CircleTextureSet {
    let set = this.circleTexCache.get(type);
    if (!set) {
      set = createMagicCircleTextures(type, this.maxAnisotropy);
      this.circleTexCache.set(type, set);
    }
    return set;
  }

  private getRuneTextures(type: MagicTypeId, variant: 0 | 1 | 2 | 3): RunePanelTextureSet {
    const key = `${type}_${variant}`;
    let set = this.runeTexCache.get(key);
    if (!set) {
      set = createPillarRuneTexture(type, variant, this.maxAnisotropy);
      this.runeTexCache.set(key, set);
    }
    return set;
  }

  public resetSeed(seedHash: number): void {
    this.seedHash = seedHash;
    this.unlockedRuinIds.clear();
    this.clearLoaded();
    this.lastScanX = Number.NaN;
    this.lastScanZ = Number.NaN;
  }

  public unlockRuin(ruinId: number): void {
    this.unlockedRuinIds.add(ruinId);
    const inst = this.loaded.get(ruinId);
    if (inst) {
      inst.unlocked = true;
      inst.portalRing.visible = true;
    }
  }

  public isRuinUnlocked(ruinId: number): boolean {
    return this.unlockedRuinIds.has(ruinId);
  }

  private clearLoaded(): void {
    for (const inst of this.loaded.values()) {
      this.scene.remove(inst.group);
      for (const g of inst.localGeos) g.dispose();
      inst.circleMat.dispose();
      inst.portalRingMat.dispose();
      for (const m of inst.runeMats) m.dispose();
    }
    this.loaded.clear();
  }

  private buildRuinInstance(data: MagicRuinData, originX: number, originZ: number): LoadedRuinInstance {
    const def = MAGIC_TYPE_BY_ID[data.magicType];
    const stoneMat = this.getStoneMaterial(data.magicType);
    const circleTex = this.getCircleTextures(data.magicType);
    const localGeos: THREE.BufferGeometry[] = [];
    const runeMats: THREE.MeshStandardMaterial[] = [];

    const group = new THREE.Group();
    group.position.set(data.x - originX, 0, data.z - originZ);

    // -------------------------------------------------------------------------
    // 1. Solid stone dais foundation + intact magic circle disc + subtle unlocked center ring
    // -------------------------------------------------------------------------
    const isUnlocked = this.unlockedRuinIds.has(data.id);
    const foundationDepth = data.platformFoundationDepth;

    const baseGeo = new THREE.CylinderGeometry(
      RUIN_INNER_RADIUS + 0.48,
      RUIN_INNER_RADIUS + 0.92,
      foundationDepth,
      28,
      1,
    );
    localGeos.push(baseGeo);
    const baseMesh = new THREE.Mesh(baseGeo, stoneMat);
    baseMesh.position.y = data.platformY - foundationDepth * 0.5 - 0.015;
    baseMesh.receiveShadow = true;
    baseMesh.castShadow = true;
    group.add(baseMesh);

    const discGeo = new THREE.CircleGeometry(RUIN_INNER_RADIUS, 48);
    discGeo.rotateX(-Math.PI / 2);
    discGeo.rotateY(data.rotationY);
    localGeos.push(discGeo);

    const circleMat = new THREE.MeshStandardMaterial({
      color: '#f2f0ea',
      map: circleTex.map,
      emissive: '#ffffff',
      emissiveMap: circleTex.emissiveMap,
      emissiveIntensity: def.emissiveIntensity,
      roughness: 0.78,
      metalness: 0.05,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });

    const discMesh = new THREE.Mesh(discGeo, circleMat);
    discMesh.position.y = data.platformY + 0.012;
    discMesh.receiveShadow = true;
    group.add(discMesh);

    // Subtle pulsing school-colored portal ring revealed after guardian defeat (signals Enter)
    const portalRingGeo = new THREE.RingGeometry(1.05, 1.38, 36);
    portalRingGeo.rotateX(-Math.PI / 2);
    localGeos.push(portalRingGeo);
    const portalRingMat = new THREE.MeshBasicMaterial({
      color: def.coreHex,
      transparent: true,
      opacity: 0.65,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const portalRing = new THREE.Mesh(portalRingGeo, portalRingMat);
    portalRing.position.y = data.platformY + 0.038;
    portalRing.visible = isUnlocked;
    group.add(portalRing);

    // -------------------------------------------------------------------------
    // 2. Curved outer curb ring stone blocks (each anchored down to local slope)
    // -------------------------------------------------------------------------
    for (let i = 0; i < data.curbStones.length; i++) {
      const cs = data.curbStones[i];
      const wedgeGeo = buildCurbWedgeGeo(
        cs.innerR + cs.radialOffset,
        cs.outerR + cs.radialOffset,
        cs.angleStart,
        cs.angleEnd,
        cs.height,
        cs.sinkDepth,
      );
      localGeos.push(wedgeGeo);
      const wedgeMesh = new THREE.Mesh(wedgeGeo, stoneMat);
      wedgeMesh.position.y = data.platformY - 0.14;
      wedgeMesh.rotation.x = cs.tiltX;
      wedgeMesh.rotation.z = cs.tiltZ;
      wedgeMesh.castShadow = true;
      wedgeMesh.receiveShadow = true;
      group.add(wedgeMesh);
    }

    // Helper for shared rune panel material per variant on this ruin
    const localRuneMatMap = new Map<number, THREE.MeshStandardMaterial>();
    const getLocalRuneMat = (variant: 0 | 1 | 2 | 3): THREE.MeshStandardMaterial => {
      let m = localRuneMatMap.get(variant);
      if (!m) {
        const tex = this.getRuneTextures(data.magicType, variant);
        m = new THREE.MeshStandardMaterial({
          color: '#ffffff',
          map: tex.map,
          emissive: '#ffffff',
          emissiveMap: tex.emissiveMap,
          emissiveIntensity: def.emissiveIntensity * 1.12,
          transparent: true,
          alphaTest: 0.06,
          depthWrite: false,
          roughness: 0.4,
          metalness: 0.0,
          polygonOffset: true,
          polygonOffsetFactor: -2,
          polygonOffsetUnits: -2,
        });
        localRuneMatMap.set(variant, m);
        runeMats.push(m);
      }
      return m;
    };

    // -------------------------------------------------------------------------
    // 3. Standing rune pillars on stepped plinths
    // -------------------------------------------------------------------------
    for (let i = 0; i < data.pillars.length; i++) {
      const p = data.pillars[i];
      const pGroup = this.buildStandingPillar(p, data.x, data.z, stoneMat, getLocalRuneMat, localGeos);
      group.add(pGroup);
    }

    // -------------------------------------------------------------------------
    // 4. Fallen / toppled rune pillar segments
    // -------------------------------------------------------------------------
    for (let i = 0; i < data.fallenPillars.length; i++) {
      const fp = data.fallenPillars[i];
      const fGroup = this.buildFallenPillar(fp, data.x, data.z, stoneMat, getLocalRuneMat, localGeos);
      group.add(fGroup);
    }

    // -------------------------------------------------------------------------
    // 5. Scattered stepping slabs & angular rubble stones (embedded into slope)
    // -------------------------------------------------------------------------
    for (let i = 0; i < data.slabs.length; i++) {
      const s = data.slabs[i];
      const geoPool = s.kind === 'slab' ? this.slabGeos : this.chunkGeos;
      const geo = geoPool[s.seed % geoPool.length];
      const mesh = new THREE.Mesh(geo, stoneMat);
      const embed = (s.kind === 'slab' ? s.scaleY * 0.36 : s.scaleY * 0.42) + s.extraSink;
      mesh.position.set(s.x - data.x, s.groundY + s.scaleY * 0.5 - embed, s.z - data.z);
      mesh.rotation.set(s.tiltX, s.rotY, s.tiltZ, 'XZY');
      mesh.scale.set(s.scaleX, s.scaleY, s.scaleZ);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    }

    // -------------------------------------------------------------------------
    // 6. Small stylized grass tufts nestled around curb cracks & pedestals
    // -------------------------------------------------------------------------
    if (data.grassTufts.length > 0) {
      const tuftMesh = new THREE.InstancedMesh(this.grassGeo, this.grassMat, data.grassTufts.length);
      const mat4 = new THREE.Matrix4();
      const pos = new THREE.Vector3();
      const quat = new THREE.Quaternion();
      const euler = new THREE.Euler();
      const scale = new THREE.Vector3();
      const color = new THREE.Color();

      for (let i = 0; i < data.grassTufts.length; i++) {
        const t = data.grassTufts[i];
        pos.set(t.x - data.x, t.groundY - 0.08, t.z - data.z);
        euler.set(0, t.rotY, 0);
        quat.setFromEuler(euler);
        scale.setScalar(t.scale);
        mat4.compose(pos, quat, scale);
        tuftMesh.setMatrixAt(i, mat4);
        color.setRGB(t.shade, t.shade, t.shade);
        tuftMesh.setColorAt(i, color);
      }
      tuftMesh.instanceMatrix.needsUpdate = true;
      if (tuftMesh.instanceColor) tuftMesh.instanceColor.needsUpdate = true;
      tuftMesh.receiveShadow = true;
      group.add(tuftMesh);
    }

    this.scene.add(group);
    return {
      data,
      group,
      portalRing,
      portalRingMat,
      localGeos,
      circleMat,
      runeMats,
      baseEmissive: def.emissiveIntensity,
      phase: (data.id % 628) * 0.01,
      unlocked: isUnlocked,
    };
  }

  private buildStandingPillar(
    p: RuinPillarPlacement,
    ruinX: number,
    ruinZ: number,
    stoneMat: THREE.MeshStandardMaterial,
    getRuneMat: (v: 0 | 1 | 2 | 3) => THREE.MeshStandardMaterial,
    localGeos: THREE.BufferGeometry[],
  ): THREE.Group {
    const pg = new THREE.Group();
    const sink = p.sinkDepth; // anchor plinth deep past the lowest terrain corner
    pg.position.set(p.x - ruinX, p.groundY, p.z - ruinZ);
    pg.rotation.set(p.tiltX, p.rotY, p.tiltZ, 'YXZ');

    // Lower wide plinth base (extending down by `sink`)
    const lowerH = p.plinthHeight * 0.58 + sink;
    const lowerGeo = buildSculptedMonolithGeo(
      p.plinthSize * 1.18,
      p.plinthSize * 1.18,
      p.plinthSize * 1.02,
      p.plinthSize * 1.02,
      lowerH,
      0.16,
      p.seed + 11,
      false,
    );
    localGeos.push(lowerGeo);
    const lowerMesh = new THREE.Mesh(lowerGeo, stoneMat);
    lowerMesh.position.y = -sink;
    lowerMesh.castShadow = true;
    lowerMesh.receiveShadow = true;
    pg.add(lowerMesh);

    // Upper stepped plinth collar
    const upperY = p.plinthHeight * 0.58;
    const upperH = p.plinthHeight * 0.44;
    const upperGeo = buildSculptedMonolithGeo(
      p.plinthSize * 0.88,
      p.plinthSize * 0.88,
      p.plinthSize * 0.78,
      p.plinthSize * 0.78,
      upperH,
      0.12,
      p.seed + 23,
      false,
    );
    localGeos.push(upperGeo);
    const upperMesh = new THREE.Mesh(upperGeo, stoneMat);
    upperMesh.position.y = upperY - 0.04;
    upperMesh.castShadow = true;
    upperMesh.receiveShadow = true;
    pg.add(upperMesh);

    // Main weathered stone shaft (tapered upward; broken pillars get fractured angled tops)
    const shaftY = upperY + upperH - 0.08;
    const topW = p.width * (p.kind === 'tall' ? 0.90 : 0.86);
    const topD = p.depth * (p.kind === 'tall' ? 0.90 : 0.86);
    const fractured = p.kind !== 'tall' || !p.hasCap;
    const shaftGeo = buildSculptedMonolithGeo(
      p.width,
      p.depth,
      topW,
      topD,
      p.shaftHeight,
      0.14,
      p.seed + 37,
      fractured,
      fractured ? ((p.seed % 11) - 5) * 0.08 : 0,
      fractured ? (((p.seed >> 3) % 11) - 5) * 0.07 : 0,
    );
    localGeos.push(shaftGeo);
    const shaftMesh = new THREE.Mesh(shaftGeo, stoneMat);
    shaftMesh.position.y = shaftY;
    shaftMesh.castShadow = true;
    shaftMesh.receiveShadow = true;
    pg.add(shaftMesh);

    // Optional weathered cap stone atop tall heroic monoliths (just like Image 1!)
    if (p.hasCap) {
      const capGeo = buildSculptedMonolithGeo(
        p.width * 1.12,
        p.depth * 1.10,
        p.width * 0.98,
        p.depth * 0.96,
        0.58,
        0.15,
        p.seed + 59,
        true,
        ((p.seed % 7) - 3) * 0.06,
        (((p.seed >> 2) % 7) - 3) * 0.05,
      );
      localGeos.push(capGeo);
      const capMesh = new THREE.Mesh(capGeo, stoneMat);
      capMesh.position.set(p.capOffsetX, shaftY + p.shaftHeight - 0.06, p.capOffsetZ);
      capMesh.rotation.set(p.capTiltX, 0, p.capTiltZ);
      capMesh.castShadow = true;
      capMesh.receiveShadow = true;
      pg.add(capMesh);
    }

    // Carved glowing vertical runes inset flush on front (+Z, facing circle center) and back (-Z)
    if (p.shaftHeight >= 0.42 && (p.showRuneFront || p.showRuneBack)) {
      const runeMat = getRuneMat(p.runeVariant);
      const panelH = Math.min(p.shaftHeight * 0.80, 3.15);
      const panelW = Math.min(p.width * 0.62, panelH * 0.34);
      const panelGeo = new THREE.PlaneGeometry(panelW, panelH);
      localGeos.push(panelGeo);

      const midY = shaftY + p.shaftHeight * 0.48;
      const midD = (p.depth + topD) * 0.25;
      const taperSlope = Math.atan2((p.depth - topD) * 0.5, Math.max(0.2, p.shaftHeight));

      if (p.showRuneFront) {
        const fMesh = new THREE.Mesh(panelGeo, runeMat);
        fMesh.position.set(0, midY, midD + 0.018);
        fMesh.rotation.x = -taperSlope;
        pg.add(fMesh);
      }
      if (p.showRuneBack) {
        const bMesh = new THREE.Mesh(panelGeo, runeMat);
        bMesh.position.set(0, midY, -(midD + 0.018));
        bMesh.rotation.set(taperSlope, Math.PI, 0);
        pg.add(bMesh);
      }
    }

    return pg;
  }

  private buildFallenPillar(
    fp: RuinFallenPillar,
    ruinX: number,
    ruinZ: number,
    stoneMat: THREE.MeshStandardMaterial,
    getRuneMat: (v: 0 | 1 | 2 | 3) => THREE.MeshStandardMaterial,
    localGeos: THREE.BufferGeometry[],
  ): THREE.Group {
    const fg = new THREE.Group();
    fg.position.set(fp.x - ruinX, fp.groundY + fp.depth * 0.14, fp.z - ruinZ);
    fg.rotation.set(fp.pitch, fp.rotY, fp.roll, 'YXZ');

    const bodyGeo = buildSculptedMonolithGeo(
      fp.width,
      fp.depth,
      fp.width * 0.92,
      fp.depth * 0.92,
      fp.length,
      0.13,
      fp.seed + 71,
      true,
      0.14,
      -0.09,
    );
    // Lay pillar horizontally along local Z
    bodyGeo.rotateX(Math.PI / 2);
    bodyGeo.translate(0, 0, -fp.length * 0.5);
    localGeos.push(bodyGeo);

    const bodyMesh = new THREE.Mesh(bodyGeo, stoneMat);
    bodyMesh.castShadow = true;
    bodyMesh.receiveShadow = true;
    fg.add(bodyMesh);

    // Glowing rune panel etched along the exposed upper side face
    const runeMat = getRuneMat(fp.runeVariant);
    const panelH = fp.length * 0.72;
    const panelW = fp.width * 0.58;
    const panelGeo = new THREE.PlaneGeometry(panelW, panelH);
    panelGeo.rotateX(-Math.PI / 2);
    localGeos.push(panelGeo);

    const rMesh = new THREE.Mesh(panelGeo, runeMat);
    rMesh.position.set(0, fp.depth * 0.48 + 0.018, 0);
    fg.add(rMesh);

    return fg;
  }

  /**
   * Append solid cylinder colliders for all standing pillars of nearby loaded ruins.
   */
  public appendColliders(
    gx: number,
    gz: number,
    radius: number,
    out: SolidCollider[],
    offset: number,
  ): number {
    let count = offset;
    for (const inst of this.loaded.values()) {
      const r = inst.data;
      const dxR = r.x - gx;
      const dzR = r.z - gz;
      if (dxR * dxR + dzR * dzR > (radius + 10) * (radius + 10)) continue;

      for (let i = 0; i < r.pillars.length; i++) {
        const p = r.pillars[i];
        const dx = p.x - gx;
        const dz = p.z - gz;
        const reach = radius + p.colliderRadius;
        if (dx * dx + dz * dz > reach * reach) continue;

        if (count < out.length) {
          const slot = out[count];
          slot.x = p.x;
          slot.z = p.z;
          slot.baseY = p.groundY - 0.5;
          slot.height = p.totalHeight + 0.5;
          slot.radius = p.colliderRadius;
          slot.kind = 'rock';
        } else {
          out.push({
            x: p.x,
            z: p.z,
            baseY: p.groundY - 0.5,
            height: p.totalHeight + 0.5,
            radius: p.colliderRadius,
            kind: 'rock',
          });
        }
        count++;
      }
    }
    return count;
  }

  /**
   * Return standable surface height Y when the player stands on a ruin's magic circle stone dais
   * or curb ring; otherwise returns null.
   */
  public getSupportFloorY(gx: number, gz: number, feetY: number): number | null {
    let bestY: number | null = null;
    for (const inst of this.loaded.values()) {
      const r = inst.data;
      const dx = gx - r.x;
      const dz = gz - r.z;
      const dSq = dx * dx + dz * dz;
      const standR = RUIN_CURB_OUTER_RADIUS + 0.12;
      if (dSq > standR * standR) continue;

      // Slightly higher stone floor on inner circle disc vs slightly lower curb step
      const dist = Math.sqrt(dSq);
      const stepY = dist <= RUIN_INNER_RADIUS + 0.12 ? r.platformY + 0.02 : r.platformY + 0.08;
      if (feetY >= stepY - 0.72) {
        if (bestY === null || stepY > bestY) {
          bestY = stepY;
        }
      }
    }
    return bestY;
  }

  public update(
    elapsed: number,
    playerGX: number,
    playerGZ: number,
    originX: number,
    originZ: number,
    dt = 0.016,
  ): void {
    const movedFar =
      Number.isNaN(this.lastScanX) ||
      Math.hypot(playerGX - this.lastScanX, playerGZ - this.lastScanZ) > 96;
    const originChanged = originX !== this.lastOriginX || originZ !== this.lastOriginZ;

    if (movedFar) {
      this.lastScanX = playerGX;
      this.lastScanZ = playerGZ;
      const nearby = getMagicRuinsNearBounds(
        playerGX - LOAD_RUIN_RADIUS,
        playerGX + LOAD_RUIN_RADIUS,
        playerGZ - LOAD_RUIN_RADIUS,
        playerGZ + LOAD_RUIN_RADIUS,
        this.seedHash,
      );
      const keepIds = new Set<number>();
      for (let i = 0; i < nearby.length; i++) {
        const r = nearby[i];
        keepIds.add(r.id);
        if (!this.loaded.has(r.id)) {
          this.loaded.set(r.id, this.buildRuinInstance(r, originX, originZ));
        }
      }
      for (const [id, inst] of this.loaded) {
        if (!keepIds.has(id)) {
          this.scene.remove(inst.group);
          for (const g of inst.localGeos) g.dispose();
          inst.circleMat.dispose();
          inst.portalRingMat.dispose();
          for (const m of inst.runeMats) m.dispose();
          this.loaded.delete(id);
        }
      }
    }

    if (originChanged) {
      this.lastOriginX = originX;
      this.lastOriginZ = originZ;
      for (const inst of this.loaded.values()) {
        inst.group.position.set(inst.data.x - originX, 0, inst.data.z - originZ);
      }
    }

    // Subtle organic breathing glow on magic circles, carved pillar runes & unlocked portal ring
    for (const inst of this.loaded.values()) {
      const pulse = 0.88 + 0.16 * Math.sin(elapsed * 1.65 + inst.phase);
      inst.circleMat.emissiveIntensity = inst.baseEmissive * pulse;
      for (let i = 0; i < inst.runeMats.length; i++) {
        inst.runeMats[i].emissiveIntensity = inst.baseEmissive * 1.12 * pulse;
      }
      if (inst.unlocked) {
        const rp = 0.5 + 0.5 * Math.sin(elapsed * 3.1 + inst.phase);
        inst.portalRing.scale.setScalar(0.92 + rp * 0.16);
        inst.portalRingMat.opacity = 0.34 + rp * 0.42;
      }
    }
  }

  public dispose(): void {
    this.clearLoaded();
    for (const g of this.slabGeos) g.dispose();
    for (const g of this.chunkGeos) g.dispose();
    this.grassGeo.dispose();
    this.grassMat.dispose();
    for (const m of this.stoneMats.values()) m.dispose();
    this.stoneMats.clear();
    for (const t of this.circleTexCache.values()) t.dispose();
    this.circleTexCache.clear();
    for (const t of this.runeTexCache.values()) t.dispose();
    this.runeTexCache.clear();
    this.stoneTex.dispose();
  }
}
