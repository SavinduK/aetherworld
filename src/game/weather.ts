import * as THREE from 'three';
import { hashSeed } from './noise';

export type WeatherKind = 'clear' | 'rain' | 'snow_storm';

export interface WeatherState {
  kind: WeatherKind;
  intensity: number; // 0..1 smooth fade
  isRaining: boolean;
  isSnowStorm: boolean;
  windX: number;
  windZ: number;
}

const RAIN_COUNT = 420;
const RAIN_BOX_XZ = 28;
const RAIN_BOX_Y = 22;
const SNOW_COUNT = 520;
const SNOW_BOX_XZ = 30;
const SNOW_BOX_Y = 20;

const FADE_RATE = 1 / 6.5; // ~6.5 s smooth transition in/out

function makeRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeSnowflakeTexture(): THREE.CanvasTexture {
  const size = 32;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 1, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255, 255, 255, 0.98)');
  grad.addColorStop(0.45, 'rgba(235, 245, 255, 0.72)');
  grad.addColorStop(1, 'rgba(220, 238, 255, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function wrapCoord(v: number, center: number, halfSpan: number): number {
  const span = halfSpan * 2;
  let d = v - center;
  if (d > halfSpan) {
    d -= Math.ceil((d - halfSpan) / span) * span;
  } else if (d < -halfSpan) {
    d += Math.ceil((-halfSpan - d) / span) * span;
  }
  return center + d;
}

export class WeatherSystem {
  private readonly scene: THREE.Scene;
  private rng: () => number;

  private phase: 'clear' | 'precip' = 'clear';
  private phaseTimer = 42;
  private intensity = 0;
  private activeKind: WeatherKind = 'clear';
  private windAngle = 0.45;
  private windX = 0;
  private windZ = 0;

  // Rain streaks (LineSegments)
  private readonly rainGeo: THREE.BufferGeometry;
  private readonly rainMat: THREE.LineBasicMaterial;
  private readonly rainLines: THREE.LineSegments;
  private readonly rainDropsX: Float32Array;
  private readonly rainDropsY: Float32Array;
  private readonly rainDropsZ: Float32Array;
  private readonly rainSpeeds: Float32Array;
  private readonly rainPositions: Float32Array;

  // Snowflakes (Points)
  private readonly snowTex: THREE.CanvasTexture;
  private readonly snowGeo: THREE.BufferGeometry;
  private readonly snowMat: THREE.PointsMaterial;
  private readonly snowPoints: THREE.Points;
  private readonly snowPos: Float32Array;
  private readonly snowSpeeds: Float32Array;
  private readonly snowPhases: Float32Array;

  private readonly state: WeatherState = {
    kind: 'clear',
    intensity: 0,
    isRaining: false,
    isSnowStorm: false,
    windX: 0,
    windZ: 0,
  };

  constructor(scene: THREE.Scene, seedHash: number) {
    this.scene = scene;
    this.rng = makeRng(seedHash ^ 0x41a7e29);

    // Rain geometry & data
    this.rainDropsX = new Float32Array(RAIN_COUNT);
    this.rainDropsY = new Float32Array(RAIN_COUNT);
    this.rainDropsZ = new Float32Array(RAIN_COUNT);
    this.rainSpeeds = new Float32Array(RAIN_COUNT);
    this.rainPositions = new Float32Array(RAIN_COUNT * 2 * 3);

    for (let i = 0; i < RAIN_COUNT; i++) {
      this.rainDropsX[i] = (this.rng() - 0.5) * RAIN_BOX_XZ;
      this.rainDropsY[i] = (this.rng() - 0.5) * RAIN_BOX_Y;
      this.rainDropsZ[i] = (this.rng() - 0.5) * RAIN_BOX_XZ;
      this.rainSpeeds[i] = 17 + this.rng() * 7;
    }

    this.rainGeo = new THREE.BufferGeometry();
    this.rainGeo.setAttribute('position', new THREE.BufferAttribute(this.rainPositions, 3));
    this.rainMat = new THREE.LineBasicMaterial({
      color: 0xcbe3fa,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    this.rainLines = new THREE.LineSegments(this.rainGeo, this.rainMat);
    this.rainLines.frustumCulled = false;
    this.rainLines.renderOrder = 10;
    this.rainLines.visible = false;
    this.scene.add(this.rainLines);

    // Snow geometry & data
    this.snowPos = new Float32Array(SNOW_COUNT * 3);
    this.snowSpeeds = new Float32Array(SNOW_COUNT);
    this.snowPhases = new Float32Array(SNOW_COUNT);

    for (let i = 0; i < SNOW_COUNT; i++) {
      this.snowPos[i * 3] = (this.rng() - 0.5) * SNOW_BOX_XZ;
      this.snowPos[i * 3 + 1] = (this.rng() - 0.5) * SNOW_BOX_Y;
      this.snowPos[i * 3 + 2] = (this.rng() - 0.5) * SNOW_BOX_XZ;
      this.snowSpeeds[i] = 2.6 + this.rng() * 2.2;
      this.snowPhases[i] = this.rng() * Math.PI * 2;
    }

    this.snowTex = makeSnowflakeTexture();
    this.snowGeo = new THREE.BufferGeometry();
    this.snowGeo.setAttribute('position', new THREE.BufferAttribute(this.snowPos, 3));
    this.snowMat = new THREE.PointsMaterial({
      color: 0xf4f9ff,
      map: this.snowTex,
      size: 0.24,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    this.snowPoints = new THREE.Points(this.snowGeo, this.snowMat);
    this.snowPoints.frustumCulled = false;
    this.snowPoints.renderOrder = 10;
    this.snowPoints.visible = false;
    this.scene.add(this.snowPoints);

    this.resetSeed(seedHash);
  }

  public resetSeed(seedHash: number): void {
    this.rng = makeRng(hashSeed(`${seedHash}_weather`));
    this.phase = 'clear';
    // First storm arrives after ~38–52 s so players experience dynamic weather early
    this.phaseTimer = 38 + this.rng() * 14;
    this.intensity = 0;
    this.activeKind = 'clear';
    this.windAngle = this.rng() * Math.PI * 2;
    this.windX = 0;
    this.windZ = 0;
    this.rainLines.visible = false;
    this.snowPoints.visible = false;
    this.rainMat.opacity = 0;
    this.snowMat.opacity = 0;
    this.syncState();
  }

  public getWeatherState(): WeatherState {
    return this.state;
  }

  private syncState(): void {
    this.state.kind = this.activeKind;
    this.state.intensity = this.intensity;
    this.state.isRaining = this.activeKind === 'rain' && this.intensity > 0.12;
    this.state.isSnowStorm = this.activeKind === 'snow_storm' && this.intensity > 0.12;
    this.state.windX = this.windX;
    this.state.windZ = this.windZ;
  }

  public update(
    dt: number,
    elapsed: number,
    camLocalX: number,
    camLocalY: number,
    camLocalZ: number,
    snowWeight: number,
    undergroundFactor: number,
  ): WeatherState {
    if (dt > 0) {
      this.phaseTimer -= dt;
      if (this.phaseTimer <= 0) {
        if (this.phase === 'clear') {
          this.phase = 'precip';
          this.phaseTimer = 48 + this.rng() * 32; // 48–80 s storm/rain
          this.windAngle = this.rng() * Math.PI * 2;
        } else {
          this.phase = 'clear';
          this.phaseTimer = 85 + this.rng() * 55; // 85–140 s clear skies
        }
      }

      const targetIntensity = this.phase === 'precip' ? 1 : 0;
      if (this.intensity < targetIntensity) {
        this.intensity = Math.min(targetIntensity, this.intensity + dt * FADE_RATE);
      } else if (this.intensity > targetIntensity) {
        this.intensity = Math.max(targetIntensity, this.intensity - dt * FADE_RATE);
      }
    }

    const isCold = snowWeight >= 0.30;
    if (this.intensity <= 0.01) {
      this.activeKind = 'clear';
    } else {
      this.activeKind = isCold ? 'snow_storm' : 'rain';
    }

    // Wind gust modulation
    const gust = 0.72 + Math.sin(elapsed * 0.42) * 0.28 + Math.sin(elapsed * 1.15) * 0.14;
    const baseWind = this.activeKind === 'snow_storm' ? 4.6 : 2.1;
    this.windX = Math.cos(this.windAngle) * baseWind * gust * this.intensity;
    this.windZ = Math.sin(this.windAngle) * baseWind * gust * this.intensity;

    const outdoorMask = Math.max(0, 1 - undergroundFactor * 2.1);
    const visIntensity = this.intensity * outdoorMask;

    // Update rain streaks when active in non-snow biome
    if (this.activeKind === 'rain' && visIntensity > 0.015) {
      this.rainLines.visible = true;
      this.rainMat.opacity = visIntensity * 0.46;
      const halfXZ = RAIN_BOX_XZ * 0.5;
      const halfY = RAIN_BOX_Y * 0.5;
      const streakDt = 0.048;

      for (let i = 0; i < RAIN_COUNT; i++) {
        const spd = this.rainSpeeds[i];
        let x = this.rainDropsX[i] + this.windX * dt * 1.2;
        let y = this.rainDropsY[i] - spd * dt;
        let z = this.rainDropsZ[i] + this.windZ * dt * 1.2;

        x = wrapCoord(x, camLocalX, halfXZ);
        y = wrapCoord(y, camLocalY + 2, halfY);
        z = wrapCoord(z, camLocalZ, halfXZ);

        this.rainDropsX[i] = x;
        this.rainDropsY[i] = y;
        this.rainDropsZ[i] = z;

        const base = i * 6;
        this.rainPositions[base] = x;
        this.rainPositions[base + 1] = y;
        this.rainPositions[base + 2] = z;
        this.rainPositions[base + 3] = x + this.windX * streakDt * 1.6;
        this.rainPositions[base + 4] = y - spd * streakDt;
        this.rainPositions[base + 5] = z + this.windZ * streakDt * 1.6;
      }
      this.rainGeo.attributes.position.needsUpdate = true;
    } else {
      this.rainLines.visible = false;
      this.rainMat.opacity = 0;
    }

    // Update swirling snow storm particles when active in cold biome
    if (this.activeKind === 'snow_storm' && visIntensity > 0.015) {
      this.snowPoints.visible = true;
      this.snowMat.opacity = visIntensity * 0.88;
      const halfXZ = SNOW_BOX_XZ * 0.5;
      const halfY = SNOW_BOX_Y * 0.5;

      for (let i = 0; i < SNOW_COUNT; i++) {
        const base = i * 3;
        const ph = this.snowPhases[i];
        const spd = this.snowSpeeds[i];
        const swirlX = Math.sin(elapsed * 1.7 + ph) * 1.45;
        const swirlZ = Math.cos(elapsed * 1.35 + ph * 0.8) * 1.35;

        let x = this.snowPos[base] + (this.windX * 1.35 + swirlX) * dt;
        let y = this.snowPos[base + 1] - spd * dt;
        let z = this.snowPos[base + 2] + (this.windZ * 1.35 + swirlZ) * dt;

        x = wrapCoord(x, camLocalX, halfXZ);
        y = wrapCoord(y, camLocalY + 1.5, halfY);
        z = wrapCoord(z, camLocalZ, halfXZ);

        this.snowPos[base] = x;
        this.snowPos[base + 1] = y;
        this.snowPos[base + 2] = z;
      }
      this.snowGeo.attributes.position.needsUpdate = true;
    } else {
      this.snowPoints.visible = false;
      this.snowMat.opacity = 0;
    }

    this.syncState();
    return this.state;
  }

  public dispose(): void {
    this.scene.remove(this.rainLines);
    this.scene.remove(this.snowPoints);
    this.rainGeo.dispose();
    this.rainMat.dispose();
    this.snowGeo.dispose();
    this.snowMat.dispose();
    this.snowTex.dispose();
  }
}
