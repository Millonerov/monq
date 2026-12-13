import React, { useState } from 'react';
import { Check, Copy, Loader2, Lock, Radio, Send, Sparkles, Users, X } from 'lucide-react';
import { ListeningRoom, Track } from '../types';

interface DuoWaveModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeRoom: ListeningRoom | null;
  currentTrack: Track | null;
  botUsername?: string;
  supportsInline?: boolean;
  userUid?: string;
  telegramId?: string;
  isAuthenticated: boolean;
  subscriptionActive: boolean;
  onRequireAuth: () => void;
  onOpenPlus: () => void;
  onCreateRoom: () => Promise<void>;
  onJoinRoom: (roomId: string) => Promise<void>;
  onLeaveRoom: () => void;
  onSendReaction: (emoji: string) => Promise<void>;
}

const REACTIONS = ['🔥', '⚡', '💜', '🎧'] as const;

export function DuoWaveModal({
  isOpen,
  onClose,
  activeRoom,
  currentTrack,
  botUsername,
  supportsInline = false,
  userUid,
  telegramId,
  isAuthenticated,
  subscriptionActive,
  onRequireAuth,
  onOpenPlus,
  onCreateRoom,
  onJoinRoom,
  onLeaveRoom,
  onSendReaction,
}: DuoWaveModalProps) {
  const [joinCode, setJoinCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');

  if (!isOpen) return null;

  const effectiveBot = (botUsername || 'MonqMusic_bot').replace(/^@/, '');
  const startParam = activeRoom ? `room_${activeRoom.id}` : '';
  const shareUrl = activeRoom
    ? `https://t.me/${effectiveBot}?startapp=${encodeURIComponent(startParam)}`
    : '';
  const telegramShareHref = activeRoom
    ? `https://t.me/share/url?url=${encodeURIComponent(shareUrl)}&text=${encodeURIComponent(
        `Залетай в «Волну на двоих» на Monq — слушаем ${currentTrack?.title || 'треки'} вместе`
      )}`
    : '#';

  const handleCopy = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError('Не удалось скопировать ссылку');
    }
  };

  const handleInviteInTelegram = () => {
    if (!activeRoom) return;
    const tgApp = window.Telegram?.WebApp;

    if (tgApp && supportsInline && typeof tgApp.switchInlineQuery === 'function') {
      tgApp.switchInlineQuery(startParam, ['users', 'groups', 'channels']);
      return;
    }

    if (telegramId || (userUid && userUid.startsWith('tg_'))) {
      fetch('/api/share/send-card', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind: 'room',
          roomId: activeRoom.id,
          uid: userUid,
          telegramId,
        }),
      }).catch(() => {});
    }

    if (tgApp && typeof tgApp.openTelegramLink === 'function') {
      tgApp.openTelegramLink(telegramShareHref);
    } else {
      window.open(telegramShareHref, '_blank', 'noopener,noreferrer');
    }
  };

  const handleCreate = async () => {
    if (!subscriptionActive) {
      onClose();
      onOpenPlus();
      return;
    }
    if (!isAuthenticated) {
      onRequireAuth();
      return;
    }
    setError('');
    setLoading(true);
    try {
      await onCreateRoom();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось создать комнату');
    } finally {
      setLoading(false);
    }
  };

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = joinCode.trim();
    const startMatch = raw.match(/startapp=room_([a-zA-Z0-9_-]+)/);
    const roomQueryMatch = raw.match(/room=([a-zA-Z0-9_-]+)/);
    const extracted = startMatch
      ? startMatch[1]
      : roomQueryMatch
        ? roomQueryMatch[1]
        : raw.replace(/[^a-zA-Z0-9_-]/g, '');
    if (!extracted) {
      setError('Вставьте код или ссылку комнаты');
      return;
    }
    setError('');
    setLoading(true);
    try {
      await onJoinRoom(extracted);
      setJoinCode('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Комната не найдена');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="font-dela fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-sm p-0 sm:p-4">
      <div className="w-full sm:max-w-md max-h-[90dvh] flex flex-col bg-black border border-white/10 rounded-t-3xl sm:rounded-2xl overflow-hidden shadow-2xl">
        <div className="flex items-center justify-between px-4 sm:px-6 py-4 border-b border-white/10 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <Users className="w-5 h-5 text-sky-400 shrink-0" />
            <h2 className="text-base sm:text-lg font-semibold text-white truncate">Слушать вдвоём</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть"
            className="p-2 rounded-lg text-zinc-400 hover:text-white shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 sm:p-6 space-y-5 overflow-y-auto">
          {activeRoom ? (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-white/[0.04] border border-white/10 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-400 min-w-0">
                    <Radio className="w-3.5 h-3.5 animate-pulse shrink-0" />
                    <span className="truncate">Синхронный эфир активен</span>
                  </span>
                  <span className="font-mono-nums text-xs text-zinc-400 shrink-0">#{activeRoom.id}</span>
                </div>

                <div className="text-xs text-zinc-300 space-y-1">
                  <p className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-zinc-500">Хост:</span>
                    <span className="font-semibold text-white break-all">{activeRoom.hostTelegram}</span>
                    {activeRoom.hostIsSupporter && (
                      <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-sky-300 bg-sky-400/15 px-2 py-0.5 rounded-full">
                        <Sparkles className="w-2.5 h-2.5" />
                        Саппортер
                      </span>
                    )}
                  </p>
                  <p className="break-words">
                    <span className="text-zinc-500">Собеседник: </span>
                    {activeRoom.guestTelegram ? (
                      <span className="font-semibold text-white">{activeRoom.guestTelegram}</span>
                    ) : (
                      <span className="text-zinc-400">Ожидаем подключения по ссылке...</span>
                    )}
                  </p>
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-xs text-zinc-400">Отправить приглашение другу</p>
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCopy}
                    className="w-full sm:flex-1 min-h-[42px] py-2.5 px-3.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-medium text-white flex items-center justify-center gap-1.5 transition-colors"
                  >
                    {copied ? <Check className="w-4 h-4 text-emerald-400 shrink-0" /> : <Copy className="w-4 h-4 shrink-0" />}
                    <span>{copied ? 'Скопировано' : 'Ссылка для ТГ'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleInviteInTelegram}
                    className="w-full sm:flex-1 min-h-[42px] py-2.5 px-3.5 rounded-xl bg-sky-400 hover:bg-sky-300 text-zinc-950 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <Send className="w-3.5 h-3.5 shrink-0" />
                    <span>Позвать в ТГ</span>
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-xs text-zinc-400">Реакции в реальном времени</p>
                <div className="grid grid-cols-4 gap-2">
                  {REACTIONS.map((emoji) => (
                    <button
                      key={emoji}
                      type="button"
                      onClick={() => onSendReaction(emoji)}
                      className="py-2.5 rounded-xl bg-white/[0.06] hover:bg-white/15 text-lg transition-transform active:scale-90"
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  onLeaveRoom();
                  onClose();
                }}
                className="w-full min-h-[42px] py-2.5 rounded-xl border border-rose-500/30 text-xs font-medium text-rose-300 hover:bg-rose-500/10 transition-colors"
              >
                Выйти из комнаты
              </button>
            </div>
          ) : (
            <div className="space-y-4 sm:space-y-5">
              <div className="p-4 rounded-2xl bg-white/[0.04] border border-white/10 space-y-2">
                <p className="text-xs text-white leading-relaxed">
                  Приглашать друзей и создавать комнату для совместного прослушивания может только
                  человек с подпиской <strong className="text-sky-400">Monq Plus</strong>.
                </p>
                <p className="text-[11px] text-zinc-400 leading-relaxed">
                  Но если у вас пока нет подписки, вы всё равно можете{' '}
                  <strong className="text-zinc-200">бесплатно принимать вызовы</strong> по ссылке
                  или коду от человека с <strong className="text-zinc-200">Monq Plus</strong> —
                  музыка и паузы синхронизируются автоматически.
                </p>
              </div>

              {subscriptionActive ? (
                <button
                  type="button"
                  onClick={handleCreate}
                  disabled={loading}
                  className="w-full min-h-[44px] py-3 px-4 rounded-xl bg-white text-zinc-950 hover:bg-zinc-200 text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-60 transition-colors"
                >
                  {loading ? <Loader2 className="w-4 h-4 animate-spin shrink-0" /> : <Radio className="w-4 h-4 shrink-0" />}
                  <span>Создать комнату и пригласить</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleCreate}
                  className="w-full min-h-[44px] py-3 px-4 rounded-xl bg-white/[0.07] hover:bg-white/[0.13] border border-white/15 text-xs sm:text-sm text-zinc-100 flex items-center justify-center gap-2 text-center transition-colors"
                >
                  <Lock className="w-4 h-4 text-sky-400 shrink-0" />
                  <span>Приглашения — с Monq Plus (99 звёзд)</span>
                </button>
              )}

              <div className="relative flex items-center py-1">
                <div className="flex-grow border-t border-white/10" />
                <span className="px-2.5 text-[10px] sm:text-[11px] text-zinc-500 text-center">
                  принять вызов от подписчика
                </span>
                <div className="flex-grow border-t border-white/10" />
              </div>

              <form
                onSubmit={handleJoin}
                className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5"
              >
                <input
                  type="text"
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value)}
                  placeholder="Код комнаты или ссылка"
                  className="w-full min-w-0 sm:flex-1 bg-white/[0.05] border border-white/10 rounded-xl px-3.5 py-2.5 min-h-[42px] text-xs sm:text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/30"
                />
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full sm:w-auto shrink-0 min-h-[42px] px-5 py-2.5 rounded-xl bg-white text-zinc-950 hover:bg-zinc-200 text-xs sm:text-sm font-semibold transition-colors"
                >
                  Принять
                </button>
              </form>

              {error && <p className="text-xs text-rose-400">{error}</p>}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
