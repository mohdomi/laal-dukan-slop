import type { EventBus } from '../core/EventBus';
import type { SoundEffectId, WorldEventMap } from '../core/types';

/**
 * Pure Web Audio API procedural sound synthesizer — zero external audio assets.
 * Features lazy unlock on first gesture, mute toggle, soft morning breeze, occasional distant
 * bird chirps, and tactile sound effects including dual-tone metallic cycle rickshaw bell!
 */
export class AudioSystem {
  private readonly events?: EventBus<WorldEventMap>;

  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private ambientSource: AudioBufferSourceNode | null = null;
  private ambientGain: GainNode | null = null;
  private birdTimer: number | null = null;

  private muted = false;
  private unlocked = false;
  private disposed = false;

  constructor(events?: EventBus<WorldEventMap>) {
    this.events = events;
    window.addEventListener('pointerdown', this.handleGesture, { passive: true });
    window.addEventListener('keydown', this.handleGesture, { passive: true });
    window.addEventListener('touchstart', this.handleGesture, { passive: true });
  }

  private readonly handleGesture = (): void => {
    this.unlock();
  };

  unlock(): void {
    if (this.disposed) return;
    if (this.unlocked && this.ctx) {
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }

    const AudioCtx =
      window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0 : 0.78;
    this.masterGain.connect(this.ctx.destination);

    // Generate 2-second reusable soft white noise buffer
    const sampleRate = this.ctx.sampleRate;
    const len = sampleRate * 2;
    this.noiseBuffer = this.ctx.createBuffer(1, len, sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      // Slightly warm pink-ish blend
      const white = Math.random() * 2 - 1;
      last = last * 0.65 + white * 0.35;
      data[i] = last;
    }

    this.unlocked = true;
    this.startAmbientBreeze();
    this.scheduleNextBirdChirp();

    // Remove unlock listeners once initialized
    window.removeEventListener('pointerdown', this.handleGesture);
    window.removeEventListener('keydown', this.handleGesture);
    window.removeEventListener('touchstart', this.handleGesture);

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.78, now, 0.04);
    }
    this.events?.emit('audio:mute', { muted });
  }

  toggleMute(): boolean {
    this.unlock();
    this.setMuted(!this.muted);
    return this.muted;
  }

  play(sound: SoundEffectId): void {
    if (this.muted || this.disposed) return;
    if (!this.ctx || !this.masterGain || this.ctx.state !== 'running') return;

    const now = this.ctx.currentTime;
    switch (sound) {
      case 'pickup':
        this.playPickup(now);
        break;
      case 'bhelpuri':
        this.playBhelpuri(now);
        break;
      case 'sweet':
        this.playSweet(now);
        break;
      case 'namaste':
        this.playNamaste(now);
        break;
      case 'bell':
        this.playRickshawBell(now);
        break;
      case 'eat':
        this.playEat(now);
        break;
      case 'step':
        this.playStep(now);
        break;
      case 'chai':
        this.playChai(now);
        break;
      case 'horn':
        this.playAutoHorn(now);
        break;
      case 'hijack':
        this.playHijack(now);
        break;
      case 'thud':
        this.playThud(now);
        break;
    }
  }

  private startAmbientBreeze(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 390;
    filter.Q.value = 0.7;

    // Slow gentle LFO shifting breeze timbre through banana leaves
    const lfo = this.ctx.createOscillator();
    const lfoGain = this.ctx.createGain();
    lfo.frequency.value = 0.14;
    lfoGain.gain.value = 140;
    lfo.connect(lfoGain);
    lfoGain.connect(filter.frequency);
    lfo.start();

    const gain = this.ctx.createGain();
    gain.gain.value = 0.022;

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start();

    this.ambientSource = src;
    this.ambientGain = gain;
  }

  private scheduleNextBirdChirp(): void {
    if (this.disposed) return;
    const delayMs = 5500 + Math.random() * 6800;
    this.birdTimer = window.setTimeout(() => {
      this.birdTimer = null;
      if (!this.disposed && !this.muted && this.ctx?.state === 'running') {
        this.playBirdChirp(this.ctx.currentTime);
      }
      this.scheduleNextBirdChirp();
    }, delayMs);
  }

  private playBirdChirp(now: number): void {
    if (!this.ctx || !this.masterGain) return;
    const notes = 2 + Math.floor(Math.random() * 2);
    const baseFreq = 2200 + Math.random() * 850;
    for (let i = 0; i < notes; i++) {
      const t = now + i * (0.14 + Math.random() * 0.04);
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      const up = i % 2 === 0;
      osc.frequency.setValueAtTime(baseFreq * (up ? 0.92 : 1.12), t);
      osc.frequency.exponentialRampToValueAtTime(baseFreq * (up ? 1.18 : 0.88), t + 0.085);

      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.018, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.11);

      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.12);
    }
  }

  private playTone(
    freq: number,
    start: number,
    duration: number,
    peakGain: number,
    type: OscillatorType = 'triangle',
    endFreq?: number,
  ): void {
    if (!this.ctx || !this.masterGain) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    if (endFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(endFreq, start + duration);
    }

    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(peakGain, start + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(start);
    osc.stop(start + duration + 0.02);
  }

  private playNoiseBurst(
    start: number,
    duration: number,
    freq: number,
    q: number,
    peakGain: number,
    filterType: BiquadFilterType = 'bandpass',
  ): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.value = freq;
    filter.Q.value = q;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(peakGain, start + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(start, Math.random() * 1.2, duration + 0.02);
  }

  private playPickup(now: number): void {
    this.playTone(523.25, now, 0.14, 0.12, 'triangle');
    this.playTone(659.25, now + 0.065, 0.16, 0.13, 'triangle');
    this.playTone(783.99, now + 0.13, 0.24, 0.11, 'sine');
  }

  private playBhelpuri(now: number): void {
    // Crisp paper cone rustle + steel plate clink
    this.playNoiseBurst(now, 0.12, 2600, 1.4, 0.12);
    this.playNoiseBurst(now + 0.09, 0.09, 3200, 1.8, 0.09);
    this.playTone(1960, now + 0.04, 0.18, 0.06, 'sine');
    this.playTone(2840, now + 0.04, 0.12, 0.03, 'triangle');
  }

  private playSweet(now: number): void {
    // Sparkling warm shop-bell triad
    this.playTone(587.33, now, 0.28, 0.09, 'sine');
    this.playTone(880.0, now + 0.06, 0.3, 0.09, 'sine');
    this.playTone(1174.66, now + 0.12, 0.38, 0.08, 'triangle');
  }

  private playNamaste(now: number): void {
    // Mellow warm tanpura-inspired fifth
    this.playTone(220.0, now, 0.55, 0.08, 'triangle');
    this.playTone(329.63, now + 0.08, 0.55, 0.065, 'sine');
    this.playTone(440.0, now + 0.16, 0.45, 0.045, 'sine');
  }

  private playRickshawBell(now: number): void {
    // Authentic dual-tone metallic brass cycle bell: "tring-tring!"
    const strike = (t: number, scale: number) => {
      this.playTone(1490 * scale, t, 0.34, 0.09, 'sine');
      this.playTone(2920 * scale, t, 0.26, 0.06, 'sine');
      this.playTone(4180 * scale, t, 0.18, 0.032, 'triangle');
    };
    strike(now, 1.0);
    strike(now + 0.055, 1.015);
    strike(now + 0.22, 1.0);
    strike(now + 0.275, 0.992);
  }

  private playEat(now: number): void {
    // Two cute crisp crunches + joyful rising pop
    this.playNoiseBurst(now, 0.075, 1750, 1.2, 0.11);
    this.playNoiseBurst(now + 0.14, 0.07, 1980, 1.4, 0.1);
    this.playTone(420, now + 0.24, 0.14, 0.09, 'triangle', 680);
  }

  private playStep(now: number): void {
    // Ultra-subtle dusty tap on ochre road
    this.playNoiseBurst(now, 0.055, 360 + Math.random() * 140, 0.9, 0.036, 'lowpass');
  }

  private playChai(now: number): void {
    // Gentle steaming tea pour + ceramic kulhad tap
    this.playNoiseBurst(now, 0.24, 1850, 1.1, 0.065, 'bandpass');
    this.playTone(980, now + 0.05, 0.16, 0.06, 'sine', 1240);
    this.playTone(620, now + 0.22, 0.18, 0.05, 'triangle');
  }

  private playAutoHorn(now: number): void {
    // Classic playful Indian auto-rickshaw dual-tone horn: "peep-peep!"
    const beep = (t: number, dur: number) => {
      this.playTone(465, t, dur, 0.065, 'sawtooth');
      this.playTone(585, t, dur, 0.055, 'triangle');
    };
    beep(now, 0.095);
    beep(now + 0.145, 0.115);
  }

  private playHijack(now: number): void {
    // Comic playful jump-out pop + auto engine rev!
    this.playTone(320, now, 0.12, 0.12, 'triangle', 680);
    this.playTone(190, now + 0.1, 0.18, 0.09, 'sawtooth', 95);
    this.playTone(95, now + 0.25, 0.24, 0.08, 'sawtooth', 165);
  }

  private playThud(now: number): void {
    // Solid cushioned bumper knock on collision
    this.playTone(135, now, 0.11, 0.16, 'triangle', 58);
    this.playNoiseBurst(now, 0.07, 420, 1.0, 0.09, 'lowpass');
  }

  dispose(): void {
    this.disposed = true;
    window.removeEventListener('pointerdown', this.handleGesture);
    window.removeEventListener('keydown', this.handleGesture);
    window.removeEventListener('touchstart', this.handleGesture);

    if (this.birdTimer !== null) {
      window.clearTimeout(this.birdTimer);
      this.birdTimer = null;
    }

    try {
      this.ambientSource?.stop();
    } catch {
      // Ignore already-stopped source
    }
    this.ambientSource?.disconnect();
    this.ambientGain?.disconnect();

    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
    this.masterGain = null;
    this.noiseBuffer = null;
  }
}
