import { computeFacetColor, getLodLinearColor, RgbColor } from './biomes';
import { getLakesNearBounds, lakeNormalizedDist } from './lakes';
import { hash2D, mix32 } from './noise';
import { sampleBaseHeightOnly, sampleTerrainFull } from './terrainMath';
import {
  CHUNK_SIZE,
  ChunkBuildRequest,
  ChunkBuildResult,
  LOD_SPACINGS,
  SEA_LEVEL,
  WaterMeshPayload,
} from './types';

function writeVertex(
  pos: Float32Array,
  norm: Float32Array,
  col: Float32Array,
  lodCol: Float32Array,
  vIdx: number,
  x: number,
  y: number,
  z: number,
  nx: number,
  ny: number,
  nz: number,
  c: RgbColor,
  lc: RgbColor,
): void {
  const o = vIdx * 3;
  pos[o] = x;
  pos[o + 1] = y;
  pos[o + 2] = z;
  norm[o] = nx;
  norm[o + 1] = ny;
  norm[o + 2] = nz;
  col[o] = c.r;
  col[o + 1] = c.g;
  col[o + 2] = c.b;
  lodCol[o] = lc.r;
  lodCol[o + 1] = lc.g;
  lodCol[o + 2] = lc.b;
}

/**
 * Pure CPU chunk geometry builder (safe inside Web Workers).
 * Produces:
 *  - Non-indexed flat-shaded terrain BufferGeometry arrays with crisp facet normals & colors
 *  - Vertical border skirts along all 4 chunk edges to hide cracks between LOD tiers
 *  - Optional ocean water mesh (when any corner/cell drops below sea level + wave margin)
 *  - Optional inland lake water meshes clipped to each lake basin at its fixed waterLevel
 */
export function buildChunkPayload(req: ChunkBuildRequest): ChunkBuildResult {
  const { id, seedHash, cx, cz, lod } = req;
  const step = LOD_SPACINGS[lod];
  const segs = CHUNK_SIZE / step; // 64, 32, 16, or 8
  const gridW = segs + 1;

  const worldOriginX = cx * CHUNK_SIZE;
  const worldOriginZ = cz * CHUNK_SIZE;

  // Query all active inland lakes near this chunk once for speed and guaranteed consistency
  const lakes = getLakesNearBounds(
    worldOriginX,
    worldOriginX + CHUNK_SIZE,
    worldOriginZ,
    worldOriginZ + CHUNK_SIZE,
    seedHash,
    sampleBaseHeightOnly,
  );

  const vertCount = gridW * gridW;
  const heights = new Float32Array(vertCount);
  const inLakeArr = new Uint8Array(vertCount);
  const lakeWaterArr = new Float32Array(vertCount);
  const shoreArr = new Float32Array(vertCount);

  let minY = Infinity;
  let maxY = -Infinity;
  let hasOcean = false;

  for (let gz = 0; gz < gridW; gz++) {
    const wz = worldOriginZ + gz * step;
    for (let gx = 0; gx < gridW; gx++) {
      const wx = worldOriginX + gx * step;
      const idx = gz * gridW + gx;
      const s = sampleTerrainFull(wx, wz, seedHash, lakes);
      heights[idx] = s.height;
      inLakeArr[idx] = s.inLake ? 1 : 0;
      lakeWaterArr[idx] = s.lakeWaterLevel ?? -9999;
      shoreArr[idx] = s.shoreFactor;

      if (s.height < minY) minY = s.height;
      if (s.height > maxY) maxY = s.height;
      if (s.height < SEA_LEVEL + 0.85) hasOcean = true;
    }
  }

  // Terrain triangles: 2 per quad + 2 per skirt edge segment on all 4 sides
  const surfaceTriCount = segs * segs * 2;
  const skirtTriCount = segs * 4 * 2;
  const totalTriCount = surfaceTriCount + skirtTriCount;
  const totalVerts = totalTriCount * 3;

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const colors = new Float32Array(totalVerts * 3);
  const lodColors = new Float32Array(totalVerts * 3);

  const baseLodColor = getLodLinearColor(lod);
  const facetColor: RgbColor = { r: 0, g: 0, b: 0 };
  const lodFacetColor: RgbColor = { r: 0, g: 0, b: 0 };
  const skirtColor: RgbColor = { r: 0, g: 0, b: 0 };
  const skirtSeed = mix32(seedHash ^ 0x55aa33cc);
  const skirtDepth = Math.max(10, step * 1.6);

  let vCursor = 0;

  const emitTri = (
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    cxp: number, cyp: number, czp: number,
    inLake: boolean,
    lakeWaterLevel: number | null,
    shoreFactor: number,
    isSkirt: boolean,
  ): void => {
    const ux = bx - ax;
    const uy = by - ay;
    const uz = bz - az;
    const vx = cxp - ax;
    const vy = vyOf(cyp, ay);
    const vz = czp - az;

    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len;
    ny /= len;
    nz /= len;

    const midX = worldOriginX + (ax + bx + cxp) / 3;
    const midY = (ay + by + cyp) / 3;
    const midZ = worldOriginZ + (az + bz + czp) / 3;

    if (isSkirt) {
      // Darken skirt slightly so edges look solid and grounded even at extreme angles
      computeFacetColor(midX, midY, midZ, 0, 1, 0, seedHash, inLake, lakeWaterLevel, shoreFactor, skirtColor);
      facetColor.r = skirtColor.r * 0.85;
      facetColor.g = skirtColor.g * 0.85;
      facetColor.b = skirtColor.b * 0.85;
      lodFacetColor.r = baseLodColor.r * 0.72;
      lodFacetColor.g = baseLodColor.g * 0.72;
      lodFacetColor.b = baseLodColor.b * 0.72;
    } else {
      computeFacetColor(midX, midY, midZ, nx, ny, nz, seedHash, inLake, lakeWaterLevel, shoreFactor, facetColor);
      const lJitter = 0.88 + hash2D(Math.floor(midX * 0.5), Math.floor(midZ * 0.5), skirtSeed) * 0.24;
      lodFacetColor.r = baseLodColor.r * lJitter;
      lodFacetColor.g = baseLodColor.g * lJitter;
      lodFacetColor.b = baseLodColor.b * lJitter;
    }

    writeVertex(positions, normals, colors, lodColors, vCursor++, ax, ay, az, nx, ny, nz, facetColor, lodFacetColor);
    writeVertex(positions, normals, colors, lodColors, vCursor++, bx, by, bz, nx, ny, nz, facetColor, lodFacetColor);
    writeVertex(positions, normals, colors, lodColors, vCursor++, cxp, cyp, czp, nx, ny, nz, facetColor, lodFacetColor);
  };

  // Surface quads with deterministic diagonal alternation to avoid directional ridge artifacts
  for (let gz = 0; gz < segs; gz++) {
    const z0 = gz * step;
    const z1 = z0 + step;
    for (let gx = 0; gx < segs; gx++) {
      const x0 = gx * step;
      const x1 = x0 + step;

      const i00 = gz * gridW + gx;
      const i10 = i00 + 1;
      const i01 = i00 + gridW;
      const i11 = i01 + 1;

      const y00 = heights[i00];
      const y10 = heights[i10];
      const y01 = heights[i01];
      const y11 = heights[i11];

      const lakeFlag = (inLakeArr[i00] | inLakeArr[i10] | inLakeArr[i01] | inLakeArr[i11]) === 1;
      const lakeWL = lakeFlag
        ? Math.max(lakeWaterArr[i00], lakeWaterArr[i10], lakeWaterArr[i01], lakeWaterArr[i11])
        : null;
      const shore = Math.max(shoreArr[i00], shoreArr[i10], shoreArr[i01], shoreArr[i11]);

      // Deterministic diagonal flip breaks artificial quad grid sheen for crisp organic facets
      const flip = ((Math.floor((worldOriginX + x0) / step) + Math.floor((worldOriginZ + z0) / step)) & 1) === 1;

      if (flip) {
        // CCW winding facing +Y
        emitTri(x0, y00, z0, x0, y01, z1, x1, y10, z0, lakeFlag, lakeWL, shore, false);
        emitTri(x1, y10, z0, x0, y01, z1, x1, y11, z1, lakeFlag, lakeWL, shore, false);
      } else {
        emitTri(x0, y00, z0, x0, y01, z1, x1, y11, z1, lakeFlag, lakeWL, shore, false);
        emitTri(x0, y00, z0, x1, y11, z1, x1, y10, z0, lakeFlag, lakeWL, shore, false);
      }
    }
  }

  // Border skirts (drop downward around all 4 edges to hide cracks between mismatched LOD chunks)
  // North edge (z = 0, facing -Z)
  for (let gx = 0; gx < segs; gx++) {
    const x0 = gx * step;
    const x1 = x0 + step;
    const i0 = gx;
    const i1 = gx + 1;
    const y0 = heights[i0];
    const y1 = heights[i1];
    const by0 = y0 - skirtDepth;
    const by1 = y1 - skirtDepth;
    const lakeF = (inLakeArr[i0] | inLakeArr[i1]) === 1;
    const lakeWL = lakeF ? Math.max(lakeWaterArr[i0], lakeWaterArr[i1]) : null;
    const shore = Math.max(shoreArr[i0], shoreArr[i1]);
    emitTri(x0, y0, 0, x1, y1, 0, x1, by1, 0, lakeF, lakeWL, shore, true);
    emitTri(x0, y0, 0, x1, by1, 0, x0, by0, 0, lakeF, lakeWL, shore, true);
  }
  // South edge (z = CHUNK_SIZE, facing +Z)
  for (let gx = 0; gx < segs; gx++) {
    const x0 = gx * step;
    const x1 = x0 + step;
    const i0 = segs * gridW + gx;
    const i1 = i0 + 1;
    const y0 = heights[i0];
    const y1 = heights[i1];
    const by0 = y0 - skirtDepth;
    const by1 = y1 - skirtDepth;
    const lakeF = (inLakeArr[i0] | inLakeArr[i1]) === 1;
    const lakeWL = lakeF ? Math.max(lakeWaterArr[i0], lakeWaterArr[i1]) : null;
    const shore = Math.max(shoreArr[i0], shoreArr[i1]);
    emitTri(x0, y0, CHUNK_SIZE, x0, by0, CHUNK_SIZE, x1, by1, CHUNK_SIZE, lakeF, lakeWL, shore, true);
    emitTri(x0, y0, CHUNK_SIZE, x1, by1, CHUNK_SIZE, x1, y1, CHUNK_SIZE, lakeF, lakeWL, shore, true);
  }
  // West edge (x = 0, facing -X)
  for (let gz = 0; gz < segs; gz++) {
    const z0 = gz * step;
    const z1 = z0 + step;
    const i0 = gz * gridW;
    const i1 = (gz + 1) * gridW;
    const y0 = heights[i0];
    const y1 = heights[i1];
    const by0 = y0 - skirtDepth;
    const by1 = y1 - skirtDepth;
    const lakeF = (inLakeArr[i0] | inLakeArr[i1]) === 1;
    const lakeWL = lakeF ? Math.max(lakeWaterArr[i0], lakeWaterArr[i1]) : null;
    const shore = Math.max(shoreArr[i0], shoreArr[i1]);
    emitTri(0, y0, z0, 0, by0, z0, 0, by1, z1, lakeF, lakeWL, shore, true);
    emitTri(0, y0, z0, 0, by1, z1, 0, y1, z1, lakeF, lakeWL, shore, true);
  }
  // East edge (x = CHUNK_SIZE, facing +X)
  for (let gz = 0; gz < segs; gz++) {
    const z0 = gz * step;
    const z1 = z0 + step;
    const i0 = gz * gridW + segs;
    const i1 = (gz + 1) * gridW + segs;
    const y0 = heights[i0];
    const y1 = heights[i1];
    const by0 = y0 - skirtDepth;
    const by1 = y1 - skirtDepth;
    const lakeF = (inLakeArr[i0] | inLakeArr[i1]) === 1;
    const lakeWL = lakeF ? Math.max(lakeWaterArr[i0], lakeWaterArr[i1]) : null;
    const shore = Math.max(shoreArr[i0], shoreArr[i1]);
    emitTri(CHUNK_SIZE, y0, z0, CHUNK_SIZE, y1, z1, CHUNK_SIZE, by1, z1, lakeF, lakeWL, shore, true);
    emitTri(CHUNK_SIZE, y0, z0, CHUNK_SIZE, by1, z1, CHUNK_SIZE, by0, z0, lakeF, lakeWL, shore, true);
  }

  // Water meshes: ocean at SEA_LEVEL + inland lakes at each basin's fixed waterLevel
  const waterMeshes: WaterMeshPayload[] = [];
  const wStep = Math.max(4, step);
  const wSegs = CHUNK_SIZE / wStep;
  const wStride = wStep / step;

  if (hasOcean) {
    const oceanMesh = buildWaterPlaneForLevel(
      heights,
      gridW,
      wSegs,
      wStep,
      wStride,
      SEA_LEVEL,
      0,
      null,
      worldOriginX,
      worldOriginZ,
    );
    if (oceanMesh) waterMeshes.push(oceanMesh);
  }

  for (let li = 0; li < lakes.length; li++) {
    const lake = lakes[li];
    const lakeMesh = buildWaterPlaneForLevel(
      heights,
      gridW,
      wSegs,
      wStep,
      wStride,
      lake.waterLevel,
      1,
      (wx, wz) => lakeNormalizedDist(lake, wx, wz) < 1.12,
      worldOriginX,
      worldOriginZ,
    );
    if (lakeMesh) waterMeshes.push(lakeMesh);
  }

  return {
    id,
    cx,
    cz,
    lod,
    positions,
    normals,
    colors,
    lodColors,
    minY,
    maxY,
    waterMeshes,
  };
}

function vyOf(cyp: number, ay: number): number {
  return cyp - ay;
}

function buildWaterPlaneForLevel(
  heights: Float32Array,
  gridW: number,
  wSegs: number,
  wStep: number,
  wStride: number,
  waterLevel: number,
  kind: 0 | 1,
  footprintTest: ((wx: number, wz: number) => boolean) | null,
  worldOriginX: number,
  worldOriginZ: number,
): WaterMeshPayload | null {
  const posList: number[] = [];
  const depList: number[] = [];

  for (let gz = 0; gz < wSegs; gz++) {
    const z0 = gz * wStep;
    const z1 = z0 + wStep;
    const hz0 = gz * wStride;
    const hz1 = (gz + 1) * wStride;

    for (let gx = 0; gx < wSegs; gx++) {
      const x0 = gx * wStep;
      const x1 = x0 + wStep;
      const hx0 = gx * wStride;
      const hx1 = (gx + 1) * wStride;

      const d00 = waterLevel - heights[hz0 * gridW + hx0];
      const d10 = waterLevel - heights[hz0 * gridW + hx1];
      const d01 = waterLevel - heights[hz1 * gridW + hx0];
      const d11 = waterLevel - heights[hz1 * gridW + hx1];

      // Include a slight negative margin so water intersects shorelines cleanly without gaps
      if (d00 < -2.4 && d10 < -2.4 && d01 < -2.4 && d11 < -2.4) continue;

      if (footprintTest) {
        const cx = worldOriginX + x0 + wStep * 0.5;
        const cz = worldOriginZ + z0 + wStep * 0.5;
        if (!footprintTest(cx, cz)) continue;
      }

      // Quad -> 2 triangles (CCW facing +Y)
      posList.push(
        x0, waterLevel, z0,
        x0, waterLevel, z1,
        x1, waterLevel, z1,

        x0, waterLevel, z0,
        x1, waterLevel, z1,
        x1, waterLevel, z0,
      );
      depList.push(
        d00, d01, d11,
        d00, d11, d10,
      );
    }
  }

  if (posList.length === 0) return null;

  const positions = new Float32Array(posList);
  const depths = new Float32Array(depList);
  const normals = new Float32Array(posList.length);
  for (let i = 1; i < normals.length; i += 3) {
    normals[i] = 1;
  }

  return { positions, normals, depths, kind, waterLevel };
}
