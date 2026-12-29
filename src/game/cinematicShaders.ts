import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import type { Vec3 } from './types';

/* ------------------------------------------------------------------ */
/* Helper: safely chain onBeforeCompile so CSM + custom shaders merge */
/* ------------------------------------------------------------------ */

export function chainOnBeforeCompile(
  mat: THREE.Material,
  keySuffix: string,
  fn: (shader: THREE.WebGLProgramParametersWithUniforms, renderer: THREE.WebGLRenderer) => void,
): void {
  const prevCompile = mat.onBeforeCompile;
  const prevKey = mat.customProgramCacheKey?.bind(mat);
  mat.onBeforeCompile = (shader, renderer) => {
    if (prevCompile) prevCompile.call(mat, shader, renderer);
    fn(shader, renderer);
  };
  mat.customProgramCacheKey = () => `${prevKey ? prevKey() : 'base'}_${keySuffix}`;
}

/* ------------------------------------------------------------------ */
/* 1. Terrain Shader: Anisotropic Mowing Stripes + SSS + Height Blend */
/*    + Micro-Detail Roughness Modulation                             */
/* ------------------------------------------------------------------ */

export function applyCinematicTerrainShader(
  mat: THREE.MeshStandardMaterial,
  sunDirUniform: { value: THREE.Vector3 },
): void {
  chainOnBeforeCompile(mat, 'cinematic-terrain-v2', (shader) => {
    shader.uniforms.uSunDir = sunDirUniform;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute vec4 aSurf;
        varying vec4 vSurf;
        varying vec3 vTerrainWorldPos;
        varying vec3 vTerrainWorldNormal;`,
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        vSurf = aSurf;
        vTerrainWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vTerrainWorldNormal = normalize(mat3(modelMatrix) * objectNormal);`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec3 uSunDir;
        varying vec4 vSurf;
        varying vec3 vTerrainWorldPos;
        varying vec3 vTerrainWorldNormal;
        float tHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
        float tNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          float a = tHash(i);
          float b = tHash(i + vec2(1.0, 0.0));
          float c = tHash(i + vec2(0.0, 1.0));
          float d = tHash(i + vec2(1.0, 1.0));
          return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
        }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        {
          vec2 wp = vTerrainWorldPos.xz;
          vec3 V = normalize(cameraPosition - vTerrainWorldPos);
          vec3 N = normalize(vTerrainWorldNormal);
          vec3 L = normalize(uSunDir);

          float nMacro = tNoise(wp * 0.075);
          float nMid = tNoise(wp * 0.55);
          float nMicro = tNoise(wp * 1.9) * 0.6 + tNoise(wp * 4.3) * 0.4;

          // --- Dynamic Height Blending (crisp grass tufts overhanging bunker sand & wet shore) ---
          float grassHeight = 0.48 + nMid * 0.35 + nMicro * 0.17;
          float sandHeight = 0.32 + nMid * 0.28 + nMicro * 0.18;
          float sandMask = smoothstep(0.32, 0.68, vSurf.z + (sandHeight - grassHeight) * 0.35);
          float fwMask = smoothstep(0.28, 0.72, vSurf.x + (nMid - 0.5) * 0.18);
          float grMask = smoothstep(0.35, 0.68, vSurf.y);

          // --- Anisotropic Mowing Stripes (view-dependent grass blade lay!) ---
          // Alternating mower passes bend blades in opposite directions (+Z vs -Z);
          // blades leaning away from the viewer reflect lighter sky/sun sheen!
          vec2 viewDir2D = normalize(V.xz + vec2(0.0001));
          float fwBand = smoothstep(-0.16, 0.16, sin(wp.y * 0.48 + wp.x * 0.035));
          vec2 fwBladeDir = mix(vec2(0.0, -1.0), vec2(0.0, 1.0), fwBand);
          float anisoFw = dot(viewDir2D, fwBladeDir) * 0.5 + 0.5;
          // Sun-aligned anisotropic shimmer boost
          float sunAniso = dot(normalize(L.xz + vec2(0.0001)), fwBladeDir) * 0.5 + 0.5;
          float fwSheen = mix(0.84, 1.18, anisoFw * 0.72 + sunAniso * 0.28);

          // Cross-cut velvet putting green checkerboard with anisotropic shift
          float grBandA = smoothstep(-0.14, 0.14, sin((wp.x + wp.y) * 1.15));
          float grBandB = smoothstep(-0.14, 0.14, sin((wp.x - wp.y) * 1.15));
          vec2 grBladeDir = normalize(mix(vec2(-0.7, -0.7), vec2(0.7, 0.7), grBandA));
          float anisoGr = dot(viewDir2D, grBladeDir) * 0.5 + 0.5;
          float grSheen = mix(0.89, 1.15, mix(anisoGr, grBandB, 0.35));

          // Rough organic breakup
          float roughMod = mix(0.82, 1.16, nMacro * 0.6 + nMicro * 0.4);
          vec3 cMod = diffuseColor.rgb * roughMod;

          // Fairway anisotropic stripes + micro-grain
          cMod = mix(cMod, diffuseColor.rgb * vec3(0.96, 1.03, 0.94) * fwSheen * mix(0.94, 1.06, nMicro), fwMask * 0.82);

          // Putting green velvet checkerboard
          cMod = mix(cMod, diffuseColor.rgb * vec3(0.98, 1.04, 0.96) * grSheen, grMask * 0.82);

          // Raked bunker sand with dynamic height-blended crisp lip
          float rake = 0.91 + 0.11 * sin(wp.x * 5.6 + wp.y * 2.4 + nMacro * 1.8);
          float sandGrain = mix(0.90, 1.10, nMicro);
          vec3 sandCol = diffuseColor.rgb * rake * sandGrain;
          cMod = mix(cMod, sandCol, sandMask * 0.92);

          // Wet darkened shoreline rim near water
          cMod = mix(cMod, cMod * vec3(0.62, 0.60, 0.52), clamp(vSurf.w * 0.72, 0.0, 0.72));

          // --- Subsurface Scattering (SSS) on backlit sunlit grass & ridges ---
          float grassPresence = clamp(1.0 - sandMask - vSurf.w * 0.8, 0.0, 1.0);
          float sssView = pow(clamp(dot(V, normalize(-L + N * 0.45)), 0.0, 1.0), 3.2);
          float sssGrazing = pow(1.0 - max(dot(N, V), 0.0), 2.8) * max(dot(N, L), 0.0);
          vec3 sssGlow = vec3(0.18, 0.28, 0.06) * (sssView * 0.28 + sssGrazing * 0.14) * grassPresence;
          cMod += sssGlow;

          diffuseColor.rgb = cMod;
        }`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        {
          // Per-surface micro-detail roughness: wet shore shines, green is velvety, sand is matte!
          float wetR = mix(roughnessFactor, 0.34, clamp(vSurf.w, 0.0, 1.0));
          float grR = mix(wetR, 0.58, vSurf.y);
          float fwR = mix(grR, 0.78, vSurf.x * (1.0 - vSurf.y));
          roughnessFactor = clamp(mix(fwR, 0.97, vSurf.z), 0.28, 0.98);
        }`,
      );
  });
}

/* ------------------------------------------------------------------ */
/* 2. Foliage Shader: Subsurface Scattering (SSS) + Breeze Sway       */
/* ------------------------------------------------------------------ */

export function applyFoliageSssAndSway(
  mat: THREE.MeshStandardMaterial,
  timeUniform: { value: number },
  sunDirUniform: { value: THREE.Vector3 },
  swayHeightMin = 3.0,
  swayHeightMax = 15.0,
  swayAmp = 0.22,
): void {
  chainOnBeforeCompile(mat, `foliage-sss-${swayHeightMin}`, (shader) => {
    shader.uniforms.uTime = timeUniform;
    shader.uniforms.uSunDir = sunDirUniform;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uTime;
        varying vec3 vFolWorldPos;
        varying float vCrownFactor;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        float hFactor = smoothstep(${swayHeightMin.toFixed(2)}, ${swayHeightMax.toFixed(2)}, position.y);
        vCrownFactor = hFactor;
        #ifdef USE_INSTANCING
          float phase = instanceMatrix[3].x * 0.13 + instanceMatrix[3].z * 0.17;
        #else
          float phase = position.x * 0.2 + position.z * 0.2;
        #endif
        transformed.x += sin(uTime * 1.5 + phase) * ${swayAmp.toFixed(3)} * hFactor;
        transformed.z += cos(uTime * 1.2 + phase * 0.8) * ${(swayAmp * 0.72).toFixed(3)} * hFactor;`,
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        vFolWorldPos = worldPosition.xyz;`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec3 uSunDir;
        varying vec3 vFolWorldPos;
        varying float vCrownFactor;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        {
          // Backlit Subsurface Scattering (SSS) through translucent tree leaves & grass blades!
          vec3 V = normalize(cameraPosition - vFolWorldPos);
          vec3 L = normalize(uSunDir);
          float backLight = pow(clamp(dot(V, -L), 0.0, 1.0), 2.8);
          diffuseColor.rgb += vec3(0.32, 0.48, 0.10) * backLight * (0.28 + 0.55 * vCrownFactor);
        }`,
      );
  });
}

/* ------------------------------------------------------------------ */
/* 3. Planar Reflection + Beer-Lambert Water Absorption               */
/* ------------------------------------------------------------------ */

const WATER_VERT = /* glsl */ `
  uniform mat4 textureMatrix;
  varying vec4 vReflectUv;
  varying vec3 vWorldPos;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    vReflectUv = textureMatrix * vec4(position, 1.0);
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const WATER_FRAG_COMMON = /* glsl */ `
  uniform float uTime;
  uniform vec3 uSunDir;
  uniform vec3 uFogColor;
  uniform float uFogDensity;
  uniform float uHasPlanar;
  uniform sampler2D tDiffuse;
  varying vec4 vReflectUv;
  varying vec3 vWorldPos;
  varying vec2 vUv;

  void main() {
    vec2 p = vWorldPos.xz * 0.14;
    float w1 = sin(p.x * 2.1 + uTime * 1.45 + sin(p.y * 1.6 - uTime * 0.9) * 0.75);
    float w2 = cos(p.y * 2.8 - uTime * 1.2 + cos(p.x * 1.9 + uTime * 0.85) * 0.65);
    float w3 = sin((p.x - p.y) * 4.4 + uTime * 2.3) * 0.35;
    float ripple = (w1 + w2 + w3) * 0.33;

    vec3 N = normalize(vec3(
      (w1 - w2 + w3 * 0.6) * 0.10,
      1.0,
      (w2 + w3 * 0.8) * 0.10
    ));

    vec3 V = normalize(cameraPosition - vWorldPos);
    // Physical water Fresnel (F0 = 0.02 for dielectric water)
    float fresnel = 0.02 + 0.98 * pow(1.0 - max(dot(N, V), 0.0), 4.2);

    // --- Beer-Lambert Optical Water Absorption ---
    // Approximate radial basin depth (0 at shoreline -> 3.6m in pond center)
    float edge = length((vUv - 0.5) * 2.0);
    float estDepth = clamp((1.0 - smoothstep(0.15, 0.97, edge)) * 3.8, 0.04, 4.0);
    // Red absorbs fastest, then green, then blue -> authentic shallow turquoise to deep sapphire!
    vec3 transmittance = exp(-estDepth * vec3(0.55, 0.17, 0.07));
    vec3 bedColor = vec3(0.52, 0.46, 0.32); // sunlit sandy/pebble pond floor
    vec3 scatterCol = vec3(0.03, 0.16, 0.28);
    vec3 underwaterCol = mix(scatterCol, bedColor, transmittance);

    // --- Planar Reflection (real mirrored scene on HIGH) or Sky Fallback ---
    vec3 sunTint = vec3(1.0, 0.92, 0.72);
    vec3 skyFallback = mix(vec3(0.58, 0.80, 0.98), sunTint, clamp(dot(normalize(uSunDir), -V) * 0.5 + 0.5, 0.0, 1.0) * 0.35);
    vec3 reflCol = skyFallback;
    if (uHasPlanar > 0.5) {
      vec4 rUv = vReflectUv;
      rUv.xy += N.xz * 0.35 * rUv.w;
      vec3 planar = texture2DProj(tDiffuse, rUv).rgb;
      // Convert Reflector's sRGB target back to linear HDR and clamp sky blowout so Beer-Lambert turquoise shines through!
      planar = min(pow(max(planar, vec3(0.0)), vec3(2.2)) * 0.65, vec3(1.05));
      reflCol = mix(skyFallback * 0.75, planar, 0.78);
    }

    vec3 col = mix(underwaterCol, reflCol, clamp(fresnel * 0.74, 0.05, 0.78));

    // Crisp HDR sun specular sparkles
    vec3 H = normalize(normalize(uSunDir) + V);
    float specBroad = pow(max(dot(N, H), 0.0), 32.0);
    float specTight = pow(max(dot(N, H), 0.0), 160.0);
    col += sunTint * (specBroad * 0.26 + specTight * 1.85);

    // Animated shoreline foam
    float foam = smoothstep(0.82, 0.94, edge + ripple * 0.045);
    col = mix(col, vec3(0.93, 0.97, 1.0), foam * 0.52);

    // Subtle distant aerial perspective only far beyond the playable hole (> 260 yd)
    float dist = length(cameraPosition - vWorldPos);
    float fogFactor = smoothstep(260.0, 1100.0, dist) * 0.18;
    col = mix(col, uFogColor, fogFactor);

    float alpha = mix(0.84, 0.97, 1.0 - transmittance.r) * (1.0 - smoothstep(0.93, 1.0, edge));
    gl_FragColor = vec4(col, alpha);
  }
`;

export function createCinematicWaterMesh(
  rx: number,
  rz: number,
  usePlanarReflection: boolean,
  sunDirUniform: { value: THREE.Vector3 },
  fogColor: THREE.Color,
  fogDensity: number,
  timeUniform: { value: number },
): THREE.Mesh {
  const wGeo = new THREE.CircleGeometry(1, 44);
  wGeo.scale(rx * 1.16, rz * 1.16, 1);

  if (usePlanarReflection) {
    // Reflector expects geometry in XY plane facing +Z, then rotated -PI/2 around X!
    const reflector = new Reflector(wGeo, {
      textureWidth: 512,
      textureHeight: 512,
      clipBias: 0.015,
      shader: {
        uniforms: {
          color: { value: new THREE.Color(0xffffff) },
          tDiffuse: { value: null },
          textureMatrix: { value: new THREE.Matrix4() },
          uTime: timeUniform,
          uSunDir: sunDirUniform,
          uFogColor: { value: fogColor.clone() },
          uFogDensity: { value: fogDensity },
          uHasPlanar: { value: 1.0 },
        },
        vertexShader: WATER_VERT,
        fragmentShader: WATER_FRAG_COMMON,
      },
    });
    const rMat = reflector.material as THREE.ShaderMaterial;
    rMat.transparent = true;
    reflector.rotation.x = -Math.PI / 2;
    return reflector;
  }

  // Standard tier: Beer-Lambert absorption + Fresnel sky reflection (zero extra render pass!)
  wGeo.rotateX(-Math.PI / 2);
  const dummyTex = new THREE.DataTexture(new Uint8Array([150, 200, 245, 255]), 1, 1);
  dummyTex.needsUpdate = true;
  const mat = new THREE.ShaderMaterial({
    vertexShader: WATER_VERT,
    fragmentShader: WATER_FRAG_COMMON,
    transparent: true,
    uniforms: {
      textureMatrix: { value: new THREE.Matrix4() },
      tDiffuse: { value: dummyTex },
      uTime: timeUniform,
      uSunDir: sunDirUniform,
      uFogColor: { value: fogColor.clone() },
      uFogDensity: { value: fogDensity },
      uHasPlanar: { value: 0.0 },
    },
  });
  return new THREE.Mesh(wGeo, mat);
}

/* ------------------------------------------------------------------ */
/* 4. GPU-Driven Instanced Particle System (Zero per-frame CPU loop!) */
/* ------------------------------------------------------------------ */

const GPU_PARTICLE_VERT = /* glsl */ `
  uniform float uTime;
  attribute vec3 aOrigin;
  attribute vec3 aVel;
  attribute vec4 aMeta; // x=spawnTime, y=maxLife, z=size, w=gravity
  attribute vec3 aColor;
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    float age = uTime - aMeta.x;
    float maxLife = max(0.001, aMeta.y);
    if (age < 0.0 || age > maxLife) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      vAlpha = 0.0;
      vColor = aColor;
      return;
    }

    float t = age / maxLife;
    float scale = aMeta.z * (1.0 - t * t);

    // Ballistic integration entirely on GPU
    vec3 worldCenter = aOrigin + aVel * age + vec3(0.0, -0.5 * aMeta.w * age * age, 0.0);

    // GPU tumble rotation
    float ang = age * 7.0 + aMeta.x * 13.0;
    float ca = cos(ang), sa = sin(ang);
    vec3 p = position * scale;
    p.xy = mat2(ca, -sa, sa, ca) * p.xy;
    p.yz = mat2(ca, -sa, sa, ca) * p.yz;

    vColor = aColor;
    vAlpha = 1.0 - smoothstep(0.65, 1.0, t);
    gl_Position = projectionMatrix * viewMatrix * vec4(worldCenter + p, 1.0);
  }
`;

const GPU_PARTICLE_FRAG = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    if (vAlpha <= 0.01) discard;
    gl_FragColor = vec4(vColor, vAlpha);
  }
`;

export class GpuParticleSystem {
  readonly mesh: THREE.Mesh;
  private maxCount: number;
  private cursor = 0;
  private aOrigin: THREE.InstancedBufferAttribute;
  private aVel: THREE.InstancedBufferAttribute;
  private aMeta: THREE.InstancedBufferAttribute;
  private aColor: THREE.InstancedBufferAttribute;
  private uTime: { value: number };

  constructor(maxCount = 260) {
    this.maxCount = maxCount;
    const base = new THREE.BoxGeometry(0.13, 0.13, 0.13);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = base.index;
    geo.attributes.position = base.attributes.position;
    geo.instanceCount = maxCount;

    this.aOrigin = new THREE.InstancedBufferAttribute(new Float32Array(maxCount * 3), 3);
    this.aVel = new THREE.InstancedBufferAttribute(new Float32Array(maxCount * 3), 3);
    this.aMeta = new THREE.InstancedBufferAttribute(new Float32Array(maxCount * 4), 4);
    this.aColor = new THREE.InstancedBufferAttribute(new Float32Array(maxCount * 3), 3);
    // Initialize dead (-100 spawnTime)
    for (let i = 0; i < maxCount; i++) this.aMeta.setXYZW(i, -100, 0.01, 0, 10);

    geo.setAttribute('aOrigin', this.aOrigin);
    geo.setAttribute('aVel', this.aVel);
    geo.setAttribute('aMeta', this.aMeta);
    geo.setAttribute('aColor', this.aColor);

    this.uTime = { value: 0 };
    const mat = new THREE.ShaderMaterial({
      vertexShader: GPU_PARTICLE_VERT,
      fragmentShader: GPU_PARTICLE_FRAG,
      uniforms: { uTime: this.uTime },
      transparent: true,
      depthWrite: false,
    });

    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
  }

  update(timeSec: number): void {
    this.uTime.value = timeSec;
  }

  emit(
    kind: 'divot' | 'sand' | 'water' | 'leaves' | 'celebrate',
    pos: Vec3,
    timeSec: number,
    count: number,
    intensity = 1.0,
  ): void {
    const col = new THREE.Color();
    for (let i = 0; i < count; i++) {
      const idx = this.cursor;
      this.cursor = (this.cursor + 1) % this.maxCount;

      const ang = Math.random() * Math.PI * 2;
      const spd = (kind === 'celebrate' ? 5.2 : kind === 'water' ? 4.2 : 2.9) * (0.35 + Math.random() * 0.9) * intensity;
      const vy = (kind === 'water' ? 5.6 : kind === 'celebrate' ? 7.0 : 3.5) * (0.5 + Math.random() * 0.85);
      const maxLife = kind === 'celebrate' ? 1.5 + Math.random() * 0.6 : 0.48 + Math.random() * 0.45;
      const size = kind === 'water' ? 0.95 + Math.random() * 0.7 : 0.75 + Math.random() * 0.85;
      const grav = kind === 'celebrate' ? 5.2 : 12.5;

      if (kind === 'divot') col.setHex(Math.random() < 0.62 ? 0x4ca83e : 0x5c4228);
      else if (kind === 'sand') col.setHex(Math.random() < 0.5 ? 0xebd9a4 : 0xd6c084);
      else if (kind === 'water') col.setHex(Math.random() < 0.7 ? 0xe8f9ff : 0x8ad6f5);
      else if (kind === 'leaves') col.setHex(Math.random() < 0.7 ? 0x2d6d28 : 0x4c8f3b);
      else col.setHex([0xffdf70, 0xffffff, 0x62e870, 0x68d8ff][i % 4]);

      this.aOrigin.setXYZ(idx, pos.x, pos.y + 0.08, pos.z);
      this.aVel.setXYZ(idx, Math.cos(ang) * spd, vy, Math.sin(ang) * spd);
      this.aMeta.setXYZW(idx, timeSec, maxLife, size, grav);
      this.aColor.setXYZ(idx, col.r, col.g, col.b);
    }
    this.aOrigin.needsUpdate = true;
    this.aVel.needsUpdate = true;
    this.aMeta.needsUpdate = true;
    this.aColor.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

/* ------------------------------------------------------------------ */
/* 5. Unified Cinematic Post Shader:                                  */
/*    SSAO + Volumetric Height Fog / Aerial Perspective + Subtle DoF  */
/* ------------------------------------------------------------------ */

export const CinematicPostShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    tDepth: { value: null as THREE.Texture | null },
    uResolution: { value: new THREE.Vector2(1280, 720) },
    uCameraNear: { value: 0.25 },
    uCameraFar: { value: 1600.0 },
    uInvProjView: { value: new THREE.Matrix4() },
    uCameraPos: { value: new THREE.Vector3() },
    uSunDir: { value: new THREE.Vector3(145, 78, 98).normalize() },
    uFogColor: { value: new THREE.Color(0xc4dcf0) },
    uFogHeight: { value: 10.0 },
    uFocusDist: { value: 12.0 },
    uDofStrength: { value: 0.55 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    #include <packing>
    uniform sampler2D tDiffuse;
    uniform sampler2D tDepth;
    uniform vec2 uResolution;
    uniform float uCameraNear;
    uniform float uCameraFar;
    uniform mat4 uInvProjView;
    uniform vec3 uCameraPos;
    uniform vec3 uSunDir;
    uniform vec3 uFogColor;
    uniform float uFogHeight;
    uniform float uFocusDist;
    uniform float uDofStrength;
    varying vec2 vUv;

    float getLinearDepth(vec2 uv) {
      float z = texture2D(tDepth, uv).x;
      float viewZ = perspectiveDepthToViewZ(z, uCameraNear, uCameraFar);
      return -viewZ;
    }

    vec3 reconstructWorldPos(vec2 uv, float rawDepth) {
      vec4 ndc = vec4(uv * 2.0 - 1.0, rawDepth * 2.0 - 1.0, 1.0);
      vec4 wp = uInvProjView * ndc;
      return wp.xyz / wp.w;
    }

    void main() {
      vec2 texel = 1.0 / uResolution;
      float rawDepth = texture2D(tDepth, vUv).x;
      float centerD = getLinearDepth(vUv);
      vec3 baseCol = texture2D(tDiffuse, vUv).rgb;

      // Skip skybox pixels (rawDepth ~ 1.0) for SSAO & aerial perspective,
      // and clamp ultra-high Sky HDR radiance so bloom never bleeds a milky halo over horizon trees!
      bool isSky = rawDepth > 0.9994;
      if (isSky) {
        gl_FragColor = vec4(min(baseCol, vec3(1.25)), 1.0);
        return;
      }

      // --- 1. Subtle Telephoto Broadcast Depth of Field (DoF) ---
      vec3 col = baseCol;
      if (uDofStrength > 0.01) {
        // Gentle CoC: sharp near focus distance, softly dreamy on distant background (>65 yd away)
        float distErr = max(0.0, centerD - uFocusDist * 2.2) / max(30.0, uFocusDist * 6.5);
        float nearErr = max(0.0, (uFocusDist * 0.35) - centerD) / max(4.0, uFocusDist * 0.45);
        float coc = clamp(max(distErr, nearErr * 0.5) * uDofStrength, 0.0, 1.0);
        if (coc > 0.05) {
          float rad = coc * 2.4;
          vec3 acc = baseCol * 0.28;
          float wSum = 0.28;
          // 8-tap Poisson ring
          const vec2 offs[8] = vec2[8](
            vec2( 0.92,  0.38), vec2( 0.38,  0.92),
            vec2(-0.38,  0.92), vec2(-0.92,  0.38),
            vec2(-0.92, -0.38), vec2(-0.38, -0.92),
            vec2( 0.38, -0.92), vec2( 0.92, -0.38)
          );
          for (int i = 0; i < 8; i++) {
            vec2 suv = clamp(vUv + offs[i] * texel * rad, vec2(0.001), vec2(0.999));
            float sd = getLinearDepth(suv);
            // Prevent sharp foreground golfer from bleeding into blurred background
            float w = sd >= centerD - 1.5 ? 0.09 : 0.02;
            acc += texture2D(tDiffuse, suv).rgb * w;
            wSum += w;
          }
          col = acc / wSum;
        }
      }

      if (!isSky) {
        // --- 2. Screen-Space Ambient Occlusion (SSAO) from Hardware Depth ---
        float ao = 0.0;
        if (centerD < 160.0) {
          float radiusPx = clamp(18.0 / max(2.5, centerD * 0.22), 2.5, 9.0);
          float angle = fract(sin(dot(vUv * uResolution, vec2(12.9898, 78.233))) * 43758.5453) * 6.28318;
          float ca = cos(angle), sa = sin(angle);
          mat2 rot = mat2(ca, -sa, sa, ca);
          const vec2 k[8] = vec2[8](
            vec2( 0.65,  0.15), vec2(-0.65, -0.15),
            vec2( 0.15,  0.65), vec2(-0.15, -0.65),
            vec2( 0.85,  0.60), vec2(-0.85, -0.60),
            vec2(-0.60,  0.85), vec2( 0.60, -0.85)
          );
          for (int i = 0; i < 8; i++) {
            vec2 suv = clamp(vUv + (rot * k[i]) * texel * radiusPx, vec2(0.001), vec2(0.999));
            float sd = getLinearDepth(suv);
            float diff = centerD - sd;
            // Tight bilateral occlusion range so silhouettes never get dark halos
            float occ = smoothstep(0.08, 0.75, diff) * (1.0 - smoothstep(1.2, 4.2, diff));
            ao += occ;
          }
          float aoDistFade = 1.0 - smoothstep(95.0, 160.0, centerD);
          float aoFactor = 1.0 - clamp((ao / 8.0) * 0.58 * aoDistFade, 0.0, 0.45);
          col *= aoFactor;
        }

        // --- 3. Subtle Distant Aerial Perspective ONLY (> 280 yd — zero fog on the playable hole!) ---
        vec3 wp = reconstructWorldPos(vUv, rawDepth);
        vec3 ray = wp - uCameraPos;
        float dist = length(ray);
        float farAerial = smoothstep(280.0, 1050.0, dist) * 0.18;
        col = mix(col, uFogColor * 0.78, farAerial);
      }

      gl_FragColor = vec4(col, 1.0);
    }
  `,
};
