/**
 * DABERHA AI — Lightweight Web Audio API Sound Engine
 * Zero external audio assets, zero network overhead, lazy AudioContext creation.
 */

import { SOUND_PROFILES, type SoundEffectKind } from './brandExperienceLogic';

let sharedAudioContext: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;

  if (!sharedAudioContext) {
    try {
      sharedAudioContext = new AudioCtx();
    } catch {
      return null;
    }
  }

  if (sharedAudioContext.state === 'suspended') {
    void sharedAudioContext.resume().catch(() => undefined);
  }

  return sharedAudioContext;
}

export function playSubtleSound(kind: SoundEffectKind): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  const profile = SOUND_PROFILES[kind];
  const now = ctx.currentTime;

  try {
    if (kind === 'click') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = profile.type;
      osc.frequency.setValueAtTime(profile.frequenciesHz[0], now);
      osc.frequency.exponentialRampToValueAtTime(profile.frequenciesHz[1], now + profile.durationSec);

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(profile.peakGain, now + 0.006);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + profile.durationSec);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + profile.durationSec + 0.01);
      return;
    }

    // Two-note gentle harmonic motif for 'success' and 'alert'
    profile.frequenciesHz.forEach((freq, idx) => {
      const startAt = now + idx * profile.stepDelaySec;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = profile.type;
      osc.frequency.setValueAtTime(freq, startAt);

      gain.gain.setValueAtTime(0.0001, startAt);
      gain.gain.linearRampToValueAtTime(profile.peakGain, startAt + 0.014);
      gain.gain.exponentialRampToValueAtTime(0.0001, startAt + profile.durationSec);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(startAt);
      osc.stop(startAt + profile.durationSec + 0.015);
    });
  } catch {
    // Never interrupt UI interactions if browser blocks autoplay
  }
}
