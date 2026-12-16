import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  LoginLimiter,
  accountStatus,
  clearedSessionCookie,
  hashPassword,
  parseCookies,
  readAccount,
  sameUsername,
  sessionCookie,
  sessionKey,
  signSession,
  validatePassword,
  validateUsername,
  verifyPassword,
  verifySession,
  writeAccount,
} from '../../src/server/account.js';

const directories: string[] = [];
async function temporaryDataDir() {
  const directory = await mkdtemp(join(tmpdir(), 'covro-account-'));
  directories.push(directory);
  return directory;
}

afterEach(async () => {
  await Promise.all(
    directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

describe('account credentials', () => {
  it('accepts the stored password and rejects another one', async () => {
    const account = await hashPassword('correct horse battery', 'admin');
    await expect(verifyPassword(account, 'correct horse battery')).resolves.toBe(true);
    await expect(verifyPassword(account, 'correct horse batterY')).resolves.toBe(false);
  });

  it('compares usernames after trimming and normalisation', async () => {
    const account = await hashPassword('password123', 'admin');
    expect(sameUsername(account, ' admin ')).toBe(true);
    expect(sameUsername(account, 'Admin')).toBe(false);
  });

  it('writes auth.json with owner-only permissions', async () => {
    const dataDir = await temporaryDataDir();
    const account = await hashPassword('password123', 'admin');
    await writeAccount(dataDir, account);
    const mode = (await stat(join(dataDir, 'auth.json'))).mode & 0o777;
    expect(mode).toBe(0o600);
    expect(await readAccount(dataDir)).toMatchObject({ username: 'admin' });
    expect(JSON.parse(await readFile(join(dataDir, 'auth.json'), 'utf8'))).not.toHaveProperty(
      'password',
    );
    expect(await accountStatus(dataDir)).toMatchObject({ configured: true, username: 'admin' });
  });

  it('reports an unconfigured data directory', async () => {
    const dataDir = await temporaryDataDir();
    expect(await accountStatus(dataDir)).toEqual({ configured: false });
  });

  it('rejects short passwords and blank usernames', async () => {
    await expect(hashPassword('short', 'admin')).rejects.toThrow();
    expect(() => validateUsername('   ')).toThrow();
    expect(() => validatePassword('1234567')).toThrow();
  });
});

describe('sessions', () => {
  it('signs and verifies a token', async () => {
    const key = await sessionKey(await temporaryDataDir());
    const { token, expiresAt } = signSession(key);
    expect(verifySession(key, token)).toEqual({ valid: true, expiresAt });
  });

  it('rejects tampered, foreign and expired tokens', async () => {
    const key = await sessionKey(await temporaryDataDir());
    const other = await sessionKey(await temporaryDataDir());
    const { token } = signSession(key);
    const [payload, signature] = token.split('.');
    expect(verifySession(key, `${payload}.${signature}x`)).toEqual({ valid: false });
    expect(verifySession(key, `${payload}.`)).toEqual({ valid: false });
    expect(verifySession(other, token)).toEqual({ valid: false });
    expect(verifySession(key, undefined)).toEqual({ valid: false });
    const expired = signSession(key, Date.now() - 10_000, 1_000);
    expect(verifySession(key, expired.token)).toEqual({ valid: false });
  });

  it('keeps the session key stable and private', async () => {
    const dataDir = await temporaryDataDir();
    const first = await sessionKey(dataDir);
    expect(await sessionKey(dataDir)).toEqual(first);
    expect((await stat(join(dataDir, 'session.key'))).mode & 0o777).toBe(0o600);
  });

  it('serialises cookies with HttpOnly and optional Secure', () => {
    expect(sessionCookie('abc', true)).toContain('HttpOnly');
    expect(sessionCookie('abc', true)).toContain('Secure');
    expect(sessionCookie('abc', false)).not.toContain('Secure');
    expect(clearedSessionCookie(false)).toContain('Max-Age=0');
    expect(parseCookies('a=1; covro_session=xyz; a=2')).toEqual({ a: '1', covro_session: 'xyz' });
    expect(parseCookies(null)).toEqual({});
  });
});

describe('login limiter', () => {
  it('blocks after the configured failures and recovers after the window', () => {
    let now = 1_000;
    const limiter = new LoginLimiter(2, 60_000, () => now);
    limiter.fail('1.2.3.4');
    limiter.fail('1.2.3.4');
    expect(limiter.blocked('1.2.3.4')).toBeGreaterThan(0);
    expect(limiter.blocked('5.6.7.8')).toBe(0);
    now += 61_000;
    expect(limiter.blocked('1.2.3.4')).toBe(0);
  });

  it('forgets failures after a successful login', () => {
    const limiter = new LoginLimiter(1, 60_000, () => 1_000);
    limiter.fail('1.2.3.4');
    limiter.reset('1.2.3.4');
    expect(limiter.blocked('1.2.3.4')).toBe(0);
  });
});
