import * as THREE from 'three';

export interface AnimalTextureSet {
  barkMap: THREE.CanvasTexture;
  furBump: THREE.CanvasTexture;
  glowSprite: THREE.CanvasTexture;
  dispose: () => void;
}

function seededRand(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Procedural bark texture for the Moss Stag body and wooden antlers. */
function makeBarkTexture(): THREE.CanvasTexture {
  const s = 256;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#4e3b2c';
  ctx.fillRect(0, 0, s, s);

  const rng = seededRand(882311);
  for (let i = 0; i < 64; i++) {
    const x = rng() * s;
    const w = 3 + rng() * 11;
    const tone = Math.floor((rng() - 0.48) * 34);
    ctx.fillStyle = `rgba(${76 + tone},${58 + tone},${43 + tone},0.55)`;
    ctx.fillRect(x, 0, w, s);
  }
  // Vertical bark fissures
  for (let i = 0; i < 42; i++) {
    const x = rng() * s;
    const y = rng() * s;
    const h = 28 + rng() * 90;
    ctx.fillStyle = 'rgba(28,20,14,0.52)';
    ctx.fillRect(x, y, 2 + rng() * 2.5, h);
  }
  // Subtle mossy flecks clinging to bark grooves
  for (let i = 0; i < 38; i++) {
    const x = rng() * s;
    const y = rng() * s;
    const r = 4 + rng() * 14;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(92,148,64,0.34)');
    g.addColorStop(1, 'rgba(92,148,64,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

/** Subtle organic coat/fur grain bump map shared across terrestrial animals. */
function makeFurBumpTexture(): THREE.CanvasTexture {
  const s = 128;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, s, s);

  const rng = seededRand(513907);
  for (let i = 0; i < 240; i++) {
    const x = rng() * s;
    const y = rng() * s;
    const len = 6 + rng() * 12;
    const v = 104 + Math.floor(rng() * 52);
    ctx.strokeStyle = `rgba(${v},${v},${v},0.45)`;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (rng() - 0.5) * 4, y + len);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

/** Soft radial glow sprite shared by Ice Wisps, frost trails, and moss spores. */
function makeGlowSpriteTexture(): THREE.CanvasTexture {
  const s = 128;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(s * 0.5, s * 0.5, 2, s * 0.5, s * 0.5, s * 0.48);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.28, 'rgba(255,255,255,0.68)');
  g.addColorStop(0.62, 'rgba(255,255,255,0.2)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createAnimalTextures(): AnimalTextureSet {
  const barkMap = makeBarkTexture();
  const furBump = makeFurBumpTexture();
  const glowSprite = makeGlowSpriteTexture();
  return {
    barkMap,
    furBump,
    glowSprite,
    dispose: () => {
      barkMap.dispose();
      furBump.dispose();
      glowSprite.dispose();
    },
  };
}
