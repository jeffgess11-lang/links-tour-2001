import * as THREE from 'three';
import { createRng } from '../game/types';

export interface ProceduralTexturePack {
  turfDetail: THREE.CanvasTexture;
  turfNormal: THREE.CanvasTexture;
  turfRoughness: THREE.CanvasTexture;
  sandDetail: THREE.CanvasTexture;
  sandNormal: THREE.CanvasTexture;
  waterNormal: THREE.CanvasTexture;
  pineSprite: THREE.CanvasTexture;
  oakSprite: THREE.CanvasTexture;
  foliageTuft: THREE.CanvasTexture;
  divotDecal: THREE.CanvasTexture;
  blobShadow: THREE.CanvasTexture;
  ballNormal: THREE.CanvasTexture;
  sunGlow: THREE.CanvasTexture;
  skyTexture: THREE.CanvasTexture;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

function toTex(
  canvas: HTMLCanvasElement,
  repeat = 1,
  srgb = true,
  nearest = false,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  if (nearest) {
    tex.magFilter = THREE.NearestFilter;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
  } else {
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
  }
  tex.needsUpdate = true;
  return tex;
}

/**
 * Stage 1 procedural surface breakup:
 * Crisp 2001-era mowed turf stripes + fine organic grain (multiplied over vertex colors!).
 */
function buildTurfDetail(): THREE.CanvasTexture {
  const size = 256;
  const [c, ctx] = makeCanvas(size, size);
  const rng = createRng(200101);

  // Neutral-bright base so vertex colors carry true fairway/rough/green/sand hue
  ctx.fillStyle = '#e8ece6';
  ctx.fillRect(0, 0, size, size);

  // Classic PGA Tour 2001 mowed fairway stripe bands
  const stripeW = size / 4;
  for (let i = 0; i < 4; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.09)' : 'rgba(0,0,0,0.08)';
    ctx.fillRect(i * stripeW, 0, stripeW, size);
  }

  // Subtle cross-cut weave
  for (let y = 0; y < size; y += 8) {
    ctx.fillStyle = y % 16 === 0 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.03)';
    ctx.fillRect(0, y, size, 4);
  }

  // Fine grass blade noise
  const img = ctx.getImageData(0, 0, size, size);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (rng() - 0.5) * 28;
    d[i] = Math.max(0, Math.min(255, d[i] + n));
    d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + n * 1.05));
    d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + n * 0.9));
  }
  ctx.putImageData(img, 0, 0);

  return toTex(c, 1, true);
}

/** Procedural height -> tangent normal map for grass & terrain micro-relief. */
function buildNormalFromNoise(size: number, seed: number, strength: number, waveFreq = 0): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(size, size);
  const rng = createRng(seed);
  const h = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let v = rng() * 0.55;
      if (waveFreq > 0) {
        v += Math.sin((x / size) * Math.PI * 2 * waveFreq + Math.sin((y / size) * Math.PI * 2) * 0.8) * 0.45;
      }
      h[y * size + x] = v;
    }
  }

  // 1-pass box blur for smooth normals
  const b = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let sum = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const sx = (x + dx + size) % size;
          const sy = (y + dy + size) % size;
          sum += h[sy * size + sx];
        }
      }
      b[y * size + x] = sum / 9;
    }
  }

  const img = ctx.createImageData(size, size);
  const d = img.data;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const xl = (x - 1 + size) % size;
      const xr = (x + 1) % size;
      const yu = (y - 1 + size) % size;
      const yd = (y + 1) % size;
      const dx = (b[y * size + xr] - b[y * size + xl]) * strength;
      const dy = (b[yd * size + x] - b[yu * size + x]) * strength;
      const nx = -dx;
      const ny = -dy;
      const nz = 1.0;
      const inv = 1 / Math.hypot(nx, ny, nz);
      const idx = (y * size + x) * 4;
      d[idx] = Math.round((nx * inv * 0.5 + 0.5) * 255);
      d[idx + 1] = Math.round((ny * inv * 0.5 + 0.5) * 255);
      d[idx + 2] = Math.round((nz * inv * 0.5 + 0.5) * 255);
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return toTex(c, 1, false);
}

/** Roughness variation map so mown grass has subtle sheen while turf grain stays matte. */
function buildTurfRoughness(): THREE.CanvasTexture {
  const size = 128;
  const [c, ctx] = makeCanvas(size, size);
  const rng = createRng(200102);
  const img = ctx.createImageData(size, size);
  const d = img.data;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const stripe = Math.floor(x / 32) % 2 === 0 ? 195 : 225;
      const v = Math.max(150, Math.min(250, stripe + (rng() - 0.5) * 30));
      const idx = (y * size + x) * 4;
      d[idx] = d[idx + 1] = d[idx + 2] = v;
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return toTex(c, 1, false);
}

/** Raked bunker sand detail texture. */
function buildSandDetail(): THREE.CanvasTexture {
  const size = 128;
  const [c, ctx] = makeCanvas(size, size);
  const rng = createRng(200103);
  ctx.fillStyle = '#e8d9b0';
  ctx.fillRect(0, 0, size, size);
  for (let y = 0; y < size; y += 6) {
    ctx.fillStyle = y % 12 === 0 ? 'rgba(255,250,235,0.22)' : 'rgba(130,105,60,0.18)';
    ctx.fillRect(0, y, size, 3);
  }
  const img = ctx.getImageData(0, 0, size, size);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (rng() - 0.5) * 22;
    d[i] = Math.max(0, Math.min(255, d[i] + n));
    d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + n));
    d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + n * 0.8));
  }
  ctx.putImageData(img, 0, 0);
  return toTex(c, 1, true);
}

/** Classic TW2001 crossed-card pine tree sprite with crisp sunlit needles & trunk. */
function buildPineSprite(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 384);
  const rng = createRng(200104);
  ctx.clearRect(0, 0, 256, 384);

  // Trunk
  const trunkGrad = ctx.createLinearGradient(116, 0, 140, 0);
  trunkGrad.addColorStop(0, '#3a2515');
  trunkGrad.addColorStop(0.4, '#6e492c');
  trunkGrad.addColorStop(1, '#2b1a0e');
  ctx.fillStyle = trunkGrad;
  ctx.fillRect(116, 250, 24, 134);

  // Layered conifer boughs from bottom to top
  const tiers = 8;
  for (let t = 0; t < tiers; t++) {
    const frac = t / (tiers - 1);
    const yBase = 305 - frac * 245;
    const width = (1 - frac * 0.78) * 112 + 16;
    const height = 62 - frac * 18;

    // Dark shadow underside
    ctx.fillStyle = '#143319';
    ctx.beginPath();
    ctx.moveTo(128, yBase - height);
    ctx.lineTo(128 + width, yBase + 6);
    ctx.lineTo(128 - width, yBase + 6);
    ctx.closePath();
    ctx.fill();

    // Jagged pine needle clusters
    for (let k = 0; k < 28; k++) {
      const a = (k / 27) * 2 - 1;
      const px = 128 + a * width * (0.45 + rng() * 0.52);
      const py = yBase - rng() * height * (1 - Math.abs(a) * 0.7);
      const r = 10 + rng() * 14 * (1 - frac * 0.4);
      const lit = a < 0.2 ? 1 : 0;
      const g = Math.round(78 + frac * 34 + lit * 26 + rng() * 18);
      const rr = Math.round(24 + frac * 14 + lit * 12);
      const bb = Math.round(26 + frac * 10);
      ctx.fillStyle = `rgb(${rr},${g},${bb})`;
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Classic TW2001 broadleaf oak / cypress park tree sprite. */
function buildOakSprite(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 320);
  const rng = createRng(200105);
  ctx.clearRect(0, 0, 256, 320);

  // Trunk & lower fork branches
  ctx.strokeStyle = '#4e3520';
  ctx.lineWidth = 22;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(128, 320);
  ctx.lineTo(128, 175);
  ctx.stroke();

  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.moveTo(128, 210);
  ctx.lineTo(94, 155);
  ctx.moveTo(128, 200);
  ctx.lineTo(166, 150);
  ctx.stroke();

  // Lush canopy puffs (shaded bottom -> sunlit top-left)
  const puffs = 78;
  for (let i = 0; i < puffs; i++) {
    const angle = rng() * Math.PI * 2;
    const rad = Math.sqrt(rng()) * 88;
    const px = 128 + Math.cos(angle) * rad * 1.1;
    const py = 122 + Math.sin(angle) * rad * 0.86;
    const r = 16 + rng() * 20;
    const shade = Math.max(0, Math.min(1, (190 - py) / 150 + (140 - px) / 280));
    const rr = Math.round(30 + shade * 55 + rng() * 14);
    const gg = Math.round(68 + shade * 82 + rng() * 20);
    const bb = Math.round(24 + shade * 22);
    ctx.fillStyle = `rgb(${rr},${gg},${bb})`;
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Tight grounded contact blob shadow (Stage 2 grounding, zero shadow-map cost). */
function buildBlobShadow(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(64, 64);
  const g = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
  g.addColorStop(0, 'rgba(0, 12, 6, 0.72)');
  g.addColorStop(0.55, 'rgba(0, 12, 6, 0.34)');
  g.addColorStop(1, 'rgba(0, 12, 6, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

/** Golf ball dimple normal map. */
function buildBallNormal(): THREE.CanvasTexture {
  const size = 128;
  const [c, ctx] = makeCanvas(size, size);
  ctx.fillStyle = 'rgb(128,128,255)';
  ctx.fillRect(0, 0, size, size);
  for (let y = 8; y < size; y += 16) {
    const off = ((y / 16) % 2) * 8;
    for (let x = 8; x < size; x += 16) {
      const gx = (x + off) % size;
      const g = ctx.createRadialGradient(gx - 2, y - 2, 1, gx, y, 6);
      g.addColorStop(0, 'rgb(100,100,240)');
      g.addColorStop(0.6, 'rgb(155,155,250)');
      g.addColorStop(1, 'rgb(128,128,255)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(gx, y, 6, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  return toTex(c, 2, false);
}

/** Soft sun corona glow sprite. */
function buildSunGlow(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(128, 128);
  const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  g.addColorStop(0, 'rgba(255, 252, 232, 1.0)');
  g.addColorStop(0.22, 'rgba(255, 238, 185, 0.75)');
  g.addColorStop(0.55, 'rgba(255, 214, 130, 0.18)');
  g.addColorStop(1, 'rgba(255, 200, 120, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Classic TW2001 sunny championship sky dome with soft cumulus clouds & horizon haze. */
function buildSkyTexture(): THREE.CanvasTexture {
  const w = 1024;
  const h = 512;
  const [c, ctx] = makeCanvas(w, h);
  const rng = createRng(200109);

  // Rich zenith blue -> warm coastal horizon -> ground bounce
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0.0, '#1e5aa8');
  g.addColorStop(0.26, '#3f84cf');
  g.addColorStop(0.46, '#90c2ec');
  g.addColorStop(0.52, '#d9ecfa');
  g.addColorStop(0.56, '#b8d4c0');
  g.addColorStop(0.65, '#3b6a38');
  g.addColorStop(1.0, '#1c3b21');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  // Fluffy fair-weather clouds along upper horizon band
  for (let i = 0; i < 48; i++) {
    const cx = rng() * w;
    const cy = 90 + rng() * 140;
    const puffs = 4 + Math.floor(rng() * 5);
    const baseR = 16 + rng() * 26;
    for (let p = 0; p < puffs; p++) {
      const px = (cx + (p - puffs / 2) * baseR * 0.72 + w) % w;
      const py = cy + (rng() - 0.5) * baseR * 0.4;
      const r = baseR * (0.65 + rng() * 0.5);
      const cg = ctx.createRadialGradient(px, py - r * 0.25, r * 0.15, px, py, r);
      cg.addColorStop(0, 'rgba(255,255,255,0.78)');
      cg.addColorStop(0.6, 'rgba(236,245,255,0.42)');
      cg.addColorStop(1, 'rgba(220,235,250,0)');
      ctx.fillStyle = cg;
      ctx.beginPath();
      ctx.ellipse(px, py, r * 1.5, r * 0.75, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Distant blue-green mountain ridge silhouettes right at horizon (y ~ 260)
  ctx.fillStyle = 'rgba(72, 108, 128, 0.42)';
  ctx.beginPath();
  ctx.moveTo(0, 275);
  for (let x = 0; x <= w; x += 16) {
    const ridge =
      Math.sin((x / w) * Math.PI * 2 * 3) * 14 +
      Math.sin((x / w) * Math.PI * 2 * 7 + 1.2) * 8 +
      Math.cos((x / w) * Math.PI * 2 * 13 + 0.5) * 4;
    ctx.lineTo(x, 258 - Math.abs(ridge));
  }
  ctx.lineTo(w, 290);
  ctx.lineTo(0, 290);
  ctx.closePath();
  ctx.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.needsUpdate = true;
  return tex;
}

/** Alpha-to-coverage grass blade & shoreline reed tuft sprite (Stage 1 instanced foliage). */
function buildFoliageTuft(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(128, 128);
  const rng = createRng(200112);
  ctx.clearRect(0, 0, 128, 128);

  const blades = 18;
  for (let i = 0; i < blades; i++) {
    const bx = 22 + (i / (blades - 1)) * 84 + (rng() - 0.5) * 8;
    const lean = (bx - 64) * 0.42 + (rng() - 0.5) * 26;
    const h = 68 + rng() * 52;
    const w = 5 + rng() * 4;

    const grad = ctx.createLinearGradient(bx, 128, bx + lean, 128 - h);
    grad.addColorStop(0, '#1f4a19');
    grad.addColorStop(0.55, '#468d30');
    grad.addColorStop(1, '#82c852');
    ctx.fillStyle = grad;

    ctx.beginPath();
    ctx.moveTo(bx - w * 0.5, 128);
    ctx.quadraticCurveTo(bx + lean * 0.45, 128 - h * 0.55, bx + lean, 128 - h);
    ctx.quadraticCurveTo(bx + lean * 0.5 + w * 0.35, 128 - h * 0.55, bx + w * 0.5, 128);
    ctx.closePath();
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Dynamic ground divot / ball pitch-mark decal texture (Stage 1 dynamic decals). */
function buildDivotDecal(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(128, 128);
  const rng = createRng(200113);
  ctx.clearRect(0, 0, 128, 128);

  // Soft outer bruised turf ring
  const g = ctx.createRadialGradient(64, 64, 8, 64, 64, 52);
  g.addColorStop(0, 'rgba(66, 46, 26, 0.92)');
  g.addColorStop(0.52, 'rgba(84, 58, 32, 0.72)');
  g.addColorStop(0.78, 'rgba(46, 68, 28, 0.28)');
  g.addColorStop(1, 'rgba(46, 68, 28, 0.0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.ellipse(64, 64, 30, 50, 0, 0, Math.PI * 2);
  ctx.fill();

  // Granular soil clods
  for (let i = 0; i < 45; i++) {
    const a = rng() * Math.PI * 2;
    const r = Math.sqrt(rng()) * 26;
    ctx.fillStyle = rng() < 0.5 ? 'rgba(42,28,14,0.65)' : 'rgba(112,82,48,0.5)';
    ctx.beginPath();
    ctx.arc(64 + Math.cos(a) * r * 0.7, 64 + Math.sin(a) * r * 1.4, 2 + rng() * 3.5, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createProceduralTextures(): ProceduralTexturePack {
  return {
    turfDetail: buildTurfDetail(),
    turfNormal: buildNormalFromNoise(128, 200110, 1.4, 0),
    turfRoughness: buildTurfRoughness(),
    sandDetail: buildSandDetail(),
    sandNormal: buildNormalFromNoise(128, 200114, 1.8, 6),
    waterNormal: buildNormalFromNoise(128, 200111, 2.2, 4),
    pineSprite: buildPineSprite(),
    oakSprite: buildOakSprite(),
    foliageTuft: buildFoliageTuft(),
    divotDecal: buildDivotDecal(),
    blobShadow: buildBlobShadow(),
    ballNormal: buildBallNormal(),
    sunGlow: buildSunGlow(),
    skyTexture: buildSkyTexture(),
  };
}
