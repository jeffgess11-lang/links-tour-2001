import type { Lie } from '../ui/golfUI';
import { sampleCourse } from './courses';
import {
  CLUB_SPECS,
  clamp,
  dist2D,
  type ClubSpec,
  type HoleDef,
  type ShotPacket,
  type Vec3,
} from './types';

/** Gravity in yards / s^2 (9.81 m/s^2 ÷ 0.9144 m/yd). */
const GRAVITY = 10.728;
/** Fixed physics timestep (120 Hz) for 100% deterministic simulation & multiplayer parity. */
export const PHYSICS_DT = 1 / 120;
/** Ball visual & capture constants (in yards). */
export const BALL_RADIUS = 0.085;
export const CUP_CAPTURE_RADIUS = 0.24;
export const CUP_LIP_RADIUS = 0.34;
export const GREEN_ROLL_DECEL = 1.68; // yd/s^2 (~Stimp 10 championship green!)

const AIR_DRAG = 0.0044;
const LIFT_SCALE = 0.00062;
const SIDE_CURVE_SCALE = 0.00145;

export interface BallSimEvent {
  kind: 'bounce' | 'water' | 'tree' | 'sand' | 'cup' | 'lipout' | 'ob';
  pos: Vec3;
  intensity: number;
  lie?: Lie;
}

export interface BallState {
  pos: Vec3;
  vel: Vec3;
  /** Backspin (positive = backspin, negative = topspin) in RPM */
  backspin: number;
  /** Sidespin (positive = slice/right curve, negative = hook/left curve) in RPM */
  sidespin: number;
  inAir: boolean;
  rolling: boolean;
  settled: boolean;
  holedOut: boolean;
  waterHazard: boolean;
  outOfBounds: boolean;
  bounces: number;
  elapsed: number;
  maxHeight: number;
  carryDistance: number;
  firstBounceDone: boolean;
  lastDryPos: Vec3;
  lastDryLie: Lie;
  lie: Lie;
}

/* ------------------------------------------------------------------ */
/* Self-calibrating club speed table so 100% power = exact maxYards!  */
/* ------------------------------------------------------------------ */

const calibratedSpeeds = new Map<string, number>();

function simulateFlatCarry(speed: number, launchRad: number, backspinRpm: number): number {
  let x = 0;
  let y = 0.02;
  let vx = Math.cos(launchRad) * speed;
  let vy = Math.sin(launchRad) * speed;
  let spin = backspinRpm;

  for (let i = 0; i < 1600; i++) {
    const spd = Math.hypot(vx, vy);
    const drag = AIR_DRAG * spd;
    const lift = clamp(spin * LIFT_SCALE, -4.5, 6.2) * Math.min(1, spd / 28);
    vx += -vx * drag * PHYSICS_DT;
    vy += (-GRAVITY - vy * drag + lift) * PHYSICS_DT;
    x += vx * PHYSICS_DT;
    y += vy * PHYSICS_DT;
    spin *= 0.9985;
    if (y <= 0 && vy < 0) return x;
  }
  return x;
}

function getCalibratedClubSpeed(club: ClubSpec): number {
  const cached = calibratedSpeeds.get(club.id);
  if (cached !== undefined) return cached;

  if (club.kind === 'putter') {
    const s = Math.sqrt(2 * GREEN_ROLL_DECEL * club.maxYards);
    calibratedSpeeds.set(club.id, s);
    return s;
  }

  // Binary search launch speed so carry (+ typical roll allowance) matches maxYards!
  const targetCarry = club.maxYards * (1 - club.rollFactor * 0.45);
  const launchRad = (club.launchDeg * Math.PI) / 180;
  let lo = 12;
  let hi = 130;
  for (let iter = 0; iter < 18; iter++) {
    const mid = (lo + hi) * 0.5;
    const carry = simulateFlatCarry(mid, launchRad, club.backspinRpm);
    if (carry < targetCarry) lo = mid;
    else hi = mid;
  }
  const res = (lo + hi) * 0.5;
  calibratedSpeeds.set(club.id, res);
  return res;
}

/* ------------------------------------------------------------------ */
/* Shot Launcher (Deterministic from ShotPacket)                      */
/* ------------------------------------------------------------------ */

export function createBallFromShot(packet: ShotPacket): BallState {
  const club = CLUB_SPECS[clamp(packet.clubIndex, 0, CLUB_SPECS.length - 1)];
  const baseSpeed = getCalibratedClubSpeed(club);

  // Overswing (1.0 .. 1.1) grants extra punch with higher hook/slice penalty
  const rawPower = clamp(packet.power, 0.04, 1.1);
  const over = Math.max(0, rawPower - 1.0);

  // Accuracy: 0 = perfect, < 0 = late (hook left), > 0 = early (slice right)
  const acc = clamp(packet.accuracy, -0.2, 0.2);
  const absAcc = Math.abs(acc);
  const sweetMiss = Math.max(0, absAcc - 0.03); // ±0.03 matches Claude's HUD sweet spot!

  // Lie power penalty
  let lieMult = 1.0;
  let lieSpinMult = 1.0;
  if (packet.lie === 'ROUGH') {
    lieMult = club.kind === 'wedge' ? 0.88 : 0.82;
    lieSpinMult = 0.65;
  } else if (packet.lie === 'SAND') {
    lieMult = club.id === 'SW' ? 0.88 : club.kind === 'wedge' ? 0.78 : 0.62;
    lieSpinMult = 0.55;
  }

  // Putting uses clean linear distance-vs-power mapping!
  if (club.kind === 'putter') {
    const puttDist = club.maxYards * rawPower * (packet.lie === 'GREEN' ? 1.0 : 0.55);
    const speed = Math.sqrt(2 * GREEN_ROLL_DECEL * Math.max(0.15, puttDist));
    // Slight push/pull from off-center accuracy (tightened by Character Putting attribute!)
    const puttTighten = 1 - clamp(packet.puttingBonus ?? 0, 0, 1) * 0.55;
    const yawErr = acc * 0.48 * puttTighten;
    const yaw = packet.aimYaw + yawErr;
    const dx = Math.sin(yaw);
    const dz = -Math.cos(yaw);
    return {
      pos: { x: packet.startPos.x, y: packet.startPos.y + 0.01, z: packet.startPos.z },
      vel: { x: dx * speed, y: 0, z: dz * speed },
      backspin: 0,
      sidespin: 0,
      inAir: false,
      rolling: true,
      settled: false,
      holedOut: false,
      waterHazard: false,
      outOfBounds: false,
      bounces: 0,
      elapsed: 0,
      maxHeight: packet.startPos.y,
      carryDistance: 0,
      firstBounceDone: true,
      lastDryPos: { ...packet.startPos },
      lastDryLie: packet.lie,
      lie: packet.lie,
    };
  }

  // Full swing: power curve mapped so 50% meter ≈ 50% distance, 100% ≈ 100%
  const distMult = packet.distanceMult ?? 1.0;
  const spinMult = packet.spinMult ?? 1.0;
  const forgMult = packet.forgivenessMult ?? 1.0;

  const accPowerLoss = 1 - sweetMiss * 1.15 * (1.25 - club.forgiveness) * forgMult;
  const powerCurve = Math.pow(Math.min(1.0, rawPower), 0.56) + over * 0.75;
  // Since range scales ~v^1.78, scaling speed by distMult^0.56 maps distanceMult 1:1 to extra yardage!
  const speed = baseSpeed * Math.pow(distMult, 0.56) * powerCurve * lieMult * clamp(accPowerLoss, 0.55, 1.12);

  // Strike Y offset (+1 = bottom/backspin/higher loft, -1 = top/topspin/lower punch)
  const spinY = clamp(packet.spinY, -1, 1);
  const spinX = clamp(packet.spinX, -1, 1);

  const launchDeg = clamp(club.launchDeg + spinY * 5.5 - (packet.lie === 'SAND' ? -4 : 0), 5, 58);
  const launchRad = (launchDeg * Math.PI) / 180;

  // Initial direction push/pull from accuracy error + slight intentional start line for fade/draw
  const overPenalty = 1 + over * 6.0;
  const yawErr = acc * (1.35 - club.forgiveness * 0.5) * overPenalty * forgMult - spinX * 0.045;
  const yaw = packet.aimYaw + yawErr;

  const dx = Math.sin(yaw);
  const dz = -Math.cos(yaw);
  const vHoriz = Math.cos(launchRad) * speed;
  const vy = Math.sin(launchRad) * speed;

  const backspin = (club.backspinRpm * (0.45 + 0.55 * rawPower) + spinY * 3400) * lieSpinMult * spinMult;
  // Positive sidespin curves RIGHT (fade/slice), negative curves LEFT (draw/hook)
  const sidespin =
    (spinX * 2600 * spinMult + acc * 11500 * overPenalty * (1.2 - club.forgiveness * 0.4) * forgMult) * lieSpinMult;

  return {
    pos: { x: packet.startPos.x, y: packet.startPos.y + 0.04, z: packet.startPos.z },
    vel: { x: dx * vHoriz, y: vy, z: dz * vHoriz },
    backspin,
    sidespin,
    inAir: true,
    rolling: false,
    settled: false,
    holedOut: false,
    waterHazard: false,
    outOfBounds: false,
    bounces: 0,
    elapsed: 0,
    maxHeight: packet.startPos.y,
    carryDistance: 0,
    firstBounceDone: false,
    lastDryPos: { ...packet.startPos },
    lastDryLie: packet.lie,
    lie: packet.lie,
  };
}

/* ------------------------------------------------------------------ */
/* Fixed-Step Physics Integrator (120 Hz)                             */
/* ------------------------------------------------------------------ */

export function stepBallPhysics(
  ball: BallState,
  hole: HoleDef,
  windMph: number,
  windWorldRad: number,
  events: BallSimEvent[],
): void {
  if (ball.settled) return;

  ball.elapsed += PHYSICS_DT;

  // Hard timeout safety so a ball can never roll forever on an awkward seam
  if (ball.elapsed > 22) {
    ball.vel.x = ball.vel.y = ball.vel.z = 0;
    ball.settled = true;
    return;
  }

  // Wind vector in yd/s (1 mph ≈ 0.489 yd/s; scaled for crisp authentic golf influence)
  const windSpeedYd = windMph * 0.489;
  const wx = Math.sin(windWorldRad) * windSpeedYd;
  const wz = -Math.cos(windWorldRad) * windSpeedYd;

  if (ball.inAir) {
    const surfaceNow = sampleCourse(hole, ball.pos.x, ball.pos.z);
    const agl = Math.max(0, ball.pos.y - surfaceNow.height);
    const windAltScale = clamp(agl / 14, 0.15, 1.35);

    const rvx = ball.vel.x - wx * 0.24 * windAltScale;
    const rvy = ball.vel.y;
    const rvz = ball.vel.z - wz * 0.24 * windAltScale;
    const relSpd = Math.hypot(rvx, rvy, rvz) || 0.001;

    // Quadratic aerodynamic drag
    const drag = AIR_DRAG * relSpd;
    let ax = -rvx * drag;
    let ay = -GRAVITY - rvy * drag;
    let az = -rvz * drag;

    // Direct wind drift on high lofted shots
    ax += wx * 0.085 * windAltScale;
    az += wz * 0.085 * windAltScale;

    // Magnus backspin lift (upward) & sidespin curve (perpendicular to horizontal flight)
    const hSpd = Math.hypot(ball.vel.x, ball.vel.z);
    if (hSpd > 1.5) {
      const lift = clamp(ball.backspin * LIFT_SCALE, -4.5, 6.2) * Math.min(1, hSpd / 28);
      ay += lift;

      // Perpendicular RIGHT vector of flight direction (vx, vz) is (-vz, vx) / hSpd
      const rx = -ball.vel.z / hSpd;
      const rz = ball.vel.x / hSpd;
      const curve = clamp(ball.sidespin * SIDE_CURVE_SCALE, -14, 14) * Math.min(1, hSpd / 32);
      ax += rx * curve;
      az += rz * curve;
    }

    ball.vel.x += ax * PHYSICS_DT;
    ball.vel.y += ay * PHYSICS_DT;
    ball.vel.z += az * PHYSICS_DT;

    ball.pos.x += ball.vel.x * PHYSICS_DT;
    ball.pos.y += ball.vel.y * PHYSICS_DT;
    ball.pos.z += ball.vel.z * PHYSICS_DT;

    ball.backspin *= 0.9985;
    ball.sidespin *= 0.998;
    if (ball.pos.y > ball.maxHeight) ball.maxHeight = ball.pos.y;

    // Tree collisions (fast bounding check against hole.trees)
    for (let i = 0; i < hole.trees.length; i++) {
      const tr = hole.trees[i];
      const dx = ball.pos.x - tr.x;
      const dz = ball.pos.z - tr.z;
      const dSq = dx * dx + dz * dz;
      const maxR = tr.canopyRadius + 0.5;
      if (dSq > maxR * maxR) continue;
      const relY = ball.pos.y - tr.y;
      if (relY < 0 || relY > tr.height) continue;

      const d = Math.sqrt(dSq) || 0.01;
      // Solid trunk hit -> sharp ricochet!
      if (d < tr.trunkRadius + 0.25 && relY < tr.height * 0.6) {
        const nx = dx / d;
        const nz = dz / d;
        const vn = ball.vel.x * nx + ball.vel.z * nz;
        if (vn < 0) {
          ball.vel.x = (ball.vel.x - 1.6 * vn * nx) * 0.55;
          ball.vel.z = (ball.vel.z - 1.6 * vn * nz) * 0.55;
          ball.vel.y *= 0.5;
          ball.pos.x = tr.x + nx * (tr.trunkRadius + 0.35);
          ball.pos.z = tr.z + nz * (tr.trunkRadius + 0.35);
          events.push({ kind: 'tree', pos: { ...ball.pos }, intensity: 1.0 });
        }
        break;
      }
      // Leafy canopy hit -> slows & drops ball through leaves
      const canopyStart = tr.height * 0.28;
      if (relY > canopyStart && d < tr.canopyRadius) {
        ball.vel.x *= 0.94;
        ball.vel.z *= 0.94;
        ball.vel.y = Math.min(ball.vel.y, -1.5);
        ball.backspin *= 0.7;
        if (ball.bounces === 0 && ball.elapsed > 0.15) {
          events.push({ kind: 'tree', pos: { ...ball.pos }, intensity: 0.45 });
        }
        break;
      }
    }

    // Ground & water impact check
    const surf = sampleCourse(hole, ball.pos.x, ball.pos.z);

    // Water splash!
    if (surf.waterDepth > 0.04 && ball.pos.y <= surf.waterLevel + 0.04) {
      ball.pos.y = surf.waterLevel;
      ball.vel.x = ball.vel.y = ball.vel.z = 0;
      ball.inAir = false;
      ball.waterHazard = true;
      ball.settled = true;
      ball.lie = 'WATER';
      events.push({ kind: 'water', pos: { ...ball.pos }, intensity: 1.0, lie: 'WATER' });
      return;
    }

    if (ball.pos.y <= surf.height + 0.02) {
      ball.pos.y = surf.height + 0.02;
      ball.lie = surf.lie;

      if (!ball.firstBounceDone) {
        ball.firstBounceDone = true;
        ball.carryDistance = dist2D(ball.lastDryPos.x, ball.lastDryPos.z, ball.pos.x, ball.pos.z);
      }

      // Check slam-dunk hole-in-one / hole-out directly from air!
      const pinDist = dist2D(ball.pos.x, ball.pos.z, hole.pin.x, hole.pin.z);
      if (pinDist < CUP_CAPTURE_RADIUS && Math.abs(ball.vel.y) < 16) {
        ball.pos.x = hole.pin.x;
        ball.pos.z = hole.pin.z;
        ball.pos.y = surf.height - 0.12;
        ball.vel.x = ball.vel.y = ball.vel.z = 0;
        ball.inAir = false;
        ball.settled = true;
        ball.holedOut = true;
        events.push({ kind: 'cup', pos: { ...ball.pos }, intensity: 1.0 });
        return;
      }

      const vn = ball.vel.x * surf.nx + ball.vel.y * surf.ny + ball.vel.z * surf.nz;
      if (vn < 0) {
        ball.bounces++;

        // Surface restitution & tangential friction (authentic TW2001 feel!)
        let restitution = 0.44;
        let tangKeep = 0.68;
        if (surf.lie === 'GREEN') {
          restitution = 0.36;
          tangKeep = 0.62;
        } else if (surf.lie === 'ROUGH') {
          restitution = 0.28;
          tangKeep = 0.48;
        } else if (surf.lie === 'SAND') {
          restitution = 0.12;
          tangKeep = 0.24;
        }

        // Reflect normal velocity
        const vnx = vn * surf.nx;
        const vny = vn * surf.ny;
        const vnz = vn * surf.nz;
        let vtx = ball.vel.x - vnx;
        let vty = ball.vel.y - vny;
        let vtz = ball.vel.z - vnz;

        // Backspin bite / zip-back on green & fairway!
        const tSpd = Math.hypot(vtx, vtz);
        if (tSpd > 0.1 && (surf.lie === 'GREEN' || surf.lie === 'FAIRWAY')) {
          const biteFactor = surf.lie === 'GREEN' ? 0.00145 : 0.00055;
          const spinCheck = ball.backspin * biteFactor;
          const newTSpd = tSpd * tangKeep - spinCheck;
          // Allow genuine wedge backspin zip-back on greens!
          const clampedSpd = clamp(newTSpd, -4.8, tSpd * 0.92);
          vtx = (vtx / tSpd) * clampedSpd;
          vtz = (vtz / tSpd) * clampedSpd;
        } else {
          vtx *= tangKeep;
          vtz *= tangKeep;
        }
        vty *= tangKeep;

        ball.vel.x = vtx - vnx * restitution;
        ball.vel.y = vty - vny * restitution;
        ball.vel.z = vtz - vnz * restitution;
        ball.backspin *= 0.32;
        ball.sidespin *= 0.35;

        const impactStrength = clamp(Math.abs(vn) / 22, 0.1, 1.0);
        if (surf.lie === 'SAND') {
          events.push({ kind: 'sand', pos: { ...ball.pos }, intensity: impactStrength, lie: 'SAND' });
        } else if (impactStrength > 0.16) {
          events.push({ kind: 'bounce', pos: { ...ball.pos }, intensity: impactStrength, lie: surf.lie });
        }

        // Transition to smooth rolling when vertical bounce is small
        if (Math.abs(ball.vel.y) < 1.35 || surf.lie === 'SAND') {
          ball.inAir = false;
          ball.rolling = true;
          ball.vel.y = 0;
        }
      }
    }
  } else if (ball.rolling) {
    const surf = sampleCourse(hole, ball.pos.x, ball.pos.z);
    ball.lie = surf.lie;

    // Rolled into water!
    if (surf.waterDepth > 0.04) {
      ball.pos.y = surf.waterLevel;
      ball.vel.x = ball.vel.y = ball.vel.z = 0;
      ball.rolling = false;
      ball.waterHazard = true;
      ball.settled = true;
      events.push({ kind: 'water', pos: { ...ball.pos }, intensity: 0.7, lie: 'WATER' });
      return;
    }

    // Track last safe dry position before water/OB
    if (!surf.ob && surf.lie !== 'WATER') {
      ball.lastDryPos = { x: ball.pos.x, y: surf.height, z: ball.pos.z };
      ball.lastDryLie = surf.lie;
    }

    // Slope gravity along tangent plane: g_slope = (-G * nx, -G * nz)
    // Remember surface normal (nx, ny, nz) has nx = -dh/dx, so +nx points DOWNHILL!
    const slopeGain = surf.lie === 'GREEN' ? 0.92 : 0.72;
    let ax = surf.nx * GRAVITY * slopeGain;
    let az = surf.nz * GRAVITY * slopeGain;

    // Subtle wind nudge on fast greens
    if (surf.lie === 'GREEN') {
      ax += wx * 0.006;
      az += wz * 0.006;
    }

    // Surface rolling friction
    let friction = GREEN_ROLL_DECEL;
    if (surf.lie === 'FAIRWAY' || surf.lie === 'TEE') friction = 3.2;
    else if (surf.lie === 'ROUGH') friction = 6.8;
    else if (surf.lie === 'SAND') friction = 12.0;

    const spd = Math.hypot(ball.vel.x, ball.vel.z);
    if (spd > 0.001) {
      const fDecel = Math.min(friction, spd / PHYSICS_DT);
      ax -= (ball.vel.x / spd) * fDecel;
      az -= (ball.vel.z / spd) * fDecel;
    }

    ball.vel.x += ax * PHYSICS_DT;
    ball.vel.z += az * PHYSICS_DT;
    ball.pos.x += ball.vel.x * PHYSICS_DT;
    ball.pos.z += ball.vel.z * PHYSICS_DT;

    const nextSurf = sampleCourse(hole, ball.pos.x, ball.pos.z);
    ball.pos.y = nextSurf.height + 0.015;
    ball.lie = nextSurf.lie;

    // Cup capture & authentic TW2001 lip-out check!
    const pinDist = dist2D(ball.pos.x, ball.pos.z, hole.pin.x, hole.pin.z);
    const curSpd = Math.hypot(ball.vel.x, ball.vel.z);
    if (pinDist < CUP_CAPTURE_RADIUS) {
      if (curSpd < 4.6) {
        // Drops into the cup!
        ball.pos.x = hole.pin.x;
        ball.pos.z = hole.pin.z;
        ball.pos.y = nextSurf.height - 0.14;
        ball.vel.x = ball.vel.y = ball.vel.z = 0;
        ball.rolling = false;
        ball.settled = true;
        ball.holedOut = true;
        events.push({ kind: 'cup', pos: { ...ball.pos }, intensity: 1.0 });
        return;
      } else if (curSpd < 7.2) {
        // Too hot — dramatic lip-out deflection!
        const dx = ball.pos.x - hole.pin.x;
        const dz = ball.pos.z - hole.pin.z;
        const d = Math.hypot(dx, dz) || 0.01;
        ball.vel.x = ball.vel.x * 0.45 + (dx / d) * 1.4;
        ball.vel.z = ball.vel.z * 0.45 + (dz / d) * 1.4;
        events.push({ kind: 'lipout', pos: { ...ball.pos }, intensity: 0.9 });
      }
    } else if (pinDist < CUP_LIP_RADIUS && curSpd < 1.8) {
      // Gentle gravity pull at cup rim when rolling slowly
      const pull = 2.6 * PHYSICS_DT;
      ball.vel.x += ((hole.pin.x - ball.pos.x) / pinDist) * pull;
      ball.vel.z += ((hole.pin.z - ball.pos.z) / pinDist) * pull;
    }

    // Settle threshold
    const slopeMag = Math.hypot(nextSurf.nx, nextSurf.nz) * GRAVITY * slopeGain;
    if (curSpd < 0.09 && slopeMag < friction * 0.95) {
      ball.vel.x = ball.vel.y = ball.vel.z = 0;
      ball.rolling = false;
      ball.settled = true;
      if (nextSurf.ob) {
        ball.outOfBounds = true;
        events.push({ kind: 'ob', pos: { ...ball.pos }, intensity: 1.0 });
      }
    }
  }
}

/* ------------------------------------------------------------------ */
/* Live Aim Preview Arc & Landing Reticle (zero-lag preview!)         */
/* ------------------------------------------------------------------ */

export interface AimPreviewResult {
  points: Vec3[];
  landingPos: Vec3;
  landingLie: Lie;
  carryYards: number;
}

export function computeAimPreview(
  hole: HoleDef,
  startPos: Vec3,
  lie: Lie,
  clubIndex: number,
  aimYaw: number,
  targetPower: number,
  spinX: number,
  spinY: number,
  distanceMult = 1.0,
  spinMult = 1.0,
): AimPreviewResult {
  const club = CLUB_SPECS[clamp(clubIndex, 0, CLUB_SPECS.length - 1)];
  const power = clamp(targetPower, 0.12, 1.0);

  // Preview intentionally uses calm air (0 mph) so players still read & compensate for wind themselves!
  const ball = createBallFromShot({
    playerId: 'preview',
    holeIndex: hole.index,
    shotNumber: 1,
    startPos,
    lie,
    clubIndex,
    aimYaw,
    power,
    accuracy: 0,
    spinX,
    spinY,
    windMph: 0,
    windWorldRad: 0,
    distanceMult,
    spinMult,
    forgivenessMult: 1.0,
  });

  const pts: Vec3[] = [{ ...ball.pos }];
  const dummyEvents: BallSimEvent[] = [];

  if (club.kind === 'putter') {
    // Putting preview: show straight aim line (player reads the green contour grid for break!)
    const maxLen = clamp(club.maxYards * power, 1.5, 22);
    const dx = Math.sin(aimYaw);
    const dz = -Math.cos(aimYaw);
    const steps = 22;
    for (let i = 1; i <= steps; i++) {
      const f = (i / steps) * maxLen;
      const x = startPos.x + dx * f;
      const z = startPos.z + dz * f;
      const s = sampleCourse(hole, x, z);
      pts.push({ x, y: s.height + 0.08, z });
    }
    const end = pts[pts.length - 1];
    return {
      points: pts,
      landingPos: end,
      landingLie: sampleCourse(hole, end.x, end.z).lie,
      carryYards: maxLen,
    };
  }

  // Simulate flight in coarse steps until first bounce
  const maxSteps = 1000;
  let sampleCounter = 0;
  for (let i = 0; i < maxSteps; i++) {
    stepBallPhysics(ball, hole, 0, 0, dummyEvents);
    sampleCounter++;
    if (sampleCounter >= 12) {
      sampleCounter = 0;
      pts.push({ x: ball.pos.x, y: ball.pos.y + 0.06, z: ball.pos.z });
    }
    if (ball.firstBounceDone || ball.waterHazard || ball.settled) {
      pts.push({ x: ball.pos.x, y: ball.pos.y + 0.08, z: ball.pos.z });
      break;
    }
  }

  const end = pts[pts.length - 1];
  return {
    points: pts,
    landingPos: end,
    landingLie: ball.lie,
    carryYards: dist2D(startPos.x, startPos.z, end.x, end.z),
  };
}
