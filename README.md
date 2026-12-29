# Links Tour 2001 — UI overlay

Framework-free menu + HUD overlay for a mobile-first retro golf game, designed to sit over a full-screen Three.js `<canvas>`.

```
src/ui/golfUI.ts       controller + types (createGolfUI)
src/ui/golfUI.css      all styles (no blur, no idle animations)
src/ui/golfUI.demo.ts  standalone demo() — previews every screen, no engine needed
src/main.ts            currently runs demo()
```

## Run the demo

```
npm install
npm run dev        # open the printed URL on your phone (same Wi-Fi) or desktop
```

Use the **DEMO ▾** chip at the top to jump to any screen (HUD, putt, flight, online wait, lobby, scorecard, pause, results, banners).

## Wire it to your engine

```ts
import './ui/golfUI.css';
import { createGolfUI, DEFAULT_CLUBS } from './ui/golfUI';

const ui = createGolfUI(document.getElementById('ui')!, {
  onStartGame: (cfg) => engine.startRound(cfg),
  onSwingAction: () => engine.swingClick(),          // idle → power → accuracy → flight
  onClubChange: (i) => engine.setClub(i),
  onSpinChange: (x, y) => engine.setSpin(x, y),
  onToggleCamera: () => engine.toggleCamera(),
  onToggleMute: () => audio.toggle(),
  onQualityChange: (q) => engine.setQuality(q),
  onUnitsChange: (u) => engine.setUnits(u),          // optional
  onRestartHole: () => engine.restartHole(),
  onQuitToMenu: () => engine.quit(),
  onCreateRoom: (cfg) => net.create(cfg),
  onJoinRoom: (code, player) => net.join(code, player),
  onRematch: () => engine.rematch(),
  onPause: () => engine.pause(),                     // optional
  onResume: () => engine.resume(),                   // optional
});

// Every frame (cheap — only changed nodes are touched), or whenever state changes:
ui.update({ swingPhase: 'power', swingPower: 0.62 });
ui.showBanner('BIRDIE', 'good');
```

### Units & conventions
- All distances (`distanceToPin`, `Club.maxYards`) are passed in **yards**; the UI converts to meters, and shows **feet** on the green.
- Meter bar spans `-0.2 … 1.1`: snap zone | power 0–100 % | overswing.
  `swingPower` = power marker (0–1.1). `swingAccuracy` = return marker in the same units; where it locks, `0` = perfect, `<0` = hook (late), `>0` = slice (early). Sweet band is ±0.03.
- `spinX/spinY` in −1…1; +y = strike low (backspin), −y = strike high (topspin).
- `screen: 'paused' | 'scorecard'` force those modals over the HUD; the UI can also open them itself from its buttons.
- `waitingFor: 'Name'` shows the online "Waiting for…" banner and disables swing input.

### Keyboard
Space = swing · Esc = pause/close · ←/→ or Q/E = club · C = camera.
