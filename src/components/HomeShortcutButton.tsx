import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Share, Smartphone, X } from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

type TgHomeScreenStatus = 'unsupported' | 'unknown' | 'added' | 'missed';

interface TgWebAppHomeApi {
  addToHomeScreen?: () => void;
  checkHomeScreenStatus?: (callback: (status: TgHomeScreenStatus) => void) => void;
  onEvent?: (eventType: string, callback: () => void) => void;
  offEvent?: (eventType: string, callback: () => void) => void;
  initData?: string;
}

export function useHomeShortcut() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);
  const [isInTelegram, setIsInTelegram] = useState(false);
  const [tgSupportsHome, setTgSupportsHome] = useState(false);
  const [tgHomeStatus, setTgHomeStatus] = useState<TgHomeScreenStatus>('unknown');

  useEffect(() => {
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    setIsInstalled(isStandalone);

    const ua = window.navigator.userAgent.toLowerCase();
    setIsIOS(/iphone|ipad|ipod/.test(ua));

    const tgApp = window.Telegram?.WebApp as TgWebAppHomeApi | undefined;
    const inTg = Boolean(tgApp && (tgApp.initData || typeof tgApp.addToHomeScreen === 'function'));
    setIsInTelegram(inTg);

    const handleTgAdded = () => {
      setTgHomeStatus('added');
      setIsInstalled(true);
    };

    if (tgApp && typeof tgApp.addToHomeScreen === 'function') {
      setTgSupportsHome(true);
      try {
        tgApp.checkHomeScreenStatus?.((status) => {
          setTgHomeStatus(status);
          if (status === 'added') {
            setIsInstalled(true);
          }
        });
        tgApp.onEvent?.('homeScreenAdded', handleTgAdded);
      } catch {
        // Ignore on unsupported Telegram WebApp versions
      }
    }

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
      try {
        tgApp?.offEvent?.('homeScreenAdded', handleTgAdded);
      } catch {
        // Ignore cleanup errors
      }
    };
  }, []);

  const triggerInstall = async (): Promise<'tg_triggered' | 'pwa_accepted' | 'pwa_dismissed' | 'guide'> => {
    const tgApp = window.Telegram?.WebApp as TgWebAppHomeApi | undefined;
    if (tgApp && typeof tgApp.addToHomeScreen === 'function' && tgHomeStatus !== 'unsupported') {
      try {
        tgApp.addToHomeScreen();
        return 'tg_triggered';
      } catch {
        // Fallback below
      }
    }

    if (deferredPrompt) {
      await deferredPrompt.prompt();
      const { outcome } = await deferredPrompt.userChoice;
      if (outcome === 'accepted') {
        setIsInstalled(true);
        setDeferredPrompt(null);
        return 'pwa_accepted';
      }
      return 'pwa_dismissed';
    }

    return 'guide';
  };

  return {
    isInstalled,
    isIOS,
    isInTelegram,
    tgSupportsHome,
    tgHomeStatus,
    isInstallable: Boolean(deferredPrompt),
    triggerInstall,
  };
}

interface HomeShortcutButtonProps {
  variant?: 'settings' | 'drawer';
  onActionToast?: (message: string) => void;
  onBeforeOpenModal?: () => void;
}

export function HomeShortcutButton({
  variant = 'settings',
  onActionToast,
  onBeforeOpenModal,
}: HomeShortcutButtonProps) {
  const {
    isInstalled,
    isIOS,
    isInTelegram,
    tgSupportsHome,
    tgHomeStatus,
    isInstallable,
    triggerInstall,
  } = useHomeShortcut();
  const [guideOpen, setGuideOpen] = useState(false);

  if (variant === 'drawer' && (isInstalled || tgHomeStatus === 'added')) {
    return null;
  }

  const handleClick = async () => {
    const res = await triggerInstall();
    if (res === 'tg_triggered') {
      onActionToast?.('Запрос на добавление ярлыка отправлен в Telegram');
      return;
    }
    if (res === 'pwa_accepted') {
      onActionToast?.('Monq добавлен на рабочий стол');
      return;
    }
    if (res === 'pwa_dismissed') {
      return;
    }
    onBeforeOpenModal?.();
    setGuideOpen(true);
  };

  const buttonLabel =
    isInstalled || tgHomeStatus === 'added'
      ? 'Ярлык на экране'
      : 'На рабочий стол';

  return (
    <>
      {variant === 'settings' ? (
        <button
          type="button"
          onClick={() => void handleClick()}
          disabled={isInstalled || tgHomeStatus === 'added'}
          className="px-4 py-2 rounded-full bg-white/10 text-xs font-medium text-zinc-100 hover:bg-white/15 disabled:opacity-60 flex items-center gap-1.5 transition-colors"
        >
          {isInstalled || tgHomeStatus === 'added' ? (
            <Check className="w-3.5 h-3.5 text-emerald-400" />
          ) : (
            <Smartphone className="w-3.5 h-3.5" />
          )}
          {buttonLabel}
        </button>
      ) : (
        <button
          type="button"
          onClick={() => void handleClick()}
          className="w-full py-2.5 px-4 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] text-xs font-medium text-zinc-200 flex items-center justify-center gap-2 transition-colors"
        >
          <Smartphone className="w-3.5 h-3.5 text-sky-400" />
          <span>На рабочий стол</span>
        </button>
      )}

      {guideOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="font-dela fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-sm p-0 sm:p-4">
            <div className="w-full sm:max-w-sm bg-black border border-white/15 rounded-t-3xl sm:rounded-2xl p-6 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <img
                    src="/pwa-192x192.png"
                    alt="Monq"
                    className="w-9 h-9 rounded-xl object-cover shrink-0 border border-white/15"
                  />
                  <h3 className="text-sm font-semibold text-white">Добавить Monq на экран</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setGuideOpen(false)}
                  aria-label="Закрыть"
                  className="w-8 h-8 rounded-lg flex items-center justify-center text-zinc-400 hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {isInTelegram && !tgSupportsHome ? (
                <p className="text-xs text-zinc-300 leading-relaxed">
                  Нажмите на три точки в правом верхнем углу окна мини-приложения Telegram и выберите{' '}
                  <span className="text-white">«Добавить на экран „Домой“»</span>, либо откройте{' '}
                  <span className="text-sky-400">
                    {typeof window !== 'undefined' && window.location?.host
                      ? window.location.host
                      : 'сайт Monq'}
                  </span>{' '}
                  в браузере и установите ярлык там.
                </p>
              ) : isIOS ? (
                <div className="space-y-2 text-xs text-zinc-300 leading-relaxed">
                  <p className="flex items-center gap-1.5">
                    1. Нажмите <Share className="w-3.5 h-3.5 text-sky-400 inline shrink-0" />{' '}
                    <span className="text-white">«Поделиться»</span> на панели Safari.
                  </p>
                  <p>
                    2. Пролистайте ниже и выберите <span className="text-white">«На экран „Домой“»</span>.
                  </p>
                </div>
              ) : isInstallable ? (
                <p className="text-xs text-zinc-300 leading-relaxed">
                  Нажмите «Установить приложение» в адресной строке браузера или в меню браузера.
                </p>
              ) : (
                <p className="text-xs text-zinc-300 leading-relaxed">
                  Откройте меню браузера (три точки в углу) и нажмите{' '}
                  <span className="text-white">«Добавить на гл. экран»</span> или{' '}
                  <span className="text-white">«Установить приложение Monq»</span>.
                </p>
              )}

              <button
                type="button"
                onClick={() => setGuideOpen(false)}
                className="w-full py-2.5 rounded-xl bg-white text-zinc-950 hover:bg-zinc-200 text-xs font-semibold transition-colors"
              >
                Понятно
              </button>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
