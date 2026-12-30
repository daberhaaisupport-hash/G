/**
 * DABERHA AI — Runtime Compatibility Polyfills & Android TV Environment Initializer
 *
 * Loaded as the very first module in src/main.tsx before React or any third-party library.
 * Protects older Chromium / Android System WebView (64–110) used by Android TV, TV Box,
 * and the Downloader app from uncaught runtime TypeErrors.
 */

import { detectAndroidTvEnvironment, type TvEnvironmentSnapshot } from './tvCompatLogic';

let cachedEnv: TvEnvironmentSnapshot | null = null;

function installRuntimePolyfills(): void {
  if (typeof window === 'undefined') return;

  // 1. globalThis (Chrome < 71)
  if (typeof globalThis === 'undefined') {
    (window as unknown as { globalThis: Window }).globalThis = window;
  }

  // 2. String.prototype.replaceAll (Chrome < 85 — Android TV 9/10 WebView)
  if (typeof String.prototype.replaceAll !== 'function') {
    Object.defineProperty(String.prototype, 'replaceAll', {
      configurable: true,
      writable: true,
      value: function replaceAllPolyfill(
        this: string,
        search: string | RegExp,
        replacement: string | ((substring: string, ...args: unknown[]) => string)
      ): string {
        const str = String(this);
        if (search instanceof RegExp) {
          if (!search.global) {
            throw new TypeError('replaceAll must be called with a global RegExp');
          }
          return str.replace(search, replacement as string);
        }
        const searchStr = String(search);
        if (typeof replacement === 'function') {
          if (searchStr === '') {
            return str.replace(/(?:)/g, replacement as (m: string) => string);
          }
          return str.split(searchStr).join(replacement(searchStr));
        }
        if (searchStr === '') {
          return `${replacement}${str.split('').join(replacement)}${replacement}`;
        }
        return str.split(searchStr).join(String(replacement));
      },
    });
  }

  // 3. Object.hasOwn (Chrome < 93)
  if (typeof (Object as { hasOwn?: unknown }).hasOwn !== 'function') {
    Object.defineProperty(Object, 'hasOwn', {
      configurable: true,
      writable: true,
      value: function hasOwnPolyfill(obj: object, prop: PropertyKey): boolean {
        return Object.prototype.hasOwnProperty.call(obj, prop);
      },
    });
  }

  // 4. Object.fromEntries (Chrome < 73)
  if (typeof Object.fromEntries !== 'function') {
    Object.defineProperty(Object, 'fromEntries', {
      configurable: true,
      writable: true,
      value: function fromEntriesPolyfill(entries: Iterable<readonly [PropertyKey, unknown]>) {
        const out: Record<PropertyKey, unknown> = {};
        for (const pair of entries) {
          if (pair && pair.length >= 2) {
            out[pair[0]] = pair[1];
          }
        }
        return out;
      },
    });
  }

  // 5. Array.prototype.at & String.prototype.at (Chrome < 92)
  if (typeof Array.prototype.at !== 'function') {
    Object.defineProperty(Array.prototype, 'at', {
      configurable: true,
      writable: true,
      value: function arrayAtPolyfill<T>(this: T[], index: number): T | undefined {
        const len = this.length;
        const n = Math.trunc(index) || 0;
        const k = n >= 0 ? n : len + n;
        if (k < 0 || k >= len) return undefined;
        return this[k];
      },
    });
  }

  if (typeof String.prototype.at !== 'function') {
    Object.defineProperty(String.prototype, 'at', {
      configurable: true,
      writable: true,
      value: function stringAtPolyfill(this: string, index: number): string | undefined {
        const str = String(this);
        const len = str.length;
        const n = Math.trunc(index) || 0;
        const k = n >= 0 ? n : len + n;
        if (k < 0 || k >= len) return undefined;
        return str.charAt(k);
      },
    });
  }

  // 6. Promise.allSettled (Chrome < 76)
  if (typeof Promise.allSettled !== 'function') {
    Promise.allSettled = function allSettledPolyfill<T>(
      promises: Iterable<T | PromiseLike<T>>
    ): Promise<PromiseSettledResult<Awaited<T>>[]> {
      return Promise.all(
        Array.from(promises).map((p) =>
          Promise.resolve(p).then(
            (value) => ({ status: 'fulfilled' as const, value: value as Awaited<T> }),
            (reason) => ({ status: 'rejected' as const, reason })
          )
        )
      );
    };
  }

  // 7. structuredClone (Chrome < 98)
  if (typeof window.structuredClone !== 'function') {
    window.structuredClone = function structuredClonePolyfill<T>(value: T): T {
      if (value === null || typeof value !== 'object') return value;
      try {
        return JSON.parse(JSON.stringify(value)) as T;
      } catch {
        return Array.isArray(value) ? ([...value] as unknown as T) : ({ ...value } as T);
      }
    };
  }

  // 8. crypto.randomUUID (Chrome < 92 or non-secure WebView)
  try {
    if (window.crypto && typeof window.crypto.randomUUID !== 'function') {
      const cryptoObj = window.crypto as Crypto & { randomUUID?: () => string };
      cryptoObj.randomUUID = () => {
        const bytes = new Uint8Array(16);
        if (typeof window.crypto.getRandomValues === 'function') {
          window.crypto.getRandomValues(bytes);
        } else {
          for (let i = 0; i < 16; i += 1) {
            bytes[i] = Math.floor(Math.random() * 256);
          }
        }
        bytes[6] = (bytes[6] & 0x0f) | 0x40;
        bytes[8] = (bytes[8] & 0x3f) | 0x80;
        const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
        return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
      };
    }
  } catch {
    // Ignore read-only crypto objects in restricted WebViews
  }

  // 9. MediaQueryList.prototype.addEventListener / removeEventListener (Chrome < 83)
  try {
    if (
      typeof window.MediaQueryList !== 'undefined' &&
      window.MediaQueryList.prototype &&
      typeof window.MediaQueryList.prototype.addEventListener !== 'function' &&
      typeof window.MediaQueryList.prototype.addListener === 'function'
    ) {
      window.MediaQueryList.prototype.addEventListener = function addMqListener(
        _type: string,
        listener: EventListenerOrEventListenerObject | null
      ) {
        if (typeof listener === 'function') {
          this.addListener(listener as (this: MediaQueryList, ev: MediaQueryListEvent) => unknown);
        }
      };
      window.MediaQueryList.prototype.removeEventListener = function removeMqListener(
        _type: string,
        listener: EventListenerOrEventListenerObject | null
      ) {
        if (typeof listener === 'function') {
          this.removeListener(
            listener as (this: MediaQueryList, ev: MediaQueryListEvent) => unknown
          );
        }
      };
    }
  } catch {
    // Ignore if prototype is sealed
  }
}

export function getTvEnvironmentSnapshot(): TvEnvironmentSnapshot {
  if (cachedEnv) return cachedEnv;
  if (typeof window === 'undefined') {
    return {
      isTvDevice: false,
      isDownloaderWebView: false,
      isAndroidWebView: false,
      chromiumMajor: null,
      isLegacyChromium: false,
      needsLiteGraphics: false,
      viewportClass: 'desktop',
    };
  }

  const nav = window.navigator as Navigator & {
    deviceMemory?: number;
    hardwareConcurrency?: number;
  };
  let hasHoverPointer: boolean | null = null;
  try {
    if (typeof window.matchMedia === 'function') {
      hasHoverPointer = window.matchMedia('(hover: hover)').matches;
    }
  } catch {
    hasHoverPointer = null;
  }

  cachedEnv = detectAndroidTvEnvironment({
    userAgent: nav.userAgent || '',
    viewportWidth: window.innerWidth || document.documentElement.clientWidth || 1280,
    viewportHeight: window.innerHeight || document.documentElement.clientHeight || 720,
    deviceMemoryGb: typeof nav.deviceMemory === 'number' ? nav.deviceMemory : null,
    hardwareConcurrency:
      typeof nav.hardwareConcurrency === 'number' ? nav.hardwareConcurrency : null,
    hasHoverPointer,
  });

  return cachedEnv;
}

export function applyTvDocumentAttributes(): TvEnvironmentSnapshot {
  const env = getTvEnvironmentSnapshot();
  if (typeof document !== 'undefined' && document.documentElement) {
    const html = document.documentElement;
    if (env.isTvDevice) {
      html.setAttribute('data-tv-mode', 'true');
    }
    if (env.needsLiteGraphics) {
      html.setAttribute('data-lite-graphics', 'true');
    }
    if (env.isLegacyChromium) {
      html.setAttribute('data-legacy-chromium', 'true');
    }
    if (env.viewportClass.startsWith('tv-')) {
      html.setAttribute('data-tv-resolution', env.viewportClass);
    }
  }
  return env;
}

export function initBrowserCompatibility(): TvEnvironmentSnapshot {
  installRuntimePolyfills();
  return applyTvDocumentAttributes();
}
