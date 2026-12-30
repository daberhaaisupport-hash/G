import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  BRAND_EXPERIENCE_STORAGE_KEY,
  canPlaySoundEffect,
  DEFAULT_BRAND_EXPERIENCE_PREFS,
  sanitizeBrandExperiencePrefs,
  type BrandExperiencePrefs,
  type SoundEffectKind,
} from '../utils/brandExperienceLogic';
import { playSubtleSound } from '../utils/soundEngine';

interface BrandExperienceContextValue {
  soundEnabled: boolean;
  prefersReducedMotion: boolean;
  setSoundEnabled: (enabled: boolean) => void;
  toggleSound: () => void;
  playSound: (kind: SoundEffectKind) => void;
}

const BrandExperienceContext = createContext<BrandExperienceContextValue | null>(null);

function readStoredPrefs(): BrandExperiencePrefs {
  try {
    const raw = window.localStorage.getItem(BRAND_EXPERIENCE_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_BRAND_EXPERIENCE_PREFS };
    return sanitizeBrandExperiencePrefs(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_BRAND_EXPERIENCE_PREFS };
  }
}

function writeStoredPrefs(prefs: BrandExperiencePrefs): void {
  try {
    window.localStorage.setItem(BRAND_EXPERIENCE_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota / private mode
  }
}

function detectReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function BrandExperienceProvider({ children }: { children: React.ReactNode }) {
  const [prefs, setPrefs] = useState<BrandExperiencePrefs>(() => readStoredPrefs());
  const [prefersReducedMotion, setPrefersReducedMotion] = useState<boolean>(() =>
    detectReducedMotion()
  );
  const lastClickSoundAtRef = useRef<number>(0);

  // Track live OS prefers-reduced-motion changes
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => {
      setPrefersReducedMotion(mq.matches);
    };
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  const playSound = useCallback(
    (kind: SoundEffectKind) => {
      if (
        !canPlaySoundEffect({
          soundEnabled: prefs.soundEnabled,
          prefersReducedMotion,
        })
      ) {
        return;
      }
      playSubtleSound(kind);
    },
    [prefs.soundEnabled, prefersReducedMotion]
  );

  const setSoundEnabled = useCallback(
    (enabled: boolean) => {
      setPrefs((prev) => {
        const next = { ...prev, soundEnabled: enabled };
        writeStoredPrefs(next);
        return next;
      });
      if (enabled && !prefersReducedMotion) {
        playSubtleSound('success');
      }
    },
    [prefersReducedMotion]
  );

  const toggleSound = useCallback(() => {
    setSoundEnabled(!prefs.soundEnabled);
  }, [prefs.soundEnabled, setSoundEnabled]);

  // Global lightweight tactile click feedback when user explicitly opts into sounds
  useEffect(() => {
    if (
      !canPlaySoundEffect({
        soundEnabled: prefs.soundEnabled,
        prefersReducedMotion,
      })
    ) {
      return;
    }

    const handleGlobalClick = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target) return;
      const interactive = target.closest('button, a[href], [role="tab"]');
      if (!interactive || interactive.hasAttribute('disabled')) return;
      if (interactive.getAttribute('data-sound-custom') === 'true') return;

      const now = performance.now();
      if (now - lastClickSoundAtRef.current < 75) return;
      lastClickSoundAtRef.current = now;
      playSubtleSound('click');
    };

    document.addEventListener('click', handleGlobalClick, { passive: true });
    return () => document.removeEventListener('click', handleGlobalClick);
  }, [prefs.soundEnabled, prefersReducedMotion]);

  const value = useMemo<BrandExperienceContextValue>(
    () => ({
      soundEnabled: prefs.soundEnabled,
      prefersReducedMotion,
      setSoundEnabled,
      toggleSound,
      playSound,
    }),
    [prefs.soundEnabled, prefersReducedMotion, setSoundEnabled, toggleSound, playSound]
  );

  return (
    <BrandExperienceContext.Provider value={value}>{children}</BrandExperienceContext.Provider>
  );
}

export function useBrandExperience(): BrandExperienceContextValue {
  const ctx = useContext(BrandExperienceContext);
  if (!ctx) {
    throw new Error('useBrandExperience must be used inside BrandExperienceProvider');
  }
  return ctx;
}
