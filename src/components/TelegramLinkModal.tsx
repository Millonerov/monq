import React, { useEffect, useState } from 'react';
import { ExternalLink, Loader2, Lock, Send, ShieldCheck, X } from 'lucide-react';
import { ACCENT_THEMES, AccentPreset, TelegramWebAppUser } from '../types';
import { parseJsonSafe } from '../utils/api';

interface TelegramLinkModalProps {
  isOpen: boolean;
  onClose: () => void;
  isAccountActive: boolean;
  isPermanentlyLinked: boolean;
  detectedTgUser: TelegramWebAppUser | null;
  currentTelegramHandle?: string;
  currentTelegramId?: string;
  botUsername?: string;
  accentPreset: AccentPreset;
  onTelegramSessionLogin: (
    user: TelegramWebAppUser,
    meta?: { firstSeenAt?: number | null; subscriptionActive?: boolean }
  ) => void;
}

export function TelegramLinkModal({
  isOpen,
  onClose,
  isAccountActive,
  isPermanentlyLinked,
  detectedTgUser,
  currentTelegramHandle,
  currentTelegramId,
  botUsername,
  accentPreset,
  onTelegramSessionLogin,
}: TelegramLinkModalProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [botLoginLink, setBotLoginLink] = useState('');
  const [botLoginToken, setBotLoginToken] = useState('');
  const [botLoginPending, setBotLoginPending] = useState(false);

  const effectiveBot = botUsername || 'MonqMusic_bot';

  useEffect(() => {
    if (!isOpen) {
      setBotLoginPending(false);
      setBotLoginLink('');
      setBotLoginToken('');
      setError('');
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || !botLoginPending || !botLoginToken) return;
    let cancelled = false;
    const timer = setInterval(async () => {
      try {
        const res = await fetch(`/api/telegram/login-status/${encodeURIComponent(botLoginToken)}`);
        const parsed = await parseJsonSafe<{
          confirmed?: boolean;
          status?: string;
          user?: TelegramWebAppUser;
          firstSeenAt?: number;
          subscriptionActive?: boolean;
        }>(res);
        if (cancelled || !parsed.data) return;
        const data = parsed.data;
        if (data.confirmed && data.user) {
          setBotLoginPending(false);
          onTelegramSessionLogin(data.user, {
            firstSeenAt: data.firstSeenAt,
            subscriptionActive: data.subscriptionActive,
          });
          onClose();
        } else if (data.status === 'expired') {
          setBotLoginPending(false);
          setError('Время ссылки истекло — запросите новую в один клик.');
        }
      } catch {
        // ignore transient network errors
      }
    }, 1500);

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [isOpen, botLoginPending, botLoginToken, onTelegramSessionLogin, onClose]);

  if (!isOpen) return null;
  const accent = ACCENT_THEMES[accentPreset];

  const handleStartBotSync = async () => {
    setError('');
    setLoading(true);
    try {
      const res = await fetch('/api/telegram/login-session', { method: 'POST' });
      const parsed = await parseJsonSafe<{
        token?: string;
        botDeepLink?: string;
      }>(res, 'Не удалось создать ссылку синхронизации с ботом.');
      if (!parsed.ok || !parsed.data?.token || !parsed.data?.botDeepLink) {
        throw new Error(parsed.errorMessage);
      }
      setBotLoginToken(parsed.data.token);
      setBotLoginLink(parsed.data.botDeepLink);
      setBotLoginPending(true);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Не удалось создать ссылку синхронизации с ботом'
      );
    } finally {
      setLoading(false);
    }
  };

  const boundHandleLabel =
    (detectedTgUser?.username ? `@${detectedTgUser.username}` : '') ||
    currentTelegramHandle ||
    (detectedTgUser?.first_name ? detectedTgUser.first_name : '@monq_user');
  const boundIdLabel =
    currentTelegramId || (detectedTgUser?.id ? String(detectedTgUser.id) : '');

  return (
    <div className="font-dela fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-sm p-0 sm:p-4">
      <div className="w-full sm:max-w-md max-h-[90dvh] flex flex-col bg-black border border-white/10 rounded-t-3xl sm:rounded-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 sm:px-6 py-4 border-b border-white/10 shrink-0">
          <h2 className="text-base sm:text-lg font-semibold text-zinc-100">
            Профиль Telegram
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-zinc-400 hover:text-zinc-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 sm:p-6 space-y-5 overflow-y-auto">
          <a
            href={`https://t.me/${effectiveBot}`}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-between p-3 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] transition-colors text-xs text-zinc-200"
          >
            <span className="flex items-center gap-2 min-w-0">
              <Send className="w-3.5 h-3.5 text-sky-400 shrink-0" />
              <span className="truncate">
                Бот Monq: <strong className="text-white">@{effectiveBot}</strong>
              </span>
            </span>
            <span className="text-sky-400 font-medium shrink-0 ml-2">Открыть →</span>
          </a>

          {isAccountActive && (detectedTgUser || isPermanentlyLinked) ? (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 space-y-2.5">
                <div className="flex items-center gap-2 text-emerald-400 text-xs font-semibold">
                  <Lock className="w-4 h-4 shrink-0" />
                  <span>Подключено автоматически через Telegram</span>
                </div>
                <p className="text-sm text-white font-semibold break-all">{boundHandleLabel}</p>
                {boundIdLabel && (
                  <p className="text-[11px] font-mono-nums text-zinc-400">
                    Telegram ID: {boundIdLabel}
                  </p>
                )}
                <p className="text-[11px] text-zinc-300 leading-relaxed">
                  Ник и ID подтянуты напрямую из Telegram автоматически и защищены от подмены — чужой @username указать невозможно.
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                className={`w-full py-3 px-4 rounded-xl text-sm font-semibold ${accent.button}`}
              >
                Готово
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-white/[0.04] border border-white/10 space-y-2">
                <div className="flex items-center gap-2 text-emerald-400 text-xs font-semibold">
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  <span>Защита от кражи @username</span>
                </div>
                <p className="text-[11px] text-zinc-300 leading-relaxed">
                  Ручной ввод @username отключён, чтобы никто не мог занять чужой ник. При открытии в Telegram ваш профиль определяется сразу автоматически, а в браузере на ПК можно привязать библиотеку одним подтверждением в боте.
                </p>
              </div>

              {!botLoginPending ? (
                <button
                  type="button"
                  onClick={handleStartBotSync}
                  disabled={loading}
                  className={`w-full py-3 px-4 rounded-xl text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-60 ${accent.button}`}
                >
                  {loading ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Send className="w-4 h-4" />
                  )}
                  Синхронизировать с @{effectiveBot}
                </button>
              ) : (
                <div className="space-y-2.5">
                  <a
                    href={botLoginLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`w-full py-3 px-4 rounded-xl text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 ${accent.button}`}
                  >
                    <Send className="w-4 h-4" />
                    <span>Подтвердить в Telegram</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                  <div className="flex items-center gap-2 text-[11px] text-zinc-400">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-400 shrink-0" />
                    <span>Ожидаем нажатие Start в боте...</span>
                  </div>
                </div>
              )}

              {error && <p className="text-xs text-rose-400">{error}</p>}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
