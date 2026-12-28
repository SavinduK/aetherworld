import * as THREE from 'three';
import {
  CHUNK_SIZE,
  ChunkBuildRequest,
  ChunkBuildResult,
  DEFAULT_LOAD_RADIUS,
  LodLevel,
} from './types';
import {
  createChunkMeshGroupFromPayload,
  disposeWaterMeshGroup,
  pickLodForDistance,
  WaterMaterialSet,
} from './water';

interface LoadedChunk {
  key: string;
  cx: number;
  cz: number;
  lod: LodLevel;
  group: THREE.Group;
  terrainMesh: THREE.Mesh;
  waterGroup: THREE.Group;
  triangles: number;
}

interface PendingJob {
  id: number;
  key: string;
  cx: number;
  cz: number;
  lod: LodLevel;
  priority: number; // squared chunk distance from player (nearest first)
}

function chunkKey(cx: number, cz: number): string {
  return `${cx},${cz}`;
}

/**
 * Manages infinite chunk streaming with:
 *  - Web Worker pool generating nearest chunks first
 *  - Adjustable load radius (default 6)
 *  - Distance-based LOD (2, 4, 8, 16 m spacing) with seamless background swaps
 *  - Explicit BufferGeometry disposal when unloading or replacing chunks
 *  - Floating-origin shifting so global coordinates stay exact without float32 jitter
 */
export class ChunkManager {
  private readonly scene: THREE.Scene;
  private readonly terrainMaterial: THREE.MeshStandardMaterial;
  private readonly waterMaterials: WaterMaterialSet;

  private readonly workers: Worker[] = [];
  private readonly busyWorkers = new Set<number>();
  private readonly workerJobId = new Map<number, number>();
  private readonly activeJobsByKey = new Map<string, { id: number; lod: LodLevel }>();
  private readonly queue: PendingJob[] = [];
  private readonly loaded = new Map<string, LoadedChunk>();

  private seedHash: number;
  private loadRadius = DEFAULT_LOAD_RADIUS;
  private readonly isMobile: boolean;
  private nextJobId = 1;
  private lastCenterCx = Number.NaN;
  private lastCenterCz = Number.NaN;
  private lodDebugView = false;

  public originX = 0;
  public originZ = 0;
  public totalTriangles = 0;

  constructor(
    scene: THREE.Scene,
    terrainMaterial: THREE.MeshStandardMaterial,
    waterMaterials: WaterMaterialSet,
    seedHash: number,
    loadRadius = DEFAULT_LOAD_RADIUS,
    isMobile = false,
  ) {
    this.scene = scene;
    this.terrainMaterial = terrainMaterial;
    this.waterMaterials = waterMaterials;
    this.seedHash = seedHash;
    this.loadRadius = loadRadius;
    this.isMobile = isMobile;

    const hw = typeof navigator !== 'undefined' ? (navigator.hardwareConcurrency || 4) : 4;
    const workerCount = Math.max(2, Math.min(4, hw - 1));

    for (let i = 0; i < workerCount; i++) {
      const worker = new Worker(new URL('./chunkWorker.ts', import.meta.url), {
        type: 'module',
      });
      const workerIndex = i;
      worker.onmessage = (event: MessageEvent<ChunkBuildResult>) => {
        this.onWorkerMessage(workerIndex, event.data);
      };
      worker.onerror = (err) => {
        console.error('[ChunkManager] worker error:', err);
        this.busyWorkers.delete(workerIndex);
        const failedId = this.workerJobId.get(workerIndex);
        this.workerJobId.delete(workerIndex);
        if (failedId !== undefined) {
          for (const [k, job] of this.activeJobsByKey) {
            if (job.id === failedId) {
              this.activeJobsByKey.delete(k);
              break;
            }
          }
        }
        this.pumpQueue();
      };
      this.workers.push(worker);
    }
  }

  public get loadedCount(): number {
    return this.loaded.size;
  }

  public get pendingCount(): number {
    return this.queue.length + this.busyWorkers.size;
  }

  public getLodCounts(): [number, number, number, number, number] {
    const counts: [number, number, number, number, number] = [0, 0, 0, 0, 0];
    for (const chunk of this.loaded.values()) {
      counts[chunk.lod]++;
    }
    return counts;
  }

  public setLodDebugView(enabled: boolean): void {
    if (this.lodDebugView === enabled) return;
    this.lodDebugView = enabled;

    for (const chunk of this.loaded.values()) {
      const geo = chunk.terrainMesh.geometry;
      const src = enabled ? geo.userData.lodColors : geo.userData.biomeColors;
      if (src instanceof Float32Array) {
        geo.setAttribute('color', new THREE.BufferAttribute(src, 3));
      }
    }
  }

  public setLoadRadius(radius: number, playerGlobalX: number, playerGlobalZ: number): void {
    if (this.loadRadius === radius) return;
    this.loadRadius = radius;
    this.lastCenterCx = Number.NaN;
    this.update(playerGlobalX, playerGlobalZ);
  }

  public resetSeed(newSeedHash: number, originX = 0, originZ = 0): void {
    this.seedHash = newSeedHash;
    this.originX = originX;
    this.originZ = originZ;
    this.lastCenterCx = Number.NaN;
    this.lastCenterCz = Number.NaN;

    this.queue.length = 0;
    this.activeJobsByKey.clear();
    this.clearLoaded();
  }

  /**
   * Shift scene-local chunk positions to keep the player near (0, 0, 0) in WebGL float32 space.
   * Returns true if a rebase occurred so the caller can shift camera/player local coords.
   */
  public rebaseOrigin(deltaX: number, deltaZ: number): void {
    this.originX += deltaX;
    this.originZ += deltaZ;

    for (const chunk of this.loaded.values()) {
      chunk.group.position.x = chunk.cx * CHUNK_SIZE - this.originX;
      chunk.group.position.z = chunk.cz * CHUNK_SIZE - this.originZ;
    }
  }

  /**
   * Ensures all chunks within loadRadius are queued/loaded at the right LOD
   * and immediately disposes chunks that fall outside the radius.
   */
  public update(playerGlobalX: number, playerGlobalZ: number): void {
    const centerCx = Math.floor(playerGlobalX / CHUNK_SIZE);
    const centerCz = Math.floor(playerGlobalZ / CHUNK_SIZE);

    if (centerCx === this.lastCenterCx && centerCz === this.lastCenterCz) {
      return;
    }
    this.lastCenterCx = centerCx;
    this.lastCenterCz = centerCz;

    const r = this.loadRadius;
    const unloadPad = 1; // small hysteresis prevents thrashing on chunk borders

    // 1. Dispose chunks outside loadRadius + 1
    for (const [key, chunk] of this.loaded) {
      const dx = Math.abs(chunk.cx - centerCx);
      const dz = Math.abs(chunk.cz - centerCz);
      if (Math.max(dx, dz) > r + unloadPad) {
        this.disposeChunk(chunk);
        this.loaded.delete(key);
      }
    }

    // 2. Drop queued jobs that are no longer within range
    for (let i = this.queue.length - 1; i >= 0; i--) {
      const job = this.queue[i];
      const dx = Math.abs(job.cx - centerCx);
      const dz = Math.abs(job.cz - centerCz);
      if (Math.max(dx, dz) > r) {
        this.activeJobsByKey.delete(job.key);
        this.queue.splice(i, 1);
      } else {
        job.priority = dx * dx + dz * dz;
      }
    }

    // 3. Queue missing or LOD-mismatched chunks inside radius (square ring with soft corner trim)
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        const cheb = Math.max(Math.abs(dx), Math.abs(dz));
        // Gentle circular clip for radii >= 5 keeps far corners lighter while preserving full radius
        if (r >= 5 && Math.hypot(dx, dz) > r + 0.42) continue;

        const cx = centerCx + dx;
        const cz = centerCz + dz;
        const key = chunkKey(cx, cz);
        const desiredLod = pickLodForDistance(cheb, this.isMobile);

        const existing = this.loaded.get(key);
        if (existing && existing.lod === desiredLod) continue;

        const inflight = this.activeJobsByKey.get(key);
        if (inflight && inflight.lod === desiredLod) continue;

        // Replace stale queued entry if LOD changed
        if (inflight && inflight.lod !== desiredLod) {
          const qIdx = this.queue.findIndex((q) => q.key === key);
          if (qIdx >= 0) this.queue.splice(qIdx, 1);
        }

        const id = this.nextJobId++;
        this.activeJobsByKey.set(key, { id, lod: desiredLod });
        this.queue.push({
          id,
          key,
          cx,
          cz,
          lod: desiredLod,
          priority: dx * dx + dz * dz,
        });
      }
    }

    // Sort nearest first so player's immediate area always builds before horizon rings
    this.queue.sort((a, b) => a.priority - b.priority);
    this.pumpQueue();
  }

  private pumpQueue(): void {
    if (this.queue.length === 0) return;

    for (let i = 0; i < this.workers.length; i++) {
      if (this.busyWorkers.has(i)) continue;
      const job = this.queue.shift();
      if (!job) break;

      this.busyWorkers.add(i);
      this.workerJobId.set(i, job.id);

      const req: ChunkBuildRequest = {
        id: job.id,
        seedHash: this.seedHash,
        cx: job.cx,
        cz: job.cz,
        lod: job.lod,
      };
      // Pack epoch into upper bits? Simpler: check activeJobsByKey matching job.id!
      this.workers[i].postMessage(req);
    }
  }

  private onWorkerMessage(workerIndex: number, payload: ChunkBuildResult): void {
    this.busyWorkers.delete(workerIndex);
    this.workerJobId.delete(workerIndex);

    const key = chunkKey(payload.cx, payload.cz);
    const active = this.activeJobsByKey.get(key);

    // Discard stale results from an older seed or superseded LOD request
    if (active && active.id === payload.id) {
      this.activeJobsByKey.delete(key);

      // Verify still inside range
      const dx = Math.abs(payload.cx - this.lastCenterCx);
      const dz = Math.abs(payload.cz - this.lastCenterCz);
      const stillInRange =
        Number.isFinite(this.lastCenterCx) && Math.max(dx, dz) <= this.loadRadius + 1;

      if (stillInRange) {
        const prev = this.loaded.get(key);
        const built = createChunkMeshGroupFromPayload(
          payload,
          this.terrainMaterial,
          this.waterMaterials,
          this.lodDebugView,
          this.originX,
          this.originZ,
        );

        const chunk: LoadedChunk = {
          key,
          cx: payload.cx,
          cz: payload.cz,
          lod: payload.lod,
          group: built.group,
          terrainMesh: built.terrainMesh,
          waterGroup: built.waterGroup,
          triangles: built.triangles,
        };

        this.scene.add(chunk.group);
        this.totalTriangles += chunk.triangles;
        this.loaded.set(key, chunk);

        if (prev) {
          this.disposeChunk(prev);
        }
      }
    }

    // Keep workers saturated until queue empties
    this.pumpQueue();
  }

  private disposeChunk(chunk: LoadedChunk): void {
    this.totalTriangles = Math.max(0, this.totalTriangles - chunk.triangles);
    this.scene.remove(chunk.group);
    chunk.terrainMesh.geometry.dispose();
    disposeWaterMeshGroup(chunk.waterGroup);
  }

  private clearLoaded(): void {
    for (const chunk of this.loaded.values()) {
      this.disposeChunk(chunk);
    }
    this.loaded.clear();
    this.totalTriangles = 0;
  }

  public dispose(): void {
    this.clearLoaded();
    this.queue.length = 0;
    this.activeJobsByKey.clear();
    for (const worker of this.workers) {
      worker.terminate();
    }
    this.workers.length = 0;
    this.busyWorkers.clear();
    this.workerJobId.clear();
  }
}
