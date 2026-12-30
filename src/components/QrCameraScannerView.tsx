import React, { useCallback, useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import {
  AlertCircle,
  Camera,
  CameraOff,
  Link2,
  QrCode,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useI18n } from '../context/I18nContext';
import { getQuickLoginCopy } from '../i18n/quickLoginCopy';
import { QR_APPROVE_PATH, parseQrManualOrScanInput } from '../utils/qrQuickLoginLogic';
import type { AppRoute } from './Navbar';

interface QrCameraScannerViewProps {
  onNavigate: (next: AppRoute) => void;
  onOpenAuth: (mode: 'login' | 'register') => void;
}

type CameraStatus =
  | 'idle'
  | 'requesting'
  | 'scanning'
  | 'denied'
  | 'not_found'
  | 'insecure'
  | 'error';

export function QrCameraScannerView({ onNavigate, onOpenAuth }: QrCameraScannerViewProps) {
  const { user, loading: authLoading } = useAuth();
  const { locale } = useI18n();
  const copy = getQuickLoginCopy(locale);

  const [cameraStatus, setCameraStatus] = useState<CameraStatus>('idle');
  const [scanError, setScanError] = useState<string | null>(null);
  const [manualInput, setManualInput] = useState('');

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const scanningRef = useRef<boolean>(false);

  const stopCamera = useCallback(() => {
    scanningRef.current = false;
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        try {
          track.stop();
        } catch {
          // ignore
        }
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraStatus((prev) => (prev === 'scanning' || prev === 'requesting' ? 'idle' : prev));
  }, []);

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  const handleDecodedRaw = useCallback(
    (rawValue: string) => {
      const parsed = parseQrManualOrScanInput(rawValue, window.location.origin);
      if (!parsed.ok) {
        setScanError(
          parsed.reason === 'untrusted_origin'
            ? copy.scannerUntrustedOrigin
            : copy.scannerInvalidCode
        );
        return false;
      }
      setScanError(null);
      stopCamera();
      if (parsed.kind === 'manual_code') {
        const targetUrl = `${QR_APPROVE_PATH}?code=${encodeURIComponent(parsed.formatted)}`;
        window.history.pushState({}, '', targetUrl);
        onNavigate({ page: 'qr-approve', manualCode: parsed.formatted });
        return true;
      }
      const targetUrl = `${QR_APPROVE_PATH}?c=${parsed.challengeId}`;
      window.history.pushState({}, '', targetUrl);
      onNavigate({ page: 'qr-approve', challengeId: parsed.challengeId });
      return true;
    },
    [copy.scannerInvalidCode, copy.scannerUntrustedOrigin, onNavigate, stopCamera]
  );

  const startCamera = useCallback(async () => {
    setScanError(null);

    // Inside native DABERHA AI iOS app: prefer native AVFoundation QR scanner (hardware autofocus + torch)
    const nativeIosQr =
      typeof window !== 'undefined'
        ? (
            window as unknown as {
              DaberhaIosQr?: {
                isAvailable?: boolean;
                openScanner?: () => Promise<{
                  status?: 'scanned' | 'cancelled' | 'denied' | 'unavailable';
                  rawValue?: string;
                }>;
              };
            }
          ).DaberhaIosQr
        : undefined;

    if (nativeIosQr?.isAvailable && typeof nativeIosQr.openScanner === 'function') {
      stopCamera();
      setCameraStatus('requesting');
      try {
        const nativeRes = await nativeIosQr.openScanner();
        if (nativeRes?.status === 'scanned' && nativeRes.rawValue) {
          setCameraStatus('idle');
          handleDecodedRaw(nativeRes.rawValue);
          return;
        }
        if (nativeRes?.status === 'cancelled') {
          setCameraStatus('idle');
          return;
        }
        if (nativeRes?.status === 'denied') {
          setCameraStatus('denied');
          return;
        }
        // If native scanner reports 'unavailable' (e.g. simulator), fall through to WebKit getUserMedia
      } catch {
        // Fall through smoothly to WebKit getUserMedia
      }
    }

    if (typeof window !== 'undefined' && !window.isSecureContext) {
      setCameraStatus('insecure');
      return;
    }

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      setCameraStatus('not_found');
      return;
    }

    stopCamera();
    setCameraStatus('requesting');

    const acquireStream = async (): Promise<MediaStream> => {
      try {
        return await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });
      } catch (primaryErr) {
        const errName = (primaryErr as { name?: string })?.name || '';
        if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError' || errName === 'SecurityError') {
          throw primaryErr;
        }
        try {
          return await navigator.mediaDevices.getUserMedia({
            video: { facingMode: 'environment' },
            audio: false,
          });
        } catch {
          return await navigator.mediaDevices.getUserMedia({
            video: true,
            audio: false,
          });
        }
      }
    };

    try {
      const stream = await acquireStream();

      streamRef.current = stream;
      const video = videoRef.current;
      if (!video) {
        stopCamera();
        return;
      }

      // iOS WebKit requires video element to stay rendered (not display:none) with playsinline + webkit-playsinline before play()
      video.srcObject = stream;
      video.muted = true;
      video.autoplay = true;
      video.playsInline = true;
      video.setAttribute('playsinline', 'true');
      video.setAttribute('webkit-playsinline', 'true');
      setCameraStatus('scanning');
      await video.play();

      scanningRef.current = true;

      // Prefer native BarcodeDetector when available, with universal jsQR canvas decoding fallback
      const BarcodeDetectorCtor = (
        window as unknown as {
          BarcodeDetector?: new (opts: { formats: string[] }) => {
            detect: (source: HTMLVideoElement) => Promise<Array<{ rawValue?: string }>>;
          };
        }
      ).BarcodeDetector;
      const nativeDetector = BarcodeDetectorCtor
        ? new BarcodeDetectorCtor({ formats: ['qr_code'] })
        : null;

      let lastDecodeAt = 0;

      const scanFrame = async (timestamp: number) => {
        if (!scanningRef.current) return;
        const vid = videoRef.current;
        if (vid && vid.readyState >= vid.HAVE_ENOUGH_DATA && timestamp - lastDecodeAt >= 180) {
          lastDecodeAt = timestamp;
          try {
            if (nativeDetector) {
              const detected = await nativeDetector.detect(vid);
              const firstVal = detected.find((item) => item.rawValue)?.rawValue;
              if (firstVal && handleDecodedRaw(firstVal)) {
                return;
              }
            }
          } catch {
            // Fall through to jsQR canvas decoding seamlessly
          }

          try {
            const canvas = canvasRef.current;
            if (canvas && vid.videoWidth > 0 && vid.videoHeight > 0) {
              const scale = Math.min(1, 720 / Math.max(vid.videoWidth, vid.videoHeight));
              const w = Math.max(1, Math.floor(vid.videoWidth * scale));
              const h = Math.max(1, Math.floor(vid.videoHeight * scale));
              if (canvas.width !== w) canvas.width = w;
              if (canvas.height !== h) canvas.height = h;
              const ctx = canvas.getContext('2d', { willReadFrequently: true });
              if (ctx) {
                ctx.drawImage(vid, 0, 0, w, h);
                const imgData = ctx.getImageData(0, 0, w, h);
                const decoded = jsQR(imgData.data, w, h, { inversionAttempts: 'attemptBoth' });
                if (decoded?.data && handleDecodedRaw(decoded.data)) {
                  return;
                }
              }
            }
          } catch {
            // Keep scanning smoothly on transient frame errors
          }
        }
        if (scanningRef.current) {
          rafRef.current = window.requestAnimationFrame((ts) => {
            void scanFrame(ts);
          });
        }
      };

      rafRef.current = window.requestAnimationFrame((ts) => {
        void scanFrame(ts);
      });
    } catch (err) {
      stopCamera();
      const name = (err as { name?: string })?.name || '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
        setCameraStatus('denied');
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'OverconstrainedError') {
        setCameraStatus('not_found');
      } else {
        setCameraStatus('error');
      }
    }
  }, [handleDecodedRaw, stopCamera]);

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    handleDecodedRaw(manualInput);
  };

  return (
    <div
      data-testid="qr-scanner-view"
      className="min-h-[calc(100vh-4rem)] flex items-center justify-center px-4 py-8"
    >
      <div className="w-full max-w-lg rounded-2xl glass-panel border border-sky-400/25 p-5 sm:p-7 space-y-5 shadow-[0_24px_60px_-20px_rgba(14,165,233,0.3)]">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-xl bg-sky-500/15 border border-sky-400/30 flex items-center justify-center text-sky-300 shrink-0">
            <QrCode className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-medium text-sky-300">{copy.brandName}</div>
            <h1 className="font-display text-xl sm:text-2xl font-bold text-white mt-0.5">
              {copy.scannerTitle}
            </h1>
            <p className="text-xs sm:text-sm text-slate-400 mt-1 leading-relaxed">
              {copy.scannerSubtitle}
            </p>
          </div>
        </div>

        {/* Require already signed-in trusted account */}
        {!authLoading && !user ? (
          <div className="p-4 sm:p-5 rounded-xl bg-[#09152E] border border-sky-400/25 space-y-3.5">
            <div className="flex items-start gap-3">
              <Smartphone className="w-5 h-5 text-sky-300 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h2 className="text-sm font-bold text-white">{copy.scannerNeedSignInTitle}</h2>
                <p className="text-xs sm:text-sm text-slate-300/90 leading-relaxed">
                  {copy.scannerNeedSignInDesc}
                </p>
              </div>
            </div>
            <button
              type="button"
              data-testid="qr-scanner-signin-btn"
              onClick={() => onOpenAuth('login')}
              className="w-full py-2.5 px-4 rounded-xl neon-btn-primary text-sm font-bold cursor-pointer"
            >
              {copy.scannerSignInBtn}
            </button>
          </div>
        ) : (
          <>
            {/* Camera Viewport */}
            <div className="relative rounded-2xl overflow-hidden bg-[#050A18] border border-sky-400/20 aspect-[4/3] flex items-center justify-center">
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className={`w-full h-full object-cover ${
                  cameraStatus === 'scanning'
                    ? 'opacity-100'
                    : 'opacity-0 pointer-events-none absolute inset-0'
                }`}
              />
              <canvas ref={canvasRef} className="hidden" aria-hidden="true" />

              {cameraStatus === 'scanning' ? (
                <>
                  {/* Clean targeting frame */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 flex items-center justify-center"
                  >
                    <div className="w-52 h-52 sm:w-56 sm:h-56 rounded-2xl border-2 border-sky-400/90 shadow-[0_0_0_9999px_rgba(2,6,23,0.45)]" />
                  </div>
                  <div className="absolute bottom-3 inset-x-3 px-3 py-2 rounded-xl bg-slate-950/80 border border-white/10 text-center text-xs text-sky-100">
                    {copy.scannerActiveHint}
                  </div>
                </>
              ) : (
                <div className="p-6 text-center space-y-3 max-w-sm">
                  <div className="w-14 h-14 mx-auto rounded-2xl bg-sky-500/12 border border-sky-400/25 flex items-center justify-center text-sky-300">
                    {cameraStatus === 'denied' || cameraStatus === 'not_found' || cameraStatus === 'insecure' || cameraStatus === 'error' ? (
                      <CameraOff className="w-7 h-7 text-amber-300" />
                    ) : (
                      <Camera className="w-7 h-7" />
                    )}
                  </div>
                  <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                    {copy.scannerSwitchHint}
                  </p>
                </div>
              )}
            </div>

            {/* Camera Controls */}
            <div className="flex flex-col sm:flex-row gap-2.5">
              {cameraStatus === 'scanning' ? (
                <button
                  type="button"
                  data-testid="qr-stop-camera-btn"
                  onClick={stopCamera}
                  className="w-full py-2.5 px-4 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/35 text-rose-100 text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <CameraOff className="w-4 h-4" />
                  <span>{copy.scannerStopCamera}</span>
                </button>
              ) : (
                <button
                  type="button"
                  data-testid="qr-open-camera-btn"
                  disabled={cameraStatus === 'requesting'}
                  onClick={() => void startCamera()}
                  className="w-full py-2.5 px-4 rounded-xl neon-btn-primary text-sm font-bold inline-flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
                >
                  <Camera className="w-4 h-4" />
                  <span>{copy.scannerOpenCamera}</span>
                </button>
              )}
            </div>

            {/* Camera Permission Denied / Unavailable Guidance (Requirement #12) */}
            {(cameraStatus === 'denied' ||
              cameraStatus === 'not_found' ||
              cameraStatus === 'insecure' ||
              cameraStatus === 'error') && (
              <div
                data-testid="qr-camera-fallback-notice"
                className="p-4 rounded-xl bg-amber-500/10 border border-amber-400/30 text-amber-100 text-xs sm:text-sm space-y-2"
              >
                <div className="flex items-start gap-2.5 font-semibold">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-300" />
                  <span>{copy.scannerCameraUnavailableTitle}</span>
                </div>
                <p className="text-amber-100/90 leading-relaxed">
                  {cameraStatus === 'denied' && copy.scannerCameraDeniedDesc}
                  {cameraStatus === 'not_found' && copy.scannerCameraNotFoundDesc}
                  {cameraStatus === 'insecure' && copy.scannerCameraInsecureDesc}
                  {cameraStatus === 'error' && copy.scannerCameraNotFoundDesc}
                </p>
                <div className="pt-1 space-y-1 text-xs text-slate-200/90">
                  <div className="font-semibold text-amber-200">{copy.scannerFallbackStepsTitle}</div>
                  <p>• {copy.scannerFallbackStep1}</p>
                  <p>• {copy.scannerFallbackStep2}</p>
                </div>
              </div>
            )}

            {scanError && (
              <div
                role="alert"
                data-testid="qr-scan-error"
                className="p-3 rounded-xl bg-rose-500/12 border border-rose-400/35 text-rose-100 text-xs sm:text-sm flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-300" />
                <span>{scanError}</span>
              </div>
            )}

            {/* Safe Manual Link / Code Paste Fallback */}
            <form onSubmit={handleManualSubmit} className="pt-3 border-t border-white/10 space-y-2.5">
              <label
                htmlFor="qr-manual-link"
                className="flex items-center gap-1.5 text-xs font-medium text-slate-300"
              >
                <Link2 className="w-3.5 h-3.5 text-sky-400" />
                <span>{copy.scannerManualTitle}</span>
              </label>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  id="qr-manual-link"
                  data-testid="qr-manual-input"
                  type="text"
                  dir="ltr"
                  value={manualInput}
                  onChange={(e) => {
                    setManualInput(e.target.value);
                    if (scanError) setScanError(null);
                  }}
                  placeholder={copy.scannerManualPlaceholder}
                  className="flex-1 px-3.5 py-2.5 rounded-xl bg-[#09152E] border border-sky-400/20 text-xs sm:text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
                />
                <button
                  type="submit"
                  data-testid="qr-manual-submit-btn"
                  disabled={!manualInput.trim()}
                  className="px-4 py-2.5 rounded-xl neon-btn-glass text-xs sm:text-sm font-semibold text-sky-200 hover:text-white disabled:opacity-50 whitespace-nowrap cursor-pointer"
                >
                  {copy.scannerManualSubmit}
                </button>
              </div>
            </form>
          </>
        )}

        <div className="flex items-center justify-between pt-2 border-t border-white/10 text-xs text-slate-400">
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-sky-400" />
            <span>{copy.brandName}</span>
          </span>
          <button
            type="button"
            onClick={() => onNavigate({ page: 'home' })}
            className="text-sky-300 hover:text-sky-200 font-medium cursor-pointer"
          >
            {copy.returnHome}
          </button>
        </div>
      </div>
    </div>
  );
}
