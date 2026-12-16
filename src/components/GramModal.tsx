import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  ExternalLink,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Star,
  X,
} from 'lucide-react';
import { ACCENT_THEMES, AccentPreset } from '../types';
import { parseJsonSafe } from '../utils/api';
import { TrialCountdown } from './TrialCountdown';

export const MONQ_PLUS_PRICE_STARS = 199;

interface StarsInvoiceClient {
  invoiceId: string;
  invoiceUrl: string;
  amountStars: number;
  currency: 'XTR';
  status: 'pending' | 'paid' | 'expired';
  expiresAt: number;
}

interface GramModalProps {
  isOpen: boolean;
  subscriptionActive: boolean;
  lifetimePlus?: boolean;
  paidPlusUntil?: number;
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
}

export function GramModal({
  isOpen,
  subscriptionActive,
  lifetimePlus = false,
  paidPlusUntil = 0,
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
}: GramModalProps) {
  const [creatingInvoice, setCreatingInvoice] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [checkingNow, setCheckingNow] = useState(false);
  const [checkHint, setCheckHint] = useState('');
  const [paymentConfirmed, setPaymentConfirmed] = useState(false);
  const [invoice, setInvoice] = useState<StarsInvoiceClient | null>(null);
  const [error, setError] = useState('');

  const handleResetState = useCallback(() => {
    setInvoice(null);
    setError('');
    setCheckHint('');
    setPaymentConfirmed(false);
    setCreatingInvoice(false);
    setConfirming(false);
    setCheckingNow(false);
  }, []);

  useEffect(() => {
    handleResetState();
  }, [isOpen, handleResetState]);

  const handleConfirmPaid = useCallback(
    async (txHash: string) => {
      if (paymentConfirmed || confirming) return;
      setConfirming(true);
      setPaymentConfirmed(true);
      setCheckHint('');
      try {
        await onActivateSubscription(txHash);
        setTimeout(() => {
          onClose();
        }, 1200);
      } catch (err) {
        setPaymentConfirmed(false);
        setError(err instanceof Error ? err.message : 'Ошибка активации подписки');
      } finally {
        setConfirming(false);
      }
    },
    [confirming, onActivateSubscription, onClose, paymentConfirmed]
  );

  const checkInvoiceNow = useCallback(
    async (invoiceId: string, manual = false) => {
      if (manual) {
        setCheckingNow(true);
        setCheckHint('');
      }
      try {
        const res = await fetch(`/api/payment/stars/check/${encodeURIComponent(invoiceId)}`);
        const parsed = await parseJsonSafe<{
          paid?: boolean;
          status?: string;
          txHash?: string;
        }>(res);
        if (!parsed.ok || !parsed.data) {
          if (manual) setCheckHint('Не удалось связаться с сервером проверки.');
          return false;
        }
        if (parsed.data.paid && parsed.data.txHash) {
          await handleConfirmPaid(parsed.data.txHash);
          return true;
        }
        if (parsed.data.status === 'expired') {
          setInvoice(null);
          setError('Срок действия счёта истёк. Создайте новый.');
          return false;
        }
        if (manual) {
          setCheckHint('Платёж ещё не завершён в Telegram. Завершите оплату и проверьте снова.');
        }
      } catch {
        if (manual) setCheckHint('Ошибка сети при проверке платежа.');
      } finally {
        if (manual) setCheckingNow(false);
      }
      return false;
    },
    [handleConfirmPaid]
  );

  useEffect(() => {
    if (!isOpen || !invoice?.invoiceId || paymentConfirmed || subscriptionActive) {
      return;
    }
    const timer = setInterval(() => {
      void checkInvoiceNow(invoice.invoiceId);
    }, 2500);
    return () => clearInterval(timer);
  }, [isOpen, invoice?.invoiceId, paymentConfirmed, subscriptionActive, checkInvoiceNow]);

  if (!isOpen) return null;
  const accent = ACCENT_THEMES[accentPreset];

  const handlePayWithStars = async () => {
    if (!isAuthenticated || !userUid) {
      onRequireAuth();
      return;
    }

    setError('');
    setCheckHint('');
    setCreatingInvoice(true);
    try {
      const res = await fetch('/api/payment/stars/create-invoice', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          uid: userUid,
          telegramHandle: telegramHandle || '@monq_user',
          ...(telegramId ? { telegramId } : {}),
          ...(referredByUid && referredByUid !== userUid ? { referredByUid } : {}),
        }),
      });
      const parsed = await parseJsonSafe<StarsInvoiceClient & { error?: string }>(
        res,
        'Не удалось создать счёт Telegram Stars'
      );
      if (!parsed.ok || !parsed.data?.invoiceUrl) {
        throw new Error(parsed.errorMessage || parsed.data?.error || 'Не удалось создать счёт Telegram Stars');
      }

      const created = parsed.data;
      setInvoice(created);

      const tgOpenInvoice = window.Telegram?.WebApp?.openInvoice;
      if (typeof tgOpenInvoice === 'function') {
        tgOpenInvoice(created.invoiceUrl, (status) => {
          if (status === 'paid') {
            void checkInvoiceNow(created.invoiceId, false).then((ok) => {
              if (!ok) {
                void handleConfirmPaid(`stars_${created.invoiceId}`);
              }
            });
          } else if (status === 'failed') {
            setError('Платёж не прошёл в Telegram. Попробуйте ещё раз.');
          } else if (status === 'cancelled') {
            setCheckHint('Оплата отменена — вы можете вернуться к счёту в любой момент.');
          }
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка создания счёта Telegram Stars');
    } finally {
      setCreatingInvoice(false);
    }
  };

  const handleOpenExternalInvoice = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (!invoice?.invoiceUrl) return;
    const tgOpenInvoice = window.Telegram?.WebApp?.openInvoice;
    if (typeof tgOpenInvoice === 'function') {
      e.preventDefault();
      tgOpenInvoice(invoice.invoiceUrl, (status) => {
        if (status === 'paid') {
          void checkInvoiceNow(invoice.invoiceId, false).then((ok) => {
            if (!ok) {
              void handleConfirmPaid(`stars_${invoice.invoiceId}`);
            }
          });
        }
      });
      return;
    }
    const tgOpenTelegramLink = window.Telegram?.WebApp?.openTelegramLink;
    if (typeof tgOpenTelegramLink === 'function') {
      e.preventDefault();
      tgOpenTelegramLink(invoice.invoiceUrl);
    }
  };

  return (
    <div className="font-dela fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/85 backdrop-blur-sm p-0 sm:p-4">
      <div className="w-full sm:max-w-md bg-black border border-white/10 rounded-t-3xl sm:rounded-2xl overflow-hidden max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10 bg-black">
          <h2 className="text-lg font-semibold text-zinc-100 flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-sky-400 shrink-0" />
            <span>Monq Plus</span>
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

        <div className="p-6 space-y-6 bg-black">
          <div className="space-y-2.5">
            <div className="flex items-baseline justify-between gap-2">
              <div>
                <span className="text-sm text-zinc-400 block">Подписка на 30 дней</span>
                <span className="text-xs text-zinc-300">Оплата через Telegram Stars</span>
              </div>
              <span className="font-mono-nums text-3xl font-bold text-white shrink-0 inline-flex items-center gap-1.5">
                {MONQ_PLUS_PRICE_STARS}
                <Star className="w-6 h-6 text-amber-400 fill-amber-400" />
              </span>
            </div>
            <p className="text-xs text-zinc-400 leading-relaxed">
              Разовая оплата звёздами Telegram. Никаких автосписаний — доступ продлевается только вручную по вашему желанию.
            </p>
          </div>

          <div className="space-y-2.5 text-xs text-zinc-300">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
              Безлимитный доступ к музыке без цензуры после 7 дней бесплатного периода
            </div>
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
              Создание комнат «Слушать вдвоём» и приглашение друзей по ссылке
            </div>
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
              Синхронизация плейлистов и избранного между телефоном и компьютером
            </div>
            {!subscriptionActive && (
              <p className={`text-[11px] pt-1 ${isTrialExpired ? 'text-amber-400' : 'text-sky-300'}`}>
                {isTrialExpired ? (
                  `Пробный период (7 дней) завершён. Оформите Monq Plus за ${MONQ_PLUS_PRICE_STARS} ★.`
                ) : trialEndsAtMs > Date.now() ? (
                  <>
                    Бесплатный период активен: осталось{' '}
                    <TrialCountdown targetEndMs={trialEndsAtMs} variant="full" />
                  </>
                ) : (
                  `Бесплатный период активен: осталось ${trialDaysLeft} дн.`
                )}
              </p>
            )}
          </div>

          {subscriptionActive || paymentConfirmed ? (
            <div className="py-3 text-center space-y-1.5">
              <p className="text-sm font-semibold text-emerald-400 flex items-center justify-center gap-2">
                <Check className="w-4 h-4" />
                {lifetimePlus ? 'Monq Plus активен навсегда (промокод)' : 'Подписка Monq Plus активна'}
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
              Подключить профиль и оплатить {MONQ_PLUS_PRICE_STARS} ★
            </button>
          ) : !invoice ? (
            <button
              type="button"
              disabled={creatingInvoice}
              onClick={handlePayWithStars}
              className={`w-full min-h-[48px] py-3 px-4 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-60 ${accent.button}`}
            >
              {creatingInvoice ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Star className="w-4 h-4 fill-current" />
              )}
              <span>
                {creatingInvoice
                  ? 'Открываем оплату...'
                  : `Оплатить ${MONQ_PLUS_PRICE_STARS} ★ в Telegram`}
              </span>
            </button>
          ) : (
            <div className="space-y-3 pt-1">
              <a
                href={invoice.invoiceUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={handleOpenExternalInvoice}
                className={`w-full min-h-[48px] py-3.5 px-4 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 ${accent.button}`}
              >
                <Star className="w-4 h-4 fill-current" />
                <span>Открыть счёт на {invoice.amountStars} ★</span>
                <ExternalLink className="w-4 h-4" />
              </a>

              <div className="flex items-center justify-between gap-2 text-xs text-zinc-400">
                <span className="inline-flex items-center gap-2">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-400 shrink-0" />
                  <span>Ожидаем подтверждение...</span>
                </span>
                <div className="flex items-center gap-3 shrink-0">
                  <button
                    type="button"
                    disabled={checkingNow}
                    onClick={() => void checkInvoiceNow(invoice.invoiceId, true)}
                    className="inline-flex items-center gap-1 text-sky-300 hover:text-sky-200 underline underline-offset-2 disabled:opacity-60"
                  >
                    <RefreshCw className={`w-3 h-3 ${checkingNow ? 'animate-spin' : ''}`} />
                    <span>Проверить</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setInvoice(null);
                      setCheckHint('');
                    }}
                    className="text-zinc-300 hover:text-white underline underline-offset-2"
                  >
                    Заново
                  </button>
                </div>
              </div>

              {checkHint && (
                <p className="text-[11px] text-amber-300/90 leading-snug">{checkHint}</p>
              )}
            </div>
          )}

          {error && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-xs text-rose-300">
              {error}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
