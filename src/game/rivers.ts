/**
 * Reserved module for future river generation.
 *
 * Future updates will compute watershed flow accumulation, meandering splines,
 * valley carving offsets, and downstream water surface elevations here.
 * Keeping this module decoupled lets terrainMath, meshBuilder, and water stay ready
 * without coupling river logic prematurely.
 */

export interface RiverSample {
  /** Negative height delta to carve into base terrain (0 when no river). */
  carveDepth: number;
  /** Water surface elevation at this coordinate, or null if not inside a river channel. */
  waterLevel: number | null;
  /** Flow direction vector (XZ), unit length when active. */
  flowX: number;
  flowZ: number;
  /** 0..1 proximity mask for lush riparian biome coloring and future vegetation. */
  bankMoisture: number;
}

const EMPTY_RIVER_SAMPLE: RiverSample = {
  carveDepth: 0,
  waterLevel: null,
  flowX: 0,
  flowZ: 0,
  bankMoisture: 0,
};

/**
 * Sample river influence at global world coordinates (x, z).
 * Currently a no-op stub returning zero carving and null waterLevel.
 */
export function sampleRiver(_x: number, _z: number, _seedHash: number): RiverSample {
  return EMPTY_RIVER_SAMPLE;
}

/** Placeholder hook for future chunk-level river ribbon geometry emission. */
export function hasRiversInChunk(
  _chunkMinX: number,
  _chunkMinZ: number,
  _chunkSize: number,
  _seedHash: number,
): boolean {
  return false;
}
