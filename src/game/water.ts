import * as THREE from 'three';
import { CHUNK_SIZE, ChunkBuildResult, LodLevel, SEA_LEVEL } from './types';

export interface WaterMaterialSet {
  oceanMaterial: THREE.ShaderMaterial;
  lakeMaterial: THREE.ShaderMaterial;
  horizonMaterial: THREE.ShaderMaterial;
  update: (elapsed: number, originX: number, originZ: number, sunDir: THREE.Vector3) => void;
  setFog: (color: THREE.Color, near: number, far: number) => void;
  dispose: () => void;
}

function createWaterShaderMaterial(
  isLake: boolean,
  isHorizon: boolean,
  fogColor: THREE.Color,
  fogNear: number,
  fogFar: number,
  sunDir: THREE.Vector3,
): THREE.ShaderMaterial {
  const shallowColor = isLake
    ? new THREE.Color('#66c8c0')
    : new THREE.Color('#52c2be');
  const deepColor = isLake
    ? new THREE.Color('#1f6f8b')
    : new THREE.Color('#185d87');
  const foamColor = new THREE.Color('#eef7fa');
  const skyReflect = new THREE.Color('#b8ddf0');
  const sunColor = new THREE.Color('#fff2cf');

  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uOriginOffset: { value: new THREE.Vector2(0, 0) },
      uShallowColor: { value: shallowColor },
      uDeepColor: { value: deepColor },
      uFoamColor: { value: foamColor },
      uSkyReflect: { value: skyReflect },
      uSunColor: { value: sunColor },
      uSunDir: { value: sunDir.clone().normalize() },
      uFogColor: { value: fogColor.clone() },
      uFogNear: { value: fogNear },
      uFogFar: { value: fogFar },
      uWaveAmp: { value: isLake ? 0.14 : isHorizon ? 0.22 : 0.26 },
      uWaveSpeed: { value: isLake ? 1.15 : 1.0 },
      uIsHorizon: { value: isHorizon ? 1.0 : 0.0 },
      uIsLake: { value: isLake ? 1.0 : 0.0 },
    },
    vertexShader: /* glsl */ `
      attribute float aDepth;

      uniform float uTime;
      uniform vec2 uOriginOffset;
      uniform float uWaveAmp;
      uniform float uWaveSpeed;
      uniform float uIsHorizon;

      varying float vDepth;
      varying float vWaveHeight;
      varying vec3 vWorldPos;
      varying vec2 vGlobalXZ;
      varying float vFogDepth;

      void main() {
        vec4 worldPos4 = modelMatrix * vec4(position, 1.0);
        vec2 gXZ = worldPos4.xz + uOriginOffset;

        float shallowDamp = uIsHorizon > 0.5 ? 1.0 : smoothstep(-0.2, 2.2, aDepth);
        float t = uTime * uWaveSpeed;

        // Multi-directional gentle storybook swells sampled in global coordinates
        float w1 = sin(gXZ.x * 0.11 + t * 1.15) * cos(gXZ.y * 0.09 + t * 0.85);
        float w2 = sin((gXZ.x * 0.07 - gXZ.y * 0.13) + t * 1.45) * 0.55;
        float w3 = cos((gXZ.x * 0.19 + gXZ.y * 0.17) - t * 1.9) * 0.25;
        float wave = (w1 + w2 + w3) * uWaveAmp * (0.28 + 0.72 * shallowDamp);

        vec3 displaced = position;
        displaced.y += wave;

        vec4 finalWorld = modelMatrix * vec4(displaced, 1.0);
        vec4 mvPos = viewMatrix * finalWorld;

        vDepth = uIsHorizon > 0.5 ? 24.0 : aDepth;
        vWaveHeight = wave;
        vWorldPos = finalWorld.xyz;
        vGlobalXZ = gXZ;
        vFogDepth = -mvPos.z;

        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uShallowColor;
      uniform vec3 uDeepColor;
      uniform vec3 uFoamColor;
      uniform vec3 uSkyReflect;
      uniform vec3 uSunColor;
      uniform vec3 uSunDir;
      uniform vec3 uFogColor;
      uniform float uFogNear;
      uniform float uFogFar;
      uniform float uWaveSpeed;
      uniform float uIsLake;
      uniform float uIsHorizon;

      varying float vDepth;
      varying float vWaveHeight;
      varying vec3 vWorldPos;
      varying vec2 vGlobalXZ;
      varying float vFogDepth;

      void main() {
        // Soft analytical wave normal for crisp stylized glints without heavy textures
        float t = uTime * uWaveSpeed;
        float nx = cos(vGlobalXZ.x * 0.14 + t * 1.2) * 0.08 + sin(vGlobalXZ.y * 0.23 - t * 1.5) * 0.045;
        float nz = sin(vGlobalXZ.y * 0.15 + t * 1.05) * 0.08 + cos(vGlobalXZ.x * 0.21 - t * 1.35) * 0.045;
        vec3 normal = normalize(vec3(nx, 1.0, nz));

        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float ndotv = max(dot(normal, viewDir), 0.0);
        float fresnel = pow(1.0 - ndotv, 3.0) * 0.52;

        // Shallow turquoise transition fading smoothly into rich deep blue
        float depthNorm = clamp(vDepth / (uIsLake > 0.5 ? 5.5 : 8.5), 0.0, 1.0);
        vec3 baseCol = mix(uShallowColor, uDeepColor, pow(depthNorm, 0.72));

        // Subtle sunlit crest brightening
        baseCol += vec3(0.05, 0.08, 0.09) * clamp(vWaveHeight * 2.2, 0.0, 1.0);

        // Sky fresnel reflection
        baseCol = mix(baseCol, uSkyReflect, fresnel);

        // Soft animated shoreline foam ribbon
        if (uIsHorizon < 0.5) {
          float foamWave = sin(vGlobalXZ.x * 0.31 + vGlobalXZ.y * 0.27 + t * 2.1) * 0.14;
          float shoreDist = vDepth + foamWave;
          float foamEdge = (1.0 - smoothstep(0.05, 0.62, shoreDist)) * step(-0.28, vDepth);
          float secondaryRipple = smoothstep(0.9, 1.12, shoreDist) * (1.0 - smoothstep(1.12, 1.38, shoreDist)) * 0.35;
          baseCol = mix(baseCol, uFoamColor, clamp(foamEdge * 0.72 + secondaryRipple, 0.0, 0.85));
        }

        // Warm sun specular highlight
        vec3 halfVec = normalize(uSunDir + viewDir);
        float spec = pow(max(dot(normal, halfVec), 0.0), 86.0) * 0.85;
        float broadSpec = pow(max(dot(normal, halfVec), 0.0), 18.0) * 0.14;
        baseCol += uSunColor * (spec + broadSpec);

        // Match Three.js linear distance fog seamlessly to horizon
        float fogFactor = smoothstep(uFogNear, uFogFar, vFogDepth);
        vec3 color = mix(baseCol, uFogColor, fogFactor);

        // Gentle shoreline translucency so submerged sandy bed peeks through shallows
        float alpha = uIsHorizon > 0.5
          ? 0.96
          : mix(0.62, 0.94, smoothstep(0.0, 3.8, max(0.0, vDepth)));
        alpha = mix(alpha, 0.96, fogFactor);

        gl_FragColor = vec4(color, alpha);
      }
    `,
    transparent: !isHorizon,
    depthWrite: isHorizon,
    side: THREE.FrontSide,
  });
}

export function createWaterMaterials(
  fogColor: THREE.Color,
  fogNear: number,
  fogFar: number,
  sunDir: THREE.Vector3,
): WaterMaterialSet {
  const oceanMaterial = createWaterShaderMaterial(false, false, fogColor, fogNear, fogFar, sunDir);
  const lakeMaterial = createWaterShaderMaterial(true, false, fogColor, fogNear, fogFar, sunDir);
  const horizonMaterial = createWaterShaderMaterial(false, true, fogColor, fogNear, fogFar, sunDir);

  return {
    oceanMaterial,
    lakeMaterial,
    horizonMaterial,
    update(elapsed, originX, originZ, dir) {
      oceanMaterial.uniforms.uTime.value = elapsed;
      lakeMaterial.uniforms.uTime.value = elapsed;
      horizonMaterial.uniforms.uTime.value = elapsed;

      oceanMaterial.uniforms.uOriginOffset.value.set(originX, originZ);
      lakeMaterial.uniforms.uOriginOffset.value.set(originX, originZ);
      horizonMaterial.uniforms.uOriginOffset.value.set(originX, originZ);

      oceanMaterial.uniforms.uSunDir.value.copy(dir);
      lakeMaterial.uniforms.uSunDir.value.copy(dir);
      horizonMaterial.uniforms.uSunDir.value.copy(dir);
    },
    setFog(color, near, far) {
      for (const m of [oceanMaterial, lakeMaterial, horizonMaterial]) {
        m.uniforms.uFogColor.value.copy(color);
        m.uniforms.uFogNear.value = near;
        m.uniforms.uFogFar.value = far;
      }
    },
    dispose() {
      oceanMaterial.dispose();
      lakeMaterial.dispose();
      horizonMaterial.dispose();
    },
  };
}

/**
 * Large far-horizon ocean ring extending beyond the loaded chunk radius
 * so the ocean blends cleanly into the sky fog with zero abrupt cutoffs.
 */
export function createHorizonOceanMesh(material: THREE.ShaderMaterial): THREE.Mesh {
  const geo = new THREE.RingGeometry(1, 3600, 64, 1);
  geo.rotateX(-Math.PI / 2);
  // Add dummy depth attribute so shared shader compiles cleanly
  const count = geo.attributes.position.count;
  const depths = new Float32Array(count);
  depths.fill(24);
  geo.setAttribute('aDepth', new THREE.BufferAttribute(depths, 1));

  const mesh = new THREE.Mesh(geo, material);
  mesh.position.y = SEA_LEVEL - 0.14;
  mesh.frustumCulled = false;
  mesh.renderOrder = -1;
  return mesh;
}

export function disposeWaterMeshGroup(group: THREE.Group): void {
  for (let i = group.children.length - 1; i >= 0; i--) {
    const child = group.children[i];
    if (child instanceof THREE.Mesh) {
      child.geometry.dispose();
    }
    group.remove(child);
  }
}

export function createChunkMeshGroupFromPayload(
  payload: ChunkBuildResult,
  terrainMaterial: THREE.MeshStandardMaterial,
  waterMaterials: WaterMaterialSet,
  useLodColors: boolean,
  originX: number,
  originZ: number,
): { group: THREE.Group; terrainMesh: THREE.Mesh; waterGroup: THREE.Group; triangles: number } {
  const group = new THREE.Group();
  group.position.set(
    payload.cx * CHUNK_SIZE - originX,
    0,
    payload.cz * CHUNK_SIZE - originZ,
  );

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(payload.positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(payload.normals, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(useLodColors ? payload.lodColors : payload.colors, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(payload.uvs, 2));
  geo.setIndex(new THREE.BufferAttribute(payload.indices, 1));
  geo.userData = {
    biomeColors: payload.colors,
    lodColors: payload.lodColors,
  };
  geo.computeBoundingBox();
  geo.computeBoundingSphere();

  const terrainMesh = new THREE.Mesh(geo, terrainMaterial);
  terrainMesh.receiveShadow = true;
  terrainMesh.castShadow = payload.lod <= 2; // Cast soft shadows on near high-detail chunks
  terrainMesh.frustumCulled = true;
  group.add(terrainMesh);

  const waterGroup = new THREE.Group();
  let waterTris = 0;
  for (let i = 0; i < payload.waterMeshes.length; i++) {
    const wm = payload.waterMeshes[i];
    const wGeo = new THREE.BufferGeometry();
    wGeo.setAttribute('position', new THREE.BufferAttribute(wm.positions, 3));
    wGeo.setAttribute('normal', new THREE.BufferAttribute(wm.normals, 3));
    wGeo.setAttribute('aDepth', new THREE.BufferAttribute(wm.depths, 1));
    wGeo.computeBoundingBox();
    wGeo.computeBoundingSphere();

    const wMesh = new THREE.Mesh(
      wGeo,
      wm.kind === 0 ? waterMaterials.oceanMaterial : waterMaterials.lakeMaterial,
    );
    wMesh.frustumCulled = true;
    wMesh.renderOrder = wm.kind === 1 ? 2 : 1;
    waterGroup.add(wMesh);
    waterTris += wm.positions.length / 9;
  }
  group.add(waterGroup);

  const terrainTris = payload.indices.length / 3;
  return { group, terrainMesh, waterGroup, triangles: Math.round(terrainTris + waterTris) };
}

export function pickLodForDistance(distChunks: number, isMobile = false): LodLevel {
  if (isMobile) {
    if (distChunks <= 1) return 1; // 2m smooth spacing near player
    if (distChunks <= 3) return 2; // 4m smooth hills & midground mountains
    return 3; // 8m distant horizon (indexed verts stay ~4× lighter than old non-indexed build)
  }
  if (distChunks === 0) return 0; // 1m vertex spacing right under the player
  if (distChunks === 1) return 1; // 2m vertex spacing
  if (distChunks <= 3) return 2; // 4m vertex spacing
  return 3; // 8m vertex spacing
}
