import { useEffect, useMemo, useRef, useState } from 'react';
import type React from 'react';
import Hls from 'hls.js';
import {
  User as FirebaseUser,
  onAuthStateChanged,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { AnimatePresence, motion } from 'motion/react';
import {
  Check,
  CheckCircle2,
  ChevronRight,
  Compass,
  Copy,
  Globe,
  Heart,
  KeyRound,
  ListMusic,
  Loader2,
  Lock,
  Menu,
  Palette,
  Pause,
  Pencil,
  Play,
  Plus,
  Radio,
  Search,
  Send,
  Settings,
  Share2,
  Sparkles,
  Trash2,
  UserCircle2,
  Users,
  X,
} from 'lucide-react';
import { AddToPlaylistModal } from './components/AddToPlaylistModal';
import { CrossfadePanel } from './components/AudioFxPopover';
import { BottomPlayerBar } from './components/BottomPlayerBar';
import { CustomizationModal } from './components/CustomizationModal';
import { DuoWaveModal } from './components/DuoWaveModal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FluidWaveAura } from './components/FluidWaveAura';
import { GramModal, MONQ_PLUS_PRICE_RUB } from './components/GramModal';
import { HomeShortcutButton } from './components/HomeShortcutButton';
import { LegalModal, LegalTab } from './components/LegalModal';
import { PlaylistModal } from './components/PlaylistModal';
import { ShareCardModal } from './components/ShareCardModal';
import { SplashLoader } from './components/SplashLoader';
import { TelegramLinkModal } from './components/TelegramLinkModal';
import { TrialCountdown } from './components/TrialCountdown';
import { TrialDisclaimerModal } from './components/TrialDisclaimerModal';
import { WaveStage } from './components/WaveStage';
import { auth, db } from './firebase';
import {
  ACCENT_THEMES,
  AccentPreset,
  COVER_PRESETS,
  ListeningRoom,
  Playlist,
  TelegramWebAppUser,
  Track,
  TrackComment,
  TrackLike,
  TrackSourceType,
  UserProfile,
  VALIDATION_LIMITS,
  WALLPAPER_PRESETS,
  WaveSettings,
} from './types';
import {
  AccountWorkspace,
  getOrCreateAutoWebUid,
  getOrCreateFirstSeenForUid,
  ManualTelegramSession,
  readAccountWorkspaceLocal,
  readPublicCatalogLocal,
  readTgSessionLocal,
  readTrackCommentsLocal,
  runOneTimeCleanCatalogMigration,
  sanitizeForStorage,
  syncEarlierFirstSeenForUid,
  withTimeout,
  writeAccountWorkspaceLocal,
  writePublicCatalogLocal,
  writeTgSessionLocal,
  writeTrackCommentsLocal,
} from './utils/accountStore';
import { parseJsonSafe } from './utils/api';
import { checkCommentAntiSpam } from './utils/antiSpam';
import {
  CrossfadeSec,
  loadCrossfadeSec,
  saveCrossfadeSec,
} from './utils/audioFx';
import {
  buildPersonalWaveQueue,
  extractTasteSeeds,
  formatTime,
  normalizeArtistKey,
} from './utils/waveEngine';
import {
  isEligibleMusicTrack,
  WAVE_REQUIRED_LIKES,
} from './utils/trackFilter';

type NavSection = 'preferences' | 'for_you' | 'playlists' | 'settings';

declare global {
  interface Window {
    Telegram?: {
      WebApp?: {
        ready?: () => void;
        expand?: () => void;
        initData?: string;
        initDataUnsafe?: {
          user?: TelegramWebAppUser;
          start_param?: string;
        };
        addToHomeScreen?: () => void;
        checkHomeScreenStatus?: (
          callback: (status: 'unsupported' | 'unknown' | 'added' | 'missed') => void
        ) => void;
        onEvent?: (eventType: string, callback: () => void) => void;
        offEvent?: (eventType: string, callback: () => void) => void;
        openInvoice?: (
          url: string,
          callback?: (status: 'paid' | 'cancelled' | 'failed' | 'pending') => void
        ) => void;
        openLink?: (url: string, options?: { try_instant_view?: boolean }) => void;
        openTelegramLink?: (url: string) => void;
        switchInlineQuery?: (
          query: string,
          choose_chat_types?: Array<'users' | 'bots' | 'groups' | 'channels'>
        ) => void;
      };
    };
  }
}

const TRIAL_DURATION_MS = 7 * 24 * 60 * 60 * 1000;
const DISCLAIMER_SEEN_STORAGE_KEY = 'monq_trial_disclaimer_v1';
const PROMO_RECEIPT_UID_PREFIX = 'monq_promo_receipt_v2:';
const REFERRED_BY_STORAGE_KEY = 'monq_referred_by_uid';

function parseCreatedAtMs(value: unknown): number | null {
  if (!value) return null;
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return value;
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  if (typeof value === 'object') {
    const maybe = value as { toMillis?: () => number; seconds?: number };
    if (typeof maybe.toMillis === 'function') return maybe.toMillis();
    if (typeof maybe.seconds === 'number') return maybe.seconds * 1000;
  }
  return null;
}

function MonqWorkspace() {
  const [activeSection, setActiveSection] = useState<NavSection>('preferences');
  const [openDroplet, setOpenDroplet] = useState<'duo' | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const mobileSearchInputRef = useRef<HTMLInputElement | null>(null);
  const desktopSearchInputRef = useRef<HTMLInputElement | null>(null);

  const [authUser, setAuthUser] = useState<FirebaseUser | null>(null);
  const [autoWebUid] = useState<string>(() => {
    runOneTimeCleanCatalogMigration();
    return getOrCreateAutoWebUid();
  });
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [manualTgSession, setManualTgSession] = useState<ManualTelegramSession | null>(() =>
    readTgSessionLocal()
  );
  const [detectedTgUser, setDetectedTgUser] = useState<TelegramWebAppUser | null>(
    () => manualTgSession?.user ?? null
  );
  const [botUsername, setBotUsername] = useState<string>('');
  const [supportsInline, setSupportsInline] = useState<boolean>(false);

  // Content Data
  const [userTracks, setUserTracks] = useState<Track[]>([]);
  const [publicPlaylists, setPublicPlaylists] = useState<Playlist[]>([]);
  const [userPlaylists, setUserPlaylists] = useState<Playlist[]>([]);
  const [likes, setLikes] = useState<TrackLike[]>([]);
  const [trackComments, setTrackComments] = useState<TrackComment[]>([]);

  // Live Duo Wave Room
  const [activeRoomId, setActiveRoomId] = useState<string | null>(null);
  const [activeRoom, setActiveRoom] = useState<ListeningRoom | null>(null);
  const isRemoteRoomSyncRef = useRef(false);
  const [pendingSharedTrack, setPendingSharedTrack] = useState<Track | null>(null);
  const audioErrorStreakRef = useRef(0);
  const errorFallbackTrackIdRef = useRef<string>('');
  const stallStateRef = useRef<{
    trackId: string;
    lastTime: number;
    stuckMs: number;
    fallbackAttempted: boolean;
  }>({ trackId: '', lastTime: -1, stuckMs: 0, fallbackAttempted: false });

  // Dual-Deck Audio Player & Native Crossfade State
  const deck0Ref = useRef<HTMLAudioElement | null>(null);
  const deck1Ref = useRef<HTMLAudioElement | null>(null);
  const hlsDecksRef = useRef<[Hls | null, Hls | null]>([null, null]);
  const deckLogicalUrlRef = useRef<[string, string]>(['', '']);
  const activeDeckRef = useRef<0 | 1>(0);
  const crossfadeRafRef = useRef<number>(0);
  const isAutoCrossfadingRef = useRef(false);
  const crossfadePreloadedRef = useRef<{ deckIdx: 0 | 1; url: string } | null>(null);
  const standbyPreloadedRef = useRef<{ deckIdx: 0 | 1; url: string } | null>(null);

  const [queue, setQueue] = useState<Track[]>([]);
  const [currentTrack, setCurrentTrack] = useState<Track | null>(null);
  const [recentHistory, setRecentHistory] = useState<Track[]>([]);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(0.85);
  const [crossfadeSec, setCrossfadeSec] = useState<CrossfadeSec>(() => loadCrossfadeSec());
  const volumeRef = useRef(volume);
  const crossfadeSecRef = useRef(crossfadeSec);
  const isPlayingRef = useRef(isPlaying);
  const hasListeningAccessRef = useRef(false);
  const queueRef = useRef<Track[]>(queue);
  const currentTrackRef = useRef<Track | null>(currentTrack);
  const waveModeActiveRef = useRef(false);

  volumeRef.current = volume;
  crossfadeSecRef.current = crossfadeSec;
  isPlayingRef.current = isPlaying;
  queueRef.current = queue;
  currentTrackRef.current = currentTrack;

  const supportsNativeHls = useMemo(() => {
    if (typeof document === 'undefined') return false;
    try {
      const a = document.createElement('audio');
      return Boolean(a.canPlayType('application/vnd.apple.mpegurl'));
    } catch {
      return false;
    }
  }, []);

  const getDeckAudio = (idx: 0 | 1): HTMLAudioElement | null =>
    idx === 0 ? deck0Ref.current : deck1Ref.current;

  const getActiveAudio = (): HTMLAudioElement | null =>
    getDeckAudio(activeDeckRef.current);

  // "Это я буду слушать" Wave Settings & Adaptive State
  const [waveSettings, setWaveSettings] = useState<WaveSettings>({
    mood: 'Все',
    discovery: 'balanced',
    genreFocus: 'Все',
  });
  const [waveModeActive, setWaveModeActive] = useState(false);
  waveModeActiveRef.current = waveModeActive;
  const [waveLoading, setWaveLoading] = useState(false);
  const [skippedWaveVersion, setSkippedWaveVersion] = useState(0);
  const skippedWaveIdsRef = useRef<Set<string>>(new Set());
  const waveFetchAbortRef = useRef<AbortController | null>(null);
  const waveInFlightSigRef = useRef<string>('');
  const pendingWaveAutoPlayRef = useRef(false);
  const waveReplenishingRef = useRef(false);
  const waveNeedsRefreshRef = useRef(false);
  const wavePrewarmTriggeredRef = useRef('');

  const focusSearchForLikes = () => {
    setMobileMenuOpen(false);
    if (typeof window !== 'undefined' && window.innerWidth < 640) {
      setMobileSearchOpen(true);
      window.setTimeout(() => mobileSearchInputRef.current?.focus(), 60);
    } else {
      desktopSearchInputRef.current?.focus();
    }
  };

  const warmedUrlsAtRef = useRef<Map<string, number>>(new Map());
  const keepAliveCtxRef = useRef<AudioContext | null>(null);

  const destroyDeckHls = (deckIdx: 0 | 1) => {
    const inst = hlsDecksRef.current[deckIdx];
    if (inst) {
      try {
        inst.destroy();
      } catch {
        // Ignore cleanup errors
      }
      hlsDecksRef.current[deckIdx] = null;
    }
  };

  useEffect(() => {
    return () => {
      destroyDeckHls(0);
      destroyDeckHls(1);
    };
  }, []);

  const ensureKeepAliveAudio = () => {
    if (typeof window === 'undefined') return;
    try {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      if (!keepAliveCtxRef.current) {
        const ctx = new Ctx();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = 1;
        gain.gain.value = 0.00001;
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        keepAliveCtxRef.current = ctx;
      }
      if (keepAliveCtxRef.current.state === 'suspended') {
        void keepAliveCtxRef.current.resume().catch(() => {});
      }
    } catch {
      // Non-fatal on restricted browsers
    }
  };

  const suspendKeepAliveAudio = () => {
    try {
      if (keepAliveCtxRef.current && keepAliveCtxRef.current.state === 'running') {
        void keepAliveCtxRef.current.suspend().catch(() => {});
      }
    } catch {
      // Non-fatal
    }
  };

  const getPlayableAudioUrl = (rawAudioUrl?: string): string => {
    if (!rawAudioUrl) return '';
    if (supportsNativeHls) {
      const m = rawAudioUrl.match(/^\/api\/stream-sc\/(\d{3,20})$/);
      if (m?.[1]) {
        return new URL(`/api/stream-sc-hls/${m[1]}.m3u8`, window.location.origin).href;
      }
    }
    return new URL(rawAudioUrl, window.location.origin).href;
  };

  const getDirectFallbackUrl = (rawAudioUrl?: string): string => {
    if (!rawAudioUrl) return '';
    const m = rawAudioUrl.match(/^\/api\/stream-sc\/(\d{3,20})/);
    if (m?.[1]) {
      return new URL(`/api/stream-sc/${m[1]}?r=1`, window.location.origin).href;
    }
    const base = new URL(rawAudioUrl, window.location.origin);
    base.searchParams.set('r', '1');
    return base.href;
  };

  const isDeckAssignedToTrack = (deckIdx: 0 | 1, rawAudioUrl?: string): boolean => {
    if (!rawAudioUrl) return false;
    const assigned = deckLogicalUrlRef.current[deckIdx];
    const resolved = getPlayableAudioUrl(rawAudioUrl);
    if (assigned && (assigned === resolved || assigned === rawAudioUrl)) return true;
    const deck = getDeckAudio(deckIdx);
    const activeSrc = deck?.src || '';
    if (!activeSrc) return false;
    if (activeSrc === resolved) return true;
    try {
      const directHref = new URL(rawAudioUrl, window.location.origin).href;
      if (activeSrc === directHref) return true;
      if (activeSrc === getDirectFallbackUrl(rawAudioUrl)) return true;
      const scMatch = rawAudioUrl.match(/^\/api\/stream-sc\/(\d{3,20})$/);
      if (scMatch?.[1]) {
        const hlsHref = new URL(`/api/stream-sc-hls/${scMatch[1]}.m3u8`, window.location.origin).href;
        if (activeSrc === hlsHref) return true;
      }
    } catch {
      // ignore invalid url
    }
    return false;
  };

  const isSameTrackPlaybackUrl = (activeSrc: string, rawAudioUrl?: string): boolean => {
    if (!activeSrc || !rawAudioUrl) return false;
    const resolved = getPlayableAudioUrl(rawAudioUrl);
    if (activeSrc === resolved) return true;
    try {
      const directHref = new URL(rawAudioUrl, window.location.origin).href;
      if (activeSrc === directHref) return true;
      if (activeSrc === getDirectFallbackUrl(rawAudioUrl)) return true;
      const scMatch = rawAudioUrl.match(/^\/api\/stream-sc\/(\d{3,20})$/);
      if (scMatch?.[1]) {
        const hlsHref = new URL(`/api/stream-sc-hls/${scMatch[1]}.m3u8`, window.location.origin).href;
        if (activeSrc === hlsHref) return true;
      }
    } catch {
      // ignore invalid url
    }
    return false;
  };

  const attachDeckSource = (
    deckIdx: 0 | 1,
    rawAudioUrl?: string,
    options?: {
      autoPlay?: boolean;
      forceDirect?: boolean;
      resumePos?: number;
      trackTitle?: string;
    }
  ) => {
    const deck = getDeckAudio(deckIdx);
    if (!deck || !rawAudioUrl) return;

    const scMatch = rawAudioUrl.match(/^\/api\/stream-sc\/(\d{3,20})$/);
    const directUrl = options?.forceDirect
      ? getDirectFallbackUrl(rawAudioUrl)
      : new URL(rawAudioUrl, window.location.origin).href;
    const targetLogicalUrl = options?.forceDirect
      ? directUrl
      : getPlayableAudioUrl(rawAudioUrl);

    if (!options?.forceDirect && deckLogicalUrlRef.current[deckIdx] === targetLogicalUrl) {
      if (options?.autoPlay) {
        deck.play().catch((err: unknown) => {
          const name = (err as { name?: string })?.name;
          if (name === 'NotAllowedError' && options?.trackTitle) {
            setIsPlaying(false);
            showToast(`Нажмите Play, чтобы включить «${options.trackTitle}»`);
          }
        });
      }
      return;
    }

    destroyDeckHls(deckIdx);
    deckLogicalUrlRef.current[deckIdx] = targetLogicalUrl;

    const attachDirect = (urlToLoad: string) => {
      destroyDeckHls(deckIdx);
      deckLogicalUrlRef.current[deckIdx] = urlToLoad;
      const resumePos = options?.resumePos ?? 0;
      if (resumePos > 1.5) {
        const onLoaded = () => {
          if (Number.isFinite(deck.duration) && resumePos < deck.duration - 2) {
            try {
              deck.currentTime = resumePos;
            } catch {
              // ignore
            }
          }
          if (options?.autoPlay && isPlayingRef.current) {
            deck.play().catch(() => {});
          }
        };
        deck.addEventListener('loadedmetadata', onLoaded, { once: true });
      }
      deck.src = urlToLoad;
      deck.preload = 'auto';
      if (options?.autoPlay) {
        deck.play().catch((err: unknown) => {
          const name = (err as { name?: string })?.name;
          if (name === 'AbortError') return;
          if (name === 'NotAllowedError') {
            setIsPlaying(false);
            if (options?.trackTitle) {
              showToast(`Нажмите Play, чтобы включить «${options.trackTitle}»`);
            }
          }
        });
      }
    };

    if (scMatch?.[1] && !supportsNativeHls && !options?.forceDirect && Hls.isSupported()) {
      const scId = scMatch[1];
      const manifestUrl = new URL(`/api/stream-sc-hls/${scId}.m3u8?strict=1`, window.location.origin).href;
      const hls = new Hls({
        enableWorker: true,
        maxBufferLength: 28,
        maxMaxBufferLength: 55,
        backBufferLength: 20,
        manifestLoadingTimeOut: 6500,
        manifestLoadingMaxRetry: 1,
        fragLoadingTimeOut: 8000,
        fragLoadingMaxRetry: 4,
        fragLoadingRetryDelay: 350,
      });
      hlsDecksRef.current[deckIdx] = hls;
      let mediaRecoveryTried = false;

      hls.on(Hls.Events.MEDIA_ATTACHED, () => {
        if (hlsDecksRef.current[deckIdx] !== hls) return;
        hls.loadSource(manifestUrl);
      });

      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        if (hlsDecksRef.current[deckIdx] !== hls) return;
        if (options?.resumePos && options.resumePos > 1.5) {
          try {
            deck.currentTime = options.resumePos;
          } catch {
            // ignore
          }
        }
        if (options?.autoPlay && isPlayingRef.current && hasListeningAccessRef.current) {
          deck.play().catch((err: unknown) => {
            const name = (err as { name?: string })?.name;
            if (name === 'AbortError') return;
            if (name === 'NotAllowedError') {
              setIsPlaying(false);
              if (options?.trackTitle) {
                showToast(`Нажмите Play, чтобы включить «${options.trackTitle}»`);
              }
            }
          });
        }
      });

      hls.on(Hls.Events.ERROR, (_evt, data) => {
        if (hlsDecksRef.current[deckIdx] !== hls || !data.fatal) return;
        if (data.type === Hls.ErrorTypes.MEDIA_ERROR && !mediaRecoveryTried) {
          mediaRecoveryTried = true;
          hls.recoverMediaError();
          return;
        }
        // Progressive-only tracks (HTTP 415) or unrecoverable HLS errors fall back cleanly to direct HTTP 206
        attachDirect(getDirectFallbackUrl(rawAudioUrl));
      });

      hls.attachMedia(deck);
      return;
    }

    attachDirect(targetLogicalUrl);
  };

  const prefetchNextTrackAudio = (audioUrl?: string, signal?: AbortSignal) => {
    if (!audioUrl || !audioUrl.startsWith('/api/stream-')) return;
    const m = audioUrl.match(/^\/api\/stream-sc\/(\d{3,20})$/);
    if (m?.[1]) {
      // Warm ONLY HLS manifest + first 2 tiny segments (~120KB) without downloading whole tracks into Blob RAM
      fetch(`/api/stream-sc-hls/${m[1]}.m3u8?strict=1`, { signal, priority: 'low' } as RequestInit)
        .then((resp) => {
          if (!resp.ok) return;
          fetch(`/api/sc-hls-seg/${m[1]}/0`, { signal, priority: 'low' } as RequestInit).catch(() => {});
          fetch(`/api/sc-hls-seg/${m[1]}/1`, { signal, priority: 'low' } as RequestInit).catch(() => {});
        })
        .catch(() => {});
    }
  };

  const warmAudioUrl = (audioUrl?: string, signal?: AbortSignal) => {
    if (!audioUrl || !audioUrl.startsWith('/api/stream-')) return;
    const now = Date.now();
    const lastWarmed = warmedUrlsAtRef.current.get(audioUrl);
    if (lastWarmed && now - lastWarmed < 30_000) return;
    if (warmedUrlsAtRef.current.size >= 160) {
      const oldest = warmedUrlsAtRef.current.keys().next().value;
      if (oldest) warmedUrlsAtRef.current.delete(oldest);
    }
    warmedUrlsAtRef.current.set(audioUrl, now);
    const sep = audioUrl.includes('?') ? '&' : '?';
    fetch(`${audioUrl}${sep}warm=1`, { signal, priority: 'low' } as RequestInit).catch(() => {});
  };

  // Sub-views
  const [selectedPlaylist, setSelectedPlaylist] = useState<Playlist | null>(null);

  // Local Customization Fallback
  const [guestWallpaper, setGuestWallpaper] = useState<string>('');
  const [guestSavedWallpapers, setGuestSavedWallpapers] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem('monq_saved_wallpapers');
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
    } catch {
      return [];
    }
  });
  const [guestBlur, setGuestBlur] = useState(8);
  const [guestDim, setGuestDim] = useState(74);
  const [guestAccent, setGuestAccent] = useState<AccentPreset>('cyan');

  // Modals
  const [playlistModalOpen, setPlaylistModalOpen] = useState(false);
  const [editingPlaylist, setEditingPlaylist] = useState<Playlist | null>(null);
  const [plusModalOpen, setPlusModalOpen] = useState(false);
  const [legalModalOpen, setLegalModalOpen] = useState(false);
  const [legalTab, setLegalTab] = useState<LegalTab>('offer');
  const [customizationOpen, setCustomizationOpen] = useState(false);
  const [telegramModalOpen, setTelegramModalOpen] = useState(false);
  const [addToPlaylistTrack, setAddToPlaylistTrack] = useState<Track | null>(null);
  const [duoWaveOpen, setDuoWaveOpen] = useState(false);
  const [shareTrack, setShareTrack] = useState<Track | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [wavePointerPos, setWavePointerPos] = useState({ x: 0.72, y: 0.48, active: false });
  const [showSplash, setShowSplash] = useState(true);
  const [trialDisclaimerOpen, setTrialDisclaimerOpen] = useState(false);
  const [tgTrialStartedAt, setTgTrialStartedAt] = useState<number | null>(null);
  const [tgSubscriptionActive, setTgSubscriptionActive] = useState(false);
  const [tgLifetimePlus, setTgLifetimePlus] = useState(false);
  const [paidPlusUntil, setPaidPlusUntil] = useState<number>(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [referredByUid, setReferredByUid] = useState<string>(() => {
    try {
      const saved = localStorage.getItem(REFERRED_BY_STORAGE_KEY) || '';
      return /^[a-zA-Z0-9_-]{3,128}$/.test(saved) ? saved : '';
    } catch {
      return '';
    }
  });
  const [bonusPlusUntil, setBonusPlusUntil] = useState<number>(0);
  const [referralCreditsCount, setReferralCreditsCount] = useState<number>(0);
  const [shareServiceOpen, setShareServiceOpen] = useState(false);
  const [referralCopied, setReferralCopied] = useState(false);
  const lastCommentAtRef = useRef<number>(0);

  // 2-Step Lifetime Promo Code State
  const [promoCodeInput, setPromoCodeInput] = useState('');
  const [promoStep, setPromoStep] = useState<'code' | 'question'>('code');
  const [promoQuestion, setPromoQuestion] = useState('Как зовут владельца Monq Music?');
  const [promoAnswerInput, setPromoAnswerInput] = useState('');
  const [promoLoading, setPromoLoading] = useState(false);
  const [promoError, setPromoError] = useState('');
  const [promoLifetimeReceipt, setPromoLifetimeReceipt] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((curr) => (curr === msg ? null : curr)), 3200);
  };

  const handleSplashComplete = () => {
    setShowSplash(false);
    try {
      if (localStorage.getItem(DISCLAIMER_SEEN_STORAGE_KEY) !== '1') {
        setTrialDisclaimerOpen(true);
      }
    } catch {
      setTrialDisclaimerOpen(true);
    }
  };

  const dismissTrialDisclaimer = () => {
    try {
      localStorage.setItem(DISCLAIMER_SEEN_STORAGE_KEY, '1');
    } catch {
      // ignore storage errors
    }
    setTrialDisclaimerOpen(false);
  };

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    let tgInitialized = false;
    const initTgApp = () => {
      if (tgInitialized) return true;
      const tgApp = window.Telegram?.WebApp;
      if (!tgApp) return false;
      tgInitialized = true;
      tgApp.ready?.();
      tgApp.expand?.();
      if (tgApp.initDataUnsafe?.user) {
        setDetectedTgUser(tgApp.initDataUnsafe.user);
      }
      if (tgApp.initData) {
        fetch('/api/telegram/verify-init-data', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ initData: tgApp.initData }),
        })
          .then((r) => (r.ok ? parseJsonSafe<{
            valid?: boolean;
            user?: TelegramWebAppUser;
            firstSeenAt?: number;
            subscriptionActive?: boolean;
            lifetimePlus?: boolean;
            paidPlusUntil?: number;
            bonusPlusUntil?: number;
            referralCreditsCount?: number;
          }>(r) : null))
          .then((parsed) => {
            const data = parsed?.ok ? parsed.data : null;
            if (data?.valid && data.user) {
              setDetectedTgUser(data.user);
              if (typeof data.firstSeenAt === 'number' && data.firstSeenAt > 0) {
                setTgTrialStartedAt(data.firstSeenAt);
                syncEarlierFirstSeenForUid(`tg_${data.user.id}`, data.firstSeenAt);
              }
              if (data.lifetimePlus === true) {
                setTgLifetimePlus(true);
                setTgSubscriptionActive(true);
              }
              if (typeof data.paidPlusUntil === 'number' && data.paidPlusUntil > Date.now()) {
                setPaidPlusUntil((prev) => Math.max(prev, data.paidPlusUntil || 0));
                setTgSubscriptionActive(true);
              }
              if (typeof data.bonusPlusUntil === 'number' && data.bonusPlusUntil > 0) {
                setBonusPlusUntil((prev) => Math.max(prev, data.bonusPlusUntil || 0));
              }
              if (typeof data.referralCreditsCount === 'number' && data.referralCreditsCount > 0) {
                setReferralCreditsCount((prev) => Math.max(prev, data.referralCreditsCount || 0));
              }
            }
          })
          .catch(() => {});
      }
      const params = new URLSearchParams(window.location.search);
      const startParam = (
        tgApp.initDataUnsafe?.start_param ||
        params.get('startapp') ||
        params.get('tgWebAppStartParam') ||
        ''
      ).trim();

      if (startParam === 'plus') {
        setPlusModalOpen(true);
      } else if (startParam.startsWith('ref_')) {
        const refFromTg = startParam.slice(4).trim();
        if (/^[a-zA-Z0-9_-]{3,128}$/.test(refFromTg)) {
          setReferredByUid(refFromTg);
          try {
            localStorage.setItem(REFERRED_BY_STORAGE_KEY, refFromTg);
          } catch {
            // ignore
          }
        }
      } else if (startParam.startsWith('room_')) {
        const roomFromTg = startParam.slice(5).trim();
        if (/^[a-zA-Z0-9_-]{3,128}$/.test(roomFromTg)) {
          setActiveRoomId(roomFromTg);
          setDuoWaveOpen(true);
        }
      } else if (startParam.startsWith('trk_')) {
        const token = startParam.slice(4).trim();
        if (token) {
          fetch(`/api/share/track/${encodeURIComponent(token)}`)
            .then((r) => (r.ok ? parseJsonSafe<{ ok?: boolean; track?: Track }>(r) : null))
            .then((parsed) => {
              const shared = parsed?.ok ? parsed.data?.track : null;
              if (shared && shared.audioUrl) {
                setPendingSharedTrack(shared);
              }
            })
            .catch(() => {});
        }
      }
      return true;
    };

    let tgWaitTimer: number | null = null;
    if (!initTgApp()) {
      let attempts = 0;
      tgWaitTimer = window.setInterval(() => {
        attempts += 1;
        if (initTgApp() || attempts >= 20) {
          if (tgWaitTimer !== null) {
            window.clearInterval(tgWaitTimer);
            tgWaitTimer = null;
          }
        }
      }, 150);
    }

    fetch('/api/telegram/config')
      .then((r) =>
        r.ok
          ? parseJsonSafe<{ botUsername?: string; supportsInline?: boolean }>(r)
          : null
      )
      .then((parsed) => {
        const cfg = parsed?.ok ? parsed.data : null;
        if (cfg?.botUsername) setBotUsername(cfg.botUsername);
        if (cfg?.supportsInline) setSupportsInline(true);
      })
      .catch(() => {});

    const params = new URLSearchParams(window.location.search);
    const urlStartParam = (params.get('startapp') || params.get('tgWebAppStartParam') || '').trim();
    const refParam = params.get('ref')?.trim() || (urlStartParam.startsWith('ref_') ? urlStartParam.slice(4).trim() : '');
    if (refParam && /^[a-zA-Z0-9_-]{3,128}$/.test(refParam)) {
      setReferredByUid(refParam);
      try {
        localStorage.setItem(REFERRED_BY_STORAGE_KEY, refParam);
      } catch {
        // ignore
      }
    }
    const roomParam =
      params.get('room') ||
      (urlStartParam.startsWith('room_') ? urlStartParam.slice(5).trim() : '');
    if (roomParam && /^[a-zA-Z0-9_-]{3,128}$/.test(roomParam)) {
      setActiveRoomId(roomParam);
      setDuoWaveOpen(true);
    }
    if (params.get('plus') === '1' || urlStartParam === 'plus') {
      setPlusModalOpen(true);
    }
    if (!window.Telegram?.WebApp && urlStartParam.startsWith('trk_')) {
      const token = urlStartParam.slice(4).trim();
      if (token) {
        fetch(`/api/share/track/${encodeURIComponent(token)}`)
          .then((r) => (r.ok ? parseJsonSafe<{ ok?: boolean; track?: Track }>(r) : null))
          .then((parsed) => {
            const shared = parsed?.ok ? parsed.data?.track : null;
            if (shared && shared.audioUrl) {
              setPendingSharedTrack(shared);
            }
          })
          .catch(() => {});
      }
    }
    return () => {
      if (tgWaitTimer !== null) {
        window.clearInterval(tgWaitTimer);
      }
    };
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setAuthUser(user);
    });
    return unsub;
  }, []);

  const activeUid = useMemo(() => {
    if (detectedTgUser?.id) return `tg_${detectedTgUser.id}`;
    if (manualTgSession?.uid) return manualTgSession.uid;
    if (authUser?.uid) return authUser.uid;
    return autoWebUid;
  }, [detectedTgUser?.id, manualTgSession?.uid, authUser?.uid, autoWebUid]);

  const activeUidRef = useRef(activeUid);
  activeUidRef.current = activeUid;

  const pushWorkspaceSync = (
    uid: string,
    ws: AccountWorkspace
  ) => {
    if (!uid) return;
    writeAccountWorkspaceLocal(uid, ws);
    const body = sanitizeForStorage({
      uid,
      profile: ws.profile,
      userTracks: ws.userTracks,
      userPlaylists: ws.userPlaylists,
      likes: ws.likes,
    });
    fetch('/api/account/workspace', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }).catch(() => {});
  };

  const loadPublicData = async () => {
    const localCat = readPublicCatalogLocal();
    if (localCat.playlists.length > 0) setPublicPlaylists(localCat.playlists);

    let nextPlaylists = localCat.playlists;

    try {
      const res = await fetch('/api/catalog/public');
      if (res.ok) {
        const parsed = await parseJsonSafe<{
          playlists?: Playlist[];
        }>(res);
        const data = parsed.ok && parsed.data ? parsed.data : {};
        if (Array.isArray(data.playlists)) {
          nextPlaylists = data.playlists;
          setPublicPlaylists(nextPlaylists);
        }
        writePublicCatalogLocal({
          tracks: [],
          playlists: nextPlaylists,
          updatedAt: Date.now(),
        });
      }
    } catch {
      // keep local catalog
    }

    // Non-blocking optional Firestore merge with strict 2s timeout
    try {
      const plSnap = await withTimeout(
        getDocs(query(collection(db, 'playlists'), where('isPublic', '==', true), limit(30))),
        2200
      );

      const pMap = new Map<string, Playlist>();
      nextPlaylists.forEach((p) => pMap.set(p.id, p));
      plSnap.docs.forEach((d) => {
        const p = d.data() as Playlist;
        pMap.set(p.id, p);
      });
      nextPlaylists = Array.from(pMap.values());

      setPublicPlaylists(nextPlaylists);
      writePublicCatalogLocal({
        tracks: [],
        playlists: nextPlaylists,
        updatedAt: Date.now(),
      });
    } catch {
      // Fast local/API catalog already rendered; ignore slow/offline Firestore
    }
  };

  useEffect(() => {
    void loadPublicData();
  }, []);

  useEffect(() => {
    if (!activeUid) {
      return;
    }

    const uid = activeUid;
    let cancelled = false;

    // Reset account-scoped subscription/trial state on account switch so one account never leaks into another
    setTgSubscriptionActive(false);
    setTgLifetimePlus(false);
    setPaidPlusUntil(0);
    setBonusPlusUntil(0);
    setReferralCreditsCount(0);
    setPromoLifetimeReceipt(null);
    setTgTrialStartedAt(null);

    const uidFirstSeenAt = getOrCreateFirstSeenForUid(uid);

    const buildProfileFromIdentity = (): UserProfile => {
      const tgUser = detectedTgUser || manualTgSession?.user || null;
      const rawUsername = tgUser
        ? tgUser.username || `id_${tgUser.id}`
        : `monq_${uid.replace(/^web_/, '').slice(0, 6)}`;
      const cleanUsername =
        rawUsername.replace(/[^a-zA-Z0-9_]/g, '_').slice(0, 28) || `id_${uid.slice(0, 6)}`;
      const paddedUsername = cleanUsername.length < 3 ? `${cleanUsername}_tg` : cleanUsername;
      const tgHandle = `@${paddedUsername}`;
      const displayName = (
        tgUser?.first_name
          ? `${tgUser.first_name}${tgUser.last_name ? ' ' + tgUser.last_name : ''}`
          : authUser?.displayName || 'Слушатель Monq'
      ).slice(0, VALIDATION_LIMITS.DISPLAY_NAME_MAX);
      const avatarUrl = tgUser?.photo_url || authUser?.photoURL || '';

      return {
        uid,
        ...(tgUser?.id ? { telegramId: String(tgUser.id) } : {}),
        telegramHandle: tgHandle,
        displayName,
        ...(avatarUrl ? { avatarUrl } : {}),
        subscriptionActive: false,
        lifetimePlus: false,
        paidPlusUntil: 0,
        subscriptionPlanRub: 199,
        subscriptionPlanStars: 199,
        customWallpaperUrl: guestWallpaper || '',
        savedWallpapers: guestSavedWallpapers,
        wallpaperBlur: guestBlur,
        wallpaperDim: guestDim,
        accentPreset: guestAccent,
        likedGenres: [],
        createdAt: uidFirstSeenAt,
        updatedAt: Date.now(),
      };
    };

    // 1. Instant 0ms load from local account store
    const localWs = readAccountWorkspaceLocal(uid);
    const localPaidUntil = Number(localWs?.profile?.paidPlusUntil || 0);
    const localHasValidSub = Boolean(
      localWs?.profile?.lifetimePlus || localPaidUntil > Date.now()
    );
    let workingProfile: UserProfile = localWs?.profile
      ? {
          ...localWs.profile,
          uid,
          ...(detectedTgUser?.id ? { telegramId: String(detectedTgUser.id) } : {}),
          ...(detectedTgUser?.username &&
          (localWs.profile.telegramHandle.startsWith('@monq_') ||
            localWs.profile.telegramHandle.startsWith('@id_'))
            ? { telegramHandle: `@${detectedTgUser.username}` }
            : {}),
          ...(detectedTgUser?.photo_url && !localWs.profile.avatarUrl
            ? { avatarUrl: detectedTgUser.photo_url }
            : {}),
          subscriptionActive: localHasValidSub,
          lifetimePlus: Boolean(localWs.profile.lifetimePlus),
          paidPlusUntil: localPaidUntil,
        }
      : buildProfileFromIdentity();

    const localCreatedMs = parseCreatedAtMs(workingProfile.createdAt);
    if (localCreatedMs) {
      syncEarlierFirstSeenForUid(uid, localCreatedMs);
    }

    const rawLocalTracks = localWs?.userTracks || [];
    const localTracks = rawLocalTracks.filter((t) => isEligibleMusicTrack(t, false));
    const localPlaylists = localWs?.userPlaylists || [];
    const localLikes = localWs?.likes || [];

    setProfile(workingProfile);
    setUserTracks(localTracks);
    setUserPlaylists(localPlaylists);
    setLikes(localLikes);
    if (workingProfile.lifetimePlus) setTgLifetimePlus(true);
    if (localPaidUntil > Date.now()) setPaidPlusUntil(localPaidUntil);
    if (localHasValidSub) setTgSubscriptionActive(true);

    if (!localWs) {
      writeAccountWorkspaceLocal(uid, {
        profile: workingProfile,
        userTracks: [],
        userPlaylists: [],
        likes: [],
        updatedAt: Date.now(),
      });
    }

    // Verify promo receipt strictly scoped to this UID
    try {
      const savedReceiptRaw = localStorage.getItem(`${PROMO_RECEIPT_UID_PREFIX}${uid}`);
      if (savedReceiptRaw) {
        const parsedReceipt = JSON.parse(savedReceiptRaw) as { txHash?: string; signature?: string };
        if (parsedReceipt?.txHash && parsedReceipt?.signature) {
          fetch('/api/promo/verify-receipt', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              txHash: parsedReceipt.txHash,
              signature: parsedReceipt.signature,
              uid,
            }),
          })
            .then((r) => (r.ok ? parseJsonSafe<{ valid?: boolean }>(r) : null))
            .then((resParsed) => {
              if (cancelled || activeUidRef.current !== uid) return;
              if (resParsed?.ok && resParsed.data?.valid) {
                setTgLifetimePlus(true);
                setTgSubscriptionActive(true);
                setPromoLifetimeReceipt(parsedReceipt.txHash!);
              }
            })
            .catch(() => {});
        }
      }
    } catch {
      // ignore storage errors
    }

    // 2. Fast background sync from Monq account server (/api/account/workspace)
    fetch(`/api/account/workspace?uid=${encodeURIComponent(uid)}`)
      .then((r) => (r.ok ? parseJsonSafe<{
        subscriptionActive?: boolean;
        lifetimePlus?: boolean;
        paidPlusUntil?: number;
        firstSeenAt?: number;
        bonusPlusUntil?: number;
        referralCreditsCount?: number;
        workspace?: AccountWorkspace | null;
      }>(r) : null))
      .then((parsed) => {
        const data = parsed?.ok ? parsed.data : null;
        if (!data || cancelled || activeUidRef.current !== uid) return;
        const serverLifetime = Boolean(data?.lifetimePlus);
        const serverPaidUntil = Number(data?.paidPlusUntil || 0);
        const serverSubActive = Boolean(serverLifetime || serverPaidUntil > Date.now());
        if (serverLifetime) {
          setTgLifetimePlus(true);
        }
        if (serverPaidUntil > Date.now()) {
          setPaidPlusUntil((prev) => Math.max(prev, serverPaidUntil));
        }
        if (serverSubActive) {
          setTgSubscriptionActive(true);
        }
        if (typeof data?.bonusPlusUntil === 'number' && data.bonusPlusUntil > 0) {
          setBonusPlusUntil((prev) => Math.max(prev, data.bonusPlusUntil || 0));
        }
        if (typeof data?.referralCreditsCount === 'number' && data.referralCreditsCount > 0) {
          setReferralCreditsCount((prev) => Math.max(prev, data.referralCreditsCount || 0));
        }
        if (typeof data?.firstSeenAt === 'number' && data.firstSeenAt > 0) {
          setTgTrialStartedAt((prev) =>
            prev ? Math.min(prev, data.firstSeenAt!) : data.firstSeenAt!
          );
          syncEarlierFirstSeenForUid(uid, data.firstSeenAt);
        }

        const remote = data?.workspace as AccountWorkspace | null;
        if (remote?.profile) {
          const mergeById = <T extends { id: string }>(a: T[], b: T[]): T[] => {
            const m = new Map<string, T>();
            b.forEach((x) => m.set(x.id, x));
            a.forEach((x) => m.set(x.id, x));
            return Array.from(m.values());
          };

          const cleanRemoteTracks = (remote.userTracks || []).filter((t) =>
            isEligibleMusicTrack(t, false)
          );
          const mergedTracks = mergeById(localTracks, cleanRemoteTracks);
          const mergedPlaylists = mergeById(localPlaylists, remote.userPlaylists || []);

          const likesMap = new Map<string, TrackLike>();
          (remote.likes || []).forEach((l) => likesMap.set(l.trackId, l));
          localLikes.forEach((l) => likesMap.set(l.trackId, l));
          const mergedLikes = Array.from(likesMap.values());

          const preferRemote = remote.updatedAt > (localWs?.updatedAt || 0);
          const earliestCreated = Math.min(
            ...[
              parseCreatedAtMs(remote.profile.createdAt),
              parseCreatedAtMs(workingProfile.createdAt),
              data?.firstSeenAt || null,
              uidFirstSeenAt,
            ].filter((v): v is number => typeof v === 'number' && v > 1_700_000_000_000)
          );
          syncEarlierFirstSeenForUid(uid, earliestCreated);

          const mergedProfile: UserProfile = {
            ...(preferRemote ? remote.profile : workingProfile),
            uid,
            subscriptionActive: serverSubActive,
            lifetimePlus: serverLifetime,
            paidPlusUntil: serverPaidUntil,
            createdAt: Number.isFinite(earliestCreated) ? earliestCreated : uidFirstSeenAt,
            ...(detectedTgUser?.id ? { telegramId: String(detectedTgUser.id) } : {}),
            ...(detectedTgUser?.photo_url && !(preferRemote ? remote.profile.avatarUrl : workingProfile.avatarUrl)
              ? { avatarUrl: detectedTgUser.photo_url }
              : {}),
          };

          setProfile(mergedProfile);
          setUserTracks(mergedTracks);
          setUserPlaylists(mergedPlaylists);
          setLikes(mergedLikes);
          writeAccountWorkspaceLocal(uid, {
            profile: mergedProfile,
            userTracks: mergedTracks,
            userPlaylists: mergedPlaylists,
            likes: mergedLikes,
            updatedAt: Math.max(remote.updatedAt || 0, localWs?.updatedAt || 0, Date.now()),
          });
        } else {
          // Seed server with local workspace if server has no record yet
          pushWorkspaceSync(uid, {
            profile: workingProfile,
            userTracks: localTracks,
            userPlaylists: localPlaylists,
            likes: localLikes,
            updatedAt: Date.now(),
          });
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [activeUid, authUser, detectedTgUser?.id, detectedTgUser?.username, detectedTgUser?.photo_url]);

  const allTracks = useMemo(() => {
    const map = new Map<string, Track>();
    for (const l of likes) {
      if (l.trackSnapshot && isEligibleMusicTrack(l.trackSnapshot, false)) {
        map.set(l.trackSnapshot.id, l.trackSnapshot);
      }
    }
    userTracks.forEach((t) => {
      if (isEligibleMusicTrack(t, false)) map.set(t.id, t);
    });
    return Array.from(map.values());
  }, [likes, userTracks]);

  const allPlaylists = useMemo(() => {
    const map = new Map<string, Playlist>();
    publicPlaylists.forEach((p) => map.set(p.id, p));
    userPlaylists.forEach((p) => map.set(p.id, p));
    return Array.from(map.values());
  }, [publicPlaylists, userPlaylists]);

  useEffect(() => {
    if (allTracks.length > 0 && !currentTrack && !pendingSharedTrack) {
      setQueue(allTracks);
      setCurrentTrack(allTracks[0]);
      setDuration(allTracks[0].durationSec || 180);
    }
  }, [allTracks, currentTrack, pendingSharedTrack]);

  const publicCommunityPlaylists = useMemo(
    () => allPlaylists.filter((p) => p.isPublic),
    [allPlaylists]
  );

  const waveRecommendations = useMemo(() => {
    return buildPersonalWaveQueue(
      allTracks,
      likes,
      profile?.likedGenres || [],
      waveSettings,
      currentTrack?.id,
      skippedWaveIdsRef.current
    );
  }, [allTracks, likes, profile?.likedGenres, waveSettings, currentTrack?.id, skippedWaveVersion]);

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return null;
    return {
      tracks: allTracks.filter(
        (t) =>
          t.title.toLowerCase().includes(q) ||
          t.artist.toLowerCase().includes(q) ||
          t.genre.toLowerCase().includes(q) ||
          t.creatorTelegram.toLowerCase().includes(q)
      ),
      playlists: publicCommunityPlaylists.filter(
        (p) =>
          p.title.toLowerCase().includes(q) ||
          p.primaryGenre.toLowerCase().includes(q) ||
          p.ownerTelegram.toLowerCase().includes(q)
      ),
    };
  }, [searchQuery, allTracks, publicCommunityPlaylists]);

  const [onlineSearchTracks, setOnlineSearchTracks] = useState<Track[]>([]);
  const [onlineSearching, setOnlineSearching] = useState(false);
  const [onlineSearchError, setOnlineSearchError] = useState('');
  const onlineSearchCacheRef = useRef<Map<string, Track[]>>(new Map());
  const onlineSearchAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const raw = searchQuery.trim();
    if (raw.length < 2) {
      if (onlineSearchAbortRef.current) {
        onlineSearchAbortRef.current.abort();
        onlineSearchAbortRef.current = null;
      }
      setOnlineSearchTracks([]);
      setOnlineSearching(false);
      setOnlineSearchError('');
      return;
    }

    const key = raw.toLowerCase();
    const cached = onlineSearchCacheRef.current.get(key);
    if (cached) {
      if (onlineSearchAbortRef.current) {
        onlineSearchAbortRef.current.abort();
        onlineSearchAbortRef.current = null;
      }
      setOnlineSearchTracks(cached);
      setOnlineSearching(false);
      setOnlineSearchError('');
      warmAudioUrl(cached[0]?.audioUrl);
      warmAudioUrl(cached[1]?.audioUrl);
      return;
    }

    const timer = window.setTimeout(async () => {
      if (onlineSearchAbortRef.current) {
        onlineSearchAbortRef.current.abort();
      }
      const ctrl = new AbortController();
      onlineSearchAbortRef.current = ctrl;
      setOnlineSearching(true);
      setOnlineSearchError('');
      try {
        const resp = await fetch('/api/search-tracks', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ query: raw }),
          signal: ctrl.signal,
        });
        const parsed = await parseJsonSafe<{
          items?: Array<{
            id: string;
            title: string;
            artist: string;
            durationSec: number;
            coverUrl?: string;
            audioUrl: string;
            sourceType?: TrackSourceType;
            genre?: string;
            mood?: string;
            bpm?: number;
          }>;
        }>(resp, 'Не удалось выполнить поиск треков');
        if (ctrl.signal.aborted) return;
        if (!parsed.ok || !parsed.data || !Array.isArray(parsed.data.items)) {
          throw new Error(parsed.errorMessage || 'Не удалось выполнить поиск треков');
        }
        const now = Date.now();
        const mapped: Track[] = parsed.data.items
          .filter((item) => isEligibleMusicTrack(item, false))
          .map((item, idx) => ({
            id: item.id,
            title: item.title,
            artist: item.artist,
            genre: item.genre || 'Electronic',
            mood: item.mood || 'Ночной драйв',
            bpm: item.bpm || 122,
            durationSec: item.durationSec || 180,
            coverUrl: item.coverUrl || COVER_PRESETS[idx % COVER_PRESETS.length],
            audioUrl: item.audioUrl,
            sourceType: item.sourceType || 'soundcloud',
            ownerUid: 'global_search',
            creatorTelegram: item.id.startsWith('au_')
              ? 'Audius'
              : item.sourceType === 'youtube'
                ? 'YouTube'
                : item.sourceType === 'soundcloud'
                  ? 'SoundCloud'
                  : 'Monq',
            isPublic: false,
            playsCount: 0,
            createdAt: now,
            updatedAt: now,
          }));
        if (mapped.length > 0) {
          if (onlineSearchCacheRef.current.size >= 60) {
            const oldest = onlineSearchCacheRef.current.keys().next().value;
            if (oldest) onlineSearchCacheRef.current.delete(oldest);
          }
          onlineSearchCacheRef.current.set(key, mapped);
        }
        setOnlineSearchTracks(mapped);
        warmAudioUrl(mapped[0]?.audioUrl);
        warmAudioUrl(mapped[1]?.audioUrl);
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError' || ctrl.signal.aborted) return;
        setOnlineSearchTracks([]);
        setOnlineSearchError(err instanceof Error ? err.message : 'Ошибка поиска');
      } finally {
        if (onlineSearchAbortRef.current === ctrl) {
          onlineSearchAbortRef.current = null;
          setOnlineSearching(false);
        }
      }
    }, 300);

    return () => {
      window.clearTimeout(timer);
    };
  }, [searchQuery]);

  const { beforeTracks, afterTracks } = useMemo(() => {
    const pool = queue.length > 0 ? queue : waveRecommendations;
    if (pool.length === 0) {
      return { beforeTracks: [] as Track[], afterTracks: [] as Track[] };
    }
    const currIdx = currentTrack ? pool.findIndex((t) => t.id === currentTrack.id) : 0;
    const baseIdx = currIdx >= 0 ? currIdx : 0;

    // Earlier tracks (most recent first, up to 6)
    const prevList: Track[] = [];
    for (const t of recentHistory) {
      if (t.id !== currentTrack?.id && !prevList.some((x) => x.id === t.id)) {
        prevList.push(t);
      }
      if (prevList.length >= 6) break;
    }
    for (let offset = 1; prevList.length < 6 && offset < pool.length; offset++) {
      const candidate = pool[(baseIdx - offset + pool.length) % pool.length];
      if (candidate && candidate.id !== currentTrack?.id && !prevList.some((x) => x.id === candidate.id)) {
        prevList.push(candidate);
      }
    }

    // Upcoming tracks (next up to 10)
    const nextList: Track[] = [];
    for (let offset = 1; nextList.length < 10 && offset < pool.length; offset++) {
      const candidate = pool[(baseIdx + offset) % pool.length];
      if (candidate && candidate.id !== currentTrack?.id && !nextList.some((x) => x.id === candidate.id)) {
        nextList.push(candidate);
      }
    }

    return { beforeTracks: prevList, afterTracks: nextList };
  }, [queue, waveRecommendations, currentTrack, recentHistory]);

  // Track Comments Loader (Fast local + API + optional non-blocking Firestore)
  useEffect(() => {
    const trackId = currentTrack?.id;
    if (!trackId) {
      setTrackComments([]);
      return;
    }
    const localCmts = readTrackCommentsLocal(trackId);
    setTrackComments(localCmts);

    fetch(`/api/catalog/comments/${encodeURIComponent(trackId)}`)
      .then((r) => (r.ok ? parseJsonSafe<{ comments?: TrackComment[] }>(r) : null))
      .then((parsed) => {
        const data = parsed?.ok ? parsed.data : null;
        if (Array.isArray(data?.comments) && data.comments.length > 0) {
          const m = new Map<string, TrackComment>();
          localCmts.forEach((c) => m.set(c.id, c));
          data.comments.forEach((c) => m.set(c.id, c));
          const merged = Array.from(m.values()).sort((a, b) => a.timestampSec - b.timestampSec);
          setTrackComments(merged);
          writeTrackCommentsLocal(trackId, merged);
        }
      })
      .catch(() => {});

    const q = query(collection(db, 'track_comments'), where('trackId', '==', trackId), limit(40));
    const unsub = onSnapshot(
      q,
      (snap) => {
        if (snap.empty) return;
        const list = snap.docs
          .map((d) => d.data() as TrackComment)
          .sort((a, b) => a.timestampSec - b.timestampSec);
        setTrackComments((prev) => {
          const m = new Map<string, TrackComment>();
          prev.forEach((c) => m.set(c.id, c));
          list.forEach((c) => m.set(c.id, c));
          return Array.from(m.values()).sort((a, b) => a.timestampSec - b.timestampSec);
        });
      },
      () => {}
    );
    return unsub;
  }, [currentTrack?.id]);

  // Deep-link ?track=<id> once catalog loads or via /api/share/track/<token>
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const sharedTrackId = params.get('track');
    if (sharedTrackId) {
      const found = allTracks.find((t) => t.id === sharedTrackId);
      if (found) {
        setPendingSharedTrack(found);
      } else if (!pendingSharedTrack) {
        fetch(`/api/share/track/${encodeURIComponent(sharedTrackId)}`)
          .then((r) => (r.ok ? parseJsonSafe<{ ok?: boolean; track?: Track }>(r) : null))
          .then((parsed) => {
            const shared = parsed?.ok ? parsed.data?.track : null;
            if (shared && shared.audioUrl) setPendingSharedTrack(shared);
          })
          .catch(() => {});
      }
    }
  }, [allTracks]);

  // Immediately play a track opened from a shared Telegram link inside Mini App
  useEffect(() => {
    if (!pendingSharedTrack) return;
    const target = pendingSharedTrack;
    setPendingSharedTrack(null);
    warmAudioUrl(target.audioUrl);
    setSearchQuery('');
    setSelectedPlaylist(null);
    setActiveSection('preferences');
    setWaveModeActive(false);
    setQueue((prev) => [target, ...prev.filter((t) => t.id !== target.id)]);
    setCurrentTrack(target);
    setDuration(target.durationSec || 180);
    setIsPlaying(true);
  }, [pendingSharedTrack]);

  // Real-time "Волна на двоих" Room Listener (Fast API Polling + Optional Firestore)
  useEffect(() => {
    if (!activeRoomId) {
      setActiveRoom(null);
      return;
    }

    const applyRoomState = (room: ListeningRoom) => {
      setActiveRoom(room);
      if (activeUid && profile && room.hostUid !== activeUid && room.guestUid !== activeUid) {
        fetch(`/api/rooms/${encodeURIComponent(activeRoomId)}/sync`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            guestUid: activeUid,
            guestTelegram: profile.telegramHandle,
          }),
        }).catch(() => {});
      }

      if (!activeUid || room.hostUid !== activeUid) {
        isRemoteRoomSyncRef.current = true;
        const targetTrack = allTracks.find((t) => t.id === room.trackId);
        if (targetTrack && currentTrack?.id !== targetTrack.id) {
          setCurrentTrack(targetTrack);
        }
        setIsPlaying(room.isPlaying);
        const activeAudio = getActiveAudio();
        if (activeAudio && Math.abs(activeAudio.currentTime - room.positionSec) > 2.5) {
          activeAudio.currentTime = room.positionSec;
          setCurrentTime(room.positionSec);
        }
        setTimeout(() => {
          isRemoteRoomSyncRef.current = false;
        }, 250);
      }
    };

    const pollRoom = () => {
      fetch(`/api/rooms/${encodeURIComponent(activeRoomId)}`)
        .then((r) => (r.ok ? parseJsonSafe<{ room?: ListeningRoom }>(r) : null))
        .then((parsed) => {
          const data = parsed?.ok ? parsed.data : null;
          if (data?.room) applyRoomState(data.room);
        })
        .catch(() => {});
    };

    pollRoom();
    const pollTimer = setInterval(pollRoom, 2500);

    const roomRef = doc(db, 'listening_rooms', activeRoomId);
    const unsub = onSnapshot(
      roomRef,
      (snap) => {
        if (!snap.exists()) return;
        applyRoomState(snap.data() as ListeningRoom);
      },
      () => {}
    );
    return () => {
      clearInterval(pollTimer);
      unsub();
    };
  }, [activeRoomId, activeUid, profile, allTracks]);

  // Host pushes track/play changes to active Duo Wave room
  useEffect(() => {
    if (
      !activeRoomId ||
      !activeRoom ||
      !activeUid ||
      activeRoom.hostUid !== activeUid ||
      !currentTrack ||
      isRemoteRoomSyncRef.current
    ) {
      return;
    }
    if (activeRoom.trackId === currentTrack.id && activeRoom.isPlaying === isPlaying) {
      return;
    }
    const payload = {
      trackId: currentTrack.id,
      isPlaying,
      positionSec: Math.floor(getActiveAudio()?.currentTime || 0),
    };
    fetch(`/api/rooms/${encodeURIComponent(activeRoomId)}/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }).catch(() => {});
    if (authUser) {
      updateDoc(doc(db, 'listening_rooms', activeRoomId), {
        ...payload,
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    }
  }, [activeRoomId, activeRoom, activeUid, authUser, currentTrack?.id, isPlaying]);

  useEffect(() => {
    if (activeRoom) {
      setOpenDroplet('duo');
    }
  }, [activeRoom?.id]);

  const activeWallpaper = profile?.customWallpaperUrl ?? guestWallpaper;
  const activeSavedWallpapers = profile?.savedWallpapers ?? guestSavedWallpapers;
  const activeBlur = profile?.wallpaperBlur ?? guestBlur;
  const activeDim = profile?.wallpaperDim ?? guestDim;
  const activeAccent: AccentPreset = profile?.accentPreset ?? guestAccent;
  const accent = ACCENT_THEMES[activeAccent];

  const effectiveBonusUntil = Math.max(bonusPlusUntil, Number(profile?.bonusPlusUntil || 0));
  const bonusMsLeft = Math.max(0, effectiveBonusUntil - nowMs);
  const bonusDaysLeft = bonusMsLeft > 0 ? Math.ceil(bonusMsLeft / (24 * 60 * 60 * 1000)) : 0;
  const effectivePaidPlusUntil = Math.max(paidPlusUntil, Number(profile?.paidPlusUntil || 0));
  const paidPlusMsLeft = Math.max(0, effectivePaidPlusUntil - nowMs);
  const isLifetimeSubscription = Boolean(
    tgLifetimePlus || profile?.lifetimePlus || promoLifetimeReceipt
  );
  const isPaidSubscription = Boolean(isLifetimeSubscription || paidPlusMsLeft > 0);
  const hasPlusAccess = Boolean(
    isPaidSubscription || bonusMsLeft > 0 || tgSubscriptionActive
  );
  const entryTimestampMs = useMemo(() => {
    const uidLocalFirstSeen = getOrCreateFirstSeenForUid(activeUid || 'guest');
    const candidates = [
      parseCreatedAtMs(profile?.createdAt),
      tgTrialStartedAt,
      uidLocalFirstSeen,
    ].filter((v): v is number => typeof v === 'number' && v > 1_700_000_000_000);
    if (candidates.length === 0) return uidLocalFirstSeen;
    return Math.min(...candidates);
  }, [activeUid, profile?.createdAt, tgTrialStartedAt]);

  const trialEndsAtMs = entryTimestampMs + TRIAL_DURATION_MS;
  const trialMsLeft = Math.max(0, trialEndsAtMs - nowMs);
  const isTrialActive = trialMsLeft > 0;
  const isTrialExpired = !hasPlusAccess && !isTrialActive;
  const trialDaysLeft = Math.max(0, Math.floor(trialMsLeft / (24 * 60 * 60 * 1000)));
  const hasListeningAccess = hasPlusAccess || isTrialActive;
  hasListeningAccessRef.current = hasListeningAccess;

  useEffect(() => {
    if (isPlaying && hasListeningAccess) {
      ensureKeepAliveAudio();
    } else {
      suspendKeepAliveAudio();
    }
  }, [isPlaying, hasListeningAccess]);

  useEffect(() => {
    if (isTrialExpired && isPlaying) {
      setIsPlaying(false);
    }
  }, [isTrialExpired, isPlaying]);

  const setDeckFadeGains = (fade0: number, fade1: number) => {
    const vol = volumeRef.current;
    const d0 = deck0Ref.current;
    const d1 = deck1Ref.current;
    if (d0) d0.volume = Math.max(0, Math.min(1, fade0 * vol));
    if (d1) d1.volume = Math.max(0, Math.min(1, fade1 * vol));
  };

  const handleChangeCrossfade = (nextCf: CrossfadeSec) => {
    setCrossfadeSec(nextCf);
    saveCrossfadeSec(nextCf);
  };

  useEffect(() => {
    if (!crossfadeRafRef.current) {
      setDeckFadeGains(activeDeckRef.current === 0 ? 1 : 0, activeDeckRef.current === 1 ? 1 : 0);
    }
  }, [volume]);

  useEffect(() => {
    if (!currentTrack) return;
    const activeIdx = activeDeckRef.current;
    const standbyIdx: 0 | 1 = activeIdx === 0 ? 1 : 0;
    const activeAudio = getDeckAudio(activeIdx);
    const standbyAudio = getDeckAudio(standbyIdx);
    if (!activeAudio) return;

    const resolvedUrl = getPlayableAudioUrl(currentTrack.audioUrl);

    if (!isPlaying || !hasListeningAccess) {
      if (crossfadeRafRef.current) {
        cancelAnimationFrame(crossfadeRafRef.current);
        crossfadeRafRef.current = 0;
      }
      isAutoCrossfadingRef.current = false;
      activeAudio.pause();
      standbyAudio?.pause();
      setDeckFadeGains(activeIdx === 0 ? 1 : 0, activeIdx === 1 ? 1 : 0);
      return;
    }

    const preloaded = crossfadePreloadedRef.current;
    if (
      preloaded &&
      preloaded.deckIdx === activeIdx &&
      (preloaded.url === resolvedUrl || isSameTrackPlaybackUrl(preloaded.url, currentTrack.audioUrl))
    ) {
      crossfadePreloadedRef.current = null;
      return;
    }

    if (crossfadeRafRef.current) {
      cancelAnimationFrame(crossfadeRafRef.current);
      crossfadeRafRef.current = 0;
    }
    isAutoCrossfadingRef.current = false;
    standbyAudio?.pause();
    if (standbyAudio && standbyAudio.currentTime > 0) standbyAudio.currentTime = 0;
    setDeckFadeGains(activeIdx === 0 ? 1 : 0, activeIdx === 1 ? 1 : 0);

    const safePlayAudio = (audio: HTMLAudioElement, trackTitle?: string) => {
      audio.play().catch((err: unknown) => {
        const name = (err as { name?: string })?.name;
        if (name === 'AbortError') return;
        if (name === 'NotAllowedError') {
          setIsPlaying(false);
          if (trackTitle) {
            showToast(`Нажмите Play, чтобы включить «${trackTitle}»`);
          }
        }
      });
    };

    if (!isDeckAssignedToTrack(activeIdx, currentTrack.audioUrl)) {
      setCurrentTime(0);
      setDuration(currentTrack.durationSec || 28);
      attachDeckSource(activeIdx, currentTrack.audioUrl, {
        autoPlay: true,
        trackTitle: currentTrack.title,
      });
      return;
    }

    safePlayAudio(activeAudio, currentTrack.title);
  }, [currentTrack, isPlaying, hasListeningAccess]);

  // Active playback stall watchdog: recovers if mobile audio freezes (e.g. ~19s HLS boundary stall)
  useEffect(() => {
    if (!isPlaying || !hasListeningAccess || !currentTrack) {
      stallStateRef.current = { trackId: '', lastTime: -1, stuckMs: 0, fallbackAttempted: false };
      return;
    }

    const switchToFallbackStream = (activeAudio: HTMLAudioElement, track: Track) => {
      const activeIdx = activeDeckRef.current;
      const fallbackUrl = getDirectFallbackUrl(track.audioUrl);
      if (!fallbackUrl || deckLogicalUrlRef.current[activeIdx] === fallbackUrl) return false;
      const resumePos = Number.isFinite(activeAudio.currentTime) ? activeAudio.currentTime : 0;
      attachDeckSource(activeIdx, track.audioUrl, {
        autoPlay: true,
        forceDirect: true,
        resumePos,
        trackTitle: track.title,
      });
      return true;
    };

    const timer = window.setInterval(() => {
      const activeAudio = getActiveAudio();
      const cur = currentTrackRef.current;
      if (!activeAudio || !cur || !isPlayingRef.current || !hasListeningAccessRef.current) return;
      if (activeAudio.ended) return;

      const curPos = Number.isFinite(activeAudio.currentTime) ? activeAudio.currentTime : 0;
      const st = stallStateRef.current;
      if (st.trackId !== cur.id) {
        stallStateRef.current = { trackId: cur.id, lastTime: curPos, stuckMs: 0, fallbackAttempted: false };
        return;
      }

      if (Math.abs(curPos - st.lastTime) >= 0.25) {
        st.lastTime = curPos;
        st.stuckMs = 0;
        return;
      }

      st.stuckMs += 1200;
      if (st.stuckMs >= 4800 && st.stuckMs < 6200) {
        if (activeAudio.paused) {
          activeAudio.play().catch(() => {});
        }
        warmAudioUrl(cur.audioUrl);
      } else if (st.stuckMs >= 8400 && !st.fallbackAttempted) {
        st.fallbackAttempted = true;
        errorFallbackTrackIdRef.current = cur.id;
        switchToFallbackStream(activeAudio, cur);
      } else if (st.stuckMs >= 15600) {
        st.stuckMs = 0;
        handleDeckError(activeDeckRef.current);
      }
    }, 1200);

    return () => window.clearInterval(timer);
  }, [isPlaying, hasListeningAccess, currentTrack?.id]);

  // Continuous pre-loader: warms & pre-downloads upcoming tracks into browser RAM / HLS cache while current track plays
  const nextWarmTrackId = afterTracks[0]?.id;
  const nextWarmAudioUrl = afterTracks[0]?.audioUrl;
  const afterNextWarmAudioUrl = afterTracks[1]?.audioUrl;

  useEffect(() => {
    if (!currentTrack || !hasListeningAccess) return;

    if (!isPlaying && currentTrack.audioUrl) {
      warmAudioUrl(currentTrack.audioUrl);
      const activeIdx = activeDeckRef.current;
      const activeAudio = getDeckAudio(activeIdx);
      if (activeAudio && !isDeckAssignedToTrack(activeIdx, currentTrack.audioUrl)) {
        activeAudio.pause();
        attachDeckSource(activeIdx, currentTrack.audioUrl, { autoPlay: false });
      }
    }

    if (!nextWarmAudioUrl || !nextWarmTrackId || nextWarmTrackId === currentTrack.id) {
      return;
    }

    const controller = new AbortController();
    const resolvedNextUrl = getPlayableAudioUrl(nextWarmAudioUrl);
    const isPageHidden = typeof document !== 'undefined' && document.hidden;

    const standbyTimer = window.setTimeout(() => {
      warmAudioUrl(nextWarmAudioUrl, controller.signal);
      if (isPlaying) {
        prefetchNextTrackAudio(nextWarmAudioUrl, controller.signal);
      }

      // Only pre-load the standby <audio> deck when foregrounded AND crossfade is enabled;
      // keeping single-deck playback when crossfade is off preserves mobile background unlock.
      if (
        isPlaying &&
        !isAutoCrossfadingRef.current &&
        crossfadeSecRef.current > 0 &&
        !isPageHidden
      ) {
        const standbyIdx: 0 | 1 = activeDeckRef.current === 0 ? 1 : 0;
        const standbyAudio = getDeckAudio(standbyIdx);
        if (standbyAudio && !isDeckAssignedToTrack(standbyIdx, nextWarmAudioUrl)) {
          standbyAudio.pause();
          standbyAudio.volume = 0;
          attachDeckSource(standbyIdx, nextWarmAudioUrl, { autoPlay: false });
        }
        standbyPreloadedRef.current = { deckIdx: standbyIdx, url: resolvedNextUrl };
      }
    }, isPlaying ? 350 : 180);

    const track3Timer = window.setTimeout(() => {
      if (afterNextWarmAudioUrl && afterNextWarmAudioUrl !== nextWarmAudioUrl) {
        warmAudioUrl(afterNextWarmAudioUrl, controller.signal);
        if (isPlaying) {
          prefetchNextTrackAudio(afterNextWarmAudioUrl, controller.signal);
        }
      }
    }, isPlaying ? 1600 : 700);

    return () => {
      window.clearTimeout(standbyTimer);
      window.clearTimeout(track3Timer);
      controller.abort();
    };
  }, [
    currentTrack?.id,
    currentTrack?.audioUrl,
    nextWarmTrackId,
    nextWarmAudioUrl,
    afterNextWarmAudioUrl,
    isPlaying,
    hasListeningAccess,
  ]);

  const syncMediaSessionMetadataSync = (track: Track | null) => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    if (!track) {
      ms.metadata = null;
      ms.playbackState = 'none';
      return;
    }
    const fallbackArt = new URL('/pwa-512x512.png', window.location.origin).href;
    let coverArt = fallbackArt;
    if (track.coverUrl) {
      try {
        coverArt = new URL(track.coverUrl, window.location.origin).href;
      } catch {
        coverArt = fallbackArt;
      }
    }
    try {
      ms.metadata = new MediaMetadata({
        title: track.title || 'Monq',
        artist: track.artist || 'Monq',
        album: 'Monq Music',
        artwork: [
          { src: coverArt, sizes: '512x512' },
          { src: coverArt, sizes: '192x192' },
          { src: fallbackArt, sizes: '512x512', type: 'image/png' },
        ],
      });
      if (hasListeningAccess) {
        ms.playbackState = 'playing';
      }
    } catch {
      // Ignore MediaMetadata errors on restricted platforms
    }
  };

  const pushHistoryAndSetTrack = (nextTrack: Track) => {
    if (currentTrack && currentTrack.id !== nextTrack.id) {
      setRecentHistory((prev) =>
        [currentTrack, ...prev.filter((t) => t.id !== currentTrack.id && t.id !== nextTrack.id)].slice(0, 8)
      );
    }
    setCurrentTrack(nextTrack);
  };

  const transitionToTrack = (
    nextTrack: Track,
    fadeDurationSec: number,
    options?: { keepSameDeck?: boolean }
  ) => {
    const oldIdx = activeDeckRef.current;
    const newIdx: 0 | 1 = oldIdx === 0 ? 1 : 0;
    const outgoing = getDeckAudio(oldIdx);
    const incoming = getDeckAudio(newIdx);
    const resolvedUrl = getPlayableAudioUrl(nextTrack.audioUrl);
    const isPageHidden = typeof document !== 'undefined' && document.hidden;
    const isStandbyReady =
      !options?.keepSameDeck &&
      !isPageHidden &&
      Boolean(incoming) &&
      standbyPreloadedRef.current?.deckIdx === newIdx &&
      standbyPreloadedRef.current?.url === resolvedUrl &&
      isDeckAssignedToTrack(newIdx, nextTrack.audioUrl);

    ensureKeepAliveAudio();
    // Update OS Lock Screen / MediaSession synchronously before switching src
    syncMediaSessionMetadataSync(nextTrack);

    if (
      !options?.keepSameDeck &&
      !isPageHidden &&
      fadeDurationSec > 0 &&
      outgoing &&
      incoming &&
      isPlaying &&
      hasListeningAccess &&
      !outgoing.paused &&
      (outgoing.src || deckLogicalUrlRef.current[oldIdx])
    ) {
      if (crossfadeRafRef.current) {
        cancelAnimationFrame(crossfadeRafRef.current);
        crossfadeRafRef.current = 0;
      }

      if (!isStandbyReady) {
        attachDeckSource(newIdx, nextTrack.audioUrl, {
          autoPlay: true,
          trackTitle: nextTrack.title,
        });
      } else {
        incoming.currentTime = 0;
        incoming.play().catch(() => {});
      }
      standbyPreloadedRef.current = null;

      setDeckFadeGains(oldIdx === 0 ? 1 : 0, oldIdx === 1 ? 1 : 0);

      activeDeckRef.current = newIdx;
      crossfadePreloadedRef.current = { deckIdx: newIdx, url: resolvedUrl };
      setCurrentTime(0);
      setDuration(
        Number.isFinite(incoming.duration) && incoming.duration > 0
          ? incoming.duration
          : nextTrack.durationSec || 30
      );
      pushHistoryAndSetTrack(nextTrack);
      setIsPlaying(true);

      const startedAt = performance.now();
      const durationMs = Math.max(350, fadeDurationSec * 1000);

      const stepFade = () => {
        if (typeof document !== 'undefined' && document.hidden) {
          outgoing.pause();
          outgoing.currentTime = 0;
          setDeckFadeGains(newIdx === 0 ? 1 : 0, newIdx === 1 ? 1 : 0);
          crossfadeRafRef.current = 0;
          isAutoCrossfadingRef.current = false;
          return;
        }
        const elapsed = performance.now() - startedAt;
        const p = Math.min(1, elapsed / durationMs);
        const outGain = Math.cos((p * Math.PI) / 2);
        const inGain = Math.sin((p * Math.PI) / 2);

        if (newIdx === 0) {
          setDeckFadeGains(inGain, outGain);
        } else {
          setDeckFadeGains(outGain, inGain);
        }

        if (p < 1) {
          crossfadeRafRef.current = requestAnimationFrame(stepFade);
        } else {
          outgoing.pause();
          outgoing.currentTime = 0;
          setDeckFadeGains(newIdx === 0 ? 1 : 0, newIdx === 1 ? 1 : 0);
          crossfadeRafRef.current = 0;
          isAutoCrossfadingRef.current = false;
        }
      };

      crossfadeRafRef.current = requestAnimationFrame(stepFade);
      return;
    }

    if (crossfadeRafRef.current) {
      cancelAnimationFrame(crossfadeRafRef.current);
      crossfadeRafRef.current = 0;
    }
    isAutoCrossfadingRef.current = false;

    let knownDuration = nextTrack.durationSec || 30;
    if (!options?.keepSameDeck && !isPageHidden && fadeDurationSec > 0 && isStandbyReady && incoming) {
      if (outgoing) {
        outgoing.pause();
        outgoing.currentTime = 0;
      }
      activeDeckRef.current = newIdx;
      standbyPreloadedRef.current = null;
      setDeckFadeGains(newIdx === 0 ? 1 : 0, newIdx === 1 ? 1 : 0);
      if (Number.isFinite(incoming.duration) && incoming.duration > 0) {
        knownDuration = incoming.duration;
      }
      if (hasListeningAccess) {
        incoming.currentTime = 0;
        crossfadePreloadedRef.current = { deckIdx: newIdx, url: resolvedUrl };
        incoming.play().catch((err: unknown) => {
          if ((err as { name?: string })?.name === 'NotAllowedError') {
            setIsPlaying(false);
          }
        });
      }
    } else {
      // Keep playback strictly on the SAME user-unlocked audio element for reliable mobile background auto-advance.
      // Never call .load() or mutate currentTime before metadata on fresh src during background ended->play!
      if (incoming) {
        incoming.pause();
      }
      standbyPreloadedRef.current = null;
      setDeckFadeGains(oldIdx === 0 ? 1 : 0, oldIdx === 1 ? 1 : 0);

      if (outgoing && hasListeningAccessRef.current) {
        crossfadePreloadedRef.current = { deckIdx: oldIdx, url: resolvedUrl };
        if (!isDeckAssignedToTrack(oldIdx, nextTrack.audioUrl)) {
          attachDeckSource(oldIdx, nextTrack.audioUrl, {
            autoPlay: true,
            trackTitle: nextTrack.title,
          });
        } else {
          outgoing.currentTime = 0;
          outgoing.play().catch((err: unknown) => {
            if ((err as { name?: string })?.name === 'NotAllowedError' && !options?.keepSameDeck) {
              setIsPlaying(false);
            }
          });
        }
      }
    }

    setCurrentTime(0);
    setDuration(knownDuration);
    pushHistoryAndSetTrack(nextTrack);
    setIsPlaying(true);
  };

  const guardListeningAccess = (): boolean => {
    if (hasListeningAccess) return true;
    setIsPlaying(false);
    setPlusModalOpen(true);
    showToast('7 дней бесплатного доступа завершились — подключите Monq Plus (199 ₽)');
    return false;
  };

  const handleTogglePlay = () => {
    if (isPlaying) {
      if (crossfadeRafRef.current) {
        cancelAnimationFrame(crossfadeRafRef.current);
        crossfadeRafRef.current = 0;
      }
      isAutoCrossfadingRef.current = false;
      deck0Ref.current?.pause();
      deck1Ref.current?.pause();
      setIsPlaying(false);
      return;
    }
    if (!guardListeningAccess()) return;
    if (!currentTrack) return;
    ensureKeepAliveAudio();
    audioErrorStreakRef.current = 0;
    const activeIdx = activeDeckRef.current;
    const activeAudio = getDeckAudio(activeIdx);
    if (activeAudio) {
      const resolvedUrl = getPlayableAudioUrl(currentTrack.audioUrl);
      crossfadePreloadedRef.current = {
        deckIdx: activeIdx,
        url: resolvedUrl,
      };
      setDeckFadeGains(activeIdx === 0 ? 1 : 0, activeIdx === 1 ? 1 : 0);
      if (!isDeckAssignedToTrack(activeIdx, currentTrack.audioUrl)) {
        attachDeckSource(activeIdx, currentTrack.audioUrl, {
          autoPlay: true,
          trackTitle: currentTrack.title,
        });
      } else {
        activeAudio.play().catch(() => {});
      }
    }
    setIsPlaying(true);
  };

  const playTrack = (track: Track, customQueue?: Track[]) => {
    if (!guardListeningAccess()) return;
    audioErrorStreakRef.current = 0;
    if (customQueue) {
      setWaveModeActive(false);
      setQueue(customQueue);
    }
    if (currentTrack?.id === track.id) {
      handleTogglePlay();
      return;
    }

    // Manual track clicks always switch immediately without fade delay
    transitionToTrack(track, 0);

    if (authUser) {
      updateDoc(doc(db, 'tracks', track.id), {
        playsCount: (track.playsCount || 0) + 1,
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    }
  };

  const mapRemoteTracks = (
    items: Array<{
      id: string;
      title: string;
      artist: string;
      durationSec: number;
      coverUrl?: string;
      audioUrl: string;
      sourceType?: TrackSourceType;
      genre?: string;
      mood?: string;
      bpm?: number;
    }>,
    ownerUid: string
  ): Track[] => {
    const now = Date.now();
    return items
      .filter((item) => isEligibleMusicTrack(item, true))
      .map((item, idx) => ({
        id: item.id,
        title: item.title,
        artist: item.artist,
        genre: item.genre || 'Electronic',
        mood: item.mood || 'Ночной драйв',
        bpm: item.bpm || 122,
        durationSec: item.durationSec || 180,
        coverUrl: item.coverUrl || COVER_PRESETS[idx % COVER_PRESETS.length],
        audioUrl: item.audioUrl,
        sourceType: item.sourceType || 'soundcloud',
        ownerUid,
        creatorTelegram: item.id.startsWith('au_')
          ? 'Audius'
          : item.sourceType === 'youtube'
            ? 'YouTube'
            : item.sourceType === 'soundcloud'
              ? 'SoundCloud'
              : 'Monq',
        isPublic: false,
        playsCount: 0,
        createdAt: now,
        updatedAt: now,
      }));
  };

  const fetchWaveQueueBatch = async (
    settingsToUse: WaveSettings,
    options: {
      append?: boolean;
      autoPlay?: boolean;
      forceFresh?: boolean;
      nudgeAfterLike?: boolean;
      likesOverride?: TrackLike[];
    } = {}
  ) => {
    const {
      append = false,
      autoPlay = false,
      forceFresh = false,
      nudgeAfterLike = false,
      likesOverride,
    } = options;
    const effectiveLikes = likesOverride ?? likes;
    const isBackgroundUpdate = append || nudgeAfterLike;
    const reqSig = `${settingsToUse.mood}|${settingsToUse.genreFocus}|${settingsToUse.discovery}`;

    if (append) {
      if (waveReplenishingRef.current) return;
      waveReplenishingRef.current = true;
    } else if (!nudgeAfterLike) {
      if (
        !forceFresh &&
        waveFetchAbortRef.current &&
        waveInFlightSigRef.current === reqSig
      ) {
        if (autoPlay) {
          pendingWaveAutoPlayRef.current = true;
          setWaveLoading(true);
        }
        return;
      }
      if (waveFetchAbortRef.current) {
        waveFetchAbortRef.current.abort();
      }
      pendingWaveAutoPlayRef.current = autoPlay;
      waveInFlightSigRef.current = reqSig;
      if (autoPlay) {
        setWaveLoading(true);
      }
    }

    const ctrl = new AbortController();
    if (!isBackgroundUpdate) {
      waveFetchAbortRef.current = ctrl;
    }

    try {
      const seeds = extractTasteSeeds(
        allTracks,
        effectiveLikes,
        recentHistory,
        forceFresh ? null : currentTrack,
        profile?.likedGenres || [],
        skippedWaveIdsRef.current
      );

      const excludeIdSet = new Set<string>(skippedWaveIdsRef.current);
      const excludeKeySet = new Set<string>();
      const excludeArtistSet = new Set<string>();
      const addExcluded = (tr?: Track | null) => {
        if (!tr) return;
        excludeIdSet.add(tr.id);
        const key = `${tr.artist}::${tr.title}`.toLowerCase().trim();
        if (key.length > 3) excludeKeySet.add(key);
        const artKey = normalizeArtistKey(tr.artist);
        if (artKey) excludeArtistSet.add(artKey);
      };

      recentHistory.forEach(addExcluded);
      if (append || forceFresh || nudgeAfterLike) {
        addExcluded(currentTrack);
      }
      if (append || nudgeAfterLike) {
        queue.slice(-12).forEach(addExcluded);
      }
      if (settingsToUse.discovery === 'discovery') {
        seeds.seedArtists.forEach((a) => {
          const artKey = normalizeArtistKey(a);
          if (artKey) excludeArtistSet.add(artKey);
        });
      }

      const resp = await fetch('/api/wave', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          seedArtists: seeds.seedArtists,
          seedGenres: seeds.seedGenres,
          seedScIds: seeds.seedScIds,
          genreFocus: settingsToUse.genreFocus,
          mood: settingsToUse.mood,
          discovery: settingsToUse.discovery,
          excludeIds: Array.from(excludeIdSet).slice(0, 80),
          excludeKeys: Array.from(excludeKeySet).slice(0, 80),
          excludeArtists: Array.from(excludeArtistSet).slice(0, 40),
        }),
        signal: ctrl.signal,
      });

      const parsed = await parseJsonSafe<{
        items?: Array<{
          id: string;
          title: string;
          artist: string;
          durationSec: number;
          coverUrl?: string;
          audioUrl: string;
          sourceType?: TrackSourceType;
          genre?: string;
          mood?: string;
          bpm?: number;
        }>;
      }>(resp, 'Не удалось собрать волну');

      if (ctrl.signal.aborted) return;

      const remoteTracks =
        parsed.ok && parsed.data && Array.isArray(parsed.data.items)
          ? mapRemoteTracks(parsed.data.items, 'wave_stream')
          : [];

      const localFallback = buildPersonalWaveQueue(
        allTracks,
        effectiveLikes,
        profile?.likedGenres || [],
        settingsToUse,
        forceFresh ? currentTrack?.id : undefined,
        skippedWaveIdsRef.current
      );

      if (nudgeAfterLike) {
        const candidatePool = [...remoteTracks, ...localFallback];
        const injectedToWarm: Track[] = [];
        setQueue((prev) => {
          if (prev.length === 0) return prev;
          const curIdx = currentTrack ? prev.findIndex((t) => t.id === currentTrack.id) : 0;
          const keepCount = curIdx >= 0 ? Math.min(prev.length, curIdx + 2) : Math.min(prev.length, 2);
          const head = prev.slice(0, keepCount);
          const tail = prev.slice(keepCount);
          const seen = new Set(head.map((t) => t.id));
          const usedArtists = new Set(
            head.map((t) => normalizeArtistKey(t.artist)).filter(Boolean)
          );
          const spliced: Track[] = [];
          for (const tr of candidatePool) {
            if (spliced.length >= 3) break;
            if (!tr || !tr.audioUrl || seen.has(tr.id) || skippedWaveIdsRef.current.has(tr.id)) {
              continue;
            }
            const ak = normalizeArtistKey(tr.artist);
            if (settingsToUse.discovery !== 'familiar' && ak && usedArtists.has(ak)) {
              continue;
            }
            seen.add(tr.id);
            if (ak) usedArtists.add(ak);
            spliced.push(tr);
            injectedToWarm.push(tr);
          }
          if (spliced.length === 0) return prev;
          const remainingTail = tail.filter((t) => {
            if (seen.has(t.id)) return false;
            seen.add(t.id);
            return true;
          });
          return [...head, ...spliced, ...remainingTail].slice(-60);
        });
        waveNeedsRefreshRef.current = false;
        injectedToWarm.slice(0, 2).forEach((t) => warmAudioUrl(t.audioUrl));
        return;
      }

      if (append) {
        if (remoteTracks.length > 0) {
          setQueue((prev) => {
            const seen = new Set(prev.map((t) => t.id));
            const recentArtists = new Set(
              prev.slice(-10).map((t) => normalizeArtistKey(t.artist)).filter(Boolean)
            );
            const nextAdd = remoteTracks.filter((t) => {
              if (seen.has(t.id)) return false;
              const ak = normalizeArtistKey(t.artist);
              if (settingsToUse.discovery === 'discovery' && ak && recentArtists.has(ak)) {
                return false;
              }
              if (ak) recentArtists.add(ak);
              return true;
            });
            return nextAdd.length > 0 ? [...prev, ...nextAdd].slice(-60) : prev;
          });
        }
        return;
      }

      // Fresh wave mix: blend local favorites with remote discoveries while enforcing artist diversity
      const merged: Track[] = [];
      const seenIds = new Set<string>();
      const seenArtists = new Set<string>();
      const pushUnique = (tr: Track, enforceUniqueArtist = settingsToUse.discovery !== 'familiar') => {
        if (!tr || !tr.audioUrl || seenIds.has(tr.id) || skippedWaveIdsRef.current.has(tr.id)) {
          return;
        }
        const artKey = normalizeArtistKey(tr.artist);
        if (enforceUniqueArtist && artKey && seenArtists.has(artKey)) {
          return;
        }
        seenIds.add(tr.id);
        if (artKey) seenArtists.add(artKey);
        merged.push(tr);
      };

      if (settingsToUse.discovery === 'familiar' && localFallback.length > 0) {
        localFallback.slice(0, 6).forEach((t) => pushUnique(t, false));
        remoteTracks.forEach((t) => pushUnique(t, true));
        localFallback.slice(6).forEach((t) => pushUnique(t, false));
      } else if (settingsToUse.discovery === 'balanced' && localFallback.length > 0) {
        const maxLen = Math.max(remoteTracks.length, localFallback.length);
        for (let i = 0; i < maxLen; i++) {
          if (i % 4 === 0 && localFallback[Math.floor(i / 4)]) {
            pushUnique(localFallback[Math.floor(i / 4)], true);
          }
          if (remoteTracks[i]) {
            pushUnique(remoteTracks[i], true);
          }
        }
        localFallback.forEach((t) => pushUnique(t, true));
      } else if (settingsToUse.discovery === 'discovery') {
        remoteTracks.forEach((t) => pushUnique(t, true));
        if (merged.length < 6) {
          localFallback.forEach((t) => pushUnique(t, true));
        }
      } else {
        remoteTracks.forEach((t) => pushUnique(t, true));
        localFallback.forEach((t) => pushUnique(t, true));
      }

      const shouldAutoPlay = autoPlay || pendingWaveAutoPlayRef.current;
      pendingWaveAutoPlayRef.current = false;

      if (merged.length === 0) {
        if (shouldAutoPlay) {
          showToast('Не удалось подобрать треки — попробуйте другой поиск');
        }
        return;
      }

      setWaveModeActive(true);
      waveNeedsRefreshRef.current = false;
      setQueue(merged);

      // Warm first track cleanly + pre-fetch track 2 so track 1 cold start never competes with itself
      warmAudioUrl(merged[0]?.audioUrl);
      prefetchNextTrackAudio(merged[1]?.audioUrl);

      if (shouldAutoPlay) {
        transitionToTrack(merged[0], 0);
        showToast(
          settingsToUse.discovery === 'discovery'
            ? 'Волна · Новое (похожие авторы)'
            : settingsToUse.discovery === 'familiar'
              ? 'Волна · Знакомое'
              : 'Персональная волна запущена'
        );
      } else if (!isPlayingRef.current) {
        setCurrentTrack(merged[0]);
        setDuration(merged[0].durationSec || 180);
        const activeIdx = activeDeckRef.current;
        const activeAudio = getDeckAudio(activeIdx);
        if (activeAudio && merged[0].audioUrl) {
          if (!isDeckAssignedToTrack(activeIdx, merged[0].audioUrl)) {
            activeAudio.pause();
            attachDeckSource(activeIdx, merged[0].audioUrl, { autoPlay: false });
          }
        }
      }
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError' || ctrl.signal.aborted) return;
      const shouldAutoPlayOnErr = autoPlay || pendingWaveAutoPlayRef.current;
      pendingWaveAutoPlayRef.current = false;
      if (!isBackgroundUpdate) {
        const localFallback = buildPersonalWaveQueue(
          allTracks,
          effectiveLikes,
          profile?.likedGenres || [],
          settingsToUse,
          undefined,
          skippedWaveIdsRef.current
        );
        if (localFallback.length > 0) {
          setWaveModeActive(true);
          setQueue(localFallback);
          if (shouldAutoPlayOnErr) {
            transitionToTrack(localFallback[0], 0);
          }
        } else {
          showToast('Не удалось запустить волну — проверьте соединение');
        }
      }
    } finally {
      if (append) {
        waveReplenishingRef.current = false;
      } else if (!nudgeAfterLike && waveFetchAbortRef.current === ctrl) {
        waveFetchAbortRef.current = null;
        waveInFlightSigRef.current = '';
        pendingWaveAutoPlayRef.current = false;
        setWaveLoading(false);
      }
    }
  };

  const maybeReplenishWave = (pool: Track[], nextIdx: number) => {
    if (!waveModeActiveRef.current || waveReplenishingRef.current) return;
    if (pool.length - 1 - nextIdx <= 5) {
      void fetchWaveQueueBatch(waveSettings, { append: true, autoPlay: false });
    }
  };

  const handleStartPersonalWave = () => {
    if (isPlaying) {
      handleTogglePlay();
      return;
    }
    if (!guardListeningAccess()) return;
    ensureKeepAliveAudio();
    if (likes.length < WAVE_REQUIRED_LIKES) {
      const remaining = WAVE_REQUIRED_LIKES - likes.length;
      showToast(
        `Лайкните ещё ${remaining} трек(ов) через поиск, чтобы настроить волну (${likes.length}/${WAVE_REQUIRED_LIKES})`
      );
      if (activeSection !== 'preferences') {
        setSelectedPlaylist(null);
        setActiveSection('preferences');
      }
      focusSearchForLikes();
      return;
    }
    if (
      waveModeActive &&
      !waveNeedsRefreshRef.current &&
      currentTrack &&
      queue.some((t) => t.id === currentTrack.id)
    ) {
      handleTogglePlay();
      return;
    }
    if (activeSection !== 'preferences') {
      setSelectedPlaylist(null);
      setActiveSection('preferences');
    }
    setWaveModeActive(true);
    waveNeedsRefreshRef.current = false;
    void fetchWaveQueueBatch(waveSettings, { append: false, autoPlay: true });
  };

  const handleUpdateWaveSettings = (next: WaveSettings) => {
    setWaveSettings(next);
    if (likes.length < WAVE_REQUIRED_LIKES) {
      const remaining = WAVE_REQUIRED_LIKES - likes.length;
      showToast(`Сначала лайкните ещё ${remaining} трек(ов) для точной Волны`);
      return;
    }
    if (waveModeActive || isPlaying) {
      waveNeedsRefreshRef.current = false;
      void fetchWaveQueueBatch(next, { append: false, autoPlay: true, forceFresh: true });
    } else {
      waveNeedsRefreshRef.current = true;
    }
  };

  const handleRefreshWave = () => {
    if (!guardListeningAccess()) return;
    ensureKeepAliveAudio();
    if (likes.length < WAVE_REQUIRED_LIKES) {
      const remaining = WAVE_REQUIRED_LIKES - likes.length;
      showToast(`Сначала лайкните ещё ${remaining} трек(ов) через поиск`);
      focusSearchForLikes();
      return;
    }
    waveNeedsRefreshRef.current = false;
    void fetchWaveQueueBatch(waveSettings, { append: false, autoPlay: true, forceFresh: true });
  };

  const handleNext = (fromEnded = false) => {
    if (!hasListeningAccessRef.current) {
      guardListeningAccess();
      return;
    }
    const pool = queueRef.current.length > 0 ? queueRef.current : waveRecommendations;
    const cur = currentTrackRef.current;
    if (pool.length === 0) {
      if (waveModeActiveRef.current) {
        void fetchWaveQueueBatch(waveSettings, { append: false, autoPlay: true, forceFresh: true });
      }
      return;
    }
    if (!fromEnded && waveModeActiveRef.current && cur && currentTime < 15 && duration > 20) {
      skippedWaveIdsRef.current.add(cur.id);
      setSkippedWaveVersion((v) => v + 1);
    }
    const idx = pool.findIndex((t) => t.id === cur?.id);
    const nextIdx = idx >= 0 && idx + 1 < pool.length ? idx + 1 : 0;
    transitionToTrack(pool[nextIdx], 0, { keepSameDeck: fromEnded });
    maybeReplenishWave(pool, nextIdx);
  };

  const handlePrev = () => {
    if (!guardListeningAccess()) return;
    const pool = queueRef.current.length > 0 ? queueRef.current : waveRecommendations;
    const cur = currentTrackRef.current;
    if (pool.length === 0) return;
    const idx = pool.findIndex((t) => t.id === cur?.id);
    const prevIdx = idx > 0 ? idx - 1 : pool.length - 1;
    transitionToTrack(pool[prevIdx], 0);
  };

  const syncMediaSessionPosition = (pos: number, dur: number) => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    if (typeof navigator.mediaSession.setPositionState !== 'function') return;
    if (!Number.isFinite(dur) || dur <= 0) return;
    const safePos = Math.max(0, Math.min(dur, Number.isFinite(pos) ? pos : 0));
    try {
      navigator.mediaSession.setPositionState({
        duration: dur,
        playbackRate: 1,
        position: safePos,
      });
    } catch {
      // Ignore on unsupported browsers
    }
  };

  const handleSeek = (val: number) => {
    const activeAudio = getActiveAudio();
    if (activeAudio) {
      activeAudio.currentTime = val;
      setCurrentTime(val);
      const dur = Number.isFinite(activeAudio.duration) && activeAudio.duration > 0 ? activeAudio.duration : duration;
      syncMediaSessionPosition(val, dur);
    }
  };

  const lastMediaPosSyncRef = useRef(0);

  const handleDeckTimeUpdate = (deckIdx: 0 | 1) => {
    if (deckIdx !== activeDeckRef.current) return;
    const deck = getDeckAudio(deckIdx);
    if (!deck) return;
    setCurrentTime(deck.currentTime);

    const nowMs = Date.now();
    if (nowMs - lastMediaPosSyncRef.current >= 900) {
      lastMediaPosSyncRef.current = nowMs;
      const dur = Number.isFinite(deck.duration) && deck.duration > 0 ? deck.duration : duration;
      syncMediaSessionPosition(deck.currentTime, dur);
    }

    const cf = crossfadeSecRef.current;
    const isPageHidden = typeof document !== 'undefined' && document.hidden;
    if (
      cf > 0 &&
      !isPageHidden &&
      !isAutoCrossfadingRef.current &&
      isPlaying &&
      hasListeningAccess &&
      Number.isFinite(deck.duration) &&
      deck.duration > cf * 2 + 2 &&
      deck.duration - deck.currentTime <= cf
    ) {
      const pool = queue.length > 0 ? queue : waveRecommendations;
      if (pool.length > 1) {
        const idx = pool.findIndex((t) => t.id === currentTrack?.id);
        const nextIdx = idx >= 0 && idx + 1 < pool.length ? idx + 1 : 0;
        isAutoCrossfadingRef.current = true;
        transitionToTrack(pool[nextIdx], cf);
        maybeReplenishWave(pool, nextIdx);
      }
    }
  };

  const handleDeckLoadedMetadata = (deckIdx: 0 | 1) => {
    if (deckIdx !== activeDeckRef.current) return;
    const deck = getDeckAudio(deckIdx);
    if (deck && Number.isFinite(deck.duration)) {
      setDuration(deck.duration);
      syncMediaSessionPosition(deck.currentTime || 0, deck.duration);
    }
  };

  const handleDeckEnded = (deckIdx: 0 | 1) => {
    if (deckIdx !== activeDeckRef.current) return;
    isAutoCrossfadingRef.current = false;
    handleNext(true);
  };

  const handleDeckCanPlay = (deckIdx: 0 | 1) => {
    if (deckIdx !== activeDeckRef.current) return;
    if (!isPlayingRef.current || !hasListeningAccessRef.current) return;
    const deck = getDeckAudio(deckIdx);
    if (deck && deck.paused && !deck.ended) {
      deck.play().catch(() => {});
    }
  };

  const handleDeckPlaying = (deckIdx: 0 | 1) => {
    if (deckIdx === activeDeckRef.current) {
      audioErrorStreakRef.current = 0;
      const cur = currentTrackRef.current;
      const deck = getDeckAudio(deckIdx);
      if (cur && deck) {
        stallStateRef.current = {
          trackId: cur.id,
          lastTime: Number.isFinite(deck.currentTime) ? deck.currentTime : 0,
          stuckMs: 0,
          fallbackAttempted: stallStateRef.current.trackId === cur.id ? stallStateRef.current.fallbackAttempted : false,
        };
      }
    }
  };

  const handleDeckWaitingOrStalled = (deckIdx: 0 | 1) => {
    if (deckIdx !== activeDeckRef.current || !isPlayingRef.current || !hasListeningAccessRef.current) {
      return;
    }
    const cur = currentTrackRef.current;
    if (cur?.audioUrl) {
      warmAudioUrl(cur.audioUrl);
    }
  };

  const handleDeckError = (deckIdx: 0 | 1) => {
    const cur = currentTrackRef.current;
    const deck = getDeckAudio(deckIdx);
    if (deckIdx !== activeDeckRef.current || !isPlayingRef.current || !cur) return;

    // First try fallback stream on the exact same track (e.g. .m3u8 -> direct /api/stream-sc/:id?r=1)
    if (deck && errorFallbackTrackIdRef.current !== cur.id && cur.audioUrl) {
      const fallbackUrl = getDirectFallbackUrl(cur.audioUrl);
      if (fallbackUrl && deckLogicalUrlRef.current[deckIdx] !== fallbackUrl) {
        errorFallbackTrackIdRef.current = cur.id;
        const resumePos = Number.isFinite(deck.currentTime) ? deck.currentTime : 0;
        attachDeckSource(deckIdx, cur.audioUrl, {
          autoPlay: true,
          forceDirect: true,
          resumePos,
          trackTitle: cur.title,
        });
        return;
      }
    }

    audioErrorStreakRef.current += 1;
    const pool = queueRef.current.length > 0 ? queueRef.current : waveRecommendations;
    if (waveModeActiveRef.current && pool.length <= 4) {
      void fetchWaveQueueBatch(waveSettings, { append: true, autoPlay: false });
    }
    if (audioErrorStreakRef.current <= 6 && pool.length > 1) {
      showToast(`Источник недоступен — переключаю после «${cur.title}»`);
      handleNext(true);
      return;
    }
    audioErrorStreakRef.current = 0;
    setIsPlaying(false);
    showToast('Не удалось воспроизвести трек — попробуйте другой');
  };

  const mediaActionsRef = useRef<{
    play: () => void;
    pause: () => void;
    prev: () => void;
    next: () => void;
    seekTo: (val: number) => void;
    seekBy: (delta: number) => void;
  }>({
    play: () => {},
    pause: () => {},
    prev: () => {},
    next: () => {},
    seekTo: () => {},
    seekBy: () => {},
  });

  mediaActionsRef.current = {
    play: () => {
      const cur = currentTrackRef.current;
      if (!guardListeningAccess() || !cur) return;
      ensureKeepAliveAudio();
      const activeIdx = activeDeckRef.current;
      const activeAudio = getDeckAudio(activeIdx);
      if (activeAudio) {
        const resolvedUrl = getPlayableAudioUrl(cur.audioUrl);
        crossfadePreloadedRef.current = {
          deckIdx: activeIdx,
          url: resolvedUrl,
        };
        setDeckFadeGains(activeIdx === 0 ? 1 : 0, activeIdx === 1 ? 1 : 0);
        if (!isDeckAssignedToTrack(activeIdx, cur.audioUrl)) {
          attachDeckSource(activeIdx, cur.audioUrl, {
            autoPlay: true,
            trackTitle: cur.title,
          });
        } else {
          activeAudio.play().catch(() => {});
        }
      }
      setIsPlaying(true);
    },
    pause: () => {
      if (crossfadeRafRef.current) {
        cancelAnimationFrame(crossfadeRafRef.current);
        crossfadeRafRef.current = 0;
      }
      isAutoCrossfadingRef.current = false;
      deck0Ref.current?.pause();
      deck1Ref.current?.pause();
      setIsPlaying(false);
    },
    prev: () => handlePrev(),
    next: () => handleNext(false),
    seekTo: (val: number) => handleSeek(val),
    seekBy: (delta: number) => {
      const activeAudio = getActiveAudio();
      if (!activeAudio) return;
      const dur = Number.isFinite(activeAudio.duration) && activeAudio.duration > 0 ? activeAudio.duration : duration;
      const nextPos = Math.max(0, Math.min(dur, (activeAudio.currentTime || 0) + delta));
      handleSeek(nextPos);
    },
  };

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    const actions: Array<[MediaSessionAction, MediaSessionActionHandler]> = [
      ['play', () => mediaActionsRef.current.play()],
      ['pause', () => mediaActionsRef.current.pause()],
      ['previoustrack', () => mediaActionsRef.current.prev()],
      ['nexttrack', () => mediaActionsRef.current.next()],
      [
        'seekto',
        (details) => {
          if (typeof details.seekTime === 'number' && Number.isFinite(details.seekTime)) {
            mediaActionsRef.current.seekTo(details.seekTime);
          }
        },
      ],
      ['seekbackward', (details) => mediaActionsRef.current.seekBy(-(details.seekOffset || 10))],
      ['seekforward', (details) => mediaActionsRef.current.seekBy(details.seekOffset || 10)],
    ];

    for (const [action, handler] of actions) {
      try {
        ms.setActionHandler(action, handler);
      } catch {
        // Ignore unsupported action handlers on specific browsers
      }
    }

    return () => {
      for (const [action] of actions) {
        try {
          ms.setActionHandler(action, null);
        } catch {
          // Ignore cleanup errors
        }
      }
    };
  }, []);

  useEffect(() => {
    syncMediaSessionMetadataSync(currentTrack);
  }, [currentTrack?.id, currentTrack?.title, currentTrack?.artist, currentTrack?.coverUrl]);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    navigator.mediaSession.playbackState = !currentTrack
      ? 'none'
      : isPlaying && hasListeningAccess
        ? 'playing'
        : 'paused';
  }, [currentTrack, isPlaying, hasListeningAccess]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const handleVisibility = () => {
      if (document.hidden || !isPlaying || !hasListeningAccess) return;
      const activeAudio = getActiveAudio();
      if (!activeAudio) return;
      if (activeAudio.ended) {
        mediaActionsRef.current.next();
      } else if (activeAudio.paused && currentTrack) {
        activeAudio.play().catch(() => {});
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [isPlaying, hasListeningAccess, currentTrack?.id]);


  const handleTelegramSessionLogin = (
    user: TelegramWebAppUser,
    meta?: { firstSeenAt?: number | null; subscriptionActive?: boolean }
  ) => {
    const uid = `tg_${user.id}`;
    const sess: ManualTelegramSession = {
      uid,
      user,
      linkedAt: Date.now(),
    };
    writeTgSessionLocal(sess);
    setManualTgSession(sess);
    setDetectedTgUser(user);
    if (typeof meta?.firstSeenAt === 'number' && meta.firstSeenAt > 0) {
      setTgTrialStartedAt(meta.firstSeenAt);
    }
    if (meta?.subscriptionActive) {
      setTgSubscriptionActive(true);
    }
    showToast(
      `Профиль ${user.username ? `@${user.username}` : user.first_name} подключён`
    );
  };

  const isTelegramPermanentlyLinked = Boolean(
    profile?.telegramId || detectedTgUser?.id || manualTgSession?.uid
  );

  const handleToggleLike = async (track: Track) => {
    if (!activeUid) {
      setTelegramModalOpen(true);
      return;
    }
    const uid = activeUid;
    const already = likes.some((l) => l.trackId === track.id);
    let nextLikes: TrackLike[];
    let nextProfile = profile;

    if (already) {
      nextLikes = likes.filter((l) => l.trackId !== track.id);
      setLikes(nextLikes);
      showToast('Убрано из Избранного');
    } else {
      const snapshot = sanitizeForStorage({ ...track, isPublic: false });
      const newLike: TrackLike = {
        trackId: track.id,
        genre: track.genre,
        mood: track.mood,
        artist: track.artist,
        createdAt: Date.now(),
        trackSnapshot: snapshot,
      };
      nextLikes = [...likes, newLike];
      setLikes(nextLikes);

      if (profile && !profile.likedGenres.includes(track.genre)) {
        const nextGenres = [...profile.likedGenres, track.genre].slice(0, 20);
        nextProfile = { ...profile, likedGenres: nextGenres, updatedAt: Date.now() };
        setProfile(nextProfile);
      }
      waveNeedsRefreshRef.current = true;
      if (nextLikes.length < WAVE_REQUIRED_LIKES) {
        showToast(
          `❤️ В «Избранное» · ${nextLikes.length}/${WAVE_REQUIRED_LIKES} — ещё ${WAVE_REQUIRED_LIKES - nextLikes.length} для Волны`
        );
      } else if (likes.length < WAVE_REQUIRED_LIKES) {
        showToast('Добавлено в «Избранное» · Волна настроена! Нажмите Play');
      } else {
        showToast('Добавлено в плейлист «Избранное»');
      }

      if (nextLikes.length >= WAVE_REQUIRED_LIKES) {
        if (waveModeActive && queue.length > 0) {
          void fetchWaveQueueBatch(waveSettings, {
            nudgeAfterLike: true,
            likesOverride: nextLikes,
          });
        } else if (!isPlaying) {
          void fetchWaveQueueBatch(waveSettings, {
            append: false,
            autoPlay: false,
            likesOverride: nextLikes,
          });
        }
      }
    }

    if (nextProfile) {
      pushWorkspaceSync(uid, {
        profile: nextProfile,
        userTracks,
        userPlaylists,
        likes: nextLikes,
        updatedAt: Date.now(),
      });
    }

    if (authUser) {
      const likeRef = doc(db, 'users', authUser.uid, 'likes', track.id);
      if (already) {
        deleteDoc(likeRef).catch(() => {});
      } else {
        setDoc(likeRef, {
          trackId: track.id,
          genre: track.genre,
          mood: track.mood,
          artist: track.artist,
          createdAt: serverTimestamp(),
        }).catch(() => {});
      }
    }
  };

  const handleSavePlaylist = async (
    data: {
      title: string;
      description: string;
      coverUrl: string;
      primaryGenre: string;
      isPublic: boolean;
      trackIds: string[];
    },
    existingId?: string
  ) => {
    if (!activeUid || !profile) {
      setTelegramModalOpen(true);
      return;
    }

    let nextUserPlaylists: Playlist[];
    if (existingId) {
      nextUserPlaylists = userPlaylists.map((p) =>
        p.id === existingId
          ? {
              ...p,
              ...data,
              ownerName: profile.displayName,
              ownerTelegram: profile.telegramHandle,
              updatedAt: Date.now(),
            }
          : p
      );
      setUserPlaylists(nextUserPlaylists);
      if (selectedPlaylist?.id === existingId) {
        setSelectedPlaylist((prev) => (prev ? { ...prev, ...data } : prev));
      }
      if (data.isPublic) {
        const updatedItem = nextUserPlaylists.find((p) => p.id === existingId);
        if (updatedItem) {
          setPublicPlaylists((prev) => [
            updatedItem,
            ...prev.filter((p) => p.id !== existingId),
          ]);
        }
      } else {
        setPublicPlaylists((prev) => prev.filter((p) => p.id !== existingId));
      }
      showToast(data.isPublic ? 'Плейлист опубликован в общий доступ' : 'Плейлист обновлён');
    } else {
      const plId = `pl_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const newPl: Playlist = {
        id: plId,
        ownerUid: activeUid,
        ownerName: profile.displayName,
        ownerTelegram: profile.telegramHandle,
        ...data,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      nextUserPlaylists = [newPl, ...userPlaylists];
      setUserPlaylists(nextUserPlaylists);
      if (newPl.isPublic) {
        setPublicPlaylists((prev) => [newPl, ...prev]);
      }
      showToast(newPl.isPublic ? 'Плейлист опубликован для всех' : 'Плейлист создан');
    }

    pushWorkspaceSync(activeUid, {
      profile,
      userTracks,
      userPlaylists: nextUserPlaylists,
      likes,
      updatedAt: Date.now(),
    });
  };

  const handleTogglePlaylistPublic = async (pl: Playlist) => {
    if (!activeUid || pl.ownerUid !== activeUid || !profile) return;
    const nextPublic = !pl.isPublic;
    const nextUserPlaylists = userPlaylists.map((p) =>
      p.id === pl.id ? { ...p, isPublic: nextPublic, updatedAt: Date.now() } : p
    );
    setUserPlaylists(nextUserPlaylists);
    if (selectedPlaylist?.id === pl.id) {
      setSelectedPlaylist((prev) => (prev ? { ...prev, isPublic: nextPublic } : prev));
    }
    if (nextPublic) {
      const updated = { ...pl, isPublic: true };
      setPublicPlaylists((prev) => [updated, ...prev.filter((p) => p.id !== pl.id)]);
    } else {
      setPublicPlaylists((prev) => prev.filter((p) => p.id !== pl.id));
    }
    pushWorkspaceSync(activeUid, {
      profile,
      userTracks,
      userPlaylists: nextUserPlaylists,
      likes,
      updatedAt: Date.now(),
    });
    showToast(nextPublic ? 'Плейлист открыт в общий доступ' : 'Плейлист скрыт');
  };

  const handleDeletePlaylist = async (pl: Playlist) => {
    if (!activeUid || pl.ownerUid !== activeUid || !profile) return;
    const nextUserPlaylists = userPlaylists.filter((p) => p.id !== pl.id);
    setUserPlaylists(nextUserPlaylists);
    setPublicPlaylists((prev) => prev.filter((p) => p.id !== pl.id));
    if (selectedPlaylist?.id === pl.id) setSelectedPlaylist(null);
    pushWorkspaceSync(activeUid, {
      profile,
      userTracks,
      userPlaylists: nextUserPlaylists,
      likes,
      updatedAt: Date.now(),
    });
    if (authUser) {
      deleteDoc(doc(db, 'playlists', pl.id)).catch(() => {});
    }
    showToast('Плейлист удалён');
  };

  const handleToggleTrackInPlaylist = async (pl: Playlist, trackId: string) => {
    if (!activeUid || !profile) return;
    const exists = pl.trackIds.includes(trackId);
    const nextIds = exists
      ? pl.trackIds.filter((id) => id !== trackId)
      : [...pl.trackIds, trackId].slice(0, 100);

    let nextUserTracks = userTracks;
    if (!exists && !userTracks.some((t) => t.id === trackId)) {
      const candidate =
        (addToPlaylistTrack && addToPlaylistTrack.id === trackId ? addToPlaylistTrack : null) ||
        onlineSearchTracks.find((t) => t.id === trackId) ||
        queue.find((t) => t.id === trackId) ||
        (currentTrack && currentTrack.id === trackId ? currentTrack : null);
      if (candidate) {
        nextUserTracks = [sanitizeForStorage({ ...candidate, isPublic: false }), ...userTracks].slice(0, 200);
        setUserTracks(nextUserTracks);
      }
    }

    const nextUserPlaylists = userPlaylists.map((p) =>
      p.id === pl.id ? { ...p, trackIds: nextIds, updatedAt: Date.now() } : p
    );
    setUserPlaylists(nextUserPlaylists);
    pushWorkspaceSync(activeUid, {
      profile,
      userTracks: nextUserTracks,
      userPlaylists: nextUserPlaylists,
      likes,
      updatedAt: Date.now(),
    });
    showToast(exists ? 'Убрано из плейлиста' : 'Добавлено в плейлист');
  };

  const handleActivateSubscription = async (verifiedTxHash: string) => {
    const cleanTx = verifiedTxHash.trim().slice(0, 128);
    if (cleanTx.length < 8) {
      throw new Error('Недействительное подтверждение транзакции');
    }
    const isPromoTx = cleanTx.startsWith('promo_');
    const now = Date.now();
    const nextPaidUntil = isPromoTx
      ? effectivePaidPlusUntil
      : Math.max(now, effectivePaidPlusUntil, trialEndsAtMs) + 30 * 24 * 60 * 60 * 1000;

    setTgSubscriptionActive(true);
    if (isPromoTx) {
      setTgLifetimePlus(true);
    } else {
      setPaidPlusUntil(nextPaidUntil);
    }

    if (activeUid && profile) {
      const nextProfile: UserProfile = {
        ...profile,
        subscriptionActive: true,
        ...(isPromoTx ? { lifetimePlus: true } : { paidPlusUntil: nextPaidUntil }),
        subscriptionPlanRub: 199,
        subscriptionPlanStars: 199,
        updatedAt: now,
      };
      setProfile(nextProfile);
      pushWorkspaceSync(activeUid, {
        profile: nextProfile,
        userTracks,
        userPlaylists,
        likes,
        updatedAt: now,
      });
    }
    if (authUser && profile) {
      setDoc(doc(db, 'subscriptions', authUser.uid), {
        userId: authUser.uid,
        telegramHandle: profile.telegramHandle,
        amountRub: 199,
        currency: 'RUB',
        txHash: cleanTx,
        status: 'active',
        purchasedAt: serverTimestamp(),
      }).catch(() => {});
      updateDoc(doc(db, 'users', authUser.uid), {
        subscriptionActive: true,
        subscriptionPlanRub: 199,
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    }
    if (!isPromoTx) {
      showToast('Подписка Monq Plus (199 ₽) активирована на 30 дней!');
    }
  };

  const handleCheckPromoCode = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = promoCodeInput.trim();
    if (!code) {
      setPromoError('Введите промокод');
      return;
    }
    setPromoError('');
    setPromoLoading(true);
    try {
      const res = await fetch('/api/promo/check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code }),
      });
      const parsed = await parseJsonSafe<{ ok?: boolean; question?: string; error?: string }>(
        res,
        'Сервер проверки промокодов временно недоступен'
      );
      if (!parsed.ok || !parsed.data?.ok) {
        setPromoError(parsed.data?.error || parsed.errorMessage || 'Неверный промокод');
        return;
      }
      setPromoQuestion(parsed.data.question || 'Как зовут владельца Monq Music?');
      setPromoStep('question');
      setPromoAnswerInput('');
    } catch (err) {
      setPromoError(err instanceof Error ? err.message : 'Не удалось проверить промокод');
    } finally {
      setPromoLoading(false);
    }
  };

  const handleRedeemPromoCode = async (e: React.FormEvent) => {
    e.preventDefault();
    const answer = promoAnswerInput.trim();
    if (!answer) {
      setPromoError('Введите ответ на контрольный вопрос');
      return;
    }
    setPromoError('');
    setPromoLoading(true);
    try {
      const res = await fetch('/api/promo/redeem', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: promoCodeInput.trim(),
          answer,
          initData: window.Telegram?.WebApp?.initData || '',
          uid: activeUid || '',
        }),
      });
      const parsed = await parseJsonSafe<{
        ok?: boolean;
        lifetime?: boolean;
        txHash?: string;
        signature?: string;
        error?: string;
      }>(res, 'Сервер активации промокодов временно недоступен');
      const data = parsed.data;
      if (!parsed.ok || !data?.ok || !data.txHash || !data.signature) {
        setPromoError(data?.error || parsed.errorMessage || 'Неверный ответ');
        return;
      }

      const targetKeyUid = activeUid || '';
      if (targetKeyUid) {
        try {
          localStorage.setItem(
            `${PROMO_RECEIPT_UID_PREFIX}${targetKeyUid}`,
            JSON.stringify({ txHash: data.txHash, signature: data.signature })
          );
        } catch {
          // ignore storage errors
        }
      }

      setPromoLifetimeReceipt(data.txHash);
      setTgLifetimePlus(true);
      await handleActivateSubscription(data.txHash);
      setPromoCodeInput('');
      setPromoAnswerInput('');
      setPromoStep('code');
      showToast('Промокод активирован! Подписка Monq Plus теперь с вами навсегда.');
    } catch (err) {
      setPromoError(err instanceof Error ? err.message : 'Ошибка активации промокода');
    } finally {
      setPromoLoading(false);
    }
  };

  const handleAddTrackComment = async (text: string, reaction?: string) => {
    if (!currentTrack) return;
    if (!activeUid || !profile) {
      setTelegramModalOpen(true);
      return;
    }

    const spam = checkCommentAntiSpam(text);
    if (!spam.ok) {
      showToast(spam.reason || 'Антиспам: ссылки и @ запрещены');
      return;
    }

    const now = Date.now();
    if (now - lastCommentAtRef.current < 4000) {
      showToast('Антиспам: подождите пару секунд перед следующим комментарием');
      return;
    }
    lastCommentAtRef.current = now;

    const cleanText = text.trim().slice(0, VALIDATION_LIMITS.COMMENT_MAX);
    const commentId = `cmt_${now}_${Math.random().toString(36).slice(2, 7)}`;
    const newComment: TrackComment = {
      id: commentId,
      trackId: currentTrack.id,
      authorUid: activeUid,
      authorTelegram: profile.telegramHandle,
      authorDisplayName: profile.displayName,
      isSupporter: Boolean(profile.isSupporter),
      timestampSec: Math.max(0, Math.round(currentTime)),
      text: cleanText,
      ...(reaction ? { reaction } : {}),
      createdAt: now,
    };

    const nextList = [...trackComments, newComment].sort(
      (a, b) => a.timestampSec - b.timestampSec
    );
    setTrackComments(nextList);
    writeTrackCommentsLocal(currentTrack.id, nextList);

    fetch('/api/catalog/comment', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ comment: newComment }),
    }).catch(() => {});

    if (authUser) {
      setDoc(doc(db, 'track_comments', commentId), {
        ...newComment,
        authorUid: authUser.uid,
        createdAt: serverTimestamp(),
      }).catch(() => {});
    }

    showToast(`Комментарий добавлен на ${formatTime(newComment.timestampSec)}`);
  };

  const handleCreateDuoRoom = async () => {
    if (!hasPlusAccess) {
      setDuoWaveOpen(false);
      setPlusModalOpen(true);
      showToast('Приглашать в «Слушать вдвоём» могут только подписчики Monq Plus');
      return;
    }
    if (!activeUid || !profile) {
      setTelegramModalOpen(true);
      return;
    }
    const targetId = currentTrack?.id || allTracks[0]?.id;
    if (!targetId) {
      showToast('Сначала загрузите хотя бы один трек, чтобы запустить комнату');
      return;
    }
    const roomId = `room_${Math.random().toString(36).slice(2, 8)}`;
    const room: ListeningRoom = {
      id: roomId,
      hostUid: activeUid,
      hostTelegram: profile.telegramHandle,
      hostIsSupporter: Boolean(profile.isSupporter),
      trackId: targetId,
      isPlaying,
      positionSec: Math.floor(currentTime),
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };

    try {
      await fetch('/api/rooms/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ room }),
      });
    } catch {
      // still allow local room state
    }

    if (authUser) {
      setDoc(doc(db, 'listening_rooms', roomId), {
        ...room,
        hostUid: authUser.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    }

    setActiveRoom(room);
    setActiveRoomId(roomId);
    showToast('Комната «Слушать вдвоём» создана');
  };

  const handleJoinDuoRoom = async (roomId: string) => {
    const res = await fetch(`/api/rooms/${encodeURIComponent(roomId)}`);
    if (!res.ok) {
      throw new Error('Комната не найдена или уже закрыта');
    }
    const parsed = await parseJsonSafe<{ room?: ListeningRoom }>(
      res,
      'Комната не найдена или уже закрыта'
    );
    if (!parsed.ok || !parsed.data?.room) {
      throw new Error(parsed.errorMessage || 'Комната не найдена или уже закрыта');
    }
    setActiveRoom(parsed.data.room);
    setActiveRoomId(roomId);
    showToast(`Вызов принят · подключены к комнате #${roomId}`);
  };

  const handleSendRoomReaction = async (emoji: string) => {
    if (!activeRoomId || !activeUid || !profile) {
      if (!activeUid) setTelegramModalOpen(true);
      return;
    }
    fetch(`/api/rooms/${encodeURIComponent(activeRoomId)}/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        lastReaction: emoji,
        lastReactionBy: profile.telegramHandle,
      }),
    }).catch(() => {});

    if (authUser) {
      updateDoc(doc(db, 'listening_rooms', activeRoomId), {
        lastReaction: emoji,
        lastReactionBy: profile.telegramHandle,
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    }
  };

  const handleSaveCustomization = async (updates: {
    customWallpaperUrl: string;
    savedWallpapers?: string[];
    wallpaperBlur: number;
    wallpaperDim: number;
    accentPreset: AccentPreset;
    displayName?: string;
    avatarUrl?: string;
  }) => {
    const mergedGallery =
      updates.savedWallpapers ??
      (updates.customWallpaperUrl
        ? [updates.customWallpaperUrl, ...activeSavedWallpapers.filter((u) => u !== updates.customWallpaperUrl)].slice(0, 20)
        : activeSavedWallpapers);

    try {
      localStorage.setItem('monq_saved_wallpapers', JSON.stringify(mergedGallery));
    } catch {
      // ignore storage quota
    }

    setGuestWallpaper(updates.customWallpaperUrl);
    setGuestSavedWallpapers(mergedGallery);
    setGuestBlur(updates.wallpaperBlur);
    setGuestDim(updates.wallpaperDim);
    setGuestAccent(updates.accentPreset);

    if (!activeUid || !profile) {
      showToast('Оформление применено');
      return;
    }

    const nextProfile: UserProfile = {
      ...profile,
      ...updates,
      savedWallpapers: mergedGallery,
      updatedAt: Date.now(),
    };
    setProfile(nextProfile);
    pushWorkspaceSync(activeUid, {
      profile: nextProfile,
      userTracks,
      userPlaylists,
      likes,
      updatedAt: Date.now(),
    });
    showToast('Оформление сохранено в вашем профиле');
  };

  const likedTrackSet = useMemo(() => new Set(likes.map((l) => l.trackId)), [likes]);
  const likedTracksList = useMemo(() => {
    const byId = new Map<string, Track>();
    allTracks.forEach((t) => byId.set(t.id, t));
    const list: Track[] = [];
    const seen = new Set<string>();
    for (let i = likes.length - 1; i >= 0; i--) {
      const like = likes[i];
      if (!like?.trackId || seen.has(like.trackId)) continue;
      const resolved = byId.get(like.trackId) || like.trackSnapshot;
      if (resolved && isEligibleMusicTrack(resolved, false)) {
        seen.add(like.trackId);
        list.push(resolved);
      }
    }
    return list;
  }, [allTracks, likes]);

  const favoritesPlaylist = useMemo<Playlist>(
    () => ({
      id: 'monq_favorites',
      ownerUid: activeUid || 'me',
      ownerName: profile?.displayName || 'Мои треки',
      ownerTelegram: profile?.telegramHandle || '@monq',
      title: 'Избранное',
      description: 'Лайкнутые треки из поиска и Волны',
      coverUrl:
        likedTracksList[0]?.coverUrl || '/assets/aistudio/Monq_Blue_Avatar_920ef078.jpg',
      primaryGenre: likedTracksList[0]?.genre || 'Mix',
      isPublic: false,
      trackIds: likedTracksList.map((t) => t.id),
    }),
    [activeUid, profile?.displayName, profile?.telegramHandle, likedTracksList]
  );

  const selectedPlaylistTracks = useMemo(() => {
    if (!selectedPlaylist) return [];
    if (selectedPlaylist.id === 'monq_favorites') return likedTracksList;
    const byId = new Map(allTracks.map((t) => [t.id, t]));
    return selectedPlaylist.trackIds
      .map((id) => byId.get(id))
      .filter((t): t is Track => Boolean(t));
  }, [selectedPlaylist, allTracks, likedTracksList]);

  const navItems: Array<{
    id: NavSection;
    label: string;
    icon: typeof Radio;
  }> = [
    { id: 'preferences', label: 'Предпочтения', icon: Radio },
    { id: 'for_you', label: 'Для вас', icon: Compass },
    { id: 'playlists', label: 'Плейлисты', icon: ListMusic },
    { id: 'settings', label: 'Настройки', icon: Settings },
  ];

  const handleNavClick = (id: NavSection) => {
    setMobileMenuOpen(false);
    setSearchQuery('');
    setSelectedPlaylist(null);
    setActiveSection(id);
  };

  const isWaveScreen = activeSection === 'preferences' && !searchResults && !selectedPlaylist;

  // Pre-fetch & pre-buffer first calibrated Wave track in background once user reaches 10 likes
  useEffect(() => {
    if (likes.length < WAVE_REQUIRED_LIKES) return;
    if (!hasListeningAccess || !isWaveScreen || isPlaying) return;
    if (waveModeActive && !waveNeedsRefreshRef.current && queue.length > 0) return;
    const sig = `${likes
      .map((l) => l.trackId)
      .slice(-10)
      .join(',')}|${waveSettings.mood}|${waveSettings.genreFocus}|${waveSettings.discovery}`;
    if (wavePrewarmTriggeredRef.current === sig && !waveNeedsRefreshRef.current) return;
    wavePrewarmTriggeredRef.current = sig;
    const timer = window.setTimeout(() => {
      void fetchWaveQueueBatch(waveSettings, { append: false, autoPlay: false });
    }, 50);
    return () => window.clearTimeout(timer);
  }, [
    likes,
    hasListeningAccess,
    isWaveScreen,
    isPlaying,
    waveModeActive,
    queue.length,
    waveSettings.mood,
    waveSettings.genreFocus,
    waveSettings.discovery,
  ]);

  useEffect(() => {
    if (!selectedPlaylist || selectedPlaylistTracks.length === 0) return;
    const ids = selectedPlaylistTracks
      .slice(0, 5)
      .map((t) => t.id)
      .filter((id) => id.startsWith('sc_'));
    if (ids.length === 0) return;
    fetch('/api/warm-tracks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids }),
    }).catch(() => {});
  }, [selectedPlaylist?.id]);

  const handleRootPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isWaveScreen) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    setWavePointerPos({
      x: Math.min(0.96, Math.max(0.06, (e.clientX - rect.left) / rect.width)),
      y: Math.min(0.94, Math.max(0.06, (e.clientY - rect.top) / rect.height)),
      active: true,
    });
  };

  return (
    <div
      onPointerMove={handleRootPointerMove}
      onPointerLeave={() => setWavePointerPos((p) => ({ ...p, active: false }))}
      className="h-screen w-screen overflow-hidden relative bg-black text-zinc-100 flex flex-col"
    >
      <audio
        ref={deck0Ref}
        preload="auto"
        playsInline
        onTimeUpdate={() => handleDeckTimeUpdate(0)}
        onLoadedMetadata={() => handleDeckLoadedMetadata(0)}
        onCanPlay={() => handleDeckCanPlay(0)}
        onPlaying={() => handleDeckPlaying(0)}
        onWaiting={() => handleDeckWaitingOrStalled(0)}
        onStalled={() => handleDeckWaitingOrStalled(0)}
        onError={() => handleDeckError(0)}
        onEnded={() => handleDeckEnded(0)}
      />
      <audio
        ref={deck1Ref}
        preload="auto"
        playsInline
        onTimeUpdate={() => handleDeckTimeUpdate(1)}
        onLoadedMetadata={() => handleDeckLoadedMetadata(1)}
        onCanPlay={() => handleDeckCanPlay(1)}
        onPlaying={() => handleDeckPlaying(1)}
        onWaiting={() => handleDeckWaitingOrStalled(1)}
        onStalled={() => handleDeckWaitingOrStalled(1)}
        onError={() => handleDeckError(1)}
        onEnded={() => handleDeckEnded(1)}
      />

      {/* Custom User Wallpaper Layer */}
      {activeWallpaper && (
        <div className="fixed inset-0 z-0 pointer-events-none overflow-hidden">
          <img
            src={activeWallpaper}
            alt=""
            className="w-full h-full object-cover scale-105 transition-all duration-500"
            style={{ filter: `blur(${activeBlur}px)` }}
          />
          <div
            className="absolute inset-0 transition-colors duration-300"
            style={{ backgroundColor: `rgba(0, 0, 0, ${activeDim / 100})` }}
          />
        </div>
      )}

      {/* Full-Viewport Seamless Ambient Track Glow (zero horizontal cutoff below header) */}
      {isWaveScreen && (
        <div className="fixed inset-0 z-0 pointer-events-none overflow-hidden">
          <FluidWaveAura
            isPlaying={isPlaying}
            trackKey={currentTrack?.id || 'monq_init'}
            coverUrl={currentTrack?.coverUrl}
            pointerPos={wavePointerPos}
          />
        </div>
      )}

      {/* Top Navigation Zone (Floating over full-screen glow on WaveScreen so zero clipping seam exists at top) */}
      <header
        className={
          isWaveScreen
            ? 'fixed top-0 left-0 right-0 z-30 pointer-events-none'
            : 'relative z-30 shrink-0'
        }
      >
        <div className="pointer-events-auto px-2.5 sm:px-8 pt-3 sm:pt-3.5 pb-2 flex items-center justify-between gap-1.5 sm:gap-4 max-w-full overflow-x-hidden">
          {/* Left: Hamburger + Monq Logo (no glow) + Compact Avatar (no glow) */}
          <div className="flex items-center gap-1.5 sm:gap-3 shrink-0 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Открыть меню"
              className="lg:hidden w-9 h-9 flex items-center justify-center rounded-xl text-zinc-200 hover:bg-white/10 shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={() => handleNavClick('preferences')}
              aria-label="Monq — Волна"
              className="flex items-center gap-2 text-white hover:opacity-90 transition-opacity shrink-0"
            >
              <img
                src="/assets/aistudio/Monq_Blue_Avatar_920ef078.jpg"
                alt="Monq"
                className="w-9 h-9 sm:w-8 sm:h-8 rounded-full object-cover shrink-0"
              />
              <span className="hidden min-[430px]:inline font-display text-base sm:text-lg tracking-normal">Monq</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveSection('settings')}
              aria-label={
                profile
                  ? `Аккаунт ${profile.telegramHandle}`
                  : detectedTgUser
                    ? `Telegram @${detectedTgUser.username || detectedTgUser.first_name}`
                    : 'Профиль Monq'
              }
              title={
                profile
                  ? `${profile.displayName} (${profile.telegramHandle})`
                  : detectedTgUser
                    ? `Telegram подключён: ${detectedTgUser.first_name}${detectedTgUser.username ? ` (@${detectedTgUser.username})` : ''}`
                    : 'Профиль и настройки Monq'
              }
              className="w-9 h-9 sm:w-8 sm:h-8 rounded-full overflow-hidden border border-white/20 bg-black flex items-center justify-center hover:border-white/40 transition-colors shrink-0 sm:ml-1"
            >
              {profile?.avatarUrl || detectedTgUser?.photo_url ? (
                <img
                  src={profile?.avatarUrl || detectedTgUser?.photo_url}
                  alt={profile?.displayName || detectedTgUser?.first_name || 'Telegram'}
                  className="w-full h-full object-cover"
                />
              ) : profile || detectedTgUser ? (
                <span className="text-xs font-bold text-zinc-200">
                  {(profile?.displayName || detectedTgUser?.first_name || 'M').slice(0, 1).toUpperCase()}
                </span>
              ) : (
                <UserCircle2 className="w-4 h-4 text-zinc-300" />
              )}
            </button>
          </div>

          {/* Center: Top Navigation Row + Wave Droplets */}
          <div className="hidden lg:flex items-center gap-4 xl:gap-6 min-w-0">
            <nav className="flex items-center gap-4 xl:gap-5">
              {navItems.map((item) => {
                const Icon = item.icon;
                const isActive =
                  activeSection === item.id &&
                  !searchResults &&
                  !selectedPlaylist;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNavClick(item.id)}
                    className="group relative flex items-center gap-1.5 py-1.5 text-xs tracking-normal transition-colors whitespace-nowrap"
                  >
                    <Icon
                      className={`w-4 h-4 shrink-0 transition-colors ${
                        isActive ? 'text-white' : 'text-zinc-500 group-hover:text-zinc-300'
                      }`}
                    />
                    <span
                      className={
                        isActive ? 'text-white' : 'text-zinc-400 group-hover:text-zinc-100'
                      }
                    >
                      {item.label}
                    </span>
                    {isActive && (
                      <motion.span
                        layoutId="monq-top-nav-bar"
                        className="absolute -bottom-0.5 left-0 right-0 h-[2px] rounded-full bg-white"
                      />
                    )}
                  </button>
                );
              })}
            </nav>

            {isWaveScreen && (
              <div className="flex items-center gap-2 pl-2 border-l border-white/10">
                <button
                  type="button"
                  onClick={() => setOpenDroplet((prev) => (prev === 'duo' ? null : 'duo'))}
                  aria-label="Волна на двоих"
                  title="Волна на двоих"
                  className={`relative w-9 h-9 rounded-full flex items-center justify-center transition-colors ${
                    openDroplet === 'duo'
                      ? 'bg-sky-400 text-zinc-950'
                      : 'bg-white/[0.08] text-zinc-200 hover:bg-white/[0.16]'
                  }`}
                >
                  <Users className="w-4 h-4" />
                  {activeRoom && (
                    <span className="absolute top-0.5 right-0.5 w-2 h-2 rounded-full bg-emerald-400" />
                  )}
                </button>
              </div>
            )}
          </div>

          {/* Right: Search & Monq Plus (Zero Glows) */}
          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0 min-w-0">

            <button
              type="button"
              onClick={() => {
                if (mobileSearchOpen || searchQuery.trim().length > 0) {
                  setMobileSearchOpen(false);
                  setSearchQuery('');
                } else {
                  setMobileSearchOpen(true);
                  window.setTimeout(() => mobileSearchInputRef.current?.focus(), 40);
                }
              }}
              aria-label="Поиск музыки и плейлистов"
              className={`sm:hidden w-9 h-9 rounded-full flex items-center justify-center transition-colors shrink-0 ${
                mobileSearchOpen || searchQuery.trim().length > 0
                  ? 'bg-white text-zinc-950'
                  : 'bg-white/[0.08] text-zinc-200 hover:bg-white/[0.16]'
              }`}
            >
              {mobileSearchOpen || searchQuery.trim().length > 0 ? (
                <X className="w-4 h-4" />
              ) : (
                <Search className="w-4 h-4" />
              )}
            </button>

            <div className="relative hidden sm:block w-36 lg:w-44">
              <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={desktopSearchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Поиск"
                aria-label="Поиск музыки и плейлистов"
                className="w-full rounded-full bg-white/[0.06] border border-white/10 pl-9 pr-8 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-white/30 transition-colors"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Очистить поиск"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => setPlusModalOpen(true)}
              className="h-9 sm:h-auto px-3 sm:px-4 sm:py-1.5 rounded-full bg-white text-zinc-950 hover:bg-zinc-200 text-[11px] sm:text-xs font-semibold tracking-normal transition-colors whitespace-nowrap shrink-0"
            >
              {hasPlusAccess ? (
                <>
                  <span className="sm:hidden">Plus ✓</span>
                  <span className="hidden sm:inline">Plus · Активен</span>
                </>
              ) : isTrialActive ? (
                <>
                  <span className="sm:hidden flex items-center gap-1">
                    Plus · <TrialCountdown targetEndMs={trialEndsAtMs} variant="compact" />
                  </span>
                  <span className="hidden sm:inline-flex items-center gap-1.5">
                    Monq Plus · <TrialCountdown targetEndMs={trialEndsAtMs} variant="compact" />
                  </span>
                </>
              ) : (
                `Monq Plus · ${MONQ_PLUS_PRICE_RUB} ₽`
              )}
            </button>
          </div>
        </div>

        {(mobileSearchOpen || searchQuery.trim().length > 0) && (
          <div className="sm:hidden pointer-events-auto px-3 pb-2.5">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={mobileSearchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setSearchQuery('');
                    setMobileSearchOpen(false);
                  }
                }}
                placeholder="Поиск треков, артистов, плейлистов..."
                aria-label="Поиск музыки и плейлистов"
                className="w-full rounded-full bg-zinc-950/90 backdrop-blur-md border border-white/15 pl-9 pr-9 py-2 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-white/35 transition-colors"
              />
              {(searchQuery || mobileSearchOpen) && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setMobileSearchOpen(false);
                  }}
                  aria-label="Закрыть поиск"
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        )}
      </header>

      {/* Mobile Drawer Menu */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <div className="lg:hidden fixed inset-0 z-50 flex">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setMobileMenuOpen(false)}
              className="fixed inset-0 bg-black/70 backdrop-blur-sm"
            />
            <motion.aside
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ type: 'spring', damping: 28, stiffness: 280 }}
              className="relative z-10 w-72 h-full bg-black border-r border-white/10 p-5 flex flex-col justify-between"
            >
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-white">
                    <img
                      src="/assets/aistudio/Monq_Blue_Avatar_920ef078.jpg"
                      alt="Monq"
                      className="w-7 h-7 rounded-full object-cover shrink-0"
                    />
                    <span className="font-display font-bold text-lg">Monq</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setMobileMenuOpen(false)}
                    className="p-1.5 text-zinc-400 hover:text-white"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    setMobileMenuOpen(false);
                    setMobileSearchOpen(true);
                  }}
                  className="space-y-2"
                >
                  <div className="relative">
                    <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Поиск"
                      className="w-full rounded-full bg-white/[0.06] border border-white/10 pl-9 pr-4 py-2 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
                    />
                  </div>
                  {searchQuery.trim().length > 0 && (
                    <button
                      type="submit"
                      className="w-full py-1.5 px-3 rounded-full bg-white text-zinc-950 text-[11px] font-medium hover:bg-zinc-200 transition-colors"
                    >
                      Показать результаты
                    </button>
                  )}
                </form>

                <nav className="space-y-1">
                  {navItems.map((item) => {
                    const Icon = item.icon;
                    const isActive =
                      activeSection === item.id &&
                      !searchResults &&
                      !selectedPlaylist;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => handleNavClick(item.id)}
                        className={`w-full flex items-center gap-3 text-left px-3 py-2.5 text-sm font-medium transition-colors ${
                          isActive ? 'text-white' : 'text-zinc-400 hover:text-zinc-100'
                        }`}
                      >
                        <Icon className="w-4 h-4 text-zinc-500 shrink-0" />
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </nav>
              </div>

              <div className="space-y-2.5">
                <HomeShortcutButton variant="drawer" onActionToast={showToast} />
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    setTelegramModalOpen(true);
                  }}
                  className="w-full py-2.5 px-4 rounded-xl bg-white/[0.06] text-xs font-medium text-zinc-200 text-center"
                >
                  {isTelegramPermanentlyLinked && profile
                    ? `Telegram · ${profile.telegramHandle}`
                    : 'Синхронизация с Telegram'}
                </button>
              </div>
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      {/* Main Stage Below the Curved Arc */}
      <div className="relative z-10 flex-1 min-h-0 flex flex-col overflow-hidden">
        <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
          <main className="flex-1 min-h-0 flex flex-col overflow-hidden">
          <AnimatePresence mode="wait">
            {searchResults ? (
              <motion.div
                key="search-view"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.18 }}
                className="font-dela flex-1 min-h-0 overflow-y-auto rounded-2xl bg-black/95 p-4 sm:p-6 space-y-6"
              >
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <div>
                    <h2 className="text-xl font-bold text-white">Поиск: «{searchQuery}»</h2>
                    {likes.length < WAVE_REQUIRED_LIKES && (
                      <p className="text-xs text-rose-300 mt-1">
                        Настройка Волны: лайкните {WAVE_REQUIRED_LIKES} треков ❤️ ({likes.length}/{WAVE_REQUIRED_LIKES})
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-3">
                    {likes.length >= WAVE_REQUIRED_LIKES && (
                      <button
                        type="button"
                        onClick={() => {
                          setSearchQuery('');
                          setSelectedPlaylist(null);
                          setActiveSection('preferences');
                          handleStartPersonalWave();
                        }}
                        className="px-3.5 py-1.5 rounded-full bg-white text-zinc-950 text-xs font-medium hover:bg-zinc-200 transition-colors"
                      >
                        Включить Волну
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="text-xs text-zinc-400 hover:text-white"
                    >
                      Закрыть
                    </button>
                  </div>
                </div>

                {searchResults.playlists.length > 0 && (
                  <div className="space-y-3">
                    <h3 className="text-sm font-semibold text-zinc-300">Плейлисты</h3>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      {searchResults.playlists.map((pl) => (
                        <CompactPlaylistCard
                          key={pl.id}
                          playlist={pl}
                          onOpen={() => {
                            setSearchQuery('');
                            setSelectedPlaylist(pl);
                          }}
                        />
                      ))}
                    </div>
                  </div>
                )}

                {searchResults.tracks.length > 0 && (
                  <div className="space-y-3">
                    <h3 className="text-sm font-semibold text-zinc-300">
                      В вашей библиотеке ({searchResults.tracks.length})
                    </h3>
                    <TwoColTrackGrid
                      tracks={searchResults.tracks}
                      currentTrackId={currentTrack?.id}
                      isPlaying={isPlaying}
                      likedSet={likedTrackSet}
                      onPlay={(t) => playTrack(t, searchResults.tracks)}
                      onWarm={(t) => warmAudioUrl(t.audioUrl)}
                      onToggleLike={handleToggleLike}
                    />
                  </div>
                )}

                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-zinc-300 flex items-center gap-2">
                      <span>Все треки по запросу</span>
                      {onlineSearching && <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-400" />}
                    </h3>
                    {onlineSearchTracks.length > 0 && (
                      <span className="text-xs text-zinc-500">
                        {onlineSearchTracks.length} трек(ов)
                      </span>
                    )}
                  </div>

                  {onlineSearchError ? (
                    <p className="text-xs text-rose-400">{onlineSearchError}</p>
                  ) : onlineSearchTracks.length === 0 && !onlineSearching ? (
                    <p className="text-xs text-zinc-500">
                      {searchQuery.trim().length < 2
                        ? 'Введите минимум 2 символа для поиска по всем трекам.'
                        : 'По этому запросу ничего не найдено.'}
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-1">
                      {onlineSearchTracks.map((track) => {
                        const active = currentTrack?.id === track.id;
                        const trackLiked = likedTrackSet.has(track.id);
                        return (
                          <div
                            key={track.id}
                            onPointerEnter={() => warmAudioUrl(track.audioUrl)}
                            onTouchStart={() => warmAudioUrl(track.audioUrl)}
                            className={`group flex items-center justify-between gap-3 px-2.5 py-2 rounded-xl hover:bg-white/[0.06] transition-colors ${
                              active ? 'bg-white/[0.07]' : ''
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => playTrack(track, onlineSearchTracks)}
                              className="flex items-center gap-3 min-w-0 flex-1 text-left"
                            >
                              <div className="relative w-11 h-11 rounded-lg overflow-hidden bg-zinc-900 shrink-0">
                                <img
                                  src={track.coverUrl}
                                  alt={track.title}
                                  loading="lazy"
                                  referrerPolicy="no-referrer"
                                  className="w-full h-full object-cover"
                                />
                                <div
                                  className={`absolute inset-0 flex items-center justify-center bg-black/50 transition-opacity ${
                                    active ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                                  }`}
                                >
                                  {active && isPlaying ? (
                                    <Pause className="w-4 h-4 text-white fill-current" />
                                  ) : (
                                    <Play className="w-4 h-4 text-white fill-current ml-0.5" />
                                  )}
                                </div>
                              </div>

                              <div className="min-w-0">
                                <p className={`text-sm font-medium truncate ${active ? 'text-sky-400' : 'text-white'}`}>
                                  {track.title}
                                </p>
                                <p className="text-xs text-zinc-400 truncate">
                                  {track.artist} · {track.creatorTelegram}
                                </p>
                              </div>
                            </button>

                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() => void handleToggleLike(track)}
                                aria-label={trackLiked ? 'Убрать из Избранного' : 'В Избранное и для Волны'}
                                title={trackLiked ? 'Убрать из Избранного' : 'В Избранное'}
                                className={`p-1.5 rounded-lg transition-colors ${
                                  trackLiked
                                    ? 'bg-rose-500/20 text-rose-400'
                                    : 'bg-white/10 hover:bg-white/20 text-zinc-300 hover:text-rose-300'
                                }`}
                              >
                                <Heart className={`w-3.5 h-3.5 ${trackLiked ? 'fill-current' : ''}`} />
                              </button>
                              <button
                                type="button"
                                onClick={() => setAddToPlaylistTrack(track)}
                                aria-label="Добавить в плейлист"
                                className="px-2.5 py-1 rounded-lg text-[11px] bg-white/10 hover:bg-white/20 text-zinc-100 transition-colors flex items-center gap-1"
                              >
                                <Plus className="w-3 h-3" />
                                <span>В плейлист</span>
                              </button>
                              <span className="font-mono-nums text-xs text-zinc-500">
                                {formatTime(track.durationSec)}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </motion.div>
            ) : selectedPlaylist ? (
              <motion.div
                key={`pl-${selectedPlaylist.id}`}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.18 }}
                className="font-dela flex-1 min-h-0 overflow-y-auto rounded-2xl bg-black/95 p-4 sm:p-6 space-y-6"
              >
                <button
                  type="button"
                  onClick={() => setSelectedPlaylist(null)}
                  className="text-xs font-medium text-zinc-400 hover:text-white transition-colors"
                >
                  ← Назад
                </button>

                <div className="flex flex-col sm:flex-row gap-5 sm:items-end pb-5 border-b border-white/10">
                  <img
                    src={selectedPlaylist.coverUrl}
                    alt={selectedPlaylist.title}
                    referrerPolicy="no-referrer"
                    className="w-36 h-36 rounded-2xl object-cover border border-white/10 shrink-0"
                  />
                  <div className="flex-1 min-w-0 space-y-2">
                    <p className="text-xs text-zinc-400">
                      {selectedPlaylist.primaryGenre} · {selectedPlaylist.ownerTelegram} ·{' '}
                      {selectedPlaylist.isPublic ? 'Публичный' : 'Закрытый (только для вас)'}
                    </p>
                    <h2 className="text-2xl sm:text-3xl font-bold text-white truncate">
                      {selectedPlaylist.title}
                    </h2>
                    {selectedPlaylist.description && (
                      <p className="text-xs sm:text-sm text-zinc-400 line-clamp-2">
                        {selectedPlaylist.description}
                      </p>
                    )}
                    <div className="flex flex-wrap items-center gap-2.5 pt-2">
                      <button
                        type="button"
                        onClick={() => {
                          if (selectedPlaylistTracks.length > 0) {
                            playTrack(selectedPlaylistTracks[0], selectedPlaylistTracks);
                          }
                        }}
                        disabled={selectedPlaylistTracks.length === 0}
                        className={`px-4 py-2 rounded-full text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50 ${accent.button}`}
                      >
                        <Play className="w-3.5 h-3.5 fill-current" />
                        Слушать
                      </button>

                      {selectedPlaylist.id !== 'monq_favorites' && activeUid && selectedPlaylist.ownerUid === activeUid && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingPlaylist(selectedPlaylist);
                              setPlaylistModalOpen(true);
                            }}
                            className="px-3.5 py-2 rounded-full bg-white/10 text-xs font-medium text-zinc-100 hover:bg-white/15 flex items-center gap-1.5"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            Изменить
                          </button>
                          <button
                            type="button"
                            onClick={() => handleTogglePlaylistPublic(selectedPlaylist)}
                            className="px-3.5 py-2 rounded-full bg-white/10 text-xs font-medium text-zinc-100 hover:bg-white/15 flex items-center gap-1.5"
                          >
                            {selectedPlaylist.isPublic ? (
                              <>
                                <Lock className="w-3.5 h-3.5" /> Скрыть
                              </>
                            ) : (
                              <>
                                <Globe className="w-3.5 h-3.5" /> Открыть для всех
                              </>
                            )}
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                {selectedPlaylistTracks.length === 0 ? (
                  <p className="text-sm text-zinc-400 py-8 text-center">
                    В этом плейлисте пока нет треков.
                  </p>
                ) : (
                  <TwoColTrackGrid
                    tracks={selectedPlaylistTracks}
                    currentTrackId={currentTrack?.id}
                    isPlaying={isPlaying}
                    likedSet={likedTrackSet}
                    onPlay={(t) => playTrack(t, selectedPlaylistTracks)}
                    onWarm={(t) => warmAudioUrl(t.audioUrl)}
                    onToggleLike={handleToggleLike}
                  />
                )}
              </motion.div>
            ) : isWaveScreen ? (
              <motion.div
                key="preferences-wave"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.22 }}
                className="flex-1 min-h-0 flex flex-col"
              >
                <WaveStage
                  currentTrack={currentTrack}
                  isPlaying={isPlaying}
                  currentTime={currentTime}
                  duration={duration}
                  isLiked={currentTrack ? likedTrackSet.has(currentTrack.id) : false}
                  waveSettings={waveSettings}
                  trackComments={trackComments}
                  activeRoom={activeRoom}
                  beforeTracks={beforeTracks}
                  afterTracks={afterTracks}
                  openDroplet={openDroplet}
                  volume={volume}
                  onVolumeChange={setVolume}
                  crossfadeSec={crossfadeSec}
                  onChangeCrossfade={handleChangeCrossfade}
                  likesCount={likes.length}
                  requiredLikes={WAVE_REQUIRED_LIKES}
                  waveLoading={waveLoading}
                  onUpdateWaveSettings={handleUpdateWaveSettings}
                  onRefreshWave={handleRefreshWave}
                  onOpenSearchForLikes={focusSearchForLikes}
                  onSelectTrack={(track) => playTrack(track)}
                  onStartWave={handleStartPersonalWave}
                  onTogglePlay={handleTogglePlay}
                  onNext={() => handleNext(false)}
                  onPrev={handlePrev}
                  onSeek={handleSeek}
                  onToggleLike={() => currentTrack && handleToggleLike(currentTrack)}
                  onOpenShare={(t) => setShareTrack(t)}
                  onOpenDuoWave={() => setDuoWaveOpen(true)}
                  onSendReaction={handleSendRoomReaction}
                  onAddComment={handleAddTrackComment}
                />
              </motion.div>
            ) : activeSection === 'for_you' ? (
              /* YANDEX MUSIC "ДЛЯ ВАС И ТРЕНДЫ" REPLICA */
              <motion.div
                key="for-you-view"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.2 }}
                className="font-dela flex-1 min-h-0 overflow-y-auto rounded-2xl bg-black/95 p-4 sm:p-7 space-y-8"
              >
                {/* Header + Quick Yandex Tiles */}
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-4">
                    <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">Для вас</h1>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedPlaylist(favoritesPlaylist);
                        setActiveSection('playlists');
                      }}
                      className="flex items-center gap-3.5 p-3 rounded-2xl bg-white/[0.05] hover:bg-white/[0.08] transition-colors text-left"
                    >
                      <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-rose-500 to-rose-600 flex items-center justify-center shrink-0">
                        <Heart className="w-5 h-5 text-white fill-current" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-white flex items-center gap-1">
                          Избранное <ChevronRight className="w-3.5 h-3.5 text-zinc-400" />
                        </p>
                        <p className="text-xs text-zinc-400">{likedTracksList.length} треков</p>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={handleStartPersonalWave}
                      className="flex items-center gap-3.5 p-3 rounded-2xl bg-white/[0.05] hover:bg-white/[0.08] transition-colors text-left"
                    >
                      <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-sky-400 to-blue-600 flex items-center justify-center shrink-0">
                        <Play className="w-5 h-5 text-zinc-950 fill-current ml-0.5" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-white flex items-center gap-1">
                          Это я буду слушать <ChevronRight className="w-3.5 h-3.5 text-zinc-400" />
                        </p>
                        <p className="text-xs text-zinc-400">Волна под ваш вкус</p>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setPlusModalOpen(true)}
                      className="flex items-center gap-3.5 p-3 rounded-2xl bg-white/[0.05] hover:bg-white/[0.08] transition-colors text-left"
                    >
                      <div className="w-12 h-12 rounded-xl bg-white/10 flex items-center justify-center shrink-0">
                        <Sparkles className={`w-5 h-5 ${accent.text}`} />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-white">Monq Plus · {MONQ_PLUS_PRICE_RUB} ₽</p>
                        <p className="text-xs text-zinc-400">
                          30 дней · Platega (СБП / Карта РФ)
                        </p>
                      </div>
                    </button>
                  </div>
                </div>

                {/* "Ваши треки" 2-Column Compact Track Grid */}
                <section className="space-y-3">
                  <div>
                    <h2 className="text-lg font-bold text-white flex items-center gap-1">
                      Ваши треки <ChevronRight className="w-4 h-4 text-zinc-500" />
                    </h2>
                    <p className="text-xs text-zinc-400">Лайкнутые треки и треки из ваших плейлистов</p>
                  </div>
                  {allTracks.length === 0 ? (
                    <div className="p-5 rounded-2xl bg-white/[0.03] text-xs text-zinc-400 flex items-center justify-between gap-4">
                      <span>Найдите любимые треки через поиск — они сразу появятся здесь и в Избранном.</span>
                      <button
                        type="button"
                        onClick={focusSearchForLikes}
                        className="px-3.5 py-1.5 rounded-full bg-white text-zinc-950 font-semibold shrink-0"
                      >
                        Найти музыку
                      </button>
                    </div>
                  ) : (
                    <TwoColTrackGrid
                      tracks={allTracks.slice(0, 8)}
                      currentTrackId={currentTrack?.id}
                      isPlaying={isPlaying}
                      likedSet={likedTrackSet}
                      onPlay={(t) => playTrack(t, allTracks)}
                      onWarm={(t) => warmAudioUrl(t.audioUrl)}
                      onToggleLike={handleToggleLike}
                    />
                  )}
                </section>
              </motion.div>
            ) : activeSection === 'playlists' ? (
              /* YANDEX MUSIC "КОЛЛЕКЦИЯ" + SOUNDCLOUD PLAYLIST PUBLISHING */
              <motion.div
                key="playlists-view"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.2 }}
                className="font-dela flex-1 min-h-0 overflow-y-auto rounded-2xl bg-black/95 p-4 sm:p-7 space-y-8"
              >
                <div>
                  <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">Коллекция и плейлисты</h1>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    Собирайте плейлисты из своей музыки и открывайте их в общий доступ
                  </p>
                </div>

                {/* Мне нравится / Избранное (2-Col Yandex Music Style) */}
                <section className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="text-lg font-bold text-white flex items-center gap-1.5">
                      <Heart className="w-4 h-4 text-rose-500 fill-current" />
                      Избранное
                      <span className="text-xs font-normal text-zinc-400 ml-1">
                        {likedTracksList.length}
                      </span>
                    </h2>
                  </div>

                  {likedTracksList.length === 0 ? (
                    <div className="p-5 rounded-2xl bg-white/[0.03] text-xs text-zinc-400">
                      Лайкайте треки сердечком — они сразу попадут в плейлист «Избранное» и настроят волну «Это я буду слушать».
                    </div>
                  ) : (
                    <TwoColTrackGrid
                      tracks={likedTracksList}
                      currentTrackId={currentTrack?.id}
                      isPlaying={isPlaying}
                      likedSet={likedTrackSet}
                      onPlay={(t) => playTrack(t, likedTracksList)}
                      onWarm={(t) => warmAudioUrl(t.audioUrl)}
                      onToggleLike={handleToggleLike}
                    />
                  )}
                </section>

                {/* Мои плейлисты (Exact Yandex Music + Square + Избранное + User Playlists) */}
                <section className="space-y-3">
                  <h2 className="text-lg font-bold text-white">Мои плейлисты</h2>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingPlaylist(null);
                        setPlaylistModalOpen(true);
                      }}
                      className="group text-left space-y-2"
                    >
                      <div className="aspect-square rounded-2xl bg-white/[0.05] hover:bg-white/[0.09] transition-colors flex items-center justify-center">
                        <Plus className="w-9 h-9 text-zinc-400 group-hover:text-white transition-colors" />
                      </div>
                      <p className="text-xs font-semibold text-zinc-200 truncate">Новый плейлист</p>
                    </button>

                    <div className="space-y-1.5">
                      <SquarePlaylistCard
                        playlist={favoritesPlaylist}
                        onOpen={() => setSelectedPlaylist(favoritesPlaylist)}
                      />
                    </div>

                    {userPlaylists.map((pl) => (
                      <div key={pl.id} className="space-y-1.5">
                        <SquarePlaylistCard playlist={pl} onOpen={() => setSelectedPlaylist(pl)} />
                        <div className="flex items-center justify-between text-[11px] text-zinc-400 px-0.5">
                          <button
                            type="button"
                            onClick={() => handleTogglePlaylistPublic(pl)}
                            className="hover:text-white truncate"
                          >
                            {pl.isPublic ? 'Открытый' : 'Опубликовать'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeletePlaylist(pl)}
                            aria-label="Удалить плейлист"
                            className="hover:text-rose-400"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>

                {/* Открытые плейлисты сообщества */}
                <section className="space-y-3">
                  <h2 className="text-lg font-bold text-white">Общий доступ сообщества</h2>
                  {publicCommunityPlaylists.length === 0 ? (
                    <p className="text-xs text-zinc-500 p-4 rounded-2xl bg-white/[0.03]">
                      Открытых плейлистов пока нет — создайте свой и отметьте «В общий доступ».
                    </p>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
                      {publicCommunityPlaylists.map((pl) => (
                        <SquarePlaylistCard
                          key={pl.id}
                          playlist={pl}
                          onOpen={() => setSelectedPlaylist(pl)}
                        />
                      ))}
                    </div>
                  )}
                </section>
              </motion.div>
            ) : activeSection === 'settings' ? (
              /* SETTINGS & CUSTOMIZATION + TELEGRAM + ОПЛАТА В РУБЛЯХ */
              <motion.div
                key="settings-view"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.2 }}
                className="font-dela flex-1 min-h-0 overflow-y-auto rounded-2xl bg-black/95 p-4 sm:p-7 space-y-6"
              >
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                  <div className="p-5 rounded-2xl bg-white/[0.04] space-y-4">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <div className="w-12 h-12 rounded-full overflow-hidden bg-zinc-800 flex items-center justify-center shrink-0">
                          {profile?.avatarUrl || detectedTgUser?.photo_url ? (
                            <img
                              src={profile?.avatarUrl || detectedTgUser?.photo_url}
                              alt=""
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <UserCircle2 className="w-6 h-6 text-zinc-400" />
                          )}
                        </div>
                        <div>
                          <div className="flex items-center gap-2">
                            <h2 className="text-base font-bold text-white">
                              {profile?.displayName ||
                                (detectedTgUser
                                  ? [detectedTgUser.first_name, detectedTgUser.last_name]
                                      .filter(Boolean)
                                      .join(' ')
                                  : 'Слушатель Monq')}
                            </h2>
                          </div>
                          <p className="text-xs text-zinc-400 flex items-center gap-1.5 flex-wrap">
                            <span>
                              {isTelegramPermanentlyLinked
                                ? profile?.telegramHandle ||
                                  (detectedTgUser?.username
                                    ? `@${detectedTgUser.username}`
                                    : detectedTgUser
                                      ? `@id_${detectedTgUser.id}`
                                      : profile?.telegramHandle)
                                : 'Веб-профиль Monq (без входа)'}
                            </span>
                            {(isTelegramPermanentlyLinked || Boolean(detectedTgUser)) && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 text-[10px]">
                                <Lock className="w-2.5 h-2.5" />
                                Навсегда
                              </span>
                            )}
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => setTelegramModalOpen(true)}
                        className={`px-4 py-2 rounded-full text-xs font-semibold flex items-center gap-1.5 ${accent.button}`}
                      >
                        {isTelegramPermanentlyLinked ? (
                          <Lock className="w-3.5 h-3.5" />
                        ) : (
                          <Send className="w-3.5 h-3.5" />
                        )}
                        {isTelegramPermanentlyLinked
                          ? 'Telegram закреплён'
                          : 'Синхронизация с ботом'}
                      </button>

                      <button
                        type="button"
                        onClick={() => setShareServiceOpen((v) => !v)}
                        className="px-4 py-2 rounded-full bg-white/10 text-xs font-medium text-zinc-100 hover:bg-white/15 flex items-center gap-1.5 transition-colors"
                      >
                        <Share2 className="w-3.5 h-3.5" />
                        Поделиться сервисом
                      </button>

                      <HomeShortcutButton variant="settings" onActionToast={showToast} />
                    </div>

                    {shareServiceOpen && (
                      <div className="p-4 rounded-xl bg-black/40 border border-white/10 space-y-3">
                        <div>
                          <p className="text-xs font-semibold text-white">
                            Пригласите друга — получите +3 дня Monq Plus
                          </p>
                          <p className="text-[11px] text-zinc-400 mt-1 leading-relaxed">
                            Отправьте свою персональную ссылку. Как только приглашённый друг оплатит подписку Monq Plus, на ваш аккаунт автоматически начислится +3 дня доступа.
                          </p>
                        </div>

                        {(referralCreditsCount > 0 || bonusDaysLeft > 0) && (
                          <div className="flex flex-wrap gap-3 text-[11px] text-emerald-300">
                            <span>Приглашений оплачено: {referralCreditsCount}</span>
                            {bonusDaysLeft > 0 && <span>Бонус активен: {bonusDaysLeft} дн.</span>}
                          </div>
                        )}

                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              const effectiveBot = (botUsername || 'MonqMusic_bot').replace(/^@/, '');
                              const shareUrl = `https://t.me/${effectiveBot}?startapp=${encodeURIComponent(
                                `ref_${activeUid}`
                              )}`;
                              navigator.clipboard?.writeText(shareUrl).catch(() => {});
                              setReferralCopied(true);
                              setTimeout(() => setReferralCopied(false), 2000);
                              showToast('Ссылка для Telegram скопирована');
                            }}
                            className="px-3.5 py-2 rounded-full bg-white/10 hover:bg-white/15 text-xs font-medium text-zinc-100 flex items-center gap-1.5 transition-colors"
                          >
                            {referralCopied ? (
                              <Check className="w-3.5 h-3.5 text-emerald-400" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                            {referralCopied ? 'Ссылка скопирована' : 'Скопировать ссылку'}
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              const effectiveBot = (botUsername || 'MonqMusic_bot').replace(/^@/, '');
                              const refParam = `ref_${activeUid}`;
                              const tgLink = `https://t.me/${effectiveBot}?startapp=${encodeURIComponent(
                                refParam
                              )}`;
                              const tgApp = window.Telegram?.WebApp;

                              if (
                                tgApp &&
                                supportsInline &&
                                typeof tgApp.switchInlineQuery === 'function'
                              ) {
                                tgApp.switchInlineQuery(refParam, ['users', 'groups', 'channels']);
                                return;
                              }

                              if (profile?.telegramId || detectedTgUser?.id || activeUid.startsWith('tg_')) {
                                fetch('/api/share/send-card', {
                                  method: 'POST',
                                  headers: { 'Content-Type': 'application/json' },
                                  body: JSON.stringify({
                                    kind: 'service',
                                    uid: activeUid,
                                    telegramId:
                                      profile?.telegramId ||
                                      (detectedTgUser?.id ? String(detectedTgUser.id) : undefined),
                                  }),
                                }).catch(() => {});
                              }

                              const shareHref = `https://t.me/share/url?url=${encodeURIComponent(
                                tgLink
                              )}&text=${encodeURIComponent(
                                '🎧 Слушай музыку без цензуры в Monq Music — 7 дней бесплатно!'
                              )}`;
                              if (tgApp && typeof tgApp.openTelegramLink === 'function') {
                                tgApp.openTelegramLink(shareHref);
                              } else {
                                window.open(shareHref, '_blank', 'noopener,noreferrer');
                              }
                            }}
                            className={`px-3.5 py-2 rounded-full text-xs font-semibold flex items-center gap-1.5 ${accent.button}`}
                          >
                            <Send className="w-3.5 h-3.5" />
                            Отправить в Telegram
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="p-4 rounded-xl bg-black/30 flex items-center justify-between gap-4">
                      <div>
                        <p className="text-sm font-semibold text-white">Monq Plus · {MONQ_PLUS_PRICE_RUB} ₽</p>
                        <p className="text-xs text-zinc-400 mt-0.5">
                          {isLifetimeSubscription ? (
                            'Пожизненный доступ Monq Plus активен (промокод)'
                          ) : isPaidSubscription && effectivePaidPlusUntil > Date.now() ? (
                            `Подписка активна до ${new Date(effectivePaidPlusUntil).toLocaleDateString('ru-RU')} · без автосписаний`
                          ) : bonusDaysLeft > 0 ? (
                            `Бонус по приглашениям активен: осталось ${bonusDaysLeft} дн.`
                          ) : isTrialActive ? (
                            <span className="inline-flex flex-wrap items-center gap-1">
                              <span>7 дней бесплатно · осталось</span>
                              <span className="text-sky-300 font-semibold">
                                <TrialCountdown targetEndMs={trialEndsAtMs} variant="full" />
                              </span>
                            </span>
                          ) : (
                            `Бесплатные 7 дней истекли · оформите за ${MONQ_PLUS_PRICE_RUB} ₽ на 30 дней`
                          )}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setPlusModalOpen(true)}
                        className={`px-3.5 py-2 rounded-full text-xs font-semibold shrink-0 ${accent.button}`}
                      >
                        {hasPlusAccess ? 'Активна' : `${MONQ_PLUS_PRICE_RUB} ₽`}
                      </button>
                    </div>
                  </div>

                  <div className="p-5 rounded-2xl bg-white/[0.04] space-y-5">
                    <div className="space-y-3">
                      <div>
                        <h2 className="text-base font-bold text-white">Кроссфейд треков</h2>
                        <p className="text-xs text-zinc-400">
                          Чистое оригинальное звучание без искажений и плавный переход между треками
                        </p>
                      </div>
                      <CrossfadePanel
                        crossfadeSec={crossfadeSec}
                        onChangeCrossfade={handleChangeCrossfade}
                      />
                    </div>

                    <div className="pt-4 border-t border-white/10 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <KeyRound className="w-4 h-4 text-sky-400 shrink-0" />
                          <h3 className="text-sm font-bold text-white">Промокод · Monq Plus навсегда</h3>
                        </div>
                        {promoLifetimeReceipt && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 text-[10px]">
                            <CheckCircle2 className="w-3 h-3" />
                            Активирован
                          </span>
                        )}
                      </div>

                      {promoLifetimeReceipt ? (
                        <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-xs text-emerald-200 leading-relaxed">
                          Пожизненный доступ Monq Plus активирован по промокоду и закреплён за вашим профилем навсегда.
                        </div>
                      ) : promoStep === 'code' ? (
                        <form onSubmit={handleCheckPromoCode} className="space-y-2.5">
                          <p className="text-xs text-zinc-400">
                            Введите секретный промокод, чтобы открыть контрольный вопрос и получить Monq Plus навсегда.
                          </p>
                          <div className="flex flex-col sm:flex-row gap-2">
                            <input
                              type="text"
                              value={promoCodeInput}
                              onChange={(e) => {
                                setPromoCodeInput(e.target.value);
                                if (promoError) setPromoError('');
                              }}
                              placeholder="Введите промокод"
                              className="flex-1 min-w-0 bg-black/40 border border-white/10 rounded-xl px-3.5 py-2.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-sky-400"
                            />
                            <button
                              type="submit"
                              disabled={promoLoading}
                              className={`px-4 py-2.5 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 shrink-0 disabled:opacity-60 ${accent.button}`}
                            >
                              {promoLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                              Проверить
                            </button>
                          </div>
                          {promoError && <p className="text-xs text-rose-400">{promoError}</p>}
                        </form>
                      ) : (
                        <form onSubmit={handleRedeemPromoCode} className="space-y-2.5">
                          <div className="p-3 rounded-xl bg-sky-500/10 border border-sky-500/25 text-xs text-zinc-100">
                            <span className="text-sky-300 block text-[11px] mb-0.5">Контрольный вопрос</span>
                            <strong>{promoQuestion}</strong>
                          </div>
                          <div className="flex flex-col sm:flex-row gap-2">
                            <input
                              type="text"
                              value={promoAnswerInput}
                              onChange={(e) => {
                                setPromoAnswerInput(e.target.value);
                                if (promoError) setPromoError('');
                              }}
                              placeholder="Ваш ответ"
                              autoFocus
                              className="flex-1 min-w-0 bg-black/40 border border-white/10 rounded-xl px-3.5 py-2.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-sky-400"
                            />
                            <button
                              type="submit"
                              disabled={promoLoading}
                              className={`px-4 py-2.5 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 shrink-0 disabled:opacity-60 ${accent.button}`}
                            >
                              {promoLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                              Активировать
                            </button>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            {promoError ? (
                              <p className="text-xs text-rose-400">{promoError}</p>
                            ) : (
                              <span />
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setPromoStep('code');
                                setPromoError('');
                                setPromoAnswerInput('');
                              }}
                              className="text-[11px] text-zinc-400 hover:text-white"
                            >
                              ← Другой промокод
                            </button>
                          </div>
                        </form>
                      )}
                    </div>
                  </div>

                  <div className="p-5 rounded-2xl bg-white/[0.04] space-y-4">
                    <div className="flex items-center justify-between">
                      <div>
                        <h2 className="text-base font-bold text-white">Обои и стиль приложения</h2>
                        <p className="text-xs text-zinc-400">
                          Чистый обсидиан или ваша собственная галерея обоев
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setCustomizationOpen(true)}
                        className="px-3.5 py-2 rounded-full bg-white/10 text-xs font-medium text-zinc-100 hover:bg-white/15 flex items-center gap-1.5"
                      >
                        <Palette className="w-3.5 h-3.5" />
                        Свои обои
                      </button>
                    </div>

                    <div className="grid grid-cols-3 gap-2.5">
                      {WALLPAPER_PRESETS.map((wp) => {
                        const selected = activeWallpaper === wp.url;
                        return (
                          <button
                            key={wp.id}
                            type="button"
                            onClick={() =>
                              handleSaveCustomization({
                                customWallpaperUrl: wp.url,
                                savedWallpapers: activeSavedWallpapers,
                                wallpaperBlur: activeBlur,
                                wallpaperDim: activeDim,
                                accentPreset: activeAccent,
                              })
                            }
                            className={`rounded-xl overflow-hidden border-2 text-left transition-all ${
                              selected ? 'border-sky-400' : 'border-transparent hover:border-white/25'
                            }`}
                          >
                            <div className="h-14 bg-black" />
                            <div className="px-2 py-1 text-[11px] font-medium text-zinc-200 truncate bg-black/50">
                              {wp.label}
                            </div>
                          </button>
                        );
                      })}

                      {activeSavedWallpapers.map((url, idx) => {
                        const selected = activeWallpaper === url;
                        return (
                          <div
                            key={url}
                            onClick={() =>
                              handleSaveCustomization({
                                customWallpaperUrl: url,
                                savedWallpapers: activeSavedWallpapers,
                                wallpaperBlur: activeBlur,
                                wallpaperDim: activeDim,
                                accentPreset: activeAccent,
                              })
                            }
                            role="button"
                            tabIndex={0}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                void handleSaveCustomization({
                                  customWallpaperUrl: url,
                                  savedWallpapers: activeSavedWallpapers,
                                  wallpaperBlur: activeBlur,
                                  wallpaperDim: activeDim,
                                  accentPreset: activeAccent,
                                });
                              }
                            }}
                            className={`relative group rounded-xl overflow-hidden border-2 text-left transition-all cursor-pointer ${
                              selected ? 'border-sky-400' : 'border-transparent hover:border-white/25'
                            }`}
                          >
                            <div className="h-14 bg-black">
                              <img src={url} alt={`Мои обои ${idx + 1}`} className="w-full h-full object-cover" />
                            </div>
                            <div className="px-2 py-1 text-[11px] font-medium text-zinc-200 truncate bg-black/50">
                              Мои #{idx + 1}
                            </div>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                const nextGallery = activeSavedWallpapers.filter((item) => item !== url);
                                void handleSaveCustomization({
                                  customWallpaperUrl: activeWallpaper === url ? '' : activeWallpaper,
                                  savedWallpapers: nextGallery,
                                  wallpaperBlur: activeBlur,
                                  wallpaperDim: activeDim,
                                  accentPreset: activeAccent,
                                });
                              }}
                              aria-label="Удалить обои"
                              className="absolute top-1 right-1 w-5 h-5 rounded-full bg-black/80 text-zinc-300 hover:text-rose-400 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        );
                      })}
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {(Object.keys(ACCENT_THEMES) as AccentPreset[]).map((key) => (
                        <button
                          key={key}
                          type="button"
                          onClick={() =>
                            handleSaveCustomization({
                              customWallpaperUrl: activeWallpaper,
                              savedWallpapers: activeSavedWallpapers,
                              wallpaperBlur: activeBlur,
                              wallpaperDim: activeDim,
                              accentPreset: key,
                            })
                          }
                          className={`px-3 py-1.5 rounded-full text-xs font-medium flex items-center gap-1.5 transition-colors ${
                            activeAccent === key
                              ? 'bg-white/20 text-white'
                              : 'bg-white/[0.05] text-zinc-400 hover:text-zinc-200'
                          }`}
                        >
                          <span className={`w-2 h-2 rounded-full ${ACCENT_THEMES[key].bar}`} />
                          {ACCENT_THEMES[key].label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Legal Documents & Support Grid in Settings */}
                <div className="font-editorial pt-4 border-t border-white/10 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-zinc-400">
                      Документы, тарифы и поддержка
                    </span>
                    <span className="text-[11px] text-zinc-500">Monq · 16.12.2026</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        setLegalTab('offer');
                        setLegalModalOpen(true);
                      }}
                      className="w-full min-h-[46px] px-3.5 py-2.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] border border-white/10 text-left text-[13px] font-medium text-zinc-200 hover:text-white flex items-center justify-between gap-2 transition-colors"
                    >
                      <span>Пользовательское соглашение</span>
                      <ChevronRight className="w-4 h-4 text-zinc-500 shrink-0" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setLegalTab('privacy');
                        setLegalModalOpen(true);
                      }}
                      className="w-full min-h-[46px] px-3.5 py-2.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] border border-white/10 text-left text-[13px] font-medium text-zinc-200 hover:text-white flex items-center justify-between gap-2 transition-colors"
                    >
                      <span>Политика конфиденциальности</span>
                      <ChevronRight className="w-4 h-4 text-zinc-500 shrink-0" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setLegalTab('consent');
                        setLegalModalOpen(true);
                      }}
                      className="w-full min-h-[46px] px-3.5 py-2.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] border border-white/10 text-left text-[13px] font-medium text-zinc-200 hover:text-white flex items-center justify-between gap-2 transition-colors"
                    >
                      <span>Согласие на обработку ПДн</span>
                      <ChevronRight className="w-4 h-4 text-zinc-500 shrink-0" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setLegalTab('support');
                        setLegalModalOpen(true);
                      }}
                      className="w-full min-h-[46px] px-3.5 py-2.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] border border-white/10 text-left text-[13px] font-medium text-zinc-200 hover:text-white flex items-center justify-between gap-2 transition-colors"
                    >
                      <span>Поддержка, тарифы и тикеты</span>
                      <ChevronRight className="w-4 h-4 text-zinc-500 shrink-0" />
                    </button>
                  </div>
                </div>
              </motion.div>
            ) : null}
          </AnimatePresence>
        </main>

        {/* Bottom Player Bar (on Browsing Tabs like Yandex Music 00:09–00:29) */}
        {!isWaveScreen && (
          <div className="px-5 sm:px-8 pb-3 pt-2 shrink-0">
            <BottomPlayerBar
              currentTrack={currentTrack}
              isPlaying={isPlaying}
              currentTime={currentTime}
              duration={duration}
              volume={volume}
              crossfadeSec={crossfadeSec}
              isLiked={currentTrack ? likedTrackSet.has(currentTrack.id) : false}
              accentPreset={activeAccent}
              onTogglePlay={handleTogglePlay}
              onNext={() => handleNext(false)}
              onPrev={handlePrev}
              onSeek={handleSeek}
              onVolumeChange={setVolume}
              onChangeCrossfade={handleChangeCrossfade}
              onToggleLike={() => currentTrack && handleToggleLike(currentTrack)}
              onOpenAddToPlaylist={(track) => setAddToPlaylistTrack(track)}
            />
          </div>
        )}
        </div>
      </div>

      {/* Modals */}

      <PlaylistModal
        isOpen={playlistModalOpen}
        onClose={() => setPlaylistModalOpen(false)}
        editingPlaylist={editingPlaylist}
        availableTracks={allTracks}
        accentPreset={activeAccent}
        isAuthenticated={Boolean(activeUid)}
        onRequireAuth={() => {
          setPlaylistModalOpen(false);
          setTelegramModalOpen(true);
        }}
        onSavePlaylist={handleSavePlaylist}
      />

      <GramModal
        isOpen={plusModalOpen}
        subscriptionActive={hasPlusAccess}
        lifetimePlus={isLifetimeSubscription}
        paidPlusUntil={effectivePaidPlusUntil}
        trialDaysLeft={trialDaysLeft}
        trialEndsAtMs={trialEndsAtMs}
        isTrialExpired={isTrialExpired}
        accentPreset={activeAccent}
        isAuthenticated={Boolean(activeUid || detectedTgUser)}
        userUid={activeUid || (detectedTgUser ? `tg_${detectedTgUser.id}` : undefined)}
        telegramHandle={
          profile?.telegramHandle ||
          (detectedTgUser?.username
            ? `@${detectedTgUser.username}`
            : detectedTgUser
              ? `@tg_${detectedTgUser.id}`
              : undefined)
        }
        telegramId={profile?.telegramId || (detectedTgUser?.id ? String(detectedTgUser.id) : undefined)}
        referredByUid={referredByUid || undefined}
        onRequireAuth={() => {
          setPlusModalOpen(false);
          setTelegramModalOpen(true);
        }}
        onOpenLegal={(tab) => {
          setLegalTab(tab);
          setLegalModalOpen(true);
        }}
        onClose={() => setPlusModalOpen(false)}
        onActivateSubscription={handleActivateSubscription}
      />

      <CustomizationModal
        isOpen={customizationOpen}
        onClose={() => setCustomizationOpen(false)}
        profile={profile}
        localWallpaper={guestWallpaper}
        localSavedWallpapers={guestSavedWallpapers}
        localBlur={guestBlur}
        localDim={guestDim}
        localAccent={guestAccent}
        onSaveCustomization={handleSaveCustomization}
      />

      <TelegramLinkModal
        isOpen={telegramModalOpen}
        onClose={() => setTelegramModalOpen(false)}
        isAccountActive={Boolean(activeUid)}
        isPermanentlyLinked={isTelegramPermanentlyLinked}
        detectedTgUser={detectedTgUser}
        currentTelegramHandle={profile?.telegramHandle}
        currentTelegramId={profile?.telegramId}
        botUsername={botUsername}
        accentPreset={activeAccent}
        onTelegramSessionLogin={handleTelegramSessionLogin}
      />

      <AddToPlaylistModal
        track={addToPlaylistTrack}
        playlists={userPlaylists}
        accentPreset={activeAccent}
        onClose={() => setAddToPlaylistTrack(null)}
        onToggleTrackInPlaylist={handleToggleTrackInPlaylist}
        onCreateNewPlaylist={() => {
          setEditingPlaylist(null);
          setPlaylistModalOpen(true);
        }}
      />

      <DuoWaveModal
        isOpen={duoWaveOpen}
        onClose={() => setDuoWaveOpen(false)}
        activeRoom={activeRoom}
        currentTrack={currentTrack}
        botUsername={botUsername}
        supportsInline={supportsInline}
        userUid={activeUid}
        telegramId={profile?.telegramId || (detectedTgUser?.id ? String(detectedTgUser.id) : undefined)}
        isAuthenticated={Boolean(activeUid)}
        subscriptionActive={hasPlusAccess}
        onRequireAuth={() => {
          setDuoWaveOpen(false);
          setTelegramModalOpen(true);
        }}
        onOpenPlus={() => {
          setPlusModalOpen(true);
        }}
        onCreateRoom={handleCreateDuoRoom}
        onJoinRoom={handleJoinDuoRoom}
        onLeaveRoom={() => {
          setActiveRoomId(null);
          setActiveRoom(null);
          showToast('Вы вышли из комнаты «Слушать вдвоём»');
        }}
        onSendReaction={handleSendRoomReaction}
      />

      <ShareCardModal
        track={shareTrack}
        botUsername={botUsername}
        supportsInline={supportsInline}
        userUid={activeUid}
        telegramId={profile?.telegramId || (detectedTgUser?.id ? String(detectedTgUser.id) : undefined)}
        onNotify={showToast}
        onClose={() => setShareTrack(null)}
      />

      <TrialDisclaimerModal
        isOpen={trialDisclaimerOpen}
        onConfirm={dismissTrialDisclaimer}
        onOpenPlus={() => {
          dismissTrialDisclaimer();
          setPlusModalOpen(true);
        }}
        onOpenLegal={(tab) => {
          setLegalTab(tab);
          setLegalModalOpen(true);
        }}
      />

      <LegalModal
        isOpen={legalModalOpen}
        initialTab={legalTab}
        defaultContact={
          profile?.telegramHandle ||
          (detectedTgUser?.username ? `@${detectedTgUser.username}` : '')
        }
        onOpenPlus={() => {
          setLegalModalOpen(false);
          setPlusModalOpen(true);
        }}
        onClose={() => setLegalModalOpen(false)}
      />

      <AnimatePresence>
        {showSplash && <SplashLoader onComplete={handleSplashComplete} />}
      </AnimatePresence>

      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 12 }}
            className="fixed bottom-4 right-4 z-50 max-w-sm px-4 py-2.5 rounded-xl bg-black/95 border border-white/15 backdrop-blur-xl text-xs font-medium text-zinc-100 shadow-2xl"
          >
            {toast}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function SquarePlaylistCard({ playlist, onOpen }: { playlist: Playlist; onOpen: () => void }) {
  return (
    <button type="button" onClick={onOpen} className="group text-left space-y-2 w-full">
      <div className="aspect-square rounded-2xl overflow-hidden bg-zinc-900 relative">
        <img
          src={playlist.coverUrl}
          alt={playlist.title}
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
        />
        <span className="absolute top-2 right-2 w-6 h-6 rounded-full bg-black/70 backdrop-blur-sm flex items-center justify-center text-zinc-200">
          {playlist.isPublic ? (
            <Globe className="w-3.5 h-3.5 text-sky-400" />
          ) : (
            <Lock className="w-3.5 h-3.5 text-zinc-400" />
          )}
        </span>
      </div>
      <div className="min-w-0">
        <p className="text-xs font-semibold text-white truncate">{playlist.title}</p>
        <p className="text-[11px] text-zinc-400 truncate">
          {playlist.ownerTelegram} · {playlist.trackIds.length} треков
        </p>
      </div>
    </button>
  );
}

function CompactPlaylistCard({ playlist, onOpen }: { playlist: Playlist; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="group text-left rounded-2xl bg-white/[0.04] hover:bg-white/[0.08] transition-colors overflow-hidden flex items-center gap-3 p-2.5"
    >
      <img
        src={playlist.coverUrl}
        alt={playlist.title}
        referrerPolicy="no-referrer"
        className="w-14 h-14 rounded-xl object-cover shrink-0"
      />
      <div className="min-w-0 flex-1">
        <h3 className="text-sm font-semibold text-white truncate">{playlist.title}</h3>
        <p className="text-xs text-zinc-400 truncate">
          {playlist.primaryGenre} · {playlist.trackIds.length} треков
        </p>
      </div>
    </button>
  );
}

function TwoColTrackGrid({
  tracks,
  currentTrackId,
  isPlaying,
  likedSet,
  onPlay,
  onWarm,
  onToggleLike,
}: {
  tracks: Track[];
  currentTrackId?: string;
  isPlaying: boolean;
  likedSet: Set<string>;
  onPlay: (track: Track) => void;
  onWarm?: (track: Track) => void;
  onToggleLike: (track: Track) => void;
}) {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-1">
      {tracks.map((track) => {
        const active = currentTrackId === track.id;
        const liked = likedSet.has(track.id);

        return (
          <div
            key={track.id}
            onPointerEnter={() => onWarm?.(track)}
            onTouchStart={() => onWarm?.(track)}
            className={`group flex items-center justify-between gap-3 px-2.5 py-2 rounded-xl hover:bg-white/[0.06] transition-colors ${
              active ? 'bg-white/[0.07]' : ''
            }`}
          >
            <button
              type="button"
              onClick={() => onPlay(track)}
              className="flex items-center gap-3 min-w-0 flex-1 text-left"
            >
              <div className="relative w-11 h-11 rounded-lg overflow-hidden bg-zinc-900 shrink-0">
                <img
                  src={track.coverUrl}
                  alt={track.title}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
                <div
                  className={`absolute inset-0 flex items-center justify-center bg-black/50 transition-opacity ${
                    active ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                  }`}
                >
                  {active && isPlaying ? (
                    <Pause className="w-4 h-4 text-white fill-current" />
                  ) : (
                    <Play className="w-4 h-4 text-white fill-current ml-0.5" />
                  )}
                </div>
              </div>

              <div className="min-w-0">
                <p className={`text-sm font-medium truncate ${active ? 'text-sky-400' : 'text-white'}`}>
                  {track.title}
                </p>
                <p className="text-xs text-zinc-400 truncate">
                  {track.artist} · {track.creatorTelegram}
                </p>
              </div>
            </button>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => onToggleLike(track)}
                aria-label="Мне нравится"
                className={`p-1.5 rounded-lg transition-opacity ${
                  liked
                    ? 'text-rose-400 opacity-100'
                    : 'text-zinc-400 opacity-0 group-hover:opacity-100 hover:text-white'
                }`}
              >
                <Heart className={`w-3.5 h-3.5 ${liked ? 'fill-current' : ''}`} />
              </button>
              <span className="font-mono-nums text-xs text-zinc-500 ml-1">
                {formatTime(track.durationSec)}
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <MonqWorkspace />
    </ErrorBoundary>
  );
}
