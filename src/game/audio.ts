/**
 * Subtle procedural Web Audio ambient wind/water soundscape and footstep foley.
 * Zero external audio files. Safe to toggle muted at any time.
 */
export class TerrainAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;
  private zapOsc: OscillatorNode | null = null;
  private zapHarmOsc: OscillatorNode | null = null;
  private zapFilter: BiquadFilterNode | null = null;
  private zapGain: GainNode | null = null;
  private crackleFilter: BiquadFilterNode | null = null;
  private crackleGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;
  private started = false;

  public get isMuted(): boolean {
    return this.muted;
  }

  public unlock(): void {
    if (this.started) {
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }

    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;

      const ctx = new AudioCtx();
      this.ctx = ctx;

      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : 0.45;
      master.connect(ctx.destination);
      this.masterGain = master;

      // 2-second pink-ish noise buffer reused for breeze & footsteps
      const sampleRate = ctx.sampleRate;
      const length = sampleRate * 2;
      const buffer = ctx.createBuffer(1, length, sampleRate);
      const data = buffer.getChannelData(0);
      let b0 = 0;
      let b1 = 0;
      let b2 = 0;
      for (let i = 0; i < length; i++) {
        const white = (Math.sin(i * 12.9898) * 43758.5453) % 1;
        const n = white * 2 - 1;
        b0 = 0.997 * b0 + n * 0.029;
        b1 = 0.985 * b1 + n * 0.032;
        b2 = 0.950 * b2 + n * 0.048;
        data[i] = (b0 + b1 + b2 + n * 0.08) * 0.55;
      }
      this.noiseBuffer = buffer;

      const windSrc = ctx.createBufferSource();
      windSrc.buffer = buffer;
      windSrc.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 340;
      filter.Q.value = 0.7;

      const windGain = ctx.createGain();
      windGain.gain.value = 0.14;

      windSrc.connect(filter);
      filter.connect(windGain);
      windGain.connect(master);
      windSrc.start();

      this.windFilter = filter;
      this.windGain = windGain;

      // Lightning channeling hum + filtered electric crackle layer
      const zapOsc = ctx.createOscillator();
      zapOsc.type = 'sawtooth';
      zapOsc.frequency.value = 112;

      const zapHarmOsc = ctx.createOscillator();
      zapHarmOsc.type = 'triangle';
      zapHarmOsc.frequency.value = 228;

      const zapFilter = ctx.createBiquadFilter();
      zapFilter.type = 'bandpass';
      zapFilter.frequency.value = 540;
      zapFilter.Q.value = 2.4;

      const zapGain = ctx.createGain();
      zapGain.gain.value = 0.0001;

      zapOsc.connect(zapFilter);
      zapHarmOsc.connect(zapFilter);
      zapFilter.connect(zapGain);
      zapGain.connect(master);
      zapOsc.start();
      zapHarmOsc.start();

      const crackleSrc = ctx.createBufferSource();
      crackleSrc.buffer = buffer;
      crackleSrc.loop = true;

      const crackleFilter = ctx.createBiquadFilter();
      crackleFilter.type = 'highpass';
      crackleFilter.frequency.value = 2100;

      const crackleGain = ctx.createGain();
      crackleGain.gain.value = 0.0001;

      crackleSrc.connect(crackleFilter);
      crackleFilter.connect(crackleGain);
      crackleGain.connect(master);
      crackleSrc.start();

      this.zapOsc = zapOsc;
      this.zapHarmOsc = zapHarmOsc;
      this.zapFilter = zapFilter;
      this.zapGain = zapGain;
      this.crackleFilter = crackleFilter;
      this.crackleGain = crackleGain;

      this.started = true;
    } catch {
      // Ignore Web Audio blocks gracefully
    }
  }

  public setMuted(mute: boolean): void {
    this.muted = mute;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(mute ? 0 : 0.45, this.ctx.currentTime, 0.05);
    }
  }

  public updateAmbience(elevation: number, inWater: boolean): void {
    if (!this.ctx || !this.windFilter || !this.windGain) return;
    const now = this.ctx.currentTime;
    const altNorm = Math.min(1, Math.max(0, elevation / 180));
    const freq = inWater ? 240 : 280 + altNorm * 420;
    const gain = inWater ? 0.18 : 0.11 + altNorm * 0.16;
    this.windFilter.frequency.setTargetAtTime(freq, now, 0.35);
    this.windGain.gain.setTargetAtTime(gain, now, 0.35);
  }

  public playFootstep(inWater: boolean, strength: number): void {
    if (this.muted || !this.ctx || !this.masterGain || !this.noiseBuffer) return;
    if (this.ctx.state !== 'running') return;

    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = inWater ? 'bandpass' : 'lowpass';
    filter.frequency.value = inWater ? 760 : 320 + strength * 120;
    filter.Q.value = inWater ? 1.4 : 0.8;

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime((inWater ? 0.12 : 0.085) * strength, now + 0.015);
    env.gain.exponentialRampToValueAtTime(0.0001, now + (inWater ? 0.19 : 0.11));

    src.connect(filter);
    filter.connect(env);
    env.connect(this.masterGain);

    src.start(now, (now * 3.7) % 1.2, 0.22);
  }

  public setLightningActive(active: boolean, elapsed: number): void {
    if (!this.ctx || !this.zapGain || !this.zapOsc || !this.zapHarmOsc || !this.zapFilter || !this.crackleGain || !this.crackleFilter) return;
    const now = this.ctx.currentTime;
    if (active && !this.muted) {
      const jitter = Math.sin(elapsed * 43) * 14 + Math.cos(elapsed * 71) * 9;
      this.zapOsc.frequency.setTargetAtTime(118 + jitter, now, 0.03);
      this.zapHarmOsc.frequency.setTargetAtTime(244 + jitter * 1.8, now, 0.03);
      this.zapFilter.frequency.setTargetAtTime(620 + Math.sin(elapsed * 29) * 210, now, 0.04);
      this.zapGain.gain.setTargetAtTime(0.14, now, 0.045);
      this.crackleFilter.frequency.setTargetAtTime(1950 + Math.sin(elapsed * 53) * 520, now, 0.03);
      this.crackleGain.gain.setTargetAtTime(0.18 + Math.abs(Math.sin(elapsed * 37)) * 0.09, now, 0.03);
    } else {
      this.zapGain.gain.setTargetAtTime(0.0001, now, 0.06);
      this.crackleGain.gain.setTargetAtTime(0.0001, now, 0.05);
    }
  }

  public playManaFizzle(): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(340, now);
    osc.frequency.exponentialRampToValueAtTime(110, now + 0.24);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.25);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.26);
  }

  public playWoodHit(strength = 0.7): void {
    if (this.muted || !this.ctx || !this.masterGain || !this.noiseBuffer) return;
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(165 + strength * 35, now);
    osc.frequency.exponentialRampToValueAtTime(68, now + 0.09);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.16 * strength, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.10);

    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  public playTreeCrash(strength = 0.9): void {
    if (this.muted || !this.ctx || !this.masterGain || !this.noiseBuffer) return;
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(420, now);
    filter.frequency.exponentialRampToValueAtTime(95, now + 0.42);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.32 * strength, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.46);

    src.connect(filter);
    filter.connect(g);
    g.connect(this.masterGain);
    src.start(now, 0.2, 0.48);

    const thud = this.ctx.createOscillator();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(92, now);
    thud.frequency.exponentialRampToValueAtTime(34, now + 0.26);
    const tg = this.ctx.createGain();
    tg.gain.setValueAtTime(0.28 * strength, now);
    tg.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);
    thud.connect(tg);
    tg.connect(this.masterGain);
    thud.start(now);
    thud.stop(now + 0.29);
  }

  public playLogPickup(): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(780, now + 0.11);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.14, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.17);
  }

  public playStoneHit(strength = 0.75): void {
    if (this.muted || !this.ctx || !this.masterGain || !this.noiseBuffer) return;
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1450 + strength * 420, now);
    bp.Q.value = 1.9;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.18 * strength, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.08);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.masterGain);
    src.start(now, (now * 2.3) % 1.1, 0.1);

    const clink = this.ctx.createOscillator();
    clink.type = 'triangle';
    clink.frequency.setValueAtTime(720 + strength * 160, now);
    clink.frequency.exponentialRampToValueAtTime(240, now + 0.075);
    const cg = this.ctx.createGain();
    cg.gain.setValueAtTime(0.12 * strength, now);
    cg.gain.exponentialRampToValueAtTime(0.0001, now + 0.08);
    clink.connect(cg);
    cg.connect(this.masterGain);
    clink.start(now);
    clink.stop(now + 0.085);
  }

  public playStoneBreak(strength = 0.9): void {
    if (this.muted || !this.ctx || !this.masterGain || !this.noiseBuffer) return;
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(980, now);
    filter.frequency.exponentialRampToValueAtTime(180, now + 0.28);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.28 * strength, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.30);
    src.connect(filter);
    filter.connect(g);
    g.connect(this.masterGain);
    src.start(now, 0.35, 0.32);
  }

  public playSoulOrbLaunch(): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(190, now);
    osc.frequency.exponentialRampToValueAtTime(520, now + 0.14);
    osc.frequency.exponentialRampToValueAtTime(135, now + 0.34);

    const filt = this.ctx.createBiquadFilter();
    filt.type = 'bandpass';
    filt.frequency.setValueAtTime(640, now);
    filt.Q.value = 2.4;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.18, now + 0.05);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.36);

    osc.connect(filt);
    filt.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.38);
  }

  public playSoulHit(strength = 0.8): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(560 + strength * 140, now);
    osc.frequency.exponentialRampToValueAtTime(210, now + 0.12);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.16 * strength, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.13);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.14);
  }

  public playSoulDeath(): void {
    if (this.muted || !this.ctx || !this.masterGain || !this.noiseBuffer) return;
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(920, now);
    bp.frequency.exponentialRampToValueAtTime(140, now + 0.85);
    bp.Q.value = 1.6;
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.28, now);
    ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.90);
    src.connect(bp);
    bp.connect(ng);
    ng.connect(this.masterGain);
    src.start(now, 0.1, 0.92);

    for (const freq of [340, 255, 170]) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.42, now + 0.82);
      const og = this.ctx.createGain();
      og.gain.setValueAtTime(0.10, now);
      og.gain.exponentialRampToValueAtTime(0.0001, now + 0.84);
      osc.connect(og);
      og.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.86);
    }
  }

  public playPlayerHit(): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(135, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.18);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.32, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.20);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.22);
  }

  public playChamberOpen(): void {
    if (this.muted || !this.ctx || !this.masterGain || !this.noiseBuffer) return;
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    // Deep sliding stone slab rumble
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(160, now);
    lp.frequency.linearRampToValueAtTime(240, now + 0.65);
    lp.frequency.exponentialRampToValueAtTime(75, now + 2.0);
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.001, now);
    ng.gain.linearRampToValueAtTime(0.32, now + 0.25);
    ng.gain.linearRampToValueAtTime(0.24, now + 1.45);
    ng.gain.exponentialRampToValueAtTime(0.0001, now + 2.15);
    src.connect(lp);
    lp.connect(ng);
    ng.connect(this.masterGain);
    src.start(now, 0.05, 2.2);

    // Subtle rising mystical harmonic chord revealing the sanctuary
    const freqs = [220, 329.6, 440, 659.2];
    freqs.forEach((f, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f * 0.96, now + 0.35 + idx * 0.08);
      osc.frequency.exponentialRampToValueAtTime(f, now + 1.4);
      const og = this.ctx.createGain();
      og.gain.setValueAtTime(0.0001, now + 0.35 + idx * 0.08);
      og.gain.linearRampToValueAtTime(0.065, now + 0.85 + idx * 0.08);
      og.gain.exponentialRampToValueAtTime(0.0001, now + 2.35);
      osc.connect(og);
      og.connect(this.masterGain);
      osc.start(now + 0.35 + idx * 0.08);
      osc.stop(now + 2.4);
    });
  }

  public playBedRest(): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const notes = [261.6, 329.6, 392.0, 523.2];
    notes.forEach((f, i) => {
      if (!this.ctx || !this.masterGain) return;
      const t = now + i * 0.11;
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, t);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.09, t + 0.04);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.58);
    });
  }

  public playChestOpen(): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const creak = this.ctx.createOscillator();
    creak.type = 'triangle';
    creak.frequency.setValueAtTime(140, now);
    creak.frequency.linearRampToValueAtTime(220, now + 0.18);
    const cg = this.ctx.createGain();
    cg.gain.setValueAtTime(0.12, now);
    cg.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
    creak.connect(cg);
    cg.connect(this.masterGain);
    creak.start(now);
    creak.stop(now + 0.24);

    [440, 554.4, 659.2, 880].forEach((f, i) => {
      if (!this.ctx || !this.masterGain) return;
      const t = now + 0.14 + i * 0.07;
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, t);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.08, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.42);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.44);
    });
  }

  public playCrystalChime(): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    [523.2, 783.9, 1046.5].forEach((f, i) => {
      if (!this.ctx || !this.masterGain) return;
      const t = now + i * 0.05;
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, t);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.085, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.85);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.88);
    });
  }

  public playShieldBlock(): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    [320, 480].forEach((f, i) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      osc.type = i === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(f, now);
      osc.frequency.exponentialRampToValueAtTime(f * 0.65, now + 0.16);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(i === 0 ? 0.18 : 0.1, now);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.2);
    });
  }

  public playPerfectParry(): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    [587.3, 880, 1174.6, 1760].forEach((f, i) => {
      if (!this.ctx || !this.masterGain) return;
      const t = now + i * 0.025;
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, t);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.11, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.48);
    });
  }

  public playShieldBreak(): void {
    if (this.muted || !this.ctx || !this.masterGain || !this.noiseBuffer) return;
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1200, now);
    bp.frequency.exponentialRampToValueAtTime(220, now + 0.34);
    bp.Q.value = 1.4;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.28, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.36);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.masterGain);
    src.start(now, 0.25, 0.38);
  }

  public playChainLightning(): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(980, now);
    osc.frequency.exponentialRampToValueAtTime(260, now + 0.14);
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1600;
    bp.Q.value = 2.0;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.11, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
    osc.connect(bp);
    bp.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.18);
  }

  public playSkillUnlock(): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    [392.0, 523.2, 659.2, 783.9, 1046.5].forEach((f, i) => {
      if (!this.ctx || !this.masterGain) return;
      const t = now + i * 0.065;
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, t);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.095, t + 0.025);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.62);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.65);
    });
  }

  public playWolfHowl(): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(240, now);
    osc.frequency.exponentialRampToValueAtTime(415, now + 0.35);
    osc.frequency.exponentialRampToValueAtTime(365, now + 1.15);
    osc.frequency.exponentialRampToValueAtTime(195, now + 1.85);

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(620, now);
    bp.Q.value = 3.2;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.11, now + 0.25);
    g.gain.linearRampToValueAtTime(0.085, now + 1.25);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 1.92);

    osc.connect(bp);
    bp.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 1.95);
  }

  public playAnimalHit(strength = 0.7): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(280 + strength * 90, now);
    osc.frequency.exponentialRampToValueAtTime(95, now + 0.11);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.16 * strength, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  public playAnimalBite(): void {
    if (this.muted || !this.ctx || !this.masterGain || !this.noiseBuffer) return;
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(840, now);
    bp.Q.value = 1.6;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.24, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.masterGain);
    src.start(now, (now * 1.9) % 1.1, 0.13);
  }

  public playBearRoar(): void {
    if (this.muted || !this.ctx || !this.masterGain || !this.noiseBuffer) return;
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(118, now);
    osc.frequency.exponentialRampToValueAtTime(64, now + 0.65);

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(360, now);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.22, now + 0.08);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.7);
    osc.connect(lp);
    lp.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.72);
  }

  public playStagRoots(): void {
    if (this.muted || !this.ctx || !this.masterGain || !this.noiseBuffer) return;
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(300, now);
    lp.frequency.exponentialRampToValueAtTime(90, now + 0.52);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.26, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.55);
    src.connect(lp);
    lp.connect(g);
    g.connect(this.masterGain);
    src.start(now, 0.12, 0.56);
  }

  public playIceShard(): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1420, now);
    osc.frequency.exponentialRampToValueAtTime(640, now + 0.18);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.11, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.2);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.21);
  }

  public dispose(): void {
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.started = false;
  }
}
