import { ShieldCheck } from 'lucide-react';
import { motion } from 'motion/react';

interface TrialDisclaimerModalProps {
  isOpen: boolean;
  onConfirm: () => void;
  onOpenPlus: () => void;
}

export function TrialDisclaimerModal({
  isOpen,
  onConfirm,
  onOpenPlus,
}: TrialDisclaimerModalProps) {
  if (!isOpen) return null;

  return (
    <div className="font-dela fixed inset-0 z-[90] flex items-end sm:items-center justify-center bg-black/85 backdrop-blur-md p-0 sm:p-4">
      <motion.div
        initial={{ opacity: 0, y: 20, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
        className="w-full sm:max-w-md bg-black border border-white/15 rounded-t-3xl sm:rounded-3xl p-6 sm:p-7 space-y-5 shadow-2xl"
      >
        <div className="flex items-start gap-3.5">
          <div className="w-11 h-11 rounded-2xl bg-sky-400/15 border border-sky-400/25 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5 text-sky-400" />
          </div>
          <div className="space-y-1">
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
          <div className="p-3.5 rounded-2xl bg-white/[0.04] border border-white/10 text-zinc-200">
            Мы <strong className="text-white">ничего не снимаем автоматически</strong> — нет
            скрытых списаний и привязок карт. Вы сами в любой момент оплачиваете подписку
            в рублях (СБП или крипто) вручную.
          </div>
        </div>

        <div className="space-y-2.5 pt-1">
          <button
            type="button"
            onClick={onConfirm}
            className="w-full min-h-[46px] py-3 px-4 rounded-2xl bg-white text-zinc-950 hover:bg-zinc-200 text-xs sm:text-sm transition-colors"
          >
            Понятно, начать слушать
          </button>
          <button
            type="button"
            onClick={onOpenPlus}
            className="w-full min-h-[40px] py-2 px-4 rounded-2xl text-[11px] text-zinc-400 hover:text-white transition-colors"
          >
            Посмотреть условия Monq Plus (199 ₽)
          </button>
        </div>
      </motion.div>
    </div>
  );
}
