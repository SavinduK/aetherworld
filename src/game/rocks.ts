import * as THREE from 'three';
import { sampleBiomes } from './biomes';
import { getLakesNearBounds } from './lakes';
import { fbm2D, hash2D, mix32, smoothstep } from './noise';
import { sampleBaseHeightOnly, sampleSlope, sampleTerrainFull } from './terrainMath';
import { getMagicRuinsNearBounds, RUIN_PROP_CLEARING_RADIUS } from './structures/magicRuins';
import { BiomeId, CHUNK_SIZE, SEA_LEVEL, SolidCollider } from './types';

const ROCK_VARIATIONS = 4;

export interface RockInstance {
  id: number;
  variation: 0 | 1 | 2 | 3;
  biome: BiomeId;
  x: number;
  y: number;
  z: number;
  radius: number;
  scaleX: number;
  scaleY: number;
  scaleZ: number;
  rotX: number;
  rotY: number;
  rotZ: number;
  colorHex: string;
  sizeTier: 'small' | 'medium' | 'large';
}

interface ChunkRocksState {
  cx: number;
  cz: number;
  rocks: RockInstance[];
}

// Biome-matched rock base palettes (light, mid, rich accent) in sRGB hex
const BIOME_ROCK_PALETTES: Record<BiomeId, readonly [string, string, string]> = {
  forest: ['#7d8276', '#6b7063', '#8c8678'],
  desert: ['#c99262', '#b3744a', '#d6ac7a'],
  mountain: ['#918b82', '#78736c', '#a69d91'],
  snow: ['#8d9cad', '#798899', '#c8d6e4'],
};

const _tmpColorA = new THREE.Color();
const _tmpColorB = new THREE.Color();
const _colForest = new THREE.Color();
const _colDesert = new THREE.Color();
const _colMtn = new THREE.Color();
const _colSnow = new THREE.Color();

function chunkKey(cx: number, cz: number): string {
  return `${cx},${cz}`;
}

/**
 * Generate smooth weathered stone grain texture + matching soft bump map.
 */
function makeRockGrainTexture(): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
  const s = 256;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#dadada';
  ctx.fillRect(0, 0, s, s);

  const bc = document.createElement('canvas');
  bc.width = s;
  bc.height = s;
  const bctx = bc.getContext('2d')!;
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, s, s);

  let state = 48271;
  const rnd = (): number => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return ((state >>> 0) & 0xfffffff) / 0x10000000;
  };

  // Soft cloudy sedimentary / granite strata
  for (let i = 0; i < 120; i++) {
    const x = rnd() * s;
    const y = rnd() * s;
    const r = 18 + rnd() * 34;
    const v = 206 + Math.floor((rnd() - 0.5) * 44);
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(${v},${v},${v},0.16)`);
    g.addColorStop(1, `rgba(${v},${v},${v},0)`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();

    const bv = 128 + Math.floor((rnd() - 0.5) * 42);
    const bg = bctx.createRadialGradient(x, y, 0, x, y, r);
    bg.addColorStop(0, `rgba(${bv},${bv},${bv},0.18)`);
    bg.addColorStop(1, `rgba(${bv},${bv},${bv},0)`);
    bctx.fillStyle = bg;
    bctx.beginPath();
    bctx.arc(x, y, r, 0, Math.PI * 2);
    bctx.fill();
  }

  // Subtle fine mineral speckles (no harsh pixel noise)
  for (let i = 0; i < 900; i++) {
    const x = rnd() * s;
    const y = rnd() * s;
    const r = 1.0 + rnd() * 2.4;
    const bright = rnd() > 0.48 ? 240 : 162;
    ctx.fillStyle = `rgba(${bright},${bright},${bright},${0.06 + rnd() * 0.08})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(1.4, 1.4);
  map.needsUpdate = true;

  const bumpMap = new THREE.CanvasTexture(bc);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(1.4, 1.4);
  bumpMap.needsUpdate = true;

  return { map, bumpMap };
}

/**
 * Build a smooth, indexed, organic weathered boulder geometry (no hard triangle facets).
 * Uses SphereGeometry so vertices share welded indices and UVs wrap seamlessly.
 */
function buildBoulderGeometry(variation: number): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(1, 26, 18);
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);

  const p1 = (variation * 2.13) % 6.28;
  const p2 = (variation * 3.71 + 1.1) % 6.28;
  const fx = 1.55 + (variation & 1) * 0.25;
  const fz = 1.50 + ((variation >> 1) & 1) * 0.28;

  for (let i = 0; i < pos.count; i++) {
    // Use unit-sphere 3D coordinates so seam vertices get identical displacement
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    const w1 = Math.sin(x * fx + p1) * Math.cos(z * fz - p2) * 0.11;
    const w2 = Math.sin((y * 1.4 + x * 0.85 - z * 0.7) * 2.0 + p2) * 0.065;
    const disp = 0.94 + w1 + w2;

    x *= disp;
    y *= disp;
    z *= disp;

    // Gentle flat-ish resting crown on top so standing on large boulders feels solid
    if (y > 0.62) {
      y = 0.62 + (y - 0.62) * 0.62;
    }

    // Softly flatten underside so stones sit firmly embedded in terrain
    if (y < -0.24) {
      y = -0.24 + (y + 0.24) * 0.36;
    }

    // Subtle organic aspect differences per variation
    if (variation === 1) {
      x *= 1.12;
      z *= 0.90;
    } else if (variation === 2) {
      y *= 1.04;
      z *= 1.08;
    } else if (variation === 3) {
      x *= 0.92;
      y *= 0.90;
      z *= 1.14;
    }

    pos.setXYZ(i, x, y, z);

    // Subtle vertical ambient shading (darker contact base, brighter sunlit crown)
    const shade = 0.76 + smoothstep(-0.55, 0.82, y) * 0.28;
    colors[i * 3] = shade;
    colors[i * 3 + 1] = shade;
    colors[i * 3 + 2] = shade;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

function generateChunkRocks(cx: number, cz: number, seedHash: number): ChunkRocksState {
  const rocks: RockInstance[] = [];
  const worldOriginX = cx * CHUNK_SIZE;
  const worldOriginZ = cz * CHUNK_SIZE;

  const chunkLakes = getLakesNearBounds(
    worldOriginX - 4,
    worldOriginX + CHUNK_SIZE + 4,
    worldOriginZ - 4,
    worldOriginZ + CHUNK_SIZE + 4,
    seedHash,
    sampleBaseHeightOnly,
  );

  const chunkRuins = getMagicRuinsNearBounds(
    worldOriginX - RUIN_PROP_CLEARING_RADIUS,
    worldOriginX + CHUNK_SIZE + RUIN_PROP_CLEARING_RADIUS,
    worldOriginZ - RUIN_PROP_CLEARING_RADIUS,
    worldOriginZ + CHUNK_SIZE + RUIN_PROP_CLEARING_RADIUS,
    seedHash,
  );

  const rockSeed = mix32(seedHash ^ 0x6c8e9cf5);
  const clusterSeed = mix32(seedHash ^ 0x2f6e2b1d);
  const baseId = mix32((cx * 83492791) ^ (cz * 2971215073) ^ rockSeed);
  let nextIdx = 1;

  // Jittered 9.5 m lattice with organic outcrop clustering
  const step = 9.5;
  const cols = Math.floor(CHUNK_SIZE / step);

  for (let gz = 0; gz < cols; gz++) {
    for (let gx = 0; gx < cols; gx++) {
      const gxGlobal = cx * cols + gx;
      const gzGlobal = cz * cols + gz;

      const jx = hash2D(gxGlobal, gzGlobal, rockSeed + 17);
      const jz = hash2D(gxGlobal, gzGlobal, rockSeed + 31);
      const lx = gx * step + (0.12 + jx * 0.76) * step;
      const lz = gz * step + (0.12 + jz * 0.76) * step;
      if (lx < 1.2 || lx > CHUNK_SIZE - 1.2 || lz < 1.2 || lz > CHUNK_SIZE - 1.2) continue;

      const wx = worldOriginX + lx;
      const wz = worldOriginZ + lz;
      if (chunkRuins.length > 0) {
        let insideRuin = false;
        const rSq = RUIN_PROP_CLEARING_RADIUS * RUIN_PROP_CLEARING_RADIUS;
        for (let i = 0; i < chunkRuins.length; i++) {
          const dx = wx - chunkRuins[i].x;
          const dz = wz - chunkRuins[i].z;
          if (dx * dx + dz * dz < rSq) {
            insideRuin = true;
            break;
          }
        }
        if (insideRuin) continue;
      }
      const sample = sampleTerrainFull(wx, wz, seedHash, chunkLakes);
      if (sample.inLake || sample.height < SEA_LEVEL + 0.35) continue;

      const slope = sampleSlope(wx, wz, seedHash, 2.5, chunkLakes);
      if (slope > 0.42) continue;

      const bw = sampleBiomes(wx, wz, sample.height, slope, seedHash);
      const outcrop = fbm2D(wx * 0.019 + 4.3, wz * 0.019 - 9.1, clusterSeed, 2, 2.0, 0.5) * 0.5 + 0.5;

      // Mountains & deserts feature slightly richer stone density
      const biomeBonus = bw.mountain * 0.14 + bw.desert * 0.08 + bw.snow * 0.06;
      const spawnThreshold = 0.22 + outcrop * 0.34 + biomeBonus;
      const roll = hash2D(gxGlobal, gzGlobal, rockSeed + 47);
      if (roll > spawnThreshold) continue;

      // Determine size tier: small cobble, medium fieldstone, or large boulder
      const sizeRoll = hash2D(gxGlobal, gzGlobal, rockSeed + 59);
      let radius: number;
      let sizeTier: RockInstance['sizeTier'];
      if (sizeRoll < 0.42) {
        sizeTier = 'small';
        radius = 0.28 + hash2D(gxGlobal, gzGlobal, rockSeed + 71) * 0.22;
      } else if (sizeRoll < 0.80) {
        sizeTier = 'medium';
        radius = 0.55 + hash2D(gxGlobal, gzGlobal, rockSeed + 71) * 0.40;
      } else {
        sizeTier = 'large';
        radius = 1.05 + hash2D(gxGlobal, gzGlobal, rockSeed + 71) * 0.85;
      }

      const stretchX = 0.84 + hash2D(gxGlobal, gzGlobal, rockSeed + 83) * 0.38;
      const stretchY = 0.62 + hash2D(gxGlobal, gzGlobal, rockSeed + 89) * 0.32;
      const stretchZ = 0.84 + hash2D(gxGlobal, gzGlobal, rockSeed + 97) * 0.38;
      const variation = Math.floor(hash2D(gxGlobal, gzGlobal, rockSeed + 101) * ROCK_VARIATIONS) as 0 | 1 | 2 | 3;

      // Blend rock color smoothly across biome weights matching the ground beneath
      const pick = hash2D(gxGlobal, gzGlobal, rockSeed + 107) < 0.5 ? 0 : hash2D(gxGlobal, gzGlobal, rockSeed + 109) < 0.65 ? 1 : 2;
      _colForest.set(BIOME_ROCK_PALETTES.forest[pick]);
      _colDesert.set(BIOME_ROCK_PALETTES.desert[pick]);
      _colMtn.set(BIOME_ROCK_PALETTES.mountain[pick]);
      _colSnow.set(BIOME_ROCK_PALETTES.snow[pick]);

      _tmpColorA.setRGB(
        _colForest.r * bw.forest + _colDesert.r * bw.desert + _colMtn.r * bw.mountain + _colSnow.r * bw.snow,
        _colForest.g * bw.forest + _colDesert.g * bw.desert + _colMtn.g * bw.mountain + _colSnow.g * bw.snow,
        _colForest.b * bw.forest + _colDesert.b * bw.desert + _colMtn.b * bw.mountain + _colSnow.b * bw.snow,
      );
      // Slight per-stone shade variance for organic variety
      const lum = 0.90 + hash2D(gxGlobal, gzGlobal, rockSeed + 113) * 0.20;
      _tmpColorB.copy(_tmpColorA).multiplyScalar(lum);

      // Slight vertical embedding prevents floating edges on hillsides
      const y = sample.height + radius * stretchY * 0.22 - radius * 0.14;

      rocks.push({
        id: (baseId ^ (nextIdx++ * 2654435761)) >>> 0,
        variation,
        biome: bw.dominant,
        x: wx,
        y,
        z: wz,
        radius: radius * Math.max(stretchX, stretchZ) * 0.92,
        scaleX: radius * stretchX,
        scaleY: radius * stretchY,
        scaleZ: radius * stretchZ,
        rotX: (hash2D(gxGlobal, gzGlobal, rockSeed + 127) - 0.5) * 0.24,
        rotY: hash2D(gxGlobal, gzGlobal, rockSeed + 131) * Math.PI * 2,
        rotZ: (hash2D(gxGlobal, gzGlobal, rockSeed + 137) - 0.5) * 0.24,
        colorHex: `#${_tmpColorB.getHexString()}`,
        sizeTier,
      });
    }
  }

  return { cx, cz, rocks };
}

const _mat4 = new THREE.Matrix4();
const _pos = new THREE.Vector3();
const _euler = new THREE.Euler();
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const _color = new THREE.Color();
const _frustum = new THREE.Frustum();
const _projScreen = new THREE.Matrix4();
const _chunkSphere = new THREE.Sphere();
const _camDir = new THREE.Vector3();

/**
 * Chunked, deterministic, instanced procedural stone/boulder renderer
 * with biome-matched palettes, solid collision lookup, and raycast queries.
 */
export class RockRenderer {
  private readonly scene: THREE.Scene;
  private readonly isMobile: boolean;
  private readonly loadRadius: number;
  private readonly grainTex: THREE.CanvasTexture;
  private readonly bumpTex: THREE.CanvasTexture;
  private readonly material: THREE.MeshStandardMaterial;
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly meshes: THREE.InstancedMesh[] = [];
  private readonly capacities: number;
  private readonly counts: number[] = new Array(ROCK_VARIATIONS).fill(0);

  private readonly chunks = new Map<string, ChunkRocksState>();
  private readonly buildQueue: Array<{ cx: number; cz: number; key: string; distSq: number }> = [];
  private readonly queuedKeys = new Set<string>();

  private seedHash: number;
  private lastCenterCx = Number.NaN;
  private lastCenterCz = Number.NaN;
  private lastPackCamX = Number.NaN;
  private lastPackCamZ = Number.NaN;
  private lastPackDirX = 0;
  private lastPackDirZ = 0;
  private lastOriginX = 0;
  private lastOriginZ = 0;
  private packsDirty = true;
  private removedFilter: ((rockId: number) => boolean) | null = null;
  private readonly cullDist: number;

  constructor(
    scene: THREE.Scene,
    seedHash: number,
    loadRadius: number,
    isMobile: boolean,
  ) {
    this.scene = scene;
    this.seedHash = seedHash;
    this.loadRadius = loadRadius;
    this.isMobile = isMobile;
    this.cullDist = isMobile ? 165 : 250;
    this.capacities = isMobile ? 320 : 520;

    const texSet = makeRockGrainTexture();
    this.grainTex = texSet.map;
    this.bumpTex = texSet.bumpMap;
    this.material = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: this.grainTex,
      bumpMap: this.bumpTex,
      bumpScale: 0.032,
      vertexColors: true,
      roughness: 0.88,
      metalness: 0.02,
      flatShading: false,
    });

    const white = new THREE.Color(1, 1, 1);
    for (let v = 0; v < ROCK_VARIATIONS; v++) {
      const geo = buildBoulderGeometry(v);
      this.geometries.push(geo);
      const mesh = new THREE.InstancedMesh(geo, this.material, this.capacities);
      mesh.count = 0;
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      for (let i = 0; i < this.capacities; i++) {
        mesh.setColorAt(i, white);
      }
      this.scene.add(mesh);
      this.meshes.push(mesh);
    }
  }

  public setRemovedRockFilter(fn: (rockId: number) => boolean): void {
    this.removedFilter = fn;
    this.packsDirty = true;
  }

  public markDirty(): void {
    this.packsDirty = true;
  }

  public resetSeed(seedHash: number): void {
    this.seedHash = seedHash;
    this.chunks.clear();
    this.buildQueue.length = 0;
    this.queuedKeys.clear();
    this.lastCenterCx = Number.NaN;
    this.lastCenterCz = Number.NaN;
    this.packsDirty = true;
    for (const m of this.meshes) {
      m.count = 0;
      m.visible = false;
    }
  }

  public getRockById(rockId: number): RockInstance | null {
    for (const chunk of this.chunks.values()) {
      for (let i = 0; i < chunk.rocks.length; i++) {
        if (chunk.rocks[i].id === rockId) return chunk.rocks[i];
      }
    }
    return null;
  }

  public getRocksInRadius(gx: number, gz: number, radius: number, out: RockInstance[]): number {
    let count = 0;
    const minCx = Math.floor((gx - radius - 2.5) / CHUNK_SIZE);
    const maxCx = Math.floor((gx + radius + 2.5) / CHUNK_SIZE);
    const minCz = Math.floor((gz - radius - 2.5) / CHUNK_SIZE);
    const maxCz = Math.floor((gz + radius + 2.5) / CHUNK_SIZE);
    const rf = this.removedFilter;

    for (let cz = minCz; cz <= maxCz; cz++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const chunk = this.chunks.get(chunkKey(cx, cz));
        if (!chunk) continue;
        const arr = chunk.rocks;
        for (let i = 0; i < arr.length; i++) {
          const r = arr[i];
          if (rf && rf(r.id)) continue;
          const dx = r.x - gx;
          const dz = r.z - gz;
          const reach = radius + r.radius;
          if (dx * dx + dz * dz > reach * reach) continue;
          if (count < out.length) out[count] = r;
          else out.push(r);
          count++;
        }
      }
    }
    return count;
  }

  /**
   * Append solid medium/large stone colliders into `out` starting at `offset`.
   */
  public appendColliders(
    gx: number,
    gz: number,
    radius: number,
    out: SolidCollider[],
    offset: number,
  ): number {
    let count = offset;
    const minCx = Math.floor((gx - radius - 2.5) / CHUNK_SIZE);
    const maxCx = Math.floor((gx + radius + 2.5) / CHUNK_SIZE);
    const minCz = Math.floor((gz - radius - 2.5) / CHUNK_SIZE);
    const maxCz = Math.floor((gz + radius + 2.5) / CHUNK_SIZE);
    const rf = this.removedFilter;

    for (let cz = minCz; cz <= maxCz; cz++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const chunk = this.chunks.get(chunkKey(cx, cz));
        if (!chunk) continue;
        const arr = chunk.rocks;
        for (let i = 0; i < arr.length; i++) {
          const r = arr[i];
          if (r.sizeTier === 'small' && r.radius < 0.42) continue;
          if (rf && rf(r.id)) continue;
          const dx = r.x - gx;
          const dz = r.z - gz;
          const sumR = radius + r.radius * 0.92;
          if (dx * dx + dz * dz > sumR * sumR) continue;
          const colH = r.scaleY * 1.48;
          const baseY = r.y - r.scaleY * 0.65;
          if (count < out.length) {
            const slot = out[count];
            slot.x = r.x;
            slot.z = r.z;
            slot.baseY = baseY;
            slot.height = colH;
            slot.radius = r.radius * 0.90;
            slot.kind = 'rock';
          } else {
            out.push({
              x: r.x,
              z: r.z,
              baseY,
              height: colH,
              radius: r.radius * 0.90,
              kind: 'rock',
            });
          }
          count++;
        }
      }
    }
    return count;
  }

  /**
   * Return the highest standable boulder top surface Y at global `(gx, gz)` if the
   * player's feet can step/land on top of it; otherwise returns null.
   */
  public getTopSurfaceY(gx: number, gz: number, feetY: number): number | null {
    const minCx = Math.floor((gx - 4.0) / CHUNK_SIZE);
    const maxCx = Math.floor((gx + 4.0) / CHUNK_SIZE);
    const minCz = Math.floor((gz - 4.0) / CHUNK_SIZE);
    const maxCz = Math.floor((gz + 4.0) / CHUNK_SIZE);
    const rf = this.removedFilter;
    let bestY: number | null = null;

    for (let cz = minCz; cz <= maxCz; cz++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const chunk = this.chunks.get(chunkKey(cx, cz));
        if (!chunk) continue;
        const arr = chunk.rocks;
        for (let i = 0; i < arr.length; i++) {
          const r = arr[i];
          if (r.sizeTier === 'small') continue;
          if (rf && rf(r.id)) continue;

          const standR = r.radius * 0.96;
          const dx = gx - r.x;
          const dz = gz - r.z;
          const dSq = dx * dx + dz * dz;
          if (dSq > standR * standR) continue;

          // Match gently flattened top crown of buildBoulderGeometry (max top ≈ 0.81 * scaleY)
          const u = Math.sqrt(dSq) / standR;
          const dome = Math.sqrt(Math.max(0.18, 1 - u * u * 0.72));
          const topY = r.y + r.scaleY * 0.80 * dome;

          // Allow standing/stepping onto the stone when feet are near or above its upper crown
          if (feetY >= topY - 0.65) {
            if (bestY === null || topY > bestY) {
              bestY = topY;
            }
          }
        }
      }
    }
    return bestY;
  }

  public update(
    camera: THREE.PerspectiveCamera,
    playerGX: number,
    playerGZ: number,
    originX: number,
    originZ: number,
  ): void {
    const centerCx = Math.floor(playerGX / CHUNK_SIZE);
    const centerCz = Math.floor(playerGZ / CHUNK_SIZE);

    if (centerCx !== this.lastCenterCx || centerCz !== this.lastCenterCz) {
      this.lastCenterCx = centerCx;
      this.lastCenterCz = centerCz;
      const rad = Math.min(this.loadRadius, this.isMobile ? 2 : 3);

      for (const [k, st] of this.chunks) {
        if (Math.max(Math.abs(st.cx - centerCx), Math.abs(st.cz - centerCz)) > rad + 1) {
          this.chunks.delete(k);
          this.packsDirty = true;
        }
      }

      for (let i = this.buildQueue.length - 1; i >= 0; i--) {
        const q = this.buildQueue[i];
        const dx = Math.abs(q.cx - centerCx);
        const dz = Math.abs(q.cz - centerCz);
        if (Math.max(dx, dz) > rad) {
          this.queuedKeys.delete(q.key);
          this.buildQueue.splice(i, 1);
        } else {
          q.distSq = dx * dx + dz * dz;
        }
      }

      for (let dz = -rad; dz <= rad; dz++) {
        for (let dx = -rad; dx <= rad; dx++) {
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
      this.chunks.set(next.key, generateChunkRocks(next.cx, next.cz, this.seedHash));
      this.packsDirty = true;
    }

    camera.getWorldDirection(_camDir);
    const camMoved =
      Number.isNaN(this.lastPackCamX) ||
      Math.hypot(camera.position.x + originX - this.lastPackCamX, camera.position.z + originZ - this.lastPackCamZ) > 3.0;
    const camTurned = _camDir.x * this.lastPackDirX + _camDir.z * this.lastPackDirZ < 0.985;
    const originChanged = originX !== this.lastOriginX || originZ !== this.lastOriginZ;

    if (this.packsDirty || camMoved || camTurned || originChanged) {
      this.repack(camera, originX, originZ);
      this.lastPackCamX = camera.position.x + originX;
      this.lastPackCamZ = camera.position.z + originZ;
      this.lastPackDirX = _camDir.x;
      this.lastPackDirZ = _camDir.z;
      this.lastOriginX = originX;
      this.lastOriginZ = originZ;
      this.packsDirty = false;
    }
  }

  private repack(camera: THREE.PerspectiveCamera, originX: number, originZ: number): void {
    for (let v = 0; v < ROCK_VARIATIONS; v++) {
      this.counts[v] = 0;
    }

    camera.updateMatrixWorld();
    _projScreen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    _frustum.setFromProjectionMatrix(_projScreen);

    const camGX = camera.position.x + originX;
    const camGZ = camera.position.z + originZ;
    const cullSq = this.cullDist * this.cullDist;
    const rf = this.removedFilter;

    for (const chunk of this.chunks.values()) {
      _chunkSphere.center.set(
        (chunk.cx + 0.5) * CHUNK_SIZE - originX,
        38,
        (chunk.cz + 0.5) * CHUNK_SIZE - originZ,
      );
      _chunkSphere.radius = 155;
      if (!_frustum.intersectsSphere(_chunkSphere)) continue;

      const arr = chunk.rocks;
      for (let i = 0; i < arr.length; i++) {
        const r = arr[i];
        if (rf && rf(r.id)) continue;
        const dx = r.x - camGX;
        const dz = r.z - camGZ;
        if (dx * dx + dz * dz > cullSq) continue;

        const v = r.variation;
        const idx = this.counts[v];
        if (idx >= this.capacities) continue;

        _pos.set(r.x - originX, r.y, r.z - originZ);
        _euler.set(r.rotX, r.rotY, r.rotZ, 'YXZ');
        _quat.setFromEuler(_euler);
        _scale.set(r.scaleX, r.scaleY, r.scaleZ);
        _mat4.compose(_pos, _quat, _scale);

        this.meshes[v].setMatrixAt(idx, _mat4);
        _color.set(r.colorHex);
        this.meshes[v].setColorAt(idx, _color);
        this.counts[v]++;
      }
    }

    for (let v = 0; v < ROCK_VARIATIONS; v++) {
      const m = this.meshes[v];
      m.count = this.counts[v];
      m.visible = m.count > 0;
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
  }

  public dispose(): void {
    for (const m of this.meshes) this.scene.remove(m);
    for (const g of this.geometries) g.dispose();
    this.material.dispose();
    this.grainTex.dispose();
    this.bumpTex.dispose();
    this.chunks.clear();
  }
}
