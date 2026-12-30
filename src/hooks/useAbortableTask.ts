import { useCallback, useEffect, useRef, useState } from 'react';

export interface AbortableTaskState {
  busy: boolean;
  elapsedSec: number;
  error: string | null;
  setError: (msg: string | null) => void;
  stop: () => void;
  run: <T>(
    executor: (signal: AbortSignal) => Promise<T>,
    options?: { timeoutMs?: number; onSuccess?: (value: T) => void }
  ) => Promise<T | undefined>;
}

/**
 * Shared client-side task lifecycle hook for all AI tools:
 * - Hard client timeout (prevents infinite loading spinners)
 * - Instant Stop button (aborts live HTTP request & server AI execution)
 * - Live elapsed seconds indicator
 * - Duplicate-click protection
 * - Automatic abort on component unmount / tool switch
 */
export function useAbortableTask(defaultTimeoutMs = 30_000): AbortableTaskState {
  const [busy, setBusy] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const busyRef = useRef(false);
  const reasonRef = useRef<'none' | 'manual' | 'timeout'>('none');

  useEffect(() => {
    if (!busy) {
      setElapsedSec(0);
      return;
    }
    const started = Date.now();
    const timer = window.setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - started) / 1000));
    }, 500);
    return () => window.clearInterval(timer);
  }, [busy]);

  useEffect(() => {
    return () => {
      reasonRef.current = 'manual';
      abortRef.current?.abort();
    };
  }, []);

  const stop = useCallback(() => {
    if (!abortRef.current) return;
    reasonRef.current = 'manual';
    abortRef.current.abort();
    abortRef.current = null;
    busyRef.current = false;
    setBusy(false);
  }, []);

  const run = useCallback(
    async <T,>(
      executor: (signal: AbortSignal) => Promise<T>,
      options?: { timeoutMs?: number; onSuccess?: (value: T) => void }
    ): Promise<T | undefined> => {
      if (busyRef.current) return undefined;

      const controller = new AbortController();
      abortRef.current = controller;
      busyRef.current = true;
      reasonRef.current = 'none';
      setBusy(true);
      setError(null);

      const timeoutMs = options?.timeoutMs ?? defaultTimeoutMs;
      const timer = window.setTimeout(() => {
        if (abortRef.current === controller) {
          reasonRef.current = 'timeout';
          controller.abort();
        }
      }, Math.max(2_000, timeoutMs));

      try {
        const result = await executor(controller.signal);
        if (!controller.signal.aborted) {
          options?.onSuccess?.(result);
        }
        return result;
      } catch (err: unknown) {
        const abortReason = reasonRef.current as 'none' | 'manual' | 'timeout';
        if (abortReason === 'timeout') {
          setError('استغرق الطلب وقتاً أطول من المتوقع وتم إيقافه تلقائياً. يمكنك إعادة المحاولة الآن.');
        } else if (
          abortReason === 'manual' ||
          (err instanceof DOMException && err.name === 'AbortError')
        ) {
          // User intentionally cancelled or navigated away — stop cleanly without scary error
        } else {
          setError(err instanceof Error ? err.message : 'حدث خطأ غير متوقع أثناء تنفيذ الطلب.');
        }
        return undefined;
      } finally {
        window.clearTimeout(timer);
        if (abortRef.current === controller) {
          abortRef.current = null;
          busyRef.current = false;
          setBusy(false);
        }
      }
    },
    [defaultTimeoutMs]
  );

  return { busy, elapsedSec, error, setError, stop, run };
}
