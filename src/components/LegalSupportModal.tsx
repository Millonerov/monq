import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  CreditCard,
  FileText,
  LifeBuoy,
  Loader2,
  Send,
  Shield,
  X,
} from 'lucide-react';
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

const TABS: Array<{ id: LegalDocTab; label: string; icon: typeof FileText }> = [
  { id: 'tariffs', label: 'Тарифы', icon: CreditCard },
  { id: 'terms', label: 'Соглашение', icon: FileText },
  { id: 'privacy', label: 'Конфиденциальность', icon: Shield },
  { id: 'support', label: 'Поддержка', icon: LifeBuoy },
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
    <div className="font-dela fixed inset-0 z-[80] flex items-end sm:items-center justify-center bg-black/85 backdrop-blur-md p-0 sm:p-4">
      <div className="w-full sm:max-w-2xl bg-black border border-white/15 rounded-t-3xl sm:rounded-2xl overflow-hidden max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 sm:px-6 py-4 border-b border-white/10 shrink-0">
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-semibold text-white truncate">
              Monq · Информация и документы
            </h2>
            <p className="text-[11px] text-zinc-400">
              monqservice.duckdns.org · @MonqMusic_bot · {PLATEGA_TEST_CODE}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-zinc-400 hover:text-white hover:bg-white/[0.06] shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="px-4 sm:px-6 py-2.5 border-b border-white/10 flex items-center gap-1.5 overflow-x-auto no-scrollbar shrink-0">
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onChangeTab(tab.id)}
                className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-white text-zinc-950 font-semibold'
                    : 'bg-white/[0.04] text-zinc-300 hover:bg-white/[0.08] hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto px-5 sm:px-6 py-5 space-y-5 text-xs sm:text-[13px] text-zinc-300 leading-relaxed">
          {activeTab === 'tariffs' && (
            <div className="space-y-5">
              <div className="space-y-1.5">
                <h3 className="text-base font-bold text-white">Тарифы и стоимость услуг Monq</h3>
                <p className="text-zinc-400">
                  Все цены прозрачны и фиксированы. Скрытых подписок и автоматических списаний с карты нет — каждая оплата подтверждается пользователем вручную.
                </p>
              </div>

              <div className="divide-y divide-white/10 rounded-2xl border border-white/10 bg-white/[0.02]">
                <div className="p-4 flex items-start justify-between gap-4">
                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-white">Пробный доступ</p>
                    <p className="text-xs text-zinc-400">
                      7 дней с момента первого входа: прослушивание треков, поиск, плейлисты и персональная Волна.
                    </p>
                  </div>
                  <span className="font-mono-nums text-base font-bold text-emerald-400 whitespace-nowrap shrink-0">
                    0 ₽
                  </span>
                </div>

                <div className="p-4 flex items-start justify-between gap-4">
                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-white">Подписка Monq Plus · 30 дней</p>
                    <p className="text-xs text-zinc-400">
                      Полный безлимитный доступ к стримингу, создание комнат «Слушать вдвоём», синхронизация медиатеки между устройствами.
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="font-mono-nums text-base font-bold text-white whitespace-nowrap">
                      {MONQ_PLUS_PRICE_RUB} ₽
                    </p>
                    <p className="text-[11px] text-zinc-400 whitespace-nowrap">
                      разовый платёж
                    </p>
                  </div>
                </div>
              </div>

              <div className="p-4 rounded-2xl border border-white/10 bg-white/[0.03] space-y-2">
                <p className="text-xs font-semibold text-white">Способы оплаты</p>
                <ul className="space-y-1.5 text-xs text-zinc-300">
                  <li>· СБП (НСПК) по QR-коду или ссылке из банковского приложения, а также криптоплатежи.</li>
                  <li>· Выдача цифрового доступа происходит автоматически сразу после подтверждения платежа.</li>
                  <li>· Код проверки платёжного шлюза: <strong className="text-white">{PLATEGA_TEST_CODE}</strong></li>
                </ul>
              </div>

              {onOpenSubscription && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenSubscription();
                  }}
                  className={`w-full min-h-[44px] py-3 px-4 rounded-xl text-xs sm:text-sm font-semibold transition-colors ${accent.button}`}
                >
                  Оформить Monq Plus за {MONQ_PLUS_PRICE_RUB} ₽
                </button>
              )}
            </div>
          )}

          {activeTab === 'terms' && (
            <div className="space-y-4">
              <div className="space-y-1">
                <h3 className="text-base font-bold text-white">Пользовательское соглашение Monq</h3>
                <p className="text-[11px] text-zinc-400">
                  Редакция от 14 декабря 2026 г. · Сайт: https://monqservice.duckdns.org · Бот: @MonqMusic_bot
                </p>
              </div>

              <div className="space-y-3">
                <section className="space-y-1">
                  <h4 className="font-semibold text-white">1. Общие положения</h4>
                  <p>
                    Настоящее Пользовательское соглашение (далее — «Соглашение») регулирует порядок использования цифрового музыкального сервиса Monq, доступного по адресу https://monqservice.duckdns.org и через Telegram-бота @MonqMusic_bot (далее — «Сервис»). Начиная использование Сервиса или оформляя оплату, Пользователь принимает условия настоящего Соглашения.
                  </p>
                </section>

                <section className="space-y-1">
                  <h4 className="font-semibold text-white">2. Описание услуг и тарифы</h4>
                  <p>
                    Сервис предоставляет Пользователю доступ к воспроизведению аудиопотоков, поиску композиций, формированию персональных и публичных плейлистов, а также комнатам совместного прослушивания. Новым Пользователям предоставляется бесплатный ознакомительный период 7 дней.
                  </p>
                  <p>
                    Стоимость платного доступа «Monq Plus» составляет <strong className="text-white">{MONQ_PLUS_PRICE_RUB} ₽</strong> за 30 календарных дней.
                  </p>
                </section>

                <section className="space-y-1">
                  <h4 className="font-semibold text-white">3. Порядок оплаты</h4>
                  <p>
                    Оплата цифровых услуг осуществляется в российских рублях через СБП НСПК или криптоплатежи. Сервис не производит автоматических рекуррентных списаний без подтверждения Пользователя. Цифровой доступ активируется автоматически после подтверждения транзакции платёжным провайдером.
                  </p>
                </section>

                <section className="space-y-1">
                  <h4 className="font-semibold text-white">4. Порядок возврата средств</h4>
                  <p>
                    Поскольку подписка Monq Plus является цифровой услугой, доступ предоставляется мгновенно после оплаты. В случае технической ошибки списания или непредоставления доступа Пользователь вправе обратиться за возвратом средств в течение 14 календарных дней через тикет-систему в разделе «Поддержка» или в Telegram {MONQ_SUPPORT_CONTACT} с указанием даты и идентификатора платежа.
                  </p>
                </section>

                <section className="space-y-1">
                  <h4 className="font-semibold text-white">5. Права, обязанности и контакты</h4>
                  <p>
                    Пользователь обязуется использовать Сервис в личных некоммерческих целях и не предпринимать попыток несанкционированного вмешательства в работу Сервиса. По всем вопросам работы Сервиса и расчётов: {MONQ_SUPPORT_CONTACT} и встроенная тикет-система на сайте. Маркер проверки: {PLATEGA_TEST_CODE}.
                  </p>
                </section>
              </div>
            </div>
          )}

          {activeTab === 'privacy' && (
            <div className="space-y-4">
              <div className="space-y-1">
                <h3 className="text-base font-bold text-white">Политика конфиденциальности Monq</h3>
                <p className="text-[11px] text-zinc-400">
                  Редакция от 14 декабря 2026 г. · Сайт: https://monqservice.duckdns.org · Бот: @MonqMusic_bot
                </p>
              </div>

              <div className="space-y-3">
                <section className="space-y-1">
                  <h4 className="font-semibold text-white">1. Общие положения</h4>
                  <p>
                    Настоящая Политика конфиденциальности определяет порядок обработки и защиты информации о пользователях сервиса Monq (https://monqservice.duckdns.org, @MonqMusic_bot) в соответствии с Федеральным законом РФ № 152-ФЗ «О персональных данных».
                  </p>
                </section>

                <section className="space-y-1">
                  <h4 className="font-semibold text-white">2. Состав обрабатываемых данных</h4>
                  <p>
                    При использовании Сервиса могут обрабатываться: идентификатор пользователя Telegram (ID), отображаемое имя, @username и ссылка на аватар; списки избранных треков, плейлисты и пользовательские настройки; контактные данные, переданные при обращении в тикет-систему поддержки; технические сведения (IP-адрес, тип браузера, данные cookies/localStorage), а также идентификатор, сумма и статус платёжных транзакций.
                  </p>
                  <p>
                    Реквизиты банковских карт, данные СБП и криптокошельков обрабатываются непосредственно на защищённой стороне платёжного провайдера и не передаются и не хранятся на серверах Monq.
                  </p>
                </section>

                <section className="space-y-1">
                  <h4 className="font-semibold text-white">3. Цели обработки</h4>
                  <p>
                    Данные используются исключительно для авторизации пользователя, синхронизации медиатеки и настроек между устройствами, активации оплаченного доступа Monq Plus, обработки обращений в службу поддержки и предотвращения мошеннических действий.
                  </p>
                </section>

                <section className="space-y-1">
                  <h4 className="font-semibold text-white">4. Хранение и передача третьим лицам</h4>
                  <p>
                    Сервис применяет технические меры защиты соединений (HTTPS/TLS) и доступа к данным. Персональные данные не продаются и не передаются третьим лицам, за исключением случаев, необходимых для проведения оплаты через платёжный шлюз (в рамках выбранного способа оплаты) или предусмотренных законодательством РФ.
                  </p>
                </section>

                <section className="space-y-1">
                  <h4 className="font-semibold text-white">5. Права пользователя и контакты оператора</h4>
                  <p>
                    Пользователь вправе запросить уточнение или удаление своих данных, а также отозвать согласие на обработку, направив обращение через форму тикет-системы в разделе «Поддержка» или в Telegram {MONQ_SUPPORT_CONTACT}. Кодовое слово проверки: {PLATEGA_TEST_CODE}.
                  </p>
                </section>
              </div>
            </div>
          )}

          {activeTab === 'support' && (
            <div className="space-y-5">
              <div className="space-y-1.5">
                <h3 className="text-base font-bold text-white">Служба поддержки Monq</h3>
                <p className="text-zinc-400">
                  Прямая связь с поддержкой через тикет-систему или личные сообщения Telegram (ответ в течение 24 часов).
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <a
                  href={MONQ_SUPPORT_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="p-4 rounded-2xl border border-white/10 bg-white/[0.03] hover:bg-white/[0.06] transition-colors space-y-1 block"
                >
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-white">
                    <Send className="w-4 h-4 text-sky-400" />
                    Поддержка в Telegram
                  </span>
                  <p className="text-xs text-sky-300">{MONQ_SUPPORT_CONTACT}</p>
                </a>

                <div className="p-4 rounded-2xl border border-white/10 bg-white/[0.03] space-y-1">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-white">
                    <Shield className="w-4 h-4 text-sky-400" />
                    Бот и верификация
                  </span>
                  <p className="text-xs text-zinc-300">@MonqMusic_bot · {PLATEGA_TEST_CODE}</p>
                </div>
              </div>

              <form onSubmit={handleSubmitTicket} className="space-y-3 pt-1">
                <h4 className="text-sm font-semibold text-white">Создать тикет в поддержку</h4>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] text-zinc-400 mb-1">
                      Email или @username для ответа
                    </label>
                    <input
                      type="text"
                      value={ticketContact}
                      onChange={(e) => setTicketContact(e.target.value)}
                      placeholder="name@example.com или @username"
                      className="w-full bg-white/[0.04] border border-white/10 rounded-xl px-3.5 py-2.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-sky-400"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-zinc-400 mb-1">Тема обращения</label>
                    <select
                      value={ticketSubject}
                      onChange={(e) => setTicketSubject(e.target.value)}
                      className="w-full bg-zinc-950 border border-white/10 rounded-xl px-3.5 py-2.5 text-xs text-zinc-100 focus:outline-none focus:border-sky-400"
                    >
                      <option value="Вопрос по оплате / подписке">Вопрос по оплате / подписке</option>
                      <option value="Возврат платежа">Возврат платежа</option>
                      <option value="Техническая проблема">Техническая проблема</option>
                      <option value="Удаление данных / жалоба">Удаление данных / жалоба</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1">Сообщение</label>
                  <textarea
                    rows={3}
                    maxLength={1000}
                    value={ticketMessage}
                    onChange={(e) => setTicketMessage(e.target.value)}
                    placeholder="Опишите проблему, укажите дату и сумму, если вопрос по платежу..."
                    className="w-full bg-white/[0.04] border border-white/10 rounded-xl px-3.5 py-2.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-sky-400 resize-none"
                  />
                </div>

                {ticketError && <p className="text-xs text-rose-400">{ticketError}</p>}
                {createdTicketId && (
                  <p className="text-xs text-emerald-400 inline-flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    Тикет #{createdTicketId} зарегистрирован! Ответ придёт на указанный контакт.
                  </p>
                )}

                <button
                  type="submit"
                  disabled={submittingTicket}
                  className={`min-h-[44px] px-5 py-2.5 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50 ${accent.button}`}
                >
                  {submittingTicket ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Send className="w-3.5 h-3.5" />
                  )}
                  Отправить тикет
                </button>
              </form>

              {(loadingTickets || tickets.length > 0) && (
                <div className="space-y-2 pt-2 border-t border-white/10">
                  <p className="text-xs font-semibold text-zinc-200">Ваши обращения</p>
                  {loadingTickets ? (
                    <p className="text-xs text-zinc-500">Загрузка тикетов...</p>
                  ) : (
                    <div className="divide-y divide-white/10 rounded-xl border border-white/10 bg-white/[0.02]">
                      {tickets.slice(0, 5).map((t) => (
                        <div key={t.id} className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-xs font-medium text-white truncate">
                              #{t.id} · {t.subject}
                            </p>
                            <p className="text-[11px] text-zinc-400 truncate">{t.message}</p>
                          </div>
                          <span className="text-[11px] text-emerald-300 whitespace-nowrap shrink-0">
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
