import React, { useState } from 'react';
import { Loader2, Lock, Send, ShieldCheck, X } from 'lucide-react';
import { ACCENT_THEMES, AccentPreset, TelegramWebAppUser, VALIDATION_LIMITS } from '../types';

interface TelegramLinkModalProps {
  isOpen: boolean;
  onClose: () => void;
  isSignedIn: boolean;
  isPermanentlyLinked: boolean;
  detectedTgUser: TelegramWebAppUser | null;
  currentTelegramHandle?: string;
  currentTelegramId?: string;
  botUsername?: string;
  accentPreset: AccentPreset;
  onGoogleSignIn: () => Promise<void>;
  onBindTelegram: (handle: string, telegramId?: string) => Promise<void>;
}

export function TelegramLinkModal({
  isOpen,
  onClose,
  isSignedIn,
  isPermanentlyLinked,
  detectedTgUser,
  currentTelegramHandle,
  currentTelegramId,
  botUsername,
  accentPreset,
  onGoogleSignIn,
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

  if (!isOpen) return null;
  const accent = ACCENT_THEMES[accentPreset];

  const handleSignInAndBind = async () => {
    setError('');
    setLoading(true);
    try {
      await onGoogleSignIn();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка входа');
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
      setError(err instanceof Error ? err.message : 'Не удалось привязать Telegram аккаунт');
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
            Привязка аккаунта Telegram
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

          {detectedTgUser && (
            <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/25 flex items-center gap-3">
              <Send className="w-4 h-4 text-emerald-400 shrink-0" />
              <div className="text-xs text-zinc-200 leading-relaxed min-w-0">
                Telegram подключён автоматически:{' '}
                <strong className="text-white break-all">
                  {detectedTgUser.username
                    ? `@${detectedTgUser.username}`
                    : detectedTgUser.first_name}
                </strong>
              </div>
            </div>
          )}

          {!isSignedIn ? (
            <div className="space-y-4">
              <p className="text-xs sm:text-sm text-zinc-300 leading-relaxed">
                {detectedTgUser
                  ? 'Ваш Telegram уже привязан к текущей сессии Monq на постоянной основе. Войдите через Google, чтобы закрепить единый профиль, плейлисты и подписку навсегда между ПК и телефоном.'
                  : 'Авторизуйтесь один раз, чтобы база данных Monq раз и навсегда закрепила ваш Telegram-аккаунт, плейлисты, подписку Monq Plus и персональные обои.'}
              </p>
              {error && <p className="text-xs text-rose-400">{error}</p>}
              <button
                type="button"
                onClick={handleSignInAndBind}
                disabled={loading}
                className={`w-full py-3 px-4 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-60 ${accent.button}`}
              >
                {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                {detectedTgUser ? 'Закрепить профиль в облаке навсегда' : 'Войти и привязать аккаунт'}
              </button>
            </div>
          ) : isPermanentlyLinked ? (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 space-y-2.5">
                <div className="flex items-center gap-2 text-emerald-400 text-xs font-semibold">
                  <Lock className="w-4 h-4 shrink-0" />
                  <span>Аккаунт привязан раз и навсегда</span>
                </div>
                <p className="text-sm text-white font-semibold break-all">{boundHandleLabel}</p>
                {boundIdLabel && (
                  <p className="text-[11px] font-mono-nums text-zinc-400">
                    Telegram ID: {boundIdLabel}
                  </p>
                )}
                <p className="text-[11px] text-zinc-300 leading-relaxed">
                  Отвязать или перепривязать этот профиль нельзя — все ваши треки, плейлисты и подписка Monq Plus закреплены за ним на всё время.
                </p>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="p-3.5 rounded-xl bg-[#0a0a0a] border border-white/10 flex items-start gap-3">
                <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                <p className="text-xs text-zinc-300 leading-relaxed">
                  Привязка выполняется <strong>один раз и навсегда</strong>. После сохранения сменить или отвязать Telegram от этого аккаунта будет нельзя.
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
                  Telegram ID (автоматически в Mini App или укажите вручную)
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
                className={`w-full py-3 px-4 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-60 ${accent.button}`}
              >
                {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                Привязать Telegram навсегда
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

