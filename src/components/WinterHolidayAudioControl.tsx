import { useEffect, useRef, useState } from 'react';
import { Music, Pause, Play, SlidersHorizontal, Sparkles, Volume2, VolumeX } from 'lucide-react';
import { useI18n } from '../context/I18nContext';
import { useWinterHoliday } from '../context/WinterHolidayContext';

/**
 * Compact, accessible Christmas Instrumental Music & Festive Sound Control.
 * - Mounted ONLY during the active 2026-12-29 .. 2027-01-04 (Asia/Baghdad) window.
 * - Strict no-autoplay: waits for explicit user click before starting audio.
 * - Supports Arabic/English, RTL/LTR, Desktop, Mobile, Tablet, and Android TV D-Pad.
 */
export function WinterHolidayAudioControl() {
  const { locale } = useI18n();
  const {
    isHolidayActive,
    musicPlaying,
    volume,
    muted,
    effectsEnabled,
    toggleMusic,
    setVolume,
    toggleMuteAll,
    toggleEffects,
  } = useWinterHoliday();

  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const isArabic = locale.toLowerCase().startsWith('ar');

  useEffect(() => {
    if (!open) return undefined;
    const onOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (!isHolidayActive) return null;

  const volumePct = Math.round(volume * 100);

  const labels = isArabic
    ? {
        playMusic: 'تشغيل موسيقى أعياد الميلاد الهادئة',
        pauseMusic: 'إيقاف موسيقى أعياد الميلاد',
        audioSettings: 'إعدادات الصوت والموسيقى الموسمية',
        panelTitle: 'الأجواء الموسيقية الاحتفالية',
        trackName: 'موسيقى أعياد الميلاد الهادئة (Instrumental)',
        playShort: 'تشغيل الموسيقى',
        pauseShort: 'إيقاف مؤقت',
        volume: 'مستوى الصوت',
        festiveEffects: 'مؤثرات التفاعل الاحتفالية',
        muteAll: muted ? 'إلغاء كتم الصوت' : 'كتم جميع الأصوات',
        scheduleHint: 'مفعّل حتى 4 يناير 2027 (توقيت بغداد)',
        on: 'مفعّل',
        off: 'متوقف',
      }
    : {
        playMusic: 'Play calm Christmas instrumental',
        pauseMusic: 'Pause Christmas instrumental',
        audioSettings: 'Holiday music & sound settings',
        panelTitle: 'Festive Holiday Audio',
        trackName: 'Calm Christmas Instrumental',
        playShort: 'Play Music',
        pauseShort: 'Pause Music',
        volume: 'Volume',
        festiveEffects: 'Festive interaction chimes',
        muteAll: muted ? 'Unmute all sounds' : 'Mute all sounds',
        scheduleHint: 'Active until Jan 4, 2027 (Baghdad time)',
        on: 'On',
        off: 'Off',
      };

  return (
    <div
      ref={containerRef}
      data-testid="winter-holiday-audio-control"
      className="relative inline-flex items-center shrink-0"
    >
      <div className="inline-flex items-center rounded-full bg-[#091632]/90 border border-amber-300/30 shadow-[0_0_14px_rgba(251,191,36,0.14)] p-0.5">
        {/* Direct Play/Pause Christmas Instrumental Trigger */}
        <button
          type="button"
          data-testid="winter-music-toggle-btn"
          data-winter-audio-silent="true"
          data-sound-custom="true"
          onClick={toggleMusic}
          aria-pressed={musicPlaying && !muted}
          aria-label={musicPlaying && !muted ? labels.pauseMusic : labels.playMusic}
          title={musicPlaying && !muted ? labels.pauseMusic : labels.playMusic}
          className={`h-7 sm:h-8 px-1.5 sm:px-2.5 rounded-full inline-flex items-center gap-1.5 text-[11px] font-semibold transition-all cursor-pointer whitespace-nowrap ${
            musicPlaying && !muted
              ? 'bg-gradient-to-r from-amber-300/25 to-sky-400/25 text-amber-100 border border-amber-300/45'
              : 'text-sky-100/90 hover:text-amber-200 hover:bg-white/[0.06]'
          }`}
        >
          {musicPlaying && !muted ? (
            <Pause className="w-3.5 h-3.5 text-amber-300 shrink-0" />
          ) : (
            <Music className="w-3.5 h-3.5 text-amber-300 shrink-0" />
          )}
          <span className="hidden xl:inline">
            {musicPlaying && !muted ? labels.pauseShort : labels.playShort}
          </span>
        </button>

        {/* Audio Mixer & Mute Popover Toggle */}
        <button
          type="button"
          data-testid="winter-audio-panel-btn"
          data-winter-audio-silent="true"
          data-sound-custom="true"
          onClick={() => setOpen((prev) => !prev)}
          aria-expanded={open}
          aria-label={labels.audioSettings}
          title={labels.audioSettings}
          className={`w-7 h-7 sm:w-8 sm:h-8 rounded-full inline-flex items-center justify-center transition-colors cursor-pointer ${
            open
              ? 'bg-sky-400/20 text-sky-200'
              : muted
                ? 'text-rose-300 hover:text-rose-200'
                : 'text-slate-300 hover:text-sky-200'
          }`}
        >
          {muted ? (
            <VolumeX className="w-3.5 h-3.5" />
          ) : (
            <SlidersHorizontal className="w-3.5 h-3.5" />
          )}
        </button>
      </div>

      {/* Sleek Frosted Night Popover (viewport-safe on 390px mobile + anchored on desktop) */}
      {open && (
        <div
          role="dialog"
          aria-label={labels.panelTitle}
          data-testid="winter-audio-popover"
          className="fixed inset-x-3 top-14 sm:inset-x-auto sm:absolute sm:end-0 sm:top-full mt-2 sm:w-72 rounded-2xl bg-[#071228]/96 border border-sky-300/30 shadow-2xl backdrop-blur-xl p-4 z-50 space-y-3.5 text-slate-100"
        >
          {/* Header */}
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-xs font-bold text-amber-200">
                <Sparkles className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                <span className="truncate">{labels.panelTitle}</span>
              </div>
              <p className="text-[11px] text-slate-300/85 mt-0.5 truncate">{labels.trackName}</p>
            </div>
            <span
              className={`px-2 py-0.5 rounded-full text-[10px] font-semibold shrink-0 ${
                musicPlaying && !muted
                  ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/30'
                  : 'bg-white/10 text-slate-300'
              }`}
            >
              {musicPlaying && !muted ? labels.on : labels.off}
            </span>
          </div>

          {/* Primary Play / Pause Button */}
          <button
            type="button"
            data-testid="winter-popover-play-btn"
            data-winter-audio-silent="true"
            data-sound-custom="true"
            onClick={toggleMusic}
            className="w-full h-9 px-3 rounded-xl bg-gradient-to-r from-sky-500/25 via-indigo-500/25 to-amber-400/20 hover:from-sky-500/35 hover:to-amber-400/30 border border-sky-300/35 text-xs font-bold text-white flex items-center justify-center gap-2 transition-all cursor-pointer"
          >
            {musicPlaying && !muted ? (
              <>
                <Pause className="w-3.5 h-3.5 text-amber-200" />
                <span>{labels.pauseShort}</span>
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5 text-amber-200" />
                <span>{labels.playShort}</span>
              </>
            )}
          </button>

          {/* Volume Slider */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-slate-300">
              <label htmlFor="winter-volume-range" className="inline-flex items-center gap-1.5 font-medium">
                {muted || volumePct === 0 ? (
                  <VolumeX className="w-3.5 h-3.5 text-rose-300" />
                ) : (
                  <Volume2 className="w-3.5 h-3.5 text-sky-300" />
                )}
                <span>{labels.volume}</span>
              </label>
              <span className="font-mono text-sky-200" dir="ltr">
                {muted ? '0%' : `${volumePct}%`}
              </span>
            </div>
            <input
              id="winter-volume-range"
              data-testid="winter-volume-slider"
              type="range"
              min={0}
              max={100}
              step={1}
              value={muted ? 0 : volumePct}
              onChange={(e) => setVolume(Number(e.target.value) / 100)}
              aria-label={labels.volume}
              className="w-full accent-amber-300 cursor-pointer h-1.5 rounded-lg bg-slate-700"
            />
          </div>

          {/* Festive Interaction Effects Toggle */}
          <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/10">
            <span className="text-[11px] text-slate-200">{labels.festiveEffects}</span>
            <button
              type="button"
              data-testid="winter-effects-toggle"
              data-winter-audio-silent="true"
              data-sound-custom="true"
              role="switch"
              aria-checked={effectsEnabled && !muted}
              onClick={toggleEffects}
              className={`h-6 w-11 rounded-full p-0.5 transition-colors cursor-pointer flex items-center ${
                effectsEnabled && !muted ? 'bg-sky-500/80 justify-end' : 'bg-slate-700 justify-start'
              }`}
            >
              <span className="w-5 h-5 rounded-full bg-white shadow-sm block" />
            </button>
          </div>

          {/* Mute All Sounds Button */}
          <button
            type="button"
            data-testid="winter-mute-all-btn"
            data-winter-audio-silent="true"
            data-sound-custom="true"
            onClick={toggleMuteAll}
            className={`w-full h-8 px-3 rounded-xl text-[11px] font-semibold flex items-center justify-center gap-1.5 border transition-colors cursor-pointer ${
              muted
                ? 'bg-rose-500/18 border-rose-400/40 text-rose-200 hover:bg-rose-500/25'
                : 'bg-white/[0.05] border-white/15 text-slate-200 hover:bg-white/[0.1]'
            }`}
          >
            {muted ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
            <span>{labels.muteAll}</span>
          </button>

          <p className="text-[10px] text-slate-400/90 text-center leading-4">
            {labels.scheduleHint}
          </p>
        </div>
      )}
    </div>
  );
}
