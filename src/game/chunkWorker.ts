import { buildChunkPayload } from './meshBuilder';
import { ChunkBuildRequest } from './types';

self.onmessage = (event: MessageEvent<ChunkBuildRequest>) => {
  const result = buildChunkPayload(event.data);
  const transfers: ArrayBuffer[] = [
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
  self.postMessage(result, { transfer: transfers });
};
