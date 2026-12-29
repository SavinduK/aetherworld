import * as THREE from 'three';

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
 * Create a centered, bevelled rectangular stone block geometry with crisp flat-bevel edges
 * suitable for high-density InstancedMesh walls, pillars, ribs, and slabs.
 */
export function createBevelledBlockGeo(
  width: number,
  height: number,
  depth: number,
  bevel = 0.045,
): THREE.BufferGeometry {
  const b = Math.min(bevel, width * 0.18, height * 0.22, depth * 0.18);
  const iw = Math.max(0.02, width - b * 2);
  const ih = Math.max(0.02, height - b * 2);
  const id = Math.max(0.02, depth - b * 2);

  const shape = new THREE.Shape();
  shape.moveTo(-iw * 0.5, -ih * 0.5);
  shape.lineTo(iw * 0.5, -ih * 0.5);
  shape.lineTo(iw * 0.5, ih * 0.5);
  shape.lineTo(-iw * 0.5, ih * 0.5);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: id,
    steps: 1,
    bevelEnabled: true,
    bevelThickness: b,
    bevelSize: b,
    bevelOffset: 0,
    bevelSegments: 1,
  });
  geo.center();
  // Clean planar-style UVs scaled nicely for stone texture
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const norm = geo.getAttribute('normal') as THREE.BufferAttribute;
  const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const nx = Math.abs(norm.getX(i));
    const ny = Math.abs(norm.getY(i));
    const px = pos.getX(i);
    const py = pos.getY(i);
    const pz = pos.getZ(i);
    if (ny > 0.65) {
      uv.setXY(i, (px + width * 0.5) * 0.55, (pz + depth * 0.5) * 0.55);
    } else if (nx > 0.65) {
      uv.setXY(i, (pz + depth * 0.5) * 0.55, (py + height * 0.5) * 0.55);
    } else {
      uv.setXY(i, (px + width * 0.5) * 0.55, (py + height * 0.5) * 0.55);
    }
  }
  uv.needsUpdate = true;
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Create a smooth, bevelled circular-ring wedge tile lying flat in the XZ plane with
 * its bottom at y = 0 and top at y = height. Used with InstancedMesh per ring so floor
 * tiles have authentic rounded edges, clean gaps, and zero jagged silhouettes.
 */
export function createArcTileGeo(
  innerR: number,
  outerR: number,
  arcAngle: number,
  height = 0.085,
  bevel = 0.018,
  curveSegs = 6,
): THREE.BufferGeometry {
  const halfA = arcAngle * 0.5;
  const shape = new THREE.Shape();

  for (let i = 0; i <= curveSegs; i++) {
    const a = -halfA + (i / curveSegs) * arcAngle;
    const x = Math.cos(a) * outerR;
    const y = Math.sin(a) * outerR;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  for (let i = curveSegs; i >= 0; i--) {
    const a = -halfA + (i / curveSegs) * arcAngle;
    shape.lineTo(Math.cos(a) * innerR, Math.sin(a) * innerR);
  }
  shape.closePath();

  const b = Math.min(bevel, height * 0.28);
  const depth = Math.max(0.01, height - b * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    steps: 1,
    bevelEnabled: true,
    bevelThickness: b,
    bevelSize: b,
    bevelOffset: -b * 0.5,
    bevelSegments: 1,
  });

  // Rotate flat so Shape XY becomes XZ, bottom rests at y = 0
  geo.rotateX(-Math.PI / 2);
  geo.computeBoundingBox();
  const minY = geo.boundingBox ? geo.boundingBox.min.y : 0;
  geo.translate(0, -minY, 0);

  // World-scaled top UVs so stone grain matches naturally across rings
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    uv.setXY(i, pos.getX(i) * 0.35 + 0.5, pos.getZ(i) * 0.35 + 0.5);
  }
  uv.needsUpdate = true;
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Create an angular, irregular low-poly rock geometry (flat-shaded facets, zero smooth round spheres).
 * Perturbs shared vertices by quantized position so faces stay watertight before un-indexing.
 */
export function createAngularRockGeo(seed: number, radius = 0.44): THREE.BufferGeometry {
  const base = new THREE.IcosahedronGeometry(radius, 0);
  const pos = base.getAttribute('position') as THREE.BufferAttribute;
  const rng = makeRng(seed);

  // Bucket identical vertex coordinates so adjacent faces move together (watertight)
  const offsets = new Map<string, [number, number, number]>();
  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);
    const key = `${Math.round(vx * 500)},${Math.round(vy * 500)},${Math.round(vz * 500)}`;
    let off = offsets.get(key);
    if (!off) {
      const radial = 0.68 + rng() * 0.56;
      const flatTop = vy > radius * 0.35 ? 0.72 + rng() * 0.18 : 1.0;
      const flatBot = vy < -radius * 0.25 ? 0.52 : 1.0;
      off = [
        vx * radial + (rng() - 0.5) * radius * 0.22,
        vy * radial * flatTop * flatBot,
        vz * radial + (rng() - 0.5) * radius * 0.22,
      ];
      offsets.set(key, off);
    }
    pos.setXYZ(i, off[0], off[1], off[2]);
  }
  pos.needsUpdate = true;

  const nonIdx = base.index ? base.toNonIndexed() : base;
  if (nonIdx !== base) base.dispose();
  nonIdx.computeBoundingBox();
  if (nonIdx.boundingBox) {
    nonIdx.translate(0, -nonIdx.boundingBox.min.y, 0);
  }
  nonIdx.computeVertexNormals();
  nonIdx.computeBoundingSphere();
  return nonIdx;
}

/**
 * Create a chiseled, faceted crystal shard pointing upward from y = 0 with an asymmetric
 * multi-facet tip for dramatic light catching and subtle bloom.
 */
export function createFacetedCrystalShardGeo(
  radius: number,
  height: number,
  sides = 6,
  asymmetry = 0.14,
): THREE.BufferGeometry {
  const shaftH = height * 0.68;
  const tipH = height * 0.32;
  const topR = radius * 0.62;
  const tipTiltX = radius * asymmetry;
  const tipTiltZ = -radius * asymmetry * 0.7;

  const verts: number[] = [];
  const pushTri = (
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number,
  ) => {
    verts.push(ax, ay, az, bx, by, bz, cx, cy, cz);
  };

  const botPts: Array<[number, number, number]> = [];
  const topPts: Array<[number, number, number]> = [];
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2;
    const mod = 1 + Math.sin(i * 2.1 + 0.5) * asymmetry * 0.7;
    const rb = radius * mod;
    const rt = topR * (1 + Math.cos(i * 1.9) * asymmetry * 0.5);
    const yStep = Math.sin(i * 2.6) * height * 0.045;
    botPts.push([Math.cos(a) * rb, 0, Math.sin(a) * rb]);
    topPts.push([Math.cos(a) * rt, shaftH + yStep, Math.sin(a) * rt]);
  }
  const apex: [number, number, number] = [tipTiltX, shaftH + tipH, tipTiltZ];

  for (let i = 0; i < sides; i++) {
    const n = (i + 1) % sides;
    const b0 = botPts[i];
    const b1 = botPts[n];
    const t0 = topPts[i];
    const t1 = topPts[n];
    // Side facet quad (outward CCW)
    pushTri(b0[0], b0[1], b0[2], t0[0], t0[1], t0[2], t1[0], t1[1], t1[2]);
    pushTri(b0[0], b0[1], b0[2], t1[0], t1[1], t1[2], b1[0], b1[1], b1[2]);
    // Upper pyramidal facet
    pushTri(t0[0], t0[1], t0[2], apex[0], apex[1], apex[2], t1[0], t1[1], t1[2]);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Create a detailed ceramic amphora pot with flared base, swelling belly, raised shoulder collar,
 * flared lip rim, and curved twin handles (returned separately for easy reuse).
 */
export function createAmphoraGeometries(): {
  bodyGeo: THREE.BufferGeometry;
  handleGeo: THREE.BufferGeometry;
} {
  const pts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.16, 0.0),
    new THREE.Vector2(0.18, 0.045),
    new THREE.Vector2(0.145, 0.08),
    new THREE.Vector2(0.24, 0.19),
    new THREE.Vector2(0.28, 0.31),
    new THREE.Vector2(0.25, 0.42),
    new THREE.Vector2(0.165, 0.495),
    new THREE.Vector2(0.18, 0.52), // raised decorative collar band
    new THREE.Vector2(0.145, 0.545),
    new THREE.Vector2(0.135, 0.61),
    new THREE.Vector2(0.19, 0.665),
    new THREE.Vector2(0.185, 0.69),
    new THREE.Vector2(0.132, 0.68),
    new THREE.Vector2(0.115, 0.60),
  ];
  const bodyGeo = new THREE.LatheGeometry(pts, 14);
  bodyGeo.computeVertexNormals();
  bodyGeo.computeBoundingSphere();

  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.15, 0.61, 0),
    new THREE.Vector3(0.28, 0.58, 0),
    new THREE.Vector3(0.30, 0.45, 0),
    new THREE.Vector3(0.22, 0.39, 0),
  ]);
  const handleGeo = new THREE.TubeGeometry(curve, 10, 0.022, 6, false);
  handleGeo.computeVertexNormals();
  handleGeo.computeBoundingSphere();

  return { bodyGeo, handleGeo };
}

/**
 * Create a gently draped, swallowtail hanging banner cloth geometry with subtle wave folds.
 */
export function createDrapedBannerGeo(width = 1.56, height = 3.08): THREE.BufferGeometry {
  const segX = 8;
  const segY = 12;
  const geo = new THREE.PlaneGeometry(width, height, segX, segY);
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    // t = 0 at top crossbar, 1 at bottom hem
    const t = Math.max(0, Math.min(1, 0.5 - y / height));
    const u = x / (width * 0.5);
    // Gentle billowing fold & slight side drape pinch near bottom
    const wave = Math.sin(u * Math.PI * 1.5) * 0.055 * t + Math.sin(t * Math.PI * 2.0) * 0.04 * t;
    const ripple = Math.sin(t * Math.PI) * 0.03;
    pos.setZ(i, wave + ripple);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Create a soft radial dark-navy contact shadow texture for grounding furniture, altar, pillars & pots.
 */
export function createContactShadowTexture(): THREE.CanvasTexture {
  const s = 128;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(s * 0.5, s * 0.5, s * 0.06, s * 0.5, s * 0.5, s * 0.49);
  g.addColorStop(0, 'rgba(6, 9, 18, 0.72)');
  g.addColorStop(0.45, 'rgba(8, 12, 22, 0.42)');
  g.addColorStop(0.78, 'rgba(10, 14, 24, 0.14)');
  g.addColorStop(1, 'rgba(10, 14, 24, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
