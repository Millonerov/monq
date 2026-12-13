import { AnimatePresence, motion } from 'motion/react';
import {
  AudioWaveform,
  ChevronDown,
  ChevronUp,
  Flame,
  Heart,
  Loader2,
  MessageSquarePlus,
  Minus,
  Pause,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Send,
  Share2,
  ShieldAlert,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Sparkles,
  Users,
  Volume1,
  Volume2,
  VolumeX,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CreatorStat, GENRES, ListeningRoom, MOODS, Track, TrackComment, WaveSettings } from '../types';
import { CrossfadeSec } from '../utils/audioFx';
import { checkCommentAntiSpam } from '../utils/antiSpam';
import { formatTime } from '../utils/waveEngine';
import { CrossfadePanel } from './AudioFxPopover';
import { WaveformTimeline } from './WaveformTimeline';

interface WaveStageProps {
  currentTrack: Track | null;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  isLiked: boolean;
  waveSettings: WaveSettings;
  trackComments: TrackComment[];
  activeRoom: ListeningRoom | null;
  creatorChart: Array<CreatorStat & { sampleTrack?: Track }>;
  beforeTracks: Track[];
  afterTracks: Track[];
  openDroplet: 'duo' | 'chart' | null;
  volume: number;
  onVolumeChange: (volume: number) => void;
  crossfadeSec: CrossfadeSec;
  onChangeCrossfade: (sec: CrossfadeSec) => void;
  likesCount?: number;
  requiredLikes?: number;
  waveLoading?: boolean;
  onUpdateWaveSettings?: (next: WaveSettings) => void;
  onRefreshWave?: () => void;
  onOpenSearchForLikes?: () => void;
  onSelectTrack: (track: Track) => void;
  onStartWave: () => void;
  onTogglePlay?: () => void;
  onNext: () => void;
  onPrev: () => void;
  onSeek: (time: number) => void;
  onToggleLike: () => void;
  onOpenDonate: (track: Track) => void;
  onOpenShare: (track: Track) => void;
  onOpenDuoWave: () => void;
  onSendReaction: (emoji: string) => void;
  onAddComment: (text: string, reaction?: string) => Promise<void>;
}

const QUICK_REACTIONS = ['🔥', '⚡', '💜', '🎧'] as const;

const DISCOVERY_OPTIONS: Array<{ id: WaveSettings['discovery']; label: string }> = [
  { id: 'familiar', label: 'Знакомое' },
  { id: 'balanced', label: 'Баланс' },
  { id: 'discovery', label: 'Открытия' },
];

function WaveTunePanel({
  waveSettings,
  onUpdateWaveSettings,
  onRefreshWave,
  waveLoading,
}: {
  waveSettings: WaveSettings;
  onUpdateWaveSettings?: (next: WaveSettings) => void;
  onRefreshWave?: () => void;
  waveLoading?: boolean;
}) {
  if (!onUpdateWaveSettings) return null;
  const moodOptions: Array<WaveSettings['mood']> = ['Все', ...MOODS];
  const genreOptions: string[] = ['Все', ...GENRES];

  return (
    <div className="space-y-3 text-left">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-white">Настройка волны</span>
        {onRefreshWave && (
          <button
            type="button"
            disabled={waveLoading}
            onClick={onRefreshWave}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/[0.08] hover:bg-white/[0.15] text-[10px] text-zinc-200 transition-colors disabled:opacity-50"
          >
            <RefreshCw className={`w-3 h-3 ${waveLoading ? 'animate-spin' : ''}`} />
            <span>Обновить микс</span>
          </button>
        )}
      </div>

      <div className="space-y-1.5">
        <p className="text-[10px] uppercase tracking-wider text-zinc-400">Настроение</p>
        <div className="flex flex-wrap gap-1.5">
          {moodOptions.map((mood) => {
            const active = waveSettings.mood === mood;
            return (
              <button
                key={mood}
                type="button"
                onClick={() => onUpdateWaveSettings({ ...waveSettings, mood })}
                className={`px-2.5 py-1 rounded-lg text-[11px] transition-colors ${
                  active
                    ? 'bg-white text-zinc-950 font-medium'
                    : 'bg-white/[0.07] text-zinc-300 hover:bg-white/[0.14]'
                }`}
              >
                {mood}
              </button>
            );
          })}
        </div>
      </div>

      <div className="space-y-1.5">
        <p className="text-[10px] uppercase tracking-wider text-zinc-400">Характер</p>
        <div className="grid grid-cols-3 gap-1.5">
          {DISCOVERY_OPTIONS.map((opt) => {
            const active = waveSettings.discovery === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => onUpdateWaveSettings({ ...waveSettings, discovery: opt.id })}
                className={`px-2 py-1.5 rounded-lg text-[11px] text-center transition-colors ${
                  active
                    ? 'bg-sky-400 text-zinc-950 font-medium'
                    : 'bg-white/[0.07] text-zinc-300 hover:bg-white/[0.14]'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="space-y-1.5">
        <p className="text-[10px] uppercase tracking-wider text-zinc-400">Жанр</p>
        <div className="flex flex-wrap gap-1.5">
          {genreOptions.map((genre) => {
            const active = waveSettings.genreFocus === genre;
            return (
              <button
                key={genre}
                type="button"
                onClick={() => onUpdateWaveSettings({ ...waveSettings, genreFocus: genre })}
                className={`px-2.5 py-1 rounded-lg text-[11px] transition-colors ${
                  active
                    ? 'bg-white text-zinc-950 font-medium'
                    : 'bg-white/[0.07] text-zinc-300 hover:bg-white/[0.14]'
                }`}
              >
                {genre}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export function WaveStage({
  currentTrack,
  isPlaying,
  currentTime,
  duration,
  isLiked,
  waveSettings,
  trackComments,
  activeRoom,
  creatorChart,
  beforeTracks,
  afterTracks,
  openDroplet,
  volume,
  onVolumeChange,
  crossfadeSec,
  onChangeCrossfade,
  likesCount = 0,
  requiredLikes = 10,
  waveLoading = false,
  onUpdateWaveSettings,
  onRefreshWave,
  onOpenSearchForLikes,
  onSelectTrack,
  onStartWave,
  onTogglePlay,
  onNext,
  onPrev,
  onSeek,
  onToggleLike,
  onOpenDonate,
  onOpenShare,
  onOpenDuoWave,
  onSendReaction,
  onAddComment,
}: WaveStageProps) {
  const [commentInput, setCommentInput] = useState('');
  const [hoveredCommentId, setHoveredCommentId] = useState<string | null>(null);
  const [submittingComment, setSubmittingComment] = useState(false);
  const [volumeOpen, setVolumeOpen] = useState(false);
  const [fxOpen, setFxOpen] = useState(false);
  const [tuneOpen, setTuneOpen] = useState(false);
  const [mobileFxOpen, setMobileFxOpen] = useState(false);
  const [mobileTuneOpen, setMobileTuneOpen] = useState(false);
  const volumeWrapRef = useRef<HTMLDivElement | null>(null);
  const fxWrapRef = useRef<HTMLDivElement | null>(null);
  const tuneWrapRef = useRef<HTMLDivElement | null>(null);
  const lastNonZeroVolumeRef = useRef(0.85);

  const flowScrollRef = useRef<HTMLDivElement | null>(null);
  const dividerRef = useRef<HTMLDivElement | null>(null);

  const chronologicalBefore = useMemo(() => [...beforeTracks].reverse(), [beforeTracks]);

  useEffect(() => {
    if (openDroplet !== null) return;
    const container = flowScrollRef.current;
    const divider = dividerRef.current;
    if (!container || !divider) return;
    const targetTop = Math.max(0, divider.offsetTop - container.clientHeight * 0.4);
    container.scrollTo({ top: targetTop, behavior: 'smooth' });
  }, [currentTrack?.id, openDroplet, chronologicalBefore.length]);

  const totalDur = duration > 0 ? duration : currentTrack?.durationSec || 30;

  const spamValidation = useMemo(() => {
    if (!commentInput.trim()) return { ok: true };
    return checkCommentAntiSpam(commentInput);
  }, [commentInput]);

  const activeTimedComment = useMemo(() => {
    if (hoveredCommentId) {
      return trackComments.find((c) => c.id === hoveredCommentId) || null;
    }
    if (!isPlaying || trackComments.length === 0) return null;
    return (
      trackComments.find((c) => Math.abs(c.timestampSec - currentTime) <= 1.6) || null
    );
  }, [hoveredCommentId, isPlaying, trackComments, currentTime]);

  const handleSubmitComment = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = commentInput.trim();
    if (!clean || submittingComment) return;
    const check = checkCommentAntiSpam(clean);
    if (!check.ok) return;
    setSubmittingComment(true);
    try {
      await onAddComment(clean);
      setCommentInput('');
    } finally {
      setSubmittingComment(false);
    }
  };

  const scrollVerticalBy = (delta: number) => {
    flowScrollRef.current?.scrollBy({ top: delta, behavior: 'smooth' });
  };

  const [mobileCommentOpen, setMobileCommentOpen] = useState(false);

  useEffect(() => {
    if (volume > 0) {
      lastNonZeroVolumeRef.current = volume;
    }
  }, [volume]);

  useEffect(() => {
    if (!volumeOpen && !fxOpen && !tuneOpen) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (volumeOpen && volumeWrapRef.current && !volumeWrapRef.current.contains(e.target as Node)) {
        setVolumeOpen(false);
      }
      if (fxOpen && fxWrapRef.current && !fxWrapRef.current.contains(e.target as Node)) {
        setFxOpen(false);
      }
      if (tuneOpen && tuneWrapRef.current && !tuneWrapRef.current.contains(e.target as Node)) {
        setTuneOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setVolumeOpen(false);
        setFxOpen(false);
        setTuneOpen(false);
      }
    };
    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [volumeOpen, fxOpen, tuneOpen]);

  const isWaveCustomized =
    waveSettings.mood !== 'Все' ||
    waveSettings.genreFocus !== 'Все' ||
    waveSettings.discovery !== 'balanced';

  const waveCalibrated = likesCount >= requiredLikes;
  const remainingLikes = Math.max(0, requiredLikes - likesCount);
  const calibrationPct = Math.min(100, Math.round((likesCount / Math.max(1, requiredLikes)) * 100));

  const waveSubtitle = useMemo(() => {
    const parts: string[] = [];
    if (waveSettings.mood !== 'Все') parts.push(waveSettings.mood);
    if (waveSettings.genreFocus !== 'Все') parts.push(waveSettings.genreFocus);
    if (waveSettings.discovery === 'discovery') parts.push('Открытия');
    if (waveSettings.discovery === 'familiar') parts.push('Знакомое');
    return parts.join(' · ');
  }, [waveSettings]);

  const stepVolume = (delta: number) => {
    const next = Math.max(0, Math.min(1, Number((volume + delta).toFixed(2))));
    onVolumeChange(next);
  };

  const VolumeIcon = volume === 0 ? VolumeX : volume < 0.5 ? Volume1 : Volume2;

  return (
    <div className="relative flex-1 min-h-0 overflow-y-auto lg:overflow-hidden no-scrollbar bg-transparent flex flex-col lg:flex-row justify-between px-4 sm:px-8 pb-6 lg:pb-5 pt-14 sm:pt-16 lg:pt-20 gap-6">
      {/* FEED / DROPLET COLUMN (Order 2 below fold on mobile unless droplet open; Order 1 left on desktop) */}
      <div
        className={`relative z-10 w-full lg:w-[44%] xl:w-[42%] flex flex-col gap-3 min-h-0 ${
          openDroplet !== null ? 'order-1 lg:order-1' : 'order-2 lg:order-1 pt-2 lg:pt-0'
        }`}
      >
        {openDroplet === null && (chronologicalBefore.length > 0 || afterTracks.length > 0) && (
          <div className="flex items-center justify-between shrink-0">
            <span className="text-[11px] text-zinc-400 lg:text-zinc-500">
              <span className="lg:hidden">Лента · 2 до и 2 после</span>
              <span className="hidden lg:inline">Лента волны · до и после</span>
            </span>
            <div className="hidden lg:flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => scrollVerticalBy(-220)}
                aria-label="Листать вверх к ранним трекам"
                className="w-8 h-8 rounded-full bg-white/[0.06] hover:bg-white/15 text-zinc-300 hover:text-white flex items-center justify-center transition-colors"
              >
                <ChevronUp className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => scrollVerticalBy(220)}
                aria-label="Листать вниз к следующим трекам"
                className="w-8 h-8 rounded-full bg-white/[0.06] hover:bg-white/15 text-zinc-300 hover:text-white flex items-center justify-center transition-colors"
              >
                <ChevronDown className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        <div className="lg:flex-1 min-h-0 flex flex-col">
          <AnimatePresence mode="wait">
            {openDroplet === 'duo' ? (
              <motion.div
                key="droplet-duo"
                initial={{ opacity: 0, y: -12, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -10, scale: 0.96 }}
                transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
                className="relative bg-transparent pl-1 pr-2 py-2 space-y-3 max-w-md"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="text-base sm:text-lg text-white">
                      {activeRoom ? 'Волна на двоих · Эфир' : 'Волна на двоих'}
                    </h2>
                    <p className="text-[11px] text-zinc-400">
                      Синхронное прослушивание в Telegram
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onOpenDuoWave}
                    className="px-4 py-1.5 rounded-full bg-white text-zinc-950 hover:bg-zinc-200 text-xs transition-colors shrink-0"
                  >
                    {activeRoom ? 'Комната' : 'Пригласить'}
                  </button>
                </div>

                {activeRoom ? (
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between text-xs text-zinc-300">
                      <span className="inline-flex items-center gap-1.5 text-emerald-400">
                        <Radio className="w-3.5 h-3.5 animate-pulse" />
                        {activeRoom.hostTelegram}
                        {activeRoom.guestTelegram
                          ? ` + ${activeRoom.guestTelegram}`
                          : ' · ждёт друга'}
                      </span>
                      {activeRoom.lastReaction && (
                        <span className="text-xs text-white">
                          {activeRoom.lastReaction} {activeRoom.lastReactionBy}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      {QUICK_REACTIONS.map((emoji) => (
                        <button
                          key={emoji}
                          type="button"
                          onClick={() => onSendReaction(emoji)}
                          className="w-10 h-9 rounded-full bg-white/[0.08] hover:bg-white/20 text-base transition-transform active:scale-90"
                        >
                          {emoji}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-zinc-300 leading-relaxed">
                    Создайте живую комнату и отправьте ссылку другу в ТГ — треки переключаются синхронно у обоих.
                  </p>
                )}
              </motion.div>
            ) : openDroplet === 'chart' ? (
              <motion.div
                key="droplet-chart"
                initial={{ opacity: 0, y: -12, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -10, scale: 0.96 }}
                transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
                className="relative bg-transparent pl-1 pr-2 py-2 space-y-3 max-w-md"
              >
                <div className="flex items-baseline justify-between gap-3">
                  <h2 className="text-base sm:text-lg text-white">
                    Чарт авторов недели
                  </h2>
                  <span className="text-[11px] text-zinc-400">Топ сборов · Звёзды</span>
                </div>

                <div className="space-y-2">
                  {creatorChart.slice(0, 4).map((creator, idx) => (
                    <div
                      key={creator.key}
                      className="flex items-center justify-between gap-3 py-1 rounded-xl hover:bg-white/[0.04] px-1.5 -mx-1.5 transition-colors"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className={`font-mono-nums text-xs w-4 text-center shrink-0 ${
                            idx === 0
                              ? 'text-amber-400'
                              : idx === 1
                                ? 'text-zinc-200'
                                : idx === 2
                                  ? 'text-orange-400'
                                  : 'text-zinc-500'
                          }`}
                        >
                          {idx + 1}
                        </span>
                        <img
                          src={creator.coverUrl}
                          alt={creator.artist}
                          referrerPolicy="no-referrer"
                          className="w-9 h-9 rounded-full object-cover shrink-0"
                        />
                        <div className="min-w-0">
                          <p className="text-xs sm:text-sm text-white truncate">
                            {creator.artist}
                          </p>
                          <p className="text-[11px] text-zinc-400 truncate">
                            {creator.creatorTelegram}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-mono-nums text-xs text-amber-300">
                          {creator.totalStars ?? creator.totalGram ?? 0} зв.
                        </span>
                        {creator.sampleTrack && (
                          <button
                            type="button"
                            onClick={() => onOpenDonate(creator.sampleTrack!)}
                            title="Поддержать Звёздами Telegram"
                            className="p-1.5 rounded-full text-amber-300 hover:bg-white/10 transition-colors"
                          >
                            <Sparkles className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </motion.div>
            ) : (
              <motion.div
                key="track-flow-vertical"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.4 }}
                ref={flowScrollRef}
                className={`no-scrollbar lg:flex-1 min-h-0 overflow-visible lg:overflow-y-auto scroll-smooth py-2 lg:py-3 lg:pr-2 space-y-3.5 lg:space-y-4 ${
                  isPlaying ? 'lg:opacity-35 lg:hover:opacity-95 transition-opacity duration-300' : ''
                }`}
              >
                {chronologicalBefore.length === 0 && afterTracks.length === 0 && currentTrack ? (
                  <div className="py-4 lg:py-6 space-y-3 text-left">
                    <button
                      type="button"
                      onClick={() => onSelectTrack(currentTrack)}
                      className="group w-full flex items-center justify-between gap-4 text-left py-1"
                    >
                      <div className="flex items-center gap-3.5 sm:gap-4 min-w-0">
                        <div className="relative w-14 h-14 sm:w-16 sm:h-16 rounded-2xl overflow-hidden bg-zinc-950 shrink-0">
                          <img
                            src={currentTrack.coverUrl}
                            alt={currentTrack.title}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                          <div className="absolute inset-0 flex items-center justify-center bg-black/35 opacity-0 group-hover:opacity-100 transition-opacity">
                            {isPlaying ? (
                              <Pause className="w-5 h-5 text-white fill-current" />
                            ) : (
                              <Play className="w-5 h-5 text-white fill-current ml-0.5" />
                            )}
                          </div>
                        </div>
                        <div className="min-w-0 space-y-0.5">
                          <p className="text-[11px] text-sky-400">Сейчас в волне</p>
                          <p className="text-sm sm:text-base text-white truncate">
                            {currentTrack.title}
                          </p>
                          <p className="text-xs text-zinc-400 truncate">
                            {currentTrack.artist}
                          </p>
                        </div>
                      </div>
                      <span className="font-mono-nums text-xs text-zinc-400 shrink-0">
                        {formatTime(currentTrack.durationSec)}
                      </span>
                    </button>
                  </div>
                ) : chronologicalBefore.length === 0 && afterTracks.length === 0 ? (
                  <div className="py-6 lg:py-10 space-y-3 text-left">
                    <p className="text-sm text-zinc-300">
                      {waveCalibrated ? 'Лента волны пока пуста' : `Нужно ещё ${remainingLikes} ❤️ для запуска волны`}
                    </p>
                    <p className="text-xs text-zinc-500 leading-relaxed max-w-xs">
                      {waveCalibrated
                        ? 'Нажмите Play или обновите микс — здесь появятся треки до и после текущего.'
                        : 'Найдите любимых исполнителей через поиск и поставьте им ❤️, чтобы Волна точно подстраивалась под ваш вкус.'}
                    </p>
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {!waveCalibrated && onOpenSearchForLikes && (
                        <button
                          type="button"
                          onClick={onOpenSearchForLikes}
                          className="px-4 py-2 rounded-full bg-white text-zinc-950 hover:bg-zinc-200 text-xs transition-colors"
                        >
                          Найти треки ({likesCount}/{requiredLikes})
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  <>
                    {chronologicalBefore.map((track, idx) => {
                      const showOnMobile = idx >= chronologicalBefore.length - 2;
                      return (
                        <button
                          key={`before-${track.id}`}
                          type="button"
                          onClick={() => onSelectTrack(track)}
                          className={`group w-full items-center justify-between gap-4 text-left py-1 transition-transform duration-200 hover:translate-x-1.5 ${
                            showOnMobile ? 'flex' : 'hidden lg:flex'
                          }`}
                        >
                          <div className="flex items-center gap-3.5 sm:gap-4 min-w-0">
                            <div className="relative w-14 h-14 sm:w-16 sm:h-16 rounded-2xl overflow-hidden bg-zinc-950 shrink-0">
                              <img
                                src={track.coverUrl}
                                alt={track.title}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover opacity-70 group-hover:opacity-100 group-hover:scale-105 transition-all duration-300"
                              />
                              <div className="absolute inset-0 flex items-center justify-center bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity">
                                <Play className="w-5 h-5 text-white fill-current ml-0.5" />
                              </div>
                            </div>
                            <div className="min-w-0 space-y-0.5">
                              <p className="text-[11px] text-zinc-500">Слушали до</p>
                              <p className="text-sm sm:text-base text-zinc-200 group-hover:text-white truncate">
                                {track.title}
                              </p>
                              <p className="text-xs text-zinc-500 truncate">
                                {track.artist}
                              </p>
                            </div>
                          </div>
                          <span className="font-mono-nums text-xs text-zinc-500 shrink-0">
                            {formatTime(track.durationSec)}
                          </span>
                        </button>
                      );
                    })}

                    {currentTrack && (
                      <div className="lg:hidden flex items-center justify-between gap-4 py-1.5 px-2.5 rounded-2xl bg-white/[0.06] border border-white/10">
                        <div className="flex items-center gap-3.5 min-w-0">
                          <div className="relative w-14 h-14 rounded-2xl overflow-hidden bg-zinc-950 shrink-0">
                            <img
                              src={currentTrack.coverUrl}
                              alt={currentTrack.title}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          </div>
                          <div className="min-w-0 space-y-0.5">
                            <p className="text-[11px] text-sky-400">Сейчас играет</p>
                            <p className="text-sm text-white truncate">{currentTrack.title}</p>
                            <p className="text-xs text-zinc-400 truncate">{currentTrack.artist}</p>
                          </div>
                        </div>
                        <span className="font-mono-nums text-xs text-sky-300 shrink-0">
                          {formatTime(currentTrack.durationSec)}
                        </span>
                      </div>
                    )}

                    <div
                      ref={dividerRef}
                      className="flex items-center gap-3 py-1"
                    >
                      <span className="w-2 h-2 rounded-full bg-sky-400 shrink-0" />
                      <span className="text-[11px] text-sky-400/90 shrink-0">
                        Дальше в волне
                      </span>
                      <div className="h-px flex-1 bg-gradient-to-r from-white/25 to-transparent" />
                    </div>

                    {afterTracks.map((track, idx) => {
                      const showOnMobile = idx < 2;
                      return (
                        <button
                          key={`after-${track.id}`}
                          type="button"
                          onClick={() => onSelectTrack(track)}
                          className={`group w-full items-center justify-between gap-4 text-left py-1 transition-transform duration-200 hover:translate-x-1.5 ${
                            showOnMobile ? 'flex' : 'hidden lg:flex'
                          }`}
                        >
                          <div className="flex items-center gap-3.5 sm:gap-4 min-w-0">
                            <div className="relative w-14 h-14 sm:w-16 sm:h-16 rounded-2xl overflow-hidden bg-zinc-950 shrink-0">
                              <img
                                src={track.coverUrl}
                                alt={track.title}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover opacity-90 group-hover:opacity-100 group-hover:scale-105 transition-all duration-300"
                              />
                              <div className="absolute inset-0 flex items-center justify-center bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity">
                                <Play className="w-5 h-5 text-white fill-current ml-0.5" />
                              </div>
                            </div>
                            <div className="min-w-0 space-y-0.5">
                              <p className="text-[11px] text-sky-400/85">
                                {idx === 0 ? 'Следующий' : `Дальше · #${idx + 1}`}
                              </p>
                              <p className="text-sm sm:text-base text-white truncate">
                                {track.title}
                              </p>
                              <p className="text-xs text-zinc-400 truncate">
                                {track.artist}
                              </p>
                            </div>
                          </div>
                          <span className="font-mono-nums text-xs text-zinc-400 shrink-0">
                            {formatTime(track.durationSec)}
                          </span>
                        </button>
                      );
                    })}
                  </>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        <AnimatePresence>
          {activeRoom?.lastReaction && (
            <motion.div
              key={`${activeRoom.lastReaction}-${activeRoom.lastReactionBy}`}
              initial={{ opacity: 0, y: 12, scale: 0.9 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -8 }}
              className="hidden lg:inline-flex self-start items-center gap-2 text-xs text-white/90 shrink-0"
            >
              <span>{activeRoom.lastReaction}</span>
              <span className="text-zinc-300">{activeRoom.lastReactionBy} в эфире</span>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* MOBILE HERO (< lg): Ultra-Clean Airy Centered Stage (zero clutter) */}
      <div
        className={`lg:hidden relative z-10 w-full flex flex-col justify-between min-h-[calc(100dvh-76px)] py-4 shrink-0 ${
          openDroplet !== null ? 'order-2' : 'order-1'
        }`}
      >
        <AnimatePresence mode="wait">
          {!isPlaying || !currentTrack ? (
            /* Mobile Idle: Spacious Title + Hero Play + Sleek Track Pill + Subtle Bottom Duo Button */
            <motion.div
              key="mobile-wave-idle"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.28 }}
              className="flex-1 flex flex-col items-center justify-between text-center py-2 px-2"
            >
              <div className="h-4 shrink-0" />

              <div className="flex flex-col items-center justify-center gap-7 w-full">
                <div className="space-y-2">
                  <h1 className="font-display text-3xl sm:text-4xl text-white tracking-normal leading-tight">
                    Предпочтения
                  </h1>
                  {!waveCalibrated ? (
                    <div className="mx-auto max-w-[270px] space-y-2 pt-1">
                      <div className="flex items-center justify-between text-[11px] text-zinc-300">
                        <span>Настройка вкуса</span>
                        <span className="font-mono-nums text-rose-400">{likesCount} / {requiredLikes} ❤️</span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-rose-400 to-sky-400 transition-all duration-300"
                          style={{ width: `${calibrationPct}%` }}
                        />
                      </div>
                      <p className="text-[11px] text-zinc-400 leading-snug">
                        Лайкните ещё {remainingLikes} трек(ов), чтобы Волна поняла ваш вкус
                      </p>
                    </div>
                  ) : (
                    waveSubtitle && (
                      <p className="text-[11px] text-white/70">
                        Волна · {waveSubtitle}
                      </p>
                    )
                  )}
                </div>

                {!waveCalibrated && onOpenSearchForLikes ? (
                  <button
                    type="button"
                    onClick={onOpenSearchForLikes}
                    className="px-6 py-3.5 rounded-full bg-white text-zinc-950 font-medium text-xs hover:bg-zinc-200 active:scale-95 transition-all"
                  >
                    Выбрать любимые треки ({likesCount}/{requiredLikes})
                  </button>
                ) : (
                  <motion.button
                    type="button"
                    onClick={onStartWave}
                    whileTap={{ scale: 0.93 }}
                    aria-label="Включить волну"
                    className="w-20 h-20 rounded-full bg-white text-zinc-950 flex items-center justify-center hover:bg-zinc-200 transition-colors"
                  >
                    {waveLoading ? (
                      <Loader2 className="w-8 h-8 animate-spin" />
                    ) : (
                      <Play className="w-8 h-8 fill-current ml-1" />
                    )}
                  </motion.button>
                )}

                {currentTrack && (
                  <div className="w-full max-w-[300px] px-4 py-2.5 rounded-full bg-white/[0.08] backdrop-blur-md flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <img
                        src={currentTrack.coverUrl}
                        alt={currentTrack.title}
                        referrerPolicy="no-referrer"
                        className="w-7 h-7 rounded-full object-cover shrink-0"
                      />
                      <span className="text-[11px] text-white truncate">
                        {currentTrack.artist} — {currentTrack.title}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={onToggleLike}
                      aria-label="Мне нравится"
                      className={`shrink-0 p-1 transition-colors ${
                        isLiked ? 'text-rose-400' : 'text-white/70 hover:text-white'
                      }`}
                    >
                      <Heart className={`w-4 h-4 ${isLiked ? 'fill-current' : ''}`} />
                    </button>
                  </div>
                )}

                <AnimatePresence>
                  {mobileTuneOpen && (
                    <motion.div
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={{ opacity: 0, height: 0 }}
                      className="w-full max-w-sm overflow-hidden"
                    >
                      <div className="p-3.5 rounded-2xl bg-black/85 backdrop-blur-md border border-white/15">
                        <WaveTunePanel
                          waveSettings={waveSettings}
                          onUpdateWaveSettings={onUpdateWaveSettings}
                          onRefreshWave={onRefreshWave}
                          waveLoading={waveLoading}
                        />
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              <div className="pt-2 pb-1 shrink-0 flex flex-col items-center gap-2">
                <div className="flex items-center justify-center gap-2.5 flex-wrap">
                  {onUpdateWaveSettings && (
                    <button
                      type="button"
                      onClick={() => setMobileTuneOpen((prev) => !prev)}
                      className={`font-dela min-h-[44px] px-4 py-2.5 rounded-full active:scale-[0.98] border text-xs inline-flex items-center gap-2 transition-all ${
                        mobileTuneOpen || isWaveCustomized
                          ? 'bg-white/[0.14] border-white/25 text-white'
                          : 'bg-white/[0.06] hover:bg-white/[0.12] border-white/10 text-zinc-200'
                      }`}
                    >
                      <SlidersHorizontal className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                      <span>Настроить</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onOpenDuoWave}
                    className="font-dela min-h-[44px] px-5 py-2.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] active:scale-[0.98] border border-white/10 text-zinc-200 hover:text-white text-xs inline-flex items-center gap-2 transition-all"
                  >
                    <Users className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                    <span>Слушать вдвоём</span>
                  </button>
                </div>
                {(beforeTracks.length > 0 || afterTracks.length > 0) && (
                  <p className="inline-flex items-center gap-1 text-[10px] text-zinc-500">
                    <ChevronDown className="w-3 h-3" />
                    <span>Листайте вниз · 2 до и 2 после</span>
                  </p>
                )}
              </div>
            </motion.div>
          ) : (
            /* Mobile Playing: Clean Cover + Title + Waveform + Focused Controls */
            <motion.div
              key="mobile-wave-playing"
              initial={{ opacity: 0, scale: 0.98 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.98 }}
              transition={{ duration: 0.16 }}
              className="flex-1 flex flex-col items-center justify-between gap-5 py-2"
            >
              {/* Subtle Floating Timed Comment Banner */}
              <div className="min-h-[26px] flex items-center justify-center">
                <AnimatePresence>
                  {activeTimedComment && (
                    <motion.div
                      key={activeTimedComment.id}
                      initial={{ opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -4 }}
                      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-black/70 backdrop-blur-md border border-white/10 text-[10px] text-white max-w-xs"
                    >
                      <span className="text-sky-300">{formatTime(activeTimedComment.timestampSec)}</span>
                      <span className="truncate">{activeTimedComment.text}</span>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              {/* Artwork + Title & Artist */}
              <div className="flex flex-col items-center text-center">
                <div className="relative flex items-center justify-center">
                  <motion.img
                    src={currentTrack.coverUrl}
                    alt=""
                    aria-hidden="true"
                    animate={{ scale: [1.14, 1.24, 1.14], opacity: [0.36, 0.52, 0.36] }}
                    transition={{ duration: 4.5, repeat: Infinity, ease: 'easeInOut' }}
                    className="pointer-events-none absolute inset-0 w-full h-full object-cover rounded-full blur-2xl saturate-150"
                  />
                  <div className="relative w-52 h-52 sm:w-56 sm:h-56 rounded-3xl overflow-hidden border border-white/15 bg-black">
                    <img
                      src={currentTrack.coverUrl}
                      alt={currentTrack.title}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  </div>
                </div>

                <div className="mt-5 space-y-1 max-w-xs px-2">
                  <p className="text-lg text-white leading-snug line-clamp-1">
                    {currentTrack.title}
                  </p>
                  <p className="text-[11px] text-white/65 truncate">
                    {currentTrack.artist}
                  </p>
                </div>
              </div>

              {/* Waveform + Clean 5-Control Transport + Optional Collapsible Comment */}
              <div className="w-full max-w-sm space-y-4">
                <WaveformTimeline
                  trackId={currentTrack.id}
                  currentTime={currentTime}
                  duration={totalDur}
                  isPlaying={isPlaying}
                  onSeek={onSeek}
                  comments={trackComments}
                  onHoverComment={setHoveredCommentId}
                />

                <div className="flex items-center justify-between px-2">
                  <button
                    type="button"
                    onClick={onPrev}
                    aria-label="Предыдущий трек"
                    className="w-11 h-11 rounded-full text-white/85 hover:text-white flex items-center justify-center active:scale-90 transition-all"
                  >
                    <SkipBack className="w-5 h-5 fill-current" />
                  </button>

                  <button
                    type="button"
                    onClick={onToggleLike}
                    aria-label="Мне нравится"
                    className={`w-11 h-11 rounded-full flex items-center justify-center active:scale-90 transition-all ${
                      isLiked ? 'text-rose-400' : 'text-white/85 hover:text-white'
                    }`}
                  >
                    <Heart className={`w-5 h-5 ${isLiked ? 'fill-current' : ''}`} />
                  </button>

                  <motion.button
                    type="button"
                    onClick={() => (isPlaying && onTogglePlay ? onTogglePlay() : onStartWave())}
                    whileTap={{ scale: 0.92 }}
                    aria-label="Пауза"
                    className="w-16 h-16 rounded-full bg-white text-zinc-950 flex items-center justify-center hover:bg-zinc-200 transition-colors"
                  >
                    {waveLoading ? (
                      <Loader2 className="w-7 h-7 animate-spin" />
                    ) : (
                      <Pause className="w-7 h-7 fill-current" />
                    )}
                  </motion.button>

                  <button
                    type="button"
                    onClick={onNext}
                    aria-label="Следующий трек"
                    className="w-11 h-11 rounded-full text-white/85 hover:text-white flex items-center justify-center active:scale-90 transition-all"
                  >
                    <SkipForward className="w-5 h-5 fill-current" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setMobileCommentOpen((prev) => !prev)}
                    aria-label="Комментарий к секунде"
                    className={`w-11 h-11 rounded-full flex items-center justify-center active:scale-90 transition-all ${
                      mobileCommentOpen ? 'text-sky-300 bg-white/10' : 'text-white/85 hover:text-white'
                    }`}
                  >
                    <MessageSquarePlus className="w-5 h-5" />
                  </button>
                </div>

                {/* Subtle secondary row for Share, Donate, Wave Tune, Audio FX */}
                <div className="flex items-center justify-center flex-wrap gap-4 text-[10px] text-zinc-400">
                  <button
                    type="button"
                    onClick={() => onOpenShare(currentTrack)}
                    className="inline-flex items-center gap-1.5 py-1 hover:text-white transition-colors"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    <span>Поделиться</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenDonate(currentTrack)}
                    className="inline-flex items-center gap-1.5 py-1 text-sky-300/90 hover:text-sky-200 transition-colors"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Донат</span>
                  </button>
                  {onUpdateWaveSettings && (
                    <button
                      type="button"
                      onClick={() => {
                        setMobileFxOpen(false);
                        setMobileTuneOpen((prev) => !prev);
                      }}
                      className={`inline-flex items-center gap-1.5 py-1 transition-colors ${
                        mobileTuneOpen || isWaveCustomized ? 'text-white' : 'hover:text-white'
                      }`}
                    >
                      <SlidersHorizontal className="w-3.5 h-3.5 text-sky-400" />
                      <span>Волна</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setMobileTuneOpen(false);
                      setMobileFxOpen((prev) => !prev);
                    }}
                    className={`inline-flex items-center gap-1.5 py-1 transition-colors ${
                      mobileFxOpen || crossfadeSec > 0 ? 'text-white' : 'hover:text-white'
                    }`}
                  >
                    <AudioWaveform className="w-3.5 h-3.5 text-sky-400" />
                    <span>Кроссфейд</span>
                  </button>
                </div>

                <AnimatePresence>
                  {mobileTuneOpen && (
                    <motion.div
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={{ opacity: 0, height: 0 }}
                      className="overflow-hidden"
                    >
                      <div className="p-3.5 rounded-2xl bg-black/85 backdrop-blur-md border border-white/15">
                        <WaveTunePanel
                          waveSettings={waveSettings}
                          onUpdateWaveSettings={onUpdateWaveSettings}
                          onRefreshWave={onRefreshWave}
                          waveLoading={waveLoading}
                        />
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>

                <AnimatePresence>
                  {mobileFxOpen && (
                    <motion.div
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={{ opacity: 0, height: 0 }}
                      className="overflow-hidden"
                    >
                      <div className="p-3.5 rounded-2xl bg-black/80 backdrop-blur-md border border-white/15">
                        <CrossfadePanel
                          crossfadeSec={crossfadeSec}
                          onChangeCrossfade={onChangeCrossfade}
                        />
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>

                <AnimatePresence>
                  {mobileCommentOpen && (
                    <motion.div
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={{ opacity: 0, height: 0 }}
                      className="overflow-hidden space-y-1 pt-1"
                    >
                      <form onSubmit={handleSubmitComment} className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={commentInput}
                          onChange={(e) => setCommentInput(e.target.value)}
                          maxLength={160}
                          placeholder={`Коммент к ${formatTime(currentTime)}...`}
                          className={`flex-1 rounded-full bg-black/60 backdrop-blur-md border px-3.5 py-2 text-[11px] text-white placeholder:text-white/50 focus:outline-none ${
                            !spamValidation.ok ? 'border-rose-400/80' : 'border-white/15 focus:border-white/40'
                          }`}
                        />
                        <button
                          type="button"
                          onClick={() => onAddComment('Мясо на этой секунде!', '🔥')}
                          aria-label="Огонёк"
                          className="w-9 h-9 rounded-full bg-black/60 border border-white/15 flex items-center justify-center text-amber-400 shrink-0"
                        >
                          <Flame className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="submit"
                          disabled={!commentInput.trim() || !spamValidation.ok || submittingComment}
                          aria-label="Отправить"
                          className="w-9 h-9 rounded-full bg-white text-zinc-950 disabled:opacity-40 flex items-center justify-center shrink-0"
                        >
                          <Send className="w-3.5 h-3.5" />
                        </button>
                      </form>
                      {!spamValidation.ok && (
                        <p className="text-[10px] text-rose-300 pl-2">{spamValidation.reason}</p>
                      )}
                    </motion.div>
                  )}
                </AnimatePresence>

                {(beforeTracks.length > 0 || afterTracks.length > 0) && (
                  <div className="flex items-center justify-center gap-1 pt-1 text-[10px] text-zinc-500">
                    <ChevronDown className="w-3 h-3" />
                    <span>Листайте вниз · 2 до и 2 после</span>
                  </div>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* DESKTOP HERO COLUMN (lg: untouched, right stage layout as approved) */}
      <div className="hidden lg:flex relative z-10 w-full lg:w-[54%] xl:w-[56%] lg:order-2 flex-col justify-between py-2 min-h-0">
        <div className="h-8 flex items-center justify-end sm:pr-6">
          <AnimatePresence>
            {activeTimedComment && (
              <motion.div
                key={activeTimedComment.id}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-black/75 backdrop-blur-xl border border-white/15 text-xs text-white max-w-sm"
              >
                <span className="font-mono-nums text-sky-300">
                  {formatTime(activeTimedComment.timestampSec)}
                </span>
                <span className="truncate">{activeTimedComment.authorTelegram}</span>
                {activeTimedComment.isSupporter && (
                  <span className="inline-flex items-center gap-0.5 text-sky-300 text-[10px] shrink-0">
                    <Sparkles className="w-2.5 h-2.5" />
                    Саппортер
                  </span>
                )}
                <span className="text-zinc-200 truncate">
                  {activeTimedComment.reaction ? `${activeTimedComment.reaction} ` : ''}
                  {activeTimedComment.text}
                </span>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Center-Right Focal Point: Idle "Предпочтения" -> Playing Cover + Radiating Halo */}
        <div className="flex-1 flex items-center justify-end pr-12 min-h-0">
          <div className="w-80 flex items-center justify-end">
            <AnimatePresence mode="wait">
              {!isPlaying || !currentTrack ? (
                <motion.div
                  key="wave-idle-title"
                  initial={{ opacity: 0, x: 40 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: 70 }}
                  transition={{ duration: 0.34, ease: [0.22, 1, 0.36, 1] }}
                  className="text-right space-y-2.5"
                >
                  <h1 className="font-display text-4xl xl:text-5xl tracking-normal text-white leading-tight">
                    Предпочтения
                  </h1>
                  {!waveCalibrated ? (
                    <div className="ml-auto max-w-[270px] space-y-2 pt-1">
                      <div className="flex items-center justify-between text-xs text-zinc-300">
                        <span>Настройка вкуса</span>
                        <span className="font-mono-nums text-rose-400">{likesCount} / {requiredLikes} ❤️</span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-rose-400 to-sky-400 transition-all duration-300"
                          style={{ width: `${calibrationPct}%` }}
                        />
                      </div>
                      <p className="text-[11px] text-zinc-400 leading-relaxed">
                        Лайкните ещё {remainingLikes} трек(ов) через поиск — Волна запомнит вкус и будет включать только похожие
                      </p>
                      {onOpenSearchForLikes && (
                        <button
                          type="button"
                          onClick={onOpenSearchForLikes}
                          className="px-4 py-2 rounded-full bg-white text-zinc-950 text-xs font-medium hover:bg-zinc-200 transition-colors"
                        >
                          Найти треки ({likesCount}/{requiredLikes})
                        </button>
                      )}
                    </div>
                  ) : (
                    <>
                      {waveCalibrated ? (
                        <>
                          {currentTrack && (
                            <p className="text-xs sm:text-sm text-zinc-400">
                              Готово: <span className="text-zinc-200">{currentTrack.artist} — {currentTrack.title}</span>
                            </p>
                          )}
                          {waveSubtitle && (
                            <p className="text-xs text-white/75">
                              Волна · {waveSubtitle}
                            </p>
                          )}
                          <div className="pt-3 flex items-center justify-end gap-2.5">
                            {currentTrack && (
                              <button
                                type="button"
                                onClick={onPrev}
                                aria-label="Предыдущий трек"
                                className="w-10 h-10 rounded-full bg-white/[0.08] hover:bg-white/[0.18] border border-white/15 text-white flex items-center justify-center transition-all active:scale-95"
                              >
                                <SkipBack className="w-4 h-4 fill-current" />
                              </button>
                            )}
                            <motion.button
                              type="button"
                              onClick={onStartWave}
                              whileHover={{ scale: 1.05 }}
                              whileTap={{ scale: 0.94 }}
                              aria-label="Включить волну"
                              className="w-14 h-14 rounded-full bg-white text-zinc-950 flex items-center justify-center hover:bg-zinc-200 transition-colors shrink-0"
                            >
                              {waveLoading ? (
                                <Loader2 className="w-6 h-6 animate-spin" />
                              ) : (
                                <Play className="w-6 h-6 fill-current ml-0.5" />
                              )}
                            </motion.button>
                            {currentTrack && (
                              <button
                                type="button"
                                onClick={onNext}
                                aria-label="Следующий трек"
                                className="w-10 h-10 rounded-full bg-white/[0.08] hover:bg-white/[0.18] border border-white/15 text-white flex items-center justify-center transition-all active:scale-95"
                              >
                                <SkipForward className="w-4 h-4 fill-current" />
                              </button>
                            )}
                          </div>
                        </>
                      ) : null}
                    </>
                  )}
                </motion.div>
              ) : (
                <motion.div
                  key="wave-cover-active"
                  initial={{ opacity: 0, scale: 0.96 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.96 }}
                  transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                  className="relative flex flex-col items-end text-right max-w-xs"
                >
                  <div className="relative flex items-center justify-center">
                    <motion.img
                      src={currentTrack.coverUrl}
                      alt=""
                      aria-hidden="true"
                      animate={{ scale: [1.35, 1.55, 1.35], opacity: [0.48, 0.68, 0.48] }}
                      transition={{ duration: 4.5, repeat: Infinity, ease: 'easeInOut' }}
                      className="pointer-events-none absolute inset-0 w-full h-full object-cover rounded-full blur-3xl saturate-150"
                    />
                    <div className="relative w-48 h-48 rounded-2xl overflow-hidden border border-white/20 bg-black">
                      <img
                        src={currentTrack.coverUrl}
                        alt={currentTrack.title}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    </div>
                  </div>
                  <p className="relative mt-4 text-xl xl:text-2xl text-white leading-snug line-clamp-2">
                    {currentTrack.title}
                  </p>
                  <p className="relative mt-0.5 text-xs sm:text-sm text-white/80 truncate max-w-full">
                    {currentTrack.artist} · {currentTrack.creatorTelegram}
                  </p>

                  {/* Primary Transport Controls directly under Cover & Title */}
                  <div className="relative z-20 mt-4 flex items-center justify-end gap-3">
                    <button
                      type="button"
                      onClick={onPrev}
                      aria-label="Предыдущий трек"
                      className="w-10 h-10 rounded-full bg-white/[0.1] hover:bg-white/[0.2] border border-white/15 text-white flex items-center justify-center transition-all active:scale-95"
                    >
                      <SkipBack className="w-4 h-4 fill-current" />
                    </button>

                    <motion.button
                      type="button"
                      onClick={() => (isPlaying && onTogglePlay ? onTogglePlay() : onStartWave())}
                      whileHover={{ scale: 1.05 }}
                      whileTap={{ scale: 0.94 }}
                      aria-label={isPlaying ? 'Пауза' : 'Включить волну'}
                      className="w-14 h-14 rounded-full bg-white text-zinc-950 flex items-center justify-center hover:bg-zinc-200 transition-colors shrink-0"
                    >
                      {waveLoading ? (
                        <Loader2 className="w-6 h-6 animate-spin" />
                      ) : isPlaying ? (
                        <Pause className="w-6 h-6 fill-current" />
                      ) : (
                        <Play className="w-6 h-6 fill-current ml-0.5" />
                      )}
                    </motion.button>

                    <button
                      type="button"
                      onClick={onNext}
                      aria-label="Следующий трек"
                      className="w-10 h-10 rounded-full bg-white/[0.1] hover:bg-white/[0.2] border border-white/15 text-white flex items-center justify-center transition-all active:scale-95"
                    >
                      <SkipForward className="w-4 h-4 fill-current" />
                    </button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>

        {/* Lower Bottom-Right Cluster: Waveform + Anti-Spam Comments + Donations & FX */}
        <div className="space-y-2.5 pt-6 pb-1 pr-8">
          {currentTrack && (
            <div className="ml-auto w-full max-w-md space-y-2.5">
              <WaveformTimeline
                trackId={currentTrack.id}
                currentTime={currentTime}
                duration={totalDur}
                isPlaying={isPlaying}
                onSeek={onSeek}
                comments={trackComments}
                onHoverComment={setHoveredCommentId}
              />

              <div className="space-y-1">
                <form onSubmit={handleSubmitComment} className="flex items-center gap-1.5">
                  <div className="flex-1 relative flex items-center">
                    <MessageSquarePlus className="w-3.5 h-3.5 text-white/55 absolute left-3 pointer-events-none" />
                    <input
                      type="text"
                      value={commentInput}
                      onChange={(e) => setCommentInput(e.target.value)}
                      maxLength={160}
                      placeholder={`Коммент к ${formatTime(currentTime)} (без ссылок и @)...`}
                      className={`w-full rounded-full bg-black/50 backdrop-blur-md border pl-8 pr-3 py-1.5 text-xs text-white placeholder:text-white/50 focus:outline-none transition-colors ${
                        !spamValidation.ok
                          ? 'border-rose-400/80 focus:border-rose-400'
                          : 'border-white/15 focus:border-white/40'
                      }`}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => onAddComment('Мясо на этой секунде!', '🔥')}
                    title="Поставить огонёк на секунду"
                    className="w-8 h-8 rounded-full bg-black/50 hover:bg-black/70 border border-white/15 flex items-center justify-center text-amber-400 transition-colors shrink-0"
                  >
                    <Flame className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="submit"
                    disabled={!commentInput.trim() || !spamValidation.ok || submittingComment}
                    aria-label="Отправить комментарий"
                    className="w-8 h-8 rounded-full bg-white text-zinc-950 hover:bg-zinc-200 disabled:opacity-40 flex items-center justify-center transition-colors shrink-0"
                  >
                    <Send className="w-3.5 h-3.5" />
                  </button>
                </form>

                {!spamValidation.ok && (
                  <p className="flex items-center gap-1.5 text-[11px] text-rose-300 pl-2">
                    <ShieldAlert className="w-3 h-3 shrink-0" />
                    <span>{spamValidation.reason}</span>
                  </p>
                )}
              </div>
            </div>
          )}

          <div className="flex items-center justify-end gap-2">
            {currentTrack && (
              <>
                <button
                  type="button"
                  onClick={onToggleLike}
                  aria-label="Мне нравится"
                  className={`w-10 h-10 rounded-full bg-white/[0.08] hover:bg-white/[0.16] border border-white/15 flex items-center justify-center transition-all active:scale-95 ${
                    isLiked ? 'text-rose-400' : 'text-white'
                  }`}
                >
                  <Heart className={`w-4 h-4 ${isLiked ? 'fill-current' : ''}`} />
                </button>

                <button
                  type="button"
                  onClick={() => onOpenShare(currentTrack)}
                  aria-label="Поделиться карточкой в Telegram"
                  title="Поделиться карточкой в Telegram"
                  className="w-10 h-10 rounded-full bg-white/[0.08] hover:bg-white/[0.16] border border-white/15 text-white flex items-center justify-center transition-all active:scale-95"
                >
                  <Share2 className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={() => onOpenDonate(currentTrack)}
                  aria-label="Донат автору"
                  title="Донат Звёздами Telegram"
                  className="w-10 h-10 rounded-full bg-white/[0.08] hover:bg-white/[0.16] border border-white/15 text-amber-300 flex items-center justify-center transition-all active:scale-95"
                >
                  <Sparkles className="w-4 h-4" />
                </button>
              </>
            )}

            <div
              ref={volumeWrapRef}
              className="relative flex items-center"
              onWheel={(e) => {
                e.preventDefault();
                stepVolume(e.deltaY < 0 ? 0.05 : -0.05);
              }}
            >
              <AnimatePresence>
                {volumeOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: 8, scale: 0.96 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 6, scale: 0.96 }}
                    transition={{ duration: 0.16 }}
                    className="font-dela absolute bottom-full right-0 mb-3 z-30 flex items-center gap-2 px-3 py-2 rounded-2xl bg-black/95 border border-white/15 backdrop-blur-xl shadow-2xl"
                  >
                    <button
                      type="button"
                      onClick={() => onVolumeChange(volume > 0 ? 0 : lastNonZeroVolumeRef.current || 0.85)}
                      aria-label={volume === 0 ? 'Включить звук' : 'Выключить звук'}
                      title={volume === 0 ? 'Включить звук' : 'Выключить звук'}
                      className="w-7 h-7 rounded-full hover:bg-white/10 text-zinc-300 hover:text-white flex items-center justify-center transition-colors shrink-0"
                    >
                      <VolumeIcon className="w-3.5 h-3.5" />
                    </button>

                    <button
                      type="button"
                      onClick={() => stepVolume(-0.1)}
                      aria-label="Убавить громкость"
                      title="Убавить"
                      className="w-7 h-7 rounded-full bg-white/[0.06] hover:bg-white/15 text-zinc-200 flex items-center justify-center transition-colors shrink-0"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>

                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.02}
                      value={volume}
                      onChange={(e) => onVolumeChange(Number(e.target.value))}
                      aria-label="Громкость воспроизведения"
                      className="monq-range w-24 h-1 bg-white/25 rounded-full"
                    />

                    <button
                      type="button"
                      onClick={() => stepVolume(0.1)}
                      aria-label="Прибавить громкость"
                      title="Прибавить"
                      className="w-7 h-7 rounded-full bg-white/[0.06] hover:bg-white/15 text-zinc-200 flex items-center justify-center transition-colors shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>

                    <span className="font-mono-nums text-[11px] text-zinc-300 w-9 text-right shrink-0">
                      {Math.round(volume * 100)}%
                    </span>
                  </motion.div>
                )}
              </AnimatePresence>

              <button
                type="button"
                onClick={() => {
                  setFxOpen(false);
                  setVolumeOpen((prev) => !prev);
                }}
                aria-label={`Громкость: ${Math.round(volume * 100)}%`}
                title={`Громкость: ${Math.round(volume * 100)}% (клик или колёсико)`}
                className={`w-10 h-10 rounded-full border flex items-center justify-center transition-all active:scale-95 ${
                  volumeOpen
                    ? 'bg-white text-zinc-950 border-white'
                    : 'bg-white/[0.08] hover:bg-white/[0.16] border-white/15 text-white'
                }`}
              >
                <VolumeIcon className="w-4 h-4" />
              </button>
            </div>

            <div ref={fxWrapRef} className="relative flex items-center">
              <AnimatePresence>
                {fxOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: 8, scale: 0.96 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 6, scale: 0.96 }}
                    transition={{ duration: 0.16 }}
                    className="absolute bottom-full right-0 mb-3 z-30 w-72 p-4 rounded-2xl bg-black/95 border border-white/15 backdrop-blur-xl shadow-2xl"
                  >
                    <CrossfadePanel
                      crossfadeSec={crossfadeSec}
                      onChangeCrossfade={onChangeCrossfade}
                    />
                  </motion.div>
                )}
              </AnimatePresence>

              <button
                type="button"
                onClick={() => {
                  setVolumeOpen(false);
                  setTuneOpen(false);
                  setFxOpen((prev) => !prev);
                }}
                aria-label="Кроссфейд треков"
                title="Кроссфейд треков"
                className={`relative w-10 h-10 rounded-full border flex items-center justify-center transition-all active:scale-95 ${
                  fxOpen
                    ? 'bg-white text-zinc-950 border-white'
                    : 'bg-white/[0.08] hover:bg-white/[0.16] border-white/15 text-white'
                }`}
              >
                <AudioWaveform className="w-4 h-4" />
                {crossfadeSec > 0 && !fxOpen && (
                  <span className="absolute top-2 right-2 w-1.5 h-1.5 rounded-full bg-sky-400" />
                )}
              </button>
            </div>

            {onUpdateWaveSettings && (
              <div ref={tuneWrapRef} className="relative flex items-center">
                <AnimatePresence>
                  {tuneOpen && (
                    <motion.div
                      initial={{ opacity: 0, y: 8, scale: 0.96 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 6, scale: 0.96 }}
                      transition={{ duration: 0.16 }}
                      className="font-dela absolute bottom-full right-0 mb-3 z-30 w-80 p-4 rounded-2xl bg-black/95 border border-white/15 backdrop-blur-xl shadow-2xl"
                    >
                      <WaveTunePanel
                        waveSettings={waveSettings}
                        onUpdateWaveSettings={onUpdateWaveSettings}
                        onRefreshWave={onRefreshWave}
                        waveLoading={waveLoading}
                      />
                    </motion.div>
                  )}
                </AnimatePresence>

                <button
                  type="button"
                  onClick={() => {
                    setVolumeOpen(false);
                    setFxOpen(false);
                    setTuneOpen((prev) => !prev);
                  }}
                  aria-label="Настройка волны"
                  title="Настройка волны по вкусу"
                  className={`relative w-10 h-10 rounded-full border flex items-center justify-center transition-all active:scale-95 ${
                    tuneOpen
                      ? 'bg-white text-zinc-950 border-white'
                      : 'bg-white/[0.08] hover:bg-white/[0.16] border-white/15 text-white'
                  }`}
                >
                  <SlidersHorizontal className="w-4 h-4" />
                  {isWaveCustomized && !tuneOpen && (
                    <span className="absolute top-2 right-2 w-1.5 h-1.5 rounded-full bg-sky-400" />
                  )}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
