import './lib/theme';
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { LoginScreen } from './components/LoginScreen';
import './styles.css';

function Root() {
  const [state, setState] = useState<'checking' | 'ready' | 'login'>('checking');
  const [notice, setNotice] = useState<string | undefined>(undefined);
  useEffect(() => {
    let cancelled = false;
    fetch('/api/auth/session', {
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
    })
      .then(async (response) => {
        if (cancelled) return;
        if (response.status === 401) {
          const payload = (await response.json().catch(() => undefined)) as
            { error?: { message?: string } } | undefined;
          setNotice(payload?.error?.message);
          setState('login');
        } else setState('ready');
      })
      .catch(() => {
        if (!cancelled) setState('ready');
      });
    return () => {
      cancelled = true;
    };
  }, []);
  if (state === 'checking') return null;
  if (state === 'login') return <LoginScreen notice={notice} />;
  return <App />;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
