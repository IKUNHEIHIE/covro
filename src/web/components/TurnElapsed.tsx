import { useState, useEffect } from 'react';
import { formatTurnDuration } from '../lib/turn-timing';
import { t } from '../i18n';

export function TurnElapsed({ startedAt }: { startedAt: number }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(interval);
  }, []);
  if (!Number.isFinite(startedAt) || startedAt <= 0 || startedAt > now) return null;
  return (
    <span role="timer" className="turn-elapsed" aria-label={t('conversation:elapsed')}>
      {formatTurnDuration(now - startedAt)}
    </span>
  );
}
