import { useEffect, useRef, useState } from 'react';
import {
  AudioWaveform,
  Heart,
  ListPlus,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { ACCENT_THEMES, AccentPreset, Track } from '../types';
import { CrossfadeSec } from '../utils/audioFx';
import { CrossfadePanel } from './AudioFxPopover';
import { WaveformTimeline } from './WaveformTimeline';

interface BottomPlayerBarProps {
  currentTrack: Track | null;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  crossfadeSec: CrossfadeSec;
  isLiked: boolean;
  accentPreset: AccentPreset;
  onTogglePlay: () => void;
  onNext: () => void;
  onPrev: () => void;
  onSeek: (time: number) => void;
  onVolumeChange: (vol: number) => void;
  onChangeCrossfade: (sec: CrossfadeSec) => void;
  onToggleLike: () => void;
  onOpenDonate: (track: Track) => void;
  onOpenAddToPlaylist: (track: Track) => void;
}

export function BottomPlayerBar({
  currentTrack,
  isPlaying,
  currentTime,
  duration,
  volume,
  crossfadeSec,
  isLiked,
  accentPreset,
  onTogglePlay,
  onNext,
  onPrev,
  onSeek,
  onVolumeChange,
  onChangeCrossfade,
  onToggleLike,
  onOpenDonate,
  onOpenAddToPlaylist,
}: BottomPlayerBarProps) {
  const [fxOpen, setFxOpen] = useState(false);
  const fxWrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!fxOpen) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (fxWrapRef.current && !fxWrapRef.current.contains(e.target as Node)) {
        setFxOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFxOpen(false);
    };
    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [fxOpen]);

  if (!currentTrack) return null;
  const accent = ACCENT_THEMES[accentPreset];
  const totalDur = duration > 0 ? duration : currentTrack.durationSec || 28;

  return (
    <div className="font-dela shrink-0 rounded-2xl bg-black/95 border border-white/10 backdrop-blur-2xl px-4 py-2.5 flex items-center justify-between gap-4 relative">
      {/* Left: Track Info + Like */}
      <div className="flex items-center gap-3 min-w-0 w-56 sm:w-72">
        <img
          src={currentTrack.coverUrl}
          alt={currentTrack.title}
          referrerPolicy="no-referrer"
          className="w-11 h-11 rounded-lg object-cover shrink-0 border border-white/10"
        />
        <div className="min-w-0 flex-1">
          <p className="text-xs sm:text-sm text-white truncate">{currentTrack.title}</p>
          <p className="text-[11px] text-zinc-400 truncate">
            {currentTrack.artist} · {currentTrack.creatorTelegram}
          </p>
        </div>
        <button
          type="button"
          onClick={onToggleLike}
          aria-label="Мне нравится"
          className={`min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg transition-colors shrink-0 ${
            isLiked ? 'text-rose-400' : 'text-zinc-400 hover:text-white'
          }`}
        >
          <Heart className={`w-4 h-4 ${isLiked ? 'fill-current' : ''}`} />
        </button>
      </div>

      {/* Center: Transport + Waveform Scrubber */}
      <div className="flex-1 max-w-xl flex flex-col items-center gap-1">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onPrev}
            aria-label="Предыдущий"
            className="p-1.5 text-zinc-400 hover:text-white transition-colors"
          >
            <SkipBack className="w-4 h-4 fill-current" />
          </button>

          <button
            type="button"
            onClick={onTogglePlay}
            aria-label={isPlaying ? 'Пауза' : 'Воспроизвести'}
            className={`w-9 h-9 rounded-full flex items-center justify-center transition-transform active:scale-95 ${accent.button}`}
          >
            {isPlaying ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current ml-0.5" />}
          </button>

          <button
            type="button"
            onClick={onNext}
            aria-label="Следующий"
            className="p-1.5 text-zinc-400 hover:text-white transition-colors"
          >
            <SkipForward className="w-4 h-4 fill-current" />
          </button>
        </div>

        <div className="hidden sm:block w-full">
          <WaveformTimeline
            trackId={currentTrack.id}
            currentTime={currentTime}
            duration={totalDur}
            isPlaying={isPlaying}
            onSeek={onSeek}
            compact
            accentRgb={accent.rgb}
          />
        </div>
      </div>

      {/* Right: Playlist, Donate, EQ/Crossfade, Volume */}
      <div className="hidden md:flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={() => onOpenAddToPlaylist(currentTrack)}
          aria-label="Добавить в плейлист"
          className="p-2 rounded-lg text-zinc-400 hover:text-white transition-colors"
        >
          <ListPlus className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={() => onOpenDonate(currentTrack)}
          className="px-3 py-1.5 rounded-full bg-white/[0.06] hover:bg-white/10 text-xs text-zinc-200 flex items-center gap-1.5 transition-colors"
        >
          <Sparkles className={`w-3.5 h-3.5 ${accent.text}`} />
          <span>Донат</span>
        </button>

        <div ref={fxWrapRef} className="relative flex items-center">
          {fxOpen && (
            <div className="absolute bottom-full right-0 mb-3 z-40 w-72 p-4 rounded-2xl bg-black/95 border border-white/15 backdrop-blur-xl shadow-2xl">
              <CrossfadePanel
                crossfadeSec={crossfadeSec}
                onChangeCrossfade={onChangeCrossfade}
              />
            </div>
          )}
          <button
            type="button"
            onClick={() => setFxOpen((prev) => !prev)}
            aria-label="Кроссфейд треков"
            title="Кроссфейд треков"
            className={`relative p-2 rounded-lg transition-colors ${
              fxOpen ? 'bg-white text-zinc-950' : 'text-zinc-400 hover:text-white'
            }`}
          >
            <AudioWaveform className="w-4 h-4" />
            {crossfadeSec > 0 && !fxOpen && (
              <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-sky-400" />
            )}
          </button>
        </div>

        <div className="flex items-center gap-2 pl-2 border-l border-white/10">
          <button
            type="button"
            onClick={() => onVolumeChange(volume > 0 ? 0 : 0.85)}
            aria-label="Громкость"
            className="text-zinc-400 hover:text-white transition-colors"
          >
            {volume === 0 ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={volume}
            onChange={(e) => onVolumeChange(Number(e.target.value))}
            aria-label="Регулятор громкости"
            className="monq-range w-20 h-1 bg-zinc-700 rounded-full"
          />
        </div>
      </div>
    </div>
  );
}
