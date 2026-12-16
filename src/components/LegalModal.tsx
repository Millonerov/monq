import { useEffect, useState } from 'react';
import { ExternalLink, X } from 'lucide-react';

export type LegalTab = 'offer' | 'privacy' | 'consent';

interface LegalModalProps {
  isOpen: boolean;
  initialTab?: LegalTab;
  onClose: () => void;
}

export function LegalModal({
  isOpen,
  initialTab = 'offer',
  onClose,
}: LegalModalProps) {
  const [tab, setTab] = useState<LegalTab>(initialTab);

  useEffect(() => {
    if (isOpen) {
      setTab(initialTab);
    }
  }, [isOpen, initialTab]);

  if (!isOpen) return null;

  const tabs: Array<{ id: LegalTab; label: string; href: string }> = [
    { id: 'offer', label: 'Оферта', href: '/offer' },
    { id: 'privacy', label: 'Политика', href: '/privacy' },
    { id: 'consent', label: 'Согласие ПДн', href: '/consent' },
  ];

  return (
    <div className="fixed inset-0 z-[95] flex items-end sm:items-center justify-center bg-black/90 backdrop-blur-sm p-0 sm:p-4">
      <div className="w-full sm:max-w-2xl h-[100dvh] sm:h-auto sm:max-h-[86vh] bg-[#070709] sm:border sm:border-white/15 rounded-none sm:rounded-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="shrink-0 flex items-center justify-between gap-3 px-4 sm:px-6 py-3.5 border-b border-white/10 bg-[#070709]">
          <div className="min-w-0">
            <p className="text-[11px] uppercase tracking-wider text-zinc-500">
              Документы сервиса Monq · от 16.12.2026
            </p>
            <h2 className="text-base sm:text-lg font-semibold text-white truncate">
              {tab === 'offer'
                ? 'Публичная оферта'
                : tab === 'privacy'
                  ? 'Политика конфиденциальности'
                  : 'Согласие на обработку ПДн'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть документ"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center text-zinc-400 hover:text-white transition-colors shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Minimal underline tabs */}
        <div className="shrink-0 flex items-center gap-5 px-4 sm:px-6 border-b border-white/10 overflow-x-auto no-scrollbar bg-[#070709]">
          {tabs.map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`relative py-3 min-h-[44px] text-xs sm:text-sm font-medium whitespace-nowrap transition-colors ${
                  active ? 'text-white' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {item.label}
                {active && (
                  <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-white" />
                )}
              </button>
            );
          })}
        </div>

        {/* Editorial Body */}
        <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-5 space-y-5 text-[13px] sm:text-sm text-zinc-300 leading-relaxed">
          {tab === 'offer' && (
            <>
              <section className="space-y-2">
                <h3 className="text-sm font-semibold text-white">1. Предмет соглашения</h3>
                <p>
                  Сервис <strong>Monq</strong> (доступен по адресу{' '}
                  <span className="text-zinc-100">monqservice.duckdns.org</span> и через Telegram-бот{' '}
                  <span className="text-zinc-100">@MonqMusic_bot</span>) предоставляет пользователю
                  доступ к потоковому прослушиванию аудиозаписей, персональной «Волне», сборке
                  плейлистов и комнатам совместного прослушивания «Слушать вдвоём».
                </p>
              </section>

              <section className="space-y-2">
                <h3 className="text-sm font-semibold text-white">2. Пробный период и тариф Monq Plus</h3>
                <p>
                  Каждому новому профилю предоставляется <strong>7 (семь) календарных дней</strong>{' '}
                  бесплатного ознакомительного доступа со дня первого входа.
                </p>
                <p>
                  По завершении ознакомительного периода доступ продлевается путём разовой оплаты
                  подписки <strong>Monq Plus — 199 ₽ за 30 дней</strong>. Автоматические рекуррентные
                  списания отключены: оплата производится пользователем вручную.
                </p>
              </section>

              <section className="space-y-2">
                <h3 className="text-sm font-semibold text-white">3. Порядок оплаты через Platega</h3>
                <p>
                  Оплата подписки Monq Plus (199 ₽) принимается в рублях РФ через платёжный шлюз{' '}
                  <strong>Platega</strong> (СБП, банковские карты РФ, а также тестовый терминал
                  Platega Test в режиме отладки). Активация доступа на 30 дней происходит
                  автоматически сразу после подтверждения платежа от платёжного оператора.
                </p>
              </section>

              <section className="space-y-2">
                <h3 className="text-sm font-semibold text-white">4. Возврат и поддержка</h3>
                <p>
                  В случае технических сбоев, двойного списания или непредоставления доступа после
                  оплаты пользователь вправе обратиться в поддержку через команду{' '}
                  <span className="text-zinc-100">/support</span> в боте{' '}
                  <span className="text-zinc-100">@MonqMusic_bot</span> или на страницу{' '}
                  <a
                    href="/support"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-sky-400 underline underline-offset-2"
                  >
                    monqservice.duckdns.org/support
                  </a>
                  . Обращения рассматриваются в срок до 3 рабочих дней.
                </p>
              </section>
            </>
          )}

          {tab === 'privacy' && (
            <>
              <section className="space-y-2">
                <h3 className="text-sm font-semibold text-white">1. Какие данные мы собираем</h3>
                <p>Для работы профиля, синхронизации плейлистов и активации Monq Plus сервис Monq обрабатывает:</p>
                <ul className="list-disc pl-5 space-y-1 text-zinc-300">
                  <li>идентификатор Telegram (Telegram ID), username, имя и аватар при входе через Telegram;</li>
                  <li>технический идентификатор браузерной сессии (UID), дату первого входа для расчёта 7-дневного триала;</li>
                  <li>списки лайкнутых треков, плейлисты и пользовательские настройки интерфейса;</li>
                  <li>идентификаторы счетов и статус оплаты (оплачено / ожидает) без хранения реквизитов банковских карт.</li>
                </ul>
              </section>

              <section className="space-y-2">
                <h3 className="text-sm font-semibold text-white">2. Цели обработки данных</h3>
                <p>
                  Данные используются исключительно для авторизации пользователя, сохранения медиатеки
                  между устройствами, подбора персональной музыкальной Волны и подтверждения оплаты
                  тарифа Monq Plus (199 ₽ / 30 дней).
                </p>
              </section>

              <section className="space-y-2">
                <h3 className="text-sm font-semibold text-white">3. Передача третьим лицам</h3>
                <p>
                  Сервис не продаёт персональные данные. Передача минимально необходимых технических
                  параметров (ID заказа, сумма 199 ₽, выбранный метод оплаты) осуществляется только
                  платёжному провайдеру <strong>Platega</strong> для проведения платежа, а также{' '}
                  <strong>Telegram</strong> при использовании Mini App / авторизации через бота.
                </p>
              </section>

              <section className="space-y-2">
                <h3 className="text-sm font-semibold text-white">4. Хранение и удаление данных</h3>
                <p>
                  Данные хранятся на выделенном сервере сервиса до момента отзыва согласия или
                  запроса на удаление профиля. Запрос на удаление данных можно направить через{' '}
                  <a
                    href="/support"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-sky-400 underline underline-offset-2"
                  >
                    поддержку Monq
                  </a>
                  .
                </p>
              </section>
            </>
          )}

          {tab === 'consent' && (
            <>
              <section className="space-y-2">
                <h3 className="text-sm font-semibold text-white">
                  Согласие пользователя на обработку персональных данных
                </h3>
                <p>
                  Нажимая кнопку оплаты или продолжая использование сервиса <strong>Monq</strong>{' '}
                  (monqservice.duckdns.org), вы свободно, своей волей и в своём интересе даёте
                  согласие на обработку указанных в Политике конфиденциальности персональных данных
                  (Telegram ID, username, имя профиля, технические идентификаторы сессии и данные о
                  статусе заказов).
                </p>
                <p>
                  Обработка включает сбор, запись, систематизацию, хранение, уточнение, передачу
                  платёжному агрегатору Platega для исполнения договора оферты на сумму 199 ₽ и
                  последующее удаление по вашему запросу.
                </p>
                <p>
                  Согласие действует бессрочно до момента его отзыва путём направления обращения в
                  службу поддержки сервиса через Telegram-бота{' '}
                  <span className="text-zinc-100">@MonqMusic_bot</span> или раздел{' '}
                  <a
                    href="/support"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-sky-400 underline underline-offset-2"
                  >
                    /support
                  </a>
                  .
                </p>
              </section>
            </>
          )}

          <div className="pt-4 border-t border-white/10 flex flex-wrap items-center justify-between gap-3 text-xs text-zinc-400">
            <span>Редакция от 16.12.2026</span>
            <a
              href={tabs.find((t) => t.id === tab)?.href || '/offer'}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-zinc-200 hover:text-white underline underline-offset-4"
            >
              <span>Открыть отдельной страницей</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
