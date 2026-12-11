import { describe, expect, it } from 'vitest';
import { accessCookie } from './auth/cookies.ts';
import { problem, redirectTo, seeOther, setCookies } from './http.ts';

describe('redirects', () => {
  it('names the path of the application in Location, never an absolute URL of the server', () => {
    const response = seeOther('/login?error=credentials&next=%2Fchat');
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe('/login?error=credentials&next=%2Fchat');
    expect(redirectTo('/api/auth/refresh?next=%2Fprofile', 307).status).toBe(307);
  });

  it('carries the cookies set on it', () => {
    const response = setCookies(seeOther('/chat'), [accessCookie('token', { secureCookies: true, accessTtlSeconds: 900 })]);
    expect(response.headers.get('set-cookie')).toMatch(/^rag_access=token; .*HttpOnly/);
  });

  it('refuses anything but a same-site path', () => {
    expect(() => seeOther('https://evil.example/')).toThrow();
    expect(() => seeOther('//evil.example/')).toThrow();
    expect(() => seeOther('chat')).toThrow();
    expect(() => seeOther('/\\evil.example/')).toThrow();
    expect(() => seeOther('/\t/evil.example/')).toThrow();
    expect(seeOther('/').headers.get('location')).toBe('/');
  });
});

describe('problem details', () => {
  it('answers as application/problem+json without caching', async () => {
    const response = problem(404, 'Not found', 'No such conversation.');
    expect(response.status).toBe(404);
    expect(response.headers.get('content-type')).toBe('application/problem+json');
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({ type: 'about:blank', title: 'Not found', status: 404, detail: 'No such conversation.' });
  });
});
