import { useCallback, useEffect, useState } from 'react';
import {
  Check,
  CreditCard,
  ExternalLink,
  FlaskConical,
  Loader2,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { ACCENT_THEMES, AccentPreset } from '../types';
import { parseJsonSafe } from '../utils/api';
import type { LegalTab } from './LegalModal';
import { TrialCountdown } from './TrialCountdown';

export const MONQ_PLUS_PRICE_RUB = 199;
export const MONQ_PLUS_PRICE_STARS = 199;

export type PlategaMethod = 'sbp' | 'card';

interface PlategaInvoiceClient {
  invoiceId: string;
  paymentUrl: string;
  amountRub: number;
  currency: 'RUB';
  method: PlategaMethod;
  mode: 'live' | 'test';
  status: 'pending' | 'paid' | 'expired' | 'cancelled';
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
  plategaLiveConfigured?: boolean;
  userUid?: string;
  telegramHandle?: string;
  telegramId?: string;
  referredByUid?: string;
  onRequireAuth: () => void;
  onOpenLegal?: (tab: LegalTab) => void;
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
  plategaLiveConfigured = false,
  userUid,
  telegramHandle,
  telegramId,
  referredByUid,
  onRequireAuth,
  onOpenLegal,
  onClose,
  onActivateSubscription,
}: GramModalProps) {
  const [paymentMethod, setPaymentMethod] = useState<PlategaMethod>('sbp');
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [creatingInvoice, setCreatingInvoice] = useState(false);
  const [testActionLoading, setTestActionLoading] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [checkingNow, setCheckingNow] = useState(false);
  const [checkHint, setCheckHint] = useState('');
  const [paymentConfirmed, setPaymentConfirmed] = useState(false);
  const [invoice, setInvoice] = useState<PlategaInvoiceClient | null>(null);
  const [error, setError] = useState('');

  const handleResetState = useCallback(() => {
    setInvoice(null);
    setError('');
    setCheckHint('');
    setConsentAccepted(false);
    setPaymentConfirmed(false);
    setCreatingInvoice(false);
    setTestActionLoading(false);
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
        const res = await fetch(`/api/payment/platega/check/${encodeURIComponent(invoiceId)}`);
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
        if (parsed.data.status === 'expired' || parsed.data.status === 'cancelled') {
          setInvoice(null);
          setError(
            parsed.data.status === 'cancelled'
              ? 'Платёж отменён. Вы можете создать новый заказ.'
              : 'Срок действия платежа истёк. Создайте новый.'
          );
          return false;
        }
        if (manual) {
          setCheckHint('Платёж ещё ожидает подтверждения. Завершите оплату и нажмите «Проверить».');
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

  const handleCreatePlategaPayment = async () => {
    if (plategaLiveConfigured && (!isAuthenticated || !userUid)) {
      onRequireAuth();
      return;
    }
    if (!consentAccepted) {
      setError('Подтвердите согласие с условиями оферты и политикой обработки персональных данных.');
      return;
    }

    const effectiveUid = userUid || 'web_preview_guest';
    setError('');
    setCheckHint('');
    setCreatingInvoice(true);
    try {
      const res = await fetch('/api/payment/platega/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          uid: effectiveUid,
          telegramHandle: telegramHandle || '@monq_user',
          ...(telegramId ? { telegramId } : {}),
          ...(referredByUid && referredByUid !== effectiveUid ? { referredByUid } : {}),
          method: paymentMethod,
        }),
      });
      const parsed = await parseJsonSafe<PlategaInvoiceClient & { error?: string }>(
        res,
        'Не удалось создать платёж Platega'
      );
      if (!parsed.ok || !parsed.data?.invoiceId || !parsed.data?.paymentUrl) {
        throw new Error(parsed.errorMessage || parsed.data?.error || 'Не удалось создать платёж Platega');
      }

      const created = parsed.data;
      setInvoice(created);

      // In live mode immediately launch Platega payment page; in test mode show inline Platega Test terminal + external link
      if (created.mode === 'live') {
        const tgOpenLink = window.Telegram?.WebApp?.openLink;
        if (typeof tgOpenLink === 'function') {
          tgOpenLink(created.paymentUrl);
        } else {
          window.open(created.paymentUrl, '_blank', 'noopener,noreferrer');
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка создания платежа Platega');
    } finally {
      setCreatingInvoice(false);
    }
  };

  const handleTestComplete = async (action: 'paid' | 'cancelled') => {
    if (!invoice?.invoiceId || testActionLoading) return;
    setError('');
    setCheckHint('');
    setTestActionLoading(true);
    try {
      const res = await fetch('/api/payment/platega/test-complete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          invoiceId: invoice.invoiceId,
          action,
        }),
      });
      const parsed = await parseJsonSafe<{
        ok?: boolean;
        paid?: boolean;
        status?: string;
        txHash?: string;
        error?: string;
      }>(res, 'Не удалось завершить тестовый платёж');
      if (!parsed.ok || !parsed.data?.ok) {
        throw new Error(parsed.errorMessage || parsed.data?.error || 'Ошибка тестового шлюза');
      }
      if (action === 'paid' && parsed.data.paid && parsed.data.txHash) {
        await handleConfirmPaid(parsed.data.txHash);
      } else {
        setInvoice(null);
        setCheckHint('Тестовый платёж отменён.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка Platega Test');
    } finally {
      setTestActionLoading(false);
    }
  };

  const renderLegalLink = (tab: LegalTab, label: string, href: string) =>
    onOpenLegal ? (
      <button
        type="button"
        onClick={() => onOpenLegal(tab)}
        className="text-zinc-200 hover:text-white underline underline-offset-2"
      >
        {label}
      </button>
    ) : (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="text-zinc-200 hover:text-white underline underline-offset-2"
      >
        {label}
      </a>
    );

  return (
    <div className="font-editorial fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/85 backdrop-blur-sm p-0 sm:p-4">
      <div className="w-full sm:max-w-md bg-[#070709] border-t sm:border border-white/15 rounded-none sm:rounded-2xl overflow-hidden max-h-[92dvh] overflow-y-auto">
        <div className="flex items-center justify-between px-5 sm:px-6 py-4 border-b border-white/10 bg-[#070709]">
          <h2 className="text-lg font-semibold text-zinc-100 flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-sky-400 shrink-0" />
            <span>Monq Plus</span>
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-zinc-400 hover:text-zinc-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 sm:p-6 space-y-5 bg-[#070709]">
          <div className="space-y-2">
            <div className="flex items-baseline justify-between gap-2">
              <div>
                <span className="text-sm text-zinc-300 block">Подписка на 30 дней</span>
                <span className="text-xs text-zinc-400">Оплата через Platega (СБП / Карта РФ)</span>
              </div>
              <span className="font-mono-nums text-3xl font-bold text-white shrink-0">
                {MONQ_PLUS_PRICE_RUB} ₽
              </span>
            </div>
            <p className="text-xs text-zinc-400 leading-relaxed">
              Разовый платёж на 30 дней. Без привязки карты и скрытых автосписаний — продление только вручную.
            </p>
          </div>

          <div className="space-y-2.5 text-xs text-zinc-300">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
              Безлимитный доступ к музыке после 7 дней бесплатного периода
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
                  `Пробный период (7 дней) завершён. Оформите Monq Plus за ${MONQ_PLUS_PRICE_RUB} ₽.`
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
          ) : !invoice ? (
            <div className="space-y-4">
              {/* Method selector */}
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setPaymentMethod('sbp')}
                  className={`min-h-[48px] px-3 py-2.5 rounded-xl border text-xs font-medium flex items-center justify-center gap-2 transition-colors ${
                    paymentMethod === 'sbp'
                      ? 'bg-white/12 border-sky-400 text-white'
                      : 'bg-white/[0.03] border-white/10 text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <QrCode className="w-4 h-4 shrink-0" />
                  <span>СБП · QR</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPaymentMethod('card')}
                  className={`min-h-[48px] px-3 py-2.5 rounded-xl border text-xs font-medium flex items-center justify-center gap-2 transition-colors ${
                    paymentMethod === 'card'
                      ? 'bg-white/12 border-sky-400 text-white'
                      : 'bg-white/[0.03] border-white/10 text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <CreditCard className="w-4 h-4 shrink-0" />
                  <span>Карта РФ</span>
                </button>
              </div>

              {/* Consent */}
              <label className="flex items-start gap-2.5 text-[11px] text-zinc-400 leading-relaxed cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={consentAccepted}
                  onChange={(e) => {
                    setConsentAccepted(e.target.checked);
                    if (error) setError('');
                  }}
                  className="mt-0.5 w-4 h-4 rounded border-white/20 bg-black accent-sky-400 shrink-0"
                />
                <span>
                  Согласен с условиями {renderLegalLink('offer', 'пользовательского соглашения (оферты)', '/offer')},{' '}
                  {renderLegalLink('privacy', 'политики конфиденциальности', '/privacy')} и даю{' '}
                  {renderLegalLink('consent', 'согласие на обработку ПДн', '/consent')}.
                </span>
              </label>

              <button
                type="button"
                disabled={creatingInvoice}
                onClick={handleCreatePlategaPayment}
                className={`w-full min-h-[48px] py-3 px-4 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-60 ${accent.button}`}
              >
                {creatingInvoice && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>
                  {creatingInvoice
                    ? 'Создаём счёт...'
                    : `Купить · Оплатить ${MONQ_PLUS_PRICE_RUB} ₽`}
                </span>
              </button>
            </div>
          ) : invoice.mode === 'test' ? (
            <div className="space-y-3.5 p-4 rounded-xl bg-white/[0.04] border border-amber-400/30">
              <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-400/25 text-xs text-amber-200 leading-relaxed">
                Оплата временно недоступна — платёжная система Platega находится на этапе подключения. Ниже доступен тестовый шлюз (Platega Test API) для проверки сценария покупки.
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-300">
                  <FlaskConical className="w-4 h-4 shrink-0" />
                  Platega Test · Тестовая оплата
                </span>
                <span className="font-mono-nums text-xs text-zinc-300">
                  {invoice.method === 'sbp' ? 'СБП' : 'Карта РФ'} · {invoice.amountRub} ₽
                </span>
              </div>
              <p className="text-[11px] text-zinc-400 leading-relaxed">
                Счёт <span className="text-zinc-200 font-mono">{invoice.invoiceId}</span> сформирован. Подтвердите тестовую оплату прямо здесь или откройте страницу Platega Test.
              </p>

              <button
                type="button"
                disabled={testActionLoading}
                onClick={() => void handleTestComplete('paid')}
                className={`w-full min-h-[46px] py-3 px-4 rounded-xl text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-60 ${accent.button}`}
              >
                {testActionLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Check className="w-4 h-4" />
                )}
                <span>Оплатить {invoice.amountRub} ₽ (Platega Test)</span>
              </button>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                <a
                  href={invoice.paymentUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-sky-300 hover:text-sky-200 underline underline-offset-2 py-1"
                >
                  <span>Открыть страницу Platega Test</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
                <button
                  type="button"
                  disabled={testActionLoading}
                  onClick={() => void handleTestComplete('cancelled')}
                  className="text-zinc-400 hover:text-rose-300 py-1"
                >
                  Отменить
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-3 pt-1">
              <a
                href={invoice.paymentUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => {
                  const tgOpenLink = window.Telegram?.WebApp?.openLink;
                  if (typeof tgOpenLink === 'function') {
                    e.preventDefault();
                    tgOpenLink(invoice.paymentUrl);
                  }
                }}
                className={`w-full min-h-[48px] py-3.5 px-4 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 ${accent.button}`}
              >
                <span>Перейти к оплате {invoice.amountRub} ₽ (Platega)</span>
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
