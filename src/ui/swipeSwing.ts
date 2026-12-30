/**
 * swipeSwing.ts — Mobile Blox Golf–style Drag-Down & Swipe-Up Swing Pad + Swing Mode Toggle.
 *
 * Pull straight DOWN inside the pad to coil your backswing & charge power (0..110%),
 * then flick/swipe straight UP through the gate to strike!
 * Horizontal drift from your pull-down line controls hook (left) / slice (right).
 */

export type SwingControlMode = 'click' | 'swipe';

export interface SwipeSwingCallbacks {
  onModeChange(mode: SwingControlMode): void;
  onAimHold(dir: -1 | 0 | 1): void;
  onPullStart(): void;
  onPullUpdate(power: number): void;
  onSwipeRelease(power: number, accuracy: number): void;
  onPullCancel(): void;
}

export interface SwipeSwingController {
  setVisible(visible: boolean): void;
  setMode(mode: SwingControlMode): void;
  getMode(): SwingControlMode;
  setTargetPower(targetPower: number): void;
  setEnabled(enabled: boolean): void;
  setPutting(putting: boolean): void;
  destroy(): void;
}

export function createSwipeSwingUI(
  container: HTMLElement,
  initialMode: SwingControlMode,
  callbacks: SwipeSwingCallbacks,
): SwipeSwingController {
  let mode: SwingControlMode = initialMode;
  let visible = false;
  let enabled = true;
  let targetPower = 1.0;
  let isPutting = false;

  const root = document.createElement('div');
  root.className = 'swp-root';
  root.innerHTML = `
    <button type="button" class="swp-mode-btn" data-ref="modeBtn" aria-label="Toggle swing control mode">
      <span data-ref="modeLabel">SWIPE</span>
    </button>
    <div class="swp-aim-bar" data-ref="aimBar">
      <button type="button" class="swp-aim-btn" data-ref="aimLeft" aria-label="Aim left">◀ AIM</button>
      <button type="button" class="swp-aim-btn" data-ref="aimRight" aria-label="Aim right">AIM ▶</button>
    </div>
    <div class="swp-pad" data-ref="pad" hidden>
      <svg class="swp-trail-svg" viewBox="0 0 120 180" data-ref="svg">
        <line class="swp-center-guide" x1="60" y1="12" x2="60" y2="168" />
        <line class="swp-target-line" data-ref="targetLine" x1="16" y1="120" x2="104" y2="120" />
        <path class="swp-gate" d="M44 18 L60 8 L76 18" />
        <polyline class="swp-trail" data-ref="trail" points="" />
        <circle class="swp-puck" data-ref="puck" cx="60" cy="40" r="16" />
      </svg>
      <div class="swp-hint" data-ref="hint">PULL ↓ THEN FLICK ↑</div>
      <div class="swp-read" data-ref="read"></div>
    </div>
  `;
  container.appendChild(root);

  const modeBtn = root.querySelector<HTMLButtonElement>('[data-ref="modeBtn"]')!;
  const modeLabel = root.querySelector<HTMLElement>('[data-ref="modeLabel"]')!;
  const aimBar = root.querySelector<HTMLElement>('[data-ref="aimBar"]')!;
  const aimLeft = root.querySelector<HTMLButtonElement>('[data-ref="aimLeft"]')!;
  const aimRight = root.querySelector<HTMLButtonElement>('[data-ref="aimRight"]')!;
  const pad = root.querySelector<HTMLElement>('[data-ref="pad"]')!;
  const targetLine = root.querySelector<SVGLineElement>('[data-ref="targetLine"]')!;
  const trail = root.querySelector<SVGPolylineElement>('[data-ref="trail"]')!;
  const puck = root.querySelector<SVGCircleElement>('[data-ref="puck"]')!;
  const hint = root.querySelector<HTMLElement>('[data-ref="hint"]')!;
  const read = root.querySelector<HTMLElement>('[data-ref="read"]')!;

  const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

  function updateVisuals(): void {
    root.hidden = !visible;
    const isSwipe = mode === 'swipe';
    pad.hidden = !visible || !isSwipe;
    aimBar.hidden = !visible;
    aimBar.classList.toggle('is-disabled', !enabled);
    modeLabel.textContent = isSwipe ? 'MODE: SWIPE' : 'MODE: 3-CLICK';
    modeBtn.classList.toggle('is-swipe', isSwipe);
    pad.classList.toggle('is-disabled', !enabled);
    container.classList.toggle('is-swipe-mode', visible && isSwipe);

    // Position the target power tick line between y=40 (0%) and y=156 (110%)
    const ty = 40 + (clamp(targetPower, 0, 1.1) / 1.1) * 116;
    targetLine.setAttribute('y1', ty.toFixed(1));
    targetLine.setAttribute('y2', ty.toFixed(1));
    if (!dragging) {
      hint.textContent = isPutting ? 'PULL ↓ PUSH ↑' : 'PULL ↓ FLICK ↑';
      read.textContent = '';
    }
  }

  /* ---------- Pull-Down & Flick-Up Gesture State Machine ---------- */
  let pointerId: number | null = null;
  let dragging = false;
  let startX = 0;
  let startY = 0;
  let maxDownPx = 0;
  let lastPower = 0;
  let strokeDir: 'pull' | 'push' = 'pull';
  let minYDuringPush = 0;
  let lastX = 0;
  let points: string[] = [];

  function toSvgCoord(clientX: number, clientY: number): [number, number] {
    const r = pad.getBoundingClientRect();
    const x = clamp(((clientX - r.left) / Math.max(1, r.width)) * 120, 10, 110);
    const y = clamp(((clientY - r.top) / Math.max(1, r.height)) * 180, 12, 168);
    return [x, y];
  }

  function resetPad(): void {
    dragging = false;
    pointerId = null;
    maxDownPx = 0;
    lastPower = 0;
    strokeDir = 'pull';
    points = [];
    trail.setAttribute('points', '');
    puck.setAttribute('cx', '60');
    puck.setAttribute('cy', '40');
    pad.classList.remove('is-charging', 'is-flick');
    updateVisuals();
  }

  function onPadDown(e: PointerEvent): void {
    if (!visible || !enabled || mode !== 'swipe' || pointerId !== null) return;
    e.preventDefault();
    e.stopPropagation();
    pointerId = e.pointerId;
    dragging = true;
    startX = e.clientX;
    startY = e.clientY;
    lastX = e.clientX;
    maxDownPx = 0;
    lastPower = 0;
    strokeDir = 'pull';
    minYDuringPush = e.clientY;
    points = [];

    const [sx, sy] = toSvgCoord(e.clientX, e.clientY);
    puck.setAttribute('cx', sx.toFixed(1));
    puck.setAttribute('cy', sy.toFixed(1));
    points.push(`${sx.toFixed(1)},${sy.toFixed(1)}`);
    trail.setAttribute('points', points.join(' '));
    pad.classList.add('is-charging');
    hint.textContent = 'DRAG DOWN TO POWER';
    read.textContent = '0%';
    pad.setPointerCapture(e.pointerId);
    callbacks.onPullStart();
  }

  function onPadMove(e: PointerEvent): void {
    if (!dragging || e.pointerId !== pointerId) return;
    e.preventDefault();
    const r = pad.getBoundingClientRect();
    const maxPullDist = Math.max(82, r.height * 0.62);
    const dyFromStart = e.clientY - startY;

    const [sx, sy] = toSvgCoord(e.clientX, e.clientY);
    puck.setAttribute('cx', sx.toFixed(1));
    puck.setAttribute('cy', sy.toFixed(1));
    points.push(`${sx.toFixed(1)},${sy.toFixed(1)}`);
    if (points.length > 24) points.shift();
    trail.setAttribute('points', points.join(' '));

    lastX = e.clientX;

    if (strokeDir === 'pull') {
      if (dyFromStart > maxDownPx) {
        maxDownPx = dyFromStart;
        lastPower = clamp((maxDownPx / maxPullDist) * 1.1, 0, 1.1);
        read.textContent = `${Math.round(lastPower * 100)}%`;
        callbacks.onPullUpdate(lastPower);
      } else if (maxDownPx > 14 && e.clientY < startY + maxDownPx - 14) {
        // User reversed direction upward — now flicking!
        strokeDir = 'push';
        minYDuringPush = e.clientY;
        pad.classList.remove('is-charging');
        pad.classList.add('is-flick');
        hint.textContent = 'SWIPE STRAIGHT UP!';
      }
    } else {
      if (e.clientY < minYDuringPush) minYDuringPush = e.clientY;
      // Trigger strike as soon as player flicks cleanly back past the top zone!
      const upwardTravel = (startY + maxDownPx) - e.clientY;
      if (upwardTravel > Math.max(36, maxDownPx * 0.78)) {
        const dxNorm = (e.clientX - startX) / Math.max(55, r.width * 0.72);
        const accuracy = clamp(dxNorm * 0.16, -0.2, 0.2);
        const power = clamp(lastPower, 0.06, 1.1);
        resetPad();
        callbacks.onSwipeRelease(power, accuracy);
      }
    }
  }

  function onPadUp(e: PointerEvent): void {
    if (!dragging || e.pointerId !== pointerId) return;
    const r = pad.getBoundingClientRect();
    const upwardTravel = (startY + maxDownPx) - Math.min(e.clientY, minYDuringPush);
    const power = clamp(lastPower, 0, 1.1);
    const dxNorm = (lastX - startX) / Math.max(55, r.width * 0.72);
    const accuracy = clamp(dxNorm * 0.16, -0.2, 0.2);

    if (power >= 0.08 && upwardTravel >= 22) {
      resetPad();
      callbacks.onSwipeRelease(power, accuracy);
    } else {
      resetPad();
      callbacks.onPullCancel();
    }
  }

  const bindAimHold = (btn: HTMLButtonElement, dir: -1 | 1) => {
    const start = (e: PointerEvent) => {
      if (!enabled) return;
      e.preventDefault();
      e.stopPropagation();
      btn.setPointerCapture(e.pointerId);
      callbacks.onAimHold(dir);
    };
    const stop = () => callbacks.onAimHold(0);
    btn.addEventListener('pointerdown', start);
    btn.addEventListener('pointerup', stop);
    btn.addEventListener('pointercancel', stop);
    btn.addEventListener('lostpointercapture', stop);
  };
  bindAimHold(aimLeft, -1);
  bindAimHold(aimRight, 1);

  modeBtn.addEventListener('click', () => {
    mode = mode === 'swipe' ? 'click' : 'swipe';
    resetPad();
    updateVisuals();
    callbacks.onModeChange(mode);
  });

  pad.addEventListener('pointerdown', onPadDown);
  pad.addEventListener('pointermove', onPadMove);
  pad.addEventListener('pointerup', onPadUp);
  pad.addEventListener('pointercancel', () => {
    if (dragging) {
      resetPad();
      callbacks.onPullCancel();
    }
  });

  updateVisuals();

  return {
    setVisible(v: boolean) {
      visible = v;
      if (!v && dragging) resetPad();
      updateVisuals();
    },
    setMode(m: SwingControlMode) {
      mode = m;
      updateVisuals();
    },
    getMode() {
      return mode;
    },
    setTargetPower(p: number) {
      targetPower = p;
      updateVisuals();
    },
    setEnabled(e: boolean) {
      enabled = e;
      if (!e && dragging) resetPad();
      updateVisuals();
    },
    setPutting(p: boolean) {
      isPutting = p;
      updateVisuals();
    },
    destroy() {
      root.remove();
    },
  };
}
