import { useEffect } from 'react';
import { getTvEnvironmentSnapshot } from '../utils/legacyPolyfills';
import {
  findNextSpatialFocusTarget,
  type SpatialCandidate,
  type SpatialDirection,
} from '../utils/tvCompatLogic';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[role="button"]:not([aria-disabled="true"])',
  '[role="tab"]:not([aria-disabled="true"])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

function isEditableElement(el: Element | null): boolean {
  if (!el) return false;
  const tag = el.tagName.toLowerCase();
  if (tag === 'textarea' || tag === 'select') return true;
  if (tag === 'input') {
    const type = ((el as HTMLInputElement).type || 'text').toLowerCase();
    return !['button', 'submit', 'reset', 'checkbox', 'radio'].includes(type);
  }
  return (el as HTMLElement).isContentEditable === true;
}

function isElementVisible(el: HTMLElement): boolean {
  if (el.offsetParent === null && getComputedStyle(el).position !== 'fixed') return false;
  const style = getComputedStyle(el);
  if (style.visibility === 'hidden' || style.display === 'none' || Number(style.opacity) === 0) {
    return false;
  }
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

function mapArrowKeyToDirection(key: string): SpatialDirection | null {
  switch (key) {
    case 'ArrowUp':
    case 'Up':
      return 'up';
    case 'ArrowDown':
    case 'Down':
      return 'down';
    case 'ArrowLeft':
    case 'Left':
      return 'left';
    case 'ArrowRight':
    case 'Right':
      return 'right';
    default:
      return null;
  }
}

/**
 * Enables Android TV / TV Box remote D-Pad spatial navigation (ArrowUp/Down/Left/Right + Enter)
 * across the Home page, Download page, Login modal, and all primary controls without interfering
 * with normal desktop typing or mouse usage.
 */
export function TvRemoteNavigator() {
  useEffect(() => {
    const env = getTvEnvironmentSnapshot();

    const handleKeyDown = (e: KeyboardEvent) => {
      const direction = mapArrowKeyToDirection(e.key);
      const active = document.activeElement as HTMLElement | null;

      // Support TV Remote "Back" key when not typing in an input
      if ((e.key === 'BrowserBack' || e.key === 'GoBack') && !isEditableElement(active)) {
        if (window.history.length > 1) {
          e.preventDefault();
          window.history.back();
        }
        return;
      }

      if (!direction) return;

      // Never hijack text cursor navigation inside inputs/textareas
      if (isEditableElement(active)) return;

      // On standard desktop, only engage spatial navigation when TV mode is active
      // OR when the user already moved focus onto an interactive control via keyboard/Tab
      const isTvActive =
        env.isTvDevice ||
        document.documentElement.getAttribute('data-tv-mode') === 'true' ||
        document.documentElement.getAttribute('data-tv-remote-active') === 'true';

      const hasInteractiveFocus =
        Boolean(active && active !== document.body && active !== document.documentElement);

      if (!isTvActive && !hasInteractiveFocus) {
        return;
      }

      document.documentElement.setAttribute('data-tv-remote-active', 'true');

      // Restrict navigation inside an open modal dialog if present
      const openDialogs = Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"]')).filter(
        isElementVisible
      );
      const scopeRoot: ParentNode =
        openDialogs.length > 0 ? openDialogs[openDialogs.length - 1] : document;

      const focusables = Array.from(scopeRoot.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
        isElementVisible
      );

      if (!focusables.length) return;

      if (!active || active === document.body || active === document.documentElement || !focusables.includes(active)) {
        e.preventDefault();
        const first = focusables[0];
        first.focus();
        try {
          first.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        } catch {
          first.scrollIntoView();
        }
        return;
      }

      const originRect = active.getBoundingClientRect();
      const candidates: SpatialCandidate<HTMLElement>[] = focusables
        .filter((el) => el !== active)
        .map((el) => ({ item: el, rect: el.getBoundingClientRect() }));

      const nextTarget = findNextSpatialFocusTarget(originRect, candidates, direction);
      if (nextTarget) {
        e.preventDefault();
        nextTarget.focus();
        try {
          nextTarget.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
        } catch {
          try {
            nextTarget.scrollIntoView();
          } catch {
            // ignore
          }
        }
      }
    };

    const handlePointerDown = () => {
      if (!env.isTvDevice) {
        document.documentElement.removeAttribute('data-tv-remote-active');
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('pointerdown', handlePointerDown, { passive: true });
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('pointerdown', handlePointerDown);
    };
  }, []);

  return null;
}
