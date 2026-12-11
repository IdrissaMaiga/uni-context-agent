import { describe, expect, it } from 'vitest';
import { checkCsrf, newCsrfToken, requestHost, sameOrigin, tokensMatch } from './csrf.ts';

describe('CSRF double submit', () => {
  it('makes unpredictable tokens', () => {
    const token = newCsrfToken();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(newCsrfToken()).not.toBe(token);
  });

  it('needs the submitted copy to equal the cookie', () => {
    expect(tokensMatch('abc', 'abc')).toBe(true);
    expect(tokensMatch('abc', 'abd')).toBe(false);
    expect(tokensMatch('abc', 'abcd')).toBe(false);
    expect(tokensMatch(undefined, 'abc')).toBe(false);
    expect(tokensMatch('abc', null)).toBe(false);
    expect(tokensMatch('', '')).toBe(false);
  });

  it('needs an Origin header of the same host', () => {
    expect(sameOrigin('https://assistant.example.hu', 'assistant.example.hu')).toBe(true);
    expect(sameOrigin('http://localhost:3000', 'localhost:3000')).toBe(true);
    expect(sameOrigin('https://evil.example', 'assistant.example.hu')).toBe(false);
    expect(sameOrigin('http://localhost:3001', 'localhost:3000')).toBe(false);
    expect(sameOrigin(null, 'assistant.example.hu')).toBe(false);
    expect(sameOrigin('null', 'assistant.example.hu')).toBe(false);
  });

  it('combines both checks', () => {
    const ok = { cookie: 't', submitted: 't', origin: 'https://a.hu', host: 'a.hu' };
    expect(checkCsrf(ok)).toBe(true);
    expect(checkCsrf({ ...ok, submitted: 'u' })).toBe(false);
    expect(checkCsrf({ ...ok, origin: 'https://b.hu' })).toBe(false);
  });

  it('takes the host from the reverse proxy when it forwards one', () => {
    expect(requestHost(new Headers({ host: 'app:3000', 'x-forwarded-host': 'assistant.example.hu, other' }))).toBe('assistant.example.hu');
    expect(requestHost(new Headers({ host: 'localhost:3000' }))).toBe('localhost:3000');
  });
});
