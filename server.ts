import 'dotenv/config';
import express from 'express';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import multer from 'multer';
import type { chooseFormat as ChooseFormatFn, Ytdl as YtdlClass } from '@distube/ytdl-core';
import {
  AGREEMENT_DOC,
  CONSENT_DOC,
  LEGAL_DOCS_UPDATED_AT,
  PRIVACY_DOC,
  type LegalDocumentData,
} from './src/data/legalDocs';

type YtdlModule = {
  Ytdl: typeof YtdlClass;
  chooseFormat: typeof ChooseFormatFn;
};

let cachedYtdlClient: { ytdl: InstanceType<typeof YtdlClass>; chooseFormat: typeof ChooseFormatFn } | null = null;
async function getYtdlClient() {
  if (cachedYtdlClient) return cachedYtdlClient;
  const pkgName = ['@distube', 'ytdl-core'].join('/');
  const mod = (await import(/* @vite-ignore */ pkgName)) as YtdlModule;
  cachedYtdlClient = {
    ytdl: new mod.Ytdl(),
    chooseFormat: mod.chooseFormat,
  };
  return cachedYtdlClient;
}

const isVercel = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.VERCEL_ENV);
const PORT = Number(process.env.PORT) || 3000;
const app = express();
app.set('trust proxy', 1);

function getEnvCaseInsensitive(...candidates: string[]): string {
  const lowerSet = new Set(candidates.map((c) => c.toLowerCase()));
  for (const [k, v] of Object.entries(process.env)) {
    if (lowerSet.has(k.toLowerCase()) && typeof v === 'string' && v.trim()) {
      return v.trim();
    }
  }
  return '';
}

const BOT_TOKEN = getEnvCaseInsensitive('bottoken', 'bot_token', 'BotToken', 'BOTTOKEN');
const PROMO_SECRET = getEnvCaseInsensitive('promo', 'PROMO', 'promo_code', 'PROMO_CODE');
const MONQ_PLUS_PRICE_STARS = 199;
const MONQ_PLUS_PRICE_RUB = 199;
const PLATEGA_MERCHANT_ID = getEnvCaseInsensitive('PLATEGA_MERCHANT_ID', 'platega_merchant_id');
const PLATEGA_SECRET = getEnvCaseInsensitive('PLATEGA_SECRET', 'platega_secret');
const PLATEGA_TEST_MODE =
  getEnvCaseInsensitive('PLATEGA_TEST_MODE', 'platega_test_mode').toLowerCase() === 'true' ||
  !PLATEGA_MERCHANT_ID ||
  !PLATEGA_SECRET;

function resolvePublicAppUrl(): string {
  const explicit = getEnvCaseInsensitive('BOT_SITE_URL', 'PUBLIC_SITE_URL', 'RENDER_EXTERNAL_URL');
  if (explicit) return explicit.replace(/\/+$/, '');
  const railwayDomain = getEnvCaseInsensitive('RAILWAY_PUBLIC_DOMAIN');
  if (railwayDomain) {
    return `https://${railwayDomain.replace(/^https?:\/\//i, '').replace(/\/+$/, '')}`;
  }
  const koyebDomain = getEnvCaseInsensitive('KOYEB_PUBLIC_DOMAIN');
  if (koyebDomain) {
    return `https://${koyebDomain.replace(/^https?:\/\//i, '').replace(/\/+$/, '')}`;
  }
  return 'https://monqservice.duckdns.org';
}

const PUBLIC_APP_URL = resolvePublicAppUrl();
const RECEIPT_SECRET =
  BOT_TOKEN || PROMO_SECRET
    ? crypto.createHash('sha256').update(`monq-receipt:${BOT_TOKEN}:${PROMO_SECRET}`).digest()
    : crypto.randomBytes(32);
const TELEGRAM_WEBHOOK_SECRET =
  getEnvCaseInsensitive('TELEGRAM_WEBHOOK_SECRET') ||
  (BOT_TOKEN
    ? crypto.createHmac('sha256', BOT_TOKEN).update('monq-tg-webhook-secret').digest('hex').slice(0, 48)
    : '');
let webhookRegisteredWithSecret = false;


const uploadsDir = isVercel
  ? path.join(os.tmpdir(), 'monq_uploads')
  : path.resolve(process.cwd(), 'uploads');
try {
  if (!fs.existsSync(uploadsDir)) {
    fs.mkdirSync(uploadsDir, { recursive: true });
  }
} catch {
  // Non-fatal in read-only environments
}

app.use(express.json({ limit: '4mb' }));

// Allow frontend hosted on Render, Koyeb, Railway, Vercel, and local dev to reach API cleanly
app.use('/api', (req, res, next) => {
  const origin = req.headers.origin;
  let publicOrigin = '';
  try {
    publicOrigin = PUBLIC_APP_URL ? new URL(PUBLIC_APP_URL).origin : '';
  } catch {
    publicOrigin = '';
  }
  if (
    origin &&
    (origin === publicOrigin ||
      origin === 'https://monq-s6wa.vercel.app' ||
      origin === 'https://monq-s6wa-git-main-anona.vercel.app' ||
      /^https:\/\/monq-[a-z0-9-]+\.vercel\.app$/i.test(origin) ||
      /^https:\/\/[a-z0-9-]+\.onrender\.com$/i.test(origin) ||
      /^https:\/\/[a-z0-9-]+\.duckdns\.org$/i.test(origin) ||
      /^https:\/\/[a-z0-9.-]+\.koyeb\.app$/i.test(origin) ||
      /^https:\/\/[a-z0-9-]+\.up\.railway\.app$/i.test(origin) ||
      origin.startsWith('http://localhost:') ||
      origin.startsWith('https://ais-'))
  ) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
  }
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
});

// --- Secure File Uploads ---
const audioExtensions = new Set(['.mp3', '.wav', '.ogg', '.m4a', '.aac', '.flac', '.webm']);
const imageExtensions = new Set(['.jpg', '.jpeg', '.png', '.webp']);

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, uploadsDir);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const safeExt = /^[.a-z0-9]+$/.test(ext) ? ext : '.bin';
    const unique = `${Date.now()}_${Math.random().toString(36).slice(2, 10)}${safeExt}`;
    cb(null, unique);
  },
});

const uploadAudio = multer({
  storage,
  limits: { fileSize: 25 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (audioExtensions.has(ext) || file.mimetype.startsWith('audio/')) {
      cb(null, true);
    } else {
      cb(new Error('Поддерживаются только аудиофайлы (.mp3, .wav, .ogg, .m4a, .flac)'));
    }
  },
});

const uploadImage = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (imageExtensions.has(ext) || file.mimetype.startsWith('image/')) {
      cb(null, true);
    } else {
      cb(new Error('Поддерживаются только изображения (.jpg, .png, .webp)'));
    }
  },
});

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'monq-server' });
});

app.post('/api/upload-audio', (req, res) => {
  uploadAudio.single('audio')(req, res, (err) => {
    if (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Ошибка загрузки аудио' });
      return;
    }
    if (!req.file) {
      res.status(400).json({ error: 'Файл не передан' });
      return;
    }
    res.json({
      audioUrl: `/api/media/${req.file.filename}`,
      originalName: req.file.originalname,
      size: req.file.size,
    });
  });
});

app.post('/api/upload-image', (req, res) => {
  uploadImage.single('image')(req, res, (err) => {
    if (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Ошибка загрузки изображения' });
      return;
    }
    if (!req.file) {
      res.status(400).json({ error: 'Изображение не передано' });
      return;
    }
    if (isVercel) {
      try {
        const buf = fs.readFileSync(req.file.path);
        const mime = req.file.mimetype && req.file.mimetype.startsWith('image/') ? req.file.mimetype : 'image/jpeg';
        const dataUrl = `data:${mime};base64,${buf.toString('base64')}`;
        try {
          fs.unlinkSync(req.file.path);
        } catch {
          // ignore cleanup
        }
        res.json({
          imageUrl: dataUrl,
          size: req.file.size,
        });
        return;
      } catch {
        // fallback to /api/media below
      }
    }
    res.json({
      imageUrl: `/api/media/${req.file.filename}`,
      size: req.file.size,
    });
  });
});

app.get('/api/media/:filename', (req, res) => {
  const filename = String(req.params.filename || '');
  if (!/^[a-zA-Z0-9._-]+$/.test(filename)) {
    res.status(400).json({ error: 'Недопустимое имя файла' });
    return;
  }
  const resolved = path.resolve(uploadsDir, filename);
  if (!resolved.startsWith(uploadsDir + path.sep) || !fs.existsSync(resolved)) {
    res.status(404).json({ error: 'Файл не найден' });
    return;
  }
  res.sendFile(resolved);
});

// --- Multi-Platform Track Import & SSRF Allowlists ---
type ImportPlatform = 'youtube' | 'spotify' | 'soundcloud' | 'yandex';

function extractYouTubeVideoId(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    const allowedHosts = new Set([
      'youtube.com',
      'www.youtube.com',
      'm.youtube.com',
      'music.youtube.com',
      'youtu.be',
    ]);
    if (!allowedHosts.has(host)) return null;

    let id = '';
    if (host === 'youtu.be') {
      id = parsed.pathname.split('/').filter(Boolean)[0] || '';
    } else if (parsed.pathname.startsWith('/shorts/')) {
      id = parsed.pathname.split('/')[2] || '';
    } else if (parsed.pathname.startsWith('/embed/')) {
      id = parsed.pathname.split('/')[2] || '';
    } else {
      id = parsed.searchParams.get('v') || '';
    }
    return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

function detectImportSource(rawUrl: string): {
  platform: ImportPlatform;
  normalizedUrl: string;
  youtubeId?: string;
  spotifyTrackId?: string;
  yandexTrackId?: string;
  yandexAlbumId?: string;
} | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();

    const ytId = extractYouTubeVideoId(rawUrl);
    if (ytId) {
      return {
        platform: 'youtube',
        normalizedUrl: `https://www.youtube.com/watch?v=${ytId}`,
        youtubeId: ytId,
      };
    }

    if (host === 'open.spotify.com' || host === 'play.spotify.com') {
      const match = parsed.pathname.match(/\/(?:intl-[a-z-]+\/)?track\/([a-zA-Z0-9]{10,40})/);
      if (match?.[1]) {
        return {
          platform: 'spotify',
          normalizedUrl: `https://open.spotify.com/track/${match[1]}`,
          spotifyTrackId: match[1],
        };
      }
    }

    if (
      host === 'soundcloud.com' ||
      host === 'www.soundcloud.com' ||
      host === 'm.soundcloud.com' ||
      host === 'on.soundcloud.com'
    ) {
      const segments = parsed.pathname.split('/').filter(Boolean);
      if (segments.length >= 1) {
        return {
          platform: 'soundcloud',
          normalizedUrl: `https://${host}${parsed.pathname}`,
        };
      }
    }

    if (
      host === 'music.yandex.ru' ||
      host === 'music.yandex.com' ||
      host === 'music.yandex.by' ||
      host === 'music.yandex.kz'
    ) {
      const albumTrack = parsed.pathname.match(/\/album\/(\d+)\/track\/(\d+)/);
      const singleTrack = parsed.pathname.match(/\/track\/(\d+)/);
      const trackId = albumTrack?.[2] || singleTrack?.[1];
      const albumId = albumTrack?.[1];
      if (trackId) {
        return {
          platform: 'yandex',
          normalizedUrl: albumId
            ? `https://music.yandex.ru/album/${albumId}/track/${trackId}`
            : `https://music.yandex.ru/track/${trackId}`,
          yandexTrackId: trackId,
          ...(albumId ? { yandexAlbumId: albumId } : {}),
        };
      }
    }

    return null;
  } catch {
    return null;
  }
}

function isAllowedExternalAudioUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'p.scdn.co' ||
      host === 'cdnt-preview.dzcdn.net' ||
      host.endsWith('.dzcdn.net') ||
      host.endsWith('.sndcdn.com') ||
      host === 'audio-ssl.itunes.apple.com'
    );
  } catch {
    return false;
  }
}

function inferGenreFromTitle(text: string): { genre: string; mood: string; bpm: number } {
  const lower = text.toLowerCase();
  if (lower.includes('phonk') || lower.includes('фонк') || lower.includes('drift')) {
    return { genre: 'Phonk', mood: 'Ночной драйв', bpm: 135 };
  }
  if (lower.includes('synth') || lower.includes('retrowave') || lower.includes('80s')) {
    return { genre: 'Synthwave', mood: 'Ночной драйв', bpm: 118 };
  }
  if (lower.includes('house') || lower.includes('club') || lower.includes('remix')) {
    return { genre: 'Deep House', mood: 'Энергия', bpm: 124 };
  }
  if (lower.includes('lofi') || lower.includes('lo-fi') || lower.includes('chill') || lower.includes('study')) {
    return { genre: 'Lo-Fi', mood: 'Фокус', bpm: 84 };
  }
  if (lower.includes('ambient') || lower.includes('drone') || lower.includes('meditation')) {
    return { genre: 'Ambient', mood: 'Фокус', bpm: 72 };
  }
  if (lower.includes('rap') || lower.includes('hip') || lower.includes('trap') || lower.includes('type beat')) {
    return { genre: 'Hip-Hop', mood: 'Энергия', bpm: 140 };
  }
  if (lower.includes('rock') || lower.includes('indie') || lower.includes('guitar')) {
    return { genre: 'Indie', mood: 'Меланхолия', bpm: 110 };
  }
  return { genre: 'Electronic', mood: 'Ночной драйв', bpm: 122 };
}

function findCachedYouTubeFile(videoId: string): string | null {
  const candidates = [`yt_${videoId}.webm`, `yt_${videoId}.m4a`, `yt_${videoId}.mp3`];
  for (const c of candidates) {
    const p = path.resolve(uploadsDir, c);
    if (p.startsWith(uploadsDir + path.sep) && fs.existsSync(p)) {
      return c;
    }
  }
  return null;
}

async function searchYouTubeTrackAudio(searchQuery: string): Promise<{
  videoId: string;
  audioUrl: string;
  durationSec: number;
} | null> {
  const cleanQuery = searchQuery.trim().slice(0, 120);
  if (!cleanQuery) return null;

  try {
    const resp = await fetch(
      `https://www.youtube.com/results?search_query=${encodeURIComponent(cleanQuery)}`,
      {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
          'Accept-Language': 'ru-RU,ru;q=0.9,en-US;q=0.8',
        },
        signal: AbortSignal.timeout(6500),
      }
    );
    if (!resp.ok) return null;
    const html = await resp.text();
    const matches = Array.from(html.matchAll(/"videoId":"([a-zA-Z0-9_-]{11})"/g)).map((m) => m[1]);
    const uniqueIds = Array.from(new Set(matches)).slice(0, 4);

    const { ytdl } = await getYtdlClient();
    for (const vid of uniqueIds) {
      try {
        const info = await Promise.race([
          ytdl.getInfo(`https://www.youtube.com/watch?v=${vid}`),
          new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), 5500)),
        ]);
        const audioFormats = info.formats.filter((f) => f.hasAudio && !f.hasVideo);
        const len = Number(info.videoDetails?.lengthSeconds || 0);
        if (audioFormats.length > 0 && len > 15 && len < 900) {
          return {
            videoId: vid,
            audioUrl: `/api/stream-youtube/${vid}`,
            durationSec: len,
          };
        }
      } catch {
        // Try next candidate videoId
      }
    }
  } catch {
    // Non-fatal
  }
  return null;
}

async function searchDeezerAudio(searchQuery: string): Promise<{
  audioUrl: string;
  durationSec: number;
  title?: string;
  artist?: string;
} | null> {
  const cleanQuery = searchQuery.trim().slice(0, 120);
  if (!cleanQuery) return null;
  try {
    const resp = await fetch(
      `https://api.deezer.com/search?q=${encodeURIComponent(cleanQuery)}&limit=3`,
      { signal: AbortSignal.timeout(5000) }
    );
    if (!resp.ok) return null;
    const json = (await resp.json()) as {
      data?: Array<{
        title?: string;
        duration?: number;
        preview?: string;
        artist?: { name?: string };
      }>;
    };
    const item = json.data?.find((d) => d.preview && isAllowedExternalAudioUrl(d.preview));
    if (!item || !item.preview) return null;
    return {
      audioUrl: `/api/stream-external?url=${encodeURIComponent(item.preview)}`,
      durationSec: 30,
      title: item.title,
      artist: item.artist?.name,
    };
  } catch {
    return null;
  }
}

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

let cachedScClientId = '';
let cachedScClientIdAt = 0;
let scClientIdInFlight: Promise<string> | null = null;
const scClientIdStorePath = path.resolve(uploadsDir, 'monq_sc_cid.json');

try {
  if (scClientIdStorePath.startsWith(uploadsDir + path.sep) && fs.existsSync(scClientIdStorePath)) {
    const rawCid = JSON.parse(fs.readFileSync(scClientIdStorePath, 'utf-8')) as {
      clientId?: string;
      cachedAt?: number;
    };
    if (
      rawCid?.clientId &&
      typeof rawCid.cachedAt === 'number' &&
      Date.now() - rawCid.cachedAt < 6 * 3600 * 1000
    ) {
      cachedScClientId = rawCid.clientId;
      cachedScClientIdAt = rawCid.cachedAt;
    }
  }
} catch {
  // Non-fatal
}

function saveScClientIdToDisk(clientId: string, cachedAt: number) {
  try {
    if (!scClientIdStorePath.startsWith(uploadsDir + path.sep)) return;
    fs.writeFileSync(scClientIdStorePath, JSON.stringify({ clientId, cachedAt }), 'utf-8');
  } catch {
    // Non-fatal
  }
}

async function ensureSoundCloudClientId(htmlHint?: string, forceRefresh = false): Promise<string> {
  if (!forceRefresh && cachedScClientId && Date.now() - cachedScClientIdAt < 6 * 3600 * 1000) {
    return cachedScClientId;
  }
  if (!forceRefresh && !htmlHint && scClientIdInFlight) {
    return scClientIdInFlight;
  }

  const runLookup = async (): Promise<string> => {
    const inspectHtml = async (html: string): Promise<string> => {
      const inlineMatch = html.match(/"client_id":"([a-zA-Z0-9]{20,40})"/);
      if (inlineMatch?.[1]) return inlineMatch[1];
      const scriptMatches = Array.from(
        html.matchAll(/src="(https:\/\/a-v2\.sndcdn\.com\/assets\/[^"]+\.js)"/g)
      ).map((m) => m[1]);
      if (scriptMatches.length === 0) return '';
      try {
        return await Promise.any(
          scriptMatches.slice(-6).map(async (jsUrl) => {
            const jsResp = await fetch(jsUrl, { signal: AbortSignal.timeout(2500) });
            if (!jsResp.ok) throw new Error('bad status');
            const js = await jsResp.text();
            const cidMatch = js.match(/client_id\s*:\s*"([a-zA-Z0-9]{20,40})"/);
            if (cidMatch?.[1]) return cidMatch[1];
            throw new Error('no client_id');
          })
        );
      } catch {
        return '';
      }
    };

    if (htmlHint) {
      const found = await inspectHtml(htmlHint);
      if (found) {
        cachedScClientId = found;
        cachedScClientIdAt = Date.now();
        saveScClientIdToDisk(cachedScClientId, cachedScClientIdAt);
        return cachedScClientId;
      }
    }

    try {
      const pageResp = await fetch('https://soundcloud.com', {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        signal: AbortSignal.timeout(2800),
      });
      if (pageResp.ok) {
        const html = await pageResp.text();
        const found = await inspectHtml(html);
        if (found) {
          cachedScClientId = found;
          cachedScClientIdAt = Date.now();
          saveScClientIdToDisk(cachedScClientId, cachedScClientIdAt);
          return cachedScClientId;
        }
      }
    } catch {
      // Non-fatal
    }
    return cachedScClientId;
  };

  if (!htmlHint && !forceRefresh) {
    scClientIdInFlight = runLookup().finally(() => {
      scClientIdInFlight = null;
    });
    return scClientIdInFlight;
  }
  return runLookup();
}

async function getSoundCloudClientId(htmlHint?: string): Promise<string> {
  return ensureSoundCloudClientId(htmlHint, false);
}

function upgradeScArtworkUrl(url?: string | null): string {
  if (!url || typeof url !== 'string') return '';
  if (!/^https?:\/\//i.test(url)) return '';
  return url
    .replace(/^http:\/\//i, 'https://')
    .replace(/-large\.(jpg|jpeg|png|webp)/i, '-t500x500.$1');
}

interface ResolvedTrackCandidate {
  id: string;
  title: string;
  artist: string;
  durationSec: number;
  coverUrl: string;
  audioUrl: string;
  sourceType: 'soundcloud' | 'youtube' | 'catalog';
  trackUrl?: string;
  youtubeId?: string;
}

interface ScApiTrackItem {
  id?: number;
  title?: string;
  duration?: number;
  full_duration?: number;
  artwork_url?: string | null;
  permalink_url?: string;
  track_authorization?: string;
  playback_count?: number;
  user?: { username?: string; avatar_url?: string | null };
  media?: {
    transcodings?: Array<{
      url?: string;
      preset?: string;
      snipped?: boolean;
      format?: { protocol?: string; mime_type?: string };
    }>;
  };
}

const scTrackMetaCache = new Map<string, { item: ScApiTrackItem; cachedAt: number }>();

const MIN_TRACK_DURATION_SEC = 30;
const MAX_TRACK_DURATION_SEC = 300; // 5 minutes
const AI_OR_SPAM_MUSIC_REGEX =
  /(?:\b(?:suno(?:\s*ai)?|udio(?:\s*ai)?|aiva|boomy|mubert|soundraw|aimusic|bgm|royalty[\s-]*free|no[\s-]*copyright|stock[\s-]*music|vinahouse)\b|ai[\s_-]*(?:generated|music|song|track|cover|remix|voice|vocals|slop|version)|нейросет|нейромузык|нейротрек|нейрокавер|ии[\s_-]*кавер|сгенерировано[\s_-]*ии|luxury\s*deep|koifish|deep\s*chill\s*mix|nhạc\s*trẻ|nhac\s*remix|nonstop\s*remix|tuyển\s*tập|sleep\s*music|study\s*music|meditation\s*music|relaxing\s*music|relaxing\s*piano|cafe\s*music|spa\s*music|background\s*music|lofi\s*girl\s*24|24\/7\s*radio|\b1\s*hour\b|\b10\s*hours\b|mega\s*mix|full\s*album\s*mix)/iu;
const WAVE_FILLER_REGEX =
  /(?:\btype\s*beat\b|\bfree\s*beat\b|\bfree\s*for\s*profit\b|\bkaraoke\b|\binstrumental\s*remake\b|\b8d\s*audio\b)/iu;

function isAiOrSpamTrack(title?: unknown, artist?: unknown, strictWave = false): boolean {
  const t = typeof title === 'string' ? title : '';
  const a = typeof artist === 'string' ? artist : '';
  const combined = `${a} ${t}`.trim();
  if (!combined) return true;
  if (AI_OR_SPAM_MUSIC_REGEX.test(combined)) return true;
  if (strictWave && WAVE_FILLER_REGEX.test(combined)) return true;
  return false;
}

function isCleanTrackRecord(
  tr?: { title?: unknown; artist?: unknown; durationSec?: unknown } | null,
  strictWave = false
): boolean {
  if (!tr || typeof tr !== 'object') return false;
  const dur = Number(tr.durationSec);
  if (!Number.isFinite(dur) || dur < MIN_TRACK_DURATION_SEC || dur > MAX_TRACK_DURATION_SEC) {
    return false;
  }
  return !isAiOrSpamTrack(tr.title, tr.artist, strictWave);
}

function isPlainScTranscoding(
  tr?: NonNullable<NonNullable<ScApiTrackItem['media']>['transcodings']>[number]
): boolean {
  if (!tr || tr.snipped || !tr.url) return false;
  const proto = tr.format?.protocol || '';
  return proto === 'progressive' || proto === 'hls';
}

function mapScItemsToCandidates(list: ScApiTrackItem[], limitCount: number): ResolvedTrackCandidate[] {
  const playable = list.filter((t) => {
    if (!t?.id || !t.title) return false;
    const ms = t.full_duration || t.duration || 0;
    const dur = Math.round(ms / 1000);
    if (dur < MIN_TRACK_DURATION_SEC || dur > MAX_TRACK_DURATION_SEC) return false;
    if (isAiOrSpamTrack(t.title, t.user?.username || '', false)) return false;
    const trans = t.media?.transcodings || [];
    return trans.some(isPlainScTranscoding);
  });

  const sorted = [...playable].sort((a, b) => {
    const aFull = (a.full_duration || a.duration || 0) >= 45_000 ? 1 : 0;
    const bFull = (b.full_duration || b.duration || 0) >= 45_000 ? 1 : 0;
    if (bFull !== aFull) return bFull - aFull;
    return (b.playback_count || 0) - (a.playback_count || 0);
  });

  const out: ResolvedTrackCandidate[] = [];
  for (const item of sorted.slice(0, limitCount)) {
    const idStr = String(item.id);
    scTrackMetaCache.set(idStr, { item, cachedAt: Date.now() });
    if (scTrackMetaCache.size > 800) {
      const oldest = scTrackMetaCache.keys().next().value;
      if (oldest) scTrackMetaCache.delete(oldest);
    }
    const ms = item.full_duration || item.duration || 180_000;
    const durationSec = Math.round(ms / 1000);
    const title = decodeHtmlEntities(String(item.title || '')).slice(0, 140);
    const artist = decodeHtmlEntities(String(item.user?.username || 'SoundCloud Artist')).slice(0, 140);
    const cover =
      upgradeScArtworkUrl(item.artwork_url) ||
      upgradeScArtworkUrl(item.user?.avatar_url);

    out.push({
      id: `sc_${idStr}`,
      title,
      artist,
      durationSec,
      coverUrl: cover,
      audioUrl: `/api/stream-sc/${idStr}`,
      sourceType: 'soundcloud',
      ...(item.permalink_url ? { trackUrl: item.permalink_url } : {}),
    });
  }
  return out;
}

async function searchSoundCloudTracks(
  searchQuery: string,
  limitCount = 20
): Promise<ResolvedTrackCandidate[]> {
  const cleanQuery = searchQuery.trim().slice(0, 120);
  if (!cleanQuery) return [];
  let cid = await ensureSoundCloudClientId();
  if (!cid) return [];

  const reqLimit = Math.min(50, Math.max(6, limitCount));
  const runSearch = async (clientId: string) =>
    fetch(
      `https://api-v2.soundcloud.com/search/tracks?q=${encodeURIComponent(cleanQuery)}&client_id=${encodeURIComponent(clientId)}&limit=${reqLimit}`,
      {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        signal: AbortSignal.timeout(3500),
      }
    );

  let resp = await runSearch(cid).catch(() => null);
  if (resp && (resp.status === 401 || resp.status === 403)) {
    cid = await ensureSoundCloudClientId(undefined, true);
    if (cid) resp = await runSearch(cid).catch(() => null);
  }
  if (!resp?.ok) return [];

  try {
    const json = (await resp.json()) as { collection?: ScApiTrackItem[] };
    const list = Array.isArray(json.collection) ? json.collection : [];
    return mapScItemsToCandidates(list, limitCount);
  } catch {
    return [];
  }
}

async function searchSoundCloudCatalogWide(
  searchQuery: string
): Promise<ResolvedTrackCandidate[]> {
  const cleanQuery = searchQuery.trim().slice(0, 120);
  if (!cleanQuery) return [];
  let cid = await ensureSoundCloudClientId();
  if (!cid) return [];

  const fetchJson = async (url: string): Promise<Record<string, unknown> | null> => {
    const resp = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0' },
      signal: AbortSignal.timeout(3200),
    }).catch(() => null);
    if (resp && (resp.status === 401 || resp.status === 403)) {
      cid = await ensureSoundCloudClientId(undefined, true);
      return null;
    }
    if (!resp?.ok) return null;
    return (await resp.json().catch(() => null)) as Record<string, unknown> | null;
  };

  // Run 2 track pages (up to 100 tracks) + artist user search in parallel
  let [p1, p2, usersJson] = await Promise.all([
    fetchJson(
      `https://api-v2.soundcloud.com/search/tracks?q=${encodeURIComponent(cleanQuery)}&client_id=${encodeURIComponent(cid)}&limit=50`
    ),
    fetchJson(
      `https://api-v2.soundcloud.com/search/tracks?q=${encodeURIComponent(cleanQuery)}&client_id=${encodeURIComponent(cid)}&limit=50&offset=50`
    ),
    fetchJson(
      `https://api-v2.soundcloud.com/search/users?q=${encodeURIComponent(cleanQuery)}&client_id=${encodeURIComponent(cid)}&limit=4`
    ),
  ]);

  if (!p1 && cid) {
    [p1, p2, usersJson] = await Promise.all([
      fetchJson(
        `https://api-v2.soundcloud.com/search/tracks?q=${encodeURIComponent(cleanQuery)}&client_id=${encodeURIComponent(cid)}&limit=50`
      ),
      fetchJson(
        `https://api-v2.soundcloud.com/search/tracks?q=${encodeURIComponent(cleanQuery)}&client_id=${encodeURIComponent(cid)}&limit=50&offset=50`
      ),
      fetchJson(
        `https://api-v2.soundcloud.com/search/users?q=${encodeURIComponent(cleanQuery)}&client_id=${encodeURIComponent(cid)}&limit=4`
      ),
    ]);
  }

  const allScItems: ScApiTrackItem[] = [];
  if (Array.isArray(p1?.collection)) allScItems.push(...(p1.collection as ScApiTrackItem[]));
  if (Array.isArray(p2?.collection)) allScItems.push(...(p2.collection as ScApiTrackItem[]));

  // Pull full artist discographies for matching SoundCloud artists (up to top 2 matching profiles)
  const usersList = Array.isArray(usersJson?.collection)
    ? (usersJson.collection as Array<{ id?: number; username?: string; track_count?: number }>)
    : [];
  const lowerQ = cleanQuery.toLowerCase();
  const matchingUsers = usersList
    .filter((u) => {
      if (!u?.id || (u.track_count || 0) < 2) return false;
      const uname = (u.username || '').toLowerCase();
      return uname.includes(lowerQ) || lowerQ.includes(uname);
    })
    .slice(0, 2);

  if (matchingUsers.length > 0 && cid) {
    const userTrackPages = await Promise.all(
      matchingUsers.map((u) =>
        fetchJson(
          `https://api-v2.soundcloud.com/users/${u.id}/tracks?client_id=${encodeURIComponent(cid)}&limit=80`
        )
      )
    );
    for (const page of userTrackPages) {
      if (Array.isArray(page?.collection)) {
        allScItems.push(...(page.collection as ScApiTrackItem[]));
      }
    }
  }

  // Deduplicate by SoundCloud numeric ID before mapping
  const uniqueById = new Map<number, ScApiTrackItem>();
  for (const item of allScItems) {
    if (item?.id && !uniqueById.has(item.id)) {
      uniqueById.set(item.id, item);
    }
  }
  return mapScItemsToCandidates(Array.from(uniqueById.values()), 140);
}

function parseClockDurationToSec(rawText?: string): number {
  if (!rawText) return 180;
  const parts = rawText.trim().split(':').map((p) => parseInt(p, 10));
  if (parts.some((n) => Number.isNaN(n) || n < 0)) return 180;
  if (parts.length === 2) return Math.min(7200, Math.max(15, parts[0] * 60 + parts[1]));
  if (parts.length === 3) return Math.min(7200, Math.max(15, parts[0] * 3600 + parts[1] * 60 + parts[2]));
  return 180;
}

async function searchYouTubeTrackList(
  searchQuery: string,
  limitCount = 24
): Promise<ResolvedTrackCandidate[]> {
  const cleanQuery = searchQuery.trim().slice(0, 120);
  if (!cleanQuery) return [];
  try {
    const resp = await fetch(
      `https://www.youtube.com/results?search_query=${encodeURIComponent(`${cleanQuery} audio`)}&sp=EgIQAQ%253D%253D`,
      {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
          'Accept-Language': 'ru-RU,ru;q=0.9,en;q=0.8',
        },
        signal: AbortSignal.timeout(3000),
      }
    );
    if (!resp.ok) return [];
    const html = await resp.text();
    const match = html.match(/var ytInitialData\s*=\s*(\{.+?\});<\/script>/);
    if (!match?.[1]) return [];
    const data = JSON.parse(match[1]) as {
      contents?: {
        twoColumnSearchResultsRenderer?: {
          primaryContents?: {
            sectionListRenderer?: {
              contents?: Array<{
                itemSectionRenderer?: {
                  contents?: Array<{
                    videoRenderer?: {
                      videoId?: string;
                      title?: { runs?: Array<{ text?: string }>; simpleText?: string };
                      ownerText?: { runs?: Array<{ text?: string }> };
                      lengthText?: { simpleText?: string };
                    };
                  }>;
                };
              }>;
            };
          };
        };
      };
    };

    const sections =
      data?.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents || [];
    const out: ResolvedTrackCandidate[] = [];
    for (const sec of sections) {
      const items = sec?.itemSectionRenderer?.contents || [];
      for (const item of items) {
        const vr = item.videoRenderer;
        if (!vr?.videoId || !/^[a-zA-Z0-9_-]{11}$/.test(vr.videoId)) continue;
        const rawTitle =
          vr.title?.runs?.map((r) => r.text || '').join('') || vr.title?.simpleText || '';
        const cleanTitle = decodeHtmlEntities(rawTitle).trim();
        if (!cleanTitle) continue;
        const durationSec = parseClockDurationToSec(vr.lengthText?.simpleText);
        if (durationSec < MIN_TRACK_DURATION_SEC || durationSec > MAX_TRACK_DURATION_SEC) continue;
        const channelName = decodeHtmlEntities(
          vr.ownerText?.runs?.map((r) => r.text || '').join('') || 'YouTube'
        )
          .replace(/\s*-\s*Topic$/i, '')
          .trim();
        if (isAiOrSpamTrack(cleanTitle, channelName, false)) continue;

        out.push({
          id: `yt_${vr.videoId}`,
          title: cleanTitle.slice(0, 140),
          artist: (channelName || 'YouTube').slice(0, 140),
          durationSec,
          coverUrl: `https://i.ytimg.com/vi/${vr.videoId}/hqdefault.jpg`,
          audioUrl: `/api/stream-youtube/${vr.videoId}`,
          sourceType: 'youtube',
          youtubeId: vr.videoId,
        });
        if (out.length >= limitCount) return out;
      }
    }
    return out;
  } catch {
    return [];
  }
}

async function searchAudiusTracks(
  searchQuery: string,
  limitCount = 20
): Promise<ResolvedTrackCandidate[]> {
  const cleanQuery = searchQuery.trim().slice(0, 120);
  if (!cleanQuery) return [];
  try {
    const resp = await fetch(
      `https://discoveryprovider.audius.co/v1/tracks/search?query=${encodeURIComponent(cleanQuery)}&app_name=monq`,
      { signal: AbortSignal.timeout(3000) }
    );
    if (!resp.ok) return [];
    const json = (await resp.json()) as {
      data?: Array<{
        id?: string;
        title?: string;
        duration?: number;
        user?: { name?: string };
        artwork?: { '480x480'?: string; '150x150'?: string };
      }>;
    };
    const out: ResolvedTrackCandidate[] = [];
    for (const item of json.data || []) {
      const dur = Math.round(Number(item.duration) || 0);
      if (!item.id || !item.title || dur < MIN_TRACK_DURATION_SEC || dur > MAX_TRACK_DURATION_SEC) {
        continue;
      }
      const title = String(item.title).slice(0, 140);
      const artist = String(item.user?.name || 'Artist').slice(0, 140);
      if (isAiOrSpamTrack(title, artist, false)) continue;
      out.push({
        id: `audius_${item.id}`,
        title,
        artist,
        durationSec: dur,
        coverUrl: item.artwork?.['480x480'] || item.artwork?.['150x150'] || '',
        audioUrl: `/api/stream-audius/${encodeURIComponent(item.id)}`,
        sourceType: 'catalog',
      });
      if (out.length >= limitCount) break;
    }
    return out;
  } catch {
    return [];
  }
}

async function fetchDeezerMetaMatches(searchQuery: string, limitCount = 4): Promise<Array<{
  title: string;
  artist: string;
  durationSec: number;
  coverUrl: string;
  previewUrl: string;
}>> {
  const cleanQuery = searchQuery.trim().slice(0, 120);
  if (!cleanQuery) return [];
  try {
    const resp = await fetch(
      `https://api.deezer.com/search?q=${encodeURIComponent(cleanQuery)}&limit=${limitCount}`,
      { signal: AbortSignal.timeout(4500) }
    );
    if (!resp.ok) return [];
    const json = (await resp.json()) as {
      data?: Array<{
        title?: string;
        duration?: number;
        preview?: string;
        artist?: { name?: string };
        album?: { cover_big?: string; cover_xl?: string; cover_medium?: string };
      }>;
    };
    return (json.data || [])
      .filter((d) => d.title)
      .map((d) => ({
        title: String(d.title || '').slice(0, 140),
        artist: String(d.artist?.name || 'Artist').slice(0, 140),
        durationSec: d.duration && d.duration > 30 ? Math.round(d.duration) : 180,
        coverUrl: d.album?.cover_big || d.album?.cover_xl || d.album?.cover_medium || '',
        previewUrl:
          d.preview && isAllowedExternalAudioUrl(d.preview)
            ? `/api/stream-external?url=${encodeURIComponent(d.preview)}`
            : '',
      }));
  } catch {
    return [];
  }
}

async function resolveFullLengthTrack(
  title: string,
  artist: string
): Promise<{
  audioUrl: string;
  durationSec: number;
  coverUrl: string;
  matchedSource: string;
} | null> {
  const queryText = `${artist} ${title}`.trim();
  if (!queryText) return null;

  // Run SoundCloud full-track search & Deezer cover lookup in parallel
  const [scMatches, dzMatches] = await Promise.all([
    searchSoundCloudTracks(queryText, 4),
    fetchDeezerMetaMatches(queryText, 2),
  ]);

  const cleanCoverFromDz = dzMatches.find((d) => d.coverUrl)?.coverUrl || '';

  if (scMatches.length > 0) {
    const best = scMatches[0];
    return {
      audioUrl: best.audioUrl,
      durationSec: best.durationSec,
      coverUrl: best.coverUrl || cleanCoverFromDz,
      matchedSource: 'soundcloud',
    };
  }

  // Fallback 2: YouTube full audio
  const ytMatch = await searchYouTubeTrackAudio(`${queryText} official audio`);
  if (ytMatch) {
    return {
      audioUrl: ytMatch.audioUrl,
      durationSec: ytMatch.durationSec,
      coverUrl: cleanCoverFromDz || `https://i.ytimg.com/vi/${ytMatch.videoId}/hqdefault.jpg`,
      matchedSource: 'youtube',
    };
  }

  // Fallback 3: Audius full MP3
  const audiusMatches = await searchAudiusTracks(queryText, 2);
  if (audiusMatches.length > 0) {
    const best = audiusMatches[0];
    return {
      audioUrl: best.audioUrl,
      durationSec: best.durationSec,
      coverUrl: best.coverUrl || cleanCoverFromDz,
      matchedSource: 'audius',
    };
  }

  // Fallback 4: Last resort 30s preview ONLY if no full stream exists
  const dzWithPreview = dzMatches.find((d) => d.previewUrl);
  if (dzWithPreview) {
    return {
      audioUrl: dzWithPreview.previewUrl,
      durationSec: 30,
      coverUrl: dzWithPreview.coverUrl || cleanCoverFromDz,
      matchedSource: 'deezer',
    };
  }

  return null;
}

async function fetchYandexTrackMeta(
  trackId: string,
  albumId?: string
): Promise<{ title: string; artist: string; durationSec: number; coverUrl?: string } | null> {
  const trackKey = albumId ? `${trackId}:${albumId}` : trackId;
  // 1) Try legacy JSON handler if reachable
  try {
    const ymResp = await fetch(
      `https://music.yandex.ru/handlers/track.jsx?track=${encodeURIComponent(trackKey)}`,
      {
        headers: {
          'User-Agent': 'Mozilla/5.0',
          Accept: 'application/json, text/plain, */*',
          'X-Retpath-Y': encodeURIComponent(`https://music.yandex.ru/track/${trackId}`),
        },
        signal: AbortSignal.timeout(4000),
      }
    ).catch(() => null);

    if (ymResp?.ok) {
      const txt = await ymResp.text();
      if (txt.trim().startsWith('{')) {
        const ymData = JSON.parse(txt) as {
          track?: {
            title?: string;
            durationMs?: number;
            coverUri?: string;
            artists?: Array<{ name?: string }>;
          };
        };
        if (ymData.track?.title) {
          const title = ymData.track.title.slice(0, 140);
          const artist =
            ymData.track.artists
              ?.map((a) => a.name)
              .filter(Boolean)
              .join(', ')
              .slice(0, 140) || 'Исполнитель';
          const durationSec = ymData.track.durationMs
            ? Math.min(7200, Math.max(5, Math.round(ymData.track.durationMs / 1000)))
            : 180;
          const coverUrl = ymData.track.coverUri
            ? `https://${ymData.track.coverUri.replace(/%%/g, '400x400')}`
            : undefined;
          return { title, artist, durationSec, coverUrl };
        }
      }
    }
  } catch {
    // Fall back to TelegramBot SSR metadata extraction
  }

  // 2) Reliable TelegramBot SSR HTML extraction (works even where API returns 451 or Next.js HTML)
  try {
    const pageUrl = albumId
      ? `https://music.yandex.ru/album/${encodeURIComponent(albumId)}/track/${encodeURIComponent(trackId)}`
      : `https://music.yandex.ru/track/${encodeURIComponent(trackId)}`;
    const htmlResp = await fetch(pageUrl, {
      headers: {
        'User-Agent': 'TelegramBot (like TwitterBot)',
        'Accept-Language': 'ru-RU,ru;q=0.9',
      },
      signal: AbortSignal.timeout(4500),
    }).catch(() => null);
    if (!htmlResp?.ok) return null;
    const html = await htmlResp.text();

    let title = '';
    let artist = '';
    let durationSec = 180;
    let coverUrl = '';

    // Extract title from og:title or PageHeaderTitle
    const ogTitleMatch =
      html.match(/property="og:title"\s+content="([^"]+)"/i) ||
      html.match(/content="([^"]+)"\s+property="og:title"/i);
    if (ogTitleMatch?.[1]) {
      title = decodeHtmlEntities(ogTitleMatch[1]).trim().slice(0, 140);
    }
    if (!title) {
      const headerTitle = html.match(/PageHeaderTitle_title__[^"]*">([^<]+)</);
      if (headerTitle?.[1]) {
        title = decodeHtmlEntities(headerTitle[1]).trim().slice(0, 140);
      }
    }

    // Extract artist strictly from the top header block (before related tracks lower down)
    const headerIdx = html.indexOf('PageHeaderTitle_');
    if (headerIdx >= 0) {
      const headerSlice = html.slice(headerIdx, headerIdx + 2800);
      const artistLinks = Array.from(
        headerSlice.matchAll(/aria-label="Артист\s+([^"]+)"/g)
      ).map((m) => decodeHtmlEntities(m[1]).trim());
      if (artistLinks.length > 0) {
        artist = Array.from(new Set(artistLinks)).join(', ').slice(0, 140);
      }
    }

    // Fallback artist from <title> ("TrackName ArtistName слушать онлайн на Яндекс Музыке")
    if (!artist && title) {
      const docTitleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
      const docTitle = decodeHtmlEntities(docTitleMatch?.[1] || '')
        .replace(/\s+слушать онлайн на Яндекс Музыке\s*$/i, '')
        .trim();
      if (docTitle.toLowerCase().startsWith(title.toLowerCase()) && docTitle.length > title.length) {
        artist = docTitle.slice(title.length).trim().slice(0, 140);
      }
    }

    // Extract coverUri & durationMs from Next.js flight payload for this track id
    const normalizedHtml = html.replace(/\\"/g, '"').replace(/\\u002F/g, '/');
    const escapedId = trackId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const jsonTrackMatch = normalizedHtml.match(
      new RegExp(`"id":"?${escapedId}"?[^\\}]{0,450}"durationMs":(\\d+)`)
    );
    if (jsonTrackMatch?.[1]) {
      const ms = Number(jsonTrackMatch[1]);
      if (Number.isFinite(ms) && ms > 1000) {
        durationSec = Math.min(7200, Math.max(5, Math.round(ms / 1000)));
      }
    }

    const coverMatch = normalizedHtml.match(
      new RegExp(`"id":"?${escapedId}"?[\\s\\S]{0,600}"coverUri":"([^"]+)"`)
    ) || normalizedHtml.match(/"coverUri":"(music-avatars\.music\.yandex\.net\/get-music-content\/[^"]+)"/);
    if (coverMatch?.[1]) {
      const cleanUri = coverMatch[1].replace(/%%/g, '400x400');
      coverUrl = cleanUri.startsWith('http') ? cleanUri : `https://${cleanUri}`;
    } else {
      const imgCover = html.match(/src="(https:\/\/music-avatars\.music\.yandex\.net\/get-music-content\/[^"]+)"/);
      if (imgCover?.[1]) {
        coverUrl = imgCover[1].replace(/\/\d+x\d+$/, '/400x400');
      }
    }

    if (!title) return null;
    return {
      title,
      artist: artist || 'Исполнитель',
      durationSec,
      ...(coverUrl ? { coverUrl } : {}),
    };
  } catch {
    return null;
  }
}

async function handleTrackImportRequest(req: express.Request, res: express.Response) {
  const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
  const source = detectImportSource(rawUrl);
  if (!source) {
    let customErr =
      'Поддерживаются ссылки с YouTube, Яндекс Музыки, Spotify или SoundCloud. Проверьте формат ссылки.';
    try {
      const parsed = new URL(rawUrl);
      const h = parsed.hostname.toLowerCase();
      if (h.includes('youtube.com') || h === 'youtu.be') {
        const v = parsed.searchParams.get('v') || '';
        if (v && !/^[a-zA-Z0-9_-]{11}$/.test(v)) {
          customErr =
            'Проверьте ссылку YouTube — ID видео должен содержать 11 символов (возможно, ссылка скопирована не полностью).';
        }
      }
    } catch {
      // invalid URL syntax
    }
    res.status(400).json({ error: customErr });
    return;
  }

  // 1) YOUTUBE IMPORT
  if (source.platform === 'youtube' && source.youtubeId) {
    const videoId = source.youtubeId;
    const canonicalUrl = source.normalizedUrl;
    let title = `YouTube Track (${videoId})`;
    let artist = 'YouTube Creator';
    let durationSec = 195;
    let streamMode: 'cached' | 'youtube-live' | 'unavailable' = 'unavailable';

    try {
      const oembedResp = await fetch(
        `https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalUrl)}&format=json`,
        { signal: AbortSignal.timeout(5000) }
      );
      if (oembedResp.ok) {
        const oembed = (await oembedResp.json()) as { title?: string; author_name?: string };
        if (oembed.title) title = oembed.title.slice(0, 140);
        if (oembed.author_name) artist = oembed.author_name.slice(0, 140);
      }
    } catch {
      // oEmbed optional
    }

    if (title.includes(' - ')) {
      const parts = title.split(' - ');
      if (parts[0] && parts[1] && parts[0].length < 50) {
        artist = parts[0].trim().slice(0, 140);
        title = parts.slice(1).join(' - ').trim().slice(0, 140);
      }
    }

    const cached = findCachedYouTubeFile(videoId);
    if (cached) {
      streamMode = 'cached';
    } else {
      try {
        const { ytdl } = await getYtdlClient();
        const info = await Promise.race([
          ytdl.getInfo(canonicalUrl),
          new Promise<never>((_, reject) => setTimeout(() => reject(new Error('ytdl timeout')), 6500)),
        ]);
        const lengthSec = Number(info.videoDetails?.lengthSeconds || 0);
        if (lengthSec > 0 && lengthSec < 7200) {
          durationSec = lengthSec;
        }
        if (info.videoDetails?.title && !info.videoDetails.title.includes(' - ')) {
          title = info.videoDetails.title.slice(0, 140);
        }
        const audioFormats = info.formats.filter((f) => f.hasAudio && !f.hasVideo);
        if (audioFormats.length > 0) {
          streamMode = 'youtube-live';
        }
      } catch {
        streamMode = 'unavailable';
      }
    }

    let audioUrl = `/api/stream-youtube/${videoId}`;
    const coverUrl = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

    if (streamMode === 'unavailable') {
      // Cloud servers often trigger YouTube bot-check; resolve full-length track from SoundCloud using YT oEmbed title
      const resolvedFallback = await resolveFullLengthTrack(title, artist === 'YouTube Creator' ? '' : artist);
      if (resolvedFallback) {
        audioUrl = resolvedFallback.audioUrl;
        durationSec = resolvedFallback.durationSec || durationSec;
      } else {
        res.status(422).json({
          error:
            'Не удалось получить живой аудиопоток с этого ролика YouTube. Попробуйте поиск по названию трека или загрузите MP3/WAV.',
        });
        return;
      }
    }

    const inferred = inferGenreFromTitle(`${title} ${artist}`);
    res.json({
      platform: 'youtube',
      sourceType: 'youtube',
      videoId,
      title,
      artist,
      durationSec,
      coverUrl,
      genre: inferred.genre,
      mood: inferred.mood,
      bpm: inferred.bpm,
      audioUrl,
      streamMode,
    });
    return;
  }

  // 2) SPOTIFY IMPORT
  if (source.platform === 'spotify' && source.spotifyTrackId) {
    const trackId = source.spotifyTrackId;
    let title = '';
    let artist = '';
    let previewUrl = '';
    let durationSec = 180;

    try {
      const [oembedResp, embedResp] = await Promise.all([
        fetch(
          `https://open.spotify.com/oembed?url=${encodeURIComponent(source.normalizedUrl)}`,
          { signal: AbortSignal.timeout(5000) }
        ).catch(() => null),
        fetch(`https://open.spotify.com/embed/track/${trackId}`, {
          headers: { 'User-Agent': 'Mozilla/5.0' },
          signal: AbortSignal.timeout(5500),
        }).catch(() => null),
      ]);

      if (oembedResp?.ok) {
        const oe = (await oembedResp.json()) as { title?: string };
        if (oe.title) title = decodeHtmlEntities(oe.title).slice(0, 140);
      }

      if (embedResp?.ok) {
        const html = await embedResp.text();
        const nextDataMatch = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
        if (nextDataMatch?.[1]) {
          try {
            const nextJson = JSON.parse(nextDataMatch[1]) as {
              props?: {
                pageProps?: {
                  state?: {
                    data?: {
                      entity?: {
                        name?: string;
                        duration?: number;
                        artists?: Array<{ name?: string }>;
                        audioPreview?: { url?: string };
                      };
                    };
                  };
                };
              };
            };
            const entity = nextJson.props?.pageProps?.state?.data?.entity as
              | {
                  name?: string;
                  duration?: number;
                  artists?: Array<{ name?: string }>;
                  audioPreview?: { url?: string };
                  visualIdentity?: { image?: Array<{ url?: string }> };
                }
              | undefined;
            if (entity?.name) title = entity.name.slice(0, 140);
            if (entity?.artists?.length) {
              artist = entity.artists
                .map((a) => a.name)
                .filter(Boolean)
                .join(', ')
                .slice(0, 140);
            }
            if (entity?.duration && entity.duration > 1000) {
              durationSec = Math.round(entity.duration / 1000);
            }
            if (entity?.audioPreview?.url && isAllowedExternalAudioUrl(entity.audioPreview.url)) {
              previewUrl = entity.audioPreview.url;
            }
            const imgFromSpotify = entity?.visualIdentity?.image?.[0]?.url;
            if (imgFromSpotify && /^https:\/\//i.test(imgFromSpotify)) {
              (req as express.Request & { _spCover?: string })._spCover = imgFromSpotify;
            }
          } catch {
            // Fall back to regex below
          }
        }
        if (!previewUrl) {
          const previewMatch = html.match(/https:\/\/p\.scdn\.co\/mp3-preview\/[a-zA-Z0-9?=&_-]+/);
          if (previewMatch?.[0] && isAllowedExternalAudioUrl(previewMatch[0])) {
            previewUrl = previewMatch[0];
          }
        }
      }
    } catch {
      // Handled below
    }

    const spotifyCover = (req as express.Request & { _spCover?: string })._spCover || '';
    const resolvedFull = title ? await resolveFullLengthTrack(title, artist) : null;
    let audioUrl = resolvedFull?.audioUrl || '';
    if (resolvedFull?.durationSec) durationSec = resolvedFull.durationSec;
    const coverUrl = spotifyCover || resolvedFull?.coverUrl || '';

    if (!audioUrl && previewUrl) {
      audioUrl = `/api/stream-external?url=${encodeURIComponent(previewUrl)}`;
      durationSec = 30;
    }

    if (!title && !audioUrl) {
      res.status(422).json({
        error: 'Не удалось прочитать трек из Spotify. Попробуйте поиск по названию трека.',
      });
      return;
    }

    const inferred = inferGenreFromTitle(`${title} ${artist}`);
    res.json({
      platform: 'spotify',
      sourceType: 'spotify',
      title: title || 'Spotify Track',
      artist: artist || 'Spotify Artist',
      durationSec,
      ...(coverUrl ? { coverUrl } : {}),
      genre: inferred.genre,
      mood: inferred.mood,
      bpm: inferred.bpm,
      audioUrl,
      needsAudioResolve: !audioUrl,
    });
    return;
  }

  // 3) SOUNDCLOUD IMPORT
  if (source.platform === 'soundcloud') {
    let resolvedUrl = source.normalizedUrl;
    const parsedHost = new URL(resolvedUrl).hostname.toLowerCase();
    if (parsedHost === 'on.soundcloud.com') {
      try {
        const redir = await fetch(resolvedUrl, {
          method: 'GET',
          redirect: 'manual',
          signal: AbortSignal.timeout(4500),
        });
        const loc = redir.headers.get('location') || '';
        if (loc) {
          const dest = new URL(loc, resolvedUrl);
          const destHost = dest.hostname.toLowerCase();
          if (destHost === 'soundcloud.com' || destHost.endsWith('.soundcloud.com')) {
            resolvedUrl = `https://${destHost}${dest.pathname}`;
          }
        }
      } catch {
        // Keep original
      }
    }

    let title = '';
    let artist = '';
    let durationSec = 180;
    let directAudioUrl = '';
    let coverUrl = '';

    try {
      const [oembedResp, pageResp] = await Promise.all([
        fetch(
          `https://soundcloud.com/oembed?url=${encodeURIComponent(resolvedUrl)}&format=json`,
          { signal: AbortSignal.timeout(5000) }
        ).catch(() => null),
        fetch(resolvedUrl, {
          headers: { 'User-Agent': 'Mozilla/5.0' },
          signal: AbortSignal.timeout(5500),
        }).catch(() => null),
      ]);

      if (oembedResp?.ok) {
        const oe = (await oembedResp.json()) as { title?: string; author_name?: string; thumbnail_url?: string };
        if (oe.title) title = decodeHtmlEntities(oe.title).slice(0, 140);
        if (oe.author_name) artist = decodeHtmlEntities(oe.author_name).slice(0, 140);
        if (oe.thumbnail_url) coverUrl = upgradeScArtworkUrl(oe.thumbnail_url);
        if (title && artist && title.endsWith(` by ${artist}`)) {
          title = title.slice(0, title.length - ` by ${artist}`.length).trim();
        }
      }

      if (pageResp?.ok) {
        const html = await pageResp.text();
        const hydrationMatch = html.match(/window\.__sc_hydration\s*=\s*(\[[\s\S]*?\]);<\/script>/);
        if (hydrationMatch?.[1]) {
          try {
            const hydration = JSON.parse(hydrationMatch[1]) as Array<{
              hydratable?: string;
              data?: ScApiTrackItem;
            }>;
            const soundEntry = hydration.find((h) => h.hydratable === 'sound')?.data;
            if (soundEntry) {
              if (soundEntry.title) title = soundEntry.title.slice(0, 140);
              if (soundEntry.user?.username) artist = soundEntry.user.username.slice(0, 140);
              const ms = soundEntry.full_duration || soundEntry.duration || 0;
              if (ms > 1000) {
                durationSec = Math.round(ms / 1000);
              }
              const scCover =
                upgradeScArtworkUrl(soundEntry.artwork_url) ||
                upgradeScArtworkUrl(soundEntry.user?.avatar_url);
              if (scCover) coverUrl = scCover;
              if (soundEntry.id && (soundEntry.media?.transcodings || []).some(isPlainScTranscoding)) {
                const scIdStr = String(soundEntry.id);
                scTrackMetaCache.set(scIdStr, { item: soundEntry, cachedAt: Date.now() });
                directAudioUrl = `/api/stream-sc/${scIdStr}`;
              }
            }
          } catch {
            // Fall back to search resolution
          }
        }
      }
    } catch {
      // Handled below
    }

    if (!directAudioUrl && (title || artist)) {
      const resolvedFull = await resolveFullLengthTrack(title || artist, title ? artist : '');
      if (resolvedFull) {
        directAudioUrl = resolvedFull.audioUrl;
        durationSec = resolvedFull.durationSec;
        if (!coverUrl && resolvedFull.coverUrl) coverUrl = resolvedFull.coverUrl;
      }
    } else if (!coverUrl && title) {
      const dz = await fetchDeezerMetaMatches(`${artist} ${title}`, 1);
      if (dz[0]?.coverUrl) coverUrl = dz[0].coverUrl;
    }

    if (!title && !directAudioUrl) {
      res.status(422).json({
        error: 'Не удалось получить данные трека SoundCloud. Попробуйте другую ссылку.',
      });
      return;
    }

    const inferred = inferGenreFromTitle(`${title} ${artist}`);
    res.json({
      platform: 'soundcloud',
      sourceType: 'soundcloud',
      title: title || 'SoundCloud Track',
      artist: artist || 'SoundCloud Artist',
      durationSec,
      ...(coverUrl ? { coverUrl } : {}),
      genre: inferred.genre,
      mood: inferred.mood,
      bpm: inferred.bpm,
      audioUrl: directAudioUrl,
      needsAudioResolve: !directAudioUrl,
    });
    return;
  }

  // 4) YANDEX MUSIC IMPORT
  if (source.platform === 'yandex' && source.yandexTrackId) {
    const meta = await fetchYandexTrackMeta(source.yandexTrackId, source.yandexAlbumId);
    const title = meta?.title || '';
    const artist = meta?.artist || '';
    let durationSec = meta?.durationSec || 180;
    let coverUrl = meta?.coverUrl || '';

    let audioUrl = '';
    if (title) {
      const resolvedFull = await resolveFullLengthTrack(title, artist === 'Исполнитель' ? '' : artist);
      if (resolvedFull) {
        audioUrl = resolvedFull.audioUrl;
        durationSec = resolvedFull.durationSec;
        if (!coverUrl && resolvedFull.coverUrl) coverUrl = resolvedFull.coverUrl;
      }
    }

    const inferred = inferGenreFromTitle(`${title} ${artist}`);
    res.json({
      platform: 'yandex',
      sourceType: 'yandex',
      yandexTrackId: source.yandexTrackId,
      title,
      artist,
      durationSec,
      ...(coverUrl ? { coverUrl } : {}),
      genre: inferred.genre,
      mood: inferred.mood,
      bpm: inferred.bpm,
      audioUrl,
      needsManualMeta: !title,
      needsAudioResolve: Boolean(title && !audioUrl),
    });
  }
}

app.post('/api/import-track', handleTrackImportRequest);
app.post('/api/import-youtube', handleTrackImportRequest);

type SearchTrackResponseItem = ResolvedTrackCandidate & {
  genre: string;
  mood: string;
  bpm: number;
};

const searchResultsCache = new Map<string, { items: SearchTrackResponseItem[]; cachedAt: number }>();

app.post('/api/search-tracks', async (req, res) => {
  const rawQuery = typeof req.body?.query === 'string' ? req.body.query.trim().slice(0, 120) : '';
  if (rawQuery.length < 2) {
    res.status(400).json({ error: 'Введите название трека или исполнителя' });
    return;
  }

  const cacheKey = rawQuery.toLowerCase();
  const cached = searchResultsCache.get(cacheKey);
  if (cached && Date.now() - cached.cachedAt < 5 * 60 * 1000) {
    res.json({ items: cached.items });
    return;
  }

  try {
    let scResults: ResolvedTrackCandidate[] = [];
    let ytResults: ResolvedTrackCandidate[] = [];
    let audiusResults: ResolvedTrackCandidate[] = [];
    let dzResults: Awaited<ReturnType<typeof fetchDeezerMetaMatches>> = [];

    const gatherPromise = Promise.allSettled([
      searchSoundCloudCatalogWide(rawQuery).then((r) => {
        scResults = r;
      }),
      searchYouTubeTrackList(rawQuery, 24).then((r) => {
        ytResults = r;
      }),
      searchAudiusTracks(rawQuery, 20).then((r) => {
        audiusResults = r;
      }),
      fetchDeezerMetaMatches(rawQuery, 25).then((r) => {
        dzResults = r;
      }),
    ]);

    // Cap search latency at ~2.7s so results + audio start immediately
    await Promise.race([
      gatherPromise,
      new Promise<void>((resolve) => setTimeout(resolve, 2700)),
    ]);

    const dzByTitle = new Map<string, string>();
    for (const d of dzResults) {
      if (d.coverUrl) {
        dzByTitle.set(d.title.toLowerCase().trim(), d.coverUrl);
      }
    }

    const qLower = cacheKey;
    const qTokens = qLower.split(/\s+/).filter((t: string) => t.length >= 2);
    const seenIds = new Set<string>();
    const seenArtistTitle = new Set<string>();

    const mergedPool: Array<{ item: SearchTrackResponseItem; score: number }> = [];

    const pushCandidate = (cand: ResolvedTrackCandidate, baseScore: number) => {
      if (!cand.id || !cand.title || seenIds.has(cand.id)) return;
      if (!isCleanTrackRecord(cand, false)) return;
      seenIds.add(cand.id);

      const normTitle = cand.title.toLowerCase().replace(/\s+/g, ' ').trim();
      const normArtist = cand.artist.toLowerCase().replace(/\s+/g, ' ').trim();
      const dedupeKey = `${normArtist}::${normTitle}`;
      if (seenArtistTitle.has(dedupeKey)) return;
      seenArtistTitle.add(dedupeKey);

      const coverUrl = cand.coverUrl || dzByTitle.get(normTitle) || '';
      const inferred = inferGenreFromTitle(`${cand.artist} ${cand.title}`);

      let score = baseScore;
      if (normArtist === qLower) score += 120;
      else if (normArtist.includes(qLower)) score += 75;
      if (normTitle === qLower) score += 110;
      else if (normTitle.includes(qLower)) score += 60;
      for (const tok of qTokens) {
        if (normArtist.includes(tok) || normTitle.includes(tok)) score += 18;
      }
      if (cand.durationSec >= 45) score += 45;
      else score -= 30;
      if (coverUrl) score += 12;

      mergedPool.push({
        score,
        item: {
          ...cand,
          coverUrl,
          genre: inferred.genre,
          mood: inferred.mood,
          bpm: inferred.bpm,
        },
      });
    };

    scResults.forEach((sc) => pushCandidate(sc, 90));
    audiusResults.slice(0, 14).forEach((au) => pushCandidate(au, 45));
    if (scResults.length + audiusResults.length < 6) {
      ytResults.forEach((yt) => pushCandidate(yt, 15));
    }

    const items = mergedPool
      .sort((a, b) => b.score - a.score)
      .slice(0, 150)
      .map((entry) => entry.item);

    if (items.length > 0) {
      if (searchResultsCache.size >= 120) {
        const oldest = searchResultsCache.keys().next().value;
        if (oldest) searchResultsCache.delete(oldest);
      }
      searchResultsCache.set(cacheKey, { items, cachedAt: Date.now() });
      for (const top of items.slice(0, 4)) {
        if (top.id.startsWith('sc_')) {
          void warmScTrackId(top.id.slice(3), true);
        }
      }
    }

    res.json({ items });
  } catch {
    res.status(502).json({ error: 'Не удалось выполнить поиск треков. Попробуйте ещё раз.' });
  }
});

const WAVE_MOOD_QUERIES: Record<string, string[]> = {
  'Ночной драйв': ['night drive synthwave', 'dark phonk', 'midnight trap', 'witch house', 'darkwave electronic'],
  Фокус: ['lofi chill beats', 'ambient electronic', 'instrumental study', 'chillstep', 'minimal ambient'],
  Энергия: ['phonk drift', 'hyperpop rage', 'electronic bass', 'brazilian phonk', 'bass house'],
  Меланхолия: ['sad indie', 'cloud rap melancholy', 'post punk', 'russian post punk', 'emotional rap'],
  Все: ['russian rap', 'electronic chill', 'phonk', 'indie', 'synthwave', 'cloud rap', 'deep house'],
};

const WAVE_GENRE_QUERIES: Record<string, string[]> = {
  Phonk: ['phonk', 'memphis phonk', 'drift phonk', 'russian phonk', 'dark phonk'],
  'Hip-Hop': ['russian rap', 'underground hip hop', 'cloud rap', 'new wave rap', 'melodic trap'],
  Electronic: ['electronic', 'wave electronic', 'idm', 'witch house', 'melodic techno'],
  Synthwave: ['synthwave', 'retrowave', 'outrun', 'darksynth', 'nightcall synth'],
  'Deep House': ['deep house', 'melodic house', 'vocal deep house', 'organic house'],
  'Lo-Fi': ['lofi hip hop', 'chillhop', 'lofi beats', 'jazzy lofi'],
  Ambient: ['ambient', 'chillwave', 'dark ambient', 'downtempo'],
  Indie: ['indie', 'post punk', 'alt rock', 'russian indie', 'dream pop'],
};

function normalizeArtistBase(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/\b(feat\.?|ft\.?|featuring|with|prod\.?)\b.*$/i, '')
    .split(/\s*(?:,|&|\/|\bx\b|\+)\s*/i)[0]
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeTitleBase(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/\([^)]*(slowed|sped\s*up|reverb|remix|edit|vip|live|acoustic|instrumental|clean|explicit|official|audio|prod\.?)[^)]*\)/gi, '')
    .replace(/\[[^\]]*\]/g, '')
    .replace(/\b(feat\.?|ft\.?|prod\.?)\b.*$/i, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function pickRandomSubset<T>(arr: T[], count: number): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, count);
}

async function fetchSoundCloudRelatedTracks(
  scTrackId: string,
  limitCount = 30
): Promise<ResolvedTrackCandidate[]> {
  if (!/^\d{3,20}$/.test(scTrackId)) return [];
  const cid = await ensureSoundCloudClientId();
  if (!cid) return [];
  try {
    const resp = await fetch(
      `https://api-v2.soundcloud.com/tracks/${encodeURIComponent(scTrackId)}/related?client_id=${encodeURIComponent(cid)}&limit=${Math.min(50, limitCount)}`,
      { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(3400) }
    );
    if (!resp.ok) return [];
    const data = (await resp.json()) as { collection?: ScApiTrackItem[] };
    const list = Array.isArray(data.collection) ? data.collection : [];
    return mapScItemsToCandidates(list, limitCount);
  } catch {
    return [];
  }
}

app.post('/api/wave', async (req, res) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const seedArtists: string[] = Array.isArray(body.seedArtists)
      ? body.seedArtists
          .filter((s: unknown): s is string => typeof s === 'string' && s.trim().length >= 2)
          .map((s: string) => s.trim().slice(0, 80))
          .slice(0, 8)
      : [];
    const seedGenres: string[] = Array.isArray(body.seedGenres)
      ? body.seedGenres
          .filter((s: unknown): s is string => typeof s === 'string' && s.trim().length >= 2)
          .map((s: string) => s.trim().slice(0, 40))
          .slice(0, 4)
      : [];
    const seedScIds: string[] = Array.isArray(body.seedScIds)
      ? body.seedScIds
          .filter((s: unknown): s is string => typeof s === 'string' && /^\d{3,20}$/.test(s.trim()))
          .map((s: string) => s.trim())
          .slice(0, 5)
      : [];
    const excludeArtistsInput: string[] = Array.isArray(body.excludeArtists)
      ? body.excludeArtists
          .filter((s: unknown): s is string => typeof s === 'string' && s.trim().length >= 2)
          .map((s: string) => s.trim().slice(0, 80))
          .slice(0, 40)
      : [];
    const genreFocus = typeof body.genreFocus === 'string' ? body.genreFocus.trim() : 'Все';
    const mood = typeof body.mood === 'string' ? body.mood.trim() : 'Все';
    const discovery =
      body.discovery === 'familiar' || body.discovery === 'discovery' ? body.discovery : 'balanced';

    const excludeIdSet = new Set<string>(
      Array.isArray(body.excludeIds)
        ? body.excludeIds
            .filter((s: unknown): s is string => typeof s === 'string')
            .slice(0, 250)
        : []
    );
    const excludeKeySet = new Set<string>(
      Array.isArray(body.excludeKeys)
        ? body.excludeKeys
            .filter((s: unknown): s is string => typeof s === 'string')
            .slice(0, 250)
        : []
    );

    const searchQueries: string[] = [];

    // 1. Familiar mode explicitly blends liked artists; discovery NEVER searches raw seed artists
    if (discovery === 'familiar') {
      for (const artist of pickRandomSubset(seedArtists, 2)) {
        searchQueries.push(genreFocus !== 'Все' ? `${artist} ${genreFocus}` : artist);
      }
    }

    // 2. Genre & Mood queries (rotated randomly so every mix refresh uncovers fresh scenes & authors)
    if (genreFocus !== 'Все') {
      const gq = WAVE_GENRE_QUERIES[genreFocus] || [genreFocus];
      searchQueries.push(...pickRandomSubset(gq, 2));
      if (mood !== 'Все') {
        const mq = WAVE_MOOD_QUERIES[mood] || [mood];
        searchQueries.push(`${genreFocus} ${mq[0].split(' ')[0]}`);
      }
    } else if (seedGenres.length > 0) {
      for (const g of pickRandomSubset(seedGenres, 2)) {
        const gq = WAVE_GENRE_QUERIES[g];
        if (gq && gq.length > 0) {
          searchQueries.push(...pickRandomSubset(gq, 1));
        }
      }
    }

    if (mood !== 'Все') {
      const mq = WAVE_MOOD_QUERIES[mood] || [mood];
      searchQueries.push(...pickRandomSubset(mq, 2));
    }

    if (searchQueries.length < 3) {
      const topGenre = seedGenres[0];
      const fallbackPool =
        topGenre && WAVE_GENRE_QUERIES[topGenre]
          ? WAVE_GENRE_QUERIES[topGenre]
          : WAVE_MOOD_QUERIES.Все;
      searchQueries.push(...pickRandomSubset(fallbackPool, 3));
    }

    const uniqueQueries = Array.from(new Set(searchQueries)).slice(0, discovery === 'discovery' ? 4 : 4);
    const tasks: Array<Promise<{ source: 'related' | 'search'; items: ResolvedTrackCandidate[] }>> = [];

    // Related tracks from SoundCloud collaborative graph give similar vibe with OTHER artists
    const relatedLimit = discovery === 'discovery' ? 5 : 4;
    for (const scId of pickRandomSubset(seedScIds, relatedLimit)) {
      tasks.push(
        fetchSoundCloudRelatedTracks(scId, 35).then((items) => ({ source: 'related', items }))
      );
    }
    for (const q of uniqueQueries) {
      tasks.push(
        searchSoundCloudTracks(q, 28).then((items) => ({ source: 'search', items }))
      );
    }

    const completedResults: Array<{ source: 'related' | 'search'; items: ResolvedTrackCandidate[] }> = [];
    let resolvedCount = 0;
    let gatheredItemsCount = 0;

    await new Promise<void>((resolve) => {
      let done = false;
      const startedAt = Date.now();
      let settleGraceTimer: ReturnType<typeof setTimeout> | null = null;
      const finish = () => {
        if (done) return;
        done = true;
        if (settleGraceTimer) clearTimeout(settleGraceTimer);
        clearTimeout(hardTimer);
        resolve();
      };
      const hardTimer = setTimeout(finish, 1800);

      if (tasks.length === 0) {
        finish();
        return;
      }

      for (const p of tasks) {
        p.then((val) => {
          completedResults.push(val);
          gatheredItemsCount += val.items.length;
        })
          .catch(() => {})
          .finally(() => {
            resolvedCount++;
            if (resolvedCount >= tasks.length) {
              finish();
            } else if (!settleGraceTimer && gatheredItemsCount >= 20 && resolvedCount >= Math.min(3, tasks.length)) {
              const elapsed = Date.now() - startedAt;
              settleGraceTimer = setTimeout(finish, elapsed >= 380 ? 100 : 380 - elapsed);
            }
          });
      }
    });

    const seedArtistBases = new Set(
      seedArtists.map((a) => normalizeArtistBase(a)).filter((a) => a.length >= 2)
    );
    const excludeArtistBases = new Set(
      excludeArtistsInput.map((a) => normalizeArtistBase(a)).filter((a) => a.length >= 2)
    );
    if (discovery === 'discovery') {
      seedArtistBases.forEach((a) => excludeArtistBases.add(a));
    }

    const lowerSeedGenres = new Set(seedGenres.map((g) => g.toLowerCase()));
    const seenIds = new Set<string>();
    const seenKeys = new Set<string>();
    const seenTitleBases = new Set<string>();
    const scoredPrimary: Array<{ score: number; baseArtist: string; item: SearchTrackResponseItem }> = [];
    const scoredFallback: Array<{ score: number; baseArtist: string; item: SearchTrackResponseItem }> = [];

    for (const entryValue of completedResults) {
      const isRelated = entryValue.source === 'related';
      for (const cand of entryValue.items) {
        if (!cand.id || !cand.audioUrl || !cand.title) continue;
        if (!isCleanTrackRecord(cand, true)) continue;
        if (excludeIdSet.has(cand.id) || seenIds.has(cand.id)) continue;

        const normArtist = cand.artist.toLowerCase().replace(/\s+/g, ' ').trim();
        const normTitle = cand.title.toLowerCase().replace(/\s+/g, ' ').trim();
        const dedupeKey = `${normArtist}::${normTitle}`;
        if (excludeKeySet.has(dedupeKey) || seenKeys.has(dedupeKey)) continue;

        const baseArtist = normalizeArtistBase(cand.artist) || normArtist;
        const baseTitle = normalizeTitleBase(cand.title) || normTitle;
        const basePairKey = `${baseArtist}::${baseTitle}`;
        if (seenTitleBases.has(basePairKey)) continue;

        seenIds.add(cand.id);
        seenKeys.add(dedupeKey);
        seenTitleBases.add(basePairKey);

        const inferred = inferGenreFromTitle(`${cand.artist} ${cand.title}`);
        let score = 15;

        const isSeedArtist =
          seedArtistBases.has(baseArtist) ||
          Array.from(seedArtistBases).some(
            (a) => a.length >= 3 && (baseArtist.includes(a) || normTitle.startsWith(`${a} `) || normTitle.includes(` ${a}`))
          );
        const isExcludedArtist =
          excludeArtistBases.has(baseArtist) ||
          Array.from(excludeArtistBases).some(
            (a) => a.length >= 3 && (baseArtist.includes(a) || a.includes(baseArtist))
          );

        if (discovery === 'familiar') {
          score += isSeedArtist ? 65 : isRelated ? 34 : 0;
        } else if (discovery === 'discovery') {
          if (isExcludedArtist || isSeedArtist) {
            score -= 100;
          } else {
            score += isRelated ? 80 : 32;
          }
        } else {
          // Balanced mode: favor related tracks by other artists, don't let known artists hijack queue
          score += isRelated ? 72 : isSeedArtist ? -10 : 20;
          if (isExcludedArtist) score -= 45;
        }

        if (genreFocus !== 'Все' && inferred.genre.toLowerCase() === genreFocus.toLowerCase()) {
          score += 36;
        } else if (lowerSeedGenres.has(inferred.genre.toLowerCase())) {
          score += 24;
        }

        if (mood !== 'Все' && inferred.mood === mood) {
          score += 28;
        }
        if (cand.durationSec >= 65 && cand.durationSec <= 275) {
          score += 18;
        }
        if (cand.coverUrl) {
          score += 8;
        }
        score += Math.random() * 14;

        const mappedItem: SearchTrackResponseItem = {
          ...cand,
          genre: inferred.genre,
          mood: inferred.mood,
          bpm: inferred.bpm,
        };

        if (discovery === 'discovery' && (isExcludedArtist || isSeedArtist)) {
          scoredFallback.push({ score, baseArtist, item: mappedItem });
        } else {
          scoredPrimary.push({ score, baseArtist, item: mappedItem });
        }
      }
    }

    scoredPrimary.sort((a, b) => b.score - a.score);
    scoredFallback.sort((a, b) => b.score - a.score);

    const maxPerArtist = discovery === 'familiar' ? 2 : 1;
    const artistCount = new Map<string, number>();
    const waveItems: SearchTrackResponseItem[] = [];
    const overflow: Array<{ baseArtist: string; item: SearchTrackResponseItem }> = [];

    for (const entry of scoredPrimary) {
      const count = artistCount.get(entry.baseArtist) || 0;
      if (count < maxPerArtist) {
        artistCount.set(entry.baseArtist, count + 1);
        waveItems.push(entry.item);
      } else {
        overflow.push({ baseArtist: entry.baseArtist, item: entry.item });
      }
      if (waveItems.length >= 40) break;
    }

    // In discovery mode only supplement with overflow/fallback if pool is very thin (< 10)
    if (waveItems.length < (discovery === 'discovery' ? 10 : 25)) {
      for (const entry of overflow) {
        if (waveItems.length >= 40) break;
        const count = artistCount.get(entry.baseArtist) || 0;
        if (count < 2) {
          artistCount.set(entry.baseArtist, count + 1);
          waveItems.push(entry.item);
        }
      }
    }
    if (waveItems.length < 6) {
      for (const entry of scoredFallback) {
        if (waveItems.length >= 20) break;
        waveItems.push(entry.item);
      }
    }

    waveItems.slice(0, 5).forEach((top, idx) => {
      if (top.id.startsWith('sc_')) {
        void warmScTrackId(top.id.slice(3), idx > 0);
      }
    });

    res.json({ items: waveItems });
  } catch {
    res.status(502).json({ error: 'Не удалось собрать волну. Попробуйте ещё раз.' });
  }
});

interface ParsedBulkTrackItem {
  title: string;
  artist: string;
  durationSec: number;
  sourceType: 'youtube' | 'spotify' | 'soundcloud' | 'yandex' | 'catalog';
  youtubeId?: string;
  audioUrl?: string;
  fallbackAudioUrl?: string;
  trackUrl?: string;
  coverUrl?: string;
  genre: string;
  mood: string;
  bpm: number;
}

function splitArtistTitleLine(raw: string): { artist: string; title: string } {
  const cleaned = decodeHtmlEntities(raw)
    .replace(/^\s*(?:\d{1,3}[.)]\s+|[-•*]\s+)/, '')
    .trim();
  const separators = [' — ', ' – ', ' - ', ' —', '— ', ' | '];
  for (const sep of separators) {
    const idx = cleaned.indexOf(sep);
    if (idx > 0 && idx < 90) {
      const a = cleaned.slice(0, idx).trim();
      const t = cleaned.slice(idx + sep.length).trim();
      if (a && t) {
        return { artist: a.slice(0, 140), title: t.slice(0, 140) };
      }
    }
  }
  return { artist: 'Monq Import', title: cleaned.slice(0, 140) };
}

type PlaylistSource =
  | { platform: 'youtube'; listId: string; normalizedUrl: string }
  | { platform: 'spotify'; kind: 'playlist' | 'album'; spotifyId: string; normalizedUrl: string }
  | { platform: 'soundcloud'; normalizedUrl: string }
  | { platform: 'yandex'; owner?: string; kinds?: string; playlistUuid?: string; albumId?: string; normalizedUrl: string };

function detectPlaylistSource(rawUrl: string): PlaylistSource | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();

    if (
      host === 'youtube.com' ||
      host === 'www.youtube.com' ||
      host === 'm.youtube.com' ||
      host === 'music.youtube.com'
    ) {
      const listId = parsed.searchParams.get('list') || '';
      if (/^[a-zA-Z0-9_-]{6,80}$/.test(listId)) {
        return {
          platform: 'youtube',
          listId,
          normalizedUrl: `https://www.youtube.com/playlist?list=${listId}`,
        };
      }
    }

    if (host === 'open.spotify.com' || host === 'play.spotify.com') {
      const match = parsed.pathname.match(/\/(?:intl-[a-z-]+\/)?(playlist|album)\/([a-zA-Z0-9]{10,40})/);
      if (match?.[1] && match?.[2]) {
        const kind = match[1] as 'playlist' | 'album';
        return {
          platform: 'spotify',
          kind,
          spotifyId: match[2],
          normalizedUrl: `https://open.spotify.com/${kind}/${match[2]}`,
        };
      }
    }

    if (
      host === 'soundcloud.com' ||
      host === 'www.soundcloud.com' ||
      host === 'm.soundcloud.com' ||
      host === 'on.soundcloud.com'
    ) {
      const segments = parsed.pathname.split('/').filter(Boolean);
      if (segments.length >= 2) {
        return {
          platform: 'soundcloud',
          normalizedUrl: `https://${host}${parsed.pathname}`,
        };
      }
    }

    if (
      host === 'music.yandex.ru' ||
      host === 'music.yandex.com' ||
      host === 'music.yandex.by' ||
      host === 'music.yandex.kz'
    ) {
      const userPl = parsed.pathname.match(/\/users\/([^/]+)\/playlists\/(\d+)/);
      if (userPl?.[1] && userPl?.[2]) {
        return {
          platform: 'yandex',
          owner: userPl[1],
          kinds: userPl[2],
          normalizedUrl: `https://music.yandex.ru/users/${encodeURIComponent(userPl[1])}/playlists/${userPl[2]}`,
        };
      }
      const uuidPl = parsed.pathname.match(/\/playlists\/([a-zA-Z0-9._-]{4,80})/);
      if (uuidPl?.[1]) {
        return {
          platform: 'yandex',
          playlistUuid: uuidPl[1],
          normalizedUrl: `https://music.yandex.ru/playlists/${encodeURIComponent(uuidPl[1])}`,
        };
      }
      const albumOnly = parsed.pathname.match(/^\/album\/(\d+)\/?$/);
      if (albumOnly?.[1]) {
        return {
          platform: 'yandex',
          albumId: albumOnly[1],
          normalizedUrl: `https://music.yandex.ru/album/${albumOnly[1]}`,
        };
      }
    }

    return null;
  } catch {
    return null;
  }
}

function collectYouTubePlaylistItems(node: unknown, out: ParsedBulkTrackItem[], seen: Set<string>) {
  if (!node || typeof node !== 'object' || out.length >= 50) return;
  if (Array.isArray(node)) {
    for (const item of node) {
      collectYouTubePlaylistItems(item, out, seen);
      if (out.length >= 50) break;
    }
    return;
  }
  const obj = node as Record<string, unknown>;
  if (obj.playlistVideoRenderer && typeof obj.playlistVideoRenderer === 'object') {
    const r = obj.playlistVideoRenderer as {
      videoId?: string;
      lengthSeconds?: string;
      title?: { simpleText?: string; runs?: Array<{ text?: string }> };
      shortBylineText?: { runs?: Array<{ text?: string }> };
    };
    const vid = r.videoId || '';
    if (/^[a-zA-Z0-9_-]{11}$/.test(vid) && !seen.has(vid)) {
      seen.add(vid);
      const rawTitle =
        r.title?.simpleText ||
        r.title?.runs?.map((x) => x.text || '').join('') ||
        `YouTube Track (${vid})`;
      const channelName = r.shortBylineText?.runs?.map((x) => x.text || '').join('').trim() || '';
      let title = decodeHtmlEntities(rawTitle).slice(0, 140);
      let artist = decodeHtmlEntities(channelName).replace(/\s*-\s*Topic$/i, '').trim() || 'YouTube Creator';
      if (title.includes(' - ')) {
        const split = splitArtistTitleLine(title);
        if (split.artist !== 'Monq Import') {
          artist = split.artist;
          title = split.title;
        }
      }
      const len = Number(r.lengthSeconds || 195);
      const durationSec = Number.isFinite(len) && len >= 5 && len <= 7200 ? Math.round(len) : 195;
      const inferred = inferGenreFromTitle(`${artist} ${title}`);
      out.push({
        title,
        artist: artist.slice(0, 140),
        durationSec,
        sourceType: 'youtube',
        youtubeId: vid,
        coverUrl: `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
        trackUrl: `https://www.youtube.com/watch?v=${vid}`,
        genre: inferred.genre,
        mood: inferred.mood,
        bpm: inferred.bpm,
      });
    }
  }
  for (const val of Object.values(obj)) {
    if (val && typeof val === 'object') {
      collectYouTubePlaylistItems(val, out, seen);
      if (out.length >= 50) break;
    }
  }
}

app.post('/api/import-playlist-parse', async (req, res) => {
  const mode = req.body?.mode === 'text' ? 'text' : 'url';

  if (mode === 'text') {
    const rawText = typeof req.body?.text === 'string' ? req.body.text : '';
    const lines = rawText
      .split(/\r?\n/)
      .map((l: string) => l.trim())
      .filter((l: string) => l.length >= 2);

    if (lines.length === 0) {
      res.status(400).json({ error: 'Вставьте список треков (каждый трек с новой строки) или ссылки.' });
      return;
    }

    const items: ParsedBulkTrackItem[] = [];
    const seen = new Set<string>();
    for (const line of lines) {
      if (items.length >= 50) break;
      const key = line.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);

      if (/^https?:\/\//i.test(line)) {
        const single = detectImportSource(line);
        if (!single) continue;
        const inferred = inferGenreFromTitle(line);
        items.push({
          title: line.slice(0, 100),
          artist: single.platform.toUpperCase(),
          durationSec: 180,
          sourceType: single.platform,
          ...(single.youtubeId ? { youtubeId: single.youtubeId } : {}),
          trackUrl: single.normalizedUrl,
          genre: inferred.genre,
          mood: inferred.mood,
          bpm: inferred.bpm,
        });
      } else {
        const { artist, title } = splitArtistTitleLine(line);
        if (!title) continue;
        const inferred = inferGenreFromTitle(`${artist} ${title}`);
        items.push({
          title,
          artist,
          durationSec: 180,
          sourceType: 'catalog',
          genre: inferred.genre,
          mood: inferred.mood,
          bpm: inferred.bpm,
        });
      }
    }

    if (items.length === 0) {
      res.status(400).json({ error: 'Не удалось распознать ни одного трека в списке.' });
      return;
    }

    res.json({
      playlistTitle: 'Импортированный список',
      platform: 'text',
      items,
    });
    return;
  }

  const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
  const source = detectPlaylistSource(rawUrl);
  if (!source) {
    res.status(400).json({
      error:
        'Вставьте ссылку на плейлист YouTube, Spotify, SoundCloud или открытый плейлист Яндекс Музыки.',
    });
    return;
  }

  // 1) YOUTUBE PLAYLIST
  if (source.platform === 'youtube') {
    try {
      const resp = await fetch(source.normalizedUrl, {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
          'Accept-Language': 'ru-RU,ru;q=0.9,en-US;q=0.8',
        },
        signal: AbortSignal.timeout(7500),
      });
      if (!resp.ok) {
        res.status(422).json({ error: 'Плейлист YouTube недоступен или закрыт настройками приватности.' });
        return;
      }
      const html = await resp.text();
      let playlistTitle = 'Плейлист YouTube';
      const titleTag = html.match(/<title>([\s\S]*?)<\/title>/i);
      if (titleTag?.[1]) {
        playlistTitle = decodeHtmlEntities(titleTag[1].replace(/\s*-\s*YouTube\s*$/i, '').trim()).slice(0, 120) || playlistTitle;
      }

      const items: ParsedBulkTrackItem[] = [];
      const seen = new Set<string>();
      const dataMatch = html.match(/(?:var\s+ytInitialData|window\["ytInitialData"\])\s*=\s*(\{[\s\S]*?\});<\/script>/);
      if (dataMatch?.[1]) {
        try {
          const parsedData = JSON.parse(dataMatch[1]) as {
            metadata?: { playlistMetadataRenderer?: { title?: string } };
          };
          if (parsedData?.metadata?.playlistMetadataRenderer?.title) {
            playlistTitle = decodeHtmlEntities(parsedData.metadata.playlistMetadataRenderer.title).slice(0, 120);
          }
          collectYouTubePlaylistItems(parsedData, items, seen);
        } catch {
          // Fall back below
        }
      }

      if (items.length === 0) {
        res.status(422).json({
          error: 'Не удалось прочитать треки из этого плейлиста YouTube. Проверьте, что он открыт по ссылке.',
        });
        return;
      }

      res.json({
        playlistTitle,
        platform: 'youtube',
        items,
      });
      return;
    } catch {
      res.status(422).json({ error: 'Превышено время чтения плейлиста YouTube.' });
      return;
    }
  }

  // 2) SPOTIFY PLAYLIST / ALBUM
  if (source.platform === 'spotify') {
    try {
      const embedUrl = `https://open.spotify.com/embed/${source.kind}/${source.spotifyId}`;
      const resp = await fetch(embedUrl, {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        signal: AbortSignal.timeout(7500),
      });
      if (!resp.ok) {
        res.status(422).json({
          error: 'Не удалось открыть плейлист Spotify. Убедитесь, что он публичный, или вставьте треки в «Списком (текст)».',
        });
        return;
      }
      const html = await resp.text();
      const nextDataMatch = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
      let playlistTitle = 'Плейлист Spotify';
      const items: ParsedBulkTrackItem[] = [];

      if (nextDataMatch?.[1]) {
        const nextJson = JSON.parse(nextDataMatch[1]) as {
          props?: {
            pageProps?: {
              state?: {
                data?: {
                  entity?: {
                    name?: string;
                    title?: string;
                    trackList?: Array<{
                      title?: string;
                      subtitle?: string;
                      duration?: number;
                      audioPreview?: { url?: string };
                    }>;
                  };
                };
              };
            };
          };
        };
        const entity = nextJson.props?.pageProps?.state?.data?.entity;
        if (entity?.name || entity?.title) {
          playlistTitle = decodeHtmlEntities(String(entity.name || entity.title)).slice(0, 120);
        }
        const trackList = Array.isArray(entity?.trackList) ? entity.trackList : [];
        for (const t of trackList) {
          if (items.length >= 50) break;
          const title = decodeHtmlEntities(String(t.title || '')).trim().slice(0, 140);
          const artist = decodeHtmlEntities(String(t.subtitle || 'Spotify Artist')).trim().slice(0, 140);
          if (!title) continue;
          const dur = t.duration && t.duration > 1000 ? Math.min(7200, Math.round(t.duration / 1000)) : 180;
          const preview =
            t.audioPreview?.url && isAllowedExternalAudioUrl(t.audioPreview.url)
              ? `/api/stream-external?url=${encodeURIComponent(t.audioPreview.url)}`
              : undefined;
          const inferred = inferGenreFromTitle(`${artist} ${title}`);
          items.push({
            title,
            artist,
            durationSec: dur,
            sourceType: 'spotify',
            ...(preview ? { fallbackAudioUrl: preview } : {}),
            genre: inferred.genre,
            mood: inferred.mood,
            bpm: inferred.bpm,
          });
        }
      }

      if (items.length === 0) {
        res.status(422).json({
          error: 'В этом плейлисте Spotify не найдено доступных треков. Попробуйте вставить список треков во вкладке «Списком (текст)».',
        });
        return;
      }

      res.json({
        playlistTitle,
        platform: 'spotify',
        items,
      });
      return;
    } catch {
      res.status(422).json({
        error: 'Ошибка чтения плейлиста Spotify. Можно перенести треки через «Списком (текст)».',
      });
      return;
    }
  }

  // 3) YANDEX MUSIC PLAYLIST / ALBUM (Supports lk.<uuid>, /users/<owner>/playlists/<kind>, /album/<id>)
  if (source.platform === 'yandex') {
    try {
      const items: ParsedBulkTrackItem[] = [];
      const seenKeys = new Set<string>();
      let playlistTitle = 'Плейлист Яндекс Музыки';

      // A) Try legacy JSON handler only when it returns actual JSON
      let apiUrl = '';
      if (source.owner && source.kinds) {
        apiUrl = `https://music.yandex.ru/handlers/playlist.jsx?owner=${encodeURIComponent(source.owner)}&kinds=${encodeURIComponent(source.kinds)}`;
      } else if (source.playlistUuid) {
        apiUrl = `https://music.yandex.ru/handlers/playlist.jsx?playlistUuid=${encodeURIComponent(source.playlistUuid)}`;
      } else if (source.albumId) {
        apiUrl = `https://music.yandex.ru/handlers/album.jsx?album=${encodeURIComponent(source.albumId)}`;
      }

      if (apiUrl) {
        const ymResp = await fetch(apiUrl, {
          headers: {
            'User-Agent': 'Mozilla/5.0',
            Accept: 'application/json, text/plain, */*',
            'X-Retpath-Y': encodeURIComponent(source.normalizedUrl),
          },
          signal: AbortSignal.timeout(4500),
        }).catch(() => null);

        if (ymResp?.ok) {
          const txt = await ymResp.text();
          if (txt.trim().startsWith('{')) {
            const ymJson = JSON.parse(txt) as {
              playlist?: {
                title?: string;
                tracks?: Array<{
                  id?: number | string;
                  title?: string;
                  durationMs?: number;
                  artists?: Array<{ name?: string }>;
                }>;
              };
              title?: string;
              volumes?: Array<
                Array<{
                  id?: number | string;
                  title?: string;
                  durationMs?: number;
                  artists?: Array<{ name?: string }>;
                }>
              >;
            };

            if (ymJson.playlist) {
              if (ymJson.playlist.title) playlistTitle = ymJson.playlist.title.slice(0, 120);
              for (const t of ymJson.playlist.tracks || []) {
                if (items.length >= 50) break;
                if (!t.title) continue;
                const artist =
                  t.artists?.map((a) => a.name).filter(Boolean).join(', ').slice(0, 140) || 'Исполнитель';
                const dur = t.durationMs ? Math.min(7200, Math.max(5, Math.round(t.durationMs / 1000))) : 180;
                const inferred = inferGenreFromTitle(`${artist} ${t.title}`);
                const dedupKey = `${t.title.toLowerCase()}::${artist.toLowerCase()}`;
                seenKeys.add(dedupKey);
                items.push({
                  title: t.title.slice(0, 140),
                  artist,
                  durationSec: dur,
                  sourceType: 'yandex',
                  genre: inferred.genre,
                  mood: inferred.mood,
                  bpm: inferred.bpm,
                });
              }
            } else if (Array.isArray(ymJson.volumes)) {
              if (ymJson.title) playlistTitle = ymJson.title.slice(0, 120);
              for (const vol of ymJson.volumes) {
                for (const t of vol || []) {
                  if (items.length >= 50) break;
                  if (!t.title) continue;
                  const artist =
                    t.artists?.map((a) => a.name).filter(Boolean).join(', ').slice(0, 140) || 'Исполнитель';
                  const dur = t.durationMs ? Math.min(7200, Math.max(5, Math.round(t.durationMs / 1000))) : 180;
                  const inferred = inferGenreFromTitle(`${artist} ${t.title}`);
                  const dedupKey = `${t.title.toLowerCase()}::${artist.toLowerCase()}`;
                  seenKeys.add(dedupKey);
                  items.push({
                    title: t.title.slice(0, 140),
                    artist,
                    durationSec: dur,
                    sourceType: 'yandex',
                    genre: inferred.genre,
                    mood: inferred.mood,
                    bpm: inferred.bpm,
                  });
                }
              }
            }
          }
        }
      }

      // B) Modern Next.js SSR extraction for lk.<uuid>, user playlists, and albums
      if (items.length === 0) {
        const ssrResp = await fetch(source.normalizedUrl, {
          headers: {
            'User-Agent': 'TelegramBot (like TwitterBot)',
            'Accept-Language': 'ru-RU,ru;q=0.9',
          },
          signal: AbortSignal.timeout(7000),
        }).catch(() => null);

        if (ssrResp?.ok) {
          const html = await ssrResp.text();
          const h1Match = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
          const cleanH1 = decodeHtmlEntities((h1Match?.[1] || '').replace(/<[^>]+>/g, '').trim());
          if (cleanH1 && cleanH1.length >= 2) {
            playlistTitle = cleanH1.slice(0, 120);
          } else {
            const titleTag = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
            const cleanedDocTitle = decodeHtmlEntities(titleTag?.[1] || '')
              .replace(/^Плейлист\s+/i, '')
              .replace(/\s*[—-]\s*слушать онлайн[\s\S]*$/i, '')
              .trim();
            if (cleanedDocTitle && !cleanedDocTitle.startsWith('Яндекс Музыка')) {
              playlistTitle = cleanedDocTitle.slice(0, 120);
            }
          }

          // Parse rendered track cards directly from SSR HTML (plus cover img nearby)
          const renderedById = new Map<string, { title: string; artist: string; coverUrl?: string }>();
          const cardRegex =
            /href="\/album\/(\d+)\/track\/(\d+)"[^>]*>[\s\S]*?Meta_title__[^>]*>([^<]+)<\/span><\/a>([\s\S]*?)(?=href="\/album\/\d+\/track\/\d+"|<\/section>|$)/g;
          for (const m of html.matchAll(cardRegex)) {
            const tid = m[2];
            const tTitle = decodeHtmlEntities(m[3] || '').trim().slice(0, 140);
            const fullMatchSlice = m[0] || '';
            const tailSlice = (m[4] || '').slice(0, 1600);
            const artistMatches = Array.from(
              tailSlice.matchAll(/aria-label="Артист\s+([^"]+)"/g)
            ).map((am) => decodeHtmlEntities(am[1]).trim());
            const tArtist =
              (artistMatches.length > 0 ? Array.from(new Set(artistMatches)).join(', ') : '') ||
              'Исполнитель';
            const imgMatch =
              fullMatchSlice.match(/src="(https:\/\/music-avatars\.music\.yandex\.net\/get-music-content\/[^"]+)"/) ||
              tailSlice.match(/src="(https:\/\/music-avatars\.music\.yandex\.net\/get-music-content\/[^"]+)"/);
            const cardCover = imgMatch?.[1]
              ? imgMatch[1].replace(/\/\d+x\d+$/, '/400x400')
              : undefined;
            if (tid && tTitle && !renderedById.has(tid)) {
              renderedById.set(tid, {
                title: tTitle,
                artist: tArtist.slice(0, 140),
                ...(cardCover ? { coverUrl: cardCover } : {}),
              });
            }
          }

          // Extract ordered track list {id, albumId} from preloadedPlaylistByUuid / preloadedAlbum
          const unescapedHtml = html.replace(/\\"/g, '"').replace(/\\u002F/g, '/');
          const idPairs: Array<{ id: string; albumId?: string }> = [];
          const seenIds = new Set<string>();
          const plBlockIdx = unescapedHtml.indexOf('preloadedPlaylistByUuid');
          const searchArea =
            plBlockIdx >= 0
              ? unescapedHtml.slice(plBlockIdx, plBlockIdx + 25000)
              : unescapedHtml;
          for (const pm of searchArea.matchAll(/"id":(\d+),"albumId":(\d+)/g)) {
            const tid = pm[1];
            const aid = pm[2];
            if (tid && !seenIds.has(tid)) {
              seenIds.add(tid);
              idPairs.push({ id: tid, albumId: aid });
              if (idPairs.length >= 50) break;
            }
          }

          // Also scan HTML track links backwards slightly for per-card cover images that precede <a href="/album/...">
          const cardCoverById = new Map<string, string>();
          for (const lm of html.matchAll(/href="\/album\/\d+\/track\/(\d+)"/g)) {
            const tid = lm[1];
            const idx = lm.index ?? 0;
            if (!tid || cardCoverById.has(tid)) continue;
            const around = html.slice(Math.max(0, idx - 900), idx + 900);
            const cov = around.match(/src="(https:\/\/music-avatars\.music\.yandex\.net\/get-music-content\/[^"]+)"/);
            if (cov?.[1]) {
              cardCoverById.set(tid, cov[1].replace(/\/\d+x\d+$/, '/400x400'));
            }
          }

          // Ensure any rendered cards not matched in idPairs are also preserved
          for (const [tid] of renderedById.entries()) {
            if (!seenIds.has(tid) && idPairs.length < 50) {
              seenIds.add(tid);
              idPairs.push({ id: tid });
            }
          }

          // Push already-rendered HTML tracks immediately, and resolve missing metadata in parallel batches
          const missingPairs = idPairs.filter((p) => !renderedById.has(p.id)).slice(0, 39);
          const resolvedMap = new Map<string, { title: string; artist: string; durationSec: number; coverUrl?: string }>();

          const BATCH = 14;
          const startedAt = Date.now();
          for (let i = 0; i < missingPairs.length; i += BATCH) {
            if (Date.now() - startedAt > 15000) break;
            const batch = missingPairs.slice(i, i + BATCH);
            const results = await Promise.all(
              batch.map(async (pair) => ({
                id: pair.id,
                meta: await fetchYandexTrackMeta(pair.id, pair.albumId),
              }))
            );
            for (const r of results) {
              if (r.meta) resolvedMap.set(r.id, r.meta);
            }
          }

          for (const pair of idPairs) {
            if (items.length >= 50) break;
            const rendered = renderedById.get(pair.id);
            const resolved = resolvedMap.get(pair.id);
            const title = (resolved?.title || rendered?.title || '').trim();
            const artist = (resolved?.artist || rendered?.artist || 'Исполнитель').trim();
            const durationSec = resolved?.durationSec || 180;
            const coverUrl = resolved?.coverUrl || rendered?.coverUrl || cardCoverById.get(pair.id);
            if (!title) continue;
            const dedupKey = `${title.toLowerCase()}::${artist.toLowerCase()}`;
            if (seenKeys.has(dedupKey)) continue;
            seenKeys.add(dedupKey);
            const inferred = inferGenreFromTitle(`${artist} ${title}`);
            items.push({
              title: title.slice(0, 140),
              artist: artist.slice(0, 140),
              durationSec,
              sourceType: 'yandex',
              ...(coverUrl ? { coverUrl } : {}),
              genre: inferred.genre,
              mood: inferred.mood,
              bpm: inferred.bpm,
            });
          }
        }
      }

      if (items.length === 0) {
        res.status(422).json({
          error:
            'Не удалось прочитать треки из этого плейлиста Яндекс Музыки (возможно, он приватный). Для закрытых плейлистов используйте вкладку «Списком (текст)».',
        });
        return;
      }

      res.json({
        playlistTitle,
        platform: 'yandex',
        items,
      });
      return;
    } catch {
      res.status(422).json({
        error:
          'Не удалось прочитать плейлист Яндекс Музыки напрямую. Воспользуйтесь режимом «Списком (текст)»!',
      });
      return;
    }
  }

  // 4) SOUNDCLOUD PLAYLIST / LIKES
  if (source.platform === 'soundcloud') {
    let resolvedUrl = source.normalizedUrl;
    const parsedHost = new URL(resolvedUrl).hostname.toLowerCase();
    if (parsedHost === 'on.soundcloud.com') {
      try {
        const redir = await fetch(resolvedUrl, {
          method: 'GET',
          redirect: 'manual',
          signal: AbortSignal.timeout(4500),
        });
        const loc = redir.headers.get('location') || '';
        if (loc) {
          const dest = new URL(loc, resolvedUrl);
          const destHost = dest.hostname.toLowerCase();
          if (destHost === 'soundcloud.com' || destHost.endsWith('.soundcloud.com')) {
            resolvedUrl = `https://${destHost}${dest.pathname}`;
          }
        }
      } catch {
        // Keep original
      }
    }

    try {
      const pageResp = await fetch(resolvedUrl, {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        signal: AbortSignal.timeout(7000),
      });
      const items: ParsedBulkTrackItem[] = [];
      let playlistTitle = 'Плейлист SoundCloud';

      if (pageResp.ok) {
        const html = await pageResp.text();
        const hydrationMatch = html.match(/window\.__sc_hydration\s*=\s*(\[[\s\S]*?\]);<\/script>/);
        if (hydrationMatch?.[1]) {
          const hydration = JSON.parse(hydrationMatch[1]) as Array<{
            hydratable?: string;
            data?: {
              title?: string;
              tracks?: Array<{
                id?: number;
                title?: string;
                duration?: number;
                full_duration?: number;
                artwork_url?: string | null;
                user?: { username?: string; avatar_url?: string | null };
              }>;
            };
          }>;
          const plEntry = hydration.find((h) => h.hydratable === 'playlist')?.data;
          if (plEntry?.title) playlistTitle = plEntry.title.slice(0, 120);
          for (const t of plEntry?.tracks || []) {
            if (items.length >= 50) break;
            if (!t.title) continue;
            const artist = (t.user?.username || 'SoundCloud Artist').slice(0, 140);
            const ms = t.full_duration || t.duration || 0;
            const dur = ms > 1000 ? Math.min(7200, Math.round(ms / 1000)) : 180;
            const cover =
              upgradeScArtworkUrl(t.artwork_url) ||
              upgradeScArtworkUrl(t.user?.avatar_url);
            const inferred = inferGenreFromTitle(`${artist} ${t.title}`);
            items.push({
              title: t.title.slice(0, 140),
              artist,
              durationSec: dur,
              sourceType: 'soundcloud',
              ...(t.id ? { audioUrl: `/api/stream-sc/${t.id}` } : {}),
              ...(cover ? { coverUrl: cover } : {}),
              genre: inferred.genre,
              mood: inferred.mood,
              bpm: inferred.bpm,
            });
          }
        }
      }

      if (items.length === 0) {
        res.status(422).json({
          error: 'Не удалось прочитать треки SoundCloud из этой ссылки. Попробуйте другую или «Списком (текст)».',
        });
        return;
      }

      res.json({
        playlistTitle,
        platform: 'soundcloud',
        items,
      });
      return;
    } catch {
      res.status(422).json({ error: 'Ошибка чтения плейлиста SoundCloud.' });
      return;
    }
  }
});

app.post('/api/resolve-audio', async (req, res) => {
  const title = typeof req.body?.title === 'string' ? req.body.title.trim().slice(0, 120) : '';
  const artist = typeof req.body?.artist === 'string' ? req.body.artist.trim().slice(0, 120) : '';
  if (!title) {
    res.status(400).json({ error: 'Укажите название трека для поиска аудиопотока' });
    return;
  }

  const queryText = `${artist} ${title}`.trim();
  const resolved = await resolveFullLengthTrack(title, artist);
  if (resolved) {
    const inferred = inferGenreFromTitle(queryText);
    res.json({
      audioUrl: resolved.audioUrl,
      durationSec: resolved.durationSec,
      ...(resolved.coverUrl ? { coverUrl: resolved.coverUrl } : {}),
      genre: inferred.genre,
      mood: inferred.mood,
      bpm: inferred.bpm,
      matchedSource: resolved.matchedSource,
    });
    return;
  }

  res.status(422).json({
    error: 'Не удалось автоматически найти аудиопоток. Загрузите MP3/WAV файл вручную.',
  });
});

// Bounded in-memory LRU caches & progressive streaming job deduplication for audio streams
const scAudioBufferCache = new Map<string, { buf: Buffer; mime: string; cachedAt: number }>();
const audiusBufferCache = new Map<string, { buf: Buffer; mime: string; cachedAt: number }>();
const scProgressiveUrlCache = new Map<string, { cdnUrl: string; cachedAt: number }>();
const scHlsMetaCache = new Map<
  string,
  { segmentUrls: string[]; hasMap: boolean; mime: string; rewrittenM3u8: string; cachedAt: number }
>();
const scHlsSegCache = new Map<string, { buf: Buffer; mime: string; cachedAt: number }>();
const scHlsSegInFlight = new Map<string, Promise<Buffer | null>>();
const scAltRedirectCache = new Map<string, { url: string; cachedAt: number }>();
const scProgressiveWarmInFlight = new Map<string, Promise<void>>();
const ytFallbackCache = new Map<string, { audioUrl: string; cachedAt: number }>();

function createConnectSignal(timeoutMs: number) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  return {
    signal: ctrl.signal,
    clearConnectTimer: () => clearTimeout(timer),
  };
}

function getBoundedAudioCache(
  cache: Map<string, { buf: Buffer; mime: string; cachedAt: number }>,
  key: string,
  ttlMs: number
): { buf: Buffer; mime: string; cachedAt: number } | null {
  const entry = cache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.cachedAt >= ttlMs) {
    cache.delete(key);
    return null;
  }
  cache.delete(key);
  cache.set(key, entry);
  return entry;
}

function setBoundedAudioCache(
  cache: Map<string, { buf: Buffer; mime: string; cachedAt: number }>,
  key: string,
  buf: Buffer,
  mime: string,
  maxEntries: number,
  maxTotalBytes: number
) {
  if (buf.length === 0 || buf.length > Math.floor(maxTotalBytes * 0.45)) return;
  cache.delete(key);
  cache.set(key, { buf, mime, cachedAt: Date.now() });
  let totalBytes = 0;
  for (const item of cache.values()) {
    totalBytes += item.buf.length;
  }
  while (cache.size > maxEntries || totalBytes > maxTotalBytes) {
    const oldestKey = cache.keys().next().value;
    if (!oldestKey) break;
    const evicted = cache.get(oldestKey);
    cache.delete(oldestKey);
    if (evicted) totalBytes -= evicted.buf.length;
  }
}

interface ScInFlightStreamJob {
  segmentCount: number;
  hasMap: boolean;
  partBuffers: Array<Buffer | undefined>;
  failedSegments: Set<number>;
  mime: string;
  listeners: Set<() => void>;
  finished: boolean;
  donePromise: Promise<{ buf: Buffer; mime: string } | null>;
}

const scInFlightJobs = new Map<string, ScInFlightStreamJob>();

function sendBufferWithRange(
  req: express.Request,
  res: express.Response,
  buf: Buffer,
  mime: string
) {
  const total = buf.length;
  res.setHeader('Content-Type', mime);
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.setHeader('X-Accel-Buffering', 'no');

  const maxChunkOnVercel = isVercel ? 3_400_000 : total;
  const rangeHeader = typeof req.headers.range === 'string' ? req.headers.range : '';
  if (rangeHeader) {
    const match = rangeHeader.match(/bytes=(\d*)-(\d*)/);
    if (match) {
      let start = match[1] ? parseInt(match[1], 10) : 0;
      let end = match[2] ? parseInt(match[2], 10) : total - 1;
      if (Number.isNaN(start) || start < 0) start = 0;
      if (Number.isNaN(end) || end >= total) end = total - 1;
      if (isVercel && end - start + 1 > maxChunkOnVercel) {
        end = Math.min(total - 1, start + maxChunkOnVercel - 1);
      }
      if (start > end || start >= total) {
        res.status(416).setHeader('Content-Range', `bytes */${total}`).end();
        return;
      }
      const chunk = buf.subarray(start, end + 1);
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
      res.setHeader('Content-Length', String(chunk.length));
      res.end(chunk);
      return;
    }
  }

  if (isVercel && total > maxChunkOnVercel) {
    const end = maxChunkOnVercel - 1;
    const chunk = buf.subarray(0, end + 1);
    res.status(206);
    res.setHeader('Content-Range', `bytes 0-${end}/${total}`);
    res.setHeader('Content-Length', String(chunk.length));
    res.end(chunk);
    return;
  }

  res.status(200);
  res.setHeader('Content-Length', String(total));
  res.end(buf);
}

type ScPlaybackDescriptor =
  | { kind: 'cached'; buf: Buffer; mime: string }
  | { kind: 'redirect'; redirectUrl: string }
  | { kind: 'progressive'; cdnUrl: string }
  | { kind: 'hls_meta'; meta: { segmentUrls: string[]; hasMap: boolean; mime: string; rewrittenM3u8: string } }
  | { kind: 'hls_job'; job: ScInFlightStreamJob }
  | { kind: 'error'; status: number; error: string };

async function fetchAndCacheScHlsSegment(
  scId: string,
  segIdx: number,
  segUrl: string,
  mime: string,
  maxAttempts = 3
): Promise<Buffer | null> {
  const key = `${scId}:${segIdx}`;
  const cached = scHlsSegCache.get(key);
  if (cached) {
    scHlsSegCache.delete(key);
    scHlsSegCache.set(key, cached);
    return cached.buf;
  }
  const jobBuf = scInFlightJobs.get(scId)?.partBuffers[segIdx];
  if (jobBuf) {
    setBoundedHlsSegCache(key, jobBuf, mime);
    return jobBuf;
  }
  const pending = scHlsSegInFlight.get(key);
  if (pending) return pending;

  const p = (async (): Promise<Buffer | null> => {
    const timeouts = [2800, 4200, 6000];
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const segResp = await fetch(segUrl, {
        signal: AbortSignal.timeout(timeouts[Math.min(attempt, timeouts.length - 1)]),
      }).catch(() => null);
      if (segResp?.ok) {
        const arr = await segResp.arrayBuffer().catch(() => null);
        if (arr && arr.byteLength > 0) {
          const buf = Buffer.from(arr);
          setBoundedHlsSegCache(key, buf, mime);
          return buf;
        }
      }
      if (segResp && (segResp.status === 403 || segResp.status === 410)) {
        break;
      }
    }
    return null;
  })().finally(() => {
    scHlsSegInFlight.delete(key);
  });

  scHlsSegInFlight.set(key, p);
  return p;
}

function createScHlsJob(
  scId: string,
  segmentUrls: string[],
  hasMap: boolean,
  mime: string
): ScInFlightStreamJob {
  const existing = scInFlightJobs.get(scId);
  if (existing) return existing;

  const job: ScInFlightStreamJob = {
    segmentCount: segmentUrls.length,
    hasMap,
    partBuffers: new Array<Buffer | undefined>(segmentUrls.length),
    failedSegments: new Set<number>(),
    mime,
    listeners: new Set<() => void>(),
    finished: false,
    donePromise: Promise.resolve(null),
  };

  const notifyListeners = () => {
    for (const fn of job.listeners) {
      fn();
    }
  };

  job.donePromise = (async (): Promise<{ buf: Buffer; mime: string } | null> => {
    const fetchSegment = async (idx: number) => {
      const segUrl = segmentUrls[idx];
      const segBuf = await fetchAndCacheScHlsSegment(scId, idx, segUrl, mime, 3);
      if (segBuf) {
        job.partBuffers[idx] = segBuf;
      } else {
        job.failedSegments.add(idx);
      }
      notifyListeners();
    };

    // Priority-fetch head segments (init + first ~30s) before filling the rest of the track
    const priorityCount = Math.min(segmentUrls.length, 4);
    if (priorityCount > 0) {
      await Promise.all(
        Array.from({ length: priorityCount }, (_, i) => fetchSegment(i))
      );
    }

    let nextIdx = priorityCount;
    const workerCount = Math.min(4, Math.max(0, segmentUrls.length - priorityCount));
    const runWorker = async () => {
      while (true) {
        const idx = nextIdx++;
        if (idx >= segmentUrls.length) break;
        await fetchSegment(idx);
      }
    };

    if (workerCount > 0) {
      await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
    }
    job.finished = true;
    notifyListeners();

    if (hasMap && (!job.partBuffers[0] || job.failedSegments.size > 2)) {
      return null;
    }

    const fullBuf = Buffer.concat(job.partBuffers.filter((b): b is Buffer => Boolean(b)));
    if (fullBuf.length === 0) return null;

    setBoundedAudioCache(
      scAudioBufferCache,
      scId,
      fullBuf,
      mime,
      isVercel ? 24 : 42,
      isVercel ? 100 * 1024 * 1024 : 180 * 1024 * 1024
    );
    return { buf: fullBuf, mime };
  })().finally(() => {
    scInFlightJobs.delete(scId);
  });

  scInFlightJobs.set(scId, job);
  return job;
}

function buildRewrittenScM3u8(scId: string, m3u8Text: string, hasMap: boolean): string {
  let segIdx = hasMap ? 1 : 0;
  const lines = m3u8Text.split(/\r?\n/).map((line) => {
    const trimmed = line.trim();
    if (!trimmed) return line;
    if (trimmed.startsWith('#EXT-X-MAP:URI="')) {
      return trimmed.replace(/URI="[^"]+"/, `URI="/api/sc-hls-seg/${scId}/0"`);
    }
    if (!trimmed.startsWith('#') && /^https?:\/\//i.test(trimmed)) {
      const idx = segIdx++;
      return `/api/sc-hls-seg/${scId}/${idx}`;
    }
    return line;
  });
  return lines.join('\n');
}

function setBoundedHlsSegCache(key: string, buf: Buffer, mime: string) {
  if (buf.length === 0 || buf.length > 2 * 1024 * 1024) return;
  scHlsSegCache.delete(key);
  scHlsSegCache.set(key, { buf, mime, cachedAt: Date.now() });
  while (scHlsSegCache.size > 650) {
    const oldest = scHlsSegCache.keys().next().value;
    if (!oldest) break;
    scHlsSegCache.delete(oldest);
  }
}

async function resolveScPlaybackDescriptor(
  scId: string,
  startJob = true,
  forceHlsMeta = false
): Promise<ScPlaybackDescriptor> {
  if (!forceHlsMeta) {
    const cachedBuf = getBoundedAudioCache(scAudioBufferCache, scId, 20 * 60 * 1000);
    if (cachedBuf) {
      return { kind: 'cached', buf: cachedBuf.buf, mime: cachedBuf.mime };
    }

    const existingJob = scInFlightJobs.get(scId);
    if (existingJob) {
      return { kind: 'hls_job', job: existingJob };
    }

    const cachedRedir = scAltRedirectCache.get(scId);
    if (cachedRedir && Date.now() - cachedRedir.cachedAt < 20 * 60 * 1000) {
      return { kind: 'redirect', redirectUrl: cachedRedir.url };
    }
  }

  const cachedHls = scHlsMetaCache.get(scId);
  if (cachedHls && Date.now() - cachedHls.cachedAt < 4 * 60 * 1000) {
    if (!startJob) {
      return { kind: 'hls_meta', meta: cachedHls };
    }
    const job = createScHlsJob(scId, cachedHls.segmentUrls, cachedHls.hasMap, cachedHls.mime);
    return { kind: 'hls_job', job };
  }

  if (!forceHlsMeta) {
    const cachedProg = scProgressiveUrlCache.get(scId);
    if (cachedProg && Date.now() - cachedProg.cachedAt < 10 * 60 * 1000) {
      return { kind: 'progressive', cdnUrl: cachedProg.cdnUrl };
    }
  }

  let cid = await ensureSoundCloudClientId();
  if (!cid) {
    return { kind: 'error', status: 502, error: 'SoundCloud client unavailable' };
  }

  let trackItem = scTrackMetaCache.get(scId)?.item;
  if (!trackItem || Date.now() - (scTrackMetaCache.get(scId)?.cachedAt || 0) > 10 * 60 * 1000) {
    let trResp = await fetch(
      `https://api-v2.soundcloud.com/tracks?ids=${encodeURIComponent(scId)}&client_id=${encodeURIComponent(cid)}`,
      { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(3500) }
    ).catch(() => null);
    if (trResp && (trResp.status === 401 || trResp.status === 403)) {
      cid = await ensureSoundCloudClientId(undefined, true);
      trResp = await fetch(
        `https://api-v2.soundcloud.com/tracks?ids=${encodeURIComponent(scId)}&client_id=${encodeURIComponent(cid)}`,
        { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(3500) }
      ).catch(() => null);
    }
    if (trResp?.ok) {
      const arr = (await trResp.json()) as ScApiTrackItem[];
      if (Array.isArray(arr) && arr[0]) {
        trackItem = arr[0];
        scTrackMetaCache.set(scId, { item: trackItem, cachedAt: Date.now() });
      }
    }
  }

  const transcodings = trackItem?.media?.transcodings || [];
  if (transcodings.length === 0) {
    return { kind: 'error', status: 404, error: 'Поток трека недоступен' };
  }

  const plainTranscodings = transcodings.filter(isPlainScTranscoding);
  if (plainTranscodings.length === 0) {
    if (trackItem?.title) {
      const cleanQuery = `${trackItem.user?.username || ''} ${trackItem.title}`.replace(/\s+/g, ' ').trim();
      const [scAlts, auAlts] = await Promise.all([
        searchSoundCloudTracks(cleanQuery, 4),
        searchAudiusTracks(cleanQuery, 2),
      ]);
      const alt = scAlts.find((x) => x.audioUrl !== `/api/stream-sc/${scId}`) || auAlts[0];
      if (alt?.audioUrl) {
        scAltRedirectCache.set(scId, { url: alt.audioUrl, cachedAt: Date.now() });
        return { kind: 'redirect', redirectUrl: alt.audioUrl };
      }
    }
    return { kind: 'error', status: 422, error: 'Этот вариант защищён DRM, выберите другой трек' };
  }

  const authParam = trackItem?.track_authorization
    ? `&track_authorization=${encodeURIComponent(trackItem.track_authorization)}`
    : '';

  const progressive = !forceHlsMeta
    ? plainTranscodings.find((t) => t.format?.protocol === 'progressive')
    : undefined;
  if (progressive?.url) {
    const infoResp = await fetch(
      `${progressive.url}${progressive.url.includes('?') ? '&' : '?'}client_id=${encodeURIComponent(cid)}${authParam}`,
      { signal: AbortSignal.timeout(3200) }
    ).catch(() => null);
    if (infoResp?.ok) {
      const infoJson = (await infoResp.json().catch(() => null)) as { url?: string } | null;
      if (infoJson?.url) {
        scProgressiveUrlCache.set(scId, { cdnUrl: infoJson.url, cachedAt: Date.now() });
        return { kind: 'progressive', cdnUrl: infoJson.url };
      }
    }
  }

  const nonAbrHls = plainTranscodings.filter(
    (t) => t.format?.protocol === 'hls' && t.preset !== 'abr_sq'
  );
  const hlsTranscoding =
    nonAbrHls.find((t) => t.preset === 'aac_96k') ||
    nonAbrHls.find((t) => t.preset === 'aac_160k') ||
    nonAbrHls.find((t) => t.format?.mime_type?.includes('mp4')) ||
    nonAbrHls[0] ||
    plainTranscodings.find((t) => t.format?.protocol === 'hls');

  if (!hlsTranscoding?.url) {
    return { kind: 'error', status: 404, error: 'Формат трека недоступен' };
  }

  const stResp = await fetch(
    `${hlsTranscoding.url}${hlsTranscoding.url.includes('?') ? '&' : '?'}client_id=${encodeURIComponent(cid)}${authParam}`,
    { signal: AbortSignal.timeout(3500) }
  ).catch(() => null);
  if (!stResp?.ok) {
    return { kind: 'error', status: 502, error: 'Ошибка получения ссылки HLS' };
  }
  const stJson = (await stResp.json().catch(() => null)) as { url?: string } | null;
  if (!stJson?.url) {
    return { kind: 'error', status: 502, error: 'Пустой URL HLS потока' };
  }

  const m3u8Resp = await fetch(stJson.url, { signal: AbortSignal.timeout(3800) }).catch(() => null);
  if (!m3u8Resp?.ok) {
    return { kind: 'error', status: 502, error: 'Не удалось прочитать плейлист потока' };
  }
  const m3u8Text = await m3u8Resp.text();
  if (m3u8Text.includes('#EXT-X-KEY')) {
    return { kind: 'error', status: 422, error: 'Этот вариант защищён DRM, выберите другой трек' };
  }

  const segmentUrls: string[] = [];
  const mapMatch = m3u8Text.match(/#EXT-X-MAP:URI="([^"]+)"/);
  const hasMap = Boolean(mapMatch?.[1]);
  if (mapMatch?.[1]) {
    segmentUrls.push(mapMatch[1]);
  }
  for (const line of m3u8Text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed && !trimmed.startsWith('#') && /^https?:\/\//i.test(trimmed)) {
      segmentUrls.push(trimmed);
    }
  }

  if (segmentUrls.length === 0) {
    return { kind: 'error', status: 502, error: 'HLS сегменты не найдены' };
  }

  const mime =
    hasMap || hlsTranscoding.format?.mime_type?.includes('mp4')
      ? 'audio/mp4'
      : hlsTranscoding.format?.mime_type?.includes('mpeg')
        ? 'audio/mpeg'
        : 'audio/aac';

  const rewrittenM3u8 = buildRewrittenScM3u8(scId, m3u8Text, hasMap);
  const meta = { segmentUrls, hasMap, mime, rewrittenM3u8, cachedAt: Date.now() };

  if (scHlsMetaCache.size >= 300) {
    const oldest = scHlsMetaCache.keys().next().value;
    if (oldest) scHlsMetaCache.delete(oldest);
  }
  scHlsMetaCache.set(scId, meta);

  if (!startJob) {
    return { kind: 'hls_meta', meta };
  }
  const job = createScHlsJob(scId, segmentUrls, hasMap, mime);
  return { kind: 'hls_job', job };
}

async function warmScTrackId(scId: string, headOnly = false): Promise<void> {
  if (!/^\d{3,20}$/.test(scId)) return;
  if (getBoundedAudioCache(scAudioBufferCache, scId, 20 * 60 * 1000)) return;
  if (scInFlightJobs.has(scId) || scProgressiveWarmInFlight.has(scId)) return;

  try {
    const desc = await resolveScPlaybackDescriptor(scId, !headOnly);
    if (headOnly) {
      if (desc.kind === 'hls_meta') {
        const headIndices = desc.meta.segmentUrls.slice(0, 2);
        await Promise.all(
          headIndices.map(async (segUrl, idx) => {
            const key = `${scId}:${idx}`;
            if (scHlsSegCache.has(key)) return;
            const segResp = await fetch(segUrl, { signal: AbortSignal.timeout(2500) }).catch(() => null);
            if (!segResp?.ok) return;
            const arr = await segResp.arrayBuffer().catch(() => null);
            if (arr && arr.byteLength > 0) {
              setBoundedHlsSegCache(key, Buffer.from(arr), desc.meta.mime);
            }
          })
        );
      }
      return;
    }
    if (desc.kind === 'progressive') {
      if (scProgressiveWarmInFlight.has(scId)) return;
      const p = (async () => {
        const { signal, clearConnectTimer } = createConnectSignal(7000);
        try {
          const up = await fetch(desc.cdnUrl, { signal });
          clearConnectTimer();
          if (!up.ok) return;
          const buf = Buffer.from(await up.arrayBuffer());
          const mime = up.headers.get('content-type') || 'audio/mpeg';
          setBoundedAudioCache(
            scAudioBufferCache,
            scId,
            buf,
            mime,
            isVercel ? 24 : 36,
            isVercel ? 100 * 1024 * 1024 : 150 * 1024 * 1024
          );
        } catch {
          clearConnectTimer();
        }
      })().finally(() => {
        scProgressiveWarmInFlight.delete(scId);
      });
      scProgressiveWarmInFlight.set(scId, p);
    }
  } catch {
    // Non-fatal background warm
  }
}

function streamScHlsJobLive(
  req: express.Request,
  res: express.Response,
  job: ScInFlightStreamJob
) {
  let cleanedUp = false;
  let headersSentLocal = false;
  let waitingDrain = false;
  let nextToWrite = 0;

  const cleanup = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    job.listeners.delete(onProgress);
  };

  const tryDrain = () => {
    if (cleanedUp || waitingDrain || res.destroyed || res.writableEnded) {
      if (res.destroyed || res.writableEnded) cleanup();
      return;
    }

    if (!headersSentLocal) {
      const needSecond = job.hasMap && job.segmentCount > 1;
      const firstReady = Boolean(job.partBuffers[0]);
      const firstFailed = job.failedSegments.has(0);
      const secondReady = !needSecond || Boolean(job.partBuffers[1]) || job.failedSegments.has(1);

      if (firstFailed && job.hasMap) {
        cleanup();
        if (!res.headersSent) {
          res.status(502).json({ error: 'Не удалось загрузить начало аудиопотока' });
        }
        return;
      }

      if (!job.finished && !(firstReady && secondReady) && !(!job.hasMap && firstFailed)) {
        return;
      }

      headersSentLocal = true;
      res.status(200);
      res.setHeader('Content-Type', job.mime);
      res.setHeader('Accept-Ranges', 'none');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.setHeader('X-Accel-Buffering', 'no');
    }

    while (nextToWrite < job.segmentCount) {
      const segBuf = job.partBuffers[nextToWrite];
      if (segBuf) {
        const canContinue = res.write(segBuf);
        nextToWrite++;
        if (!canContinue) {
          waitingDrain = true;
          res.once('drain', () => {
            waitingDrain = false;
            onProgress();
          });
          return;
        }
        continue;
      }
      if (job.failedSegments.has(nextToWrite)) {
        if (job.hasMap) {
          cleanup();
          if (!res.writableEnded) {
            res.end();
          }
          return;
        }
        nextToWrite++;
        continue;
      }
      break;
    }

    if (nextToWrite >= job.segmentCount || job.finished) {
      while (nextToWrite < job.segmentCount) {
        const segBuf = job.partBuffers[nextToWrite];
        if (segBuf) res.write(segBuf);
        else if (job.hasMap) break;
        nextToWrite++;
      }
      cleanup();
      if (!res.writableEnded) {
        res.end();
      }
    }
  };

  const onProgress = () => {
    try {
      tryDrain();
    } catch {
      cleanup();
      if (!res.writableEnded) {
        try {
          res.end();
        } catch {
          // Ignore
        }
      }
    }
  };

  res.on('close', cleanup);
  res.on('error', cleanup);
  job.listeners.add(onProgress);
  onProgress();
}

app.get('/api/stream-sc/:scId', async (req, res) => {
  const scId = String(req.params.scId || '').trim();
  if (!/^\d{3,20}$/.test(scId)) {
    res.status(400).json({ error: 'Invalid track ID' });
    return;
  }

  if (req.query?.warm === '1') {
    const cached = getBoundedAudioCache(scAudioBufferCache, scId, 20 * 60 * 1000);
    if (cached) {
      res.status(200).json({ ok: true, cached: true });
      return;
    }
    void warmScTrackId(scId, true);
    res.status(202).json({ ok: true, warming: true });
    return;
  }

  try {
    const desc = await resolveScPlaybackDescriptor(scId);
    if (desc.kind === 'cached') {
      sendBufferWithRange(req, res, desc.buf, desc.mime);
      return;
    }
    if (desc.kind === 'redirect') {
      res.redirect(307, desc.redirectUrl);
      return;
    }
    if (desc.kind === 'error') {
      res.status(desc.status).json({ error: desc.error });
      return;
    }
    if (desc.kind === 'progressive') {
      const rangeHeader = typeof req.headers.range === 'string' ? req.headers.range.trim() : '';
      const upstreamHeaders: Record<string, string> = {};
      if (rangeHeader) {
        upstreamHeaders.Range = rangeHeader;
      }
      const { signal, clearConnectTimer } = createConnectSignal(7500);
      const upResp = await fetch(desc.cdnUrl, { headers: upstreamHeaders, signal }).catch(() => null);
      clearConnectTimer();
      if (!upResp || (!upResp.ok && upResp.status !== 206)) {
        res.status(502).json({ error: 'Ошибка загрузки аудиопотока' });
        return;
      }

      const contentType = upResp.headers.get('content-type') || 'audio/mpeg';
      const cl = upResp.headers.get('content-length');
      const cr = upResp.headers.get('content-range');
      res.status(upResp.status);
      res.setHeader('Content-Type', contentType);
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.setHeader('X-Accel-Buffering', 'no');
      if (cl) res.setHeader('Content-Length', cl);
      if (cr) res.setHeader('Content-Range', cr);

      if (!upResp.body) {
        res.end();
        return;
      }

      const shouldCache = !rangeHeader || /^bytes=0-$/i.test(rangeHeader);
      if (!shouldCache && !getBoundedAudioCache(scAudioBufferCache, scId, 20 * 60 * 1000)) {
        void warmScTrackId(scId);
      }
      const chunks: Buffer[] = [];
      let totalCollected = 0;
      const reader = upResp.body.getReader();
      let clientClosed = false;
      res.on('close', () => {
        clientClosed = true;
        void reader.cancel().catch(() => {});
      });

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value && value.length > 0) {
          const chunkBuf = Buffer.from(value);
          if (!clientClosed && !res.writableEnded) {
            res.write(chunkBuf);
          }
          if (shouldCache && totalCollected <= 24 * 1024 * 1024) {
            chunks.push(chunkBuf);
            totalCollected += chunkBuf.length;
          }
        }
      }
      if (!clientClosed && !res.writableEnded) {
        res.end();
      }
      if (shouldCache && !clientClosed && chunks.length > 0 && totalCollected <= 24 * 1024 * 1024) {
        setBoundedAudioCache(
          scAudioBufferCache,
          scId,
          Buffer.concat(chunks),
          contentType,
          isVercel ? 24 : 36,
          isVercel ? 100 * 1024 * 1024 : 150 * 1024 * 1024
        );
      }
      return;
    }

    if (desc.kind !== 'hls_job') {
      res.status(502).json({ error: 'Поток трека недоступен' });
      return;
    }

    const rangeHeader = typeof req.headers.range === 'string' ? req.headers.range.trim() : '';
    const isInitialFullStream = !rangeHeader || /^bytes=0-$/i.test(rangeHeader);
    if (isInitialFullStream) {
      streamScHlsJobLive(req, res, desc.job);
      return;
    }

    // For byte-range probes (bytes=0-1 on iOS Safari) and mid-track seeking, serve from assembled buffer with HTTP 206.
    const assembled = await desc.job.donePromise;
    if (!assembled) {
      if (!res.headersSent) {
        res.status(502).json({ error: 'Не удалось загрузить аудиопоток' });
      }
      return;
    }
    sendBufferWithRange(req, res, assembled.buf, assembled.mime);
  } catch {
    if (!res.headersSent) {
      res.status(502).json({ error: 'Ошибка загрузки аудиопотока' });
    } else if (!res.writableEnded) {
      res.end();
    }
  }
});

// Native Apple HLS playlist proxy for iOS Safari / Telegram iOS WebView (sub-400ms cold start)
app.get('/api/stream-sc-hls/:scId.m3u8', async (req, res) => {
  const scId = String(req.params.scId || '').trim();
  if (!/^\d{3,20}$/.test(scId)) {
    res.status(400).json({ error: 'Invalid track ID' });
    return;
  }

  const strictManifest = req.query?.strict === '1';

  try {
    const existingMeta = scHlsMetaCache.get(scId);
    if (strictManifest && existingMeta && Date.now() - existingMeta.cachedAt < 4 * 60 * 1000) {
      res.status(200);
      res.setHeader('Content-Type', 'application/vnd.apple.mpegurl');
      res.setHeader('Cache-Control', 'public, max-age=180');
      res.setHeader('X-Accel-Buffering', 'no');
      res.send(existingMeta.rewrittenM3u8);
      return;
    }

    const desc = await resolveScPlaybackDescriptor(scId, false);
    if (desc.kind === 'cached' || desc.kind === 'progressive') {
      if (strictManifest) {
        res.status(415).json({ fallbackUrl: `/api/stream-sc/${scId}` });
        return;
      }
      res.redirect(307, `/api/stream-sc/${scId}`);
      return;
    }
    if (desc.kind === 'redirect') {
      if (strictManifest) {
        res.status(415).json({ fallbackUrl: desc.redirectUrl });
        return;
      }
      res.redirect(307, desc.redirectUrl);
      return;
    }
    if (desc.kind === 'error') {
      res.status(desc.status).json({ error: desc.error });
      return;
    }

    const meta =
      desc.kind === 'hls_meta'
        ? desc.meta
        : scHlsMetaCache.get(scId);
    if (!meta) {
      if (strictManifest) {
        res.status(415).json({ fallbackUrl: `/api/stream-sc/${scId}` });
        return;
      }
      res.redirect(307, `/api/stream-sc/${scId}`);
      return;
    }

    res.status(200);
    res.setHeader('Content-Type', 'application/vnd.apple.mpegurl');
    res.setHeader('Cache-Control', 'public, max-age=180');
    res.setHeader('X-Accel-Buffering', 'no');
    res.send(meta.rewrittenM3u8);
  } catch {
    if (!res.headersSent) {
      res.status(502).json({ error: 'Ошибка загрузки HLS плейлиста' });
    }
  }
});

app.get('/api/sc-hls-seg/:scId/:segIdx', async (req, res) => {
  const scId = String(req.params.scId || '').trim();
  const segIdx = Number.parseInt(String(req.params.segIdx || ''), 10);
  if (!/^\d{3,20}$/.test(scId) || !Number.isFinite(segIdx) || segIdx < 0 || segIdx > 2000) {
    res.status(400).json({ error: 'Invalid segment request' });
    return;
  }

  try {
    let meta = scHlsMetaCache.get(scId);
    if (!meta || Date.now() - meta.cachedAt >= 4 * 60 * 1000) {
      await resolveScPlaybackDescriptor(scId, false, true);
      meta = scHlsMetaCache.get(scId);
    }
    if (!meta || !meta.segmentUrls[segIdx]) {
      res.status(404).json({ error: 'Segment not found' });
      return;
    }

    const key = `${scId}:${segIdx}`;
    const segMime = meta.mime === 'audio/mp4' ? 'audio/mp4' : meta.mime;
    const inMem = scHlsSegCache.get(key);
    if (inMem) {
      sendBufferWithRange(req, res, inMem.buf, segMime);
      return;
    }

    const activeJob = scInFlightJobs.get(scId);
    if (activeJob) {
      const existingPart = activeJob.partBuffers[segIdx];
      if (existingPart) {
        setBoundedHlsSegCache(key, existingPart, segMime);
        sendBufferWithRange(req, res, existingPart, segMime);
        return;
      }
      if (!activeJob.finished && !activeJob.failedSegments.has(segIdx)) {
        const waitedBuf = await new Promise<Buffer | null>((resolve) => {
          const timer = setTimeout(() => {
            activeJob.listeners.delete(onUpdate);
            resolve(null);
          }, 4000);
          const onUpdate = () => {
            const b = activeJob.partBuffers[segIdx];
            if (b) {
              clearTimeout(timer);
              activeJob.listeners.delete(onUpdate);
              resolve(b);
            } else if (activeJob.finished || activeJob.failedSegments.has(segIdx)) {
              clearTimeout(timer);
              activeJob.listeners.delete(onUpdate);
              resolve(null);
            }
          };
          activeJob.listeners.add(onUpdate);
        });
        if (waitedBuf) {
          setBoundedHlsSegCache(key, waitedBuf, segMime);
          sendBufferWithRange(req, res, waitedBuf, segMime);
          return;
        }
      }
    }

    // Speculatively warm the next 2 segments via deduplicated cache so playback never stalls
    for (let look = 1; look <= 2; look++) {
      const nextIdx = segIdx + look;
      if (nextIdx < meta.segmentUrls.length) {
        const nextUrl = meta.segmentUrls[nextIdx];
        if (!scHlsSegCache.has(`${scId}:${nextIdx}`)) {
          void fetchAndCacheScHlsSegment(scId, nextIdx, nextUrl, segMime, 2).catch(() => {});
        }
      }
    }

    let buf = await fetchAndCacheScHlsSegment(scId, segIdx, meta.segmentUrls[segIdx], segMime, 3);
    if (!buf) {
      // Refresh HLS manifest once in case SoundCloud CDN signed segment URLs expired
      scHlsMetaCache.delete(scId);
      await resolveScPlaybackDescriptor(scId, false, true);
      const freshMeta = scHlsMetaCache.get(scId);
      if (freshMeta?.segmentUrls[segIdx]) {
        buf = await fetchAndCacheScHlsSegment(scId, segIdx, freshMeta.segmentUrls[segIdx], segMime, 2);
      }
    }
    if (!buf) {
      res.status(502).json({ error: 'Segment fetch failed' });
      return;
    }
    sendBufferWithRange(req, res, buf, segMime);
  } catch {
    if (!res.headersSent) {
      res.status(502).json({ error: 'Segment proxy error' });
    }
  }
});

app.post('/api/warm-tracks', (req, res) => {
  const ids: string[] = Array.isArray(req.body?.ids)
    ? req.body.ids
        .filter((s: unknown): s is string => typeof s === 'string')
        .slice(0, 6)
    : [];
  ids.forEach((raw, idx) => {
    const m = raw.match(/^(?:sc_)?(\d{3,20})$/);
    if (m?.[1]) {
      void warmScTrackId(m[1], idx > 0);
    }
  });
  res.status(202).json({ ok: true, count: ids.length });
});

app.get('/api/stream-audius/:trackId', async (req, res) => {
  const trackId = String(req.params.trackId || '').trim();
  if (!/^[a-zA-Z0-9_-]{3,40}$/.test(trackId)) {
    res.status(400).json({ error: 'Invalid Audius ID' });
    return;
  }

  const cached = getBoundedAudioCache(audiusBufferCache, trackId, 15 * 60 * 1000);
  if (cached) {
    if (req.query?.warm === '1') {
      res.status(200).json({ ok: true, cached: true });
      return;
    }
    sendBufferWithRange(req, res, cached.buf, cached.mime);
    return;
  }

  if (req.query?.warm === '1') {
    const { signal, clearConnectTimer } = createConnectSignal(6500);
    void fetch(`https://discoveryprovider.audius.co/v1/tracks/${encodeURIComponent(trackId)}/stream?app_name=monq`, {
      signal,
    })
      .then(async (up) => {
        clearConnectTimer();
        if (!up.ok) return;
        const buf = Buffer.from(await up.arrayBuffer());
        setBoundedAudioCache(
          audiusBufferCache,
          trackId,
          buf,
          up.headers.get('content-type') || 'audio/mpeg',
          10,
          40 * 1024 * 1024
        );
      })
      .catch(() => {
        clearConnectTimer();
      });
    res.status(202).json({ ok: true, warming: true });
    return;
  }

  try {
    const rangeHeader = typeof req.headers.range === 'string' ? req.headers.range.trim() : '';
    const upstreamHeaders: Record<string, string> = {};
    if (rangeHeader) {
      upstreamHeaders.Range = rangeHeader;
    }
    const { signal, clearConnectTimer } = createConnectSignal(7000);
    const upstream = await fetch(
      `https://discoveryprovider.audius.co/v1/tracks/${encodeURIComponent(trackId)}/stream?app_name=monq`,
      { headers: upstreamHeaders, signal }
    ).catch(() => null);
    clearConnectTimer();
    if (!upstream || (!upstream.ok && upstream.status !== 206)) {
      res.status(502).json({ error: 'Audius поток недоступен' });
      return;
    }
    const mime = upstream.headers.get('content-type') || 'audio/mpeg';
    res.status(upstream.status);
    res.setHeader('Content-Type', mime);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    const cl = upstream.headers.get('content-length');
    const cr = upstream.headers.get('content-range');
    if (cl) res.setHeader('Content-Length', cl);
    if (cr) res.setHeader('Content-Range', cr);

    if (upstream.body) {
      const shouldCache = !rangeHeader || /^bytes=0-$/i.test(rangeHeader);
      const chunks: Buffer[] = [];
      let totalBytes = 0;
      const reader = upstream.body.getReader();
      let clientClosed = false;
      res.on('close', () => {
        clientClosed = true;
        void reader.cancel().catch(() => {});
      });
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value && value.length > 0) {
          const buf = Buffer.from(value);
          if (!clientClosed && !res.writableEnded) res.write(buf);
          if (shouldCache && totalBytes <= 18 * 1024 * 1024) {
            chunks.push(buf);
            totalBytes += buf.length;
          }
        }
      }
      if (shouldCache && !clientClosed && chunks.length > 0 && totalBytes <= 18 * 1024 * 1024) {
        setBoundedAudioCache(audiusBufferCache, trackId, Buffer.concat(chunks), mime, 10, 40 * 1024 * 1024);
      }
    }
    if (!res.writableEnded) res.end();
  } catch {
    if (!res.headersSent) res.status(502).json({ error: 'Ошибка проксирования Audius' });
  }
});

app.get('/api/stream-external', async (req, res) => {
  const rawUrl = typeof req.query?.url === 'string' ? req.query.url : '';
  if (!rawUrl || !isAllowedExternalAudioUrl(rawUrl)) {
    res.status(400).json({ error: 'Недопустимый источник аудиопотока' });
    return;
  }
  if (req.query?.warm === '1') {
    res.status(202).json({ ok: true, warming: true });
    return;
  }
  try {
    const headers: Record<string, string> = {};
    if (typeof req.headers.range === 'string') {
      headers.Range = req.headers.range;
    }
    const { signal, clearConnectTimer } = createConnectSignal(8000);
    const upstream = await fetch(rawUrl, { headers, signal }).catch(() => null);
    clearConnectTimer();
    if (!upstream || (!upstream.ok && upstream.status !== 206)) {
      res.status(502).json({ error: 'Удалённый аудиопоток недоступен' });
      return;
    }
    const contentType = upstream.headers.get('content-type') || 'audio/mpeg';
    const contentLength = upstream.headers.get('content-length');
    const contentRange = upstream.headers.get('content-range');
    res.status(upstream.status);
    res.setHeader('Content-Type', contentType);
    res.setHeader('Accept-Ranges', 'bytes');
    if (contentLength) res.setHeader('Content-Length', contentLength);
    if (contentRange) res.setHeader('Content-Range', contentRange);

    if (!upstream.body) {
      res.end();
      return;
    }
    const reader = upstream.body.getReader();
    let clientClosed = false;
    res.on('close', () => {
      clientClosed = true;
      void reader.cancel().catch(() => {});
    });
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        if (!clientClosed && !res.writableEnded) res.end();
        break;
      }
      if (value && !clientClosed && !res.writableEnded) res.write(Buffer.from(value));
    }
  } catch {
    if (!res.headersSent) {
      res.status(502).json({ error: 'Ошибка проксирования аудиопотока' });
    } else if (!res.writableEnded) {
      res.end();
    }
  }
});

let ytdlBlockedUntil = 0;

async function resolveYoutubeFallbackAudioUrl(videoId: string): Promise<string | null> {
  const cached = ytFallbackCache.get(videoId);
  if (cached && Date.now() - cached.cachedAt < 12 * 3600 * 1000) {
    return cached.audioUrl;
  }
  try {
    const oeResp = await fetch(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}&format=json`,
      { signal: AbortSignal.timeout(2500) }
    );
    if (!oeResp.ok) return null;
    const oe = (await oeResp.json()) as { title?: string; author_name?: string };
    if (!oe.title) return null;
    const cleanQuery = `${oe.author_name || ''} ${oe.title}`.replace(/\s+/g, ' ').trim();
    const [scMatches, auMatches] = await Promise.all([
      searchSoundCloudTracks(cleanQuery, 3),
      searchAudiusTracks(cleanQuery, 2),
    ]);
    const fallback = scMatches[0] || auMatches[0];
    if (fallback?.audioUrl) {
      if (ytFallbackCache.size >= 400) {
        const oldest = ytFallbackCache.keys().next().value;
        if (oldest) ytFallbackCache.delete(oldest);
      }
      ytFallbackCache.set(videoId, { audioUrl: fallback.audioUrl, cachedAt: Date.now() });
      return fallback.audioUrl;
    }
  } catch {
    // Non-fatal
  }
  return null;
}

app.get('/api/stream-youtube/:videoId', async (req, res) => {
  const videoId = String(req.params.videoId || '');
  if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
    res.status(400).json({ error: 'Invalid video ID' });
    return;
  }

  const cachedFallback = ytFallbackCache.get(videoId);
  if (cachedFallback && Date.now() - cachedFallback.cachedAt < 12 * 3600 * 1000) {
    if (req.query?.warm === '1') {
      if (cachedFallback.audioUrl.startsWith('/api/stream-sc/')) {
        void warmScTrackId(cachedFallback.audioUrl.slice('/api/stream-sc/'.length));
      }
      res.status(202).json({ ok: true, warming: true });
      return;
    }
    res.redirect(307, cachedFallback.audioUrl);
    return;
  }

  if (req.query?.warm === '1') {
    void resolveYoutubeFallbackAudioUrl(videoId).then((url) => {
      if (url?.startsWith('/api/stream-sc/')) {
        void warmScTrackId(url.slice('/api/stream-sc/'.length));
      }
    });
    res.status(202).json({ ok: true, warming: true });
    return;
  }

  const cached = findCachedYouTubeFile(videoId);
  if (cached) {
    const resolved = path.resolve(uploadsDir, cached);
    res.sendFile(resolved);
    return;
  }

  if (Date.now() > ytdlBlockedUntil) {
    try {
      const canonicalUrl = `https://www.youtube.com/watch?v=${videoId}`;
      const { ytdl, chooseFormat } = await getYtdlClient();
      const info = await Promise.race([
        ytdl.getInfo(canonicalUrl),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), 1500)),
      ]);
      const format = chooseFormat(info.formats, {
        quality: 'highestaudio',
        filter: { hasAudio: true, hasVideo: false },
      });
      if (format && format.url) {
        res.setHeader('Content-Type', format.mimeType?.split(';')[0] || 'audio/webm');
        const stream = ytdl.download(info, { format });
        stream.on('error', () => {
          if (!res.headersSent) {
            res.status(502).json({ error: 'Ошибка потоковой передачи YouTube' });
          } else {
            res.end();
          }
        });
        stream.pipe(res);
        return;
      }
    } catch {
      // Cloud IP bot-check cooldown: skip ytdl for 10 min
      ytdlBlockedUntil = Date.now() + 10 * 60 * 1000;
    }
  }

  const fallbackAudioUrl = await resolveYoutubeFallbackAudioUrl(videoId);
  if (fallbackAudioUrl) {
    res.redirect(307, fallbackAudioUrl);
    return;
  }

  if (!res.headersSent) {
    res.status(502).json({ error: 'Аудиопоток недоступен' });
  }
});

// --- Telegram Stars (199 XTR) Invoices & Subscription Ledger ---
interface StarsInvoice {
  invoiceId: string;
  uid: string;
  telegramHandle: string;
  telegramId?: string;
  referredByUid?: string;
  amountStars: number;
  currency: 'XTR';
  invoiceUrl: string;
  status: 'pending' | 'paid' | 'expired';
  txHash?: string;
  createdAt: number;
  expiresAt: number;
}

const starsInvoicesStorePath = path.resolve(uploadsDir, 'monq_stars_invoices.json');
const starsInvoices = new Map<string, StarsInvoice>();
const claimedTxHashes = new Set<string>();
const tgUserChatIds = new Map<string, number>();

function loadStarsInvoicesStore() {
  try {
    if (
      starsInvoicesStorePath.startsWith(uploadsDir + path.sep) &&
      fs.existsSync(starsInvoicesStorePath)
    ) {
      const parsed = JSON.parse(fs.readFileSync(starsInvoicesStorePath, 'utf-8')) as {
        invoices?: StarsInvoice[];
        claimedTxHashes?: string[];
      };
      const cutoff = Date.now() - 72 * 60 * 60 * 1000;
      if (Array.isArray(parsed?.invoices)) {
        for (const inv of parsed.invoices) {
          if (
            inv &&
            typeof inv.invoiceId === 'string' &&
            typeof inv.uid === 'string' &&
            (inv.status === 'paid' || Number(inv.createdAt || 0) >= cutoff)
          ) {
            starsInvoices.set(inv.invoiceId, inv);
            if (inv.txHash) claimedTxHashes.add(inv.txHash);
          }
        }
      }
      if (Array.isArray(parsed?.claimedTxHashes)) {
        for (const tx of parsed.claimedTxHashes) {
          if (typeof tx === 'string' && tx.length >= 6) {
            claimedTxHashes.add(tx);
          }
        }
      }
    }
  } catch {
    // Non-fatal
  }
}

function saveStarsInvoicesStore() {
  try {
    if (!starsInvoicesStorePath.startsWith(uploadsDir + path.sep)) return;
    const cutoff = Date.now() - 72 * 60 * 60 * 1000;
    const invoicesToSave: StarsInvoice[] = [];
    for (const inv of starsInvoices.values()) {
      if (inv.status === 'paid' || inv.createdAt >= cutoff) {
        invoicesToSave.push(inv);
      }
    }
    const payload = {
      invoices: invoicesToSave.slice(-500),
      claimedTxHashes: Array.from(claimedTxHashes).slice(-1000),
    };
    fs.writeFileSync(starsInvoicesStorePath, JSON.stringify(payload), 'utf-8');
  } catch {
    // Non-fatal
  }
}

loadStarsInvoicesStore();

// --- Platega (199 RUB / 30 Days) & Platega Test Invoices ---
interface PlategaInvoice {
  invoiceId: string;
  plategaTxId?: string;
  uid: string;
  telegramHandle: string;
  telegramId?: string;
  referredByUid?: string;
  amountRub: number;
  currency: 'RUB';
  method: 'sbp' | 'card';
  mode: 'live' | 'test';
  paymentUrl: string;
  status: 'pending' | 'paid' | 'expired' | 'cancelled';
  txHash?: string;
  createdAt: number;
  expiresAt: number;
}

const plategaInvoicesStorePath = path.resolve(uploadsDir, 'monq_platega_invoices.json');
const plategaInvoices = new Map<string, PlategaInvoice>();

function loadPlategaInvoicesStore() {
  try {
    if (
      plategaInvoicesStorePath.startsWith(uploadsDir + path.sep) &&
      fs.existsSync(plategaInvoicesStorePath)
    ) {
      const parsed = JSON.parse(fs.readFileSync(plategaInvoicesStorePath, 'utf-8')) as {
        invoices?: PlategaInvoice[];
      };
      const cutoff = Date.now() - 72 * 60 * 60 * 1000;
      if (Array.isArray(parsed?.invoices)) {
        for (const inv of parsed.invoices) {
          if (
            inv &&
            typeof inv.invoiceId === 'string' &&
            typeof inv.uid === 'string' &&
            (inv.status === 'paid' || Number(inv.createdAt || 0) >= cutoff)
          ) {
            plategaInvoices.set(inv.invoiceId, inv);
            if (inv.txHash) claimedTxHashes.add(inv.txHash);
          }
        }
      }
    }
  } catch {
    // Non-fatal
  }
}

function savePlategaInvoicesStore() {
  try {
    if (!plategaInvoicesStorePath.startsWith(uploadsDir + path.sep)) return;
    const cutoff = Date.now() - 72 * 60 * 60 * 1000;
    const list: PlategaInvoice[] = [];
    for (const inv of plategaInvoices.values()) {
      if (inv.status === 'paid' || inv.createdAt >= cutoff) {
        list.push(inv);
      }
    }
    fs.writeFileSync(
      plategaInvoicesStorePath,
      JSON.stringify({ invoices: list.slice(-500) }),
      'utf-8'
    );
  } catch {
    // Non-fatal
  }
}

loadPlategaInvoicesStore();

// --- Referral Bonus Ledger (+3 Days Monq Plus per Paid Invite) ---
interface ReferralAccountRecord {
  uid: string;
  bonusPlusUntil: number;
  referralCreditsCount: number;
  creditedInvitees: string[];
  updatedAt: number;
}

const referralsStorePath = path.resolve(uploadsDir, 'monq_referrals.json');
const referralsMap = new Map<string, ReferralAccountRecord>();

function loadReferralsStore() {
  try {
    if (
      referralsStorePath.startsWith(uploadsDir + path.sep) &&
      fs.existsSync(referralsStorePath)
    ) {
      const raw = JSON.parse(fs.readFileSync(referralsStorePath, 'utf-8')) as Record<
        string,
        ReferralAccountRecord
      >;
      if (raw && typeof raw === 'object') {
        for (const [k, v] of Object.entries(raw)) {
          if (v && typeof v.bonusPlusUntil === 'number') {
            referralsMap.set(k, v);
          }
        }
      }
    }
  } catch {
    // Non-fatal
  }
}

function saveReferralsStore() {
  try {
    if (!referralsStorePath.startsWith(uploadsDir + path.sep)) return;
    const obj: Record<string, ReferralAccountRecord> = {};
    referralsMap.forEach((v, k) => {
      obj[k] = v;
    });
    fs.writeFileSync(referralsStorePath, JSON.stringify(obj), 'utf-8');
  } catch {
    // Non-fatal
  }
}

loadReferralsStore();

// --- Telegram Bot API State, Auto-Link Registry & 7-Day Trial Store ---
let botUsername = '';
let botFirstName = 'Monq';
let botActive = false;
let botSupportsInline = false;

interface SharedTrackRecord {
  token: string;
  track: Record<string, unknown>;
  createdAt: number;
}

const sharesStorePath = path.join(uploadsDir, 'monq_shares.json');
const sharesMap = new Map<string, SharedTrackRecord>();

function loadSharesStore() {
  try {
    if (!fs.existsSync(sharesStorePath)) return;
    const raw = JSON.parse(fs.readFileSync(sharesStorePath, 'utf-8')) as Record<string, SharedTrackRecord>;
    if (raw && typeof raw === 'object') {
      for (const [k, v] of Object.entries(raw)) {
        if (v && v.track && typeof v.token === 'string') {
          sharesMap.set(k, v);
        }
      }
    }
  } catch {
    // Non-fatal
  }
}

let sharesFlushTimer: ReturnType<typeof setTimeout> | null = null;
function scheduleSaveSharesStore() {
  if (sharesFlushTimer) return;
  sharesFlushTimer = setTimeout(() => {
    sharesFlushTimer = null;
    try {
      if (!sharesStorePath.startsWith(uploadsDir + path.sep)) return;
      const obj: Record<string, SharedTrackRecord> = {};
      sharesMap.forEach((v, k) => {
        obj[k] = v;
      });
      fs.writeFileSync(sharesStorePath, JSON.stringify(obj), 'utf-8');
    } catch {
      // Non-fatal
    }
  }, 150);
}

loadSharesStore();

function escapeTgHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function buildShareTokenForTrack(track: Record<string, unknown>): string {
  const id = typeof track.id === 'string' ? track.id.trim() : '';
  const scMatch = id.match(/^sc_(\d{3,20})$/);
  if (scMatch?.[1]) {
    return `sc_${scMatch[1]}`;
  }
  const audioUrl = typeof track.audioUrl === 'string' ? track.audioUrl.trim() : '';
  const urlScMatch = audioUrl.match(/\/api\/stream-sc\/(\d{3,20})/);
  if (urlScMatch?.[1]) {
    return `sc_${urlScMatch[1]}`;
  }
  const digest = crypto.createHash('sha1').update(`${id}:${audioUrl}`).digest('hex').slice(0, 12);
  return `s_${digest}`;
}

async function resolveSharedTrackByToken(rawToken: string): Promise<Record<string, unknown> | null> {
  const token = rawToken.replace(/^trk_/, '').trim();
  if (!token || !/^[a-zA-Z0-9_-]{3,56}$/.test(token)) return null;

  const stored = sharesMap.get(token);
  if (stored?.track) {
    const audioUrl = typeof stored.track.audioUrl === 'string' ? stored.track.audioUrl : '';
    const scWarmMatch = audioUrl.match(/\/api\/stream-sc\/(\d{3,20})/);
    if (scWarmMatch?.[1]) {
      void warmScTrackId(scWarmMatch[1]);
    }
    return stored.track;
  }

  const scMatch = token.match(/^sc_(\d{3,20})$/);
  if (scMatch?.[1]) {
    const scId = scMatch[1];
    void warmScTrackId(scId);
    let item = scTrackMetaCache.get(scId)?.item;
    if (!item) {
      const cid = await ensureSoundCloudClientId();
      if (cid) {
        const resp = await fetch(
          `https://api-v2.soundcloud.com/tracks?ids=${encodeURIComponent(scId)}&client_id=${encodeURIComponent(cid)}`,
          { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(3500) }
        ).catch(() => null);
        if (resp?.ok) {
          const arr = (await resp.json().catch(() => null)) as ScApiTrackItem[] | null;
          if (Array.isArray(arr) && arr[0]) {
            item = arr[0];
            scTrackMetaCache.set(scId, { item, cachedAt: Date.now() });
          }
        }
      }
    }
    if (item && item.title) {
      const title = decodeHtmlEntities(String(item.title)).slice(0, 140);
      const artist = decodeHtmlEntities(String(item.user?.username || 'SoundCloud')).slice(0, 140);
      const inferred = inferGenreFromTitle(`${artist} ${title}`);
      const ms = item.full_duration || item.duration || 180_000;
      const trackObj: Record<string, unknown> = {
        id: `sc_${scId}`,
        ownerUid: 'global_search',
        creatorTelegram: 'SoundCloud',
        title,
        artist,
        genre: inferred.genre,
        mood: inferred.mood,
        bpm: inferred.bpm,
        durationSec: Math.max(30, Math.min(300, Math.round(ms / 1000))),
        coverUrl: upgradeScArtworkUrl(item.artwork_url) || upgradeScArtworkUrl(item.user?.avatar_url) || `${PUBLIC_APP_URL}/pwa-512x512.png`,
        audioUrl: `/api/stream-sc/${scId}`,
        sourceType: 'soundcloud',
        isPublic: false,
        playsCount: 0,
      };
      sharesMap.set(token, { token, track: trackObj, createdAt: Date.now() });
      scheduleSaveSharesStore();
      return trackObj;
    }
  }
  return null;
}

interface StoredTelegramAccount {
  telegramId: string;
  username?: string;
  firstName?: string;
  lastName?: string;
  photoUrl?: string;
  linkedUid?: string;
  firstSeenAt: number;
  subscriptionActive: boolean;
  paidPlusUntil?: number;
  lifetimePlus?: boolean;
}

interface PromoOwnerRecord {
  subject: string;
  txHash: string;
  redeemedAt: number;
}

const tgAccountsStorePath = path.resolve(uploadsDir, 'monq_tg_accounts.json');
const tgAccountsMap = new Map<string, StoredTelegramAccount>();
const promoOwnersStorePath = path.resolve(uploadsDir, 'monq_promo_owners.json');
const promoOwnersMap = new Map<string, PromoOwnerRecord>();

function loadPromoOwnersStore() {
  try {
    if (
      promoOwnersStorePath.startsWith(uploadsDir + path.sep) &&
      fs.existsSync(promoOwnersStorePath)
    ) {
      const raw = JSON.parse(fs.readFileSync(promoOwnersStorePath, 'utf-8')) as Record<
        string,
        PromoOwnerRecord
      >;
      if (raw && typeof raw === 'object') {
        for (const [k, v] of Object.entries(raw)) {
          if (v && typeof v.txHash === 'string') {
            promoOwnersMap.set(k, v);
          }
        }
      }
    }
  } catch {
    // Non-fatal
  }
}

function savePromoOwnersStore() {
  try {
    if (!promoOwnersStorePath.startsWith(uploadsDir + path.sep)) return;
    const obj: Record<string, PromoOwnerRecord> = {};
    promoOwnersMap.forEach((v, k) => {
      obj[k] = v;
    });
    fs.writeFileSync(promoOwnersStorePath, JSON.stringify(obj), 'utf-8');
  } catch {
    // Non-fatal
  }
}

loadPromoOwnersStore();

function loadTelegramAccountsStore() {
  try {
    if (
      tgAccountsStorePath.startsWith(uploadsDir + path.sep) &&
      fs.existsSync(tgAccountsStorePath)
    ) {
      const raw = JSON.parse(fs.readFileSync(tgAccountsStorePath, 'utf-8')) as Record<
        string,
        StoredTelegramAccount
      >;
      let dirty = false;
      const now = Date.now();
      if (raw && typeof raw === 'object') {
        for (const [key, val] of Object.entries(raw)) {
          if (val && typeof val.firstSeenAt === 'number') {
            const tgUid = `tg_${val.telegramId}`;
            const hasPromo = Boolean(
              val.lifetimePlus ||
                promoOwnersMap.has(tgUid) ||
                promoOwnersMap.has(String(val.telegramId)) ||
                (val.linkedUid && promoOwnersMap.has(val.linkedUid))
            );
            const paidUntil = Number(val.paidPlusUntil || 0);
            const isPaidValid = paidUntil > now;
            const computedActive = hasPromo || isPaidValid;
            // Clear legacy leaked subscriptionActive: true when neither lifetimePlus nor paidPlusUntil exists
            if (Boolean(val.subscriptionActive) !== computedActive) {
              val.subscriptionActive = computedActive;
              dirty = true;
            }
            if (hasPromo && !val.lifetimePlus) {
              val.lifetimePlus = true;
              dirty = true;
            }
            tgAccountsMap.set(key, val);
          }
        }
      }
      if (dirty) {
        saveTelegramAccountsStore();
      }
    }
  } catch {
    // Non-fatal: start fresh if store unreadable
  }
}

function saveTelegramAccountsStore() {
  try {
    if (!tgAccountsStorePath.startsWith(uploadsDir + path.sep)) return;
    const obj: Record<string, StoredTelegramAccount> = {};
    tgAccountsMap.forEach((v, k) => {
      obj[k] = v;
    });
    fs.writeFileSync(tgAccountsStorePath, JSON.stringify(obj), 'utf-8');
  } catch {
    // Non-fatal
  }
}

function upsertTelegramAccount(input: {
  telegramId: string | number;
  username?: string;
  firstName?: string;
  lastName?: string;
  photoUrl?: string;
  linkedUid?: string;
  subscriptionActive?: boolean;
  paidPlusUntil?: number;
  lifetimePlus?: boolean;
}): StoredTelegramAccount {
  const idStr = String(input.telegramId).trim().slice(0, 64);
  const existing = tgAccountsMap.get(idStr);
  const cleanIncomingUid =
    typeof input.linkedUid === 'string' && /^[a-zA-Z0-9_-]{3,128}$/.test(input.linkedUid.trim())
      ? input.linkedUid.trim()
      : undefined;
  // Once linkedUid is set, keep it permanently immutable
  const permanentUid = existing?.linkedUid || cleanIncomingUid;
  const now = Date.now();
  const nextPaidUntil = Math.max(Number(existing?.paidPlusUntil || 0), Number(input.paidPlusUntil || 0));
  const nextLifetime = Boolean(
    existing?.lifetimePlus ||
      input.lifetimePlus ||
      promoOwnersMap.has(`tg_${idStr}`) ||
      promoOwnersMap.has(idStr) ||
      (permanentUid && promoOwnersMap.has(permanentUid))
  );
  const nextActive = Boolean(nextLifetime || nextPaidUntil > now);
  const next: StoredTelegramAccount = {
    telegramId: idStr,
    username: input.username ?? existing?.username,
    firstName: input.firstName ?? existing?.firstName,
    lastName: input.lastName ?? existing?.lastName,
    photoUrl: input.photoUrl ?? existing?.photoUrl,
    ...(permanentUid ? { linkedUid: permanentUid } : {}),
    firstSeenAt: existing?.firstSeenAt ?? now,
    subscriptionActive: nextActive,
    ...(nextPaidUntil > 0 ? { paidPlusUntil: nextPaidUntil } : {}),
    ...(nextLifetime ? { lifetimePlus: true } : {}),
  };
  tgAccountsMap.set(idStr, next);
  saveTelegramAccountsStore();
  return next;
}

function isPromoCodeValid(rawCode: string): boolean {
  const cleanSecret = PROMO_SECRET.trim().toLowerCase();
  const cleanInput = rawCode.trim().toLowerCase();
  if (!cleanSecret || !cleanInput) return false;
  const expectedDigest = crypto.createHash('sha256').update(cleanSecret).digest();
  const actualDigest = crypto.createHash('sha256').update(cleanInput).digest();
  return crypto.timingSafeEqual(expectedDigest, actualDigest);
}

function isOwnerAnswerValid(rawAnswer: string): boolean {
  const normalized = rawAnswer
    .trim()
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/\s+/g, ' ');
  return normalized === 'артем' || normalized === 'artem';
}

loadTelegramAccountsStore();

interface WorkspaceRecord {
  uid: string;
  profile: Record<string, unknown>;
  userTracks: Array<Record<string, unknown>>;
  userPlaylists: Array<Record<string, unknown>>;
  likes: Array<Record<string, unknown>>;
  firstSeenAt?: number;
  paidPlusUntil?: number;
  lifetimePlus?: boolean;
  updatedAt: number;
}

interface LoginSessionRecord {
  token: string;
  status: 'pending' | 'confirmed';
  createdAt: number;
  expiresAt: number;
  user?: {
    id: number;
    first_name: string;
    last_name?: string;
    username?: string;
    photo_url?: string;
  };
}

const workspacesStorePath = path.join(uploadsDir, 'monq_workspaces.json');
const workspacesMap = new Map<string, WorkspaceRecord>();
const publicTracksMap = new Map<string, Record<string, unknown>>();
const publicPlaylistsMap = new Map<string, Record<string, unknown>>();
const trackCommentsMap = new Map<string, Array<Record<string, unknown>>>();
const duoRoomsMap = new Map<string, Record<string, unknown>>();
const tgLoginSessions = new Map<string, LoginSessionRecord>();

function loadWorkspacesStore() {
  try {
    if (!fs.existsSync(workspacesStorePath)) return;
    const raw = fs.readFileSync(workspacesStorePath, 'utf-8');
    const parsed = JSON.parse(raw) as {
      workspaces?: Record<string, WorkspaceRecord>;
      comments?: Record<string, Array<Record<string, unknown>>>;
    };
    let purgedDirty = false;
    const now = Date.now();
    if (parsed.workspaces && typeof parsed.workspaces === 'object') {
      for (const [uid, ws] of Object.entries(parsed.workspaces)) {
        if (!ws || typeof ws !== 'object') continue;
        if (Array.isArray(ws.userTracks) && ws.userTracks.length > 0) {
          ws.userTracks = [];
          purgedDirty = true;
        }
        const tgAcc = uid.startsWith('tg_') ? tgAccountsMap.get(uid.slice(3)) : undefined;
        const hasPromo = Boolean(
          ws.lifetimePlus ||
            tgAcc?.lifetimePlus ||
            promoOwnersMap.has(uid) ||
            (uid.startsWith('tg_') && promoOwnersMap.has(uid.slice(3)))
        );
        const paidUntil = Math.max(Number(ws.paidPlusUntil || 0), Number(tgAcc?.paidPlusUntil || 0));
        const authActive = hasPromo || paidUntil > now;
        if (ws.profile && typeof ws.profile === 'object') {
          if (Boolean((ws.profile as { subscriptionActive?: unknown }).subscriptionActive) !== authActive) {
            (ws.profile as Record<string, unknown>).subscriptionActive = authActive;
            purgedDirty = true;
          }
          if (hasPromo && !(ws.profile as { lifetimePlus?: unknown }).lifetimePlus) {
            (ws.profile as Record<string, unknown>).lifetimePlus = true;
            purgedDirty = true;
          }
          if (paidUntil > 0 && Number((ws.profile as { paidPlusUntil?: unknown }).paidPlusUntil || 0) !== paidUntil) {
            (ws.profile as Record<string, unknown>).paidPlusUntil = paidUntil;
            purgedDirty = true;
          }
        }
        workspacesMap.set(uid, ws);
        if (Array.isArray(ws.userPlaylists)) {
          for (const p of ws.userPlaylists) {
            if (p && p.isPublic && typeof p.id === 'string') {
              publicPlaylistsMap.set(p.id, p);
            }
          }
        }
      }
    }
    if (parsed.comments && typeof parsed.comments === 'object') {
      for (const [trackId, list] of Object.entries(parsed.comments)) {
        if (Array.isArray(list)) trackCommentsMap.set(trackId, list.slice(-60));
      }
    }
    if (purgedDirty) {
      scheduleSaveWorkspacesStore();
    }
  } catch {
    // Non-fatal
  }
}

let workspacesFlushTimer: ReturnType<typeof setTimeout> | null = null;
function scheduleSaveWorkspacesStore() {
  if (workspacesFlushTimer) return;
  workspacesFlushTimer = setTimeout(() => {
    workspacesFlushTimer = null;
    try {
      if (!workspacesStorePath.startsWith(uploadsDir + path.sep)) return;
      const workspacesObj: Record<string, WorkspaceRecord> = {};
      workspacesMap.forEach((v, k) => {
        workspacesObj[k] = v;
      });
      const commentsObj: Record<string, Array<Record<string, unknown>>> = {};
      trackCommentsMap.forEach((v, k) => {
        commentsObj[k] = v;
      });
      fs.writeFileSync(
        workspacesStorePath,
        JSON.stringify({ workspaces: workspacesObj, comments: commentsObj }),
        'utf-8'
      );
    } catch {
      // Non-fatal
    }
  }, 150);
}

loadWorkspacesStore();

async function tgApiRequest<T = unknown>(
  method: string,
  payload?: Record<string, unknown>
): Promise<T | null> {
  if (!BOT_TOKEN) return null;
  try {
    const resp = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/${method}`, {
      method: payload ? 'POST' : 'GET',
      headers: payload ? { 'Content-Type': 'application/json' } : undefined,
      body: payload ? JSON.stringify(payload) : undefined,
      signal: AbortSignal.timeout(30_000),
    });
    const json = (await resp.json()) as { ok?: boolean; result?: T; error_code?: number; description?: string };
    if (!json.ok) {
      if (json.error_code === 409) {
        throw new Error('TELEGRAM_409_CONFLICT');
      }
      return null;
    }
    return json.result ?? null;
  } catch (err) {
    if (err instanceof Error && err.message === 'TELEGRAM_409_CONFLICT') {
      throw err;
    }
    return null;
  }
}

function findReferrerChatId(referrerUid: string): number | null {
  if (referrerUid.startsWith('tg_')) {
    const rawId = referrerUid.slice(3);
    const cached = tgUserChatIds.get(rawId) || Number(rawId);
    if (Number.isFinite(cached) && cached > 0) return cached;
  }
  for (const acc of tgAccountsMap.values()) {
    if (acc.linkedUid === referrerUid) {
      const cached = tgUserChatIds.get(acc.telegramId) || Number(acc.telegramId);
      if (Number.isFinite(cached) && cached > 0) return cached;
    }
  }
  return null;
}

async function grantReferralBonusDays(
  referrerUid: string,
  invitedUid: string,
  days = 3
): Promise<ReferralAccountRecord | null> {
  const cleanReferrer = referrerUid.trim();
  const cleanInvited = invitedUid.trim();
  if (
    !cleanReferrer ||
    !cleanInvited ||
    cleanReferrer === cleanInvited ||
    !/^[a-zA-Z0-9_-]{3,128}$/.test(cleanReferrer)
  ) {
    return null;
  }

  const existing = referralsMap.get(cleanReferrer) || {
    uid: cleanReferrer,
    bonusPlusUntil: 0,
    referralCreditsCount: 0,
    creditedInvitees: [],
    updatedAt: Date.now(),
  };

  if (existing.creditedInvitees.includes(cleanInvited)) {
    return existing;
  }

  const now = Date.now();
  const bonusMs = Math.max(1, days) * 24 * 60 * 60 * 1000;
  const baseUntil = Math.max(existing.bonusPlusUntil || 0, now);
  existing.bonusPlusUntil = baseUntil + bonusMs;
  existing.referralCreditsCount += 1;
  existing.creditedInvitees = [...existing.creditedInvitees.slice(-199), cleanInvited];
  existing.updatedAt = now;
  referralsMap.set(cleanReferrer, existing);
  saveReferralsStore();

  const refWs = workspacesMap.get(cleanReferrer);
  if (refWs) {
    refWs.profile = {
      ...refWs.profile,
      bonusPlusUntil: existing.bonusPlusUntil,
      referralCreditsCount: existing.referralCreditsCount,
    };
    refWs.updatedAt = now;
    scheduleSaveWorkspacesStore();
  }

  const chatId = findReferrerChatId(cleanReferrer);
  if (chatId && BOT_TOKEN) {
    const daysLeft = Math.max(1, Math.ceil((existing.bonusPlusUntil - now) / (24 * 60 * 60 * 1000)));
    void tgApiRequest('sendMessage', {
      chat_id: chatId,
      text: `По вашей ссылке оплатили Monq Plus!\n\nВам начислено +${days} дня бонусной подписки Monq Plus (доступно бонусом: ${daysLeft} дн.).`,
      ...(PUBLIC_APP_URL.startsWith('https://')
        ? {
            reply_markup: {
              inline_keyboard: [[{ text: 'Открыть Monq', web_app: { url: PUBLIC_APP_URL } }]],
            },
          }
        : {}),
    });
  }

  return existing;
}

async function grantPaidPlusAccessForUser(params: {
  uid: string;
  telegramHandle: string;
  telegramId?: string;
  referredByUid?: string;
  paidSummaryText: string;
}) {
  const now = Date.now();
  const existingAcc = params.telegramId ? tgAccountsMap.get(String(params.telegramId)) : undefined;
  const ws = params.uid ? workspacesMap.get(params.uid) : undefined;
  const firstSeenAt = existingAcc?.firstSeenAt || ws?.firstSeenAt || now;
  const trialEndsAt = firstSeenAt + 7 * 24 * 60 * 60 * 1000;
  const existingPaidUntil = Math.max(
    Number(existingAcc?.paidPlusUntil || 0),
    Number(ws?.paidPlusUntil || 0)
  );
  const nextPaidUntil = Math.max(now, existingPaidUntil, trialEndsAt) + 30 * 24 * 60 * 60 * 1000;

  if (params.telegramId) {
    upsertTelegramAccount({
      telegramId: params.telegramId,
      paidPlusUntil: nextPaidUntil,
    });
  }
  if (ws) {
    ws.paidPlusUntil = nextPaidUntil;
    ws.profile = {
      ...ws.profile,
      subscriptionActive: true,
      paidPlusUntil: nextPaidUntil,
    };
    ws.updatedAt = now;
    scheduleSaveWorkspacesStore();
  }
  if (params.referredByUid) {
    await grantReferralBonusDays(params.referredByUid, params.uid, 3);
  }
  if (BOT_TOKEN && params.telegramId) {
    const senderChatId = tgUserChatIds.get(params.telegramId) || Number(params.telegramId);
    if (Number.isFinite(senderChatId) && senderChatId > 0) {
      await tgApiRequest('sendMessage', {
        chat_id: senderChatId,
        text: params.paidSummaryText,
        ...(PUBLIC_APP_URL.startsWith('https://')
          ? {
              reply_markup: {
                inline_keyboard: [[{ text: '🎧 Вернуться в Monq', web_app: { url: PUBLIC_APP_URL } }]],
              },
            }
          : {}),
      });
    }
  }
}

async function markStarsInvoicePaid(invoice: StarsInvoice, txHash: string) {
  if (claimedTxHashes.has(txHash) || invoice.status === 'paid') return;
  invoice.status = 'paid';
  invoice.txHash = txHash;
  claimedTxHashes.add(txHash);
  saveStarsInvoicesStore();

  await grantPaidPlusAccessForUser({
    uid: invoice.uid,
    telegramHandle: invoice.telegramHandle,
    telegramId: invoice.telegramId,
    referredByUid: invoice.referredByUid,
    paidSummaryText: `Оплата ${invoice.amountStars} ★ подтверждена!\n\nПодписка Monq Plus активирована для ${invoice.telegramHandle} на 30 дней.`,
  });
}

async function markPlategaInvoicePaid(invoice: PlategaInvoice, txHash: string) {
  if (claimedTxHashes.has(txHash) || invoice.status === 'paid') return;
  invoice.status = 'paid';
  invoice.txHash = txHash;
  claimedTxHashes.add(txHash);
  savePlategaInvoicesStore();

  await grantPaidPlusAccessForUser({
    uid: invoice.uid,
    telegramHandle: invoice.telegramHandle,
    telegramId: invoice.telegramId,
    referredByUid: invoice.referredByUid,
    paidSummaryText: `Оплата ${invoice.amountRub} ₽ (${invoice.mode === 'test' ? 'Platega Test' : 'Platega'}) подтверждена!\n\nПодписка Monq Plus активирована для ${invoice.telegramHandle} на 30 дней.`,
  });
}

async function handleBotUpdate(update: {
  pre_checkout_query?: {
    id: string;
    from: { id: number; username?: string; first_name?: string };
    currency: string;
    total_amount: number;
    invoice_payload: string;
  };
  message?: {
    message_id: number;
    from?: { id: number; username?: string; first_name?: string };
    chat: { id: number; type: string };
    text?: string;
    successful_payment?: {
      currency: string;
      total_amount: number;
      invoice_payload: string;
      telegram_payment_charge_id?: string;
      provider_payment_charge_id?: string;
    };
  };
  inline_query?: {
    id: string;
    from: { id: number; username?: string; first_name?: string };
    query: string;
    offset?: string;
  };
}) {
  if (update.pre_checkout_query) {
    const pcq = update.pre_checkout_query;
    const validStars = pcq.currency === 'XTR' && Number(pcq.total_amount) >= MONQ_PLUS_PRICE_STARS;
    await tgApiRequest('answerPreCheckoutQuery', {
      pre_checkout_query_id: pcq.id,
      ok: validStars,
      ...(validStars ? {} : { error_message: 'Некорректная сумма или валюта счёта' }),
    });
    return;
  }

  if (update.inline_query) {
    const iq = update.inline_query;
    const rawQ = (iq.query || '').trim();
    const effectiveBot = botUsername || 'MonqMusic_bot';
    const serviceCover = `${PUBLIC_APP_URL}/pwa-512x512.png`;

    if (rawQ.startsWith('trk_')) {
      const resolvedTrack = await resolveSharedTrackByToken(rawQ);
      if (resolvedTrack) {
        const title = String(resolvedTrack.title || 'Трек');
        const artist = String(resolvedTrack.artist || 'Monq');
        const rawCover = typeof resolvedTrack.coverUrl === 'string' ? resolvedTrack.coverUrl : '';
        const coverUrl = rawCover.startsWith('https://') ? rawCover : serviceCover;
        const deepLink = `https://t.me/${effectiveBot}?startapp=${encodeURIComponent(rawQ)}`;
        await tgApiRequest('answerInlineQuery', {
          inline_query_id: iq.id,
          cache_time: 10,
          results: [
            {
              type: 'photo',
              id: rawQ.slice(0, 60),
              photo_url: coverUrl,
              thumbnail_url: coverUrl,
              title: `${title} — ${artist}`,
              description: 'Включить трек в Monq (Telegram)',
              caption: `🎧 <b>${escapeTgHtml(title)}</b> — ${escapeTgHtml(artist)}\n\nНажми кнопку ниже, чтобы сразу включить трек в Monq`,
              parse_mode: 'HTML',
              reply_markup: {
                inline_keyboard: [[{ text: '▶️ Слушать трек в Monq', url: deepLink }]],
              },
            },
          ],
        });
        return;
      }
    }

    if (rawQ.startsWith('room_')) {
      const deepLink = `https://t.me/${effectiveBot}?startapp=${encodeURIComponent(rawQ)}`;
      const roomCover = `${PUBLIC_APP_URL}/assets/aistudio/Monq_Blue_Avatar_920ef078.jpg`;
      await tgApiRequest('answerInlineQuery', {
        inline_query_id: iq.id,
        cache_time: 5,
        results: [
          {
            type: 'photo',
            id: rawQ.slice(0, 60),
            photo_url: roomCover,
            thumbnail_url: roomCover,
            title: 'Волна на двоих · Monq',
            description: 'Слушать музыку синхронно вместе в Telegram',
            caption: `🎧 <b>Волна на двоих в Monq</b>\nПрисоединяйся — будем слушать треки синхронно!`,
            parse_mode: 'HTML',
            reply_markup: {
              inline_keyboard: [[{ text: '▶️ Подключиться в Monq', url: deepLink }]],
            },
          },
        ],
      });
      return;
    }

    const refParam = rawQ.startsWith('ref_') && /^ref_[a-zA-Z0-9_-]{3,60}$/.test(rawQ) ? rawQ : 'monq';
    const serviceLink = `https://t.me/${effectiveBot}?startapp=${encodeURIComponent(refParam)}`;
    await tgApiRequest('answerInlineQuery', {
      inline_query_id: iq.id,
      cache_time: 15,
      results: [
        {
          type: 'photo',
          id: `monq_${refParam.slice(0, 50)}`,
          photo_url: serviceCover,
          thumbnail_url: serviceCover,
          title: 'Monq — музыка в Telegram',
          description: '7 дней бесплатно, далее Monq Plus за 199 ₽ / 30 дней',
          caption: `🎧 <b>Monq Music</b> — слушай любимые треки прямо в Telegram!\nПервые 7 дней бесплатно, далее Monq Plus за ${MONQ_PLUS_PRICE_RUB} ₽ / 30 дней (Platega).`,
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: [[{ text: '🎧 Открыть Monq', url: serviceLink }]],
          },
        },
      ],
    });
    return;
  }

  const msg = update.message;
  if (!msg) return;

  if (msg.from?.id) {
    tgUserChatIds.set(String(msg.from.id), msg.chat.id);
    upsertTelegramAccount({
      telegramId: msg.from.id,
      username: msg.from.username,
      firstName: msg.from.first_name,
    });
  }

  if (msg.successful_payment) {
    const sp = msg.successful_payment;
    if (sp.currency === 'XTR' && Number(sp.total_amount) >= MONQ_PLUS_PRICE_STARS) {
      const payloadId = String(sp.invoice_payload || '').trim();
      const chargeId = String(sp.telegram_payment_charge_id || `stars_${Date.now()}`).trim();
      const txHash = `stars_${chargeId.slice(0, 96)}`;
      let invoice = payloadId ? starsInvoices.get(payloadId) : undefined;
      if (!invoice && msg.from?.id) {
        const tgUid = `tg_${msg.from.id}`;
        const acc = tgAccountsMap.get(String(msg.from.id));
        const synthId = payloadId || `inv_${Date.now().toString(36)}`;
        invoice = {
          invoiceId: synthId,
          uid: acc?.linkedUid || tgUid,
          telegramHandle: msg.from.username ? `@${msg.from.username}` : `@tg_${msg.from.id}`,
          telegramId: String(msg.from.id),
          amountStars: MONQ_PLUS_PRICE_STARS,
          currency: 'XTR',
          invoiceUrl: '',
          status: 'pending',
          createdAt: Date.now(),
          expiresAt: Date.now() + 60 * 60 * 1000,
        };
        starsInvoices.set(synthId, invoice);
      }
      if (invoice) {
        await markStarsInvoicePaid(invoice, txHash);
      }
    }
    return;
  }

  const text = (msg.text || '').trim();
  if (!text) return;

  const cmd = text.split(/\s+/)[0].toLowerCase().split('@')[0];
  const startOpenButtons = PUBLIC_APP_URL.startsWith('https://')
    ? [
        [{ text: '🎧 Открыть Monq', web_app: { url: PUBLIC_APP_URL } }],
        [{ text: `Monq Plus · ${MONQ_PLUS_PRICE_RUB} ₽`, web_app: { url: `${PUBLIC_APP_URL}/?plus=1` } }],
        [
          { text: 'Политика конфиденциальности', url: `${PUBLIC_APP_URL}/privacy` },
          { text: 'Оферта', url: `${PUBLIC_APP_URL}/offer` },
        ],
      ]
    : [];
  const openAppButtons = PUBLIC_APP_URL.startsWith('https://')
    ? [
        [{ text: '🎧 Открыть Monq', web_app: { url: PUBLIC_APP_URL } }],
        [{ text: `Оплатить Monq Plus · ${MONQ_PLUS_PRICE_RUB} ₽`, web_app: { url: `${PUBLIC_APP_URL}/?plus=1` } }],
      ]
    : [];

  if (cmd === '/start') {
    const startArg = text.split(/\s+/)[1]?.trim() || '';
    if (startArg.startsWith('trk_') && PUBLIC_APP_URL.startsWith('https://')) {
      const trk = await resolveSharedTrackByToken(startArg);
      const effectiveBot = botUsername || 'MonqMusic_bot';
      const title = trk ? String(trk.title || 'Трек') : 'Трек в Monq';
      const artist = trk ? String(trk.artist || 'Monq') : '';
      const cover = trk && typeof trk.coverUrl === 'string' && trk.coverUrl.startsWith('https://')
        ? trk.coverUrl
        : `${PUBLIC_APP_URL}/pwa-512x512.png`;
      const caption = artist
        ? `🎧 <b>${escapeTgHtml(title)}</b> — ${escapeTgHtml(artist)}\nНажмите кнопку ниже, чтобы включить трек в Monq`
        : `🎧 Нажмите кнопку ниже, чтобы включить трек в Monq`;
      const replyMarkup = {
        inline_keyboard: [
          [{ text: '▶️ Слушать трек в Monq', web_app: { url: `${PUBLIC_APP_URL}/?startapp=${encodeURIComponent(startArg)}` } }],
          [{ text: 'Открыть через Mini App', url: `https://t.me/${effectiveBot}?startapp=${encodeURIComponent(startArg)}` }],
        ],
      };
      const sentPhoto = await tgApiRequest('sendPhoto', {
        chat_id: msg.chat.id,
        photo: cover,
        caption,
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [replyMarkup.inline_keyboard[0]] },
      });
      if (!sentPhoto) {
        await tgApiRequest('sendMessage', {
          chat_id: msg.chat.id,
          text: caption,
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: [replyMarkup.inline_keyboard[0]] },
        });
      }
      return;
    }
    if (startArg.startsWith('room_') && PUBLIC_APP_URL.startsWith('https://')) {
      await tgApiRequest('sendMessage', {
        chat_id: msg.chat.id,
        text: '🎧 Вас пригласили в «Волну на двоих»! Нажмите ниже, чтобы подключиться к совместному эфиру в Monq:',
        reply_markup: {
          inline_keyboard: [
            [{ text: '▶️ Присоединиться в Monq', web_app: { url: `${PUBLIC_APP_URL}/?startapp=${encodeURIComponent(startArg)}` } }],
          ],
        },
      });
      return;
    }
    if (startArg.startsWith('ref_')) {
      const refUid = startArg.slice(4).trim();
      if (/^[a-zA-Z0-9_-]{3,128}$/.test(refUid) && PUBLIC_APP_URL.startsWith('https://')) {
        const firstName = msg.from?.first_name || 'слушатель';
        await tgApiRequest('sendMessage', {
          chat_id: msg.chat.id,
          text:
            `Привет, ${firstName}! Тебя пригласили в Monq — музыкальный плеер в Telegram.\n\n` +
            `Первые 7 дней бесплатно, далее Monq Plus — ${MONQ_PLUS_PRICE_RUB} ₽ за 30 дней без автосписаний.`,
          reply_markup: {
            inline_keyboard: [
              [{ text: '🎧 Открыть Monq', web_app: { url: `${PUBLIC_APP_URL}/?ref=${encodeURIComponent(refUid)}` } }],
              [{ text: 'Политика и оферта', url: `${PUBLIC_APP_URL}/offer` }],
            ],
          },
        });
        return;
      }
    }
    if (startArg.startsWith('login_') && msg.from?.id) {
      const loginToken = startArg.slice(6);
      const sess = tgLoginSessions.get(loginToken);
      if (sess && Date.now() <= sess.expiresAt) {
        sess.status = 'confirmed';
        sess.user = {
          id: msg.from.id,
          first_name: msg.from.first_name || 'Слушатель Monq',
          ...(msg.from.username ? { username: msg.from.username } : {}),
        };
        upsertTelegramAccount({
          telegramId: msg.from.id,
          username: msg.from.username,
          firstName: msg.from.first_name,
        });
        await tgApiRequest('sendMessage', {
          chat_id: msg.chat.id,
          text:
            `Вход в Monq подтверждён для ${msg.from.username ? `@${msg.from.username}` : msg.from.first_name}!\n\n` +
            `Вернитесь в браузер — ваш профиль, треки и плейлисты уже загружаются.`,
          ...(startOpenButtons.length > 0 ? { reply_markup: { inline_keyboard: [startOpenButtons[0]] } } : {}),
        });
        return;
      }
    }

    const firstName = msg.from?.first_name || 'слушатель';
    await tgApiRequest('sendMessage', {
      chat_id: msg.chat.id,
      text:
        `Привет, ${firstName}! Добро пожаловать в Monq — музыкальный плеер в Telegram.\n\n` +
        `• Первые 7 дней — бесплатно (0 ₽)\n` +
        `• Тариф Monq Plus — ${MONQ_PLUS_PRICE_RUB} ₽ / 30 дней (СБП НСПК / Карта РФ через Platega, без автосписаний)\n` +
        `• Документы: ${PUBLIC_APP_URL}/offer и ${PUBLIC_APP_URL}/privacy\n` +
        `• Поддержка: @MonqMusic_bot (/support) и ${PUBLIC_APP_URL}/support`,
      ...(startOpenButtons.length > 0 ? { reply_markup: { inline_keyboard: startOpenButtons } } : {}),
    });
    return;
  }

  if (cmd === '/privacy') {
    await tgApiRequest('sendMessage', {
      chat_id: msg.chat.id,
      text:
        `🔒 <b>Политика конфиденциальности Monq</b> (ред. от ${LEGAL_DOCS_UPDATED_AT})\n\n` +
        `Собираются идентификаторы аккаунта (Telegram ID, username, имя, UID), техническая информация (IP, устройство/браузер) и история взаимодействий (лайки, плейлисты, статус заказа).\n` +
        `Передача третьим лицам возможна только по закону, для проведения оплаты ${MONQ_PLUS_PRICE_RUB} ₽ через Platega или с согласия пользователя.\n\n` +
        `Полный текст (разделы 1–7): ${PUBLIC_APP_URL}/privacy`,
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [
          [{ text: 'Открыть политику (/privacy)', url: `${PUBLIC_APP_URL}/privacy` }],
          [{ text: 'Согласие на обработку ПДн', url: `${PUBLIC_APP_URL}/consent` }],
        ],
      },
    });
    return;
  }

  if (cmd === '/offer' || cmd === '/terms') {
    await tgApiRequest('sendMessage', {
      chat_id: msg.chat.id,
      text:
        `📄 <b>Пользовательское соглашение (Публичная оферта) Monq</b> (ред. от ${LEGAL_DOCS_UPDATED_AT})\n\n` +
        `• Пробный период: 0 ₽ на 7 календарных дней с момента первого входа.\n` +
        `• Подписка Monq Plus: ${MONQ_PLUS_PRICE_RUB} ₽ за 30 календарных дней (разовая оплата через Platega: СБП НСПК или карта РФ, без автопродлений).\n\n` +
        `Полный текст (разделы 1–10): ${PUBLIC_APP_URL}/offer`,
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [
          [{ text: 'Открыть соглашение (/offer)', url: `${PUBLIC_APP_URL}/offer` }],
          [{ text: 'Политика (/privacy)', url: `${PUBLIC_APP_URL}/privacy` }],
        ],
      },
    });
    return;
  }

  if (cmd === '/support') {
    await tgApiRequest('sendMessage', {
      chat_id: msg.chat.id,
      text:
        `🛟 <b>Поддержка и тикет-система Monq</b>\n\n` +
        `• Тариф Monq Plus: ${MONQ_PLUS_PRICE_RUB} ₽ / 30 дней (после 7 дней бесплатного триала).\n` +
        `• Обращение по оплате, возвратам (в течение 24 часов) или удалению данных можно отправить через тикет-форму на сайте или напрямую боту @MonqMusic_bot.\n\n` +
        `Страница поддержки и тикетов: ${PUBLIC_APP_URL}/support`,
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [[{ text: 'Открыть поддержку и тикеты', url: `${PUBLIC_APP_URL}/support` }]],
      },
    });
    return;
  }

  if (cmd === '/plus' || cmd === '/pay') {
    await tgApiRequest('sendMessage', {
      chat_id: msg.chat.id,
      text:
        `✨ <b>Monq Plus — ${MONQ_PLUS_PRICE_RUB} ₽ / 30 дней</b>\n\n` +
        `Безлимитный доступ к музыке, синхронизация плейлистов и «Волна на двоих».\n` +
        `Оплата через Platega (СБП или карта РФ${PLATEGA_TEST_MODE ? ', доступен Platega Test' : ''}) без автосписаний.`,
      parse_mode: 'HTML',
      ...(openAppButtons.length > 0 ? { reply_markup: { inline_keyboard: openAppButtons } } : {}),
    });
    return;
  }
}

async function initTelegramBot() {
  if (!BOT_TOKEN) return;
  try {
    const me = await tgApiRequest<{
      id: number;
      username?: string;
      first_name?: string;
      supports_inline_queries?: boolean;
    }>('getMe');
    if (!me) return;
    botUsername = me.username || '';
    botFirstName = me.first_name || 'Monq';
    botSupportsInline = Boolean(me.supports_inline_queries);
    botActive = true;
    console.log(`Monq Telegram bot connected: @${botUsername} (inline=${botSupportsInline})`);

    await tgApiRequest('setMyCommands', {
      commands: [
        { command: 'start', description: 'Открыть музыкальный плеер Monq' },
        { command: 'plus', description: `Оформить Monq Plus (${MONQ_PLUS_PRICE_RUB} ₽)` },
        { command: 'privacy', description: 'Политика конфиденциальности' },
        { command: 'offer', description: 'Пользовательское соглашение' },
        { command: 'support', description: 'Поддержка, тарифы и тикеты' },
      ],
    });

    await tgApiRequest('setMyDescription', {
      description:
        `Monq — музыкальный плеер в Telegram. 7 дней бесплатно, далее Monq Plus за ${MONQ_PLUS_PRICE_RUB} ₽ / 30 дней без автосписаний.`,
    });
    await tgApiRequest('setMyShortDescription', {
      short_description: `Monq — музыкальный плеер и персональная Волна (${MONQ_PLUS_PRICE_RUB} ₽ / 30 дн.).`,
    });

    if (PUBLIC_APP_URL.startsWith('https://')) {
      await tgApiRequest('setChatMenuButton', {
        menu_button: {
          type: 'web_app',
          text: 'Monq',
          web_app: { url: PUBLIC_APP_URL },
        },
      });
    }

    const isPersistentProd =
      process.env.NODE_ENV === 'production' &&
      !isVercel &&
      PUBLIC_APP_URL.startsWith('https://');

    if (isPersistentProd && TELEGRAM_WEBHOOK_SECRET) {
      const webhookUrl = `${PUBLIC_APP_URL}/api/telegram/webhook`;
      const webhookSet = await tgApiRequest<boolean>('setWebhook', {
        url: webhookUrl,
        secret_token: TELEGRAM_WEBHOOK_SECRET,
        allowed_updates: ['message', 'inline_query', 'pre_checkout_query'],
        drop_pending_updates: false,
      });
      if (webhookSet) {
        webhookRegisteredWithSecret = true;
        console.log(`Monq Telegram webhook active: ${webhookUrl}`);
        return;
      }
    }

    await tgApiRequest('deleteWebhook', { drop_pending_updates: false });

    let offset = 0;
    const pollLoop = async () => {
      while (botActive) {
        try {
          const updates = await tgApiRequest<Array<{ update_id: number } & Record<string, unknown>>>(
            'getUpdates',
            { offset, timeout: 25, allowed_updates: ['message', 'inline_query', 'pre_checkout_query'] }
          );
          if (Array.isArray(updates)) {
            for (const upd of updates) {
              offset = Math.max(offset, upd.update_id + 1);
              await handleBotUpdate(upd as Parameters<typeof handleBotUpdate>[0]);
            }
          }
        } catch (err) {
          if (err instanceof Error && err.message === 'TELEGRAM_409_CONFLICT') {
            console.warn('Telegram bot polling paused due to concurrent consumer (409).');
            await new Promise((r) => setTimeout(r, 15_000));
          } else {
            await new Promise((r) => setTimeout(r, 5_000));
          }
        }
      }
    };
    void pollLoop();
  } catch {
    // Non-fatal: server stays healthy even if bot polling fails
  }
}

function verifyTelegramWebAppInitData(initData: string): {
  valid: boolean;
  user?: { id: number; first_name: string; last_name?: string; username?: string; photo_url?: string };
} {
  if (!BOT_TOKEN || !initData || initData.length > 8192) {
    return { valid: false };
  }
  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  if (!hash || !/^[a-f0-9]{64}$/i.test(hash)) {
    return { valid: false };
  }
  const authDate = Number(params.get('auth_date') || 0);
  const nowSec = Math.floor(Date.now() / 1000);
  if (!authDate || nowSec - authDate > 86_400) {
    return { valid: false };
  }

  const pairs: string[] = [];
  params.forEach((value, key) => {
    if (key !== 'hash') {
      pairs.push(`${key}=${value}`);
    }
  });
  pairs.sort();
  const dataCheckString = pairs.join('\n');

  const secretKey = crypto.createHmac('sha256', 'WebAppData').update(BOT_TOKEN).digest();
  const expectedHex = crypto.createHmac('sha256', secretKey).update(dataCheckString).digest('hex');

  const a = Buffer.from(expectedHex, 'hex');
  const b = Buffer.from(hash.toLowerCase(), 'hex');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { valid: false };
  }

  try {
    const rawUser = params.get('user');
    if (!rawUser) return { valid: true };
    const parsedUser = JSON.parse(rawUser);
    return { valid: true, user: parsedUser };
  } catch {
    return { valid: false };
  }
}

app.get('/api/telegram/config', async (_req, res) => {
  if (BOT_TOKEN && !botUsername) {
    try {
      const me = await tgApiRequest<{
        id: number;
        username?: string;
        first_name?: string;
        supports_inline_queries?: boolean;
      }>('getMe');
      if (me?.username) {
        botUsername = me.username;
        botFirstName = me.first_name || 'Monq';
        botSupportsInline = Boolean(me.supports_inline_queries);
      }
    } catch {
      // ignore lazy lookup failure
    }
  }
  const effectiveBotUsername = botUsername || 'MonqMusic_bot';
  res.json({
    botConfigured: Boolean(BOT_TOKEN),
    botActive,
    botUsername: effectiveBotUsername,
    botFirstName,
    supportsInline: botSupportsInline,
    miniAppUrl: `https://t.me/${effectiveBotUsername}?startapp=monq`,
    siteUrl: PUBLIC_APP_URL,
    currency: 'RUB',
    subscriptionPriceRub: MONQ_PLUS_PRICE_RUB,
    subscriptionPriceStars: MONQ_PLUS_PRICE_STARS,
    plategaTestMode: PLATEGA_TEST_MODE,
    plategaLiveConfigured: Boolean(!PLATEGA_TEST_MODE && PLATEGA_MERCHANT_ID && PLATEGA_SECRET),
    legalUrls: {
      offer: '/offer',
      privacy: '/privacy',
      consent: '/consent',
      support: '/support',
    },
  });
});

app.post('/api/share/track', (req, res) => {
  const track = req.body?.track;
  if (!track || typeof track !== 'object' || typeof track.title !== 'string' || typeof track.audioUrl !== 'string') {
    res.status(400).json({ error: 'Invalid track payload' });
    return;
  }
  const token = buildShareTokenForTrack(track as Record<string, unknown>);
  if (sharesMap.size > 2000) {
    const oldest = sharesMap.keys().next().value;
    if (oldest) sharesMap.delete(oldest);
  }
  sharesMap.set(token, {
    token,
    track: track as Record<string, unknown>,
    createdAt: Date.now(),
  });
  scheduleSaveSharesStore();
  const effectiveBotUsername = botUsername || 'MonqMusic_bot';
  const startParam = `trk_${token}`;
  res.json({
    ok: true,
    token,
    startParam,
    tgDeepLink: `https://t.me/${effectiveBotUsername}?startapp=${encodeURIComponent(startParam)}`,
  });
});

app.get('/api/share/track/:token', async (req, res) => {
  const rawToken = String(req.params.token || '').trim();
  const track = await resolveSharedTrackByToken(rawToken);
  if (!track) {
    res.status(404).json({ error: 'Трек не найден' });
    return;
  }
  res.json({ ok: true, track });
});

app.post('/api/share/send-card', async (req, res) => {
  if (!BOT_TOKEN) {
    res.status(503).json({ ok: false, error: 'Бот не настроен' });
    return;
  }
  const telegramId = typeof req.body?.telegramId === 'string' ? req.body.telegramId.trim() : '';
  const uid = typeof req.body?.uid === 'string' ? req.body.uid.trim() : '';
  let chatId: number | null = null;
  if (telegramId && /^\d+$/.test(telegramId)) {
    chatId = tgUserChatIds.get(telegramId) || Number(telegramId);
  } else if (uid.startsWith('tg_') && /^\d+$/.test(uid.slice(3))) {
    const rawId = uid.slice(3);
    chatId = tgUserChatIds.get(rawId) || Number(rawId);
  }
  if (!chatId || !Number.isFinite(chatId) || chatId <= 0) {
    res.status(400).json({ ok: false, error: 'Сначала нажмите /start в боте Monq' });
    return;
  }

  const effectiveBot = botUsername || 'MonqMusic_bot';
  const kind = req.body?.kind === 'room' ? 'room' : req.body?.kind === 'service' ? 'service' : 'track';

  if (kind === 'track') {
    const incomingTrack = req.body?.track && typeof req.body.track === 'object' ? req.body.track : null;
    let token = typeof req.body?.token === 'string' ? req.body.token.replace(/^trk_/, '').trim() : '';
    if (!token && incomingTrack) {
      token = buildShareTokenForTrack(incomingTrack as Record<string, unknown>);
      sharesMap.set(token, { token, track: incomingTrack as Record<string, unknown>, createdAt: Date.now() });
      scheduleSaveSharesStore();
    }
    const trk = (token ? await resolveSharedTrackByToken(token) : null) || incomingTrack;
    if (!trk) {
      res.status(404).json({ ok: false, error: 'Трек не найден' });
      return;
    }
    const title = String(trk.title || 'Трек');
    const artist = String(trk.artist || 'Monq');
    const rawCover = typeof trk.coverUrl === 'string' ? trk.coverUrl : '';
    const photo = rawCover.startsWith('https://') ? rawCover : `${PUBLIC_APP_URL}/pwa-512x512.png`;
    const deepLink = `https://t.me/${effectiveBot}?startapp=${encodeURIComponent(`trk_${token}`)}`;
    const sent = await tgApiRequest('sendPhoto', {
      chat_id: chatId,
      photo,
      caption: `🎧 <b>${escapeTgHtml(title)}</b> — ${escapeTgHtml(artist)}\nНажми кнопку ниже, чтобы сразу включить трек в Monq`,
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [[{ text: '▶️ Слушать трек в Monq', url: deepLink }]],
      },
    });
    res.json({ ok: Boolean(sent), tgDeepLink: deepLink });
    return;
  }

  if (kind === 'room') {
    const roomId = typeof req.body?.roomId === 'string' ? req.body.roomId.trim() : '';
    const deepLink = `https://t.me/${effectiveBot}?startapp=${encodeURIComponent(`room_${roomId}`)}`;
    const photo = `${PUBLIC_APP_URL}/assets/aistudio/Monq_Blue_Avatar_920ef078.jpg`;
    const sent = await tgApiRequest('sendPhoto', {
      chat_id: chatId,
      photo,
      caption: `🎧 <b>Волна на двоих в Monq</b>\nПереходи по кнопке, чтобы слушать треки синхронно!`,
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [[{ text: '▶️ Присоединиться в Monq', url: deepLink }]],
      },
    });
    res.json({ ok: Boolean(sent), tgDeepLink: deepLink });
    return;
  }

  const refUid = uid || 'monq';
  const startParam = /^ref_/.test(refUid) ? refUid : `ref_${refUid}`;
  const deepLink = `https://t.me/${effectiveBot}?startapp=${encodeURIComponent(startParam)}`;
  const photo = `${PUBLIC_APP_URL}/pwa-512x512.png`;
  const sent = await tgApiRequest('sendPhoto', {
    chat_id: chatId,
    photo,
    caption: `🎧 <b>Monq Music</b> — музыка без цензуры прямо в Telegram!\nПервые 7 дней бесплатно, дальше Monq Plus за ${MONQ_PLUS_PRICE_STARS} ★ (Telegram Stars).`,
    parse_mode: 'HTML',
    reply_markup: {
      inline_keyboard: [[{ text: '🎧 Открыть Monq', url: deepLink }]],
    },
  });
  res.json({ ok: Boolean(sent), tgDeepLink: deepLink });
});

// Telegram Webhook handler for serverless and sleeping PaaS hosts (Render/Koyeb/Vercel)
app.post('/api/telegram/webhook', async (req, res) => {
  try {
    if (TELEGRAM_WEBHOOK_SECRET && (webhookRegisteredWithSecret || getEnvCaseInsensitive('TELEGRAM_WEBHOOK_SECRET'))) {
      const headerToken = String(req.headers['x-telegram-bot-api-secret-token'] || '');
      const a = Buffer.from(headerToken);
      const b = Buffer.from(TELEGRAM_WEBHOOK_SECRET);
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        res.status(401).json({ ok: false });
        return;
      }
    }
    if (req.body && typeof req.body === 'object') {
      await handleBotUpdate(req.body as Parameters<typeof handleBotUpdate>[0]);
    }
    res.json({ ok: true });
  } catch {
    res.json({ ok: true });
  }
});

app.post('/api/telegram/verify-init-data', (req, res) => {
  const initData = typeof req.body?.initData === 'string' ? req.body.initData : '';
  const result = verifyTelegramWebAppInitData(initData);
  if (!result.valid) {
    res.status(401).json({ valid: false, error: 'Недействительная подпись Telegram WebApp' });
    return;
  }
  const accountRecord = result.user?.id
    ? upsertTelegramAccount({
        telegramId: result.user.id,
        username: result.user.username,
        firstName: result.user.first_name,
        lastName: result.user.last_name,
        photoUrl: result.user.photo_url,
      })
    : null;
  const trialMs = 7 * 24 * 60 * 60 * 1000;
  const tgUid = result.user?.id ? `tg_${result.user.id}` : '';
  const ws =
    (accountRecord?.linkedUid ? workspacesMap.get(accountRecord.linkedUid) : undefined) ||
    (tgUid ? workspacesMap.get(tgUid) : undefined);
  const effectiveFirstSeenAt = accountRecord
    ? ws?.firstSeenAt
      ? Math.min(accountRecord.firstSeenAt, ws.firstSeenAt)
      : accountRecord.firstSeenAt
    : null;
  const now = Date.now();
  const lifetimePlus = Boolean(
    accountRecord?.lifetimePlus ||
      ws?.lifetimePlus ||
      (tgUid && promoOwnersMap.has(tgUid)) ||
      (accountRecord?.linkedUid && promoOwnersMap.has(accountRecord.linkedUid))
  );
  const paidPlusUntil = Math.max(
    Number(accountRecord?.paidPlusUntil || 0),
    Number(ws?.paidPlusUntil || 0)
  );
  const subActive = Boolean(lifetimePlus || paidPlusUntil > now);
  const refRec =
    (accountRecord?.linkedUid ? referralsMap.get(accountRecord.linkedUid) : undefined) ||
    (tgUid ? referralsMap.get(tgUid) : undefined);
  res.json({
    valid: true,
    user: result.user || null,
    linkedUid: accountRecord?.linkedUid ?? null,
    firstSeenAt: effectiveFirstSeenAt,
    trialEndsAt: effectiveFirstSeenAt ? effectiveFirstSeenAt + trialMs : null,
    subscriptionActive: subActive,
    lifetimePlus,
    paidPlusUntil,
    bonusPlusUntil: refRec?.bonusPlusUntil || 0,
    referralCreditsCount: refRec?.referralCreditsCount || 0,
    autoLinked: Boolean(result.user?.id),
    telegramLocked: Boolean(result.user?.id),
    botUsername,
  });
});

app.post('/api/telegram/link-uid', (req, res) => {
  const initData = typeof req.body?.initData === 'string' ? req.body.initData : '';
  const uid = typeof req.body?.uid === 'string' ? req.body.uid.trim() : '';
  if (!/^[a-zA-Z0-9_-]{3,128}$/.test(uid)) {
    res.status(400).json({ ok: false, error: 'Некорректный UID профиля' });
    return;
  }
  const result = verifyTelegramWebAppInitData(initData);
  if (!result.valid || !result.user?.id) {
    res.status(401).json({ ok: false, error: 'Требуется подтверждённая сессия Telegram' });
    return;
  }
  const idStr = String(result.user.id);
  const existing = tgAccountsMap.get(idStr);
  if (existing?.linkedUid && existing.linkedUid !== uid) {
    res.status(409).json({
      ok: false,
      error: 'Этот Telegram аккаунт уже навсегда привязан к другому профилю Monq.',
    });
    return;
  }
  const updated = upsertTelegramAccount({
    telegramId: result.user.id,
    username: result.user.username,
    firstName: result.user.first_name,
    lastName: result.user.last_name,
    photoUrl: result.user.photo_url,
    linkedUid: uid,
  });
  res.json({ ok: true, linkedUid: updated.linkedUid, telegramLocked: true });
});

app.post('/api/promo/check', (req, res) => {
  if (!PROMO_SECRET) {
    res.status(503).json({
      ok: false,
      error: 'Промокод ещё не настроен на сервере (секрет promo).',
    });
    return;
  }
  const code = typeof req.body?.code === 'string' ? req.body.code.slice(0, 128) : '';
  if (!isPromoCodeValid(code)) {
    res.status(400).json({ ok: false, error: 'Неверный промокод' });
    return;
  }
  res.json({
    ok: true,
    question: 'Как зовут владельца Monq Music?',
  });
});

app.post('/api/promo/redeem', (req, res) => {
  if (!PROMO_SECRET) {
    res.status(503).json({
      ok: false,
      error: 'Промокод ещё не настроен на сервере (секрет promo).',
    });
    return;
  }
  const code = typeof req.body?.code === 'string' ? req.body.code.slice(0, 128) : '';
  const answer = typeof req.body?.answer === 'string' ? req.body.answer.slice(0, 128) : '';
  const initData = typeof req.body?.initData === 'string' ? req.body.initData : '';
  const uid =
    typeof req.body?.uid === 'string' && /^[a-zA-Z0-9_-]{3,128}$/.test(req.body.uid.trim())
      ? req.body.uid.trim()
      : '';

  if (!isPromoCodeValid(code)) {
    res.status(400).json({ ok: false, error: 'Неверный промокод' });
    return;
  }
  if (!isOwnerAnswerValid(answer)) {
    res.status(400).json({ ok: false, error: 'Неверный ответ на контрольный вопрос' });
    return;
  }

  let verifiedTgId = '';
  if (initData) {
    const tgCheck = verifyTelegramWebAppInitData(initData);
    if (tgCheck.valid && tgCheck.user?.id) {
      verifiedTgId = String(tgCheck.user.id);
      upsertTelegramAccount({
        telegramId: tgCheck.user.id,
        username: tgCheck.user.username,
        firstName: tgCheck.user.first_name,
        lastName: tgCheck.user.last_name,
        photoUrl: tgCheck.user.photo_url,
        ...(uid ? { linkedUid: uid } : {}),
        lifetimePlus: true,
      });
    }
  }

  const subject = uid || (verifiedTgId ? `tg_${verifiedTgId}` : '');
  if (!subject) {
    res.status(400).json({ ok: false, error: 'Не определён профиль для активации промокода' });
    return;
  }

  const txHash = `promo_${crypto
    .createHmac('sha256', RECEIPT_SECRET)
    .update(`lifetime:${subject}`)
    .digest('hex')
    .slice(0, 22)}`;
  const signature = crypto
    .createHmac('sha256', RECEIPT_SECRET)
    .update(`${txHash}:${subject}`)
    .digest('hex');

  const now = Date.now();
  promoOwnersMap.set(subject, { subject, txHash, redeemedAt: now });
  if (verifiedTgId) {
    promoOwnersMap.set(`tg_${verifiedTgId}`, { subject: `tg_${verifiedTgId}`, txHash, redeemedAt: now });
  }
  savePromoOwnersStore();

  const targetWs = workspacesMap.get(subject) || (verifiedTgId ? workspacesMap.get(`tg_${verifiedTgId}`) : undefined);
  if (targetWs) {
    targetWs.lifetimePlus = true;
    targetWs.profile = {
      ...targetWs.profile,
      subscriptionActive: true,
      lifetimePlus: true,
    };
    targetWs.updatedAt = now;
    scheduleSaveWorkspacesStore();
  }

  res.json({
    ok: true,
    lifetime: true,
    subject,
    txHash,
    signature,
  });
});

app.post('/api/promo/verify-receipt', (req, res) => {
  const txHash = typeof req.body?.txHash === 'string' ? req.body.txHash.trim() : '';
  const signature = typeof req.body?.signature === 'string' ? req.body.signature.trim() : '';
  const uid =
    typeof req.body?.uid === 'string' && /^[a-zA-Z0-9_-]{3,128}$/.test(req.body.uid.trim())
      ? req.body.uid.trim()
      : '';
  if (!uid || !/^promo_[a-f0-9]{22}$/.test(txHash) || !/^[a-f0-9]{64}$/.test(signature)) {
    res.status(400).json({ valid: false });
    return;
  }
  // Receipt must match the exact profile UID so promo never leaks across accounts on one device
  const expected = crypto
    .createHmac('sha256', RECEIPT_SECRET)
    .update(`${txHash}:${uid}`)
    .digest('hex');
  const a = Buffer.from(expected, 'hex');
  const b = Buffer.from(signature, 'hex');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    res.status(401).json({ valid: false });
    return;
  }
  res.json({ valid: true, lifetime: true });
});

app.post('/api/payment/stars/create-invoice', async (req, res) => {
  const uid = typeof req.body?.uid === 'string' ? req.body.uid.trim() : '';
  const telegramHandle =
    typeof req.body?.telegramHandle === 'string'
      ? req.body.telegramHandle.trim().slice(0, 64)
      : '@monq_user';
  const telegramId =
    typeof req.body?.telegramId === 'string' ? req.body.telegramId.trim().slice(0, 64) : undefined;
  const rawReferredBy =
    typeof req.body?.referredByUid === 'string' ? req.body.referredByUid.trim() : '';
  const referredByUid =
    rawReferredBy &&
    rawReferredBy !== uid &&
    /^[a-zA-Z0-9_-]{3,128}$/.test(rawReferredBy)
      ? rawReferredBy
      : undefined;

  if (!uid || !/^[a-zA-Z0-9_-]{3,128}$/.test(uid)) {
    res.status(400).json({ error: 'Сначала авторизуйтесь в аккаунте Monq' });
    return;
  }

  if (!BOT_TOKEN) {
    res.status(503).json({
      error: 'Telegram бот не настроен на сервере (отсутствует bottoken)',
    });
    return;
  }

  const now = Date.now();
  for (const existing of starsInvoices.values()) {
    if (
      existing.uid === uid &&
      existing.status === 'pending' &&
      existing.invoiceUrl &&
      existing.expiresAt > now + 60_000
    ) {
      if (referredByUid && !existing.referredByUid) {
        existing.referredByUid = referredByUid;
        saveStarsInvoicesStore();
      }
      res.json({
        invoiceId: existing.invoiceId,
        invoiceUrl: existing.invoiceUrl,
        amountStars: existing.amountStars,
        currency: 'XTR',
        status: existing.status,
        expiresAt: existing.expiresAt,
      });
      return;
    }
  }

  const rand = crypto.randomBytes(3).toString('hex');
  const invoiceId = `inv_${now.toString(36)}_${rand}`;

  const invoiceUrl = await tgApiRequest<string>('createInvoiceLink', {
    title: 'Monq Plus · 30 дней',
    description: 'Безлимитный доступ к музыке, «Слушать вдвоём» и синхронизации плейлистов на 30 дней',
    payload: invoiceId,
    provider_token: '',
    currency: 'XTR',
    prices: [{ label: 'Monq Plus (30 дней)', amount: MONQ_PLUS_PRICE_STARS }],
  });

  if (!invoiceUrl || !invoiceUrl.startsWith('http')) {
    res.status(502).json({
      error: 'Не удалось создать счёт Telegram Stars. Попробуйте ещё раз.',
    });
    return;
  }

  if (starsInvoices.size > 500) {
    const oldest = starsInvoices.keys().next().value;
    if (oldest) starsInvoices.delete(oldest);
  }

  const invoice: StarsInvoice = {
    invoiceId,
    uid,
    telegramHandle: telegramHandle || '@monq_user',
    ...(telegramId ? { telegramId } : {}),
    ...(referredByUid ? { referredByUid } : {}),
    amountStars: MONQ_PLUS_PRICE_STARS,
    currency: 'XTR',
    invoiceUrl,
    status: 'pending',
    createdAt: now,
    expiresAt: now + 60 * 60 * 1000,
  };
  starsInvoices.set(invoice.invoiceId, invoice);
  saveStarsInvoicesStore();

  res.json({
    invoiceId: invoice.invoiceId,
    invoiceUrl: invoice.invoiceUrl,
    amountStars: invoice.amountStars,
    currency: 'XTR',
    status: invoice.status,
    expiresAt: invoice.expiresAt,
  });
});

app.get('/api/payment/stars/check/:invoiceId', (req, res) => {
  const invoiceId = String(req.params.invoiceId || '');
  if (!/^inv_[a-zA-Z0-9_]{6,48}$/.test(invoiceId)) {
    res.status(400).json({ error: 'Некорректный ID счёта' });
    return;
  }

  const invoice = starsInvoices.get(invoiceId);
  if (!invoice) {
    res.status(404).json({ error: 'Счёт не найден или устарел' });
    return;
  }

  if (invoice.status === 'paid' && invoice.txHash) {
    const signature = crypto
      .createHmac('sha256', RECEIPT_SECRET)
      .update(`${invoice.invoiceId}:${invoice.uid}:${invoice.txHash}`)
      .digest('hex');
    res.json({
      invoiceId: invoice.invoiceId,
      status: 'paid',
      paid: true,
      txHash: invoice.txHash,
      signature,
      amountStars: invoice.amountStars,
      currency: 'XTR',
    });
    return;
  }

  if (Date.now() > invoice.expiresAt) {
    if (invoice.status !== 'expired') {
      invoice.status = 'expired';
      saveStarsInvoicesStore();
    }
    res.json({ invoiceId: invoice.invoiceId, status: 'expired', paid: false });
    return;
  }

  res.json({
    invoiceId: invoice.invoiceId,
    status: invoice.status,
    paid: false,
    amountStars: invoice.amountStars,
    currency: 'XTR',
    expiresAt: invoice.expiresAt,
  });
});

// --- Platega (199 RUB / 30 days) & Platega Test Payment Endpoints ---
app.post('/api/payment/platega/create', async (req, res) => {
  const uid = typeof req.body?.uid === 'string' ? req.body.uid.trim() : '';
  const telegramHandle =
    typeof req.body?.telegramHandle === 'string'
      ? req.body.telegramHandle.trim().slice(0, 64)
      : '@monq_user';
  const telegramId =
    typeof req.body?.telegramId === 'string' ? req.body.telegramId.trim().slice(0, 64) : undefined;
  const rawReferredBy =
    typeof req.body?.referredByUid === 'string' ? req.body.referredByUid.trim() : '';
  const referredByUid =
    rawReferredBy &&
    rawReferredBy !== uid &&
    /^[a-zA-Z0-9_-]{3,128}$/.test(rawReferredBy)
      ? rawReferredBy
      : undefined;
  const method: 'sbp' | 'card' = req.body?.method === 'card' ? 'card' : 'sbp';

  if (!uid || !/^[a-zA-Z0-9_-]{3,128}$/.test(uid)) {
    res.status(400).json({ error: 'Сначала авторизуйтесь в профиле Monq' });
    return;
  }

  const now = Date.now();
  const invoiceId = `plt_${now.toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
  const reqOrigin =
    req.headers.host && !/localhost|127\.0\.0\.1/i.test(String(req.headers.host))
      ? `${req.protocol || 'https'}://${req.headers.host}`
      : PUBLIC_APP_URL;

  if (!PLATEGA_TEST_MODE && PLATEGA_MERCHANT_ID && PLATEGA_SECRET) {
    try {
      const plategaMethodId = method === 'card' ? 11 : 2;
      const upstream = await fetch('https://app.platega.io/transaction/process', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-MerchantId': PLATEGA_MERCHANT_ID,
          'X-Secret': PLATEGA_SECRET,
        },
        body: JSON.stringify({
          paymentMethod: plategaMethodId,
          paymentDetails: {
            amount: MONQ_PLUS_PRICE_RUB,
            currency: 'RUB',
          },
          description: 'Подписка Monq Plus на 30 дней',
          return: `${reqOrigin}/?plus=paid&inv=${encodeURIComponent(invoiceId)}`,
          failedUrl: `${reqOrigin}/?plus=failed&inv=${encodeURIComponent(invoiceId)}`,
          payload: invoiceId,
        }),
        signal: AbortSignal.timeout(8000),
      });
      const json = (await upstream.json().catch(() => null)) as {
        transactionId?: string;
        id?: string;
        redirect?: string;
        paymentUrl?: string;
        url?: string;
        message?: string;
      } | null;
      const paymentUrl = json?.redirect || json?.paymentUrl || json?.url || '';
      const plategaTxId = String(json?.transactionId || json?.id || '').trim();
      if (!upstream.ok || !paymentUrl) {
        res.status(502).json({
          error: json?.message || 'Не удалось создать платёж в Platega. Попробуйте позже.',
        });
        return;
      }

      if (plategaInvoices.size > 500) {
        const oldest = plategaInvoices.keys().next().value;
        if (oldest) plategaInvoices.delete(oldest);
      }
      const invoice: PlategaInvoice = {
        invoiceId,
        ...(plategaTxId ? { plategaTxId } : {}),
        uid,
        telegramHandle: telegramHandle || '@monq_user',
        ...(telegramId ? { telegramId } : {}),
        ...(referredByUid ? { referredByUid } : {}),
        amountRub: MONQ_PLUS_PRICE_RUB,
        currency: 'RUB',
        method,
        mode: 'live',
        paymentUrl,
        status: 'pending',
        createdAt: now,
        expiresAt: now + 60 * 60 * 1000,
      };
      plategaInvoices.set(invoiceId, invoice);
      savePlategaInvoicesStore();
      res.json({
        invoiceId: invoice.invoiceId,
        paymentUrl: invoice.paymentUrl,
        amountRub: invoice.amountRub,
        currency: invoice.currency,
        method: invoice.method,
        mode: invoice.mode,
        status: invoice.status,
        expiresAt: invoice.expiresAt,
      });
      return;
    } catch {
      res.status(502).json({ error: 'Шлюз Platega временно недоступен' });
      return;
    }
  }

  // Platega Test mode (active when PLATEGA_TEST_MODE=true or Platega keys are not yet configured)
  if (plategaInvoices.size > 500) {
    const oldest = plategaInvoices.keys().next().value;
    if (oldest) plategaInvoices.delete(oldest);
  }
  const testUrl = `/platega-test?id=${encodeURIComponent(invoiceId)}`;
  const invoice: PlategaInvoice = {
    invoiceId,
    uid,
    telegramHandle: telegramHandle || '@monq_user',
    ...(telegramId ? { telegramId } : {}),
    ...(referredByUid ? { referredByUid } : {}),
    amountRub: MONQ_PLUS_PRICE_RUB,
    currency: 'RUB',
    method,
    mode: 'test',
    paymentUrl: testUrl,
    status: 'pending',
    createdAt: now,
    expiresAt: now + 60 * 60 * 1000,
  };
  plategaInvoices.set(invoiceId, invoice);
  savePlategaInvoicesStore();

  res.json({
    invoiceId: invoice.invoiceId,
    paymentUrl: invoice.paymentUrl,
    amountRub: invoice.amountRub,
    currency: invoice.currency,
    method: invoice.method,
    mode: invoice.mode,
    status: invoice.status,
    expiresAt: invoice.expiresAt,
  });
});

app.get('/api/payment/platega/check/:invoiceId', async (req, res) => {
  const invoiceId = String(req.params.invoiceId || '').trim();
  if (!/^plt_[a-zA-Z0-9_]{6,48}$/.test(invoiceId)) {
    res.status(400).json({ error: 'Некорректный ID платежа' });
    return;
  }
  const invoice = plategaInvoices.get(invoiceId);
  if (!invoice) {
    res.status(404).json({ error: 'Платёж не найден или устарел' });
    return;
  }

  // Poll live Platega transaction status if still pending and credentials exist
  if (
    invoice.status === 'pending' &&
    invoice.mode === 'live' &&
    invoice.plategaTxId &&
    PLATEGA_MERCHANT_ID &&
    PLATEGA_SECRET
  ) {
    try {
      const checkResp = await fetch(
        `https://app.platega.io/transaction/${encodeURIComponent(invoice.plategaTxId)}`,
        {
          headers: {
            'X-MerchantId': PLATEGA_MERCHANT_ID,
            'X-Secret': PLATEGA_SECRET,
          },
          signal: AbortSignal.timeout(4500),
        }
      );
      if (checkResp.ok) {
        const data = (await checkResp.json().catch(() => null)) as { status?: string } | null;
        const st = String(data?.status || '').toUpperCase();
        if (st === 'CONFIRMED' || st === 'PAID' || st === 'SUCCESS' || st === 'COMPLETED') {
          await markPlategaInvoicePaid(invoice, `platega_${invoice.plategaTxId}`);
        } else if (st === 'CANCELED' || st === 'CANCELLED' || st === 'EXPIRED' || st === 'FAILED') {
          invoice.status = 'cancelled';
          savePlategaInvoicesStore();
        }
      }
    } catch {
      // ignore transient poll error
    }
  }

  if (invoice.status === 'paid' && invoice.txHash) {
    const signature = crypto
      .createHmac('sha256', RECEIPT_SECRET)
      .update(`${invoice.invoiceId}:${invoice.uid}:${invoice.txHash}`)
      .digest('hex');
    res.json({
      invoiceId: invoice.invoiceId,
      status: 'paid',
      paid: true,
      txHash: invoice.txHash,
      signature,
      amountRub: invoice.amountRub,
      currency: 'RUB',
      mode: invoice.mode,
    });
    return;
  }

  if (invoice.status === 'cancelled') {
    res.json({ invoiceId: invoice.invoiceId, status: 'cancelled', paid: false, mode: invoice.mode });
    return;
  }

  if (Date.now() > invoice.expiresAt) {
    if (invoice.status !== 'expired') {
      invoice.status = 'expired';
      savePlategaInvoicesStore();
    }
    res.json({ invoiceId: invoice.invoiceId, status: 'expired', paid: false, mode: invoice.mode });
    return;
  }

  res.json({
    invoiceId: invoice.invoiceId,
    status: invoice.status,
    paid: false,
    amountRub: invoice.amountRub,
    currency: 'RUB',
    mode: invoice.mode,
    expiresAt: invoice.expiresAt,
  });
});

app.post('/api/payment/platega/test-complete', async (req, res) => {
  const invoiceId = typeof req.body?.invoiceId === 'string' ? req.body.invoiceId.trim() : '';
  const action = req.body?.action === 'cancelled' ? 'cancelled' : 'paid';
  if (!/^plt_[a-zA-Z0-9_]{6,48}$/.test(invoiceId)) {
    res.status(400).json({ ok: false, error: 'Некорректный ID тестового платежа' });
    return;
  }
  const invoice = plategaInvoices.get(invoiceId);
  if (!invoice) {
    res.status(404).json({ ok: false, error: 'Тестовый счёт не найден' });
    return;
  }
  if (invoice.mode !== 'test') {
    res.status(403).json({ ok: false, error: 'Тестовое подтверждение доступно только в режиме Platega Test' });
    return;
  }

  if (action === 'cancelled') {
    invoice.status = 'cancelled';
    savePlategaInvoicesStore();
    res.json({ ok: true, paid: false, status: 'cancelled' });
    return;
  }

  const txHash = invoice.txHash || `platega_test_${invoice.invoiceId}`;
  await markPlategaInvoicePaid(invoice, txHash);
  res.json({
    ok: true,
    paid: true,
    status: 'paid',
    txHash,
    amountRub: invoice.amountRub,
    currency: 'RUB',
  });
});

app.post('/api/payment/platega/webhook', async (req, res) => {
  try {
    if (PLATEGA_MERCHANT_ID && PLATEGA_SECRET) {
      const mId = String(req.headers['x-merchantid'] || '');
      const sec = String(req.headers['x-secret'] || '');
      if (mId !== PLATEGA_MERCHANT_ID || sec !== PLATEGA_SECRET) {
        res.status(401).json({ ok: false });
        return;
      }
    }
    const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
    const status = String(body.status || '').toUpperCase();
    const payloadId = String(body.payload || '').trim();
    const txId = String(body.id || body.transactionId || '').trim();

    let target: PlategaInvoice | undefined = payloadId ? plategaInvoices.get(payloadId) : undefined;
    if (!target && txId) {
      for (const inv of plategaInvoices.values()) {
        if (inv.plategaTxId === txId) {
          target = inv;
          break;
        }
      }
    }

    if (target) {
      if (status === 'CONFIRMED' || status === 'PAID' || status === 'SUCCESS' || status === 'COMPLETED') {
        await markPlategaInvoicePaid(target, `platega_${txId || target.invoiceId}`);
      } else if (status === 'CANCELED' || status === 'CANCELLED' || status === 'FAILED' || status === 'EXPIRED') {
        target.status = 'cancelled';
        savePlategaInvoicesStore();
      }
    }
    res.json({ ok: true });
  } catch {
    res.json({ ok: true });
  }
});

function renderStandalonePageShell(title: string, activeSlug: 'offer' | 'privacy' | 'consent' | 'support' | 'platega-test', bodyHtml: string): string {
  const navLink = (slug: 'offer' | 'privacy' | 'consent' | 'support', label: string, href: string) =>
    `<a href="${href}" class="nav-link${activeSlug === slug ? ' active' : ''}">${label}</a>`;
  return `<!doctype html>
<html lang="ru">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
  <meta name="theme-color" content="#000000" />
  <title>${escapeTgHtml(title)} — Monq</title>
  <style>
    *, *::before, *::after { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      width: 100%;
      max-width: 100%;
      overflow-x: hidden;
      background: #070709;
      color: #e4e4e7;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
      line-height: 1.65;
      -webkit-font-smoothing: antialiased;
    }
    a { color: #38bdf8; text-decoration: none; }
    a:hover { text-decoration: underline; }
    .topbar {
      border-bottom: 1px solid rgba(255,255,255,0.1);
      padding: 14px 16px;
      background: #070709;
    }
    .topbar-inner {
      max-width: 820px;
      margin: 0 auto;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
    .brand {
      display: inline-flex;
      align-items: center;
      gap: 10px;
      color: #ffffff;
      font-weight: 700;
      font-size: 16px;
    }
    .nav {
      display: flex;
      flex-wrap: wrap;
      gap: 14px;
      font-size: 13px;
    }
    .nav-link { color: #a1a1aa; padding: 6px 0; }
    .nav-link.active { color: #ffffff; border-bottom: 2px solid #ffffff; }
    .wrap {
      max-width: 820px;
      margin: 0 auto;
      padding: 24px 16px 56px;
    }
    h1 {
      margin: 0 0 8px;
      font-size: 24px;
      line-height: 1.25;
      color: #ffffff;
    }
    .meta {
      font-size: 13px;
      color: #71717a;
      margin: 0 0 22px;
    }
    h2 {
      margin: 26px 0 10px;
      font-size: 16px;
      color: #ffffff;
    }
    p, li {
      font-size: 14px;
      color: #d4d4d8;
      margin: 0 0 10px;
      overflow-wrap: anywhere;
    }
    ul { margin: 0 0 12px; padding-left: 20px; }
    .box {
      margin: 18px 0;
      padding: 16px;
      background: rgba(255,255,255,0.03);
      border: 1px solid rgba(255,255,255,0.1);
      border-radius: 10px;
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(230px, 1fr));
      gap: 12px;
      margin: 16px 0;
    }
    .tariff-card {
      padding: 16px;
      background: rgba(255,255,255,0.03);
      border: 1px solid rgba(255,255,255,0.12);
      border-radius: 10px;
    }
    .tariff-price {
      font-size: 22px;
      font-weight: 700;
      color: #ffffff;
      margin: 4px 0 8px;
    }
    .field {
      width: 100%;
      max-width: 100%;
      min-height: 44px;
      padding: 10px 12px;
      border-radius: 8px;
      border: 1px solid rgba(255,255,255,0.15);
      background: #0d0e12;
      color: #ffffff;
      font-size: 14px;
      font-family: inherit;
      margin-top: 6px;
    }
    textarea.field { min-height: 110px; resize: vertical; }
    .form-row { margin-bottom: 14px; }
    .form-label { display: block; font-size: 13px; color: #a1a1aa; }
    .closing-bold { margin-top: 22px; color: #ffffff; font-weight: 600; }
    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-height: 46px;
      padding: 12px 18px;
      border-radius: 10px;
      border: none;
      font-size: 14px;
      font-weight: 600;
      cursor: pointer;
      text-decoration: none;
      width: 100%;
    }
    .btn-primary { background: #38bdf8; color: #09090b; }
    .btn-primary:hover { background: #7dd3fc; text-decoration: none; }
    .btn-ghost {
      margin-top: 10px;
      background: transparent;
      color: #a1a1aa;
      border: 1px solid rgba(255,255,255,0.14);
    }
  </style>
</head>
<body>
  <header class="topbar">
    <div class="topbar-inner">
      <a href="/" class="brand">Monq Music</a>
      <nav class="nav">
        ${navLink('offer', 'Соглашение', '/offer')}
        ${navLink('privacy', 'Политика', '/privacy')}
        ${navLink('consent', 'Согласие ПДн', '/consent')}
        ${navLink('support', 'Поддержка и тарифы', '/support')}
      </nav>
    </div>
  </header>
  <main class="wrap">
    ${bodyHtml}
  </main>
</body>
</html>`;
}

function renderLegalDocBodyHtml(doc: LegalDocumentData): string {
  const parts: string[] = [];
  parts.push(`<h1>${escapeTgHtml(doc.title)}</h1>`);
  parts.push(`<p class="meta">${escapeTgHtml(doc.subtitle)}</p>`);
  if (doc.intro) {
    parts.push(`<div class="box"><p style="margin-bottom:0">${escapeTgHtml(doc.intro)}</p></div>`);
  }
  for (const section of doc.sections) {
    parts.push(`<h2>${escapeTgHtml(section.title)}</h2>`);
    for (const p of section.paragraphs) {
      parts.push(`<p${p.strong ? ' style="font-weight:600;color:#fff"' : ''}>${escapeTgHtml(p.text)}</p>`);
      if (p.bullets && p.bullets.length > 0) {
        parts.push('<ul>');
        for (const bullet of p.bullets) {
          parts.push(`<li>${escapeTgHtml(bullet)}</li>`);
        }
        parts.push('</ul>');
      }
    }
  }
  if (doc.closingBold) {
    parts.push(`<p class="closing-bold">${escapeTgHtml(doc.closingBold)}</p>`);
  }
  return parts.join('\n');
}

interface SupportTicketRecord {
  ticketId: string;
  contact: string;
  topic: string;
  invoiceId?: string;
  message: string;
  createdAt: number;
}

const supportTicketsStorePath = path.resolve(uploadsDir, 'monq_support_tickets.json');
const supportTicketsList: SupportTicketRecord[] = [];

try {
  if (supportTicketsStorePath.startsWith(uploadsDir + path.sep) && fs.existsSync(supportTicketsStorePath)) {
    const parsed = JSON.parse(fs.readFileSync(supportTicketsStorePath, 'utf-8')) as {
      tickets?: SupportTicketRecord[];
    };
    if (Array.isArray(parsed?.tickets)) {
      supportTicketsList.push(...parsed.tickets.slice(-200));
    }
  }
} catch {
  // Non-fatal
}

function saveSupportTicket(ticket: SupportTicketRecord) {
  supportTicketsList.push(ticket);
  if (supportTicketsList.length > 300) {
    supportTicketsList.splice(0, supportTicketsList.length - 300);
  }
  try {
    if (!supportTicketsStorePath.startsWith(uploadsDir + path.sep)) return;
    fs.writeFileSync(
      supportTicketsStorePath,
      JSON.stringify({ tickets: supportTicketsList }),
      'utf-8'
    );
  } catch {
    // Non-fatal
  }
}

app.post('/api/support/ticket', (req, res) => {
  const contact = typeof req.body?.contact === 'string' ? req.body.contact.trim().slice(0, 140) : '';
  const topic = typeof req.body?.topic === 'string' ? req.body.topic.trim().slice(0, 120) : 'Вопрос по сервису';
  const invoiceId = typeof req.body?.invoiceId === 'string' ? req.body.invoiceId.trim().slice(0, 80) : '';
  const message = typeof req.body?.message === 'string' ? req.body.message.trim().slice(0, 2000) : '';

  if (!contact || !message) {
    return res.status(400).json({ error: 'Укажите контакт для ответа и текст обращения.' });
  }

  const ticketId = `TCK-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  const ticket: SupportTicketRecord = {
    ticketId,
    contact,
    topic: topic || 'Вопрос по сервису',
    ...(invoiceId ? { invoiceId } : {}),
    message,
    createdAt: Date.now(),
  };
  saveSupportTicket(ticket);

  return res.json({
    ok: true,
    ticketId,
    message: `Обращение ${ticketId} зарегистрировано. Ответ поступит в течение 1–3 рабочих дней.`,
  });
});

app.get(['/privacy', '/privacy-policy'], (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(
    renderStandalonePageShell(
      PRIVACY_DOC.title,
      'privacy',
      renderLegalDocBodyHtml(PRIVACY_DOC)
    )
  );
});

app.get(['/offer', '/terms'], (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(
    renderStandalonePageShell(
      AGREEMENT_DOC.title,
      'offer',
      renderLegalDocBodyHtml(AGREEMENT_DOC)
    )
  );
});

app.get('/consent', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(
    renderStandalonePageShell(
      CONSENT_DOC.title,
      'consent',
      renderLegalDocBodyHtml(CONSENT_DOC)
    )
  );
});

app.get('/support', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(
    renderStandalonePageShell(
      'Поддержка, тарифы и тикет-система',
      'support',
      `<h1>Поддержка и тарифы сервиса Monq</h1>
      <p class="meta">Актуально на ${LEGAL_DOCS_UPDATED_AT} · Домен: monqservice.duckdns.org · Бот поддержки: @MonqMusic_bot</p>

      <h2>Актуальные цены и тарифы</h2>
      <div class="grid">
        <div class="tariff-card">
          <div style="font-size:13px;color:#a1a1aa">Тариф «Ознакомительный период»</div>
          <div class="tariff-price">0 ₽ / 7 дней</div>
          <p style="margin-bottom:0">Полный доступ к потоковому музыкальному плееру, персональной «Волне» и медиатеке на первые 7 календарных дней с момента первого входа. Карта не требуется.</p>
        </div>
        <div class="tariff-card">
          <div style="font-size:13px;color:#38bdf8">Тариф «Monq Plus»</div>
          <div class="tariff-price">${MONQ_PLUS_PRICE_RUB} ₽ / 30 дней</div>
          <p>Безлимитный доступ к музыке, синхронизация плейлистов и избранного между устройствами, комнаты «Слушать вдвоём». Разовая ручная оплата через Platega (СБП НСПК или карта РФ), без скрытых автосписаний.</p>
          <button id="buy-plus-btn" type="button" class="btn btn-primary" style="width:100%;margin-top:6px;">Купить · ${MONQ_PLUS_PRICE_RUB} ₽</button>
          <div id="buy-plus-stub" style="display:none;margin-top:10px;padding:10px 12px;border-radius:10px;background:rgba(245,158,11,0.12);border:1px solid rgba(245,158,11,0.3);color:#fcd34d;font-size:12px;line-height:1.5;">
            Оплата пока недоступна — платёжная система находится на этапе подключения.
            <div style="margin-top:6px;">
              <a href="/?plus=1" style="color:#38bdf8;text-decoration:underline;">Перейти к оформлению (Platega Test API) →</a>
            </div>
          </div>
        </div>
      </div>

      <h2>Прямые контакты поддержки</h2>
      <div class="box">
        <p><strong>Личный Telegram-бот поддержки (не группа):</strong> <a href="https://t.me/MonqMusic_bot" target="_blank" rel="noopener">@MonqMusic_bot</a> (команда <code>/support</code>).</p>
        <p><strong>Оформление возврата:</strong> при технических сбоях или непредоставлении доступа обратитесь в течение 24 часов с момента оплаты, указав Telegram <code>@username</code> и ID счёта (<code>plt_...</code>). Срок рассмотрения — 1–3 рабочих дня.</p>
        <p style="margin-bottom:0"><strong>Документы сервиса:</strong> <a href="/offer">Пользовательское соглашение</a> · <a href="/privacy">Политика конфиденциальности</a> · <a href="/consent">Согласие ПДн</a></p>
      </div>

      <h2>Тикет-система поддержки</h2>
      <form id="ticket-form" class="box">
        <div class="form-row">
          <label class="form-label" for="t-contact">Ваш Telegram @username или Email для ответа *</label>
          <input id="t-contact" name="contact" type="text" class="field" placeholder="@username или name@example.com" required />
        </div>
        <div class="form-row">
          <label class="form-label" for="t-topic">Тема обращения</label>
          <select id="t-topic" name="topic" class="field">
            <option value="Оплата Monq Plus (199 ₽)">Оплата Monq Plus (199 ₽)</option>
            <option value="Возврат средств">Возврат средств</option>
            <option value="Удаление или выгрузка ПДн">Удаление или выгрузка ПДн</option>
            <option value="Технический вопрос по плееру">Технический вопрос по плееру</option>
          </select>
        </div>
        <div class="form-row">
          <label class="form-label" for="t-invoice">Номер заказа / счёта (если есть)</label>
          <input id="t-invoice" name="invoiceId" type="text" class="field" placeholder="plt_..." />
        </div>
        <div class="form-row">
          <label class="form-label" for="t-message">Описание вопроса *</label>
          <textarea id="t-message" name="message" class="field" placeholder="Опишите ситуацию или укажите детали платежа" required></textarea>
        </div>
        <button id="t-submit" type="submit" class="btn btn-primary">Отправить тикет в поддержку</button>
        <p id="t-result" style="margin-top:12px;margin-bottom:0;font-size:13px;color:#38bdf8;display:none;"></p>
      </form>

      <a href="/" class="btn btn-ghost">Вернуться в плеер Monq</a>

      <script>
        (function() {
          var buyBtn = document.getElementById('buy-plus-btn');
          var buyStub = document.getElementById('buy-plus-stub');
          var plategaLive = ${JSON.stringify(Boolean(!PLATEGA_TEST_MODE && PLATEGA_MERCHANT_ID && PLATEGA_SECRET))};
          if (buyBtn) {
            buyBtn.addEventListener('click', function() {
              if (plategaLive) {
                window.location.href = '/?plus=1';
              } else if (buyStub) {
                buyStub.style.display = 'block';
              }
            });
          }
          var form = document.getElementById('ticket-form');
          var btn = document.getElementById('t-submit');
          var resEl = document.getElementById('t-result');
          if (!form) return;
          form.addEventListener('submit', function(e) {
            e.preventDefault();
            btn.disabled = true;
            resEl.style.display = 'block';
            resEl.style.color = '#a1a1aa';
            resEl.textContent = 'Отправка тикета...';
            fetch('/api/support/ticket', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                contact: document.getElementById('t-contact').value,
                topic: document.getElementById('t-topic').value,
                invoiceId: document.getElementById('t-invoice').value,
                message: document.getElementById('t-message').value
              })
            })
            .then(function(r) { return r.json(); })
            .then(function(data) {
              if (data && data.ok) {
                resEl.style.color = '#34d399';
                resEl.textContent = data.message;
                form.reset();
              } else {
                resEl.style.color = '#fb7185';
                resEl.textContent = (data && data.error) ? data.error : 'Не удалось отправить тикет.';
              }
              btn.disabled = false;
            })
            .catch(function() {
              resEl.style.color = '#fb7185';
              resEl.textContent = 'Ошибка сети. Попробуйте написать напрямую в @MonqMusic_bot.';
              btn.disabled = false;
            });
          });
        })();
      </script>`
    )
  );
});

app.get('/platega-test', (req, res) => {
  const invoiceId = typeof req.query.id === 'string' ? req.query.id.trim() : '';
  const inv = invoiceId ? plategaInvoices.get(invoiceId) : undefined;
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  if (!inv) {
    res.send(
      renderStandalonePageShell(
        'Platega Test',
        'platega-test',
        `<h1>Platega Test · Счёт не найден</h1>
        <p class="meta">Срок действия тестового счёта истёк либо не указан ID платежа.</p>
        <a href="/?plus=1" class="btn btn-primary">Вернуться в Monq Plus</a>`
      )
    );
    return;
  }
  const safeId = escapeTgHtml(inv.invoiceId);
  const safeHandle = escapeTgHtml(inv.telegramHandle || '@monq_user');
  const methodLabel = inv.method === 'card' ? 'Банковская карта РФ' : 'СБП · QR';
  res.send(
    renderStandalonePageShell(
      'Platega Test · Оплата 199 ₽',
      'platega-test',
      `<h1>Platega Test</h1>
      <p class="meta">Тестовый платёжный терминал · Подписка Monq Plus</p>
      <div class="box">
        <p><strong>Заказ:</strong> <code>${safeId}</code></p>
        <p><strong>Профиль:</strong> ${safeHandle}</p>
        <p><strong>Способ:</strong> ${methodLabel}</p>
        <p style="margin-bottom:0;font-size:18px;color:#fff"><strong>К оплате: ${inv.amountRub} ₽</strong></p>
      </div>
      <div id="status-msg" style="margin-bottom:14px;font-size:13px;color:#a1a1aa"></div>
      <button id="pay-btn" type="button" class="btn btn-primary">Оплатить ${inv.amountRub} ₽ (Platega Test)</button>
      <button id="cancel-btn" type="button" class="btn btn-ghost">Отменить и вернуться</button>
      <script>
        (function(){
          var id = ${JSON.stringify(inv.invoiceId)};
          var msg = document.getElementById('status-msg');
          var payBtn = document.getElementById('pay-btn');
          var cancelBtn = document.getElementById('cancel-btn');
          function send(action){
            payBtn.disabled = true;
            cancelBtn.disabled = true;
            msg.textContent = 'Обрабатываем...';
            fetch('/api/payment/platega/test-complete', {
              method: 'POST',
              headers: {'Content-Type': 'application/json'},
              body: JSON.stringify({ invoiceId: id, action: action })
            }).then(function(r){ return r.json(); }).then(function(d){
              if (d && d.paid) {
                msg.style.color = '#34d399';
                msg.textContent = 'Оплата 199 ₽ подтверждена! Возвращаем в Monq...';
                setTimeout(function(){ window.location.href = '/?plus=1'; }, 700);
              } else {
                window.location.href = '/?plus=1';
              }
            }).catch(function(){
              payBtn.disabled = false;
              cancelBtn.disabled = false;
              msg.style.color = '#fb7185';
              msg.textContent = 'Ошибка соединения с сервером.';
            });
          }
          payBtn.addEventListener('click', function(){ send('paid'); });
          cancelBtn.addEventListener('click', function(){ send('cancelled'); });
        })();
      </script>`
    )
  );
});

app.get('/api/referral/status', (req, res) => {
  const uid = typeof req.query.uid === 'string' ? req.query.uid.trim() : '';
  if (!uid || !/^[a-zA-Z0-9_-]{3,128}$/.test(uid)) {
    res.status(400).json({ error: 'Invalid uid' });
    return;
  }
  const refRec = referralsMap.get(uid);
  const now = Date.now();
  const bonusPlusUntil = refRec?.bonusPlusUntil || 0;
  res.json({
    uid,
    bonusPlusUntil,
    bonusDaysRemaining:
      bonusPlusUntil > now ? Math.ceil((bonusPlusUntil - now) / (24 * 60 * 60 * 1000)) : 0,
    referralCreditsCount: refRec?.referralCreditsCount || 0,
  });
});

// --- Fast Telegram Account Login & Workspace Sync (No Google Required) ---
app.post('/api/telegram/login-session', async (_req, res) => {
  if (BOT_TOKEN && !botUsername) {
    try {
      const me = await tgApiRequest<{ id: number; username?: string; first_name?: string }>('getMe');
      if (me?.username) {
        botUsername = me.username;
        botFirstName = me.first_name || 'Monq';
      }
    } catch {
      // ignore
    }
  }
  const effectiveBotUsername = botUsername || 'MonqMusic_bot';
  const token = crypto.randomBytes(6).toString('hex');
  const now = Date.now();
  if (tgLoginSessions.size > 300) {
    const firstKey = tgLoginSessions.keys().next().value;
    if (firstKey) tgLoginSessions.delete(firstKey);
  }
  tgLoginSessions.set(token, {
    token,
    status: 'pending',
    createdAt: now,
    expiresAt: now + 5 * 60 * 1000,
  });
  res.json({
    token,
    botDeepLink: `https://t.me/${effectiveBotUsername}?start=login_${token}`,
    botUsername: effectiveBotUsername,
    expiresAt: now + 5 * 60 * 1000,
  });
});

app.get('/api/telegram/login-status/:token', (req, res) => {
  const token = String(req.params.token || '').trim();
  if (!/^[a-f0-9]{8,24}$/.test(token)) {
    res.status(400).json({ status: 'invalid' });
    return;
  }
  const sess = tgLoginSessions.get(token);
  if (!sess) {
    res.status(404).json({ status: 'expired' });
    return;
  }
  if (sess.status === 'confirmed' && sess.user) {
    const acc = tgAccountsMap.get(String(sess.user.id));
    const tgUid = `tg_${sess.user.id}`;
    const ws = workspacesMap.get(tgUid) || (acc?.linkedUid ? workspacesMap.get(acc.linkedUid) : undefined);
    const lifetimePlus = Boolean(acc?.lifetimePlus || ws?.lifetimePlus || promoOwnersMap.has(tgUid));
    const paidPlusUntil = Math.max(Number(acc?.paidPlusUntil || 0), Number(ws?.paidPlusUntil || 0));
    const subActive = Boolean(lifetimePlus || paidPlusUntil > Date.now());
    res.json({
      status: 'confirmed',
      confirmed: true,
      user: sess.user,
      firstSeenAt: acc?.firstSeenAt ?? ws?.firstSeenAt ?? Date.now(),
      subscriptionActive: subActive,
      lifetimePlus,
      paidPlusUntil,
    });
    return;
  }
  if (Date.now() > sess.expiresAt) {
    tgLoginSessions.delete(token);
    res.json({ status: 'expired', confirmed: false });
    return;
  }
  res.json({ status: 'pending', confirmed: false });
});

app.get('/api/account/workspace', (req, res) => {
  const uid = typeof req.query.uid === 'string' ? req.query.uid.trim() : '';
  if (!uid || !/^[a-zA-Z0-9_-]{3,128}$/.test(uid)) {
    res.status(400).json({ error: 'Invalid uid' });
    return;
  }
  const now = Date.now();
  const ws = workspacesMap.get(uid) || null;
  const acc = uid.startsWith('tg_') ? tgAccountsMap.get(uid.slice(3)) : undefined;
  const lifetimePlus = Boolean(
    acc?.lifetimePlus ||
      ws?.lifetimePlus ||
      promoOwnersMap.has(uid) ||
      (uid.startsWith('tg_') && promoOwnersMap.has(uid.slice(3)))
  );
  const paidPlusUntil = Math.max(Number(acc?.paidPlusUntil || 0), Number(ws?.paidPlusUntil || 0));
  const subscriptionActive = Boolean(lifetimePlus || paidPlusUntil > now);

  const rawProfileCreatedAt = Number((ws?.profile as { createdAt?: unknown } | undefined)?.createdAt || 0);
  const validProfileCreatedAt =
    Number.isFinite(rawProfileCreatedAt) && rawProfileCreatedAt > 1_700_000_000_000 && rawProfileCreatedAt <= now
      ? rawProfileCreatedAt
      : 0;
  const firstSeenCandidates = [acc?.firstSeenAt, ws?.firstSeenAt, validProfileCreatedAt].filter(
    (v): v is number => typeof v === 'number' && Number.isFinite(v) && v > 1_700_000_000_000
  );
  const firstSeenAt = firstSeenCandidates.length > 0 ? Math.min(...firstSeenCandidates) : null;

  const refRec = referralsMap.get(uid);
  const profileBonusUntil = Number((ws?.profile as { bonusPlusUntil?: number } | undefined)?.bonusPlusUntil || 0);
  const bonusPlusUntil = Math.max(refRec?.bonusPlusUntil || 0, profileBonusUntil);
  const referralCreditsCount = Math.max(
    refRec?.referralCreditsCount || 0,
    Number((ws?.profile as { referralCreditsCount?: number } | undefined)?.referralCreditsCount || 0)
  );

  const sanitizedWorkspace = ws
    ? {
        ...ws,
        profile: {
          ...ws.profile,
          subscriptionActive,
          lifetimePlus,
          paidPlusUntil,
          bonusPlusUntil,
        },
      }
    : null;

  res.json({
    found: Boolean(ws),
    workspace: sanitizedWorkspace,
    subscriptionActive,
    lifetimePlus,
    paidPlusUntil,
    firstSeenAt,
    bonusPlusUntil,
    referralCreditsCount,
  });
});

app.put('/api/account/workspace', (req, res) => {
  const uid = typeof req.body?.uid === 'string' ? req.body.uid.trim() : '';
  if (!uid || !/^[a-zA-Z0-9_-]{3,128}$/.test(uid)) {
    res.status(400).json({ error: 'Invalid uid' });
    return;
  }

  const prev = workspacesMap.get(uid);
  const acc = uid.startsWith('tg_') ? tgAccountsMap.get(uid.slice(3)) : undefined;
  const now = Date.now();
  const rawIncoming: Record<string, unknown> =
    req.body?.profile && typeof req.body.profile === 'object'
      ? (req.body.profile as Record<string, unknown>)
      : prev?.profile || { uid };

  const serverLifetime = Boolean(prev?.lifetimePlus || acc?.lifetimePlus || promoOwnersMap.has(uid));
  const serverPaidUntil = Math.max(Number(prev?.paidPlusUntil || 0), Number(acc?.paidPlusUntil || 0));
  const serverSubActive = Boolean(serverLifetime || serverPaidUntil > now);

  // Preserve earliest valid firstSeenAt (never allow resetting the 7-day trial forward)
  const incomingCreated = Number(rawIncoming.createdAt || 0);
  const validIncomingCreated =
    Number.isFinite(incomingCreated) && incomingCreated > 1_700_000_000_000 && incomingCreated <= now
      ? incomingCreated
      : now;
  const firstSeenCandidates = [prev?.firstSeenAt, acc?.firstSeenAt, validIncomingCreated].filter(
    (v): v is number => typeof v === 'number' && Number.isFinite(v) && v > 1_700_000_000_000
  );
  const effectiveFirstSeenAt = firstSeenCandidates.length > 0 ? Math.min(...firstSeenCandidates) : now;

  // Never trust client-supplied subscriptionActive/lifetimePlus/paidPlusUntil
  const incomingProfile: Record<string, unknown> = {
    ...rawIncoming,
    uid,
    subscriptionActive: serverSubActive,
    lifetimePlus: serverLifetime,
    paidPlusUntil: serverPaidUntil,
    createdAt: effectiveFirstSeenAt,
  };

  const userPlaylists = Array.isArray(req.body?.userPlaylists)
    ? req.body.userPlaylists.slice(0, 60)
    : prev?.userPlaylists || [];
  const likes = Array.isArray(req.body?.likes) ? req.body.likes.slice(0, 300) : prev?.likes || [];

  // Public tracks feed disabled — users discover tracks via Search & Personal Wave
  for (const [id, trk] of publicTracksMap.entries()) {
    if (trk.ownerUid === uid) publicTracksMap.delete(id);
  }

  for (const [id, pl] of publicPlaylistsMap.entries()) {
    if (pl.ownerUid === uid) publicPlaylistsMap.delete(id);
  }
  for (const p of userPlaylists) {
    if (p && p.isPublic && typeof p.id === 'string') {
      publicPlaylistsMap.set(p.id, p);
    }
  }

  const next: WorkspaceRecord = {
    uid,
    profile: incomingProfile,
    userTracks: [],
    userPlaylists,
    likes,
    firstSeenAt: effectiveFirstSeenAt,
    ...(serverPaidUntil > 0 ? { paidPlusUntil: serverPaidUntil } : {}),
    ...(serverLifetime ? { lifetimePlus: true } : {}),
    updatedAt: now,
  };
  workspacesMap.set(uid, next);
  scheduleSaveWorkspacesStore();
  res.json({ ok: true, updatedAt: next.updatedAt });
});

app.get('/api/catalog/public', (_req, res) => {
  res.json({
    tracks: [],
    playlists: Array.from(publicPlaylistsMap.values()).slice(0, 60),
  });
});

app.get('/api/catalog/comments/:trackId', (req, res) => {
  const trackId = String(req.params.trackId || '').trim();
  res.json({ comments: trackCommentsMap.get(trackId) || [] });
});

app.post('/api/catalog/comment', (req, res) => {
  const comment = req.body?.comment;
  if (!comment || typeof comment.trackId !== 'string' || typeof comment.text !== 'string') {
    res.status(400).json({ error: 'Invalid comment' });
    return;
  }
  const existing = trackCommentsMap.get(comment.trackId) || [];
  const next = [...existing, comment].slice(-60);
  trackCommentsMap.set(comment.trackId, next);
  scheduleSaveWorkspacesStore();
  res.json({ ok: true });
});

app.post('/api/rooms/create', (req, res) => {
  const room = req.body?.room;
  if (!room || typeof room.id !== 'string' || !/^[a-zA-Z0-9_-]{3,64}$/.test(room.id)) {
    res.status(400).json({ error: 'Invalid room' });
    return;
  }
  if (duoRoomsMap.size > 200) {
    const oldest = duoRoomsMap.keys().next().value;
    if (oldest) duoRoomsMap.delete(oldest);
  }
  duoRoomsMap.set(room.id, { ...room, updatedAt: Date.now() });
  res.json({ ok: true, room: duoRoomsMap.get(room.id) });
});

app.get('/api/rooms/:roomId', (req, res) => {
  const roomId = String(req.params.roomId || '').trim();
  const room = duoRoomsMap.get(roomId);
  if (!room) {
    res.status(404).json({ error: 'Room not found' });
    return;
  }
  res.json({ room });
});

app.post('/api/rooms/:roomId/sync', (req, res) => {
  const roomId = String(req.params.roomId || '').trim();
  const room = duoRoomsMap.get(roomId);
  if (!room) {
    res.status(404).json({ error: 'Room not found' });
    return;
  }
  const patch = req.body && typeof req.body === 'object' ? req.body : {};
  const next = { ...room, ...patch, id: roomId, updatedAt: Date.now() };
  duoRoomsMap.set(roomId, next);
  res.json({ ok: true, room: next });
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production' && !isVercel) {
    const vitePkg = ['vi', 'te'].join('');
    const { createServer: createViteServer } = await import(/* @vite-ignore */ vitePkg);
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (!isVercel) {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(
      express.static(distPath, {
        setHeaders: (res, filePath) => {
          const base = path.basename(filePath);
          if (
            base === 'index.html' ||
            base === 'sw.js' ||
            base === 'registerSW.js' ||
            base === 'manifest.webmanifest'
          ) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
          } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      })
    );
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'Not found' });
        return;
      }
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Monq server listening on http://0.0.0.0:${PORT}`);
    void initTelegramBot();
    void ensureSoundCloudClientId().catch(() => {});
  });
}

if (!isVercel) {
  void startServer();
}

export { app };
export default app;

