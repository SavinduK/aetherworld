import { CHUNK_SIZE } from '../types';
import { SpeciesId } from '../vegetation/species';

export interface StumpRecord {
  plantId: number;
  x: number;
  y: number;
  z: number;
  radius: number;
  height: number;
  barkHex: string;
}

export interface AshRecord {
  plantId: number;
  x: number;
  y: number;
  z: number;
  radius: number;
  rotY: number;
}

export interface ScorchRecord {
  plantId: number;
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
  radius: number;
}

export interface FallenTrunkRecord {
  id: number;
  plantId: number;
  speciesId: SpeciesId;
  baseX: number;
  baseY: number;
  baseZ: number;
  fallDirX: number;
  fallDirZ: number;
  /** Final resting tilt angle from vertical (radians). ~PI/2 on flat ground. */
  restAngle: number;
  length: number;
  trunkRadius: number;
  scale: number;
  barkHex: string;
  health: number;
  maxHealth: number;
  broken: boolean;
  settled: boolean;
}

export interface LogPickupRecord {
  id: number;
  x: number;
  y: number;
  z: number;
  rotY: number;
  radius: number;
  length: number;
  barkHex: string;
  collected: boolean;
}

export interface ChunkInteractionState {
  cx: number;
  cz: number;
  removedPlantIds: Set<number>;
  stumps: StumpRecord[];
  ashPatches: AshRecord[];
  scorchMarks: ScorchRecord[];
  fallenTrunks: FallenTrunkRecord[];
  logs: LogPickupRecord[];
}

export function chunkStateKey(cx: number, cz: number): string {
  return `${cx},${cz}`;
}

export function worldToChunkCoords(gx: number, gz: number): { cx: number; cz: number } {
  return {
    cx: Math.floor(gx / CHUNK_SIZE),
    cz: Math.floor(gz / CHUNK_SIZE),
  };
}

/**
 * Persistent per-chunk record of destroyed/burnt vegetation, scorch marks,
 * cut stumps, fallen trunks, and dropped/collected logs so nothing resets
 * when chunks unload and the player returns later.
 */
export class WorldInteractionStore {
  private readonly chunks = new Map<string, ChunkInteractionState>();
  private readonly globalRemovedIds = new Set<number>();
  private nextObjectId = 1;

  public allocateId(): number {
    return this.nextObjectId++;
  }

  public clear(): void {
    this.chunks.clear();
    this.globalRemovedIds.clear();
    this.nextObjectId = 1;
  }

  public getChunk(cx: number, cz: number): ChunkInteractionState | undefined {
    return this.chunks.get(chunkStateKey(cx, cz));
  }

  public ensureChunk(cx: number, cz: number): ChunkInteractionState {
    const key = chunkStateKey(cx, cz);
    let st = this.chunks.get(key);
    if (!st) {
      st = {
        cx,
        cz,
        removedPlantIds: new Set<number>(),
        stumps: [],
        ashPatches: [],
        scorchMarks: [],
        fallenTrunks: [],
        logs: [],
      };
      this.chunks.set(key, st);
    }
    return st;
  }

  public ensureChunkForWorld(gx: number, gz: number): ChunkInteractionState {
    const { cx, cz } = worldToChunkCoords(gx, gz);
    return this.ensureChunk(cx, cz);
  }

  public isPlantRemoved(plantId: number): boolean {
    return this.globalRemovedIds.has(plantId);
  }

  public markPlantRemoved(plantId: number, gx: number, gz: number): void {
    const st = this.ensureChunkForWorld(gx, gz);
    st.removedPlantIds.add(plantId);
    this.globalRemovedIds.add(plantId);
  }

  public addStump(rec: StumpRecord): void {
    const st = this.ensureChunkForWorld(rec.x, rec.z);
    st.stumps.push(rec);
  }

  public addAsh(rec: AshRecord): void {
    const st = this.ensureChunkForWorld(rec.x, rec.z);
    st.ashPatches.push(rec);
  }

  public addScorch(rec: ScorchRecord): void {
    const st = this.ensureChunkForWorld(rec.x, rec.z);
    // Cap scorch decals per chunk so long sessions stay fast on phones
    if (st.scorchMarks.length >= 48) {
      st.scorchMarks.shift();
    }
    st.scorchMarks.push(rec);
  }

  public addFallenTrunk(rec: FallenTrunkRecord): void {
    const st = this.ensureChunkForWorld(rec.baseX, rec.baseZ);
    st.fallenTrunks.push(rec);
  }

  public addLog(rec: LogPickupRecord): void {
    const st = this.ensureChunkForWorld(rec.x, rec.z);
    st.logs.push(rec);
  }

  public values(): IterableIterator<ChunkInteractionState> {
    return this.chunks.values();
  }
}
