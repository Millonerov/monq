import React, { useCallback, useEffect, useState } from 'react';
import { Check, ExternalLink, Loader2, ShieldCheck, Sparkles, Star, X } from 'lucide-react';
import { ACCENT_THEMES, AccentPreset, Playlist, Track } from '../types';
import { parseJsonSafe } from '../utils/api';
import { TrialCountdown } from './TrialCountdown';

interface StarsInvoiceClient {
  invoiceId: string;
  invoiceUrl: string;
  amountStars: number;
  currency: 'XTR';
  toTelegram?: string;
  status: 'pending' | 'paid' | 'expired';
  expiresAt: number;
  botUsername?: string;
  alreadyCoveredByDonations?: boolean;
  starsPlusUntil?: number;
  availableStars?: number;
}

interface GramModalProps {
  mode: 'subscription' | 'donate' | null;
  targetTrack: Track | null;
  targetPlaylist?: Playlist | null;
  subscriptionActive: boolean;
  lifetimePlus?: boolean;
  paidPlusUntil?: number;
  starsPlusUntil?: number;
  availableDonationStars?: number;
  trialDaysLeft?: number;
  trialEndsAtMs?: number;
  isTrialExpired?: boolean;
  accentPreset: AccentPreset;
  isAuthenticated: boolean;
  userUid?: string;
  telegramHandle?: string;
  telegramId?: string;
  referredByUid?: string;
  onRequireAuth: () => void;
  onClose: () => void;
  onActivateSubscription: (txHash: string) => Promise<void>;
  onSyncStarsPlus?: (starsPlusUntil: number, availableStars: number) => void;
  onSendDonation: (
    target: { track?: Track; playlist?: Playlist },
    amountStars: number,
    message: string,
    verifiedTxHash: string
  ) => Promise<void>;
}

const STAR_PRESETS = [10, 25, 50, 100] as const;
const MONQ_PLUS_STARS = 99;

export function GramModal({
  mode,
  targetTrack,
  targetPlaylist,
  subscriptionActive,
  lifetimePlus = false,
  paidPlusUntil = 0,
  starsPlusUntil = 0,
  availableDonationStars = 0,
  trialDaysLeft = 7,
  trialEndsAtMs = 0,
  isTrialExpired = false,
  accentPreset,
  isAuthenticated,
  userUid,
  telegramHandle,
  telegramId,
  referredByUid,
  onRequireAuth,
  onClose,
  onActivateSubscription,
  onSyncStarsPlus,
  onSendDonation,
}: GramModalProps) {
  const [amountInput, setAmountInput] = useState('25');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const [invoice, setInvoice] = useState<StarsInvoiceClient | null>(null);
  const [creatingInvoice, setCreatingInvoice] = useState(false);
  const [paymentConfirmed, setPaymentConfirmed] = useState(false);

  const parsedStars = Math.round(Number(amountInput) || 0);

  const handleResetState = useCallback(() => {
    setInvoice(null);
    setError('');
    setPaymentConfirmed(false);
    setCreatingInvoice(false);
  }, []);

  useEffect(() => {
    handleResetState();
  }, [mode, targetTrack?.id, targetPlaylist?.id, handleResetState]);

  const handleConfirmInvoice = useCallback(
    async (txHash: string, confirmedStars?: number) => {
      if (paymentConfirmed) return;
      setPaymentConfirmed(true);
      setLoading(true);
      try {
        if (mode === 'subscription') {
          await onActivateSubscription(txHash);
        } else if (mode === 'donate') {
          const target = targetPlaylist
            ? { playlist: targetPlaylist }
            : targetTrack
              ? { track: targetTrack }
              : null;
          if (!target) return;
          const finalStars = confirmedStars && confirmedStars > 0 ? confirmedStars : parsedStars;
          await onSendDonation(target, finalStars, message.trim().slice(0, 200), txHash);
        }
        setTimeout(() => {
          onClose();
        }, 1200);
      } catch (err) {
        setPaymentConfirmed(false);
        setError(err instanceof Error ? err.message : 'Ошибка подтверждения оплаты');
      } finally {
        setLoading(false);
      }
    },
    [
      mode,
      targetPlaylist,
      targetTrack,
      parsedStars,
      message,
      onActivateSubscription,
      onSendDonation,
      onClose,
      paymentConfirmed,
    ]
  );

  // Auto-create fixed 99 Stars invoice when subscription modal opens
  useEffect(() => {
    if (mode !== 'subscription' || !isAuthenticated || !userUid || subscriptionActive) {
      return;
    }

    let cancelled = false;
    setError('');
    setCreatingInvoice(true);
    setPaymentConfirmed(false);

    fetch('/api/payment/create-invoice', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        uid: userUid,
        telegramHandle: telegramHandle || '@monq_user',
        ...(telegramId ? { telegramId } : {}),
        ...(referredByUid && referredByUid !== userUid ? { referredByUid } : {}),
      }),
    })
      .then(async (res) => {
        const parsed = await parseJsonSafe<StarsInvoiceClient>(res, 'Не удалось создать счёт на оплату Звёздами');
        if (!parsed.ok || !parsed.data) throw new Error(parsed.errorMessage);
        if (!cancelled) {
          if (parsed.data.alreadyCoveredByDonations && parsed.data.starsPlusUntil) {
            onSyncStarsPlus?.(
              Number(parsed.data.starsPlusUntil),
              Number(parsed.data.availableStars || 0)
            );
            setPaymentConfirmed(true);
          } else {
            setInvoice(parsed.data);
          }
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Ошибка подготовки оплаты Звёздами');
        }
      })
      .finally(() => {
        if (!cancelled) setCreatingInvoice(false);
      });

    return () => {
      cancelled = true;
    };
  }, [mode, isAuthenticated, userUid, telegramHandle, telegramId, referredByUid, subscriptionActive, onSyncStarsPlus]);

  const checkInvoiceNow = useCallback(
    async (invoiceId: string) => {
      const endpoint =
        mode === 'donate'
          ? `/api/donation/check/${encodeURIComponent(invoiceId)}`
          : `/api/payment/check/${encodeURIComponent(invoiceId)}`;
      try {
        const res = await fetch(endpoint);
        const parsed = await parseJsonSafe<{
          paid?: boolean;
          status?: string;
          txHash?: string;
          amountStars?: number;
        }>(res);
        if (!parsed.ok || !parsed.data) return false;
        const data = parsed.data;
        if (data.paid && data.txHash) {
          await handleConfirmInvoice(data.txHash, data.amountStars);
          return true;
        }
      } catch {
        // Ignore transient network errors during polling
      }
      return false;
    },
    [mode, handleConfirmInvoice]
  );

  // Automatic 2.5-second polling for Telegram Stars payment confirmation
  useEffect(() => {
    if (!mode || !invoice?.invoiceId || paymentConfirmed) {
      return;
    }
    if (mode === 'subscription' && subscriptionActive) return;

    const timer = setInterval(() => {
      void checkInvoiceNow(invoice.invoiceId);
    }, 2500);

    return () => clearInterval(timer);
  }, [mode, invoice?.invoiceId, subscriptionActive, paymentConfirmed, checkInvoiceNow]);

  if (!mode) return null;
  const accent = ACCENT_THEMES[accentPreset];

  const recipientHandle = targetPlaylist
    ? targetPlaylist.ownerTelegram
    : targetTrack?.creatorTelegram || '@author';

  const openNativeStarsCheckout = (inv: StarsInvoiceClient) => {
    const tgApp = window.Telegram?.WebApp;
    if (tgApp && typeof tgApp.openInvoice === 'function') {
      try {
        tgApp.openInvoice(inv.invoiceUrl, (status) => {
          if (status === 'paid') {
            void checkInvoiceNow(inv.invoiceId);
          } else if (status === 'failed') {
            setError('Платёж не завершён. Попробуйте снова.');
          }
        });
        return;
      } catch {
        // Fall through cleanly to link button
      }
    }
  };

  const handleCreateDonationInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetTrack && !targetPlaylist) return;
    if (!isAuthenticated || !userUid) {
      onRequireAuth();
      return;
    }
    if (!Number.isFinite(parsedStars) || parsedStars < 1 || parsedStars > 2500) {
      setError('Укажите количество звёзд от 1 до 2 500');
      return;
    }

    setError('');
    setCreatingInvoice(true);
    try {
      const targetId = targetPlaylist ? targetPlaylist.id : targetTrack!.id;
      const targetTitle = targetPlaylist ? targetPlaylist.title : targetTrack!.title;
      const toUid = targetPlaylist ? targetPlaylist.ownerUid : targetTrack!.ownerUid;

      const res = await fetch('/api/donation/create-invoice', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          uid: userUid,
          fromTelegram: telegramHandle || '@monq_user',
          ...(telegramId ? { telegramId } : {}),
          toUid,
          toTelegram: recipientHandle,
          targetId,
          targetTitle,
          targetType: targetPlaylist ? 'playlist' : 'track',
          amountStars: parsedStars,
        }),
      });
      const parsed = await parseJsonSafe<StarsInvoiceClient>(res, 'Не удалось создать счёт Telegram Stars');
      if (!parsed.ok || !parsed.data) {
        throw new Error(parsed.errorMessage);
      }
      const created = parsed.data;
      setInvoice(created);
      openNativeStarsCheckout(created);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка подготовки перевода Звёздами');
    } finally {
      setCreatingInvoice(false);
    }
  };

  const canUseMiniAppOpenInvoice =
    typeof window !== 'undefined' && typeof window.Telegram?.WebApp?.openInvoice === 'function';

  return (
    <div className="font-dela fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/85 backdrop-blur-sm p-0 sm:p-4">
      <div className="w-full sm:max-w-md bg-black border border-white/10 rounded-t-3xl sm:rounded-2xl overflow-hidden max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10 bg-black">
          <h2 className="text-lg font-semibold text-zinc-100 flex items-center gap-2">
            <Star className="w-4 h-4 text-amber-400 fill-amber-400 shrink-0" />
            <span>
              {mode === 'subscription'
                ? 'Monq Plus'
                : targetPlaylist
                  ? 'Донат автору плейлиста'
                  : 'Донат автору Звёздами'}
            </span>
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

        {mode === 'subscription' ? (
          <div className="p-6 space-y-6 bg-black">
            <div className="space-y-2.5">
              <div className="flex items-baseline justify-between">
                <span className="text-sm text-zinc-400">Подписка на 30 дней</span>
                <span className="font-mono-nums text-3xl font-bold text-amber-400 flex items-center gap-1.5">
                  {MONQ_PLUS_STARS} <Star className="w-6 h-6 fill-amber-400 text-amber-400" />
                </span>
              </div>
              <p className="text-xs text-zinc-400 leading-relaxed">
                Оплата через встроенные Звёзды Telegram. Никаких автосписаний с карты — только по вашему желанию или с донатных звёзд.
              </p>
            </div>

            <div className="space-y-2.5 text-xs text-zinc-300">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                Безлимитный доступ к музыке без цензуры после 7 дней бесплатного периода
              </div>
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                Возможность создавать комнаты «Слушать вдвоём» и приглашать друзей
              </div>
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                При накоплении 99 зв. с донатов автоплатёж сам оплачивает месяц подписки (на балансе: {availableDonationStars} зв.)
              </div>
              {starsPlusUntil > Date.now() ? (
                <p className="text-[11px] pt-1 text-emerald-300">
                  В этом месяце подписка оплачена с баланса донатных звёзд (до{' '}
                  {new Date(starsPlusUntil).toLocaleDateString('ru-RU')}).
                </p>
              ) : (
                !subscriptionActive && (
                  <p
                    className={`text-[11px] pt-1 ${
                      isTrialExpired ? 'text-amber-400' : 'text-sky-300'
                    }`}
                  >
                    {isTrialExpired ? (
                      `Пробный период (7 дней) завершён. Оформите Monq Plus за ${MONQ_PLUS_STARS} звёзд.`
                    ) : trialEndsAtMs > Date.now() ? (
                      <>
                        Бесплатный период активен: осталось{' '}
                        <TrialCountdown targetEndMs={trialEndsAtMs} variant="full" />
                      </>
                    ) : (
                      `Бесплатный период активен: осталось ${trialDaysLeft} дн.`
                    )}
                  </p>
                )
              )}
            </div>

            {subscriptionActive || paymentConfirmed ? (
              <div className="py-3 text-center space-y-1.5">
                <p className="text-sm font-semibold text-emerald-400 flex items-center justify-center gap-2">
                  <Check className="w-4 h-4" />
                  {lifetimePlus
                    ? 'Monq Plus активен навсегда (промокод)'
                    : starsPlusUntil > Date.now()
                      ? 'Monq Plus оплачен с баланса донатов'
                      : 'Подписка Monq Plus активна'}
                </p>
                {!lifetimePlus && paidPlusUntil > Date.now() && (
                  <p className="text-xs text-zinc-400">
                    Действует до {new Date(paidPlusUntil).toLocaleDateString('ru-RU')}
                  </p>
                )}
              </div>
            ) : !isAuthenticated ? (
              <button
                type="button"
                onClick={onRequireAuth}
                className={`w-full py-3 px-4 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 ${accent.button}`}
              >
                Подключить профиль и оплатить {MONQ_PLUS_STARS} звёзд
              </button>
            ) : creatingInvoice ? (
              <div className="py-4 flex items-center justify-center gap-2 text-xs text-zinc-400">
                <Loader2 className="w-4 h-4 animate-spin" />
                Создаём счёт на {MONQ_PLUS_STARS} звёзд в Telegram...
              </div>
            ) : invoice ? (
              <div className="space-y-4 pt-1">
                {canUseMiniAppOpenInvoice && (
                  <button
                    type="button"
                    onClick={() => openNativeStarsCheckout(invoice)}
                    className={`w-full py-3.5 px-4 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 ${accent.button}`}
                  >
                    <Star className="w-4 h-4 fill-current" />
                    Оплатить {MONQ_PLUS_STARS} звёзд сейчас
                  </button>
                )}

                <a
                  href={invoice.invoiceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={
                    canUseMiniAppOpenInvoice
                      ? 'w-full py-2.5 px-4 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-xs font-medium text-zinc-200 flex items-center justify-center gap-2 transition-colors'
                      : `w-full py-3.5 px-4 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 ${accent.button}`
                  }
                >
                  <Star className="w-4 h-4 fill-current" />
                  <span>
                    {canUseMiniAppOpenInvoice
                      ? `Открыть счёт в Telegram (${MONQ_PLUS_STARS} звёзд)`
                      : `Оплатить ${MONQ_PLUS_STARS} звёзд в Telegram`}
                  </span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>

                <div className="flex items-center gap-2 text-xs text-zinc-400">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400 shrink-0" />
                  <span>Ожидаем подтверждение оплаты Звёздами... Подписка включится сама.</span>
                </div>
              </div>
            ) : null}

            {error && <p className="text-xs text-rose-400">{error}</p>}
          </div>
        ) : (
          <div className="p-6 space-y-5 bg-black">
            {targetTrack ? (
              <div className="flex items-center gap-3 p-3 rounded-xl bg-[#0a0a0a] border border-white/10">
                <img
                  src={targetTrack.coverUrl}
                  alt={targetTrack.title}
                  className="w-12 h-12 rounded-lg object-cover shrink-0"
                />
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-zinc-100 truncate">{targetTrack.title}</p>
                  <p className="text-xs text-zinc-400 truncate">
                    Автор: {targetTrack.artist} · {targetTrack.creatorTelegram}
                  </p>
                </div>
              </div>
            ) : targetPlaylist ? (
              <div className="flex items-center gap-3 p-3 rounded-xl bg-[#0a0a0a] border border-white/10">
                <img
                  src={targetPlaylist.coverUrl}
                  alt={targetPlaylist.title}
                  className="w-12 h-12 rounded-lg object-cover shrink-0"
                />
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-zinc-100 truncate">{targetPlaylist.title}</p>
                  <p className="text-xs text-zinc-400 truncate">
                    Публичный плейлист · {targetPlaylist.ownerTelegram}
                  </p>
                </div>
              </div>
            ) : null}

            {paymentConfirmed ? (
              <div className="py-4 text-center space-y-2">
                <p className="text-sm font-semibold text-emerald-400 flex items-center justify-center gap-2">
                  <Check className="w-4 h-4" />
                  Донат {parsedStars} зв. зачислен на аккаунт {recipientHandle}!
                </p>
              </div>
            ) : !invoice ? (
              <form onSubmit={handleCreateDonationInvoice} className="space-y-4">
                <div className="p-3 rounded-xl bg-amber-400/10 border border-amber-400/20 text-[11px] text-amber-100 leading-relaxed">
                  Звёзды Telegram зачислятся на баланс донатов автора{' '}
                  <strong className="text-white">{recipientHandle}</strong> в Monq — при накоплении 99 зв. ими автоматически оплачивается месяц подписки Monq Plus.
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-400 mb-2">
                    Сколько звёзд закинуть (1 — 2 500)
                  </label>
                  <div className="grid grid-cols-4 gap-2 mb-3">
                    {STAR_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setAmountInput(String(preset))}
                        className={`py-2 rounded-xl font-mono-nums text-xs sm:text-sm font-semibold border transition-colors flex items-center justify-center gap-1 ${
                          parsedStars === preset
                            ? 'border-amber-400 bg-amber-400/15 text-amber-300'
                            : 'border-white/10 bg-[#0a0a0a] text-zinc-300 hover:border-white/25'
                        }`}
                      >
                        <span>{preset}</span>
                        <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                      </button>
                    ))}
                  </div>
                  <div className="relative flex items-center">
                    <input
                      type="number"
                      min={1}
                      max={2500}
                      step={1}
                      value={amountInput}
                      onChange={(e) => setAmountInput(e.target.value)}
                      placeholder="Своя сумма звёзд"
                      className="w-full bg-[#0a0a0a] border border-white/10 rounded-xl pl-3.5 pr-10 py-2.5 text-sm font-mono-nums text-zinc-100 focus:outline-none focus:border-amber-400"
                    />
                    <Star className="w-4 h-4 text-amber-400 fill-amber-400 absolute right-3.5 pointer-events-none" />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                    Комментарий автору
                  </label>
                  <input
                    type="text"
                    maxLength={200}
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    placeholder="За отличный звук в Monq"
                    className="w-full bg-[#0a0a0a] border border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-zinc-100 focus:outline-none focus:border-amber-400"
                  />
                </div>

                {error && <p className="text-xs text-rose-400">{error}</p>}

                <button
                  type="submit"
                  disabled={creatingInvoice || loading || parsedStars < 1 || parsedStars > 2500}
                  className={`w-full py-3 px-4 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-50 ${accent.button}`}
                >
                  {creatingInvoice ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Sparkles className="w-4 h-4" />
                  )}
                  Отправить {parsedStars > 0 ? parsedStars : 0} зв. автору
                </button>
              </form>
            ) : (
              <div className="space-y-4">
                <div className="p-3.5 rounded-xl bg-white/[0.04] border border-white/10 space-y-1 text-xs">
                  <div className="flex items-center justify-between text-zinc-400">
                    <span>Получатель:</span>
                    <span className="text-white font-semibold">{recipientHandle}</span>
                  </div>
                  <div className="flex items-center justify-between text-zinc-400">
                    <span>К зачислению:</span>
                    <span className="font-mono-nums text-amber-300 font-semibold">
                      +{invoice.amountStars} зв.
                    </span>
                  </div>
                </div>

                <div className="flex flex-col gap-2">
                  {canUseMiniAppOpenInvoice && (
                    <button
                      type="button"
                      onClick={() => openNativeStarsCheckout(invoice)}
                      className={`w-full py-3.5 px-4 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 ${accent.button}`}
                    >
                      <Star className="w-4 h-4 fill-current" />
                      Оплатить {invoice.amountStars} зв. сейчас
                    </button>
                  )}

                  <a
                    href={invoice.invoiceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={
                      canUseMiniAppOpenInvoice
                        ? 'w-full py-2.5 px-4 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-xs font-medium text-zinc-200 flex items-center justify-center gap-2 transition-colors'
                        : `w-full py-3.5 px-4 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 ${accent.button}`
                    }
                  >
                    <Star className="w-4 h-4 fill-current" />
                    <span>
                      {canUseMiniAppOpenInvoice
                        ? `Открыть в Telegram (${invoice.amountStars} зв.)`
                        : `Отправить ${invoice.amountStars} зв. в Telegram`}
                    </span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>

                  <button
                    type="button"
                    onClick={() => setInvoice(null)}
                    className="w-full py-2 text-xs text-zinc-400 hover:text-white transition-colors"
                  >
                    Изменить сумму звёзд
                  </button>
                </div>

                <div className="flex items-center gap-2 text-xs text-zinc-400">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400 shrink-0" />
                  <span>Ожидаем подтверждение... Звёзды сами начислятся автору {recipientHandle}.</span>
                </div>

                {error && <p className="text-xs text-rose-400">{error}</p>}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
