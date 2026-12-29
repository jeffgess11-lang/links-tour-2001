/**
 * golfUI.demo.ts — standalone preview of every screen, no 3D engine needed.
 *
 *   import './golfUI.css';
 *   import { demo } from './golfUI.demo';
 *   demo(document.getElementById('ui')!);
 *
 * Includes a fake swing state machine (3-click meter), fake shot results,
 * pass-&-play turn rotation, a simulated online room, and a DEMO jump menu.
 */
import {
  createGolfUI,
  createDefaultState,
  type GolfUIState,
  type GolfUIController,
  type GolfPlayer,
  type GolfUICallbacks,
  type Lie,
  type StartGameConfig,
} from './golfUI';

const COURSE_PARS = [4, 3, 5, 4, 4, 3, 4, 5, 4, 4, 5, 3, 4, 4, 5, 3, 4, 4];
const COURSE_YARDS = [412, 168, 532, 388, 441, 182, 402, 551, 425, 395, 510, 155, 430, 376, 545, 201, 418, 460];

export function demo(container: HTMLElement, canvas?: HTMLCanvasElement): GolfUIController {
  paintFakeCourse(canvas, container);

  let s: GolfUIState = { ...createDefaultState(), title: 'LINKS TOUR', subtitle: '2001' };
  let ui: GolfUIController;
  const timers = new Set<number>();
  let raf = 0;
  let lastT = 0;
  let holeStrokes = 0;

  const set = (p: Partial<GolfUIState>) => {
    s = { ...s, ...p };
    ui.update(s);
  };
  const later = (fn: () => void, ms: number) => {
    const id = window.setTimeout(() => {
      timers.delete(id);
      fn();
    }, ms);
    timers.add(id);
  };
  const stopAll = () => {
    cancelAnimationFrame(raf);
    timers.forEach(clearTimeout);
    timers.clear();
  };
  const rand = (a: number, b: number) => a + Math.random() * (b - a);

  /* ---------------- course flow ---------------- */
  function pickClub(dist: number, lie: Lie) {
    const pt = s.clubs.findIndex((c) => c.id === 'PT');
    if (lie === 'GREEN') return pt;
    for (let i = pt - 1; i >= 0; i--) if (s.clubs[i].maxYards >= dist) return i;
    return 0;
  }
  function setupShot(dist: number, lie: Lie) {
    const clubIndex = pickClub(dist, lie);
    set({
      distanceToPin: dist,
      lie,
      clubIndex,
      targetPower: Math.min(1, dist / s.clubs[clubIndex].maxYards),
      swingPhase: lie === 'GREEN' ? 'putting' : 'idle',
      swingPower: 0,
      swingAccuracy: 0,
      shot: holeStrokes + 1,
      spinX: 0,
      spinY: 0,
    });
  }

  function startHole(hole: number, player: number) {
    holeStrokes = 0;
    const p = s.players[player];
    const remote = s.mode === 'online' && p && !p.isLocal;
    set({
      screen: 'game',
      hole,
      par: s.pars![hole - 1],
      activePlayerIndex: player,
      windMph: Math.round(rand(0, 18)),
      windAngleDeg: Math.round(rand(0, 360)),
      waitingFor: remote ? p.name : null,
    });
    setupShot(COURSE_YARDS[hole - 1], 'TEE');
    if (remote) later(() => holeOut(s.par + Math.round(rand(-1, 1.4))), 3000); // simulate the other player
  }

  function holeOut(strokes: number) {
    const players = s.players.map((p, i) =>
      i === s.activePlayerIndex ? { ...p, strokes: p.strokes.map((v, h) => (h === s.hole - 1 ? strokes : v)) } : p,
    );
    set({ players, swingPhase: 'flight', distanceToPin: 0 });
    const d = strokes - s.par;
    const name =
      strokes === 1 ? 'HOLE IN ONE!' : d <= -3 ? 'ALBATROSS!' : d === -2 ? 'EAGLE!' : d === -1 ? 'BIRDIE' : d === 0 ? 'PAR' : d === 1 ? 'BOGEY' : d === 2 ? 'DOUBLE BOGEY' : `+${d}`;
    ui.showBanner(name, d < 0 ? 'good' : d > 1 ? 'hazard' : 'info');
    later(() => {
      const next = s.activePlayerIndex + 1;
      if (next < s.players.length) startHole(s.hole, next);
      else if (s.hole < (s.holeCount ?? 9)) startHole(s.hole + 1, 0);
      else set({ screen: 'results', waitingFor: null });
    }, 1900);
  }

  function resolveShot() {
    holeStrokes++;
    const pw = s.swingPower;
    const acc = s.swingAccuracy;
    const err = Math.abs(acc);
    const dist = s.distanceToPin;

    if (holeStrokes >= s.par + 5) return holeOut(holeStrokes); // pick up

    if (s.lie === 'GREEN') {
      const miss = Math.abs(pw - s.targetPower);
      if ((miss < 0.12 && err < 0.07) || dist < 1) return holeOut(holeStrokes);
      return setupShot(Math.max(0.6, Math.min(dist * 0.8, dist * (miss * 2.5 + err * 4))), 'GREEN');
    }

    const club = s.clubs[s.clubIndex];
    const carry = club.maxYards * Math.min(pw, 1.1) * (1 - Math.min(0.35, err * 1.6));
    if (err > 0.1 && Math.random() < 0.4) {
      holeStrokes++; // penalty stroke
      const ob = pw > 1.0;
      ui.showBanner(ob ? 'OUT OF BOUNDS' : 'WATER HAZARD', 'hazard');
      return setupShot(ob ? dist : Math.max(40, dist - carry * 0.6), ob ? s.lie : 'ROUGH');
    }
    const remaining = Math.abs(dist - carry) + err * 50;
    if (remaining < 2) return holeOut(holeStrokes);
    if (err <= 0.03 && Math.abs(pw - s.targetPower) < 0.07) ui.showBanner('GREAT SHOT!', 'good');
    const lie: Lie = remaining < 28 ? 'GREEN' : err < 0.045 ? 'FAIRWAY' : err < 0.09 ? 'ROUGH' : 'SAND';
    setupShot(Math.round(remaining * 10) / 10, lie);
  }

  /* ---------------- 3-click swing meter ---------------- */
  function loop(now: number) {
    const dt = Math.min(0.05, (now - lastT) / 1000);
    lastT = now;
    if (s.swingPhase === 'power') {
      const p = s.swingPower + dt * 0.95;
      if (p >= 1.1) {
        set({ swingPower: 1.1, swingPhase: 'accuracy', swingAccuracy: 1.1 });
      } else set({ swingPower: p });
    } else if (s.swingPhase === 'accuracy') {
      const a = s.swingAccuracy - dt * 1.5;
      if (a <= -0.2) return strike(-0.2);
      set({ swingAccuracy: a });
    } else return;
    raf = requestAnimationFrame(loop);
  }
  function strike(acc = s.swingAccuracy) {
    cancelAnimationFrame(raf);
    set({ swingPhase: 'flight', swingAccuracy: acc });
    later(resolveShot, 1300);
  }

  /* ---------------- callbacks ---------------- */
  const makePlayers = (cfg: StartGameConfig): GolfPlayer[] =>
    cfg.players.map((p, i) => ({ id: `p${i}`, name: p.name, color: p.color, strokes: Array(cfg.holeCount).fill(null), isLocal: true }));

  const callbacks: GolfUICallbacks = {
    onStartGame(cfg) {
      stopAll();
      const players =
        cfg.mode === 'online' && s.players.length
          ? s.players.map((p) => ({ ...p, connected: true, strokes: Array(s.holeCount ?? cfg.holeCount).fill(null) }))
          : makePlayers(cfg);
      const holeCount = cfg.mode === 'online' && s.holeCount ? s.holeCount : cfg.holeCount;
      set({ players, mode: cfg.mode, holeCount, pars: COURSE_PARS.slice(0, holeCount), roomCode: cfg.mode === 'online' ? s.roomCode : null });
      startHole(1, 0);
    },
    onSwingAction() {
      switch (s.swingPhase) {
        case 'idle':
        case 'putting':
          set({ swingPhase: 'power', swingPower: 0, swingAccuracy: 0 });
          lastT = performance.now();
          raf = requestAnimationFrame(loop);
          break;
        case 'power':
          set({ swingPhase: 'accuracy', swingAccuracy: s.swingPower });
          break;
        case 'accuracy':
          strike();
          break;
      }
    },
    onClubChange(i) {
      set({ clubIndex: i, targetPower: Math.min(1, s.distanceToPin / s.clubs[i].maxYards) });
    },
    onSpinChange(x, y) {
      s = { ...s, spinX: x, spinY: y }; // no re-render needed; UI painted it already
    },
    onToggleCamera() {
      set({ cameraMode: s.cameraMode === 'follow' ? 'overhead' : 'follow' });
    },
    onToggleMute() {
      set({ muted: !s.muted });
    },
    onQualityChange(q) {
      set({ quality: q });
    },
    onUnitsChange(u) {
      set({ yardsOrMeters: u });
    },
    onRestartHole() {
      stopAll();
      startHole(s.hole, s.activePlayerIndex);
    },
    onQuitToMenu() {
      stopAll();
      set({ screen: 'menu', roomCode: null, waitingFor: null, swingPhase: 'idle' });
    },
    onCreateRoom(cfg) {
      stopAll();
      const code = randomCode();
      set({
        screen: 'lobby',
        mode: 'online',
        roomCode: code,
        isHost: true,
        holeCount: cfg.holeCount,
        pars: COURSE_PARS.slice(0, cfg.holeCount),
        players: [{ id: 'me', name: cfg.players[0].name, color: cfg.players[0].color, strokes: [], isHost: true, isLocal: true }],
      });
      later(() => set({ players: [...s.players, { id: 'r1', name: 'Birdie_Bob', color: '#1f5fd1', strokes: [], connected: false }] }), 1200);
      later(() => set({ players: s.players.map((p) => ({ ...p, connected: true })) }), 2600);
    },
    onJoinRoom(code, me) {
      stopAll();
      set({
        screen: 'lobby',
        mode: 'online',
        roomCode: code,
        isHost: false,
        holeCount: 3,
        pars: COURSE_PARS.slice(0, 3),
        players: [
          { id: 'h', name: 'Host_Hank', color: '#2e9e44', strokes: [], isHost: true },
          { id: 'me', name: me.name, color: me.color, strokes: [], isLocal: true },
        ],
      });
      later(() => callbacks.onStartGame({ mode: 'online', holeCount: 3, players: [], units: s.yardsOrMeters, quality: s.quality }), 3500);
    },
    onRematch() {
      stopAll();
      set({ players: s.players.map((p) => ({ ...p, strokes: p.strokes.map(() => null) })) });
      startHole(1, 0);
    },
    onPause() {
      cancelAnimationFrame(raf);
    },
    onResume() {
      if (s.swingPhase === 'power' || s.swingPhase === 'accuracy') {
        lastT = performance.now();
        raf = requestAnimationFrame(loop);
      }
    },
  };

  ui = createGolfUI(container, callbacks, s);
  mountJumpMenu(container, {
    Menu: () => callbacks.onQuitToMenu(),
    'HUD · tee': () => {
      stopAll();
      set(sampleRound(3, 9, 4));
      startHole(5, 1);
    },
    'HUD · putt': () => {
      stopAll();
      set({ ...sampleRound(1, 9, 2), screen: 'game', hole: 3, par: 5, lie: 'GREEN', distanceToPin: 6.7, clubIndex: 11, swingPhase: 'putting', targetPower: 0.22, shot: 3 });
    },
    'HUD · flight': () => {
      stopAll();
      set({ ...sampleRound(2, 9, 6), screen: 'game', hole: 7, par: 4, lie: 'FAIRWAY', distanceToPin: 152, clubIndex: 7, swingPhase: 'flight', swingPower: 0.93, swingAccuracy: -0.05, targetPower: 0.98 });
    },
    'Online · wait': () => {
      stopAll();
      const r = sampleRound(2, 9, 3);
      r.players![1] = { ...r.players![1], isLocal: false };
      r.players![0] = { ...r.players![0], isLocal: true, isHost: true };
      set({ ...r, screen: 'game', mode: 'online', roomCode: 'GOLF', activePlayerIndex: 1, waitingFor: r.players![1].name, swingPhase: 'idle' });
    },
    'Lobby · host': () => callbacks.onCreateRoom({ mode: 'online', holeCount: 9, players: [{ name: 'You', color: '#d62828' }], units: 'yd', quality: s.quality }),
    'Lobby · guest': () => {
      stopAll();
      set({ screen: 'lobby', mode: 'online', roomCode: 'PUTT', isHost: false, players: [
        { id: 'h', name: 'Host_Hank', color: '#2e9e44', strokes: [], isHost: true },
        { id: 'me', name: 'You', color: '#d62828', strokes: [], isLocal: true },
        { id: 'x', name: 'Sandy', color: '#f2c014', strokes: [], connected: false },
      ] });
    },
    Scorecard: () => {
      stopAll();
      set({ ...sampleRound(4, 18, 12), screen: 'scorecard', hole: 13, par: 3 });
    },
    Pause: () => {
      stopAll();
      set({ ...sampleRound(2, 9, 4), screen: 'game', hole: 5 });
      set({ screen: 'paused' });
    },
    Results: () => {
      stopAll();
      set({ ...sampleRound(4, 18, 18), screen: 'results' });
    },
    'Banner · good': () => ui.showBanner('BIRDIE', 'good'),
    'Banner · hazard': () => ui.showBanner('WATER HAZARD', 'hazard'),
    'Banner · info': () => ui.showBanner('PAR', 'info'),
  });

  return ui;
}

/* ---------------- demo data ---------------- */
function sampleRound(nPlayers: number, holeCount: number, played: number): Partial<GolfUIState> {
  const names = ['Jeff', 'Sandy', 'Chip', 'Bogey Bill'];
  const colors = ['#d62828', '#1f5fd1', '#f2c014', '#1b1b1b'];
  const pars = COURSE_PARS.slice(0, holeCount);
  const players: GolfPlayer[] = names.slice(0, nPlayers).map((name, i) => ({
    id: `p${i}`,
    name,
    color: colors[i],
    isLocal: true,
    strokes: pars.map((par, h) => (h < played ? Math.max(1, par + [-1, 0, 0, 0, 1, 1, 2][Math.floor(Math.random() * 7)]) : null)),
  }));
  return { players, pars, holeCount, mode: nPlayers > 1 ? 'local' : 'quick', activePlayerIndex: 0, roomCode: null, waitingFor: null };
}

function randomCode() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  return Array.from({ length: 4 }, () => A[Math.floor(Math.random() * A.length)]).join('');
}

/** Static stand-in for the 3D scene (sky, treeline, fairway). Drawn once. */
function paintFakeCourse(canvas: HTMLCanvasElement | undefined, container: HTMLElement) {
  if (!canvas) {
    canvas = document.createElement('canvas');
    canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%';
    container.parentElement?.insertBefore(canvas, container);
  }
  const draw = () => {
    const c = canvas!;
    const w = (c.width = Math.round(c.clientWidth * Math.min(devicePixelRatio, 1.5)));
    const h = (c.height = Math.round(c.clientHeight * Math.min(devicePixelRatio, 1.5)));
    const g = c.getContext('2d')!;
    const sky = g.createLinearGradient(0, 0, 0, h * 0.5);
    sky.addColorStop(0, '#3d7fd0');
    sky.addColorStop(1, '#bcd9f2');
    g.fillStyle = sky;
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#1f4d22';
    for (let x = -20; x < w + 40; x += 34) {
      const th = h * (0.1 + ((x * 7919) % 97) / 900);
      g.beginPath();
      g.moveTo(x, h * 0.5);
      g.lineTo(x + 22, h * 0.5 - th);
      g.lineTo(x + 44, h * 0.5);
      g.fill();
    }
    const turf = g.createLinearGradient(0, h * 0.48, 0, h);
    turf.addColorStop(0, '#3f8f35');
    turf.addColorStop(1, '#2a6b22');
    g.fillStyle = turf;
    g.fillRect(0, h * 0.48, w, h);
    g.fillStyle = '#5bb04a';
    g.beginPath();
    g.moveTo(w * 0.46, h * 0.48);
    g.lineTo(w * 0.54, h * 0.48);
    g.lineTo(w * 0.85, h);
    g.lineTo(w * 0.15, h);
    g.fill();
    g.fillStyle = 'rgba(0,0,0,0.06)';
    for (let i = 0; i < 12; i++) {
      const y0 = h * 0.48 + (h * 0.52 * i * i) / 144;
      const y1 = h * 0.48 + (h * 0.52 * (i + 0.5) * (i + 0.5)) / 144;
      if (i % 2) g.fillRect(0, y0, w, y1 - y0);
    }
  };
  draw();
  let t = 0;
  window.addEventListener('resize', () => {
    clearTimeout(t);
    t = window.setTimeout(draw, 150);
  });
}

/** Tiny collapsible jump menu for previewing every screen. Demo only. */
function mountJumpMenu(container: HTMLElement, actions: Record<string, () => void>) {
  const wrap = document.createElement('div');
  wrap.style.cssText =
    'position:absolute;left:50%;top:calc(4px + env(safe-area-inset-top,0px));transform:translateX(-50%);z-index:50;font:700 11px Arial,sans-serif;display:flex;flex-direction:column;align-items:center;gap:2px';
  const toggle = document.createElement('button');
  toggle.textContent = 'DEMO ▾';
  const list = document.createElement('div');
  list.style.cssText = 'display:none;flex-direction:column;gap:2px;max-height:70vh;overflow:auto';
  const btnCss = 'min-height:30px;padding:0 10px;background:#000c;color:#e8b931;border:1px solid #e8b931;font:inherit;cursor:pointer';
  toggle.style.cssText = btnCss;
  toggle.onclick = () => {
    const open = list.style.display === 'none';
    list.style.display = open ? 'flex' : 'none';
    toggle.textContent = open ? 'DEMO ▴' : 'DEMO ▾';
  };
  for (const [label, fn] of Object.entries(actions)) {
    const b = document.createElement('button');
    b.textContent = label;
    b.style.cssText = btnCss;
    b.onclick = () => {
      fn();
      list.style.display = 'none';
      toggle.textContent = 'DEMO ▾';
    };
    list.appendChild(b);
  }
  wrap.append(toggle, list);
  container.appendChild(wrap);
}
