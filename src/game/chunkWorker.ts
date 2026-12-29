import { buildChunkPayload } from './meshBuilder';
import type { ChunkBuildRequest, ChunkBuildResult } from './types';

export interface ChunkWorkerErrorPayload {
  id: number;
  cx: number;
  cz: number;
  lod: number;
  error: string;
}

const workerScope = self as unknown as {
  onmessage: ((event: MessageEvent<ChunkBuildRequest>) => void) | null;
  postMessage: (message: ChunkBuildResult | ChunkWorkerErrorPayload, transfer?: Transferable[]) => void;
};

workerScope.onmessage = (event: MessageEvent<ChunkBuildRequest>) => {
  const req = event.data;
  try {
    const result = buildChunkPayload(req);
    const transfers: Transferable[] = [
      result.positions.buffer as ArrayBuffer,
      result.normals.buffer as ArrayBuffer,
      result.colors.buffer as ArrayBuffer,
      result.lodColors.buffer as ArrayBuffer,
      result.uvs.buffer as ArrayBuffer,
      result.indices.buffer as ArrayBuffer,
    ];
    for (let i = 0; i < result.waterMeshes.length; i++) {
      const wm = result.waterMeshes[i];
      transfers.push(
        wm.positions.buffer as ArrayBuffer,
        wm.normals.buffer as ArrayBuffer,
        wm.depths.buffer as ArrayBuffer,
      );
    }
    workerScope.postMessage(result, transfers);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    workerScope.postMessage({
      id: req.id,
      cx: req.cx,
      cz: req.cz,
      lod: req.lod,
      error: msg,
    });
  }
};
