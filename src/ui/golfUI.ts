/**
 * golfUI.ts — framework-free menu + in-game HUD overlay for a mobile-first
 * retro broadcast-style golf game. Sits on top of a full-screen Three.js canvas.
 *
 * Usage:
 *   import './golfUI.css';
 *   const ui = createGolfUI(document.getElementById('ui')!, callbacks);
 *   ui.update({ screen: 'game', hole: 1, ... });   // partial updates are fine
 *   ui.showBanner('BIRDIE', 'good');
 *
 * Performance notes:
 *   - DOM is built once. update() only touches nodes whose value changed, so it
 *     is safe to call every animation frame while the swing meter is moving.
 *   - Meter markers move with `transform` only (no layout).
 *   - No timers / rAF loops run while idle (the banner uses one setTimeout).
 */

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

export type ScreenId = 'menu' | 'lobby' | 'game' | 'paused' | 'scorecard' | 'results';
export type Lie = 'TEE' | 'FAIRWAY' | 'ROUGH' | 'SAND' | 'GREEN' | 'WATER';
/**
 * 'idle'     – ready to swing (full swing).
 * 'putting'  – ready to putt (on the green). Engine then runs power/accuracy as usual.
 * 'power'    – 1st click done, power marker travelling right.
 * 'accuracy' – 2nd click done (power locked), marker travelling back to the snap zone.
 * 'flight'   – 3rd click done, ball is in the air / rolling. Input disabled.
 */
export type SwingPhase = 'idle' | 'power' | 'accuracy' | 'flight' | 'putting';
export type Quality = 'potato' | 'standard' | 'high';
export type Units = 'yd' | 'm';
export type CameraMode = 'follow' | 'overhead';
export type GameMode = 'quick' | 'local' | 'online';
export type BannerVariant = 'info' | 'good' | 'hazard';
export type HoleCount = 3 | 9 | 18;

export interface Club {
  /** Short code shown on the HUD, e.g. '1W', '7I', 'PT'. */
  id: string;
  /** Max carry in YARDS (UI converts to meters when needed). */
  maxYards: number;
}

export interface GolfPlayer {
  id: string;
  name: string;
  /** CSS color for the shirt / dot. */
  color: string;
  /** Strokes per hole, `null` = not played yet. Length = hole count. */
  strokes: (number | null)[];
  isHost?: boolean;
  /** Online: is this player on this device? */
  isLocal?: boolean;
  /** Online: is the player connected? (default true) */
  connected?: boolean;
}

export interface CourseOption {
  id: string;
  name: string;
  location: string;
  difficulty: number;
}

export interface GolfUIState {
  screen: ScreenId;
  /** 1-based current hole. */
  hole: number;
  par: number;
  /** Distance to pin in YARDS. Shown as yd/m, or ft/m when on the GREEN. */
  distanceToPin: number;
  /** Display units. */
  yardsOrMeters: Units;
  lie: Lie;
  windMph: number;
  /** Wind direction relative to the camera view. 0 = blowing straight away from the player (up the screen), 90 = left→right. */
  windAngleDeg: number;
  clubIndex: number;
  clubs: Club[];
  /** Strike offset −1..1. −x = left of center (draw), +x = right (fade). */
  spinX: number;
  /** Strike offset −1..1. −y = top of ball (topspin), +y = bottom (backspin). */
  spinY: number;
  swingPhase: SwingPhase;
  /** Power marker position, 0..1.1 (1.0 = 100 %, above = overswing). */
  swingPower: number;
  /**
   * Accuracy marker position in the same bar units as power, range −0.2..1.1.
   * During 'accuracy' it travels from the locked power back towards 0 and past it.
   * Where it is locked: 0 = perfect, < 0 = late (hook), > 0 = early (slice).
   */
  swingAccuracy: number;
  /** Power needed to reach the pin with the current club, 0..1. Drawn as a tick on the meter. */
  targetPower: number;
  players: GolfPlayer[];
  activePlayerIndex: number;
  /** 4-letter room code when online, otherwise null. */
  roomCode: string | null;
  quality: Quality;
  muted: boolean;
  cameraMode: CameraMode;

  /* ---- optional extras (sensible defaults) ---- */
  /** Big title on the main menu. */
  title?: string;
  /** Sub title / year line on the main menu. */
  subtitle?: string;
  /** Number of holes in this round (defaults to pars.length). */
  holeCount?: number;
  /** Par of each hole (for the scorecard). */
  pars?: number[];
  /** Current stroke number on this hole (1-based). */
  shot?: number;
  mode?: GameMode;
  /** Online: is this device the host? */
  isHost?: boolean;
  /** Online: if set, shows "WAITING FOR <name>…" and blocks swing input. */
  waitingFor?: string | null;
  /** Available courses for the Tee Off course picker. */
  courses?: CourseOption[];
  /** Currently selected course id. */
  courseId?: string;
  /** Optional tournament/course badge displayed on the in-game HUD top-left. */
  tournamentLabel?: string | null;
}

export interface PlayerSetup {
  name: string;
  color: string;
}

export interface StartGameConfig {
  mode: GameMode;
  holeCount: HoleCount;
  courseId?: string;
  players: PlayerSetup[];
  units: Units;
  quality: Quality;
}

export interface GolfUICallbacks {
  onStartGame(config: StartGameConfig): void;
  /** Swing button / Spacebar. Engine advances idle→power→accuracy→flight. */
  onSwingAction(): void;
  onClubChange(index: number): void;
  onSpinChange(x: number, y: number): void;
  onToggleCamera(): void;
  onToggleMute(): void;
  onQualityChange(quality: Quality): void;
  onRestartHole(): void;
  onQuitToMenu(): void;
  onCreateRoom(config: StartGameConfig): void;
  onJoinRoom(code: string, player: PlayerSetup): void;
  onRematch(): void;
  /* optional */
  onUnitsChange?(units: Units): void;
  onPause?(): void;
  onResume?(): void;
}

export interface GolfUIController {
  /** Accepts a full or partial state; only changed DOM is touched. */
  update(state: Partial<GolfUIState>): void;
  showBanner(text: string, variant?: BannerVariant): void;
  destroy(): void;
}

/* ------------------------------------------------------------------ */
/* Defaults & helpers                                                  */
/* ------------------------------------------------------------------ */

export const DEFAULT_CLUBS: Club[] = [
  { id: '1W', maxYards: 280 },
  { id: '3W', maxYards: 235 },
  { id: '3I', maxYards: 205 },
  { id: '4I', maxYards: 195 },
  { id: '5I', maxYards: 185 },
  { id: '6I', maxYards: 172 },
  { id: '7I', maxYards: 160 },
  { id: '8I', maxYards: 148 },
  { id: '9I', maxYards: 135 },
  { id: 'PW', maxYards: 120 },
  { id: 'SW', maxYards: 90 },
  { id: 'PT', maxYards: 30 },
];

export const SHIRT_COLORS = ['#141f3d', '#d62828', '#f2c014', '#f4f4f4', '#2e9e44', '#1b1b1b'];

export const YD_TO_M = 0.9144;

export function createDefaultState(): GolfUIState {
  return {
    screen: 'menu',
    hole: 1,
    par: 4,
    distanceToPin: 412,
    yardsOrMeters: 'yd',
    lie: 'TEE',
    windMph: 6,
    windAngleDeg: 30,
    clubIndex: 0,
    clubs: DEFAULT_CLUBS,
    spinX: 0,
    spinY: 0,
    swingPhase: 'idle',
    swingPower: 0,
    swingAccuracy: 0,
    targetPower: 1,
    players: [],
    activePlayerIndex: 0,
    roomCode: null,
    quality: 'standard',
    muted: false,
    cameraMode: 'follow',
    title: 'LINKS TOUR',
    subtitle: '2001',
    holeCount: 9,
    pars: [4, 3, 5, 4, 4, 3, 4, 5, 4],
    shot: 1,
    mode: 'quick',
    isHost: false,
    waitingFor: null,
  };
}

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (t: string) => String(t).replace(/[&<>"']/g, (c) => ESC[c]);
/** Only allow simple color tokens into inline styles. */
const safeColor = (c: string) => (/^#[0-9a-f]{3,8}$|^[a-z]+$|^rgba?\([\d.,\s%]+\)$/i.test(c) ? c : '#888');

export function playerToPar(p: GolfPlayer, pars: number[]): number {
  let t = 0;
  p.strokes.forEach((st, i) => {
    if (st != null) t += st - (pars[i] ?? 4);
  });
  return t;
}
export function formatToPar(n: number): string {
  return n === 0 ? 'E' : n > 0 ? `+${n}` : `${n}`;
}
const totalStrokes = (p: GolfPlayer, from = 0, to = p.strokes.length) =>
  p.strokes.slice(from, to).reduce<number>((a, b) => a + (b ?? 0), 0);
const sumPars = (pars: number[], from: number, to: number) => pars.slice(from, to).reduce((a, b) => a + b, 0);

function formatDistance(yards: number, units: Units, lie: Lie): [string, string] {
  if (lie === 'GREEN') {
    return units === 'yd' ? [String(Math.max(1, Math.round(yards * 3))), 'FT'] : [(yards * YD_TO_M).toFixed(1), 'M'];
  }
  return units === 'yd' ? [String(Math.round(yards)), 'YD'] : [String(Math.round(yards * YD_TO_M)), 'M'];
}

/* Meter geometry: bar spans x = −0.2 … 1.1 (snap zone | power | overswing). */
const M_MIN = -0.2;
const M_MAX = 1.1;
const meterPct = (x: number) => ((clamp(x, M_MIN, M_MAX) - M_MIN) / (M_MAX - M_MIN)) * 100;
const SWEET = 0.03;

/* ------------------------------------------------------------------ */
/* Inline SVG icons                                                    */
/* ------------------------------------------------------------------ */

const I = {
  pointer: `<svg class="gui-ptr" viewBox="0 0 24 16" aria-hidden="true"><path d="M1 3h12V0l10 8-10 8v-3H1z" fill="currentColor" stroke="#0b1f3a" stroke-width="1.2"/></svg>`,
  flag: `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 1v14" stroke="#fff" stroke-width="1.6"/><path d="M4.8 1.6h8.4l-2.4 2.7 2.4 2.7H4.8z" fill="#e8b931"/></svg>`,
  pause: `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="5" width="4" height="14" fill="currentColor"/><rect x="14" y="5" width="4" height="14" fill="currentColor"/></svg>`,
  card: `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" fill="none" stroke="currentColor" stroke-width="2"/><path d="M3 10h18M3 14.5h18M9 5v14M15 5v14" stroke="currentColor" stroke-width="1.4"/></svg>`,
  cam: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v4M12 3l-2.5 2.5M12 3l2.5 2.5" stroke="currentColor" stroke-width="1.8" fill="none"/><rect x="4" y="9" width="16" height="11" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="14.5" r="2.6" fill="currentColor"/></svg>`,
  wind: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 1.5l6.5 9H14v12h-4v-12H5.5z" fill="currentColor" stroke="#0a1a14" stroke-width="1"/></svg>`,
  left: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 4l-8 8 8 8" fill="none" stroke="currentColor" stroke-width="3"/></svg>`,
  right: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4l8 8-8 8" fill="none" stroke="currentColor" stroke-width="3"/></svg>`,
  close: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19" stroke="currentColor" stroke-width="3"/></svg>`,
  copy: `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2"/><path d="M4 16V4h12" fill="none" stroke="currentColor" stroke-width="2"/></svg>`,
};

const CREST = `
<svg class="gui-crest" viewBox="0 0 200 140" aria-hidden="true">
  <defs>
    <linearGradient id="guiCrestG" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#1d3f7a"/><stop offset="1" stop-color="#0b1f3a"/>
    </linearGradient>
    <radialGradient id="guiBallG" cx=".35" cy=".3" r=".8">
      <stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#b9c4cc"/>
    </radialGradient>
  </defs>
  <ellipse cx="100" cy="70" rx="96" ry="64" fill="url(#guiCrestG)" stroke="#e8b931" stroke-width="5"/>
  <ellipse cx="100" cy="70" rx="84" ry="53" fill="none" stroke="#fff" stroke-opacity=".35" stroke-width="2"/>
  <path d="M18 92 Q100 40 184 70" fill="none" stroke="#2e9e44" stroke-width="9" stroke-linecap="round"/>
  <path d="M120 20v62" stroke="#fff" stroke-width="3"/>
  <path d="M121.5 21h28l-8 9 8 9h-28z" fill="#d62828"/>
  <circle cx="78" cy="68" r="24" fill="url(#guiBallG)" stroke="#0b1f3a" stroke-width="2"/>
  <g fill="#8d9aa4"><circle cx="70" cy="60" r="2.2"/><circle cx="80" cy="57" r="2.2"/><circle cx="89" cy="62" r="2.2"/><circle cx="68" cy="71" r="2.2"/><circle cx="78" cy="68" r="2.2"/><circle cx="88" cy="73" r="2.2"/><circle cx="74" cy="80" r="2.2"/><circle cx="84" cy="82" r="2.2"/></g>
</svg>`;

/* ------------------------------------------------------------------ */
/* Template                                                            */
/* ------------------------------------------------------------------ */

const seg = (act: string, items: [string, string][]) =>
  items.map(([v, label]) => `<button type="button" class="gui-seg-btn" data-act="${act}" data-v="${v}" aria-pressed="false">${label}</button>`).join('');

const QUALITY_SEG = seg('quality', [['potato', 'POTATO'], ['standard', 'STANDARD'], ['high', 'HIGH']]);

const tick = (x: number, label: string) =>
  `<i class="gui-meter-tick" style="left:${meterPct(x).toFixed(2)}%"><b>${label}</b></i>`;

const TEMPLATE = /* html */ `
<section class="gui-menu" data-ref="menu" hidden>
  <div class="gui-menu-brand">
    ${CREST}
    <h1 class="gui-title"><span class="gui-title-main" data-ref="titleMain"></span><span class="gui-title-sub" data-ref="titleSub"></span></h1>
  </div>
  <div class="gui-menu-panel">
    <h2 class="gui-menu-heading">FIRST TEE</h2>
    <nav class="gui-menu-list" aria-label="Game mode">
      <button type="button" class="gui-mi" data-act="mode" data-v="quick">${I.pointer}<span>QUICK PLAY<small>Solo round · tee off now</small></span></button>
      <button type="button" class="gui-mi" data-act="mode" data-v="local">${I.pointer}<span>PASS &amp; PLAY<small>2–4 players · one device</small></span></button>
      <button type="button" class="gui-mi" data-act="mode" data-v="online">${I.pointer}<span>ONLINE ROOM<small>Create or join a 4-letter code</small></span></button>
    </nav>

    <div class="gui-drawer gui-panel" data-ref="drawer" hidden>
      <div class="gui-field" data-ref="countField">
        <span class="gui-label">PLAYERS</span>
        <div class="gui-seg">${seg('count', [['2', '2'], ['3', '3'], ['4', '4']])}</div>
      </div>
      <div class="gui-prows" data-ref="playerRows"></div>
      <div class="gui-field" data-ref="courseField" hidden>
        <span class="gui-label">COURSE</span>
        <select class="gui-select" data-ref="courseSelect" data-act="course" aria-label="Course"></select>
      </div>
      <div class="gui-field">
        <span class="gui-label">HOLES</span>
        <div class="gui-seg">${seg('holes', [['3', '3'], ['9', '9'], ['18', '18']])}</div>
      </div>
      <div class="gui-online" data-ref="onlineBox" hidden>
        <button type="button" class="gui-btn gui-btn-primary" data-act="create">CREATE ROOM</button>
        <span class="gui-or">OR</span>
        <div class="gui-join">
          <input class="gui-code-input" data-ref="joinInput" data-act="code" maxlength="4" placeholder="ABCD"
            autocomplete="off" autocapitalize="characters" autocorrect="off" spellcheck="false" aria-label="Room code" />
          <button type="button" class="gui-btn" data-act="join">JOIN</button>
        </div>
      </div>
      <button type="button" class="gui-btn gui-btn-primary gui-btn-wide" data-act="start" data-ref="startBtn">TEE OFF</button>
    </div>

    <div class="gui-settings gui-panel">
      <div class="gui-field"><span class="gui-label">GRAPHICS</span><div class="gui-seg">${QUALITY_SEG}</div></div>
      <div class="gui-field"><span class="gui-label">UNITS</span><div class="gui-seg">${seg('units', [['yd', 'YD'], ['m', 'M']])}</div></div>
      <div class="gui-field"><span class="gui-label">SOUND</span><button type="button" class="gui-btn gui-toggle" data-act="mute" aria-pressed="true"><span class="gui-mute-label">ON</span></button></div>
    </div>
  </div>
</section>

<section class="gui-hud" data-ref="hud" hidden>
  <div class="gui-tl gui-panel">
    <div class="gui-info-event" data-ref="eventRow" hidden></div>
    <div class="gui-info-top">
      <span>HOLE <b data-ref="hole">1</b></span><span>PAR <b data-ref="par">4</b></span><span>SHOT <b data-ref="shot">1</b></span>
    </div>
    <div class="gui-info-mid">
      <i class="gui-dot" data-ref="pDot"></i><span class="gui-pname" data-ref="pName"></span><b class="gui-score" data-ref="score">E</b>
    </div>
    <div class="gui-info-bot">
      ${I.flag}<b class="gui-dist" data-ref="dist">0</b><small data-ref="distUnit">YD</small>
      <span class="gui-lie" data-ref="lie" data-lie="TEE">TEE</span>
    </div>
    <div class="gui-info-room" data-ref="roomRow" hidden>ROOM <b data-ref="roomCodeHud"></b></div>
  </div>

  <div class="gui-tr">
    <div class="gui-wind gui-panel" role="img" data-ref="windBox" aria-label="Wind">
      <span class="gui-wind-dial"><span class="gui-wind-arrow" data-ref="windArrow">${I.wind}</span></span>
      <span class="gui-wind-txt"><b data-ref="windMph">0</b><small>MPH</small></span>
    </div>
    <div class="gui-tr-btns">
      <button type="button" class="gui-icon-btn" data-act="cam" data-ref="camBtn" aria-label="Overhead camera" aria-pressed="false">${I.cam}</button>
      <button type="button" class="gui-icon-btn" data-act="card" aria-label="Scorecard">${I.card}</button>
      <button type="button" class="gui-icon-btn" data-act="pause" aria-label="Pause">${I.pause}</button>
    </div>
  </div>

  <div class="gui-waiting" data-ref="waiting" hidden><span class="gui-waiting-dot"></span><span data-ref="waitingText"></span></div>

  <div class="gui-bottom" data-ref="bottom">
    <div class="gui-bl">
      <div class="gui-club gui-panel">
        <button type="button" class="gui-icon-btn gui-club-arrow" data-act="club-prev" aria-label="Previous club">${I.left}</button>
        <div class="gui-club-read"><b data-ref="clubId">1W</b><small data-ref="clubDist">280 YD</small></div>
        <button type="button" class="gui-icon-btn gui-club-arrow" data-act="club-next" aria-label="Next club">${I.right}</button>
      </div>
      <div class="gui-spin gui-panel">
        <div class="gui-spin-ball" data-ref="spinBall" role="slider" aria-label="Strike offset / spin" tabindex="0">
          <i class="gui-spin-cross"></i><i class="gui-spin-dot" data-ref="spinDot"></i>
        </div>
        <small>SPIN</small>
      </div>
    </div>

    <div class="gui-meter-wrap gui-panel">
      <div class="gui-meter-head"><span data-ref="meterLabel">TAP TO SWING</span><span data-ref="meterRead"></span></div>
      <div class="gui-meter" data-ref="meter">
        <i class="gui-meter-snap"></i>
        <i class="gui-meter-over"></i>
        <i class="gui-meter-fill" data-ref="meterFill"></i>
        ${tick(0.25, '')}${tick(0.5, '50')}${tick(0.75, '')}${tick(1, '100')}
        <i class="gui-meter-sweet" style="left:${meterPct(-SWEET).toFixed(2)}%;width:${(meterPct(SWEET) - meterPct(-SWEET)).toFixed(2)}%"></i>
        <span class="gui-trk" data-ref="trkTarget"><i class="gui-mk-target"></i></span>
        <span class="gui-trk" data-ref="trkPower" hidden><i class="gui-mk-power"></i></span>
        <span class="gui-trk" data-ref="trkAcc" hidden><i class="gui-mk-acc"></i></span>
        <span class="gui-trk" data-ref="trkMarker"><i class="gui-mk-marker"></i></span>
      </div>
    </div>

    <button type="button" class="gui-swing" data-ref="swingBtn" aria-label="Swing (Spacebar)">
      <span data-ref="swingLabel">SWING</span><small>SPACE</small>
    </button>
  </div>
</section>

<section class="gui-modal" data-ref="lobby" hidden>
  <div class="gui-sheet gui-panel">
    <header class="gui-sheet-head"><h2>ONLINE ROOM</h2></header>
    <div class="gui-room">
      <span class="gui-label">ROOM CODE</span>
      <div class="gui-code" data-ref="lobbyCode"></div>
      <button type="button" class="gui-btn" data-act="copy" data-ref="copyBtn">${I.copy}<span data-ref="copyLabel">COPY</span></button>
    </div>
    <ul class="gui-lobby-list" data-ref="lobbyList"></ul>
    <p class="gui-note" data-ref="lobbyStatus"></p>
    <div class="gui-sheet-actions">
      <button type="button" class="gui-btn" data-act="quit">LEAVE</button>
      <button type="button" class="gui-btn gui-btn-primary" data-act="lobby-start" data-ref="lobbyStart">START ROUND</button>
    </div>
  </div>
</section>

<section class="gui-modal" data-ref="results" hidden>
  <div class="gui-sheet gui-panel">
    <header class="gui-sheet-head"><h2>ROUND COMPLETE</h2><span class="gui-sheet-sub" data-ref="resultsSub"></span></header>
    <ol class="gui-board" data-ref="board"></ol>
    <div class="gui-sheet-actions gui-sheet-actions-3">
      <button type="button" class="gui-btn" data-act="quit">MENU</button>
      <button type="button" class="gui-btn" data-act="card">CARD</button>
      <button type="button" class="gui-btn gui-btn-primary" data-act="rematch">REMATCH</button>
    </div>
  </div>
</section>

<div class="gui-modal" data-ref="pauseModal" hidden>
  <div class="gui-sheet gui-sheet-sm gui-panel">
    <header class="gui-sheet-head"><h2>PAUSED</h2></header>
    <div class="gui-stack">
      <button type="button" class="gui-btn gui-btn-primary gui-btn-wide" data-act="resume">RESUME</button>
      <button type="button" class="gui-btn gui-btn-wide" data-act="restart" data-label="RESTART HOLE">RESTART HOLE</button>
      <button type="button" class="gui-btn gui-btn-wide" data-act="card">SCORECARD</button>
      <div class="gui-field"><span class="gui-label">GRAPHICS</span><div class="gui-seg">${QUALITY_SEG}</div></div>
      <button type="button" class="gui-btn gui-btn-wide gui-toggle" data-act="mute" aria-pressed="true">SOUND: <span class="gui-mute-label">ON</span></button>
      <button type="button" class="gui-btn gui-btn-wide gui-btn-danger" data-act="quit-confirm" data-label="EXIT TO MENU">EXIT TO MENU</button>
    </div>
  </div>
</div>

<div class="gui-modal" data-ref="cardModal" hidden>
  <div class="gui-sheet gui-sheet-wide gui-panel">
    <header class="gui-sheet-head"><h2>SCORECARD</h2>
      <button type="button" class="gui-icon-btn gui-close" data-act="close-card" aria-label="Close scorecard">${I.close}</button>
    </header>
    <div class="gui-card-scroll" data-ref="cardBody"></div>
  </div>
</div>

<div class="gui-banner" data-ref="banner" role="status" aria-live="polite"></div>
`;

/* ------------------------------------------------------------------ */
/* Controller                                                          */
/* ------------------------------------------------------------------ */

type Modal = 'none' | 'pause' | 'scorecard';
type MenuMode = GameMode | null;

export function createGolfUI(
  container: HTMLElement,
  callbacks: GolfUICallbacks,
  initialState?: Partial<GolfUIState>,
): GolfUIController {
  let s: GolfUIState = { ...createDefaultState(), ...initialState };

  const root = document.createElement('div');
  root.className = 'gui-root';
  root.innerHTML = TEMPLATE;
  container.appendChild(root);

  const r: Record<string, HTMLElement> = {};
  root.querySelectorAll<HTMLElement>('[data-ref]').forEach((el) => (r[el.dataset.ref!] = el));
  const joinInput = r.joinInput as HTMLInputElement;
  const courseSelect = r.courseSelect as HTMLSelectElement;
  const qualityBtns = Array.from(root.querySelectorAll<HTMLElement>('[data-act="quality"]'));
  const unitBtns = Array.from(root.querySelectorAll<HTMLElement>('[data-act="units"]'));
  const muteBtns = Array.from(root.querySelectorAll<HTMLElement>('[data-act="mute"]'));
  const modeBtns = Array.from(root.querySelectorAll<HTMLElement>('[data-act="mode"]'));
  const countBtns = Array.from(root.querySelectorAll<HTMLElement>('[data-act="count"]'));
  const holeBtns = Array.from(root.querySelectorAll<HTMLElement>('[data-act="holes"]'));

  /* ---------- tiny diffing helpers ---------- */
  const last = new Map<string, string>();
  const changed = (key: string, v: string) => {
    if (last.get(key) === v) return false;
    last.set(key, v);
    return true;
  };
  const text = (el: HTMLElement, v: string | number) => {
    const t = String(v);
    if (el.textContent !== t) el.textContent = t;
  };
  const attr = (el: HTMLElement, k: string, v: string) => {
    if (el.getAttribute(k) !== v) el.setAttribute(k, v);
  };
  const show = (el: HTMLElement, on: boolean) => {
    if (el.hidden === on) el.hidden = !on;
  };
  const xform = (key: string, el: HTMLElement, v: string) => {
    if (changed(key, v)) el.style.transform = v;
  };

  /* ---------- local UI state ---------- */
  let modal: Modal = 'none';
  let modalReturn: Modal = 'none';
  let prevBase = '';
  let prevActive = -1;
  const menu = {
    mode: null as MenuMode,
    count: 2,
    holes: 9 as HoleCount,
    courseId: s.courseId ?? 'links_classic',
    setups: [0, 1, 2, 3].map((i) => ({ name: `Player ${i + 1}`, color: SHIRT_COLORS[i] })) as PlayerSetup[],
  };
  const timers = new Set<number>();
  const later = (fn: () => void, ms: number) => {
    const id = window.setTimeout(() => {
      timers.delete(id);
      fn();
    }, ms);
    timers.add(id);
    return id;
  };

  /* ---------- menu ---------- */
  const menuPlayerCount = () => (menu.mode === 'local' ? menu.count : 1);

  function renderPlayerRows() {
    const n = menuPlayerCount();
    const host = r.playerRows;
    host.textContent = '';
    for (let i = 0; i < n; i++) {
      const p = menu.setups[i];
      const row = document.createElement('div');
      row.className = 'gui-prow';
      row.innerHTML =
        `<i class="gui-dot" style="background:${safeColor(p.color)}"></i>` +
        `<input class="gui-name-input" data-act="name" data-i="${i}" maxlength="12" aria-label="Player ${i + 1} name" />` +
        `<div class="gui-swatches">${SHIRT_COLORS.map(
          (c) =>
            `<button type="button" class="gui-sw" data-act="swatch" data-i="${i}" data-c="${c}" style="--c:${c}" aria-label="Shirt color ${c}" aria-pressed="${c === p.color}"></button>`,
        ).join('')}</div>`;
      (row.querySelector('input') as HTMLInputElement).value = p.name;
      host.appendChild(row);
    }
  }

  function renderCourseSelect() {
    const list = s.courses ?? [];
    show(r.courseField, list.length > 0 && menu.mode !== 'online');
    if (list.length === 0) return;
    const key = list.map((c) => c.id).join(',');
    if (changed('courseOpts', key)) {
      courseSelect.innerHTML = list
        .map((c) => `<option value="${esc(c.id)}">${esc(c.name)} (${esc(c.location)})</option>`)
        .join('');
    }
    if (!list.some((c) => c.id === menu.courseId)) menu.courseId = list[0].id;
    if (courseSelect.value !== menu.courseId) courseSelect.value = menu.courseId;
  }

  function renderMenuMode() {
    modeBtns.forEach((b) => attr(b, 'aria-current', String(b.dataset.v === menu.mode)));
    show(r.drawer, menu.mode !== null);
    if (!menu.mode) return;
    show(r.countField, menu.mode === 'local');
    show(r.onlineBox, menu.mode === 'online');
    show(r.startBtn, menu.mode !== 'online');
    renderCourseSelect();
    countBtns.forEach((b) => attr(b, 'aria-pressed', String(Number(b.dataset.v) === menu.count)));
    holeBtns.forEach((b) => attr(b, 'aria-pressed', String(Number(b.dataset.v) === menu.holes)));
    text(r.startBtn, menu.mode === 'local' ? `TEE OFF · ${menu.count} PLAYERS` : 'TEE OFF');
    renderPlayerRows();
  }

  const buildConfig = (mode: GameMode): StartGameConfig => ({
    mode,
    holeCount: menu.holes,
    courseId: menu.courseId,
    players: menu.setups.slice(0, menuPlayerCount()).map((p, i) => ({
      name: p.name.trim() || `Player ${i + 1}`,
      color: p.color,
    })),
    units: s.yardsOrMeters,
    quality: s.quality,
  });

  /* ---------- banners (small queue) ---------- */
  const bannerQueue: { text: string; variant: BannerVariant }[] = [];
  let bannerBusy = false;
  function nextBanner() {
    const b = bannerQueue.shift();
    if (!b) {
      bannerBusy = false;
      return;
    }
    bannerBusy = true;
    const el = r.banner;
    el.textContent = b.text;
    el.dataset.variant = b.variant;
    el.classList.add('is-on');
    later(() => {
      el.classList.remove('is-on');
      later(nextBanner, 220);
    }, 1500);
  }
  function showBanner(t: string, variant: BannerVariant = 'info') {
    if (bannerQueue.length >= 3) bannerQueue.shift();
    bannerQueue.push({ text: t, variant });
    if (!bannerBusy) nextBanner();
  }

  /* ---------- modals ---------- */
  function openModal(m: Modal) {
    if (m === 'scorecard') modalReturn = modal === 'pause' ? 'pause' : 'none';
    if (m === 'pause' && modal !== 'pause') callbacks.onPause?.();
    modal = m;
    render();
  }
  function closeModal() {
    const wasPause = modal === 'pause';
    if (modal === 'scorecard' && modalReturn === 'pause') {
      modal = 'pause';
    } else {
      modal = 'none';
      if (wasPause) callbacks.onResume?.();
    }
    disarmAll();
    render();
  }

  /* ---------- two-tap confirm (restart / exit) ---------- */
  function disarm(btn: HTMLElement) {
    if (btn.dataset.armed) {
      delete btn.dataset.armed;
      btn.textContent = btn.dataset.label || '';
    }
  }
  function disarmAll() {
    root.querySelectorAll<HTMLElement>('[data-armed]').forEach(disarm);
  }
  function confirmTap(btn: HTMLElement, run: () => void) {
    if (btn.dataset.armed) {
      disarm(btn);
      run();
      return;
    }
    btn.dataset.armed = '1';
    btn.textContent = 'TAP AGAIN TO CONFIRM';
    later(() => disarm(btn), 2500);
  }

  /* ---------- swing input ---------- */
  const baseScreen = () => (s.screen === 'paused' || s.screen === 'scorecard' ? 'game' : s.screen);
  const effectiveModal = (): Modal =>
    s.screen === 'paused' ? 'pause' : s.screen === 'scorecard' ? 'scorecard' : modal;
  const canSwing = () =>
    baseScreen() === 'game' && effectiveModal() === 'none' && s.swingPhase !== 'flight' && !s.waitingFor;
  const canAdjust = () => canSwing() && (s.swingPhase === 'idle' || s.swingPhase === 'putting');

  function swing() {
    if (canSwing()) callbacks.onSwingAction();
  }
  function stepClub(d: number) {
    if (!canAdjust() || !s.clubs.length) return;
    const n = s.clubs.length;
    callbacks.onClubChange((s.clubIndex + d + n) % n);
  }

  async function copyCode() {
    const code = s.roomCode || '';
    let ok = false;
    try {
      await navigator.clipboard.writeText(code);
      ok = true;
    } catch {
      const ta = document.createElement('textarea');
      ta.value = code;
      ta.style.cssText = 'position:fixed;opacity:0';
      document.body.appendChild(ta);
      ta.select();
      try {
        ok = document.execCommand('copy');
      } catch {
        ok = false;
      }
      ta.remove();
    }
    text(r.copyLabel, ok ? 'COPIED!' : code);
    later(() => text(r.copyLabel, 'COPY'), 1600);
  }

  /* ---------- event wiring ---------- */
  function onClick(e: MouseEvent) {
    const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-act]');
    if (!btn || !root.contains(btn)) return;
    const v = btn.dataset.v || '';
    switch (btn.dataset.act) {
      case 'mode':
        menu.mode = menu.mode === v ? null : (v as GameMode);
        if (menu.mode === 'local' && menu.count < 2) menu.count = 2;
        renderMenuMode();
        break;
      case 'count':
        menu.count = Number(v);
        renderMenuMode();
        break;
      case 'holes':
        menu.holes = Number(v) as HoleCount;
        holeBtns.forEach((b) => attr(b, 'aria-pressed', String(Number(b.dataset.v) === menu.holes)));
        break;
      case 'swatch': {
        const i = Number(btn.dataset.i);
        menu.setups[i].color = btn.dataset.c!;
        const row = btn.closest('.gui-prow') as HTMLElement;
        row.querySelectorAll<HTMLElement>('.gui-sw').forEach((sw) => attr(sw, 'aria-pressed', String(sw === btn)));
        (row.querySelector('.gui-dot') as HTMLElement).style.background = safeColor(btn.dataset.c!);
        break;
      }
      case 'start':
        if (menu.mode && menu.mode !== 'online') callbacks.onStartGame(buildConfig(menu.mode));
        break;
      case 'create':
        callbacks.onCreateRoom(buildConfig('online'));
        break;
      case 'join': {
        const code = joinInput.value.toUpperCase().replace(/[^A-Z]/g, '');
        if (code.length === 4) {
          joinInput.removeAttribute('aria-invalid');
          callbacks.onJoinRoom(code, buildConfig('online').players[0]);
        } else {
          joinInput.setAttribute('aria-invalid', 'true');
          showBanner('ENTER A 4-LETTER CODE', 'hazard');
        }
        break;
      }
      case 'quality':
        callbacks.onQualityChange(v as Quality);
        break;
      case 'units':
        callbacks.onUnitsChange?.(v as Units);
        break;
      case 'mute':
        callbacks.onToggleMute();
        break;
      case 'club-prev':
        stepClub(-1);
        break;
      case 'club-next':
        stepClub(1);
        break;
      case 'cam':
        callbacks.onToggleCamera();
        break;
      case 'card':
        openModal('scorecard');
        break;
      case 'close-card':
        closeModal();
        break;
      case 'pause':
        openModal('pause');
        break;
      case 'resume':
        closeModal();
        break;
      case 'restart':
        confirmTap(btn, () => {
          modal = 'none';
          render();
          callbacks.onResume?.();
          callbacks.onRestartHole();
        });
        break;
      case 'quit-confirm':
        confirmTap(btn, () => {
          modal = 'none';
          callbacks.onQuitToMenu();
        });
        break;
      case 'quit':
        modal = 'none';
        callbacks.onQuitToMenu();
        break;
      case 'copy':
        void copyCode();
        break;
      case 'lobby-start':
        callbacks.onStartGame({
          ...buildConfig('online'),
          players: s.players.map((p) => ({ name: p.name, color: p.color })),
        });
        break;
      case 'rematch':
        modal = 'none';
        callbacks.onRematch();
        break;
    }
  }

  function onInput(e: Event) {
    const el = e.target as HTMLInputElement | HTMLSelectElement;
    if (el.dataset.act === 'name') {
      menu.setups[Number(el.dataset.i)].name = el.value;
    } else if (el.dataset.act === 'course') {
      menu.courseId = el.value;
    } else if (el.dataset.act === 'code') {
      const clean = el.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
      if (clean !== el.value) el.value = clean;
      el.removeAttribute('aria-invalid');
    }
  }

  // Swing fires on pointerdown for tight timing (no 300ms click delay).
  function onSwingDown(e: PointerEvent) {
    if (e.button !== 0) return;
    e.preventDefault();
    swing();
  }
  function onSwingClick(e: MouseEvent) {
    if (e.detail === 0) swing(); // keyboard activation (Enter) only
  }

  function onKey(e: KeyboardEvent) {
    const t = e.target as HTMLElement;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
    const base = baseScreen();
    if (e.code === 'Space') {
      if (base === 'game') e.preventDefault();
      if (!e.repeat) swing();
    } else if (e.code === 'Escape') {
      if (effectiveModal() !== 'none') closeModal();
      else if (base === 'game') openModal('pause');
    } else if (base === 'game' && effectiveModal() === 'none') {
      if (e.code === 'ArrowLeft' || e.code === 'KeyQ') stepClub(-1);
      else if (e.code === 'ArrowRight' || e.code === 'KeyE') stepClub(1);
      else if (e.code === 'KeyC') callbacks.onToggleCamera();
    }
  }

  /* spin pad drag */
  let spinRect: DOMRect | null = null;
  let localSpin = { x: s.spinX, y: s.spinY };
  function spinFromEvent(e: PointerEvent) {
    if (!spinRect) return;
    let x = (e.clientX - (spinRect.left + spinRect.width / 2)) / (spinRect.width / 2);
    let y = (e.clientY - (spinRect.top + spinRect.height / 2)) / (spinRect.height / 2);
    const m = Math.hypot(x, y);
    if (m > 1) {
      x /= m;
      y /= m;
    }
    if (m < 0.18) x = y = 0; // easy re-center
    x = Math.round(x * 20) / 20;
    y = Math.round(y * 20) / 20;
    if (x === localSpin.x && y === localSpin.y) return;
    localSpin = { x, y };
    paintSpin(x, y);
    callbacks.onSpinChange(x, y);
  }
  function paintSpin(x: number, y: number) {
    // ball is 44px, dot 12px → max offset 16px from center
    xform('spin', r.spinDot, `translate(${(x * 16).toFixed(1)}px, ${(y * 16).toFixed(1)}px)`);
  }
  function onSpinDown(e: PointerEvent) {
    if (!canAdjust()) return;
    e.preventDefault();
    r.spinBall.setPointerCapture(e.pointerId);
    spinRect = r.spinBall.getBoundingClientRect();
    spinFromEvent(e);
  }
  function onSpinMove(e: PointerEvent) {
    if (spinRect) spinFromEvent(e);
  }
  function onSpinUp() {
    spinRect = null;
  }
  function onSpinKey(e: KeyboardEvent) {
    const d: Record<string, [number, number]> = { ArrowUp: [0, -0.25], ArrowDown: [0, 0.25], ArrowLeft: [-0.25, 0], ArrowRight: [0.25, 0] };
    const step = d[e.key];
    if (!step || !canAdjust()) return;
    e.preventDefault();
    e.stopPropagation();
    const x = clamp(localSpin.x + step[0], -1, 1);
    const y = clamp(localSpin.y + step[1], -1, 1);
    localSpin = { x, y };
    paintSpin(x, y);
    callbacks.onSpinChange(x, y);
  }

  root.addEventListener('click', onClick);
  root.addEventListener('input', onInput);
  root.addEventListener('change', onInput);
  r.swingBtn.addEventListener('pointerdown', onSwingDown);
  r.swingBtn.addEventListener('click', onSwingClick);
  r.spinBall.addEventListener('pointerdown', onSpinDown);
  r.spinBall.addEventListener('pointermove', onSpinMove);
  r.spinBall.addEventListener('pointerup', onSpinUp);
  r.spinBall.addEventListener('pointercancel', onSpinUp);
  r.spinBall.addEventListener('keydown', onSpinKey);
  window.addEventListener('keydown', onKey);

  /* ------------------------------------------------------------------ */
  /* Render                                                              */
  /* ------------------------------------------------------------------ */

  const holeCount = () => s.holeCount ?? s.pars?.length ?? Math.max(1, ...s.players.map((p) => p.strokes.length));
  const parsFor = () => {
    const n = holeCount();
    const out: number[] = [];
    for (let i = 0; i < n; i++) out.push(s.pars?.[i] ?? (i === s.hole - 1 ? s.par : 4));
    return out;
  };

  function renderSettings() {
    qualityBtns.forEach((b) => attr(b, 'aria-pressed', String(b.dataset.v === s.quality)));
    unitBtns.forEach((b) => attr(b, 'aria-pressed', String(b.dataset.v === s.yardsOrMeters)));
    muteBtns.forEach((b) => {
      attr(b, 'aria-pressed', String(!s.muted));
      const lbl = b.querySelector<HTMLElement>('.gui-mute-label');
      if (lbl) text(lbl, s.muted ? 'OFF' : 'ON');
    });
    if (root.dataset.quality !== s.quality) root.dataset.quality = s.quality;
  }

  function renderMenu() {
    text(r.titleMain, s.title ?? 'LINKS TOUR');
    text(r.titleSub, s.subtitle ?? '2001');
    if (menu.mode) renderCourseSelect();
  }

  function renderHud() {
    const p = s.players[s.activePlayerIndex];
    const pars = parsFor();
    show(r.eventRow, !!s.tournamentLabel);
    if (s.tournamentLabel) text(r.eventRow, s.tournamentLabel);
    text(r.hole, s.hole);
    text(r.par, s.par);
    text(r.shot, s.shot ?? 1);
    text(r.pName, p?.name ?? 'Player');
    if (p && changed('pDot', p.color)) r.pDot.style.background = safeColor(p.color);
    const tp = p ? playerToPar(p, pars) : 0;
    text(r.score, formatToPar(tp));
    attr(r.score, 'data-sign', tp < 0 ? 'under' : tp > 0 ? 'over' : 'even');

    const [d, u] = formatDistance(s.distanceToPin, s.yardsOrMeters, s.lie);
    text(r.dist, d);
    text(r.distUnit, u);
    text(r.lie, s.lie);
    attr(r.lie, 'data-lie', s.lie);

    show(r.roomRow, !!s.roomCode && s.mode === 'online');
    if (s.roomCode) text(r.roomCodeHud, s.roomCode);

    xform('wind', r.windArrow, `rotate(${Math.round(s.windAngleDeg)}deg)`);
    text(r.windMph, Math.round(s.windMph));
    attr(r.windBox, 'aria-label', `Wind ${Math.round(s.windMph)} miles per hour`);
    attr(r.camBtn, 'aria-pressed', String(s.cameraMode === 'overhead'));

    const club = s.clubs[s.clubIndex];
    if (club) {
      text(r.clubId, club.id);
      text(r.clubDist, s.yardsOrMeters === 'yd' ? `${club.maxYards} YD` : `${Math.round(club.maxYards * YD_TO_M)} M`);
    }

    if (!spinRect && (s.spinX !== localSpin.x || s.spinY !== localSpin.y)) localSpin = { x: s.spinX, y: s.spinY };
    paintSpin(localSpin.x, localSpin.y);

    // waiting (online)
    show(r.waiting, !!s.waitingFor);
    if (s.waitingFor) text(r.waitingText, `WAITING FOR ${s.waitingFor.toUpperCase()}…`);

    const phase = s.swingPhase;
    attr(r.hud, 'data-phase', phase);
    attr(r.hud, 'data-locked', String(!canAdjust()));
    renderMeter(phase);

    const label =
      s.waitingFor ? 'WAIT' :
      phase === 'power' ? 'SET' :
      phase === 'accuracy' ? 'SNAP' :
      phase === 'flight' ? '···' :
      phase === 'putting' ? 'PUTT' : 'SWING';
    text(r.swingLabel, label);
    const disabled = !canSwing();
    if ((r.swingBtn as HTMLButtonElement).disabled !== disabled) (r.swingBtn as HTMLButtonElement).disabled = disabled;
  }

  function renderMeter(phase: SwingPhase) {
    const pos = (x: number) => `translateX(${meterPct(x).toFixed(2)}%)`;
    xform('trkTarget', r.trkTarget, pos(clamp(s.targetPower, 0, 1)));

    let marker: number | null = 0;
    let fill = 0;
    let powerLock: number | null = null;
    let accLock: number | null = null;
    let label = phase === 'putting' ? 'PUTT · TAP TO START' : 'TAP TO SWING';
    let read = `TARGET ${Math.round(clamp(s.targetPower, 0, 1) * 100)}%`;

    if (phase === 'power') {
      marker = s.swingPower;
      fill = s.swingPower;
      label = 'POWER';
      read = `${Math.round(s.swingPower * 100)}%`;
    } else if (phase === 'accuracy') {
      marker = s.swingAccuracy;
      fill = s.swingPower;
      powerLock = s.swingPower;
      label = 'ACCURACY';
      read = `${Math.round(s.swingPower * 100)}%`;
    } else if (phase === 'flight') {
      marker = null;
      fill = s.swingPower;
      powerLock = s.swingPower;
      accLock = s.swingAccuracy;
      const a = s.swingAccuracy;
      label = Math.abs(a) <= SWEET ? 'PERFECT' : a < 0 ? 'HOOK' : 'SLICE';
      read = `${Math.round(s.swingPower * 100)}%`;
    }

    show(r.trkMarker, marker !== null);
    if (marker !== null) xform('trkMarker', r.trkMarker, pos(marker));
    show(r.trkPower, powerLock !== null);
    if (powerLock !== null) xform('trkPower', r.trkPower, pos(powerLock));
    show(r.trkAcc, accLock !== null);
    if (accLock !== null) xform('trkAcc', r.trkAcc, pos(accLock));
    xform('fill', r.meterFill, `scaleX(${(clamp(fill, 0, M_MAX) / M_MAX).toFixed(4)})`);
    attr(r.meter, 'data-over', String(fill > 1));
    attr(r.meter, 'data-result', phase === 'flight' ? (Math.abs(s.swingAccuracy) <= SWEET ? 'perfect' : 'miss') : '');
    text(r.meterLabel, label);
    text(r.meterRead, read);
  }

  function scoreClass(st: number | null, par: number) {
    if (st == null) return '';
    const d = st - par;
    return d <= -2 ? 'sc-eagle' : d === -1 ? 'sc-birdie' : d === 1 ? 'sc-bogey' : d >= 2 ? 'sc-double' : 'sc-par';
  }

  function renderScorecard() {
    const pars = parsFor();
    const n = pars.length;
    const key = JSON.stringify([s.players.map((p) => [p.name, p.color, p.strokes]), pars, s.hole, baseScreen()]);
    if (!changed('card', key)) return;
    const split = n === 18;
    const cur = baseScreen() === 'game' ? s.hole - 1 : -1;
    const cols: { kind: 'hole' | 'out' | 'in' | 'tot'; i?: number; from?: number; to?: number }[] = [];
    for (let i = 0; i < n; i++) {
      cols.push({ kind: 'hole', i });
      if (split && i === 8) cols.push({ kind: 'out', from: 0, to: 9 });
      if (split && i === 17) cols.push({ kind: 'in', from: 9, to: 18 });
    }
    cols.push({ kind: 'tot', from: 0, to: n });

    const head = cols
      .map((c) => {
        if (c.kind === 'hole') return `<th class="${c.i === cur ? 'is-cur' : ''}">${c.i! + 1}</th>`;
        return `<th class="sc-sum">${c.kind === 'out' ? 'OUT' : c.kind === 'in' ? 'IN' : 'TOT'}</th>`;
      })
      .join('');
    const parRow = cols
      .map((c) =>
        c.kind === 'hole'
          ? `<td class="${c.i === cur ? 'is-cur' : ''}">${pars[c.i!]}</td>`
          : `<td class="sc-sum">${sumPars(pars, c.from!, c.to!)}</td>`,
      )
      .join('');
    const rows = s.players
      .map((p) => {
        const tp = playerToPar(p, pars);
        const cells = cols
          .map((c) => {
            if (c.kind === 'hole') {
              const st = p.strokes[c.i!] ?? null;
              return `<td class="${c.i === cur ? 'is-cur' : ''}"><span class="${scoreClass(st, pars[c.i!])}">${st ?? ''}</span></td>`;
            }
            const played = p.strokes.slice(c.from, c.to).some((x) => x != null);
            return `<td class="sc-sum">${played ? totalStrokes(p, c.from, c.to) : ''}</td>`;
          })
          .join('');
        return `<tr><th class="sc-name"><i class="gui-dot" style="background:${safeColor(p.color)}"></i>${esc(p.name)}</th>${cells}<td class="sc-topar" data-sign="${tp < 0 ? 'under' : tp > 0 ? 'over' : 'even'}">${formatToPar(tp)}</td></tr>`;
      })
      .join('');

    r.cardBody.innerHTML = `
      <table class="gui-card">
        <thead><tr><th class="sc-name">HOLE</th>${head}<th class="sc-topar">+/−</th></tr></thead>
        <tbody>
          <tr class="sc-par"><th class="sc-name">PAR</th>${parRow}<td class="sc-topar"></td></tr>
          ${rows || `<tr><th class="sc-name">—</th><td colspan="${cols.length + 1}">No players yet</td></tr>`}
        </tbody>
      </table>
      <p class="gui-card-legend"><span class="sc-birdie">3</span> birdie <span class="sc-eagle">2</span> eagle <span class="sc-bogey">5</span> bogey <span class="sc-double">6</span> double+</p>`;
  }

  function renderLobby() {
    const code = s.roomCode || '----';
    if (changed('lobbyCode', code)) {
      r.lobbyCode.innerHTML = code
        .split('')
        .map((ch) => `<span>${esc(ch)}</span>`)
        .join('');
    }
    const key = JSON.stringify([s.players.map((p) => [p.name, p.color, p.isHost, p.isLocal, p.connected]), s.isHost]);
    if (changed('lobbyList', key)) {
      const items = s.players.map(
        (p) => `<li>
          <i class="gui-dot" style="background:${safeColor(p.color)}"></i>
          <span class="gui-lobby-name">${esc(p.name)}${p.isLocal ? ' <em>(YOU)</em>' : ''}</span>
          ${p.isHost ? '<span class="gui-tag">HOST</span>' : ''}
          <span class="gui-tag ${p.connected === false ? 'is-off' : 'is-on'}">${p.connected === false ? 'JOINING…' : 'READY'}</span>
        </li>`,
      );
      for (let i = s.players.length; i < 4; i++) items.push(`<li class="is-empty"><i class="gui-dot"></i><span class="gui-lobby-name">Open slot</span></li>`);
      r.lobbyList.innerHTML = items.join('');
    }
    show(r.lobbyStart, !!s.isHost);
    const ready = s.players.filter((p) => p.connected !== false).length;
    (r.lobbyStart as HTMLButtonElement).disabled = ready < 1;
    text(r.lobbyStart, `START ROUND · ${ready}P`);
    text(r.lobbyStatus, s.isHost ? 'Share the code with friends. Start when everyone is in.' : 'Waiting for the host to start the round…');
  }

  function renderResults() {
    const pars = parsFor();
    const key = JSON.stringify([s.players.map((p) => [p.name, p.color, p.strokes]), pars]);
    if (!changed('results', key)) return;
    text(r.resultsSub, `${pars.length} HOLES · PAR ${sumPars(pars, 0, pars.length)}`);
    const ranked = s.players
      .map((p) => ({ p, tp: playerToPar(p, pars), tot: totalStrokes(p) }))
      .sort((a, b) => a.tp - b.tp || a.tot - b.tot);
    r.board.innerHTML = ranked
      .map((row, i) => {
        const tied = ranked.filter((x) => x.tp === row.tp).length > 1;
        const pos = ranked.findIndex((x) => x.tp === row.tp) + 1;
        return `<li class="${i === 0 ? 'is-leader' : ''}">
          <span class="gui-pos">${tied ? 'T' : ''}${pos}</span>
          <i class="gui-dot" style="background:${safeColor(row.p.color)}"></i>
          <span class="gui-board-name">${esc(row.p.name)}</span>
          <span class="gui-board-tot">${row.tot}</span>
          <b class="gui-board-par" data-sign="${row.tp < 0 ? 'under' : row.tp > 0 ? 'over' : 'even'}">${formatToPar(row.tp)}</b>
        </li>`;
      })
      .join('');
  }

  function render() {
    const base = baseScreen();
    if (base !== prevBase) {
      // leaving a screen resets local modals (scorecard may stay open over results)
      if (prevBase === 'game' || base === 'menu' || base === 'lobby') modal = 'none';
      if (base === 'menu') renderMenuMode();
      if (base !== 'game') prevActive = -1;
      disarmAll();
      prevBase = base;
    }
    const m = effectiveModal();

    show(r.menu, base === 'menu');
    show(r.hud, base === 'game');
    show(r.lobby, base === 'lobby');
    show(r.results, base === 'results');
    show(r.pauseModal, m === 'pause' && base === 'game');
    show(r.cardModal, m === 'scorecard');

    renderSettings();
    if (base === 'menu') renderMenu();
    if (base === 'game') renderHud();
    if (base === 'lobby') renderLobby();
    if (base === 'results') renderResults();
    if (m === 'scorecard') renderScorecard();

    // Pass & play / online: announce whose turn it is.
    if (base === 'game' && s.players.length > 1 && s.activePlayerIndex !== prevActive) {
      const p = s.players[s.activePlayerIndex];
      if (p) showBanner(`${p.name.toUpperCase()} — YOU'RE UP`, 'info');
    }
    if (base === 'game') prevActive = s.activePlayerIndex;
  }

  render();

  return {
    update(next: Partial<GolfUIState>) {
      s = { ...s, ...next };
      render();
    },
    showBanner,
    destroy() {
      timers.forEach((id) => clearTimeout(id));
      timers.clear();
      root.removeEventListener('click', onClick);
      root.removeEventListener('input', onInput);
      root.removeEventListener('change', onInput);
      window.removeEventListener('keydown', onKey);
      root.remove();
    },
  };
}
