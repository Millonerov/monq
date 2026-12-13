import {
  CreatorStat,
  Donation,
  Playlist,
  Track,
  TrackComment,
  TrackLike,
  TelegramWebAppUser,
  UserProfile,
} from '../types';

export interface AccountWorkspace {
  profile: UserProfile;
  userTracks: Track[];
  userPlaylists: Playlist[];
  likes: TrackLike[];
  donations: Donation[];
  updatedAt: number;
}

export interface PublicCatalogCache {
  tracks: Track[];
  playlists: Playlist[];
  creatorStats: CreatorStat[];
  updatedAt: number;
}

export interface ManualTelegramSession {
  uid: string;
  user: TelegramWebAppUser;
  linkedAt: number;
}

const WORKSPACE_KEY_PREFIX = 'monq_account_ws_v2:';
const PUBLIC_CATALOG_KEY = 'monq_public_catalog_v2';
const COMMENTS_KEY_PREFIX = 'monq_comments_v2:';
const TG_SESSION_KEY = 'monq_tg_session_v1';
const AUTO_WEB_UID_KEY = 'monq_auto_web_uid_v1';
const FIRST_SEEN_UID_PREFIX = 'monq_first_seen_v2:';
const DB_RESET_EPOCH_KEY = 'monq_clean_db_epoch_v3';

/** One-time cleanup of pre-deploy test tracks and leaked promo/subscription flags while preserving user likes & playlists */
export function runOneTimeCleanCatalogMigration(): void {
  try {
    if (localStorage.getItem(DB_RESET_EPOCH_KEY) === '3') return;
    localStorage.removeItem(PUBLIC_CATALOG_KEY);
    localStorage.removeItem('monq_promo_receipt_v1');
    const keysToUpdate: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(WORKSPACE_KEY_PREFIX)) {
        keysToUpdate.push(k);
      }
    }
    for (const k of keysToUpdate) {
      try {
        const raw = localStorage.getItem(k);
        if (!raw) continue;
        const parsed = JSON.parse(raw) as Partial<AccountWorkspace>;
        if (parsed && parsed.profile) {
          localStorage.setItem(
            k,
            JSON.stringify({
              ...parsed,
              profile: {
                ...parsed.profile,
                subscriptionActive: false,
                lifetimePlus: false,
                paidPlusUntil: 0,
              },
              userTracks: [],
              updatedAt: Date.now(),
            })
          );
        }
      } catch {
        localStorage.removeItem(k);
      }
    }
    localStorage.setItem(DB_RESET_EPOCH_KEY, '3');
  } catch {
    // ignore storage errors
  }
}

export function getOrCreateFirstSeenForUid(uid: string): number {
  if (!uid) return Date.now();
  try {
    const key = `${FIRST_SEEN_UID_PREFIX}${uid}`;
    const saved = Number(localStorage.getItem(key) || 0);
    if (Number.isFinite(saved) && saved > 1_700_000_000_000) {
      return saved;
    }
    const now = Date.now();
    localStorage.setItem(key, String(now));
    return now;
  } catch {
    return Date.now();
  }
}

export function syncEarlierFirstSeenForUid(uid: string, candidateMs: number | null | undefined): void {
  if (!uid || !candidateMs || !Number.isFinite(candidateMs) || candidateMs < 1_700_000_000_000) return;
  try {
    const key = `${FIRST_SEEN_UID_PREFIX}${uid}`;
    const current = Number(localStorage.getItem(key) || 0);
    if (!current || candidateMs < current) {
      localStorage.setItem(key, String(candidateMs));
    }
  } catch {
    // ignore storage errors
  }
}

export function getOrCreateAutoWebUid(): string {
  try {
    const existing = localStorage.getItem(AUTO_WEB_UID_KEY)?.trim() || '';
    if (/^web_[a-zA-Z0-9]{8,24}$/.test(existing)) {
      return existing;
    }
    const generated = `web_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    localStorage.setItem(AUTO_WEB_UID_KEY, generated);
    return generated;
  } catch {
    return `web_${Math.random().toString(36).slice(2, 12)}`;
  }
}

/** Strip Firestore FieldValue sentinels (like serverTimestamp()) into JSON-safe numbers */
export function sanitizeForStorage<T>(value: T): T {
  if (value === null || value === undefined) return value;
  if (typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeForStorage(item)) as unknown as T;
  }
  const obj = value as Record<string, unknown>;
  // Detect Firestore FieldValue / Timestamp objects
  if (typeof obj.toMillis === 'function') {
    return (obj.toMillis as () => number)() as unknown as T;
  }
  if ('_methodName' in obj && Object.keys(obj).length <= 2) {
    return Date.now() as unknown as T;
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined && typeof v !== 'function') {
      out[k] = sanitizeForStorage(v);
    }
  }
  return out as T;
}

export function readAccountWorkspaceLocal(uid: string): AccountWorkspace | null {
  if (!uid) return null;
  try {
    const raw = localStorage.getItem(`${WORKSPACE_KEY_PREFIX}${uid}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AccountWorkspace>;
    if (!parsed || !parsed.profile) return null;
    return {
      profile: parsed.profile,
      userTracks: Array.isArray(parsed.userTracks) ? parsed.userTracks : [],
      userPlaylists: Array.isArray(parsed.userPlaylists) ? parsed.userPlaylists : [],
      likes: Array.isArray(parsed.likes) ? parsed.likes : [],
      donations: Array.isArray(parsed.donations) ? parsed.donations : [],
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
    };
  } catch {
    return null;
  }
}

export function writeAccountWorkspaceLocal(uid: string, ws: AccountWorkspace): void {
  if (!uid) return;
  try {
    const clean = sanitizeForStorage(ws);
    localStorage.setItem(`${WORKSPACE_KEY_PREFIX}${uid}`, JSON.stringify(clean));
  } catch {
    // ignore storage quota errors
  }
}

export function readPublicCatalogLocal(): PublicCatalogCache {
  try {
    const raw = localStorage.getItem(PUBLIC_CATALOG_KEY);
    if (!raw) return { tracks: [], playlists: [], creatorStats: [], updatedAt: 0 };
    const parsed = JSON.parse(raw) as Partial<PublicCatalogCache>;
    return {
      tracks: Array.isArray(parsed.tracks) ? parsed.tracks : [],
      playlists: Array.isArray(parsed.playlists) ? parsed.playlists : [],
      creatorStats: Array.isArray(parsed.creatorStats) ? parsed.creatorStats : [],
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : 0,
    };
  } catch {
    return { tracks: [], playlists: [], creatorStats: [], updatedAt: 0 };
  }
}

export function writePublicCatalogLocal(catalog: PublicCatalogCache): void {
  try {
    const clean = sanitizeForStorage({
      tracks: catalog.tracks.slice(0, 150),
      playlists: catalog.playlists.slice(0, 60),
      creatorStats: catalog.creatorStats.slice(0, 50),
      updatedAt: catalog.updatedAt || Date.now(),
    });
    localStorage.setItem(PUBLIC_CATALOG_KEY, JSON.stringify(clean));
  } catch {
    // ignore storage quota errors
  }
}

export function readTrackCommentsLocal(trackId: string): TrackComment[] {
  if (!trackId) return [];
  try {
    const raw = localStorage.getItem(`${COMMENTS_KEY_PREFIX}${trackId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as TrackComment[]) : [];
  } catch {
    return [];
  }
}

export function writeTrackCommentsLocal(trackId: string, comments: TrackComment[]): void {
  if (!trackId) return;
  try {
    const clean = sanitizeForStorage(comments.slice(-60));
    localStorage.setItem(`${COMMENTS_KEY_PREFIX}${trackId}`, JSON.stringify(clean));
  } catch {
    // ignore storage quota
  }
}

export function readTgSessionLocal(): ManualTelegramSession | null {
  try {
    const raw = localStorage.getItem(TG_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ManualTelegramSession>;
    if (!parsed?.uid || !parsed?.user) return null;
    return parsed as ManualTelegramSession;
  } catch {
    return null;
  }
}

export function writeTgSessionLocal(session: ManualTelegramSession): void {
  try {
    localStorage.setItem(TG_SESSION_KEY, JSON.stringify(session));
  } catch {
    // ignore storage quota
  }
}

export function clearTgSessionLocal(): void {
  try {
    localStorage.removeItem(TG_SESSION_KEY);
  } catch {
    // ignore
  }
}

export async function withTimeout<T>(promise: Promise<T>, ms = 2500): Promise<T> {
  return await Promise.race([
    promise,
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error('TIMEOUT')), ms)),
  ]);
}
