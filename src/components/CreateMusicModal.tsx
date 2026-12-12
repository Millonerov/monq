import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  FileAudio,
  ImagePlus,
  Layers,
  ListMusic,
  Loader2,
  Pause,
  Play,
  Search,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import {
  ACCENT_THEMES,
  AccentPreset,
  COVER_PRESETS,
  Playlist,
  Track,
  TrackSourceType,
  VALIDATION_LIMITS,
} from '../types';
import { compressImageFileToDataUrl, parseJsonSafe } from '../utils/api';

export type TrackCreateInput = Omit<
  Track,
  'id' | 'ownerUid' | 'creatorTelegram' | 'playsCount' | 'createdAt' | 'updatedAt'
>;

export interface BulkImportOptions {
  targetPlaylistId: string;
  newPlaylistTitle: string;
  coverUrl: string;
  isPublic: boolean;
}

interface SearchTrackCandidate {
  id: string;
  title: string;
  artist: string;
  durationSec: number;
  coverUrl?: string;
  audioUrl: string;
  sourceType: TrackSourceType;
  genre?: string;
  mood?: string;
  bpm?: number;
}

interface BulkTrackDraft {
  uid: string;
  selected: boolean;
  title: string;
  artist: string;
  durationSec: number;
  sourceType: TrackSourceType;
  youtubeId?: string;
  coverUrl?: string;
  audioUrl?: string;
  fallbackAudioUrl?: string;
  trackUrl?: string;
  genre: string;
  mood: string;
  bpm: number;
  status: 'pending' | 'resolving' | 'ready' | 'failed';
}

interface CreateMusicModalProps {
  isOpen: boolean;
  onClose: () => void;
  userPlaylists: Playlist[];
  accentPreset: AccentPreset;
  isAuthenticated: boolean;
  onRequireAuth: () => void;
  onCreateTrack: (trackInput: TrackCreateInput, targetPlaylistId: string) => Promise<void>;
  onBulkImportTracks?: (
    tracksInput: TrackCreateInput[],
    options: BulkImportOptions
  ) => Promise<{ importedCount: number; playlistTitle?: string }>;
}

const PLATFORM_LABELS: Record<string, string> = {
  youtube: 'YouTube',
  spotify: 'Spotify',
  soundcloud: 'SoundCloud',
  yandex: 'Яндекс Музыка',
  catalog: 'Каталог Monq',
  text: 'Текстовый список',
};

function formatDurationCompact(sec?: number): string {
  const s = Math.max(0, Math.round(sec || 0));
  if (!s) return '0:00';
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

export function CreateMusicModal({
  isOpen,
  onClose,
  userPlaylists,
  accentPreset,
  isAuthenticated,
  onRequireAuth,
  onCreateTrack,
  onBulkImportTracks,
}: CreateMusicModalProps) {
  const [mode, setMode] = useState<'link' | 'file' | 'bulk'>('link');
  const [title, setTitle] = useState('');
  const [artist, setArtist] = useState('');
  const [inferredGenre, setInferredGenre] = useState<string>('Electronic');
  const [inferredMood, setInferredMood] = useState<string>('Ночной драйв');
  const [inferredBpm, setInferredBpm] = useState(122);
  const [durationSec, setDurationSec] = useState(180);
  const [coverUrl, setCoverUrl] = useState<string>('');
  const [audioUrl, setAudioUrl] = useState('');
  const [importQueryOrUrl, setImportQueryOrUrl] = useState('');
  const [youtubeId, setYoutubeId] = useState('');
  const [sourceType, setSourceType] = useState<TrackSourceType>('soundcloud');
  const [importedPlatform, setImportedPlatform] = useState<string>('');
  const [needsAudioResolve, setNeedsAudioResolve] = useState(false);
  const [isPublic, setIsPublic] = useState(true);
  const [targetPlaylistId, setTargetPlaylistId] = useState('');

  // Search results & inline preview state
  const [searchResults, setSearchResults] = useState<SearchTrackCandidate[]>([]);
  const [searchingTracks, setSearchingTracks] = useState(false);
  const [lastSearchedQuery, setLastSearchedQuery] = useState('');
  const [previewPlayingId, setPreviewPlayingId] = useState<string | null>(null);
  const [previewLoadingId, setPreviewLoadingId] = useState<string | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const previewReqTokenRef = useRef(0);
  const searchCacheRef = useRef<Map<string, SearchTrackCandidate[]>>(new Map());
  const searchAbortRef = useRef<AbortController | null>(null);
  const debounceTimerRef = useRef<number | null>(null);
  const skipNextDebounceRef = useRef(false);

  // Bulk import state
  const [bulkSourceMode, setBulkSourceMode] = useState<'url' | 'text'>('url');
  const [bulkUrl, setBulkUrl] = useState('');
  const [bulkText, setBulkText] = useState('');
  const [bulkItems, setBulkItems] = useState<BulkTrackDraft[]>([]);
  const [bulkPlaylistTitle, setBulkPlaylistTitle] = useState('');
  const [bulkTargetPlaylistId, setBulkTargetPlaylistId] = useState('');
  const [bulkIsPublic, setBulkIsPublic] = useState(false);
  const [bulkOverrideCovers, setBulkOverrideCovers] = useState(false);
  const [bulkParsing, setBulkParsing] = useState(false);
  const [bulkRunning, setBulkRunning] = useState(false);
  const [bulkProgress, setBulkProgress] = useState({ done: 0, total: 0, ready: 0 });
  const [bulkStatusNote, setBulkStatusNote] = useState('');

  const [uploadingAudio, setUploadingAudio] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [importingLink, setImportingLink] = useState(false);
  const [resolvingAudio, setResolvingAudio] = useState(false);
  const [saving, setSaving] = useState(false);
  const [statusNote, setStatusNote] = useState('');
  const [error, setError] = useState('');

  const stopPreview = () => {
    previewReqTokenRef.current += 1;
    const audio = previewAudioRef.current;
    if (audio) {
      audio.onended = null;
      audio.onerror = null;
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
    }
    setPreviewPlayingId(null);
    setPreviewLoadingId(null);
  };

  const cancelActiveSearch = () => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    if (searchAbortRef.current) {
      searchAbortRef.current.abort();
      searchAbortRef.current = null;
    }
  };

  const runTrackSearch = async (queryText: string, forceRefresh = false) => {
    const raw = queryText.trim();
    if (raw.length < 2 || /^https?:\/\//i.test(raw)) return;

    const cacheKey = raw.toLowerCase();
    if (!forceRefresh) {
      const cached = searchCacheRef.current.get(cacheKey);
      if (cached) {
        cancelActiveSearch();
        setSearchingTracks(false);
        setError('');
        setSearchResults(cached);
        setLastSearchedQuery(raw);
        if (cached.length === 0) {
          setStatusNote('Ничего не найдено по этому запросу. Попробуйте указать исполнителя и название.');
        } else {
          setStatusNote('');
        }
        return;
      }
    }

    if (searchAbortRef.current) {
      searchAbortRef.current.abort();
    }
    const controller = new AbortController();
    searchAbortRef.current = controller;

    setSearchingTracks(true);
    setError('');
    try {
      const resp = await fetch('/api/search-tracks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: raw }),
        signal: controller.signal,
      });
      const parsed = await parseJsonSafe<{
        items?: SearchTrackCandidate[];
      }>(resp, 'Не удалось выполнить поиск треков');

      if (controller.signal.aborted) return;

      if (!parsed.ok || !parsed.data || !Array.isArray(parsed.data.items)) {
        throw new Error(parsed.errorMessage || 'Не удалось выполнить поиск треков');
      }

      const items = parsed.data.items;
      if (items.length > 0) {
        if (searchCacheRef.current.size >= 80) {
          const oldest = searchCacheRef.current.keys().next().value;
          if (oldest) searchCacheRef.current.delete(oldest);
        }
        searchCacheRef.current.set(cacheKey, items);
      }

      setSearchResults(items);
      setLastSearchedQuery(raw);
      items.slice(0, 2).forEach((cand) => {
        if (cand.audioUrl?.startsWith('/api/stream-')) {
          const sep = cand.audioUrl.includes('?') ? '&' : '?';
          fetch(`${cand.audioUrl}${sep}warm=1`).catch(() => {});
        }
      });
      if (items.length === 0) {
        setStatusNote('Ничего не найдено по этому запросу. Попробуйте указать исполнителя и название.');
      } else {
        setStatusNote('');
      }
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError' || controller.signal.aborted) {
        return;
      }
      setSearchResults([]);
      setLastSearchedQuery('');
      setError(err instanceof Error ? err.message : 'Ошибка поиска треков');
    } finally {
      if (searchAbortRef.current === controller) {
        searchAbortRef.current = null;
        setSearchingTracks(false);
      }
    }
  };

  useEffect(() => {
    if (!isOpen) {
      stopPreview();
      cancelActiveSearch();
      setSearchingTracks(false);
    }
  }, [isOpen]);

  useEffect(() => {
    return () => {
      stopPreview();
      cancelActiveSearch();
    };
  }, []);

  useEffect(() => {
    if (!isOpen || mode !== 'link') return;

    const raw = importQueryOrUrl.trim();
    if (/^https?:\/\//i.test(raw)) {
      cancelActiveSearch();
      setSearchingTracks(false);
      return;
    }

    if (raw.length < 2) {
      cancelActiveSearch();
      setSearchingTracks(false);
      setSearchResults([]);
      setLastSearchedQuery('');
      return;
    }

    if (skipNextDebounceRef.current) {
      skipNextDebounceRef.current = false;
      return;
    }

    const cached = searchCacheRef.current.get(raw.toLowerCase());
    if (cached) {
      cancelActiveSearch();
      setSearchingTracks(false);
      setError('');
      setSearchResults(cached);
      setLastSearchedQuery(raw);
      return;
    }

    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
    }
    debounceTimerRef.current = window.setTimeout(() => {
      debounceTimerRef.current = null;
      void runTrackSearch(raw);
    }, 260);

    return () => {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
    };
  }, [importQueryOrUrl, mode, isOpen]);

  if (!isOpen) return null;
  const accent = ACCENT_THEMES[accentPreset];

  const isUrlInput = /^https?:\/\//i.test(importQueryOrUrl.trim());

  const togglePreviewTrack = async (cand: SearchTrackCandidate) => {
    if (previewPlayingId === cand.id || previewLoadingId === cand.id) {
      stopPreview();
      return;
    }

    stopPreview();
    const token = previewReqTokenRef.current;
    setError('');
    setPreviewLoadingId(cand.id);
    try {
      let audio = previewAudioRef.current;
      if (!audio) {
        audio = new Audio();
        audio.preload = 'auto';
        previewAudioRef.current = audio;
      }
      const resolvedSrc = new URL(cand.audioUrl, window.location.origin).href;
      audio.src = resolvedSrc;
      audio.volume = 0.8;
      audio.onended = () => {
        if (previewReqTokenRef.current !== token) return;
        setPreviewPlayingId(null);
      };
      audio.onerror = () => {
        if (previewReqTokenRef.current !== token) return;
        setPreviewPlayingId(null);
        setPreviewLoadingId(null);
        setError('Не удалось воспроизвести предпрослушивание этого варианта. Попробуйте другой трек.');
      };
      await audio.play();
      if (previewReqTokenRef.current !== token) return;
      setPreviewPlayingId(cand.id);
    } catch (err) {
      if (previewReqTokenRef.current !== token) return;
      if ((err as { name?: string })?.name === 'AbortError') return;
      setError('Не удалось воспроизвести предпрослушивание этого варианта. Попробуйте другой трек.');
      setPreviewPlayingId(null);
    } finally {
      if (previewReqTokenRef.current === token) {
        setPreviewLoadingId(null);
      }
    }
  };

  const selectSearchCandidate = (cand: SearchTrackCandidate) => {
    stopPreview();
    setTitle(String(cand.title).slice(0, VALIDATION_LIMITS.TITLE_MAX));
    setArtist(String(cand.artist).slice(0, VALIDATION_LIMITS.TITLE_MAX));
    setDurationSec(Math.max(10, Math.min(7200, cand.durationSec || 180)));
    setAudioUrl(cand.audioUrl);
    if (cand.coverUrl) {
      setCoverUrl(cand.coverUrl);
    }
    if (cand.genre) setInferredGenre(cand.genre);
    if (cand.mood) setInferredMood(cand.mood);
    if (cand.bpm) setInferredBpm(cand.bpm);
    setSourceType(cand.sourceType || 'soundcloud');
    setImportedPlatform(cand.sourceType || 'soundcloud');
    setNeedsAudioResolve(false);
    setYoutubeId('');
    setError('');
    setStatusNote(
      `Выбран трек «${cand.title}» (${formatDurationCompact(cand.durationSec)}) · обложка и полный аудиопоток подключены.`
    );
  };

  const handleAudioFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    stopPreview();
    setError('');
    setUploadingAudio(true);

    try {
      const objUrl = URL.createObjectURL(file);
      const probe = new Audio(objUrl);
      probe.addEventListener('loadedmetadata', () => {
        if (Number.isFinite(probe.duration) && probe.duration > 1) {
          setDurationSec(Math.min(7200, Math.round(probe.duration)));
        }
        URL.revokeObjectURL(objUrl);
      });

      const formData = new FormData();
      formData.append('audio', file);
      const resp = await fetch('/api/upload-audio', { method: 'POST', body: formData });
      const parsed = await parseJsonSafe<{ audioUrl?: string }>(resp, 'Не удалось загрузить аудиофайл');
      if (!parsed.ok || !parsed.data?.audioUrl) {
        throw new Error(parsed.errorMessage || 'Не удалось загрузить аудиофайл');
      }

      setAudioUrl(parsed.data.audioUrl);
      setSourceType('upload');
      setNeedsAudioResolve(false);
      if (!title) {
        const cleanName = file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ');
        setTitle(cleanName.slice(0, VALIDATION_LIMITS.TITLE_MAX));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка загрузки аудио');
    } finally {
      setUploadingAudio(false);
    }
  };

  const handleCoverUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setUploadingCover(true);
    try {
      const formData = new FormData();
      formData.append('image', file);
      const resp = await fetch('/api/upload-image', { method: 'POST', body: formData });
      const parsed = await parseJsonSafe<{ imageUrl?: string }>(resp, 'Не удалось загрузить обложку');
      if (parsed.ok && parsed.data?.imageUrl) {
        setCoverUrl(parsed.data.imageUrl);
      } else {
        const compact = await compressImageFileToDataUrl(file);
        setCoverUrl(compact);
      }
    } catch (err) {
      try {
        const compact = await compressImageFileToDataUrl(file);
        setCoverUrl(compact);
      } catch {
        setError(err instanceof Error ? err.message : 'Ошибка загрузки обложки');
      }
    } finally {
      setUploadingCover(false);
    }
  };

  const handleSearchOrLinkAction = async () => {
    const raw = importQueryOrUrl.trim();
    if (!raw) {
      setError('Введите название трека для поиска или вставьте ссылку из Яндекс Музыки, Spotify, SoundCloud, YouTube');
      return;
    }

    stopPreview();
    setError('');
    setStatusNote('');

    if (!/^https?:\/\//i.test(raw)) {
      if (raw.length < 2) {
        setError('Введите минимум 2 символа для поиска трека или артиста');
        return;
      }
      skipNextDebounceRef.current = true;
      cancelActiveSearch();
      await runTrackSearch(raw, lastSearchedQuery.toLowerCase() === raw.toLowerCase());
      return;
    }

    // Direct URL import mode
    cancelActiveSearch();
    setImportingLink(true);
    setNeedsAudioResolve(false);
    setSearchResults([]);

    try {
      const resp = await fetch('/api/import-track', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: raw }),
      });
      const parsed = await parseJsonSafe<{
        platform?: string;
        sourceType?: TrackSourceType;
        title?: string;
        artist?: string;
        genre?: string;
        mood?: string;
        bpm?: number;
        durationSec?: number;
        videoId?: string;
        coverUrl?: string;
        audioUrl?: string;
        needsManualMeta?: boolean;
      }>(resp, 'Не удалось импортировать трек по ссылке');
      if (!parsed.ok || !parsed.data) {
        throw new Error(parsed.errorMessage || 'Не удалось импортировать трек по ссылке');
      }
      const data = parsed.data;

      const platform = String(data.platform || data.sourceType || 'youtube');
      const platformName = PLATFORM_LABELS[platform] || 'Сервис';
      setImportedPlatform(platform);
      setSourceType((data.sourceType as TrackSourceType) || 'youtube');

      if (data.title) setTitle(String(data.title).slice(0, VALIDATION_LIMITS.TITLE_MAX));
      if (data.artist) setArtist(String(data.artist).slice(0, VALIDATION_LIMITS.TITLE_MAX));
      if (data.genre) setInferredGenre(data.genre);
      if (data.mood) setInferredMood(data.mood);
      if (data.bpm) setInferredBpm(data.bpm);
      if (data.durationSec) setDurationSec(data.durationSec);
      if (data.coverUrl) setCoverUrl(data.coverUrl);
      setYoutubeId(data.videoId || '');

      if (data.audioUrl) {
        setAudioUrl(data.audioUrl);
        setNeedsAudioResolve(false);
        setStatusNote(
          `${platformName}: полный поток (${formatDurationCompact(data.durationSec)}) и обложка подключены.`
        );
      } else {
        setAudioUrl('');
        setNeedsAudioResolve(true);
        setStatusNote(
          data.needsManualMeta
            ? `${platformName}: укажите название трека и исполнителя ниже и нажмите «Найти аудио».`
            : `${platformName}: метаданные загружены. Нажмите «Найти аудио» для подключения полного потока.`
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка импорта трека');
    } finally {
      setImportingLink(false);
    }
  };

  const handleResolveAudio = async () => {
    if (!title.trim()) {
      setError('Укажите название трека, чтобы найти аудиопоток');
      return;
    }
    setError('');
    setResolvingAudio(true);
    try {
      const resp = await fetch('/api/resolve-audio', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: title.trim(),
          artist: artist.trim(),
        }),
      });
      const parsed = await parseJsonSafe<{
        audioUrl?: string;
        coverUrl?: string;
        durationSec?: number;
        genre?: string;
        mood?: string;
        bpm?: number;
      }>(resp, 'Не удалось найти аудиопоток');
      const data = parsed.data;
      if (!parsed.ok || !data?.audioUrl) {
        throw new Error(parsed.errorMessage || 'Не удалось найти аудиопоток');
      }

      setAudioUrl(data.audioUrl);
      if (data.durationSec) setDurationSec(data.durationSec);
      if (data.coverUrl && !coverUrl) setCoverUrl(data.coverUrl);
      if (data.genre) setInferredGenre(data.genre);
      if (data.mood) setInferredMood(data.mood);
      if (data.bpm) setInferredBpm(data.bpm);
      setNeedsAudioResolve(false);
      setStatusNote(
        `Полный аудиопоток найден (${formatDurationCompact(data.durationSec)}) и готов к сохранению.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось найти аудиопоток');
    } finally {
      setResolvingAudio(false);
    }
  };

  const handleBulkParse = async () => {
    if (bulkSourceMode === 'url' && !bulkUrl.trim()) {
      setError('Вставьте ссылку на плейлист YouTube, Spotify, SoundCloud или Яндекс Музыки');
      return;
    }
    if (bulkSourceMode === 'text' && !bulkText.trim()) {
      setError('Вставьте список треков построчно (например: Исполнитель — Название)');
      return;
    }

    setError('');
    setBulkStatusNote('');
    setBulkParsing(true);
    try {
      const resp = await fetch('/api/import-playlist-parse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          bulkSourceMode === 'url'
            ? { mode: 'url', url: bulkUrl.trim() }
            : { mode: 'text', text: bulkText }
        ),
      });
      const parsed = await parseJsonSafe<{
        playlistTitle?: string;
        platform?: string;
        items?: Array<Omit<BulkTrackDraft, 'uid' | 'selected' | 'status'>>;
      }>(resp, 'Не удалось разобрать плейлист');
      const data = parsed.data;
      const rawItems = data?.items;
      if (!parsed.ok || !data || !Array.isArray(rawItems)) {
        throw new Error(parsed.errorMessage || 'Не удалось разобрать плейлист');
      }

      const drafts: BulkTrackDraft[] = rawItems.map((item, idx) => ({
        ...item,
        uid: `blk_${Date.now()}_${idx}`,
        selected: true,
        status: item.audioUrl ? 'ready' : 'pending',
      }));
      setBulkItems(drafts);
      if (data.playlistTitle) {
        setBulkPlaylistTitle(data.playlistTitle.slice(0, 120));
      }
      const platformLabel = PLATFORM_LABELS[data.platform || ''] || 'Подборка';
      setBulkStatusNote(
        `${platformLabel}: найдено ${drafts.length} трек(ов). Полные версии и обложки подтянутся автоматически для каждого трека.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка разбора плейлиста');
    } finally {
      setBulkParsing(false);
    }
  };

  const handleBulkSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAuthenticated) {
      onRequireAuth();
      return;
    }
    const selected = bulkItems.filter((item) => item.selected);
    if (selected.length === 0) {
      setError('Сначала загрузите список и отметьте хотя бы один трек');
      return;
    }
    if (!bulkTargetPlaylistId && !bulkPlaylistTitle.trim()) {
      setError('Укажите название нового плейлиста или выберите существующий');
      return;
    }
    if (!onBulkImportTracks) return;

    setError('');
    setBulkRunning(true);
    setBulkProgress({ done: 0, total: selected.length, ready: 0 });
    setBulkStatusNote('Подключаем полные аудиопотоки и индивидуальные обложки для каждого трека...');

    const resolvedTracks: Array<{ index: number; track: TrackCreateInput }> = [];
    const resultsByUid = new Map<string, BulkTrackDraft['status']>();
    let doneCount = 0;
    let readyCount = 0;

    const processOne = async (item: BulkTrackDraft, index: number) => {
      setBulkItems((prev) =>
        prev.map((x) => (x.uid === item.uid ? { ...x, status: 'resolving' } : x))
      );

      let finalAudioUrl = item.audioUrl || '';
      let finalTitle = item.title;
      let finalArtist = item.artist;
      let finalDuration = item.durationSec || 180;
      let finalCoverUrl = item.coverUrl || '';
      let finalGenre = item.genre || 'Electronic';
      let finalMood = item.mood || 'Ночной драйв';
      let finalBpm = item.bpm || 122;
      let finalYoutubeId = item.youtubeId;
      let finalSourceType: TrackSourceType = item.sourceType || 'catalog';

      try {
        if (!finalAudioUrl && item.trackUrl) {
          const impResp = await fetch('/api/import-track', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ url: item.trackUrl }),
          });
          const impParsed = await parseJsonSafe<{
            title?: string;
            artist?: string;
            durationSec?: number;
            coverUrl?: string;
            genre?: string;
            mood?: string;
            bpm?: number;
            videoId?: string;
            sourceType?: TrackSourceType;
            audioUrl?: string;
          }>(impResp);
          if (impParsed.ok && impParsed.data) {
            const impData = impParsed.data;
            if (impData.title) finalTitle = String(impData.title).slice(0, VALIDATION_LIMITS.TITLE_MAX);
            if (impData.artist) finalArtist = String(impData.artist).slice(0, VALIDATION_LIMITS.TITLE_MAX);
            if (impData.durationSec) finalDuration = Number(impData.durationSec) || finalDuration;
            if (impData.coverUrl && !finalCoverUrl) finalCoverUrl = impData.coverUrl;
            if (impData.genre) finalGenre = impData.genre;
            if (impData.mood) finalMood = impData.mood;
            if (impData.bpm) finalBpm = Number(impData.bpm) || finalBpm;
            if (impData.videoId) finalYoutubeId = impData.videoId;
            if (impData.sourceType) finalSourceType = impData.sourceType;
            if (impData.audioUrl) finalAudioUrl = impData.audioUrl;
          }
        }

        if ((!finalAudioUrl || !finalCoverUrl) && finalTitle) {
          const cleanArtist = finalArtist === 'Monq Import' ? '' : finalArtist;
          const resResp = await fetch('/api/resolve-audio', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ title: finalTitle, artist: cleanArtist }),
          });
          const resParsed = await parseJsonSafe<{
            audioUrl?: string;
            coverUrl?: string;
            durationSec?: number;
            genre?: string;
            mood?: string;
            bpm?: number;
          }>(resResp);
          if (resParsed.ok && resParsed.data) {
            const resData = resParsed.data;
            if (!finalAudioUrl && resData.audioUrl) {
              finalAudioUrl = resData.audioUrl;
              if (resData.durationSec) finalDuration = Number(resData.durationSec) || finalDuration;
            }
            if (!finalCoverUrl && resData.coverUrl) {
              finalCoverUrl = resData.coverUrl;
            }
            if (resData.genre) finalGenre = resData.genre;
            if (resData.mood) finalMood = resData.mood;
            if (resData.bpm) finalBpm = Number(resData.bpm) || finalBpm;
          }
        }

        if (!finalAudioUrl && item.fallbackAudioUrl) {
          finalAudioUrl = item.fallbackAudioUrl;
        }
      } catch {
        // Non-fatal: mark failed below if audio still missing
      }

      const resolvedCover =
        bulkOverrideCovers && coverUrl
          ? coverUrl
          : finalCoverUrl || coverUrl || COVER_PRESETS[index % COVER_PRESETS.length];

      doneCount += 1;
      if (finalAudioUrl) {
        readyCount += 1;
        resultsByUid.set(item.uid, 'ready');
        resolvedTracks.push({
          index,
          track: {
            title: finalTitle.trim().slice(0, VALIDATION_LIMITS.TITLE_MAX) || 'Без названия',
            artist: finalArtist.trim().slice(0, VALIDATION_LIMITS.TITLE_MAX) || 'Исполнитель',
            genre: String(finalGenre).slice(0, 50) || 'Electronic',
            mood: String(finalMood).slice(0, 50) || 'Ночной драйв',
            bpm: Math.max(40, Math.min(240, Number(finalBpm) || 122)),
            durationSec: Math.max(10, Math.min(7200, Number(finalDuration) || 180)),
            coverUrl: resolvedCover,
            audioUrl: finalAudioUrl,
            sourceType: finalSourceType,
            ...(finalYoutubeId ? { youtubeId: finalYoutubeId } : {}),
            isPublic: bulkIsPublic,
          },
        });
      } else {
        resultsByUid.set(item.uid, 'failed');
      }

      setBulkProgress({ done: doneCount, total: selected.length, ready: readyCount });
      setBulkItems((prev) =>
        prev.map((x) =>
          x.uid === item.uid
            ? {
                ...x,
                coverUrl: resolvedCover,
                durationSec: finalDuration,
                status: resultsByUid.get(item.uid) || 'failed',
              }
            : x
        )
      );
    };

    try {
      const BATCH_SIZE = 3;
      for (let i = 0; i < selected.length; i += BATCH_SIZE) {
        const slice = selected.slice(i, i + BATCH_SIZE);
        await Promise.all(slice.map((item, offset) => processOne(item, i + offset)));
      }

      if (resolvedTracks.length === 0) {
        setError('Не удалось найти аудиопотоки ни для одного трека. Проверьте названия или ссылки.');
        setBulkRunning(false);
        return;
      }

      const orderedTracks = resolvedTracks
        .sort((a, b) => a.index - b.index)
        .map((entry) => entry.track);

      const playlistCover =
        coverUrl ||
        orderedTracks.find((t) => t.coverUrl)?.coverUrl ||
        COVER_PRESETS[0];

      setBulkStatusNote(`Сохраняем ${orderedTracks.length} трек(ов) в базу Monq...`);
      await onBulkImportTracks(orderedTracks, {
        targetPlaylistId: bulkTargetPlaylistId,
        newPlaylistTitle: bulkPlaylistTitle.trim().slice(0, 120) || 'Моя библиотека',
        coverUrl: playlistCover,
        isPublic: bulkIsPublic,
      });

      setBulkItems([]);
      setBulkUrl('');
      setBulkText('');
      setBulkPlaylistTitle('');
      setBulkStatusNote('');
      setCoverUrl('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка сохранения библиотеки');
    } finally {
      setBulkRunning(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    if (mode === 'bulk') {
      await handleBulkSubmit(e);
      return;
    }
    e.preventDefault();
    stopPreview();
    if (!isAuthenticated) {
      onRequireAuth();
      return;
    }
    if (!title.trim() || !artist.trim()) {
      setError('Укажите название трека и исполнителя');
      return;
    }
    if (!audioUrl) {
      setError(
        mode === 'file'
          ? 'Сначала загрузите аудиофайл'
          : needsAudioResolve
            ? 'Нажмите «Найти аудио», чтобы подключить поток'
            : 'Сначала найдите трек по названию или вставьте ссылку'
      );
      return;
    }

    const finalSingleCover = coverUrl || COVER_PRESETS[0];

    setError('');
    setSaving(true);
    try {
      await onCreateTrack(
        {
          title: title.trim().slice(0, VALIDATION_LIMITS.TITLE_MAX),
          artist: artist.trim().slice(0, VALIDATION_LIMITS.TITLE_MAX),
          genre: inferredGenre || 'Electronic',
          mood: inferredMood || 'Ночной драйв',
          bpm: Math.max(40, Math.min(240, Number(inferredBpm) || 122)),
          durationSec: Math.max(10, Math.min(7200, Number(durationSec) || 180)),
          coverUrl: finalSingleCover,
          audioUrl,
          sourceType,
          ...(youtubeId ? { youtubeId } : {}),
          isPublic,
        },
        targetPlaylistId
      );
      setTitle('');
      setArtist('');
      setCoverUrl('');
      setAudioUrl('');
      setImportQueryOrUrl('');
      setSearchResults([]);
      setYoutubeId('');
      setImportedPlatform('');
      setNeedsAudioResolve(false);
      setStatusNote('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка сохранения трека');
    } finally {
      setSaving(false);
    }
  };

  const selectedBulkCount = bulkItems.filter((i) => i.selected).length;

  return (
    <div className="font-dela fixed inset-0 z-50 flex items-stretch sm:items-center justify-center bg-black sm:bg-black/85 sm:backdrop-blur-sm p-0 sm:p-4">
      <div className="w-full h-[100dvh] sm:h-auto sm:max-h-[92vh] sm:max-w-xl bg-black border-0 sm:border sm:border-white/10 rounded-none sm:rounded-2xl flex flex-col overflow-hidden">
        <div className="shrink-0 flex items-center justify-between px-4 sm:px-6 py-4 border-b border-white/10 bg-black">
          <h2 className="text-lg font-normal text-zinc-100">Создать музыку</h2>
          <button
            type="button"
            disabled={bulkRunning || saving}
            onClick={() => {
              stopPreview();
              onClose();
            }}
            aria-label="Закрыть окно"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-zinc-400 hover:text-zinc-100 transition-colors disabled:opacity-40"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form
          id="create-music-form"
          onSubmit={handleSubmit}
          className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-5 space-y-5"
        >
          {/* 3-Mode Segmented Control */}
          <div className="grid grid-cols-3 gap-1 p-1 bg-[#0a0a0a] border border-white/10 rounded-xl">
            <button
              type="button"
              disabled={bulkRunning}
              onClick={() => {
                stopPreview();
                setMode('link');
                setError('');
              }}
              className={`min-w-0 flex items-center justify-center gap-1.5 py-2.5 px-2 rounded-lg text-[11px] sm:text-xs transition-colors overflow-hidden ${
                mode === 'link' ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Search className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Поиск / Ссылка</span>
            </button>
            <button
              type="button"
              disabled={bulkRunning}
              onClick={() => {
                stopPreview();
                setMode('file');
                setError('');
              }}
              className={`min-w-0 flex items-center justify-center gap-1.5 py-2.5 px-2 rounded-lg text-[11px] sm:text-xs transition-colors overflow-hidden ${
                mode === 'file' ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <FileAudio className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Файл</span>
            </button>
            <button
              type="button"
              disabled={bulkRunning}
              onClick={() => {
                stopPreview();
                setMode('bulk');
                setError('');
              }}
              className={`min-w-0 flex items-center justify-center gap-1.5 py-2.5 px-2 rounded-lg text-[11px] sm:text-xs transition-colors overflow-hidden ${
                mode === 'bulk' ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Layers className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Массово</span>
            </button>
          </div>

          {mode === 'bulk' ? (
            <div className="space-y-4">
              {/* Sub-mode: Playlist URL vs Text List */}
              <div className="grid grid-cols-2 gap-1.5 p-1 bg-white/[0.03] border border-white/10 rounded-xl">
                <button
                  type="button"
                  disabled={bulkRunning || bulkParsing}
                  onClick={() => {
                    setBulkSourceMode('url');
                    setError('');
                  }}
                  className={`py-2 px-2.5 rounded-lg text-[11px] transition-colors truncate ${
                    bulkSourceMode === 'url'
                      ? 'bg-white/15 text-white'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  Плейлист по ссылке
                </button>
                <button
                  type="button"
                  disabled={bulkRunning || bulkParsing}
                  onClick={() => {
                    setBulkSourceMode('text');
                    setError('');
                  }}
                  className={`py-2 px-2.5 rounded-lg text-[11px] transition-colors truncate ${
                    bulkSourceMode === 'text'
                      ? 'bg-white/15 text-white'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  Списком (текст)
                </button>
              </div>

              {bulkSourceMode === 'url' ? (
                <div className="space-y-2">
                  <p className="text-[11px] text-zinc-400 leading-relaxed">
                    Открытый плейлист YouTube, Spotify, SoundCloud или «Мне нравится» по ссылке из Яндекс Музыки (до 50 полных треков с обложками).
                  </p>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="url"
                      value={bulkUrl}
                      disabled={bulkRunning}
                      onChange={(e) => setBulkUrl(e.target.value)}
                      placeholder="https://music.yandex.ru/playlists/... или spotify/youtube"
                      className="flex-1 min-w-0 bg-[#0a0a0a] border border-white/10 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-sky-400"
                    />
                    <button
                      type="button"
                      onClick={handleBulkParse}
                      disabled={bulkParsing || bulkRunning}
                      className={`px-4 py-2.5 rounded-xl text-xs whitespace-nowrap shrink-0 flex items-center justify-center gap-2 disabled:opacity-60 ${accent.button}`}
                    >
                      {bulkParsing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      Загрузить список
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  <p className="text-[11px] text-zinc-400 leading-relaxed">
                    Вставьте построчно «Исполнитель — Название» или ссылки на треки (до 50 строк). Для каждого трека подтянутся полная версия и обложка.
                  </p>
                  <textarea
                    rows={4}
                    value={bulkText}
                    disabled={bulkRunning}
                    onChange={(e) => setBulkText(e.target.value)}
                    placeholder={'Артём — Ночной проспект\nSaluki — Огней\nhttps://open.spotify.com/track/...'}
                    className="w-full min-w-0 bg-[#0a0a0a] border border-white/10 rounded-xl px-3.5 py-2.5 text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-sky-400 resize-y"
                  />
                  <button
                    type="button"
                    onClick={handleBulkParse}
                    disabled={bulkParsing || bulkRunning}
                    className={`w-full py-2.5 px-4 rounded-xl text-xs flex items-center justify-center gap-2 disabled:opacity-60 ${accent.button}`}
                  >
                    {bulkParsing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    Разобрать список треков
                  </button>
                </div>
              )}

              {bulkStatusNote && (
                <p className="text-xs text-emerald-400 leading-relaxed">{bulkStatusNote}</p>
              )}

              {bulkRunning && bulkProgress.total > 0 && (
                <div className="p-3 rounded-xl bg-sky-500/10 border border-sky-500/25 space-y-2">
                  <div className="flex items-center justify-between text-xs text-zinc-200">
                    <span>Обработано: {bulkProgress.done} / {bulkProgress.total}</span>
                    <span className="text-emerald-400">Готово: {bulkProgress.ready}</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                    <div
                      className="h-full bg-sky-400 transition-all duration-300"
                      style={{
                        width: `${Math.round((bulkProgress.done / Math.max(1, bulkProgress.total)) * 100)}%`,
                      }}
                    />
                  </div>
                </div>
              )}

              {bulkItems.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs text-zinc-400">
                    <span className="flex items-center gap-1.5">
                      <ListMusic className="w-3.5 h-3.5 text-sky-400" />
                      Выбрано {selectedBulkCount} из {bulkItems.length}
                    </span>
                    <button
                      type="button"
                      disabled={bulkRunning}
                      onClick={() => {
                        const allChecked = selectedBulkCount === bulkItems.length;
                        setBulkItems((prev) => prev.map((x) => ({ ...x, selected: !allChecked })));
                      }}
                      className="text-sky-400 hover:text-sky-300"
                    >
                      {selectedBulkCount === bulkItems.length ? 'Снять все' : 'Выбрать все'}
                    </button>
                  </div>

                  <div className="max-h-52 overflow-y-auto rounded-xl border border-white/10 bg-[#0a0a0a] divide-y divide-white/5">
                    {bulkItems.map((item) => (
                      <div
                        key={item.uid}
                        onClick={() => {
                          if (bulkRunning) return;
                          setBulkItems((prev) =>
                            prev.map((x) =>
                              x.uid === item.uid ? { ...x, selected: !x.selected } : x
                            )
                          );
                        }}
                        className="flex items-center gap-2.5 px-3 py-2 text-xs hover:bg-white/[0.04] cursor-pointer"
                      >
                        <button
                          type="button"
                          disabled={bulkRunning}
                          aria-label={item.title}
                          className={`w-4 h-4 rounded flex items-center justify-center shrink-0 border ${
                            item.selected
                              ? 'bg-sky-400 border-sky-400 text-zinc-950'
                              : 'border-white/25 bg-transparent'
                          }`}
                        >
                          {item.selected && <Check className="w-3 h-3" />}
                        </button>
                        {item.coverUrl ? (
                          <img
                            src={item.coverUrl}
                            alt=""
                            className="w-8 h-8 rounded object-cover shrink-0 bg-zinc-900"
                          />
                        ) : (
                          <div className="w-8 h-8 rounded bg-zinc-900 flex items-center justify-center shrink-0 text-zinc-600">
                            <ListMusic className="w-3.5 h-3.5" />
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="text-zinc-100 truncate">{item.title}</p>
                          <p className="text-[10px] text-zinc-500 truncate">
                            {item.artist} · {formatDurationCompact(item.durationSec)}
                          </p>
                        </div>
                        <span className="shrink-0">
                          {item.status === 'resolving' ? (
                            <Loader2 className="w-3.5 h-3.5 text-sky-400 animate-spin" />
                          ) : item.status === 'ready' ? (
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                          ) : item.status === 'failed' ? (
                            <XCircle className="w-3.5 h-3.5 text-rose-400" />
                          ) : (
                            <span className="text-[10px] text-zinc-500">готов</span>
                          )}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Target Playlist & Title */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="min-w-0">
                  <label className="block text-xs text-zinc-400 mb-1.5">Куда сохранить</label>
                  <select
                    value={bulkTargetPlaylistId}
                    disabled={bulkRunning}
                    onChange={(e) => setBulkTargetPlaylistId(e.target.value)}
                    className="w-full bg-[#0a0a0a] border border-white/10 rounded-xl px-3 py-2.5 text-xs sm:text-sm text-zinc-100 focus:outline-none focus:border-sky-400"
                  >
                    <option value="">Создать новый плейлист</option>
                    {userPlaylists.map((pl) => (
                      <option key={pl.id} value={pl.id}>
                        В: {pl.title}
                      </option>
                    ))}
                  </select>
                </div>

                {!bulkTargetPlaylistId && (
                  <div className="min-w-0">
                    <label className="block text-xs text-zinc-400 mb-1.5">Название плейлиста</label>
                    <input
                      type="text"
                      value={bulkPlaylistTitle}
                      disabled={bulkRunning}
                      maxLength={120}
                      onChange={(e) => setBulkPlaylistTitle(e.target.value)}
                      placeholder="Например: Мои любимые"
                      className="w-full bg-[#0a0a0a] border border-white/10 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-zinc-100 focus:outline-none focus:border-sky-400"
                    />
                  </div>
                )}
              </div>
            </div>
          ) : (
            <>
              {mode === 'file' ? (
                <label className="block border border-dashed border-white/15 hover:border-sky-400/60 rounded-xl p-5 text-center cursor-pointer transition-colors bg-[#0a0a0a]">
                  <input
                    type="file"
                    accept="audio/*,.mp3,.wav,.ogg,.m4a,.flac"
                    onChange={handleAudioFileChange}
                    className="sr-only"
                  />
                  {uploadingAudio ? (
                    <div className="flex items-center justify-center gap-2 text-sm text-sky-400">
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Загружаем аудио на сервер Monq...
                    </div>
                  ) : audioUrl && sourceType === 'upload' ? (
                    <div className="text-sm text-emerald-400">
                      Аудиофайл загружен и готов к публикации
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      <Upload className="w-6 h-6 text-zinc-400 mx-auto" />
                      <p className="text-sm text-zinc-200">Выберите MP3, WAV, M4A или FLAC</p>
                      <p className="text-xs text-zinc-500">До 25 МБ · мгновенное добавление в библиотеку</p>
                    </div>
                  )}
                </label>
              ) : (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2 text-xs text-zinc-400">
                    <span className="truncate">Введите название трека, артиста или ссылку</span>
                    {importedPlatform ? (
                      <span className="text-sky-400 shrink-0">
                        {PLATFORM_LABELS[importedPlatform] || importedPlatform}
                      </span>
                    ) : searchingTracks ? (
                      <span className="text-sky-400 shrink-0 flex items-center gap-1.5">
                        <Loader2 className="w-3 h-3 animate-spin" />
                        Ищем...
                      </span>
                    ) : null}
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <div className="relative flex-1 min-w-0">
                      <input
                        type="text"
                        value={importQueryOrUrl}
                        onChange={(e) => setImportQueryOrUrl(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            void handleSearchOrLinkAction();
                          }
                        }}
                        placeholder="Название трека, артист или ссылка..."
                        className="w-full min-w-0 bg-[#0a0a0a] border border-white/10 rounded-xl pl-3.5 pr-9 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-sky-400"
                      />
                      {importQueryOrUrl && (
                        <button
                          type="button"
                          onClick={() => {
                            cancelActiveSearch();
                            setImportQueryOrUrl('');
                            setSearchResults([]);
                            setLastSearchedQuery('');
                            setStatusNote('');
                            setError('');
                            setSearchingTracks(false);
                          }}
                          aria-label="Очистить поиск"
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 w-6 h-6 flex items-center justify-center rounded-md text-zinc-500 hover:text-zinc-200 transition-colors"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleSearchOrLinkAction()}
                      disabled={importingLink}
                      className={`px-4 py-2.5 rounded-xl text-xs whitespace-nowrap shrink-0 flex items-center justify-center gap-2 disabled:opacity-60 ${accent.button}`}
                    >
                      {(importingLink || searchingTracks) ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : isUrlInput ? null : (
                        <Search className="w-3.5 h-3.5" />
                      )}
                      {isUrlInput ? 'Импорт' : 'Найти'}
                    </button>
                  </div>

                  {searchResults.length > 0 && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-400">
                        <span className="truncate">
                          Найдено <span className="text-zinc-100">{searchResults.length}</span> трек(ов)
                          {lastSearchedQuery ? ` по «${lastSearchedQuery}»` : ''}
                        </span>
                        <span className="shrink-0 text-zinc-500">Нажмите play или выберите</span>
                      </div>
                      <div
                        className={`max-h-[42vh] sm:max-h-72 overflow-y-auto rounded-xl border border-white/10 bg-[#0a0a0a] divide-y divide-white/5 transition-opacity ${
                          searchingTracks ? 'opacity-70' : 'opacity-100'
                        }`}
                      >
                        {searchResults.map((cand) => {
                          const isSelected = audioUrl === cand.audioUrl;
                          const isPreviewPlaying = previewPlayingId === cand.id;
                          const isPreviewBusy = previewLoadingId === cand.id;
                          const sourceLabel =
                            cand.id.startsWith('au_')
                              ? 'Audius'
                              : PLATFORM_LABELS[cand.sourceType] || 'Каталог';
                          return (
                            <div
                              key={cand.id}
                              onPointerEnter={() => {
                                if (cand.audioUrl?.startsWith('/api/stream-')) {
                                  const sep = cand.audioUrl.includes('?') ? '&' : '?';
                                  fetch(`${cand.audioUrl}${sep}warm=1`).catch(() => {});
                                }
                              }}
                              className={`flex items-center gap-2.5 px-3 py-2.5 transition-colors ${
                                isSelected ? 'bg-sky-500/10' : 'hover:bg-white/[0.04]'
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => void togglePreviewTrack(cand)}
                                aria-label={isPreviewPlaying ? 'Остановить превью' : 'Прослушать трек'}
                                className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                                  isPreviewPlaying
                                    ? 'bg-sky-400 text-zinc-950'
                                    : 'bg-white/10 text-zinc-100 hover:bg-white/20'
                                }`}
                              >
                                {isPreviewBusy ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : isPreviewPlaying ? (
                                  <Pause className="w-3.5 h-3.5" />
                                ) : (
                                  <Play className="w-3.5 h-3.5 ml-0.5" />
                                )}
                              </button>

                              {cand.coverUrl ? (
                                <img
                                  src={cand.coverUrl}
                                  alt={cand.title}
                                  loading="lazy"
                                  referrerPolicy="no-referrer"
                                  className="w-10 h-10 rounded-lg object-cover shrink-0 bg-zinc-900"
                                />
                              ) : (
                                <div className="w-10 h-10 rounded-lg bg-zinc-900 flex items-center justify-center shrink-0 text-zinc-600">
                                  <ListMusic className="w-4 h-4" />
                                </div>
                              )}

                              <div className="min-w-0 flex-1">
                                <p className="text-xs text-zinc-100 truncate">{cand.title}</p>
                                <p className="text-[11px] text-zinc-400 truncate">
                                  {cand.artist} · {formatDurationCompact(cand.durationSec)} · {sourceLabel}
                                </p>
                              </div>

                              <button
                                type="button"
                                onClick={() => selectSearchCandidate(cand)}
                                className={`px-3 py-1.5 rounded-lg text-[11px] shrink-0 transition-colors ${
                                  isSelected
                                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                                    : 'bg-white/10 hover:bg-white/20 text-zinc-100'
                                }`}
                              >
                                {isSelected ? 'Выбран' : 'Выбрать'}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {statusNote && (
                    <p className={`text-xs leading-relaxed ${audioUrl ? 'text-emerald-400' : 'text-amber-300'}`}>
                      {statusNote}
                    </p>
                  )}

                  {needsAudioResolve && (
                    <button
                      type="button"
                      onClick={handleResolveAudio}
                      disabled={resolvingAudio || !title.trim()}
                      className="w-full py-2.5 px-3 rounded-xl bg-white/10 hover:bg-white/15 text-xs text-white flex items-center justify-center gap-2 disabled:opacity-50 transition-colors"
                    >
                      {resolvingAudio ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Search className="w-3.5 h-3.5" />
                      )}
                      Найти аудиопоток по названию и автору
                    </button>
                  )}
                </div>
              )}

              {/* Track Title & Artist */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="min-w-0">
                  <label className="block text-xs text-zinc-400 mb-1.5">Название трека</label>
                  <input
                    type="text"
                    value={title}
                    maxLength={VALIDATION_LIMITS.TITLE_MAX}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Например: Ночной проспект"
                    className="w-full bg-[#0a0a0a] border border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-zinc-100 focus:outline-none focus:border-sky-400"
                  />
                </div>
                <div className="min-w-0">
                  <label className="block text-xs text-zinc-400 mb-1.5">Исполнитель</label>
                  <input
                    type="text"
                    value={artist}
                    maxLength={VALIDATION_LIMITS.TITLE_MAX}
                    onChange={(e) => setArtist(e.target.value)}
                    placeholder="Ник или имя автора"
                    className="w-full bg-[#0a0a0a] border border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-zinc-100 focus:outline-none focus:border-sky-400"
                  />
                </div>
              </div>
            </>
          )}

          {/* Auto Cover Preview + Optional Custom Override */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-zinc-400">
                {mode === 'bulk'
                  ? 'Своя обложка (опционально — треки сами берут свои обложки)'
                  : 'Обложка трека (подтягивается сама или загрузите свою)'}
              </span>
              {coverUrl && (
                <div className="flex items-center gap-3 shrink-0">
                  <label className="text-xs text-sky-400 hover:text-sky-300 cursor-pointer">
                    <input type="file" accept="image/*" onChange={handleCoverUpload} className="sr-only" />
                    {uploadingCover ? 'Загрузка...' : 'Заменить'}
                  </label>
                  <button
                    type="button"
                    onClick={() => setCoverUrl('')}
                    className="text-xs text-zinc-500 hover:text-zinc-300"
                  >
                    Сброс
                  </button>
                </div>
              )}
            </div>

            {coverUrl ? (
              <div className="space-y-2">
                <div className="flex items-center gap-3.5 p-3 rounded-xl bg-[#0a0a0a] border border-white/10">
                  <img
                    src={coverUrl}
                    alt="Обложка"
                    className="w-14 h-14 rounded-xl object-cover shrink-0 border border-white/15"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs text-emerald-400">Обложка подключена</p>
                    <p className="text-[11px] text-zinc-500 mt-0.5 truncate">
                      {mode === 'bulk'
                        ? bulkOverrideCovers
                          ? 'Заменит обложки всех треков подборки'
                          : 'Используется как обложка плейлиста и для треков без фото'
                        : 'Сохранится вместе с треком'}
                    </p>
                  </div>
                </div>
                {mode === 'bulk' && (
                  <label className="flex items-center justify-between gap-3 px-3.5 py-2 rounded-xl bg-[#0a0a0a] border border-white/10 cursor-pointer">
                    <span className="text-[11px] text-zinc-300">Заменить моей обложкой все треки</span>
                    <input
                      type="checkbox"
                      checked={bulkOverrideCovers}
                      disabled={bulkRunning}
                      onChange={(e) => setBulkOverrideCovers(e.target.checked)}
                      className="w-4 h-4 accent-sky-400 shrink-0"
                    />
                  </label>
                )}
              </div>
            ) : (
              <label className="flex items-center gap-3.5 border border-dashed border-white/15 hover:border-sky-400/60 rounded-xl p-4 cursor-pointer transition-colors bg-[#0a0a0a]">
                <input type="file" accept="image/*" onChange={handleCoverUpload} className="sr-only" />
                {uploadingCover ? (
                  <div className="flex items-center gap-2 text-xs text-sky-400 mx-auto">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Загружаем обложку...
                  </div>
                ) : (
                  <>
                    <ImagePlus className="w-5 h-5 text-zinc-400 shrink-0" />
                    <div className="text-left min-w-0 flex-1">
                      <p className="text-xs text-zinc-200 leading-snug">Загрузить свою обложку (необязательно)</p>
                      <p className="text-[11px] text-zinc-500 leading-snug mt-0.5">
                        {mode === 'bulk'
                          ? 'Для импорта по ссылке каждый трек сохранит свою оригинальную обложку'
                          : 'При поиске или импорте обложка трека подгрузится автоматически'}
                      </p>
                    </div>
                  </>
                )}
              </label>
            )}
          </div>

          {/* Playlist & Visibility */}
          {mode === 'bulk' ? (
            <label className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-[#0a0a0a] border border-white/10 cursor-pointer">
              <span className="text-xs text-zinc-200 truncate">Открыть плейлист и треки для всех</span>
              <input
                type="checkbox"
                checked={bulkIsPublic}
                disabled={bulkRunning}
                onChange={(e) => setBulkIsPublic(e.target.checked)}
                className="w-4 h-4 accent-sky-400 shrink-0"
              />
            </label>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
              <div className="min-w-0">
                <label className="block text-xs text-zinc-400 mb-1.5">Сразу в плейлист (опционально)</label>
                <select
                  value={targetPlaylistId}
                  onChange={(e) => setTargetPlaylistId(e.target.value)}
                  className="w-full bg-[#0a0a0a] border border-white/10 rounded-xl px-3 py-2.5 text-sm text-zinc-100 focus:outline-none focus:border-sky-400"
                >
                  <option value="">Без плейлиста</option>
                  {userPlaylists.map((pl) => (
                    <option key={pl.id} value={pl.id}>
                      {pl.title}
                    </option>
                  ))}
                </select>
              </div>

              <label className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-[#0a0a0a] border border-white/10 cursor-pointer">
                <span className="text-xs text-zinc-200 truncate">В общий доступ сообщества</span>
                <input
                  type="checkbox"
                  checked={isPublic}
                  onChange={(e) => setIsPublic(e.target.checked)}
                  className="w-4 h-4 accent-sky-400 shrink-0"
                />
              </label>
            </div>
          )}

        </form>

        <div className="shrink-0 border-t border-white/10 bg-black px-4 sm:px-6 py-3.5 space-y-2.5">
          {error && <p className="text-xs text-rose-400 leading-relaxed">{error}</p>}
          <div className="flex items-center justify-end gap-3">
            <button
              type="button"
              disabled={bulkRunning || saving}
              onClick={() => {
                stopPreview();
                cancelActiveSearch();
                onClose();
              }}
              className="px-4 py-2.5 rounded-xl text-xs sm:text-sm text-zinc-400 hover:text-zinc-200 transition-colors disabled:opacity-40"
            >
              Отмена
            </button>
            <button
              type="submit"
              form="create-music-form"
              disabled={saving || bulkRunning || uploadingCover || uploadingAudio}
              className={`px-5 py-2.5 rounded-xl text-xs sm:text-sm flex items-center gap-2 disabled:opacity-60 ${accent.button}`}
            >
              {(saving || bulkRunning) && <Loader2 className="w-4 h-4 animate-spin" />}
              {mode === 'bulk'
                ? `Импортировать (${selectedBulkCount})`
                : 'Сохранить трек'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
