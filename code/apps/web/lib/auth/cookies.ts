import type { AuthConfig } from '../config.ts';

// The three cookies of the session (architecture.md, Section 9). The access token goes with every
// request; the refresh token only to the authentication routes; the CSRF token is readable by the
// page, because the double-submit check compares it with the copy a form or a request sends.

export const ACCESS_COOKIE = 'rag_access';
export const REFRESH_COOKIE = 'rag_refresh';
export const CSRF_COOKIE = 'rag_csrf';
export const REFRESH_PATH = '/api/auth';

export interface CookieOptions {
  httpOnly: boolean;
  secure: boolean;
  sameSite: 'lax';
  path: string;
  maxAge: number;
}

export interface CookieSpec {
  name: string;
  value: string;
  options: CookieOptions;
}

type CookieConfig = Pick<AuthConfig, 'secureCookies' | 'accessTtlSeconds'>;

export function accessCookie(token: string, config: CookieConfig): CookieSpec {
  return {
    name: ACCESS_COOKIE,
    value: token,
    options: { httpOnly: true, secure: config.secureCookies, sameSite: 'lax', path: '/', maxAge: config.accessTtlSeconds }
  };
}

// Lives as long as the session, never beyond its absolute end
export function refreshCookie(token: string, expiresAt: Date, config: CookieConfig, now: Date = new Date()): CookieSpec {
  const maxAge = Math.max(0, Math.floor((expiresAt.getTime() - now.getTime()) / 1000));
  return {
    name: REFRESH_COOKIE,
    value: token,
    options: { httpOnly: true, secure: config.secureCookies, sameSite: 'lax', path: REFRESH_PATH, maxAge }
  };
}

// Not httpOnly: the page copies it into the hidden field of its forms
export function csrfCookie(token: string, config: Pick<AuthConfig, 'secureCookies'>): CookieSpec {
  return {
    name: CSRF_COOKIE,
    value: token,
    options: { httpOnly: false, secure: config.secureCookies, sameSite: 'lax', path: '/', maxAge: 12 * 60 * 60 }
  };
}

export function clearedSessionCookies(config: CookieConfig): CookieSpec[] {
  const access = accessCookie('', config);
  const refresh = refreshCookie('', new Date(0), config);
  return [
    { ...access, options: { ...access.options, maxAge: 0 } },
    { ...refresh, options: { ...refresh.options, maxAge: 0 } }
  ];
}
