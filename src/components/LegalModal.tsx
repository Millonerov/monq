import { useEffect, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  LifeBuoy,
  Loader2,
  Send,
  Sparkles,
  X,
} from 'lucide-react';
import {
  AGREEMENT_DOC,
  CONSENT_DOC,
  LEGAL_DOCS_UPDATED_AT,
  LEGAL_SUPPORT_BOT,
  LEGAL_SUPPORT_BOT_URL,
  PRIVACY_DOC,
  type LegalDocumentData,
} from '../data/legalDocs';
import { parseJsonSafe } from '../utils/api';

export type LegalTab = 'offer' | 'privacy' | 'consent' | 'support';

interface LegalModalProps {
  isOpen: boolean;
  initialTab?: LegalTab;
  defaultContact?: string;
  onOpenPlus?: () => void;
  onClose: () => void;
}

export function LegalModal({
  isOpen,
  initialTab = 'offer',
  defaultContact = '',
  onOpenPlus,
  onClose,
}: LegalModalProps) {
  const [tab, setTab] = useState<LegalTab>(initialTab);
  const [contact, setContact] = useState(defaultContact);
  const [topic, setTopic] = useState('Оплата Monq Plus (199 ₽)');
  const [invoiceId, setInvoiceId] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [ticketSuccess, setTicketSuccess] = useState('');
  const [ticketError, setTicketError] = useState('');

  useEffect(() => {
    if (isOpen) {
      setTab(initialTab);
      if (defaultContact && !contact) {
        setContact(defaultContact);
      }
      setTicketError('');
      setTicketSuccess('');
    }
  }, [isOpen, initialTab, defaultContact, contact]);

  if (!isOpen) return null;

  const tabs: Array<{ id: LegalTab; label: string; href: string }> = [
    { id: 'offer', label: 'Соглашение', href: '/offer' },
    { id: 'privacy', label: 'Политика', href: '/privacy' },
    { id: 'consent', label: 'Согласие ПДн', href: '/consent' },
    { id: 'support', label: 'Поддержка и тарифы', href: '/support' },
  ];

  const activeDoc: LegalDocumentData | null =
    tab === 'offer'
      ? AGREEMENT_DOC
      : tab === 'privacy'
        ? PRIVACY_DOC
        : tab === 'consent'
          ? CONSENT_DOC
          : null;

  const headerTitle = activeDoc ? activeDoc.title : 'Поддержка, тарифы и тикет-система';

  const handleTicketSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    const cleanContact = contact.trim();
    const cleanMessage = message.trim();
    if (!cleanContact || !cleanMessage) {
      setTicketError('Укажите контакт для ответа и текст обращения.');
      return;
    }

    setSubmitting(true);
    setTicketError('');
    setTicketSuccess('');
    try {
      const res = await fetch('/api/support/ticket', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contact: cleanContact,
          topic,
          invoiceId: invoiceId.trim(),
          message: cleanMessage,
        }),
      });
      const parsed = await parseJsonSafe<{
        ok?: boolean;
        ticketId?: string;
        message?: string;
        error?: string;
      }>(res, 'Не удалось отправить тикет');

      if (!parsed.ok || !parsed.data?.ok) {
        throw new Error(parsed.errorMessage || parsed.data?.error || 'Не удалось отправить тикет');
      }

      setTicketSuccess(parsed.data.message || `Обращение ${parsed.data.ticketId || ''} зарегистрировано.`);
      setInvoiceId('');
      setMessage('');
    } catch (err) {
      setTicketError(err instanceof Error ? err.message : 'Ошибка сети. Попробуйте позже.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="font-editorial fixed inset-0 z-[95] flex items-end sm:items-center justify-center bg-black/90 backdrop-blur-sm p-0 sm:p-4">
      <div className="w-full sm:max-w-2xl h-[100dvh] sm:h-auto sm:max-h-[88vh] bg-[#090a0f] sm:border sm:border-white/15 rounded-none sm:rounded-2xl flex flex-col overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="shrink-0 flex items-center justify-between gap-3 px-4 sm:px-6 py-4 border-b border-white/10 bg-[#090a0f]">
          <div className="min-w-0">
            <p className="text-[11px] uppercase tracking-wider text-zinc-400">
              Документы и поддержка Monq · от {LEGAL_DOCS_UPDATED_AT}
            </p>
            <h2 className="text-base sm:text-lg font-semibold text-white leading-snug mt-0.5">
              {headerTitle}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть окно"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-white/[0.04] hover:bg-white/[0.1] text-zinc-300 hover:text-white transition-colors shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Evenly aligned tabs */}
        <div className="shrink-0 grid grid-cols-2 sm:grid-cols-4 gap-2 px-4 sm:px-6 py-3 border-b border-white/10 bg-[#090a0f]">
          {tabs.map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`min-h-[40px] px-2.5 py-2 rounded-lg text-xs font-medium text-center transition-colors ${
                  active
                    ? 'bg-white text-zinc-950 font-semibold'
                    : 'bg-white/[0.04] border border-white/10 text-zinc-300 hover:bg-white/[0.08] hover:text-white'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        {/* Readable Body */}
        <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-5 space-y-4 text-[14px] sm:text-[15px] text-zinc-200 leading-[1.7]">
          {activeDoc ? (
            <>
              <p className="text-xs text-zinc-400">{activeDoc.subtitle}</p>

              {activeDoc.intro && (
                <div className="p-4 rounded-xl bg-white/[0.03] border border-white/10 text-zinc-200 text-[13px] sm:text-[14px] leading-[1.65]">
                  {activeDoc.intro}
                </div>
              )}

              {activeDoc.sections.map((section) => (
                <section
                  key={section.title}
                  className="p-4 rounded-xl bg-white/[0.02] border border-white/[0.08] space-y-2.5"
                >
                  <h3 className="text-[15px] font-semibold text-white leading-snug">
                    {section.title}
                  </h3>
                  {section.paragraphs.map((p, idx) => (
                    <div key={idx} className="space-y-1.5">
                      <p className={p.strong ? 'font-semibold text-white' : 'text-zinc-200'}>
                        {p.text}
                      </p>
                      {p.bullets && p.bullets.length > 0 && (
                        <ul className="list-disc pl-5 space-y-1.5 text-zinc-300 text-[13px] sm:text-[14px]">
                          {p.bullets.map((item, bIdx) => (
                            <li key={bIdx}>{item}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  ))}
                </section>
              ))}

              {activeDoc.closingBold && (
                <div className="p-4 rounded-xl bg-white/[0.04] border border-white/15 text-white font-semibold text-[13px] sm:text-[14px] leading-relaxed">
                  {activeDoc.closingBold}
                </div>
              )}
            </>
          ) : (
            <>
              {/* Tariffs inside the app */}
              <section className="space-y-2.5">
                <h3 className="text-[15px] font-semibold text-white">
                  Актуальные цены и тарифы Monq
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="p-4 rounded-xl bg-white/[0.03] border border-white/10 flex flex-col justify-between gap-2">
                    <div>
                      <p className="text-xs text-zinc-400">Ознакомительный период</p>
                      <p className="text-xl font-bold text-white mt-0.5">0 ₽ / 7 дней</p>
                      <p className="text-[13px] text-zinc-300 leading-relaxed mt-2">
                        Полный доступ к плееру, персональной «Волне» и медиатеке на первые 7 календарных дней. Карта не требуется.
                      </p>
                    </div>
                  </div>
                  <div className="p-4 rounded-xl bg-sky-500/[0.07] border border-sky-400/30 flex flex-col justify-between gap-3">
                    <div>
                      <p className="text-xs text-sky-300">Тариф «Monq Plus»</p>
                      <p className="text-xl font-bold text-white mt-0.5">199 ₽ / 30 дней</p>
                      <p className="text-[13px] text-zinc-300 leading-relaxed mt-2">
                        Безлимитный доступ к музыке, синхронизация между устройствами и «Слушать вдвоём». Оплата через Platega (СБП НСПК или карта РФ) без автосписаний.
                      </p>
                    </div>
                    {onOpenPlus && (
                      <button
                        type="button"
                        onClick={onOpenPlus}
                        className="w-full min-h-[42px] px-3 py-2 rounded-lg bg-white text-zinc-950 hover:bg-zinc-200 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>Оформить Monq Plus — 199 ₽</span>
                      </button>
                    )}
                  </div>
                </div>
              </section>

              {/* Direct support contacts */}
              <section className="p-4 rounded-xl bg-white/[0.03] border border-white/10 space-y-2 text-[13px] sm:text-[14px]">
                <h3 className="text-[15px] font-semibold text-white">
                  Контакты поддержки и возврат
                </h3>
                <p className="text-zinc-300">
                  <strong className="text-white">Личный бот поддержки (не группа):</strong>{' '}
                  <a
                    href={LEGAL_SUPPORT_BOT_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-sky-400 hover:text-sky-300 underline underline-offset-2"
                  >
                    {LEGAL_SUPPORT_BOT}
                  </a>{' '}
                  (команда <code className="text-zinc-100">/support</code>).
                </p>
                <p className="text-zinc-300">
                  <strong className="text-white">Возврат и удаление ПДн:</strong> обратитесь в течение 24 часов после оплаты, указав ваш <code className="text-zinc-100">@username</code> и номер счёта <code className="text-zinc-100">plt_...</code>. Срок рассмотрения — 1–3 рабочих дня.
                </p>
              </section>

              {/* Support Ticket Form right inside the app */}
              <section className="p-4 rounded-xl bg-white/[0.03] border border-white/10 space-y-3.5">
                <div className="flex items-center gap-2">
                  <LifeBuoy className="w-4 h-4 text-sky-400 shrink-0" />
                  <h3 className="text-[15px] font-semibold text-white">
                    Отправить тикет в поддержку
                  </h3>
                </div>

                <form onSubmit={handleTicketSubmit} className="space-y-3">
                  <div className="space-y-1">
                    <label className="block text-xs text-zinc-400" htmlFor="modal-t-contact">
                      Ваш Telegram @username или Email для ответа *
                    </label>
                    <input
                      id="modal-t-contact"
                      type="text"
                      value={contact}
                      onChange={(e) => setContact(e.target.value)}
                      placeholder="@username или name@example.com"
                      required
                      className="w-full min-h-[44px] px-3 py-2 rounded-lg bg-[#11131a] border border-white/15 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-sky-400"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="block text-xs text-zinc-400" htmlFor="modal-t-topic">
                        Тема обращения
                      </label>
                      <select
                        id="modal-t-topic"
                        value={topic}
                        onChange={(e) => setTopic(e.target.value)}
                        className="w-full min-h-[44px] px-3 py-2 rounded-lg bg-[#11131a] border border-white/15 text-sm text-white focus:outline-none focus:border-sky-400"
                      >
                        <option value="Оплата Monq Plus (199 ₽)">Оплата Monq Plus (199 ₽)</option>
                        <option value="Возврат средств">Возврат средств</option>
                        <option value="Удаление или выгрузка ПДн">Удаление или выгрузка ПДн</option>
                        <option value="Технический вопрос по плееру">Технический вопрос по плееру</option>
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label className="block text-xs text-zinc-400" htmlFor="modal-t-invoice">
                        Номер заказа / счёта (если есть)
                      </label>
                      <input
                        id="modal-t-invoice"
                        type="text"
                        value={invoiceId}
                        onChange={(e) => setInvoiceId(e.target.value)}
                        placeholder="plt_..."
                        className="w-full min-h-[44px] px-3 py-2 rounded-lg bg-[#11131a] border border-white/15 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-sky-400"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="block text-xs text-zinc-400" htmlFor="modal-t-message">
                      Описание вопроса *
                    </label>
                    <textarea
                      id="modal-t-message"
                      rows={3}
                      value={message}
                      onChange={(e) => setMessage(e.target.value)}
                      placeholder="Опишите ситуацию или детали платежа"
                      required
                      className="w-full px-3 py-2.5 rounded-lg bg-[#11131a] border border-white/15 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-sky-400 resize-y"
                    />
                  </div>

                  {ticketError && (
                    <p className="text-xs text-rose-400">{ticketError}</p>
                  )}

                  {ticketSuccess && (
                    <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-300 flex items-start gap-2">
                      <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{ticketSuccess}</span>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-sky-400 hover:bg-sky-300 text-zinc-950 text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-60 transition-colors"
                  >
                    {submitting ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Send className="w-4 h-4" />
                    )}
                    <span>{submitting ? 'Отправка...' : 'Отправить тикет в поддержку'}</span>
                  </button>
                </form>
              </section>
            </>
          )}

          {/* Bottom inside-app navigation & optional direct web URL */}
          <div className="pt-4 border-t border-white/10 flex flex-wrap items-center justify-between gap-3 text-xs text-zinc-400">
            {tab !== 'support' ? (
              <button
                type="button"
                onClick={() => setTab('support')}
                className="inline-flex items-center gap-1.5 text-sky-400 hover:text-sky-300 underline underline-offset-4"
              >
                <LifeBuoy className="w-3.5 h-3.5" />
                <span>Открыть поддержку и тарифы здесь</span>
              </button>
            ) : (
              <span>Редакция от {LEGAL_DOCS_UPDATED_AT}</span>
            )}
            <a
              href={tabs.find((t) => t.id === tab)?.href || '/offer'}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-zinc-400 hover:text-white underline underline-offset-4"
            >
              <span>Веб-версия</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
