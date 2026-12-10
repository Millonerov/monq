import React, { useMemo, useRef, useState } from 'react';
import { TrackComment } from '../types';
import { formatTime } from '../utils/waveEngine';

interface WaveformTimelineProps {
  trackId: string;
  currentTime: number;
  duration: number;
  isPlaying: boolean;
  onSeek: (time: number) => void;
  comments?: TrackComment[];
  onHoverComment?: (id: string | null) => void;
  compact?: boolean;
  accentRgb?: string;
}

function hashSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function buildWaveformPeaks(trackId: string, count: number): number[] {
  const seed = hashSeed(trackId || 'monq');
  const peaks: number[] = [];
  for (let i = 0; i < count; i += 1) {
    const t = i / Math.max(1, count - 1);
    const envelope = 0.45 + 0.55 * Math.sin(t * Math.PI);
    const waveA = Math.sin(i * 0.58 + (seed % 17)) * 0.28;
    const waveB = Math.cos(i * 1.27 + (seed % 31)) * 0.22;
    const pseudo = (((seed + i * 7919) * 1103515245) % 100) / 100;
    const raw = 0.26 + envelope * 0.44 + Math.abs(waveA + waveB) * 0.35 + pseudo * 0.22;
    peaks.push(Math.min(1, Math.max(0.18, raw)));
  }
  return peaks;
}

export function WaveformTimeline({
  trackId,
  currentTime,
  duration,
  isPlaying,
  onSeek,
  comments = [],
  onHoverComment,
  compact = false,
  accentRgb = '255, 255, 255',
}: WaveformTimelineProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [hoverPct, setHoverPct] = useState<number | null>(null);

  const barCount = compact ? 40 : 48;
  const peaks = useMemo(() => buildWaveformPeaks(trackId, barCount), [trackId, barCount]);
  const safeDuration = duration > 0 ? duration : 30;
  const clampedTime = Math.min(safeDuration, Math.max(0, currentTime));
  const progressPct = safeDuration > 0 ? (clampedTime / safeDuration) * 100 : 0;

  const resolveSeekFromClientX = (clientX: number) => {
    const el = trackRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    setHoverPct(ratio * 100);
    onSeek(ratio * safeDuration);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    resolveSeekFromClientX(e.clientX);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = trackRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width > 0) {
      const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
      setHoverPct(ratio * 100);
    }
    if (dragging) {
      resolveSeekFromClientX(e.clientX);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragging) {
      setDragging(false);
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      onSeek(Math.min(safeDuration, clampedTime + 5));
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      onSeek(Math.max(0, clampedTime - 5));
    }
  };

  const hoverTime = hoverPct !== null ? (hoverPct / 100) * safeDuration : null;

  return (
    <div className="flex items-center gap-2.5 sm:gap-3 w-full select-none">
      <span
        className={`font-mono-nums shrink-0 text-right ${
          compact ? 'text-[10px] text-zinc-400 w-10' : 'text-[11px] text-white/80 w-11'
        }`}
      >
        {formatTime(clampedTime)}
      </span>

      <div className="relative flex-1 flex items-center">
        <div
          ref={trackRef}
          role="slider"
          tabIndex={0}
          aria-label="Таймлайн трека"
          aria-valuemin={0}
          aria-valuemax={Math.round(safeDuration)}
          aria-valuenow={Math.round(clampedTime)}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onPointerLeave={() => {
            if (!dragging) setHoverPct(null);
          }}
          onKeyDown={handleKeyDown}
          className={`group relative w-full cursor-pointer touch-none flex items-center gap-[2px] sm:gap-[3px] focus:outline-none ${
            compact ? 'h-7' : 'h-11 py-1.5'
          }`}
        >
          {/* Floating hover scrub timestamp preview */}
          {!compact && hoverPct !== null && hoverTime !== null && (
            <div
              style={{ left: `${Math.min(94, Math.max(6, hoverPct))}%` }}
              className="pointer-events-none absolute -top-6 -translate-x-1/2 px-2 py-0.5 rounded-full bg-zinc-900/95 border border-white/15 text-[10px] font-mono-nums text-white whitespace-nowrap z-20"
            >
              {formatTime(hoverTime)}
            </div>
          )}

          {/* Sculpted Wave Bars */}
          {peaks.map((peak, idx) => {
            const barCenterPct = ((idx + 0.5) / peaks.length) * 100;
            const isPast = barCenterPct <= progressPct;
            const isHovered = hoverPct !== null && barCenterPct <= hoverPct && !isPast;
            const isActiveEdge = Math.abs(barCenterPct - progressPct) < 100 / peaks.length;

            // Subtle breathing pulse on the active edge while playing
            const dynamicScale =
              isPlaying && isActiveEdge ? Math.min(1, peak * 1.15) : peak;
            const heightPct = Math.round(dynamicScale * 100);

            return (
              <span
                key={idx}
                style={{
                  height: `${heightPct}%`,
                  backgroundColor: isPast
                    ? accentRgb === '255, 255, 255'
                      ? 'rgba(255, 255, 255, 0.96)'
                      : `rgba(${accentRgb}, 0.95)`
                    : isHovered
                      ? 'rgba(255, 255, 255, 0.48)'
                      : 'rgba(255, 255, 255, 0.2)',
                }}
                className={`flex-1 rounded-full transition-[background-color,transform] duration-150 ${
                  isActiveEdge && isPlaying ? 'scale-y-105' : ''
                }`}
              />
            );
          })}

          {/* Crisp Architectural Playhead Needle */}
          <span
            aria-hidden="true"
            style={{ left: `${Math.min(99.5, Math.max(0.5, progressPct))}%` }}
            className={`pointer-events-none absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white transition-all duration-75 z-10 ${
              compact
                ? dragging
                  ? 'w-[3px] h-6'
                  : 'w-[2px] h-5'
                : dragging
                  ? 'w-[4px] h-10'
                  : 'w-[3px] h-8 group-hover:h-9'
            }`}
          />
        </div>

        {/* Timestamped Comment Pins (un-glowed clean dots along waveform top edge) */}
        {!compact &&
          comments.map((c) => {
            const leftPct = Math.min(98, Math.max(2, (c.timestampSec / safeDuration) * 100));
            return (
              <button
                key={c.id}
                type="button"
                onClick={(ev) => {
                  ev.stopPropagation();
                  onSeek(c.timestampSec);
                }}
                onMouseEnter={() => onHoverComment?.(c.id)}
                onMouseLeave={() => onHoverComment?.(null)}
                aria-label={`Комментарий на ${formatTime(c.timestampSec)}`}
                style={{ left: `${leftPct}%` }}
                className="absolute -top-1.5 -translate-x-1/2 w-2.5 h-2.5 rounded-full bg-sky-300 border border-black hover:scale-150 transition-transform z-20"
              />
            );
          })}
      </div>

      <span
        className={`font-mono-nums shrink-0 ${
          compact ? 'text-[10px] text-zinc-400 w-10' : 'text-[11px] text-white/80 w-11'
        }`}
      >
        {formatTime(safeDuration)}
      </span>
    </div>
  );
}
