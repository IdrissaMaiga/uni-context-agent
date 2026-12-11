import { describe, expect, it } from 'vitest';
import { clientIp, createRateLimiter, parseRateLimit, rateLimitHeaders } from './rate-limit.ts';

// The limiter with a fixed clock: fixed windows aligned to the epoch, every window must admit a
// request, a refused request is not counted, and the header fields follow the IETF draft

const minuteAndDay = [
  { name: 'minute', limit: 3, windowSeconds: 60 },
  { name: 'day', limit: 5, windowSeconds: 86_400 }
];

function clock(start = Date.UTC(2026, 9, 19, 10, 0, 30)) {
  let at = start;
  return { now: () => at, advance: (seconds: number) => (at += seconds * 1000) };
}

describe('rate limiter', () => {
  it('admits up to the limit of the shortest window and refuses the next with Retry-After', () => {
    const time = clock();
    const limiter = createRateLimiter({ windows: minuteAndDay, now: time.now });
    for (let i = 0; i < 3; i++) expect(limiter.check('a').allowed).toBe(true);
    const refused = limiter.check('a');
    expect(refused.allowed).toBe(false);
    // 30 s into the minute: 30 s until the minute window has room again
    expect(refused.retryAfterSeconds).toBe(30);
    expect(refused.windows.map(state => state.remaining)).toEqual([0, 2]);
    // Another key has its own counters
    expect(limiter.check('b').allowed).toBe(true);
  });

  it('opens a new window at its boundary and keeps the day window counting', () => {
    const time = clock();
    const limiter = createRateLimiter({ windows: minuteAndDay, now: time.now });
    for (let i = 0; i < 3; i++) limiter.check('a');
    time.advance(30);
    expect(limiter.check('a').allowed).toBe(true);
    expect(limiter.check('a').allowed).toBe(true);
    const day = limiter.check('a');
    expect(day.allowed).toBe(false);
    // The day window is exhausted: retry at midnight UTC
    expect(day.retryAfterSeconds).toBe(14 * 3600 - 60);
  });

  it('does not count a refused request and counts a cost greater than one', () => {
    const time = clock();
    const limiter = createRateLimiter({ windows: [{ name: 'day', limit: 4, windowSeconds: 86_400 }], now: time.now });
    expect(limiter.check('global', 3).allowed).toBe(true);
    expect(limiter.check('global', 2).allowed).toBe(false);
    expect(limiter.peek('global').windows[0]!.remaining).toBe(1);
    expect(limiter.check('global', 1).allowed).toBe(true);
    limiter.reset();
    expect(limiter.peek('global').windows[0]!.remaining).toBe(4);
  });

  it('tells with a cost whether the next request would be admitted, without counting it', () => {
    const time = clock();
    const limiter = createRateLimiter({ windows: [{ name: 'hour', limit: 2, windowSeconds: 3_600 }], now: time.now });
    limiter.check('account');
    expect(limiter.peek('account', 1).allowed).toBe(true);
    limiter.check('account');
    // At the limit: a peek without a cost still admits, one with the cost of a request does not
    expect(limiter.peek('account').allowed).toBe(true);
    const next = limiter.peek('account', 1);
    expect(next.allowed).toBe(false);
    expect(next.retryAfterSeconds).toBeGreaterThan(0);
    expect(limiter.peek('account').windows[0]!.remaining).toBe(0);
  });

  // Audit round 2, D11: the keys of a day are bounded, and expired keys are swept a few at a time
  it('holds at most maxKeys keys and evicts the least recently counted one', () => {
    const time = clock();
    const limiter = createRateLimiter({ windows: minuteAndDay, now: time.now, maxKeys: 3 });
    limiter.check('a');
    limiter.check('b');
    limiter.check('c');
    // a is counted again, so b is now the least recently counted key
    limiter.check('a');
    limiter.check('d');
    expect(limiter.size()).toBe(3);
    expect(limiter.peek('b').windows[1]!.remaining).toBe(5);
    expect(limiter.peek('a').windows[1]!.remaining).toBe(3);
    for (let i = 0; i < 1000; i++) limiter.check(`k${i}`);
    expect(limiter.size()).toBe(3);
  });

  it('sweeps expired keys incrementally, without walking the whole map on one request', () => {
    const time = clock();
    const limiter = createRateLimiter({ windows: [{ name: 'minute', limit: 100, windowSeconds: 60 }], now: time.now, sweepStep: 2 });
    for (let i = 0; i < 10; i++) limiter.check(`old${i}`);
    expect(limiter.size()).toBe(10);
    time.advance(60);
    // Each counted request examines two keys
    limiter.check('fresh');
    expect(limiter.size()).toBeGreaterThanOrEqual(9);
    for (let i = 0; i < 10; i++) limiter.check('fresh');
    expect(limiter.size()).toBe(1);
  });

  it('prefers an expired key to a live one when the map is full', () => {
    const time = clock();
    const limiter = createRateLimiter({ windows: [{ name: 'minute', limit: 5, windowSeconds: 60 }], now: time.now, maxKeys: 2, sweepStep: 0 });
    limiter.check('a');
    time.advance(60);
    limiter.check('b');
    limiter.check('b');
    limiter.check('c');
    expect(limiter.size()).toBe(2);
    expect(limiter.peek('b').windows[0]!.remaining).toBe(3);
  });

  it('refuses invalid windows', () => {
    expect(() => createRateLimiter({ windows: [] })).toThrow();
    expect(() => createRateLimiter({ windows: [{ name: 'x', limit: -1, windowSeconds: 60 }] })).toThrow();
  });
});

describe('PUBLIC_RATE_LIMIT', () => {
  it('reads windows with their units', () => {
    expect(parseRateLimit('20/minute,500/day')).toEqual([
      { name: 'minute', limit: 20, windowSeconds: 60 },
      { name: 'day', limit: 500, windowSeconds: 86_400 }
    ]);
    expect(parseRateLimit(' 5 / s , 100/hours ')).toEqual([
      { name: 'second', limit: 5, windowSeconds: 1 },
      { name: 'hour', limit: 100, windowSeconds: 3600 }
    ]);
  });

  it('refuses what it cannot read', () => {
    for (const spec of ['', '20', '20/fortnight', 'many/minute', '1/min,2/minute']) expect(() => parseRateLimit(spec)).toThrow();
  });
});

describe('header fields', () => {
  it('names the policies and the remaining quota of each', () => {
    const time = clock();
    const limiter = createRateLimiter({ windows: minuteAndDay, now: time.now });
    const headers = rateLimitHeaders(limiter.check('a'));
    expect(headers).toEqual({ 'RateLimit-Policy': '"minute";q=3;w=60, "day";q=5;w=86400', RateLimit: '"minute";r=2;t=30, "day";r=4;t=50370' });
    limiter.check('a');
    limiter.check('a');
    expect(rateLimitHeaders(limiter.check('a'))['Retry-After']).toBe('30');
  });
});

describe('client address', () => {
  const headers = (values: Record<string, string>) => new Headers(values);

  it('trusts only the last hop of X-Forwarded-For, the one the proxy added', () => {
    expect(clientIp(headers({ 'x-forwarded-for': '198.51.100.1' }))).toBe('198.51.100.1');
    // A client that sends its own header cannot choose its key
    expect(clientIp(headers({ 'x-forwarded-for': '10.0.0.1, 198.51.100.1' }))).toBe('198.51.100.1');
    expect(clientIp(headers({}))).toBe('unknown');
  });

  it('keys IPv4-mapped addresses as IPv4 and IPv6 clients by their /64', () => {
    expect(clientIp(headers({ 'x-forwarded-for': '::ffff:198.51.100.9' }))).toBe('198.51.100.9');
    expect(clientIp(headers({ 'x-forwarded-for': '2001:db8:aa:bb:1:2:3:4' }))).toBe('2001:db8:aa:bb::/64');
    expect(clientIp(headers({ 'x-forwarded-for': '2001:db8:aa:bb::99' }))).toBe('2001:db8:aa:bb::/64');
  });
});
