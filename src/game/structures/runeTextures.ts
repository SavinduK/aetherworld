import * as THREE from 'three';
import { MAGIC_TYPE_BY_ID, MagicTypeId } from './magicTypes';

export interface StoneTextureSet {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  dispose: () => void;
}

export interface CircleTextureSet {
  map: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
  dispose: () => void;
}

export interface RunePanelTextureSet {
  map: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
  dispose: () => void;
}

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
 * Clean painterly weathered limestone albedo + subtle carved bump texture (no noisy pixel grain).
 */
export function createRuinStoneTextures(maxAnisotropy: number): StoneTextureSet {
  const s = 512;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;

  const bc = document.createElement('canvas');
  bc.width = s;
  bc.height = s;
  const bctx = bc.getContext('2d')!;

  ctx.fillStyle = '#cfcbc2';
  ctx.fillRect(0, 0, s, s);
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, s, s);

  const rng = makeRng(2938471);

  // Soft cloudy weathering & mineral variation
  for (let i = 0; i < 160; i++) {
    const x = rng() * s;
    const y = rng() * s;
    const r = 24 + rng() * 68;
    const v = 186 + Math.floor((rng() - 0.5) * 44);
    const warm = Math.floor((rng() - 0.5) * 14);
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(${v + warm},${v},${v - warm},0.16)`);
    g.addColorStop(1, `rgba(${v},${v},${v},0)`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();

    const bv = 128 + Math.floor((rng() - 0.5) * 34);
    const bg = bctx.createRadialGradient(x, y, 0, x, y, r);
    bg.addColorStop(0, `rgba(${bv},${bv},${bv},0.14)`);
    bg.addColorStop(1, `rgba(${bv},${bv},${bv},0)`);
    bctx.fillStyle = bg;
    bctx.beginPath();
    bctx.arc(x, y, r, 0, Math.PI * 2);
    bctx.fill();
  }

  // Subtle horizontal sedimentary chiseling streaks
  for (let i = 0; i < 36; i++) {
    const y = rng() * s;
    const h = 2 + rng() * 8;
    const a = 0.04 + rng() * 0.06;
    const dark = rng() > 0.45;
    ctx.fillStyle = dark ? `rgba(110,106,98,${a})` : `rgba(240,236,226,${a})`;
    ctx.fillRect(0, y, s, h);
    bctx.fillStyle = dark ? `rgba(92,92,92,${a * 1.4})` : `rgba(166,166,166,${a * 1.2})`;
    bctx.fillRect(0, y, s, h);
  }

  // Fine subtle weathered cracks
  ctx.lineCap = 'round';
  bctx.lineCap = 'round';
  for (let i = 0; i < 14; i++) {
    let x = rng() * s;
    let y = rng() * s;
    const segs = 4 + Math.floor(rng() * 5);
    const angBase = rng() * Math.PI * 2;
    ctx.strokeStyle = `rgba(96,92,84,${0.18 + rng() * 0.16})`;
    ctx.lineWidth = 1.0 + rng() * 1.3;
    bctx.strokeStyle = 'rgba(42,42,42,0.45)';
    bctx.lineWidth = ctx.lineWidth + 0.6;
    ctx.beginPath();
    bctx.beginPath();
    ctx.moveTo(x, y);
    bctx.moveTo(x, y);
    for (let k = 0; k < segs; k++) {
      const a = angBase + (rng() - 0.5) * 0.9;
      const len = 10 + rng() * 22;
      x += Math.cos(a) * len;
      y += Math.sin(a) * len;
      ctx.lineTo(x, y);
      bctx.lineTo(x, y);
    }
    ctx.stroke();
    bctx.stroke();
  }

  // Subtle dusty pale speckles
  for (let i = 0; i < 800; i++) {
    const x = rng() * s;
    const y = rng() * s;
    const r = 0.8 + rng() * 2.0;
    const lum = rng() > 0.5 ? 236 : 148;
    ctx.fillStyle = `rgba(${lum},${lum - 2},${lum - 6},${0.06 + rng() * 0.08})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = Math.min(8, maxAnisotropy);
  map.needsUpdate = true;

  const bumpMap = new THREE.CanvasTexture(bc);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.anisotropy = Math.min(8, maxAnisotropy);
  bumpMap.needsUpdate = true;

  return {
    map,
    bumpMap,
    dispose: () => {
      map.dispose();
      bumpMap.dispose();
    },
  };
}

/**
 * Draw a crisp stylized ancient rune glyph centered at `(0, 0)` with half-height `r`.
 */
function drawArcaneGlyph(
  ctx: CanvasRenderingContext2D,
  glyphIndex: number,
  r: number,
): void {
  ctx.beginPath();
  switch (glyphIndex % 12) {
    case 0:
      ctx.moveTo(0, -r);
      ctx.lineTo(0, r);
      ctx.moveTo(-r * 0.55, -r * 0.35);
      ctx.lineTo(r * 0.55, -r * 0.72);
      ctx.moveTo(-r * 0.45, r * 0.25);
      ctx.lineTo(r * 0.48, -r * 0.05);
      break;
    case 1:
      ctx.moveTo(-r * 0.5, r);
      ctx.lineTo(0, -r);
      ctx.lineTo(r * 0.5, r);
      ctx.moveTo(-r * 0.35, r * 0.25);
      ctx.lineTo(r * 0.35, r * 0.25);
      break;
    case 2:
      ctx.moveTo(-r * 0.4, -r);
      ctx.lineTo(-r * 0.4, r);
      ctx.moveTo(r * 0.4, -r);
      ctx.lineTo(r * 0.4, r);
      ctx.moveTo(-r * 0.4, -r * 0.1);
      ctx.lineTo(r * 0.4, r * 0.4);
      break;
    case 3:
      ctx.moveTo(0, -r);
      ctx.lineTo(r * 0.55, -r * 0.2);
      ctx.lineTo(0, r * 0.5);
      ctx.lineTo(-r * 0.55, -r * 0.2);
      ctx.closePath();
      ctx.moveTo(0, r * 0.5);
      ctx.lineTo(0, r);
      break;
    case 4:
      ctx.moveTo(-r * 0.45, -r);
      ctx.lineTo(r * 0.45, -r);
      ctx.moveTo(0, -r);
      ctx.lineTo(0, r);
      ctx.moveTo(-r * 0.4, r);
      ctx.lineTo(r * 0.4, r * 0.55);
      break;
    case 5:
      ctx.moveTo(-r * 0.5, -r);
      ctx.lineTo(r * 0.45, -r * 0.25);
      ctx.lineTo(-r * 0.45, r * 0.35);
      ctx.lineTo(r * 0.5, r);
      break;
    case 6:
      ctx.moveTo(0, -r);
      ctx.lineTo(0, r);
      ctx.moveTo(-r * 0.5, -r * 0.25);
      ctx.lineTo(0, -r * 0.85);
      ctx.lineTo(r * 0.5, -r * 0.25);
      ctx.moveTo(-r * 0.4, r * 0.5);
      ctx.lineTo(r * 0.4, r * 0.5);
      break;
    case 7:
      ctx.moveTo(-r * 0.45, -r);
      ctx.lineTo(-r * 0.45, r);
      ctx.lineTo(r * 0.45, 0);
      ctx.lineTo(-r * 0.45, -r * 0.65);
      break;
    case 8:
      ctx.moveTo(-r * 0.5, -r * 0.7);
      ctx.lineTo(r * 0.5, -r * 0.7);
      ctx.moveTo(-r * 0.2, -r * 0.7);
      ctx.lineTo(r * 0.35, r * 0.9);
      ctx.moveTo(r * 0.4, -r * 0.1);
      ctx.lineTo(-r * 0.4, r * 0.6);
      break;
    case 9:
      ctx.arc(0, -r * 0.25, r * 0.36, 0, Math.PI * 2);
      ctx.moveTo(0, r * 0.12);
      ctx.lineTo(0, r);
      break;
    case 10:
      ctx.moveTo(-r * 0.55, r * 0.75);
      ctx.lineTo(0, -r * 0.9);
      ctx.lineTo(r * 0.55, r * 0.75);
      ctx.moveTo(-r * 0.55, r * 0.75);
      ctx.lineTo(r * 0.55, r * 0.75);
      break;
    default:
      ctx.moveTo(-r * 0.35, -r);
      ctx.lineTo(r * 0.35, 0);
      ctx.lineTo(-r * 0.35, r);
      ctx.moveTo(r * 0.35, -r);
      ctx.lineTo(-r * 0.35, 0);
      ctx.lineTo(r * 0.35, r);
      break;
  }
  ctx.stroke();
}

/**
 * Draw a hollow diamond node centered at `(x, y)`.
 */
function drawDiamondNode(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  outerR: number,
  innerR: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x, y - outerR);
  ctx.lineTo(x + outerR * 0.72, y);
  ctx.lineTo(x, y + outerR);
  ctx.lineTo(x - outerR * 0.72, y);
  ctx.closePath();
  ctx.stroke();

  if (innerR > 0) {
    ctx.beginPath();
    ctx.moveTo(x, y - innerR);
    ctx.lineTo(x + innerR * 0.65, y);
    ctx.lineTo(x, y + innerR);
    ctx.lineTo(x - innerR * 0.65, y);
    ctx.closePath();
    ctx.fill();
  }
}

/** Draw a curved 4-point star emblem centered at `(cx, cy)`. */
function drawFourPointStar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  fill: boolean,
): void {
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 - Math.PI / 2;
    const rad = i % 2 === 0 ? outerR : innerR;
    const px = cx + Math.cos(a) * rad;
    const py = cy + Math.sin(a) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.quadraticCurveTo(cx, cy, px, py);
  }
  ctx.closePath();
  if (fill) ctx.fill();
  else ctx.stroke();
}

/**
 * Draw the unique central emblem matching the 6 magic circles from the reference image.
 */
function drawMagicSchoolEmblem(
  ctx: CanvasRenderingContext2D,
  type: MagicTypeId,
  cx: number,
  cy: number,
  r: number,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  if (type === 'elemental') {
    // Swirled flame/drop emblem matching Elemental
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.72);
    ctx.bezierCurveTo(r * 0.12, -r * 0.36, r * 0.56, -r * 0.18, r * 0.50, r * 0.28);
    ctx.bezierCurveTo(r * 0.44, r * 0.68, -r * 0.08, r * 0.80, -r * 0.36, r * 0.52);
    ctx.bezierCurveTo(-r * 0.62, r * 0.26, -r * 0.54, -r * 0.14, -r * 0.22, -r * 0.34);
    ctx.bezierCurveTo(-r * 0.08, -r * 0.42, -r * 0.08, -r * 0.58, 0, -r * 0.72);
    ctx.closePath();
    ctx.fill();

    // Inner dark swirl cutout using destination-out/re-draw in callback? Better: stroke bright core + inner swirl
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    ctx.strokeStyle = 'rgba(18, 28, 38, 0.92)';
    ctx.lineWidth = r * 0.11;
    ctx.beginPath();
    ctx.arc(0, r * 0.18, r * 0.22, Math.PI * 0.1, Math.PI * 1.45, false);
    ctx.stroke();
    ctx.restore();
  } else if (type === 'conjuration') {
    // Hexagram (two overlapping equilateral triangles) + concentric rift rings + vertical spire
    ctx.lineWidth = r * 0.085;
    for (let t = 0; t < 2; t++) {
      ctx.beginPath();
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2 + (t === 0 ? -Math.PI / 2 : Math.PI / 2);
        const px = Math.cos(a) * r * 0.78;
        const py = Math.sin(a) * r * 0.78;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.stroke();
    }

    // Concentric tilted portal ellipses
    ctx.save();
    ctx.rotate(-0.18);
    ctx.lineWidth = r * 0.075;
    ctx.beginPath();
    ctx.ellipse(0, r * 0.08, r * 0.46, r * 0.18, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(0, r * 0.08, r * 0.24, r * 0.09, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // Vertical rift needle/spire
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.96);
    ctx.lineTo(r * 0.11, r * 0.08);
    ctx.lineTo(0, r * 0.36);
    ctx.lineTo(-r * 0.11, r * 0.08);
    ctx.closePath();
    ctx.fill();
  } else if (type === 'protection') {
    // Heraldic shield outline + central 4-point star
    ctx.lineWidth = r * 0.11;
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.74);
    ctx.lineTo(r * 0.56, -r * 0.48);
    ctx.bezierCurveTo(r * 0.58, r * 0.10, r * 0.38, r * 0.54, 0, r * 0.78);
    ctx.bezierCurveTo(-r * 0.38, r * 0.54, -r * 0.58, r * 0.10, -r * 0.56, -r * 0.48);
    ctx.closePath();
    ctx.stroke();

    // Inner thinner rim
    ctx.lineWidth = r * 0.04;
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.58);
    ctx.lineTo(r * 0.43, -r * 0.36);
    ctx.bezierCurveTo(r * 0.45, r * 0.08, r * 0.28, r * 0.43, 0, r * 0.62);
    ctx.bezierCurveTo(-r * 0.28, r * 0.43, -r * 0.45, r * 0.08, -r * 0.43, -r * 0.36);
    ctx.closePath();
    ctx.stroke();

    drawFourPointStar(ctx, 0, -r * 0.02, r * 0.38, r * 0.10, true);
  } else if (type === 'transformation') {
    // Stylized symmetrical butterfly emblem
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.scale(side, 1);

      // Upper wing
      ctx.beginPath();
      ctx.moveTo(r * 0.06, -r * 0.08);
      ctx.bezierCurveTo(r * 0.28, -r * 0.68, r * 0.88, -r * 0.72, r * 0.80, -r * 0.18);
      ctx.bezierCurveTo(r * 0.72, r * 0.08, r * 0.32, r * 0.10, r * 0.06, r * 0.02);
      ctx.closePath();
      ctx.fill();

      // Lower wing
      ctx.beginPath();
      ctx.moveTo(r * 0.06, r * 0.06);
      ctx.bezierCurveTo(r * 0.38, r * 0.08, r * 0.68, r * 0.26, r * 0.56, r * 0.60);
      ctx.bezierCurveTo(r * 0.42, r * 0.80, r * 0.14, r * 0.56, r * 0.06, r * 0.20);
      ctx.closePath();
      ctx.fill();

      // Cutout wing vein markings
      ctx.strokeStyle = 'rgba(20, 32, 24, 0.88)';
      ctx.lineWidth = r * 0.045;
      ctx.beginPath();
      ctx.moveTo(r * 0.16, -r * 0.08);
      ctx.quadraticCurveTo(r * 0.46, -r * 0.40, r * 0.68, -r * 0.36);
      ctx.moveTo(r * 0.18, r * 0.16);
      ctx.quadraticCurveTo(r * 0.38, r * 0.34, r * 0.44, r * 0.48);
      ctx.stroke();

      // Antenna
      ctx.strokeStyle = ctx.fillStyle;
      ctx.lineWidth = r * 0.045;
      ctx.beginPath();
      ctx.moveTo(r * 0.03, -r * 0.32);
      ctx.quadraticCurveTo(r * 0.18, -r * 0.58, r * 0.28, -r * 0.54);
      ctx.stroke();

      ctx.restore();
    }

    // Center body
    ctx.beginPath();
    ctx.ellipse(0, r * 0.02, r * 0.075, r * 0.40, 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (type === 'enchantment') {
    // Radiant 4-point star encircled by a tilted orbital ring & companion spark
    ctx.save();
    ctx.rotate(-0.32);
    ctx.lineWidth = r * 0.09;
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 0.88, r * 0.28, 0, -Math.PI * 0.08, Math.PI * 1.12);
    ctx.stroke();
    ctx.lineWidth = r * 0.055;
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 0.88, r * 0.28, 0, Math.PI * 1.18, Math.PI * 1.88);
    ctx.stroke();
    drawFourPointStar(ctx, -r * 0.72, -r * 0.14, r * 0.18, r * 0.05, true);
    ctx.restore();

    drawFourPointStar(ctx, 0, 0, r * 0.62, r * 0.16, true);
    ctx.strokeStyle = 'rgba(40, 18, 30, 0.78)';
    ctx.lineWidth = r * 0.045;
    drawFourPointStar(ctx, 0, 0, r * 0.28, r * 0.08, false);
  } else {
    // Necromancy: Stylized carved skull flanked by twin crescent blades
    ctx.lineWidth = r * 0.07;
    // Left & right crescents
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.scale(side, 1);
      ctx.beginPath();
      ctx.arc(r * 0.36, r * 0.06, r * 0.48, -Math.PI * 0.42, Math.PI * 0.42, false);
      ctx.quadraticCurveTo(r * 0.66, r * 0.06, r * 0.48, -r * 0.40);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Cranium + jaw
    ctx.beginPath();
    ctx.arc(0, -r * 0.08, r * 0.42, Math.PI * 0.82, Math.PI * 2.18, false);
    ctx.quadraticCurveTo(r * 0.38, r * 0.26, r * 0.26, r * 0.42);
    ctx.lineTo(r * 0.24, r * 0.64);
    ctx.lineTo(r * 0.10, r * 0.64);
    ctx.lineTo(r * 0.08, r * 0.48);
    ctx.lineTo(0, r * 0.64);
    ctx.lineTo(-r * 0.08, r * 0.48);
    ctx.lineTo(-r * 0.10, r * 0.64);
    ctx.lineTo(-r * 0.24, r * 0.64);
    ctx.lineTo(-r * 0.26, r * 0.42);
    ctx.quadraticCurveTo(-r * 0.38, r * 0.26, -r * 0.35, r * 0.14);
    ctx.closePath();
    ctx.fill();

    // Eye sockets & nasal triangle cut-outs
    ctx.fillStyle = 'rgba(20, 14, 34, 0.94)';
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.ellipse(side * r * 0.16, r * 0.02, r * 0.11, r * 0.13, side * 0.22, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.beginPath();
    ctx.moveTo(0, r * 0.12);
    ctx.lineTo(r * 0.07, r * 0.28);
    ctx.lineTo(-r * 0.07, r * 0.28);
    ctx.closePath();
    ctx.fill();
  }

  ctx.restore();
}

/**
 * Draw the 4 cardinal emblems on Elemental circle (water top, flame left, mountain right, wind bottom).
 */
function drawElementalCardinals(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  ringR: number,
  iconR: number,
): void {
  // Top: Water droplet
  ctx.save();
  ctx.translate(cx, cy - ringR);
  ctx.beginPath();
  ctx.moveTo(0, -iconR * 1.15);
  ctx.bezierCurveTo(iconR * 0.85, -iconR * 0.1, iconR * 0.72, iconR * 0.95, 0, iconR * 0.95);
  ctx.bezierCurveTo(-iconR * 0.72, iconR * 0.95, -iconR * 0.85, -iconR * 0.1, 0, -iconR * 1.15);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Left: Flame
  ctx.save();
  ctx.translate(cx - ringR, cy);
  ctx.beginPath();
  ctx.moveTo(0, -iconR * 1.1);
  ctx.bezierCurveTo(iconR * 0.9, -iconR * 0.15, iconR * 0.78, iconR * 0.85, 0, iconR * 0.9);
  ctx.bezierCurveTo(-iconR * 0.85, iconR * 0.85, -iconR * 0.75, -iconR * 0.2, 0, -iconR * 1.1);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Right: Mountain peak
  ctx.save();
  ctx.translate(cx + ringR, cy);
  ctx.beginPath();
  ctx.moveTo(-iconR * 1.1, iconR * 0.72);
  ctx.lineTo(-iconR * 0.15, -iconR * 0.95);
  ctx.lineTo(iconR * 0.45, iconR * 0.15);
  ctx.lineTo(iconR * 0.72, -iconR * 0.35);
  ctx.lineTo(iconR * 1.15, iconR * 0.72);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Bottom: Wind swirl
  ctx.save();
  ctx.translate(cx, cy + ringR);
  ctx.lineWidth = iconR * 0.28;
  ctx.beginPath();
  ctx.arc(0, 0, iconR * 0.78, Math.PI * 0.2, Math.PI * 1.65);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, iconR * 0.34, 0, Math.PI * 1.5);
  ctx.stroke();
  ctx.restore();
}

/**
 * Generates high-resolution stone-carved magic circle floor textures (albedo + glowing emissive map)
 * for any of the 6 magic schools.
 */
export function createMagicCircleTextures(
  type: MagicTypeId,
  maxAnisotropy: number,
): CircleTextureSet {
  const def = MAGIC_TYPE_BY_ID[type];
  const s = 1024;
  const cx = s * 0.5;
  const cy = s * 0.5;

  // 1) Base weathered circular stone floor
  const albedo = document.createElement('canvas');
  albedo.width = s;
  albedo.height = s;
  const actx = albedo.getContext('2d')!;

  actx.fillStyle = '#9b9891';
  actx.fillRect(0, 0, s, s);

  // Radial shaded limestone floor disc matching Image 1
  const discGrad = actx.createRadialGradient(cx, cy, s * 0.04, cx, cy, s * 0.5);
  discGrad.addColorStop(0, '#aba79e');
  discGrad.addColorStop(0.55, '#9d9991');
  discGrad.addColorStop(0.86, '#87837c');
  discGrad.addColorStop(1.0, '#6e6a64');
  actx.fillStyle = discGrad;
  actx.beginPath();
  actx.arc(cx, cy, s * 0.5, 0, Math.PI * 2);
  actx.fill();

  const rng = makeRng(81293 + def.index * 997);
  // Subtle stone clouds
  for (let i = 0; i < 190; i++) {
    const a = rng() * Math.PI * 2;
    const rad = Math.sqrt(rng()) * s * 0.48;
    const px = cx + Math.cos(a) * rad;
    const py = cy + Math.sin(a) * rad;
    const br = 24 + rng() * 64;
    const v = 136 + Math.floor((rng() - 0.5) * 44);
    const g = actx.createRadialGradient(px, py, 0, px, py, br);
    g.addColorStop(0, `rgba(${v + 4},${v},${v - 4},0.16)`);
    g.addColorStop(1, `rgba(${v},${v},${v},0)`);
    actx.fillStyle = g;
    actx.beginPath();
    actx.arc(px, py, br, 0, Math.PI * 2);
    actx.fill();
  }

  // Carved radial stone slab joints & subtle concentric groove
  actx.strokeStyle = 'rgba(66, 62, 56, 0.42)';
  actx.lineWidth = 4;
  actx.beginPath();
  actx.arc(cx, cy, s * 0.305, 0, Math.PI * 2);
  actx.stroke();
  actx.beginPath();
  actx.arc(cx, cy, s * 0.445, 0, Math.PI * 2);
  actx.stroke();

  actx.strokeStyle = 'rgba(66, 62, 56, 0.28)';
  actx.lineWidth = 3;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.19;
    actx.beginPath();
    actx.moveTo(cx + Math.cos(a) * s * 0.305, cy + Math.sin(a) * s * 0.305);
    actx.lineTo(cx + Math.cos(a) * s * 0.495, cy + Math.sin(a) * s * 0.495);
    actx.stroke();
  }

  // 2) Glowing rune sigil painted onto a transparent layer, then composited into albedo + emissive
  const runeCanvas = document.createElement('canvas');
  runeCanvas.width = s;
  runeCanvas.height = s;
  const rctx = runeCanvas.getContext('2d')!;

  const drawSigilPass = (strokeColor: string, blur: number, lineScale: number): void => {
    rctx.save();
    rctx.strokeStyle = strokeColor;
    rctx.fillStyle = strokeColor;
    rctx.shadowColor = def.colorHex;
    rctx.shadowBlur = blur;
    rctx.lineCap = 'round';
    rctx.lineJoin = 'round';

    // Outer double ring
    rctx.lineWidth = 10 * lineScale;
    rctx.beginPath();
    rctx.arc(cx, cy, s * 0.425, 0, Math.PI * 2);
    rctx.stroke();

    rctx.lineWidth = 6 * lineScale;
    rctx.beginPath();
    rctx.arc(cx, cy, s * 0.395, 0, Math.PI * 2);
    rctx.stroke();

    // Inner rune ring border
    rctx.lineWidth = 8.5 * lineScale;
    rctx.beginPath();
    rctx.arc(cx, cy, s * 0.312, 0, Math.PI * 2);
    rctx.stroke();

    // Fine inner accent ring
    rctx.lineWidth = 4 * lineScale;
    rctx.beginPath();
    rctx.arc(cx, cy, s * 0.282, 0, Math.PI * 2);
    rctx.stroke();

    // Ring of ancient runes (16 glyphs spaced cleanly between cardinal emblems)
    rctx.lineWidth = 5.5 * lineScale;
    const glyphCount = 20;
    for (let i = 0; i < glyphCount; i++) {
      // Leave breathing room around the 4 cardinal points (0, 5, 10, 15)
      if (i % 5 === 0) continue;
      const a = (i / glyphCount) * Math.PI * 2 - Math.PI / 2;
      const gr = s * 0.354;
      rctx.save();
      rctx.translate(cx + Math.cos(a) * gr, cy + Math.sin(a) * gr);
      rctx.rotate(a + Math.PI / 2);
      drawArcaneGlyph(rctx, i + def.index * 3, 18);
      rctx.restore();
    }

    // 4 cardinal diamond nodes (or elemental emblems for Elemental)
    if (type === 'elemental') {
      drawElementalCardinals(rctx, cx, cy, s * 0.415, 22);
    } else {
      rctx.lineWidth = 6 * lineScale;
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 - Math.PI / 2;
        const nx = cx + Math.cos(a) * s * 0.418;
        const ny = cy + Math.sin(a) * s * 0.418;
        rctx.save();
        rctx.translate(nx, ny);
        rctx.rotate(a + Math.PI / 2);
        drawDiamondNode(rctx, 0, 0, 28, 11);
        rctx.restore();
      }
    }

    // Central iconic emblem
    drawMagicSchoolEmblem(rctx, type, cx, cy, s * 0.245);
    rctx.restore();
  };

  // Soft outer glow pass + vibrant school color + razor bright core
  drawSigilPass(def.deepHex, 26, 1.45);
  drawSigilPass(def.colorHex, 14, 1.0);
  drawSigilPass(def.coreHex, 4, 0.56);

  // Dark carved groove directly under runes on stone albedo so sigil reads crisp in bright sunlight
  actx.save();
  actx.globalAlpha = 0.58;
  actx.filter = 'brightness(0.28)';
  actx.drawImage(runeCanvas, 0, 0);
  actx.filter = 'none';
  actx.globalAlpha = 0.92;
  actx.drawImage(runeCanvas, 0, 0);
  actx.restore();

  // Emissive map: pure black background + vivid glowing runes only
  const emissive = document.createElement('canvas');
  emissive.width = s;
  emissive.height = s;
  const ectx = emissive.getContext('2d')!;
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, s, s);
  ectx.drawImage(runeCanvas, 0, 0);

  const map = new THREE.CanvasTexture(albedo);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = Math.min(8, maxAnisotropy);
  map.needsUpdate = true;

  const emissiveMap = new THREE.CanvasTexture(emissive);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  emissiveMap.anisotropy = Math.min(8, maxAnisotropy);
  emissiveMap.needsUpdate = true;

  return {
    map,
    emissiveMap,
    dispose: () => {
      map.dispose();
      emissiveMap.dispose();
    },
  };
}

/**
 * Generates vertical glowing carved rune column textures (transparent alpha + crisp emissive mask)
 * matching Image 1's diamond/triangle/glyph pillar carvings.
 */
export function createPillarRuneTexture(
  type: MagicTypeId,
  variant: 0 | 1 | 2 | 3,
  maxAnisotropy: number,
): RunePanelTextureSet {
  const def = MAGIC_TYPE_BY_ID[type];
  const w = 160;
  const h = 512;

  const colCanvas = document.createElement('canvas');
  colCanvas.width = w;
  colCanvas.height = h;
  const ctx = colCanvas.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);

  const drawColumn = (color: string, blur: number, lineW: number): void => {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.shadowColor = def.colorHex;
    ctx.shadowBlur = blur;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = lineW;

    const midX = w * 0.5;

    if (variant === 0) {
      // Top diamond -> vertical arcane spine -> triangle -> bottom diamond (matching Image 1 left pillar)
      drawDiamondNode(ctx, midX, 82, 42, 0);
      ctx.beginPath();
      ctx.moveTo(midX, 124);
      ctx.lineTo(midX, 180);
      ctx.stroke();
      ctx.save();
      ctx.translate(midX, 222);
      drawArcaneGlyph(ctx, 3 + def.index, 28);
      ctx.restore();
      ctx.beginPath();
      ctx.moveTo(midX, 290);
      ctx.lineTo(midX + 34, 344);
      ctx.lineTo(midX - 34, 344);
      ctx.closePath();
      ctx.stroke();
      drawDiamondNode(ctx, midX, 422, 40, 0);
    } else if (variant === 1) {
      // Double column arcane runes (matching Image 1 right pillar)
      drawDiamondNode(ctx, midX, 74, 34, 0);
      for (let i = 0; i < 4; i++) {
        ctx.save();
        ctx.translate(midX + (i % 2 === 0 ? -12 : 12), 160 + i * 68);
        drawArcaneGlyph(ctx, i * 2 + variant + def.index, 26);
        ctx.restore();
      }
      drawDiamondNode(ctx, midX, 434, 34, 0);
    } else if (variant === 2) {
      // Central glowing line framed by stacked geometric glyphs
      ctx.beginPath();
      ctx.moveTo(midX, 54);
      ctx.lineTo(midX, 108);
      ctx.moveTo(midX, 396);
      ctx.lineTo(midX, 456);
      ctx.stroke();
      ctx.save();
      ctx.translate(midX, 162);
      drawArcaneGlyph(ctx, 1 + def.index, 30);
      ctx.restore();
      drawDiamondNode(ctx, midX, 256, 36, 9);
      ctx.save();
      ctx.translate(midX, 348);
      drawArcaneGlyph(ctx, 6 + def.index, 28);
      ctx.restore();
    } else {
      // Tall twin diamond chain with mystical sigil dots
      drawDiamondNode(ctx, midX, 106, 36, 0);
      ctx.save();
      ctx.translate(midX, 212);
      drawArcaneGlyph(ctx, 8 + def.index, 32);
      ctx.restore();
      ctx.beginPath();
      ctx.moveTo(midX - 24, 294);
      ctx.lineTo(midX + 24, 294);
      ctx.stroke();
      ctx.save();
      ctx.translate(midX, 356);
      drawArcaneGlyph(ctx, 5 + def.index, 26);
      ctx.restore();
      drawDiamondNode(ctx, midX, 432, 30, 7);
    }

    // Small glowing rune pips
    ctx.beginPath();
    ctx.arc(midX, 28, 4.5, 0, Math.PI * 2);
    ctx.arc(midX, 484, 4.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  };

  drawColumn(def.deepHex, 20, 11);
  drawColumn(def.colorHex, 10, 7.5);
  drawColumn(def.coreHex, 3, 4);

  const map = new THREE.CanvasTexture(colCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = Math.min(8, maxAnisotropy);
  map.needsUpdate = true;

  // Emissive uses the exact same RGBA map (black outside alpha via additive/transparent material)
  return {
    map,
    emissiveMap: map,
    dispose: () => {
      map.dispose();
    },
  };
}
