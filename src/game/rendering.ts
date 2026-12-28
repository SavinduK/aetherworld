import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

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
  updateSunFollow: (localX: number, localY: number, localZ: number) => void;
  updateFogForRadius: (loadRadiusChunks: number) => { near: number; far: number };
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
 * Creates a crisp storybook gradient sky dome with soft glowing sun disc and warm horizon haze.
 * Moves with the camera so the sky is infinitely distant under floating origin shifts.
 */
function createGradientSkyDome(
  sunDir: THREE.Vector3,
  horizonColor: THREE.Color,
): THREE.Mesh {
  const zenithColor = new THREE.Color('#4a86c8');
  const midSkyColor = new THREE.Color('#8bc0ea');
  const sunGlowColor = new THREE.Color('#fff0c4');
  const groundFadeColor = new THREE.Color('#d9e7ec');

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

        // Smooth storybook sky gradient from warm hazy horizon to cerulean zenith
        vec3 sky;
        if (y >= 0.0) {
          float tMid = smoothstep(0.0, 0.28, y);
          float tTop = smoothstep(0.22, 0.82, y);
          sky = mix(uHorizon, uMidSky, tMid);
          sky = mix(sky, uZenith, tTop);
        } else {
          sky = mix(uHorizon, uGround, smoothstep(0.0, -0.35, y));
        }

        // Warm sun halo & soft crisp disc
        float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
        float hazeGlow = pow(sunDot, 5.5) * 0.28 * (1.0 - smoothstep(0.0, 0.7, max(y, 0.0)) * 0.35);
        float halo = pow(sunDot, 42.0) * 0.48;
        float disc = smoothstep(0.9984, 0.9993, sunDot) * 1.15;

        sky += uSunColor * (hazeGlow + halo + disc);

        // Very subtle warm horizon mist band
        float horizonBand = exp(-abs(y) * 14.0) * 0.16;
        sky = mix(sky, vec3(0.98, 0.95, 0.88), horizonBand * (0.4 + 0.6 * sunDot));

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

export function createRenderRig(container: HTMLElement): RenderRig {
  const isSoftwareGl = detectSoftwareGl();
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
  renderer.toneMappingExposure = 1.04;
  renderer.shadowMap.enabled = !isSoftwareGl;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const fogColor = new THREE.Color('#dcecf2');
  scene.background = fogColor.clone();
  scene.fog = new THREE.Fog(fogColor.clone(), 240, 740);

  // Studio/sky environment reflection map for subtle PBR fill on slopes and facets
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.06).texture;
  scene.environment = envTex;
  scene.environmentIntensity = 0.28;
  pmrem.dispose();

  const camera = new THREE.PerspectiveCamera(62, width / height, 0.08, 5000);
  scene.add(camera);

  // Warm afternoon sun direction (matches snow facet shading bias in biomes.ts)
  const sunDir = new THREE.Vector3(0.58, 0.68, 0.45).normalize();

  // Warm directional sun casting tight soft shadows near the player
  const sunLight = new THREE.DirectionalLight('#fff1d4', 2.15);
  sunLight.position.copy(sunDir).multiplyScalar(220);
  sunLight.castShadow = !isSoftwareGl;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.near = 20;
  sunLight.shadow.camera.far = 520;
  const shadowHalf = 115;
  sunLight.shadow.camera.left = -shadowHalf;
  sunLight.shadow.camera.right = shadowHalf;
  sunLight.shadow.camera.top = shadowHalf;
  sunLight.shadow.camera.bottom = -shadowHalf;
  sunLight.shadow.bias = -0.00045;
  sunLight.shadow.normalBias = 0.14;
  sunLight.shadow.radius = 2.6;
  scene.add(sunLight);
  scene.add(sunLight.target);

  // Cool sky fill balanced against warm earthy ground bounce
  const hemiLight = new THREE.HemisphereLight('#a9d2f5', '#6e7b63', 0.92);
  scene.add(hemiLight);

  // Gentle cool rim directional fill opposite sun to give shaded facets storybook clarity
  const fillLight = new THREE.DirectionalLight('#b4d4f2', 0.42);
  fillLight.position.set(-0.6, 0.35, -0.7).normalize().multiplyScalar(150);
  scene.add(fillLight);

  // Gradient sky dome matching fog horizon
  const skyMesh = createGradientSkyDome(sunDir, fogColor);
  scene.add(skyMesh);

  // Single shared flat-shaded vertex-color material for all terrain chunks
  const terrainMaterial = new THREE.MeshStandardMaterial({
    vertexColors: true,
    flatShading: true,
    roughness: 0.92,
    metalness: 0.02,
    side: THREE.FrontSide,
  });

  const updateSunFollow = (localX: number, localY: number, localZ: number): void => {
    // Snap shadow frustum center to 4 m world texel steps to prevent shimmering shadow edges
    const snap = 4;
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

  const updateFogForRadius = (loadRadiusChunks: number): { near: number; far: number } => {
    const worldRadius = loadRadiusChunks * 128;
    const near = Math.max(150, worldRadius * 0.38);
    const far = Math.max(380, worldRadius * 0.96);
    if (scene.fog instanceof THREE.Fog) {
      scene.fog.near = near;
      scene.fog.far = far;
    }
    return { near, far };
  };

  const resize = (w: number, h: number): void => {
    const sw = Math.max(1, w);
    const sh = Math.max(1, h);
    camera.aspect = sw / sh;
    camera.updateProjectionMatrix();
    renderer.setSize(sw, sh);
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
  };

  const dispose = (): void => {
    terrainMaterial.dispose();
    skyMesh.geometry.dispose();
    if (skyMesh.material instanceof THREE.Material) {
      skyMesh.material.dispose();
    }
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
    updateSunFollow,
    updateFogForRadius,
    resize,
    dispose,
  };
}
