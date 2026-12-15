import React, { useEffect, useState } from 'react';
import { CheckCircle2, Loader2, Send, X } from 'lucide-react';
import { ACCENT_THEMES, AccentPreset } from '../types';
import { parseJsonSafe } from '../utils/api';

export type LegalDocTab = 'tariffs' | 'privacy' | 'terms' | 'support';

interface SupportTicketItem {
  id: string;
  subject: string;
  contact: string;
  message: string;
  status: string;
  createdAt: number;
}

interface LegalSupportModalProps {
  activeTab: LegalDocTab | null;
  onChangeTab: (tab: LegalDocTab) => void;
  onClose: () => void;
  onOpenSubscription?: () => void;
  accentPreset: AccentPreset;
  userUid?: string;
  telegramHandle?: string;
}

export const MONQ_SUPPORT_CONTACT = '@MonqHelper';
export const MONQ_SUPPORT_URL = 'https://t.me/MonqHelper';
export const MONQ_PLUS_PRICE_RUB = 199;
export const PLATEGA_TEST_CODE = 'Platega test';

const TABS: Array<{ id: LegalDocTab; label: string }> = [
  { id: 'tariffs', label: 'Тарифы' },
  { id: 'terms', label: 'Соглашение' },
  { id: 'privacy', label: 'Политика' },
  { id: 'support', label: 'Поддержка' },
];

export function LegalSupportModal({
  activeTab,
  onChangeTab,
  onClose,
  onOpenSubscription,
  accentPreset,
  userUid,
  telegramHandle,
}: LegalSupportModalProps) {
  const [ticketContact, setTicketContact] = useState('');
  const [ticketSubject, setTicketSubject] = useState('Вопрос по оплате / подписке');
  const [ticketMessage, setTicketMessage] = useState('');
  const [submittingTicket, setSubmittingTicket] = useState(false);
  const [ticketError, setTicketError] = useState('');
  const [createdTicketId, setCreatedTicketId] = useState('');
  const [tickets, setTickets] = useState<SupportTicketItem[]>([]);
  const [loadingTickets, setLoadingTickets] = useState(false);

  useEffect(() => {
    if (!activeTab) return;
    if (telegramHandle && !ticketContact) {
      setTicketContact(telegramHandle);
    }
  }, [activeTab, telegramHandle, ticketContact]);

  useEffect(() => {
    if (activeTab !== 'support' || !userUid) return;
    let cancelled = false;
    setLoadingTickets(true);
    fetch(`/api/support/tickets?uid=${encodeURIComponent(userUid)}`)
      .then((r) => parseJsonSafe<{ tickets?: SupportTicketItem[] }>(r))
      .then((parsed) => {
        if (!cancelled && parsed.ok && Array.isArray(parsed.data?.tickets)) {
          setTickets(parsed.data.tickets);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingTickets(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab, userUid]);

  if (!activeTab) return null;

  const accent = ACCENT_THEMES[accentPreset];

  const handleSubmitTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanContact = ticketContact.trim();
    const cleanMessage = ticketMessage.trim();
    if (cleanContact.length < 3) {
      setTicketError('Укажите email или @username для ответа');
      return;
    }
    if (cleanMessage.length < 5) {
      setTicketError('Опишите ваш вопрос (минимум 5 символов)');
      return;
    }

    setTicketError('');
    setSubmittingTicket(true);
    setCreatedTicketId('');
    try {
      const res = await fetch('/api/support/tickets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          uid: userUid || 'guest',
          contact: cleanContact,
          subject: ticketSubject.trim() || 'Обращение в поддержку',
          message: cleanMessage,
        }),
      });
      const parsed = await parseJsonSafe<{
        ok?: boolean;
        ticket?: SupportTicketItem;
        error?: string;
      }>(res, 'Не удалось отправить обращение');
      if (!parsed.ok || !parsed.data?.ticket) {
        throw new Error(parsed.errorMessage || parsed.data?.error || 'Не удалось создать тикет');
      }
      setCreatedTicketId(parsed.data.ticket.id);
      setTickets((prev) => [parsed.data!.ticket!, ...prev]);
      setTicketMessage('');
    } catch (err) {
      setTicketError(err instanceof Error ? err.message : 'Ошибка отправки обращения');
    } finally {
      setSubmittingTicket(false);
    }
  };

  return (
    <div className="font-editorial fixed inset-0 z-[80] flex items-stretch sm:items-center justify-center bg-black/90 p-0 sm:p-6 overflow-hidden">
      <div className="w-full h-full sm:h-auto sm:max-h-[88vh] sm:max-w-2xl bg-[#0a0a0a] border-0 sm:border sm:border-white/15 rounded-none flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-4 sm:px-7 py-4 border-b border-white/10 shrink-0 min-w-0">
          <div className="min-w-0 flex-1">
            <h2 className="text-[16px] sm:text-lg font-semibold text-white leading-tight truncate">
              Monq — документы и поддержка
            </h2>
            <p className="text-xs text-zinc-400 mt-0.5 truncate">
              monqservice.duckdns.org · @MonqMusic_bot · {PLATEGA_TEST_CODE}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center text-zinc-400 hover:text-white shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation Links (no pill boxes, wraps cleanly on narrow phones) */}
        <nav
          aria-label="Разделы документов"
          className="px-4 sm:px-7 border-b border-white/10 flex flex-wrap items-center gap-x-5 gap-y-1 shrink-0"
        >
          {TABS.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onChangeTab(tab.id)}
                className={`py-3 text-[13px] sm:text-sm border-b-2 transition-colors whitespace-nowrap ${
                  active
                    ? 'border-white text-white font-semibold'
                    : 'border-transparent text-zinc-400 hover:text-zinc-100'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </nav>

        {/* Scrollable Editorial Body */}
        <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden px-4 sm:px-7 py-5 sm:py-6 space-y-5 text-[14px] text-zinc-300 leading-[1.65] [overflow-wrap:anywhere] break-words">
          {activeTab === 'tariffs' && (
            <div className="space-y-5">
              <div className="space-y-1.5">
                <h3 className="text-lg font-bold text-white">Тарифы и стоимость услуг Monq</h3>
                <p className="text-[13px] text-zinc-400">
                  Цены фиксированы. Скрытых подписок и автоматических списаний с карты нет — каждая оплата подтверждается вручную.
                </p>
              </div>

              <div className="divide-y divide-white/10 border-y border-white/10">
                <div className="py-4 flex items-start justify-between gap-4">
                  <div className="min-w-0 space-y-1">
                    <p className="text-[15px] font-semibold text-white">Пробный доступ</p>
                    <p className="text-[13px] text-zinc-400">
                      7 дней с момента первого входа: прослушивание треков, поиск, плейлисты и персональная Волна.
                    </p>
                  </div>
                  <span className="text-base font-bold text-emerald-400 whitespace-nowrap shrink-0">
                    0 ₽
                  </span>
                </div>

                <div className="py-4 flex items-start justify-between gap-4">
                  <div className="min-w-0 space-y-1">
                    <p className="text-[15px] font-semibold text-white">Подписка Monq Plus · 30 дней</p>
                    <p className="text-[13px] text-zinc-400">
                      Полный безлимитный доступ к стримингу, комнаты «Слушать вдвоём», синхронизация медиатеки между устройствами.
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-base font-bold text-white whitespace-nowrap">
                      {MONQ_PLUS_PRICE_RUB} ₽
                    </p>
                    <p className="text-xs text-zinc-400 whitespace-nowrap">разовый платёж</p>
                  </div>
                </div>
              </div>

              <div className="space-y-2 pt-1">
                <h4 className="text-[14px] font-semibold text-white">Способы оплаты</h4>
                <ul className="space-y-1.5 text-[13px] text-zinc-300 list-disc pl-5">
                  <li>СБП (НСПК) по QR-коду или прямой ссылке из приложения банка.</li>
                  <li>Криптоплатежи (USDT / TON).</li>
                  <li>Доступ активируется автоматически сразу после подтверждения оплаты.</li>
                </ul>
                <p className="text-xs text-zinc-400 pt-1">
                  Поддержка: {MONQ_SUPPORT_CONTACT} · Код проверки: {PLATEGA_TEST_CODE}
                </p>
              </div>

              {onOpenSubscription && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenSubscription();
                  }}
                  className={`w-full min-h-[46px] py-3 px-4 rounded-none text-sm font-semibold transition-colors ${accent.button}`}
                >
                  Оформить Monq Plus за {MONQ_PLUS_PRICE_RUB} ₽
                </button>
              )}
            </div>
          )}

          {activeTab === 'terms' && (
            <div className="space-y-5">
              <div className="space-y-1 border-b border-white/10 pb-3">
                <h3 className="text-lg font-bold text-white">Пользовательское соглашение Monq</h3>
                <p className="text-xs text-zinc-400">
                  Редакция от 14 декабря 2026 г. · https://monqservice.duckdns.org · @MonqMusic_bot
                </p>
              </div>

              <section className="space-y-1.5">
                <h4 className="text-[15px] font-semibold text-white">1. Общие положения</h4>
                <p>
                  Настоящее Пользовательское соглашение (далее — «Соглашение») регулирует порядок использования цифрового музыкального сервиса Monq, доступного по адресу https://monqservice.duckdns.org и через Telegram-бота @MonqMusic_bot (далее — «Сервис»). Начиная использование Сервиса или оформляя оплату, Пользователь принимает условия настоящего Соглашения.
                </p>
              </section>

              <section className="space-y-1.5">
                <h4 className="text-[15px] font-semibold text-white">2. Описание услуг и тарифы</h4>
                <p>
                  Сервис предоставляет Пользователю доступ к воспроизведению аудиопотоков, поиску композиций, формированию персональных и публичных плейлистов, а также комнатам совместного прослушивания. Новым Пользователям предоставляется бесплатный ознакомительный период 7 дней.
                </p>
                <p>
                  Стоимость платного доступа «Monq Plus» составляет{' '}
                  <strong className="text-white">{MONQ_PLUS_PRICE_RUB} ₽</strong> за 30 календарных дней.
                </p>
              </section>

              <section className="space-y-1.5">
                <h4 className="text-[15px] font-semibold text-white">3. Порядок оплаты</h4>
                <p>
                  Оплата цифровых услуг осуществляется в российских рублях через СБП НСПК или криптоплатежи. Сервис не производит автоматических рекуррентных списаний без подтверждения Пользователя. Цифровой доступ активируется автоматически после подтверждения транзакции платёжным провайдером.
                </p>
              </section>

              <section className="space-y-1.5">
                <h4 className="text-[15px] font-semibold text-white">4. Порядок возврата средств</h4>
                <p>
                  Поскольку подписка Monq Plus является цифровой услугой, доступ предоставляется мгновенно после оплаты. При технической ошибке списания или непредоставлении доступа Пользователь вправе обратиться за возвратом средств в течение 14 календарных дней через тикет-систему в разделе «Поддержка» или в Telegram {MONQ_SUPPORT_CONTACT} с указанием даты и идентификатора платежа.
                </p>
              </section>

              <section className="space-y-1.5">
                <h4 className="text-[15px] font-semibold text-white">5. Права, обязанности и контакты</h4>
                <p>
                  Пользователь обязуется использовать Сервис в личных некоммерческих целях и не предпринимать попыток несанкционированного вмешательства в работу Сервиса. По всем вопросам работы Сервиса и расчётов: {MONQ_SUPPORT_CONTACT} и тикет-система на сайте. Маркер проверки: {PLATEGA_TEST_CODE}.
                </p>
              </section>
            </div>
          )}

          {activeTab === 'privacy' && (
            <div className="space-y-5">
              <div className="space-y-1 border-b border-white/10 pb-3">
                <h3 className="text-lg font-bold text-white">Политика конфиденциальности Monq</h3>
                <p className="text-xs text-zinc-400">
                  Редакция от 14 декабря 2026 г. · https://monqservice.duckdns.org · @MonqMusic_bot
                </p>
              </div>

              <section className="space-y-1.5">
                <h4 className="text-[15px] font-semibold text-white">1. Общие положения</h4>
                <p>
                  Настоящая Политика конфиденциальности определяет порядок обработки и защиты информации о пользователях сервиса Monq (https://monqservice.duckdns.org, @MonqMusic_bot) в соответствии с Федеральным законом РФ № 152-ФЗ «О персональных данных».
                </p>
              </section>

              <section className="space-y-1.5">
                <h4 className="text-[15px] font-semibold text-white">2. Состав обрабатываемых данных</h4>
                <p>
                  При использовании Сервиса могут обрабатываться: идентификатор пользователя Telegram (ID), отображаемое имя, @username и ссылка на аватар; списки избранных треков, плейлисты и пользовательские настройки; контактные данные, переданные при обращении в тикет-систему поддержки; технические сведения (IP-адрес, тип браузера, данные cookies/localStorage), а также идентификатор, сумма и статус платёжных транзакций.
                </p>
                <p>
                  Реквизиты банковских карт, данные СБП и криптокошельков обрабатываются непосредственно на защищённой стороне платёжного провайдера и не передаются и не хранятся на серверах Monq.
                </p>
              </section>

              <section className="space-y-1.5">
                <h4 className="text-[15px] font-semibold text-white">3. Цели обработки данных</h4>
                <p>
                  Данные используются исключительно для авторизации пользователя, синхронизации медиатеки и настроек между устройствами, активации оплаченного доступа Monq Plus, обработки обращений в службу поддержки и предотвращения мошеннических действий.
                </p>
              </section>

              <section className="space-y-1.5">
                <h4 className="text-[15px] font-semibold text-white">4. Хранение и передача третьим лицам</h4>
                <p>
                  Сервис применяет технические меры защиты соединений (HTTPS/TLS) и доступа к данным. Персональные данные не продаются и не передаются третьим лицам, за исключением случаев, необходимых для проведения оплаты через платёжный шлюз (в рамках выбранного способа оплаты) или предусмотренных законодательством РФ.
                </p>
              </section>

              <section className="space-y-1.5">
                <h4 className="text-[15px] font-semibold text-white">5. Права пользователя и контакты оператора</h4>
                <p>
                  Пользователь вправе запросить уточнение или удаление своих данных, а также отозвать согласие на обработку, направив обращение через форму тикет-системы в разделе «Поддержка» или в Telegram {MONQ_SUPPORT_CONTACT}. Кодовое слово проверки: {PLATEGA_TEST_CODE}.
                </p>
              </section>
            </div>
          )}

          {activeTab === 'support' && (
            <div className="space-y-5">
              <div className="space-y-1">
                <h3 className="text-lg font-bold text-white">Служба поддержки Monq</h3>
                <p className="text-[13px] text-zinc-400">
                  Прямая связь в Telegram или через тикет-систему (ответ в течение 24 часов).
                </p>
              </div>

              <div className="divide-y divide-white/10 border-y border-white/10 text-[13px]">
                <div className="py-3 flex items-center justify-between gap-3">
                  <span className="text-zinc-400">Telegram поддержки</span>
                  <a
                    href={MONQ_SUPPORT_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-sky-300 hover:text-sky-200 font-medium underline underline-offset-4"
                  >
                    {MONQ_SUPPORT_CONTACT}
                  </a>
                </div>
                <div className="py-3 flex items-center justify-between gap-3">
                  <span className="text-zinc-400">Бот и верификация</span>
                  <span className="text-zinc-200">@MonqMusic_bot · {PLATEGA_TEST_CODE}</span>
                </div>
              </div>

              <form onSubmit={handleSubmitTicket} className="space-y-3.5 pt-1">
                <h4 className="text-[15px] font-semibold text-white">Создать тикет в поддержку</h4>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-zinc-400 mb-1.5">
                      Email или @username для ответа
                    </label>
                    <input
                      type="text"
                      value={ticketContact}
                      onChange={(e) => setTicketContact(e.target.value)}
                      placeholder="@username или name@example.com"
                      className="w-full bg-[#141414] border border-white/20 rounded-none px-3 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-zinc-400 mb-1.5">Тема обращения</label>
                    <select
                      value={ticketSubject}
                      onChange={(e) => setTicketSubject(e.target.value)}
                      className="w-full bg-[#141414] border border-white/20 rounded-none px-3 py-2.5 text-sm text-zinc-100 focus:outline-none focus:border-white"
                    >
                      <option value="Вопрос по оплате / подписке">Вопрос по оплате / подписке</option>
                      <option value="Возврат платежа">Возврат платежа</option>
                      <option value="Техническая проблема">Техническая проблема</option>
                      <option value="Удаление данных / жалоба">Удаление данных / жалоба</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs text-zinc-400 mb-1.5">Сообщение</label>
                  <textarea
                    rows={3}
                    maxLength={1000}
                    value={ticketMessage}
                    onChange={(e) => setTicketMessage(e.target.value)}
                    placeholder="Опишите проблему, укажите дату и сумму платежа..."
                    className="w-full bg-[#141414] border border-white/20 rounded-none px-3 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-white resize-none"
                  />
                </div>

                {ticketError && <p className="text-xs text-rose-400">{ticketError}</p>}
                {createdTicketId && (
                  <p className="text-xs text-emerald-400 inline-flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    Тикет #{createdTicketId} зарегистрирован. Ответ придёт на указанный контакт.
                  </p>
                )}

                <button
                  type="submit"
                  disabled={submittingTicket}
                  className={`min-h-[44px] px-5 py-2.5 rounded-none text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50 ${accent.button}`}
                >
                  {submittingTicket ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Send className="w-4 h-4" />
                  )}
                  Отправить тикет
                </button>
              </form>

              {(loadingTickets || tickets.length > 0) && (
                <div className="space-y-2 pt-3 border-t border-white/10">
                  <p className="text-xs font-semibold text-zinc-200">Ваши обращения</p>
                  {loadingTickets ? (
                    <p className="text-xs text-zinc-500">Загрузка тикетов...</p>
                  ) : (
                    <div className="divide-y divide-white/10 border-y border-white/10">
                      {tickets.slice(0, 5).map((t) => (
                        <div key={t.id} className="py-2.5 flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-xs font-medium text-white truncate">
                              #{t.id} · {t.subject}
                            </p>
                            <p className="text-xs text-zinc-400 truncate">{t.message}</p>
                          </div>
                          <span className="text-xs text-emerald-300 whitespace-nowrap shrink-0">
                            {t.status === 'open' ? 'Принят' : t.status}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
