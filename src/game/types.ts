import type { Club, Lie } from '../ui/golfUI';

/** 1 yard in world meters (we use 1 world unit = 1 yard for direct golf intuition). */
export const YARDS_TO_METERS = 0.9144;
export const METERS_TO_YARDS = 1 / YARDS_TO_METERS;

export interface Vec2 {
  x: number;
  z: number;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface ClubSpec extends Club {
  /** Base launch angle in degrees */
  launchDeg: number;
  /** Base backspin in RPM */
  backspinRpm: number;
  /** Visual head type for the golfer model */
  kind: 'wood' | 'iron' | 'wedge' | 'putter';
  /** Sensitivity to side accuracy errors */
  forgiveness: number;
  /** Typical roll ratio after carry */
  rollFactor: number;
}

/** Matches DEFAULT_CLUBS order & maxYards from golfUI.ts verbatim. */
export const CLUB_SPECS: ClubSpec[] = [
  { id: '1W', maxYards: 280, launchDeg: 11.5, backspinRpm: 2600, kind: 'wood', forgiveness: 0.72, rollFactor: 0.14 },
  { id: '3W', maxYards: 235, launchDeg: 13.5, backspinRpm: 3400, kind: 'wood', forgiveness: 0.80, rollFactor: 0.11 },
  { id: '3I', maxYards: 205, launchDeg: 16.0, backspinRpm: 4200, kind: 'iron', forgiveness: 0.82, rollFactor: 0.09 },
  { id: '4I', maxYards: 195, launchDeg: 18.0, backspinRpm: 4800, kind: 'iron', forgiveness: 0.85, rollFactor: 0.08 },
  { id: '5I', maxYards: 185, launchDeg: 20.5, backspinRpm: 5400, kind: 'iron', forgiveness: 0.88, rollFactor: 0.07 },
  { id: '6I', maxYards: 172, launchDeg: 23.0, backspinRpm: 6200, kind: 'iron', forgiveness: 0.90, rollFactor: 0.06 },
  { id: '7I', maxYards: 160, launchDeg: 26.0, backspinRpm: 7000, kind: 'iron', forgiveness: 0.93, rollFactor: 0.05 },
  { id: '8I', maxYards: 148, launchDeg: 29.5, backspinRpm: 7800, kind: 'iron', forgiveness: 0.95, rollFactor: 0.04 },
  { id: '9I', maxYards: 135, launchDeg: 33.5, backspinRpm: 8600, kind: 'iron', forgiveness: 0.97, rollFactor: 0.03 },
  { id: 'PW', maxYards: 120, launchDeg: 38.0, backspinRpm: 9400, kind: 'wedge', forgiveness: 0.98, rollFactor: 0.02 },
  { id: 'SW', maxYards: 90, launchDeg: 46.0, backspinRpm: 10200, kind: 'wedge', forgiveness: 0.99, rollFactor: 0.01 },
  { id: 'PT', maxYards: 30, launchDeg: 1.5, backspinRpm: 200, kind: 'putter', forgiveness: 1.0, rollFactor: 1.0 },
];

export interface BunkerDef {
  x: number;
  z: number;
  rx: number;
  rz: number;
  rot: number;
  depth: number;
}

export interface WaterDef {
  x: number;
  z: number;
  rx: number;
  rz: number;
  rot: number;
  level: number;
}

export interface HillDef {
  x: number;
  z: number;
  radius: number;
  height: number;
}

export interface TreeInstanceDef {
  x: number;
  y: number;
  z: number;
  scale: number;
  rot: number;
  kind: 'pine' | 'oak';
  trunkRadius: number;
  canopyRadius: number;
  height: number;
}

export interface HoleDef {
  index: number; // 0..17
  number: number; // 1..18
  name: string;
  par: number;
  yards: number;
  tee: Vec2;
  pin: Vec2;
  /** Centerline spline control points from tee -> dogleg(s) -> pin */
  centerline: Vec2[];
  fairwayWidth: number;
  greenRadiusX: number;
  greenRadiusZ: number;
  greenRot: number;
  greenElevation: number;
  greenSlopeX: number;
  greenSlopeZ: number;
  greenUndulation: number;
  teeElevation: number;
  bunkers: BunkerDef[];
  waters: WaterDef[];
  hills: HillDef[];
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  theme: 'parkland' | 'coastal' | 'alpine' | 'desert_links' | 'masters';
  courseId?: string;
  islandGreen?: boolean;
  hasCreekBridge?: boolean;
  trees: TreeInstanceDef[];
}

export interface SurfaceSample {
  height: number;
  lie: Lie;
  /** Out of bounds flag */
  ob: boolean;
  /** Terrain unit normal */
  nx: number;
  ny: number;
  nz: number;
  /** Signed water depth (>0 means submerged) */
  waterDepth: number;
  /** Water surface elevation if near water */
  waterLevel: number;
  /** Smooth 0..1 weights for crisp vertex color blending */
  fairwayWeight: number;
  greenWeight: number;
  sandWeight: number;
  waterWeight: number;
  teeWeight: number;
}

export interface ShotPacket {
  playerId: string;
  holeIndex: number;
  shotNumber: number;
  startPos: Vec3;
  lie: Lie;
  clubIndex: number;
  aimYaw: number;
  power: number;
  accuracy: number;
  spinX: number;
  spinY: number;
  windMph: number;
  windWorldRad: number;
  /** Optional Pro Shop club set + character attribute multipliers (defaults to 1.0 starter baseline). */
  distanceMult?: number;
  spinMult?: number;
  forgivenessMult?: number;
  puttingBonus?: number;
}

export interface PlayerHoleState {
  playerId: string;
  pos: Vec3;
  lastSafePos: Vec3;
  lastSafeLie: Lie;
  lie: Lie;
  strokes: number;
  holedOut: boolean;
  distToPin: number;
}

/** Fast deterministic PRNG (Mulberry32) so courses & wind match across multiplayer clients. */
export function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

export function dist2D(ax: number, az: number, bx: number, bz: number): number {
  return Math.hypot(bx - ax, bz - az);
}
