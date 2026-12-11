import { describe, expect, it } from 'vitest';
import {
  BODY_LIMITS,
  bodyLimitFor,
  bodySizeRefusal,
  BodyTooLargeError,
  checkNeptunLinkAttempt,
  createRequestLimits,
  limitedChat,
  limitedForm,
  LOGIN_WINDOWS,
  NEPTUN_CODE_WINDOWS,
  proxyLimit,
  readLimitedJson,
  readLimitedText,
  REGISTER_WINDOWS
} from './request-limits.ts';

describe('request limits of the student routes', () => {
  it('refuses the eleventh login attempt of one address in a minute and lets another address in', () => {
    let clock = Date.UTC(2026, 9, 19, 20, 0, 0);
    const limits = createRequestLimits(() => clock);
    for (let i = 0; i < LOGIN_WINDOWS[0].limit; i++) expect(limits.login.check('203.0.113.7').allowed).toBe(true);
    expect(limits.login.check('203.0.113.7').allowed).toBe(false);
    expect(limits.login.check('203.0.113.8').allowed).toBe(true);
    clock += 61_000;
    expect(limits.login.check('203.0.113.7').allowed).toBe(true);
  });

  it('allows five registrations an hour from one address', () => {
    const limits = createRequestLimits(() => Date.UTC(2026, 9, 19, 20, 0, 0));
    for (let i = 0; i < REGISTER_WINDOWS[0].limit; i++) expect(limits.register.check('198.51.100.1').allowed).toBe(true);
    expect(limits.register.check('198.51.100.1').allowed).toBe(false);
  });

  it('sends a refused form back to its page and a script a problem, both with Retry-After', () => {
    const limits = createRequestLimits(() => Date.UTC(2026, 9, 19, 20, 0, 0));
    for (let i = 0; i < 10; i++) limits.login.check('a');
    const decision = limits.login.check('a');
    const form = limitedForm(decision, '/login', false);
    expect(form.status).toBe(303);
    expect(form.headers.get('location')).toBe('/login?error=limited');
    expect(form.headers.get('retry-after')).toBeTruthy();
    const json = limitedForm(decision, '/login', true);
    expect(json.status).toBe(429);
    expect(json.headers.get('content-type')).toContain('application/problem+json');
  });

  it('answers a refused question with 429 and the limit headers', () => {
    const limits = createRequestLimits(() => Date.UTC(2026, 9, 19, 20, 0, 0));
    for (let i = 0; i < 10; i++) limits.chat.check('user-1');
    const response = limitedChat(limits.chat.check('user-1'));
    expect(response.status).toBe(429);
    expect(response.headers.get('ratelimit-policy')).toContain('"minute";q=10;w=60');
    expect(response.headers.get('retry-after')).toBeTruthy();
  });
});

describe('per-account limits (audit round 2, item 17 and D10)', () => {
  it('counts only the mutating requests of a signed-in account', () => {
    const limits = createRequestLimits(() => Date.UTC(2026, 9, 19, 20, 0, 0));
    expect(proxyLimit({ method: 'GET', pathname: '/api/profile', userId: 'u1', ip: '1.2.3.4' }, limits)).toBeNull();
    expect(proxyLimit({ method: 'POST', pathname: '/api/auth/login', userId: null, ip: '1.2.3.4' }, limits)).toBeNull();
    expect(limits.user.size()).toBe(0);
    expect(proxyLimit({ method: 'DELETE', pathname: '/api/conversations/1', userId: 'u1', ip: '1.2.3.4' }, limits)).toBeNull();
    expect(limits.user.peek('user:u1').windows[0]!.remaining).toBe(59);
  });

  it('limits the Neptun link per address across accounts', () => {
    const limits = createRequestLimits(() => Date.UTC(2026, 9, 19, 20, 0, 0));
    let refused = null;
    for (let i = 0; i < 61 && !refused; i++) refused = proxyLimit({ method: 'POST', pathname: '/api/profile/modules/neptun/link', userId: `u${i}`, ip: '203.0.113.9' }, limits);
    expect(refused?.status).toBe(429);
    expect(limits.neptunLinkIp.peek('ip:203.0.113.9').allowed).toBe(true);
  });

  it('limits the attempts at one Neptun code whatever its case', () => {
    const limits = createRequestLimits(() => Date.UTC(2026, 9, 19, 20, 0, 0));
    for (let i = 0; i < NEPTUN_CODE_WINDOWS[0].limit; i++) expect(checkNeptunLinkAttempt(i % 2 ? 'abc123' : ' ABC123 ', limits)).toBeNull();
    expect(checkNeptunLinkAttempt('Abc123', limits)?.status).toBe(429);
    expect(checkNeptunLinkAttempt('XYZ789', limits)).toBeNull();
  });
});

describe('request body caps (audit round 2, D22)', () => {
  it('gives each route family its cap', () => {
    expect(bodyLimitFor('/api/auth/login')).toBe(BODY_LIMITS.auth);
    expect(bodyLimitFor('/api/chat')).toBe(BODY_LIMITS.chat);
    expect(bodyLimitFor('/api/admin/sources/1')).toBe(BODY_LIMITS.admin);
    expect(bodyLimitFor('/api/admin/documents/1/versions')).toBe(BODY_LIMITS.upload);
    expect(bodyLimitFor('/api/mcp')).toBe(BODY_LIMITS.mcp);
    expect(bodyLimitFor('/api/profile')).toBe(BODY_LIMITS.default);
  });

  it('refuses a declared length above the cap, a length that is not a number and a chunked API body', () => {
    const at = (method: string, pathname: string, headers: Record<string, string>) => bodySizeRefusal({ method, pathname, headers: new Headers(headers) });
    expect(at('POST', '/api/chat', { 'content-length': String(BODY_LIMITS.chat) })).toBeNull();
    expect(at('POST', '/api/chat', { 'content-length': String(BODY_LIMITS.chat + 1) })?.status).toBe(413);
    expect(at('PATCH', '/api/profile', { 'content-length': '1e9' })?.status).toBe(400);
    expect(at('POST', '/api/profile', { 'transfer-encoding': 'chunked' })?.status).toBe(411);
    expect(at('GET', '/api/profile', { 'content-length': '999999999' })).toBeNull();
    expect(at('POST', '/api/profile', {})).toBeNull();
  });

  it('reads a body up to the cap and stops at the first byte beyond it, declared or not', async () => {
    const post = (body: BodyInit, headers: Record<string, string> = {}) => new Request('http://localhost/api/profile', { method: 'POST', body, headers, duplex: 'half' } as RequestInit);
    expect(await readLimitedText(post('hello'), 5)).toBe('hello');
    await expect(readLimitedText(post('hello!'), 5)).rejects.toBeInstanceOf(BodyTooLargeError);
    let pulled = 0;
    const endless = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled++;
        controller.enqueue(new Uint8Array(1024));
      }
    });
    await expect(readLimitedText(post(endless), 4096)).rejects.toBeInstanceOf(BodyTooLargeError);
    expect(pulled).toBeLessThan(10);
    expect(await readLimitedJson(post('{"a":1}'))).toEqual({ a: 1 });
    expect(await readLimitedJson(post('not json'))).toBeNull();
  });
});
