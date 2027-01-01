import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

export interface RenderRig {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  sunLight: THREE.DirectionalLight;
  hemiLight: THREE.HemisphereLight;
  sunDir: THREE.Vector3;
  fogColor: THREE.Color;
  skyMesh: THREE.Mesh;
  terrainMaterial: THREE.MeshStandardMaterial;
  isSoftwareGl: boolean;
  isMobile: boolean;
  updateSunFollow: (localX: number, localY: number, localZ: number) => void;
  updateBiomeGroundBounce: (
    forest: number,
    desert: number,
    mountain: number,
    snow: number,
    dt: number,
  ) => void;
  updateFogForRadius: (loadRadiusChunks: number) => { near: number; far: number };
  updateUndergroundAtmosphere: (undergroundFactor: number) => void;
  updateTimeOfDay: (
    timeOfDay: number,
    undergroundFactor: number,
    weatherIntensity?: number,
    isSnowStorm?: boolean,
  ) => { isNight: boolean; phase: 'dawn' | 'day' | 'dusk' | 'night' };
  renderFrame: () => void;
  setRuinHoles: (
    holes: ReadonlyArray<{
      localX: number;
      localZ: number;
      cosRotY: number;
      sinRotY: number;
      halfW: number;
      zNear: number;
      zFar: number;
      minY: number;
    }>,
  ) => void;
  resize: (width: number, height: number) => void;
  dispose: () => void;
}

/**
 * Detects software WebGL rasterizers (SwiftShader, llvmpipe, etc.) strictly to tune
 * rendering cost (pixel ratio, antialiasing, shadow map) without altering scene content.
 */
function detectSoftwareGl(): boolean {
  try {
    const probeCanvas = document.createElement('canvas');
    const gl = probeCanvas.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

/**
 * Detects coarse-pointer mobile devices to tighten shadow distance/resolution
 * and near-ring LOD count for sustained 60 FPS on mobile GPUs.
 */
function detectMobileDevice(): boolean {
  if (typeof window === 'undefined') return false;
  const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const smallScreen = Math.min(window.innerWidth, window.innerHeight) < 600;
  return coarse || smallScreen;
}

/**
 * Crisp storybook gradient sky dome with glowing sun disc and warm distant horizon haze.
 */
function createGradientSkyDome(
  sunDir: THREE.Vector3,
  horizonColor: THREE.Color,
): THREE.Mesh {
  const zenithColor = new THREE.Color('#3b79c2');
  const midSkyColor = new THREE.Color('#7db8e8');
  const sunGlowColor = new THREE.Color('#fff0c8');
  const groundFadeColor = new THREE.Color('#c9dce8');

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uZenith: { value: zenithColor },
      uMidSky: { value: midSkyColor },
      uHorizon: { value: horizonColor.clone() },
      uGround: { value: groundFadeColor },
      uSunColor: { value: sunGlowColor },
      uSunDir: { value: sunDir.clone().normalize() },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uZenith;
      uniform vec3 uMidSky;
      uniform vec3 uHorizon;
      uniform vec3 uGround;
      uniform vec3 uSunColor;
      uniform vec3 uSunDir;

      varying vec3 vWorldDir;

      void main() {
        vec3 dir = normalize(vWorldDir);
        float y = dir.y;

        vec3 sky;
        if (y >= 0.0) {
          float tMid = smoothstep(0.0, 0.25, y);
          float tTop = smoothstep(0.20, 0.78, y);
          sky = mix(uHorizon, uMidSky, tMid);
          sky = mix(sky, uZenith, tTop);
        } else {
          sky = mix(uHorizon, uGround, smoothstep(0.0, -0.32, y));
        }

        // Crisp sun glow and soft disc
        float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
        float sunVis = smoothstep(-0.08, 0.12, uSunDir.y);
        float hazeGlow = pow(sunDot, 6.0) * 0.22 * (1.0 - smoothstep(0.0, 0.65, max(y, 0.0)) * 0.4) * sunVis;
        float halo = pow(sunDot, 52.0) * 0.42 * sunVis;
        float disc = smoothstep(0.9985, 0.9993, sunDot) * 1.1 * sunVis;

        sky += uSunColor * (hazeGlow + halo + disc);

        // Soft luminous moon disc opposite the sun during dusk/night
        vec3 moonDir = -normalize(uSunDir);
        float moonVis = smoothstep(-0.04, 0.18, moonDir.y);
        float moonDot = max(dot(dir, moonDir), 0.0);
        float moonHalo = pow(moonDot, 36.0) * 0.22 * moonVis;
        float moonDisc = smoothstep(0.9989, 0.99935, moonDot) * 0.92 * moonVis;
        sky += vec3(0.82, 0.90, 1.0) * (moonHalo + moonDisc);

        // Clean subtle distant horizon band
        float horizonBand = exp(-abs(y) * 18.0) * 0.14;
        sky = mix(sky, uHorizon * 1.08, horizonBand * (0.35 + 0.65 * sunDot * sunVis));

        gl_FragColor = vec4(sky, 1.0);
      }
    `,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });

  const geo = new THREE.SphereGeometry(4200, 32, 20);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  return mesh;
}

/** Lightweight twinkling starfield dome shown smoothly during dusk and night. */
function createStarField(): { points: THREE.Points; material: THREE.PointsMaterial } {
  const count = 480;
  const positions = new Float32Array(count * 3);
  let s = 133791;
  const rand = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
  for (let i = 0; i < count; i++) {
    const u = rand() * Math.PI * 2;
    const v = 0.12 + rand() * 0.88; // keep stars above horizon
    const r = Math.sqrt(Math.max(0, 1 - v * v));
    const dist = 3600;
    positions[i * 3] = Math.cos(u) * r * dist;
    positions[i * 3 + 1] = v * dist;
    positions[i * 3 + 2] = Math.sin(u) * r * dist;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const material = new THREE.PointsMaterial({
    color: '#dceaff',
    size: 16,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    fog: false,
  });
  const points = new THREE.Points(geo, material);
  points.frustumCulled = false;
  points.renderOrder = -9;
  return { points, material };
}

/**
 * Generates lightweight, perfectly tileable 256×256 procedural terrain micro-detail textures
 * (soft grass/soil grain albedo tint + subtle turf/rock bump) using deterministic integer noise.
 */
function createTerrainDetailTextures(maxAnisotropy: number): {
  detailMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const size = 256;

  // Deterministic tileable value noise helper (period p divides size cleanly)
  const tileHash = (ix: number, iy: number, p: number, seed: number): number => {
    const wx = ((ix % p) + p) % p;
    const wy = ((iy % p) + p) % p;
    let h = (wx * 374761393 + wy * 668265263 + seed * 1442695041) | 0;
    h = ((h ^ (h >>> 13)) * 1274126177) | 0;
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  };

  const smoothTileNoise = (u: number, v: number, period: number, seed: number): number => {
    const x = u * period;
    const y = v * period;
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const fx = x - x0;
    const fy = y - y0;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const n00 = tileHash(x0, y0, period, seed);
    const n10 = tileHash(x0 + 1, y0, period, seed);
    const n01 = tileHash(x0, y0 + 1, period, seed);
    const n11 = tileHash(x0 + 1, y0 + 1, period, seed);
    const nx0 = n00 + (n10 - n00) * sx;
    const nx1 = n01 + (n11 - n01) * sx;
    return nx0 + (nx1 - nx0) * sy;
  };

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const aCtx = albedoCanvas.getContext('2d');

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d');

  if (aCtx && bCtx) {
    const aImg = aCtx.createImageData(size, size);
    const bImg = bCtx.createImageData(size, size);
    const aData = aImg.data;
    const bData = bImg.data;

    for (let y = 0; y < size; y++) {
      const v = y / size;
      for (let x = 0; x < size; x++) {
        const u = x / size;
        // Seamless multi-octave organic meadow/soil grain
        const n1 = smoothTileNoise(u, v, 8, 11);
        const n2 = smoothTileNoise(u, v, 16, 29);
        const n3 = smoothTileNoise(u, v, 32, 53);
        const n4 = smoothTileNoise(u, v, 64, 97);
        const fbm = n1 * 0.42 + n2 * 0.28 + n3 * 0.19 + n4 * 0.11;

        // Soft neutral multiplier (0.87..1.00) so smooth vertex colors stay dominant while close ground reads richly
        const lum = Math.round(224 + fbm * 31);
        const warmShift = Math.round((n2 - 0.5) * 6);
        const idx = (y * size + x) * 4;

        aData[idx] = Math.min(255, Math.max(0, lum + warmShift));
        aData[idx + 1] = Math.min(255, Math.max(0, lum + (n3 > 0.62 ? 2 : 0)));
        aData[idx + 2] = Math.min(255, Math.max(0, lum - warmShift));
        aData[idx + 3] = 255;

        // Gentle bump height map
        const bumpVal = Math.round(fbm * 255);
        bData[idx] = bumpVal;
        bData[idx + 1] = bumpVal;
        bData[idx + 2] = bumpVal;
        bData[idx + 3] = 255;
      }
    }

    aCtx.putImageData(aImg, 0, 0);
    bCtx.putImageData(bImg, 0, 0);
  }

  const aniso = Math.max(1, Math.min(4, maxAnisotropy));

  const detailMap = new THREE.CanvasTexture(albedoCanvas);
  detailMap.wrapS = THREE.RepeatWrapping;
  detailMap.wrapT = THREE.RepeatWrapping;
  detailMap.colorSpace = THREE.SRGBColorSpace;
  detailMap.anisotropy = aniso;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.anisotropy = aniso;

  return { detailMap, bumpMap };
}

export function createRenderRig(container: HTMLElement): RenderRig {
  const isSoftwareGl = detectSoftwareGl();
  const isMobile = detectMobileDevice();
  const width = Math.max(1, container.clientWidth);
  const height = Math.max(1, container.clientHeight);

  const renderer = new THREE.WebGLRenderer({
    antialias: !isSoftwareGl,
    powerPreference: 'high-performance',
  });
  renderer.setSize(width, height);
  renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = !isSoftwareGl;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const fogColor = new THREE.Color('#cce2f0');
  const chamberFogColor = new THREE.Color('#131928');
  let outdoorFogNear = 460;
  let outdoorFogFar = 880;
  let currentUnderground = 0;

  scene.background = fogColor.clone();
  // Distant-only fog — zero pale haze on nearby or midground ground
  scene.fog = new THREE.Fog(fogColor.clone(), outdoorFogNear, outdoorFogFar);

  // Low-intensity studio environment strictly so metallic gold cuffs/iron bands catch glint without washing out terrain
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.06).texture;
  scene.environment = envTex;
  scene.environmentIntensity = 0.08;
  pmrem.dispose();

  const camera = new THREE.PerspectiveCamera(62, width / height, 0.06, 5000);
  scene.add(camera);

  // Lightweight half-resolution bloom composer for glowing crystals, runes & spells (skipped on software WebGL)
  let composer: EffectComposer | null = null;
  let bloomPass: UnrealBloomPass | null = null;
  let composerRT: THREE.WebGLRenderTarget | null = null;

  if (!isSoftwareGl) {
    const dpr = renderer.getPixelRatio();
    const rtWidth = Math.max(1, Math.floor(width * dpr));
    const rtHeight = Math.max(1, Math.floor(height * dpr));
    composerRT = new THREE.WebGLRenderTarget(rtWidth, rtHeight, {
      type: THREE.HalfFloatType,
      samples: renderer.capabilities.isWebGL2 && !isMobile ? 4 : 0,
    });
    composer = new EffectComposer(renderer, composerRT);
    composer.setPixelRatio(dpr);
    composer.setSize(width, height);
    composer.addPass(new RenderPass(scene, camera));

    const bloomScale = isMobile ? 0.38 : 0.5;
    bloomPass = new UnrealBloomPass(
      new THREE.Vector2(
        Math.max(1, Math.floor(width * bloomScale)),
        Math.max(1, Math.floor(height * bloomScale)),
      ),
      0.18, // subtle outdoor strength (ramps smoothly to 0.44 underground)
      0.42, // soft tight glow radius
      1.02, // strictly glowing emissives (>1.0 linear) so stone/sky never wash out
    );
    composer.addPass(bloomPass);
    composer.addPass(new OutputPass());
  }

  // Warm golden afternoon sun (aligned with snow shadow bias in biomes.ts)
  const sunDir = new THREE.Vector3(0.62, 0.56, 0.54).normalize();

  const sunLight = new THREE.DirectionalLight('#ffe4b5', 2.55);
  sunLight.position.copy(sunDir).multiplyScalar(220);
  sunLight.castShadow = !isSoftwareGl;

  // Soft shadows tightly focused near the player only (mobile-friendly 30+ fps)
  const shadowMapSize = isMobile ? 1024 : 2048;
  const shadowHalf = isMobile ? 46 : 74;
  sunLight.shadow.mapSize.set(shadowMapSize, shadowMapSize);
  sunLight.shadow.camera.near = 25;
  sunLight.shadow.camera.far = 420;
  sunLight.shadow.camera.left = -shadowHalf;
  sunLight.shadow.camera.right = shadowHalf;
  sunLight.shadow.camera.top = shadowHalf;
  sunLight.shadow.camera.bottom = -shadowHalf;
  sunLight.shadow.bias = -0.00035;
  sunLight.shadow.normalBias = 0.08;
  sunLight.shadow.radius = isMobile ? 2.6 : 3.2;
  scene.add(sunLight);
  scene.add(sunLight.target);

  // Soft blue sky + warm biome-tinted ground bounce (keeps bark & foliage undersides rich, never black)
  const bounceForest = new THREE.Color('#5a7542');
  const bounceDesert = new THREE.Color('#c89c60');
  const bounceMountain = new THREE.Color('#746c5c');
  const bounceSnow = new THREE.Color('#b8cee2');
  const bounceTarget = bounceForest.clone();

  const hemiLight = new THREE.HemisphereLight('#a6d2f8', bounceForest.clone(), 0.78);
  scene.add(hemiLight);

  // Very subtle cool opposing rim fill so distant ridges remain sculpted without flattening shadows
  const fillLight = new THREE.DirectionalLight('#9bc5eb', 0.14);
  fillLight.position.set(-0.62, 0.34, -0.7).normalize().multiplyScalar(150);
  scene.add(fillLight);

  const skyMesh = createGradientSkyDome(sunDir, fogColor);
  scene.add(skyMesh);
  const { points: starPoints, material: starMat } = createStarField();
  scene.add(starPoints);

  // Smooth vertex-colored terrain material with subtle seamless procedural grain & micro-bump
  const MAX_RUIN_HOLES = 8;
  const holeCountUniform = { value: 0 };
  const holeCenterUniform = {
    value: Array.from({ length: MAX_RUIN_HOLES }, () => new THREE.Vector4(0, 0, 1, 0)),
  };
  const holeBoundsUniform = {
    value: Array.from({ length: MAX_RUIN_HOLES }, () => new THREE.Vector4(0, 0, 0, -999)),
  };

  const { detailMap, bumpMap } = createTerrainDetailTextures(renderer.capabilities.getMaxAnisotropy());
  const terrainMaterial = new THREE.MeshStandardMaterial({
    vertexColors: true,
    flatShading: false,
    map: detailMap,
    bumpMap,
    bumpScale: 0.18,
    roughness: 0.93,
    metalness: 0.0,
    side: THREE.FrontSide,
  });

  terrainMaterial.onBeforeCompile = (shader) => {
    shader.uniforms.uRuinHoleCount = holeCountUniform;
    shader.uniforms.uRuinHoleCenter = holeCenterUniform;
    shader.uniforms.uRuinHoleBounds = holeBoundsUniform;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vTerrainWorldPos;`,
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vTerrainWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform int uRuinHoleCount;
        uniform vec4 uRuinHoleCenter[${MAX_RUIN_HOLES}];
        uniform vec4 uRuinHoleBounds[${MAX_RUIN_HOLES}];
        varying vec3 vTerrainWorldPos;`,
      )
      .replace(
        '#include <clipping_planes_fragment>',
        `#include <clipping_planes_fragment>
        if (uRuinHoleCount > 0) {
          for (int i = 0; i < ${MAX_RUIN_HOLES}; i++) {
            if (i >= uRuinHoleCount) break;
            vec4 c = uRuinHoleCenter[i];
            vec4 b = uRuinHoleBounds[i];
            if (vTerrainWorldPos.y >= b.w) {
              float dx = vTerrainWorldPos.x - c.x;
              float dz = vTerrainWorldPos.z - c.y;
              float lx = dx * c.z - dz * c.w;
              float lz = dx * c.w + dz * c.z;
              if (abs(lx) <= b.x && lz <= b.y && lz >= b.z) {
                discard;
              }
            }
          }
        }`,
      );
  };

  const setRuinHoles: RenderRig['setRuinHoles'] = (holes) => {
    const n = Math.min(MAX_RUIN_HOLES, holes.length);
    holeCountUniform.value = n;
    for (let i = 0; i < n; i++) {
      const h = holes[i];
      holeCenterUniform.value[i].set(h.localX, h.localZ, h.cosRotY, h.sinRotY);
      holeBoundsUniform.value[i].set(h.halfW, h.zNear, h.zFar, h.minY);
    }
  };

  const updateSunFollow = (localX: number, localY: number, localZ: number): void => {
    const snap = isMobile ? 4 : 2;
    const sx = Math.floor(localX / snap) * snap;
    const sz = Math.floor(localZ / snap) * snap;
    const sy = Math.floor(localY / snap) * snap;
    sunLight.target.position.set(sx, sy, sz);
    sunLight.position.set(
      sx + sunDir.x * 220,
      sy + sunDir.y * 220,
      sz + sunDir.z * 220,
    );
    sunLight.target.updateMatrixWorld();
  };

  const updateBiomeGroundBounce = (
    forest: number,
    desert: number,
    mountain: number,
    snow: number,
    dt: number,
  ): void => {
    const sum = forest + desert + mountain + snow || 1;
    bounceTarget.setRGB(
      (bounceForest.r * forest + bounceDesert.r * desert + bounceMountain.r * mountain + bounceSnow.r * snow) / sum,
      (bounceForest.g * forest + bounceDesert.g * desert + bounceMountain.g * mountain + bounceSnow.g * snow) / sum,
      (bounceForest.b * forest + bounceDesert.b * desert + bounceMountain.b * mountain + bounceSnow.b * snow) / sum,
    );
    const alpha = Math.min(1, 1 - Math.exp(-2.2 * Math.max(0.001, dt)));
    hemiLight.groundColor.lerp(bounceTarget, alpha);
  };

  const updateFogForRadius = (loadRadiusChunks: number): { near: number; far: number } => {
    const worldRadius = loadRadiusChunks * 128;
    // Start fog well beyond midpoint so nearby and midground terrain stay vivid & haze-free
    outdoorFogNear = Math.max(400, worldRadius * 0.64);
    outdoorFogFar = Math.max(760, worldRadius * 1.16);
    if (scene.fog instanceof THREE.Fog && currentUnderground < 0.02) {
      scene.fog.near = outdoorFogNear;
      scene.fog.far = outdoorFogFar;
    }
    return { near: outdoorFogNear, far: outdoorFogFar };
  };

  // Day/night palette (slow 480 s cycle starting at bright golden afternoon so opening frames match existing look)
  const dayZenith = new THREE.Color('#3b79c2');
  const dayMid = new THREE.Color('#7db8e8');
  const dayHorizon = new THREE.Color('#cce2f0');
  const dayGround = new THREE.Color('#c9dce8');
  const daySunColor = new THREE.Color('#ffe4b5');
  const daySunGlow = new THREE.Color('#fff0c8');
  const dayHemiSky = new THREE.Color('#a6d2f8');

  const duskZenith = new THREE.Color('#2d3f6e');
  const duskMid = new THREE.Color('#7a5b82');
  const duskHorizon = new THREE.Color('#e89f72');
  const duskSunColor = new THREE.Color('#ffaa66');

  const nightZenith = new THREE.Color('#091326');
  const nightMid = new THREE.Color('#132445');
  const nightHorizon = new THREE.Color('#213659');
  const nightGround = new THREE.Color('#182842');
  const nightSunColor = new THREE.Color('#8fb2e8');
  const nightHemiSky = new THREE.Color('#38578a');

  const tmpSkyZenith = new THREE.Color();
  const tmpSkyMid = new THREE.Color();
  const tmpSkyHorizon = new THREE.Color();
  const tmpSkyGround = new THREE.Color();
  const tmpSunColor = new THREE.Color();
  const tmpHemiSky = new THREE.Color();
  const baseSunDir = sunDir.clone().normalize();
  const skyUniforms = (skyMesh.material as THREE.ShaderMaterial).uniforms;

  const rainZenith = new THREE.Color('#3b4a59');
  const rainMid = new THREE.Color('#5a6b7a');
  const rainHorizon = new THREE.Color('#7f909e');
  const snowZenith = new THREE.Color('#6f7e8e');
  const snowMid = new THREE.Color('#97a7b6');
  const snowHorizon = new THREE.Color('#cfdce6');
  let stormFogScale = 1.0;

  const updateUndergroundAtmosphere = (ug: number): void => {
    const t = Math.max(0, Math.min(1, ug));
    currentUnderground = t;

    // Blend sky background & fog smoothly between current outdoor sky and dark-navy sanctuary
    if (scene.background instanceof THREE.Color) {
      scene.background.lerpColors(fogColor, chamberFogColor, t);
    }
    if (scene.fog instanceof THREE.Fog) {
      scene.fog.color.lerpColors(fogColor, chamberFogColor, t);
      scene.fog.near = outdoorFogNear * stormFogScale * (1 - t) + 12.5 * t;
      scene.fog.far = outdoorFogFar * stormFogScale * (1 - t) + 38.0 * t;
    }
    skyMesh.visible = t < 0.94;
    if (bloomPass) {
      bloomPass.strength = 0.18 + 0.28 * t;
      bloomPass.threshold = 1.04 - 0.16 * t;
    }
  };

  const updateTimeOfDay = (
    timeOfDay: number,
    undergroundFactor: number,
    weatherIntensity = 0,
    isSnowStorm = false,
  ): { isNight: boolean; phase: 'dawn' | 'day' | 'dusk' | 'night' } => {
    // timeOfDay in [0, 1): 0.0 = midnight, 0.25 = 06:00, 0.5 = noon, 0.75 = 18:00
    const hour = (((timeOfDay % 1) + 1) % 1) * 24;
    const angle = (timeOfDay - 0.25) * Math.PI * 2; // sunrise 06:00 (0), noon 12:00 (+PI/2), sunset 18:00 (PI)
    const elev = Math.sin(angle); // -1 midnight .. +1 midday
    const dayFactor = THREE.MathUtils.smoothstep(elev, -0.18, 0.26);
    const duskFactor = Math.max(0, 1 - Math.abs(elev) / 0.26) * 0.78;
    const wi = Math.max(0, Math.min(1, weatherIntensity));

    const isNight = hour >= 19.5 || hour < 5.5;
    let phase: 'dawn' | 'day' | 'dusk' | 'night' = 'day';
    if (isNight) phase = 'night';
    else if (hour < 7.5) phase = 'dawn';
    else if (hour >= 17.5) phase = 'dusk';

    // Arc sun across sky (shadow light stays above horizon using sun or moonlight vector)
    const sx = Math.cos(angle) * 0.78;
    const sy = elev;
    const sz = baseSunDir.z * 0.65;
    skyUniforms.uSunDir.value.set(sx, sy, sz).normalize();

    if (elev >= 0) {
      sunDir.set(sx, Math.max(0.28, sy), sz).normalize();
    } else {
      sunDir.set(-sx, Math.max(0.32, -sy), -sz).normalize();
    }

    tmpSkyZenith.lerpColors(nightZenith, dayZenith, dayFactor).lerp(duskZenith, duskFactor);
    tmpSkyMid.lerpColors(nightMid, dayMid, dayFactor).lerp(duskMid, duskFactor);
    tmpSkyHorizon.lerpColors(nightHorizon, dayHorizon, dayFactor).lerp(duskHorizon, duskFactor);
    tmpSkyGround.lerpColors(nightGround, dayGround, dayFactor);
    tmpSunColor.lerpColors(nightSunColor, daySunColor, dayFactor).lerp(duskSunColor, duskFactor * 0.68);
    tmpHemiSky.lerpColors(nightHemiSky, dayHemiSky, dayFactor);

    // Subtle overcast sky/fog tint scaled by daylight so nights stay moody & readable
    if (wi > 0.01) {
      const stormBlend = wi * (isSnowStorm ? 0.78 : 0.66) * (0.35 + 0.65 * dayFactor);
      tmpSkyZenith.lerp(isSnowStorm ? snowZenith : rainZenith, stormBlend);
      tmpSkyMid.lerp(isSnowStorm ? snowMid : rainMid, stormBlend);
      tmpSkyHorizon.lerp(isSnowStorm ? snowHorizon : rainHorizon, stormBlend);
      tmpHemiSky.lerp(isSnowStorm ? snowHorizon : rainHorizon, stormBlend * 0.6);
      stormFogScale = 1 - wi * (isSnowStorm ? 0.56 : 0.34);
    } else {
      stormFogScale = 1.0;
    }

    skyUniforms.uZenith.value.copy(tmpSkyZenith);
    skyUniforms.uMidSky.value.copy(tmpSkyMid);
    skyUniforms.uHorizon.value.copy(tmpSkyHorizon);
    skyUniforms.uGround.value.copy(tmpSkyGround);
    skyUniforms.uSunColor.value.lerpColors(nightSunColor, daySunGlow, dayFactor);

    fogColor.copy(tmpSkyHorizon);
    sunLight.color.copy(tmpSunColor);
    hemiLight.color.copy(tmpHemiSky);

    const ug = Math.max(0, Math.min(1, undergroundFactor));
    starPoints.position.copy(skyMesh.position);
    starPoints.visible = ug < 0.85 && dayFactor < 0.65 && wi < 0.85;
    starMat.opacity = Math.max(0, 1 - dayFactor * 1.9) * (1 - ug) * (1 - wi * 0.92) * 0.92;

    const outdoorSunInt = (0.78 + 1.77 * dayFactor) * (1 - wi * (isSnowStorm ? 0.38 : 0.42));
    const outdoorHemiInt = (0.42 + 0.36 * dayFactor) * (1 + wi * (isSnowStorm ? 0.14 : -0.06));
    sunLight.intensity = outdoorSunInt * (1 - ug * 0.90);
    hemiLight.intensity = outdoorHemiInt * (1 - ug * 0.42);
    updateUndergroundAtmosphere(ug);
    return { isNight, phase };
  };

  const renderFrame = (): void => {
    if (composer) {
      composer.render();
    } else {
      renderer.render(scene, camera);
    }
  };

  const resize = (w: number, h: number): void => {
    const sw = Math.max(1, w);
    const sh = Math.max(1, h);
    const dpr = isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2);
    camera.aspect = sw / sh;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(dpr);
    renderer.setSize(sw, sh);
    if (composer) {
      composer.setPixelRatio(dpr);
      composer.setSize(sw, sh);
    }
    if (bloomPass) {
      const bloomScale = isMobile ? 0.38 : 0.5;
      bloomPass.resolution.set(
        Math.max(1, Math.floor(sw * bloomScale)),
        Math.max(1, Math.floor(sh * bloomScale)),
      );
    }
  };

  const dispose = (): void => {
    composer?.dispose();
    composerRT?.dispose();
    detailMap.dispose();
    bumpMap.dispose();
    terrainMaterial.dispose();
    skyMesh.geometry.dispose();
    if (skyMesh.material instanceof THREE.Material) {
      skyMesh.material.dispose();
    }
    starPoints.geometry.dispose();
    starMat.dispose();
    envTex.dispose();
    renderer.dispose();
    if (renderer.domElement.parentElement === container) {
      container.removeChild(renderer.domElement);
    }
  };

  return {
    renderer,
    scene,
    camera,
    sunLight,
    hemiLight,
    sunDir,
    fogColor,
    skyMesh,
    terrainMaterial,
    isSoftwareGl,
    isMobile,
    updateSunFollow,
    updateBiomeGroundBounce,
    updateFogForRadius,
    updateUndergroundAtmosphere,
    updateTimeOfDay,
    renderFrame,
    setRuinHoles,
    resize,
    dispose,
  };
}
