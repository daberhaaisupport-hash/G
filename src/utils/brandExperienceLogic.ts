/**
 * DABERHA AI — Brand Experience Logic (Optional Sound Design)
 * Pure deterministic rules for optional subtle UI sound feedback.
 * Zero intro splash delay — homepage opens immediately on first paint.
 */

export type SoundEffectKind = 'click' | 'success' | 'alert';

export interface BrandExperiencePrefs {
  /** Optional subtle UI sounds — strictly OFF by default until user enables */
  soundEnabled: boolean;
}

export const BRAND_EXPERIENCE_STORAGE_KEY = 'daberha_brand_experience_v1';

export const DEFAULT_BRAND_EXPERIENCE_PREFS: Readonly<BrandExperiencePrefs> = Object.freeze({
  soundEnabled: false,
});

export interface SoundToneSpec {
  type: 'sine' | 'triangle';
  frequenciesHz: readonly number[];
  durationSec: number;
  peakGain: number;
  stepDelaySec: number;
}

/** Subtle luxury acoustic envelopes — low gain, short decay, zero harshness */
export const SOUND_PROFILES: Readonly<Record<SoundEffectKind, SoundToneSpec>> = Object.freeze({
  click: {
    type: 'sine',
    frequenciesHz: [620, 440],
    durationSec: 0.045,
    peakGain: 0.026,
    stepDelaySec: 0,
  },
  success: {
    type: 'triangle',
    frequenciesHz: [523.25, 659.25], // C5 -> E5 soft major third
    durationSec: 0.14,
    peakGain: 0.032,
    stepDelaySec: 0.055,
  },
  alert: {
    type: 'sine',
    frequenciesHz: [440, 349.23], // A4 -> F4 gentle calm alert
    durationSec: 0.13,
    peakGain: 0.03,
    stepDelaySec: 0.065,
  },
});

export function sanitizeBrandExperiencePrefs(raw: unknown): BrandExperiencePrefs {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_BRAND_EXPERIENCE_PREFS };
  }
  const obj = raw as Record<string, unknown>;
  return {
    soundEnabled:
      typeof obj.soundEnabled === 'boolean'
        ? obj.soundEnabled
        : DEFAULT_BRAND_EXPERIENCE_PREFS.soundEnabled,
  };
}

/**
 * Determines whether a subtle UI sound effect should play.
 * Strictly blocked when sound is disabled (default) or user prefers reduced motion.
 */
export function canPlaySoundEffect(params: {
  soundEnabled: boolean;
  prefersReducedMotion: boolean;
}): boolean {
  return params.soundEnabled && !params.prefersReducedMotion;
}
