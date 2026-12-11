import { useEffect, useState } from 'react';
import { Loader2, ShieldCheck, Sparkles, Star, X } from 'lucide-react';
import { ACCENT_THEMES, AccentPreset } from '../types';
import { parseJsonSafe } from '../utils/api';

interface CreatorStarTipItem {
  id: string;
  fromTelegram: string;
  amountStars: number;
  targetTitle?: string;
  createdAt: number;
}

interface CreatorModalProps {
  isOpen: boolean;
  onClose: () => void;
  accentPreset: AccentPreset;
  isAuthenticated: boolean;
  userUid?: string;
  telegramHandle?: string;
  onRequireAuth: () => void;
}

export function CreatorModal({
  isOpen,
  onClose,
  accentPreset,
  isAuthenticated,
  userUid,
  telegramHandle,
  onRequireAuth,
}: CreatorModalProps) {
  const [loading, setLoading] = useState(false);
  const [totalStarsReceived, setTotalStarsReceived] = useState(0);
  const [tipsCount, setTipsCount] = useState(0);
  const [tips, setTips] = useState<CreatorStarTipItem[]>([]);

  useEffect(() => {
    if (!isOpen || !isAuthenticated) return;
    let cancelled = false;
    setLoading(true);
    const params = new URLSearchParams();
    if (userUid) params.set('uid', userUid);
    if (telegramHandle) params.set('handle', telegramHandle);

    fetch(`/api/creator/stars?${params.toString()}`)
      .then((res) =>
        res.ok
          ? parseJsonSafe<{
              totalStarsReceived?: number;
              tipsCount?: number;
              tips?: CreatorStarTipItem[];
            }>(res)
          : null
      )
      .then((parsed) => {
        const data = parsed?.ok ? parsed.data : null;
        if (!cancelled && data) {
          setTotalStarsReceived(Number(data.totalStarsReceived || 0));
          setTipsCount(Number(data.tipsCount || 0));
          setTips(Array.isArray(data.tips) ? data.tips : []);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, isAuthenticated, userUid, telegramHandle]);

  if (!isOpen) return null;
  const accent = ACCENT_THEMES[accentPreset];

  return (
    <div className="font-dela fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/85 backdrop-blur-sm p-0 sm:p-4">
      <div className="w-full sm:max-w-lg bg-black border border-white/10 rounded-t-3xl sm:rounded-2xl overflow-hidden max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10 bg-black">
          <h2 className="text-lg font-semibold text-zinc-100 flex items-center gap-2">
            <Star className="w-4 h-4 text-amber-400 fill-amber-400 shrink-0" />
            <span>Для авторов Monq</span>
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

        <div className="p-6 space-y-5 bg-black">
          <div className="space-y-2">
            <p className="text-sm font-medium text-white">
              Автозачисление Звёзд Telegram на ваш аккаунт
            </p>
            <p className="text-xs text-zinc-400 leading-relaxed">
              Когда слушатели поддерживают ваши треки и публичные плейлисты, выбранные ими Звёзды Telegram автоматически зачисляются на ваш привязанный аккаунт Monq без настройки внешних кошельков.
            </p>
          </div>

          {!isAuthenticated ? (
            <button
              type="button"
              onClick={onRequireAuth}
              className={`w-full py-3 px-4 rounded-xl text-sm font-semibold ${accent.button}`}
            >
              Подключить Telegram-аккаунт
            </button>
          ) : (
            <>
              <div className="p-4 rounded-2xl bg-amber-400/10 border border-amber-400/25 flex items-center justify-between gap-4">
                <div className="space-y-1 min-w-0">
                  <p className="text-[11px] text-amber-200">Получено донатов на аккаунт</p>
                  <p className="text-xs text-zinc-300 truncate">
                    Аккаунт: <strong className="text-white">{telegramHandle || '@monq_user'}</strong>
                  </p>
                </div>
                <div className="text-right shrink-0">
                  {loading ? (
                    <Loader2 className="w-5 h-5 animate-spin text-amber-400 ml-auto" />
                  ) : (
                    <>
                      <p className="font-mono-nums text-2xl font-bold text-amber-300 flex items-center justify-end gap-1">
                        {totalStarsReceived}
                        <Star className="w-5 h-5 fill-amber-400 text-amber-400" />
                      </p>
                      <p className="text-[10px] text-zinc-400">{tipsCount} переводов</p>
                    </>
                  )}
                </div>
              </div>

              <div className="space-y-2 text-xs text-zinc-300">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                  Слушатели сами выбирают сумму доната от 1 до 2 500 звёзд
                </div>
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                  Мгновенное уведомление в Telegram от бота и учёт в чарте авторов недели
                </div>
              </div>

              <div className="space-y-2.5">
                <h3 className="text-xs font-semibold text-zinc-300 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                  Входящие звёзды от слушателей
                </h3>
                {tips.length === 0 ? (
                  <p className="p-3.5 rounded-xl bg-white/[0.03] border border-white/10 text-xs text-zinc-500">
                    Пока входящих донатов нет. Опубликуйте свой трек или открытый плейлист, чтобы слушатели могли поддержать вас Звёздами Telegram.
                  </p>
                ) : (
                  <div className="divide-y divide-white/10 rounded-xl bg-white/[0.03] border border-white/10 max-h-52 overflow-y-auto">
                    {tips.map((tip) => (
                      <div key={tip.id} className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs">
                        <div className="min-w-0">
                          <p className="text-white truncate">{tip.fromTelegram}</p>
                          {tip.targetTitle && (
                            <p className="text-[11px] text-zinc-400 truncate">{tip.targetTitle}</p>
                          )}
                        </div>
                        <span className="font-mono-nums font-semibold text-amber-300 shrink-0">
                          +{tip.amountStars} зв.
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
