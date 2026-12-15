import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';
import type { AppConfig } from './config.js';
import { AppError } from '../shared/errors.js';
import { parseCookies, sessionKey, SESSION_COOKIE, verifySession } from './account.js';
export interface Identity {
  subject?: string;
  expiresAt?: number;
}
/** Only the dedicated UUID route may receive binary request bodies. */
export function isAttachmentUpload(request: Request) {
  return (
    request.method === 'PUT' &&
    /^\/api\/attachments\/[0-9a-f-]{36}$/i.test(new URL(request.url).pathname)
  );
}
/** Password mode only guards the API and the WebSocket; the SPA shell must load to show the login form. */
const passwordOpenPaths = new Set([
  '/api/auth/login',
  '/api/auth/logout',
  '/api/auth/session',
  '/api/health',
]);
function passwordGuarded(path: string) {
  if (passwordOpenPaths.has(path)) return false;
  return (
    path.startsWith('/api/') ||
    path === '/api' ||
    path === '/ws' ||
    path.startsWith('/ws/') ||
    // The development preview proxy forwards to arbitrary local dev servers.
    path.startsWith('/preview/')
  );
}
export function createAuthenticator(
  config: AppConfig,
  testKey?: JWTVerifyGetKey | CryptoKey | Uint8Array,
) {
  const access = config.auth.mode === 'cloudflare-access' ? config.auth : undefined;
  const password = config.auth.mode === 'password';
  const key = access
    ? (testKey ?? createRemoteJWKSet(new URL('/cdn-cgi/access/certs', access.issuer)))
    : undefined;
  const origins = new Set([...config.publicOrigin, ...config.developmentOrigins]);
  const hosts = new Set([...origins].map((value) => new URL(value).host));
  let sessionSecret: Promise<Buffer> | undefined;
  const secret = () => (sessionSecret ??= sessionKey(config.dataDir));
  return async function authenticate(request: Request, websocket = false): Promise<Identity> {
    // Host is checked in both modes; forwarded headers never grant identity.
    const host = request.headers.get('host') ?? new URL(request.url).host;
    if (!hosts.has(host))
      throw new AppError('INVALID_HOST', 'Request Host does not match a configured origin', 403);
    const requestOrigin = request.headers.get('origin');
    const mutating = !['GET', 'HEAD', 'OPTIONS'].includes(request.method);
    if ((websocket || mutating) && (!requestOrigin || !origins.has(requestOrigin)))
      throw new AppError(
        'INVALID_ORIGIN',
        'Request Origin does not match a configured origin',
        403,
      );
    if (requestOrigin && !origins.has(requestOrigin))
      throw new AppError(
        'INVALID_ORIGIN',
        'Request Origin does not match a configured origin',
        403,
      );
    const expected = isAttachmentUpload(request) ? 'application/octet-stream' : 'application/json';
    if (
      mutating &&
      request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() !== expected
    )
      throw new AppError('INVALID_CONTENT_TYPE', 'Expected ' + expected, 415);
    if (password) {
      const path = new URL(request.url).pathname;
      if (!passwordGuarded(path)) return {};
      const token = parseCookies(request.headers.get('cookie'))[SESSION_COOKIE];
      const session = verifySession(await secret(), token);
      if (!session.valid)
        throw new AppError('UNAUTHENTICATED', 'Login is required', 401);
      return { subject: 'owner', expiresAt: session.expiresAt };
    }
    if (!access || !key) return {};
    const token = request.headers.get('cf-access-jwt-assertion');
    if (!token) throw new AppError('UNAUTHENTICATED', 'Cloudflare Access login is required', 401);
    try {
      const { payload } = await jwtVerify(token, key as JWTVerifyGetKey, {
        issuer: access.issuer,
        audience: access.audience,
        algorithms: ['RS256'],
        requiredClaims: ['exp', 'iss', 'aud', 'sub'],
      });
      return { subject: payload.sub!, expiresAt: payload.exp! * 1000 };
    } catch {
      throw new AppError('UNAUTHENTICATED', 'Cloudflare Access login is invalid or expired', 401);
    }
  };
}
export type Authenticator = ReturnType<typeof createAuthenticator>;
