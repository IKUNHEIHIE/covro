import {
  createHmac,
  randomBytes,
  scrypt as scryptCallback,
  timingSafeEqual,
  type ScryptOptions,
} from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

/** Single-account credentials and signed session cookies for `auth.mode = "password"`. */
export const SESSION_COOKIE = 'covro_session';
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const SESSION_VERSION = 1;
const DEFAULT_SCRYPT = { N: 65536, r: 8, p: 1, keylen: 64 } as const;
const USERNAME_MAX = 64;
const PASSWORD_MIN = 8;
const PASSWORD_MAX = 1024;

export interface StoredAccount {
  version: 1;
  username: string;
  salt: string;
  hash: string;
  n: number;
  r: number;
  p: number;
  keylen: number;
  createdAt: string;
}

export interface AccountStatus {
  configured: boolean;
  username?: string;
  createdAt?: string;
}

export const accountPath = (dataDir: string) => join(dataDir, 'auth.json');
export const sessionKeyPath = (dataDir: string) => join(dataDir, 'session.key');

// Node defaults to a 32 MiB cap, which is below 128 * N * r for the parameters above.
const SCRYPT_MAXMEM = 192 * 1024 * 1024;
const scrypt = (password: string, salt: Buffer, keylen: number, options: ScryptOptions) =>
  new Promise<Buffer>((resolve, reject) =>
    scryptCallback(
      password.normalize('NFKC'),
      salt,
      keylen,
      { maxmem: SCRYPT_MAXMEM, ...options },
      (error, derived) => (error ? reject(error) : resolve(derived)),
    ),
  );

export function validateUsername(username: string) {
  const value = username.trim();
  if (!value) throw new Error('用户名不能为空');
  if (value.length > USERNAME_MAX) throw new Error(`用户名最多 ${USERNAME_MAX} 个字符`);
  if ([...value].some((character) => character.codePointAt(0)! < 0x20 || character === '\u007f'))
    throw new Error('用户名不能包含控制字符');
  return value;
}

export function validatePassword(password: string) {
  if (password.length < PASSWORD_MIN) throw new Error(`密码至少 ${PASSWORD_MIN} 位`);
  if (password.length > PASSWORD_MAX) throw new Error(`密码最多 ${PASSWORD_MAX} 位`);
  return password;
}

export async function hashPassword(
  password: string,
  username: string,
  parameters: { N: number; r: number; p: number; keylen: number } = DEFAULT_SCRYPT,
): Promise<StoredAccount> {
  validatePassword(password);
  const salt = randomBytes(16);
  const hash = await scrypt(password, salt, parameters.keylen, parameters);
  return {
    version: 1,
    username: validateUsername(username),
    salt: salt.toString('base64'),
    hash: hash.toString('base64'),
    n: parameters.N,
    r: parameters.r,
    p: parameters.p,
    keylen: parameters.keylen,
    createdAt: new Date().toISOString(),
  };
}

export async function verifyPassword(account: StoredAccount, password: string) {
  // Always run the KDF so a wrong username and a wrong password cost the same.
  const expected = Buffer.from(account.hash, 'base64');
  const derived = await scrypt(password, Buffer.from(account.salt, 'base64'), expected.length, {
    N: account.n,
    r: account.r,
    p: account.p,
  });
  return derived.length === expected.length && timingSafeEqual(derived, expected);
}

export function sameUsername(account: StoredAccount, username: string) {
  const expected = Buffer.from(account.username.normalize('NFKC'), 'utf8');
  const given = Buffer.from(username.trim().normalize('NFKC'), 'utf8');
  return expected.length === given.length && timingSafeEqual(expected, given);
}

async function writePrivateFile(path: string, contents: string) {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const temporary = `${path}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`;
  await writeFile(temporary, contents, { mode: 0o600 });
  await rename(temporary, path);
}

export async function readAccount(dataDir: string): Promise<StoredAccount | undefined> {
  let raw: string;
  try {
    raw = await readFile(accountPath(dataDir), 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
  const parsed = JSON.parse(raw) as Partial<StoredAccount>;
  if (
    parsed.version !== 1 ||
    typeof parsed.username !== 'string' ||
    typeof parsed.salt !== 'string' ||
    typeof parsed.hash !== 'string' ||
    typeof parsed.n !== 'number' ||
    typeof parsed.r !== 'number' ||
    typeof parsed.p !== 'number'
  )
    throw new Error(`${accountPath(dataDir)} 格式无效`);
  return {
    ...parsed,
    keylen: parsed.keylen ?? Buffer.from(parsed.hash, 'base64').length,
  } as StoredAccount;
}

export async function writeAccount(dataDir: string, account: StoredAccount) {
  await writePrivateFile(accountPath(dataDir), JSON.stringify(account, null, 2));
}

export async function accountStatus(dataDir: string): Promise<AccountStatus> {
  const account = await readAccount(dataDir).catch(() => undefined);
  return account
    ? { configured: true, username: account.username, createdAt: account.createdAt }
    : { configured: false };
}

export async function removeAccount(dataDir: string) {
  const { rm } = await import('node:fs/promises');
  await rm(accountPath(dataDir), { force: true });
  await rm(sessionKeyPath(dataDir), { force: true });
}

export async function sessionKey(dataDir: string): Promise<Buffer> {
  const path = sessionKeyPath(dataDir);
  try {
    const stored = (await readFile(path, 'utf8')).trim();
    const decoded = Buffer.from(stored, 'base64');
    if (decoded.length >= 32) return decoded;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  const key = randomBytes(32);
  await writePrivateFile(path, key.toString('base64'));
  return key;
}

export function signSession(
  key: Buffer,
  now = Date.now(),
  ttlMs = SESSION_TTL_MS,
): { token: string; expiresAt: number } {
  const expiresAt = Math.floor((now + ttlMs) / 1000) * 1000;
  const payload = Buffer.from(
    JSON.stringify({
      v: SESSION_VERSION,
      sub: 'owner',
      iat: Math.floor(now / 1000),
      exp: expiresAt / 1000,
    }),
  ).toString('base64url');
  const signature = createHmac('sha256', key).update(payload).digest('base64url');
  return { token: `${payload}.${signature}`, expiresAt };
}

export function verifySession(
  key: Buffer,
  token: string | undefined,
  now = Date.now(),
): { valid: boolean; expiresAt?: number } {
  if (!token) return { valid: false };
  const [payload, signature, extra] = token.split('.');
  if (!payload || !signature || extra) return { valid: false };
  const expected = createHmac('sha256', key).update(payload).digest();
  let given: Buffer;
  try {
    given = Buffer.from(signature, 'base64url');
  } catch {
    return { valid: false };
  }
  if (given.length !== expected.length || !timingSafeEqual(given, expected))
    return { valid: false };
  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      v?: number;
      sub?: string;
      exp?: number;
    };
    if (decoded.v !== SESSION_VERSION || decoded.sub !== 'owner' || typeof decoded.exp !== 'number')
      return { valid: false };
    const expiresAt = decoded.exp * 1000;
    if (expiresAt <= now) return { valid: false };
    return { valid: true, expiresAt };
  } catch {
    return { valid: false };
  }
}

function safeDecode(value: string) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function parseCookies(header: string | null): Record<string, string> {
  const cookies: Record<string, string> = {};
  if (!header) return cookies;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index < 1) continue;
    const name = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (name && !(name in cookies)) cookies[name] = safeDecode(value);
  }
  return cookies;
}

export function sessionCookie(
  token: string,
  secure: boolean,
  maxAgeSeconds = SESSION_TTL_MS / 1000,
) {
  return [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${Math.floor(maxAgeSeconds)}`,
    ...(secure ? ['Secure'] : []),
  ].join('; ');
}

export function clearedSessionCookie(secure: boolean) {
  return [sessionCookie('', secure, 0)].join('');
}

/** Simple per-client throttle for password attempts. */
export class LoginLimiter {
  private readonly attempts = new Map<string, { count: number; resetAt: number }>();
  constructor(
    private readonly limit = 8,
    private readonly windowMs = 10 * 60 * 1000,
    private readonly now: () => number = Date.now,
  ) {}

  private entry(client: string) {
    const current = this.attempts.get(client);
    if (!current || current.resetAt <= this.now()) {
      const fresh = { count: 0, resetAt: this.now() + this.windowMs };
      this.attempts.set(client, fresh);
      return fresh;
    }
    return current;
  }

  blocked(client: string) {
    const entry = this.entry(client);
    return entry.count >= this.limit ? Math.ceil((entry.resetAt - this.now()) / 1000) : 0;
  }

  fail(client: string) {
    this.entry(client).count += 1;
  }

  reset(client: string) {
    this.attempts.delete(client);
  }
}
