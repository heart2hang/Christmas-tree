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
  private handoffTimerId: number | null = null;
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
    if (this.handoffTimerId !== null) {
      window.clearTimeout(this.handoffTimerId);
      this.handoffTimerId = null;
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

  // Bespoke 3.4s Galaxy Warp Entrance Soundtrack:
  // Cosmic warm synth pad swell + filtered stardust whoosh + ascending crystal harp arpeggio
  // + luminous arrival major-9th bell bloom -> seamless handoff into Christmas Music Box!
  public playGalaxyWarpTheme(autoContinueMusicBox = true) {
    const ctx = this.ensureContext();
    if (!this.masterGain || !this.delayBus) return;

    // Pause any running music-box loop during the 3.4s warp soundtrack
    if (this.timerId !== null) {
      window.clearTimeout(this.timerId);
      this.timerId = null;
    }
    if (this.handoffTimerId !== null) {
      window.clearTimeout(this.handoffTimerId);
      this.handoffTimerId = null;
    }

    const now = ctx.currentTime;

    // 1. Deep Cosmic Hyperspace Synth Pad (C3 + G3 + D4 warm open fifths with sweeping low-pass filter)
    const padFilter = ctx.createBiquadFilter();
    padFilter.type = 'lowpass';
    padFilter.frequency.setValueAtTime(220, now);
    padFilter.frequency.exponentialRampToValueAtTime(2400, now + 2.35);
    padFilter.frequency.exponentialRampToValueAtTime(700, now + 3.8);
    padFilter.Q.value = 1.6;

    const padGain = ctx.createGain();
    padGain.gain.setValueAtTime(0.0001, now);
    padGain.gain.linearRampToValueAtTime(0.18, now + 0.9);
    padGain.gain.setValueAtTime(0.18, now + 2.3);
    padGain.gain.exponentialRampToValueAtTime(0.0001, now + 4.1);

    padFilter.connect(padGain);
    padGain.connect(this.masterGain);
    padGain.connect(this.delayBus);

    const padFreqs = [130.81, 196.0, 261.63, 293.66]; // C3, G3, C4, D4
    padFreqs.forEach((f, i) => {
      const osc = ctx.createOscillator();
      osc.type = i % 2 === 0 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(f * 0.985, now);
      osc.frequency.exponentialRampToValueAtTime(f, now + 1.2);
      const voiceGain = ctx.createGain();
      voiceGain.gain.value = i === 0 ? 0.38 : 0.22;
      osc.connect(voiceGain);
      voiceGain.connect(padFilter);
      osc.start(now);
      osc.stop(now + 4.2);
    });

    // 2. Soft Silky Stardust Warp Whoosh (band-pass filtered white noise sweeping upward)
    const noiseLen = Math.floor(ctx.sampleRate * 3.0);
    const noiseBuf = ctx.createBuffer(1, noiseLen, ctx.sampleRate);
    const channelData = noiseBuf.getChannelData(0);
    for (let i = 0; i < noiseLen; i++) {
      channelData[i] = Math.random() * 2 - 1;
    }
    const noiseSrc = ctx.createBufferSource();
    noiseSrc.buffer = noiseBuf;

    const whooshFilter = ctx.createBiquadFilter();
    whooshFilter.type = 'bandpass';
    whooshFilter.Q.value = 2.4;
    whooshFilter.frequency.setValueAtTime(320, now);
    whooshFilter.frequency.exponentialRampToValueAtTime(2200, now + 1.65);
    whooshFilter.frequency.exponentialRampToValueAtTime(520, now + 2.9);

    const whooshGain = ctx.createGain();
    whooshGain.gain.setValueAtTime(0.0001, now);
    whooshGain.gain.linearRampToValueAtTime(0.055, now + 1.2);
    whooshGain.gain.exponentialRampToValueAtTime(0.0001, now + 2.95);

    noiseSrc.connect(whooshFilter);
    whooshFilter.connect(whooshGain);
    whooshGain.connect(this.masterGain);
    noiseSrc.start(now);
    noiseSrc.stop(now + 3.0);

    // 3. Ascending Starlight Harp Cascade synced to flying through the Milky Way (0.15s -> 2.15s)
    const warpRun = [
      { f: N.G4, t: 0.15, v: 0.1 },
      { f: N.C5, t: 0.34, v: 0.12 },
      { f: N.D5, t: 0.52, v: 0.13 },
      { f: N.E5, t: 0.7, v: 0.14 },
      { f: N.G5, t: 0.88, v: 0.15 },
      { f: N.A5, t: 1.06, v: 0.15 },
      { f: N.B5, t: 1.24, v: 0.16 },
      { f: N.C6, t: 1.44, v: 0.17 },
      { f: N.D6, t: 1.64, v: 0.17 },
      { f: N.E6, t: 1.84, v: 0.18 },
      { f: N.G6, t: 2.06, v: 0.19 }
    ];
    warpRun.forEach((n) => {
      this.playTine(n.f, n.v, 1.9, n.t);
    });

    // 4. Grand Luminous Arrival Chord right as the pink Christmas tree blooms (2.35s)
    const arrivalChord = [N.C5, N.G5, N.B5, N.D6, N.E6, N.G6];
    arrivalChord.forEach((f, idx) => {
      this.playTine(f, 0.16, 3.0, 2.35 + idx * 0.032);
    });
    this.onBeat?.(1.0);

    // 5. Seamlessly hand off into the Christmas Music Box medley once warp finishes
    if (autoContinueMusicBox) {
      this.isPlaying = true;
      this.noteIndex = 0;
      this.handoffTimerId = window.setTimeout(() => {
        this.handoffTimerId = null;
        if (this.isPlaying) {
          this.scheduleNext();
        }
      }, 3650);
    }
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
