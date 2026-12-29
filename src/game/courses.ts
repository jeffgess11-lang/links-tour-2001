import type { Lie } from '../ui/golfUI';
import {
  clamp,
  createRng,
  dist2D,
  lerp,
  smoothstep,
  type BunkerDef,
  type HillDef,
  type HoleDef,
  type SurfaceSample,
  type TreeInstanceDef,
  type Vec2,
  type WaterDef,
} from './types';

export const COURSE_PARS = [4, 3, 5, 4, 4, 3, 4, 5, 4, 4, 5, 3, 4, 4, 5, 3, 4, 4];

interface HoleBlueprint {
  name: string;
  par: number;
  yards: number;
  /** Dogleg lateral offset(s) in yards: positive = bends right (+X), negative = bends left (-X) */
  doglegs: { frac: number; xOffset: number }[];
  fairwayWidth: number;
  greenRx: number;
  greenRz: number;
  greenRot: number;
  teeElev: number;
  greenElev: number;
  greenSlopeX: number;
  greenSlopeZ: number;
  greenUndulation: number;
  theme: HoleDef['theme'];
  islandGreen?: boolean;
  waterSpec: Array<{ frac: number; side: number; rx: number; rz: number; rot?: number; levelOffset?: number }>;
  bunkerSpec: Array<{ frac: number; side: number; rx: number; rz: number; rot?: number; depth?: number }>;
}

const BLUEPRINTS: HoleBlueprint[] = [
  // FRONT NINE
  {
    name: 'FIRST TEE CLASSIC',
    par: 4,
    yards: 412,
    doglegs: [{ frac: 0.52, xOffset: 18 }],
    fairwayWidth: 26,
    greenRx: 17,
    greenRz: 15,
    greenRot: 0.2,
    teeElev: 3.5,
    greenElev: 2.2,
    greenSlopeX: 0.018,
    greenSlopeZ: -0.012,
    greenUndulation: 0.28,
    theme: 'parkland',
    waterSpec: [{ frac: 0.72, side: -46, rx: 28, rz: 45, levelOffset: -2.0 }],
    bunkerSpec: [
      { frac: 0.56, side: 21, rx: 8, rz: 14, rot: 0.2 },
      { frac: 0.96, side: -18, rx: 7, rz: 10, rot: -0.3 },
      { frac: 1.01, side: 17, rx: 8, rz: 9, rot: 0.4 },
    ],
  },
  {
    name: 'PINE RIDGE',
    par: 3,
    yards: 168,
    doglegs: [],
    fairwayWidth: 18,
    greenRx: 16,
    greenRz: 14,
    greenRot: -0.25,
    teeElev: 8.5,
    greenElev: 1.5,
    greenSlopeX: -0.022,
    greenSlopeZ: 0.016,
    greenUndulation: 0.34,
    theme: 'alpine',
    waterSpec: [{ frac: 0.85, side: -38, rx: 22, rz: 28, levelOffset: -2.0 }],
    bunkerSpec: [
      { frac: 0.93, side: 23, rx: 7, rz: 10, rot: 0.3 },
      { frac: 1.13, side: -9, rx: 9, rz: 5.5, rot: -0.1 },
    ],
  },
  {
    name: 'DOGLEG VALLEY',
    par: 5,
    yards: 532,
    doglegs: [
      { frac: 0.44, xOffset: 42 },
      { frac: 0.76, xOffset: 24 },
    ],
    fairwayWidth: 27,
    greenRx: 18,
    greenRz: 16,
    greenRot: 0.35,
    teeElev: 6.0,
    greenElev: 5.0,
    greenSlopeX: 0.015,
    greenSlopeZ: 0.02,
    greenUndulation: 0.38,
    theme: 'parkland',
    waterSpec: [{ frac: 0.65, side: -42, rx: 24, rz: 52, levelOffset: -2.2 }],
    bunkerSpec: [
      { frac: 0.44, side: 24, rx: 9, rz: 15, rot: 0.4 },
      { frac: 0.75, side: -20, rx: 8, rz: 12, rot: -0.2 },
      { frac: 0.97, side: 19, rx: 8, rz: 11, rot: 0.25 },
      { frac: 1.02, side: -16, rx: 7, rz: 9, rot: -0.3 },
    ],
  },
  {
    name: 'COASTAL BEND',
    par: 4,
    yards: 388,
    doglegs: [{ frac: 0.55, xOffset: -34 }],
    fairwayWidth: 24,
    greenRx: 16,
    greenRz: 14,
    greenRot: -0.3,
    teeElev: 5.0,
    greenElev: 3.0,
    greenSlopeX: -0.025,
    greenSlopeZ: -0.01,
    greenUndulation: 0.3,
    theme: 'coastal',
    waterSpec: [
      { frac: 0.52, side: -48, rx: 32, rz: 95, levelOffset: -2.4 },
      { frac: 0.94, side: -38, rx: 26, rz: 55, levelOffset: -2.4 },
    ],
    bunkerSpec: [
      { frac: 0.58, side: 20, rx: 8, rz: 13, rot: -0.2 },
      { frac: 0.98, side: 17, rx: 7, rz: 10, rot: 0.2 },
    ],
  },
  {
    name: 'SUNKEN COVE',
    par: 4,
    yards: 441,
    doglegs: [{ frac: 0.48, xOffset: 24 }],
    fairwayWidth: 25,
    greenRx: 17,
    greenRz: 15,
    greenRot: 0.1,
    teeElev: 4.0,
    greenElev: 4.5,
    greenSlopeX: 0.02,
    greenSlopeZ: -0.02,
    greenUndulation: 0.32,
    theme: 'parkland',
    waterSpec: [{ frac: 0.84, side: 6, rx: 44, rz: 16, rot: 0.12, levelOffset: -1.6 }],
    bunkerSpec: [
      { frac: 0.54, side: -21, rx: 8, rz: 13 },
      { frac: 1.03, side: -14, rx: 9, rz: 7 },
      { frac: 1.01, side: 16, rx: 7, rz: 9 },
    ],
  },
  {
    name: 'ISLAND GREEN',
    par: 3,
    yards: 182,
    doglegs: [],
    fairwayWidth: 16,
    greenRx: 17,
    greenRz: 15,
    greenRot: 0.15,
    teeElev: 4.5,
    greenElev: 1.6,
    greenSlopeX: 0.016,
    greenSlopeZ: 0.018,
    greenUndulation: 0.26,
    theme: 'coastal',
    islandGreen: true,
    waterSpec: [{ frac: 1.0, side: 0, rx: 56, rz: 48, levelOffset: -1.8 }],
    bunkerSpec: [{ frac: 1.11, side: -13, rx: 7.5, rz: 4.5, rot: 0.15 }],
  },
  {
    name: 'TWIN BUNKERS',
    par: 4,
    yards: 402,
    doglegs: [{ frac: 0.5, xOffset: -20 }],
    fairwayWidth: 25,
    greenRx: 16,
    greenRz: 15,
    greenRot: -0.15,
    teeElev: 3.0,
    greenElev: 3.5,
    greenSlopeX: -0.018,
    greenSlopeZ: 0.022,
    greenUndulation: 0.35,
    theme: 'parkland',
    waterSpec: [],
    bunkerSpec: [
      { frac: 0.55, side: -18, rx: 8, rz: 14 },
      { frac: 0.59, side: 19, rx: 8, rz: 14 },
      { frac: 0.95, side: -15, rx: 7, rz: 9 },
      { frac: 0.97, side: 16, rx: 7, rz: 10 },
    ],
  },
  {
    name: 'LONG RIDGE',
    par: 5,
    yards: 551,
    doglegs: [
      { frac: 0.38, xOffset: -36 },
      { frac: 0.72, xOffset: 28 },
    ],
    fairwayWidth: 27,
    greenRx: 19,
    greenRz: 16,
    greenRot: 0.2,
    teeElev: 7.0,
    greenElev: 6.5,
    greenSlopeX: 0.022,
    greenSlopeZ: -0.016,
    greenUndulation: 0.4,
    theme: 'alpine',
    waterSpec: [{ frac: 0.85, side: 38, rx: 24, rz: 36, levelOffset: -2.0 }],
    bunkerSpec: [
      { frac: 0.42, side: -22, rx: 9, rz: 15 },
      { frac: 0.73, side: 23, rx: 9, rz: 14 },
      { frac: 0.98, side: -18, rx: 8, rz: 10 },
    ],
  },
  {
    name: 'TURN AT THE LAKE',
    par: 4,
    yards: 425,
    doglegs: [{ frac: 0.55, xOffset: 36 }],
    fairwayWidth: 24,
    greenRx: 17,
    greenRz: 15,
    greenRot: 0.3,
    teeElev: 4.5,
    greenElev: 2.0,
    greenSlopeX: 0.024,
    greenSlopeZ: 0.012,
    greenUndulation: 0.32,
    theme: 'coastal',
    waterSpec: [{ frac: 0.86, side: 34, rx: 32, rz: 58, levelOffset: -1.9 }],
    bunkerSpec: [
      { frac: 0.52, side: -20, rx: 8, rz: 12 },
      { frac: 0.97, side: -24, rx: 8, rz: 10 },
      { frac: 1.055, side: 4, rx: 9, rz: 5.5 },
    ],
  },

  // BACK NINE
  {
    name: 'HIGHLAND OPENING',
    par: 4,
    yards: 395,
    doglegs: [{ frac: 0.52, xOffset: -22 }],
    fairwayWidth: 24,
    greenRx: 16,
    greenRz: 15,
    greenRot: -0.2,
    teeElev: 6.5,
    greenElev: 3.0,
    greenSlopeX: -0.02,
    greenSlopeZ: 0.015,
    greenUndulation: 0.3,
    theme: 'alpine',
    waterSpec: [{ frac: 0.68, side: 42, rx: 22, rz: 40, levelOffset: -2.0 }],
    bunkerSpec: [
      { frac: 0.56, side: -19, rx: 8, rz: 13 },
      { frac: 0.96, side: 17, rx: 8, rz: 10 },
    ],
  },
  {
    name: 'GOLDEN FAIRWAY',
    par: 5,
    yards: 510,
    doglegs: [{ frac: 0.5, xOffset: 38 }],
    fairwayWidth: 26,
    greenRx: 18,
    greenRz: 16,
    greenRot: 0.25,
    teeElev: 4.0,
    greenElev: 3.8,
    greenSlopeX: 0.018,
    greenSlopeZ: 0.02,
    greenUndulation: 0.35,
    theme: 'desert_links',
    waterSpec: [{ frac: 0.88, side: -32, rx: 26, rz: 36, levelOffset: -1.8 }],
    bunkerSpec: [
      { frac: 0.45, side: 21, rx: 9, rz: 14 },
      { frac: 0.72, side: -20, rx: 8, rz: 13 },
      { frac: 0.99, side: 18, rx: 8, rz: 11 },
    ],
  },
  {
    name: 'SHORT IRON JEWEL',
    par: 3,
    yards: 155,
    doglegs: [],
    fairwayWidth: 16,
    greenRx: 15,
    greenRz: 13,
    greenRot: 0.1,
    teeElev: 5.5,
    greenElev: 2.2,
    greenSlopeX: 0.026,
    greenSlopeZ: -0.018,
    greenUndulation: 0.34,
    theme: 'parkland',
    waterSpec: [{ frac: 0.72, side: 0, rx: 38, rz: 14, levelOffset: -1.8 }],
    bunkerSpec: [
      { frac: 0.96, side: -16, rx: 7, rz: 9 },
      { frac: 1.03, side: 14, rx: 8, rz: 8 },
    ],
  },
  {
    name: 'CYPRESS CHUTE',
    par: 4,
    yards: 430,
    doglegs: [{ frac: 0.56, xOffset: 26 }],
    fairwayWidth: 23,
    greenRx: 16,
    greenRz: 14,
    greenRot: 0.3,
    teeElev: 3.5,
    greenElev: 4.5,
    greenSlopeX: -0.022,
    greenSlopeZ: -0.014,
    greenUndulation: 0.32,
    theme: 'coastal',
    waterSpec: [{ frac: 0.5, side: 46, rx: 28, rz: 70, levelOffset: -2.2 }],
    bunkerSpec: [
      { frac: 0.54, side: -19, rx: 8, rz: 13 },
      { frac: 0.96, side: 16, rx: 7, rz: 10 },
      { frac: 1.02, side: -14, rx: 7, rz: 8 },
    ],
  },
  {
    name: 'DRIVABLE TEMPTATION',
    par: 4,
    yards: 376,
    doglegs: [{ frac: 0.54, xOffset: -28 }],
    fairwayWidth: 25,
    greenRx: 16,
    greenRz: 15,
    greenRot: -0.2,
    teeElev: 6.0,
    greenElev: 2.5,
    greenSlopeX: 0.02,
    greenSlopeZ: 0.022,
    greenUndulation: 0.36,
    theme: 'desert_links',
    waterSpec: [{ frac: 0.88, side: -30, rx: 24, rz: 34, levelOffset: -1.8 }],
    bunkerSpec: [
      { frac: 0.62, side: -18, rx: 9, rz: 12 },
      { frac: 0.94, side: 22, rx: 8, rz: 10 },
      { frac: 1.065, side: -6, rx: 9, rz: 5.5 },
    ],
  },
  {
    name: 'EMERALD CANYON',
    par: 5,
    yards: 545,
    doglegs: [
      { frac: 0.42, xOffset: 40 },
      { frac: 0.78, xOffset: -16 },
    ],
    fairwayWidth: 26,
    greenRx: 18,
    greenRz: 16,
    greenRot: -0.15,
    teeElev: 8.0,
    greenElev: 5.5,
    greenSlopeX: -0.018,
    greenSlopeZ: 0.022,
    greenUndulation: 0.38,
    theme: 'alpine',
    waterSpec: [{ frac: 0.86, side: 32, rx: 24, rz: 36, levelOffset: -2.0 }],
    bunkerSpec: [
      { frac: 0.44, side: 23, rx: 9, rz: 15 },
      { frac: 0.74, side: -22, rx: 9, rz: 13 },
      { frac: 0.98, side: -17, rx: 8, rz: 10 },
      { frac: 0.99, side: 18, rx: 7, rz: 10 },
    ],
  },
  {
    name: 'CLIFFSIDE PAR 3',
    par: 3,
    yards: 201,
    doglegs: [],
    fairwayWidth: 18,
    greenRx: 17,
    greenRz: 15,
    greenRot: -0.25,
    teeElev: 9.0,
    greenElev: 2.0,
    greenSlopeX: -0.024,
    greenSlopeZ: 0.016,
    greenUndulation: 0.32,
    theme: 'coastal',
    waterSpec: [{ frac: 0.65, side: -30, rx: 46, rz: 58, levelOffset: -3.2 }],
    bunkerSpec: [
      { frac: 0.95, side: 23, rx: 7.5, rz: 10 },
      { frac: 1.12, side: -11, rx: 8.5, rz: 5.5 },
    ],
  },
  {
    name: 'PENULTIMATE TEST',
    par: 4,
    yards: 418,
    doglegs: [{ frac: 0.5, xOffset: -26 }],
    fairwayWidth: 23,
    greenRx: 16,
    greenRz: 15,
    greenRot: 0.2,
    teeElev: 4.5,
    greenElev: 3.5,
    greenSlopeX: 0.022,
    greenSlopeZ: -0.018,
    greenUndulation: 0.34,
    theme: 'parkland',
    waterSpec: [{ frac: 0.85, side: 32, rx: 26, rz: 42, levelOffset: -1.9 }],
    bunkerSpec: [
      { frac: 0.54, side: 20, rx: 8, rz: 13 },
      { frac: 0.96, side: -17, rx: 8, rz: 10 },
      { frac: 1.03, side: 12, rx: 8, rz: 7 },
    ],
  },
  {
    name: 'CHAMPIONSHIP FINISH',
    par: 4,
    yards: 460,
    doglegs: [{ frac: 0.52, xOffset: -30 }],
    fairwayWidth: 25,
    greenRx: 19,
    greenRz: 16,
    greenRot: -0.2,
    teeElev: 5.5,
    greenElev: 3.2,
    greenSlopeX: -0.02,
    greenSlopeZ: 0.015,
    greenUndulation: 0.36,
    theme: 'coastal',
    waterSpec: [
      { frac: 0.45, side: -52, rx: 36, rz: 115, levelOffset: -2.4 },
      { frac: 0.92, side: -46, rx: 34, rz: 80, levelOffset: -2.4 },
    ],
    bunkerSpec: [
      { frac: 0.55, side: 22, rx: 9, rz: 15 },
      { frac: 0.95, side: 19, rx: 8, rz: 11 },
      { frac: 1.03, side: -16, rx: 9, rz: 8 },
    ],
  },
];

/* ------------------------------------------------------------------ */
/* Geometry Helpers                                                   */
/* ------------------------------------------------------------------ */

function pointOnCenterline(pts: Vec2[], frac: number): { x: number; z: number; tx: number; tz: number } {
  const segs = pts.length - 1;
  // Allow frac < 0 or frac > 1 to extrapolate smoothly along the start/end tangent
  // so bunkers placed behind the green (e.g. frac = 1.06) never clamp onto the pin!
  if (frac > 1) {
    const a = pts[segs - 1];
    const b = pts[segs];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const segLen = Math.hypot(dx, dz) || 1;
    const tx = dx / segLen;
    const tz = dz / segLen;
    const extra = (frac - 1) * segs * segLen;
    return { x: b.x + tx * extra, z: b.z + tz * extra, tx, tz };
  }
  if (frac < 0) {
    const a = pts[0];
    const b = pts[1];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const segLen = Math.hypot(dx, dz) || 1;
    const tx = dx / segLen;
    const tz = dz / segLen;
    const extra = frac * segs * segLen;
    return { x: a.x + tx * extra, z: a.z + tz * extra, tx, tz };
  }
  const f = frac * segs;
  const idx = Math.min(segs - 1, Math.floor(f));
  const localT = f - idx;
  const a = pts[idx];
  const b = pts[idx + 1];
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len = Math.hypot(dx, dz) || 1;
  return {
    x: lerp(a.x, b.x, localT),
    z: lerp(a.z, b.z, localT),
    tx: dx / len,
    tz: dz / len,
  };
}

function distToPolyline(pts: Vec2[], x: number, z: number): { dist: number; frac: number } {
  let bestD = Infinity;
  let bestFrac = 0;
  const segs = pts.length - 1;
  for (let i = 0; i < segs; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const abx = b.x - a.x;
    const abz = b.z - a.z;
    const lenSq = abx * abx + abz * abz || 1;
    const t = clamp(((x - a.x) * abx + (z - a.z) * abz) / lenSq, 0, 1);
    const px = a.x + abx * t;
    const pz = a.z + abz * t;
    const d = Math.hypot(x - px, z - pz);
    if (d < bestD) {
      bestD = d;
      bestFrac = (i + t) / segs;
    }
  }
  return { dist: bestD, frac: bestFrac };
}

function ellipseNormDist(x: number, z: number, cx: number, cz: number, rx: number, rz: number, rot: number): number {
  const dx = x - cx;
  const dz = z - cz;
  const c = Math.cos(-rot);
  const s = Math.sin(-rot);
  const lx = (dx * c - dz * s) / rx;
  const lz = (dx * s + dz * c) / rz;
  return Math.hypot(lx, lz);
}

/* ------------------------------------------------------------------ */
/* Hole Builder                                                       */
/* ------------------------------------------------------------------ */

function buildHole(bp: HoleBlueprint, index: number): HoleDef {
  const rng = createRng(2001000 + index * 7919);

  // Tee sits at (0, 0), hole heads generally toward -Z
  const tee: Vec2 = { x: 0, z: 0 };
  const centerline: Vec2[] = [tee];

  for (const dl of bp.doglegs) {
    centerline.push({ x: dl.xOffset, z: -bp.yards * dl.frac });
  }

  // Place pin so total path length feels accurate to printed yardage
  const lastX = bp.doglegs.length > 0 ? bp.doglegs[bp.doglegs.length - 1].xOffset * 0.45 : 0;
  const pin: Vec2 = { x: lastX, z: -bp.yards };
  centerline.push(pin);

  // Convert relative bunker specs to world coordinates & guarantee zero green/tee overlap!
  const bunkers: BunkerDef[] = bp.bunkerSpec.map((b) => {
    const pt = pointOnCenterline(centerline, b.frac);
    // Right-hand perpendicular of tangent (tx, tz) is (-tz, tx)
    const rx = -pt.tz;
    const rz = pt.tx;
    let bx = pt.x + rx * b.side;
    let bz = pt.z + rz * b.side;
    const brx = b.rx;
    const brz = b.rz;
    const brot = b.rot ?? 0;

    // Push greenside bunkers smoothly outward until they clear the entire green + collar!
    // Conservatively treat bunker radius as max(brx, brz) so rotated edges never clip the green.
    const bunkerPad = Math.max(brx, brz) * 0.92;
    const clearanceRx = bp.greenRx + bunkerPad + 1.5;
    const clearanceRz = bp.greenRz + bunkerPad + 1.5;
    for (let iter = 0; iter < 8; iter++) {
      const gn = ellipseNormDist(bx, bz, pin.x, pin.z, clearanceRx, clearanceRz, bp.greenRot);
      if (gn >= 1.0) break;
      let vx = bx - pin.x;
      let vz = bz - pin.z;
      const vLen = Math.hypot(vx, vz);
      if (vLen < 0.01) {
        vx = rx * (b.side >= 0 ? 1 : -1);
        vz = rz * (b.side >= 0 ? 1 : -1);
      } else {
        vx /= vLen;
        vz /= vLen;
      }
      const step = Math.max(2.0, (1.02 - gn) * Math.max(clearanceRx, clearanceRz));
      bx += vx * step;
      bz += vz * step;
    }

    // Never place a bunker on top of the tee box
    const td = dist2D(bx, bz, tee.x, tee.z);
    const minTeeDist = 14 + Math.max(brx, brz);
    if (td < minTeeDist) {
      const vx = td > 0.01 ? (bx - tee.x) / td : 1;
      const vz = td > 0.01 ? (bz - tee.z) / td : 0;
      bx = tee.x + vx * minTeeDist;
      bz = tee.z + vz * minTeeDist;
    }

    return {
      x: bx,
      z: bz,
      rx: brx,
      rz: brz,
      rot: brot,
      depth: b.depth ?? 1.45,
    };
  });

  // Convert water specs to world coordinates
  const waters: WaterDef[] = bp.waterSpec.map((w) => {
    const pt = pointOnCenterline(centerline, w.frac);
    const rx = -pt.tz;
    const rz = pt.tx;
    const baseElev = lerp(bp.teeElev, bp.greenElev, w.frac);
    return {
      x: pt.x + rx * w.side,
      z: pt.z + rz * w.side,
      rx: w.rx,
      rz: w.rz,
      rot: w.rot ?? 0,
      level: baseElev + (w.levelOffset ?? -1.8),
    };
  });

  // Compute bounding box with generous scenic margins
  let minX = -95;
  let maxX = 95;
  let minZ = -bp.yards - 85;
  let maxZ = 65;
  for (const pt of centerline) {
    minX = Math.min(minX, pt.x - 105);
    maxX = Math.max(maxX, pt.x + 105);
  }
  for (const w of waters) {
    minX = Math.min(minX, w.x - w.rx - 30);
    maxX = Math.max(maxX, w.x + w.rx + 30);
  }

  // Rolling outer terrain hills (framing the hole like TW2001!)
  const hills: HillDef[] = [];
  for (let i = 0; i < 18; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const frac = rng() * 1.12 - 0.06;
    const pt = pointOnCenterline(centerline, clamp(frac, 0, 1));
    const offset = side * (46 + rng() * 54);
    const hx = pt.x + -pt.tz * offset;
    const hz = pt.z + pt.tx * offset;
    hills.push({
      x: hx,
      z: hz,
      radius: 26 + rng() * 34,
      height: (bp.theme === 'alpine' ? 8 : 5) + rng() * (bp.theme === 'alpine' ? 12 : 7),
    });
  }

  const hole: HoleDef = {
    index,
    number: index + 1,
    name: bp.name,
    par: bp.par,
    yards: bp.yards,
    tee,
    pin,
    centerline,
    fairwayWidth: bp.fairwayWidth,
    greenRadiusX: bp.greenRx,
    greenRadiusZ: bp.greenRz,
    greenRot: bp.greenRot,
    greenElevation: bp.greenElev,
    greenSlopeX: bp.greenSlopeX,
    greenSlopeZ: bp.greenSlopeZ,
    greenUndulation: bp.greenUndulation,
    teeElevation: bp.teeElev,
    bunkers,
    waters,
    hills,
    bounds: { minX, maxX, minZ, maxZ },
    theme: bp.theme,
    trees: [],
  };

  // Populate trees along rough/hills strictly outside playable fairways, greens, bunkers, and water
  const targetTrees = bp.par === 3 ? 88 : bp.par === 5 ? 145 : 120;
  const trees: TreeInstanceDef[] = [];
  let attempts = 0;
  while (trees.length < targetTrees && attempts < targetTrees * 8) {
    attempts++;
    const x = lerp(minX + 10, maxX - 10, rng());
    const z = lerp(minZ + 12, maxZ - 12, rng());

    // Keep clear of tee sightline, fairway, green, bunkers, and water
    if (dist2D(x, z, tee.x, tee.z) < 22) continue;
    if (dist2D(x, z, pin.x, pin.z) < Math.max(bp.greenRx, bp.greenRz) + 12) continue;
    const poly = distToPolyline(centerline, x, z);
    if (poly.dist < bp.fairwayWidth + 9) continue;

    // Keep away from clubhouse footprint on Holes 1 and 18
    if (index === 0 && dist2D(x, z, 0, 26) < 24) continue;
    if (index === 17 && dist2D(x, z, pin.x, pin.z - 34) < 28) continue;

    const surf = sampleCourseHeightOnly(hole, x, z);
    if (surf.waterDepth > -0.35 || surf.sandWeight > 0.1 || surf.greenWeight > 0.05) continue;

    // Minimum tree spacing
    let tooClose = false;
    for (let k = Math.max(0, trees.length - 30); k < trees.length; k++) {
      if (dist2D(x, z, trees[k].x, trees[k].z) < 7.5) {
        tooClose = true;
        break;
      }
    }
    if (tooClose) continue;

    const kind: 'pine' | 'oak' =
      bp.theme === 'alpine'
        ? rng() < 0.8 ? 'pine' : 'oak'
        : bp.theme === 'coastal'
          ? rng() < 0.5 ? 'oak' : 'pine'
          : rng() < 0.6 ? 'pine' : 'oak';
    const scale = 0.85 + rng() * 0.65;
    const height = (kind === 'pine' ? 16 : 13) * scale;
    trees.push({
      x,
      y: surf.height,
      z,
      scale,
      rot: rng() * Math.PI * 2,
      kind,
      trunkRadius: 0.55 * scale,
      canopyRadius: (kind === 'pine' ? 3.2 : 4.2) * scale,
      height,
    });
  }
  hole.trees = trees;

  return hole;
}

/* ------------------------------------------------------------------ */
/* Analytical Height & Surface Sampler (shared by Mesh + Physics!)    */
/* ------------------------------------------------------------------ */

function sampleCourseHeightOnly(hole: HoleDef, x: number, z: number): Omit<SurfaceSample, 'nx' | 'ny' | 'nz'> {
  const poly = distToPolyline(hole.centerline, x, z);
  const teeDist = dist2D(x, z, hole.tee.x, hole.tee.z);
  const greenNorm = ellipseNormDist(x, z, hole.pin.x, hole.pin.z, hole.greenRadiusX, hole.greenRadiusZ, hole.greenRot);

  // Base course elevation along fairway spine
  let height = lerp(hole.teeElevation, hole.greenElevation, smoothstep(0.05, 0.92, poly.frac));

  // Gentle organic terrain rolls across rough & fairway
  const roll =
    Math.sin(x * 0.032 + hole.index * 1.1) * Math.cos(z * 0.028 - hole.index * 0.7) * 1.35 +
    Math.sin(x * 0.075 - z * 0.06) * 0.42;

  // Attenuate roll on tee box & green so putting & teeing stay crisp and fair
  const teeWeight = 1 - smoothstep(4.5, 8.2, teeDist);
  const greenWeight = 1 - smoothstep(0.92, 1.08, greenNorm);

  // Fairway ribbon width narrows cleanly near par-3 tees and merges into green collar
  const fwHalf = hole.fairwayWidth;
  const isPar3 = hole.par === 3;
  const fairwayRaw = isPar3
    ? 0
    : (1 - smoothstep(fwHalf - 2.2, fwHalf + 2.5, poly.dist)) *
      smoothstep(0.02, 0.09, poly.frac) *
      (1 - smoothstep(0.94, 1.02, poly.frac));
  const fairwayWeight = clamp(fairwayRaw, 0, 1);

  // Outer rolling hills
  let hillLift = 0;
  for (let i = 0; i < hole.hills.length; i++) {
    const h = hole.hills[i];
    const d = dist2D(x, z, h.x, h.z);
    if (d < h.radius) {
      const u = 1 - d / h.radius;
      hillLift += h.height * u * u * (3 - 2 * u);
    }
  }
  // Keep hills from distorting tee & green
  const playMask = clamp(1 - Math.max(teeWeight, greenWeight, fairwayWeight * 0.85), 0, 1);
  height += roll * (1 - Math.max(teeWeight, greenWeight * 0.88)) + hillLift * playMask;

  // Blend tee box cleanly to teeElevation
  if (teeWeight > 0) {
    height = lerp(height, hole.teeElevation, teeWeight);
  }

  // Sculpted putting green with subtle readable slopes & gentle micro-break
  if (greenWeight > 0) {
    const gx = x - hole.pin.x;
    const gz = z - hole.pin.z;
    const gSlope = gx * hole.greenSlopeX + gz * hole.greenSlopeZ;
    const gUndul =
      Math.sin(gx * 0.22 + hole.index) * Math.cos(gz * 0.2 - hole.index * 0.5) * hole.greenUndulation;
    // Keep immediate 1-yard ring around cup gentle so fair putts drop cleanly
    const cupFlatten = smoothstep(0.5, 2.5, Math.hypot(gx, gz));
    const greenTargetH = hole.greenElevation + (gSlope + gUndul) * (0.35 + 0.65 * cupFlatten);
    height = lerp(height, greenTargetH, greenWeight);
  }

  // Bunkers: smooth concave recessed bowls with crisp sandy rim
  // Strictly masked off the putting green & tee box so sand never eats into the green!
  let sandWeight = 0;
  const bunkerMask = 1 - smoothstep(0.02, 0.42, Math.max(greenWeight, teeWeight));
  if (bunkerMask > 0.001) {
    for (let i = 0; i < hole.bunkers.length; i++) {
      const b = hole.bunkers[i];
      const nd = ellipseNormDist(x, z, b.x, b.z, b.rx, b.rz, b.rot);
      if (nd < 1.35) {
        const sw = (1 - smoothstep(0.86, 1.06, nd)) * bunkerMask;
        sandWeight = Math.max(sandWeight, sw);
        // Slight raised lip right outside bunker + concave bowl inside
        const bowl = 1 - smoothstep(0.0, 1.12, nd);
        const lip = Math.exp(-Math.pow((nd - 1.08) * 4.5, 2)) * 0.38;
        height += (lip - bowl * b.depth) * bunkerMask;
      }
    }
  }

  // Water bodies: depress basin below water.level so water surface sits crisply inside shoreline
  // NOTE: On island green holes (Hole 6), greenWeight + teeWeight carve dry land cleanly above the water!
  let waterDepth = -10;
  let waterLevel = -10;
  let waterWeight = 0;
  // Slightly wider dry island collar around greens & tees so water planes never clip the green edge
  const greenCollarDry = 1 - smoothstep(1.06, 1.34, greenNorm);
  const dryIslandMask = Math.max(greenCollarDry, teeWeight, sandWeight * 0.9);
  for (let i = 0; i < hole.waters.length; i++) {
    const w = hole.waters[i];
    const nd = ellipseNormDist(x, z, w.x, w.z, w.rx, w.rz, w.rot);
    if (nd < 1.35) {
      if (dryIslandMask > 0.15) {
        // Guarantee dry green/island collar stays strictly above water plane (outside playable putting surface)
        const minDryH = w.level + 0.55;
        if (height < minDryH) {
          height = lerp(height, minDryH, smoothstep(0.15, 0.55, dryIslandMask) * (1 - greenWeight * 0.8));
        }
      }
      const basin = (1 - smoothstep(0.75, 1.18, nd)) * (1 - smoothstep(0.05, 0.35, dryIslandMask));
      if (basin > 0.001) {
        const targetBed = w.level - 2.6;
        height = lerp(height, Math.min(height, targetBed), basin);
        const depth = w.level - height;
        if (depth > waterDepth) {
          waterDepth = depth;
          waterLevel = w.level;
        }
        waterWeight = Math.max(waterWeight, smoothstep(-0.35, 0.2, depth));
      }
    }
  }

  // Out of bounds outside playable corridor
  const ob =
    x < hole.bounds.minX + 8 ||
    x > hole.bounds.maxX - 8 ||
    z < hole.bounds.minZ + 8 ||
    z > hole.bounds.maxZ - 8;

  // Determine gameplay lie
  let lie: Lie = 'ROUGH';
  if (waterDepth > 0.02) lie = 'WATER';
  else if (greenWeight > 0.5) lie = 'GREEN';
  else if (sandWeight > 0.45) lie = 'SAND';
  else if (teeWeight > 0.5) lie = 'TEE';
  else if (fairwayWeight > 0.45) lie = 'FAIRWAY';

  return {
    height,
    lie,
    ob,
    waterDepth,
    waterLevel,
    fairwayWeight,
    greenWeight,
    sandWeight,
    waterWeight,
    teeWeight,
  };
}

/** Full course sample including analytical finite-difference normal (used by physics + green slope grid!). */
export function sampleCourse(hole: HoleDef, x: number, z: number): SurfaceSample {
  const center = sampleCourseHeightOnly(hole, x, z);
  const eps = 0.45;
  const hL = sampleCourseHeightOnly(hole, x - eps, z).height;
  const hR = sampleCourseHeightOnly(hole, x + eps, z).height;
  const hD = sampleCourseHeightOnly(hole, x, z - eps).height;
  const hU = sampleCourseHeightOnly(hole, x, z + eps).height;

  const dhdx = (hR - hL) / (2 * eps);
  const dhdz = (hU - hD) / (2 * eps);
  const nx = -dhdx;
  const ny = 1;
  const nz = -dhdz;
  const inv = 1 / Math.hypot(nx, ny, nz);

  return {
    ...center,
    nx: nx * inv,
    ny: ny * inv,
    nz: nz * inv,
  };
}

let cachedCourse: HoleDef[] | null = null;

export function getCourse(): HoleDef[] {
  if (!cachedCourse) {
    cachedCourse = BLUEPRINTS.map((bp, i) => buildHole(bp, i));
  }
  return cachedCourse;
}
