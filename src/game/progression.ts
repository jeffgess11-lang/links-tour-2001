import type { HoleCount } from '../ui/golfUI';

export type ClubTier = 'STARTER' | 'AMATEUR' | 'CLUB' | 'TOUR' | 'PRO' | 'MASTER' | 'LEGEND' | 'MYTHIC' | 'ADMIN';

export interface ClubSetDef {
  id: string;
  name: string;
  brand: string;
  tier: ClubTier;
  price: number;
  tagline: string;
  secret?: boolean;
  /** 1..10 metrics displayed in the Pro Shop and driving real gameplay physics! */
  stats: {
    distance: number;
    spin: number;
    forgiveness: number;
    control: number;
  };
  /** Visual finish on the 3D clubs */
  finish: {
    headColor: string;
    faceColor: string;
    shaftColor: string;
  };
}

export type ApparelCategory = 'shirt' | 'pants' | 'shoes' | 'headwear' | 'ball';

export interface ApparelItemDef {
  id: string;
  category: ApparelCategory;
  brand: string;
  name: string;
  price: number;
  color: string;
  accentColor?: string;
  soleColor?: string;
  style?: 'none' | 'cap' | 'visor' | 'bucket' | 'crest' | 'whale' | 'crown' | 'surfer' | 'stripe';
  tagline: string;
}

export interface LeaderboardEntry {
  id: string;
  playerName: string;
  holeCount: HoleCount;
  strokes: number;
  par: number;
  toPar: number;
  date: string;
  isUser: boolean;
  clubSetName: string;
}

export interface CareerStats {
  roundsPlayed: number;
  holesPlayed: number;
  birdies: number;
  eagles: number;
  holesInOne: number;
  longestDrive: number;
  totalCoinsEarned: number;
}

export interface PlayerProgression {
  coins: number;
  ownedClubSets: string[];
  equippedClubSet: string;
  ownedApparel: string[];
  equippedApparel: {
    shirt: string;
    pants: string;
    shoes: string;
    headwear: string;
    ball: string;
  };
  stats: CareerStats;
  userRounds: LeaderboardEntry[];
}

export interface ClubSetBonuses {
  distanceMult: number;
  spinMult: number;
  forgivenessMult: number;
  meterSpeedMult: number;
}

/* ------------------------------------------------------------------ */
/* 12 Progressive Club Sets (1..10 Distance, Spin, Forgiveness, Ctrl) */
/* ------------------------------------------------------------------ */

export const CLUB_SETS: ClubSetDef[] = [
  {
    id: 'starter_garage',
    name: 'Garage Hand-Me-Downs',
    brand: 'BASE SET',
    tier: 'STARTER',
    price: 0,
    tagline: 'Scuffed steel shafts from the attic. Gets you on the first tee.',
    stats: { distance: 3, spin: 3, forgiveness: 3, control: 3 },
    finish: { headColor: '#484e57', faceColor: '#aeb6bf', shaftColor: '#b7c0c9' },
  },
  {
    id: 'muni_steel',
    name: 'Muni Starter Steel',
    brand: 'LINKS CO.',
    tier: 'AMATEUR',
    price: 120,
    tagline: 'Clean perimeter-weighted irons with a slightly wider sweet spot.',
    stats: { distance: 4, spin: 4, forgiveness: 5, control: 4 },
    finish: { headColor: '#374254', faceColor: '#c9d2dc', shaftColor: '#cfd8e0' },
  },
  {
    id: 'weekend_cavity',
    name: 'Weekend Cavity Backs',
    brand: 'FAIRWAY PRO',
    tier: 'AMATEUR',
    price: 260,
    tagline: 'Easy-launch cavity backs built to keep drives in the short grass.',
    stats: { distance: 5, spin: 4, forgiveness: 7, control: 5 },
    finish: { headColor: '#253957', faceColor: '#d7e0e8', shaftColor: '#d5dee6' },
  },
  {
    id: 'big_bertha_01',
    name: 'Big Bertha \'01 Titanium',
    brand: 'CALLAWAY',
    tier: 'CLUB',
    price: 450,
    tagline: 'Oversized titanium woods that add serious yards off the tee.',
    stats: { distance: 7, spin: 5, forgiveness: 6, control: 5 },
    finish: { headColor: '#1b2b4a', faceColor: '#e2e9f0', shaftColor: '#2f3d56' },
  },
  {
    id: 'vokey_spin',
    name: 'Vokey Spin Mill Set',
    brand: 'TITLEIST',
    tier: 'CLUB',
    price: 620,
    tagline: 'Razor-milled grooves that zip wedges backward on fast greens.',
    stats: { distance: 6, spin: 8, forgiveness: 6, control: 7 },
    finish: { headColor: '#2c3038', faceColor: '#e9eef2', shaftColor: '#dce3ea' },
  },
  {
    id: 'ping_eye_tour',
    name: 'Ping Eye Forgiving Set',
    brand: 'PING',
    tier: 'TOUR',
    price: 850,
    tagline: 'Legendary heel-toe weighting for effortless straight ball flight.',
    stats: { distance: 7, spin: 6, forgiveness: 9, control: 7 },
    finish: { headColor: '#3a3c3f', faceColor: '#d5d8dc', shaftColor: '#d0d5da' },
  },
  {
    id: 'mizuno_mp_blades',
    name: 'Mizuno MP Forged Blades',
    brand: 'MIZUNO',
    tier: 'TOUR',
    price: 1150,
    tagline: 'Butter-soft grain-flow forged blades for surgical shot shaping.',
    stats: { distance: 7, spin: 9, forgiveness: 6, control: 9 },
    finish: { headColor: '#1a2744', faceColor: '#f2f6fa', shaftColor: '#e6edf4' },
  },
  {
    id: 'titleist_975d',
    name: '975D Tour Issue',
    brand: 'TITLEIST',
    tier: 'PRO',
    price: 1500,
    tagline: 'The iconic 2001 tour driver paired with precision forged irons.',
    stats: { distance: 8, spin: 8, forgiveness: 7, control: 8 },
    finish: { headColor: '#151820', faceColor: '#eef2f6', shaftColor: '#c4a147' },
  },
  {
    id: 'taylormade_r300',
    name: 'R300 Ti Bomber Spec',
    brand: 'TAYLORMADE',
    tier: 'PRO',
    price: 1950,
    tagline: 'Explosive thin-face titanium engineered for 320-yard bombs.',
    stats: { distance: 9, spin: 7, forgiveness: 8, control: 8 },
    finish: { headColor: '#2d3138', faceColor: '#f4f6f8', shaftColor: '#c9432c' },
  },
  {
    id: 'nike_tour_proto',
    name: 'Tour Accuracy Prototype',
    brand: 'NIKE GOLF',
    tier: 'PRO',
    price: 2500,
    tagline: 'Tour-van prototype blades built for Sunday afternoon charges.',
    stats: { distance: 9, spin: 9, forgiveness: 8, control: 9 },
    finish: { headColor: '#14161a', faceColor: '#f7f9fb', shaftColor: '#d92b2b' },
  },
  {
    id: 'scotty_carbon_master',
    name: 'Carbon & Milled Master',
    brand: 'TOUR STUDIO',
    tier: 'MASTER',
    price: 3400,
    tagline: 'Tour-milled carbon steel with max spin bite and silky green feel.',
    stats: { distance: 9, spin: 10, forgiveness: 9, control: 10 },
    finish: { headColor: '#121821', faceColor: '#e4eaf0', shaftColor: '#3aa8e8' },
  },
  {
    id: 'golden_bear_01',
    name: '24K Championship Legend',
    brand: 'LINKS 2001',
    tier: 'LEGEND',
    price: 5000,
    tagline: 'Pure 10/10 across every metric. Forged in championship gold.',
    stats: { distance: 10, spin: 10, forgiveness: 10, control: 10 },
    finish: { headColor: '#c99824', faceColor: '#fff1b5', shaftColor: '#e8b931' },
  },
  {
    id: 'leprechaun_mythic',
    name: 'The Leprechaun Set',
    brand: 'EMERALD ISLE',
    tier: 'MYTHIC',
    price: 7500,
    tagline: 'Enchanted clover-forged clubs blessed with 12/10 mythic power & luck!',
    stats: { distance: 12, spin: 12, forgiveness: 12, control: 12 },
    finish: { headColor: '#0c7c32', faceColor: '#ffe161', shaftColor: '#2ee866' },
  },
  {
    id: 'admin_smish',
    name: 'SMISH ADMIN SET',
    brand: 'DEV VAULT',
    tier: 'ADMIN',
    price: 0,
    secret: true,
    tagline: 'Classified developer prototype. 15/10 overdrive across every metric.',
    stats: { distance: 15, spin: 15, forgiveness: 15, control: 15 },
    finish: { headColor: '#0b0e14', faceColor: '#2ef2ff', shaftColor: '#ff2e55' },
  },
];

/* ------------------------------------------------------------------ */
/* Locker Room Apparel Catalog (Johnnie-O, Peter Millar, Vineyard V.) */
/* ------------------------------------------------------------------ */

export const APPAREL_ITEMS: ApparelItemDef[] = [
  // --- SHIRTS / POLOS ---
  {
    id: 'shirt_base_navy',
    category: 'shirt',
    brand: 'BASE GEAR',
    name: 'Campus Navy Polo',
    price: 0,
    color: '#141f3d',
    accentColor: '#e6c35c',
    style: 'crest',
    tagline: 'Your starter navy polo with gold chest crest.',
  },
  {
    id: 'shirt_johnnieo_sky',
    category: 'shirt',
    brand: 'JOHNNIE-O',
    name: 'Prep-Formance Sky Polo',
    price: 140,
    color: '#5ba6db',
    accentColor: '#ffffff',
    style: 'surfer',
    tagline: 'West Coast prep stretch pique in signature Malibu blue.',
  },
  {
    id: 'shirt_vv_teal',
    category: 'shirt',
    brand: 'VINEYARD VINES',
    name: 'Sankaty Performance Polo',
    price: 220,
    color: '#298988',
    accentColor: '#f48fb1',
    style: 'whale',
    tagline: 'Breathable Martha\'s Vineyard knit with pink whale emblem.',
  },
  {
    id: 'shirt_johnnieo_coral',
    category: 'shirt',
    brand: 'JOHNNIE-O',
    name: 'Featherweight Sunset Coral',
    price: 260,
    color: '#e5766e',
    accentColor: '#fff5e6',
    style: 'surfer',
    tagline: 'Ultra-light coastal coral polo for sunny tournament rounds.',
  },
  {
    id: 'shirt_vv_mint',
    category: 'shirt',
    brand: 'VINEYARD VINES',
    name: 'Harbor Mint Polo',
    price: 340,
    color: '#5ab88a',
    accentColor: '#ffffff',
    style: 'whale',
    tagline: 'Crisp country-club mint knit with subtle contrast collar.',
  },
  {
    id: 'shirt_pm_augusta',
    category: 'shirt',
    brand: 'PETER MILLAR',
    name: 'Summer Comfort Augusta',
    price: 380,
    color: '#1c6b39',
    accentColor: '#e8b931',
    style: 'crown',
    tagline: 'Tour-favorite four-way stretch jersey in championship green.',
  },
  {
    id: 'shirt_pm_white',
    category: 'shirt',
    brand: 'PETER MILLAR',
    name: 'Crown Crafted Tour White',
    price: 520,
    color: '#f2f4f7',
    accentColor: '#142342',
    style: 'crown',
    tagline: 'Tailored luxury white tour polo with navy crown insignia.',
  },
  {
    id: 'shirt_pm_qzip',
    category: 'shirt',
    brand: 'PETER MILLAR',
    name: 'Perth Performance Q-Zip',
    price: 680,
    color: '#343d48',
    accentColor: '#d4af37',
    style: 'crown',
    tagline: 'Iconic links quarter-zip pullover for brisk coastal mornings.',
  },
  {
    id: 'shirt_sunday_red',
    category: 'shirt',
    brand: 'TOUR LEGEND',
    name: 'Sunday Red Mock Polo',
    price: 950,
    color: '#c91c24',
    accentColor: '#111418',
    style: 'stripe',
    tagline: 'The unmistakable final-round championship red.',
  },
  {
    id: 'shirt_masters_jacket',
    category: 'shirt',
    brand: 'THE MASTERS',
    name: 'Champion Green Jacket',
    price: 9999,
    color: '#115e32',
    accentColor: '#e8b931',
    style: 'crest',
    tagline: 'Awarded FREE for winning The Masters at Magnolia National!',
  },

  // --- PANTS ---
  {
    id: 'pants_base_stone',
    category: 'pants',
    brand: 'BASE GEAR',
    name: 'Stone Grey Chinos',
    price: 0,
    color: '#c8d0cc',
    tagline: 'Your starter light stone-grey slim chinos.',
  },
  {
    id: 'pants_johnnieo_khaki',
    category: 'pants',
    brand: 'JOHNNIE-O',
    name: 'Mulligan Stretch Khakis',
    price: 120,
    color: '#d3be96',
    tagline: 'Classic golden-sand club khakis with effortless stretch.',
  },
  {
    id: 'pants_vv_nantucket',
    category: 'pants',
    brand: 'VINEYARD VINES',
    name: 'Breaker Nantucket Red',
    price: 210,
    color: '#b84c52',
    tagline: 'Bold East Coast preppy Nantucket red golf trousers.',
  },
  {
    id: 'pants_pm_eb66',
    category: 'pants',
    brand: 'PETER MILLAR',
    name: 'EB66 Midnight Navy',
    price: 320,
    color: '#19243b',
    tagline: 'Signature performance five-pocket trousers in deep navy.',
  },
  {
    id: 'pants_pm_white',
    category: 'pants',
    brand: 'PETER MILLAR',
    name: 'Crown Tour White Slacks',
    price: 440,
    color: '#f2f2ed',
    tagline: 'Razor-pressed tour white slacks for major weekends.',
  },
  {
    id: 'pants_sunday_black',
    category: 'pants',
    brand: 'TOUR LEGEND',
    name: 'Sunday Black Tour Slacks',
    price: 480,
    color: '#1b1e26',
    tagline: 'Sleek pleated jet-black trousers built for the back nine.',
  },

  // --- SHOES ---
  {
    id: 'shoes_base_sperry',
    category: 'shoes',
    brand: 'BASE GEAR',
    name: 'Brown Leather Boat Shoes',
    price: 0,
    color: '#8b5c36',
    accentColor: '#b68658',
    soleColor: '#ece8dd',
    tagline: 'Classic brown leather Sperrys with cream soles.',
  },
  {
    id: 'shoes_fj_saddle',
    category: 'shoes',
    brand: 'FOOTJOY',
    name: 'DryJoys Classic Saddle',
    price: 180,
    color: '#f2f3f0',
    accentColor: '#1a1d22',
    soleColor: '#242424',
    tagline: 'Timeless white & black saddle tour golf shoes.',
  },
  {
    id: 'shoes_fj_premiere',
    category: 'shoes',
    brand: 'FOOTJOY',
    name: 'Premiere Tarlow Navy',
    price: 340,
    color: '#f5f6f8',
    accentColor: '#192e5b',
    soleColor: '#c9a66b',
    tagline: 'Full-grain leather wingtips with classic tan welt.',
  },
  {
    id: 'shoes_gfore_gold',
    category: 'shoes',
    brand: 'G/FORE',
    name: 'Gallivanter Snow & Gold',
    price: 460,
    color: '#fafaf8',
    accentColor: '#e8b931',
    soleColor: '#e8b931',
    tagline: 'Tour-modern luxury kicks with flashy gold sole.',
  },
  {
    id: 'shoes_tour_black',
    category: 'shoes',
    brand: 'TOUR LEGEND',
    name: '2001 Pro Metal Spikes',
    price: 600,
    color: '#181a1f',
    accentColor: '#e8b931',
    soleColor: '#111216',
    tagline: 'Glossy black tour leather with gold trim & crisp spikes.',
  },

  // --- HEADWEAR / HAIR ---
  {
    id: 'hat_none_curls',
    category: 'headwear',
    brand: 'BASE LOOK',
    name: 'Fluffy Blonde Curls',
    price: 0,
    color: '#f1c96e',
    style: 'none',
    tagline: 'No hat — let the signature golden curls fly in the breeze.',
  },
  {
    id: 'hat_vv_cap',
    category: 'headwear',
    brand: 'VINEYARD VINES',
    name: 'Classic Whale Cap',
    price: 150,
    color: '#1b3159',
    accentColor: '#f48fb1',
    style: 'cap',
    tagline: 'Washed navy twill cap with signature whale crest.',
  },
  {
    id: 'hat_johnnieo_visor',
    category: 'headwear',
    brand: 'JOHNNIE-O',
    name: 'Coastal Tour Visor',
    price: 180,
    color: '#f4f5f7',
    accentColor: '#5ba6db',
    style: 'visor',
    tagline: 'Crisp white tour visor — keeps the blonde curls up top!',
  },
  {
    id: 'hat_pm_green',
    category: 'headwear',
    brand: 'PETER MILLAR',
    name: 'Augusta Crown Cap',
    price: 240,
    color: '#1c5c34',
    accentColor: '#e8b931',
    style: 'cap',
    tagline: 'Deep tournament green cap with gold crown stitching.',
  },
  {
    id: 'hat_bucket',
    category: 'headwear',
    brand: 'JOHNNIE-O',
    name: 'Links Sun Bucket Hat',
    price: 280,
    color: '#d9c9a6',
    accentColor: '#1b3159',
    style: 'bucket',
    tagline: '360-degree shade for windy coastal links rounds.',
  },
  {
    id: 'hat_sunday_black',
    category: 'headwear',
    brand: 'TOUR LEGEND',
    name: 'Sunday Black Tour Cap',
    price: 320,
    color: '#13161b',
    accentColor: '#d62828',
    style: 'cap',
    tagline: 'Structured pro tour cap in jet black with crimson trim.',
  },

  // --- GOLF BALLS ---
  {
    id: 'ball_base_white',
    category: 'ball',
    brand: 'BASE GEAR',
    name: 'Practice Range Ball',
    price: 0,
    color: '#f4f4f0',
    tagline: 'Standard white dimpled golf ball.',
  },
  {
    id: 'ball_pro_v1',
    category: 'ball',
    brand: 'TITLEIST',
    name: 'Pro V1 \'01 Pearl',
    price: 120,
    color: '#ffffff',
    tagline: 'Crisp tour pearl finish — debuted right in 2001.',
  },
  {
    id: 'ball_optic_yellow',
    category: 'ball',
    brand: 'SRIXON',
    name: 'Hi-Vis Tour Yellow',
    price: 160,
    color: '#f4ef3b',
    tagline: 'High-visibility optic yellow that pops against blue skies.',
  },
  {
    id: 'ball_vivid_coral',
    category: 'ball',
    brand: 'VOLVIK',
    name: 'Vivid Sunset Orange',
    price: 220,
    color: '#ff6430',
    tagline: 'Matte neon coral finish for unmistakable ball tracking.',
  },
  {
    id: 'ball_gold_24k',
    category: 'ball',
    brand: 'LINKS 2001',
    name: '24K Championship Gold',
    price: 750,
    color: '#f5c842',
    tagline: 'Gleaming clearcoated gold tour ball for flexing on the green.',
  },
];

/* ------------------------------------------------------------------ */
/* Classic 2001 Tour Pro Leaderboard Benchmarks                       */
/* ------------------------------------------------------------------ */

const PRO_LEADERBOARD: LeaderboardEntry[] = [
  // 3-hole (Par 12)
  { id: 'pro_3_1', playerName: 'T. Woods \'01', holeCount: 3, strokes: 9, par: 12, toPar: -3, date: '2001', isUser: false, clubSetName: 'Tour Accuracy Prototype' },
  { id: 'pro_3_2', playerName: 'P. Mickelson', holeCount: 3, strokes: 10, par: 12, toPar: -2, date: '2001', isUser: false, clubSetName: '975D Tour Issue' },
  { id: 'pro_3_3', playerName: 'V. Singh', holeCount: 3, strokes: 11, par: 12, toPar: -1, date: '2001', isUser: false, clubSetName: 'R300 Ti Bomber Spec' },
  { id: 'pro_3_4', playerName: 'D. Duval', holeCount: 3, strokes: 12, par: 12, toPar: 0, date: '2001', isUser: false, clubSetName: 'Mizuno MP Forged Blades' },
  // 9-hole (Par 36)
  { id: 'pro_9_1', playerName: 'T. Woods \'01', holeCount: 9, strokes: 31, par: 36, toPar: -5, date: '2001', isUser: false, clubSetName: 'Tour Accuracy Prototype' },
  { id: 'pro_9_2', playerName: 'E. Els', holeCount: 9, strokes: 32, par: 36, toPar: -4, date: '2001', isUser: false, clubSetName: '975D Tour Issue' },
  { id: 'pro_9_3', playerName: 'P. Mickelson', holeCount: 9, strokes: 33, par: 36, toPar: -3, date: '2001', isUser: false, clubSetName: 'Vokey Spin Mill Set' },
  { id: 'pro_9_4', playerName: 'S. Garcia', holeCount: 9, strokes: 34, par: 36, toPar: -2, date: '2001', isUser: false, clubSetName: 'R300 Ti Bomber Spec' },
  { id: 'pro_9_5', playerName: 'D. Love III', holeCount: 9, strokes: 36, par: 36, toPar: 0, date: '2001', isUser: false, clubSetName: 'Ping Eye Forgiving Set' },
  // 18-hole (Par 72)
  { id: 'pro_18_1', playerName: 'T. Woods \'01', holeCount: 18, strokes: 63, par: 72, toPar: -9, date: '2001', isUser: false, clubSetName: '24K Championship Legend' },
  { id: 'pro_18_2', playerName: 'P. Mickelson', holeCount: 18, strokes: 65, par: 72, toPar: -7, date: '2001', isUser: false, clubSetName: 'Carbon & Milled Master' },
  { id: 'pro_18_3', playerName: 'V. Singh', holeCount: 18, strokes: 67, par: 72, toPar: -5, date: '2001', isUser: false, clubSetName: 'R300 Ti Bomber Spec' },
  { id: 'pro_18_4', playerName: 'E. Els', holeCount: 18, strokes: 69, par: 72, toPar: -3, date: '2001', isUser: false, clubSetName: '975D Tour Issue' },
  { id: 'pro_18_5', playerName: 'D. Duval', holeCount: 18, strokes: 71, par: 72, toPar: -1, date: '2001', isUser: false, clubSetName: 'Mizuno MP Forged Blades' },
];

/* ------------------------------------------------------------------ */
/* Helpers & Persistence Store                                        */
/* ------------------------------------------------------------------ */

const STORAGE_KEY = 'links_tour_2001_progression_v1';

export function getClubSetById(id: string): ClubSetDef {
  return CLUB_SETS.find((c) => c.id === id) ?? CLUB_SETS[0];
}

export function getApparelById(id: string): ApparelItemDef | undefined {
  return APPAREL_ITEMS.find((a) => a.id === id);
}

/** Converts a ClubSet's 1..10 metrics into real golf physics & meter multipliers! */
export function getClubSetBonuses(set: ClubSetDef): ClubSetBonuses {
  // Base starter set is 3/10 across the board -> 1.00x baseline!
  // Upgrading toward 10/10 smoothly adds up to +18% distance, +50% spin bite, +35% forgiveness, and steadier meter!
  const dDelta = set.stats.distance - 3; // 0..7
  const sDelta = set.stats.spin - 3;
  const fDelta = set.stats.forgiveness - 3;
  const cDelta = set.stats.control - 3;
  return {
    distanceMult: 1 + dDelta * 0.026,
    spinMult: 1 + sDelta * 0.072,
    forgivenessMult: Math.max(0.25, 1 - fDelta * 0.052), // scales down hook/slice yaw & curve penalty!
    meterSpeedMult: Math.max(0.62, 1 - cDelta * 0.032),  // higher control = smoother, slightly more controllable swing bar!
  };
}

export function createDefaultProgression(): PlayerProgression {
  return {
    coins: 150, // Friendly starter purse so players can explore upgrades early!
    ownedClubSets: ['starter_garage'],
    equippedClubSet: 'starter_garage',
    ownedApparel: [
      'shirt_base_navy',
      'pants_base_stone',
      'shoes_base_sperry',
      'hat_none_curls',
      'ball_base_white',
    ],
    equippedApparel: {
      shirt: 'shirt_base_navy',
      pants: 'pants_base_stone',
      shoes: 'shoes_base_sperry',
      headwear: 'hat_none_curls',
      ball: 'ball_base_white',
    },
    stats: {
      roundsPlayed: 0,
      holesPlayed: 0,
      birdies: 0,
      eagles: 0,
      holesInOne: 0,
      longestDrive: 0,
      totalCoinsEarned: 150,
    },
    userRounds: [],
  };
}

export class ProgressionStore {
  private data: PlayerProgression;
  private listeners = new Set<() => void>();

  constructor() {
    this.data = this.load();
  }

  private load(): PlayerProgression {
    const def = createDefaultProgression();
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return def;
      const parsed = JSON.parse(raw) as Partial<PlayerProgression>;
      return {
        ...def,
        ...parsed,
        equippedApparel: { ...def.equippedApparel, ...(parsed.equippedApparel ?? {}) },
        stats: { ...def.stats, ...(parsed.stats ?? {}) },
        ownedClubSets: Array.isArray(parsed.ownedClubSets) && parsed.ownedClubSets.length ? parsed.ownedClubSets : def.ownedClubSets,
        ownedApparel: Array.isArray(parsed.ownedApparel) && parsed.ownedApparel.length ? parsed.ownedApparel : def.ownedApparel,
        userRounds: Array.isArray(parsed.userRounds) ? parsed.userRounds : [],
      };
    } catch {
      return def;
    }
  }

  private save(): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.data));
    } catch {
      // ignore quota errors
    }
    this.listeners.forEach((fn) => fn());
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  getState(): PlayerProgression {
    return this.data;
  }

  getEquippedClubSet(): ClubSetDef {
    return getClubSetById(this.data.equippedClubSet);
  }

  getEquippedAppearance() {
    const eq = this.data.equippedApparel;
    return {
      shirt: getApparelById(eq.shirt) ?? APPAREL_ITEMS[0],
      pants: getApparelById(eq.pants) ?? APPAREL_ITEMS.find((i) => i.category === 'pants')!,
      shoes: getApparelById(eq.shoes) ?? APPAREL_ITEMS.find((i) => i.category === 'shoes')!,
      headwear: getApparelById(eq.headwear) ?? APPAREL_ITEMS.find((i) => i.category === 'headwear')!,
      ball: getApparelById(eq.ball) ?? APPAREL_ITEMS.find((i) => i.category === 'ball')!,
      clubSet: this.getEquippedClubSet(),
    };
  }

  buyOrEquipClubSet(id: string): { ok: boolean; bought?: boolean; message?: string } {
    const item = CLUB_SETS.find((c) => c.id === id);
    if (!item) return { ok: false, message: 'CLUB SET NOT FOUND' };
    if (this.data.ownedClubSets.includes(id)) {
      this.data.equippedClubSet = id;
      this.save();
      return { ok: true, bought: false, message: `EQUIPPED ${item.name.toUpperCase()}` };
    }
    if (this.data.coins < item.price) {
      return { ok: false, message: `NEED ${item.price - this.data.coins} MORE COINS` };
    }
    this.data.coins -= item.price;
    this.data.ownedClubSets.push(id);
    this.data.equippedClubSet = id;
    this.save();
    return { ok: true, bought: true, message: `UNLOCKED ${item.name.toUpperCase()}!` };
  }

  buyOrEquipApparel(id: string): { ok: boolean; bought?: boolean; message?: string } {
    const item = APPAREL_ITEMS.find((a) => a.id === id);
    if (!item) return { ok: false, message: 'ITEM NOT FOUND' };
    if (this.data.ownedApparel.includes(id)) {
      this.data.equippedApparel[item.category] = id;
      this.save();
      return { ok: true, bought: false, message: `EQUIPPED ${item.brand} ${item.name}`.toUpperCase() };
    }
    if (this.data.coins < item.price) {
      return { ok: false, message: `NEED ${item.price - this.data.coins} MORE COINS` };
    }
    this.data.coins -= item.price;
    this.data.ownedApparel.push(id);
    this.data.equippedApparel[item.category] = id;
    this.save();
    return { ok: true, bought: true, message: `BOUGHT ${item.brand} ${item.name}!`.toUpperCase() };
  }

  addCoins(amount: number): void {
    if (amount <= 0) return;
    this.data.coins += Math.round(amount);
    this.data.stats.totalCoinsEarned += Math.round(amount);
    this.save();
  }

  spendCoins(amount: number): boolean {
    if (amount <= 0) return true;
    if (this.data.coins < amount) return false;
    this.data.coins -= Math.round(amount);
    this.save();
    return true;
  }

  unlockAndEquipApparel(id: string): void {
    const item = APPAREL_ITEMS.find((a) => a.id === id);
    if (!item) return;
    if (!this.data.ownedApparel.includes(id)) {
      this.data.ownedApparel.push(id);
    }
    this.data.equippedApparel[item.category] = id;
    this.save();
  }

  /** Secret Pro Shop code redemption (e.g. "smish" unlocks the 15/10 Admin Set!). */
  redeemCode(raw: string): { ok: boolean; message: string; unlockedSetId?: string } {
    const code = raw.trim().toLowerCase();
    if (code === 'smish') {
      const alreadyOwned = this.data.ownedClubSets.includes('admin_smish');
      if (!alreadyOwned) {
        this.data.ownedClubSets.push('admin_smish');
        this.data.coins += 50000;
        this.data.stats.totalCoinsEarned += 50000;
      }
      this.data.equippedClubSet = 'admin_smish';
      this.save();
      return {
        ok: true,
        unlockedSetId: 'admin_smish',
        message: alreadyOwned ? 'ADMIN SET EQUIPPED!' : 'ADMIN SET UNLOCKED · +50,000 COINS!',
      };
    }
    return { ok: false, message: 'INVALID CODE' };
  }

  /** Awards coins & updates career stats after each hole completed by a local player. */
  recordHoleCompleted(strokes: number, par: number, longestShotYards: number): number {
    const diff = strokes - par;
    let coins = 5;
    if (strokes === 1) {
      coins = 500;
      this.data.stats.holesInOne += 1;
      this.data.stats.eagles += 1;
    } else if (diff <= -3) {
      coins = 300;
      this.data.stats.eagles += 1;
    } else if (diff === -2) {
      coins = 150;
      this.data.stats.eagles += 1;
    } else if (diff === -1) {
      coins = 65;
      this.data.stats.birdies += 1;
    } else if (diff === 0) {
      coins = 25;
    } else if (diff === 1) {
      coins = 12;
    }

    this.data.stats.holesPlayed += 1;
    if (longestShotYards > this.data.stats.longestDrive) {
      this.data.stats.longestDrive = Math.round(longestShotYards);
    }
    this.data.coins += coins;
    this.data.stats.totalCoinsEarned += coins;
    this.save();
    return coins;
  }

  /** Records a completed round onto the persistent Leaderboard & pays a completion bonus! */
  recordRoundCompleted(playerName: string, holeCount: HoleCount, totalStrokes: number, totalPar: number): number {
    const toPar = totalStrokes - totalPar;
    const baseBonus = holeCount === 18 ? 350 : holeCount === 9 ? 150 : 60;
    const underParBonus = toPar < 0 ? Math.abs(toPar) * 35 : 0;
    const totalBonus = baseBonus + underParBonus;

    const entry: LeaderboardEntry = {
      id: `r_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      playerName: playerName.trim() || 'Player 1',
      holeCount,
      strokes: totalStrokes,
      par: totalPar,
      toPar,
      date: new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
      isUser: true,
      clubSetName: this.getEquippedClubSet().name,
    };

    this.data.userRounds.push(entry);
    // Keep top 40 user rounds
    this.data.userRounds.sort((a, b) => a.toPar - b.toPar || a.strokes - b.strokes);
    if (this.data.userRounds.length > 40) this.data.userRounds.length = 40;

    this.data.stats.roundsPlayed += 1;
    this.data.coins += totalBonus;
    this.data.stats.totalCoinsEarned += totalBonus;
    this.save();
    return totalBonus;
  }

  getLeaderboard(holeCount: HoleCount): LeaderboardEntry[] {
    const pros = PRO_LEADERBOARD.filter((e) => e.holeCount === holeCount);
    const mine = this.data.userRounds.filter((e) => e.holeCount === holeCount);
    return [...pros, ...mine].sort((a, b) => a.toPar - b.toPar || a.strokes - b.strokes);
  }
}
