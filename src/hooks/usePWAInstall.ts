import { useCallback, useEffect, useState } from 'react';
import { registerSW } from 'virtual:pwa-register';
import { getTvEnvironmentSnapshot } from '../utils/legacyPolyfills';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

let swRegistered = false;

/**
 * Registers the auto-updating service worker once and checks for website updates
 * on focus and at regular intervals so every installed Android app receives
 * platform updates automatically without manual reinstallation.
 * Skipped inside Android TV / Downloader WebViews to prevent stale-cache white screens.
 */
export function ensurePwaAutoUpdateRegistered(): void {
  if (swRegistered || typeof window === 'undefined') return;
  swRegistered = true;

  try {
    const env = getTvEnvironmentSnapshot();
    if (env.isDownloaderWebView || env.isAndroidWebView) {
      return;
    }
    if (!('serviceWorker' in navigator)) {
      return;
    }

    const updateSW = registerSW({
      immediate: true,
      onNeedRefresh() {
        // Auto-apply new website update cleanly
        void updateSW(true);
      },
      onRegisteredSW(_swUrl, registration) {
        if (!registration) return;

        const checkForUpdates = () => {
          void registration.update().catch(() => {});
        };

        // Check for updates every 15 minutes and when returning to the app
        window.setInterval(checkForUpdates, 15 * 60 * 1000);
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') {
            checkForUpdates();
          }
        });
      },
    });
  } catch {
    // Gracefully ignore in unsupported or restricted sandbox contexts
  }
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);

  useEffect(() => {
    ensurePwaAutoUpdateRegistered();

    let standaloneMedia = false;
    try {
      if (typeof window.matchMedia === 'function') {
        standaloneMedia = window.matchMedia('(display-mode: standalone)').matches;
      }
    } catch {
      standaloneMedia = false;
    }
    const isStandalone =
      standaloneMedia ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    setIsInstalled(isStandalone);

    const userAgent = (window.navigator.userAgent || '').toLowerCase();
    setIsIOS(/iphone|ipad|ipod/.test(userAgent));

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const install = useCallback(async () => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setIsInstalled(true);
      setDeferredPrompt(null);
      return true;
    }
    return false;
  }, [deferredPrompt]);

  return {
    isInstallable: Boolean(deferredPrompt),
    isInstalled,
    isIOS,
    install,
  };
}

export function useOnlineStatus(): boolean {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  return isOnline;
}
