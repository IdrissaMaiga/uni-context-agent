import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';
import { loadAuthConfig } from '../config.ts';
import { ACCESS_COOKIE, CSRF_COOKIE } from './cookies.ts';
import { requestLimits, USER_MUTATION_WINDOWS, NEPTUN_LINK_USER_WINDOWS, BODY_LIMITS } from '../request-limits.ts';
import { contentSecurityPolicy, FORBIDDEN_PAGE_PATH, guardRequest, NONCE_HEADER } from './proxy-handler.ts';
import { signAccessToken, type AccessClaims } from './tokens.ts';

const config = loadAuthConfig({ JWT_SECRET: 'a-test-secret-of-at-least-32-characters' }, 'test');
const student: AccessClaims = { sub: 'u1', sid: 's1', role: 'student' };
const admin: AccessClaims = { sub: 'u2', sid: 's2', role: 'administrator' };

async function request(path: string, claims?: AccessClaims, cookies: Record<string, string> = { [CSRF_COOKIE]: 'csrf' }, init: { method?: string; headers?: Record<string, string> } = {}) {
  const jar = { ...cookies, ...(claims && { [ACCESS_COOKIE]: await signAccessToken(claims, config.secret, config.accessTtlSeconds) }) };
  const cookie = Object.entries(jar)
    .map(([name, value]) => `${name}=${value}`)
    .join('; ');
  const headers = { ...(cookie ? { cookie } : {}), ...init.headers };
  return guardRequest(new NextRequest(new URL(path, 'http://localhost:3000'), { method: init.method ?? 'GET', headers }), config);
}

// The headers NextResponse.next() passes on to the page or route
const forwarded = (response: Response, name: string) => response.headers.get(`x-middleware-request-${name}`);

// NextResponse.next() marks the request as passed on to the page or route
const passed = (response: Response) => response.headers.get('x-middleware-next') === '1';

describe('request proxy', () => {
  it('sends a page without a session to the refresh route with the page to return to', async () => {
    const response = await request('/chat?c=1');
    expect(response.status).toBe(307);
    const location = new URL(response.headers.get('location')!);
    expect(location.pathname).toBe('/api/auth/refresh');
    expect(location.searchParams.get('next')).toBe('/chat?c=1');
  });

  it('answers an API route without a session with a 401 problem detail', async () => {
    const response = await request('/api/conversations');
    expect(response.status).toBe(401);
    expect(response.headers.get('content-type')).toContain('application/problem+json');
    expect(await response.json()).toMatchObject({ status: 401, title: 'Unauthorised' });
  });

  it('refuses the admin page and routes to a student', async () => {
    expect((await request('/admin', student)).status).toBe(403);
    expect((await request('/api/admin/sources', student)).status).toBe(403);
  });

  it('shows a student who opens an admin page in the browser the not-found page, not a problem detail', async () => {
    const response = await request('/admin', student, undefined, { headers: { accept: 'text/html,application/xhtml+xml' } });
    expect(new URL(response.headers.get('x-middleware-rewrite')!).pathname).toBe(FORBIDDEN_PAGE_PATH);
    expect(response.headers.get('content-security-policy')).toContain("'nonce-");
    expect(forwarded(response, NONCE_HEADER)).toBeTruthy();
    // An admin route keeps its problem detail, whatever it accepts
    expect((await request('/api/admin/sources', student, undefined, { headers: { accept: 'text/html' } })).status).toBe(403);
  });

  it('passes an administrator to the admin page and a student to the chat', async () => {
    expect(passed(await request('/admin', admin))).toBe(true);
    expect(passed(await request('/chat', student))).toBe(true);
    expect(passed(await request('/api/profile', student))).toBe(true);
  });

  it('treats an expired or forged token as no session', async () => {
    const expired = await signAccessToken(student, config.secret, 900, new Date(Date.now() - 3600_000));
    expect((await request('/chat', undefined, { [ACCESS_COOKIE]: expired })).status).toBe(307);
    expect((await request('/chat', undefined, { [ACCESS_COOKIE]: 'forged' })).status).toBe(307);
  });

  it('passes public paths without a session', async () => {
    for (const path of ['/login', '/register', '/api/health', '/api/auth/refresh']) expect(passed(await request(path)), path).toBe(true);
  });

  it('gives a first visit a CSRF cookie and leaves an existing one alone', async () => {
    const first = await request('/login', undefined, {});
    const set = first.cookies.get(CSRF_COOKIE);
    expect(set?.value).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(set).toMatchObject({ httpOnly: false, sameSite: 'lax', path: '/' });
    // The page rendered for the same request sees the new token
    expect(first.headers.get('x-middleware-request-cookie') ?? first.headers.get('x-middleware-override-headers')).toBeTruthy();

    const again = await request('/login');
    expect(again.cookies.get(CSRF_COOKIE)).toBeUndefined();
  });

  it('gives every answer a request id and passes the same id to the route', async () => {
    const response = await request('/api/profile', student, undefined, { headers: { 'x-request-id': 'forged' } });
    const id = response.headers.get('x-request-id');
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect(forwarded(response, 'x-request-id')).toBe(id);
    expect((await request('/api/conversations')).headers.get('x-request-id')).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('sets a Content-Security-Policy with a fresh nonce on pages, and passes the nonce to Next.js', async () => {
    const first = await request('/login');
    const policy = first.headers.get('content-security-policy')!;
    expect(policy).toMatch(/script-src 'self' 'nonce-[A-Za-z0-9+/=]+' 'strict-dynamic'/);
    expect(policy).toContain("frame-ancestors 'none'");
    expect(policy).toContain("object-src 'none'");
    const nonce = /'nonce-([^']+)'/.exec(policy)![1];
    expect(forwarded(first, 'x-nonce')).toBe(nonce);
    expect(forwarded(first, 'content-security-policy')).toBe(policy);
    const second = await request('/login');
    expect(second.headers.get('content-security-policy')).not.toBe(policy);
    // An API answer carries none
    expect((await request('/api/profile', student)).headers.get('content-security-policy')).toBeNull();
    expect(contentSecurityPolicy('n', { development: true, secure: false })).toContain("'unsafe-eval'");
    expect(contentSecurityPolicy('n', { development: false, secure: true })).not.toContain("'unsafe-eval'");
    expect(contentSecurityPolicy('n', { development: false, secure: true })).toContain('upgrade-insecure-requests');
  });

  it('lets an unknown page through without a session, so that it answers 404', async () => {
    expect(passed(await request('/nonexistent'))).toBe(true);
    expect((await request('/chat')).status).toBe(307);
  });

  it('refuses a body above the cap of its path with 413 and a chunked API body without a length with 411', async () => {
    const big = await request('/api/conversations', student, undefined, { method: 'POST', headers: { 'content-length': String(BODY_LIMITS.default + 1) } });
    expect(big.status).toBe(413);
    expect(big.headers.get('content-type')).toContain('application/problem+json');
    const login = await request('/api/auth/login', undefined, undefined, { method: 'POST', headers: { 'content-length': String(BODY_LIMITS.auth + 1) } });
    expect(login.status).toBe(413);
    const chunked = await request('/api/chat', student, undefined, { method: 'POST', headers: { 'transfer-encoding': 'chunked' } });
    expect(chunked.status).toBe(411);
    expect(passed(await request('/api/chat', student, undefined, { method: 'POST', headers: { 'content-length': '200' } }))).toBe(true);
  });

  it('limits the mutating requests of one account, and the Neptun link more tightly', async () => {
    requestLimits().user.reset();
    requestLimits().neptunLinkUser.reset();
    const someone: AccessClaims = { sub: 'u-limited', sid: 's9', role: 'student' };
    const post = (path: string) => request(path, someone, undefined, { method: 'POST', headers: { 'content-length': '2' } });
    for (let i = 0; i < NEPTUN_LINK_USER_WINDOWS[0].limit; i++) expect(passed(await post('/api/profile/modules/neptun/link'))).toBe(true);
    const neptun = await post('/api/profile/modules/neptun/link');
    expect(neptun.status).toBe(429);
    expect(neptun.headers.get('retry-after')).toBeTruthy();
    expect(neptun.headers.get('ratelimit-policy')).toContain('"minute";q=5;w=60');
    // Reading is not limited, and other accounts are not affected
    expect(passed(await request('/api/profile', someone))).toBe(true);
    expect(passed(await request('/api/feedback', student, undefined, { method: 'POST', headers: { 'content-length': '2' } }))).toBe(true);
    for (let i = NEPTUN_LINK_USER_WINDOWS[0].limit + 1; i < USER_MUTATION_WINDOWS[0].limit; i++) await post('/api/feedback');
    expect((await post('/api/feedback')).status).toBe(429);
    requestLimits().user.reset();
    requestLimits().neptunLinkUser.reset();
  });
});
