import type { HoleCount } from '../ui/golfUI';
import { getCourseMeta } from './courses';
import { clamp, createRng } from './types';

/* ------------------------------------------------------------------ */
/* Character Creator & Attributes Types                               */
/* ------------------------------------------------------------------ */

export type CountryCode = 'USA' | 'SCO' | 'CAN' | 'AUS' | 'ENG' | 'IRL' | 'JPN' | 'SWE' | 'ESP' | 'RSA';
export type Handedness = 'right' | 'left';
export type HairStyle = 'curls' | 'classic' | 'buzz' | 'flow' | 'spiky' | 'bald';
export type FacialHair = 'none' | 'stubble' | 'goatee' | 'beard';
export type BodyBuild = 'slim' | 'athletic' | 'power';
export type GolferHeight = 'short' | 'average' | 'tall';
export type GolferArchetype = 'balanced' | 'bomber' | 'precision' | 'shortgame';

export interface CharacterProfile {
  name: string;
  country: CountryCode;
  handedness: Handedness;
  skinTone: string;
  hairStyle: HairStyle;
  hairColor: string;
  facialHair: FacialHair;
  build: BodyBuild;
  height: GolferHeight;
  archetype: GolferArchetype;
  created: boolean;
}

export interface PlayerAttributes {
  power: number;     // 40..99 — carry distance
  accuracy: number;  // 40..99 — hook/slice forgiveness
  control: number;   // 40..99 — swing meter composure
  spin: number;      // 40..99 — backspin bite & shot shaping
  putting: number;   // 40..99 — putt aim precision & lip forgiveness
}

export type AttributeKey = keyof PlayerAttributes;

export interface AttributeBonuses {
  distanceMult: number;
  forgivenessMult: number;
  meterSpeedMult: number;
  spinMult: number;
  puttingBonus: number;
}

export const SKIN_TONES: Array<{ label: string; hex: string }> = [
  { label: 'Fair', hex: '#f2ccb0' },
  { label: 'Light', hex: '#e6bc9c' },
  { label: 'Warm Tan', hex: '#d49d73' },
  { label: 'Olive', hex: '#b98258' },
  { label: 'Chestnut', hex: '#8d5938' },
  { label: 'Deep', hex: '#5b3722' },
];

export const HAIR_COLORS: Array<{ label: string; hex: string }> = [
  { label: 'Golden', hex: '#f1c96e' },
  { label: 'Dirty Blonde', hex: '#c8a15a' },
  { label: 'Chestnut', hex: '#6c4529' },
  { label: 'Jet Black', hex: '#1c1d22' },
  { label: 'Auburn', hex: '#9e3b24' },
  { label: 'Silver', hex: '#aeb6bf' },
  { label: 'Platinum', hex: '#edece4' },
];

export const COUNTRIES: Array<{ code: CountryCode; label: string; flag: string }> = [
  { code: 'USA', label: 'United States', flag: '🇺🇸' },
  { code: 'SCO', label: 'Scotland', flag: '🏴󠁧󠁢󠁳󠁣󠁴󠁿' },
  { code: 'CAN', label: 'Canada', flag: '🇨🇦' },
  { code: 'AUS', label: 'Australia', flag: '🇦🇺' },
  { code: 'ENG', label: 'England', flag: '🏴󠁧󠁢󠁥󠁮󠁧󠁿' },
  { code: 'IRL', label: 'Ireland', flag: '🇮🇪' },
  { code: 'JPN', label: 'Japan', flag: '🇯🇵' },
  { code: 'SWE', label: 'Sweden', flag: '🇸🇪' },
  { code: 'ESP', label: 'Spain', flag: '🇪🇸' },
  { code: 'RSA', label: 'South Africa', flag: '🇿🇦' },
];

export const ARCHETYPES: Record<
  GolferArchetype,
  { label: string; tagline: string; baseAttrs: PlayerAttributes }
> = {
  balanced: {
    label: 'All-Around Rookie',
    tagline: 'Solid fundamentals across every club in the bag.',
    baseAttrs: { power: 60, accuracy: 60, control: 60, spin: 59, putting: 60 },
  },
  bomber: {
    label: 'Long Bomber',
    tagline: 'Crushes drives past the field; wilder off-center strikes.',
    baseAttrs: { power: 69, accuracy: 54, control: 55, spin: 58, putting: 58 },
  },
  precision: {
    label: 'Fairway Finder',
    tagline: 'Laser straight irons and calm meter tempo under pressure.',
    baseAttrs: { power: 55, accuracy: 67, control: 66, spin: 58, putting: 57 },
  },
  shortgame: {
    label: 'Short Game Wizard',
    tagline: 'Deadly wedge spin and icy-cool touch on fast greens.',
    baseAttrs: { power: 54, accuracy: 58, control: 59, spin: 68, putting: 68 },
  },
};

export function computeOverall(a: PlayerAttributes): number {
  const weighted =
    a.power * 0.24 +
    a.accuracy * 0.24 +
    a.control * 0.20 +
    a.spin * 0.16 +
    a.putting * 0.16;
  return Math.round(clamp(weighted, 40, 99));
}

export function getAttributeBonuses(a: PlayerAttributes): AttributeBonuses {
  // 60..65 = ~1.00 baseline; 99 OVR gives noticeable tour-pro edge!
  const pNorm = (clamp(a.power, 40, 99) - 60) / 39;     // -0.51 .. +1.0
  const accNorm = (clamp(a.accuracy, 40, 99) - 60) / 39;
  const ctrlNorm = (clamp(a.control, 40, 99) - 60) / 39;
  const spinNorm = (clamp(a.spin, 40, 99) - 60) / 39;
  const puttNorm = clamp((a.putting - 45) / 54, 0, 1);

  return {
    distanceMult: clamp(1 + pNorm * 0.14, 0.91, 1.15),
    forgivenessMult: clamp(1 - accNorm * 0.34, 0.60, 1.22),
    meterSpeedMult: clamp(1 - ctrlNorm * 0.22, 0.74, 1.14),
    spinMult: clamp(1 + spinNorm * 0.32, 0.84, 1.35),
    puttingBonus: puttNorm,
  };
}

export function getAttributeCoinCost(currentValue: number): number {
  const over = Math.max(0, currentValue - 50);
  return Math.round(65 + over * 9 + over * over * 0.22);
}

/* ------------------------------------------------------------------ */
/* Career Tour, Seasons, Tournaments & AI Field                       */
/* ------------------------------------------------------------------ */

export type TourTier = 'qschool' | 'tour';

export interface AiGolfer {
  id: string;
  name: string;
  country: CountryCode;
  ovr: number;
}

export interface CareerEventDef {
  id: string;
  name: string;
  courseId: string;
  tier: TourTier;
  isMajor: boolean;
  purseCoins: number;
  pointsMult: number;
  fieldLabel: string;
  tagline: string;
}

export interface EventLeaderboardRow {
  id: string;
  name: string;
  country: CountryCode;
  ovr: number;
  strokes: number;
  toPar: number;
  points: number;
  isUser: boolean;
}

export interface EventResult {
  eventId: string;
  eventName: string;
  courseId: string;
  year: number;
  tier: TourTier;
  isMajor: boolean;
  holeCount: HoleCount;
  par: number;
  userStrokes: number;
  userToPar: number;
  position: number;       // 1-based rank
  tied: boolean;
  fieldSize: number;
  pointsEarned: number;
  coinsEarned: number;
  spEarned: number;
  rows: EventLeaderboardRow[];
}

export interface TrophyEntry {
  id: string;
  eventName: string;
  courseName: string;
  year: number;
  isMajor: boolean;
  scoreStr: string;
}

export interface SeasonStandingRow {
  id: string;
  name: string;
  country: CountryCode;
  ovr: number;
  points: number;
  wins: number;
  eventsPlayed: number;
  isUser: boolean;
}

export interface CareerState {
  profile: CharacterProfile;
  attributes: PlayerAttributes;
  skillPoints: number;
  roundLength: HoleCount;
  year: number;
  tier: TourTier;
  hasTourCard: boolean;
  tourCardYear: number | null;
  mastersQualifiedThisYear: boolean;
  mastersWins: number;
  tourWins: number;
  qSchoolWins: number;
  seasonCompletedIds: string[];
  seasonResults: EventResult[];
  seasonStandings: SeasonStandingRow[];
  trophies: TrophyEntry[];
  careerEarnings: number;
  history: Array<{
    year: number;
    tier: TourTier;
    finalRank: number;
    points: number;
    wins: number;
    note: string;
  }>;
}

export interface CareerFinishOutcome {
  result: EventResult;
  earnedTourCardNow: boolean;
  earnedMastersInviteNow: boolean;
  wonMastersNow: boolean;
  seasonComplete: boolean;
  rankInStandings: number;
}

/* ------------------------------------------------------------------ */
/* Season Schedules (Q-School = 3 events/yr, Pro Tour = 5 events/yr)  */
/* ------------------------------------------------------------------ */

export const QSCHOOL_EVENTS: CareerEventDef[] = [
  {
    id: 'qs_regional',
    name: 'Q-School Regional Qualifier',
    courseId: 'qschool_muni',
    tier: 'qschool',
    isMajor: false,
    purseCoins: 320,
    pointsMult: 1.0,
    fieldLabel: 'Q-SCHOOL HOPEFULS (56–68 OVR)',
    tagline: 'First stage of Q-School. Post red numbers on wide parkland fairways.',
  },
  {
    id: 'qs_mesa',
    name: 'Desert Mesa Qualifier',
    courseId: 'qschool_mesa',
    tier: 'qschool',
    isMajor: false,
    purseCoins: 440,
    pointsMult: 1.15,
    fieldLabel: 'Q-SCHOOL STAGE II (59–70 OVR)',
    tagline: 'Firm canyon bounces and deep desert bunkers separate contenders.',
  },
  {
    id: 'qs_finals',
    name: 'Q-School Finals Championship',
    courseId: 'links_classic',
    tier: 'qschool',
    isMajor: false,
    purseCoins: 680,
    pointsMult: 1.5,
    fieldLabel: 'Q-SCHOOL FINALS (62–73 OVR)',
    tagline: 'Finish Top 5 in Q-School Standings — or win an event — to earn your Tour Card!',
  },
];

export const PRO_TOUR_EVENTS: CareerEventDef[] = [
  {
    id: 'tour_pebble',
    name: 'Pebble Cliff Invitational',
    courseId: 'pebble_cliff',
    tier: 'tour',
    isMajor: false,
    purseCoins: 1100,
    pointsMult: 1.0,
    fieldLabel: 'PRO TOUR FIELD (74–92 OVR)',
    tagline: 'Oceanfront tour opener with howling Pacific crosswinds.',
  },
  {
    id: 'tour_alpine',
    name: 'Alpine Ridge Classic',
    courseId: 'alpine_ridge',
    tier: 'tour',
    isMajor: false,
    purseCoins: 1250,
    pointsMult: 1.05,
    fieldLabel: 'PRO TOUR FIELD (76–93 OVR)',
    tagline: 'High-altitude bombs and pine-lined mountain drops.',
  },
  {
    id: 'tour_sawgrass',
    name: 'Sawgrass Lagoon Championship',
    courseId: 'sawgrass_lagoon',
    tier: 'tour',
    isMajor: false,
    purseCoins: 1600,
    pointsMult: 1.25,
    fieldLabel: 'SIGNATURE TOUR EVENT (78–96 OVR)',
    tagline: 'Water guards every turn culminating in the iconic Island 17th.',
  },
  {
    id: 'tour_highlands',
    name: 'Royal Highlands Open',
    courseId: 'royal_highlands',
    tier: 'tour',
    isMajor: false,
    purseCoins: 1850,
    pointsMult: 1.35,
    fieldLabel: 'INTERNATIONAL TOUR FIELD (80–97 OVR)',
    tagline: 'Punishing links winds and pot bunkers — final chance to punch your Masters ticket!',
  },
  {
    id: 'major_masters',
    name: 'The Masters',
    courseId: 'magnolia_national',
    tier: 'tour',
    isMajor: true,
    purseCoins: 3500,
    pointsMult: 2.25,
    fieldLabel: 'INVITATION ONLY · LEGENDS (85–99 OVR)',
    tagline: 'A tradition unlike any other. Win at Magnolia National to claim the Green Jacket!',
  },
];

export function getEventsForTier(tier: TourTier): CareerEventDef[] {
  return tier === 'qschool' ? QSCHOOL_EVENTS : PRO_TOUR_EVENTS;
}

/* ------------------------------------------------------------------ */
/* AI Field Rosters (Q-School Rookies + 2001 Pro Tour Stars)          */
/* ------------------------------------------------------------------ */

const QSCHOOL_ROSTER: AiGolfer[] = [
  { id: 'qs_1', name: 'B. Callahan', country: 'USA', ovr: 71 },
  { id: 'qs_2', name: 'T. MacLeod', country: 'SCO', ovr: 69 },
  { id: 'qs_3', name: 'R. Alvarez', country: 'ESP', ovr: 68 },
  { id: 'qs_4', name: 'K. Takahashi', country: 'JPN', ovr: 67 },
  { id: 'qs_5', name: 'D. Mercer', country: 'USA', ovr: 67 },
  { id: 'qs_6', name: 'M. O\'Connor', country: 'IRL', ovr: 66 },
  { id: 'qs_7', name: 'L. Lindqvist', country: 'SWE', ovr: 65 },
  { id: 'qs_8', name: 'C. Whitmore', country: 'CAN', ovr: 65 },
  { id: 'qs_9', name: 'S. Pritchard', country: 'AUS', ovr: 64 },
  { id: 'qs_10', name: 'H. Vance', country: 'USA', ovr: 64 },
  { id: 'qs_11', name: 'J. Beaumont', country: 'ENG', ovr: 63 },
  { id: 'qs_12', name: 'P. Van Der Berg', country: 'RSA', ovr: 63 },
  { id: 'qs_13', name: 'A. Kowalski', country: 'USA', ovr: 62 },
  { id: 'qs_14', name: 'N. Holloway', country: 'ENG', ovr: 61 },
  { id: 'qs_15', name: 'G. Thornton', country: 'CAN', ovr: 60 },
  { id: 'qs_16', name: 'E. Delgado', country: 'ESP', ovr: 59 },
  { id: 'qs_17', name: 'W. Gallagher', country: 'IRL', ovr: 58 },
  { id: 'qs_18', name: 'C. Sato', country: 'JPN', ovr: 57 },
  { id: 'qs_19', name: 'R. Jenkins', country: 'USA', ovr: 56 },
];

const TOUR_ROSTER: AiGolfer[] = [
  { id: 'tp_1', name: 'T. Woods \'01', country: 'USA', ovr: 99 },
  { id: 'tp_2', name: 'P. Mickelson', country: 'USA', ovr: 94 },
  { id: 'tp_3', name: 'V. Singh', country: 'AUS', ovr: 92 },
  { id: 'tp_4', name: 'E. Els', country: 'RSA', ovr: 92 },
  { id: 'tp_5', name: 'D. Duval', country: 'USA', ovr: 91 },
  { id: 'tp_6', name: 'S. Garcia', country: 'ESP', ovr: 89 },
  { id: 'tp_7', name: 'D. Love III', country: 'USA', ovr: 88 },
  { id: 'tp_8', name: 'R. Goosen', country: 'RSA', ovr: 88 },
  { id: 'tp_9', name: 'C. Montgomerie', country: 'SCO', ovr: 87 },
  { id: 'tp_10', name: 'D. Toms', country: 'USA', ovr: 86 },
  { id: 'tp_11', name: 'M. Weir', country: 'CAN', ovr: 85 },
  { id: 'tp_12', name: 'S. Maruyama', country: 'JPN', ovr: 84 },
  { id: 'tp_13', name: 'P. Harrington', country: 'IRL', ovr: 84 },
  { id: 'tp_14', name: 'J. Parnevik', country: 'SWE', ovr: 83 },
  { id: 'tp_15', name: 'J. Furyk', country: 'USA', ovr: 83 },
  { id: 'tp_16', name: 'L. Westwood', country: 'ENG', ovr: 82 },
  { id: 'tp_17', name: 'S. Appleby', country: 'AUS', ovr: 80 },
  { id: 'tp_18', name: 'N. Price', country: 'RSA', ovr: 79 },
  { id: 'tp_19', name: 'B. Callahan', country: 'USA', ovr: 76 },
];

const PLACE_POINTS = [500, 300, 190, 135, 110, 100, 90, 82, 75, 68, 60, 54, 48, 42, 36, 30, 25, 20, 15, 10];
const PLACE_PURSE_SHARE = [1.0, 0.62, 0.44, 0.34, 0.28, 0.24, 0.20, 0.17, 0.15, 0.13, 0.11, 0.095, 0.08, 0.07, 0.06, 0.05, 0.045, 0.04, 0.035, 0.03];

function createInitialStandings(tier: TourTier, profile: CharacterProfile, ovr: number): SeasonStandingRow[] {
  const roster = tier === 'qschool' ? QSCHOOL_ROSTER : TOUR_ROSTER;
  const rows: SeasonStandingRow[] = [
    {
      id: 'user',
      name: profile.name || 'Rookie',
      country: profile.country,
      ovr,
      points: 0,
      wins: 0,
      eventsPlayed: 0,
      isUser: true,
    },
    ...roster.map((g) => ({
      id: g.id,
      name: g.name,
      country: g.country,
      ovr: g.ovr,
      points: 0,
      wins: 0,
      eventsPlayed: 0,
      isUser: false,
    })),
  ];
  return rows;
}

function simulateAiScore(
  ovr: number,
  difficulty: number,
  holeCount: HoleCount,
  isMajor: boolean,
  rng: () => number,
): number {
  // Expected score to par over 18 holes based on OVR & course difficulty:
  // 60 OVR on diff 1 ≈ +1.5 over 18; 70 OVR ≈ -1.5; 90 OVR on diff 4 ≈ -4.0; 99 OVR at Masters ≈ -8.5
  const skillEdge = (ovr - 62) * 0.26;
  const diffPenalty = (difficulty - 1) * 1.15 + (isMajor ? 0.9 : 0);
  const mean18 = 1.6 + diffPenalty - skillEdge;
  // Bell-curve variance using Box-Muller-like sum of 3 uniforms
  const noise = (rng() + rng() + rng() - 1.5) * 4.8;
  const raw18 = mean18 + noise;
  const scaled = raw18 * (holeCount / 18);
  const minBound = holeCount === 3 ? -3 : holeCount === 9 ? -7 : -13;
  const maxBound = holeCount === 3 ? 6 : holeCount === 9 ? 11 : 18;
  return clamp(Math.round(scaled), minBound, maxBound);
}

/* ------------------------------------------------------------------ */
/* Defaults & Persistent CareerStore                                  */
/* ------------------------------------------------------------------ */

const CAREER_STORAGE_KEY = 'links_tour_2001_career_v1';

export function createDefaultProfile(): CharacterProfile {
  return {
    name: 'Rookie Pro',
    country: 'USA',
    handedness: 'right',
    skinTone: '#e6bc9c',
    hairStyle: 'curls',
    hairColor: '#f1c96e',
    facialHair: 'none',
    build: 'athletic',
    height: 'average',
    archetype: 'balanced',
    created: false,
  };
}

export function createDefaultCareerState(): CareerState {
  const profile = createDefaultProfile();
  const attrs = { ...ARCHETYPES[profile.archetype].baseAttrs };
  const ovr = computeOverall(attrs);
  return {
    profile,
    attributes: attrs,
    skillPoints: 3, // Friendly starter skill points so new players can customize immediately!
    roundLength: 9,
    year: 1,
    tier: 'qschool',
    hasTourCard: false,
    tourCardYear: null,
    mastersQualifiedThisYear: false,
    mastersWins: 0,
    tourWins: 0,
    qSchoolWins: 0,
    seasonCompletedIds: [],
    seasonResults: [],
    seasonStandings: createInitialStandings('qschool', profile, ovr),
    trophies: [],
    careerEarnings: 0,
    history: [],
  };
}

export class CareerStore {
  private data: CareerState;
  private listeners = new Set<() => void>();

  constructor() {
    this.data = this.load();
  }

  private load(): CareerState {
    const def = createDefaultCareerState();
    try {
      const raw = localStorage.getItem(CAREER_STORAGE_KEY);
      if (!raw) return def;
      const parsed = JSON.parse(raw) as Partial<CareerState>;
      const profile = { ...def.profile, ...(parsed.profile ?? {}) };
      const attributes = { ...def.attributes, ...(parsed.attributes ?? {}) };
      const tier: TourTier = parsed.tier === 'tour' ? 'tour' : 'qschool';
      const standings =
        Array.isArray(parsed.seasonStandings) && parsed.seasonStandings.length > 0
          ? parsed.seasonStandings
          : createInitialStandings(tier, profile, computeOverall(attributes));
      return {
        ...def,
        ...parsed,
        profile,
        attributes,
        tier,
        seasonCompletedIds: Array.isArray(parsed.seasonCompletedIds) ? parsed.seasonCompletedIds : [],
        seasonResults: Array.isArray(parsed.seasonResults) ? parsed.seasonResults : [],
        seasonStandings: standings,
        trophies: Array.isArray(parsed.trophies) ? parsed.trophies : [],
        history: Array.isArray(parsed.history) ? parsed.history : [],
      };
    } catch {
      return def;
    }
  }

  private save(): void {
    try {
      localStorage.setItem(CAREER_STORAGE_KEY, JSON.stringify(this.data));
    } catch {
      // ignore storage quota
    }
    this.listeners.forEach((fn) => fn());
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  getState(): CareerState {
    return this.data;
  }

  getOverall(): number {
    return computeOverall(this.data.attributes);
  }

  getAttributeBonuses(): AttributeBonuses {
    return getAttributeBonuses(this.data.attributes);
  }

  getSchedule(): CareerEventDef[] {
    return getEventsForTier(this.data.tier);
  }

  getUserRank(): number {
    const sorted = this.getSortedStandings();
    const idx = sorted.findIndex((r) => r.isUser);
    return idx >= 0 ? idx + 1 : sorted.length;
  }

  getSortedStandings(): SeasonStandingRow[] {
    const ovr = this.getOverall();
    const name = this.data.profile.name || 'Rookie';
    const country = this.data.profile.country;
    return this.data.seasonStandings
      .map((r) => (r.isUser ? { ...r, name, country, ovr } : r))
      .sort((a, b) => b.points - a.points || b.wins - a.wins || b.ovr - a.ovr);
  }

  /** Whether a specific event in the current season can be played right now. */
  getEventStatus(event: CareerEventDef): 'completed' | 'available' | 'locked_masters' | 'locked_order' {
    if (this.data.seasonCompletedIds.includes(event.id)) return 'completed';
    if (event.isMajor) {
      const regularEvents = PRO_TOUR_EVENTS.filter((e) => !e.isMajor);
      const regularDone = regularEvents.every((e) => this.data.seasonCompletedIds.includes(e.id));
      if (this.data.mastersQualifiedThisYear || this.data.mastersWins > 0) {
        return regularDone ? 'available' : 'locked_order';
      }
      return 'locked_masters';
    }
    return 'available';
  }

  /** True when all playable events for the current season are done. */
  isSeasonReadyToAdvance(): boolean {
    const sched = this.getSchedule();
    return sched.every((ev) => {
      const st = this.getEventStatus(ev);
      return st === 'completed' || st === 'locked_masters';
    });
  }

  /** Live Masters qualification explanation for UI display. */
  getMastersStatusLabel(): string {
    if (this.data.tier === 'qschool') return 'EARN YOUR PRO TOUR CARD FIRST';
    if (this.data.mastersWins > 0) return 'DEFENDING / PAST CHAMPION — EXEMPT!';
    if (this.data.mastersQualifiedThisYear) return 'QUALIFIED! GOLDEN INVITATION EARNED';
    const regularEvents = PRO_TOUR_EVENTS.filter((e) => !e.isMajor);
    const done = regularEvents.filter((e) => this.data.seasonCompletedIds.includes(e.id)).length;
    const rank = this.getUserRank();
    if (done >= regularEvents.length) return `MISSED INVITE (FINISHED #${rank} · NEED TOP 8 OR A WIN)`;
    if (done === 0) return 'FINISH TOP 8 IN TOUR STANDINGS OR WIN AN EVENT';
    return rank <= 8
      ? `CURRENTLY #${rank} — ON PACE FOR MASTERS INVITE!`
      : `CURRENTLY #${rank} — CLIMB TO TOP 8 OR WIN TO QUALIFY`;
  }

  updateProfile(patch: Partial<CharacterProfile>): void {
    const prevArch = this.data.profile.archetype;
    const wasCreated = this.data.profile.created;
    this.data.profile = { ...this.data.profile, ...patch };

    // If changing archetype before career rounds are played, apply archetype starter ratings!
    if (
      patch.archetype &&
      patch.archetype !== prevArch &&
      !wasCreated &&
      this.data.seasonCompletedIds.length === 0 &&
      this.data.year === 1
    ) {
      this.data.attributes = { ...ARCHETYPES[patch.archetype].baseAttrs };
    }

    // Keep user standing row synced
    const ovr = this.getOverall();
    this.data.seasonStandings = this.data.seasonStandings.map((r) =>
      r.isUser ? { ...r, name: this.data.profile.name || 'Rookie', country: this.data.profile.country, ovr } : r,
    );
    this.save();
  }

  confirmCharacterCreated(): void {
    this.data.profile.created = true;
    this.save();
  }

  setRoundLength(holes: HoleCount): void {
    this.data.roundLength = holes;
    this.save();
  }

  upgradeAttributeWithSP(key: AttributeKey): { ok: boolean; message: string } {
    if (this.data.skillPoints < 1) return { ok: false, message: 'NO SKILL POINTS AVAILABLE' };
    if (this.data.attributes[key] >= 99) return { ok: false, message: `${key.toUpperCase()} IS MAXED (99)` };
    this.data.skillPoints -= 1;
    this.data.attributes[key] = Math.min(99, this.data.attributes[key] + 2);
    this.syncUserOvrInStandings();
    this.save();
    return { ok: true, message: `${key.toUpperCase()} +2 → ${this.data.attributes[key]} (OVR ${this.getOverall()})` };
  }

  upgradeAttributeWithCoins(
    key: AttributeKey,
    spendCoins: (cost: number) => boolean,
  ): { ok: boolean; message: string } {
    const cur = this.data.attributes[key];
    if (cur >= 99) return { ok: false, message: `${key.toUpperCase()} IS MAXED (99)` };
    const cost = getAttributeCoinCost(cur);
    if (!spendCoins(cost)) return { ok: false, message: `NEED ${cost} COINS TO TRAIN` };
    this.data.attributes[key] = Math.min(99, cur + 1);
    this.syncUserOvrInStandings();
    this.save();
    return { ok: true, message: `TRAINED ${key.toUpperCase()} → ${this.data.attributes[key]} (OVR ${this.getOverall()})` };
  }

  private syncUserOvrInStandings(): void {
    const ovr = this.getOverall();
    this.data.seasonStandings = this.data.seasonStandings.map((r) => (r.isUser ? { ...r, ovr } : r));
  }

  /**
   * Simulates the full 20-player tournament field around the user's actual played score,
   * awards Tour Points, Purse Coins & Skill Points, and evaluates Tour Card / Masters unlocks!
   */
  recordTournamentFinish(
    event: CareerEventDef,
    holeCount: HoleCount,
    userStrokes: number,
    totalPar: number,
  ): CareerFinishOutcome {
    const course = getCourseMeta(event.courseId);
    const userToPar = userStrokes - totalPar;
    const userOvr = this.getOverall();
    const roster = event.tier === 'qschool' ? QSCHOOL_ROSTER : TOUR_ROSTER;
    const rng = createRng(this.data.year * 5153 + event.id.length * 733 + userStrokes * 97 + Date.now() % 10000);

    const rawEntries: Array<{
      id: string;
      name: string;
      country: CountryCode;
      ovr: number;
      toPar: number;
      strokes: number;
      isUser: boolean;
    }> = [
      {
        id: 'user',
        name: this.data.profile.name || 'Rookie',
        country: this.data.profile.country,
        ovr: userOvr,
        toPar: userToPar,
        strokes: userStrokes,
        isUser: true,
      },
      ...roster.map((ai) => {
        const aiToPar = simulateAiScore(ai.ovr, course.difficulty, holeCount, event.isMajor, rng);
        return {
          id: ai.id,
          name: ai.name,
          country: ai.country,
          ovr: ai.ovr,
          toPar: aiToPar,
          strokes: totalPar + aiToPar,
          isUser: false,
        };
      }),
    ];

    rawEntries.sort((a, b) => a.toPar - b.toPar || (a.isUser ? -1 : b.isUser ? 1 : b.ovr - a.ovr));

    const rows: EventLeaderboardRow[] = rawEntries.map((entry) => {
      const rankIdx = rawEntries.findIndex((x) => x.toPar === entry.toPar);
      const pts = Math.round((PLACE_POINTS[rankIdx] ?? 10) * event.pointsMult);
      return {
        ...entry,
        points: pts,
      };
    });

    const userRowIdx = rows.findIndex((r) => r.isUser);
    const userPos = rows.findIndex((r) => r.toPar === userToPar) + 1;
    const tied = rows.filter((r) => r.toPar === userToPar).length > 1;
    const userPoints = rows[userRowIdx]?.points ?? 10;

    // Purse coins & Skill Points scale meaningfully with placement + event prestige!
    const share = PLACE_PURSE_SHARE[Math.min(PLACE_PURSE_SHARE.length - 1, userPos - 1)] ?? 0.03;
    const holeScale = holeCount === 18 ? 1.35 : holeCount === 9 ? 1.0 : 0.72;
    const coinsEarned = Math.max(25, Math.round(event.purseCoins * share * holeScale));

    let spEarned = userPos === 1 ? 5 : userPos <= 3 ? 3 : userPos <= 6 ? 2 : userPos <= 12 ? 1 : 1;
    if (event.isMajor && userPos <= 5) spEarned += 2;
    if (userToPar < 0) spEarned += 1;

    const result: EventResult = {
      eventId: event.id,
      eventName: event.name,
      courseId: event.courseId,
      year: this.data.year,
      tier: event.tier,
      isMajor: event.isMajor,
      holeCount,
      par: totalPar,
      userStrokes,
      userToPar,
      position: userPos,
      tied,
      fieldSize: rows.length,
      pointsEarned: userPoints,
      coinsEarned,
      spEarned,
      rows,
    };

    // Update season standings for all 20 golfers
    const pointsMap = new Map(rows.map((r) => [r.id, r]));
    this.data.seasonStandings = this.data.seasonStandings.map((st) => {
      const r = pointsMap.get(st.id);
      if (!r) return st;
      const isWinner = r.toPar === rows[0].toPar && rows.findIndex((x) => x.toPar === r.toPar) === 0;
      return {
        ...st,
        name: st.isUser ? this.data.profile.name || 'Rookie' : st.name,
        ovr: st.isUser ? userOvr : st.ovr,
        points: st.points + r.points,
        wins: st.wins + (isWinner && (st.isUser ? userPos === 1 : r.id === rows[0].id) ? 1 : 0),
        eventsPlayed: st.eventsPlayed + 1,
      };
    });

    if (!this.data.seasonCompletedIds.includes(event.id)) {
      this.data.seasonCompletedIds.push(event.id);
    }
    this.data.seasonResults.unshift(result);
    this.data.skillPoints += spEarned;
    this.data.careerEarnings += coinsEarned;

    // Trophy & Win counts
    let wonMastersNow = false;
    if (userPos === 1) {
      const scoreStr = userToPar === 0 ? 'E' : userToPar > 0 ? `+${userToPar}` : `${userToPar}`;
      this.data.trophies.unshift({
        id: `tr_${Date.now()}`,
        eventName: event.name,
        courseName: course.name,
        year: this.data.year,
        isMajor: event.isMajor,
        scoreStr,
      });
      if (event.isMajor) {
        this.data.mastersWins += 1;
        this.data.tourWins += 1;
        wonMastersNow = true;
      } else if (event.tier === 'tour') {
        this.data.tourWins += 1;
      } else {
        this.data.qSchoolWins += 1;
      }
    }

    const rankInStandings = this.getUserRank();
    let earnedTourCardNow = false;
    let earnedMastersInviteNow = false;

    // Check Q-School -> Pro Tour Card Promotion!
    if (this.data.tier === 'qschool' && !this.data.hasTourCard) {
      const allQsDone = QSCHOOL_EVENTS.every((e) => this.data.seasonCompletedIds.includes(e.id));
      if (userPos === 1 || (allQsDone && rankInStandings <= 5)) {
        this.data.hasTourCard = true;
        this.data.tourCardYear = this.data.year;
        this.data.skillPoints += 4; // Bonus SP for earning your Tour Card!
        earnedTourCardNow = true;
      }
    }

    // Check Pro Tour -> The Masters Qualification!
    if (this.data.tier === 'tour' && !event.isMajor && !this.data.mastersQualifiedThisYear) {
      const regularEvents = PRO_TOUR_EVENTS.filter((e) => !e.isMajor);
      const allRegularDone = regularEvents.every((e) => this.data.seasonCompletedIds.includes(e.id));
      if (userPos === 1 || this.data.mastersWins > 0 || (allRegularDone && rankInStandings <= 8)) {
        this.data.mastersQualifiedThisYear = true;
        earnedMastersInviteNow = true;
      }
    }

    const seasonComplete = this.isSeasonReadyToAdvance();
    this.save();

    return {
      result,
      earnedTourCardNow,
      earnedMastersInviteNow,
      wonMastersNow,
      seasonComplete,
      rankInStandings,
    };
  }

  /** Starts the next career year (promoting Q-School graduates directly onto the Pro Tour!). */
  advanceToNextSeason(): { promotedToTour: boolean; newYear: number; bonusSp: number } {
    const rank = this.getUserRank();
    const userRow = this.getSortedStandings().find((r) => r.isUser);
    const prevTier = this.data.tier;
    const promotedToTour = prevTier === 'qschool' && this.data.hasTourCard;

    let note = '';
    if (promotedToTour) note = 'Earned Official Pro Tour Card!';
    else if (prevTier === 'qschool') note = `Finished #${rank} in Q-School`;
    else if (this.data.seasonCompletedIds.includes('major_masters')) note = `Played The Masters · #${rank} Tour`;
    else note = `Finished #${rank} on Pro Tour`;

    this.data.history.unshift({
      year: this.data.year,
      tier: prevTier,
      finalRank: rank,
      points: userRow?.points ?? 0,
      wins: userRow?.wins ?? 0,
      note,
    });

    const bonusSp = rank <= 3 ? 3 : rank <= 8 ? 2 : 1;
    this.data.skillPoints += bonusSp;
    this.data.year += 1;
    if (this.data.hasTourCard) {
      this.data.tier = 'tour';
    }
    this.data.seasonCompletedIds = [];
    this.data.seasonResults = [];
    this.data.mastersQualifiedThisYear = this.data.mastersWins > 0;
    this.data.seasonStandings = createInitialStandings(this.data.tier, this.data.profile, this.getOverall());
    this.save();

    return { promotedToTour, newYear: this.data.year, bonusSp };
  }

  resetCareer(): void {
    this.data = createDefaultCareerState();
    this.save();
  }
}
