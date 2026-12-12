export const MIN_TRACK_DURATION_SEC = 30;
export const MAX_TRACK_DURATION_SEC = 300; // 5 minutes
export const WAVE_REQUIRED_LIKES = 10;

const AI_OR_SPAM_PATTERN =
  /(?:\b(?:suno(?:\s*ai)?|udio(?:\s*ai)?|aiva|boomy|mubert|soundraw|aimusic|bgm|royalty[\s-]*free|no[\s-]*copyright|stock[\s-]*music|vinahouse)\b|ai[\s_-]*(?:generated|music|song|track|cover|remix|voice|vocals|slop|version)|нейросет|нейромузык|нейротрек|нейрокавер|ии[\s_-]*кавер|сгенерировано[\s_-]*ии|luxury\s*deep|koifish|deep\s*chill\s*mix|nhạc\s*trẻ|nhac\s*remix|nonstop\s*remix|tuyển\s*tập|sleep\s*music|study\s*music|meditation\s*music|relaxing\s*music|relaxing\s*piano|cafe\s*music|spa\s*music|background\s*music|lofi\s*girl\s*24|24\/7\s*radio|\b1\s*hour\b|\b10\s*hours\b|mega\s*mix|full\s*album\s*mix)/iu;

const WAVE_FILLER_PATTERN =
  /(?:\btype\s*beat\b|\bfree\s*beat\b|\bfree\s*for\s*profit\b|\bkaraoke\b|\binstrumental\s*remake\b|\b8d\s*audio\b)/iu;

export function isAiOrSpamMusicText(
  title?: unknown,
  artist?: unknown,
  strictWave = false
): boolean {
  const t = typeof title === 'string' ? title : '';
  const a = typeof artist === 'string' ? artist : '';
  const combined = `${a} ${t}`.trim();
  if (!combined) return true;
  if (AI_OR_SPAM_PATTERN.test(combined)) return true;
  if (strictWave && WAVE_FILLER_PATTERN.test(combined)) return true;
  return false;
}

export function isEligibleMusicTrack(
  track?: { title?: unknown; artist?: unknown; durationSec?: unknown } | null,
  strictWave = false
): boolean {
  if (!track || typeof track !== 'object') return false;
  const dur = Number(track.durationSec);
  if (!Number.isFinite(dur) || dur < MIN_TRACK_DURATION_SEC || dur > MAX_TRACK_DURATION_SEC) {
    return false;
  }
  if (isAiOrSpamMusicText(track.title, track.artist, strictWave)) {
    return false;
  }
  return true;
}
