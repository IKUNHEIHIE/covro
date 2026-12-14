import { useState, type FormEvent } from 'react';

export function LoginScreen({ notice }: { notice?: string }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | undefined>(notice);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      if (response.ok) {
        window.location.replace(window.location.pathname + window.location.search);
        return;
      }
      const payload = (await response.json().catch(() => undefined)) as
        | { error?: { message?: string } }
        | undefined;
      setError(payload?.error?.message ?? `登录失败（HTTP ${response.status}）`);
      setPassword('');
    } catch {
      setError('无法连接服务器，请检查网络后重试');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login-shell">
      <form className="login-card" onSubmit={submit}>
        <h1>Covro</h1>
        <p className="login-subtitle">请登录后使用 · Sign in to continue</p>
        <label className="project-field">
          <span>用户名 / Username</span>
          <input
            autoComplete="username"
            autoFocus
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            required
          />
        </label>
        <label className="project-field">
          <span>密码 / Password</span>
          <input
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
          />
        </label>
        {error && (
          <p className="login-error" role="alert">
            {error}
          </p>
        )}
        <button className="button button-primary" type="submit" disabled={busy}>
          {busy ? '登录中…' : '登录 / Sign in'}
        </button>
      </form>
    </div>
  );
}
