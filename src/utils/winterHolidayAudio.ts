/**
 * DABERHA AI — Calm Christmas Instrumental Audio Synthesizer (Web Audio API)
 *
 * - 100% original local synthesis of public-domain Christmas carol arrangements
 *   (Silent Night, We Wish You a Merry Christmas, O Come All Ye Faithful).
 * - Zero external audio URLs, zero copyright risk, offline & PWA safe.
 * - STRICT NO-AUTOPLAY: AudioContext is created and resumed ONLY inside explicit
 *   user interactions (clicking Play or interactive controls).
 */

interface MelodyNote {
  /** MIDI note number (null = rest) */
  midi: number | null;
  /** Optional warm bass/harmony MIDI note */
  bassMidi?: number;
  /** Optional soft mid-chord MIDI note */
  chordMidi?: number;
  /** Duration in beats */
  beats: number;
}

function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/**
 * Calm, spacious music-box / celesta + warm winter pad medley (~72 BPM).
 * Public-domain carol melodies voiced in gentle C major / G major registers.
 */
const CHRISTMAS_INSTRUMENTAL_MEDLEY: MelodyNote[] = [
  // --- Silent Night (Opening Phrase, C major, peaceful 3/4 feel) ---
  { midi: 67, bassMidi: 48, chordMidi: 60, beats: 1.5 }, // G4
  { midi: 69, beats: 0.5 }, // A4
  { midi: 67, beats: 1.0 }, // G4
  { midi: 64, bassMidi: 48, chordMidi: 55, beats: 3.0 }, // E4

  { midi: 67, bassMidi: 48, chordMidi: 60, beats: 1.5 }, // G4
  { midi: 69, beats: 0.5 }, // A4
  { midi: 67, beats: 1.0 }, // G4
  { midi: 64, bassMidi: 48, chordMidi: 55, beats: 3.0 }, // E4

  { midi: 74, bassMidi: 55, chordMidi: 62, beats: 2.0 }, // D5
  { midi: 74, beats: 1.0 }, // D5
  { midi: 71, bassMidi: 55, chordMidi: 59, beats: 3.0 }, // B4

  { midi: 72, bassMidi: 48, chordMidi: 60, beats: 2.0 }, // C5
  { midi: 72, beats: 1.0 }, // C5
  { midi: 67, bassMidi: 48, chordMidi: 64, beats: 3.0 }, // G4

  { midi: 69, bassMidi: 53, chordMidi: 60, beats: 2.0 }, // A4
  { midi: 69, beats: 1.0 }, // A4
  { midi: 72, bassMidi: 53, chordMidi: 65, beats: 1.5 }, // C5
  { midi: 71, beats: 0.5 }, // B4
  { midi: 69, beats: 1.0 }, // A4
  { midi: 67, bassMidi: 48, chordMidi: 64, beats: 1.5 }, // G4
  { midi: 69, beats: 0.5 }, // A4
  { midi: 67, beats: 1.0 }, // G4
  { midi: 64, bassMidi: 48, chordMidi: 60, beats: 3.0 }, // E4

  { midi: 74, bassMidi: 55, chordMidi: 62, beats: 2.0 }, // D5
  { midi: 74, beats: 1.0 }, // D5
  { midi: 77, bassMidi: 55, chordMidi: 65, beats: 1.5 }, // F5
  { midi: 74, beats: 0.5 }, // D5
  { midi: 71, beats: 1.0 }, // B4
  { midi: 72, bassMidi: 48, chordMidi: 64, beats: 3.0 }, // C5
  { midi: 76, bassMidi: 48, chordMidi: 60, beats: 3.0 }, // E5

  { midi: 72, bassMidi: 55, chordMidi: 64, beats: 1.0 }, // C5
  { midi: 67, beats: 1.0 }, // G4
  { midi: 64, beats: 1.0 }, // E4
  { midi: 67, bassMidi: 55, chordMidi: 59, beats: 1.5 }, // G4
  { midi: 65, beats: 0.5 }, // F4
  { midi: 62, beats: 1.0 }, // D4
  { midi: 60, bassMidi: 48, chordMidi: 64, beats: 4.0 }, // C4 (warm resolve)
  { midi: null, beats: 2.0 }, // gentle winter breath

  // --- We Wish You a Merry Christmas (Gentle Music-Box Variation) ---
  { midi: 67, bassMidi: 48, chordMidi: 60, beats: 1.0 }, // G4
  { midi: 72, bassMidi: 48, chordMidi: 64, beats: 1.0 }, // C5
  { midi: 72, beats: 0.5 },
  { midi: 74, beats: 0.5 },
  { midi: 72, beats: 0.5 },
  { midi: 71, beats: 0.5 },
  { midi: 69, bassMidi: 53, chordMidi: 60, beats: 1.0 }, // A4
  { midi: 69, beats: 1.0 },
  { midi: 69, beats: 1.0 },

  { midi: 74, bassMidi: 50, chordMidi: 62, beats: 1.0 }, // D5
  { midi: 74, beats: 0.5 },
  { midi: 76, beats: 0.5 },
  { midi: 74, beats: 0.5 },
  { midi: 72, beats: 0.5 },
  { midi: 71, bassMidi: 55, chordMidi: 62, beats: 1.0 }, // B4
  { midi: 67, beats: 1.0 },
  { midi: 67, beats: 1.0 },

  { midi: 76, bassMidi: 52, chordMidi: 64, beats: 1.0 }, // E5
  { midi: 76, beats: 0.5 },
  { midi: 77, beats: 0.5 },
  { midi: 76, beats: 0.5 },
  { midi: 74, beats: 0.5 },
  { midi: 72, bassMidi: 57, chordMidi: 64, beats: 1.0 }, // C5
  { midi: 69, beats: 1.0 },
  { midi: 67, beats: 0.5 },
  { midi: 67, beats: 0.5 },

  { midi: 69, bassMidi: 53, chordMidi: 60, beats: 1.0 }, // A4
  { midi: 74, bassMidi: 55, chordMidi: 62, beats: 1.0 }, // D5
  { midi: 71, bassMidi: 55, chordMidi: 59, beats: 1.0 }, // B4
  { midi: 72, bassMidi: 48, chordMidi: 64, beats: 3.5 }, // C5
  { midi: null, beats: 2.5 }, // peaceful pause before loop
];

const BEAT_DURATION_SEC = 0.72; // ~83 BPM relaxed winter tempo

export class WinterHolidayAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private warmFilter: BiquadFilterNode | null = null;
  private playing = false;
  private muted = false;
  private volume = 0.36;
  private noteIndex = 0;
  private nextNoteTime = 0;
  private schedulerTimer: number | null = null;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    if (!this.ctx) {
      try {
        this.ctx = new AudioCtx();
        this.masterGain = this.ctx.createGain();
        this.musicGain = this.ctx.createGain();
        this.warmFilter = this.ctx.createBiquadFilter();

        this.warmFilter.type = 'lowpass';
        this.warmFilter.frequency.value = 2600;
        this.warmFilter.Q.value = 0.65;

        this.musicGain.connect(this.warmFilter);
        this.warmFilter.connect(this.masterGain);
        this.masterGain.connect(this.ctx.destination);
        this.applyGainNow();
      } catch {
        this.ctx = null;
        return null;
      }
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => undefined);
    }

    return this.ctx;
  }

  private applyGainNow(): void {
    if (!this.ctx || !this.masterGain) return;
    const target = this.muted ? 0.0001 : Math.max(0.0001, this.volume * 0.42);
    const now = this.ctx.currentTime;
    try {
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(target, now, 0.06);
    } catch {
      this.masterGain.gain.value = target;
    }
  }

  private scheduleNote(note: MelodyNote, startTime: number): void {
    if (!this.ctx || !this.musicGain) return;
    const durSec = note.beats * BEAT_DURATION_SEC;

    // 1. Primary Celesta / Winter Music-Box Voice
    if (note.midi !== null) {
      const freq = midiToHz(note.midi);
      const osc = this.ctx.createOscillator();
      const overtone = this.ctx.createOscillator();
      const env = this.ctx.createGain();
      const overtoneGain = this.ctx.createGain();

      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, startTime);

      // Gentle crystalline bell overtone (+1 octave, very soft)
      overtone.type = 'sine';
      overtone.frequency.setValueAtTime(freq * 2, startTime);
      overtoneGain.gain.setValueAtTime(0.16, startTime);

      env.gain.setValueAtTime(0.0001, startTime);
      env.gain.linearRampToValueAtTime(0.32, startTime + 0.025);
      env.gain.exponentialRampToValueAtTime(0.06, startTime + Math.min(durSec * 0.85, 1.4));
      env.gain.exponentialRampToValueAtTime(0.0001, startTime + durSec + 0.35);

      osc.connect(env);
      overtone.connect(overtoneGain);
      overtoneGain.connect(env);
      env.connect(this.musicGain);

      osc.start(startTime);
      overtone.start(startTime);
      osc.stop(startTime + durSec + 0.4);
      overtone.stop(startTime + durSec + 0.4);
    }

    // 2. Warm Winter Harp / Soft String Pad Accompaniment
    const padNotes = [note.bassMidi, note.chordMidi].filter(
      (n): n is number => typeof n === 'number'
    );
    padNotes.forEach((midi, idx) => {
      if (!this.ctx || !this.musicGain) return;
      const padOsc = this.ctx.createOscillator();
      const padEnv = this.ctx.createGain();
      const padDur = Math.max(durSec * 1.4, 1.6);

      padOsc.type = 'sine';
      padOsc.frequency.setValueAtTime(midiToHz(midi), startTime);

      const peak = idx === 0 ? 0.16 : 0.11;
      padEnv.gain.setValueAtTime(0.0001, startTime);
      padEnv.gain.linearRampToValueAtTime(peak, startTime + 0.18);
      padEnv.gain.exponentialRampToValueAtTime(0.0001, startTime + padDur + 0.35);

      padOsc.connect(padEnv);
      padEnv.connect(this.musicGain);
      padOsc.start(startTime);
      padOsc.stop(startTime + padDur + 0.4);
    });
  }

  private tickScheduler = (): void => {
    if (!this.playing || !this.ctx) return;

    const lookAheadSec = 0.25;
    while (this.nextNoteTime < this.ctx.currentTime + lookAheadSec) {
      const note = CHRISTMAS_INSTRUMENTAL_MEDLEY[this.noteIndex];
      this.scheduleNote(note, this.nextNoteTime);
      this.nextNoteTime += note.beats * BEAT_DURATION_SEC;
      this.noteIndex = (this.noteIndex + 1) % CHRISTMAS_INSTRUMENTAL_MEDLEY.length;
    }
  };

  /**
   * Must ONLY be invoked in response to an explicit user gesture (Play click).
   */
  public play(): boolean {
    const ctx = this.ensureContext();
    if (!ctx) return false;
    if (this.playing) return true;

    this.playing = true;
    this.nextNoteTime = ctx.currentTime + 0.08;
    this.applyGainNow();
    this.tickScheduler();

    if (this.schedulerTimer !== null) {
      window.clearInterval(this.schedulerTimer);
    }
    this.schedulerTimer = window.setInterval(this.tickScheduler, 100);
    return true;
  }

  public pause(): void {
    this.playing = false;
    if (this.schedulerTimer !== null) {
      window.clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
    if (this.ctx && this.musicGain) {
      const now = this.ctx.currentTime;
      try {
        this.musicGain.gain.cancelScheduledValues(now);
        this.musicGain.gain.setTargetAtTime(0.0001, now, 0.05);
        window.setTimeout(() => {
          if (!this.playing && this.ctx && this.musicGain) {
            this.musicGain.gain.setValueAtTime(1, this.ctx.currentTime);
            if (this.ctx.state === 'running') {
              void this.ctx.suspend().catch(() => undefined);
            }
          }
        }, 180);
      } catch {
        // Ignore teardown race
      }
    }
  }

  public setVolume(nextVolume: number): void {
    this.volume = Math.min(1, Math.max(0, nextVolume));
    this.applyGainNow();
  }

  public setMuted(nextMuted: boolean): void {
    this.muted = nextMuted;
    this.applyGainNow();
  }

  public isPlaying(): boolean {
    return this.playing;
  }

  /**
   * Ultra-soft winter chime for interactive feedback (respects muted state and user gesture).
   */
  public playFestiveChime(kind: 'click' | 'success' = 'click'): void {
    if (this.muted || this.volume <= 0.01) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;

    const now = ctx.currentTime;
    const freqs = kind === 'success' ? [1046.5, 1318.5, 1568] : [1318.5, 1760];
    const baseGain = kind === 'success' ? 0.07 : 0.038;

    try {
      freqs.forEach((hz, idx) => {
        const startAt = now + idx * 0.035;
        const osc = ctx.createOscillator();
        const env = ctx.createGain();

        osc.type = 'sine';
        osc.frequency.setValueAtTime(hz, startAt);

        env.gain.setValueAtTime(0.0001, startAt);
        env.gain.linearRampToValueAtTime(baseGain, startAt + 0.008);
        env.gain.exponentialRampToValueAtTime(0.0001, startAt + (kind === 'success' ? 0.28 : 0.12));

        osc.connect(env);
        env.connect(this.masterGain!);
        osc.start(startAt);
        osc.stop(startAt + 0.32);
      });
    } catch {
      // Never block UI interactions
    }
  }

  public dispose(): void {
    this.pause();
    if (this.ctx) {
      void this.ctx.close().catch(() => undefined);
      this.ctx = null;
      this.masterGain = null;
      this.musicGain = null;
      this.warmFilter = null;
    }
  }
}
