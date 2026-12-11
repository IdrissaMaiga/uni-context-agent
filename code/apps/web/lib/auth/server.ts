import type { NextRequest } from 'next/server';
import { authConfig, type AuthConfig } from '../config.ts';
import { db } from '../db.ts';
import type { AccountStore } from './accounts.ts';
import { accessCookie, CSRF_COOKIE, csrfCookie, REFRESH_COOKIE, refreshCookie, type CookieSpec } from './cookies.ts';
import { checkCsrf, CSRF_FIELD, CSRF_HEADER, newCsrfToken, requestHost } from './csrf.ts';
import { prismaAccountStore } from './prisma-accounts.ts';
import { requestLogger } from '../log.ts';
import { BodyTooLargeError, bodyLimitFor, readLimitedForm, readLimitedJson } from '../request-limits.ts';
import { prismaSessionStore } from './prisma-store.ts';
import { SessionService, type ActiveSession } from './session.ts';
import type { Role } from './roles.ts';
import { signAccessToken, type AccessClaims } from './tokens.ts';

// The wiring of the authentication routes: the stores on the database and the configuration

export function sessions(config: AuthConfig = authConfig()): SessionService {
  return new SessionService(prismaSessionStore(db()), config);
}

export function accounts(): AccountStore {
  return prismaAccountStore(db());
}

// The access and refresh cookies of a session that has just started or rotated
export async function sessionCookies(session: ActiveSession, config: AuthConfig, now: Date = new Date()): Promise<CookieSpec[]> {
  const token = await signAccessToken({ sub: session.user.id, sid: session.sid, role: session.user.role }, config.secret, config.accessTtlSeconds, now);
  return [accessCookie(token, config), refreshCookie(session.refreshToken, session.expiresAt, config, now)];
}

// A new session at login or registration (audit round 2, D24): the session this browser held
// before, if any, is revoked, so that its refresh token cannot outlive the login, and the CSRF
// token is replaced, so that a token read before the login is worth nothing after it. Returns the
// cookies of the new session with the new CSRF cookie, and the id of the revoked session for the
// in-process stores keyed by it.
export async function startBrowserSession(
  request: NextRequest,
  user: Parameters<SessionService['start']>[0],
  config: AuthConfig,
  service: SessionService = sessions(config)
): Promise<{ cookies: CookieSpec[]; endedSid: string | null; sid: string }> {
  const endedSid = await service.end(request.cookies.get(REFRESH_COOKIE)?.value).catch(() => null);
  const session = await service.start(user);
  return { cookies: [...(await sessionCookies(session, config)), csrfCookie(newCsrfToken(), config)], endedSid, sid: session.sid };
}

// The fields of a form post (or of a JSON body) as strings, read under the body cap of the path
// (audit round 2, D22). A body above the cap gives no field, so the CSRF check refuses it; the
// request proxy has already answered 413 to any such body that declared its length.
export async function readFields(request: Request): Promise<Record<string, string>> {
  const type = request.headers.get('content-type') ?? '';
  const limit = bodyLimitFor(new URL(request.url).pathname);
  const strings = (entries: Iterable<[string, unknown]>) => Object.fromEntries([...entries].filter((entry): entry is [string, string] => typeof entry[1] === 'string'));
  try {
    if (type.includes('application/json')) {
      const body = await readLimitedJson(request, limit);
      if (!body || typeof body !== 'object') return {};
      return strings(Object.entries(body));
    }
    if (type.includes('application/x-www-form-urlencoded') || type.includes('multipart/form-data')) {
      return strings((await readLimitedForm(request, limit)).entries());
    }
  } catch (error) {
    if (error instanceof BodyTooLargeError) {
      requestLogger(request).warn('body_too_large', { path: new URL(request.url).pathname, limit });
      return {};
    }
    // A malformed form body gives no field, as a malformed JSON body does
    return {};
  }
  return {};
}

export function csrfValid(request: NextRequest, fields: Record<string, string>): boolean {
  return checkCsrf({
    cookie: request.cookies.get(CSRF_COOKIE)?.value,
    submitted: request.headers.get(CSRF_HEADER) ?? fields[CSRF_FIELD],
    origin: request.headers.get('origin'),
    host: requestHost(request.headers)
  });
}

// The role the database holds now behind the claims of an access token: null when the session is
// revoked or expired or the account is gone. A change of the admin area asks it before it acts, so
// that a demotion or removal, which revokes every session of the account, takes effect at once and
// not when the 15-minute access token runs out (Section 9). One query on the session's primary key.
export async function sessionRole(claims: AccessClaims, now: Date = new Date()): Promise<Role | null> {
  const row = await db().session.findFirst({ where: { id: claims.sid, userId: claims.sub, revokedAt: null, expiresAt: { gt: now } }, select: { user: { select: { role: true } } } });
  return row?.user.role ?? null;
}
