import React, { Component, lazy, type ComponentType, type ErrorInfo, type ReactNode } from 'react';
import { isChunkLoadFailure } from '../utils/tvCompatLogic';

interface AppErrorBoundaryProps {
  children: ReactNode;
  scope?: 'app' | 'route' | 'section';
  resetKey?: string;
  onNavigateHome?: () => void;
  onNavigateDownload?: () => void;
}

interface AppErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  isChunkError: boolean;
}

/**
 * Clears any stale PWA Service Worker caches before reloading so corrupted/outdated
 * chunks on Android TV or mobile WebViews never trap the user in an error loop.
 */
async function clearCachesAndReload(): Promise<void> {
  try {
    if ('serviceWorker' in navigator && navigator.serviceWorker?.getRegistrations) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.unregister().catch(() => false)));
    }
  } catch {
    // ignore
  }
  try {
    if ('caches' in window && window.caches?.keys) {
      const keys = await window.caches.keys();
      await Promise.all(keys.map((k) => window.caches.delete(k).catch(() => false)));
    }
  } catch {
    // ignore
  }
  window.location.reload();
}

/**
 * Production React Error Boundary preventing blank white screens across desktop, mobile,
 * and Android TV / TV Box browsers. Uses inline-safe dark styling so it remains readable
 * even when modern CSS utilities fail on older Chromium WebViews.
 */
export class AppErrorBoundary extends Component<AppErrorBoundaryProps, AppErrorBoundaryState> {
  constructor(props: AppErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: '',
      isChunkError: false,
    };
  }

  static getDerivedStateFromError(error: unknown): AppErrorBoundaryState {
    const message =
      error instanceof Error
        ? error.message || error.name
        : typeof error === 'string'
          ? error
          : 'حدث خطأ غير متوقع أثناء عرض الصفحة.';
    return {
      hasError: true,
      errorMessage: message.slice(0, 260),
      isChunkError: isChunkLoadFailure(error),
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[DABERHA AI ErrorBoundary]', this.props.scope || 'app', error, info.componentStack);
  }

  componentDidUpdate(prevProps: AppErrorBoundaryProps): void {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, errorMessage: '', isChunkError: false });
    }
  }

  private handleRetry = (): void => {
    this.setState({ hasError: false, errorMessage: '', isChunkError: false });
  };

  render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const isSection = this.props.scope === 'section';
    const title = this.state.isChunkError
      ? 'تعذّر تحميل جزء من الواجهة (تم تحديث المنصة أو انقطع الاتصال)'
      : 'حدث خطأ مؤقت أثناء عرض هذه الصفحة';
    const subtitle = this.state.isChunkError
      ? 'اضغط على «إعادة المحاولة» أو «تحديث الصفحة» لتحميل أحدث نسخة متوافقة مع جهازك.'
      : 'تم إيقاف العطل بأمان لمنع ظهور شاشة بيضاء. يمكنك إعادة المحاولة أو الانتقال مباشرة إلى صفحة التنزيل أو الرئيسية.';

    return (
      <div
        role="alert"
        data-testid="daberha-error-boundary"
        dir="rtl"
        style={{
          minHeight: isSection ? '220px' : '70vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '24px 16px',
          backgroundColor: '#06070B',
          color: '#F1F5F9',
        }}
      >
        <div
          style={{
            width: '100%',
            maxWidth: '640px',
            borderRadius: '20px',
            backgroundColor: '#0D1426',
            border: '1px solid rgba(56, 189, 248, 0.35)',
            padding: '28px 24px',
            boxShadow: '0 20px 50px rgba(0, 0, 0, 0.55)',
          }}
        >
          <div
            style={{
              fontSize: '12px',
              fontWeight: 700,
              color: '#38BDF8',
              marginBottom: '8px',
            }}
          >
            DABERHA AI · وضع الحماية والاسترداد
          </div>
          <h2
            style={{
              margin: '0 0 10px 0',
              fontSize: '22px',
              lineHeight: 1.4,
              fontWeight: 800,
              color: '#FFFFFF',
            }}
          >
            {title}
          </h2>
          <p
            style={{
              margin: '0 0 18px 0',
              fontSize: '14px',
              lineHeight: 1.7,
              color: '#CBD5E1',
            }}
          >
            {subtitle}
          </p>

          {this.state.errorMessage && (
            <div
              dir="ltr"
              style={{
                marginBottom: '20px',
                padding: '10px 12px',
                borderRadius: '10px',
                backgroundColor: '#060A14',
                border: '1px solid rgba(148, 163, 184, 0.2)',
                fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                fontSize: '12px',
                color: '#93C5FD',
                wordBreak: 'break-word',
              }}
            >
              {this.state.errorMessage}
            </div>
          )}

          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              gap: '10px',
            }}
          >
            <button
              type="button"
              onClick={this.handleRetry}
              style={{
                minHeight: '46px',
                padding: '10px 20px',
                borderRadius: '12px',
                border: 'none',
                backgroundColor: '#0284C7',
                color: '#FFFFFF',
                fontWeight: 700,
                fontSize: '14px',
                cursor: 'pointer',
              }}
            >
              إعادة المحاولة
            </button>

            <button
              type="button"
              onClick={() => void clearCachesAndReload()}
              style={{
                minHeight: '46px',
                padding: '10px 18px',
                borderRadius: '12px',
                border: '1px solid rgba(56, 189, 248, 0.4)',
                backgroundColor: '#111C33',
                color: '#E0F2FE',
                fontWeight: 600,
                fontSize: '14px',
                cursor: 'pointer',
              }}
            >
              تحديث الصفحة ومسح الكاش
            </button>

            <a
              href="/download"
              onClick={(e) => {
                if (this.props.onNavigateDownload) {
                  e.preventDefault();
                  this.handleRetry();
                  this.props.onNavigateDownload();
                }
              }}
              style={{
                minHeight: '46px',
                padding: '10px 18px',
                borderRadius: '12px',
                border: '1px solid rgba(148, 163, 184, 0.3)',
                backgroundColor: '#0B1324',
                color: '#F8FAFC',
                fontWeight: 600,
                fontSize: '14px',
                textDecoration: 'none',
                display: 'inline-flex',
                alignItems: 'center',
              }}
            >
              صفحة التنزيل (/download)
            </a>

            <a
              href="/"
              onClick={(e) => {
                if (this.props.onNavigateHome) {
                  e.preventDefault();
                  this.handleRetry();
                  this.props.onNavigateHome();
                }
              }}
              style={{
                minHeight: '46px',
                padding: '10px 18px',
                borderRadius: '12px',
                border: '1px solid rgba(148, 163, 184, 0.25)',
                backgroundColor: 'transparent',
                color: '#CBD5E1',
                fontWeight: 600,
                fontSize: '14px',
                textDecoration: 'none',
                display: 'inline-flex',
                alignItems: 'center',
              }}
            >
              الصفحة الرئيسية
            </a>
          </div>
        </div>
      </div>
    );
  }
}

/**
 * Wraps React.lazy with automatic single retry on transient chunk/network failure
 * (especially helpful on Android TV Wi-Fi and after deployments).
 */
export function lazyWithRetry<T extends ComponentType<any>>(
  factory: () => Promise<{ default: T }>
) {
  return lazy(async () => {
    try {
      return await factory();
    } catch (firstErr) {
      await new Promise((resolve) => window.setTimeout(resolve, 450));
      try {
        return await factory();
      } catch {
        throw firstErr;
      }
    }
  });
}
