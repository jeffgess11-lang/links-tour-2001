import {
  loadDroppedBlockbenchFile,
  loadOptionalBlockbenchModels,
} from '../assets/modelLoader';
import {
  createDefaultState,
  createGolfUI,
  type CameraMode,
  type GameMode,
  type GolfPlayer,
  type GolfUIController,
  type GolfUIState,
  type HoleCount,
  type Lie,
  type PlayerSetup,
  type Quality,
  type StartGameConfig,
  type Units,
} from '../ui/golfUI';
import { createHubUI, type HubTab, type HubUIController } from '../ui/hubUI';
import {
  createSwipeSwingUI,
  type SwingControlMode,
  type SwipeSwingController,
} from '../ui/swipeSwing';
import { GolfAudio } from './audio';
import { CareerStore, type CareerEventDef } from './career';
import { COURSES, COURSE_PARS, getCourseById, getCourseMeta, getCoursePars, sampleCourse } from './courses';
import { GolfNetwork, type RoomStatePayload, type RoundStartPayload } from './network';
import {
  PHYSICS_DT,
  computeAimPreview,
  createBallFromShot,
  stepBallPhysics,
  type AimPreviewResult,
  type BallSimEvent,
  type BallState,
} from './physics';
import { getClubSetBonuses, ProgressionStore } from './progression';
import { GolfRenderer } from './renderer';
import {
  CLUB_SPECS,
  clamp,
  createRng,
  dist2D,
  type HoleDef,
  type PlayerHoleState,
  type ShotPacket,
  type Vec3,
} from './types';

function detectDefaultQuality(): Quality {
  const mem = (navigator as unknown as { deviceMemory?: number }).deviceMemory;
  const cores = navigator.hardwareConcurrency || 4;
  if ((mem && mem <= 2) || cores <= 2) return 'potato';
  if (/Android|iPhone|iPad|Mobile/i.test(navigator.userAgent)) return 'standard';
  return 'standard';
}

export class GolfEngine {
  private ui: GolfUIController;
  private hub: HubUIController;
  private swipeUI: SwipeSwingController;
  private swingControlMode: SwingControlMode =
    /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) ? 'swipe' : 'click';
  private swipeDragging = false;
  private mobileAimDir: -1 | 0 | 1 = 0;
  private progression = new ProgressionStore();
  private career = new CareerStore();
  private renderer: GolfRenderer;
  private audio = new GolfAudio();
  private network: GolfNetwork;
  private currentCourseId = 'links_classic';
  private course: HoleDef[] = getCourseById('links_classic');
  private activeCareerEvent: CareerEventDef | null = null;

  private uiState: GolfUIState;
  private currentHole: HoleDef;
  private roundSeed = 2001;
  private paused = false;
  private hubTab: HubTab = 'play';
  private longestShotThisHole = 0;

  // Per-hole live player states (supports 1–4 players in local or online modes!)
  private holeStates: PlayerHoleState[] = [];
  private honorsOrder: number[] = [0];

  // Active shot & swing meter state
  private aimYaw = 0;
  private windMph = 6;
  private windWorldRad = 0.5;
  private aimPreview: AimPreviewResult | null = null;
  private aimDirty = true;

  private activeBall: BallState | null = null;
  private pendingShot: ShotPacket | null = null;
  private impactPending = false;
  private swingAnimT = 0;
  private physicsAccum = 0;
  private settleDelay = 0;
  private shotResolved = false;

  // Canvas pointer aiming & overhead pan
  private dragPointerId: number | null = null;
  private lastDragX = 0;
  private lastDragY = 0;
  private overheadPan = { x: 0, z: 0 };
  private keysHeld = new Set<string>();

  // Main animation loop
  private rafId = 0;
  private lastFrameMs = 0;
  private elapsedSec = 0;
  private destroyed = false;

  constructor(canvas: HTMLCanvasElement, uiContainer: HTMLElement) {
    const initialQuality = detectDefaultQuality();
    this.currentHole = this.course[0];

    this.uiState = {
      ...createDefaultState(),
      title: 'LINKS TOUR',
      subtitle: '2001',
      quality: initialQuality,
      clubs: this.getScaledClubs(),
      pars: COURSE_PARS.slice(0, 9),
      holeCount: 9,
      courseId: this.currentCourseId,
      courses: COURSES.map((c) => ({ id: c.id, name: c.name, location: c.location, difficulty: c.difficulty })),
      tournamentLabel: null,
    };

    this.renderer = new GolfRenderer(canvas, initialQuality);
    this.renderer.loadHole(this.currentHole, true);

    this.network = new GolfNetwork({
      onRoomState: (room, localId) => this.handleRoomState(room, localId),
      onRoundStart: (payload, localId) => this.handleOnlineRoundStart(payload, localId),
      onRemoteShot: (packet) => this.handleRemoteShot(packet),
      onError: (msg) => {
        this.ui.showBanner(msg, 'hazard');
      },
    });

    this.ui = createGolfUI(
      uiContainer,
      {
        onStartGame: (cfg) => this.handleStartGame(cfg),
        onSwingAction: () => this.handleSwingAction(),
        onClubChange: (idx) => this.setClub(idx),
        onSpinChange: (x, y) => this.setSpin(x, y),
        onToggleCamera: () => this.toggleCamera(),
        onToggleMute: () => this.toggleMute(),
        onQualityChange: (q) => this.setQuality(q),
        onUnitsChange: (u) => this.setUnits(u),
        onRestartHole: () => this.restartHole(),
        onQuitToMenu: () => this.quitToMenu(),
        onCreateRoom: (cfg) => {
          this.audio.unlock();
          void this.network.createRoom(cfg.holeCount, cfg.players[0]);
        },
        onJoinRoom: (code, player) => {
          this.audio.unlock();
          void this.network.joinRoom(code, player);
        },
        onRematch: () => this.handleRematch(),
        onPause: () => {
          this.paused = true;
        },
        onResume: () => {
          this.paused = false;
          this.lastFrameMs = performance.now();
        },
      },
      this.uiState,
    );

    this.hub = createHubUI(uiContainer, this.progression, this.career, {
      onTabChange: (tab) => {
        this.hubTab = tab;
        if (tab === 'locker' || tab === 'creator') {
          this.renderer.snapCamera();
        }
      },
      onStartCareerEvent: (event) => this.startCareerEvent(event),
      onNotify: (msg, variant) => {
        this.ui.showBanner(msg, variant ?? 'info');
      },
    });
    const refreshClubs = () => this.patchUI({ clubs: this.getScaledClubs() });
    this.progression.subscribe(refreshClubs);
    this.career.subscribe(refreshClubs);

    this.swipeUI = createSwipeSwingUI(uiContainer, this.swingControlMode, {
      onModeChange: (mode) => {
        this.swingControlMode = mode;
        this.swipeDragging = false;
        this.ui.showBanner(mode === 'swipe' ? 'SWIPE SWING: PULL ↓ FLICK ↑' : 'CLASSIC 3-CLICK SWING', 'info');
      },
      onAimHold: (dir) => {
        this.mobileAimDir = dir;
      },
      onPullStart: () => {
        this.audio.unlock();
        if (!this.canLocalAdjust()) return;
        this.swipeDragging = true;
        this.audio.playUiTick(1);
        this.patchUI({ swingPhase: 'power', swingPower: 0, swingAccuracy: 0, cameraMode: 'follow' });
      },
      onPullUpdate: (power) => {
        if (!this.swipeDragging) return;
        this.patchUI({ swingPower: power });
      },
      onSwipeRelease: (power, accuracy) => {
        if (!this.swipeDragging) return;
        this.swipeDragging = false;
        this.audio.playUiTick(3);
        this.commitLocalShot(power, accuracy);
      },
      onPullCancel: () => {
        this.swipeDragging = false;
        const isPutt = this.uiState.lie === 'GREEN' || CLUB_SPECS[this.uiState.clubIndex]?.kind === 'putter';
        this.patchUI({ swingPhase: isPutt ? 'putting' : 'idle', swingPower: 0, swingAccuracy: 0 });
      },
    });

    this.bindInputListeners(canvas);
    this.loadBlockbenchOverrides();

    this.lastFrameMs = performance.now();
    this.rafId = requestAnimationFrame(this.loop);
  }

  /* ------------------------------------------------------------------ */
  /* Blockbench Asset Loader + Drag-and-Drop Live Swap                  */
  /* ------------------------------------------------------------------ */

  private async loadBlockbenchOverrides(): Promise<void> {
    const assets = await loadOptionalBlockbenchModels();
    if (Object.keys(assets).length > 0 && !this.destroyed) {
      const shirt = this.getActivePlayer()?.color || '#d62828';
      this.renderer.applyCustomAssets(assets, shirt);
    }
  }

  private bindInputListeners(canvas: HTMLCanvasElement): void {
    window.addEventListener('resize', this.onResize);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);

    canvas.addEventListener('pointerdown', this.onCanvasDown);
    canvas.addEventListener('pointermove', this.onCanvasMove);
    canvas.addEventListener('pointerup', this.onCanvasUp);
    canvas.addEventListener('pointercancel', this.onCanvasUp);

    // Drag & drop Blockbench .glb / .bbmodel right onto the game!
    window.addEventListener('dragover', this.onDragOver);
    window.addEventListener('drop', this.onDrop);
  }

  private onResize = (): void => {
    this.renderer.resize();
  };

  private onKeyDown = (e: KeyboardEvent): void => {
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
    this.keysHeld.add(e.code);
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keysHeld.delete(e.code);
  };

  private onDragOver = (e: DragEvent): void => {
    e.preventDefault();
  };

  private onDrop = (e: DragEvent): void => {
    e.preventDefault();
    const file = e.dataTransfer?.files?.[0];
    if (!file) return;
    const lower = file.name.toLowerCase();
    if (!lower.endsWith('.glb') && !lower.endsWith('.gltf') && !lower.endsWith('.bbmodel')) return;
    void loadDroppedBlockbenchFile(file)
      .then(({ kind, group }) => {
        const shirt = this.getActivePlayer()?.color || '#d62828';
        this.renderer.applyCustomAssets({ [kind]: group }, shirt);
        this.ui.showBanner(`LOADED ${kind.toUpperCase()} MODEL`, 'good');
      })
      .catch(() => {
        this.ui.showBanner('MODEL LOAD FAILED', 'hazard');
      });
  };

  private canLocalAdjust(): boolean {
    if (this.uiState.screen !== 'game' || this.paused) return false;
    if (this.uiState.waitingFor) return false;
    return this.uiState.swingPhase === 'idle' || this.uiState.swingPhase === 'putting';
  }

  private onCanvasDown = (e: PointerEvent): void => {
    this.audio.unlock();
    if (this.dragPointerId !== null) return;
    this.dragPointerId = e.pointerId;
    this.lastDragX = e.clientX;
    this.lastDragY = e.clientY;
    this.renderer.canvas.setPointerCapture(e.pointerId);
  };

  private onCanvasMove = (e: PointerEvent): void => {
    if (this.dragPointerId !== e.pointerId) return;
    const dx = e.clientX - this.lastDragX;
    const dy = e.clientY - this.lastDragY;
    this.lastDragX = e.clientX;
    this.lastDragY = e.clientY;

    if (!this.canLocalAdjust()) return;

    if (this.uiState.cameraMode === 'overhead') {
      // Horizontal drag rotates aim cleanly, vertical drag pans slightly to inspect landing zone
      this.aimYaw += dx * 0.004;
      this.overheadPan.x = clamp(this.overheadPan.x - dx * 0.14, -75, 75);
      this.overheadPan.z = clamp(this.overheadPan.z - dy * 0.18, -95, 95);
      this.aimDirty = true;
      this.updateRelativeWind();
    } else {
      const isPutting = this.uiState.lie === 'GREEN' || CLUB_SPECS[this.uiState.clubIndex].kind === 'putter';
      const sens = isPutting ? 0.0022 : 0.0042;
      this.aimYaw += dx * sens;
      this.aimDirty = true;
      this.updateRelativeWind();
    }
  };

  private onCanvasUp = (e: PointerEvent): void => {
    if (this.dragPointerId === e.pointerId) {
      this.dragPointerId = null;
    }
  };

  /* ------------------------------------------------------------------ */
  /* UI State Helpers                                                   */
  /* ------------------------------------------------------------------ */

  private getCombinedBonuses() {
    const club = getClubSetBonuses(this.progression.getEquippedClubSet());
    const attr = this.career.getAttributeBonuses();
    return {
      distanceMult: club.distanceMult * attr.distanceMult,
      spinMult: club.spinMult * attr.spinMult,
      forgivenessMult: Math.max(0.2, club.forgivenessMult * attr.forgivenessMult),
      meterSpeedMult: Math.max(0.55, club.meterSpeedMult * attr.meterSpeedMult),
      puttingBonus: attr.puttingBonus,
    };
  }

  private getScaledClubs() {
    const bon = this.getCombinedBonuses();
    return CLUB_SPECS.map((c) => ({
      id: c.id,
      maxYards: c.kind === 'putter' ? c.maxYards : Math.round(c.maxYards * bon.distanceMult),
    }));
  }

  private loadCourse(courseId: string): void {
    const meta = getCourseMeta(courseId);
    this.currentCourseId = meta.id;
    this.course = getCourseById(meta.id);
  }

  private patchUI(patch: Partial<GolfUIState>): void {
    this.uiState = { ...this.uiState, ...patch };
    this.ui.update(patch);
    if (patch.screen !== undefined && this.hub) {
      this.hub.setVisible(patch.screen === 'menu');
    }
    if (this.swipeUI) {
      const inGame = this.uiState.screen === 'game';
      this.swipeUI.setVisible(inGame);
      const canAct = inGame && !this.paused && !this.uiState.waitingFor && this.uiState.swingPhase !== 'flight';
      this.swipeUI.setEnabled(canAct);
      this.swipeUI.setTargetPower(this.uiState.targetPower);
      this.swipeUI.setPutting(this.uiState.lie === 'GREEN' || CLUB_SPECS[this.uiState.clubIndex]?.kind === 'putter');
    }
  }

  private getActivePlayer(): GolfPlayer | undefined {
    return this.uiState.players[this.uiState.activePlayerIndex];
  }

  private getActiveHoleState(): PlayerHoleState | undefined {
    return this.holeStates[this.uiState.activePlayerIndex];
  }

  private updateRelativeWind(): void {
    const relRad = this.windWorldRad - this.aimYaw;
    const deg = (((relRad * 180) / Math.PI) % 360 + 360) % 360;
    this.patchUI({ windAngleDeg: deg });
  }

  /* ------------------------------------------------------------------ */
  /* Round & Online Lobby Lifecycle                                     */
  /* ------------------------------------------------------------------ */

  private startCareerEvent(event: CareerEventDef): void {
    this.audio.unlock();
    this.network.disconnect();
    this.activeCareerEvent = event;
    const cs = this.career.getState();
    const holeCount: HoleCount = cs.roundLength;
    const shirtColor = this.progression.getEquippedAppearance().shirt.color;
    const players: GolfPlayer[] = [
      {
        id: 'career_user',
        name: cs.profile.name.trim() || 'Rookie Pro',
        color: shirtColor,
        strokes: Array<number | null>(holeCount).fill(null),
        isLocal: true,
      },
    ];
    this.loadCourse(event.courseId);
    const courseMeta = getCourseMeta(event.courseId);
    this.beginRound(
      'quick',
      holeCount,
      players,
      Math.floor(Math.random() * 1000000) + 1,
      null,
      false,
      `${event.name} · ${courseMeta.name}`,
    );
  }

  private handleStartGame(cfg: StartGameConfig): void {
    this.audio.unlock();
    this.activeCareerEvent = null;
    if (cfg.mode === 'online' && this.uiState.screen === 'lobby') {
      // Host starts round for everyone in the online room
      this.network.startRound();
      return;
    }

    this.network.disconnect();
    const courseId = cfg.courseId ?? this.currentCourseId;
    this.loadCourse(courseId);
    const courseMeta = getCourseMeta(courseId);
    const holeCount: HoleCount = cfg.holeCount;
    const players: GolfPlayer[] = cfg.players.map((p: PlayerSetup, i: number) => ({
      id: `local_${i}`,
      name: p.name,
      color: p.color,
      strokes: Array<number | null>(holeCount).fill(null),
      isLocal: true,
    }));

    this.beginRound(
      cfg.mode,
      holeCount,
      players,
      Math.floor(Math.random() * 1000000) + 1,
      null,
      false,
      courseMeta.name,
    );
  }

  private handleRoomState(room: RoomStatePayload, localId: string): void {
    const players: GolfPlayer[] = room.players.map((p) => ({
      id: p.id,
      name: p.name,
      color: p.color,
      strokes: Array<number | null>(room.holeCount).fill(null),
      isHost: p.isHost,
      isLocal: p.id === localId,
      connected: p.connected !== false,
    }));

    if (this.uiState.screen === 'game') {
      // Keep live strokes if someone disconnected mid-round
      const merged = players.map((np) => {
        const prev = this.uiState.players.find((op) => op.id === np.id);
        return prev ? { ...prev, isHost: np.isHost } : np;
      });
      this.patchUI({
        players: merged,
        isHost: room.hostId === localId,
      });
      return;
    }

    this.patchUI({
      screen: 'lobby',
      mode: 'online',
      roomCode: room.code,
      holeCount: room.holeCount,
      pars: COURSE_PARS.slice(0, room.holeCount),
      isHost: room.hostId === localId,
      players,
    });
  }

  private handleOnlineRoundStart(payload: RoundStartPayload, localId: string): void {
    const players: GolfPlayer[] = payload.players.map((p) => ({
      id: p.id,
      name: p.name,
      color: p.color,
      strokes: Array<number | null>(payload.holeCount).fill(null),
      isHost: p.isHost,
      isLocal: p.id === localId,
      connected: true,
    }));
    const isHost = players.some((p) => p.isLocal && p.isHost);
    this.activeCareerEvent = null;
    this.loadCourse('links_classic');
    this.beginRound('online', payload.holeCount, players, payload.seed, payload.code, isHost, 'ONLINE MATCH');
  }

  private beginRound(
    mode: GameMode,
    holeCount: HoleCount,
    players: GolfPlayer[],
    seed: number,
    roomCode: string | null,
    isHost: boolean,
    tournamentLabel: string | null = null,
  ): void {
    this.paused = false;
    this.roundSeed = seed;
    this.honorsOrder = players.map((_, i) => i);
    this.hub.setVisible(false);

    const coursePars = getCoursePars(this.currentCourseId);

    this.patchUI({
      screen: 'game',
      mode,
      holeCount,
      clubs: this.getScaledClubs(),
      pars: coursePars.slice(0, holeCount),
      players,
      roomCode,
      isHost,
      courseId: this.currentCourseId,
      tournamentLabel,
      cameraMode: 'follow',
      waitingFor: null,
    });

    const params = new URLSearchParams(window.location.search);
    const startHoleParam = mode !== 'online' ? Number(params.get('hole')) : NaN;
    const startIdx =
      Number.isInteger(startHoleParam) && startHoleParam >= 1 && startHoleParam <= holeCount
        ? startHoleParam - 1
        : 0;
    this.startHole(startIdx);
  }

  private handleRematch(): void {
    this.audio.unlock();
    if (this.uiState.mode === 'online') {
      if (this.uiState.isHost) {
        this.network.rematch();
      } else {
        this.ui.showBanner('WAITING FOR HOST TO REMATCH', 'info');
      }
      return;
    }
    const resetPlayers = this.uiState.players.map((p) => ({
      ...p,
      strokes: p.strokes.map(() => null),
    }));
    this.beginRound(
      this.uiState.mode ?? 'quick',
      (this.uiState.holeCount ?? 9) as HoleCount,
      resetPlayers,
      Math.floor(Math.random() * 1000000) + 1,
      null,
      false,
    );
  }

  private quitToMenu(): void {
    const wasCareer = this.activeCareerEvent !== null;
    this.activeCareerEvent = null;
    this.paused = false;
    this.activeBall = null;
    this.pendingShot = null;
    this.impactPending = false;
    this.network.disconnect();
    this.currentHole = this.course[0];
    this.renderer.loadHole(this.currentHole, true);
    this.patchUI({
      screen: 'menu',
      roomCode: null,
      waitingFor: null,
      tournamentLabel: null,
      swingPhase: 'idle',
      cameraMode: 'follow',
    });
    if (wasCareer) {
      this.hub.setTab('career');
    }
  }

  /* ------------------------------------------------------------------ */
  /* Hole & Turn Setup (Honors + Furthest-From-Pin Order!)              */
  /* ------------------------------------------------------------------ */

  private startHole(holeIndex: number): void {
    this.currentHole = this.course[holeIndex];
    this.renderer.loadHole(this.currentHole, true);
    this.overheadPan = { x: 0, z: 0 };
    this.longestShotThisHole = 0;

    // Deterministic per-hole wind seeded by roundSeed + holeIndex, scaled to course windRange!
    const rng = createRng(this.roundSeed + holeIndex * 9973);
    const [minW, maxW] = getCourseMeta(this.currentCourseId).windRange;
    this.windMph = Math.round(minW + rng() * (maxW - minW));
    this.windWorldRad = rng() * Math.PI * 2;

    const teeSurf = sampleCourse(this.currentHole, this.currentHole.tee.x, this.currentHole.tee.z);
    const teePos: Vec3 = { x: this.currentHole.tee.x, y: teeSurf.height, z: this.currentHole.tee.z };
    const teeDist = dist2D(teePos.x, teePos.z, this.currentHole.pin.x, this.currentHole.pin.z);

    this.holeStates = this.uiState.players.map((p) => ({
      playerId: p.id,
      pos: { ...teePos },
      lastSafePos: { ...teePos },
      lastSafeLie: 'TEE',
      lie: 'TEE',
      strokes: 0,
      holedOut: false,
      distToPin: teeDist,
    }));

    this.ui.showBanner(`HOLE ${this.currentHole.number} · PAR ${this.currentHole.par}`, 'info');
    const firstPlayer = this.honorsOrder[0] ?? 0;
    this.activatePlayerTurn(firstPlayer);
  }

  private restartHole(): void {
    if (this.uiState.mode === 'online') {
      this.ui.showBanner('NO MULLIGANS IN ONLINE PLAY', 'info');
      return;
    }
    const holeIdx = this.currentHole.index;
    const players = this.uiState.players.map((p) => ({
      ...p,
      strokes: p.strokes.map((v, i) => (i === holeIdx ? null : v)),
    }));
    this.patchUI({ players });
    this.startHole(holeIdx);
  }

  private pickAutoClub(distYards: number, lie: Lie): number {
    const ptIdx = CLUB_SPECS.length - 1;
    if (lie === 'GREEN') return ptIdx;
    const bon = this.getCombinedBonuses();
    const lieFactor = lie === 'ROUGH' ? 0.82 : lie === 'SAND' ? 0.84 : 1.0;
    for (let i = ptIdx - 1; i >= 0; i--) {
      if (CLUB_SPECS[i].maxYards * bon.distanceMult * lieFactor >= distYards * 1.02) {
        return i;
      }
    }
    return 0;
  }

  private computeTargetPower(distYards: number, clubIndex: number, lie: Lie): number {
    const club = CLUB_SPECS[clubIndex];
    if (club.kind === 'putter') {
      return clamp(distYards / club.maxYards, 0.05, 1.0);
    }
    const bon = this.getCombinedBonuses();
    const lieFactor = lie === 'ROUGH' ? 0.82 : lie === 'SAND' ? (club.id === 'SW' ? 0.88 : 0.7) : 1.0;
    return clamp(distYards / (club.maxYards * bon.distanceMult * lieFactor), 0.1, 1.0);
  }

  private activatePlayerTurn(playerIndex: number): void {
    const hole = this.currentHole;
    const p = this.uiState.players[playerIndex];
    const hs = this.holeStates[playerIndex];
    if (!p || !hs) return;

    this.activeBall = null;
    this.pendingShot = null;
    this.impactPending = false;
    this.shotResolved = false;
    this.swingAnimT = 0;
    this.overheadPan = { x: 0, z: 0 };
    this.renderer.clearTracer();

    // Auto-aim toward next fairway dogleg waypoint (if teeing off on dogleg) or straight at pin!
    let aimX = hole.pin.x;
    let aimZ = hole.pin.z;
    if (hs.lie === 'TEE' && hole.centerline.length >= 3 && dist2D(hs.pos.x, hs.pos.z, hole.pin.x, hole.pin.z) > 290) {
      aimX = hole.centerline[1].x;
      aimZ = hole.centerline[1].z;
    }
    this.aimYaw = Math.atan2(aimX - hs.pos.x, -(aimZ - hs.pos.z));

    hs.distToPin = dist2D(hs.pos.x, hs.pos.z, hole.pin.x, hole.pin.z);
    const clubIndex = this.pickAutoClub(hs.distToPin, hs.lie);
    const targetPower = this.computeTargetPower(hs.distToPin, clubIndex, hs.lie);
    const isRemote = this.uiState.mode === 'online' && !p.isLocal;

    const relRad = this.windWorldRad - this.aimYaw;
    const windAngleDeg = (((relRad * 180) / Math.PI) % 360 + 360) % 360;

    this.aimDirty = true;
    this.renderer.snapCamera();

    this.patchUI({
      hole: hole.number,
      par: hole.par,
      activePlayerIndex: playerIndex,
      distanceToPin: hs.distToPin,
      lie: hs.lie,
      clubIndex,
      targetPower,
      spinX: 0,
      spinY: 0,
      swingPhase: hs.lie === 'GREEN' ? 'putting' : 'idle',
      swingPower: 0,
      swingAccuracy: 0,
      shot: hs.strokes + 1,
      windMph: this.windMph,
      windAngleDeg,
      waitingFor: isRemote ? p.name : null,
      cameraMode: 'follow',
    });
  }

  /* ------------------------------------------------------------------ */
  /* Controls: Club, Spin, Camera, Quality, Units, Audio                */
  /* ------------------------------------------------------------------ */

  private setClub(index: number): void {
    const hs = this.getActiveHoleState();
    if (!hs) return;
    const ci = clamp(index, 0, CLUB_SPECS.length - 1);
    const targetPower = this.computeTargetPower(hs.distToPin, ci, hs.lie);
    this.aimDirty = true;
    this.patchUI({
      clubIndex: ci,
      targetPower,
      swingPhase: CLUB_SPECS[ci].kind === 'putter' ? 'putting' : 'idle',
    });
  }

  private setSpin(x: number, y: number): void {
    this.uiState = { ...this.uiState, spinX: x, spinY: y };
    this.aimDirty = true;
  }

  private toggleCamera(): void {
    const next: CameraMode = this.uiState.cameraMode === 'follow' ? 'overhead' : 'follow';
    this.overheadPan = { x: 0, z: 0 };
    this.patchUI({ cameraMode: next });
  }

  private toggleMute(): void {
    const muted = !this.uiState.muted;
    this.audio.setMuted(muted);
    this.patchUI({ muted });
  }

  private setQuality(q: Quality): void {
    this.renderer.setQuality(q);
    this.patchUI({ quality: q });
  }

  private setUnits(u: Units): void {
    this.patchUI({ yardsOrMeters: u });
  }

  /* ------------------------------------------------------------------ */
  /* Classic 3-Click Swing Meter State Machine                          */
  /* ------------------------------------------------------------------ */

  private handleSwingAction(): void {
    this.audio.unlock();
    if (this.paused || this.uiState.waitingFor) return;

    const phase = this.uiState.swingPhase;
    if (phase === 'idle' || phase === 'putting') {
      this.audio.playUiTick(1);
      this.patchUI({
        swingPhase: 'power',
        swingPower: 0,
        swingAccuracy: 0,
        cameraMode: 'follow',
      });
    } else if (phase === 'power') {
      this.audio.playUiTick(2);
      this.patchUI({
        swingPhase: 'accuracy',
        swingAccuracy: this.uiState.swingPower,
      });
    } else if (phase === 'accuracy') {
      this.audio.playUiTick(3);
      this.commitLocalShot(this.uiState.swingPower, this.uiState.swingAccuracy);
    }
  }

  private commitLocalShot(power: number, accuracy: number): void {
    const p = this.getActivePlayer();
    const hs = this.getActiveHoleState();
    if (!p || !hs) return;

    const bon = this.getCombinedBonuses();
    const packet: ShotPacket = {
      playerId: p.id,
      holeIndex: this.currentHole.index,
      shotNumber: hs.strokes + 1,
      startPos: { ...hs.pos },
      lie: hs.lie,
      clubIndex: this.uiState.clubIndex,
      aimYaw: this.aimYaw,
      power: clamp(power, 0.04, 1.1),
      accuracy: clamp(accuracy, -0.2, 0.2),
      spinX: this.uiState.spinX,
      spinY: this.uiState.spinY,
      windMph: this.windMph,
      windWorldRad: this.windWorldRad,
      distanceMult: bon.distanceMult,
      spinMult: bon.spinMult,
      forgivenessMult: bon.forgivenessMult,
      puttingBonus: bon.puttingBonus,
    };

    if (this.uiState.mode === 'online') {
      this.network.sendShot(packet);
    }

    this.launchShot(packet);
  }

  private handleRemoteShot(packet: ShotPacket): void {
    if (this.uiState.screen !== 'game') return;
    if (packet.holeIndex !== this.currentHole.index) return;
    // Align local visual state to remote player's exact aim/club before launching deterministic flight!
    this.aimYaw = packet.aimYaw;
    this.windMph = packet.windMph;
    this.windWorldRad = packet.windWorldRad;
    this.patchUI({
      clubIndex: packet.clubIndex,
      spinX: packet.spinX,
      spinY: packet.spinY,
      swingPower: packet.power,
      swingAccuracy: packet.accuracy,
    });
    this.launchShot(packet);
  }

  private launchShot(packet: ShotPacket): void {
    const hs = this.getActiveHoleState();
    if (!hs) return;

    hs.strokes += 1;
    this.pendingShot = packet;
    this.impactPending = true;
    this.swingAnimT = 0;
    this.physicsAccum = 0;
    this.settleDelay = 0;
    this.shotResolved = false;
    this.renderer.clearTracer();

    this.patchUI({
      swingPhase: 'flight',
      swingPower: packet.power,
      swingAccuracy: packet.accuracy,
      shot: hs.strokes,
    });
  }

  private triggerImpact(): void {
    if (!this.pendingShot) return;
    this.impactPending = false;

    const pkt = this.pendingShot;
    const club = CLUB_SPECS[pkt.clubIndex];
    const isPerfect = Math.abs(pkt.accuracy) <= 0.03;

    this.activeBall = createBallFromShot(pkt);
    this.audio.playClubStrike(club.kind, pkt.power, isPerfect, pkt.lie);

    // Spawn authentic strike turf/sand particles!
    if (pkt.lie === 'SAND') {
      this.renderer.spawnParticles('sand', pkt.startPos, 1.2);
    } else if (club.kind === 'iron' || club.kind === 'wedge') {
      this.renderer.spawnParticles('divot', pkt.startPos, 0.9);
    }

    if (isPerfect && club.kind !== 'putter' && pkt.power >= 0.85) {
      this.audio.playCrowdCheer('nice');
    }
  }

  /* ------------------------------------------------------------------ */
  /* Shot Resolution, Penalties & Hole Progression                      */
  /* ------------------------------------------------------------------ */

  private resolveFinishedShot(): void {
    if (this.shotResolved) return;
    this.shotResolved = true;

    const ball = this.activeBall;
    const hs = this.getActiveHoleState();
    const p = this.getActivePlayer();
    const hole = this.currentHole;
    if (!ball || !hs || !p) return;

    // Track longest shot on the hole for Career Leaderboard stats!
    if (this.pendingShot && !ball.waterHazard && !ball.outOfBounds) {
      const shotDist = dist2D(this.pendingShot.startPos.x, this.pendingShot.startPos.z, ball.pos.x, ball.pos.z);
      if (shotDist > this.longestShotThisHole) this.longestShotThisHole = shotDist;
    }

    // 1. Holed out!
    if (ball.holedOut) {
      this.finishPlayerHole(this.uiState.activePlayerIndex, hs.strokes, true);
      return;
    }

    // 2. Water hazard (+1 penalty stroke, drop safely on dry bank before water!)
    if (ball.waterHazard) {
      hs.strokes += 1;
      const dropPos = this.findSafeDrop(ball.lastDryPos, hs.lastSafePos);
      const dropSurf = sampleCourse(hole, dropPos.x, dropPos.z);
      hs.pos = { x: dropPos.x, y: dropSurf.height, z: dropPos.z };
      hs.lie = dropSurf.lie === 'WATER' ? 'ROUGH' : dropSurf.lie;
      hs.lastSafePos = { ...hs.pos };
      hs.lastSafeLie = hs.lie;
      hs.distToPin = dist2D(hs.pos.x, hs.pos.z, hole.pin.x, hole.pin.z);
      this.ui.showBanner('WATER HAZARD · +1', 'hazard');
      this.audio.playCrowdGroan();
    } else if (ball.outOfBounds) {
      // 3. Out of Bounds (+1 penalty, replay from previous spot!)
      hs.strokes += 1;
      hs.pos = { ...hs.lastSafePos };
      hs.lie = hs.lastSafeLie;
      hs.distToPin = dist2D(hs.pos.x, hs.pos.z, hole.pin.x, hole.pin.z);
      this.ui.showBanner('OUT OF BOUNDS · +1', 'hazard');
      this.audio.playCrowdGroan();
    } else {
      // 4. Normal landing
      const surf = sampleCourse(hole, ball.pos.x, ball.pos.z);
      hs.pos = { x: ball.pos.x, y: surf.height, z: ball.pos.z };
      hs.lie = surf.lie === 'WATER' ? 'ROUGH' : surf.lie;
      hs.lastSafePos = { ...hs.pos };
      hs.lastSafeLie = hs.lie;
      hs.distToPin = dist2D(hs.pos.x, hs.pos.z, hole.pin.x, hole.pin.z);

      // Praise great approach shots inside 12 ft (4 yd) on the green!
      if (hs.lie === 'GREEN' && hs.distToPin < 4.0 && this.pendingShot && this.pendingShot.lie !== 'GREEN') {
        this.ui.showBanner('GREAT SHOT!', 'good');
        this.audio.playCrowdCheer('nice');
      }
    }

    // Pick-up cap at Par + 5 (same as Claude's demo rules)
    if (hs.strokes >= hole.par + 5) {
      this.finishPlayerHole(this.uiState.activePlayerIndex, hs.strokes, false);
      return;
    }

    this.advanceTurnOrHole();
  }

  private findSafeDrop(lastDry: Vec3, fallback: Vec3): Vec3 {
    const hole = this.currentHole;
    const s = sampleCourse(hole, lastDry.x, lastDry.z);
    if (s.waterDepth < -0.15 && !s.ob) return lastDry;
    // Step slightly back toward previous shot until dry
    for (let t = 0.1; t <= 1.0; t += 0.1) {
      const x = lastDry.x + (fallback.x - lastDry.x) * t;
      const z = lastDry.z + (fallback.z - lastDry.z) * t;
      const st = sampleCourse(hole, x, z);
      if (st.waterDepth < -0.25 && !st.ob) return { x, y: st.height, z };
    }
    return fallback;
  }

  private finishPlayerHole(playerIndex: number, strokes: number, holedBall: boolean): void {
    const hole = this.currentHole;
    const hs = this.holeStates[playerIndex];
    hs.holedOut = true;
    hs.strokes = strokes;
    hs.distToPin = 0;

    const players = this.uiState.players.map((p, idx) =>
      idx === playerIndex
        ? { ...p, strokes: p.strokes.map((v, h) => (h === hole.index ? strokes : v)) }
        : p,
    );
    this.patchUI({ players, distanceToPin: 0 });

    const diff = strokes - hole.par;
    const label =
      strokes === 1
        ? 'HOLE IN ONE!'
        : diff <= -3
          ? 'ALBATROSS!'
          : diff === -2
            ? 'EAGLE!'
            : diff === -1
              ? 'BIRDIE!'
              : diff === 0
                ? 'PAR'
                : diff === 1
                  ? 'BOGEY'
                  : diff === 2
                    ? 'DOUBLE BOGEY'
                    : `+${diff}`;

    const variant = diff < 0 ? 'good' : diff > 1 ? 'hazard' : 'info';
    // Award coins & record career stats for local player!
    const player = this.uiState.players[playerIndex];
    if (player && player.isLocal && playerIndex === 0) {
      const earned = this.progression.recordHoleCompleted(strokes, hole.par, this.longestShotThisHole);
      this.ui.showBanner(`${label} · +${earned} COINS`, variant);
    } else {
      this.ui.showBanner(label, variant);
    }

    if (holedBall) {
      const pinSurf = sampleCourse(hole, hole.pin.x, hole.pin.z);
      if (diff <= -2) {
        this.audio.playCrowdCheer('eagle');
        this.renderer.spawnParticles('celebrate', { x: hole.pin.x, y: pinSurf.height + 0.3, z: hole.pin.z }, 1.4);
      } else if (diff === -1) {
        this.audio.playCrowdCheer('birdie');
        this.renderer.spawnParticles('celebrate', { x: hole.pin.x, y: pinSurf.height + 0.3, z: hole.pin.z }, 0.9);
      } else if (diff === 0) {
        this.audio.playCrowdCheer('nice');
      }
    }

    window.setTimeout(() => {
      if (this.destroyed || this.uiState.screen !== 'game') return;
      this.advanceTurnOrHole();
    }, 1850);
  }

  private advanceTurnOrHole(): void {
    // Check if any player still needs to finish this hole
    const remaining = this.holeStates
      .map((hs, idx) => ({ hs, idx }))
      .filter((x) => !x.hs.holedOut);

    if (remaining.length > 0) {
      // Classic PGA Tour rule:
      // 1) Anyone who hasn't teed off yet goes in honors order
      const unTeed = this.honorsOrder.find((idx) => !this.holeStates[idx].holedOut && this.holeStates[idx].strokes === 0);
      if (unTeed !== undefined) {
        this.activatePlayerTurn(unTeed);
        return;
      }
      // 2) Otherwise furthest from the pin plays next!
      remaining.sort((a, b) => b.hs.distToPin - a.hs.distToPin);
      this.activatePlayerTurn(remaining[0].idx);
      return;
    }

    // Hole complete for all players! Compute honors order for next hole (lowest score tees first)
    const hIdx = this.currentHole.index;
    this.honorsOrder = [...this.honorsOrder].sort((a, b) => {
      const sa = this.uiState.players[a]?.strokes[hIdx] ?? 99;
      const sb = this.uiState.players[b]?.strokes[hIdx] ?? 99;
      return sa - sb;
    });

    const holeCount = (this.uiState.holeCount ?? 9) as HoleCount;
    if (hIdx + 1 < holeCount) {
      this.startHole(hIdx + 1);
    } else {
      // Round complete! Record local player's round to the persistent Tour Leaderboard & pay bonus coins!
      const localPlayer = this.uiState.players.find((pl) => pl.isLocal) ?? this.uiState.players[0];
      const pars = this.uiState.pars ?? getCoursePars(this.currentCourseId).slice(0, holeCount);
      const totalPar = pars.reduce((a, b) => a + b, 0);
      const totalStrokes = localPlayer ? localPlayer.strokes.reduce<number>((a, b) => a + (b ?? 0), 0) : 0;

      if (this.activeCareerEvent && localPlayer && totalStrokes > 0) {
        const ev = this.activeCareerEvent;
        this.activeCareerEvent = null;
        const outcome = this.career.recordTournamentFinish(ev, holeCount, totalStrokes, totalPar);
        this.progression.addCoins(outcome.result.coinsEarned);
        this.progression.recordRoundCompleted(localPlayer.name, holeCount, totalStrokes, totalPar);
        if (outcome.wonMastersNow) {
          this.progression.unlockAndEquipApparel('shirt_masters_jacket');
        }
        this.audio.playCrowdCheer('eagle');
        this.activeBall = null;
        this.patchUI({ screen: 'menu', waitingFor: null, tournamentLabel: null, swingPhase: 'idle' });
        this.hub.showTournamentSummary(outcome);
        return;
      }

      if (localPlayer && totalStrokes > 0) {
        const bonus = this.progression.recordRoundCompleted(localPlayer.name, holeCount, totalStrokes, totalPar);
        this.ui.showBanner(`ROUND BONUS · +${bonus} COINS`, 'good');
      }
      this.audio.playCrowdCheer('eagle');
      this.patchUI({ screen: 'results', waitingFor: null });
    }
  }

  /* ------------------------------------------------------------------ */
  /* Master Animation Loop                                              */
  /* ------------------------------------------------------------------ */

  private loop = (nowMs: number): void => {
    if (this.destroyed) return;
    this.rafId = requestAnimationFrame(this.loop);

    const rawDt = (nowMs - this.lastFrameMs) / 1000;
    this.lastFrameMs = nowMs;
    const dt = Math.min(0.05, Math.max(0.001, rawDt));

    if (!this.paused) {
      this.elapsedSec += dt;
      this.updateSimulation(dt);
    }

    this.renderScene(dt);
  };

  private updateSimulation(dt: number): void {
    if (this.uiState.screen !== 'game') return;

    // Keyboard A/D + Mobile Aim Left/Right hold smooth aim rotation
    if (this.canLocalAdjust()) {
      const fine = this.keysHeld.has('ShiftLeft') || this.keysHeld.has('ShiftRight') ? 0.35 : 1.0;
      const isPutt = this.uiState.lie === 'GREEN' || CLUB_SPECS[this.uiState.clubIndex].kind === 'putter';
      const rate = (isPutt ? 0.65 : 1.15) * fine;
      if (this.keysHeld.has('KeyA') || this.mobileAimDir === -1) {
        this.aimYaw -= rate * dt;
        this.aimDirty = true;
        this.updateRelativeWind();
      }
      if (this.keysHeld.has('KeyD') || this.mobileAimDir === 1) {
        this.aimYaw += rate * dt;
        this.aimDirty = true;
        this.updateRelativeWind();
      }
    } else {
      this.mobileAimDir = 0;
    }

    // Recompute live 3D aim preview arc whenever aim/club/spin changes
    const hs = this.getActiveHoleState();
    const bon = this.getCombinedBonuses();
    if (this.aimDirty && hs && (this.uiState.swingPhase === 'idle' || this.uiState.swingPhase === 'putting' || this.uiState.swingPhase === 'power')) {
      this.aimDirty = false;
      this.aimPreview = computeAimPreview(
        this.currentHole,
        hs.pos,
        hs.lie,
        this.uiState.clubIndex,
        this.aimYaw,
        this.uiState.targetPower,
        this.uiState.spinX,
        this.uiState.spinY,
        bon.distanceMult,
        bon.spinMult,
      );
    }

    // Advance 3-click swing meter (skipped while manually dragging in Swipe Mode!)
    const isPutt = this.uiState.lie === 'GREEN' || CLUB_SPECS[this.uiState.clubIndex].kind === 'putter';
    if (this.uiState.swingPhase === 'power' && !this.swipeDragging) {
      const speed = (isPutt ? 0.78 : 0.96) * bon.meterSpeedMult;
      const nextP = this.uiState.swingPower + dt * speed;
      if (nextP >= 1.1) {
        this.audio.playUiTick(2);
        this.patchUI({ swingPower: 1.1, swingPhase: 'accuracy', swingAccuracy: 1.1 });
      } else {
        this.patchUI({ swingPower: nextP });
      }
    } else if (this.uiState.swingPhase === 'accuracy') {
      const speed = (isPutt ? 0.98 : 1.38) * bon.meterSpeedMult;
      const nextA = this.uiState.swingAccuracy - dt * speed;
      if (nextA <= -0.2) {
        this.audio.playUiTick(3);
        this.commitLocalShot(this.uiState.swingPower, -0.2);
      } else {
        this.patchUI({ swingAccuracy: nextA });
      }
    } else if (this.uiState.swingPhase === 'flight') {
      this.swingAnimT += dt;
      // Launch ball cleanly right as clubhead whips through impact!
      if (this.impactPending && this.swingAnimT >= 0.12) {
        this.triggerImpact();
      }

      if (this.activeBall && !this.activeBall.settled) {
        this.physicsAccum += dt;
        const events: BallSimEvent[] = [];
        let steps = 0;
        while (this.physicsAccum >= PHYSICS_DT && steps < 10) {
          this.physicsAccum -= PHYSICS_DT;
          stepBallPhysics(this.activeBall, this.currentHole, this.windMph, this.windWorldRad, events);
          steps++;
          if (this.activeBall.settled) break;
        }

        // Process physics events for sound & particles
        for (const ev of events) {
          if (ev.kind === 'bounce') {
            this.audio.playBounce(ev.lie ?? 'FAIRWAY', ev.intensity);
          } else if (ev.kind === 'sand') {
            this.audio.playBounce('SAND', ev.intensity);
            this.renderer.spawnParticles('sand', ev.pos, ev.intensity);
          } else if (ev.kind === 'water') {
            this.audio.playWaterSplash();
            this.renderer.spawnParticles('water', ev.pos, 1.2);
          } else if (ev.kind === 'tree') {
            this.audio.playTreeHit(ev.intensity);
            this.renderer.spawnParticles('leaves', ev.pos, ev.intensity);
          } else if (ev.kind === 'cup') {
            this.audio.playCupDrop();
          } else if (ev.kind === 'lipout') {
            this.audio.playLipOut();
            this.ui.showBanner('LIP OUT!', 'info');
          }
        }

        // Feed broadcast flight tracer ribbon while soaring through the air
        if (this.activeBall.inAir) {
          this.renderer.pushTracerPoint(this.activeBall.pos);
        }

        // Live distance-to-pin HUD update during flight!
        const liveDist = dist2D(this.activeBall.pos.x, this.activeBall.pos.z, this.currentHole.pin.x, this.currentHole.pin.z);
        this.patchUI({ distanceToPin: liveDist, lie: this.activeBall.lie });
      } else if (this.activeBall && this.activeBall.settled && !this.shotResolved) {
        this.settleDelay += dt;
        const holdTime = this.activeBall.holedOut ? 0.55 : this.activeBall.waterHazard ? 0.95 : 0.7;
        if (this.settleDelay >= holdTime) {
          this.resolveFinishedShot();
        }
      }
    }
  }

  private renderScene(dt: number): void {
    const hs = this.getActiveHoleState();
    const p = this.getActivePlayer();
    const teeSurf = sampleCourse(this.currentHole, this.currentHole.tee.x, this.currentHole.tee.z);
    const defaultPos: Vec3 = { x: this.currentHole.tee.x, y: teeSurf.height, z: this.currentHole.tee.z };

    const golferPos = hs ? hs.pos : defaultPos;
    const ballPos = this.activeBall ? this.activeBall.pos : golferPos;

    // Collect resting balls of other multiplayer golfers on the current hole
    const otherBalls: Array<{ pos: Vec3; color: string }> = [];
    for (let i = 0; i < this.holeStates.length; i++) {
      if (i === this.uiState.activePlayerIndex) continue;
      const ohs = this.holeStates[i];
      const op = this.uiState.players[i];
      if (op && ohs && ohs.strokes > 0 && !ohs.holedOut) {
        otherBalls.push({ pos: ohs.pos, color: op.color });
      }
    }

    const screenBase =
      this.uiState.screen === 'paused' || this.uiState.screen === 'scorecard' ? 'game' : this.uiState.screen;
    const appearance = {
      ...this.progression.getEquippedAppearance(),
      character: this.career.getState().profile,
    };
    const isMulti = this.uiState.players.length > 1;
    const showcaseMode = screenBase === 'menu' && (this.hubTab === 'locker' || this.hubTab === 'creator');

    this.renderer.renderFrame({
      timeSec: this.elapsedSec,
      dt,
      screen: screenBase,
      cameraMode: this.uiState.cameraMode,
      swingPhase: this.swipeDragging ? 'power' : this.uiState.swingPhase,
      swingPower: this.uiState.swingPower,
      swingAnimT: this.swingAnimT,
      ballPos,
      ballInAir: this.activeBall?.inAir ?? false,
      ballRolling: this.activeBall?.rolling ?? false,
      ballHoledOut: this.activeBall?.holedOut ?? false,
      ballLie: this.activeBall ? this.activeBall.lie : (hs?.lie ?? 'TEE'),
      golferPos: showcaseMode ? defaultPos : golferPos,
      aimYaw: this.aimYaw,
      club: CLUB_SPECS[this.uiState.clubIndex] ?? CLUB_SPECS[0],
      shirtColor: p?.color ?? appearance.shirt.color,
      appearance,
      useShirtOverride: isMulti && screenBase === 'game',
      showcaseMode,
      windMph: this.windMph,
      windWorldRad: this.windWorldRad,
      aimPreview: this.aimPreview,
      otherBalls,
      overheadPanOffset: this.overheadPan,
    });
  }

  destroy(): void {
    this.destroyed = true;
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('dragover', this.onDragOver);
    window.removeEventListener('drop', this.onDrop);
    this.renderer.canvas.removeEventListener('pointerdown', this.onCanvasDown);
    this.renderer.canvas.removeEventListener('pointermove', this.onCanvasMove);
    this.renderer.canvas.removeEventListener('pointerup', this.onCanvasUp);
    this.renderer.canvas.removeEventListener('pointercancel', this.onCanvasUp);
    this.network.disconnect();
    this.renderer.destroy();
    this.swipeUI.destroy();
    this.hub.destroy();
    this.ui.destroy();
  }
}
