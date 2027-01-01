import * as THREE from 'three';
import { CHUNK_SIZE, SEA_LEVEL, SolidCollider } from '../types';
import { mix32 } from '../noise';
import { sampleTerrainFull } from '../terrainMath';
import {
  getMagicRuinsNearBounds,
  RUIN_PROP_CLEARING_RADIUS,
  RUIN_TREE_CLEARING_RADIUS,
} from '../structures/magicRuins';
import {
  ChunkVegetationState,
  computeSuitability,
  generateChunkVegetation,
  PlantInstance,
  stepChunkVegetation,
  tryCreateDynamicPlant,
} from './simulation';
import { VEG_CELL_SIZE, VEG_GRID_DIM } from './environment';
import { ALL_SPECIES, SPECIES_BY_ID, SpeciesDefinition, SpeciesId } from './species';

const VARIATION_COUNT = 4;

// ============================================================================
// Deterministic seeded PRNG strictly for procedural mesh & texture generation
// ============================================================================
function makeRng(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ============================================================================
// Lightweight indexed geometry accumulator
// ============================================================================
interface GeoBuilder {
  pos: number[];
  norm: number[];
  uv: number[];
  col: number[];
  idx: number[];
}

function createGeoBuilder(): GeoBuilder {
  return { pos: [], norm: [], uv: [], col: [], idx: [] };
}

function finalizeGeo(b: GeoBuilder): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(b.norm, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
  if (b.col.length > 0) {
    geo.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3));
  }
  geo.setIndex(b.idx);
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

const _tmpA = new THREE.Vector3();
const _tmpB = new THREE.Vector3();
const _tmpC = new THREE.Vector3();
const _tangent = new THREE.Vector3();
const _bitangent = new THREE.Vector3();
const _upRef = new THREE.Vector3(0, 1, 0);
const _altRef = new THREE.Vector3(1, 0, 0);
const _ringP = new THREE.Vector3();
const _ringN = new THREE.Vector3();

/**
 * Append a smooth tapered, curved trunk/branch tube with optional flared root base and ribs.
 * AO vertex colors stay in warm readable range (0.78..1.0) so bark is NEVER near black.
 */
function appendCurvedBranch(
  b: GeoBuilder,
  p0: THREE.Vector3,
  p1: THREE.Vector3,
  p2: THREE.Vector3,
  r0: number,
  r1: number,
  radialSegs: number,
  heightSegs: number,
  aoBottom = 0.78,
  aoTop = 1.0,
  uvVScale = 1.4,
  ribs = 0,
  rootFlare = 0,
  flareLobes = 4,
): void {
  const baseVert = b.pos.length / 3;
  const cols = radialSegs + 1;

  for (let iy = 0; iy <= heightSegs; iy++) {
    const t = iy / heightSegs;
    const it = 1 - t;
    _ringP.set(
      it * it * p0.x + 2 * it * t * p1.x + t * t * p2.x,
      it * it * p0.y + 2 * it * t * p1.y + t * t * p2.y,
      it * it * p0.z + 2 * it * t * p1.z + t * t * p2.z,
    );
    _tangent.set(
      2 * it * (p1.x - p0.x) + 2 * t * (p2.x - p1.x),
      2 * it * (p1.y - p0.y) + 2 * t * (p2.y - p1.y),
      2 * it * (p1.z - p0.z) + 2 * t * (p2.z - p1.z),
    ).normalize();

    const ref = Math.abs(_tangent.dot(_upRef)) > 0.9 ? _altRef : _upRef;
    _tmpA.crossVectors(_tangent, ref).normalize();
    _bitangent.crossVectors(_tangent, _tmpA).normalize();

    const baseR = r0 + (r1 - r0) * t;
    const ao = aoBottom + (aoTop - aoBottom) * t;
    const flareT = rootFlare > 0 && t < 0.28 ? Math.pow(1 - t / 0.28, 2) : 0;

    for (let ix = 0; ix <= radialSegs; ix++) {
      const u = ix / radialSegs;
      const theta = u * Math.PI * 2;
      const ribMod = ribs > 0 ? 1 + Math.sin(theta * ribs) * 0.11 : 1;
      const flareMod = flareT > 0
        ? 1 + rootFlare * flareT * (0.82 + 0.28 * Math.cos(theta * flareLobes))
        : 1;
      const rad = Math.max(0.014, baseR * ribMod * flareMod);
      const ca = Math.cos(theta);
      const sa = Math.sin(theta);

      _ringN.set(
        _tmpA.x * ca + _bitangent.x * sa,
        _tmpA.y * ca + _bitangent.y * sa,
        _tmpA.z * ca + _bitangent.z * sa,
      ).normalize();

      b.pos.push(
        _ringP.x + _ringN.x * rad,
        _ringP.y + _ringN.y * rad,
        _ringP.z + _ringN.z * rad,
      );
      b.norm.push(_ringN.x, _ringN.y, _ringN.z);
      b.uv.push(u * 2, t * uvVScale);
      b.col.push(ao, ao, ao);
    }
  }

  for (let iy = 0; iy < heightSegs; iy++) {
    for (let ix = 0; ix < radialSegs; ix++) {
      const a = baseVert + iy * cols + ix;
      const bIdx = a + 1;
      const c = a + cols;
      const d = c + 1;
      b.idx.push(a, c, bIdx);
      b.idx.push(bIdx, c, d);
    }
  }

  if (r1 > 0.025) {
    const capCenterIdx = b.pos.length / 3;
    b.pos.push(p2.x, p2.y, p2.z);
    b.norm.push(_tangent.x, _tangent.y, _tangent.z);
    b.uv.push(0.5, 0.5);
    b.col.push(aoTop, aoTop, aoTop);
    const lastRow = baseVert + heightSegs * cols;
    for (let ix = 0; ix < radialSegs; ix++) {
      b.idx.push(lastRow + ix, capCenterIdx, lastRow + ix + 1);
    }
  }
}

/**
 * Append a curved leaf/frond/grass card with normals strongly biased outward AND upward
 * from the canopy center so foliage crowns stay lush and evenly sunlit from every angle.
 */
function appendLeafCard(
  b: GeoBuilder,
  center: THREE.Vector3,
  width: number,
  height: number,
  rotY: number,
  pitch: number,
  roll: number,
  droop: number,
  canopyCenter: THREE.Vector3,
  tintR: number,
  tintG: number,
  tintB: number,
  anchorBottom = false,
  vFold = 0,
): void {
  const baseVert = b.pos.length / 3;
  const quat = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, rotY, roll, 'YXZ'));

  const yMin = anchorBottom ? 0 : -height * 0.5;
  const yMax = anchorBottom ? height : height * 0.5;
  const xHalf = width * 0.5;

  // 3×3 arched grid when vFold > 0 (sculpted palm fronds), 2×3 curved quad otherwise
  const cols = vFold !== 0 ? 3 : 2;
  const rowsY = [0, 0.5, 1];

  for (let ri = 0; ri < rowsY.length; ri++) {
    const v = rowsY[ri];
    const y = yMin + (yMax - yMin) * v;
    const widthScale = v === 0.5 ? 1.04 : v === 1 ? 0.94 : 1.0;
    const zArch = v === 0.5 ? droop * 0.58 : v === 1 ? -droop * 0.48 : 0;

    for (let ci = 0; ci < cols; ci++) {
      const u = cols === 2 ? ci : ci * 0.5;
      const xLocal = (u * 2 - 1) * xHalf * widthScale;
      const zFold = cols === 3 && ci !== 1 ? -Math.abs(vFold) * (0.5 + 0.5 * v) : 0;
      _tmpA.set(xLocal, y, zArch + zFold).applyQuaternion(quat).add(center);

      // Outward radial direction from crown center blended strongly upward (+Y)
      _tmpB.subVectors(_tmpA, canopyCenter);
      if (_tmpB.lengthSq() < 1e-4) _tmpB.set(0, 1, 0);
      _tmpB.normalize();
      _tmpC.set(_tmpB.x * 0.72, Math.max(0.45, _tmpB.y * 0.65 + 0.58), _tmpB.z * 0.72).normalize();

      // Gentle self-occlusion gradient (rich inner core, brighter sunlit outer/upper tips)
      const shade = 0.80 + v * 0.24;
      b.pos.push(_tmpA.x, _tmpA.y, _tmpA.z);
      b.norm.push(_tmpC.x, _tmpC.y, _tmpC.z);
      b.uv.push(u, v);
      b.col.push(tintR * shade, tintG * shade, tintB * shade);
    }
  }

  for (let ri = 0; ri < 2; ri++) {
    for (let ci = 0; ci < cols - 1; ci++) {
      const i0 = baseVert + ri * cols + ci;
      const i1 = i0 + 1;
      const i2 = i0 + cols;
      const i3 = i2 + 1;
      b.idx.push(i0, i1, i2);
      b.idx.push(i1, i3, i2);
    }
  }
}

/**
 * Place a dense 3D volumetric cluster of crossed curved leaf cards around `center`
 * so broadleaf crowns look rich, billowing, and gap-free from every viewing angle.
 */
function appendCrossedCluster(
  b: GeoBuilder,
  center: THREE.Vector3,
  size: number,
  heightRatio: number,
  canopyCenter: THREE.Vector3,
  rng: () => number,
  col: THREE.Color,
  cardCount = 3,
): void {
  const baseYaw = rng() * Math.PI;
  for (let k = 0; k < cardCount; k++) {
    const yaw = baseYaw + (k / cardCount) * Math.PI + (rng() - 0.5) * 0.35;
    const pitch = (k % 2 === 0 ? 0.38 : -0.34) + (rng() - 0.5) * 0.38;
    const roll = (rng() - 0.5) * 0.48;
    const w = size * (0.94 + rng() * 0.20);
    const h = w * heightRatio * (0.92 + rng() * 0.16);
    _ringP.set(
      center.x + (rng() - 0.5) * size * 0.18,
      center.y + (rng() - 0.5) * size * 0.14,
      center.z + (rng() - 0.5) * size * 0.18,
    );
    appendLeafCard(b, _ringP, w, h, yaw, pitch, roll, w * 0.18, canopyCenter, col.r, col.g, col.b);
  }
}

// ============================================================================
// Procedural Canvas-Drawn Bark & Leaf-Cluster Textures (zero 404s)
// ============================================================================
type FoliageTexKind = 'broadleaf' | 'birch' | 'conifer' | 'palm' | 'fern' | 'grass' | 'shrub';

interface VegetationTextureAtlas {
  barkStandard: THREE.CanvasTexture;
  barkBirch: THREE.CanvasTexture;
  barkPalm: THREE.CanvasTexture;
  foliage: Record<FoliageTexKind, THREE.CanvasTexture>;
  dispose: () => void;
}

function makeBarkTexture(kind: 'standard' | 'birch' | 'palm', aniso: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rng = makeRng(kind === 'birch' ? 401 : kind === 'palm' ? 409 : 397);

  if (kind === 'birch') {
    ctx.fillStyle = '#f2ede3';
    ctx.fillRect(0, 0, size, size);
    // Warm papery cream grain
    for (let i = 0; i < 160; i++) {
      const x = rng() * size;
      ctx.fillStyle = rng() > 0.45 ? 'rgba(204,196,182,0.28)' : 'rgba(255,253,248,0.36)';
      ctx.fillRect(x, 0, 1 + rng() * 3.5, size);
    }
    // Signature dark charcoal-brown lenticels & diamond knot marks
    for (let i = 0; i < 82; i++) {
      const x = rng() * size;
      const y = rng() * size;
      const w = 14 + rng() * 44;
      const h = 2 + rng() * 5;
      ctx.fillStyle = `rgba(82,72,62,${0.36 + rng() * 0.42})`;
      ctx.beginPath();
      ctx.ellipse(x, y, w * 0.5, h * 0.5, (rng() - 0.5) * 0.08, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (kind === 'palm') {
    ctx.fillStyle = '#e6dac8';
    ctx.fillRect(0, 0, size, size);
    for (let y = 0; y < size; y += 14) {
      ctx.fillStyle = `rgba(128,96,68,${0.26 + rng() * 0.16})`;
      ctx.fillRect(0, y, size, 5);
      ctx.fillStyle = 'rgba(252,244,230,0.24)';
      ctx.fillRect(0, y + 5, size, 4);
      // Cross-fiber diamond texture
      for (let x = 0; x < size; x += 22) {
        ctx.fillStyle = 'rgba(138,104,72,0.16)';
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + 11, y + 7);
        ctx.lineTo(x + 22, y);
        ctx.strokeStyle = 'rgba(116,84,56,0.22)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }
  } else {
    // Rich warm medium-brown furrowed bark base (multiplied by species medium-brown barkColor)
    ctx.fillStyle = '#eae2d6';
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 260; i++) {
      const x = rng() * size;
      const y = rng() * size;
      const w = 3 + rng() * 9;
      const h = 28 + rng() * 88;
      // Mild warm brown shadows so bark stays clearly medium brown — never near black!
      ctx.fillStyle = rng() > 0.44 ? 'rgba(112,84,60,0.26)' : 'rgba(255,248,238,0.24)';
      ctx.fillRect(x, y, w, h);
    }
    // Hand-drawn wavy vertical bark fissures
    ctx.lineCap = 'round';
    for (let f = 0; f < 34; f++) {
      const bx = (f / 34) * size + (rng() - 0.5) * 8;
      ctx.strokeStyle = `rgba(98,74,52,${0.28 + rng() * 0.16})`;
      ctx.lineWidth = 1.8 + rng() * 2.2;
      ctx.beginPath();
      ctx.moveTo(bx, 0);
      ctx.bezierCurveTo(
        bx + (rng() - 0.5) * 18,
        size * 0.33,
        bx + (rng() - 0.5) * 18,
        size * 0.66,
        bx + (rng() - 0.5) * 12,
        size,
      );
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = aniso;
  return tex;
}

function makeFoliageTexture(kind: FoliageTexKind, aniso: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);
  const rng = makeRng(
    kind === 'broadleaf' ? 701
      : kind === 'birch' ? 719
        : kind === 'conifer' ? 733
          : kind === 'palm' ? 751
            : kind === 'fern' ? 769
              : kind === 'grass' ? 787 : 809,
  );

  // Draw crisp pointed leaf shape with subtle sunlit center vein (neutral high-value luminance)
  const drawPaintedLeaf = (cx: number, cy: number, rx: number, ry: number, angle: number, lum: number) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle);
    const v = Math.max(120, Math.min(255, Math.round(lum)));
    const hi = Math.min(255, v + 26);
    const lo = Math.max(105, v - 22);
    const grad = ctx.createLinearGradient(0, ry, 0, -ry);
    grad.addColorStop(0, `rgb(${lo},${lo},${lo})`);
    grad.addColorStop(1, `rgb(${hi},${hi},${hi})`);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(0, ry);
    ctx.quadraticCurveTo(rx * 1.15, ry * 0.15, 0, -ry);
    ctx.quadraticCurveTo(-rx * 1.15, ry * 0.15, 0, ry);
    ctx.closePath();
    ctx.fill();
    // Subtle midrib
    ctx.strokeStyle = `rgba(${hi},${hi},${hi},0.55)`;
    ctx.lineWidth = Math.max(1, rx * 0.1);
    ctx.beginPath();
    ctx.moveTo(0, ry * 0.72);
    ctx.lineTo(0, -ry * 0.65);
    ctx.stroke();
    ctx.restore();
  };

  if (kind === 'broadleaf') {
    // Dense full painterly cluster filling ~70% of card so crowns show zero gaps
    for (let i = 0; i < 115; i++) {
      const ang = rng() * Math.PI * 2;
      const dist = Math.pow(rng(), 0.56) * 96;
      const cx = 128 + Math.cos(ang) * dist;
      const cy = 128 + Math.sin(ang) * dist;
      const outerBoost = (dist / 96) * 44;
      const lum = 158 + outerBoost + rng() * 44;
      drawPaintedLeaf(cx, cy, 17 + rng() * 14, 24 + rng() * 16, ang + (rng() - 0.5) * 1.2, lum);
    }
  } else if (kind === 'birch') {
    // Rich airy cluster of pointed heart-shaped birch leaves on soft twigs
    ctx.strokeStyle = 'rgb(168,168,168)';
    ctx.lineWidth = 3;
    for (let s = 0; s < 5; s++) {
      const a = (s / 5) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(128, 128);
      ctx.lineTo(128 + Math.cos(a) * 84, 128 + Math.sin(a) * 84);
      ctx.stroke();
    }
    for (let i = 0; i < 98; i++) {
      const ang = rng() * Math.PI * 2;
      const dist = Math.pow(rng(), 0.60) * 98;
      const cx = 128 + Math.cos(ang) * dist;
      const cy = 128 + Math.sin(ang) * dist;
      const lum = 170 + (dist / 98) * 44 + rng() * 38;
      drawPaintedLeaf(cx, cy, 14 + rng() * 9, 21 + rng() * 12, ang + (rng() - 0.5) * 1.3, lum);
    }
  } else if (kind === 'conifer') {
    // Full dense evergreen bough-spray fan filling the triangular silhouette tightly
    for (let i = 0; i < 42; i++) {
      const a = rng() * Math.PI * 2;
      const d = Math.pow(rng(), 0.65) * 58;
      drawPaintedLeaf(128 + Math.cos(a) * d, 142 + Math.sin(a) * d * 0.9, 18 + rng() * 10, 26 + rng() * 14, a, 152 + rng() * 44);
    }
    for (let s = 0; s < 18; s++) {
      const baseAngle = -Math.PI * 0.96 + (s / 17) * Math.PI * 1.92 + (rng() - 0.5) * 0.14;
      const len = 72 + rng() * 48;
      const sx = 128 + Math.cos(baseAngle) * 10;
      const sy = 152 + Math.sin(baseAngle) * 10;
      for (let n = 0; n < 20; n++) {
        const f = n / 19;
        const px = sx + Math.cos(baseAngle) * f * len;
        const py = sy + Math.sin(baseAngle) * f * len * 0.88;
        const side = (n % 2 === 0 ? 1 : -1) * (0.48 + rng() * 0.34);
        const lum = 154 + f * 72 + rng() * 28;
        drawPaintedLeaf(px, py, 8 + (1 - f) * 7, 22 + (1 - f) * 10, baseAngle + side, lum);
      }
    }
  } else if (kind === 'palm') {
    // Graceful feathered arching palm frond with dense pointed leaflets
    ctx.strokeStyle = 'rgb(212,212,212)';
    ctx.lineWidth = 10;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(128, 252);
    ctx.lineTo(128, 12);
    ctx.stroke();

    for (let i = 0; i < 26; i++) {
      const f = i / 25;
      const y = 242 - f * 218;
      const span = Math.sin(Math.pow(f, 0.72) * Math.PI) * 104 + 14;
      const lum = 172 + f * 58 + rng() * 22;
      drawPaintedLeaf(128 - span * 0.46, y - 5, span * 0.58, 9 + (1 - f) * 6, -0.32 - f * 0.25, lum);
      drawPaintedLeaf(128 + span * 0.46, y - 5, span * 0.58, 9 + (1 - f) * 6, 0.32 + f * 0.25, lum);
    }
  } else if (kind === 'fern') {
    ctx.strokeStyle = 'rgb(190,190,190)';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(128, 254);
    ctx.lineTo(128, 18);
    ctx.stroke();
    for (let i = 0; i < 18; i++) {
      const f = i / 17;
      const y = 240 - f * 208;
      const span = Math.sin(Math.pow(f, 0.65) * Math.PI) * 90 + 12;
      const lum = 166 + f * 66 + rng() * 20;
      drawPaintedLeaf(128 - span * 0.46, y - 4, span * 0.52, 12 + (1 - f) * 7, -0.26, lum);
      drawPaintedLeaf(128 + span * 0.46, y - 4, span * 0.52, 12 + (1 - f) * 7, 0.26, lum);
    }
  } else if (kind === 'grass') {
    for (let i = 0; i < 13; i++) {
      const bx = 56 + (i / 12) * 144 + (rng() - 0.5) * 14;
      const lean = (bx - 128) * (0.62 + rng() * 0.65) + (rng() - 0.5) * 34;
      const h = 158 + rng() * 88;
      const w = 14 + rng() * 10;
      const grad = ctx.createLinearGradient(bx, 256, bx + lean, 256 - h);
      const baseV = Math.round(138 + rng() * 24);
      const tipV = Math.round(236 + rng() * 19);
      grad.addColorStop(0, `rgb(${baseV},${baseV},${baseV})`);
      grad.addColorStop(1, `rgb(${tipV},${tipV},${tipV})`);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(bx - w * 0.5, 256);
      ctx.quadraticCurveTo(bx + lean * 0.3, 256 - h * 0.55, bx + lean, 256 - h);
      ctx.quadraticCurveTo(bx + lean * 0.35 + w * 0.25, 256 - h * 0.5, bx + w * 0.5, 256);
      ctx.closePath();
      ctx.fill();
    }
  } else {
    ctx.strokeStyle = 'rgb(175,175,175)';
    ctx.lineWidth = 4;
    for (let s = 0; s < 8; s++) {
      const a = -Math.PI * 0.8 + (s / 7) * Math.PI * 0.6;
      const ex = 128 + Math.sin(a) * (92 + rng() * 26);
      const ey = 236 - Math.cos(a) * (146 + rng() * 58);
      ctx.beginPath();
      ctx.moveTo(128, 248);
      ctx.quadraticCurveTo(128 + Math.sin(a) * 40, 170, ex, ey);
      ctx.stroke();
      for (let l = 0; l < 8; l++) {
        const f = 0.24 + l * 0.11;
        drawPaintedLeaf(
          128 + (ex - 128) * f + (rng() - 0.5) * 20,
          248 + (ey - 248) * f + (rng() - 0.5) * 18,
          11 + rng() * 8,
          13 + rng() * 9,
          rng() * Math.PI,
          162 + f * 60 + rng() * 22,
        );
      }
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = aniso;
  return tex;
}

function createVegetationTextureAtlas(maxAnisotropy: number): VegetationTextureAtlas {
  const aniso = Math.max(1, Math.min(4, maxAnisotropy));
  const barkStandard = makeBarkTexture('standard', aniso);
  const barkBirch = makeBarkTexture('birch', aniso);
  const barkPalm = makeBarkTexture('palm', aniso);
  const foliage: Record<FoliageTexKind, THREE.CanvasTexture> = {
    broadleaf: makeFoliageTexture('broadleaf', aniso),
    birch: makeFoliageTexture('birch', aniso),
    conifer: makeFoliageTexture('conifer', aniso),
    palm: makeFoliageTexture('palm', aniso),
    fern: makeFoliageTexture('fern', aniso),
    grass: makeFoliageTexture('grass', aniso),
    shrub: makeFoliageTexture('shrub', aniso),
  };

  return {
    barkStandard,
    barkBirch,
    barkPalm,
    foliage,
    dispose() {
      barkStandard.dispose();
      barkBirch.dispose();
      barkPalm.dispose();
      for (const k of Object.keys(foliage) as FoliageTexKind[]) {
        foliage[k].dispose();
      }
    },
  };
}

function foliageKindForSpecies(id: SpeciesId): FoliageTexKind {
  switch (id) {
    case 'birch': return 'birch';
    case 'pine':
    case 'fir':
    case 'spruce': return 'conifer';
    case 'date_palm': return 'palm';
    case 'fern': return 'fern';
    case 'meadow_grass':
    case 'alpine_grass':
    case 'tundra_grass': return 'grass';
    case 'dry_shrub':
    case 'dwarf_willow': return 'shrub';
    default: return 'broadleaf';
  }
}

function emissiveForSpecies(sp: SpeciesDefinition): string {
  switch (sp.id) {
    case 'pine':
    case 'fir':
    case 'spruce': return '#13311e';
    case 'date_palm': return '#223a12';
    case 'dry_shrub':
    case 'tundra_grass': return '#2b2d15';
    default: return '#1e4214';
  }
}

// ============================================================================
// Procedural Species Mesh Generators (4 distinct variations + silhouette Far LOD)
// ============================================================================
interface VariationGeos {
  wood: THREE.BufferGeometry | null;
  leaf: THREE.BufferGeometry | null;
}

interface SpeciesGeometrySet {
  variations: VariationGeos[];
  farWood: THREE.BufferGeometry | null;
  farLeaf: THREE.BufferGeometry | null;
}

const _c0 = new THREE.Color();
const _c1 = new THREE.Color();
const _c2 = new THREE.Color();

function pickPaletteLinear(sp: SpeciesDefinition, t: number, out: THREE.Color): void {
  _c0.set(sp.visuals.foliageColors[0]);
  _c1.set(sp.visuals.foliageColors[1]);
  _c2.set(sp.visuals.foliageColors[2]);
  if (t < 0.5) {
    out.copy(_c0).lerp(_c1, t * 2);
  } else {
    out.copy(_c1).lerp(_c2, (t - 0.5) * 2);
  }
}

/**
 * Build broadleaf trees (broad stately oak, slim white birch, rounded orchard apple)
 * with flared roots, bent tapered trunks, 2–3 explicit levels of branching,
 * and gap-free crossed volumetric leaf-cluster cards.
 */
function buildBroadleafVariation(sp: SpeciesDefinition, variant: number): VariationGeos {
  const rng = makeRng(sp.id.length * 919 + variant * 151 + sp.id.charCodeAt(0) * 37);
  const wood = createGeoBuilder();
  const leaf = createGeoBuilder();

  const isOak = sp.id === 'oak';
  const isBirch = sp.id === 'birch';
  const levels = sp.visuals.branchLevels;

  const h = sp.visuals.matureHeight * (0.90 + variant * 0.06 + (rng() - 0.5) * 0.12);
  const cr = sp.visuals.canopyRadius * (isOak ? 1.12 : isBirch ? 0.88 : 1.0) * (0.90 + rng() * 0.22);
  const tr = sp.visuals.trunkRadius * (0.92 + rng() * 0.16);
  const leanX = (rng() - 0.5) * (isBirch ? 1.15 : 0.78);
  const leanZ = (rng() - 0.5) * (isBirch ? 1.15 : 0.78);

  const p0 = new THREE.Vector3(0, -0.30, 0);
  const trunkTopY = h * (isBirch ? 0.64 : isOak ? 0.44 : 0.42);
  const p1 = new THREE.Vector3(leanX * 0.42 + (rng() - 0.5) * 0.35, trunkTopY * 0.50, leanZ * 0.42 + (rng() - 0.5) * 0.35);
  const p2 = new THREE.Vector3(leanX, trunkTopY, leanZ);
  appendCurvedBranch(
    wood, p0, p1, p2,
    tr, tr * 0.44,
    7, 5,
    0.78, 1.0, 1.8,
    0,
    isOak ? 0.58 : isBirch ? 0.34 : 0.46,
    isOak ? 5 : 4,
  );

  // Sculpted flared buttress roots grounding every tree onto sloped terrain
  const rootCount = isOak ? 5 : isBirch ? 3 : 4;
  for (let r = 0; r < rootCount; r++) {
    const ra = (r / rootCount) * Math.PI * 2 + rng() * 0.55;
    const spread = tr * (isOak ? 2.4 : 1.75) * (0.85 + rng() * 0.32);
    appendCurvedBranch(
      wood,
      new THREE.Vector3(Math.cos(ra) * spread, -0.34, Math.sin(ra) * spread),
      new THREE.Vector3(Math.cos(ra) * spread * 0.52, 0.32, Math.sin(ra) * spread * 0.52),
      new THREE.Vector3(leanX * 0.08, isOak ? 1.25 : 0.85, leanZ * 0.08),
      tr * 0.42,
      tr * 0.16,
      5,
      2,
      0.76,
      0.98,
      0.8,
    );
  }

  // Graceful twin trunk on birch variations 2 & 3
  if (isBirch && variant >= 2) {
    const tDir = rng() * Math.PI * 2;
    const tp1 = new THREE.Vector3(Math.cos(tDir) * 0.65, h * 0.30, Math.sin(tDir) * 0.65);
    const tp2 = new THREE.Vector3(Math.cos(tDir) * 1.45, h * 0.64, Math.sin(tDir) * 1.45);
    appendCurvedBranch(wood, new THREE.Vector3(0, -0.25, 0), tp1, tp2, tr * 0.72, tr * 0.24, 5, 4, 0.80, 1.0, 1.6, 0, 0.24, 3);
  }

  const canopyCenter = new THREE.Vector3(leanX, h * (isBirch ? 0.66 : 0.60), leanZ);
  const clusterNodes: Array<{ pos: THREE.Vector3; size: number }> = [
    // Inner crown core filler clusters ensure zero bald holes looking upward!
    { pos: new THREE.Vector3(leanX, h * (isBirch ? 0.80 : 0.70), leanZ), size: cr * (isBirch ? 0.82 : 0.92) },
    { pos: new THREE.Vector3(leanX, h * (isBirch ? 0.60 : 0.55), leanZ), size: cr * 0.82 },
  ];

  // Level 1: Primary boughs
  const boughCount = isOak ? 5 + (variant % 2) : isBirch ? 5 : 4 + (variant % 2);
  for (let i = 0; i < boughCount; i++) {
    const ang = (i / boughCount) * Math.PI * 2 + rng() * 0.45;
    const startF = (isBirch ? 0.54 : 0.60) + rng() * 0.36;
    const bs = new THREE.Vector3().lerpVectors(p0, p2, startF);
    const reach = cr * (isOak ? 0.72 : isBirch ? 0.56 : 0.66) * (0.88 + rng() * 0.24);
    const rise = h * (isBirch ? 0.24 : 0.22) * (0.82 + rng() * 0.36);

    const bp1 = new THREE.Vector3(
      bs.x + Math.cos(ang) * reach * 0.48,
      bs.y + rise * 0.58 + (rng() - 0.5) * 0.4,
      bs.z + Math.sin(ang) * reach * 0.48,
    );
    const bp2 = new THREE.Vector3(
      bs.x + Math.cos(ang) * reach,
      bs.y + rise,
      bs.z + Math.sin(ang) * reach,
    );
    appendCurvedBranch(wood, bs, bp1, bp2, tr * 0.38, tr * 0.14, 5, 3, 0.82, 1.0, 1.0);
    clusterNodes.push({ pos: bp2, size: cr * (isBirch ? 0.72 : 0.78) });

    // Level 2: Secondary forked limbs
    if (levels >= 2) {
      const subCount = isOak ? 2 : 2;
      for (let s = 0; s < subCount; s++) {
        const sAng = ang + (s === 0 ? -0.62 : 0.62) + (rng() - 0.5) * 0.28;
        const sOrigin = bp1.clone().lerp(bp2, 0.42 + s * 0.22);
        const sLen = reach * (0.48 + rng() * 0.22);
        const sRise = rise * (0.44 + rng() * 0.35);
        const sp1 = new THREE.Vector3(
          sOrigin.x + Math.cos(sAng) * sLen * 0.5,
          sOrigin.y + sRise * 0.65,
          sOrigin.z + Math.sin(sAng) * sLen * 0.5,
        );
        const sp2 = new THREE.Vector3(
          sOrigin.x + Math.cos(sAng) * sLen,
          sOrigin.y + sRise,
          sOrigin.z + Math.sin(sAng) * sLen,
        );
        appendCurvedBranch(wood, sOrigin, sp1, sp2, tr * 0.20, tr * 0.08, 4, 2, 0.86, 1.0, 0.7);
        clusterNodes.push({ pos: sp2, size: cr * (isBirch ? 0.62 : 0.68) });

        // Level 3: Tertiary crooked twigs for organic fine silhouette
        if (levels >= 3 && (isOak || s === 0 || rng() > 0.35)) {
          const tAng = sAng + (rng() > 0.5 ? 0.58 : -0.58);
          const tp2 = new THREE.Vector3(
            sp1.x + Math.cos(tAng) * sLen * 0.65,
            sp1.y + sRise * 0.55 + 0.35,
            sp1.z + Math.sin(tAng) * sLen * 0.65,
          );
          appendCurvedBranch(
            wood,
            sp1,
            sp1.clone().lerp(tp2, 0.5).add(new THREE.Vector3(0, 0.22, 0)),
            tp2,
            tr * 0.11,
            0.03,
            4,
            1,
            0.90,
            1.0,
            0.5,
          );
          clusterNodes.push({ pos: tp2, size: cr * (isBirch ? 0.54 : 0.58) });
        }
      }
    }
  }

  // Dense volumetric crossed leaf clusters filling every branch tip + inner crown seamlessly
  const col = new THREE.Color();
  const hRatio = isBirch ? 1.18 : 0.94;
  for (let i = 0; i < clusterNodes.length; i++) {
    const node = clusterNodes[i];
    const shadeT = Math.min(1, Math.max(0, (node.pos.y - h * 0.38) / (h * 0.58) + (rng() - 0.5) * 0.2));
    pickPaletteLinear(sp, shadeT, col);
    appendCrossedCluster(leaf, node.pos, node.size, hRatio, canopyCenter, rng, col, i < 2 ? 3 : 2);
  }

  return { wood: finalizeGeo(wood), leaf: finalizeGeo(leaf) };
}

/**
 * Build dense conical conifers (spruce, fir, pine) with NO flat stacked discs!
 * Uses tightly overlapping conical tiers of angled crossed needle-bough cards
 * and 2-level branching (primary whorl boughs + lateral shoots).
 */
function buildConiferVariation(sp: SpeciesDefinition, variant: number): VariationGeos {
  const rng = makeRng(sp.id.length * 1013 + variant * 193 + sp.id.charCodeAt(0) * 43);
  const wood = createGeoBuilder();
  const leaf = createGeoBuilder();

  const isSpruce = sp.id === 'spruce';
  const isFir = sp.id === 'fir';
  const levels = sp.visuals.branchLevels;

  const h = sp.visuals.matureHeight * (0.90 + variant * 0.06 + (rng() - 0.5) * 0.10);
  const maxR = sp.visuals.canopyRadius * (isSpruce ? 0.95 : isFir ? 1.05 : 1.12) * (0.92 + rng() * 0.16);
  const tr = sp.visuals.trunkRadius * (0.92 + rng() * 0.14);
  const leanX = (rng() - 0.5) * 0.32;
  const leanZ = (rng() - 0.5) * 0.32;

  const p0 = new THREE.Vector3(0, -0.32, 0);
  const p1 = new THREE.Vector3(leanX * 0.45, h * 0.48, leanZ * 0.45);
  const p2 = new THREE.Vector3(leanX, h * 0.95, leanZ);
  appendCurvedBranch(wood, p0, p1, p2, tr, tr * 0.12, 7, 5, 0.78, 1.0, 2.4, 0, 0.44, 4);

  // Flared anchor roots
  for (let r = 0; r < 4; r++) {
    const ra = (r / 4) * Math.PI * 2 + rng() * 0.5;
    appendCurvedBranch(
      wood,
      new THREE.Vector3(Math.cos(ra) * tr * 1.9, -0.34, Math.sin(ra) * tr * 1.9),
      new THREE.Vector3(Math.cos(ra) * tr * 0.95, 0.28, Math.sin(ra) * tr * 0.95),
      new THREE.Vector3(0, 0.95, 0),
      tr * 0.36,
      tr * 0.14,
      4,
      2,
      0.76,
      0.96,
      0.6,
    );
  }

  const tierCount = isSpruce ? 9 : isFir ? 8 : 7;
  const startFrac = isSpruce ? 0.14 : isFir ? 0.17 : 0.24;
  const canopyCenter = new THREE.Vector3(leanX, h * 0.46, leanZ);
  const col = new THREE.Color();

  for (let t = 0; t < tierCount; t++) {
    const f = t / Math.max(1, tierCount - 1);
    const y = h * (startFrac + f * (0.89 - startFrac));
    // Smooth conical taper (slight organic waist bulge near bottom, crisp point at top)
    const cone = Math.pow(1 - f, isSpruce ? 0.92 : 0.84);
    const tierRad = maxR * (0.20 + cone * 0.92) * (0.94 + rng() * 0.12);
    const boughs = f > 0.72 ? 4 : 5;
    const tx = leanX * (y / h);
    const tz = leanZ * (y / h);

    for (let b = 0; b < boughs; b++) {
      const ang = (b / boughs) * Math.PI * 2 + t * 0.74 + rng() * 0.26;
      const droopY = isSpruce ? -0.68 * cone : isFir ? -0.45 * cone : -0.22 * cone;
      const bs = new THREE.Vector3(tx, y, tz);
      const bp1 = new THREE.Vector3(
        tx + Math.cos(ang) * tierRad * 0.48,
        y + droopY * 0.35,
        tz + Math.sin(ang) * tierRad * 0.48,
      );
      const bp2 = new THREE.Vector3(
        tx + Math.cos(ang) * tierRad * 0.92,
        y + droopY,
        tz + Math.sin(ang) * tierRad * 0.92,
      );
      // Level 1 whorl bough
      appendCurvedBranch(wood, bs, bp1, bp2, tr * 0.24 * (0.35 + 0.65 * cone), 0.035, 4, 2, 0.80, 0.98, 0.6);

      // Level 2 lateral needle shoot
      if (levels >= 2 && f < 0.78) {
        const side = (b + t) % 2 === 0 ? 0.55 : -0.55;
        const sAng = ang + side;
        const sp2 = new THREE.Vector3(
          bp1.x + Math.cos(sAng) * tierRad * 0.46,
          bp1.y + droopY * 0.4 + 0.08,
          bp1.z + Math.sin(sAng) * tierRad * 0.46,
        );
        appendCurvedBranch(wood, bp1, bp1.clone().lerp(sp2, 0.5), sp2, tr * 0.12 * cone, 0.025, 4, 1, 0.86, 1.0, 0.4);
      }

      // Crossed vertical-angled conifer bough cards (eliminates horizontal stacked-disc look!)
      const cardPos = bs.clone().lerp(bp2, 0.52).add(new THREE.Vector3(0, tierRad * 0.10, 0));
      const cardW = tierRad * (1.28 + rng() * 0.22);
      const cardH = Math.max(1.5, h / tierCount * 1.95 + tierRad * 0.35);
      pickPaletteLinear(sp, Math.min(1, 0.22 + f * 0.72 + (rng() - 0.5) * 0.16), col);
      if (isSpruce && f > 0.35 && rng() > 0.52) {
        col.lerp(_c2.set('#d2e0ea'), 0.24);
      }

      // Card A: sloped outward hugging the conical silhouette
      appendLeafCard(
        leaf, cardPos, cardW, cardH,
        -ang + Math.PI * 0.5,
        0.52 + (isSpruce ? 0.08 : 0.14),
        (rng() - 0.5) * 0.18,
        cardW * 0.18,
        canopyCenter,
        col.r, col.g, col.b,
      );
      // Card B: steeply crossed sideways card interlocking vertically with adjacent tiers
      appendLeafCard(
        leaf, cardPos, cardW * 0.92, cardH * 0.96,
        -ang + Math.PI * 0.5 + (rng() > 0.5 ? 0.95 : -0.95),
        0.24,
        (rng() - 0.5) * 0.28,
        cardW * 0.14,
        canopyCenter,
        col.r, col.g, col.b,
      );
    }
  }

  // Dense pointed conifer apex spire
  pickPaletteLinear(sp, 0.94, col);
  const topPos = new THREE.Vector3(leanX, h * 0.91, leanZ);
  appendCrossedCluster(leaf, topPos, maxR * 0.78, 1.55, canopyCenter, rng, col, 3);

  return { wood: finalizeGeo(wood), leaf: finalizeGeo(leaf) };
}

/**
 * Build graceful curved-frond date palms with ringed curved trunk, subtle root flare,
 * and 3 overlapping rings of V-folded arching pinnate fronds.
 */
function buildPalmVariation(sp: SpeciesDefinition, variant: number): VariationGeos {
  const rng = makeRng(1511 + variant * 197);
  const wood = createGeoBuilder();
  const leaf = createGeoBuilder();

  const h = sp.visuals.matureHeight * (0.90 + variant * 0.06 + (rng() - 0.5) * 0.10);
  const tr = sp.visuals.trunkRadius;
  const curveDir = rng() * Math.PI * 2;
  const curveAmt = 0.9 + variant * 0.45 + rng() * 0.5;
  const dx = Math.cos(curveDir) * curveAmt;
  const dz = Math.sin(curveDir) * curveAmt;

  const p0 = new THREE.Vector3(0, -0.32, 0);
  const p1 = new THREE.Vector3(dx * 0.95, h * 0.48, dz * 0.95);
  const p2 = new THREE.Vector3(dx * 0.35, h, dz * 0.35);
  appendCurvedBranch(wood, p0, p1, p2, tr * 1.12, tr * 0.54, 7, 7, 0.80, 1.0, 2.8, 0, 0.45, 5);

  const canopyCenter = p2.clone().add(new THREE.Vector3(0, 0.45, 0));
  const col = new THREE.Color();

  // 3 overlapping frond rings (upright inner plume, wide arching mid, drooping outer skirt)
  const rings = [
    { count: 4, pitchBase: 0.38, lenMul: 0.78, shade: 0.88, droop: -0.22 },
    { count: 5, pitchBase: 0.88, lenMul: 1.08, shade: 0.60, droop: -0.38 },
    { count: 5 + (variant % 2), pitchBase: 1.32, lenMul: 1.02, shade: 0.32, droop: -0.46 },
  ];

  for (let ri = 0; ri < rings.length; ri++) {
    const r = rings[ri];
    for (let i = 0; i < r.count; i++) {
      const ang = (i / r.count) * Math.PI * 2 + ri * 0.52 + rng() * 0.22;
      const frondLen = sp.visuals.canopyRadius * r.lenMul * (0.90 + rng() * 0.16);
      const frondW = frondLen * 0.46;
      pickPaletteLinear(sp, Math.min(1, r.shade + (rng() - 0.5) * 0.18), col);
      appendLeafCard(
        leaf,
        p2.clone().add(new THREE.Vector3(0, 0.08 - ri * 0.08, 0)),
        frondW,
        frondLen,
        ang,
        r.pitchBase + (rng() - 0.5) * 0.18,
        (rng() - 0.5) * 0.14,
        frondLen * r.droop,
        canopyCenter,
        col.r,
        col.g,
        col.b,
        true,
        frondW * 0.26, // V-folded frond for lush 3D volume from side angles!
      );
    }
  }

  return { wood: finalizeGeo(wood), leaf: finalizeGeo(leaf) };
}

function buildSaguaroVariation(sp: SpeciesDefinition, variant: number): VariationGeos {
  const rng = makeRng(2131 + variant * 157);
  const wood = createGeoBuilder();

  const h = sp.visuals.matureHeight * (0.86 + variant * 0.08 + (rng() - 0.5) * 0.10);
  const r = sp.visuals.trunkRadius;
  appendCurvedBranch(
    wood,
    new THREE.Vector3(0, -0.26, 0),
    new THREE.Vector3(0, h * 0.5, 0),
    new THREE.Vector3((rng() - 0.5) * 0.16, h, (rng() - 0.5) * 0.16),
    r,
    r * 0.84,
    8,
    5,
    0.82,
    1.0,
    1.6,
    8,
    0.22,
    8,
  );

  // 1, 2, 2, or 3 arms across the 4 variations
  const armCount = variant === 0 ? 1 : variant === 3 ? 3 : 2;
  for (let i = 0; i < armCount; i++) {
    const ang = (i / armCount) * Math.PI * 2 + rng() * 0.8;
    const attachY = h * (0.34 + i * 0.16 + rng() * 0.08);
    const out = 0.78 + rng() * 0.42;
    const armH = 1.65 + rng() * 1.45;
    const p0 = new THREE.Vector3(Math.cos(ang) * r * 0.6, attachY, Math.sin(ang) * r * 0.6);
    const p1 = new THREE.Vector3(Math.cos(ang) * (r + out), attachY - 0.12, Math.sin(ang) * (r + out));
    const p2 = new THREE.Vector3(Math.cos(ang) * (r + out * 1.05), attachY + armH, Math.sin(ang) * (r + out * 1.05));
    appendCurvedBranch(wood, p0, p1, p2, r * 0.62, r * 0.54, 6, 4, 0.86, 1.0, 1.0, 6);
  }

  return { wood: finalizeGeo(wood), leaf: null };
}

function buildUnderstoryVariation(sp: SpeciesDefinition, variant: number): VariationGeos {
  const rng = makeRng(sp.id.length * 419 + variant * 109 + sp.id.charCodeAt(0) * 29);
  const leaf = createGeoBuilder();
  const wood = sp.category === 'shrub' ? createGeoBuilder() : null;

  const h = sp.visuals.matureHeight * (0.86 + rng() * 0.26);
  const r = sp.visuals.canopyRadius * (0.88 + rng() * 0.22);
  const canopyCenter = new THREE.Vector3(0, h * 0.35, 0);
  const col = new THREE.Color();

  if (sp.category === 'fern') {
    const fronds = 6 + (variant % 3);
    for (let i = 0; i < fronds; i++) {
      const ang = (i / fronds) * Math.PI * 2 + rng() * 0.26;
      pickPaletteLinear(sp, 0.32 + rng() * 0.62, col);
      appendLeafCard(
        leaf,
        new THREE.Vector3(0, -0.05, 0),
        r * 0.60,
        h * (0.9 + rng() * 0.2),
        ang,
        0.74 + rng() * 0.28,
        0,
        -h * 0.26,
        canopyCenter,
        col.r,
        col.g,
        col.b,
        true,
        r * 0.08,
      );
    }
  } else if (sp.category === 'grass') {
    const cards = 3;
    for (let i = 0; i < cards; i++) {
      const ang = (i / cards) * Math.PI + rng() * 0.35;
      pickPaletteLinear(sp, 0.34 + rng() * 0.60, col);
      appendLeafCard(
        leaf,
        new THREE.Vector3((rng() - 0.5) * 0.14, -0.05, (rng() - 0.5) * 0.14),
        r * 1.52,
        h * (0.92 + rng() * 0.18),
        ang,
        (rng() - 0.5) * 0.18,
        0,
        h * 0.08,
        canopyCenter,
        col.r,
        col.g,
        col.b,
        true,
      );
    }
  } else {
    // Dwarf willow & dry desert shrub with 2-level woody twigs + crossed foliage clusters
    const branches = 3 + (variant % 3);
    for (let i = 0; i < branches; i++) {
      const ang = (i / branches) * Math.PI * 2 + rng() * 0.45;
      const tip = new THREE.Vector3(Math.cos(ang) * r * 0.65, h * (0.58 + rng() * 0.26), Math.sin(ang) * r * 0.65);
      const mid = new THREE.Vector3(tip.x * 0.48, h * 0.28, tip.z * 0.48);
      if (wood) {
        appendCurvedBranch(
          wood,
          new THREE.Vector3(0, -0.14, 0),
          mid,
          tip,
          sp.visuals.trunkRadius,
          sp.visuals.trunkRadius * 0.36,
          4,
          2,
          0.80,
          0.98,
          0.7,
        );
        if (sp.visuals.branchLevels >= 2) {
          const fAng = ang + (i % 2 === 0 ? 0.55 : -0.55);
          const fTip = new THREE.Vector3(
            mid.x + Math.cos(fAng) * r * 0.42,
            mid.y + h * 0.38,
            mid.z + Math.sin(fAng) * r * 0.42,
          );
          appendCurvedBranch(wood, mid, mid.clone().lerp(fTip, 0.5), fTip, sp.visuals.trunkRadius * 0.52, 0.02, 4, 1, 0.86, 1.0, 0.5);
        }
      }
      pickPaletteLinear(sp, 0.34 + rng() * 0.60, col);
      appendLeafCard(
        leaf,
        tip.clone().multiplyScalar(0.62).add(new THREE.Vector3(0, -0.05, 0)),
        r * 1.12,
        h * 0.96,
        ang + (rng() - 0.5) * 0.5,
        (rng() - 0.5) * 0.28,
        0,
        h * 0.14,
        canopyCenter,
        col.r,
        col.g,
        col.b,
        true,
      );
    }
  }

  return {
    wood: wood ? finalizeGeo(wood) : null,
    leaf: finalizeGeo(leaf),
  };
}

/**
 * Simplified far-LOD silhouette models (low triangle count, matching each species' true shape).
 */
function buildFarLodGeo(sp: SpeciesDefinition): { farWood: THREE.BufferGeometry | null; farLeaf: THREE.BufferGeometry | null } {
  if (sp.layer !== 'canopy') return { farWood: null, farLeaf: null };

  const h = sp.visuals.matureHeight;
  const r = sp.visuals.canopyRadius;
  const tr = sp.visuals.trunkRadius;
  const wood = createGeoBuilder();

  if (sp.category === 'cactus') {
    appendCurvedBranch(wood, new THREE.Vector3(0, -0.25, 0), new THREE.Vector3(0, h * 0.5, 0), new THREE.Vector3(0, h, 0), tr, tr * 0.84, 5, 1, 0.82, 1.0, 1.0);
    return { farWood: finalizeGeo(wood), farLeaf: null };
  }

  const isConifer = sp.id === 'pine' || sp.id === 'fir' || sp.id === 'spruce';
  const isPalm = sp.id === 'date_palm';
  appendCurvedBranch(
    wood,
    new THREE.Vector3(0, -0.28, 0),
    new THREE.Vector3(0, h * 0.35, 0),
    new THREE.Vector3(0, isPalm ? h : h * 0.62, 0),
    tr,
    tr * 0.30,
    4,
    2,
    0.80,
    0.98,
    1.2,
    0,
    0.35,
    4,
  );

  const leaf = createGeoBuilder();
  const canopyCenter = new THREE.Vector3(0, isPalm ? h : h * 0.54, 0);
  const col = new THREE.Color();
  pickPaletteLinear(sp, 0.60, col);

  if (isConifer) {
    // 3 crossed tapered vertical cards forming a crisp conical silhouette far away
    const cardW = r * (sp.id === 'spruce' ? 2.05 : 2.35);
    const cardH = h * (sp.id === 'spruce' ? 0.86 : 0.78);
    const cy = h * (sp.id === 'spruce' ? 0.52 : 0.56);
    for (let k = 0; k < 3; k++) {
      appendLeafCard(leaf, new THREE.Vector3(0, cy, 0), cardW, cardH, (k / 3) * Math.PI, 0, 0, 0, canopyCenter, col.r, col.g, col.b);
    }
  } else if (isPalm) {
    for (let k = 0; k < 4; k++) {
      appendLeafCard(leaf, new THREE.Vector3(0, h, 0), r * 0.72, r * 1.15, (k / 4) * Math.PI * 2, 1.05, 0, -r * 0.35, canopyCenter, col.r, col.g, col.b, true);
    }
  } else {
    // Crossed billowing crown silhouette for oak, apple, and slim birch
    const cardW = r * (sp.id === 'birch' ? 1.8 : 2.25);
    const cardH = h * (sp.id === 'birch' ? 0.58 : 0.62);
    const cy = h * (sp.id === 'birch' ? 0.68 : 0.62);
    for (let k = 0; k < 3; k++) {
      appendLeafCard(leaf, new THREE.Vector3(0, cy, 0), cardW, cardH, (k / 3) * Math.PI, 0, 0, 0, canopyCenter, col.r, col.g, col.b);
    }
  }

  return { farWood: finalizeGeo(wood), farLeaf: finalizeGeo(leaf) };
}

function buildSpeciesGeometries(sp: SpeciesDefinition): SpeciesGeometrySet {
  const builder =
    sp.category === 'cactus'
      ? buildSaguaroVariation
      : sp.id === 'date_palm'
        ? buildPalmVariation
        : sp.id === 'pine' || sp.id === 'fir' || sp.id === 'spruce'
          ? buildConiferVariation
          : sp.layer === 'canopy'
            ? buildBroadleafVariation
            : buildUnderstoryVariation;

  const variations: VariationGeos[] = [];
  for (let v = 0; v < VARIATION_COUNT; v++) {
    variations.push(builder(sp, v));
  }
  const far = buildFarLodGeo(sp);
  return {
    variations,
    farWood: far.farWood,
    farLeaf: far.farLeaf,
  };
}

// ============================================================================
// Wind-sway & Non-Flipping Outward/Upward Leaf Normal Shader Extensions
// ============================================================================
interface WindUniforms {
  uVegTime: { value: number };
  uVegOrigin: { value: THREE.Vector2 };
}

function injectFoliageAndWindShader(
  mat: THREE.MeshStandardMaterial,
  uniforms: WindUniforms,
  swayAmp: number,
  flutterAmp: number,
  keepNormalsOutwardOnBackFaces: boolean,
): void {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uVegTime = uniforms.uVegTime;
    shader.uniforms.uVegOrigin = uniforms.uVegOrigin;

    shader.vertexShader =
      `uniform float uVegTime;\nuniform vec2 uVegOrigin;\n` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        /* glsl */ `
        #include <begin_vertex>
        float _hMask = clamp(transformed.y * 0.25, 0.0, 2.2);
        #ifdef USE_INSTANCING
          vec2 _wXZ = instanceMatrix[3].xz + uVegOrigin;
        #else
          vec2 _wXZ = vec2(0.0);
        #endif
        float _phase = _wXZ.x * 0.09 + _wXZ.y * 0.07;
        float _gust = sin(uVegTime * 1.12 + _phase) * 0.65 + sin(uVegTime * 2.08 + _phase * 1.7 + transformed.x * 0.45) * 0.35;
        float _flutter = sin(uVegTime * 3.0 + _phase * 2.8 + transformed.y * 1.15 + transformed.z) * ${flutterAmp.toFixed(4)};
        transformed.x += (_gust * ${swayAmp.toFixed(4)} + _flutter) * _hMask;
        transformed.z += (_gust * ${(swayAmp * 0.55).toFixed(4)} - _flutter * 0.5) * _hMask;
        `,
      );

    if (keepNormalsOutwardOnBackFaces) {
      // Prevent DoubleSide back-face normal flipping so every crossed leaf card keeps
      // outward-and-upward crown normals on BOTH front and back faces!
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <normal_fragment_begin>',
        /* glsl */ `
        float faceDirection = 1.0;
        vec3 normal = normalize( vNormal );
        vec3 nonPerturbedNormal = normal;
        `,
      );
    }
  };
  mat.customProgramCacheKey = () =>
    `veg-wind-${swayAmp.toFixed(4)}-${flutterAmp.toFixed(4)}-nf${keepNormalsOutwardOnBackFaces ? 1 : 0}`;
}

// ============================================================================
// Pooled Global InstancedMesh Vegetation Renderer
// ============================================================================
interface MeshPoolSlot {
  species: SpeciesDefinition;
  nearWood: Array<THREE.InstancedMesh | null>;
  nearLeaf: Array<THREE.InstancedMesh | null>;
  farWood: THREE.InstancedMesh | null;
  farLeaf: THREE.InstancedMesh | null;
  nearCount: number[];
  nearLeafCount: number[];
  farCount: number;
  farLeafCount: number;
  capacityNear: number;
  capacityFar: number;
  materials: THREE.Material[];
  geos: SpeciesGeometrySet;
}

const _mat4 = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _pos = new THREE.Vector3();
const _scale = new THREE.Vector3();
const _color = new THREE.Color();
const _deadBark = new THREE.Color('#968877'); // Warm weathered driftwood taupe, never near black
const _deadLeaf = new THREE.Color('#94855a');
const _youngBoost = new THREE.Color('#9ad058');
const _oldTint = new THREE.Color('#c8aa66');
const _frustum = new THREE.Frustum();
const _projScreen = new THREE.Matrix4();
const _chunkSphere = new THREE.Sphere();
const _camDir = new THREE.Vector3();

function chunkKey(cx: number, cz: number): string {
  return `${cx},${cz}`;
}

export class VegetationRenderer {
  private readonly scene: THREE.Scene;
  private readonly isMobile: boolean;
  private readonly atlas: VegetationTextureAtlas;
  private readonly windUniforms: WindUniforms = {
    uVegTime: { value: 0 },
    uVegOrigin: { value: new THREE.Vector2(0, 0) },
  };
  private readonly pools = new Map<SpeciesId, MeshPoolSlot>();
  private readonly chunks = new Map<string, ChunkVegetationState>();
  private readonly buildQueue: Array<{ cx: number; cz: number; key: string; distSq: number }> = [];
  private readonly queuedKeys = new Set<string>();

  private seedHash: number;
  private loadRadius: number;
  private lastCenterCx = Number.NaN;
  private lastCenterCz = Number.NaN;
  private lastPackCamX = Number.NaN;
  private lastPackCamZ = Number.NaN;
  private lastPackDirX = 0;
  private lastPackDirZ = 0;
  private lastOriginX = 0;
  private lastOriginZ = 0;
  private packsDirty = true;
  private simAccumSec = 0;
  private nextDynamicId = 0x70000000;
  private removedFilter: ((plantId: number) => boolean) | null = null;

  // Distance culling thresholds tuned for 30+ fps on phones
  private readonly treeNearDist: number;
  private readonly treeFarDist: number;
  private readonly understoryDist: number;
  private readonly gameSecondsPerDay = 16;

  constructor(
    scene: THREE.Scene,
    seedHash: number,
    loadRadius: number,
    isMobile: boolean,
    maxAnisotropy: number,
  ) {
    this.scene = scene;
    this.seedHash = seedHash;
    this.loadRadius = loadRadius;
    this.isMobile = isMobile;

    this.treeNearDist = isMobile ? 68 : 114;
    this.treeFarDist = isMobile ? 235 : 340;
    this.understoryDist = isMobile ? 46 : 74;

    this.atlas = createVegetationTextureAtlas(maxAnisotropy);
    this.initPools();
  }

  private initPools(): void {
    for (let s = 0; s < ALL_SPECIES.length; s++) {
      const sp = ALL_SPECIES[s];
      const geos = buildSpeciesGeometries(sp);
      const mats: THREE.Material[] = [];

      const capacityNear =
        sp.layer === 'canopy'
          ? (this.isMobile ? 180 : 340)
          : (this.isMobile ? 260 : 500);
      const capacityFar = sp.layer === 'canopy' ? (this.isMobile ? 950 : 1800) : 0;

      const barkTex =
        sp.id === 'birch'
          ? this.atlas.barkBirch
          : sp.id === 'date_palm'
            ? this.atlas.barkPalm
            : sp.category === 'cactus'
              ? null
              : this.atlas.barkStandard;

      // Medium-brown matte bark material (never near black)
      const woodMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(sp.visuals.barkColor),
        map: barkTex,
        vertexColors: true,
        roughness: sp.category === 'cactus' ? 0.78 : 0.90,
        metalness: 0.0,
      });
      injectFoliageAndWindShader(woodMat, this.windUniforms, sp.layer === 'canopy' ? 0.018 : 0.028, 0, false);
      mats.push(woodMat);

      // Leaf card material: DoubleSide, alphaTest 0.5, slight green emissive,
      // outward+upward normals preserved on back faces, NO self-shadowing (receiveShadow: false).
      const fKind = foliageKindForSpecies(sp.id);
      const leafTex = this.atlas.foliage[fKind];
      const leafMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color('#ffffff'),
        map: leafTex,
        alphaTest: 0.5,
        side: THREE.DoubleSide,
        vertexColors: true,
        emissive: new THREE.Color(emissiveForSpecies(sp)),
        emissiveIntensity: 0.34,
        roughness: 0.85,
        metalness: 0.0,
      });
      injectFoliageAndWindShader(
        leafMat,
        this.windUniforms,
        sp.layer === 'canopy' ? 0.032 : 0.068,
        sp.layer === 'canopy' ? 0.022 : 0.034,
        true,
      );
      mats.push(leafMat);

      // Custom depth material so alphaTest 0.5 crowns cast soft dappled shadows on the ground
      const depthMat = new THREE.MeshDepthMaterial({
        depthPacking: THREE.RGBADepthPacking,
        map: leafTex,
        alphaTest: 0.5,
      });
      mats.push(depthMat);

      const nearWood: Array<THREE.InstancedMesh | null> = [];
      const nearLeaf: Array<THREE.InstancedMesh | null> = [];

      for (let v = 0; v < VARIATION_COUNT; v++) {
        const vg = geos.variations[v];
        if (vg.wood) {
          const m = new THREE.InstancedMesh(vg.wood, woodMat, capacityNear);
          m.count = 0;
          m.visible = false;
          m.castShadow = sp.layer === 'canopy';
          m.receiveShadow = sp.layer === 'canopy';
          m.frustumCulled = false;
          this.scene.add(m);
          nearWood.push(m);
        } else {
          nearWood.push(null);
        }

        if (vg.leaf) {
          const m = new THREE.InstancedMesh(vg.leaf, leafMat, capacityNear);
          m.count = 0;
          m.visible = false;
          m.castShadow = sp.layer === 'canopy';
          m.receiveShadow = false; // No self-shadowing on leaf cards!
          m.customDepthMaterial = depthMat;
          m.frustumCulled = false;
          this.scene.add(m);
          nearLeaf.push(m);
        } else {
          nearLeaf.push(null);
        }
      }

      // Far simplified silhouette meshes (zero shadows for smooth mobile 30+ fps)
      let farWood: THREE.InstancedMesh | null = null;
      let farLeaf: THREE.InstancedMesh | null = null;
      if (geos.farWood && capacityFar > 0) {
        farWood = new THREE.InstancedMesh(geos.farWood, woodMat, capacityFar);
        farWood.count = 0;
        farWood.visible = false;
        farWood.castShadow = false;
        farWood.receiveShadow = false;
        farWood.frustumCulled = false;
        this.scene.add(farWood);
      }
      if (geos.farLeaf && capacityFar > 0) {
        farLeaf = new THREE.InstancedMesh(geos.farLeaf, leafMat, capacityFar);
        farLeaf.count = 0;
        farLeaf.visible = false;
        farLeaf.castShadow = false;
        farLeaf.receiveShadow = false;
        farLeaf.frustumCulled = false;
        this.scene.add(farLeaf);
      }

      this.pools.set(sp.id, {
        species: sp,
        nearWood,
        nearLeaf,
        farWood,
        farLeaf,
        nearCount: new Array(VARIATION_COUNT).fill(0),
        nearLeafCount: new Array(VARIATION_COUNT).fill(0),
        farCount: 0,
        farLeafCount: 0,
        capacityNear,
        capacityFar,
        materials: mats,
        geos,
      });
    }
  }

  public resetSeed(seedHash: number): void {
    this.seedHash = seedHash;
    this.chunks.clear();
    this.buildQueue.length = 0;
    this.queuedKeys.clear();
    this.lastCenterCx = Number.NaN;
    this.lastCenterCz = Number.NaN;
    this.nextDynamicId = mix32(seedHash ^ 0x51a7f3) | 0x40000000;
    this.packsDirty = true;
    this.hideAllInstances();
  }

  private hideAllInstances(): void {
    for (const pool of this.pools.values()) {
      for (let v = 0; v < VARIATION_COUNT; v++) {
        if (pool.nearWood[v]) {
          pool.nearWood[v]!.count = 0;
          pool.nearWood[v]!.visible = false;
        }
        if (pool.nearLeaf[v]) {
          pool.nearLeaf[v]!.count = 0;
          pool.nearLeaf[v]!.visible = false;
        }
      }
      if (pool.farWood) {
        pool.farWood.count = 0;
        pool.farWood.visible = false;
      }
      if (pool.farLeaf) {
        pool.farLeaf.count = 0;
        pool.farLeaf.visible = false;
      }
    }
  }

  public advanceDays(days: number): void {
    let anyChanged = false;
    for (const chunk of this.chunks.values()) {
      if (stepChunkVegetation(chunk, days)) {
        anyChanged = true;
      }
    }
    if (anyChanged) {
      this.packsDirty = true;
    }
  }

  public setRemovedPlantFilter(fn: (plantId: number) => boolean): void {
    this.removedFilter = fn;
    this.packsDirty = true;
  }

  public markDirty(): void {
    this.packsDirty = true;
  }

  public getPlantById(plantId: number): PlantInstance | null {
    for (const chunk of this.chunks.values()) {
      const plants = chunk.plants;
      for (let i = 0; i < plants.length; i++) {
        if (plants[i].id === plantId) return plants[i];
      }
    }
    return null;
  }

  /**
   * Collect all active (non-removed) plants within `radius` metres of `(gx, gz)` into `out`.
   */
  public getPlantsInRadius(
    gx: number,
    gz: number,
    radius: number,
    out: PlantInstance[],
  ): number {
    let count = 0;
    const minCx = Math.floor((gx - radius - 2) / CHUNK_SIZE);
    const maxCx = Math.floor((gx + radius + 2) / CHUNK_SIZE);
    const minCz = Math.floor((gz - radius - 2) / CHUNK_SIZE);
    const maxCz = Math.floor((gz + radius + 2) / CHUNK_SIZE);
    const rSq = radius * radius;
    const rf = this.removedFilter;

    for (let cz = minCz; cz <= maxCz; cz++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const chunk = this.chunks.get(chunkKey(cx, cz));
        if (!chunk) continue;
        const plants = chunk.plants;
        for (let i = 0; i < plants.length; i++) {
          const p = plants[i];
          if (rf && rf(p.id)) continue;
          const dx = p.x - gx;
          if (dx > radius || dx < -radius) continue;
          const dz = p.z - gz;
          if (dz > radius || dz < -radius) continue;
          if (dx * dx + dz * dz > rSq) continue;
          if (count < out.length) out[count] = p;
          else out.push(p);
          count++;
        }
      }
    }
    return count;
  }

  /**
   * Collect living fruiting plants (mature or old, non-removed) within `radius` metres of `(gx, gz)`.
   */
  public getLoadedFruitingPlantsNear(
    gx: number,
    gz: number,
    radius: number,
    out: PlantInstance[],
  ): number {
    let count = 0;
    const minCx = Math.floor((gx - radius - 2) / CHUNK_SIZE);
    const maxCx = Math.floor((gx + radius + 2) / CHUNK_SIZE);
    const minCz = Math.floor((gz - radius - 2) / CHUNK_SIZE);
    const maxCz = Math.floor((gz + radius + 2) / CHUNK_SIZE);
    const rSq = radius * radius;
    const rf = this.removedFilter;

    for (let cz = minCz; cz <= maxCz; cz++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const chunk = this.chunks.get(chunkKey(cx, cz));
        if (!chunk) continue;
        const plants = chunk.plants;
        for (let i = 0; i < plants.length; i++) {
          const p = plants[i];
          if (p.stage !== 'mature' && p.stage !== 'old') continue;
          if (rf && rf(p.id)) continue;
          const sp = SPECIES_BY_ID[p.speciesId];
          if (!sp.future.fruitKind) continue;
          const dx = p.x - gx;
          if (dx > radius || dx < -radius) continue;
          const dz = p.z - gz;
          if (dz > radius || dz < -radius) continue;
          if (dx * dx + dz * dz > rSq) continue;
          if (count < out.length) out[count] = p;
          else out.push(p);
          count++;
        }
      }
    }
    return count;
  }

  /**
   * Evaluate environmental suitability (0..1) for germinating `speciesId` at world `(gx, gz)`.
   */
  public getSuitabilityAt(
    speciesId: SpeciesId,
    gx: number,
    gz: number,
    moistureBonus = 0,
  ): number | null {
    const cx = Math.floor(gx / CHUNK_SIZE);
    const cz = Math.floor(gz / CHUNK_SIZE);
    const chunk = this.chunks.get(chunkKey(cx, cz));
    if (!chunk) return null;
    const lx = gx - chunk.env.worldOriginX;
    const lz = gz - chunk.env.worldOriginZ;
    const cellX = Math.max(0, Math.min(VEG_GRID_DIM - 1, Math.floor(lx / VEG_CELL_SIZE)));
    const cellZ = Math.max(0, Math.min(VEG_GRID_DIM - 1, Math.floor(lz / VEG_CELL_SIZE)));
    const ci = cellZ * VEG_GRID_DIM + cellX;
    if (chunk.env.inWater[ci] === 1) return 0;
    const sp = SPECIES_BY_ID[speciesId];
    const suit = computeSuitability(
      sp,
      chunk.env.sunlight[ci],
      Math.min(1, chunk.env.soilMoisture[ci] + moistureBonus),
      chunk.env.temperature[ci],
    );
    return suit.limiting;
  }

  /**
   * Attempt to germinate a new seedling at world `(gx, gz)` inside a loaded chunk.
   * Respects water, Magic Ruin clearings, cross-chunk neighbor spacing, and environmental suitability.
   */
  public spawnDynamicPlant(
    speciesId: SpeciesId,
    gx: number,
    gz: number,
    initialAgeDays = 0.25,
    minSuitability = 0.30,
    spacingFactor = 0.56,
    moistureBonus = 0,
  ): PlantInstance | null {
    const cx = Math.floor(gx / CHUNK_SIZE);
    const cz = Math.floor(gz / CHUNK_SIZE);
    const chunk = this.chunks.get(chunkKey(cx, cz));
    if (!chunk) return null;

    const sp = SPECIES_BY_ID[speciesId];
    const ruinClear =
      sp.layer === 'canopy' ? RUIN_TREE_CLEARING_RADIUS : RUIN_PROP_CLEARING_RADIUS;
    const ruins = getMagicRuinsNearBounds(
      gx - ruinClear,
      gx + ruinClear,
      gz - ruinClear,
      gz + ruinClear,
      this.seedHash,
    );
    for (let i = 0; i < ruins.length; i++) {
      const dx = gx - ruins[i].x;
      const dz = gz - ruins[i].z;
      if (dx * dx + dz * dz < ruinClear * ruinClear) return null;
    }

    const exact = sampleTerrainFull(gx, gz, this.seedHash);
    if (exact.inLake || exact.height < SEA_LEVEL + sp.minAboveWater) return null;

    // Cross-chunk neighbor check so border seedlings don't overlap neighboring chunk trees
    const reqRadius = Math.max(sp.layer === 'canopy' ? 3.8 : 1.5, sp.spacing * spacingFactor);
    const reqSq = reqRadius * reqRadius;
    const minCx = Math.floor((gx - reqRadius) / CHUNK_SIZE);
    const maxCx = Math.floor((gx + reqRadius) / CHUNK_SIZE);
    const minCz = Math.floor((gz - reqRadius) / CHUNK_SIZE);
    const maxCz = Math.floor((gz + reqRadius) / CHUNK_SIZE);
    const rf = this.removedFilter;
    for (let ncz = minCz; ncz <= maxCz; ncz++) {
      for (let ncx = minCx; ncx <= maxCx; ncx++) {
        if (ncx === cx && ncz === cz) continue;
        const nc = this.chunks.get(chunkKey(ncx, ncz));
        if (!nc) continue;
        const nPlants = nc.plants;
        for (let i = 0; i < nPlants.length; i++) {
          const other = nPlants[i];
          if (other.stage === 'dead') continue;
          if (rf && rf(other.id)) continue;
          if (SPECIES_BY_ID[other.speciesId].layer !== sp.layer) continue;
          const dx = other.x - gx;
          const dz = other.z - gz;
          if (dx * dx + dz * dz < reqSq) return null;
        }
      }
    }

    const id = this.nextDynamicId++;
    const created = tryCreateDynamicPlant(
      chunk,
      speciesId,
      gx,
      gz,
      exact.height,
      id,
      initialAgeDays,
      minSuitability,
      spacingFactor,
      moistureBonus,
    );
    if (created) {
      this.packsDirty = true;
    }
    return created;
  }

  /** Read 2 m environment conditions from loaded vegetation chunk grids (for fire spread). */
  public getEnvironmentAt(
    gx: number,
    gz: number,
  ): { rainfall: number; soilMoisture: number; wSnow: number; temperature: number } | null {
    const cx = Math.floor(gx / CHUNK_SIZE);
    const cz = Math.floor(gz / CHUNK_SIZE);
    const chunk = this.chunks.get(chunkKey(cx, cz));
    if (!chunk) return null;
    const lx = gx - chunk.env.worldOriginX;
    const lz = gz - chunk.env.worldOriginZ;
    const cellX = Math.max(0, Math.min(VEG_GRID_DIM - 1, Math.floor(lx / VEG_CELL_SIZE)));
    const cellZ = Math.max(0, Math.min(VEG_GRID_DIM - 1, Math.floor(lz / VEG_CELL_SIZE)));
    const ci = cellZ * VEG_GRID_DIM + cellX;
    return {
      rainfall: chunk.env.rainfall[ci],
      soilMoisture: chunk.env.soilMoisture[ci],
      wSnow: chunk.env.wSnow[ci],
      temperature: chunk.env.temperature[ci],
    };
  }

  /** Reuse already-built procedural geometry and materials when a tree begins falling. */
  public getSpeciesMeshParts(
    speciesId: SpeciesId,
    variation: number,
  ): {
    woodGeo: THREE.BufferGeometry | null;
    leafGeo: THREE.BufferGeometry | null;
    woodMat: THREE.Material | null;
    leafMat: THREE.Material | null;
  } | null {
    const pool = this.pools.get(speciesId);
    if (!pool) return null;
    const v = variation & 3;
    const geoSet = pool.geos.variations[v];
    return {
      woodGeo: geoSet.wood,
      leafGeo: geoSet.leaf,
      woodMat: pool.nearWood[v]?.material as THREE.Material | null ?? null,
      leafMat: pool.nearLeaf[v]?.material as THREE.Material | null ?? null,
    };
  }

  /**
   * Populate `out` with solid canopy trunk/cactus colliders within `radius` metres
   * of global `(gx, gz)`. Zero allocations by reusing existing entries in `out`.
   */
  public getNearbyColliders(
    gx: number,
    gz: number,
    radius: number,
    out: SolidCollider[],
  ): number {
    let count = 0;
    const minCx = Math.floor((gx - radius - 2) / CHUNK_SIZE);
    const maxCx = Math.floor((gx + radius + 2) / CHUNK_SIZE);
    const minCz = Math.floor((gz - radius - 2) / CHUNK_SIZE);
    const maxCz = Math.floor((gz + radius + 2) / CHUNK_SIZE);
    const pad = radius + 2.0;
    const rf = this.removedFilter;

    for (let cz = minCz; cz <= maxCz; cz++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const chunk = this.chunks.get(chunkKey(cx, cz));
        if (!chunk) continue;
        const plants = chunk.plants;
        for (let i = 0; i < plants.length; i++) {
          const p = plants[i];
          if (rf && rf(p.id)) continue;
          const sp = SPECIES_BY_ID[p.speciesId];
          if (sp.layer !== 'canopy') continue;

          const dx = p.x - gx;
          if (dx > pad || dx < -pad) continue;
          const dz = p.z - gz;
          if (dz > pad || dz < -pad) continue;

          // Match visual trunk radius (slim seedlings stay passable above tiny radius)
          const trunkR = Math.max(0.14, sp.visuals.trunkRadius * p.scale * 1.12);
          const sumR = radius + trunkR;
          if (dx * dx + dz * dz > sumR * sumR) continue;

          const height = sp.visuals.matureHeight * p.scale;
          const kind = sp.category === 'cactus' ? 'cactus' : 'tree';
          if (count < out.length) {
            const slot = out[count];
            slot.x = p.x;
            slot.z = p.z;
            slot.baseY = p.y;
            slot.height = height;
            slot.radius = trunkR;
            slot.kind = kind;
          } else {
            out.push({ x: p.x, z: p.z, baseY: p.y, height, radius: trunkR, kind });
          }
          count++;
        }
      }
    }

    return count;
  }

  public update(
    dt: number,
    elapsed: number,
    camera: THREE.PerspectiveCamera,
    playerGlobalX: number,
    playerGlobalZ: number,
    originX: number,
    originZ: number,
    rainBoost = 1.0,
  ): void {
    this.windUniforms.uVegTime.value = elapsed;
    this.windUniforms.uVegOrigin.value.set(originX, originZ);

    const centerCx = Math.floor(playerGlobalX / CHUNK_SIZE);
    const centerCz = Math.floor(playerGlobalZ / CHUNK_SIZE);

    if (centerCx !== this.lastCenterCx || centerCz !== this.lastCenterCz) {
      this.lastCenterCx = centerCx;
      this.lastCenterCz = centerCz;
      const vegRadius = Math.min(this.loadRadius, this.isMobile ? 2 : 3);

      for (const [k, st] of this.chunks) {
        if (Math.max(Math.abs(st.cx - centerCx), Math.abs(st.cz - centerCz)) > vegRadius + 1) {
          this.chunks.delete(k);
          this.packsDirty = true;
        }
      }

      for (let i = this.buildQueue.length - 1; i >= 0; i--) {
        const q = this.buildQueue[i];
        const dx = Math.abs(q.cx - centerCx);
        const dz = Math.abs(q.cz - centerCz);
        if (Math.max(dx, dz) > vegRadius) {
          this.queuedKeys.delete(q.key);
          this.buildQueue.splice(i, 1);
        } else {
          q.distSq = dx * dx + dz * dz;
        }
      }

      for (let dz = -vegRadius; dz <= vegRadius; dz++) {
        for (let dx = -vegRadius; dx <= vegRadius; dx++) {
          const cx = centerCx + dx;
          const cz = centerCz + dz;
          const k = chunkKey(cx, cz);
          if (this.chunks.has(k) || this.queuedKeys.has(k)) continue;
          this.queuedKeys.add(k);
          this.buildQueue.push({ cx, cz, key: k, distSq: dx * dx + dz * dz });
        }
      }

      this.buildQueue.sort((a, b) => a.distSq - b.distSq);
    }

    if (this.buildQueue.length > 0) {
      const next = this.buildQueue.shift()!;
      this.queuedKeys.delete(next.key);
      const state = generateChunkVegetation(next.cx, next.cz, this.seedHash);
      this.chunks.set(next.key, state);
      this.packsDirty = true;
    }

    this.simAccumSec += dt * rainBoost;
    if (this.simAccumSec >= 1.0) {
      const dtDays = this.simAccumSec / this.gameSecondsPerDay;
      this.simAccumSec = 0;
      this.advanceDays(dtDays);
    }

    camera.getWorldDirection(_camDir);
    const camMoved =
      Number.isNaN(this.lastPackCamX) ||
      Math.hypot(camera.position.x + originX - this.lastPackCamX, camera.position.z + originZ - this.lastPackCamZ) > 3.0;
    const camTurned = _camDir.x * this.lastPackDirX + _camDir.z * this.lastPackDirZ < 0.985;
    const originChanged = originX !== this.lastOriginX || originZ !== this.lastOriginZ;

    if (this.packsDirty || camMoved || camTurned || originChanged) {
      this.repackInstances(camera, originX, originZ);
      this.lastPackCamX = camera.position.x + originX;
      this.lastPackCamZ = camera.position.z + originZ;
      this.lastPackDirX = _camDir.x;
      this.lastPackDirZ = _camDir.z;
      this.lastOriginX = originX;
      this.lastOriginZ = originZ;
      this.packsDirty = false;
    }
  }

  private repackInstances(camera: THREE.PerspectiveCamera, originX: number, originZ: number): void {
    for (const pool of this.pools.values()) {
      for (let v = 0; v < VARIATION_COUNT; v++) {
        pool.nearCount[v] = 0;
        pool.nearLeafCount[v] = 0;
      }
      pool.farCount = 0;
      pool.farLeafCount = 0;
    }

    camera.updateMatrixWorld();
    _projScreen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    _frustum.setFromProjectionMatrix(_projScreen);

    const camGX = camera.position.x + originX;
    const camGZ = camera.position.z + originZ;
    const nearSq = this.treeNearDist * this.treeNearDist;
    const farSq = this.treeFarDist * this.treeFarDist;
    const underSq = this.understoryDist * this.understoryDist;
    const underFadeStart = this.understoryDist * 0.78;
    const underFadeSpan = this.understoryDist - underFadeStart;

    for (const chunk of this.chunks.values()) {
      const cCenterX = (chunk.cx + 0.5) * CHUNK_SIZE - originX;
      const cCenterZ = (chunk.cz + 0.5) * CHUNK_SIZE - originZ;
      _chunkSphere.center.set(cCenterX, 42, cCenterZ);
      _chunkSphere.radius = 165;
      if (!_frustum.intersectsSphere(_chunkSphere)) continue;

      const plants = chunk.plants;
      const rf = this.removedFilter;
      for (let i = 0; i < plants.length; i++) {
        const p = plants[i];
        if (rf && rf(p.id)) continue;
        const dx = p.x - camGX;
        const dz = p.z - camGZ;
        const dSq = dx * dx + dz * dz;

        const sp = SPECIES_BY_ID[p.speciesId];
        const isCanopy = sp.layer === 'canopy';
        if (isCanopy) {
          if (dSq > farSq) continue;
        } else {
          if (dSq > underSq) continue;
        }

        const pool = this.pools.get(p.speciesId);
        if (!pool) continue;

        let drawScale = p.scale;
        if (p.stage === 'dead' && p.deadDays !== undefined) {
          const decayLimit = isCanopy ? 16 : 8;
          const fadeStart = decayLimit * 0.65;
          if (p.deadDays > fadeStart) {
            const t = Math.min(1, (p.deadDays - fadeStart) / (decayLimit - fadeStart));
            drawScale *= Math.max(0.25, 1 - t * 0.72);
          }
        }
        if (!isCanopy) {
          const d = Math.sqrt(dSq);
          if (d > underFadeStart) {
            const fade = Math.max(0, 1 - (d - underFadeStart) / underFadeSpan);
            if (fade <= 0.04) continue;
            drawScale *= fade;
          }
        }

        _pos.set(p.x - originX, p.y, p.z - originZ);
        _euler.set(p.tiltX, p.rotationY, p.tiltZ, 'YXZ');
        _quat.setFromEuler(_euler);
        _scale.setScalar(drawScale);
        _mat4.compose(_pos, _quat, _scale);

        const bright = 0.92 + p.tintOffset * 0.10;
        if (isCanopy && dSq > nearSq) {
          if (pool.farWood && pool.farCount < pool.capacityFar) {
            pool.farWood.setMatrixAt(pool.farCount, _mat4);
            _color.setRGB(bright, bright, bright);
            if (p.stage === 'dead') _color.copy(_deadBark);
            pool.farWood.setColorAt(pool.farCount, _color);
            pool.farCount++;
          }
          if (pool.farLeaf && p.stage !== 'dead' && pool.farLeafCount < pool.capacityFar) {
            pool.farLeaf.setMatrixAt(pool.farLeafCount, _mat4);
            _color.setRGB(bright, bright, bright);
            if (p.stage === 'seed' || p.stage === 'sapling') _color.lerp(_youngBoost, 0.22);
            else if (p.stage === 'old') _color.lerp(_oldTint, 0.22);
            pool.farLeaf.setColorAt(pool.farLeafCount, _color);
            pool.farLeafCount++;
          }
        } else {
          // Select across all 4 procedural variations deterministically from hashed plant id
          const v = p.id & 3;
          const nw = pool.nearWood[v];
          if (nw && pool.nearCount[v] < pool.capacityNear) {
            const idx = pool.nearCount[v];
            nw.setMatrixAt(idx, _mat4);
            if (p.stage === 'dead') _color.copy(_deadBark);
            else _color.setRGB(bright, bright, bright);
            nw.setColorAt(idx, _color);
            pool.nearCount[v]++;
          }

          const nl = pool.nearLeaf[v];
          const skipDeadLeaves = isCanopy && p.stage === 'dead';
          if (nl && !skipDeadLeaves && pool.nearLeafCount[v] < pool.capacityNear) {
            const idx = pool.nearLeafCount[v];
            nl.setMatrixAt(idx, _mat4);
            if (p.stage === 'dead') {
              _color.copy(_deadLeaf);
            } else {
              _color.setRGB(bright, bright, bright);
              if (p.stage === 'seed' || p.stage === 'sapling') _color.lerp(_youngBoost, 0.24);
              else if (p.stage === 'old') _color.lerp(_oldTint, 0.20);
            }
            nl.setColorAt(idx, _color);
            pool.nearLeafCount[v]++;
          }
        }
      }
      chunk.dirty = false;
    }

    for (const pool of this.pools.values()) {
      for (let v = 0; v < VARIATION_COUNT; v++) {
        const nw = pool.nearWood[v];
        if (nw) {
          nw.count = pool.nearCount[v];
          nw.visible = nw.count > 0;
          nw.instanceMatrix.needsUpdate = true;
          if (nw.instanceColor) nw.instanceColor.needsUpdate = true;
        }
        const nl = pool.nearLeaf[v];
        if (nl) {
          nl.count = pool.nearLeafCount[v];
          nl.visible = nl.count > 0;
          nl.instanceMatrix.needsUpdate = true;
          if (nl.instanceColor) nl.instanceColor.needsUpdate = true;
        }
      }
      if (pool.farWood) {
        pool.farWood.count = pool.farCount;
        pool.farWood.visible = pool.farCount > 0;
        pool.farWood.instanceMatrix.needsUpdate = true;
        if (pool.farWood.instanceColor) pool.farWood.instanceColor.needsUpdate = true;
      }
      if (pool.farLeaf) {
        pool.farLeaf.count = pool.farLeafCount;
        pool.farLeaf.visible = pool.farLeafCount > 0;
        pool.farLeaf.instanceMatrix.needsUpdate = true;
        if (pool.farLeaf.instanceColor) pool.farLeaf.instanceColor.needsUpdate = true;
      }
    }
  }

  public dispose(): void {
    for (const pool of this.pools.values()) {
      for (let v = 0; v < VARIATION_COUNT; v++) {
        if (pool.nearWood[v]) this.scene.remove(pool.nearWood[v]!);
        if (pool.nearLeaf[v]) this.scene.remove(pool.nearLeaf[v]!);
        pool.geos.variations[v].wood?.dispose();
        pool.geos.variations[v].leaf?.dispose();
      }
      if (pool.farWood) this.scene.remove(pool.farWood);
      if (pool.farLeaf) this.scene.remove(pool.farLeaf);
      pool.geos.farWood?.dispose();
      pool.geos.farLeaf?.dispose();
      for (const m of pool.materials) m.dispose();
    }
    this.pools.clear();
    this.chunks.clear();
    this.atlas.dispose();
  }
}
