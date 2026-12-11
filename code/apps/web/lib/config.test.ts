import { describe, expect, it } from 'vitest';
import { accessCookie, clearedSessionCookies, csrfCookie, refreshCookie } from './auth/cookies.ts';
import { loadAuthConfig, parseDomains } from './config.ts';

const SECRET = 'a-test-secret-of-at-least-32-characters';

describe('authentication configuration', () => {
  it('needs a JWT secret of at least 32 characters', () => {
    expect(() => loadAuthConfig({}, 'production')).toThrow();
    expect(() => loadAuthConfig({ JWT_SECRET: 'too short' }, 'production')).toThrow();
    expect(loadAuthConfig({ JWT_SECRET: SECRET }, 'production').secret).toEqual(new TextEncoder().encode(SECRET));
  });

  it('sets Secure cookies in production only, and reads the registration domains', () => {
    expect(loadAuthConfig({ JWT_SECRET: SECRET }, 'production').secureCookies).toBe(true);
    expect(loadAuthConfig({ JWT_SECRET: SECRET }, 'development').secureCookies).toBe(false);
    expect(parseDomains(' stud.uni-obuda.hu, @Uni-Obuda.hu ,,')).toEqual(['stud.uni-obuda.hu', 'uni-obuda.hu']);
    expect(parseDomains(undefined)).toEqual([]);
  });
});

describe('session cookies', () => {
  const config = loadAuthConfig({ JWT_SECRET: SECRET }, 'production');

  it('keeps the access and refresh tokens away from scripts, and the refresh token on the authentication routes', () => {
    expect(accessCookie('a', config).options).toEqual({ httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge: 900 });
    const now = new Date('2026-10-13T08:00:00Z');
    expect(refreshCookie('r', new Date('2026-10-13T20:00:00Z'), config, now).options).toEqual({
      httpOnly: true,
      secure: true,
      sameSite: 'lax',
      path: '/api/auth',
      maxAge: 12 * 3600
    });
    expect(csrfCookie('c', config).options.httpOnly).toBe(false);
  });

  it('clears both session cookies at logout', () => {
    expect(clearedSessionCookies(config).map(cookie => [cookie.name, cookie.value, cookie.options.maxAge, cookie.options.path])).toEqual([
      ['rag_access', '', 0, '/'],
      ['rag_refresh', '', 0, '/api/auth']
    ]);
  });
});
