import express from 'express';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import multer from 'multer';
import { chooseFormat, Ytdl } from '@distube/ytdl-core';
import 'dotenv/config';

const ytdl = new Ytdl();
const isVercel = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.VERCEL_ENV);
const PORT = Number(process.env.PORT) || 3000;
const app = express();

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
const MONQ_PLUS_STARS = 99;

const PUBLIC_APP_URL = (
  getEnvCaseInsensitive('BOT_SITE_URL', 'PUBLIC_SITE_URL') || 'https://monq-s6wa.vercel.app'
)
  .trim()
  .replace(/\/+$/, '');
const RECEIPT_SECRET =
  BOT_TOKEN || PROMO_SECRET
    ? crypto.createHash('sha256').update(`monq-receipt:${BOT_TOKEN}:${PROMO_SECRET}`).digest()
    : crypto.randomBytes(32);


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

// Allow frontend hosted on monq-s6wa.vercel.app and previews to reach API cleanly
app.use('/api', (req, res, next) => {
  const origin = req.headers.origin;
  if (
    origin &&
    (origin === 'https://monq-s6wa.vercel.app' ||
      origin === 'https://monq-s6wa-git-main-anona.vercel.app' ||
      /^https:\/\/monq-[a-z0-9-]+\.vercel\.app$/i.test(origin) ||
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
async function getSoundCloudClientId(htmlHint?: string): Promise<string> {
  if (cachedScClientId) return cachedScClientId;
  if (htmlHint) {
    const inlineMatch = htmlHint.match(/"client_id":"([a-zA-Z0-9]{20,40})"/);
    if (inlineMatch?.[1]) {
      cachedScClientId = inlineMatch[1];
      return cachedScClientId;
    }
    const scriptMatches = Array.from(
      htmlHint.matchAll(/src="(https:\/\/a-v2\.sndcdn\.com\/assets\/[^"]+\.js)"/g)
    ).map((m) => m[1]);
    for (const jsUrl of scriptMatches.slice(-3)) {
      try {
        const jsResp = await fetch(jsUrl, { signal: AbortSignal.timeout(4000) });
        if (!jsResp.ok) continue;
        const js = await jsResp.text();
        const cidMatch = js.match(/client_id\s*:\s*"([a-zA-Z0-9]{20,40})"/);
        if (cidMatch?.[1]) {
          cachedScClientId = cidMatch[1];
          return cachedScClientId;
        }
      } catch {
        // Ignore script fetch failure
      }
    }
  }
  return '';
}

async function fetchYandexTrackMeta(
  trackId: string,
  albumId?: string
): Promise<{ title: string; artist: string; durationSec: number } | null> {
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
          return { title, artist, durationSec };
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

    // Extract exact durationMs from Next.js flight payload for this track id
    const normalizedHtml = html.replace(/\\"/g, '"');
    const escapedId = trackId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const jsonTrackMatch = normalizedHtml.match(
      new RegExp(`"id":"?${escapedId}"?[^\\}]{0,350}"durationMs":(\\d+)`)
    );
    if (jsonTrackMatch?.[1]) {
      const ms = Number(jsonTrackMatch[1]);
      if (Number.isFinite(ms) && ms > 1000) {
        durationSec = Math.min(7200, Math.max(5, Math.round(ms / 1000)));
      }
    }

    if (!title) return null;
    return {
      title,
      artist: artist || 'Исполнитель',
      durationSec,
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

    if (streamMode === 'unavailable') {
      res.status(422).json({
        error:
          'Не удалось получить живой аудиопоток с этого ролика YouTube. Попробуйте другую ссылку или загрузите MP3/WAV.',
      });
      return;
    }

    const inferred = inferGenreFromTitle(`${title} ${artist}`);
    res.json({
      platform: 'youtube',
      sourceType: 'youtube',
      videoId,
      title,
      artist,
      durationSec,
      genre: inferred.genre,
      mood: inferred.mood,
      bpm: inferred.bpm,
      audioUrl: `/api/stream-youtube/${videoId}`,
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
            const entity = nextJson.props?.pageProps?.state?.data?.entity;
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

    const queryText = `${artist} ${title}`.trim();
    const ytMatch = queryText ? await searchYouTubeTrackAudio(`${queryText} official audio`) : null;
    let audioUrl = ytMatch?.audioUrl || '';
    if (ytMatch?.durationSec) durationSec = ytMatch.durationSec;

    if (!audioUrl && previewUrl) {
      audioUrl = `/api/stream-external?url=${encodeURIComponent(previewUrl)}`;
      durationSec = 30;
    } else if (!audioUrl && queryText) {
      const dz = await searchDeezerAudio(queryText);
      if (dz) {
        audioUrl = dz.audioUrl;
        durationSec = dz.durationSec;
      }
    }

    if (!title && !audioUrl) {
      res.status(422).json({
        error: 'Не удалось прочитать трек из Spotify. Проверьте ссылку или загрузите MP3 вручную.',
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
        const oe = (await oembedResp.json()) as { title?: string; author_name?: string };
        if (oe.title) title = decodeHtmlEntities(oe.title).slice(0, 140);
        if (oe.author_name) artist = decodeHtmlEntities(oe.author_name).slice(0, 140);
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
              data?: {
                title?: string;
                duration?: number;
                user?: { username?: string };
                media?: {
                  transcodings?: Array<{
                    url?: string;
                    format?: { protocol?: string };
                  }>;
                };
              };
            }>;
            const soundEntry = hydration.find((h) => h.hydratable === 'sound')?.data;
            if (soundEntry) {
              if (soundEntry.title) title = soundEntry.title.slice(0, 140);
              if (soundEntry.user?.username) artist = soundEntry.user.username.slice(0, 140);
              if (soundEntry.duration && soundEntry.duration > 1000) {
                durationSec = Math.round(soundEntry.duration / 1000);
              }
              const progressive = soundEntry.media?.transcodings?.find(
                (t) => t.format?.protocol === 'progressive' && t.url
              );
              if (progressive?.url) {
                const cid = await getSoundCloudClientId(html);
                if (cid) {
                  const streamInfoResp = await fetch(
                    `${progressive.url}${progressive.url.includes('?') ? '&' : '?'}client_id=${encodeURIComponent(cid)}`,
                    { signal: AbortSignal.timeout(4500) }
                  ).catch(() => null);
                  if (streamInfoResp?.ok) {
                    const streamInfo = (await streamInfoResp.json()) as { url?: string };
                    if (streamInfo.url && isAllowedExternalAudioUrl(streamInfo.url)) {
                      directAudioUrl = `/api/stream-external?url=${encodeURIComponent(streamInfo.url)}`;
                    }
                  }
                }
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
      const searchQ = `${artist} ${title}`.trim();
      const ytMatch = await searchYouTubeTrackAudio(`${searchQ} audio`);
      if (ytMatch) {
        directAudioUrl = ytMatch.audioUrl;
        durationSec = ytMatch.durationSec;
      } else {
        const dz = await searchDeezerAudio(searchQ);
        if (dz) {
          directAudioUrl = dz.audioUrl;
          durationSec = dz.durationSec;
        }
      }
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

    let audioUrl = '';
    if (title) {
      const searchQ = `${artist} ${title}`.trim();
      const ytMatch = await searchYouTubeTrackAudio(`${searchQ} audio`);
      if (ytMatch) {
        audioUrl = ytMatch.audioUrl;
        durationSec = ytMatch.durationSec;
      } else {
        const dz = await searchDeezerAudio(searchQ);
        if (dz) {
          audioUrl = dz.audioUrl;
          durationSec = dz.durationSec;
        }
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

interface ParsedBulkTrackItem {
  title: string;
  artist: string;
  durationSec: number;
  sourceType: 'youtube' | 'spotify' | 'soundcloud' | 'yandex' | 'catalog';
  youtubeId?: string;
  audioUrl?: string;
  fallbackAudioUrl?: string;
  trackUrl?: string;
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
        audioUrl: `/api/stream-youtube/${vid}`,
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

          // Parse rendered track cards directly from SSR HTML
          const renderedById = new Map<string, { title: string; artist: string }>();
          const cardRegex =
            /href="\/album\/(\d+)\/track\/(\d+)"[^>]*>[\s\S]*?Meta_title__[^>]*>([^<]+)<\/span><\/a>([\s\S]*?)(?=href="\/album\/\d+\/track\/\d+"|<\/section>|$)/g;
          for (const m of html.matchAll(cardRegex)) {
            const tid = m[2];
            const tTitle = decodeHtmlEntities(m[3] || '').trim().slice(0, 140);
            const tailSlice = (m[4] || '').slice(0, 1600);
            const artistMatches = Array.from(
              tailSlice.matchAll(/aria-label="Артист\s+([^"]+)"/g)
            ).map((am) => decodeHtmlEntities(am[1]).trim());
            const tArtist =
              (artistMatches.length > 0 ? Array.from(new Set(artistMatches)).join(', ') : '') ||
              'Исполнитель';
            if (tid && tTitle && !renderedById.has(tid)) {
              renderedById.set(tid, { title: tTitle, artist: tArtist.slice(0, 140) });
            }
          }

          // Extract ordered track list {id, albumId} from preloadedPlaylistByUuid / preloadedAlbum
          const unescapedHtml = html.replace(/\\"/g, '"');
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

          // Ensure any rendered cards not matched in idPairs are also preserved
          for (const [tid] of renderedById.entries()) {
            if (!seenIds.has(tid) && idPairs.length < 50) {
              seenIds.add(tid);
              idPairs.push({ id: tid });
            }
          }

          // Push already-rendered HTML tracks immediately, and resolve missing metadata in parallel batches
          const missingPairs = idPairs.filter((p) => !renderedById.has(p.id)).slice(0, 39);
          const resolvedMap = new Map<string, { title: string; artist: string; durationSec: number }>();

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
                title?: string;
                duration?: number;
                user?: { username?: string };
              }>;
            };
          }>;
          const plEntry = hydration.find((h) => h.hydratable === 'playlist')?.data;
          if (plEntry?.title) playlistTitle = plEntry.title.slice(0, 120);
          for (const t of plEntry?.tracks || []) {
            if (items.length >= 50) break;
            if (!t.title) continue;
            const artist = (t.user?.username || 'SoundCloud Artist').slice(0, 140);
            const dur = t.duration && t.duration > 1000 ? Math.min(7200, Math.round(t.duration / 1000)) : 180;
            const inferred = inferGenreFromTitle(`${artist} ${t.title}`);
            items.push({
              title: t.title.slice(0, 140),
              artist,
              durationSec: dur,
              sourceType: 'soundcloud',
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
  const ytMatch = await searchYouTubeTrackAudio(`${queryText} official audio`);
  if (ytMatch) {
    const inferred = inferGenreFromTitle(queryText);
    res.json({
      audioUrl: ytMatch.audioUrl,
      durationSec: ytMatch.durationSec,
      genre: inferred.genre,
      mood: inferred.mood,
      bpm: inferred.bpm,
      matchedSource: 'youtube',
    });
    return;
  }

  const dz = await searchDeezerAudio(queryText);
  if (dz) {
    const inferred = inferGenreFromTitle(queryText);
    res.json({
      audioUrl: dz.audioUrl,
      durationSec: dz.durationSec,
      genre: inferred.genre,
      mood: inferred.mood,
      bpm: inferred.bpm,
      matchedSource: 'deezer',
    });
    return;
  }

  res.status(422).json({
    error: 'Не удалось автоматически найти аудиопоток. Загрузите MP3/WAV файл вручную.',
  });
});

app.get('/api/stream-external', async (req, res) => {
  const rawUrl = typeof req.query?.url === 'string' ? req.query.url : '';
  if (!rawUrl || !isAllowedExternalAudioUrl(rawUrl)) {
    res.status(400).json({ error: 'Недопустимый источник аудиопотока' });
    return;
  }
  try {
    const headers: Record<string, string> = {};
    if (typeof req.headers.range === 'string') {
      headers.Range = req.headers.range;
    }
    const upstream = await fetch(rawUrl, { headers, signal: AbortSignal.timeout(10_000) });
    if (!upstream.ok && upstream.status !== 206) {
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
    const pump = async () => {
      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          res.end();
          break;
        }
        if (value) res.write(Buffer.from(value));
      }
    };
    await pump();
  } catch {
    if (!res.headersSent) {
      res.status(502).json({ error: 'Ошибка проксирования аудиопотока' });
    } else {
      res.end();
    }
  }
});

app.get('/api/stream-youtube/:videoId', async (req, res) => {
  const videoId = String(req.params.videoId || '');
  if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
    res.status(400).json({ error: 'Invalid video ID' });
    return;
  }

  const cached = findCachedYouTubeFile(videoId);
  if (cached) {
    const resolved = path.resolve(uploadsDir, cached);
    res.sendFile(resolved);
    return;
  }

  try {
    const canonicalUrl = `https://www.youtube.com/watch?v=${videoId}`;
    const info = await Promise.race([
      ytdl.getInfo(canonicalUrl),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), 6000)),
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
    // Real stream failed
  }

  if (!res.headersSent) {
    res.status(502).json({ error: 'Аудиопоток недоступен' });
  }
});

// --- Telegram Stars (XTR) Invoices & Creator Auto-Credit Ledger ---
interface StarsInvoice {
  invoiceId: string;
  kind: 'subscription' | 'donation';
  uid: string;
  telegramHandle: string;
  telegramId?: string;
  toUid?: string;
  toTelegram?: string;
  targetId?: string;
  targetTitle?: string;
  targetType?: 'track' | 'playlist';
  amountStars: number;
  currency: 'XTR';
  invoiceUrl?: string;
  status: 'pending' | 'paid' | 'expired';
  txHash?: string;
  creditedToAuthor?: boolean;
  createdAt: number;
  expiresAt: number;
}

interface CreatorStarTip {
  id: string;
  fromUid: string;
  fromTelegram: string;
  toUid?: string;
  toTelegram: string;
  amountStars: number;
  targetId?: string;
  targetTitle?: string;
  targetType?: 'track' | 'playlist';
  txHash: string;
  createdAt: number;
}

interface CreatorStarsLedgerEntry {
  key: string;
  uid?: string;
  telegramHandle: string;
  totalStarsReceived: number;
  tipsCount: number;
  tips: CreatorStarTip[];
  updatedAt: number;
}

const invoices = new Map<string, StarsInvoice>();
const claimedTxHashes = new Set<string>();
const tgUserChatIds = new Map<string, number>();

const creatorStarsStorePath = path.resolve(uploadsDir, 'monq_creator_stars.json');
const creatorStarsLedger = new Map<string, CreatorStarsLedgerEntry>();

function loadCreatorStarsLedger() {
  try {
    if (
      creatorStarsStorePath.startsWith(uploadsDir + path.sep) &&
      fs.existsSync(creatorStarsStorePath)
    ) {
      const raw = JSON.parse(fs.readFileSync(creatorStarsStorePath, 'utf-8')) as Record<
        string,
        CreatorStarsLedgerEntry
      >;
      if (raw && typeof raw === 'object') {
        for (const [k, v] of Object.entries(raw)) {
          if (v && typeof v.totalStarsReceived === 'number') {
            creatorStarsLedger.set(k, v);
          }
        }
      }
    }
  } catch {
    // Non-fatal
  }
}

function saveCreatorStarsLedger() {
  try {
    if (!creatorStarsStorePath.startsWith(uploadsDir + path.sep)) return;
    const obj: Record<string, CreatorStarsLedgerEntry> = {};
    creatorStarsLedger.forEach((v, k) => {
      obj[k] = v;
    });
    fs.writeFileSync(creatorStarsStorePath, JSON.stringify(obj), 'utf-8');
  } catch {
    // Non-fatal
  }
}

function normalizeHandleForLedger(handle?: string): string {
  const clean = (handle || '').trim().toLowerCase().replace(/^@+/, '');
  return clean.replace(/[^a-z0-9_]/g, '_') || 'creator';
}

loadCreatorStarsLedger();

// --- Telegram Bot API State, Auto-Link Registry & 7-Day Trial Store ---
let botUsername = '';
let botFirstName = 'Monq';
let botActive = false;

interface StoredTelegramAccount {
  telegramId: string;
  username?: string;
  firstName?: string;
  lastName?: string;
  photoUrl?: string;
  linkedUid?: string;
  firstSeenAt: number;
  subscriptionActive: boolean;
}

const tgAccountsStorePath = path.resolve(uploadsDir, 'monq_tg_accounts.json');
const tgAccountsMap = new Map<string, StoredTelegramAccount>();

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
      if (raw && typeof raw === 'object') {
        for (const [key, val] of Object.entries(raw)) {
          if (val && typeof val.firstSeenAt === 'number') {
            tgAccountsMap.set(key, val);
          }
        }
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
}): StoredTelegramAccount {
  const idStr = String(input.telegramId).trim().slice(0, 64);
  const existing = tgAccountsMap.get(idStr);
  const cleanIncomingUid =
    typeof input.linkedUid === 'string' && /^[a-zA-Z0-9_-]{3,128}$/.test(input.linkedUid.trim())
      ? input.linkedUid.trim()
      : undefined;
  // Once linkedUid is set, keep it permanently immutable
  const permanentUid = existing?.linkedUid || cleanIncomingUid;
  const next: StoredTelegramAccount = {
    telegramId: idStr,
    username: input.username ?? existing?.username,
    firstName: input.firstName ?? existing?.firstName,
    lastName: input.lastName ?? existing?.lastName,
    photoUrl: input.photoUrl ?? existing?.photoUrl,
    ...(permanentUid ? { linkedUid: permanentUid } : {}),
    firstSeenAt: existing?.firstSeenAt ?? Date.now(),
    subscriptionActive: Boolean(existing?.subscriptionActive || input.subscriptionActive),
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
  donations: Array<Record<string, unknown>>;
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
const creatorStatsMap = new Map<string, Record<string, unknown>>();
const trackCommentsMap = new Map<string, Array<Record<string, unknown>>>();
const duoRoomsMap = new Map<string, Record<string, unknown>>();
const tgLoginSessions = new Map<string, LoginSessionRecord>();

function loadWorkspacesStore() {
  try {
    if (!fs.existsSync(workspacesStorePath)) return;
    const raw = fs.readFileSync(workspacesStorePath, 'utf-8');
    const parsed = JSON.parse(raw) as {
      workspaces?: Record<string, WorkspaceRecord>;
      creatorStats?: Record<string, Record<string, unknown>>;
      comments?: Record<string, Array<Record<string, unknown>>>;
    };
    if (parsed.workspaces && typeof parsed.workspaces === 'object') {
      for (const [uid, ws] of Object.entries(parsed.workspaces)) {
        if (!ws || typeof ws !== 'object') continue;
        workspacesMap.set(uid, ws);
        if (Array.isArray(ws.userTracks)) {
          for (const t of ws.userTracks) {
            if (t && t.isPublic && typeof t.id === 'string') {
              publicTracksMap.set(t.id, t);
            }
          }
        }
        if (Array.isArray(ws.userPlaylists)) {
          for (const p of ws.userPlaylists) {
            if (p && p.isPublic && typeof p.id === 'string') {
              publicPlaylistsMap.set(p.id, p);
            }
          }
        }
      }
    }
    if (parsed.creatorStats && typeof parsed.creatorStats === 'object') {
      for (const [k, s] of Object.entries(parsed.creatorStats)) {
        if (s && typeof s === 'object') creatorStatsMap.set(k, s);
      }
    }
    if (parsed.comments && typeof parsed.comments === 'object') {
      for (const [trackId, list] of Object.entries(parsed.comments)) {
        if (Array.isArray(list)) trackCommentsMap.set(trackId, list.slice(-60));
      }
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
      const statsObj: Record<string, Record<string, unknown>> = {};
      creatorStatsMap.forEach((v, k) => {
        statsObj[k] = v;
      });
      const commentsObj: Record<string, Array<Record<string, unknown>>> = {};
      trackCommentsMap.forEach((v, k) => {
        commentsObj[k] = v;
      });
      fs.writeFileSync(
        workspacesStorePath,
        JSON.stringify({ workspaces: workspacesObj, creatorStats: statsObj, comments: commentsObj }),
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

function creditCreatorStars(invoice: StarsInvoice): CreatorStarsLedgerEntry | null {
  if (invoice.kind !== 'donation' || invoice.creditedToAuthor) return null;
  const toHandle = (invoice.toTelegram || '@author').trim() || '@author';
  const cleanHandleKey = normalizeHandleForLedger(toHandle);
  const ledgerKey =
    invoice.toUid && invoice.toUid !== 'monq_featured'
      ? `uid:${invoice.toUid}`
      : `tg:${cleanHandleKey}`;

  const existing =
    creatorStarsLedger.get(ledgerKey) ||
    creatorStarsLedger.get(`tg:${cleanHandleKey}`) || {
      key: ledgerKey,
      ...(invoice.toUid && invoice.toUid !== 'monq_featured' ? { uid: invoice.toUid } : {}),
      telegramHandle: toHandle.startsWith('@') ? toHandle : `@${toHandle}`,
      totalStarsReceived: 0,
      tipsCount: 0,
      tips: [],
      updatedAt: Date.now(),
    };

  if (invoice.toUid && invoice.toUid !== 'monq_featured' && !existing.uid) {
    existing.uid = invoice.toUid;
  }

  const txHash = invoice.txHash || invoice.invoiceId;
  if (!existing.tips.some((t) => t.txHash === txHash)) {
    existing.totalStarsReceived += invoice.amountStars;
    existing.tipsCount += 1;
    existing.tips.unshift({
      id: invoice.invoiceId,
      fromUid: invoice.uid,
      fromTelegram: invoice.telegramHandle || '@monq_user',
      ...(invoice.toUid ? { toUid: invoice.toUid } : {}),
      toTelegram: existing.telegramHandle,
      amountStars: invoice.amountStars,
      ...(invoice.targetId ? { targetId: invoice.targetId } : {}),
      ...(invoice.targetTitle ? { targetTitle: invoice.targetTitle } : {}),
      ...(invoice.targetType ? { targetType: invoice.targetType } : {}),
      txHash,
      createdAt: Date.now(),
    });
    if (existing.tips.length > 100) {
      existing.tips = existing.tips.slice(0, 100);
    }
    existing.updatedAt = Date.now();
  }

  creatorStarsLedger.set(existing.key, existing);
  if (existing.key !== `tg:${cleanHandleKey}`) {
    creatorStarsLedger.set(`tg:${cleanHandleKey}`, existing);
  }
  invoice.creditedToAuthor = true;
  saveCreatorStarsLedger();
  return existing;
}

function findRecipientChatId(toUid?: string, toTelegram?: string): number | null {
  const targetHandle = (toTelegram || '').trim().toLowerCase().replace(/^@+/, '');
  for (const acc of tgAccountsMap.values()) {
    const uidMatches = toUid && toUid !== 'monq_featured' && acc.linkedUid === toUid;
    const handleMatches = targetHandle && acc.username && acc.username.toLowerCase() === targetHandle;
    if (uidMatches || handleMatches) {
      const cachedChat = tgUserChatIds.get(acc.telegramId) || Number(acc.telegramId);
      if (Number.isFinite(cachedChat) && cachedChat > 0) {
        return cachedChat;
      }
    }
  }
  return null;
}

async function createTelegramStarsInvoiceLink(params: {
  invoiceId: string;
  title: string;
  description: string;
  label: string;
  amountStars: number;
}): Promise<string | null> {
  if (!BOT_TOKEN) return null;
  const link = await tgApiRequest<string>('createInvoiceLink', {
    title: params.title.slice(0, 32),
    description: params.description.slice(0, 255),
    payload: params.invoiceId,
    provider_token: '',
    currency: 'XTR',
    prices: [
      {
        label: params.label.slice(0, 32),
        amount: Math.max(1, Math.round(params.amountStars)),
      },
    ],
  });
  return typeof link === 'string' && link.startsWith('https://') ? link : null;
}

async function notifyTelegramPaymentSuccess(invoice: StarsInvoice) {
  if (!BOT_TOKEN) return;

  if (invoice.telegramId) {
    const senderChatId = tgUserChatIds.get(invoice.telegramId) || Number(invoice.telegramId);
    if (Number.isFinite(senderChatId) && senderChatId > 0) {
      const summaryText =
        invoice.kind === 'donation'
          ? `Донат отправлен!\n\nПолучатель: ${invoice.toTelegram || 'автор Monq'}\nОбъект: ${invoice.targetTitle || 'Плейлист / трек'}\nСумма: ${invoice.amountStars} зв.\nЗвёзды автоматически зачислены на аккаунт автора.`
          : `Оплата ${MONQ_PLUS_STARS} звёзд подтверждена!\n\nПодписка Monq Plus активирована для ${invoice.telegramHandle} навсегда.`;
      await tgApiRequest('sendMessage', {
        chat_id: senderChatId,
        text: summaryText,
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

  if (invoice.kind === 'donation') {
    const recipientChatId = findRecipientChatId(invoice.toUid, invoice.toTelegram);
    if (recipientChatId) {
      await tgApiRequest('sendMessage', {
        chat_id: recipientChatId,
        text: `Вам пришёл донат +${invoice.amountStars} зв.!\n\nОт слушателя: ${invoice.telegramHandle || '@monq_user'}\nЗа: ${invoice.targetTitle || 'ваш релиз в Monq'}\n\nЗвёзды автоматически зачислены на ваш счёт автора в Monq.`,
        ...(PUBLIC_APP_URL.startsWith('https://')
          ? {
              reply_markup: {
                inline_keyboard: [[{ text: 'Открыть баланс в Monq', web_app: { url: PUBLIC_APP_URL } }]],
              },
            }
          : {}),
      });
    }
  }
}

async function markStarsInvoicePaid(invoice: StarsInvoice, txHash: string) {
  if (claimedTxHashes.has(txHash)) return;
  invoice.status = 'paid';
  invoice.txHash = txHash;
  claimedTxHashes.add(txHash);
  if (invoice.kind === 'donation') {
    creditCreatorStars(invoice);
  } else if (invoice.telegramId) {
    upsertTelegramAccount({
      telegramId: invoice.telegramId,
      subscriptionActive: true,
    });
  }
  await notifyTelegramPaymentSuccess(invoice);
}

async function handleBotUpdate(update: {
  message?: {
    message_id: number;
    from?: { id: number; username?: string; first_name?: string };
    chat: { id: number; type: string };
    text?: string;
    successful_payment?: {
      currency: string;
      total_amount: number;
      invoice_payload: string;
      telegram_payment_charge_id: string;
    };
  };
  pre_checkout_query?: {
    id: string;
    from: { id: number };
    currency: string;
    total_amount: number;
    invoice_payload: string;
  };
}) {
  if (update.pre_checkout_query) {
    const pcq = update.pre_checkout_query;
    const inv = invoices.get(pcq.invoice_payload);
    const validCurrency = pcq.currency === 'XTR';
    const validAmount = inv
      ? pcq.total_amount === inv.amountStars && Date.now() <= inv.expiresAt
      : pcq.invoice_payload.startsWith('botplus_') && pcq.total_amount === MONQ_PLUS_STARS;

    await tgApiRequest('answerPreCheckoutQuery', {
      pre_checkout_query_id: pcq.id,
      ok: Boolean(validCurrency && validAmount),
      ...(validCurrency && validAmount
        ? {}
        : { error_message: 'Счёт устарел или сумма в звёздах не совпадает. Попробуйте заново.' }),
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
    if (sp.currency !== 'XTR') return;
    const txHash = `tgpay_${sp.telegram_payment_charge_id}`;
    const inv = invoices.get(sp.invoice_payload);
    if (inv) {
      if (sp.total_amount >= inv.amountStars) {
        await markStarsInvoicePaid(inv, txHash);
      }
      return;
    }

    if (sp.invoice_payload.startsWith('botplus_') && sp.total_amount >= MONQ_PLUS_STARS) {
      if (msg.from?.id) {
        upsertTelegramAccount({
          telegramId: msg.from.id,
          username: msg.from.username,
          firstName: msg.from.first_name,
          subscriptionActive: true,
        });
      }
      await tgApiRequest('sendMessage', {
        chat_id: msg.chat.id,
        text: `Оплата ${MONQ_PLUS_STARS} звёзд подтверждена! Подписка Monq Plus активирована.`,
        ...(PUBLIC_APP_URL.startsWith('https://')
          ? {
              reply_markup: {
                inline_keyboard: [[{ text: '🎧 Открыть Monq', web_app: { url: PUBLIC_APP_URL } }]],
              },
            }
          : {}),
      });
    }
    return;
  }

  const text = (msg.text || '').trim();
  if (!text) return;

  const cmd = text.split(/\s+/)[0].toLowerCase().split('@')[0];
  const openAppButtons = PUBLIC_APP_URL.startsWith('https://')
    ? [
        [{ text: '🎧 Открыть Monq', web_app: { url: PUBLIC_APP_URL } }],
        [{ text: `Monq Plus · ${MONQ_PLUS_STARS} звёзд`, web_app: { url: `${PUBLIC_APP_URL}/?plus=1` } }],
      ]
    : [];

  if (cmd === '/start') {
    const startArg = text.split(/\s+/)[1]?.trim() || '';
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
            `Вернитесь в браузер — ваш профиль, треки, плейлисты и подписка уже загружаются.`,
          ...(openAppButtons.length > 0 ? { reply_markup: { inline_keyboard: openAppButtons } } : {}),
        });
        return;
      }
    }

    const firstName = msg.from?.first_name || 'слушатель';
    await tgApiRequest('sendMessage', {
      chat_id: msg.chat.id,
      text:
        `Привет, ${firstName}! Добро пожаловать в Monq — слушай свои любимые треки без цензуры!\n\n` +
        `Аккаунт Telegram привязывается автоматически. Первые 7 дней со дня входа — бесплатно для всех, никаких автосписаний нет: дальше при желании оформляется Monq Plus за ${MONQ_PLUS_STARS} звёзд (Звёзды Telegram).`,
      ...(openAppButtons.length > 0 ? { reply_markup: { inline_keyboard: openAppButtons } } : {}),
    });
    return;
  }

  if (cmd === '/plus' || cmd === '/pay') {
    const tgId = msg.from?.id ? String(msg.from.id) : String(msg.chat.id);
    const payload = `botplus_${tgId}_${Date.now().toString(36)}`;
    const sent = await tgApiRequest('sendInvoice', {
      chat_id: msg.chat.id,
      title: 'Monq Plus',
      description: `Безлимитный доступ к музыке без цензуры и режиму «Слушать вдвоём». Фиксированно ${MONQ_PLUS_STARS} звёзд.`,
      payload,
      provider_token: '',
      currency: 'XTR',
      prices: [{ label: 'Monq Plus', amount: MONQ_PLUS_STARS }],
    });
    if (!sent) {
      await tgApiRequest('sendMessage', {
        chat_id: msg.chat.id,
        text: `Подписка Monq Plus стоит фиксированно ${MONQ_PLUS_STARS} звёзд. Откройте приложение Monq для оплаты Звёздами Telegram.`,
        ...(openAppButtons.length > 0 ? { reply_markup: { inline_keyboard: openAppButtons } } : {}),
      });
    }
    return;
  }

  if (cmd === '/stars') {
    await tgApiRequest('sendMessage', {
      chat_id: msg.chat.id,
      text:
        `В Monq всё работает на Звёздах Telegram:\n` +
        `• Подписка Monq Plus — фиксированно ${MONQ_PLUS_STARS} звёзд всегда\n` +
        `• Донаты авторам — вы сами выбираете сколько звёзд закинуть, и звёзды автоматически зачисляются на аккаунт автора.`,
      ...(openAppButtons.length > 0 ? { reply_markup: { inline_keyboard: openAppButtons } } : {}),
    });
  }
}

async function initTelegramBot() {
  if (!BOT_TOKEN) return;
  try {
    const me = await tgApiRequest<{ id: number; username?: string; first_name?: string }>('getMe');
    if (!me) return;
    botUsername = me.username || '';
    botFirstName = me.first_name || 'Monq';
    botActive = true;
    console.log(`Monq Telegram bot connected: @${botUsername}`);

    await tgApiRequest('setMyCommands', {
      commands: [
        { command: 'start', description: 'Открыть музыкальный плеер Monq' },
        { command: 'plus', description: `Оформить Monq Plus за ${MONQ_PLUS_STARS} звёзд` },
        { command: 'stars', description: 'Оплата и донаты Звёздами Telegram' },
      ],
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

    await tgApiRequest('deleteWebhook', { drop_pending_updates: false });

    let offset = 0;
    const pollLoop = async () => {
      while (botActive) {
        try {
          const updates = await tgApiRequest<Array<{ update_id: number } & Record<string, unknown>>>(
            'getUpdates',
            { offset, timeout: 25, allowed_updates: ['message', 'pre_checkout_query'] }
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
      const me = await tgApiRequest<{ id: number; username?: string; first_name?: string }>('getMe');
      if (me?.username) {
        botUsername = me.username;
        botFirstName = me.first_name || 'Monq';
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
    miniAppUrl: `https://t.me/${effectiveBotUsername}?startapp=monq`,
    siteUrl: PUBLIC_APP_URL,
    starsCurrency: 'XTR',
    subscriptionStars: MONQ_PLUS_STARS,
  });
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
  res.json({
    valid: true,
    user: result.user || null,
    linkedUid: accountRecord?.linkedUid ?? null,
    firstSeenAt: accountRecord?.firstSeenAt ?? null,
    trialEndsAt: accountRecord ? accountRecord.firstSeenAt + trialMs : null,
    subscriptionActive: accountRecord?.subscriptionActive ?? false,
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
        subscriptionActive: true,
      });
    }
  }

  const subject = uid || verifiedTgId || 'monq_member';
  const txHash = `promo_${crypto
    .createHmac('sha256', RECEIPT_SECRET)
    .update(`lifetime:${subject}`)
    .digest('hex')
    .slice(0, 22)}`;
  const signature = crypto.createHmac('sha256', RECEIPT_SECRET).update(txHash).digest('hex');

  res.json({
    ok: true,
    lifetime: true,
    txHash,
    signature,
  });
});

app.post('/api/promo/verify-receipt', (req, res) => {
  const txHash = typeof req.body?.txHash === 'string' ? req.body.txHash.trim() : '';
  const signature = typeof req.body?.signature === 'string' ? req.body.signature.trim() : '';
  if (!/^promo_[a-f0-9]{22}$/.test(txHash) || !/^[a-f0-9]{64}$/.test(signature)) {
    res.status(400).json({ valid: false });
    return;
  }
  const expected = crypto.createHmac('sha256', RECEIPT_SECRET).update(txHash).digest('hex');
  const a = Buffer.from(expected, 'hex');
  const b = Buffer.from(signature, 'hex');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    res.status(401).json({ valid: false });
    return;
  }
  res.json({ valid: true, lifetime: true });
});

app.get('/api/creator/stars', (req, res) => {
  const uid = typeof req.query?.uid === 'string' ? req.query.uid.trim() : '';
  const handle = typeof req.query?.handle === 'string' ? req.query.handle.trim() : '';
  const cleanHandleKey = handle ? normalizeHandleForLedger(handle) : '';

  const entry =
    (uid ? creatorStarsLedger.get(`uid:${uid}`) : undefined) ||
    (cleanHandleKey ? creatorStarsLedger.get(`tg:${cleanHandleKey}`) : undefined);

  res.json({
    totalStarsReceived: entry?.totalStarsReceived ?? 0,
    tipsCount: entry?.tipsCount ?? 0,
    tips: entry?.tips ?? [],
    currency: 'XTR',
  });
});

app.post('/api/donation/create-invoice', async (req, res) => {
  const uid = typeof req.body?.uid === 'string' ? req.body.uid.trim() : '';
  const fromTelegram =
    typeof req.body?.fromTelegram === 'string' ? req.body.fromTelegram.trim().slice(0, 64) : '@monq_user';
  const telegramId =
    typeof req.body?.telegramId === 'string' ? req.body.telegramId.trim().slice(0, 64) : undefined;
  const toUid = typeof req.body?.toUid === 'string' ? req.body.toUid.trim().slice(0, 128) : '';
  const toTelegram =
    typeof req.body?.toTelegram === 'string' ? req.body.toTelegram.trim().slice(0, 64) : '@author';
  const targetId =
    typeof req.body?.targetId === 'string' ? req.body.targetId.trim().slice(0, 128) : '';
  const targetTitle =
    typeof req.body?.targetTitle === 'string' ? req.body.targetTitle.trim().slice(0, 140) : 'Донат автору';
  const targetType = req.body?.targetType === 'playlist' ? 'playlist' : 'track';
  const rawStars = Number(req.body?.amountStars ?? req.body?.amountGram ?? 0);
  const amountStars = Math.round(rawStars);

  if (!uid || !/^[a-zA-Z0-9_-]{3,128}$/.test(uid)) {
    res.status(400).json({ error: 'Сначала авторизуйтесь в аккаунте Monq' });
    return;
  }
  if (!Number.isFinite(amountStars) || amountStars < 1 || amountStars > 2500) {
    res.status(400).json({ error: 'Укажите сумму от 1 до 2 500 звёзд Telegram' });
    return;
  }
  if (!BOT_TOKEN) {
    res.status(503).json({ error: 'Telegram-бот (bottoken) ещё не настроен для оплаты Звёздами.' });
    return;
  }

  const now = Date.now();
  const rand = crypto.randomBytes(3).toString('hex');
  const invoiceId = `don_${now.toString(36)}_${rand}`;

  const invoiceUrl = await createTelegramStarsInvoiceLink({
    invoiceId,
    title: `Донат автору · ${amountStars} зв.`,
    description: `Поддержка ${toTelegram} за «${targetTitle}». Звёзды зачислятся на аккаунт автора в Monq.`,
    label: `Донат ${toTelegram}`,
    amountStars,
  });

  if (!invoiceUrl) {
    res.status(502).json({
      error: 'Telegram временно не вернул ссылку на оплату Звёздами. Проверьте токен бота и попробуйте снова.',
    });
    return;
  }

  if (invoices.size > 500) {
    const oldest = invoices.keys().next().value;
    if (oldest) invoices.delete(oldest);
  }

  const invoice: StarsInvoice = {
    invoiceId,
    kind: 'donation',
    uid,
    telegramHandle: fromTelegram,
    ...(telegramId ? { telegramId } : {}),
    toUid,
    toTelegram,
    targetId,
    targetTitle,
    targetType,
    amountStars,
    currency: 'XTR',
    invoiceUrl,
    status: 'pending',
    createdAt: now,
    expiresAt: now + 30 * 60 * 1000,
  };
  invoices.set(invoice.invoiceId, invoice);

  res.json({
    invoiceId: invoice.invoiceId,
    invoiceUrl: invoice.invoiceUrl,
    amountStars: invoice.amountStars,
    currency: 'XTR',
    toTelegram,
    status: invoice.status,
    expiresAt: invoice.expiresAt,
    botUsername,
  });
});

app.post('/api/payment/create-invoice', async (req, res) => {
  const uid = typeof req.body?.uid === 'string' ? req.body.uid.trim() : '';
  const telegramHandle =
    typeof req.body?.telegramHandle === 'string' ? req.body.telegramHandle.trim().slice(0, 64) : '@monq_user';
  const telegramId =
    typeof req.body?.telegramId === 'string' ? req.body.telegramId.trim().slice(0, 64) : undefined;

  if (!uid || !/^[a-zA-Z0-9_-]{3,128}$/.test(uid)) {
    res.status(400).json({ error: 'Сначала авторизуйтесь в аккаунте Monq' });
    return;
  }
  if (!BOT_TOKEN) {
    res.status(503).json({
      error: 'Telegram-бот (bottoken) ещё не настроен на сервере для оплаты Звёздами.',
    });
    return;
  }

  const now = Date.now();
  // Reuse active pending subscription invoice for same uid
  for (const existing of invoices.values()) {
    if (
      existing.kind === 'subscription' &&
      existing.uid === uid &&
      existing.status === 'pending' &&
      existing.invoiceUrl &&
      existing.expiresAt > now + 60_000
    ) {
      res.json({
        invoiceId: existing.invoiceId,
        invoiceUrl: existing.invoiceUrl,
        amountStars: MONQ_PLUS_STARS,
        currency: 'XTR',
        status: existing.status,
        expiresAt: existing.expiresAt,
        botUsername,
      });
      return;
    }
  }

  const rand = crypto.randomBytes(3).toString('hex');
  const invoiceId = `inv_${now.toString(36)}_${rand}`;
  const invoiceUrl = await createTelegramStarsInvoiceLink({
    invoiceId,
    title: 'Monq Plus',
    description: `Безлимитный доступ к музыке без цензуры и «Волна на двоих» навсегда · фиксированно ${MONQ_PLUS_STARS} звёзд.`,
    label: 'Monq Plus',
    amountStars: MONQ_PLUS_STARS,
  });

  if (!invoiceUrl) {
    res.status(502).json({
      error: 'Не удалось создать счёт Telegram Stars (XTR). Проверьте настройки бота.',
    });
    return;
  }

  if (invoices.size > 500) {
    const oldest = invoices.keys().next().value;
    if (oldest) invoices.delete(oldest);
  }

  const invoice: StarsInvoice = {
    invoiceId,
    kind: 'subscription',
    uid,
    telegramHandle: telegramHandle || '@monq_user',
    ...(telegramId ? { telegramId } : {}),
    amountStars: MONQ_PLUS_STARS,
    currency: 'XTR',
    invoiceUrl,
    status: 'pending',
    createdAt: now,
    expiresAt: now + 30 * 60 * 1000,
  };
  invoices.set(invoice.invoiceId, invoice);

  res.json({
    invoiceId: invoice.invoiceId,
    invoiceUrl: invoice.invoiceUrl,
    amountStars: MONQ_PLUS_STARS,
    currency: 'XTR',
    status: invoice.status,
    expiresAt: invoice.expiresAt,
    botUsername,
  });
});

function handleCheckStarsInvoice(req: express.Request, res: express.Response) {
  const invoiceId = String(req.params.invoiceId || '');
  if (!/^(inv|don)_[a-zA-Z0-9_]{6,48}$/.test(invoiceId)) {
    res.status(400).json({ error: 'Некорректный ID счёта' });
    return;
  }

  const invoice = invoices.get(invoiceId);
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
      creditedToAuthor: Boolean(invoice.creditedToAuthor),
    });
    return;
  }

  if (Date.now() > invoice.expiresAt) {
    invoice.status = 'expired';
    res.json({ invoiceId: invoice.invoiceId, status: 'expired', paid: false });
    return;
  }

  res.json({
    invoiceId: invoice.invoiceId,
    status: invoice.status,
    paid: false,
    amountStars: invoice.amountStars,
    expiresAt: invoice.expiresAt,
  });
}

app.get('/api/payment/check/:invoiceId', handleCheckStarsInvoice);
app.get('/api/donation/check/:invoiceId', handleCheckStarsInvoice);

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
    res.json({
      status: 'confirmed',
      confirmed: true,
      user: sess.user,
      firstSeenAt: acc?.firstSeenAt ?? Date.now(),
      subscriptionActive: Boolean(acc?.subscriptionActive),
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
  const ws = workspacesMap.get(uid) || null;
  let subscriptionActive = Boolean(ws?.profile && (ws.profile as { subscriptionActive?: boolean }).subscriptionActive);
  let firstSeenAt: number | null = null;
  if (uid.startsWith('tg_')) {
    const tgId = uid.slice(3);
    const acc = tgAccountsMap.get(tgId);
    if (acc) {
      subscriptionActive = subscriptionActive || Boolean(acc.subscriptionActive);
      firstSeenAt = acc.firstSeenAt;
    }
  }
  res.json({
    found: Boolean(ws),
    workspace: ws,
    subscriptionActive,
    firstSeenAt,
  });
});

app.put('/api/account/workspace', (req, res) => {
  const uid = typeof req.body?.uid === 'string' ? req.body.uid.trim() : '';
  if (!uid || !/^[a-zA-Z0-9_-]{3,128}$/.test(uid)) {
    res.status(400).json({ error: 'Invalid uid' });
    return;
  }

  const prev = workspacesMap.get(uid);
  const incomingProfile =
    req.body?.profile && typeof req.body.profile === 'object' ? req.body.profile : prev?.profile || { uid };
  const userTracks = Array.isArray(req.body?.userTracks)
    ? req.body.userTracks.slice(0, 200)
    : prev?.userTracks || [];
  const userPlaylists = Array.isArray(req.body?.userPlaylists)
    ? req.body.userPlaylists.slice(0, 60)
    : prev?.userPlaylists || [];
  const likes = Array.isArray(req.body?.likes) ? req.body.likes.slice(0, 300) : prev?.likes || [];
  const donations = Array.isArray(req.body?.donations)
    ? req.body.donations.slice(0, 100)
    : prev?.donations || [];

  // Reconcile public catalog entries for this uid
  for (const [id, trk] of publicTracksMap.entries()) {
    if (trk.ownerUid === uid) publicTracksMap.delete(id);
  }
  for (const t of userTracks) {
    if (t && t.isPublic && typeof t.id === 'string') {
      publicTracksMap.set(t.id, t);
    }
  }

  for (const [id, pl] of publicPlaylistsMap.entries()) {
    if (pl.ownerUid === uid) publicPlaylistsMap.delete(id);
  }
  for (const p of userPlaylists) {
    if (p && p.isPublic && typeof p.id === 'string') {
      publicPlaylistsMap.set(p.id, p);
    }
  }

  if (req.body?.creatorStat && typeof req.body.creatorStat === 'object' && typeof req.body.creatorStat.key === 'string') {
    creatorStatsMap.set(req.body.creatorStat.key, req.body.creatorStat);
  }

  const next: WorkspaceRecord = {
    uid,
    profile: incomingProfile,
    userTracks,
    userPlaylists,
    likes,
    donations,
    updatedAt: Date.now(),
  };
  workspacesMap.set(uid, next);
  scheduleSaveWorkspacesStore();
  res.json({ ok: true, updatedAt: next.updatedAt });
});

app.get('/api/catalog/public', (_req, res) => {
  res.json({
    tracks: Array.from(publicTracksMap.values()).slice(0, 150),
    playlists: Array.from(publicPlaylistsMap.values()).slice(0, 60),
    creatorStats: Array.from(creatorStatsMap.values()).slice(0, 40),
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
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (!isVercel) {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Monq server listening on http://0.0.0.0:${PORT}`);
    void initTelegramBot();
  });
}

if (!isVercel) {
  void startServer();
}

export { app };
export default app;

