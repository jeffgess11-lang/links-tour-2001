import type { Lie } from '../ui/golfUI';
import type { ClubSpec } from './types';

export class GolfAudio {
  private ctx: AudioContext | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private muted = false;

  setMuted(m: boolean): void {
    this.muted = m;
  }

  isMuted(): boolean {
    return this.muted;
  }

  unlock(): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume();
    }
  }

  private ensureContext(): AudioContext | null {
    if (this.muted) return null;
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
      // Pre-build 2s white noise buffer once
      const sr = this.ctx.sampleRate;
      const buf = this.ctx.createBuffer(1, sr * 2, sr);
      const data = buf.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      this.noiseBuf = buf;
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  private playNoise(
    duration: number,
    filterType: BiquadFilterType,
    freqStart: number,
    freqEnd: number,
    q: number,
    gainPeak: number,
    delay = 0,
  ): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuf) return;
    const t0 = ctx.currentTime + delay;

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(freqStart, t0);
    if (freqEnd !== freqStart) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), t0 + duration);
    }

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(gainPeak, t0 + Math.min(0.012, duration * 0.2));
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(t0);
    src.stop(t0 + duration + 0.02);
  }

  private playTone(
    type: OscillatorType,
    fStart: number,
    fEnd: number,
    duration: number,
    gainPeak: number,
    delay = 0,
  ): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(fStart, t0);
    if (fEnd !== fStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(30, fEnd), t0 + duration);
    }
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(gainPeak, t0 + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + duration + 0.02);
  }

  playUiTick(step: 1 | 2 | 3): void {
    const freq = step === 1 ? 520 : step === 2 ? 720 : 980;
    this.playTone('triangle', freq, freq * 1.06, 0.055, 0.09);
  }

  playClubStrike(kind: ClubSpec['kind'], power: number, isPerfect: boolean, lie: Lie): void {
    const p = Math.max(0.25, Math.min(1.1, power));

    if (kind === 'putter') {
      this.playTone('triangle', 320, 140, 0.05, 0.14 * p);
      this.playNoise(0.035, 'bandpass', 1400, 900, 2.0, 0.08 * p);
      return;
    }

    // Clubhead whoosh right before impact
    this.playNoise(0.16, 'bandpass', 420, 1150, 1.4, 0.12 * p, 0);

    if (kind === 'wood') {
      // Classic TW2001 titanium driver PING + low thump!
      this.playTone('sine', isPerfect ? 1680 : 1420, 1280, 0.16, 0.18 * p, 0.02);
      this.playTone('triangle', 260, 72, 0.12, 0.28 * p, 0.02);
      this.playNoise(0.09, 'highpass', 1800, 2400, 1.2, 0.2 * p, 0.02);
    } else if (kind === 'iron') {
      // Forged iron crisp click + turf brush
      this.playTone('triangle', isPerfect ? 1180 : 920, 420, 0.085, 0.18 * p, 0.02);
      this.playTone('sine', 190, 68, 0.09, 0.22 * p, 0.02);
      this.playNoise(0.12, 'bandpass', 1600, 650, 1.2, 0.22 * p, 0.02);
    } else {
      // Wedge crisp loft snap
      this.playTone('triangle', 980, 480, 0.07, 0.14 * p, 0.02);
      this.playNoise(0.14, 'bandpass', 2200, 900, 1.0, 0.2 * p, 0.02);
    }

    // Extra sand blast when hitting from bunker!
    if (lie === 'SAND') {
      this.playNoise(0.28, 'bandpass', 2400, 700, 0.8, 0.26 * p, 0.03);
    }
  }

  playBounce(lie: Lie, intensity: number): void {
    const v = Math.max(0.12, Math.min(1, intensity));
    if (lie === 'SAND') {
      this.playNoise(0.18, 'lowpass', 1400, 450, 0.8, 0.18 * v);
    } else if (lie === 'GREEN') {
      this.playTone('sine', 210, 88, 0.055, 0.12 * v);
      this.playNoise(0.04, 'lowpass', 900, 500, 1.0, 0.07 * v);
    } else {
      this.playTone('sine', 155, 62, 0.07, 0.15 * v);
      this.playNoise(0.06, 'lowpass', 720, 340, 1.0, 0.09 * v);
    }
  }

  playWaterSplash(): void {
    this.playTone('sine', 280, 75, 0.16, 0.22);
    this.playNoise(0.45, 'bandpass', 1800, 420, 0.9, 0.3);
    this.playNoise(0.32, 'highpass', 2400, 1100, 1.1, 0.16, 0.05);
  }

  playTreeHit(intensity: number): void {
    const v = Math.max(0.2, Math.min(1, intensity));
    if (v > 0.6) {
      // Solid trunk knock!
      this.playTone('triangle', 380, 160, 0.07, 0.22 * v);
    }
    // Leafy canopy rustle
    this.playNoise(0.22, 'bandpass', 2600, 1200, 0.8, 0.16 * v);
  }

  playCupDrop(): void {
    // Classic 3-rattle golf cup drop!
    this.playTone('triangle', 1120, 880, 0.045, 0.18, 0);
    this.playTone('triangle', 980, 740, 0.045, 0.16, 0.055);
    this.playTone('sine', 640, 420, 0.075, 0.2, 0.11);
  }

  playLipOut(): void {
    this.playTone('triangle', 1350, 920, 0.04, 0.15);
    this.playCrowdGroan();
  }

  playCrowdCheer(level: 'nice' | 'birdie' | 'eagle'): void {
    const claps = level === 'eagle' ? 18 : level === 'birdie' ? 12 : 7;
    const dur = level === 'eagle' ? 1.8 : level === 'birdie' ? 1.35 : 0.85;
    // Synthesized polite-to-roaring gallery applause!
    for (let i = 0; i < claps; i++) {
      const delay = (i / claps) * (dur * 0.65) + Math.random() * 0.06;
      const peak = (level === 'eagle' ? 0.13 : 0.085) * (0.6 + Math.random() * 0.5);
      this.playNoise(0.08 + Math.random() * 0.06, 'bandpass', 1200 + Math.random() * 900, 1100, 1.4, peak, delay);
    }
    if (level !== 'nice') {
      // Gallery cheer bed
      this.playNoise(dur, 'bandpass', 780, 920, 2.2, level === 'eagle' ? 0.15 : 0.09, 0.08);
    }
  }

  playCrowdGroan(): void {
    this.playNoise(0.75, 'bandpass', 620, 320, 3.2, 0.1, 0.06);
  }
}
