import * as THREE from 'three';
import { SolidCollider } from '../types';
import {
  createAmphoraGeometries,
  createAngularRockGeo,
  createArcTileGeo,
  createBevelledBlockGeo,
  createContactShadowTexture,
  createDrapedBannerGeo,
  createFacetedCrystalShardGeo,
} from './chamberGeometry';
import {
  CHAMBER_CENTER_LZ,
  CHAMBER_FLOOR_DROP,
  CHAMBER_HEIGHT,
  CHAMBER_RADIUS,
  CHAMBER_WALK_RADIUS,
  MagicRuinData,
  ruinLocalToWorldDelta,
  STAIR_HALF_WIDTH,
  worldDeltaToRuinLocal,
} from './magicRuins';
import { MAGIC_TYPE_BY_ID, MagicTypeDefinition, MagicTypeId } from './magicTypes';
import {
  createPillarRuneTexture,
  createRuinStoneTextures,
  RunePanelTextureSet,
  StoneTextureSet,
} from './runeTextures';

export type ChamberInteractKind = 'enter' | 'exit' | 'bed' | 'crystal' | 'chest' | 'crafting' | 'spellcraft';

export interface ChamberInteractTarget {
  ruinId: number;
  kind: ChamberInteractKind;
  label: string;
  key: string;
  worldX: number;
  worldY: number;
  worldZ: number;
}

export interface ChamberFloorResult {
  floorY: number;
  forceFloor: boolean;
  inChamber: boolean;
  /** Underground lighting factor 0 (sunlit ruin mouth) .. 1 (deep inside sanctuary). */
  undergroundFactor: number;
  clampedX: number;
  clampedZ: number;
  didClamp: boolean;
}

export interface ChamberSpawnPoint {
  x: number;
  y: number;
  z: number;
  yaw: number;
  ruinId: number;
}

interface LoadedChamber {
  ruin: MagicRuinData;
  school: MagicTypeDefinition;
  group: THREE.Group;
  localGeos: THREE.BufferGeometry[];
  localMats: THREE.Material[];
  crystalLight: THREE.PointLight;
  lanternLight: THREE.PointLight;
  crystalHaloMat: THREE.SpriteMaterial;
  crystalMat: THREE.MeshStandardMaterial;
  floorRuneMat: THREE.MeshStandardMaterial;
  runeMats: THREE.MeshStandardMaterial[];
  exitVeilMat: THREE.MeshBasicMaterial;
  chestLidPivot: THREE.Group;
  chestGlowMat: THREE.MeshBasicMaterial;
  chestOpenProgress: number;
  chestOpened: boolean;
  phase: number;
}

// Local chamber furniture coordinates (relative to ruin origin; chamber centered at (0, -CHAMBER_FLOOR_DROP, CHAMBER_CENTER_LZ))
const BED_LX = -7.8;
const BED_LZ = CHAMBER_CENTER_LZ + 1.55;
const BED_ROT_Y = Math.PI * 0.34;
const CHEST_LX = 7.8;
const CHEST_LZ = CHAMBER_CENTER_LZ + 1.55;
const CHEST_ROT_Y = -Math.PI * 0.34;
// Crafting station sits right next to the chest along the right chamber arc
const CRAFT_LX = 6.8;
const CRAFT_LZ = CHAMBER_CENTER_LZ - 2.6;
const CRAFT_ROT_Y = -Math.PI * 0.68;
// Spell crafting station sits opposite the workbench along the left chamber arc
const SPELL_CRAFT_LX = -6.8;
const SPELL_CRAFT_LZ = CHAMBER_CENTER_LZ - 2.6;
const SPELL_CRAFT_ROT_Y = Math.PI * 0.68;
const CRYSTAL_CAIRN_RADIUS = 1.98;

const FLOOR_TILE_HEIGHT = 0.09;

// Reusable scratch transforms (zero GC during build/update)
const _dummy = new THREE.Object3D();
const _tmpColor = new THREE.Color();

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
 * Crisp transparent glowing rune-circle overlay drawn at 1024×1024 with anti-aliased strokes.
 * Layered cleanly over the 3D bevelled floor tiles so tile gaps & bevels stay sharp beneath the runes.
 */
function createGlowingRuneOverlayTexture(
  school: MagicTypeDefinition,
  maxAnisotropy: number,
): { map: THREE.CanvasTexture; dispose: () => void } {
  const s = 1024;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, s, s);

  const cx = s * 0.5;
  const cy = s * 0.5;

  const drawPass = (
    fn: (g: CanvasRenderingContext2D) => void,
    lw: number,
    color: string,
    alpha: number,
    blur = 0,
  ) => {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = lw;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.globalAlpha = alpha;
    if (blur > 0) {
      ctx.shadowColor = color;
      ctx.shadowBlur = blur;
    }
    fn(ctx);
    ctx.restore();
  };

  // Concentric rune rings scaled to match the inner tile ring around the central altar
  const rInner = s * 0.255;
  const rOuter = s * 0.420;
  const rAccent = s * 0.465;

  // Soft radiant under-glow
  const grad = ctx.createRadialGradient(cx, cy, rInner * 0.55, cx, cy, rAccent * 1.06);
  grad.addColorStop(0, school.colorHex);
  grad.addColorStop(0.58, school.deepHex);
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.save();
  ctx.globalAlpha = 0.16;
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(cx, cy, rAccent * 1.06, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Outer glowing double ring
  drawPass((g) => { g.beginPath(); g.arc(cx, cy, rOuter, 0, Math.PI * 2); g.stroke(); }, 10, school.deepHex, 0.72, 16);
  drawPass((g) => { g.beginPath(); g.arc(cx, cy, rOuter, 0, Math.PI * 2); g.stroke(); }, 4.5, school.coreHex, 0.96, 6);

  drawPass((g) => { g.beginPath(); g.arc(cx, cy, rAccent, 0, Math.PI * 2); g.stroke(); }, 6, school.deepHex, 0.55, 10);
  drawPass((g) => { g.beginPath(); g.arc(cx, cy, rAccent, 0, Math.PI * 2); g.stroke(); }, 2.2, school.colorHex, 0.88);

  // Inner ring framing the altar pedestal
  drawPass((g) => { g.beginPath(); g.arc(cx, cy, rInner, 0, Math.PI * 2); g.stroke(); }, 10, school.deepHex, 0.76, 16);
  drawPass((g) => { g.beginPath(); g.arc(cx, cy, rInner, 0, Math.PI * 2); g.stroke(); }, 4.2, school.coreHex, 0.98, 6);

  // Fine radial compass tick marks
  for (let i = 0; i < 32; i++) {
    const a = (i / 32) * Math.PI * 2;
    const isMajor = i % 8 === 0;
    const r0 = rOuter + 6;
    const r1 = isMajor ? rAccent - 4 : rOuter + 18;
    drawPass(
      (g) => {
        g.beginPath();
        g.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
        g.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
        g.stroke();
      },
      isMajor ? 4.2 : 2.0,
      isMajor ? school.coreHex : school.colorHex,
      isMajor ? 0.92 : 0.62,
    );
  }

  // Ring of glowing arcane glyphs & 4 cardinal diamonds
  const glyphR = (rInner + rOuter) * 0.5;
  const glyphCount = 20;
  for (let i = 0; i < glyphCount; i++) {
    const a = (i / glyphCount) * Math.PI * 2;
    const gx = cx + Math.cos(a) * glyphR;
    const gy = cy + Math.sin(a) * glyphR;
    const isCard = i % 5 === 0;

    drawPass(
      (g) => {
        g.translate(gx, gy);
        g.rotate(a + Math.PI * 0.5);
        if (isCard) {
          g.beginPath();
          g.moveTo(0, -34);
          g.lineTo(22, 0);
          g.lineTo(0, 34);
          g.lineTo(-22, 0);
          g.closePath();
          g.stroke();
          g.beginPath();
          g.moveTo(0, -14);
          g.lineTo(9, 0);
          g.lineTo(0, 14);
          g.lineTo(-9, 0);
          g.closePath();
          g.fill();
        } else {
          // Crisp geometric rune strokes
          const v = i % 6;
          g.beginPath();
          if (v === 1) {
            g.moveTo(0, -22); g.lineTo(0, 22);
            g.moveTo(-12, -10); g.lineTo(14, -18);
            g.moveTo(-12, 8); g.lineTo(14, 0);
          } else if (v === 2) {
            g.moveTo(-12, 20); g.lineTo(0, -22); g.lineTo(12, 20);
            g.moveTo(-8, 5); g.lineTo(8, 5);
          } else if (v === 3) {
            g.moveTo(-10, -22); g.lineTo(-10, 22);
            g.moveTo(10, -22); g.lineTo(10, 22);
            g.moveTo(-10, -4); g.lineTo(10, 10);
          } else if (v === 4) {
            g.moveTo(-14, -20); g.lineTo(14, -8);
            g.lineTo(-14, 8); g.lineTo(14, 20);
          } else {
            g.moveTo(0, -22); g.lineTo(14, -4);
            g.lineTo(0, 14); g.lineTo(-14, -4);
            g.closePath();
            g.moveTo(0, 14); g.lineTo(0, 24);
          }
          g.stroke();
        }
      },
      isCard ? 6.0 : 4.8,
      isCard ? school.coreHex : school.colorHex,
      0.95,
      isCard ? 12 : 8,
    );
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = Math.max(1, Math.min(8, maxAnisotropy));
  map.needsUpdate = true;

  return {
    map,
    dispose: () => map.dispose(),
  };
}

/** Crisp 256×512 procedural hanging banner displaying the ruin's school crest & trim. */
function createBannerTexture(school: MagicTypeDefinition, maxAnisotropy: number): THREE.CanvasTexture {
  const w = 256;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  ctx.clearRect(0, 0, w, h);

  // Deep navy woven banner body with tapered swallowtail notch
  const bodyGrad = ctx.createLinearGradient(0, 0, 0, h);
  bodyGrad.addColorStop(0, '#272d44');
  bodyGrad.addColorStop(0.55, '#1d2236');
  bodyGrad.addColorStop(1, '#141827');
  ctx.fillStyle = bodyGrad;
  ctx.beginPath();
  ctx.moveTo(12, 0);
  ctx.lineTo(w - 12, 0);
  ctx.lineTo(w - 12, h - 68);
  ctx.lineTo(w * 0.5, h);
  ctx.lineTo(12, h - 68);
  ctx.closePath();
  ctx.fill();

  // Subtle vertical fabric weave sheen
  ctx.fillStyle = 'rgba(255,255,255,0.03)';
  for (let x = 18; x < w - 18; x += 8) {
    ctx.fillRect(x, 0, 2, h - 68);
  }

  // Double gold/school stitched trim border
  ctx.strokeStyle = school.deepHex;
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.moveTo(26, 18);
  ctx.lineTo(w - 26, 18);
  ctx.lineTo(w - 26, h - 82);
  ctx.lineTo(w * 0.5, h - 22);
  ctx.lineTo(26, h - 82);
  ctx.closePath();
  ctx.stroke();

  ctx.strokeStyle = school.colorHex;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(32, 24);
  ctx.lineTo(w - 32, 24);
  ctx.lineTo(w - 32, h - 88);
  ctx.lineTo(w * 0.5, h - 32);
  ctx.lineTo(32, h - 88);
  ctx.closePath();
  ctx.stroke();

  // Corner diamond rivets at top hem
  for (const rx of [48, w - 48]) {
    ctx.fillStyle = school.coreHex;
    ctx.beginPath();
    ctx.arc(rx, 46, 5.5, 0, Math.PI * 2);
    ctx.fill();
  }

  // Ornate central school crest + outer halo ring + four-point star
  const cx = w * 0.5;
  const cy = h * 0.43;

  ctx.strokeStyle = school.colorHex;
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(cx, cy, 62, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = school.coreHex;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(cx, cy, 48, 0, Math.PI * 2);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(cx, cy - 82);
  ctx.lineTo(cx + 15, cy - 16);
  ctx.lineTo(cx + 80, cy);
  ctx.lineTo(cx + 15, cy + 16);
  ctx.lineTo(cx, cy + 82);
  ctx.lineTo(cx - 15, cy + 16);
  ctx.lineTo(cx - 80, cy);
  ctx.lineTo(cx - 15, cy - 16);
  ctx.closePath();
  ctx.fillStyle = school.colorHex;
  ctx.globalAlpha = 0.72;
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.strokeStyle = school.coreHex;
  ctx.lineWidth = 3.5;
  ctx.stroke();

  // Decorative lower horizontal bar chevron
  ctx.strokeStyle = school.colorHex;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(64, h * 0.72);
  ctx.lineTo(cx, h * 0.77);
  ctx.lineTo(w - 64, h * 0.72);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.max(1, Math.min(8, maxAnisotropy));
  return tex;
}

/** Soft radial glow sprite texture for the central crystal and warm bed lantern. */
function createGlowSpriteTexture(): THREE.CanvasTexture {
  const s = 128;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(s * 0.5, s * 0.5, 2, s * 0.5, s * 0.5, s * 0.48);
  g.addColorStop(0, 'rgba(255,255,255,1.0)');
  g.addColorStop(0.28, 'rgba(255,255,255,0.58)');
  g.addColorStop(0.65, 'rgba(255,255,255,0.16)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Subtle mortar/stone backing texture for the dark vaulted dome shell. */
function createDarkVaultTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const s = 256;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#181e2d';
  ctx.fillRect(0, 0, s, s);

  const rng = makeRng(712349);
  for (let i = 0; i < 64; i++) {
    const x = rng() * s;
    const y = rng() * s;
    const r = 18 + rng() * 34;
    const lum = 28 + Math.floor(rng() * 18);
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(${lum},${lum + 6},${lum + 18},0.35)`);
    g.addColorStop(1, 'rgba(20,25,38,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = Math.max(1, Math.min(4, maxAnisotropy));
  return tex;
}

/**
 * Manages the subterranean Secret Chamber beneath every defeated Magic Ruin:
 *  - Buried 15 m below the ruin platform so the roof is completely invisible from above ground
 *  - Stacked bevelled stone block walls & pillars (InstancedMesh) with glowing runes
 *  - Concentric rings of separate bevelled stone floor tiles + crisp glowing rune ring overlay
 *  - Stepped bevelled stone altar with faceted crystal shard cluster & subtle bloom halo
 *  - Angular low-poly rocks & wall-hugging rubble (InstancedMesh)
 *  - Vaulted ceiling with bevelled stone slabs, curved arch ribs & central keystone ring
 *  - Detailed amphora pots with curved handles, draped banners, warm lantern bed, treasure chest & soft contact shadows
 */
export class SecretChamberSystem {
  private readonly scene: THREE.Scene;
  private readonly maxAnisotropy: number;
  private readonly stoneTex: StoneTextureSet;
  private readonly darkVaultTex: THREE.CanvasTexture;
  private readonly glowSpriteTex: THREE.CanvasTexture;
  private readonly contactShadowTex: THREE.CanvasTexture;

  // Shared reusable geometries (created once, reused across all chambers)
  private readonly wallBlockGeo: THREE.BufferGeometry;
  private readonly pillarBlockGeo: THREE.BufferGeometry;
  private readonly plinthGeo: THREE.BufferGeometry;
  private readonly capGeo: THREE.BufferGeometry;
  private readonly ribBlockGeo: THREE.BufferGeometry;
  private readonly ceilSlabGeo: THREE.BufferGeometry;
  private readonly rockGeoA: THREE.BufferGeometry;
  private readonly rockGeoB: THREE.BufferGeometry;
  private readonly altarStep1Geo: THREE.BufferGeometry;
  private readonly altarStep2Geo: THREE.BufferGeometry;
  private readonly altarCapGeo: THREE.BufferGeometry;
  private readonly heroCrystalGeo: THREE.BufferGeometry;
  private readonly subCrystalGeo: THREE.BufferGeometry;
  private readonly miniCrystalGeo: THREE.BufferGeometry;
  private readonly potBodyGeo: THREE.BufferGeometry;
  private readonly potHandleGeo: THREE.BufferGeometry;
  private readonly bannerGeo: THREE.BufferGeometry;
  private readonly runePanelGeo: THREE.BufferGeometry;
  private readonly contactShadowGeo: THREE.BufferGeometry;
  private readonly floorRingSpecs: Array<{
    innerR: number;
    outerR: number;
    count: number;
    geo: THREE.BufferGeometry;
  }>;

  // Shared reusable materials (created once, reused across all chambers)
  private readonly blockStoneMat: THREE.MeshStandardMaterial;
  private readonly darkMortarMat: THREE.MeshStandardMaterial;
  private readonly darkVaultMat: THREE.MeshStandardMaterial;
  private readonly rockStoneMat: THREE.MeshStandardMaterial;
  private readonly woodMat: THREE.MeshStandardMaterial;
  private readonly ironMat: THREE.MeshStandardMaterial;
  private readonly potMat: THREE.MeshStandardMaterial;
  private readonly clothMat: THREE.MeshStandardMaterial;
  private readonly blanketMat: THREE.MeshStandardMaterial;
  private readonly contactShadowMat: THREE.MeshBasicMaterial;
  private readonly backSealMat: THREE.MeshBasicMaterial;
  private readonly lanternGlassMat: THREE.MeshStandardMaterial;

  private readonly floorOverlayCache = new Map<MagicTypeId, ReturnType<typeof createGlowingRuneOverlayTexture>>();
  private readonly bannerTexCache = new Map<MagicTypeId, THREE.CanvasTexture>();
  private readonly runeTexCache = new Map<string, RunePanelTextureSet>();
  private readonly chambers = new Map<number, LoadedChamber>();
  private readonly openedChestRuinIds = new Set<number>();

  private lastOriginX = 0;
  private lastOriginZ = 0;

  constructor(scene: THREE.Scene, maxAnisotropy: number) {
    this.scene = scene;
    this.maxAnisotropy = maxAnisotropy;
    this.stoneTex = createRuinStoneTextures(maxAnisotropy);
    this.darkVaultTex = createDarkVaultTexture(maxAnisotropy);
    this.glowSpriteTex = createGlowSpriteTexture();
    this.contactShadowTex = createContactShadowTexture();

    // Shared reusable masonry, rock, crystal & prop geometries
    this.wallBlockGeo = createBevelledBlockGeo(1.72, 0.88, 0.72, 0.055);
    this.pillarBlockGeo = createBevelledBlockGeo(0.96, 0.72, 0.96, 0.052);
    this.plinthGeo = createBevelledBlockGeo(1.42, 0.48, 1.42, 0.06);
    this.capGeo = createBevelledBlockGeo(1.36, 0.42, 1.36, 0.055);
    this.ribBlockGeo = createBevelledBlockGeo(0.68, 0.48, 1.24, 0.048);
    this.ceilSlabGeo = createBevelledBlockGeo(1.88, 0.30, 1.66, 0.045);

    this.rockGeoA = createAngularRockGeo(104729, 0.42);
    this.rockGeoB = createAngularRockGeo(339217, 0.38);

    this.altarStep1Geo = createBevelledBlockGeo(1.12, 0.28, 0.68, 0.04);
    this.altarStep2Geo = createBevelledBlockGeo(0.86, 0.28, 0.56, 0.036);
    this.altarCapGeo = new THREE.CylinderGeometry(1.06, 1.18, 0.26, 8);
    this.altarCapGeo.computeVertexNormals();

    this.heroCrystalGeo = createFacetedCrystalShardGeo(0.45, 2.38, 6, 0.14);
    this.subCrystalGeo = createFacetedCrystalShardGeo(0.24, 1.32, 6, 0.16);
    this.miniCrystalGeo = createFacetedCrystalShardGeo(0.14, 0.76, 5, 0.18);

    const potGeos = createAmphoraGeometries();
    this.potBodyGeo = potGeos.bodyGeo;
    this.potHandleGeo = potGeos.handleGeo;
    this.bannerGeo = createDrapedBannerGeo(1.56, 3.08);
    this.runePanelGeo = new THREE.PlaneGeometry(0.56, 2.55);

    this.contactShadowGeo = new THREE.PlaneGeometry(1, 1);
    this.contactShadowGeo.rotateX(-Math.PI / 2);

    // 5 smooth bevelled concentric stone tile rings spanning the enlarged chamber
    const ringDefs = [
      { innerR: 1.98, outerR: 4.10, count: 16, gap: 0.022 },
      { innerR: 4.18, outerR: 6.32, count: 22, gap: 0.018 },
      { innerR: 6.40, outerR: 8.58, count: 28, gap: 0.016 },
      { innerR: 8.66, outerR: 10.92, count: 34, gap: 0.014 },
      { innerR: 11.00, outerR: CHAMBER_RADIUS + 0.15, count: 40, gap: 0.012 },
    ];
    this.floorRingSpecs = ringDefs.map((rd) => {
      const arc = (Math.PI * 2) / rd.count - rd.gap;
      return {
        innerR: rd.innerR,
        outerR: rd.outerR,
        count: rd.count,
        geo: createArcTileGeo(rd.innerR, rd.outerR, arc, FLOOR_TILE_HEIGHT, 0.020, 7),
      };
    });

    // Palette-matched materials (dark navy, grey weathered stone, iron, warm oak, linen)
    this.blockStoneMat = new THREE.MeshStandardMaterial({
      color: '#b6bed2', // multiplied per-instance via setColorAt to preserve slate-grey variation
      map: this.stoneTex.map,
      bumpMap: this.stoneTex.bumpMap,
      bumpScale: 0.045,
      emissive: '#171f30',
      emissiveIntensity: 0.45,
      roughness: 0.86,
      metalness: 0.05,
    });
    this.darkMortarMat = new THREE.MeshStandardMaterial({
      color: '#141a28',
      roughness: 0.98,
      metalness: 0.02,
    });
    this.darkVaultMat = new THREE.MeshStandardMaterial({
      color: '#343c50',
      map: this.darkVaultTex,
      emissive: '#0e1422',
      emissiveIntensity: 0.48,
      roughness: 0.96,
      metalness: 0.02,
      side: THREE.DoubleSide,
    });
    this.rockStoneMat = new THREE.MeshStandardMaterial({
      color: '#a6aec2',
      map: this.stoneTex.map,
      emissive: '#151c2c',
      emissiveIntensity: 0.38,
      roughness: 0.92,
      metalness: 0.04,
      flatShading: true,
    });
    this.woodMat = new THREE.MeshStandardMaterial({
      color: '#6b4f3a',
      emissive: '#1a120c',
      emissiveIntensity: 0.30,
      roughness: 0.88,
      metalness: 0.06,
    });
    this.ironMat = new THREE.MeshStandardMaterial({
      color: '#464d5c',
      emissive: '#0c1018',
      emissiveIntensity: 0.25,
      roughness: 0.40,
      metalness: 0.72,
    });
    this.potMat = new THREE.MeshStandardMaterial({
      color: '#7e6555',
      emissive: '#1a120d',
      emissiveIntensity: 0.32,
      roughness: 0.76,
      metalness: 0.04,
    });
    this.clothMat = new THREE.MeshStandardMaterial({
      color: '#c9bfa8',
      emissive: '#262016',
      emissiveIntensity: 0.32,
      roughness: 0.96,
    });
    this.blanketMat = new THREE.MeshStandardMaterial({
      color: '#2b3248',
      emissive: '#111524',
      emissiveIntensity: 0.30,
      roughness: 0.94,
    });
    this.contactShadowMat = new THREE.MeshBasicMaterial({
      map: this.contactShadowTex,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    this.backSealMat = new THREE.MeshBasicMaterial({ color: '#101524' });
    this.lanternGlassMat = new THREE.MeshStandardMaterial({
      color: '#ffdf8c',
      emissive: '#ffbc48',
      emissiveIntensity: 2.8, // catches subtle bloom cleanly
      roughness: 0.25,
    });
  }

  private getFloorOverlay(school: MagicTypeDefinition) {
    let set = this.floorOverlayCache.get(school.id);
    if (!set) {
      set = createGlowingRuneOverlayTexture(school, this.maxAnisotropy);
      this.floorOverlayCache.set(school.id, set);
    }
    return set;
  }

  private getBannerTex(school: MagicTypeDefinition): THREE.CanvasTexture {
    let tex = this.bannerTexCache.get(school.id);
    if (!tex) {
      tex = createBannerTexture(school, this.maxAnisotropy);
      this.bannerTexCache.set(school.id, tex);
    }
    return tex;
  }

  private getRuneTex(type: MagicTypeId, variant: 0 | 1 | 2 | 3): RunePanelTextureSet {
    const key = `${type}_${variant}`;
    let set = this.runeTexCache.get(key);
    if (!set) {
      set = createPillarRuneTexture(type, variant, this.maxAnisotropy);
      this.runeTexCache.set(key, set);
    }
    return set;
  }

  public resetSeed(): void {
    this.clearAll();
    this.openedChestRuinIds.clear();
  }

  private clearAll(): void {
    for (const ch of this.chambers.values()) {
      this.scene.remove(ch.group);
      for (const g of ch.localGeos) g.dispose();
      for (const m of ch.localMats) m.dispose();
    }
    this.chambers.clear();
  }

  public unlockChamber(ruin: MagicRuinData, originX: number, originZ: number): void {
    if (this.chambers.has(ruin.id)) return;
    const ch = this.buildChamber(ruin, originX, originZ);
    this.chambers.set(ruin.id, ch);
  }

  public isChamberOpen(ruinId: number): boolean {
    return this.chambers.has(ruinId);
  }

  /** Compute safe spawn point just inside the secret room doorway facing the central crystal. */
  public getEnterSpawnPoint(ruinId: number): ChamberSpawnPoint | null {
    const ch = this.chambers.get(ruinId);
    if (!ch) return null;
    const lx = 0;
    const lz = CHAMBER_CENTER_LZ + CHAMBER_RADIUS - 2.35;
    const [dx, dz] = ruinLocalToWorldDelta(lx, lz, ch.ruin.rotationY);
    const wx = ch.ruin.x + dx;
    const wz = ch.ruin.z + dz;
    const wy = ch.ruin.platformY - CHAMBER_FLOOR_DROP;
    return { x: wx, y: wy, z: wz, yaw: ch.ruin.rotationY, ruinId };
  }

  /** Compute safe spawn point at the center of the ruin magic circle when exiting the secret room. */
  public getExitSpawnPoint(ruinId: number): ChamberSpawnPoint | null {
    const ch = this.chambers.get(ruinId);
    if (!ch) return null;
    const [dx, dz] = ruinLocalToWorldDelta(0, 1.85, ch.ruin.rotationY);
    return {
      x: ch.ruin.x + dx,
      y: ch.ruin.platformY + 0.02,
      z: ch.ruin.z + dz,
      yaw: ch.ruin.rotationY + Math.PI,
      ruinId,
    };
  }

  /** Compute the player's safe respawn point beside the bed inside an unlocked chamber. */
  public getBedSpawnPoint(ruinId: number): ChamberSpawnPoint | null {
    const ch = this.chambers.get(ruinId);
    if (!ch) return null;
    const lx = BED_LX + 1.85;
    const lz = BED_LZ + 0.55;
    const [dx, dz] = ruinLocalToWorldDelta(lx, lz, ch.ruin.rotationY);
    const wx = ch.ruin.x + dx;
    const wz = ch.ruin.z + dz;
    const wy = ch.ruin.platformY - CHAMBER_FLOOR_DROP;
    const [cdx, cdz] = ruinLocalToWorldDelta(0, CHAMBER_CENTER_LZ, ch.ruin.rotationY);
    const yaw = Math.atan2(-(ch.ruin.x + cdx - wx), -(ch.ruin.z + cdz - wz));
    return { x: wx, y: wy, z: wz, yaw, ruinId };
  }

  private addContactShadow(parent: THREE.Object3D, x: number, z: number, scaleX: number, scaleZ = scaleX, y = 0.010): void {
    const m = new THREE.Mesh(this.contactShadowGeo, this.contactShadowMat);
    m.position.set(x, y, z);
    m.scale.set(scaleX, 1, scaleZ);
    parent.add(m);
  }

  private buildAmphora(parent: THREE.Object3D, x: number, y: number, z: number, scale: number, rotY: number): void {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.rotation.y = rotY;
    g.scale.setScalar(scale);

    const body = new THREE.Mesh(this.potBodyGeo, this.potMat);
    g.add(body);

    const handleL = new THREE.Mesh(this.potHandleGeo, this.potMat);
    g.add(handleL);
    const handleR = new THREE.Mesh(this.potHandleGeo, this.potMat);
    handleR.rotation.y = Math.PI;
    g.add(handleR);

    parent.add(g);
    this.addContactShadow(parent, x, z, 0.92 * scale, 0.92 * scale, y + 0.010);
  }

  private buildChamber(ruin: MagicRuinData, originX: number, originZ: number): LoadedChamber {
    const school = MAGIC_TYPE_BY_ID[ruin.magicType];
    const rng = makeRng(ruin.id ^ 0x5c37e19b);
    const localGeos: THREE.BufferGeometry[] = [];
    const localMats: THREE.Material[] = [];

    const group = new THREE.Group();
    group.position.set(ruin.x - originX, ruin.platformY, ruin.z - originZ);
    group.rotation.y = ruin.rotationY;

    const floorY = -CHAMBER_FLOOR_DROP;
    const chamberGroup = new THREE.Group();
    chamberGroup.position.set(0, floorY, CHAMBER_CENTER_LZ);
    group.add(chamberGroup);

    const shadeColor = (baseMul: number, warmBias = 0): THREE.Color => {
      const v = baseMul;
      _tmpColor.setRGB(
        Math.min(1, v * (0.94 + warmBias * 0.06)),
        Math.min(1, v * 0.96),
        Math.min(1, v * (1.03 - warmBias * 0.04)),
      );
      return _tmpColor;
    };

    // -------------------------------------------------------------------------
    // 1. Subfloor Mortar + 4 Rings of Separate Bevelled Floor Tiles (InstancedMesh)
    //    Top surface of all tiles lies flush at y = 0.0 so props & player never float.
    // -------------------------------------------------------------------------
    const subFloorGeo = new THREE.CircleGeometry(CHAMBER_RADIUS + 0.55, 48);
    subFloorGeo.rotateX(-Math.PI / 2);
    localGeos.push(subFloorGeo);
    const subFloor = new THREE.Mesh(subFloorGeo, this.darkMortarMat);
    subFloor.position.y = -FLOOR_TILE_HEIGHT + 0.022;
    chamberGroup.add(subFloor);

    // Inner stone medallion beneath the altar steps
    const centerDiscGeo = new THREE.CylinderGeometry(2.08, 2.16, FLOOR_TILE_HEIGHT, 24);
    localGeos.push(centerDiscGeo);
    const centerDisc = new THREE.Mesh(centerDiscGeo, this.blockStoneMat);
    centerDisc.position.y = -FLOOR_TILE_HEIGHT * 0.5;
    chamberGroup.add(centerDisc);

    for (let rIdx = 0; rIdx < this.floorRingSpecs.length; rIdx++) {
      const ring = this.floorRingSpecs[rIdx];
      const mesh = new THREE.InstancedMesh(ring.geo, this.blockStoneMat, ring.count);
      const phaseOffset = (rIdx % 2) * (Math.PI / ring.count);
      for (let i = 0; i < ring.count; i++) {
        const a = (i / ring.count) * Math.PI * 2 + phaseOffset;
        _dummy.position.set(0, -FLOOR_TILE_HEIGHT + (rng() - 0.5) * 0.012, 0);
        _dummy.rotation.set(
          (rng() - 0.5) * 0.008,
          a + (rng() - 0.5) * 0.004,
          (rng() - 0.5) * 0.008,
        );
        _dummy.scale.set(1, 1 + (rng() - 0.5) * 0.08, 1);
        _dummy.updateMatrix();
        mesh.setMatrixAt(i, _dummy.matrix);
        mesh.setColorAt(i, shadeColor(0.76 + (rng() - 0.5) * 0.22, (rng() - 0.5) * 0.4));
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
      chamberGroup.add(mesh);
    }

    // Crisp transparent glowing gold/school rune circle hovering cleanly over the tiles
    const fTex = this.getFloorOverlay(school);
    const floorRuneMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: fTex.map,
      emissive: '#ffffff',
      emissiveMap: fTex.map,
      emissiveIntensity: school.emissiveIntensity * 1.15,
      transparent: true,
      depthWrite: false,
      roughness: 0.4,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    localMats.push(floorRuneMat);

    const runeCircleGeo = new THREE.CircleGeometry(CHAMBER_RADIUS * 0.65, 64);
    runeCircleGeo.rotateX(-Math.PI / 2);
    localGeos.push(runeCircleGeo);
    const floorRuneMesh = new THREE.Mesh(runeCircleGeo, floorRuneMat);
    floorRuneMesh.position.y = 0.016;
    chamberGroup.add(floorRuneMesh);

    // -------------------------------------------------------------------------
    // 2. Dark Backing Shell + Stacked Bevelled Stone Wall Blocks (InstancedMesh)
    // -------------------------------------------------------------------------
    const doorHalfAngle = Math.atan2(STAIR_HALF_WIDTH + 0.35, CHAMBER_RADIUS - 0.3);
    const shellGeo = new THREE.CylinderGeometry(
      CHAMBER_RADIUS + 0.28,
      CHAMBER_RADIUS + 0.28,
      CHAMBER_HEIGHT + 0.35,
      40,
      1,
      true,
      doorHalfAngle * 0.7,
      Math.PI * 2 - doorHalfAngle * 1.4,
    );
    localGeos.push(shellGeo);
    const shellMesh = new THREE.Mesh(shellGeo, this.darkVaultMat);
    shellMesh.position.y = CHAMBER_HEIGHT * 0.5;
    chamberGroup.add(shellMesh);

    // Collect stacked bevelled wall masonry courses (7 courses staggered for taller ceiling)
    const wallRows = 7;
    const rowH = CHAMBER_HEIGHT / wallRows;
    const wallTransforms: Array<{ mat: THREE.Matrix4; shade: number; warm: number }> = [];
    for (let r = 0; r < wallRows; r++) {
      const blocksInRow = 46;
      const stagger = (r % 2) * (Math.PI / blocksInRow);
      for (let i = 0; i < blocksInRow; i++) {
        const a = (i / blocksInRow) * Math.PI * 2 + stagger;
        // Leave +Z exit archway clear
        const normA = Math.atan2(Math.sin(a), Math.cos(a));
        if (Math.abs(normA) < doorHalfAngle + 0.025) continue;

        const rad = CHAMBER_RADIUS - 0.06 + (rng() - 0.5) * 0.14;
        const bx = Math.sin(a) * rad;
        const bz = Math.cos(a) * rad;
        const by = rowH * (r + 0.5) + (rng() - 0.5) * 0.03;

        _dummy.position.set(bx, by, bz);
        _dummy.rotation.set(
          (rng() - 0.5) * 0.035,
          a + (rng() - 0.5) * 0.06,
          (rng() - 0.5) * 0.035,
        );
        _dummy.scale.set(
          0.95 + rng() * 0.14,
          0.94 + rng() * 0.12,
          0.90 + rng() * 0.28,
        );
        _dummy.updateMatrix();
        wallTransforms.push({
          mat: _dummy.matrix.clone(),
          shade: 0.72 + rng() * 0.28 - (r === 0 ? 0.06 : 0),
          warm: (rng() - 0.5) * 0.6,
        });
      }
    }

    // -------------------------------------------------------------------------
    // 3. Stacked Bevelled Pillars + Glowing Front Runes + Archway Jambs/Lintel
    // -------------------------------------------------------------------------
    const pillarAngles = [
      Math.PI * 0.24,
      Math.PI * 0.48,
      Math.PI * 0.72,
      Math.PI * 0.94,
      -Math.PI * 0.94,
      -Math.PI * 0.72,
      -Math.PI * 0.48,
      -Math.PI * 0.24,
    ];
    const pillarR = CHAMBER_RADIUS - 0.85;
    const pillarBlocks: Array<{ mat: THREE.Matrix4; shade: number; warm: number }> = [];
    const plinthMatrices: THREE.Matrix4[] = [];
    const capMatrices: THREE.Matrix4[] = [];

    const runeMats: THREE.MeshStandardMaterial[] = [];
    const getLocalRuneMat = (variant: 0 | 1 | 2 | 3) => {
      const tex = this.getRuneTex(school.id, variant);
      const m = new THREE.MeshStandardMaterial({
        color: '#ffffff',
        map: tex.map,
        emissive: '#ffffff',
        emissiveMap: tex.emissiveMap,
        emissiveIntensity: school.emissiveIntensity * 1.48, // crisp glow + subtle bloom
        transparent: true,
        alphaTest: 0.06,
        depthWrite: false,
        roughness: 0.28,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      });
      runeMats.push(m);
      localMats.push(m);
      return m;
    };

    const shaftCourseCount = 6;
    const shaftStartY = 0.48;
    const shaftHeightTotal = CHAMBER_HEIGHT - 0.90;
    const courseH = shaftHeightTotal / shaftCourseCount;

    for (let i = 0; i < pillarAngles.length; i++) {
      const a = pillarAngles[i];
      const px = Math.sin(a) * pillarR;
      const pz = Math.cos(a) * pillarR;
      const faceYaw = Math.atan2(-px, -pz);

      // Stepped bevelled plinth
      _dummy.position.set(px, 0.24, pz);
      _dummy.rotation.set(0, faceYaw + (rng() - 0.5) * 0.04, 0);
      _dummy.scale.set(1.0 + (rng() - 0.5) * 0.06, 1, 1.0 + (rng() - 0.5) * 0.06);
      _dummy.updateMatrix();
      plinthMatrices.push(_dummy.matrix.clone());

      // 6 stacked bevelled shaft blocks with slight rotation & size variation
      for (let b = 0; b < shaftCourseCount; b++) {
        const taper = 1.02 - (b / shaftCourseCount) * 0.06;
        const jx = (rng() - 0.5) * 0.035;
        const jz = (rng() - 0.5) * 0.035;
        _dummy.position.set(px + jx, shaftStartY + courseH * (b + 0.5), pz + jz);
        _dummy.rotation.set(
          (rng() - 0.5) * 0.025,
          faceYaw + (rng() - 0.5) * 0.09,
          (rng() - 0.5) * 0.025,
        );
        _dummy.scale.set(
          taper * (0.96 + rng() * 0.10),
          (courseH / 0.72) * (0.96 + rng() * 0.06),
          taper * (0.96 + rng() * 0.10),
        );
        _dummy.updateMatrix();
        pillarBlocks.push({
          mat: _dummy.matrix.clone(),
          shade: 0.78 + rng() * 0.22 - (b === 0 ? 0.05 : 0),
          warm: (rng() - 0.5) * 0.5,
        });
      }

      // Bevelled capital slab supporting ceiling arch rib
      _dummy.position.set(px, CHAMBER_HEIGHT - 0.21, pz);
      _dummy.rotation.set(0, faceYaw + (rng() - 0.5) * 0.04, 0);
      _dummy.scale.set(1.0 + (rng() - 0.5) * 0.06, 1, 1.0 + (rng() - 0.5) * 0.06);
      _dummy.updateMatrix();
      capMatrices.push(_dummy.matrix.clone());

      // Glowing rune panel cleanly floating just in front of the stacked shaft blocks
      const rm = getLocalRuneMat((i % 4) as 0 | 1 | 2 | 3);
      const rp = new THREE.Mesh(this.runePanelGeo, rm);
      rp.position.set(
        px + Math.sin(faceYaw) * 0.59,
        2.38,
        pz + Math.cos(faceYaw) * 0.59,
      );
      rp.rotation.y = faceYaw;
      chamberGroup.add(rp);

      // Soft contact shadow grounding each pillar
      this.addContactShadow(chamberGroup, px, pz, 2.35);
    }

    // Broken rear-right pillar stump for ancient ruin storytelling
    {
      const ba = Math.PI * 0.11;
      const bx = Math.sin(ba) * (CHAMBER_RADIUS - 1.35);
      const bz = Math.cos(ba) * (CHAMBER_RADIUS - 1.35);
      const bYaw = Math.atan2(-bx, -bz);
      _dummy.position.set(bx, 0.22, bz);
      _dummy.rotation.set(0.03, bYaw + 0.12, -0.02);
      _dummy.scale.set(0.86, 0.92, 0.86);
      _dummy.updateMatrix();
      plinthMatrices.push(_dummy.matrix.clone());
      for (let b = 0; b < 3; b++) {
        _dummy.position.set(bx + (rng() - 0.5) * 0.06, 0.44 + b * 0.56 + 0.26, bz + (rng() - 0.5) * 0.06);
        _dummy.rotation.set((rng() - 0.5) * 0.12, bYaw + (rng() - 0.5) * 0.25, (rng() - 0.5) * 0.10);
        _dummy.scale.set(0.80 - b * 0.08, 0.82, 0.80 - b * 0.08);
        _dummy.updateMatrix();
        pillarBlocks.push({
          mat: _dummy.matrix.clone(),
          shade: 0.72 + rng() * 0.20,
          warm: (rng() - 0.5) * 0.5,
        });
      }
      this.addContactShadow(chamberGroup, bx, bz, 1.95);
    }

    // Stacked bevelled exit doorway jambs & lintel voussoirs (+Z archway)
    for (const side of [-1, 1] as const) {
      const jx = side * (STAIR_HALF_WIDTH + 0.54);
      const jz = CHAMBER_RADIUS - 0.34;
      for (let r = 0; r < 6; r++) {
        _dummy.position.set(jx + (rng() - 0.5) * 0.03, 0.44 + r * 0.76, jz + (rng() - 0.5) * 0.03);
        _dummy.rotation.set((rng() - 0.5) * 0.02, (rng() - 0.5) * 0.06, (rng() - 0.5) * 0.02);
        _dummy.scale.set(1.02 + rng() * 0.08, 1.04, 1.48 + rng() * 0.10);
        _dummy.updateMatrix();
        pillarBlocks.push({
          mat: _dummy.matrix.clone(),
          shade: 0.76 + rng() * 0.22,
          warm: (rng() - 0.5) * 0.5,
        });
      }
    }
    for (let k = -2; k <= 2; k++) {
      _dummy.position.set(k * 0.88, CHAMBER_HEIGHT - 0.56 - Math.abs(k) * 0.04, CHAMBER_RADIUS - 0.32);
      _dummy.rotation.set(0, (rng() - 0.5) * 0.03, -k * 0.055);
      _dummy.scale.set(0.96, 1.25 + (k === 0 ? 0.16 : 0), 1.56);
      _dummy.updateMatrix();
      pillarBlocks.push({
        mat: _dummy.matrix.clone(),
        shade: 0.80 + rng() * 0.18,
        warm: (rng() - 0.5) * 0.4,
      });
    }

    // Back seal & subtle glowing exit portal veil (+Z wall)
    const backSealGeo = new THREE.BoxGeometry(STAIR_HALF_WIDTH * 2 + 0.5, CHAMBER_HEIGHT - 0.3, 0.35);
    localGeos.push(backSealGeo);
    const backSeal = new THREE.Mesh(backSealGeo, this.backSealMat);
    backSeal.position.set(0, (CHAMBER_HEIGHT - 0.3) * 0.5, CHAMBER_RADIUS + 0.30);
    chamberGroup.add(backSeal);

    const exitVeilGeo = new THREE.PlaneGeometry(STAIR_HALF_WIDTH * 2 + 0.08, CHAMBER_HEIGHT - 1.25);
    localGeos.push(exitVeilGeo);
    const exitVeilMat = new THREE.MeshBasicMaterial({
      color: school.colorHex,
      transparent: true,
      opacity: 0.24,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    localMats.push(exitVeilMat);
    const exitVeil = new THREE.Mesh(exitVeilGeo, exitVeilMat);
    exitVeil.position.set(0, (CHAMBER_HEIGHT - 1.25) * 0.5, CHAMBER_RADIUS - 0.02);
    chamberGroup.add(exitVeil);

    // Emit wall blocks InstancedMesh
    const wallMeshInst = new THREE.InstancedMesh(this.wallBlockGeo, this.blockStoneMat, wallTransforms.length);
    for (let i = 0; i < wallTransforms.length; i++) {
      const t = wallTransforms[i];
      wallMeshInst.setMatrixAt(i, t.mat);
      wallMeshInst.setColorAt(i, shadeColor(t.shade, t.warm));
    }
    wallMeshInst.instanceMatrix.needsUpdate = true;
    if (wallMeshInst.instanceColor) wallMeshInst.instanceColor.needsUpdate = true;
    wallMeshInst.computeBoundingSphere();
    chamberGroup.add(wallMeshInst);

    // Emit pillar blocks InstancedMesh
    const pillarBlockInst = new THREE.InstancedMesh(this.pillarBlockGeo, this.blockStoneMat, pillarBlocks.length);
    for (let i = 0; i < pillarBlocks.length; i++) {
      const t = pillarBlocks[i];
      pillarBlockInst.setMatrixAt(i, t.mat);
      pillarBlockInst.setColorAt(i, shadeColor(t.shade, t.warm));
    }
    pillarBlockInst.instanceMatrix.needsUpdate = true;
    if (pillarBlockInst.instanceColor) pillarBlockInst.instanceColor.needsUpdate = true;
    pillarBlockInst.computeBoundingSphere();
    chamberGroup.add(pillarBlockInst);

    // Emit plinths & capitals InstancedMeshes
    const plinthInst = new THREE.InstancedMesh(this.plinthGeo, this.blockStoneMat, plinthMatrices.length);
    for (let i = 0; i < plinthMatrices.length; i++) {
      plinthInst.setMatrixAt(i, plinthMatrices[i]);
      plinthInst.setColorAt(i, shadeColor(0.74 + rng() * 0.16, 0));
    }
    plinthInst.instanceMatrix.needsUpdate = true;
    if (plinthInst.instanceColor) plinthInst.instanceColor.needsUpdate = true;
    plinthInst.computeBoundingSphere();
    chamberGroup.add(plinthInst);

    const capInst = new THREE.InstancedMesh(this.capGeo, this.blockStoneMat, capMatrices.length);
    for (let i = 0; i < capMatrices.length; i++) {
      capInst.setMatrixAt(i, capMatrices[i]);
      capInst.setColorAt(i, shadeColor(0.78 + rng() * 0.16, 0));
    }
    capInst.instanceMatrix.needsUpdate = true;
    if (capInst.instanceColor) capInst.instanceColor.needsUpdate = true;
    capInst.computeBoundingSphere();
    chamberGroup.add(capInst);

    // -------------------------------------------------------------------------
    // 4. Vaulted Stone Ceiling: Backing Dome + Bevelled Slabs + Radial Arch Ribs + Keystone Ring
    // -------------------------------------------------------------------------
    const domeBaseY = CHAMBER_HEIGHT - 0.65;
    const domeH = 2.65;
    const domeSampleY = (r: number) => {
      const t = Math.min(1, r / (CHAMBER_RADIUS + 0.3));
      return domeBaseY + Math.cos(t * Math.PI * 0.5) * domeH;
    };

    const ceilBackGeo = new THREE.SphereGeometry(CHAMBER_RADIUS + 0.65, 32, 10, 0, Math.PI * 2, 0, Math.PI * 0.5);
    ceilBackGeo.scale(1, domeH / (CHAMBER_RADIUS + 0.65) * 1.08, 1);
    localGeos.push(ceilBackGeo);
    const ceilBack = new THREE.Mesh(ceilBackGeo, this.darkVaultMat);
    ceilBack.position.y = domeBaseY;
    chamberGroup.add(ceilBack);

    // Curved ceiling cornice ring linking wall tops to ribs
    const corniceGeo = new THREE.TorusGeometry(CHAMBER_RADIUS - 0.18, 0.36, 8, 40);
    corniceGeo.rotateX(Math.PI / 2);
    localGeos.push(corniceGeo);
    const cornice = new THREE.Mesh(corniceGeo, this.blockStoneMat);
    cornice.position.y = CHAMBER_HEIGHT - 0.18;
    chamberGroup.add(cornice);

    // Radial stone arch ribs rising from each pillar capital up to the central keystone ring
    const ribMatrices: Array<{ mat: THREE.Matrix4; shade: number }> = [];
    const ribSegs = 7;
    const innerRingR = 1.65;
    for (let i = 0; i < pillarAngles.length; i++) {
      const a = pillarAngles[i];
      for (let s = 0; s < ribSegs; s++) {
        const t = (s + 0.5) / ribSegs;
        const r = innerRingR + (pillarR - innerRingR) * t;
        const y = domeSampleY(r) - 0.12;
        const rPrev = Math.max(0.2, r - 0.25);
        const rNext = r + 0.25;
        const slope = Math.atan2(domeSampleY(rPrev) - domeSampleY(rNext), rNext - rPrev);

        _dummy.position.set(Math.sin(a) * r, y, Math.cos(a) * r);
        _dummy.rotation.order = 'YXZ';
        _dummy.rotation.set(-slope, a, 0);
        _dummy.scale.set(
          1.0 + (rng() - 0.5) * 0.08,
          1.0 + (rng() - 0.5) * 0.08,
          (pillarR - innerRingR) / ribSegs / 1.12,
        );
        _dummy.updateMatrix();
        ribMatrices.push({ mat: _dummy.matrix.clone(), shade: 0.78 + rng() * 0.20 });
      }
    }
    const ribInst = new THREE.InstancedMesh(this.ribBlockGeo, this.blockStoneMat, ribMatrices.length);
    for (let i = 0; i < ribMatrices.length; i++) {
      ribInst.setMatrixAt(i, ribMatrices[i].mat);
      ribInst.setColorAt(i, shadeColor(ribMatrices[i].shade, 0));
    }
    ribInst.instanceMatrix.needsUpdate = true;
    if (ribInst.instanceColor) ribInst.instanceColor.needsUpdate = true;
    ribInst.computeBoundingSphere();
    chamberGroup.add(ribInst);

    // Central bevelled ceiling keystone ring
    const keystoneRingGeo = new THREE.TorusGeometry(innerRingR, 0.34, 8, 24);
    keystoneRingGeo.rotateX(Math.PI / 2);
    localGeos.push(keystoneRingGeo);
    const keystoneRing = new THREE.Mesh(keystoneRingGeo, this.blockStoneMat);
    keystoneRing.position.y = domeSampleY(innerRingR) - 0.12;
    chamberGroup.add(keystoneRing);

    // 4 concentric rings of bevelled stone ceiling slabs nestled between the arch ribs
    const ceilSlabMatrices: Array<{ mat: THREE.Matrix4; shade: number }> = [];
    const slabRings = [
      { r: CHAMBER_RADIUS * 0.84, count: 28, sx: 1.12, sz: 1.16 },
      { r: CHAMBER_RADIUS * 0.64, count: 22, sx: 1.08, sz: 1.16 },
      { r: CHAMBER_RADIUS * 0.45, count: 16, sx: 1.04, sz: 1.18 },
      { r: CHAMBER_RADIUS * 0.27, count: 10, sx: 1.0, sz: 1.2 },
    ];
    for (const sr of slabRings) {
      for (let i = 0; i < sr.count; i++) {
        const a = (i / sr.count) * Math.PI * 2 + (sr.r === 5.35 ? 0.12 : 0);
        const y = domeSampleY(sr.r) + 0.04;
        const slope = Math.atan2(domeSampleY(sr.r - 0.35) - domeSampleY(sr.r + 0.35), 0.70);
        _dummy.position.set(Math.sin(a) * sr.r, y, Math.cos(a) * sr.r);
        _dummy.rotation.order = 'YXZ';
        _dummy.rotation.set(-slope + (rng() - 0.5) * 0.03, a + (rng() - 0.5) * 0.04, (rng() - 0.5) * 0.03);
        _dummy.scale.set(
          sr.sx * (0.94 + rng() * 0.12),
          0.95 + rng() * 0.16,
          sr.sz * (0.94 + rng() * 0.12),
        );
        _dummy.updateMatrix();
        ceilSlabMatrices.push({ mat: _dummy.matrix.clone(), shade: 0.70 + rng() * 0.24 });
      }
    }
    const ceilSlabInst = new THREE.InstancedMesh(this.ceilSlabGeo, this.blockStoneMat, ceilSlabMatrices.length);
    for (let i = 0; i < ceilSlabMatrices.length; i++) {
      ceilSlabInst.setMatrixAt(i, ceilSlabMatrices[i].mat);
      ceilSlabInst.setColorAt(i, shadeColor(ceilSlabMatrices[i].shade, 0));
    }
    ceilSlabInst.instanceMatrix.needsUpdate = true;
    if (ceilSlabInst.instanceColor) ceilSlabInst.instanceColor.needsUpdate = true;
    ceilSlabInst.computeBoundingSphere();
    chamberGroup.add(ceilSlabInst);

    // -------------------------------------------------------------------------
    // 5. Draped Hanging School Banners (Wooden Crossbar, Iron Finials & Rings)
    // -------------------------------------------------------------------------
    const bannerAngles = [Math.PI * 0.36, Math.PI * 0.60, -Math.PI * 0.60, -Math.PI * 0.36];
    const rodGeo = new THREE.CylinderGeometry(0.042, 0.042, 1.92, 8);
    rodGeo.rotateZ(Math.PI / 2);
    const finialGeo = new THREE.OctahedronGeometry(0.075, 0);
    const ringGeo = new THREE.TorusGeometry(0.055, 0.015, 6, 10);
    localGeos.push(rodGeo, finialGeo, ringGeo);

    const bTex = this.getBannerTex(school);
    const bannerMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: bTex,
      emissive: school.colorHex,
      emissiveMap: bTex,
      emissiveIntensity: 0.42,
      transparent: true,
      alphaTest: 0.1,
      side: THREE.DoubleSide,
      roughness: 0.88,
    });
    localMats.push(bannerMat);

    for (const a of bannerAngles) {
      const bx = Math.sin(a) * (CHAMBER_RADIUS - 0.56);
      const bz = Math.cos(a) * (CHAMBER_RADIUS - 0.56);
      const bg = new THREE.Group();
      bg.position.set(bx, 3.05, bz);
      bg.rotation.y = Math.atan2(-bx, -bz);

      const rod = new THREE.Mesh(rodGeo, this.woodMat);
      rod.position.y = 1.60;
      bg.add(rod);

      for (const side of [-1, 1] as const) {
        const fin = new THREE.Mesh(finialGeo, this.ironMat);
        fin.position.set(side * 0.99, 1.60, 0);
        bg.add(fin);
      }
      for (const rx of [-0.55, 0, 0.55]) {
        const ring = new THREE.Mesh(ringGeo, this.ironMat);
        ring.position.set(rx, 1.56, 0.02);
        bg.add(ring);
      }

      const ban = new THREE.Mesh(this.bannerGeo, bannerMat);
      bg.add(ban);
      chamberGroup.add(bg);
    }

    // Flanking carved rune stones beside the +Z exit doorway
    const doorRuneGeo = createBevelledBlockGeo(0.76, 1.18, 0.72, 0.05);
    const doorSmallRune = new THREE.PlaneGeometry(0.42, 0.78);
    localGeos.push(doorRuneGeo, doorSmallRune);
    for (const side of [-1, 1] as const) {
      const sx = side * (STAIR_HALF_WIDTH + 0.74);
      const sz = CHAMBER_RADIUS - 1.55;
      const sg = new THREE.Group();
      sg.position.set(sx, 0.56, sz);
      sg.rotation.set(0.06, -side * 0.28 + Math.PI, side * 0.05);
      const blk = new THREE.Mesh(doorRuneGeo, this.blockStoneMat);
      sg.add(blk);
      const rp = new THREE.Mesh(doorSmallRune, getLocalRuneMat(side === -1 ? 1 : 2));
      rp.position.set(0, 0.04, 0.375);
      sg.add(rp);
      chamberGroup.add(sg);
      this.addContactShadow(chamberGroup, sx, sz, 1.35);
    }

    // Tilted fallen monolith near back-left for ancient ruin depth
    const leanGeo = createBevelledBlockGeo(0.92, 2.38, 0.78, 0.055);
    localGeos.push(leanGeo);
    const lean = new THREE.Mesh(leanGeo, this.blockStoneMat);
    lean.position.set(-2.95, 0.94, -6.55);
    lean.rotation.set(0.18, 0.42, -0.42);
    chamberGroup.add(lean);
    this.addContactShadow(chamberGroup, -2.85, -6.45, 2.5, 1.75);

    // -------------------------------------------------------------------------
    // 6. Angular Low-Poly Rocks & Wall-Hugging Rubble (2 InstancedMeshes)
    // -------------------------------------------------------------------------
    const rockTransformsA: Array<{ mat: THREE.Matrix4; shade: number }> = [];
    const rockTransformsB: Array<{ mat: THREE.Matrix4; shade: number }> = [];

    // Perimeter rubble piled cleanly along the walls (keeping doorway clear)
    for (let i = 0; i < 36; i++) {
      const a = (i / 36) * Math.PI * 2 + (rng() - 0.5) * 0.20;
      const normA = Math.atan2(Math.sin(a), Math.cos(a));
      if (Math.abs(normA) < doorHalfAngle + 0.14) continue;
      // Avoid blocking bed and chest footprints
      const dist = 6.95 + rng() * 1.45;
      const rx = Math.sin(a) * dist;
      const rz = Math.cos(a) * dist;
      if (Math.hypot(rx - BED_LX, rz - (BED_LZ - CHAMBER_CENTER_LZ)) < 2.2) continue;
      if (Math.hypot(rx - CHEST_LX, rz - (CHEST_LZ - CHAMBER_CENTER_LZ)) < 1.9) continue;

      const sc = 0.45 + rng() * 0.95;
      _dummy.position.set(rx, -0.02, rz);
      _dummy.rotation.set((rng() - 0.5) * 0.35, rng() * Math.PI * 2, (rng() - 0.5) * 0.35);
      _dummy.scale.set(sc * (0.95 + rng() * 0.55), sc * (0.55 + rng() * 0.48), sc * (0.85 + rng() * 0.45));
      _dummy.updateMatrix();
      (i % 2 === 0 ? rockTransformsA : rockTransformsB).push({
        mat: _dummy.matrix.clone(),
        shade: 0.68 + rng() * 0.26,
      });
    }

    // Tightly packed angular boulders cradling the stepped crystal altar
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + (rng() - 0.5) * 0.22;
      const rDist = 1.02 + rng() * 0.36;
      const sc = 0.62 + rng() * 0.44;
      _dummy.position.set(Math.cos(a) * rDist, 0.44 + rng() * 0.18, Math.sin(a) * rDist);
      _dummy.rotation.set((rng() - 0.5) * 0.6, rng() * Math.PI * 2, (rng() - 0.5) * 0.6);
      _dummy.scale.set(sc * 1.15, sc * 0.92, sc);
      _dummy.updateMatrix();
      (i % 2 === 0 ? rockTransformsA : rockTransformsB).push({
        mat: _dummy.matrix.clone(),
        shade: 0.72 + rng() * 0.22,
      });
    }

    for (const [geo, list] of [
      [this.rockGeoA, rockTransformsA],
      [this.rockGeoB, rockTransformsB],
    ] as const) {
      if (list.length === 0) continue;
      const inst = new THREE.InstancedMesh(geo, this.rockStoneMat, list.length);
      for (let i = 0; i < list.length; i++) {
        inst.setMatrixAt(i, list[i].mat);
        inst.setColorAt(i, shadeColor(list[i].shade, 0));
      }
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      inst.computeBoundingSphere();
      chamberGroup.add(inst);
    }

    // -------------------------------------------------------------------------
    // 7. Stepped Bevelled Stone Altar + Faceted Crystal Shard Cluster
    // -------------------------------------------------------------------------
    const step1Count = 10;
    const step1Inst = new THREE.InstancedMesh(this.altarStep1Geo, this.blockStoneMat, step1Count);
    for (let i = 0; i < step1Count; i++) {
      const a = (i / step1Count) * Math.PI * 2;
      _dummy.position.set(Math.sin(a) * 1.82, 0.14, Math.cos(a) * 1.82);
      _dummy.rotation.set(0, a + (rng() - 0.5) * 0.04, 0);
      _dummy.scale.set(1.0 + (rng() - 0.5) * 0.06, 1.0 + (rng() - 0.5) * 0.06, 1.0 + (rng() - 0.5) * 0.08);
      _dummy.updateMatrix();
      step1Inst.setMatrixAt(i, _dummy.matrix);
      step1Inst.setColorAt(i, shadeColor(0.76 + rng() * 0.18, 0));
    }
    step1Inst.instanceMatrix.needsUpdate = true;
    if (step1Inst.instanceColor) step1Inst.instanceColor.needsUpdate = true;
    step1Inst.computeBoundingSphere();
    chamberGroup.add(step1Inst);

    const step2Count = 8;
    const step2Inst = new THREE.InstancedMesh(this.altarStep2Geo, this.blockStoneMat, step2Count);
    for (let i = 0; i < step2Count; i++) {
      const a = (i / step2Count) * Math.PI * 2 + Math.PI / step2Count;
      _dummy.position.set(Math.sin(a) * 1.32, 0.42, Math.cos(a) * 1.32);
      _dummy.rotation.set(0, a + (rng() - 0.5) * 0.05, 0);
      _dummy.scale.set(1.0 + (rng() - 0.5) * 0.06, 1.0 + (rng() - 0.5) * 0.06, 1.0 + (rng() - 0.5) * 0.08);
      _dummy.updateMatrix();
      step2Inst.setMatrixAt(i, _dummy.matrix);
      step2Inst.setColorAt(i, shadeColor(0.80 + rng() * 0.18, 0));
    }
    step2Inst.instanceMatrix.needsUpdate = true;
    if (step2Inst.instanceColor) step2Inst.instanceColor.needsUpdate = true;
    step2Inst.computeBoundingSphere();
    chamberGroup.add(step2Inst);

    const altarCap = new THREE.Mesh(this.altarCapGeo, this.blockStoneMat);
    altarCap.position.y = 0.68;
    chamberGroup.add(altarCap);
    this.addContactShadow(chamberGroup, 0, 0, 5.15, 5.15, 0.011);

    const crystalMat = new THREE.MeshStandardMaterial({
      color: school.coreHex,
      emissive: school.colorHex,
      emissiveIntensity: 2.25, // drives crisp selective bloom on crystal facets
      roughness: 0.14,
      metalness: 0.18,
      flatShading: true,
      transparent: true,
      opacity: 0.94,
    });
    localMats.push(crystalMat);

    const crystalGroup = new THREE.Group();
    crystalGroup.position.set(0, 0.74, 0);
    chamberGroup.add(crystalGroup);

    const heroCrystal = new THREE.Mesh(this.heroCrystalGeo, crystalMat);
    heroCrystal.rotation.set(0.05, 0.35, -0.05);
    crystalGroup.add(heroCrystal);

    const shardSpecs = [
      { x: 0.44, z: 0.18, rx: 0.32, rz: -0.44, sc: 0.96, mini: false },
      { x: -0.40, z: 0.28, rx: 0.28, rz: 0.46, sc: 0.88, mini: false },
      { x: 0.12, z: -0.44, rx: -0.38, rz: -0.18, sc: 1.02, mini: false },
      { x: -0.28, z: -0.32, rx: -0.32, rz: 0.36, sc: 0.76, mini: false },
      { x: 0.58, z: -0.14, rx: -0.10, rz: -0.56, sc: 0.70, mini: false },
      { x: -0.62, z: -0.04, rx: 0.12, rz: 0.62, sc: 0.85, mini: true },
      { x: 0.26, z: 0.52, rx: 0.55, rz: -0.18, sc: 0.92, mini: true },
      { x: -0.12, z: 0.60, rx: 0.60, rz: 0.14, sc: 0.78, mini: true },
    ];
    for (const sp of shardSpecs) {
      const m = new THREE.Mesh(sp.mini ? this.miniCrystalGeo : this.subCrystalGeo, crystalMat);
      m.position.set(sp.x, 0.02, sp.z);
      m.rotation.set(sp.rx, rng() * Math.PI * 2, sp.rz);
      m.scale.setScalar(sp.sc);
      crystalGroup.add(m);
    }

    const crystalHaloMat = new THREE.SpriteMaterial({
      map: this.glowSpriteTex,
      color: school.colorHex,
      transparent: true,
      opacity: 0.46,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    localMats.push(crystalHaloMat);
    const haloSprite = new THREE.Sprite(crystalHaloMat);
    haloSprite.position.set(0, 1.35, 0);
    haloSprite.scale.set(4.8, 5.4, 1);
    crystalGroup.add(haloSprite);

    // Non-shadow-casting central crystal light (keeps only 1 shadow-casting light globally!)
    const crystalLight = new THREE.PointLight(school.colorHex, 4.4, 24, 1.5);
    crystalLight.position.set(0, 2.55, 0);
    chamberGroup.add(crystalLight);

    // -------------------------------------------------------------------------
    // 8. Stone-framed Bed + Warm Lantern + Detailed Amphorae (Left)
    // -------------------------------------------------------------------------
    const bedGroup = new THREE.Group();
    bedGroup.position.set(BED_LX, 0, BED_LZ - CHAMBER_CENTER_LZ);
    bedGroup.rotation.y = BED_ROT_Y;
    chamberGroup.add(bedGroup);

    const bedSlabGeo = createBevelledBlockGeo(2.68, 0.36, 1.56, 0.04);
    const padGeo = createBevelledBlockGeo(2.28, 0.22, 1.18, 0.05);
    const blanketGeo = createBevelledBlockGeo(1.42, 0.25, 1.24, 0.05);
    const pillowGeo = new THREE.CylinderGeometry(0.18, 0.18, 0.96, 12);
    pillowGeo.rotateX(Math.PI / 2);
    const postGeo = createBevelledBlockGeo(0.14, 1.78, 0.14, 0.02);
    const beamGeo = createBevelledBlockGeo(2.12, 0.12, 0.12, 0.02);
    localGeos.push(bedSlabGeo, padGeo, blanketGeo, pillowGeo, postGeo, beamGeo);

    const bedSlab = new THREE.Mesh(bedSlabGeo, this.blockStoneMat);
    bedSlab.position.y = 0.18;
    bedGroup.add(bedSlab);

    const pad = new THREE.Mesh(padGeo, this.clothMat);
    pad.position.set(0, 0.46, 0.02);
    bedGroup.add(pad);

    const throwBlanket = new THREE.Mesh(blanketGeo, this.blanketMat);
    throwBlanket.position.set(-0.46, 0.48, 0.02);
    bedGroup.add(throwBlanket);

    const pillow = new THREE.Mesh(pillowGeo, this.clothMat);
    pillow.position.set(0.84, 0.62, 0.02);
    bedGroup.add(pillow);

    this.addContactShadow(bedGroup, 0, 0, 3.35, 2.25, 0.012);

    // Rustic wooden frame behind bed
    for (const px of [-0.95, 0.42]) {
      const p = new THREE.Mesh(postGeo, this.woodMat);
      p.position.set(px, 0.95, -0.78);
      bedGroup.add(p);
    }
    const beamTop = new THREE.Mesh(beamGeo, this.woodMat);
    beamTop.position.set(-0.26, 1.68, -0.78);
    bedGroup.add(beamTop);
    const beamMid = new THREE.Mesh(beamGeo, this.woodMat);
    beamMid.position.set(-0.26, 1.25, -0.78);
    bedGroup.add(beamMid);

    // Warm glowing lantern resting beside bed
    const lanternBaseGeo = new THREE.CylinderGeometry(0.12, 0.15, 0.12, 8);
    const lanternGlassGeo = new THREE.CylinderGeometry(0.095, 0.095, 0.24, 8);
    const lanternCapGeo = new THREE.ConeGeometry(0.16, 0.14, 8);
    localGeos.push(lanternBaseGeo, lanternGlassGeo, lanternCapGeo);

    const lanternGrp = new THREE.Group();
    lanternGrp.position.set(-1.02, 0.36, 0.48);
    const lBase = new THREE.Mesh(lanternBaseGeo, this.ironMat);
    lBase.position.y = 0.06;
    const lGlass = new THREE.Mesh(lanternGlassGeo, this.lanternGlassMat);
    lGlass.position.y = 0.24;
    const lCap = new THREE.Mesh(lanternCapGeo, this.ironMat);
    lCap.position.y = 0.42;
    lanternGrp.add(lBase, lGlass, lCap);
    bedGroup.add(lanternGrp);

    const lanternHaloMat = new THREE.SpriteMaterial({
      map: this.glowSpriteTex,
      color: '#ffba52',
      transparent: true,
      opacity: 0.46,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    localMats.push(lanternHaloMat);
    const lHalo = new THREE.Sprite(lanternHaloMat);
    lHalo.position.set(0, 0.26, 0);
    lHalo.scale.set(1.55, 1.55, 1);
    lanternGrp.add(lHalo);

    const lanternLight = new THREE.PointLight('#ffb84d', 2.45, 11, 1.7);
    lanternLight.position.set(-1.02, 1.05, 0.65);
    bedGroup.add(lanternLight);

    // Detailed amphora pots near bed
    this.buildAmphora(bedGroup, -1.62, 0, 0.42, 1.15, 0.45);
    this.buildAmphora(bedGroup, -1.96, 0, -0.18, 0.78, 1.82);

    // -------------------------------------------------------------------------
    // 9. Ornate Treasure Chest Matching Ruin Color (Right)
    // -------------------------------------------------------------------------
    const chestOpened = this.openedChestRuinIds.has(ruin.id);
    const chestGroup = new THREE.Group();
    chestGroup.position.set(CHEST_LX, 0, CHEST_LZ - CHAMBER_CENTER_LZ);
    chestGroup.rotation.y = CHEST_ROT_Y;
    chamberGroup.add(chestGroup);

    const daisGeo = createBevelledBlockGeo(1.96, 0.30, 1.42, 0.045);
    const boxBodyGeo = createBevelledBlockGeo(1.36, 0.62, 0.88, 0.025);
    const bandGeo = new THREE.BoxGeometry(0.14, 0.66, 0.92);
    const lidGeo = new THREE.CylinderGeometry(0.44, 0.44, 1.38, 10, 1, false, 0, Math.PI);
    lidGeo.rotateZ(Math.PI / 2);
    lidGeo.translate(0, 0, 0.44);
    const claspGeo = new THREE.OctahedronGeometry(0.125, 0);
    localGeos.push(daisGeo, boxBodyGeo, bandGeo, lidGeo, claspGeo);

    const chestDais = new THREE.Mesh(daisGeo, this.blockStoneMat);
    chestDais.position.y = 0.15;
    chestGroup.add(chestDais);
    this.addContactShadow(chestGroup, 0, 0, 2.55, 1.98, 0.012);

    const chestBody = new THREE.Mesh(boxBodyGeo, this.woodMat);
    chestBody.position.y = 0.61;
    chestGroup.add(chestBody);

    for (const bx of [-0.48, 0.48]) {
      const band = new THREE.Mesh(bandGeo, this.ironMat);
      band.position.set(bx, 0.61, 0);
      chestGroup.add(band);
    }

    const chestGlowMat = new THREE.MeshBasicMaterial({
      color: school.coreHex,
      transparent: true,
      opacity: chestOpened ? 0.62 : 0.0,
    });
    localMats.push(chestGlowMat);
    const insideGlowGeo = new THREE.PlaneGeometry(1.16, 0.68);
    insideGlowGeo.rotateX(-Math.PI / 2);
    localGeos.push(insideGlowGeo);
    const insideGlow = new THREE.Mesh(insideGlowGeo, chestGlowMat);
    insideGlow.position.set(0, 0.93, 0);
    chestGroup.add(insideGlow);

    const claspMat = new THREE.MeshStandardMaterial({
      color: school.coreHex,
      emissive: school.colorHex,
      emissiveIntensity: 2.0,
      roughness: 0.25,
    });
    localMats.push(claspMat);
    const clasp = new THREE.Mesh(claspGeo, claspMat);
    clasp.scale.set(0.85, 1.25, 0.45);
    clasp.position.set(0, 0.78, 0.47);
    chestGroup.add(clasp);

    // Hinged lid pivoting from the rear upper lip (-Z side)
    const chestLidPivot = new THREE.Group();
    chestLidPivot.position.set(0, 0.92, -0.44);
    chestLidPivot.rotation.x = chestOpened ? -1.85 : 0;
    const lidMesh = new THREE.Mesh(lidGeo, this.woodMat);
    chestLidPivot.add(lidMesh);
    chestGroup.add(chestLidPivot);

    // Detailed amphora next to chest + companion pot near back wall
    this.buildAmphora(chestGroup, 1.42, 0, 0.48, 1.05, -0.65);
    this.buildAmphora(chamberGroup, 1.85, 0, -6.95, 0.92, 0.92);

    // -------------------------------------------------------------------------
    // 10. Crafting Station (Right beside the Chest)
    // -------------------------------------------------------------------------
    const craftGroup = new THREE.Group();
    craftGroup.position.set(CRAFT_LX, 0, CRAFT_LZ - CHAMBER_CENTER_LZ);
    craftGroup.rotation.y = CRAFT_ROT_Y;
    chamberGroup.add(craftGroup);

    const benchPlinthGeo = createBevelledBlockGeo(1.98, 0.16, 1.18, 0.035);
    const benchTopGeo = createBevelledBlockGeo(1.74, 0.14, 0.96, 0.025);
    const benchLegGeo = new THREE.BoxGeometry(0.14, 0.80, 0.14);
    const benchRailXGeo = new THREE.BoxGeometry(1.44, 0.09, 0.09);
    const benchRailZGeo = new THREE.BoxGeometry(0.09, 0.09, 0.68);
    const benchIronGeo = new THREE.BoxGeometry(0.12, 0.16, 0.12);
    const anvilBaseGeo = createBevelledBlockGeo(0.46, 0.16, 0.32, 0.02);
    const stickPropGeo = new THREE.CylinderGeometry(0.022, 0.026, 0.56, 6);
    const flintPropGeo = new THREE.OctahedronGeometry(0.11, 0);
    const runeOrbGeo = new THREE.OctahedronGeometry(0.08, 0);
    localGeos.push(
      benchPlinthGeo,
      benchTopGeo,
      benchLegGeo,
      benchRailXGeo,
      benchRailZGeo,
      benchIronGeo,
      anvilBaseGeo,
      stickPropGeo,
      flintPropGeo,
      runeOrbGeo,
    );

    const benchPlinth = new THREE.Mesh(benchPlinthGeo, this.blockStoneMat);
    benchPlinth.position.y = 0.08;
    craftGroup.add(benchPlinth);
    this.addContactShadow(craftGroup, 0, 0, 2.55, 1.75, 0.012);

    const legCoords: Array<[number, number]> = [
      [-0.70, -0.34],
      [0.70, -0.34],
      [-0.70, 0.34],
      [0.70, 0.34],
    ];
    for (const [lx, lz] of legCoords) {
      const leg = new THREE.Mesh(benchLegGeo, this.woodMat);
      leg.position.set(lx, 0.56, lz);
      craftGroup.add(leg);
      const brace = new THREE.Mesh(benchIronGeo, this.ironMat);
      brace.position.set(lx, 0.94, lz);
      craftGroup.add(brace);
    }
    for (const rz of [-0.34, 0.34]) {
      const railX = new THREE.Mesh(benchRailXGeo, this.woodMat);
      railX.position.set(0, 0.34, rz);
      craftGroup.add(railX);
    }
    for (const rx of [-0.70, 0.70]) {
      const railZ = new THREE.Mesh(benchRailZGeo, this.woodMat);
      railZ.position.set(rx, 0.34, 0);
      craftGroup.add(railZ);
    }

    const benchTop = new THREE.Mesh(benchTopGeo, this.woodMat);
    benchTop.position.y = 1.00;
    craftGroup.add(benchTop);

    // Workbench crafting props: small stone anvil slab, crossed sticks, flint shard, glowing rune badge
    const anvil = new THREE.Mesh(anvilBaseGeo, this.rockStoneMat);
    anvil.position.set(-0.42, 1.15, -0.04);
    craftGroup.add(anvil);

    const stickA = new THREE.Mesh(stickPropGeo, this.woodMat);
    stickA.rotation.set(Math.PI / 2, 0.35, 0);
    stickA.position.set(0.28, 1.095, 0.12);
    craftGroup.add(stickA);

    const stickB = new THREE.Mesh(stickPropGeo, this.woodMat);
    stickB.rotation.set(Math.PI / 2, -0.45, 0);
    stickB.position.set(0.32, 1.105, -0.06);
    craftGroup.add(stickB);

    const flintProp = new THREE.Mesh(flintPropGeo, this.ironMat);
    flintProp.scale.set(0.8, 0.5, 1.2);
    flintProp.position.set(-0.40, 1.27, -0.02);
    flintProp.rotation.set(0.2, 0.7, 0.15);
    craftGroup.add(flintProp);

    const craftOrb = new THREE.Mesh(runeOrbGeo, claspMat);
    craftOrb.position.set(0.68, 1.16, 0.32);
    craftGroup.add(craftOrb);

    // -------------------------------------------------------------------------
    // 11. Arcane Spell Crafting Station (Opposite the Workbench)
    // -------------------------------------------------------------------------
    const spellGroup = new THREE.Group();
    spellGroup.position.set(SPELL_CRAFT_LX, 0, SPELL_CRAFT_LZ - CHAMBER_CENTER_LZ);
    spellGroup.rotation.y = SPELL_CRAFT_ROT_Y;
    chamberGroup.add(spellGroup);

    const spellPlinthGeo = new THREE.CylinderGeometry(1.08, 1.24, 0.22, 8);
    const spellPedestalGeo = new THREE.CylinderGeometry(0.42, 0.62, 0.88, 8);
    const spellTopGeo = createBevelledBlockGeo(1.42, 0.14, 0.96, 0.03);
    const spellBookGeo = new THREE.BoxGeometry(0.56, 0.09, 0.42);
    const spellRingGeo = new THREE.TorusGeometry(0.46, 0.028, 8, 28);
    const spellCrystalGeo = new THREE.OctahedronGeometry(0.22, 0);
    localGeos.push(
      spellPlinthGeo,
      spellPedestalGeo,
      spellTopGeo,
      spellBookGeo,
      spellRingGeo,
      spellCrystalGeo,
    );

    const spellCrystalMat = new THREE.MeshStandardMaterial({
      color: '#a99cff',
      emissive: '#7a63ff',
      emissiveIntensity: 2.1,
      roughness: 0.18,
      metalness: 0.15,
    });
    const spellRingMat = new THREE.MeshStandardMaterial({
      color: '#f2ca74',
      emissive: '#b58cff',
      emissiveIntensity: 0.65,
      roughness: 0.25,
      metalness: 0.82,
    });
    const spellTomeMat = new THREE.MeshStandardMaterial({
      color: '#342654',
      emissive: '#1e1538',
      emissiveIntensity: 0.45,
      roughness: 0.72,
    });
    localMats.push(spellCrystalMat, spellRingMat, spellTomeMat);

    const spellPlinth = new THREE.Mesh(spellPlinthGeo, this.blockStoneMat);
    spellPlinth.position.y = 0.11;
    spellGroup.add(spellPlinth);
    this.addContactShadow(spellGroup, 0, 0, 2.55, 2.55, 0.012);

    const spellPedestal = new THREE.Mesh(spellPedestalGeo, this.blockStoneMat);
    spellPedestal.position.y = 0.62;
    spellGroup.add(spellPedestal);

    const spellTop = new THREE.Mesh(spellTopGeo, this.rockStoneMat);
    spellTop.position.set(0, 1.08, 0);
    spellTop.rotation.x = 0.12;
    spellGroup.add(spellTop);

    const spellTome = new THREE.Mesh(spellBookGeo, spellTomeMat);
    spellTome.position.set(0, 1.19, 0.05);
    spellTome.rotation.x = 0.12;
    spellGroup.add(spellTome);

    const spellRing = new THREE.Mesh(spellRingGeo, spellRingMat);
    spellRing.position.set(0, 1.56, -0.04);
    spellRing.rotation.x = Math.PI * 0.18;
    spellGroup.add(spellRing);

    const spellCrystal = new THREE.Mesh(spellCrystalGeo, spellCrystalMat);
    spellCrystal.scale.set(0.75, 1.35, 0.75);
    spellCrystal.position.set(0, 1.62, -0.04);
    spellGroup.add(spellCrystal);

    // 4 floating rune shards orbiting the lectern rim
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
      const orb = new THREE.Mesh(runeOrbGeo, spellCrystalMat);
      orb.position.set(Math.cos(a) * 0.66, 1.24, Math.sin(a) * 0.44);
      orb.scale.setScalar(0.72);
      spellGroup.add(orb);
    }

    const spellLight = new THREE.PointLight('#8d7dff', 2.4, 9.5, 1.8);
    spellLight.position.set(0, 1.85, 0.2);
    spellGroup.add(spellLight);

    this.scene.add(group);
    return {
      ruin,
      school,
      group,
      localGeos,
      localMats,
      crystalLight,
      lanternLight,
      crystalHaloMat,
      crystalMat,
      floorRuneMat,
      runeMats,
      exitVeilMat,
      chestLidPivot,
      chestGlowMat,
      chestOpenProgress: chestOpened ? 1 : 0,
      chestOpened,
      phase: (ruin.id % 628) * 0.01,
    };
  }

  /**
   * Append solid cylinder colliders for central crystal cairn, bed, and chest when player is inside a chamber.
   */
  public appendColliders(
    gx: number,
    gz: number,
    feetY: number,
    out: SolidCollider[],
    offset: number,
  ): number {
    let count = offset;
    for (const ch of this.chambers.values()) {
      const floorY = ch.ruin.platformY - CHAMBER_FLOOR_DROP;
      if (feetY > floorY + CHAMBER_HEIGHT) continue;
      const dxR = gx - ch.ruin.x;
      const dzR = gz - ch.ruin.z;
      if (dxR * dxR + dzR * dzR > 42 * 42) continue;

      const items: Array<[number, number, number]> = [
        [0, CHAMBER_CENTER_LZ, CRYSTAL_CAIRN_RADIUS],
        [BED_LX, BED_LZ, 1.38],
        [CHEST_LX, CHEST_LZ, 1.05],
        [CRAFT_LX, CRAFT_LZ, 0.98],
        [SPELL_CRAFT_LX, SPELL_CRAFT_LZ, 1.12],
      ];
      for (const [lx, lz, rad] of items) {
        const [wdx, wdz] = ruinLocalToWorldDelta(lx, lz, ch.ruin.rotationY);
        const wx = ch.ruin.x + wdx;
        const wz = ch.ruin.z + wdz;
        if (count < out.length) {
          const slot = out[count];
          slot.x = wx;
          slot.z = wz;
          slot.baseY = floorY - 0.5;
          slot.height = 4.0;
          slot.radius = rad;
          slot.kind = 'rock';
        } else {
          out.push({ x: wx, z: wz, baseY: floorY - 0.5, height: 4.0, radius: rad, kind: 'rock' });
        }
        count++;
      }
    }
    return count;
  }

  /**
   * Exact floor elevation & circular wall containment inside any unlocked underground secret room.
   * Returns null when the player is in the open world above.
   */
  public queryFloorAndContainment(
    gx: number,
    gz: number,
    feetY: number,
    playerRadius: number,
  ): ChamberFloorResult | null {
    for (const ch of this.chambers.values()) {
      const r = ch.ruin;
      const dx = gx - r.x;
      const dz = gz - r.z;
      if (dx * dx + dz * dz > 42 * 42) continue;

      const floorY = r.platformY - CHAMBER_FLOOR_DROP;
      if (feetY > floorY + 3.8 || feetY < floorY - 2.0) continue;

      const [lx, lz] = worldDeltaToRuinLocal(dx, dz, r.rotationY);
      const cdx = lx;
      const cdz = lz - CHAMBER_CENTER_LZ;
      const cDist = Math.hypot(cdx, cdz);
      if (cDist > CHAMBER_RADIUS + 0.6) continue;

      let clx = lx;
      let clz = lz;
      let didClamp = false;
      const maxR = CHAMBER_WALK_RADIUS - playerRadius;
      if (cDist > maxR) {
        const k = maxR / cDist;
        clx = cdx * k;
        clz = CHAMBER_CENTER_LZ + cdz * k;
        didClamp = true;
      }
      const [wdx, wdz] = ruinLocalToWorldDelta(clx, clz, r.rotationY);
      return {
        floorY,
        forceFloor: true,
        inChamber: true,
        undergroundFactor: 1.0,
        clampedX: r.x + wdx,
        clampedZ: r.z + wdz,
        didClamp,
      };
    }
    return null;
  }

  /** Detect nearest interactable prompt (Enter at ruin center, Exit/Sleep/Skills/Open Chest inside chamber). */
  public findNearestInteractable(
    gx: number,
    gz: number,
    feetY: number,
  ): ChamberInteractTarget | null {
    let best: ChamberInteractTarget | null = null;
    let bestDist = Infinity;

    for (const ch of this.chambers.values()) {
      const r = ch.ruin;
      const floorY = r.platformY - CHAMBER_FLOOR_DROP;

      // Outside on the sunlit magic circle -> show "Enter" button at center
      if (Math.abs(feetY - r.platformY) <= 2.2) {
        const dCenter = Math.hypot(gx - r.x, gz - r.z);
        if (dCenter <= 2.85 && dCenter < bestDist) {
          bestDist = dCenter;
          best = {
            ruinId: r.id,
            kind: 'enter',
            label: 'Enter',
            key: 'E',
            worldX: r.x,
            worldY: r.platformY + 1.0,
            worldZ: r.z,
          };
        }
        continue;
      }

      if (Math.abs(feetY - floorY) > 2.4) continue;

      const exitLZ = CHAMBER_CENTER_LZ + CHAMBER_RADIUS - 1.55;
      const candidates: Array<{ kind: ChamberInteractKind; lx: number; lz: number; label: string; reach: number }> = [
        { kind: 'bed', lx: BED_LX, lz: BED_LZ, label: 'Sleep', reach: 3.15 },
        { kind: 'crystal', lx: 0, lz: CHAMBER_CENTER_LZ, label: 'Skills', reach: 3.55 },
        { kind: 'crafting', lx: CRAFT_LX, lz: CRAFT_LZ, label: 'Craft', reach: 3.05 },
        { kind: 'spellcraft', lx: SPELL_CRAFT_LX, lz: SPELL_CRAFT_LZ, label: 'Spell Craft', reach: 3.15 },
        { kind: 'exit', lx: 0, lz: exitLZ, label: 'Exit', reach: 3.0 },
      ];
      if (!ch.chestOpened) {
        candidates.push({ kind: 'chest', lx: CHEST_LX, lz: CHEST_LZ, label: 'Open Chest', reach: 2.95 });
      }

      for (const c of candidates) {
        const [wdx, wdz] = ruinLocalToWorldDelta(c.lx, c.lz, r.rotationY);
        const wx = r.x + wdx;
        const wz = r.z + wdz;
        const d = Math.hypot(gx - wx, gz - wz);
        if (d <= c.reach && d < bestDist) {
          bestDist = d;
          best = {
            ruinId: r.id,
            kind: c.kind,
            label: c.label,
            key: 'E',
            worldX: wx,
            worldY: floorY + 1.2,
            worldZ: wz,
          };
        }
      }
    }
    return best;
  }

  /** Mark chest opened & animate its hinged lid. Returns true if chest newly opened. */
  public openChest(ruinId: number): boolean {
    const ch = this.chambers.get(ruinId);
    if (!ch || ch.chestOpened) return false;
    ch.chestOpened = true;
    this.openedChestRuinIds.add(ruinId);
    return true;
  }

  public update(elapsed: number, dt: number, originX: number, originZ: number): void {
    const originChanged = originX !== this.lastOriginX || originZ !== this.lastOriginZ;
    if (originChanged) {
      this.lastOriginX = originX;
      this.lastOriginZ = originZ;
    }

    for (const ch of this.chambers.values()) {
      if (originChanged) {
        ch.group.position.set(ch.ruin.x - originX, ch.ruin.platformY, ch.ruin.z - originZ);
      }

      // Gentle ambient crystal, exit portal & rune pulse
      const pulse = 0.90 + Math.sin(elapsed * 2.1 + ch.phase) * 0.12;
      ch.crystalMat.emissiveIntensity = 2.18 * pulse;
      ch.crystalHaloMat.opacity = 0.40 + 0.08 * pulse;
      ch.crystalLight.intensity = 4.25 * pulse;
      ch.exitVeilMat.opacity = 0.18 + 0.08 * pulse;
      ch.floorRuneMat.emissiveIntensity = ch.school.emissiveIntensity * 1.12 * pulse;
      for (let i = 0; i < ch.runeMats.length; i++) {
        ch.runeMats[i].emissiveIntensity = ch.school.emissiveIntensity * 1.44 * pulse;
      }

      // Subtle warm lantern flicker by the bed
      const flick = 0.92 + Math.sin(elapsed * 11.3 + ch.phase) * 0.05 + Math.cos(elapsed * 17.7) * 0.03;
      ch.lanternLight.intensity = 2.40 * flick;

      // Smoothly animate chest lid swinging open
      if (ch.chestOpened && ch.chestOpenProgress < 1) {
        ch.chestOpenProgress = Math.min(1, ch.chestOpenProgress + dt * 2.4);
        const e = ch.chestOpenProgress * ch.chestOpenProgress * (3 - 2 * ch.chestOpenProgress);
        ch.chestLidPivot.rotation.x = -1.85 * e;
        ch.chestGlowMat.opacity = 0.62 * e;
      }
    }
  }

  public dispose(): void {
    this.clearAll();
    this.wallBlockGeo.dispose();
    this.pillarBlockGeo.dispose();
    this.plinthGeo.dispose();
    this.capGeo.dispose();
    this.ribBlockGeo.dispose();
    this.ceilSlabGeo.dispose();
    this.rockGeoA.dispose();
    this.rockGeoB.dispose();
    this.altarStep1Geo.dispose();
    this.altarStep2Geo.dispose();
    this.altarCapGeo.dispose();
    this.heroCrystalGeo.dispose();
    this.subCrystalGeo.dispose();
    this.miniCrystalGeo.dispose();
    this.potBodyGeo.dispose();
    this.potHandleGeo.dispose();
    this.bannerGeo.dispose();
    this.runePanelGeo.dispose();
    this.contactShadowGeo.dispose();
    for (const r of this.floorRingSpecs) r.geo.dispose();

    this.blockStoneMat.dispose();
    this.darkMortarMat.dispose();
    this.darkVaultMat.dispose();
    this.rockStoneMat.dispose();
    this.woodMat.dispose();
    this.ironMat.dispose();
    this.potMat.dispose();
    this.clothMat.dispose();
    this.blanketMat.dispose();
    this.contactShadowMat.dispose();
    this.backSealMat.dispose();
    this.lanternGlassMat.dispose();

    this.contactShadowTex.dispose();
    this.glowSpriteTex.dispose();
    this.darkVaultTex.dispose();
    this.stoneTex.dispose();
    for (const ft of this.floorOverlayCache.values()) ft.dispose();
    this.floorOverlayCache.clear();
    for (const bt of this.bannerTexCache.values()) bt.dispose();
    this.bannerTexCache.clear();
    for (const rt of this.runeTexCache.values()) rt.dispose();
    this.runeTexCache.clear();
  }
}
