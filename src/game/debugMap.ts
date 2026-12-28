import { biomeDebugRgb, sampleBiomes } from './biomes';
import { getLakesNearBounds } from './lakes';
import { clamp01, lerp } from './noise';
import { sampleBaseHeightOnly, sampleSlope, sampleTerrainFull } from './terrainMath';
import { DebugMapMode, SEA_LEVEL } from './types';

function tempToRgb(t: number): [number, number, number] {
  // Cool glacial blue -> soft teal -> warm green -> amber -> terracotta hot
  const stops: Array<[number, number, number, number]> = [
    [0.0, 48, 92, 186],
    [0.25, 92, 184, 224],
    [0.5, 118, 194, 108],
    [0.75, 240, 194, 88],
    [1.0, 212, 86, 56],
  ];
  const v = clamp01(t);
  for (let i = 0; i < stops.length - 1; i++) {
    const a = stops[i];
    const b = stops[i + 1];
    if (v >= a[0] && v <= b[0]) {
      const f = (v - a[0]) / (b[0] - a[0]);
      return [
        Math.round(lerp(a[1], b[1], f)),
        Math.round(lerp(a[2], b[2], f)),
        Math.round(lerp(a[3], b[3], f)),
      ];
    }
  }
  return [212, 86, 56];
}

function moistToRgb(m: number): [number, number, number] {
  // Dry sand ochre -> sage -> lush emerald -> deep cerulean
  const stops: Array<[number, number, number, number]> = [
    [0.0, 216, 178, 104],
    [0.35, 168, 188, 108],
    [0.65, 68, 152, 98],
    [1.0, 38, 104, 164],
  ];
  const v = clamp01(m);
  for (let i = 0; i < stops.length - 1; i++) {
    const a = stops[i];
    const b = stops[i + 1];
    if (v >= a[0] && v <= b[0]) {
      const f = (v - a[0]) / (b[0] - a[0]);
      return [
        Math.round(lerp(a[1], b[1], f)),
        Math.round(lerp(a[2], b[2], f)),
        Math.round(lerp(a[3], b[3], f)),
      ];
    }
  }
  return [38, 104, 164];
}

/**
 * Renders a crisp 2D terrain/biome/temperature/moisture overview map centered on the player.
 */
export function renderDebugMapCanvas(
  canvas: HTMLCanvasElement,
  centerX: number,
  centerZ: number,
  headingDeg: number,
  seedHash: number,
  mode: DebugMapMode,
  worldSpanMetres = 2400,
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const w = canvas.width;
  const h = canvas.height;
  const img = ctx.createImageData(w, h);
  const data = img.data;

  const halfSpan = worldSpanMetres * 0.5;
  const lakes = getLakesNearBounds(
    centerX - halfSpan,
    centerX + halfSpan,
    centerZ - halfSpan,
    centerZ + halfSpan,
    seedHash,
    sampleBaseHeightOnly,
  );

  for (let py = 0; py < h; py++) {
    const wz = centerZ + (py / (h - 1) - 0.5) * worldSpanMetres;
    for (let px = 0; px < w; px++) {
      const wx = centerX + (px / (w - 1) - 0.5) * worldSpanMetres;
      const sample = sampleTerrainFull(wx, wz, seedHash, lakes);
      const o = (py * w + px) * 4;

      let r = 0;
      let g = 0;
      let b = 0;

      if (mode === 'biome') {
        if (sample.inLake && sample.lakeWaterLevel !== null) {
          const d = clamp01((sample.lakeWaterLevel - sample.height) / 7);
          r = Math.round(lerp(96, 36, d));
          g = Math.round(lerp(196, 114, d));
          b = Math.round(lerp(190, 146, d));
        } else if (sample.height < SEA_LEVEL) {
          const d = clamp01(-sample.height / 20);
          r = Math.round(lerp(82, 26, d));
          g = Math.round(lerp(186, 86, d));
          b = Math.round(lerp(184, 134, d));
        } else if (sample.height < 2.5) {
          r = 232;
          g = 212;
          b = 148;
        } else {
          const slope = sampleSlope(wx, wz, seedHash, 14, lakes);
          const bio = sampleBiomes(wx, wz, sample.height, slope, seedHash);
          [r, g, b] = biomeDebugRgb(bio.dominant);
          // Subtle topographic contour shading
          const shade = 0.88 + clamp01(sample.height / 180) * 0.24 - slope * 0.25;
          r = Math.min(255, Math.max(0, Math.round(r * shade)));
          g = Math.min(255, Math.max(0, Math.round(g * shade)));
          b = Math.min(255, Math.max(0, Math.round(b * shade)));
        }
      } else {
        const slope = 0;
        const bio = sampleBiomes(wx, wz, Math.max(SEA_LEVEL, sample.height), slope, seedHash);
        if (mode === 'temperature') {
          [r, g, b] = tempToRgb(bio.temperature);
        } else {
          [r, g, b] = moistToRgb(bio.moisture);
        }
        // Subtle coastline contour tint so geography stays legible on climate maps
        if (sample.height < SEA_LEVEL) {
          r = Math.round(r * 0.52);
          g = Math.round(g * 0.58);
          b = Math.round(b * 0.68);
        } else if (sample.inLake) {
          r = Math.round(r * 0.65);
          g = Math.round(g * 0.78);
          b = Math.round(b * 0.88);
        }
      }

      data[o] = r;
      data[o + 1] = g;
      data[o + 2] = b;
      data[o + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);

  // Draw subtle chunk grid lines (128 m scale)
  ctx.strokeStyle = 'rgba(18, 28, 34, 0.14)';
  ctx.lineWidth = 1;
  const startGridX = Math.ceil((centerX - halfSpan) / 256) * 256;
  for (let gx = startGridX; gx <= centerX + halfSpan; gx += 256) {
    const sx = ((gx - (centerX - halfSpan)) / worldSpanMetres) * w;
    ctx.beginPath();
    ctx.moveTo(sx, 0);
    ctx.lineTo(sx, h);
    ctx.stroke();
  }
  const startGridZ = Math.ceil((centerZ - halfSpan) / 256) * 256;
  for (let gz = startGridZ; gz <= centerZ + halfSpan; gz += 256) {
    const sy = ((gz - (centerZ - halfSpan)) / worldSpanMetres) * h;
    ctx.beginPath();
    ctx.moveTo(0, sy);
    ctx.lineTo(w, sy);
    ctx.stroke();
  }

  // Draw crisp directional player arrow at center
  ctx.save();
  ctx.translate(w * 0.5, h * 0.5);
  ctx.rotate((headingDeg * Math.PI) / 180);
  ctx.fillStyle = '#fff9e8';
  ctx.strokeStyle = '#18242a';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(0, -6);
  ctx.lineTo(4.5, 5);
  ctx.lineTo(0, 2.5);
  ctx.lineTo(-4.5, 5);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}
