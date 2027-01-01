import * as THREE from 'three';
import { CSM } from 'three/examples/jsm/csm/CSM.js';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import {
  applyCustomClubs,
  applyCustomGolferModel,
  applyGolferAppearance,
  createClubhouse,
  createFlagRig,
  createGolferRig,
  createTeeProps,
  createYardageStake,
  mergeGltfToVertexColoredGeometry,
  setGolferClubKind,
  updateFlagWind,
  updateGolferPose,
  type CustomAssetOverrides,
  type FlagRig,
  type GolferAppearance,
  type GolferRig,
} from '../assets/modelLoader';
import { createProceduralTextures, type ProceduralTexturePack } from '../assets/textures';
import type { CameraMode, Lie, Quality, SwingPhase } from '../ui/golfUI';
import {
  CinematicPostShader,
  GpuParticleSystem,
  applyCinematicTerrainShader,
  applyFoliageSssAndSway,
  createCinematicWaterMesh,
} from './cinematicShaders';
import { sampleCourse } from './courses';
import { BALL_RADIUS, type AimPreviewResult } from './physics';
import { clamp, dist2D, lerp, type ClubSpec, type HoleDef, type Vec3 } from './types';

/* ------------------------------------------------------------------ */
/* Real Low-Poly 3D Trees & Rocks (Single InstancedMesh per type!)    */
/* ------------------------------------------------------------------ */

function mergeColoredParts(parts: Array<{ geo: THREE.BufferGeometry; colorTop: number; colorBot: number; yMin: number; yMax: number }>): THREE.BufferGeometry {
  let totalVerts = 0;
  const nonIndexed: THREE.BufferGeometry[] = [];
  for (const p of parts) {
    const g = p.geo.index ? p.geo.toNonIndexed() : p.geo.clone();
    if (!g.attributes.normal) g.computeVertexNormals();
    nonIndexed.push(g);
    totalVerts += g.attributes.position.count;
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const colors = new Float32Array(totalVerts * 3);
  const cTop = new THREE.Color();
  const cBot = new THREE.Color();
  const cMix = new THREE.Color();

  let offset = 0;
  for (let pi = 0; pi < nonIndexed.length; pi++) {
    const g = nonIndexed[pi];
    const spec = parts[pi];
    cTop.setHex(spec.colorTop);
    cBot.setHex(spec.colorBot);
    const pos = g.attributes.position as THREE.BufferAttribute;
    const norm = g.attributes.normal as THREE.BufferAttribute;
    const span = Math.max(0.01, spec.yMax - spec.yMin);

    for (let i = 0; i < pos.count; i++) {
      const idx = (offset + i) * 3;
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      positions[idx] = x;
      positions[idx + 1] = y;
      positions[idx + 2] = z;

      normals[idx] = norm.getX(i);
      normals[idx + 1] = norm.getY(i);
      normals[idx + 2] = norm.getZ(i);

      // Baked vertical AO + slight canopy self-shading (brighter tops, darker undersides!)
      const t = clamp((y - spec.yMin) / span, 0, 1);
      const upLit = 0.82 + 0.18 * clamp(norm.getY(i) * 0.5 + 0.5, 0, 1);
      cMix.copy(cBot).lerp(cTop, t).multiplyScalar(upLit);
      colors[idx] = cMix.r;
      colors[idx + 1] = cMix.g;
      colors[idx + 2] = cMix.b;
    }
    offset += pos.count;
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return merged;
}

/** Lush multi-tiered 3D Pine tree (looks crisp from BOTH tee view and overhead view!). */
function build3DPineGeometry(): THREE.BufferGeometry {
  const trunk = new THREE.CylinderGeometry(0.28, 0.52, 5.2, 6);
  trunk.translate(0, 2.5, 0);

  const tier1 = new THREE.ConeGeometry(4.1, 5.8, 7);
  tier1.translate(0, 6.2, 0);

  const tier2 = new THREE.ConeGeometry(3.35, 5.4, 7);
  tier2.rotateY(0.45);
  tier2.translate(0, 9.2, 0);

  const tier3 = new THREE.ConeGeometry(2.55, 5.0, 7);
  tier3.rotateY(0.9);
  tier3.translate(0, 12.1, 0);

  const tier4 = new THREE.ConeGeometry(1.55, 4.0, 6);
  tier4.rotateY(0.25);
  tier4.translate(0, 14.6, 0);

  return mergeColoredParts([
    { geo: trunk, colorBot: 0x3b2617, colorTop: 0x6b472b, yMin: 0, yMax: 5.2 },
    { geo: tier1, colorBot: 0x16381c, colorTop: 0x2d6930, yMin: 3.3, yMax: 9.1 },
    { geo: tier2, colorBot: 0x194220, colorTop: 0x347836, yMin: 6.5, yMax: 11.9 },
    { geo: tier3, colorBot: 0x1f4f25, colorTop: 0x3f8c3d, yMin: 9.6, yMax: 14.6 },
    { geo: tier4, colorBot: 0x265e2b, colorTop: 0x52a346, yMin: 12.6, yMax: 16.6 },
  ]);
}

/** Full broadleaf 3D Oak / Parkland tree with clustered rounded crowns. */
function build3DOakGeometry(): THREE.BufferGeometry {
  const trunk = new THREE.CylinderGeometry(0.42, 0.72, 5.8, 6);
  trunk.translate(0, 2.8, 0);

  const bMain = new THREE.IcosahedronGeometry(3.6, 1);
  bMain.scale(1.18, 0.82, 1.12);
  bMain.translate(0, 8.2, 0);

  const bLeft = new THREE.IcosahedronGeometry(2.6, 1);
  bLeft.scale(1.05, 0.82, 1.0);
  bLeft.translate(-2.4, 7.1, 1.1);

  const bRight = new THREE.IcosahedronGeometry(2.7, 1);
  bRight.scale(1.05, 0.84, 1.05);
  bRight.translate(2.5, 7.4, -0.9);

  const bTop = new THREE.IcosahedronGeometry(2.5, 1);
  bTop.scale(1.1, 0.76, 1.05);
  bTop.translate(0.2, 10.6, 0.3);

  return mergeColoredParts([
    { geo: trunk, colorBot: 0x3a2618, colorTop: 0x6f4d32, yMin: 0, yMax: 5.8 },
    { geo: bMain, colorBot: 0x1c451d, colorTop: 0x4b9436, yMin: 5.2, yMax: 11.2 },
    { geo: bLeft, colorBot: 0x183e1a, colorTop: 0x438732, yMin: 4.9, yMax: 9.4 },
    { geo: bRight, colorBot: 0x1b421c, colorTop: 0x529e3b, yMin: 5.1, yMax: 9.7 },
    { geo: bTop, colorBot: 0x2c6326, colorTop: 0x73bf49, yMin: 8.7, yMax: 12.6 },
  ]);
}

/** Wooden footbridge landmark leading toward the Hole 6 Island Green! */
function buildIslandBridge(x0: number, z0: number, y0: number, x1: number, z1: number, y1: number): THREE.Group {
  const g = new THREE.Group();
  const dx = x1 - x0;
  const dz = z1 - z0;
  const len = Math.hypot(dx, dz);
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x7c5838, roughness: 0.85 });
  const railMat = new THREE.MeshStandardMaterial({ color: 0x9b724b, roughness: 0.8 });

  const steps = Math.max(8, Math.floor(len / 1.4));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const arch = Math.sin(t * Math.PI) * 1.1;
    const px = lerp(x0, x1, t);
    const pz = lerp(z0, z1, t);
    const py = lerp(y0, y1, t) + arch;
    const plank = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.22, 1.32), woodMat);
    plank.position.set(px, py, pz);
    plank.rotation.y = Math.atan2(dx, dz);
    plank.castShadow = true;
    plank.receiveShadow = true;
    g.add(plank);

    if (i % 3 === 0) {
      const rx = -(dz / len) * 1.25;
      const rz = (dx / len) * 1.25;
      for (const s of [-1, 1]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.1, 0.16), railMat);
        post.position.set(px + rx * s, py + 0.55, pz + rz * s);
        post.castShadow = true;
        g.add(post);
      }
    }
  }
  return g;
}

/** Instanced Crossed-Card Tree Geometry (ultra-cheap fallback for POTATO tier). */
function buildCrossedTreeGeometry(width: number, height: number): THREE.BufferGeometry {
  // Two intersecting vertical planes rotated 90 deg, bottom resting at y = 0
  const hw = width * 0.5;
  const positions = new Float32Array([
    // Plane 1 (along X)
    -hw, 0, 0,   hw, 0, 0,   hw, height, 0,
    -hw, 0, 0,   hw, height, 0,  -hw, height, 0,
    // Plane 2 (along Z)
    0, 0, -hw,   0, 0, hw,   0, height, hw,
    0, 0, -hw,   0, height, hw,   0, height, -hw,
  ]);
  const uvs = new Float32Array([
    0, 0,  1, 0,  1, 1,
    0, 0,  1, 1,  0, 1,
    0, 0,  1, 0,  1, 1,
    0, 0,  1, 1,  0, 1,
  ]);
  const normals = new Float32Array([
    0, 0.3, 0.95,  0, 0.3, 0.95,  0, 0.3, 0.95,
    0, 0.3, 0.95,  0, 0.3, 0.95,  0, 0.3, 0.95,
    0.95, 0.3, 0,  0.95, 0.3, 0,  0.95, 0.3, 0,
    0.95, 0.3, 0,  0.95, 0.3, 0,  0.95, 0.3, 0,
  ]);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  return geo;
}

/* ------------------------------------------------------------------ */
/* Renderer Class                                                     */
/* ------------------------------------------------------------------ */

export interface RenderFrameState {
  timeSec: number;
  dt: number;
  screen: 'menu' | 'game' | 'lobby' | 'results';
  cameraMode: CameraMode;
  swingPhase: SwingPhase;
  swingPower: number;
  swingAnimT: number;
  ballPos: Vec3;
  ballInAir: boolean;
  ballRolling: boolean;
  ballHoledOut: boolean;
  ballLie: Lie;
  golferPos: Vec3;
  aimYaw: number;
  club: ClubSpec;
  shirtColor: string;
  appearance: GolferAppearance;
  useShirtOverride: boolean;
  showcaseMode: boolean;
  windMph: number;
  windWorldRad: number;
  aimPreview: AimPreviewResult | null;
  otherBalls: Array<{ pos: Vec3; color: string }>;
  overheadPanOffset: { x: number; z: number };
}

export class GolfRenderer {
  readonly canvas: HTMLCanvasElement;
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;

  private textures: ProceduralTexturePack;
  private customAssets: CustomAssetOverrides = {};
  private quality: Quality = 'standard';

  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private skyMesh: THREE.Mesh;
  private physicalSky: Sky;
  private sunSprite: THREE.Sprite;
  private pmremEnv: THREE.Texture | null = null;
  private fog: THREE.FogExp2;
  private csm: CSM | null = null;

  // Stage 5: Hardware DepthTexture target + SSAO / Volumetric Fog / Subtle DoF / Bloom Composer
  private sceneTarget: THREE.WebGLRenderTarget | null = null;
  private composer: EffectComposer | null = null;
  private postPass: ShaderPass | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private sunDirUniform = { value: new THREE.Vector3(145, 78, 98).normalize() };
  private globalTimeUniform = { value: 0 };
  private pine3DGeo: THREE.BufferGeometry;
  private oak3DGeo: THREE.BufferGeometry;
  private rockGeo: THREE.BufferGeometry;
  private tuftGeo: THREE.BufferGeometry;
  private specBodyGeo: THREE.BufferGeometry;
  private specHeadGeo: THREE.BufferGeometry;
  private spectatorBodies: THREE.InstancedMesh | null = null;
  private spectatorHeads: THREE.InstancedMesh | null = null;
  private spectatorBase: Array<{ x: number; y: number; z: number; yaw: number; scale: number; phase: number }> = [];
  private cheerTimer = 0;

  // Dynamic hole container (disposed & rebuilt cleanly on hole transition)
  private holeGroup = new THREE.Group();
  private currentHole: HoleDef | null = null;
  private flagRig: FlagRig;

  // Dynamic Divot & Pitch-Mark Decals (ring buffer per hole)
  private decalGroup = new THREE.Group();
  private decalPool: THREE.Mesh[] = [];
  private decalCursor = 0;

  // Golfer & Ball & Contact Shadows
  private golferRig: GolferRig;
  private golferShadow: THREE.Mesh;
  private ballMesh: THREE.Mesh;
  private ballShadow: THREE.Mesh;
  private otherBallGroup = new THREE.Group();

  // Flight Tracer Ribbon
  private tracerMaxPts = 70;
  private tracerPositions: THREE.Vector3[] = [];
  private tracerLine: THREE.Line;
  private tracerGeom: THREE.BufferGeometry;

  // Aim Arc + Landing Bullseye
  private aimGroup = new THREE.Group();
  private aimDots: THREE.InstancedMesh;
  private landingRing: THREE.Mesh;
  private landingRingMat: THREE.MeshBasicMaterial;

  // Iconic TW2001 Green Contour Slope Grid
  private greenGridGroup = new THREE.Group();
  private greenBeads: THREE.InstancedMesh | null = null;
  private greenBeadData: Array<{
    x: number;
    z: number;
    sx: number;
    sz: number;
    slopeMag: number;
    phase: number;
  }> = [];

  // GPU-Driven Particle System + Water Ripple Ring
  private gpuParticles: GpuParticleSystem;
  private waterRingMesh: THREE.Mesh;
  private waterRingLife = 0;
  private lastTimeSec = 0;

  // Wind wisps
  private windWispMesh: THREE.InstancedMesh;
  private windWisps: Array<{ x: number; y: number; z: number; phase: number }> = [];

  // Smooth broadcast camera state
  private camPos = new THREE.Vector3(0, 10, 20);
  private camTarget = new THREE.Vector3(0, 3, -40);
  private camSnapped = false;
  private dummyObj = new THREE.Object3D();
  private tmpVec = new THREE.Vector3();
  private tmpColor = new THREE.Color();
  private invProjView = new THREE.Matrix4();

  constructor(canvas: HTMLCanvasElement, initialQuality: Quality = 'standard') {
    this.canvas = canvas;
    this.quality = initialQuality;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: initialQuality !== 'potato',
      powerPreference: 'high-performance',
      alpha: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.78;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    // Cache reusable 3D foliage & rock geometries once for instant hole switching
    this.pine3DGeo = build3DPineGeometry();
    this.oak3DGeo = build3DOakGeometry();
    this.rockGeo = new THREE.DodecahedronGeometry(1, 0);
    this.tuftGeo = buildCrossedTreeGeometry(1.45, 1.15);
    // Compact low-poly spectator torso+legs and head+cap geometries (2 draw calls for 100+ spectators!)
    this.specBodyGeo = mergeColoredParts([
      { geo: new THREE.CylinderGeometry(0.18, 0.16, 0.85, 6).translate(0, 0.425, 0), colorBot: 0x3b424c, colorTop: 0x4b5360, yMin: 0, yMax: 0.85 },
      { geo: new THREE.CylinderGeometry(0.24, 0.20, 0.68, 7).translate(0, 1.16, 0), colorBot: 0xd8dce0, colorTop: 0xffffff, yMin: 0.82, yMax: 1.50 },
    ]);
    this.specHeadGeo = new THREE.SphereGeometry(0.16, 7, 6);
    this.specHeadGeo.translate(0, 1.66, 0);

    this.scene = new THREE.Scene();
    this.fog = new THREE.FogExp2(0xc4dcf0, 0.0012);
    this.scene.fog = this.fog;

    this.camera = new THREE.PerspectiveCamera(52, 1, 0.25, 1600);
    this.textures = createProceduralTextures();

    // --- Stage 3: Physically Based Rayleigh + Mie Sky + Potato Fallback Dome ---
    const skyGeo = new THREE.SphereGeometry(950, 24, 16);
    const skyMat = new THREE.MeshBasicMaterial({
      map: this.textures.skyTexture,
      side: THREE.BackSide,
      fog: false,
      depthWrite: false,
    });
    this.skyMesh = new THREE.Mesh(skyGeo, skyMat);
    this.scene.add(this.skyMesh);

    this.physicalSky = new Sky();
    this.physicalSky.scale.setScalar(2200);
    const skyU = this.physicalSky.material.uniforms;
    skyU['turbidity'].value = 2.0;
    skyU['rayleigh'].value = 1.1;
    skyU['mieCoefficient'].value = 0.0015;
    skyU['mieDirectionalG'].value = 0.78;
    skyU['sunPosition'].value.copy(this.sunDirUniform.value).multiplyScalar(1000);
    this.scene.add(this.physicalSky);

    const sunMat = new THREE.SpriteMaterial({
      map: this.textures.sunGlow,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    });
    this.sunSprite = new THREE.Sprite(sunMat);
    this.sunSprite.scale.set(190, 190, 1);
    this.scene.add(this.sunSprite);

    this.hemiLight = new THREE.HemisphereLight(0x9acaff, 0x2d5424, 0.48);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xffefd0, 1.85);
    this.sunLight.position.set(145, 78, 98);
    this.sunLight.shadow.bias = -0.0007;
    this.sunLight.shadow.normalBias = 0.045;
    this.sunLight.shadow.camera.near = 20;
    this.sunLight.shadow.camera.far = 420;
    const d = 62;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // --- Hole Container ---
    this.scene.add(this.holeGroup);

    // --- Flag Rig ---
    this.flagRig = createFlagRig();
    this.scene.add(this.flagRig.root);

    // --- Golfer + Grounded Contact Shadow ---
    this.golferRig = createGolferRig('#141f3d');
    this.scene.add(this.golferRig.root);

    const shadowMat = new THREE.MeshBasicMaterial({
      map: this.textures.blobShadow,
      transparent: true,
      depthWrite: false,
      opacity: 0.72,
    });
    this.golferShadow = new THREE.Mesh(new THREE.PlaneGeometry(1.75, 1.75), shadowMat);
    this.golferShadow.rotation.x = -Math.PI / 2;
    this.scene.add(this.golferShadow);

    // --- Clearcoat + Dimple Normal PBR Golf Ball ---
    const ballGeo = new THREE.SphereGeometry(BALL_RADIUS, 16, 12);
    const ballMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      roughness: 0.22,
      metalness: 0.02,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      normalMap: this.textures.ballNormal,
      normalScale: new THREE.Vector2(0.45, 0.45),
    });
    this.ballMesh = new THREE.Mesh(ballGeo, ballMat);
    this.ballMesh.castShadow = true;
    this.scene.add(this.ballMesh);

    this.ballShadow = new THREE.Mesh(new THREE.PlaneGeometry(0.45, 0.45), shadowMat.clone());
    this.ballShadow.rotation.x = -Math.PI / 2;
    this.scene.add(this.ballShadow);

    this.scene.add(this.otherBallGroup);

    // --- Dynamic Divot & Pitch-Mark Decals Pool (24 decals per hole) ---
    const decalMat = new THREE.MeshStandardMaterial({
      map: this.textures.divotDecal,
      transparent: true,
      depthWrite: false,
      roughness: 0.95,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const decalGeo = new THREE.PlaneGeometry(0.65, 1.05);
    decalGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 24; i++) {
      const dm = new THREE.Mesh(decalGeo, decalMat);
      dm.visible = false;
      dm.receiveShadow = true;
      this.decalPool.push(dm);
      this.decalGroup.add(dm);
    }
    this.scene.add(this.decalGroup);

    // --- Broadcast Ball Tracer Ribbon ---
    this.tracerGeom = new THREE.BufferGeometry();
    const initArr = new Float32Array(this.tracerMaxPts * 3);
    this.tracerGeom.setAttribute('position', new THREE.BufferAttribute(initArr, 3));
    this.tracerGeom.setDrawRange(0, 0);
    const tracerMat = new THREE.LineBasicMaterial({
      color: 0xffe670,
      transparent: true,
      opacity: 0.88,
    });
    this.tracerLine = new THREE.Line(this.tracerGeom, tracerMat);
    this.tracerLine.frustumCulled = false;
    this.scene.add(this.tracerLine);

    // --- 3D Aim Arc Dots + Landing Bullseye ---
    const dotGeo = new THREE.SphereGeometry(0.16, 6, 5);
    const dotMat = new THREE.MeshBasicMaterial({ color: 0xffe26a, transparent: true, opacity: 0.9 });
    this.aimDots = new THREE.InstancedMesh(dotGeo, dotMat, 64);
    this.aimDots.count = 0;
    this.aimDots.frustumCulled = false;
    this.aimGroup.add(this.aimDots);

    this.landingRingMat = new THREE.MeshBasicMaterial({
      color: 0xffe26a,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    });
    this.landingRing = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.45, 24), this.landingRingMat);
    this.landingRing.rotation.x = -Math.PI / 2;
    this.aimGroup.add(this.landingRing);
    this.scene.add(this.aimGroup);

    // --- Green Contour Grid Container ---
    this.greenGridGroup.visible = false;
    this.scene.add(this.greenGridGroup);

    // --- GPU-Driven Particle System (100% GPU ballistic simulation!) ---
    this.gpuParticles = new GpuParticleSystem(280);
    this.scene.add(this.gpuParticles.mesh);

    // Water splash expanding ring
    this.waterRingMesh = new THREE.Mesh(
      new THREE.RingGeometry(0.4, 0.75, 24),
      new THREE.MeshBasicMaterial({ color: 0xe6f8ff, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false }),
    );
    this.waterRingMesh.rotation.x = -Math.PI / 2;
    this.waterRingMesh.visible = false;
    this.scene.add(this.waterRingMesh);

    // Subtle floating wind wisps (shows wind visually across the fairway!)
    const wispGeo = new THREE.PlaneGeometry(1.1, 0.06);
    const wispMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.24,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.windWispMesh = new THREE.InstancedMesh(wispGeo, wispMat, 26);
    this.windWispMesh.frustumCulled = false;
    for (let i = 0; i < 26; i++) {
      this.windWisps.push({
        x: (Math.random() - 0.5) * 90,
        y: 2 + Math.random() * 14,
        z: (Math.random() - 0.5) * 90,
        phase: Math.random() * Math.PI * 2,
      });
    }
    this.scene.add(this.windWispMesh);

    this.setQuality(initialQuality);
    this.resize();
  }

  /* ------------------------------------------------------------------ */
  /* Quality Tiers (Potato / Standard / High)                           */
  /* ------------------------------------------------------------------ */

  setQuality(q: Quality): void {
    this.quality = q;
    const dprCap = q === 'potato' ? 0.85 : q === 'standard' ? 1.35 : 2.0;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, dprCap));

    // Physical Rayleigh + Mie Sky on standard & high; ultra-fast dome on potato
    this.physicalSky.visible = q !== 'potato';
    this.skyMesh.visible = q === 'potato';
    this.sunSprite.visible = q === 'potato'; // Physical Sky renders its own real Mie sun disk!
    this.renderer.toneMappingExposure = q === 'potato' ? 1.05 : 0.76;
    // Avoid double-fogging on HIGH where Volumetric Height Fog runs in post-processing!
    this.scene.fog = q === 'high' ? null : this.fog;

    const shadows = q !== 'potato';
    this.renderer.shadowMap.enabled = shadows;

    // Rebuild Cascaded Shadow Maps (CSM) for Standard (2 cascades) & High (3 cascades)
    if (this.csm) {
      this.csm.remove();
      this.csm.dispose();
      this.csm = null;
    }
    if (shadows) {
      this.sunLight.intensity = 0; // CSM provides multi-cascade directional sunlight!
      this.sunLight.castShadow = false;
      this.csm = new CSM({
        maxFar: q === 'high' ? 280 : 185,
        cascades: q === 'high' ? 3 : 2,
        mode: 'practical',
        parent: this.scene,
        shadowMapSize: q === 'high' ? 2048 : 1024,
        lightDirection: this.sunDirUniform.value.clone().negate(),
        lightIntensity: 1.55,
        shadowBias: -0.00045,
        camera: this.camera,
      });
      this.csm.fade = true;
      for (const l of this.csm.lights) {
        l.color.setHex(0xfff0d4);
      }
      this.setupCsmForObject(this.golferRig.root);
      this.setupCsmForObject(this.ballMesh);
      this.setupCsmForObject(this.flagRig.root);
    } else {
      this.sunLight.intensity = 2.05;
      this.sunLight.castShadow = false;
    }

    // Stage 3: HDRI Image-Based Lighting (IBL) baked directly from our live Rayleigh+Mie Physical Sky!
    if (q !== 'potato') {
      if (!this.pmremEnv) {
        const pmrem = new THREE.PMREMGenerator(this.renderer);
        const skyEnvScene = new THREE.Scene();
        const envSky = new Sky();
        envSky.scale.setScalar(100);
        const u = envSky.material.uniforms;
        u['turbidity'].value = 3.2;
        u['rayleigh'].value = 1.35;
        u['mieCoefficient'].value = 0.004;
        u['mieDirectionalG'].value = 0.82;
        u['sunPosition'].value.copy(this.sunDirUniform.value).multiplyScalar(100);
        skyEnvScene.add(envSky);
        // Add turf ground bounce hemisphere so underside reflections read natural green
        const groundBounce = new THREE.Mesh(
          new THREE.PlaneGeometry(200, 200),
          new THREE.MeshBasicMaterial({ color: 0x264d20 }),
        );
        groundBounce.rotation.x = -Math.PI / 2;
        groundBounce.position.y = -2;
        skyEnvScene.add(groundBounce);
        this.pmremEnv = pmrem.fromScene(skyEnvScene, 0.04).texture;
        pmrem.dispose();
        envSky.geometry.dispose();
        envSky.material.dispose();
        groundBounce.geometry.dispose();
        (groundBounce.material as THREE.Material).dispose();
      }
      this.scene.environment = this.pmremEnv;
      this.scene.environmentIntensity = 0.36;
    } else {
      this.scene.environment = null;
      this.scene.environmentIntensity = 1.0;
    }

    const aniso = q === 'high' ? Math.min(8, this.renderer.capabilities.getMaxAnisotropy()) : q === 'standard' ? 2 : 1;
    this.textures.turfDetail.anisotropy = aniso;
    this.textures.turfDetail.needsUpdate = true;
    this.textures.turfNormal.anisotropy = aniso;
    this.textures.turfNormal.needsUpdate = true;

    this.windWispMesh.visible = q !== 'potato';

    // Stage 5: Unified Hardware DepthTexture Pipeline on HIGH (SSAO + Volumetric Fog + Subtle DoF + HDR Bloom + ACES)
    this.disposePostPipeline();
    if (q === 'high') {
      const w = Math.max(1, Math.round((this.canvas.clientWidth || window.innerWidth) * Math.min(window.devicePixelRatio || 1, 2.0)));
      const h = Math.max(1, Math.round((this.canvas.clientHeight || window.innerHeight) * Math.min(window.devicePixelRatio || 1, 2.0)));
      this.sceneTarget = new THREE.WebGLRenderTarget(w, h, {
        type: THREE.HalfFloatType,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
      });
      this.sceneTarget.depthTexture = new THREE.DepthTexture(w, h);
      this.sceneTarget.depthTexture.type = THREE.UnsignedIntType;

      this.composer = new EffectComposer(this.renderer);
      this.postPass = new ShaderPass(CinematicPostShader);
      this.postPass.textureID = ''; // we bind sceneTarget.texture + sceneTarget.depthTexture explicitly!
      this.postPass.uniforms.tDiffuse.value = this.sceneTarget.texture;
      this.postPass.uniforms.tDepth.value = this.sceneTarget.depthTexture;
      this.postPass.uniforms.uResolution.value.set(w, h);
      this.postPass.uniforms.uCameraNear.value = this.camera.near;
      this.postPass.uniforms.uCameraFar.value = this.camera.far;
      this.postPass.uniforms.uSunDir.value.copy(this.sunDirUniform.value);
      this.composer.addPass(this.postPass);

      // Strictly thresholded HDR bloom (> 1.55) so ONLY sun glints & specular peaks bloom, never turf or sky!
      this.bloomPass = new UnrealBloomPass(new THREE.Vector2(w, h), 0.14, 0.35, 1.55);
      this.composer.addPass(this.bloomPass);
      this.composer.addPass(new OutputPass());
    }

    // Rebuild current hole geometry/materials so material path, CSM & foliage match quality
    if (this.currentHole) {
      this.loadHole(this.currentHole, false);
    }
    this.resize();
  }

  private setupCsmForObject(obj: THREE.Object3D): void {
    if (!this.csm) return;
    obj.traverse((child) => {
      const m = child as THREE.Mesh;
      if (m.isMesh && m.material) {
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        for (const mt of mats) {
          if (mt instanceof THREE.MeshStandardMaterial || mt instanceof THREE.MeshPhongMaterial || mt instanceof THREE.MeshLambertMaterial) {
            this.csm!.setupMaterial(mt);
          }
        }
      }
    });
  }

  private disposePostPipeline(): void {
    if (this.composer) {
      this.composer.dispose();
      this.composer = null;
      this.postPass = null;
      this.bloomPass = null;
    }
    if (this.sceneTarget) {
      this.sceneTarget.depthTexture?.dispose();
      this.sceneTarget.dispose();
      this.sceneTarget = null;
    }
  }

  applyCustomAssets(assets: CustomAssetOverrides, shirtColor: string): void {
    this.customAssets = { ...this.customAssets, ...assets };
    if (assets.golfer) {
      applyCustomGolferModel(this.golferRig, assets.golfer, shirtColor);
      this.setupCsmForObject(this.golferRig.root);
    }
    if (assets.club_driver || assets.club_iron || assets.club_putter) {
      applyCustomClubs(this.golferRig, assets);
      this.setupCsmForObject(this.golferRig.clubPivot);
    }
    if (assets.tree_pine) {
      this.pine3DGeo.dispose();
      this.pine3DGeo = mergeGltfToVertexColoredGeometry(assets.tree_pine);
    }
    if (assets.tree_oak) {
      this.oak3DGeo.dispose();
      this.oak3DGeo = mergeGltfToVertexColoredGeometry(assets.tree_oak);
    }
    if (assets.flag) {
      const pos = this.flagRig.root.position.clone();
      this.scene.remove(this.flagRig.root);
      this.flagRig = createFlagRig(assets.flag);
      this.flagRig.root.position.copy(pos);
      this.scene.add(this.flagRig.root);
    }
    if (this.currentHole && (assets.clubhouse || assets.tree_pine || assets.tree_oak)) {
      this.loadHole(this.currentHole, false);
    }
  }

  resize(): void {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    if (w <= 0 || h <= 0) return;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
    this.csm?.updateFrustums();

    const pr = this.renderer.getPixelRatio();
    const rw = Math.max(1, Math.round(w * pr));
    const rh = Math.max(1, Math.round(h * pr));
    if (this.sceneTarget) {
      this.sceneTarget.setSize(rw, rh);
    }
    if (this.postPass) {
      this.postPass.uniforms.uResolution.value.set(rw, rh);
    }
    if (this.composer) {
      this.composer.setSize(w, h);
    }
    if (this.bloomPass) {
      this.bloomPass.setSize(w, h);
    }
  }

  /* ------------------------------------------------------------------ */
  /* Hole Scene Builder (Terrain, Water, Forest, Landmarks, Green Grid) */
  /* ------------------------------------------------------------------ */

  loadHole(hole: HoleDef, snapCam = true): void {
    this.currentHole = hole;
    this.disposeHoleGroup();
    this.clearTracer();
    // Reset dynamic divot/pitch-mark decals on new hole
    this.decalPool.forEach((d) => { d.visible = false; });
    this.decalCursor = 0;
    if (snapCam) this.camSnapped = false;

    // Theme lighting & subtle distant horizon haze (crystal-clear playable hole!)
    if (hole.theme === 'masters') {
      this.fog.color.setHex(0xcbe2f6);
      this.fog.density = 0.00036;
      this.sunLight.color.setHex(0xfff4d6);
    } else if (hole.theme === 'coastal') {
      this.fog.color.setHex(0xb8d9f4);
      this.fog.density = 0.00042;
      this.sunLight.color.setHex(0xfff0d2);
    } else if (hole.theme === 'alpine') {
      this.fog.color.setHex(0xb2d2ee);
      this.fog.density = 0.00048;
      this.sunLight.color.setHex(0xffebd0);
    } else if (hole.theme === 'desert_links') {
      this.fog.color.setHex(0xd4dce0);
      this.fog.density = 0.00038;
      this.sunLight.color.setHex(0xffe4b8);
    } else {
      this.fog.color.setHex(0xb8d8f2);
      this.fog.density = 0.00042;
      this.sunLight.color.setHex(0xffeccf);
    }

    // --- 1. Sculpted Vertex-Colored Terrain Mesh (single draw call!) ---
    const { minX, maxX, minZ, maxZ } = hole.bounds;
    const width = maxX - minX;
    const depth = maxZ - minZ;
    const segX = this.quality === 'potato' ? 76 : this.quality === 'standard' ? 112 : 136;
    const segZ = this.quality === 'potato' ? 110 : this.quality === 'standard' ? 164 : 204;

    const geo = new THREE.PlaneGeometry(width, depth, segX, segZ);
    geo.rotateX(-Math.PI / 2);
    // PlaneGeometry is centered at (0,0); translate to hole bounds center
    const cx = (minX + maxX) * 0.5;
    const cz = (minZ + maxZ) * 0.5;
    geo.translate(cx, 0, cz);

    const pos = geo.attributes.position as THREE.BufferAttribute;
    const uv = geo.attributes.uv as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);
    // Stage 1 per-vertex surface weights (x=fairway, y=green, z=sand, w=waterWetness)
    const surfWeights = new Float32Array(pos.count * 4);

    // Classic Tiger Woods PGA Tour 2001 vibrant championship turf palette
    const isMasters = hole.theme === 'masters';
    const cRoughA = new THREE.Color(hole.theme === 'desert_links' ? 0x5c7338 : isMasters ? 0x1e5c24 : 0x2b6324);
    const cRoughB = new THREE.Color(hole.theme === 'desert_links' ? 0x455a28 : isMasters ? 0x15461b : 0x1e4c1a);
    const cFairwayLight = new THREE.Color(isMasters ? 0x54cc4c : 0x5ec24e);
    const cFairwayDark = new THREE.Color(isMasters ? 0x3ba638 : 0x469c39);
    const cTee = new THREE.Color(isMasters ? 0x5cd454 : 0x63c954);
    const cGreenLight = new THREE.Color(isMasters ? 0x6ee65e : 0x7ae05e);
    const cGreenDark = new THREE.Color(isMasters ? 0x52c746 : 0x61c248);
    const cSand = new THREE.Color(isMasters ? 0xf8f5eb : 0xebd8a2);
    const cSandDeep = new THREE.Color(isMasters ? 0xdad5c7 : 0xbca468);
    const cMud = new THREE.Color(0x4b422d);
    const col = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const s = sampleCourse(hole, x, z);
      pos.setY(i, s.height);

      // World-space repeating UVs for crisp consistent turf stripes
      uv.setXY(i, x * 0.06, z * 0.06);

      // Store surface weights for per-pixel world-space splat shader!
      surfWeights[i * 4] = s.fairwayWeight;
      surfWeights[i * 4 + 1] = Math.max(s.greenWeight, s.teeWeight);
      surfWeights[i * 4 + 2] = s.sandWeight;
      surfWeights[i * 4 + 3] = s.waterWeight;

      // Alternating mowed grass bands (kept on vertex colors for POTATO fallback too!)
      const fwStripe = Math.sin(z * 0.42 + x * 0.05) > 0 ? 1 : 0;
      const greenStripe = Math.sin((x + z) * 0.95) > 0 ? 1 : 0;
      const roughVar = (Math.sin(x * 0.09) * Math.cos(z * 0.09) + 1) * 0.5;

      col.copy(cRoughA).lerp(cRoughB, roughVar);

      if (s.fairwayWeight > 0.001) {
        const fw = fwStripe ? cFairwayLight : cFairwayDark;
        col.lerp(fw, s.fairwayWeight);
      }
      if (s.sandWeight > 0.001) {
        // Stage 2 baked bunker bowl AO: darker sand near steep walls/bottom
        const ao = clamp((1 - s.ny) * 3.2, 0, 0.75);
        this.tmpColor.copy(cSand).lerp(cSandDeep, ao);
        col.lerp(this.tmpColor, s.sandWeight);
      }
      if (s.teeWeight > 0.001) {
        col.lerp(cTee, s.teeWeight);
      }
      if (s.greenWeight > 0.001) {
        const gr = greenStripe ? cGreenLight : cGreenDark;
        col.lerp(gr, s.greenWeight);
      }
      if (s.waterWeight > 0.001) {
        col.lerp(cMud, clamp(s.waterWeight * 0.9, 0, 1));
      }

      // Subtle baked ambient occlusion on steeper terrain slopes & low creases
      const slopeShade = clamp(0.84 + s.ny * 0.16, 0.74, 1.0);
      colors[i * 3] = col.r * slopeShade;
      colors[i * 3 + 1] = col.g * slopeShade;
      colors[i * 3 + 2] = col.b * slopeShade;
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.setAttribute('aSurf', new THREE.BufferAttribute(surfWeights, 4));
    geo.computeVertexNormals();

    let terrainMat: THREE.Material;
    if (this.quality === 'potato') {
      terrainMat = new THREE.MeshLambertMaterial({
        vertexColors: true,
        map: this.textures.turfDetail,
      });
    } else {
      const stdMat = new THREE.MeshStandardMaterial({
        vertexColors: true,
        map: this.textures.turfDetail,
        normalMap: this.textures.turfNormal,
        normalScale: new THREE.Vector2(0.46, 0.46),
        roughnessMap: this.textures.turfRoughness,
        roughness: 0.9,
        metalness: 0.0,
      });
      // Hook CSM first, then chain our Anisotropic Mowing Stripes + SSS + Dynamic Height Blend + Micro Roughness!
      this.csm?.setupMaterial(stdMat);
      applyCinematicTerrainShader(stdMat, this.sunDirUniform);
      terrainMat = stdMat;
    }

    const terrainMesh = new THREE.Mesh(geo, terrainMat);
    terrainMesh.receiveShadow = true;
    this.holeGroup.add(terrainMesh);

    // Seamless distant horizon ground plane blended far past fog distance
    const skirtGeo = new THREE.PlaneGeometry(3200, 3200);
    skirtGeo.rotateX(-Math.PI / 2);
    const skirtMesh = new THREE.Mesh(
      skirtGeo,
      new THREE.MeshBasicMaterial({
        color: hole.theme === 'coastal' ? 0x265f86 : hole.theme === 'desert_links' ? 0x4b5f2e : 0x255320,
      }),
    );
    skirtMesh.position.set(cx, -3.2, cz);
    this.holeGroup.add(skirtMesh);

    // --- 2. Planar Reflections (HIGH) + Beer-Lambert Water Absorption ---
    for (const w of hole.waters) {
      let wMesh: THREE.Mesh;
      if (this.quality === 'potato') {
        const wGeo = new THREE.CircleGeometry(1, 32);
        wGeo.rotateX(-Math.PI / 2);
        wGeo.scale(w.rx * 1.16, 1, w.rz * 1.16);
        wMesh = new THREE.Mesh(
          wGeo,
          new THREE.MeshBasicMaterial({ color: 0x1e6ea8, transparent: true, opacity: 0.88 }),
        );
        wMesh.rotation.y = -w.rot;
      } else {
        wMesh = createCinematicWaterMesh(
          w.rx,
          w.rz,
          this.quality === 'high',
          this.sunDirUniform,
          this.fog.color,
          this.fog.density,
          this.globalTimeUniform,
        );
        wMesh.rotation.z = w.rot;
      }
      wMesh.position.set(w.x, w.level, w.z);
      this.holeGroup.add(wMesh);
    }

    // --- 2b. Instanced Shoreline Rocks (Stage 1 organic grounding!) ---
    if (this.quality !== 'potato' && hole.waters.length > 0) {
      const rockTransforms: THREE.Matrix4[] = [];
      for (const w of hole.waters) {
        const count = Math.min(20, Math.round((w.rx + w.rz) * 0.25));
        for (let i = 0; i < count; i++) {
          const ang = (i / count) * Math.PI * 2 + (hole.index * 0.7 + i * 0.3);
          const rx = Math.cos(ang) * w.rx * 1.02;
          const rz = Math.sin(ang) * w.rz * 1.02;
          const c = Math.cos(w.rot);
          const s = Math.sin(w.rot);
          const wx = w.x + (rx * c - rz * s);
          const wz = w.z + (rx * s + rz * c);
          const ws = sampleCourse(hole, wx, wz);
          // Skip rocks landing directly on the green, tee, or fairway line
          if (ws.greenWeight > 0.05 || ws.teeWeight > 0.05 || ws.fairwayWeight > 0.1) continue;
          if (ws.height < w.level - 0.5 || ws.height > w.level + 2.2) continue;
          const sc = 0.55 + ((i * 37) % 10) * 0.12;
          this.dummyObj.position.set(wx, w.level + 0.05, wz);
          this.dummyObj.rotation.set(i * 0.4, ang, i * 0.2);
          this.dummyObj.scale.set(sc * 1.35, sc * 0.65, sc * 1.1);
          this.dummyObj.updateMatrix();
          rockTransforms.push(this.dummyObj.matrix.clone());
        }
      }
      if (rockTransforms.length > 0) {
        const rockMat = new THREE.MeshStandardMaterial({ color: 0x7c7a72, roughness: 0.9, metalness: 0.02 });
        const rockInst = new THREE.InstancedMesh(this.rockGeo, rockMat, rockTransforms.length);
        rockInst.castShadow = this.quality === 'high';
        rockInst.receiveShadow = true;
        rockTransforms.forEach((m, i) => rockInst.setMatrixAt(i, m));
        rockInst.instanceMatrix.needsUpdate = true;
        this.holeGroup.add(rockInst);
      }
    }

    // --- 3. Real 3D Instanced Forest (1 draw call pines + 1 draw call oaks; sprites only on Potato!) ---
    const treeStep = this.quality === 'potato' ? 2 : 1;
    const pines = hole.trees.filter((t, idx) => t.kind === 'pine' && idx % treeStep === 0);
    const oaks = hole.trees.filter((t, idx) => t.kind === 'oak' && idx % treeStep === 0);

    const makeTreeMat = (fallbackMap: THREE.CanvasTexture): THREE.Material => {
      if (this.quality === 'potato') {
        return new THREE.MeshLambertMaterial({
          map: fallbackMap,
          alphaTest: 0.42,
          side: THREE.DoubleSide,
        });
      }
      const mat = new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.84,
        metalness: 0.0,
      });
      this.csm?.setupMaterial(mat);
      applyFoliageSssAndSway(mat, this.globalTimeUniform, this.sunDirUniform, 3.0, 15.0, 0.22);
      return mat;
    };

    if (pines.length > 0) {
      const pineGeo = this.quality === 'potato' ? buildCrossedTreeGeometry(9.2, 16.0) : this.pine3DGeo;
      const pineInst = new THREE.InstancedMesh(pineGeo, makeTreeMat(this.textures.pineSprite), pines.length);
      pineInst.castShadow = this.quality !== 'potato';
      pineInst.receiveShadow = this.quality !== 'potato';
      pines.forEach((tr, i) => {
        this.dummyObj.position.set(tr.x, tr.y - 0.35, tr.z);
        this.dummyObj.rotation.set(0, tr.rot, 0);
        this.dummyObj.scale.setScalar(tr.scale * (this.quality === 'potato' ? 1 : 0.92));
        this.dummyObj.updateMatrix();
        pineInst.setMatrixAt(i, this.dummyObj.matrix);
      });
      pineInst.instanceMatrix.needsUpdate = true;
      this.holeGroup.add(pineInst);
    }

    if (oaks.length > 0) {
      const oakGeo = this.quality === 'potato' ? buildCrossedTreeGeometry(10.5, 13.0) : this.oak3DGeo;
      const oakInst = new THREE.InstancedMesh(oakGeo, makeTreeMat(this.textures.oakSprite), oaks.length);
      oakInst.castShadow = this.quality !== 'potato';
      oakInst.receiveShadow = this.quality !== 'potato';
      oaks.forEach((tr, i) => {
        this.dummyObj.position.set(tr.x, tr.y - 0.35, tr.z);
        this.dummyObj.rotation.set(0, tr.rot, 0);
        this.dummyObj.scale.setScalar(tr.scale * (this.quality === 'potato' ? 1 : 0.95));
        this.dummyObj.updateMatrix();
        oakInst.setMatrixAt(i, this.dummyObj.matrix);
      });
      oakInst.instanceMatrix.needsUpdate = true;
      this.holeGroup.add(oakInst);
    }

    // Grounded tree shadow discs (Stage 2 grounding, 1 draw call for ALL trees!)
    const visibleTrees = [...pines, ...oaks];
    if (visibleTrees.length > 0) {
      const tsGeo = new THREE.PlaneGeometry(7.2, 7.2);
      tsGeo.rotateX(-Math.PI / 2);
      const tsMat = new THREE.MeshBasicMaterial({
        map: this.textures.blobShadow,
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
      });
      const tsInst = new THREE.InstancedMesh(tsGeo, tsMat, visibleTrees.length);
      visibleTrees.forEach((tr, i) => {
        this.dummyObj.position.set(tr.x + 1.2, tr.y + 0.08, tr.z + 0.9);
        this.dummyObj.rotation.set(0, 0, 0);
        this.dummyObj.scale.setScalar(tr.scale);
        this.dummyObj.updateMatrix();
        tsInst.setMatrixAt(i, this.dummyObj.matrix);
      });
      tsInst.instanceMatrix.needsUpdate = true;
      this.holeGroup.add(tsInst);
    }

    // --- 3b. Instanced Alpha-to-Coverage Foliage (Grass Tufts & Shoreline Reeds with SSS!) ---
    if (this.quality !== 'potato') {
      const tuftMatrices: THREE.Matrix4[] = [];
      const pushTuft = (x: number, z: number, sc: number, rot: number) => {
        const s = sampleCourse(hole, x, z);
        if (s.greenWeight > 0.05 || s.teeWeight > 0.05 || s.sandWeight > 0.12 || s.waterDepth > 0.05) return;
        this.dummyObj.position.set(x, s.height - 0.04, z);
        this.dummyObj.rotation.set(0, rot, 0);
        this.dummyObj.scale.set(sc, sc * (0.85 + (Math.abs(Math.sin(x)) * 0.5)), sc);
        this.dummyObj.updateMatrix();
        tuftMatrices.push(this.dummyObj.matrix.clone());
      };

      // Ring bunkers with crisp overhanging rough grass tufts
      for (const b of hole.bunkers) {
        const n = this.quality === 'high' ? 14 : 8;
        for (let i = 0; i < n; i++) {
          const ang = (i / n) * Math.PI * 2 + b.rot;
          const lx = Math.cos(ang) * (b.rx + 1.15);
          const lz = Math.sin(ang) * (b.rz + 1.15);
          const c = Math.cos(b.rot), sn = Math.sin(b.rot);
          pushTuft(b.x + lx * c - lz * sn, b.z + lx * sn + lz * c, 0.72, ang);
        }
      }
      // Ring water shorelines with reeds
      for (const w of hole.waters) {
        const n = this.quality === 'high' ? 22 : 12;
        for (let i = 0; i < n; i++) {
          const ang = (i / n) * Math.PI * 2;
          const lx = Math.cos(ang) * (w.rx * 1.03);
          const lz = Math.sin(ang) * (w.rz * 1.03);
          const c = Math.cos(w.rot), sn = Math.sin(w.rot);
          pushTuft(w.x + lx * c - lz * sn, w.z + lx * sn + lz * c, 1.15, ang);
        }
      }
      // Clusters at tree bases
      const treeStepTuft = this.quality === 'high' ? 1 : 2;
      for (let i = 0; i < hole.trees.length; i += treeStepTuft) {
        const tr = hole.trees[i];
        pushTuft(tr.x + Math.cos(tr.rot) * 1.4, tr.z + Math.sin(tr.rot) * 1.4, 0.95, tr.rot);
      }

      if (tuftMatrices.length > 0) {
        const tuftMat = new THREE.MeshStandardMaterial({
          map: this.textures.foliageTuft,
          alphaTest: 0.35,
          alphaToCoverage: true,
          side: THREE.DoubleSide,
          roughness: 0.85,
        });
        this.csm?.setupMaterial(tuftMat);
        applyFoliageSssAndSway(tuftMat, this.globalTimeUniform, this.sunDirUniform, 0.15, 1.15, 0.14);
        const tuftInst = new THREE.InstancedMesh(this.tuftGeo, tuftMat, tuftMatrices.length);
        tuftInst.receiveShadow = true;
        tuftMatrices.forEach((m, i) => tuftInst.setMatrixAt(i, m));
        tuftInst.instanceMatrix.needsUpdate = true;
        this.holeGroup.add(tuftInst);
      }
    }

    // --- 4. Course Landmarks: Tee Box Props, 150-Yard Stake, Flagstick, Clubhouse ---
    const teeSurf = sampleCourse(hole, hole.tee.x, hole.tee.z);
    const teeProps = createTeeProps();
    teeProps.position.set(hole.tee.x, teeSurf.height, hole.tee.z);
    this.holeGroup.add(teeProps);

    // 150-yard barber pole along fairway on Par 4s and Par 5s
    if (hole.par >= 4 && hole.yards > 240) {
      const stakeFrac = 1 - 150 / hole.yards;
      const sx = lerp(hole.tee.x, hole.pin.x, stakeFrac) + (hole.centerline[1]?.x ?? 0) * 0.35;
      const sz = -hole.yards * stakeFrac;
      const ss = sampleCourse(hole, sx, sz);
      if (ss.lie !== 'WATER') {
        const stake = createYardageStake();
        stake.position.set(sx, ss.height, sz);
        this.holeGroup.add(stake);
      }
    }

    // Clubhouse behind Hole 1 tee and behind Hole 18 green!
    if (hole.index === 0 || hole.index === 17) {
      const ch = createClubhouse(this.customAssets.clubhouse);
      if (hole.index === 0) {
        const s = sampleCourse(hole, 0, 28);
        ch.position.set(0, s.height, 28);
        ch.rotation.y = Math.PI;
      } else {
        const s = sampleCourse(hole, hole.pin.x, hole.pin.z - 36);
        ch.position.set(hole.pin.x, s.height, hole.pin.z - 36);
      }
      this.holeGroup.add(ch);
    }

    // Iconic arched wooden footbridge leading out to Island Greens (Links #6, Sawgrass #17)!
    if (hole.islandGreen || (hole.index === 5 && (!hole.courseId || hole.courseId === 'links_classic'))) {
      const bridgeY = hole.greenElevation - 0.15;
      const bridge = buildIslandBridge(hole.pin.x + 16, hole.pin.z, bridgeY, hole.pin.x + 48, hole.pin.z + 4, bridgeY + 0.35);
      this.holeGroup.add(bridge);
    }

    // Iconic creek footbridge on Magnolia National Amen Corner & Highlands Burn holes!
    if (hole.hasCreekBridge && hole.waters.length > 0) {
      const creek = hole.waters[0];
      const by = creek.level + 0.35;
      const bridge = buildIslandBridge(creek.x - 2, creek.z + creek.rz + 2, by, creek.x + 2, creek.z - creek.rz - 2, by);
      this.holeGroup.add(bridge);
    }

    // Signature Blooming Azalea Bushes on Magnolia National (The Masters)! (1 draw call!)
    if (hole.theme === 'masters') {
      const azaleaSpecs: Array<{ x: number; y: number; z: number; sc: number; color: number }> = [];
      const azColors = [0xff4f9a, 0xff77b7, 0xe82575, 0xfff3f8, 0xff9ec9];
      const tryAzalea = (x: number, z: number, idx: number) => {
        const s = sampleCourse(hole, x, z);
        if (s.greenWeight > 0.05 || s.teeWeight > 0.08 || s.sandWeight > 0.12 || s.waterDepth > -0.1) return;
        azaleaSpecs.push({ x, y: s.height + 0.35, z, sc: 0.75 + ((idx * 31) % 10) * 0.08, color: azColors[idx % azColors.length] });
      };
      // Frame behind & beside the putting green
      for (let i = 0; i < 24; i++) {
        const ang = -Math.PI * 0.25 + (i / 23) * Math.PI * 1.5;
        const r = 1.28 + ((i * 17) % 10) * 0.05;
        tryAzalea(hole.pin.x + Math.cos(ang) * hole.greenRadiusX * r, hole.pin.z - Math.sin(ang) * hole.greenRadiusZ * r, i);
      }
      // Frame near tee box
      for (let i = 0; i < 10; i++) {
        const side = i % 2 === 0 ? -1 : 1;
        tryAzalea(hole.tee.x + side * (8.5 + (i % 4) * 2.2), hole.tee.z + 3 - i * 1.3, i + 24);
      }
      // Frame creek shorelines
      for (const w of hole.waters) {
        for (let i = 0; i < 12; i++) {
          const ang = (i / 12) * Math.PI * 2;
          tryAzalea(w.x + Math.cos(ang) * (w.rx * 1.06), w.z + Math.sin(ang) * (w.rz * 1.18), i + 40);
        }
      }
      if (azaleaSpecs.length > 0) {
        const azGeo = new THREE.IcosahedronGeometry(0.95, 1);
        const azMat =
          this.quality === 'potato'
            ? new THREE.MeshLambertMaterial({ color: 0xffffff })
            : new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.78 });
        const azInst = new THREE.InstancedMesh(azGeo, azMat, azaleaSpecs.length);
        azInst.castShadow = this.quality !== 'potato';
        azInst.receiveShadow = this.quality !== 'potato';
        const c = new THREE.Color();
        azaleaSpecs.forEach((a, i) => {
          this.dummyObj.position.set(a.x, a.y, a.z);
          this.dummyObj.rotation.set(0, i * 0.8, 0);
          this.dummyObj.scale.set(a.sc * 1.25, a.sc * 0.78, a.sc * 1.15);
          this.dummyObj.updateMatrix();
          azInst.setMatrixAt(i, this.dummyObj.matrix);
          c.setHex(a.color);
          azInst.setColorAt(i, c);
        });
        azInst.instanceMatrix.needsUpdate = true;
        if (azInst.instanceColor) azInst.instanceColor.needsUpdate = true;
        this.holeGroup.add(azInst);
      }
    }

    // --- 4b. Tournament Gallery Spectators (Clustered around Tee Boxes + Fairway & Green!) ---
    this.buildGallerySpectators(hole);

    // Apply CSM shadow cascades to all newly spawned landmarks (clubhouse, bridge, rocks, tee props, gallery)
    this.setupCsmForObject(this.holeGroup);

    // Place flagstick & cup cleanly above the highest local green triangle so it is NEVER buried!
    const pinSurf = sampleCourse(hole, hole.pin.x, hole.pin.z);
    const maxLocalH = Math.max(
      pinSurf.height,
      sampleCourse(hole, hole.pin.x + 1.2, hole.pin.z).height,
      sampleCourse(hole, hole.pin.x - 1.2, hole.pin.z).height,
      sampleCourse(hole, hole.pin.x, hole.pin.z + 1.2).height,
      sampleCourse(hole, hole.pin.x, hole.pin.z - 1.2).height,
    );
    this.flagRig.root.position.set(hole.pin.x, Math.max(pinSurf.height, maxLocalH - 0.02), hole.pin.z);

    // --- 5. Iconic TW2001 Green Contour Slope Grid ---
    this.buildGreenContourGrid(hole);
  }

  private buildGreenContourGrid(hole: HoleDef): void {
    // Dispose old grid children
    while (this.greenGridGroup.children.length > 0) {
      const c = this.greenGridGroup.children[0];
      this.greenGridGroup.remove(c);
      if ((c as THREE.Mesh).geometry) (c as THREE.Mesh).geometry.dispose();
    }
    this.greenBeads = null;
    this.greenBeadData = [];

    const rx = hole.greenRadiusX;
    const rz = hole.greenRadiusZ;
    const spacing = 2.0; // 2-yard contour grid squares (authentic TW2001!)
    const linePts: number[] = [];

    const minX = hole.pin.x - rx - 1;
    const maxX = hole.pin.x + rx + 1;
    const minZ = hole.pin.z - rz - 1;
    const maxZ = hole.pin.z + rz + 1;

    // Grid lines running along Z
    for (let x = minX; x <= maxX; x += spacing) {
      for (let z = minZ; z < maxZ; z += 1.0) {
        const s0 = sampleCourse(hole, x, z);
        const s1 = sampleCourse(hole, x, z + 1.0);
        if (s0.greenWeight > 0.45 && s1.greenWeight > 0.45) {
          linePts.push(x, s0.height + 0.04, z, x, s1.height + 0.04, z + 1.0);
        }
      }
    }
    // Grid lines running along X
    for (let z = minZ; z <= maxZ; z += spacing) {
      for (let x = minX; x < maxX; x += 1.0) {
        const s0 = sampleCourse(hole, x, z);
        const s1 = sampleCourse(hole, x + 1.0, z);
        if (s0.greenWeight > 0.45 && s1.greenWeight > 0.45) {
          linePts.push(x, s0.height + 0.04, z, x + 1.0, s1.height + 0.04, z);
        }
      }
    }

    if (linePts.length > 0) {
      const lGeo = new THREE.BufferGeometry();
      lGeo.setAttribute('position', new THREE.Float32BufferAttribute(linePts, 3));
      const lMat = new THREE.LineBasicMaterial({ color: 0xeaffd0, transparent: true, opacity: 0.42 });
      this.greenGridGroup.add(new THREE.LineSegments(lGeo, lMat));
    }

    // Animated moving slope beads at every green cell center!
    for (let x = minX + 1; x <= maxX - 1; x += spacing) {
      for (let z = minZ + 1; z <= maxZ - 1; z += spacing) {
        const s = sampleCourse(hole, x, z);
        if (s.greenWeight > 0.55) {
          const slopeMag = Math.hypot(s.nx, s.nz);
          this.greenBeadData.push({
            x,
            z,
            sx: s.nx,
            sz: s.nz,
            slopeMag,
            phase: ((x * 0.37 + z * 0.53) % 1 + 1) % 1,
          });
        }
      }
    }

    if (this.greenBeadData.length > 0) {
      const bGeo = new THREE.SphereGeometry(0.085, 6, 4);
      const bMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
      this.greenBeads = new THREE.InstancedMesh(bGeo, bMat, this.greenBeadData.length);
      this.greenBeads.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      const cFlat = new THREE.Color(0x9ff763);
      const cMed = new THREE.Color(0xffd24c);
      const cSteep = new THREE.Color(0xff5238);
      this.greenBeadData.forEach((b, i) => {
        const t = clamp(b.slopeMag / 0.075, 0, 1);
        this.tmpColor.copy(t < 0.5 ? cFlat.clone().lerp(cMed, t * 2) : cMed.clone().lerp(cSteep, (t - 0.5) * 2));
        this.greenBeads!.setColorAt(i, this.tmpColor);
      });
      if (this.greenBeads.instanceColor) this.greenBeads.instanceColor.needsUpdate = true;
      this.greenGridGroup.add(this.greenBeads);
    }
  }

  private buildGallerySpectators(hole: HoleDef): void {
    this.spectatorBodies = null;
    this.spectatorHeads = null;
    this.spectatorBase = [];

    const specs: Array<{ x: number; y: number; z: number; yaw: number; scale: number; phase: number; color: number }> = [];
    const palette = [
      0xd62828, 0x1f5fd1, 0xe8b931, 0xf4f4f0, 0x2e9e44,
      0x5ba6db, 0xe5766e, 0x141f3d, 0xf29f24, 0x8a4baf,
    ];
    let seed = (hole.index + 1) * 48271;
    const rnd = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    const tryAdd = (x: number, z: number, lookX: number, lookZ: number) => {
      if (x < hole.bounds.minX + 10 || x > hole.bounds.maxX - 10 || z < hole.bounds.minZ + 10 || z > hole.bounds.maxZ - 10) return;
      const s = sampleCourse(hole, x, z);
      if (s.waterDepth > -0.25 || s.sandWeight > 0.15 || s.greenWeight > 0.08 || s.teeWeight > 0.15) return;
      const yaw = Math.atan2(lookX - x, lookZ - z);
      specs.push({
        x,
        y: s.height,
        z,
        yaw,
        scale: 0.88 + rnd() * 0.24,
        phase: rnd() * Math.PI * 2,
        color: palette[Math.floor(rnd() * palette.length)],
      });
    };

    const density = this.quality === 'potato' ? 0.45 : this.quality === 'standard' ? 0.8 : 1.0;

    // 1) DENSE TEE BOX GALLERY (clustered left, right & behind tee box — classic PGA Tour!)
    const teeCount = Math.round(44 * density);
    for (let i = 0; i < teeCount; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const row = Math.floor(i / 14); // 2–3 rows deep
      const lateral = side * (9.5 + row * 1.9 + rnd() * 2.2);
      const along = 6.5 - (i % 14) * 1.55 + (rnd() - 0.5) * 1.1;
      tryAdd(hole.tee.x + lateral, hole.tee.z + along, hole.tee.x, hole.tee.z - 8);
    }

    // 2) FAIRWAY GALLERY POCKETS up and down both sides of the hole
    const fwCount = Math.round((hole.par === 3 ? 16 : 42) * density);
    for (let i = 0; i < fwCount; i++) {
      const frac = 0.16 + (i / Math.max(1, fwCount)) * 0.72;
      const segs = hole.centerline.length - 1;
      const f = frac * segs;
      const idx = Math.min(segs - 1, Math.floor(f));
      const a = hole.centerline[idx];
      const b = hole.centerline[idx + 1];
      const t = f - idx;
      const cx = lerp(a.x, b.x, t);
      const cz = lerp(a.z, b.z, t);
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz) || 1;
      const rx = -dz / len;
      const rz = dx / len;
      const side = i % 2 === 0 ? -1 : 1;
      const distOut = hole.fairwayWidth + 5.5 + rnd() * 5.0;
      tryAdd(cx + rx * side * distOut, cz + rz * side * distOut, cx, cz);
    }

    // 3) GREENSIDE GALLERY ringing the back & sides of the putting green
    const greenCount = Math.round(28 * density);
    for (let i = 0; i < greenCount; i++) {
      const ang = -Math.PI * 0.15 + (i / Math.max(1, greenCount - 1)) * Math.PI * 1.3;
      const gx = hole.pin.x + Math.cos(ang) * (hole.greenRadiusX + 6.5 + rnd() * 3.5);
      const gz = hole.pin.z - Math.sin(ang) * (hole.greenRadiusZ + 6.5 + rnd() * 3.5);
      tryAdd(gx, gz, hole.pin.x, hole.pin.z);
    }

    if (specs.length === 0) return;

    const bodyMat =
      this.quality === 'potato'
        ? new THREE.MeshLambertMaterial({ vertexColors: true })
        : new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });
    const headMat =
      this.quality === 'potato'
        ? new THREE.MeshLambertMaterial({ color: 0xe4b896 })
        : new THREE.MeshStandardMaterial({ color: 0xe4b896, roughness: 0.72 });

    const bodies = new THREE.InstancedMesh(this.specBodyGeo, bodyMat, specs.length);
    const heads = new THREE.InstancedMesh(this.specHeadGeo, headMat, specs.length);
    bodies.castShadow = this.quality !== 'potato';
    bodies.receiveShadow = this.quality !== 'potato';

    const col = new THREE.Color();
    specs.forEach((sp, i) => {
      this.dummyObj.position.set(sp.x, sp.y, sp.z);
      this.dummyObj.rotation.set(0, sp.yaw, 0);
      this.dummyObj.scale.setScalar(sp.scale);
      this.dummyObj.updateMatrix();
      bodies.setMatrixAt(i, this.dummyObj.matrix);
      heads.setMatrixAt(i, this.dummyObj.matrix);
      col.setHex(sp.color);
      bodies.setColorAt(i, col);
      this.spectatorBase.push({ x: sp.x, y: sp.y, z: sp.z, yaw: sp.yaw, scale: sp.scale, phase: sp.phase });
    });
    bodies.instanceMatrix.needsUpdate = true;
    heads.instanceMatrix.needsUpdate = true;
    if (bodies.instanceColor) bodies.instanceColor.needsUpdate = true;

    this.spectatorBodies = bodies;
    this.spectatorHeads = heads;
    this.holeGroup.add(bodies, heads);
  }

  private disposeHoleGroup(): void {
    while (this.holeGroup.children.length > 0) {
      const obj = this.holeGroup.children[0];
      this.holeGroup.remove(obj);
      obj.traverse((child) => {
        const m = child as THREE.Mesh;
        if (
          m.geometry &&
          m.geometry !== this.pine3DGeo &&
          m.geometry !== this.oak3DGeo &&
          m.geometry !== this.rockGeo &&
          m.geometry !== this.tuftGeo &&
          m.geometry !== this.specBodyGeo &&
          m.geometry !== this.specHeadGeo
        ) {
          m.geometry.dispose();
        }
        if (m.material) {
          const mats = Array.isArray(m.material) ? m.material : [m.material];
          mats.forEach((mt) => mt.dispose());
        }
      });
    }
  }

  /* ------------------------------------------------------------------ */
  /* Particle & Tracer Effects                                          */
  /* ------------------------------------------------------------------ */

  clearTracer(): void {
    this.tracerPositions.length = 0;
    this.tracerGeom.setDrawRange(0, 0);
  }

  pushTracerPoint(pos: Vec3): void {
    const last = this.tracerPositions[this.tracerPositions.length - 1];
    if (last && last.distanceToSquared(this.tmpVec.set(pos.x, pos.y, pos.z)) < 0.22) return;
    this.tracerPositions.push(new THREE.Vector3(pos.x, pos.y, pos.z));
    if (this.tracerPositions.length > this.tracerMaxPts) this.tracerPositions.shift();
    const arr = (this.tracerGeom.attributes.position as THREE.BufferAttribute).array as Float32Array;
    for (let i = 0; i < this.tracerPositions.length; i++) {
      const p = this.tracerPositions[i];
      arr[i * 3] = p.x;
      arr[i * 3 + 1] = p.y;
      arr[i * 3 + 2] = p.z;
    }
    this.tracerGeom.attributes.position.needsUpdate = true;
    this.tracerGeom.setDrawRange(0, this.tracerPositions.length);
  }

  spawnParticles(
    kind: 'divot' | 'sand' | 'water' | 'leaves' | 'celebrate',
    pos: Vec3,
    intensity = 1.0,
  ): void {
    const mult = this.quality === 'potato' ? 0.45 : this.quality === 'standard' ? 0.85 : 1.0;
    const count = Math.max(4, Math.round((kind === 'celebrate' ? 48 : kind === 'water' ? 32 : 18) * intensity * mult));

    if (kind === 'water') {
      this.waterRingMesh.position.set(pos.x, pos.y + 0.05, pos.z);
      this.waterRingMesh.scale.setScalar(0.5);
      this.waterRingMesh.visible = true;
      this.waterRingLife = 1.0;
    }

    // Dynamic ground divot / pitch-mark decal on turf impacts!
    if (kind === 'divot' && this.quality !== 'potato' && this.decalPool.length > 0) {
      const dm = this.decalPool[this.decalCursor];
      this.decalCursor = (this.decalCursor + 1) % this.decalPool.length;
      dm.position.set(pos.x, pos.y + 0.03, pos.z);
      dm.rotation.y = Math.random() * Math.PI * 2;
      const sc = 0.75 + intensity * 0.45;
      dm.scale.set(sc, 1, sc);
      dm.visible = true;
    }

    if (kind === 'celebrate') {
      this.cheerTimer = 2.4;
    }

    this.gpuParticles.emit(kind, pos, this.lastTimeSec, count, intensity);
  }

  /* ------------------------------------------------------------------ */
  /* Per-Frame Update & Render                                          */
  /* ------------------------------------------------------------------ */

  renderFrame(state: RenderFrameState): void {
    const hole = this.currentHole;
    if (!hole) return;

    const { dt, timeSec } = state;
    this.lastTimeSec = timeSec;

    // 1. Update global shader time (water ripples, foliage wind sway, GPU ballistic particles)
    this.globalTimeUniform.value = timeSec;
    this.gpuParticles.update(timeSec);

    // 2. Update flagstick waving in wind (auto-pull pole only inside ~10 ft / 3.5 yd so target is always clear!)
    updateFlagWind(this.flagRig, state.windWorldRad, state.windMph, timeSec);
    const pinDist = dist2D(state.ballPos.x, state.ballPos.z, hole.pin.x, hole.pin.z);
    this.flagRig.poleGroup.visible = !(state.ballLie === 'GREEN' && pinDist < 3.5);

    // 3. Update golfer model, Locker Room apparel, club finish & animation
    const showGolfer = state.screen === 'game' || state.showcaseMode;
    this.golferRig.root.visible = showGolfer;
    this.golferShadow.visible = showGolfer;
    if (showGolfer) {
      this.golferRig.root.position.set(state.golferPos.x, state.golferPos.y, state.golferPos.z);
      // In Locker Room showcase, gently rotate golfer on a 3D turntable so you see front, crest, hair & shoes!
      this.golferRig.root.rotation.y = state.showcaseMode ? timeSec * 0.55 - 0.6 : -state.aimYaw;
      applyGolferAppearance(
        this.golferRig,
        state.appearance,
        state.useShirtOverride ? state.shirtColor : undefined,
      );
      setGolferClubKind(this.golferRig, state.club.kind);
      updateGolferPose(
        this.golferRig,
        state.showcaseMode ? 'idle' : state.swingPhase,
        state.showcaseMode ? 0 : state.swingPower,
        state.swingAnimT,
        timeSec,
        state.club.kind === 'putter',
      );
      // Place contact blob shadow directly under golfer's stance
      const yawForShadow = state.showcaseMode ? -this.golferRig.root.rotation.y : state.aimYaw;
      const sideSign = state.appearance.character?.handedness === 'left' ? -1 : 1;
      const gx = state.golferPos.x - Math.cos(yawForShadow) * 0.78 * sideSign;
      const gz = state.golferPos.z - Math.sin(yawForShadow) * 0.78 * sideSign;
      this.golferShadow.position.set(gx, state.golferPos.y + 0.04, gz);
    }

    // 4. Update ball mesh (with equipped Locker Room ball color!) & contact shadow
    const ballMat = this.ballMesh.material as THREE.MeshPhysicalMaterial;
    ballMat.color.set(state.appearance.ball.color);
    this.ballMesh.visible = showGolfer && !state.ballHoledOut;
    this.ballShadow.visible = this.ballMesh.visible;
    if (this.ballMesh.visible) {
      const camDist = this.camera.position.distanceTo(this.tmpVec.set(state.ballPos.x, state.ballPos.y, state.ballPos.z));
      const visScale = clamp(1 + Math.max(0, camDist - 12) * 0.016, 1.0, 2.8);
      this.ballMesh.scale.setScalar(visScale);
      this.ballMesh.position.set(state.ballPos.x, state.ballPos.y + BALL_RADIUS * visScale * 0.7, state.ballPos.z);

      const surf = sampleCourse(hole, state.ballPos.x, state.ballPos.z);
      const agl = Math.max(0, state.ballPos.y - surf.height);
      const shScale = clamp(1 + agl * 0.09, 0.7, 3.2);
      this.ballShadow.position.set(state.ballPos.x, surf.height + 0.035, state.ballPos.z);
      this.ballShadow.scale.setScalar(shScale);
      (this.ballShadow.material as THREE.MeshBasicMaterial).opacity = clamp(0.72 - agl * 0.03, 0.12, 0.72);
    }

    // 5. Render resting balls for other players in multiplayer rounds
    this.syncOtherBalls(state.otherBalls, showGolfer);

    // 6. Update 3D Aim Arc & Landing Reticle (only while aiming, hidden during flight/menu)
    const showAim =
      showGolfer &&
      state.aimPreview !== null &&
      (state.swingPhase === 'idle' || state.swingPhase === 'putting' || state.swingPhase === 'power');
    this.aimGroup.visible = showAim;
    if (showAim && state.aimPreview) {
      const pts = state.aimPreview.points;
      const count = Math.min(64, pts.length);
      this.aimDots.count = count;
      for (let i = 0; i < count; i++) {
        const p = pts[i];
        const s = state.club.kind === 'putter' ? 0.42 : 0.75 + (i / count) * 0.9;
        this.dummyObj.position.set(p.x, p.y, p.z);
        this.dummyObj.rotation.set(0, 0, 0);
        this.dummyObj.scale.setScalar(s);
        this.dummyObj.updateMatrix();
        this.aimDots.setMatrixAt(i, this.dummyObj.matrix);
      }
      this.aimDots.instanceMatrix.needsUpdate = true;

      const lp = state.aimPreview.landingPos;
      this.landingRing.position.set(lp.x, lp.y + 0.08, lp.z);
      const pulse = 1 + Math.sin(timeSec * 5.0) * 0.1;
      const ringScale = state.club.kind === 'putter' ? 0.32 * pulse : (state.cameraMode === 'overhead' ? 2.4 : 1.15) * pulse;
      this.landingRing.scale.setScalar(ringScale);
      const lie = state.aimPreview.landingLie;
      this.landingRingMat.color.setHex(
        lie === 'WATER' ? 0xff4040 : lie === 'GREEN' || lie === 'FAIRWAY' ? 0xffe66b : 0xffa640,
      );
    }

    // 7. Update Iconic Green Contour Grid + Flowing Slope Beads when on the Green!
    const showGrid = showGolfer && state.ballLie === 'GREEN' && !state.ballHoledOut;
    this.greenGridGroup.visible = showGrid;
    if (showGrid && this.greenBeads) {
      for (let i = 0; i < this.greenBeadData.length; i++) {
        const b = this.greenBeadData[i];
        const speed = 0.25 + b.slopeMag * 28.0;
        const t = ((b.phase + timeSec * speed) % 1 + 1) % 1;
        const dirLen = b.slopeMag > 0.002 ? 1 / b.slopeMag : 0;
        const off = (t - 0.5) * 1.55;
        const bx = b.x + b.sx * dirLen * off;
        const bz = b.z + b.sz * dirLen * off;
        const by = sampleCourse(hole, bx, bz).height + 0.075;
        const fade = Math.sin(t * Math.PI); // smooth shrink at cell edges
        this.dummyObj.position.set(bx, by, bz);
        this.dummyObj.rotation.set(0, 0, 0);
        this.dummyObj.scale.setScalar(0.45 + fade * 0.85);
        this.dummyObj.updateMatrix();
        this.greenBeads.setMatrixAt(i, this.dummyObj.matrix);
      }
      this.greenBeads.instanceMatrix.needsUpdate = true;
    }

    // 8. Update Particles, Water Splash Ring & Gallery Spectator Cheer Bounce
    this.updateParticles(dt);
    if (this.cheerTimer > 0 && this.spectatorBodies && this.spectatorHeads) {
      this.cheerTimer = Math.max(0, this.cheerTimer - dt);
      const amp = this.cheerTimer > 0 ? Math.min(1, this.cheerTimer) * 0.28 : 0;
      for (let i = 0; i < this.spectatorBase.length; i++) {
        const sp = this.spectatorBase[i];
        const hop = amp > 0 ? Math.abs(Math.sin(timeSec * 9.5 + sp.phase)) * amp : 0;
        this.dummyObj.position.set(sp.x, sp.y + hop, sp.z);
        this.dummyObj.rotation.set(0, sp.yaw, 0);
        this.dummyObj.scale.setScalar(sp.scale);
        this.dummyObj.updateMatrix();
        this.spectatorBodies.setMatrixAt(i, this.dummyObj.matrix);
        this.spectatorHeads.setMatrixAt(i, this.dummyObj.matrix);
      }
      this.spectatorBodies.instanceMatrix.needsUpdate = true;
      this.spectatorHeads.instanceMatrix.needsUpdate = true;
    }

    // 9. Update Camera (Menu Flyover / Broadcast Follow / Putting / Overhead)
    this.updateCamera(state, hole);

    // 10. Keep sky dome, physical sky, sun sprite, wind wisps, and CSM cascades synced!
    this.skyMesh.position.copy(this.camera.position);
    this.physicalSky.position.copy(this.camera.position);
    this.sunSprite.position.set(
      this.camera.position.x + 480,
      this.camera.position.y + 260,
      this.camera.position.z - 310,
    );

    const shadowFocus = showGolfer ? state.ballPos : { x: hole.tee.x, y: hole.teeElevation, z: hole.tee.z - 40 };
    if (this.csm) {
      this.camera.updateMatrixWorld();
      this.csm.update();
    } else {
      this.sunLight.target.position.set(shadowFocus.x, shadowFocus.y, shadowFocus.z);
      this.sunLight.position.set(shadowFocus.x + 145, shadowFocus.y + 78, shadowFocus.z + 98);
    }

    if (this.windWispMesh.visible) {
      const wx = Math.sin(state.windWorldRad) * Math.max(1.5, state.windMph * 0.55);
      const wz = -Math.cos(state.windWorldRad) * Math.max(1.5, state.windMph * 0.55);
      for (let i = 0; i < this.windWisps.length; i++) {
        const w = this.windWisps[i];
        w.x += wx * dt;
        w.z += wz * dt;
        // Wrap around focus area
        const rx = w.x - shadowFocus.x;
        const rz = w.z - shadowFocus.z;
        if (rx > 48) w.x -= 96;
        if (rx < -48) w.x += 96;
        if (rz > 48) w.z -= 96;
        if (rz < -48) w.z += 96;

        this.dummyObj.position.set(w.x, shadowFocus.y + w.y + Math.sin(timeSec * 2 + w.phase) * 0.5, w.z);
        this.dummyObj.rotation.set(0, -state.windWorldRad + Math.PI / 2, 0);
        this.dummyObj.scale.set(0.6 + state.windMph * 0.06, 1, 1);
        this.dummyObj.updateMatrix();
        this.windWispMesh.setMatrixAt(i, this.dummyObj.matrix);
      }
      this.windWispMesh.instanceMatrix.needsUpdate = true;
    }

    // Stage 5: On HIGH, render once to Hardware DepthTexture -> SSAO + Volumetric Fog + Subtle DoF + HDR Bloom + ACES!
    if (this.composer && this.sceneTarget && this.postPass && this.quality === 'high') {
      this.renderer.setRenderTarget(this.sceneTarget);
      this.renderer.clear();
      this.renderer.render(this.scene, this.camera);
      this.renderer.setRenderTarget(null);

      // Update world-reconstruction matrix, sun screen pos (for radial god rays) & dynamic DoF focus
      this.invProjView.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse).invert();
      this.postPass.uniforms.uInvProjView.value.copy(this.invProjView);
      this.postPass.uniforms.uCameraPos.value.copy(this.camera.position);
      this.postPass.uniforms.uFogColor.value.copy(this.fog.color);
      this.postPass.uniforms.uFogHeight.value = Math.min(hole.teeElevation, hole.greenElevation) + 3.0;
      this.postPass.uniforms.uTime.value = timeSec;

      // Project sun direction into screen UV space for subtle radial light shafts when facing the sun
      const sunWorld = this.tmpVec.copy(this.camera.position).addScaledVector(this.sunDirUniform.value, 500);
      const camForward = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
      const sunFacing = clamp(camForward.dot(this.sunDirUniform.value) * 1.4 - 0.15, 0, 1);
      sunWorld.project(this.camera);
      this.postPass.uniforms.uSunScreenPos.value.set(sunWorld.x * 0.5 + 0.5, sunWorld.y * 0.5 + 0.5);
      this.postPass.uniforms.uSunVisible.value = state.cameraMode === 'overhead' ? 0 : sunFacing;
      const focusTarget = showGolfer ? state.ballPos : { x: hole.pin.x, y: hole.greenElevation, z: hole.pin.z };
      const focusDist = this.camera.position.distanceTo(this.tmpVec.set(focusTarget.x, focusTarget.y, focusTarget.z));
      this.postPass.uniforms.uFocusDist.value = Math.max(4.0, focusDist);
      // Keep Overhead Camera & Menu flyover tack-sharp; subtle telephoto broadcast DoF during golf camera!
      this.postPass.uniforms.uDofStrength.value = state.cameraMode === 'overhead' || !showGolfer ? 0.0 : 0.48;

      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }

  private syncOtherBalls(otherBalls: Array<{ pos: Vec3; color: string }>, visible: boolean): void {
    this.otherBallGroup.visible = visible;
    while (this.otherBallGroup.children.length > otherBalls.length) {
      const c = this.otherBallGroup.children[this.otherBallGroup.children.length - 1];
      this.otherBallGroup.remove(c);
    }
    while (this.otherBallGroup.children.length < otherBalls.length) {
      const grp = new THREE.Group();
      const b = new THREE.Mesh(
        new THREE.SphereGeometry(BALL_RADIUS * 1.15, 10, 8),
        new THREE.MeshBasicMaterial({ color: 0xffffff }),
      );
      b.position.y = BALL_RADIUS;
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.18, 0.3, 14),
        new THREE.MeshBasicMaterial({ color: 0xffd967, side: THREE.DoubleSide }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.04;
      grp.add(b, ring);
      this.otherBallGroup.add(grp);
    }
    for (let i = 0; i < otherBalls.length; i++) {
      const ob = otherBalls[i];
      const grp = this.otherBallGroup.children[i];
      grp.position.set(ob.pos.x, ob.pos.y, ob.pos.z);
      const ring = grp.children[1] as THREE.Mesh;
      (ring.material as THREE.MeshBasicMaterial).color.set(ob.color);
    }
  }

  private updateParticles(dt: number): void {
    if (this.waterRingLife > 0) {
      this.waterRingLife = Math.max(0, this.waterRingLife - dt * 1.15);
      const progress = 1 - this.waterRingLife;
      this.waterRingMesh.scale.setScalar(0.5 + progress * 6.5);
      (this.waterRingMesh.material as THREE.MeshBasicMaterial).opacity = this.waterRingLife * 0.85;
      if (this.waterRingLife <= 0) this.waterRingMesh.visible = false;
    }
  }

  private updateCamera(state: RenderFrameState, hole: HoleDef): void {
    const desiredPos = new THREE.Vector3();
    const desiredTarget = new THREE.Vector3();
    let lerpRate = 6.5;

    if (state.showcaseMode) {
      // Crisp close-up 3D Locker Room showcase camera framing the golfer on the left side of the screen!
      const gx = state.golferPos.x;
      const gy = state.golferPos.y;
      const gz = state.golferPos.z;
      desiredPos.set(gx + 1.5, gy + 1.55, gz + 3.6);
      desiredTarget.set(gx + 0.85, gy + 1.05, gz);
      lerpRate = 7.0;
    } else if (state.screen !== 'game') {
      // Sweeping scenic championship flyover behind menus/lobby/results!
      const t = state.timeSec * 0.14;
      const midZ = -hole.yards * 0.5;
      desiredPos.set(
        Math.sin(t) * 78,
        28 + Math.sin(t * 1.7) * 6,
        midZ + Math.cos(t) * (hole.yards * 0.42),
      );
      desiredTarget.set(hole.pin.x * 0.5, hole.greenElevation + 2, midZ - 35);
      lerpRate = 2.5;
    } else if (state.cameraMode === 'overhead') {
      // High tactical top-down course cam!
      const mx = (state.ballPos.x + hole.pin.x) * 0.5 + state.overheadPanOffset.x;
      const mz = (state.ballPos.z + hole.pin.z) * 0.5 + state.overheadPanOffset.z;
      const span = Math.max(38, dist2D(state.ballPos.x, state.ballPos.z, hole.pin.x, hole.pin.z) * 0.72);
      const h = clamp(span * 1.38, 36, 260);
      desiredPos.set(mx, Math.max(state.ballPos.y, hole.greenElevation) + h, mz + h * 0.24);
      desiredTarget.set(mx, hole.greenElevation, mz);
      lerpRate = 7.0;
    } else if (state.swingPhase === 'flight') {
      // Dynamic EA Sports broadcast flight & green landing cam!
      const dx = Math.sin(state.aimYaw);
      const dz = -Math.cos(state.aimYaw);
      const pinDist = dist2D(state.ballPos.x, state.ballPos.z, hole.pin.x, hole.pin.z);

      if (state.ballLie === 'GREEN' || (state.ballRolling && pinDist < 22)) {
        // Tight dramatic low green follow cam looking toward pin!
        const toPinX = hole.pin.x - state.ballPos.x;
        const toPinZ = hole.pin.z - state.ballPos.z;
        const d = Math.hypot(toPinX, toPinZ) || 1;
        const nx = pinDist > 0.8 ? toPinX / d : dx;
        const nz = pinDist > 0.8 ? toPinZ / d : dz;
        desiredPos.set(
          state.ballPos.x - nx * 5.2,
          state.ballPos.y + 2.4,
          state.ballPos.z - nz * 5.2,
        );
        desiredTarget.set(
          lerp(state.ballPos.x, hole.pin.x, 0.45),
          state.ballPos.y + 0.3,
          lerp(state.ballPos.z, hole.pin.z, 0.45),
        );
        lerpRate = 5.0;
      } else {
        // Classic soaring behind-the-ball follow camera
        const backDist = state.ballInAir ? 9.5 : 7.5;
        const upDist = state.ballInAir ? 4.4 : 3.4;
        desiredPos.set(
          state.ballPos.x - dx * backDist,
          Math.max(sampleCourse(hole, state.ballPos.x - dx * backDist, state.ballPos.z - dz * backDist).height + 1.8, state.ballPos.y + upDist),
          state.ballPos.z - dz * backDist,
        );
        desiredTarget.set(
          state.ballPos.x + dx * 18,
          state.ballPos.y + 0.8,
          state.ballPos.z + dz * 18,
        );
        lerpRate = 4.6;
      }
    } else {
      // Address / Aiming Cam (behind the golfer looking down target line!)
      const dx = Math.sin(state.aimYaw);
      const dz = -Math.cos(state.aimYaw);
      // Right vector of aim: (-dz, dx)
      const rx = -dz;
      const rz = dx;
      const isPutting = state.ballLie === 'GREEN' || state.club.kind === 'putter';

      if (isPutting) {
        // Low crisp green-reading putt camera
        const px = state.ballPos.x - dx * 4.4 + rx * 0.25;
        const pz = state.ballPos.z - dz * 4.4 + rz * 0.25;
        const groundH = sampleCourse(hole, px, pz).height;
        desiredPos.set(px, Math.max(state.ballPos.y + 2.05, groundH + 1.35), pz);
        desiredTarget.set(
          state.ballPos.x + dx * 11,
          state.ballPos.y + 0.15,
          state.ballPos.z + dz * 11,
        );
      } else {
        // Classic TW2001 over-the-shoulder broadcast tee/fairway cam (with hillside ground clearance!)
        const px = state.ballPos.x - dx * 6.4 + rx * 0.45;
        const pz = state.ballPos.z - dz * 6.4 + rz * 0.45;
        const groundH = sampleCourse(hole, px, pz).height;
        desiredPos.set(px, Math.max(state.ballPos.y + 3.05, groundH + 2.1), pz);
        desiredTarget.set(
          state.ballPos.x + dx * 42,
          state.ballPos.y + 2.6,
          state.ballPos.z + dz * 42,
        );
      }
      lerpRate = 8.5;
    }

    if (!this.camSnapped) {
      this.camPos.copy(desiredPos);
      this.camTarget.copy(desiredTarget);
      this.camSnapped = true;
    } else {
      const a = 1 - Math.exp(-lerpRate * state.dt);
      this.camPos.lerp(desiredPos, a);
      this.camTarget.lerp(desiredTarget, a);
    }

    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camTarget);
  }

  snapCamera(): void {
    this.camSnapped = false;
  }

  destroy(): void {
    this.disposeHoleGroup();
    this.disposePostPipeline();
    if (this.csm) {
      this.csm.remove();
      this.csm.dispose();
      this.csm = null;
    }
    this.gpuParticles.dispose();
    this.pine3DGeo.dispose();
    this.oak3DGeo.dispose();
    this.rockGeo.dispose();
    this.tuftGeo.dispose();
    this.specBodyGeo.dispose();
    this.specHeadGeo.dispose();
    this.pmremEnv?.dispose();
    this.renderer.dispose();
  }
}
