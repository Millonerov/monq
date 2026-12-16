import { ShieldCheck } from 'lucide-react';
import { motion } from 'motion/react';
import type { LegalTab } from './LegalModal';

interface TrialDisclaimerModalProps {
  isOpen: boolean;
  onConfirm: () => void;
  onOpenPlus: () => void;
  onOpenLegal?: (tab: LegalTab) => void;
}

export function TrialDisclaimerModal({
  isOpen,
  onConfirm,
  onOpenPlus,
  onOpenLegal,
}: TrialDisclaimerModalProps) {
  if (!isOpen) return null;

  return (
    <div className="font-dela fixed inset-0 z-[90] flex items-end sm:items-center justify-center bg-black/85 backdrop-blur-md p-0 sm:p-4">
      <motion.div
        initial={{ opacity: 0, y: 20, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
        className="w-full sm:max-w-md max-h-[92dvh] overflow-y-auto bg-[#070709] border-t sm:border border-white/15 rounded-none sm:rounded-2xl p-5 sm:p-7 space-y-5 shadow-2xl"
      >
        <div className="flex items-start gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-sky-400/15 border border-sky-400/25 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5 text-sky-400" />
          </div>
          <div className="space-y-1 min-w-0">
            <p className="text-[11px] text-sky-400">Первый запуск Monq</p>
            <h2 className="text-lg sm:text-xl text-white leading-snug">
              Первые 7 дней — бесплатно для всех
            </h2>
          </div>
        </div>

        <div className="space-y-3 text-xs sm:text-[13px] text-zinc-300 leading-relaxed">
          <p>
            С даты вашего первого входа вся музыка в Monq открыта бесплатно ровно на{' '}
            <strong className="text-white">7 дней</strong>.
          </p>
          <p>
            По окончании 7 дней доступ продолжается по подписке{' '}
            <strong className="text-white">Monq Plus (199 ₽ / 30 дней)</strong>.
          </p>
          <div className="p-3.5 rounded-xl bg-white/[0.04] border border-white/10 text-zinc-200">
            Мы <strong className="text-white">ничего не снимаем автоматически</strong> — нет
            скрытых списаний и автопродления. Вы сами оплачиваете доступ вручную через СБП или карту РФ (Platega).
          </div>
        </div>

        <div className="space-y-2.5 pt-1">
          <button
            type="button"
            onClick={onConfirm}
            className="w-full min-h-[46px] py-3 px-4 rounded-xl bg-white text-zinc-950 hover:bg-zinc-200 text-xs sm:text-sm font-semibold transition-colors"
          >
            Понятно, начать слушать
          </button>
          <button
            type="button"
            onClick={onOpenPlus}
            className="w-full min-h-[44px] py-2 px-4 rounded-xl text-[11px] text-zinc-400 hover:text-white transition-colors"
          >
            Посмотреть условия Monq Plus (199 ₽)
          </button>
          <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 pt-1 text-[11px] text-zinc-500">
            {onOpenLegal ? (
              <>
                <button
                  type="button"
                  onClick={() => onOpenLegal('offer')}
                  className="hover:text-zinc-200 underline underline-offset-2 py-1"
                >
                  Оферта
                </button>
                <button
                  type="button"
                  onClick={() => onOpenLegal('privacy')}
                  className="hover:text-zinc-200 underline underline-offset-2 py-1"
                >
                  Политика конфиденциальности
                </button>
              </>
            ) : (
              <>
                <a href="/offer" target="_blank" rel="noopener noreferrer" className="hover:text-zinc-200 underline underline-offset-2">
                  Оферта
                </a>
                <a href="/privacy" target="_blank" rel="noopener noreferrer" className="hover:text-zinc-200 underline underline-offset-2">
                  Политика конфиденциальности
                </a>
              </>
            )}
          </div>
        </div>
      </motion.div>
    </div>
  );
}
