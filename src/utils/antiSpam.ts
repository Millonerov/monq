export interface AntiSpamResult {
  ok: boolean;
  reason?: string;
}

const URL_PROTOCOL_RE = /(https?|ftp|tg):\/\/|www\./i;
const SHORT_LINK_RE =
  /(^|[^a-zа-яё0-9])(t\.me|telegram\.me|telegram\.dog|vk\.com|vk\.cc|youtu\.be|youtube\.com|discord\.gg|discord\.com\/invite|bit\.ly|clck\.ru|tinyurl\.com|goo\.gl|instagr\.am|instagram\.com|tiktok\.com)/i;
const DOMAIN_RE =
  /(^|[^a-zа-яё0-9])[a-zа-яё0-9-]{2,}\.(ru|com|net|org|me|su|io|ai|gg|tv|cc|kz|ua|by|uz|info|biz|pro|shop|store|club|xyz|online|site|top|link|ly|be|gl|co|рф)(\/|\b|$)/i;
const OBFUSCATED_LINK_RE =
  /\bt\s*[\.\s_-]+\s*me\b|\bhttps?\s*[:]\s*\/\//i;

export function checkCommentAntiSpam(raw: string): AntiSpamResult {
  const text = raw.trim();
  if (!text) {
    return { ok: false, reason: 'Введите текст комментария' };
  }

  if (text.includes('@')) {
    return {
      ok: false,
      reason: 'Антиспам: упоминания @ и реклама каналов запрещены',
    };
  }

  if (
    URL_PROTOCOL_RE.test(text) ||
    SHORT_LINK_RE.test(text) ||
    DOMAIN_RE.test(text) ||
    OBFUSCATED_LINK_RE.test(text)
  ) {
    return {
      ok: false,
      reason: 'Антиспам: ссылки и домены в комментариях запрещены',
    };
  }

  return { ok: true };
}
