import { useEffect, useState } from 'react';
import { Check, Copy, Download, Send, Sparkles, X } from 'lucide-react';
import { Track } from '../types';
import { parseJsonSafe } from '../utils/api';

interface ShareCardModalProps {
  track: Track | null;
  botUsername?: string;
  supportsInline?: boolean;
  userUid?: string;
  telegramId?: string;
  onNotify?: (msg: string) => void;
  onClose: () => void;
}

export function ShareCardModal({
  track,
  botUsername,
  supportsInline = false,
  userUid,
  telegramId,
  onNotify,
  onClose,
}: ShareCardModalProps) {
  const [copied, setCopied] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [shareMeta, setShareMeta] = useState<{
    token: string;
    startParam: string;
    tgDeepLink: string;
  } | null>(null);

  const effectiveBot = (botUsername || 'MonqMusic_bot').replace(/^@/, '');

  useEffect(() => {
    if (!track) {
      setShareMeta(null);
      return;
    }
    let cancelled = false;
    const scMatch = track.id.match(/^sc_(\d{3,20})$/);
    const optimisticToken = scMatch ? track.id : track.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
    const optimisticStart = `trk_${optimisticToken}`;
    setShareMeta({
      token: optimisticToken,
      startParam: optimisticStart,
      tgDeepLink: `https://t.me/${effectiveBot}?startapp=${encodeURIComponent(optimisticStart)}`,
    });

    fetch('/api/share/track', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ track }),
    })
      .then((r) =>
        r.ok
          ? parseJsonSafe<{
              ok?: boolean;
              token?: string;
              startParam?: string;
              tgDeepLink?: string;
            }>(r)
          : null
      )
      .then((parsed) => {
        const data = parsed?.ok ? parsed.data : null;
        if (!cancelled && data?.ok && data.token && data.startParam && data.tgDeepLink) {
          setShareMeta({
            token: data.token,
            startParam: data.startParam,
            tgDeepLink: data.tgDeepLink,
          });
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [track?.id, effectiveBot]);

  if (!track) return null;

  const fallbackStart = `trk_${track.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48)}`;
  const startParam = shareMeta?.startParam || fallbackStart;
  const tgDeepLink =
    shareMeta?.tgDeepLink ||
    `https://t.me/${effectiveBot}?startapp=${encodeURIComponent(startParam)}`;

  const tgShareHref = `https://t.me/share/url?url=${encodeURIComponent(
    tgDeepLink
  )}&text=${encodeURIComponent(`🎧 Слушаю в Monq: ${track.title} — ${track.artist}`)}`;

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(tgDeepLink);
      setCopied(true);
      onNotify?.('Ссылка для запуска в Telegram скопирована');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore
    }
  };

  const handleShareTelegram = () => {
    const tgApp = window.Telegram?.WebApp;

    if (tgApp && supportsInline && typeof tgApp.switchInlineQuery === 'function') {
      tgApp.switchInlineQuery(startParam, ['users', 'groups', 'channels']);
      return;
    }

    // Send a rich cover-photo card in bot DM as well so the user can also forward it directly with cover
    if (telegramId || (userUid && userUid.startsWith('tg_'))) {
      fetch('/api/share/send-card', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind: 'track',
          token: shareMeta?.token,
          track,
          uid: userUid,
          telegramId,
        }),
      }).catch(() => {});
    }

    if (tgApp && typeof tgApp.openTelegramLink === 'function') {
      tgApp.openTelegramLink(tgShareHref);
    } else {
      window.open(tgShareHref, '_blank', 'noopener,noreferrer');
    }
  };

  const handleDownloadCard = async () => {
    setDownloading(true);
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 1080;
      canvas.height = 1350;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      // Dark obsidian background
      ctx.fillStyle = '#07080D';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // Luminous viscous gradient backdrop
      const grad = ctx.createRadialGradient(640, 560, 80, 540, 620, 740);
      grad.addColorStop(0, 'rgba(56, 189, 248, 0.72)');
      grad.addColorStop(0.45, 'rgba(139, 92, 246, 0.45)');
      grad.addColorStop(1, 'rgba(7, 8, 13, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // Draw cover art with rounded clip if loadable
      await new Promise<void>((resolve) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => {
          ctx.save();
          const x = 190;
          const y = 240;
          const size = 700;
          const r = 48;
          ctx.beginPath();
          ctx.moveTo(x + r, y);
          ctx.arcTo(x + size, y, x + size, y + size, r);
          ctx.arcTo(x + size, y + size, x, y + size, r);
          ctx.arcTo(x, y + size, x, y, r);
          ctx.arcTo(x, y, x + size, y, r);
          ctx.closePath();
          ctx.clip();
          ctx.drawImage(img, x, y, size, size);
          ctx.restore();
          resolve();
        };
        img.onerror = () => resolve();
        img.src = track.coverUrl;
      });

      // Text metadata
      ctx.fillStyle = '#FFFFFF';
      ctx.font = 'bold 54px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(track.title.slice(0, 28), 540, 1045);

      ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
      ctx.font = '500 34px sans-serif';
      ctx.fillText(`${track.artist} · ${track.creatorTelegram}`, 540, 1110);

      ctx.fillStyle = 'rgba(56, 189, 248, 0.9)';
      ctx.font = 'bold 30px sans-serif';
      ctx.fillText(`@${effectiveBot} · Telegram Mini App`, 540, 1235);

      const url = canvas.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = url;
      a.download = `monq_${track.title.replace(/[^a-zA-Z0-9а-яА-Я_-]/g, '_')}.png`;
      a.click();
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="font-dela fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-sm p-0 sm:p-4">
      <div className="w-full sm:max-w-md bg-black border border-white/10 rounded-t-3xl sm:rounded-2xl overflow-hidden shadow-2xl">
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10">
          <h2 className="text-lg font-semibold text-white">Карточка для Telegram и Историй</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть"
            className="p-2 rounded-lg text-zinc-400 hover:text-white"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {/* Story Card Visual Preview */}
          <div className="relative mx-auto w-64 rounded-3xl overflow-hidden bg-black border border-white/15 p-5 shadow-2xl">
            <div className="absolute inset-0 bg-[radial-gradient(circle_at_60%_35%,rgba(56,189,248,0.45),rgba(139,92,246,0.22)_50%,transparent_80%)] pointer-events-none" />
            <div className="relative z-10 flex flex-col items-center text-center space-y-3">
              <div className="w-full flex items-center justify-between text-[10px] font-semibold text-white/75">
                <span className="flex items-center gap-1.5">
                  <img
                    src="/assets/aistudio/Monq_Blue_Avatar_920ef078.jpg"
                    alt="Monq"
                    className="w-4 h-4 rounded-full object-cover"
                  />
                  Monq
                </span>
                <span className="inline-flex items-center gap-1 text-sky-300">
                  <Sparkles className="w-3 h-3" />
                  Сейчас играет
                </span>
              </div>

              <img
                src={track.coverUrl}
                alt={track.title}
                referrerPolicy="no-referrer"
                className="w-44 h-44 rounded-2xl object-cover border border-white/20 shadow-xl"
              />

              <div className="w-full space-y-0.5 pt-1">
                <p className="text-sm font-bold text-white truncate">{track.title}</p>
                <p className="text-xs text-zinc-300 truncate">
                  {track.artist} · {track.creatorTelegram}
                </p>
              </div>

              <span className="text-[10px] font-medium text-sky-300/80">
                {track.genre} · Открывается в Telegram
              </span>
            </div>
          </div>

          {/* Share Actions */}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={handleDownloadCard}
              disabled={downloading}
              className="py-2.5 px-3 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-medium text-white flex items-center justify-center gap-1.5 transition-colors"
            >
              <Download className="w-4 h-4" />
              {downloading ? 'Сохраняю...' : 'Скачать карточку'}
            </button>

            <button
              type="button"
              onClick={handleCopyLink}
              className="py-2.5 px-3 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-medium text-white flex items-center justify-center gap-1.5 transition-colors"
            >
              {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
              {copied ? 'Скопировано' : 'Ссылка для ТГ'}
            </button>
          </div>

          <button
            type="button"
            onClick={handleShareTelegram}
            className="w-full py-3 px-4 rounded-xl bg-sky-400 hover:bg-sky-300 text-zinc-950 text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
          >
            <Send className="w-4 h-4" />
            Поделиться в Telegram
          </button>
        </div>
      </div>
    </div>
  );
}
