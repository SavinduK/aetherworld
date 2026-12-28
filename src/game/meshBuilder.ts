import { computeFacetColor, getLodLinearColor, RgbColor } from './biomes';
import { getLakesNearBounds, lakeNormalizedDist } from './lakes';
import { sampleBaseHeightOnly, sampleTerrainFull } from './terrainMath';
import {
  CHUNK_SIZE,
  ChunkBuildRequest,
  ChunkBuildResult,
  LOD_SPACINGS,
  SEA_LEVEL,
  WaterMeshPayload,
} from './types';

const UV_SCALE = 0.085; // ~11.8 m per seamless procedural detail tile

function writeVertex(
  pos: Float32Array,
  norm: Float32Array,
  col: Float32Array,
  lodCol: Float32Array,
  uvs: Float32Array,
  vIdx: number,
  x: number,
  y: number,
  z: number,
  nx: number,
  ny: number,
  nz: number,
  c: RgbColor,
  lc: RgbColor,
  u: number,
  v: number,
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
  const uo = vIdx * 2;
  uvs[uo] = u;
  uvs[uo + 1] = v;
}

/**
 * Pure CPU chunk geometry builder (safe inside Web Workers).
 * Produces:
 *  - Indexed shared-vertex smooth terrain BufferGeometry arrays (~5–6× fewer vertices than non-indexed)
 *  - Smooth central-difference normals (fixed global epsilon along chunk borders for zero seam creases)
 *  - Smooth world-space UVs for subtle organic grass/soil detail & bump mapping
 *  - Vertical border skirts along all 4 edges reusing top edge vertices to hide LOD cracks seamlessly
 *  - Optional ocean water mesh and inland lake water meshes clipped to each basin's fixed waterLevel
 */
export function buildChunkPayload(req: ChunkBuildRequest): ChunkBuildResult {
  const { id, seedHash, cx, cz, lod } = req;
  const step = LOD_SPACINGS[lod];
  const segs = CHUNK_SIZE / step; // 128, 64, 32, 16, or 8
  const gridW = segs + 1;

  const worldOriginX = cx * CHUNK_SIZE;
  const worldOriginZ = cz * CHUNK_SIZE;

  // Query all active inland lakes near this chunk once for speed and guaranteed consistency
  const lakes = getLakesNearBounds(
    worldOriginX - 8,
    worldOriginX + CHUNK_SIZE + 8,
    worldOriginZ - 8,
    worldOriginZ + CHUNK_SIZE + 8,
    seedHash,
    sampleBaseHeightOnly,
  );

  // Sample heights with a 1-vertex padded border so interior smooth normals need zero extra lookups
  const padW = gridW + 2;
  const padHeights = new Float32Array(padW * padW);
  const vertCount = gridW * gridW;
  const heights = new Float32Array(vertCount);
  const inLakeArr = new Uint8Array(vertCount);
  const lakeWaterArr = new Float32Array(vertCount);
  const shoreArr = new Float32Array(vertCount);

  let minY = Infinity;
  let maxY = -Infinity;
  let hasOcean = false;

  for (let pz = 0; pz < padW; pz++) {
    const gz = pz - 1;
    const wz = worldOriginZ + gz * step;
    const insideZ = gz >= 0 && gz <= segs;
    for (let px = 0; px < padW; px++) {
      const gx = px - 1;
      const wx = worldOriginX + gx * step;
      const s = sampleTerrainFull(wx, wz, seedHash, lakes);
      padHeights[pz * padW + px] = s.height;

      if (insideZ && gx >= 0 && gx <= segs) {
        const idx = gz * gridW + gx;
        heights[idx] = s.height;
        inLakeArr[idx] = s.inLake ? 1 : 0;
        lakeWaterArr[idx] = s.lakeWaterLevel ?? -9999;
        shoreArr[idx] = s.shoreFactor;

        if (s.height < minY) minY = s.height;
        if (s.height > maxY) maxY = s.height;
        if (s.height < SEA_LEVEL + 0.85) hasOcean = true;
      }
    }
  }

  // Shared vertices: surface grid + 4 rows of bottom skirt vertices (top skirt reuses surface edge verts)
  const skirtVertCount = gridW * 4;
  const totalVerts = vertCount + skirtVertCount;

  const surfaceTriCount = segs * segs * 2;
  const skirtTriCount = segs * 4 * 2;
  const totalIndices = (surfaceTriCount + skirtTriCount) * 3;

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const colors = new Float32Array(totalVerts * 3);
  const lodColors = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const indices = new Uint16Array(totalIndices);

  const baseLodColor = getLodLinearColor(lod);
  const vertColor: RgbColor = { r: 0, g: 0, b: 0 };
  const skirtLodColor: RgbColor = {
    r: baseLodColor.r * 0.78,
    g: baseLodColor.g * 0.78,
    b: baseLodColor.b * 0.78,
  };
  const skirtDepth = Math.max(10, step * 1.6);
  const borderEps = 4.0;
  const invTwoStep = 1 / (2 * step);
  const invTwoBorderEps = 1 / (2 * borderEps);

  // 1. Emit shared surface vertices with smooth analytical-style central-difference normals
  for (let gz = 0; gz < gridW; gz++) {
    const lz = gz * step;
    const wz = worldOriginZ + lz;
    const isEdgeZ = gz === 0 || gz === segs;
    const pz = gz + 1;

    for (let gx = 0; gx < gridW; gx++) {
      const lx = gx * step;
      const wx = worldOriginX + lx;
      const idx = gz * gridW + gx;
      const y = heights[idx];
      const isEdge = isEdgeZ || gx === 0 || gx === segs;

      let dhdx: number;
      let dhdz: number;
      if (isEdge) {
        // Fixed global epsilon guarantees bit-matched normals across mismatched LOD chunk edges
        const hL = sampleTerrainFull(wx - borderEps, wz, seedHash, lakes).height;
        const hR = sampleTerrainFull(wx + borderEps, wz, seedHash, lakes).height;
        const hD = sampleTerrainFull(wx, wz - borderEps, seedHash, lakes).height;
        const hU = sampleTerrainFull(wx, wz + borderEps, seedHash, lakes).height;
        dhdx = (hR - hL) * invTwoBorderEps;
        dhdz = (hU - hD) * invTwoBorderEps;
      } else {
        const px = gx + 1;
        const hL = padHeights[pz * padW + (px - 1)];
        const hR = padHeights[pz * padW + (px + 1)];
        const hD = padHeights[(pz - 1) * padW + px];
        const hU = padHeights[(pz + 1) * padW + px];
        dhdx = (hR - hL) * invTwoStep;
        dhdz = (hU - hD) * invTwoStep;
      }

      let nx = -dhdx;
      let ny = 1;
      let nz = -dhdz;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len;
      ny /= len;
      nz /= len;

      const lakeFlag = inLakeArr[idx] === 1;
      const lakeWL = lakeFlag ? lakeWaterArr[idx] : null;
      computeFacetColor(wx, y, wz, nx, ny, nz, seedHash, lakeFlag, lakeWL, shoreArr[idx], vertColor);

      writeVertex(
        positions, normals, colors, lodColors, uvs, idx,
        lx, y, lz,
        nx, ny, nz,
        vertColor, baseLodColor,
        wx * UV_SCALE, wz * UV_SCALE,
      );
    }
  }

  // 2. Emit surface triangle indices (shared vertices = silky-smooth GPU interpolation!)
  let iCursor = 0;
  for (let gz = 0; gz < segs; gz++) {
    for (let gx = 0; gx < segs; gx++) {
      const i00 = gz * gridW + gx;
      const i10 = i00 + 1;
      const i01 = i00 + gridW;
      const i11 = i01 + 1;

      const flip = ((Math.floor((worldOriginX + gx * step) / step) + Math.floor((worldOriginZ + gz * step) / step)) & 1) === 1;
      if (flip) {
        // CCW facing +Y
        indices[iCursor++] = i00;
        indices[iCursor++] = i01;
        indices[iCursor++] = i10;
        indices[iCursor++] = i10;
        indices[iCursor++] = i01;
        indices[iCursor++] = i11;
      } else {
        indices[iCursor++] = i00;
        indices[iCursor++] = i01;
        indices[iCursor++] = i11;
        indices[iCursor++] = i00;
        indices[iCursor++] = i11;
        indices[iCursor++] = i10;
      }
    }
  }

  // Helper to duplicate a surface edge vertex downward for a seamless skirt
  const writeSkirtBottom = (srcIdx: number, dstIdx: number): void => {
    const so = srcIdx * 3;
    const do3 = dstIdx * 3;
    positions[do3] = positions[so];
    positions[do3 + 1] = positions[so + 1] - skirtDepth;
    positions[do3 + 2] = positions[so + 2];
    normals[do3] = normals[so];
    normals[do3 + 1] = normals[so + 1];
    normals[do3 + 2] = normals[so + 2];
    colors[do3] = colors[so] * 0.94;
    colors[do3 + 1] = colors[so + 1] * 0.94;
    colors[do3 + 2] = colors[so + 2] * 0.94;
    lodColors[do3] = skirtLodColor.r;
    lodColors[do3 + 1] = skirtLodColor.g;
    lodColors[do3 + 2] = skirtLodColor.b;
    const suo = srcIdx * 2;
    const duo = dstIdx * 2;
    uvs[duo] = uvs[suo];
    uvs[duo + 1] = uvs[suo + 1];
  };

  // 3. Emit 4 border skirts reusing surface edge vertices at the top
  const northBase = vertCount;
  const southBase = northBase + gridW;
  const westBase = southBase + gridW;
  const eastBase = westBase + gridW;

  for (let i = 0; i < gridW; i++) {
    writeSkirtBottom(i, northBase + i);
    writeSkirtBottom(segs * gridW + i, southBase + i);
    writeSkirtBottom(i * gridW, westBase + i);
    writeSkirtBottom(i * gridW + segs, eastBase + i);
  }

  // North edge (z = 0, facing -Z)
  for (let gx = 0; gx < segs; gx++) {
    const t0 = gx;
    const t1 = gx + 1;
    const b0 = northBase + gx;
    const b1 = b0 + 1;
    indices[iCursor++] = t0;
    indices[iCursor++] = t1;
    indices[iCursor++] = b1;
    indices[iCursor++] = t0;
    indices[iCursor++] = b1;
    indices[iCursor++] = b0;
  }
  // South edge (z = CHUNK_SIZE, facing +Z)
  for (let gx = 0; gx < segs; gx++) {
    const t0 = segs * gridW + gx;
    const t1 = t0 + 1;
    const b0 = southBase + gx;
    const b1 = b0 + 1;
    indices[iCursor++] = t0;
    indices[iCursor++] = b0;
    indices[iCursor++] = b1;
    indices[iCursor++] = t0;
    indices[iCursor++] = b1;
    indices[iCursor++] = t1;
  }
  // West edge (x = 0, facing -X)
  for (let gz = 0; gz < segs; gz++) {
    const t0 = gz * gridW;
    const t1 = (gz + 1) * gridW;
    const b0 = westBase + gz;
    const b1 = b0 + 1;
    indices[iCursor++] = t0;
    indices[iCursor++] = b0;
    indices[iCursor++] = b1;
    indices[iCursor++] = t0;
    indices[iCursor++] = b1;
    indices[iCursor++] = t1;
  }
  // East edge (x = CHUNK_SIZE, facing +X)
  for (let gz = 0; gz < segs; gz++) {
    const t0 = gz * gridW + segs;
    const t1 = (gz + 1) * gridW + segs;
    const b0 = eastBase + gz;
    const b1 = b0 + 1;
    indices[iCursor++] = t0;
    indices[iCursor++] = t1;
    indices[iCursor++] = b1;
    indices[iCursor++] = t0;
    indices[iCursor++] = b1;
    indices[iCursor++] = b0;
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
    uvs,
    indices,
    minY,
    maxY,
    waterMeshes,
  };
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
