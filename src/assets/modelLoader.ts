import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { CharacterProfile, FacialHair, HairStyle, Handedness } from '../game/career';
import type { ApparelItemDef, ClubSetDef } from '../game/progression';
import type { ClubSpec } from '../game/types';
import type { SwingPhase } from '../ui/golfUI';

export interface GolferAppearance {
  shirt: ApparelItemDef;
  pants: ApparelItemDef;
  shoes: ApparelItemDef;
  headwear: ApparelItemDef;
  ball: ApparelItemDef;
  clubSet: ClubSetDef;
  character?: CharacterProfile;
}

export interface GolferRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  hipsGroup: THREE.Group;
  torsoPivot: THREE.Group;
  headPivot: THREE.Group;
  armSwingPivot: THREE.Group;
  clubPivot: THREE.Group;
  proceduralClubShafts: THREE.Object3D[];
  facePatchMesh: THREE.Mesh;
  shirtMaterials: (THREE.MeshStandardMaterial | THREE.MeshLambertMaterial)[];
  skinMaterial: THREE.MeshStandardMaterial;
  faceMaterial: THREE.MeshStandardMaterial;
  hairMaterials: [THREE.MeshStandardMaterial, THREE.MeshStandardMaterial, THREE.MeshStandardMaterial];
  hairGroups: Record<Exclude<HairStyle, 'bald'>, THREE.Group>;
  lastFaceKey: string;
  handedness: Handedness;
  pantsMaterial: THREE.MeshStandardMaterial;
  shoeMaterial: THREE.MeshPhysicalMaterial;
  shoeLaceMaterial: THREE.MeshStandardMaterial;
  shoeSoleMaterial: THREE.MeshStandardMaterial;
  shaftMaterial: THREE.MeshPhysicalMaterial;
  clubHeadMaterial: THREE.MeshPhysicalMaterial;
  clubFaceMaterial: THREE.MeshPhysicalMaterial;
  crestMesh: THREE.Mesh;
  emblemTextures: Record<string, THREE.CanvasTexture>;
  headwear: {
    cap: THREE.Group;
    capMat: THREE.MeshStandardMaterial;
    visor: THREE.Group;
    visorMat: THREE.MeshStandardMaterial;
    bucket: THREE.Group;
    bucketMat: THREE.MeshStandardMaterial;
    bucketBandMat: THREE.MeshStandardMaterial;
  };
  clubHeads: {
    wood: THREE.Object3D;
    iron: THREE.Object3D;
    wedge: THREE.Object3D;
    putter: THREE.Object3D;
  };
  customModelContainer: THREE.Group;
  isCustomModel: boolean;
}

export interface CustomAssetOverrides {
  golfer?: THREE.Group;
  clubhouse?: THREE.Group;
  flag?: THREE.Group;
  tree_pine?: THREE.Group;
  tree_oak?: THREE.Group;
  club_driver?: THREE.Group;
  club_iron?: THREE.Group;
  club_putter?: THREE.Group;
}

/* ------------------------------------------------------------------ */
/* Native Blockbench (.bbmodel) JSON parser                            */
/* Lets users drop raw Blockbench project files directly into          */
/* public/models/ or drag-and-drop onto the game window!               */
/* ------------------------------------------------------------------ */

interface BBElement {
  uuid?: string;
  name?: string;
  from: [number, number, number];
  to: [number, number, number];
  origin?: [number, number, number];
  rotation?: [number, number, number];
  color?: number;
  faces?: Record<string, { uv?: [number, number, number, number]; texture?: number | null }>;
}

interface BBTexture {
  source?: string; // data:image/png;base64,...
  name?: string;
}

interface BBOutlinerNode {
  name: string;
  origin?: [number, number, number];
  rotation?: [number, number, number];
  children?: (string | BBOutlinerNode)[];
}

interface BBModelJson {
  name?: string;
  resolution?: { width: number; height: number };
  elements?: BBElement[];
  outliner?: (string | BBOutlinerNode)[];
  textures?: BBTexture[];
}

const BB_PALETTE = [
  0x7eb6ff, 0xffe066, 0xff9a66, 0x80e0a7, 0xd19aff, 0xff7b9c, 0x7be0e0, 0xd9d9d9,
];

export function parseBBModel(json: BBModelJson, unitScale = 1 / 16): THREE.Group {
  const root = new THREE.Group();
  root.name = json.name || 'bbmodel';

  const materials: THREE.MeshStandardMaterial[] = [];
  if (json.textures && json.textures.length > 0) {
    for (const texDef of json.textures) {
      const mat = new THREE.MeshStandardMaterial({ roughness: 0.72, metalness: 0.05 });
      if (texDef.source && texDef.source.startsWith('data:image')) {
        const img = new Image();
        img.src = texDef.source;
        const tex = new THREE.Texture(img);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.magFilter = THREE.NearestFilter;
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.flipY = false;
        img.onload = () => {
          tex.needsUpdate = true;
        };
        mat.map = tex;
        mat.alphaTest = 0.5;
        mat.transparent = false;
      }
      materials.push(mat);
    }
  }

  const elementMap = new Map<string, THREE.Object3D>();
  const elements = json.elements ?? [];

  for (let i = 0; i < elements.length; i++) {
    const el = elements[i];
    if (!el.from || !el.to) continue;
    const sx = Math.max(0.001, Math.abs(el.to[0] - el.from[0]) * unitScale);
    const sy = Math.max(0.001, Math.abs(el.to[1] - el.from[1]) * unitScale);
    const sz = Math.max(0.001, Math.abs(el.to[2] - el.from[2]) * unitScale);
    const cx = ((el.from[0] + el.to[0]) * 0.5) * unitScale;
    const cy = ((el.from[1] + el.to[1]) * 0.5) * unitScale;
    const cz = ((el.from[2] + el.to[2]) * 0.5) * unitScale;

    let texIdx = 0;
    if (el.faces) {
      for (const f of Object.values(el.faces)) {
        if (typeof f.texture === 'number' && f.texture >= 0 && f.texture < materials.length) {
          texIdx = f.texture;
          break;
        }
      }
    }

    const mat =
      materials[texIdx] ??
      new THREE.MeshStandardMaterial({
        color: BB_PALETTE[(el.color ?? i) % BB_PALETTE.length],
        roughness: 0.72,
      });

    const geo = new THREE.BoxGeometry(sx, sy, sz);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = el.name || `cube_${i}`;
    mesh.castShadow = true;
    mesh.receiveShadow = true;

    const pivot = new THREE.Group();
    pivot.name = `${mesh.name}_pivot`;
    const ox = (el.origin?.[0] ?? 0) * unitScale;
    const oy = (el.origin?.[1] ?? 0) * unitScale;
    const oz = (el.origin?.[2] ?? 0) * unitScale;
    pivot.position.set(ox, oy, oz);
    mesh.position.set(cx - ox, cy - oy, cz - oz);
    if (el.rotation) {
      pivot.rotation.set(
        THREE.MathUtils.degToRad(el.rotation[0] || 0),
        THREE.MathUtils.degToRad(el.rotation[1] || 0),
        THREE.MathUtils.degToRad(el.rotation[2] || 0),
        'ZYX',
      );
    }
    pivot.add(mesh);

    if (el.uuid) elementMap.set(el.uuid, pivot);
    else root.add(pivot);
  }

  const placed = new Set<string>();
  function buildOutliner(nodes: (string | BBOutlinerNode)[], parent: THREE.Object3D, parentOrigin: [number, number, number]) {
    for (const node of nodes) {
      if (typeof node === 'string') {
        const obj = elementMap.get(node);
        if (obj) {
          obj.position.x -= parentOrigin[0] * unitScale;
          obj.position.y -= parentOrigin[1] * unitScale;
          obj.position.z -= parentOrigin[2] * unitScale;
          parent.add(obj);
          placed.add(node);
        }
      } else {
        const grp = new THREE.Group();
        grp.name = node.name || 'group';
        const o = node.origin ?? [0, 0, 0];
        grp.position.set(
          (o[0] - parentOrigin[0]) * unitScale,
          (o[1] - parentOrigin[1]) * unitScale,
          (o[2] - parentOrigin[2]) * unitScale,
        );
        if (node.rotation) {
          grp.rotation.set(
            THREE.MathUtils.degToRad(node.rotation[0] || 0),
            THREE.MathUtils.degToRad(node.rotation[1] || 0),
            THREE.MathUtils.degToRad(node.rotation[2] || 0),
            'ZYX',
          );
        }
        parent.add(grp);
        if (node.children) buildOutliner(node.children, grp, o);
      }
    }
  }

  if (json.outliner && json.outliner.length > 0) {
    buildOutliner(json.outliner, root, [0, 0, 0]);
  }
  for (const [uuid, obj] of elementMap.entries()) {
    if (!placed.has(uuid)) root.add(obj);
  }

  return root;
}

/* ------------------------------------------------------------------ */
/* Blockbench GLB / BBMODEL asset loader                              */
/* ------------------------------------------------------------------ */

const gltfLoader = new GLTFLoader();

async function loadModelByUrl(url: string): Promise<THREE.Group | null> {
  try {
    const lower = url.toLowerCase();
    if (lower.endsWith('.bbmodel') || lower.endsWith('.json')) {
      const res = await fetch(url);
      if (!res.ok) return null;
      const json = (await res.json()) as BBModelJson;
      return parseBBModel(json);
    }
    const gltf = await gltfLoader.loadAsync(url);
    gltf.scene.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
      }
    });
    return gltf.scene;
  } catch {
    return null;
  }
}

export async function loadOptionalBlockbenchModels(): Promise<CustomAssetOverrides> {
  const out: CustomAssetOverrides = {};
  try {
    const res = await fetch('/models/manifest.json');
    if (!res.ok) return out;
    const manifest = (await res.json()) as { models?: Partial<Record<keyof CustomAssetOverrides, string>> };
    const entries = Object.entries(manifest.models ?? {}) as Array<[keyof CustomAssetOverrides, string]>;
    if (entries.length === 0) return out;

    await Promise.all(
      entries.map(async ([key, file]) => {
        if (!file) return;
        const url = file.startsWith('/') ? file : `/models/${file}`;
        const grp = await loadModelByUrl(url);
        if (grp) out[key] = grp;
      }),
    );
  } catch {
    // No manifest present; use built-in procedural Blockbench-style models
  }
  return out;
}

/** Parse a user-dropped .glb or .bbmodel file from Blockbench live in the browser! */
export async function loadDroppedBlockbenchFile(file: File): Promise<{ kind: keyof CustomAssetOverrides; group: THREE.Group }> {
  const lower = file.name.toLowerCase();
  let kind: keyof CustomAssetOverrides = 'golfer';
  if (lower.includes('clubhouse') || lower.includes('house')) kind = 'clubhouse';
  else if (lower.includes('flag') || lower.includes('pin')) kind = 'flag';
  else if (lower.includes('pine')) kind = 'tree_pine';
  else if (lower.includes('oak') || lower.includes('tree')) kind = 'tree_oak';

  if (lower.endsWith('.bbmodel') || lower.endsWith('.json')) {
    const text = await file.text();
    const group = parseBBModel(JSON.parse(text) as BBModelJson);
    return { kind, group };
  }

  const buf = await file.arrayBuffer();
  const gltf = await gltfLoader.parseAsync(buf, '');
  gltf.scene.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
  return { kind, group: gltf.scene };
}

/* ------------------------------------------------------------------ */
/* Procedural Blockbench-style TW2001 Articulated Golfer Rig          */
/* ------------------------------------------------------------------ */

function matBox(color: number | string, roughness = 0.72, metalness = 0.06): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness });
}

/** Crisp canvas-painted gold & white Jerusalem Cross crest for the left chest of the navy polo! */
function buildPoloCrestTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 64, 64);

  // Outer gold trim
  ctx.fillStyle = '#e6c35c';
  // Main cross potent
  ctx.fillRect(26, 8, 12, 48);
  ctx.fillRect(8, 26, 48, 12);
  ctx.fillRect(20, 6, 24, 6);
  ctx.fillRect(20, 52, 24, 6);
  ctx.fillRect(6, 20, 6, 24);
  ctx.fillRect(52, 20, 6, 24);

  // Inner crisp white cross
  ctx.fillStyle = '#f5f6f8';
  ctx.fillRect(29, 11, 6, 42);
  ctx.fillRect(11, 29, 42, 6);

  // 4 small corner crosslets
  for (const [cx, cy] of [
    [16, 16],
    [48, 16],
    [16, 48],
    [48, 48],
  ]) {
    ctx.fillStyle = '#e6c35c';
    ctx.fillRect(cx - 2, cy - 6, 4, 12);
    ctx.fillRect(cx - 6, cy - 2, 12, 4);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Brand chest emblem textures (Vineyard Vines whale, Peter Millar crown, Johnnie-O surfer wave). */
function buildBrandEmblemTexture(kind: 'whale' | 'crown' | 'surfer' | 'stripe'): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 64, 64);

  if (kind === 'whale') {
    // Vineyard Vines pink whale silhouette
    ctx.fillStyle = '#f58cb4';
    ctx.beginPath();
    ctx.ellipse(30, 36, 18, 12, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(45, 34);
    ctx.lineTo(58, 22);
    ctx.lineTo(56, 36);
    ctx.lineTo(60, 44);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(21, 34, 2.2, 0, Math.PI * 2);
    ctx.fill();
  } else if (kind === 'crown') {
    // Peter Millar gold crown
    ctx.fillStyle = '#e8b931';
    ctx.beginPath();
    ctx.moveTo(10, 46);
    ctx.lineTo(14, 20);
    ctx.lineTo(26, 34);
    ctx.lineTo(32, 16);
    ctx.lineTo(38, 34);
    ctx.lineTo(50, 20);
    ctx.lineTo(54, 46);
    ctx.closePath();
    ctx.fill();
    ctx.fillRect(10, 48, 44, 6);
  } else if (kind === 'surfer') {
    // Johnnie-O coastal surfer / wave badge
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(32, 32, 20, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(32, 22, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(29, 28, 6, 15);
    ctx.fillRect(18, 32, 28, 4);
  } else {
    // Sunday Legend clean tour crest stripe
    ctx.fillStyle = '#111418';
    ctx.fillRect(14, 26, 36, 12);
    ctx.fillStyle = '#e8b931';
    ctx.fillRect(18, 30, 28, 4);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

const faceTextureCache = new Map<string, THREE.CanvasTexture>();

/** Retro PS2-style painted face texture parameterized by skin tone, hair/brow color & facial hair! */
function buildGolferFaceTexture(
  skinHex = '#e6bc9c',
  hairHex = '#a87d4b',
  facialHair: FacialHair = 'none',
): THREE.CanvasTexture {
  const key = `${skinHex}|${hairHex}|${facialHair}`;
  const cached = faceTextureCache.get(key);
  if (cached) return cached;

  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = skinHex;
  ctx.fillRect(0, 0, 128, 128);

  // Subtle warm cheek & jawline shading
  const cheekG = ctx.createRadialGradient(36, 70, 4, 36, 70, 22);
  cheekG.addColorStop(0, 'rgba(195, 108, 92, 0.24)');
  cheekG.addColorStop(1, 'rgba(195, 108, 92, 0)');
  ctx.fillStyle = cheekG;
  ctx.fillRect(0, 0, 128, 128);

  const cheekG2 = ctx.createRadialGradient(92, 70, 4, 92, 70, 22);
  cheekG2.addColorStop(0, 'rgba(195, 108, 92, 0.24)');
  cheekG2.addColorStop(1, 'rgba(195, 108, 92, 0)');
  ctx.fillStyle = cheekG2;
  ctx.fillRect(0, 0, 128, 128);

  // Darker brow/beard tone derived from hair color
  const hCol = new THREE.Color(hairHex).multiplyScalar(0.74);
  const browStyle = `#${hCol.getHexString()}`;

  // Facial hair styles (stubble / goatee / full beard)
  if (facialHair === 'stubble') {
    ctx.fillStyle = browStyle;
    ctx.globalAlpha = 0.28;
    ctx.beginPath();
    ctx.ellipse(64, 104, 38, 22, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  } else if (facialHair === 'goatee') {
    ctx.fillStyle = browStyle;
    ctx.globalAlpha = 0.88;
    ctx.beginPath();
    ctx.ellipse(64, 104, 18, 15, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(48, 86, 32, 6);
    ctx.globalAlpha = 1;
  } else if (facialHair === 'beard') {
    ctx.fillStyle = browStyle;
    ctx.globalAlpha = 0.92;
    ctx.beginPath();
    ctx.ellipse(64, 105, 42, 24, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(24, 78, 12, 26);
    ctx.fillRect(92, 78, 12, 26);
    ctx.fillRect(45, 86, 38, 6);
    ctx.globalAlpha = 1;
  }

  // Brows
  ctx.fillStyle = browStyle;
  ctx.fillRect(28, 43, 24, 5);
  ctx.fillRect(76, 43, 24, 5);

  // Eyes (whites + irises + pupils)
  for (const ex of [40, 88]) {
    ctx.fillStyle = '#f5f5f2';
    ctx.beginPath();
    ctx.ellipse(ex, 56, 9, 5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#3d4f5c';
    ctx.beginPath();
    ctx.arc(ex, 56, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#111518';
    ctx.beginPath();
    ctx.arc(ex, 56, 2, 0, Math.PI * 2);
    ctx.fill();
  }

  // Subtle nose bridge shadow & nostrils
  ctx.fillStyle = 'rgba(90, 52, 34, 0.28)';
  ctx.fillRect(60, 56, 8, 22);
  ctx.fillStyle = 'rgba(70, 38, 24, 0.42)';
  ctx.beginPath();
  ctx.arc(58, 78, 2.2, 0, Math.PI * 2);
  ctx.arc(70, 78, 2.2, 0, Math.PI * 2);
  ctx.fill();

  // Serious focused mouth
  ctx.fillStyle = '#b46f64';
  ctx.beginPath();
  ctx.ellipse(64, 95, 13, 4.2, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#6d3c35';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(52, 95);
  ctx.lineTo(76, 95);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  faceTextureCache.set(key, tex);
  return tex;
}

export function createGolferRig(shirtColor = '#141f3d', customGolfer?: THREE.Group): GolferRig {
  const root = new THREE.Group();
  root.name = 'golfer_root';

  // Right-handed golfer stands to the LEFT of the ball (-X) facing +X, aiming down -Z.
  // Modeled directly after the user's photo: fluffy golden-blonde curly hair, dark navy polo
  // with gold/white Jerusalem cross chest crest, light grey chinos, white socks & brown Sperry boat shoes!
  const bodyGroup = new THREE.Group();
  bodyGroup.position.set(-0.78, 0, 0.04);
  root.add(bodyGroup);

  const shirtMat = new THREE.MeshPhysicalMaterial({
    color: shirtColor,
    roughness: 0.78,
    metalness: 0.0,
    sheen: 0.38,
    sheenRoughness: 0.72,
  });
  const skinMat = matBox('#e6bc9c', 0.66, 0.0);
  const faceMat = new THREE.MeshStandardMaterial({
    map: buildGolferFaceTexture(),
    roughness: 0.64,
    metalness: 0.0,
  });
  const hairLightMat = matBox('#f1c96e', 0.78, 0.02);
  const hairMidMat = matBox('#dfa948', 0.80, 0.02);
  const hairDarkMat = matBox('#c48c32', 0.84, 0.02);
  const pantsMat = matBox('#c8d0cc', 0.84, 0.01); // light stone-grey slim chinos
  const sockMat = matBox('#f2f3f0', 0.85, 0.0);
  const shoeMat = new THREE.MeshPhysicalMaterial({
    color: '#8b5c36', // classic brown leather Sperry boat shoes
    roughness: 0.44,
    metalness: 0.04,
    clearcoat: 0.45,
    clearcoatRoughness: 0.28,
  });
  const shoeLaceMat = matBox('#b68658', 0.75, 0.0);
  const shoeSoleMat = matBox('#ece8dd', 0.86, 0.0);
  const gloveMat = matBox('#f4f4f0', 0.65, 0.02);
  const emblemTextures: Record<string, THREE.CanvasTexture> = {
    crest: buildPoloCrestTexture(),
    whale: buildBrandEmblemTexture('whale'),
    crown: buildBrandEmblemTexture('crown'),
    surfer: buildBrandEmblemTexture('surfer'),
    stripe: buildBrandEmblemTexture('stripe'),
  };
  const crestMat = new THREE.MeshStandardMaterial({
    map: emblemTextures.crest,
    transparent: true,
    alphaTest: 0.2,
    roughness: 0.6,
  });
  // High-metallic chrome shaft + clearcoated titanium driver & forged steel clubface!
  const shaftMat = new THREE.MeshPhysicalMaterial({
    color: '#dce4ec',
    roughness: 0.12,
    metalness: 0.94,
    clearcoat: 0.5,
  });
  const gripMat = matBox('#1b1b1b', 0.88, 0.04);
  const clubMetalMat = new THREE.MeshPhysicalMaterial({
    color: '#202630',
    roughness: 0.16,
    metalness: 0.88,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
  });
  const clubFaceMat = new THREE.MeshPhysicalMaterial({
    color: '#e5ecf2',
    roughness: 0.11,
    metalness: 0.96,
    clearcoat: 0.6,
    clearcoatRoughness: 0.08,
  });

  const box = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  };

  const limb = (rTop: number, rBot: number, h: number, m: THREE.Material, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, h, 8), m);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  };

  // --- Lower body: light stone-grey slim chinos + white socks + brown Sperry boat shoes ---
  const hips = new THREE.Group();
  bodyGroup.add(hips);

  for (const side of [-1, 1]) {
    const zOff = side * 0.165;
    const leg = new THREE.Group();
    leg.position.set(0, 0.97, zOff);

    // Tapered thigh & calf
    const thigh = limb(0.115, 0.095, 0.48, pantsMat, 0.04, -0.22, 0);
    thigh.rotation.z = 0.14;
    leg.add(thigh);

    const calf = limb(0.092, 0.072, 0.44, pantsMat, 0.06, -0.64, 0);
    calf.rotation.z = -0.1;
    leg.add(calf);

    // White ankle sock peeking above boat shoe
    const sock = limb(0.062, 0.06, 0.08, sockMat, 0.075, -0.86, 0);
    leg.add(sock);

    // Classic brown leather Sperry boat shoe with tan lace accent & cream rubber sole
    const shoe = box(0.30, 0.095, 0.155, shoeMat, 0.11, -0.90, 0);
    const mocToe = new THREE.Mesh(new THREE.CylinderGeometry(0.076, 0.076, 0.09, 8), shoeMat);
    mocToe.position.set(0.24, -0.902, 0);
    mocToe.castShadow = true;
    const lace = box(0.12, 0.03, 0.162, shoeLaceMat, 0.12, -0.875, 0);
    const sole = box(0.32, 0.038, 0.165, shoeSoleMat, 0.12, -0.945, 0);
    leg.add(shoe, mocToe, lace, sole);

    hips.add(leg);
  }

  // Pelvis / chino waist
  const pelvis = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.21, 0.20, 10), pantsMat);
  pelvis.scale.set(0.68, 1, 1.08);
  pelvis.position.set(0, 0.97, 0);
  pelvis.castShadow = true;
  pelvis.receiveShadow = true;
  hips.add(pelvis);

  // --- Torso pivot (rotates around Y during swing) ---
  const torsoPivot = new THREE.Group();
  torsoPivot.position.set(0, 1.05, 0);
  torsoPivot.rotation.z = -0.34;
  bodyGroup.add(torsoPivot);

  // Athletic tapered polo torso (rounded silhouette!)
  const torsoMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.21, 0.56, 10), shirtMat);
  torsoMesh.scale.set(0.62, 1, 1.06);
  torsoMesh.position.set(0, 0.29, 0);
  torsoMesh.castShadow = true;
  torsoMesh.receiveShadow = true;
  torsoPivot.add(torsoMesh);

  // Broad shoulders & matching polo collar
  const shoulders = new THREE.Mesh(new THREE.SphereGeometry(0.28, 10, 8), shirtMat);
  shoulders.scale.set(0.56, 0.36, 1.08);
  shoulders.position.set(0, 0.53, 0);
  shoulders.castShadow = true;
  torsoPivot.add(shoulders);

  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.13, 0.07, 10), shirtMat);
  collar.position.set(0.015, 0.585, 0);
  torsoPivot.add(collar);

  // Left-chest gold & white Jerusalem Cross crest emblem (left chest = -Z side when facing +X!)
  const crest = new THREE.Mesh(new THREE.PlaneGeometry(0.115, 0.115), crestMat);
  crest.position.set(0.162, 0.43, -0.115);
  crest.rotation.y = Math.PI / 2;
  torsoPivot.add(crest);

  // Short polo sleeves (left & right)
  const lSleeve = limb(0.105, 0.09, 0.24, shirtMat, 0.03, 0.45, -0.29);
  lSleeve.rotation.x = 0.26;
  const rSleeve = limb(0.105, 0.09, 0.24, shirtMat, 0.03, 0.45, 0.29);
  rSleeve.rotation.x = -0.26;
  torsoPivot.add(lSleeve, rSleeve);

  // --- Head & Fluffy Golden-Blonde Curly Hair (NO cap — unmistakable signature look!) ---
  const headPivot = new THREE.Group();
  headPivot.position.set(0.03, 0.60, 0);
  headPivot.rotation.z = -0.24;
  torsoPivot.add(headPivot);

  // Neck
  headPivot.add(limb(0.068, 0.078, 0.13, skinMat, 0, 0.05, 0));

  // Rounded head with painted face on +X front plane
  const headMesh = new THREE.Mesh(new THREE.SphereGeometry(0.135, 12, 10), skinMat);
  headMesh.scale.set(0.95, 1.12, 0.92);
  headMesh.position.set(0.01, 0.20, 0);
  headMesh.castShadow = true;
  headPivot.add(headMesh);

  // Front face patch (facing +X)
  const facePatch = new THREE.Mesh(new THREE.PlaneGeometry(0.19, 0.22), faceMat);
  facePatch.position.set(0.132, 0.195, 0);
  facePatch.rotation.y = Math.PI / 2;
  headPivot.add(facePatch);

  // Ears
  const earGeo = new THREE.SphereGeometry(0.028, 6, 6);
  const earL = new THREE.Mesh(earGeo, skinMat);
  earL.position.set(0.0, 0.19, -0.125);
  const earR = new THREE.Mesh(earGeo, skinMat);
  earR.position.set(0.0, 0.19, 0.125);
  headPivot.add(earL, earR);

  // --- 6 Swappable Character Creator 3D Hairstyles ---
  const hairCurlsGroup = new THREE.Group();
  const hairCurls: Array<[number, number, number, number, number]> = [
    [0.01, 0.34, 0.0, 0.095, 0],
    [0.07, 0.33, -0.06, 0.075, 0],
    [0.07, 0.33, 0.06, 0.075, 0],
    [0.115, 0.295, 0.0, 0.072, 0],
    [0.105, 0.285, -0.075, 0.066, 1],
    [0.105, 0.285, 0.075, 0.066, 1],
    [0.02, 0.31, -0.11, 0.074, 1],
    [0.02, 0.31, 0.11, 0.074, 1],
    [-0.05, 0.33, -0.07, 0.082, 1],
    [-0.05, 0.33, 0.07, 0.082, 1],
    [-0.08, 0.30, 0.0, 0.088, 1],
    [-0.105, 0.23, -0.07, 0.072, 2],
    [-0.105, 0.23, 0.07, 0.072, 2],
    [-0.11, 0.21, 0.0, 0.076, 2],
    [-0.03, 0.24, -0.125, 0.058, 2],
    [-0.03, 0.24, 0.125, 0.058, 2],
  ];
  const hairMats: [THREE.MeshStandardMaterial, THREE.MeshStandardMaterial, THREE.MeshStandardMaterial] = [
    hairLightMat,
    hairMidMat,
    hairDarkMat,
  ];
  const curlGeo = new THREE.IcosahedronGeometry(1, 1);
  for (const [hx, hy, hz, hr, tone] of hairCurls) {
    const puff = new THREE.Mesh(curlGeo, hairMats[tone]);
    puff.position.set(hx, hy, hz);
    puff.scale.set(hr * 1.08, hr * 0.92, hr * 1.05);
    puff.rotation.set(hx * 7, hy * 9, hz * 5);
    puff.castShadow = true;
    hairCurlsGroup.add(puff);
  }
  headPivot.add(hairCurlsGroup);

  // Classic Tour Short Parted Hair
  const hairClassicGroup = new THREE.Group();
  const classicCrown = new THREE.Mesh(new THREE.SphereGeometry(0.146, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.58), hairMidMat);
  classicCrown.scale.set(0.98, 1.05, 0.95);
  classicCrown.position.set(0.0, 0.23, 0);
  classicCrown.castShadow = true;
  const classicSweep = box(0.15, 0.055, 0.19, hairLightMat, 0.04, 0.34, 0.015);
  classicSweep.rotation.z = -0.12;
  const classicBack = box(0.10, 0.11, 0.20, hairDarkMat, -0.095, 0.22, 0);
  hairClassicGroup.add(classicCrown, classicSweep, classicBack);
  hairClassicGroup.visible = false;
  headPivot.add(hairClassicGroup);

  // Tight Military / Pro Buzz Cut
  const hairBuzzGroup = new THREE.Group();
  const buzzCap = new THREE.Mesh(new THREE.SphereGeometry(0.139, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.54), hairDarkMat);
  buzzCap.scale.set(0.96, 1.11, 0.93);
  buzzCap.position.set(0.008, 0.208, 0);
  hairBuzzGroup.add(buzzCap);
  hairBuzzGroup.visible = false;
  headPivot.add(hairBuzzGroup);

  // Tour Flow / Long Back Hair
  const hairFlowGroup = new THREE.Group();
  const flowTop = new THREE.Mesh(new THREE.SphereGeometry(0.148, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.58), hairLightMat);
  flowTop.position.set(0.0, 0.23, 0);
  const flowBack = box(0.11, 0.24, 0.23, hairMidMat, -0.11, 0.14, 0);
  flowBack.rotation.z = 0.18;
  const flowL = box(0.09, 0.17, 0.05, hairDarkMat, -0.03, 0.18, -0.125);
  const flowR = box(0.09, 0.17, 0.05, hairDarkMat, -0.03, 0.18, 0.125);
  hairFlowGroup.add(flowTop, flowBack, flowL, flowR);
  hairFlowGroup.visible = false;
  headPivot.add(hairFlowGroup);

  // 2001 Frost-Tipped / Spiky Style
  const hairSpikyGroup = new THREE.Group();
  const spikyBase = new THREE.Mesh(new THREE.SphereGeometry(0.142, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), hairMidMat);
  spikyBase.position.set(0.005, 0.22, 0);
  hairSpikyGroup.add(spikyBase);
  const spikeGeo = new THREE.ConeGeometry(0.042, 0.11, 5);
  const spikeCoords: Array<[number, number, number, number, number]> = [
    [0.08, 0.36, 0, 0, -0.35],
    [0.03, 0.38, -0.05, -0.25, -0.1],
    [0.03, 0.38, 0.05, 0.25, -0.1],
    [-0.03, 0.37, 0, 0, 0.2],
    [-0.07, 0.33, -0.06, -0.3, 0.4],
    [-0.07, 0.33, 0.06, 0.3, 0.4],
  ];
  for (const [sx, sy, sz, rx, rz] of spikeCoords) {
    const sp = new THREE.Mesh(spikeGeo, hairLightMat);
    sp.position.set(sx, sy, sz);
    sp.rotation.set(rx, 0, rz);
    sp.castShadow = true;
    hairSpikyGroup.add(sp);
  }
  hairSpikyGroup.visible = false;
  headPivot.add(hairSpikyGroup);

  const hairGroups: Record<Exclude<HairStyle, 'bald'>, THREE.Group> = {
    curls: hairCurlsGroup,
    classic: hairClassicGroup,
    buzz: hairBuzzGroup,
    flow: hairFlowGroup,
    spiky: hairSpikyGroup,
  };

  // --- Toggleable Locker Room Headwear (Cap, Visor, Bucket Hat) ---
  const capGroup = new THREE.Group();
  const capMat = matBox('#1b3159', 0.76, 0.02);
  const capDome = new THREE.Mesh(new THREE.SphereGeometry(0.165, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.56), capMat);
  capDome.position.set(0.0, 0.255, 0);
  capDome.castShadow = true;
  const capBrim = box(0.17, 0.022, 0.23, capMat, 0.165, 0.258, 0);
  capBrim.rotation.z = -0.14;
  capGroup.add(capDome, capBrim);
  capGroup.visible = false;
  headPivot.add(capGroup);

  const visorGroup = new THREE.Group();
  const visorMat = matBox('#f4f5f7', 0.72, 0.02);
  const visorBand = new THREE.Mesh(new THREE.CylinderGeometry(0.158, 0.156, 0.065, 12, 1, true), visorMat);
  visorBand.position.set(0.0, 0.275, 0);
  const visorBrim = box(0.17, 0.022, 0.23, visorMat, 0.165, 0.255, 0);
  visorBrim.rotation.z = -0.14;
  visorGroup.add(visorBand, visorBrim);
  visorGroup.visible = false;
  headPivot.add(visorGroup);

  const bucketGroup = new THREE.Group();
  const bucketMat = matBox('#d9c9a6', 0.82, 0.0);
  const bucketBandMat = matBox('#1b3159', 0.8, 0.0);
  const bucketTop = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.165, 0.14, 12), bucketMat);
  bucketTop.position.set(0, 0.315, 0);
  bucketTop.castShadow = true;
  const bucketBand = new THREE.Mesh(new THREE.CylinderGeometry(0.166, 0.168, 0.032, 12), bucketBandMat);
  bucketBand.position.set(0, 0.268, 0);
  const bucketRim = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.27, 0.045, 14), bucketMat);
  bucketRim.position.set(0, 0.242, 0);
  bucketRim.castShadow = true;
  bucketGroup.add(bucketTop, bucketBand, bucketRim);
  bucketGroup.visible = false;
  headPivot.add(bucketGroup);

  // --- Arm & Club Swing Pivot (swings cleanly around X axis in golfer plane!) ---
  const armSwingPivot = new THREE.Group();
  armSwingPivot.position.set(0.12, 0.48, 0);
  torsoPivot.add(armSwingPivot);

  // Left arm (-Z side, straight lead arm) + gloved hand
  const lUpper = limb(0.068, 0.056, 0.34, skinMat, 0.07, -0.16, -0.24);
  lUpper.rotation.x = 0.34;
  lUpper.rotation.z = 0.18;
  const lFore = limb(0.055, 0.044, 0.32, skinMat, 0.14, -0.44, -0.10);
  lFore.rotation.x = 0.32;
  lFore.rotation.z = 0.22;
  const lHand = new THREE.Mesh(new THREE.SphereGeometry(0.058, 8, 6), gloveMat);
  lHand.position.set(0.21, -0.60, -0.02);

  // Right arm (+Z side, trail arm) + hand
  const rUpper = limb(0.068, 0.056, 0.34, skinMat, 0.07, -0.16, 0.24);
  rUpper.rotation.x = -0.34;
  rUpper.rotation.z = 0.18;
  const rFore = limb(0.055, 0.044, 0.32, skinMat, 0.14, -0.44, 0.10);
  rFore.rotation.x = -0.32;
  rFore.rotation.z = 0.22;
  const rHand = new THREE.Mesh(new THREE.SphereGeometry(0.056, 8, 6), skinMat);
  rHand.position.set(0.22, -0.63, 0.03);

  armSwingPivot.add(lUpper, lFore, lHand, rUpper, rFore, rHand);

  // --- Golf Club Pivot at hands ---
  const clubPivot = new THREE.Group();
  clubPivot.position.set(0.22, -0.62, 0);
  // Lie angle reaching smoothly from hands down to the ball on the ground
  clubPivot.rotation.z = 0.52;
  armSwingPivot.add(clubPivot);

  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.02, 0.28, 6), gripMat);
  grip.position.set(0, -0.06, 0);
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.01, 1.05, 6), shaftMat);
  shaft.position.set(0, -0.62, 0);
  shaft.castShadow = true;
  clubPivot.add(grip, shaft);

  // 4 swappable clubhead styles (wood / iron / wedge / putter)
  const woodHead = new THREE.Group();
  woodHead.position.set(0.05, -1.14, 0.03);
  woodHead.add(box(0.16, 0.095, 0.14, clubMetalMat, 0, 0, 0));
  woodHead.add(box(0.15, 0.085, 0.015, clubFaceMat, 0, 0, -0.072));

  const ironHead = new THREE.Group();
  ironHead.position.set(0.05, -1.14, 0.01);
  ironHead.add(box(0.14, 0.08, 0.035, clubFaceMat, 0, 0, 0));

  const wedgeHead = new THREE.Group();
  wedgeHead.position.set(0.05, -1.14, 0.01);
  const wBlade = box(0.14, 0.09, 0.032, clubFaceMat, 0, 0, 0);
  wBlade.rotation.x = 0.35;
  wedgeHead.add(wBlade);

  const putterHead = new THREE.Group();
  putterHead.position.set(0.05, -1.12, 0.0);
  putterHead.add(box(0.16, 0.045, 0.06, clubMetalMat, 0, 0, 0));
  putterHead.add(box(0.14, 0.04, 0.01, clubFaceMat, 0, 0, -0.032));

  clubPivot.add(woodHead, ironHead, wedgeHead, putterHead);

  const customModelContainer = new THREE.Group();
  bodyGroup.add(customModelContainer);

  const rig: GolferRig = {
    root,
    bodyGroup,
    hipsGroup: hips,
    torsoPivot,
    headPivot,
    armSwingPivot,
    clubPivot,
    proceduralClubShafts: [grip, shaft],
    facePatchMesh: facePatch,
    shirtMaterials: [shirtMat],
    skinMaterial: skinMat,
    faceMaterial: faceMat,
    hairMaterials: hairMats,
    hairGroups,
    lastFaceKey: '#e6bc9c|#a87d4b|none',
    handedness: 'right',
    pantsMaterial: pantsMat,
    shoeMaterial: shoeMat,
    shoeLaceMaterial: shoeLaceMat,
    shoeSoleMaterial: shoeSoleMat,
    shaftMaterial: shaftMat,
    clubHeadMaterial: clubMetalMat,
    clubFaceMaterial: clubFaceMat,
    crestMesh: crest,
    emblemTextures,
    headwear: {
      cap: capGroup,
      capMat,
      visor: visorGroup,
      visorMat,
      bucket: bucketGroup,
      bucketMat,
      bucketBandMat,
    },
    clubHeads: {
      wood: woodHead,
      iron: ironHead,
      wedge: wedgeHead,
      putter: putterHead,
    },
    customModelContainer,
    isCustomModel: false,
  };

  if (customGolfer) {
    applyCustomGolferModel(rig, customGolfer, shirtColor);
  }

  setGolferClubKind(rig, 'wood');
  return rig;
}

/**
 * Swap a Sculta multi-part articulated .glb OR a generic Blockbench .glb/.bbmodel onto the live golfer rig!
 * When the model has Sculta named sub-parts (legs_*, torso_*, head_*, arms_*), each part is mounted
 * directly onto its animated swing pivot and bound to live Locker Room & Character Creator materials!
 */
export function applyCustomGolferModel(rig: GolferRig, model: THREE.Group, shirtColor: string): void {
  const clone = model.clone(true);
  clone.updateMatrixWorld(true);

  // Detect Sculta articulated multi-part golfer (parts named legs_*, torso_*, head_*, arms_*)
  const meshes: THREE.Mesh[] = [];
  clone.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
  });
  const isScultaArticulated = meshes.some((m) => {
    const n = (m.name || '').toLowerCase();
    return n.startsWith('torso_') || n.startsWith('legs_') || n.startsWith('head_') || n.startsWith('arms_');
  });

  if (isScultaArticulated) {
    // Remove procedural body meshes while keeping pivots, crest, facePatch, headwear, hairGroups, and clubPivot!
    rig.hipsGroup.clear();

    for (const child of [...rig.torsoPivot.children]) {
      if (child !== rig.headPivot && child !== rig.armSwingPivot && child !== rig.crestMesh) {
        rig.torsoPivot.remove(child);
      }
    }

    const keepHead = new Set<THREE.Object3D>([
      rig.facePatchMesh,
      rig.headwear.cap,
      rig.headwear.visor,
      rig.headwear.bucket,
      ...Object.values(rig.hairGroups),
    ]);
    for (const child of [...rig.headPivot.children]) {
      if (!keepHead.has(child)) rig.headPivot.remove(child);
    }
    // Replace procedural curly hair puffs with Sculta sculpted curly hair so Character Creator hair switching still works!
    rig.hairGroups.curls.clear();

    for (const child of [...rig.armSwingPivot.children]) {
      if (child !== rig.clubPivot) rig.armSwingPivot.remove(child);
    }

    // Reparent each Sculta mesh into its matching animated pivot and bind live Locker Room materials!
    for (const mesh of meshes) {
      const n = (mesh.name || '').toLowerCase();
      mesh.castShadow = true;
      mesh.receiveShadow = true;

      // Bake any node transform into local space cleanly
      const holder = new THREE.Group();
      holder.name = `sculta_${mesh.name}`;
      holder.add(mesh);

      // Bind live customizable materials by part name
      if (n.includes('polo') || n.includes('shirt') || n.includes('torso')) {
        mesh.material = rig.shirtMaterials[0];
      } else if (n.includes('pelvis') || n === 'legs_left' || n === 'legs_right') {
        mesh.material = rig.pantsMaterial;
      } else if (n.includes('shoe_')) {
        mesh.material = rig.shoeMaterial;
      } else if (n.includes('sole_')) {
        mesh.material = rig.shoeSoleMaterial;
      } else if (n.includes('lace_')) {
        mesh.material = rig.shoeLaceMaterial;
      } else if (n.includes('hair_top')) {
        mesh.material = rig.hairMaterials[0];
      } else if (n.includes('hair_mid')) {
        mesh.material = rig.hairMaterials[1];
      } else if (n.includes('skin') || n === 'arms_left' || n === 'arms_right' || n === 'arms_hand_r') {
        mesh.material = rig.skinMaterial;
      }

      if (n.startsWith('legs_')) {
        rig.hipsGroup.add(holder);
      } else if (n.startsWith('torso_')) {
        holder.position.set(0, -1.05, 0);
        rig.torsoPivot.add(holder);
      } else if (n.startsWith('head_hair_')) {
        holder.position.set(-0.03, -1.65, 0);
        rig.hairGroups.curls.add(holder);
      } else if (n.startsWith('head_')) {
        holder.position.set(-0.03, -1.65, 0);
        rig.headPivot.add(holder);
      } else if (n.startsWith('arms_')) {
        holder.position.set(-0.12, -1.53, 0);
        rig.armSwingPivot.add(holder);
      } else {
        rig.hipsGroup.add(holder);
      }
    }

    // Align facePatch & crest slightly forward to sit crisply on sculpted Sculta head & polo chest
    rig.facePatchMesh.position.set(0.141, 0.205, 0);
    rig.crestMesh.position.set(0.160, 0.43, -0.112);

    rig.isCustomModel = false; // Keep full articulated swing & Character Creator active!
    setGolferShirtColor(rig, shirtColor);
    return;
  }

  // Generic single-mesh Blockbench fallback
  rig.bodyGroup.children.forEach((child) => {
    if (child !== rig.customModelContainer) child.visible = false;
  });
  rig.customModelContainer.clear();

  const bbox = new THREE.Box3().setFromObject(clone);
  const size = new THREE.Vector3();
  bbox.getSize(size);
  if (size.y > 0.01) {
    const scale = 2.02 / size.y;
    clone.scale.setScalar(scale);
    const b2 = new THREE.Box3().setFromObject(clone);
    clone.position.y -= b2.min.y;
  }

  const shirtMats: (THREE.MeshStandardMaterial | THREE.MeshLambertMaterial)[] = [];
  clone.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh && mesh.material) {
      const n = (mesh.name || '').toLowerCase();
      if (n.includes('shirt') || n.includes('torso') || n.includes('polo') || n.includes('body')) {
        const m = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material).clone();
        if (m instanceof THREE.MeshStandardMaterial || m instanceof THREE.MeshLambertMaterial) {
          m.color.set(shirtColor);
          mesh.material = m;
          shirtMats.push(m);
        }
      }
    }
  });

  rig.customModelContainer.add(clone);
  rig.isCustomModel = true;
  if (shirtMats.length > 0) rig.shirtMaterials = shirtMats;
}

/** Mount Sculta-sculpted golf clubs (driver, iron/wedge, putter) onto the golfer's clubPivot with live Pro Shop finishes! */
export function applyCustomClubs(rig: GolferRig, assets: CustomAssetOverrides): void {
  const bindClubMaterials = (grp: THREE.Group): THREE.Group => {
    const clone = grp.clone(true);
    clone.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      const n = (mesh.name || '').toLowerCase();
      if (n.includes('club_head')) {
        mesh.material = rig.clubHeadMaterial;
      } else if (n.includes('club_face')) {
        mesh.material = rig.clubFaceMaterial;
      } else if (n.includes('shaft')) {
        mesh.material = rig.shaftMaterial;
      }
    });
    return clone;
  };

  const hasAnyClub = Boolean(assets.club_driver || assets.club_iron || assets.club_putter);
  if (!hasAnyClub) return;

  // Hide procedural grip & shaft since each Sculta club includes its own sculpted grip, tapered shaft & ferrule!
  for (const s of rig.proceduralClubShafts) {
    s.visible = false;
  }

  if (assets.club_driver) {
    rig.clubHeads.wood.clear();
    rig.clubHeads.wood.position.set(0, 0, 0);
    rig.clubHeads.wood.add(bindClubMaterials(assets.club_driver));
  }
  if (assets.club_iron) {
    rig.clubHeads.iron.clear();
    rig.clubHeads.iron.position.set(0, 0, 0);
    rig.clubHeads.iron.add(bindClubMaterials(assets.club_iron));

    rig.clubHeads.wedge.clear();
    rig.clubHeads.wedge.position.set(0, 0, 0);
    const wedgeClone = bindClubMaterials(assets.club_iron);
    wedgeClone.scale.set(0.96, 0.94, 0.96);
    rig.clubHeads.wedge.add(wedgeClone);
  }
  if (assets.club_putter) {
    rig.clubHeads.putter.clear();
    rig.clubHeads.putter.position.set(0, 0, 0);
    rig.clubHeads.putter.add(bindClubMaterials(assets.club_putter));
  }
}

/**
 * Bake a multi-material Sculta GLB tree (pine or oak) into a single vertex-colored BufferGeometry
 * so an entire 100+ tree forest renders in 1 InstancedMesh draw call with wind-sway + SSS!
 */
export function mergeGltfToVertexColoredGeometry(group: THREE.Group): THREE.BufferGeometry {
  group.updateMatrixWorld(true);
  const parts: Array<{ geo: THREE.BufferGeometry; color: THREE.Color }> = [];
  let totalVerts = 0;

  group.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    const g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
    g.applyMatrix4(mesh.matrixWorld);
    if (!g.attributes.normal) g.computeVertexNormals();
    const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    const col = new THREE.Color(0x2d6930);
    if (mat && 'color' in mat && (mat as THREE.MeshStandardMaterial).color instanceof THREE.Color) {
      col.copy((mat as THREE.MeshStandardMaterial).color);
    }
    parts.push({ geo: g, color: col });
    totalVerts += g.attributes.position.count;
  });

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const colors = new Float32Array(totalVerts * 3);

  // Compute global Y bounds for subtle vertical AO shading (darker trunk base, sunlit crown tips!)
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of parts) {
    const pos = p.geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  const ySpan = Math.max(0.01, maxY - minY);
  const tmpCol = new THREE.Color();

  let offset = 0;
  for (const p of parts) {
    const pos = p.geo.attributes.position as THREE.BufferAttribute;
    const norm = p.geo.attributes.normal as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const idx = (offset + i) * 3;
      const y = pos.getY(i);
      positions[idx] = pos.getX(i);
      positions[idx + 1] = y;
      positions[idx + 2] = pos.getZ(i);

      const ny = norm.getY(i);
      normals[idx] = norm.getX(i);
      normals[idx + 1] = ny;
      normals[idx + 2] = norm.getZ(i);

      const hFrac = Math.max(0, Math.min(1, (y - minY) / ySpan));
      const shade = (0.76 + 0.28 * hFrac) * (0.86 + 0.14 * Math.max(0, Math.min(1, ny * 0.5 + 0.5)));
      tmpCol.copy(p.color).multiplyScalar(shade);
      colors[idx] = Math.min(1, tmpCol.r);
      colors[idx + 1] = Math.min(1, tmpCol.g);
      colors[idx + 2] = Math.min(1, tmpCol.b);
    }
    offset += pos.count;
    p.geo.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return merged;
}

export function setGolferShirtColor(rig: GolferRig, color: string): void {
  for (const m of rig.shirtMaterials) {
    m.color.set(color);
  }
}

/** Applies equipped Locker Room apparel (shirt, pants, shoes, hat/visor/bucket) + Pro Shop club finish live! */
export function applyGolferAppearance(rig: GolferRig, app: GolferAppearance, shirtOverride?: string): void {
  setGolferShirtColor(rig, shirtOverride || app.shirt.color);
  rig.pantsMaterial.color.set(app.pants.color);
  rig.shoeMaterial.color.set(app.shoes.color);
  rig.shoeLaceMaterial.color.set(app.shoes.accentColor ?? app.shoes.color);
  rig.shoeSoleMaterial.color.set(app.shoes.soleColor ?? '#ece8dd');

  // Swap brand chest emblem (Campus crest / Vineyard Vines whale / Peter Millar crown / Johnnie-O surfer)
  const embKey = app.shirt.style && rig.emblemTextures[app.shirt.style] ? app.shirt.style : 'crest';
  const crestMat = rig.crestMesh.material as THREE.MeshStandardMaterial;
  if (crestMat.map !== rig.emblemTextures[embKey]) {
    crestMat.map = rig.emblemTextures[embKey];
    crestMat.needsUpdate = true;
  }

  // Toggle headwear cleanly over his fluffy blonde curls
  const hatStyle = app.headwear.style ?? 'none';
  rig.headwear.cap.visible = hatStyle === 'cap';
  rig.headwear.visor.visible = hatStyle === 'visor';
  rig.headwear.bucket.visible = hatStyle === 'bucket';
  if (hatStyle === 'cap') rig.headwear.capMat.color.set(app.headwear.color);
  if (hatStyle === 'visor') rig.headwear.visorMat.color.set(app.headwear.color);
  if (hatStyle === 'bucket') {
    rig.headwear.bucketMat.color.set(app.headwear.color);
    rig.headwear.bucketBandMat.color.set(app.headwear.accentColor ?? '#1b3159');
  }

  // Apply Character Creator customizations (skin tone, hair style/color, facial hair, build, height, handedness!)
  if (app.character && !rig.isCustomModel) {
    const ch = app.character;
    rig.skinMaterial.color.set(ch.skinTone);

    // Shade 3 hair materials from base hair color
    const baseHair = new THREE.Color(ch.hairColor);
    rig.hairMaterials[0].color.copy(baseHair);
    rig.hairMaterials[1].color.copy(baseHair).multiplyScalar(0.86);
    rig.hairMaterials[2].color.copy(baseHair).multiplyScalar(0.72);

    // Toggle selected 3D hair style (hide top hair slightly if wearing a full cap/bucket so it doesn't poke through)
    const hatStyle = app.headwear.style ?? 'none';
    const fullHat = hatStyle === 'cap' || hatStyle === 'bucket';
    (Object.keys(rig.hairGroups) as Array<Exclude<HairStyle, 'bald'>>).forEach((styleKey) => {
      const grp = rig.hairGroups[styleKey];
      const active = ch.hairStyle === styleKey;
      grp.visible = active && !(fullHat && styleKey === 'spiky');
      if (active) {
        grp.scale.setScalar(fullHat ? 0.90 : 1.0);
      }
    });

    // Update cached retro face texture if skin/hair/facial hair changed
    const fKey = `${ch.skinTone}|${ch.hairColor}|${ch.facialHair}`;
    if (rig.lastFaceKey !== fKey) {
      rig.lastFaceKey = fKey;
      rig.faceMaterial.map = buildGolferFaceTexture(ch.skinTone, ch.hairColor, ch.facialHair);
      rig.faceMaterial.needsUpdate = true;
    }

    // Apply height & build proportions
    const hScale = ch.height === 'short' ? 0.93 : ch.height === 'tall' ? 1.08 : 1.0;
    const wScale = ch.build === 'slim' ? 0.89 : ch.build === 'power' ? 1.13 : 1.0;
    rig.bodyGroup.scale.set(wScale * hScale, hScale, wScale * hScale);

    // Apply handedness (Left-handed stands on +X facing -X, aiming down -Z!)
    rig.handedness = ch.handedness;
    if (ch.handedness === 'left') {
      rig.bodyGroup.position.set(0.78 * hScale, 0, 0.04);
      rig.bodyGroup.rotation.y = Math.PI;
    } else {
      rig.bodyGroup.position.set(-0.78 * hScale, 0, 0.04);
      rig.bodyGroup.rotation.y = 0;
    }
  }

  // Apply Pro Shop Club Set metallic finish!
  rig.clubHeadMaterial.color.set(app.clubSet.finish.headColor);
  rig.clubFaceMaterial.color.set(app.clubSet.finish.faceColor);
  rig.shaftMaterial.color.set(app.clubSet.finish.shaftColor);
}

export function setGolferClubKind(rig: GolferRig, kind: ClubSpec['kind']): void {
  rig.clubHeads.wood.visible = kind === 'wood';
  rig.clubHeads.iron.visible = kind === 'iron';
  rig.clubHeads.wedge.visible = kind === 'wedge';
  rig.clubHeads.putter.visible = kind === 'putter';
}

/**
 * Animates the golfer in exact sync with the 3-click swing meter & post-strike follow-through!
 * @param swingAnimT 0..1 elapsed after impact during 'flight' phase
 */
export function updateGolferPose(
  rig: GolferRig,
  phase: SwingPhase,
  power: number,
  swingAnimT: number,
  timeSec: number,
  isPutting: boolean,
): void {
  const scale = isPutting ? 0.34 : 1.0;

  if (rig.isCustomModel) {
    // Animate whole custom Blockbench group subtly on swing if custom bone hierarchy differs
    let twist = 0;
    if (phase === 'power') twist = -power * 0.7 * scale;
    else if (phase === 'accuracy') twist = -power * 0.7 * scale;
    else if (phase === 'flight') {
      const f = Math.min(1, swingAnimT * 3.8);
      twist = THREE.MathUtils.lerp(-power * 0.7 * scale, 0.9 * scale, f);
    }
    rig.customModelContainer.rotation.y = twist;
    return;
  }

  let armAngle = 0;
  let torsoTurn = 0;
  let wristLag = 0;
  let headTurn = 0;

  if (phase === 'idle' || phase === 'putting') {
    // Classic Tiger pre-shot waggle & breathing
    const waggle = Math.sin(timeSec * 2.6) * 0.035;
    armAngle = waggle;
    torsoTurn = Math.sin(timeSec * 1.3) * 0.015;
    wristLag = waggle * 0.5;
  } else if (phase === 'power') {
    // Smooth coiled backswing proportional to power gauge
    const p = Math.min(1.1, power);
    armAngle = -p * 2.15 * scale;
    torsoTurn = -p * 0.95 * scale;
    wristLag = -p * 0.55 * scale;
  } else if (phase === 'accuracy') {
    // Hold coiled at the top, subtle tension pulse waiting for snap!
    const p = Math.min(1.1, power);
    const pulse = Math.sin(timeSec * 14) * 0.02;
    armAngle = -p * 2.15 * scale + pulse;
    torsoTurn = -p * 0.95 * scale;
    wristLag = -p * 0.6 * scale;
  } else if (phase === 'flight') {
    // Explosive downswing -> impact -> iconic high Tiger follow-through pose!
    const p = Math.max(0.25, Math.min(1.1, power));
    const impactWindow = 0.14; // first 0.14s whips down to impact
    if (swingAnimT < impactWindow) {
      const u = swingAnimT / impactWindow;
      const easeIn = u * u;
      armAngle = THREE.MathUtils.lerp(-p * 2.15 * scale, 0.05, easeIn);
      torsoTurn = THREE.MathUtils.lerp(-p * 0.95 * scale, 0.15 * scale, easeIn);
      wristLag = THREE.MathUtils.lerp(-p * 0.6 * scale, -0.15 * scale, easeIn);
    } else {
      const u = Math.min(1, (swingAnimT - impactWindow) / 0.32);
      const easeOut = 1 - (1 - u) * (1 - u) * (1 - u);
      armAngle = THREE.MathUtils.lerp(0.05, (1.5 + p * 0.85) * scale, easeOut);
      torsoTurn = THREE.MathUtils.lerp(0.15 * scale, (0.85 + p * 0.25) * scale, easeOut);
      wristLag = THREE.MathUtils.lerp(-0.15 * scale, 0.55 * scale, easeOut);
      headTurn = THREE.MathUtils.lerp(0, 0.65, easeOut); // watches the ball soar!
    }
  }

  const dir = rig.handedness === 'left' ? -1 : 1;
  rig.armSwingPivot.rotation.x = armAngle * dir;
  rig.torsoPivot.rotation.y = torsoTurn * dir;
  rig.clubPivot.rotation.x = wristLag * dir;
  rig.headPivot.rotation.y = (-torsoTurn * 0.8 + headTurn) * dir;
}

/* ------------------------------------------------------------------ */
/* Course Props (Flagstick, Cup, Clubhouse, Tee Markers, Yard Stakes) */
/* ------------------------------------------------------------------ */

export interface FlagRig {
  root: THREE.Group;
  poleGroup: THREE.Group;
  clothMesh: THREE.Mesh;
  clothBasePos: Float32Array;
}

export function createFlagRig(customFlag?: THREE.Group): FlagRig {
  const root = new THREE.Group();

  // Crisp 3D cut cup + white liner collar (polygonOffset + slight lift so sloped green triangles NEVER bury it!)
  const cupOuter = new THREE.Mesh(
    new THREE.RingGeometry(0.19, 0.245, 24),
    new THREE.MeshBasicMaterial({
      color: 0xf7f7f0,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    }),
  );
  cupOuter.rotation.x = -Math.PI / 2;
  cupOuter.position.y = 0.055;

  const cupHole = new THREE.Mesh(
    new THREE.CircleGeometry(0.195, 24),
    new THREE.MeshBasicMaterial({
      color: 0x070908,
      polygonOffset: true,
      polygonOffsetFactor: -6,
      polygonOffsetUnits: -6,
    }),
  );
  cupHole.rotation.x = -Math.PI / 2;
  cupHole.position.y = 0.062;

  // Raised white inner liner sleeve so the hole reads cleanly from low putting camera angles too!
  const cupLiner = new THREE.Mesh(
    new THREE.CylinderGeometry(0.20, 0.20, 0.06, 20, 1, true),
    new THREE.MeshBasicMaterial({ color: 0xeeeee6, side: THREE.DoubleSide }),
  );
  cupLiner.position.y = 0.03;
  root.add(cupOuter, cupHole, cupLiner);

  const poleGroup = new THREE.Group();
  root.add(poleGroup);

  // Flag cloth geometry with horizontal segments so wind visibly ripples it!
  const clothGeo = new THREE.PlaneGeometry(0.88, 0.52, 6, 2);
  clothGeo.translate(0.44, 0, 0);
  const clothMat = new THREE.MeshStandardMaterial({
    color: 0xe8b931,
    roughness: 0.65,
    side: THREE.DoubleSide,
  });
  const clothMesh = new THREE.Mesh(clothGeo, clothMat);
  clothMesh.position.set(0, 2.38, 0);
  clothMesh.castShadow = true;

  if (customFlag) {
    const clone = customFlag.clone(true);
    poleGroup.add(clone);
    clothMesh.visible = false;
  } else {
    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.025, 0.025, 2.7, 6),
      new THREE.MeshStandardMaterial({ color: 0xf7f7f2, roughness: 0.4 }),
    );
    pole.position.y = 1.35;
    pole.castShadow = true;

    const finial = new THREE.Mesh(
      new THREE.SphereGeometry(0.048, 8, 6),
      new THREE.MeshStandardMaterial({ color: 0xe8b931, metalness: 0.6, roughness: 0.3 }),
    );
    finial.position.y = 2.72;

    // Classic red stripe accent at base of flagstick
    const stripe = new THREE.Mesh(
      new THREE.CylinderGeometry(0.027, 0.027, 0.25, 6),
      new THREE.MeshStandardMaterial({ color: 0xd62828, roughness: 0.5 }),
    );
    stripe.position.y = 1.35;

    poleGroup.add(pole, finial, stripe, clothMesh);
  }

  const posAttr = clothGeo.attributes.position as THREE.BufferAttribute;
  const clothBasePos = new Float32Array(posAttr.array.length);
  clothBasePos.set(posAttr.array);

  return { root, poleGroup, clothMesh, clothBasePos };
}

export function updateFlagWind(flag: FlagRig, windWorldRad: number, windMph: number, timeSec: number): void {
  // Orient flag downwind
  flag.clothMesh.rotation.y = -windWorldRad + Math.PI / 2;
  if (!flag.clothMesh.visible) return;
  const pos = flag.clothMesh.geometry.attributes.position as THREE.BufferAttribute;
  const base = flag.clothBasePos;
  const amp = 0.04 + Math.min(0.18, windMph * 0.011);
  const speed = 4.5 + windMph * 0.45;
  const droop = Math.max(0, 0.22 - windMph * 0.014);

  for (let i = 0; i < pos.count; i++) {
    const bx = base[i * 3];
    const by = base[i * 3 + 1];
    const weight = bx / 0.88; // 0 at pole, 1 at trailing edge
    const wave = Math.sin(timeSec * speed - bx * 5.2) * amp * weight;
    pos.setXYZ(i, bx, by - droop * weight * weight, wave);
  }
  pos.needsUpdate = true;
}

/** Classic colonial PGA clubhouse placed behind Hole 1 / 18 for authentic TW2001 landmark feel! */
export function createClubhouse(customClubhouse?: THREE.Group): THREE.Group {
  if (customClubhouse) return customClubhouse.clone(true);
  const g = new THREE.Group();

  const wallMat = new THREE.MeshStandardMaterial({ color: 0xf0ead8, roughness: 0.82 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x244634, roughness: 0.72 });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.65 });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x1e3c5c, roughness: 0.15, metalness: 0.55 });
  const stoneMat = new THREE.MeshStandardMaterial({ color: 0x8d887d, roughness: 0.9 });

  // Stone foundation deck
  const deck = new THREE.Mesh(new THREE.BoxGeometry(26, 1.4, 14), stoneMat);
  deck.position.y = 0.7;
  g.add(deck);

  // Main building wings
  const main = new THREE.Mesh(new THREE.BoxGeometry(22, 6.2, 10), wallMat);
  main.position.y = 4.4;
  main.castShadow = true;
  main.receiveShadow = true;
  g.add(main);

  // Pitched roof (4-sided prism)
  const roof = new THREE.Mesh(new THREE.ConeGeometry(16, 4.2, 4), roofMat);
  roof.position.y = 9.5;
  roof.rotation.y = Math.PI / 4;
  roof.scale.set(1.1, 1, 0.58);
  roof.castShadow = true;
  g.add(roof);

  // Front colonial portico columns
  for (let i = -2; i <= 2; i++) {
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 5.8, 6), trimMat);
    col.position.set(i * 3.6, 4.2, 6.0);
    col.castShadow = true;
    g.add(col);
  }
  const awning = new THREE.Mesh(new THREE.BoxGeometry(18, 0.5, 3.2), trimMat);
  awning.position.set(0, 7.2, 5.8);
  g.add(awning);

  // Reflective windows along facade
  for (let i = -2; i <= 2; i++) {
    const win = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 2.5), glassMat);
    win.position.set(i * 3.6, 4.5, 5.05);
    g.add(win);
  }

  // Cupola clock tower on roof
  const cupola = new THREE.Mesh(new THREE.BoxGeometry(3.2, 2.6, 3.2), trimMat);
  cupola.position.y = 11.4;
  const spire = new THREE.Mesh(new THREE.ConeGeometry(2.5, 2.2, 4), roofMat);
  spire.position.y = 13.7;
  spire.rotation.y = Math.PI / 4;
  g.add(cupola, spire);

  return g;
}

/** Championship tee markers + classic standing golf bag beside the tee box. */
export function createTeeProps(): THREE.Group {
  const g = new THREE.Group();
  const markerMat = new THREE.MeshStandardMaterial({ color: 0xe8b931, roughness: 0.35, metalness: 0.25 });
  const spikeMat = new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.8 });

  for (const sx of [-2.8, 2.8]) {
    const sphere = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 6), markerMat);
    sphere.position.set(sx, 0.16, 0.2);
    sphere.castShadow = true;
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.12, 5), spikeMat);
    base.position.set(sx, 0.05, 0.2);
    g.add(sphere, base);
  }

  // Standing PGA tour staff bag off to the side
  const bag = new THREE.Group();
  bag.position.set(-3.4, 0, 1.4);
  bag.rotation.z = -0.14;
  const body = new THREE.Mesh(
    new THREE.CylinderGeometry(0.22, 0.18, 1.1, 8),
    new THREE.MeshStandardMaterial({ color: 0x0b1f3a, roughness: 0.65 }),
  );
  body.position.y = 0.55;
  body.castShadow = true;
  const trim = new THREE.Mesh(
    new THREE.CylinderGeometry(0.235, 0.235, 0.14, 8),
    new THREE.MeshStandardMaterial({ color: 0xe8b931, roughness: 0.55 }),
  );
  trim.position.y = 0.96;
  bag.add(body, trim);
  g.add(bag);

  return g;
}

/** 150-yard black-and-white barber pole stake along the fairway. */
export function createYardageStake(): THREE.Group {
  const g = new THREE.Group();
  const white = new THREE.MeshStandardMaterial({ color: 0xf4f4f0, roughness: 0.6 });
  const black = new THREE.MeshStandardMaterial({ color: 0x161616, roughness: 0.6 });
  for (let i = 0; i < 4; i++) {
    const seg = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.35, 6), i % 2 === 0 ? white : black);
    seg.position.y = 0.175 + i * 0.35;
    seg.castShadow = true;
    g.add(seg);
  }
  return g;
}
