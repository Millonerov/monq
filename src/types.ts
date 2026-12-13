export type AccentPreset = 'cyan' | 'amber' | 'slate' | 'emerald' | 'crimson';

export type TrackSourceType = 'upload' | 'youtube' | 'spotify' | 'soundcloud' | 'yandex' | 'catalog';

export interface UserProfile {
  uid: string;
  email?: string;
  telegramId?: string;
  telegramHandle: string;
  displayName: string;
  avatarUrl?: string;
  starsBalance?: number;
  gramBalance?: number;
  subscriptionActive: boolean;
  lifetimePlus?: boolean;
  paidPlusUntil?: number;
  subscriptionPlanStars?: 99;
  subscriptionPlanGram?: 1;
  customWallpaperUrl: string;
  wallpaperBlur: number;
  wallpaperDim: number;
  accentPreset: AccentPreset;
  likedGenres: string[];
  savedWallpapers?: string[];
  isSupporter?: boolean;
  totalDonatedStars?: number;
  totalDonatedGram?: number;
  bonusPlusUntil?: number;
  starsPlusUntil?: number;
  referralCreditsCount?: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Track {
  id: string;
  ownerUid: string;
  creatorTelegram: string;
  title: string;
  artist: string;
  genre: string;
  mood: string;
  bpm: number;
  durationSec: number;
  coverUrl: string;
  audioUrl: string;
  sourceType: TrackSourceType;
  youtubeId?: string;
  isPublic: boolean;
  playsCount: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Playlist {
  id: string;
  ownerUid: string;
  ownerName: string;
  ownerTelegram: string;
  title: string;
  description: string;
  coverUrl: string;
  primaryGenre: string;
  isPublic: boolean;
  trackIds: string[];
  totalDonatedStars?: number;
  totalDonatedGram?: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface TrackLike {
  trackId: string;
  genre: string;
  mood: string;
  artist: string;
  createdAt?: unknown;
  trackSnapshot?: Track;
}

export interface Donation {
  id: string;
  fromUid: string;
  fromTelegram: string;
  toUid: string;
  toTelegram: string;
  trackId: string;
  trackTitle: string;
  targetType?: 'track' | 'playlist';
  amountStars?: number;
  amountGram?: number;
  message?: string;
  txHash: string;
  createdAt?: unknown;
}

export interface SubscriptionRecord {
  userId: string;
  telegramHandle: string;
  amountStars: 99;
  currency: 'XTR';
  txHash: string;
  status: 'active';
  purchasedAt?: unknown;
}

export interface TrackComment {
  id: string;
  trackId: string;
  authorUid: string;
  authorTelegram: string;
  authorDisplayName: string;
  isSupporter: boolean;
  timestampSec: number;
  text: string;
  reaction?: string;
  createdAt?: unknown;
}

export interface ListeningRoom {
  id: string;
  hostUid: string;
  hostTelegram: string;
  hostIsSupporter: boolean;
  trackId: string;
  isPlaying: boolean;
  positionSec: number;
  guestUid?: string;
  guestTelegram?: string;
  lastReaction?: string;
  lastReactionBy?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CreatorStat {
  key: string;
  creatorTelegram: string;
  artist: string;
  coverUrl: string;
  totalStars?: number;
  totalGram?: number;
  tipsCount: number;
  updatedAt?: unknown;
}

export interface WaveSettings {
  mood: 'Все' | 'Ночной драйв' | 'Фокус' | 'Энергия' | 'Меланхолия';
  discovery: 'familiar' | 'balanced' | 'discovery';
  genreFocus: string;
}

export interface TelegramWebAppUser {
  id: number;
  first_name: string;
  last_name?: string;
  username?: string;
  photo_url?: string;
}

export const GENRES = [
  'Phonk',
  'Synthwave',
  'Electronic',
  'Deep House',
  'Lo-Fi',
  'Ambient',
  'Hip-Hop',
  'Indie',
] as const;

export const MOODS = [
  'Ночной драйв',
  'Фокус',
  'Энергия',
  'Меланхолия',
] as const;

export const WALLPAPER_PRESETS = [
  {
    id: 'pure-obsidian',
    label: 'Чистый обсидиан',
    url: '',
  },
] as const;

export const COVER_PRESETS = [
  '/src/assets/images/cover_night_drive_1796774686615.jpg',
  '/src/assets/images/cover_monk_ambient_1796774686568.jpg',
  '/src/assets/images/cover_phonk_underground_1796774686920.jpg',
  '/src/assets/images/cover_electronic_pulse_1796774687722.jpg',
] as const;

export const ACCENT_THEMES: Record<
  AccentPreset,
  { label: string; button: string; text: string; ring: string; bar: string; glow: string; rgb: string }
> = {
  cyan: {
    label: 'Monq Blue',
    button: 'bg-sky-400 hover:bg-sky-300 text-zinc-950',
    text: 'text-sky-400',
    ring: 'focus-visible:ring-sky-400',
    bar: 'bg-sky-400',
    glow: 'rgba(56, 189, 248, 0.55)',
    rgb: '56, 189, 248',
  },
  amber: {
    label: 'Янтарь',
    button: 'bg-amber-500 hover:bg-amber-400 text-zinc-950',
    text: 'text-amber-400',
    ring: 'focus-visible:ring-amber-400',
    bar: 'bg-amber-500',
    glow: 'rgba(245, 158, 11, 0.45)',
    rgb: '245, 158, 11',
  },
  emerald: {
    label: 'Нефрит',
    button: 'bg-emerald-500 hover:bg-emerald-400 text-zinc-950',
    text: 'text-emerald-400',
    ring: 'focus-visible:ring-emerald-400',
    bar: 'bg-emerald-500',
    glow: 'rgba(16, 185, 129, 0.45)',
    rgb: '16, 185, 129',
  },
  slate: {
    label: 'Серебро',
    button: 'bg-zinc-100 hover:bg-white text-zinc-950',
    text: 'text-zinc-200',
    ring: 'focus-visible:ring-zinc-300',
    bar: 'bg-zinc-200',
    glow: 'rgba(228, 228, 231, 0.35)',
    rgb: '228, 228, 231',
  },
  crimson: {
    label: 'Рубин',
    button: 'bg-rose-500 hover:bg-rose-400 text-zinc-950',
    text: 'text-rose-400',
    ring: 'focus-visible:ring-rose-400',
    bar: 'bg-rose-500',
    glow: 'rgba(244, 63, 94, 0.45)',
    rgb: '244, 63, 94',
  },
};

export const VALIDATION_LIMITS = {
  TITLE_MAX: 140,
  PLAYLIST_TITLE_MAX: 120,
  PLAYLIST_DESC_MAX: 500,
  DISPLAY_NAME_MAX: 80,
  COMMENT_MAX: 160,
  HANDLE_REGEX: /^@[a-zA-Z0-9_]{3,32}$/,
} as const;
