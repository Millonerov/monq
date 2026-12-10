import React, { useEffect, useState } from 'react';
import { ExternalLink, Loader2, Lock, Send, ShieldCheck, X } from 'lucide-react';
import { ACCENT_THEMES, AccentPreset, TelegramWebAppUser, VALIDATION_LIMITS } from '../types';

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
  onBindTelegram: (handle: string, telegramId?: string) => Promise<void>;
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
  onBindTelegram,
}: TelegramLinkModalProps) {
  const [handleInput, setHandleInput] = useState(
    currentTelegramHandle || (detectedTgUser?.username ? `@${detectedTgUser.username}` : '')
  );
  const [tgIdInput, setTgIdInput] = useState(
    currentTelegramId || (detectedTgUser?.id ? String(detectedTgUser.id) : '')
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [botLoginLink, setBotLoginLink] = useState('');
  const [botLoginToken, setBotLoginToken] = useState('');
  const [botLoginPending, setBotLoginPending] = useState(false);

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
        if (!res.ok) return;
        const data = (await res.json()) as {
          confirmed?: boolean;
          status?: string;
          user?: TelegramWebAppUser;
          firstSeenAt?: number;
          subscriptionActive?: boolean;
        };
        if (cancelled) return;
        if (data.confirmed && data.user) {
          setBotLoginPending(false);
          onTelegramSessionLogin(data.user, {
            firstSeenAt: data.firstSeenAt,
            subscriptionActive: data.subscriptionActive,
          });
          onClose();
        } else if (data.status === 'expired') {
          setBotLoginPending(false);
          setError('Время сессии истекло, нажмите «Войти через бота» ещё раз.');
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

  const handleStartBotLogin = async () => {
    setError('');
    setLoading(true);
    try {
      const res = await fetch('/api/telegram/login-session', { method: 'POST' });
      const data = (await res.json()) as {
        token?: string;
        botDeepLink?: string;
        error?: string;
      };
      if (!res.ok || !data.token || !data.botDeepLink) {
        throw new Error(data.error || 'Бот недоступен для быстрого входа, используйте @username ниже.');
      }
      setBotLoginToken(data.token);
      setBotLoginLink(data.botDeepLink);
      setBotLoginPending(true);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Не удалось создать ссылку для входа через бота, введите @username ниже'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isPermanentlyLinked) {
      setError('Аккаунт Telegram уже привязан раз и навсегда.');
      return;
    }
    let normalized = handleInput.trim();
    if (!normalized.startsWith('@')) {
      normalized = `@${normalized}`;
    }
    if (!VALIDATION_LIMITS.HANDLE_REGEX.test(normalized)) {
      setError('Введите корректный Telegram @username (от 3 до 32 латинских символов или цифр)');
      return;
    }

    setError('');
    setLoading(true);
    try {
      await onBindTelegram(normalized, tgIdInput.trim() || undefined);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось подключить Telegram аккаунт');
    } finally {
      setLoading(false);
    }
  };

  const boundHandleLabel =
    currentTelegramHandle ||
    (detectedTgUser?.username
      ? `@${detectedTgUser.username}`
      : detectedTgUser?.first_name || '@monq_user');
  const boundIdLabel =
    currentTelegramId || (detectedTgUser?.id ? String(detectedTgUser.id) : '');

  return (
    <div className="font-dela fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-sm p-0 sm:p-4">
      <div className="w-full sm:max-w-md max-h-[90dvh] flex flex-col bg-black border border-white/10 rounded-t-3xl sm:rounded-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 sm:px-6 py-4 border-b border-white/10 shrink-0">
          <h2 className="text-base sm:text-lg font-semibold text-zinc-100">
            Аккаунт Telegram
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
          {botUsername && (
            <a
              href={`https://t.me/${botUsername}`}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-between p-3 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] transition-colors text-xs text-zinc-200"
            >
              <span className="flex items-center gap-2 min-w-0">
                <Send className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                <span className="truncate">
                  Официальный бот Monq: <strong className="text-white">@{botUsername}</strong>
                </span>
              </span>
              <span className="text-sky-400 font-medium shrink-0 ml-2">Открыть →</span>
            </a>
          )}

          {isAccountActive && (detectedTgUser || isPermanentlyLinked) ? (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 space-y-2.5">
                <div className="flex items-center gap-2 text-emerald-400 text-xs font-semibold">
                  <Lock className="w-4 h-4 shrink-0" />
                  <span>Привязано напрямую к Telegram</span>
                </div>
                <p className="text-sm text-white font-semibold break-all">{boundHandleLabel}</p>
                {boundIdLabel && (
                  <p className="text-[11px] font-mono-nums text-zinc-400">
                    Telegram ID: {boundIdLabel}
                  </p>
                )}
                <p className="text-[11px] text-zinc-300 leading-relaxed">
                  Все ваши треки, плейлисты, лайки, подписка Monq Plus и настройки сохраняются напрямую за этим аккаунтом Telegram без сторонних входов.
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
            <div className="space-y-5">
              {botUsername && (
                <div className="space-y-3 p-4 rounded-2xl bg-white/[0.04] border border-white/10">
                  <div className="space-y-1">
                    <p className="text-xs font-semibold text-white">
                      Быстрый вход и синхронизация через бота
                    </p>
                    <p className="text-[11px] text-zinc-400 leading-relaxed">
                      Если на телефоне вы уже слушаете в боте, нажмите ниже и подтвердите Start — база треков, плейлисты и подписка загрузятся сюда на ПК мгновенно.
                    </p>
                  </div>

                  {!botLoginPending ? (
                    <button
                      type="button"
                      onClick={handleStartBotLogin}
                      disabled={loading}
                      className={`w-full py-3 px-4 rounded-xl text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-60 ${accent.button}`}
                    >
                      {loading ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Send className="w-4 h-4" />
                      )}
                      Войти через @{botUsername}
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
                        <span>Подтвердить вход в Telegram</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                      <div className="flex items-center gap-2 text-[11px] text-zinc-400">
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-400 shrink-0" />
                        <span>Ожидаем нажатие Start в боте...</span>
                      </div>
                    </div>
                  )}
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-4">
                <div className="p-3.5 rounded-xl bg-[#0a0a0a] border border-white/10 flex items-start gap-3">
                  <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  <p className="text-xs text-zinc-300 leading-relaxed">
                    Или подключите профиль по вашему <strong>@username</strong> прямо сейчас — без сторонних аккаунтов.
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                    Ваш Telegram @username
                  </label>
                  <input
                    type="text"
                    value={handleInput}
                    onChange={(e) => setHandleInput(e.target.value)}
                    placeholder="@artem"
                    className="w-full bg-[#0a0a0a] border border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-zinc-100 focus:outline-none focus:border-amber-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                    Telegram ID (необязательно)
                  </label>
                  <input
                    type="text"
                    value={tgIdInput}
                    onChange={(e) => setTgIdInput(e.target.value)}
                    placeholder="Например: 749182041"
                    className="w-full bg-[#0a0a0a] border border-white/10 rounded-xl px-3.5 py-2.5 text-sm font-mono-nums text-zinc-100 focus:outline-none focus:border-amber-500"
                  />
                </div>

                {error && <p className="text-xs text-rose-400">{error}</p>}

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-3 px-4 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-white text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-60 transition-colors"
                >
                  {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                  Подключить профиль Telegram
                </button>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
