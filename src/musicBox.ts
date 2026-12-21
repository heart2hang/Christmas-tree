// Pure Web Audio API Crystal Music Box Synthesizer
// Zero external audio dependencies — dreamy bell harmonics + starry stereo shimmer delay.

type BeatCallback = (intensity: number) => void;

interface NoteEvent {
  freq: number;       // Main melody note Hz (0 = rest)
  harmony?: number;   // Optional soft lower music-box tine Hz
  beats: number;      // Duration in beats
}

// Note frequencies (Hz) — bright crystalline music box register (C5 - G6)
const N = {
  G4: 392.0, A4: 440.0, B4: 493.88,
  C5: 523.25, D5: 587.33, E5: 659.25, F5: 698.46, Fs5: 739.99, G5: 783.99, A5: 880.0, B5: 987.77,
  C6: 1046.5, D6: 1174.66, E6: 1318.51, F6: 1396.91, G6: 1567.98
};

// Seamless Christmas Music Box Medley:
// "We Wish You a Merry Christmas" -> "Silent Night" (dreamy lullaby)
const MELODY: NoteEvent[] = [
  // --- We Wish You a Merry Christmas (Key of G / C) ---
  { freq: N.G5, beats: 1 },
  { freq: N.C6, harmony: N.C5, beats: 1 },
  { freq: N.C6, beats: 0.5 },
  { freq: N.D6, beats: 0.5 },
  { freq: N.C6, beats: 0.5 },
  { freq: N.B5, beats: 0.5 },
  { freq: N.A5, harmony: N.A4, beats: 1 },
  { freq: N.A5, beats: 1 },
  { freq: N.A5, beats: 1 },

  { freq: N.D6, harmony: N.D5, beats: 1 },
  { freq: N.D6, beats: 0.5 },
  { freq: N.E6, beats: 0.5 },
  { freq: N.D6, beats: 0.5 },
  { freq: N.C6, beats: 0.5 },
  { freq: N.B5, harmony: N.G4, beats: 1 },
  { freq: N.G5, beats: 1 },
  { freq: N.G5, beats: 1 },

  { freq: N.E6, harmony: N.E5, beats: 1 },
  { freq: N.E6, beats: 0.5 },
  { freq: N.F6, beats: 0.5 },
  { freq: N.E6, beats: 0.5 },
  { freq: N.D6, beats: 0.5 },
  { freq: N.C6, harmony: N.A4, beats: 1 },
  { freq: N.A5, beats: 1 },
  { freq: N.G5, beats: 0.5 },
  { freq: N.G5, beats: 0.5 },

  { freq: N.A5, harmony: N.F5, beats: 1 },
  { freq: N.D6, harmony: N.G5, beats: 1 },
  { freq: N.B5, harmony: N.G4, beats: 1 },
  { freq: N.C6, harmony: N.C5, beats: 2.5 },
  { freq: 0, beats: 1.5 },

  // --- Silent Night (Gentle Crystal Lullaby) ---
  { freq: N.G5, harmony: N.C5, beats: 1.5 },
  { freq: N.A5, beats: 0.5 },
  { freq: N.G5, beats: 1 },
  { freq: N.E5, harmony: N.C5, beats: 2.5 },
  { freq: 0, beats: 0.5 },

  { freq: N.G5, harmony: N.C5, beats: 1.5 },
  { freq: N.A5, beats: 0.5 },
  { freq: N.G5, beats: 1 },
  { freq: N.E5, harmony: N.C5, beats: 2.5 },
  { freq: 0, beats: 0.5 },

  { freq: N.D6, harmony: N.G5, beats: 2 },
  { freq: N.D6, beats: 1 },
  { freq: N.B5, harmony: N.G4, beats: 2.5 },
  { freq: 0, beats: 0.5 },

  { freq: N.C6, harmony: N.E5, beats: 2 },
  { freq: N.C6, beats: 1 },
  { freq: N.G5, harmony: N.C5, beats: 2.5 },
  { freq: 0, beats: 0.5 },

  { freq: N.A5, harmony: N.F5, beats: 2 },
  { freq: N.A5, beats: 1 },
  { freq: N.C6, harmony: N.F5, beats: 1.5 },
  { freq: N.B5, beats: 0.5 },
  { freq: N.A5, beats: 1 },
  { freq: N.G5, harmony: N.E5, beats: 1.5 },
  { freq: N.A5, beats: 0.5 },
  { freq: N.G5, beats: 1 },
  { freq: N.E5, harmony: N.C5, beats: 2.5 },
  { freq: 0, beats: 0.5 },

  { freq: N.D6, harmony: N.G5, beats: 2 },
  { freq: N.D6, beats: 1 },
  { freq: N.F6, harmony: N.B4, beats: 1.5 },
  { freq: N.D6, beats: 0.5 },
  { freq: N.B5, beats: 1 },
  { freq: N.C6, harmony: N.C5, beats: 2.5 },
  { freq: N.E6, harmony: N.G5, beats: 2.5 },
  { freq: N.C6, harmony: N.C5, beats: 1.5 },
  { freq: N.G5, beats: 0.5 },
  { freq: N.E5, beats: 1 },
  { freq: N.G5, harmony: N.G4, beats: 1.5 },
  { freq: N.F5, beats: 0.5 },
  { freq: N.D5, beats: 1 },
  { freq: N.C5, harmony: N.C5, beats: 3 },
  { freq: 0, beats: 1.5 }
];

export class CrystalMusicBox {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private delayBus: GainNode | null = null;
  private isPlaying = false;
  private timerId: number | null = null;
  private noteIndex = 0;
  private onBeat: BeatCallback | null = null;
  private readonly beatSeconds = 0.44; // Gentle dreamy tempo (~136 eighth-feel / ~68 lullaby feel)

  public setBeatCallback(cb: BeatCallback | null) {
    this.onBeat = cb;
  }

  private ensureContext(): AudioContext {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();

      // Master output gain
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.38;
      this.masterGain.connect(this.ctx.destination);

      // Starry stereo shimmer delay (gives authentic resonant music-box space)
      this.delayBus = this.ctx.createGain();
      this.delayBus.gain.value = 0.36;

      const delayL = this.ctx.createDelay(1.0);
      delayL.delayTime.value = 0.27;
      const delayR = this.ctx.createDelay(1.0);
      delayR.delayTime.value = 0.41;

      const lpFilter = this.ctx.createBiquadFilter();
      lpFilter.type = 'lowpass';
      lpFilter.frequency.value = 3400;

      const feedback = this.ctx.createGain();
      feedback.gain.value = 0.34;

      this.delayBus.connect(delayL);
      this.delayBus.connect(delayR);
      delayL.connect(lpFilter);
      delayR.connect(lpFilter);
      lpFilter.connect(feedback);
      feedback.connect(delayL);
      lpFilter.connect(this.masterGain);
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  // Synthesize a single crystalline music-box tine pluck
  private playTine(freq: number, volume = 0.22, decay = 1.9, startOffset = 0) {
    const ctx = this.ensureContext();
    if (!this.masterGain || !this.delayBus) return;
    const now = ctx.currentTime + startOffset;

    // 1. Pure fundamental sine
    const osc1 = ctx.createOscillator();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(freq, now);

    // 2. Soft octave shimmer overtone (slightly detuned for sparkle)
    const osc2 = ctx.createOscillator();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(freq * 2.0018, now);

    // 3. Delicate metallic bell transient (2.76x inharmonic tine ping, quick fade)
    const oscBell = ctx.createOscillator();
    oscBell.type = 'triangle';
    oscBell.frequency.setValueAtTime(freq * 2.756, now);

    const g1 = ctx.createGain();
    g1.gain.setValueAtTime(0.0001, now);
    g1.gain.linearRampToValueAtTime(volume, now + 0.008);
    g1.gain.exponentialRampToValueAtTime(0.0001, now + decay);

    const g2 = ctx.createGain();
    g2.gain.setValueAtTime(0.0001, now);
    g2.gain.linearRampToValueAtTime(volume * 0.24, now + 0.006);
    g2.gain.exponentialRampToValueAtTime(0.0001, now + decay * 0.55);

    const gBell = ctx.createGain();
    gBell.gain.setValueAtTime(0.0001, now);
    gBell.gain.linearRampToValueAtTime(volume * 0.14, now + 0.003);
    gBell.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);

    osc1.connect(g1);
    osc2.connect(g2);
    oscBell.connect(gBell);

    g1.connect(this.masterGain);
    g2.connect(this.masterGain);
    gBell.connect(this.masterGain);

    g1.connect(this.delayBus);
    g2.connect(this.delayBus);

    osc1.start(now);
    osc2.start(now);
    oscBell.start(now);

    osc1.stop(now + decay + 0.05);
    osc2.stop(now + decay * 0.6 + 0.05);
    oscBell.stop(now + 0.15);
  }

  private scheduleNext = () => {
    if (!this.isPlaying) return;
    const ev = MELODY[this.noteIndex];
    this.noteIndex = (this.noteIndex + 1) % MELODY.length;

    if (ev.freq > 0) {
      this.playTine(ev.freq, 0.22, Math.max(1.4, ev.beats * 1.1));
      if (ev.harmony) {
        this.playTine(ev.harmony, 0.11, 2.2, 0.02);
      }
      this.onBeat?.(ev.harmony ? 1.0 : 0.65);
    }

    const delayMs = ev.beats * this.beatSeconds * 1000;
    this.timerId = window.setTimeout(this.scheduleNext, delayMs);
  };

  public start() {
    if (this.isPlaying) return;
    this.ensureContext();
    this.isPlaying = true;
    this.scheduleNext();
  }

  public stop() {
    this.isPlaying = false;
    if (this.timerId !== null) {
      window.clearTimeout(this.timerId);
      this.timerId = null;
    }
  }

  public toggle(): boolean {
    if (this.isPlaying) {
      this.stop();
      return false;
    }
    this.start();
    return true;
  }

  // Stage 1: Gathering shimmer chord when the base starlight sigil charges
  public playWishChargeSound() {
    if (!this.isPlaying && !this.ctx) return;
    try {
      const gather = [N.G4, N.C5, N.D5, N.G5];
      gather.forEach((f, idx) => {
        this.playTine(f, 0.11, 1.5, idx * 0.11);
      });
    } catch {
      // ignore audio context errors
    }
  }

  // Stage 2: Magical ascending crystal harp cascade during twin-helix ascent
  public playWishLaunchChime() {
    if (!this.isPlaying && !this.ctx) return;
    try {
      const notes = [N.C5, N.D5, N.E5, N.G5, N.A5, N.B5, N.C6, N.D6, N.E6, N.G6];
      notes.forEach((f, idx) => {
        this.playTine(f, 0.12 + idx * 0.008, 1.45, idx * 0.085);
      });
    } catch {
      // ignore audio context errors
    }
  }

  // Stage 3: Lush supernova major-9th celesta chord + cascading sparkle rain on summit burst
  public playWishBurstChime() {
    if (!this.isPlaying && !this.ctx) return;
    try {
      const chord = [N.C5, N.G5, N.B5, N.D6, N.E6, N.G6];
      chord.forEach((f, idx) => {
        this.playTine(f, 0.17, 2.9, idx * 0.028);
      });
      // Delicate sparkling starlight waterfall tail
      const rain = [N.G6, N.E6, N.D6, N.C6, N.B5, N.G5];
      rain.forEach((f, idx) => {
        this.playTine(f, 0.085, 1.8, 0.45 + idx * 0.12);
      });
    } catch {
      // ignore audio context errors
    }
  }

  public dispose() {
    this.stop();
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
