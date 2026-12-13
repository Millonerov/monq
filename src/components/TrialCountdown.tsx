import { useEffect, useState } from 'react';

interface TrialCountdownProps {
  targetEndMs: number;
  variant?: 'compact' | 'full';
}

function pad2(n: number): string {
  return String(Math.max(0, Math.floor(n))).padStart(2, '0');
}

export function TrialCountdown({ targetEndMs, variant = 'full' }: TrialCountdownProps) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    setNow(Date.now());
    const timer = window.setInterval(() => {
      setNow(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [targetEndMs]);

  const diffMs = Math.max(0, targetEndMs - now);
  if (diffMs <= 0) {
    return <span>{variant === 'compact' ? '0д' : '0 дн. 00 ч 00 м 00 с'}</span>;
  }

  const totalSeconds = Math.floor(diffMs / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (variant === 'compact') {
    if (days >= 1) {
      return (
        <span className="font-mono-nums">
          {days}д {hours}ч
        </span>
      );
    }
    return (
      <span className="font-mono-nums">
        {pad2(hours)}:{pad2(minutes)}:{pad2(seconds)}
      </span>
    );
  }

  return (
    <span className="font-mono-nums">
      {days > 0 ? `${days} дн. ` : ''}
      {pad2(hours)} ч {pad2(minutes)} м {pad2(seconds)} с
    </span>
  );
}
