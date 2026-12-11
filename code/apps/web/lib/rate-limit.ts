// Request limits (architecture.md, Sections 6.6 and 9). A limiter holds one or more fixed windows
// (such as 20 a minute and 500 a day) per key, in the memory of the one application process
// (Section 11: a single replica). A request is admitted only when every window has room for its
// cost, and only an admitted request is counted. The decision carries what the RateLimit-Policy and
// RateLimit header fields of the IETF HTTP API working group draft announce, and Retry-After when
// the request is refused. The public API applies it now; login, registration and the chat can
// apply the same module with their own windows and keys.

export interface RateWindow {
  // The policy name in the header fields, such as "minute"
  name: string;
  limit: number;
  windowSeconds: number;
}

export interface WindowState {
  window: RateWindow;
  // Left in the current window after this request
  remaining: number;
  // Seconds until the current window ends
  resetSeconds: number;
}

export interface RateDecision {
  allowed: boolean;
  windows: WindowState[];
  // Seconds until every exhausted window has room again; set when refused
  retryAfterSeconds?: number;
}

export interface RateLimiter {
  // Counts the request under the key when every window admits it
  check(key: string, cost?: number): RateDecision;
  // The state of the key without counting a request; with a cost, whether a request of that cost
  // would be admitted now (a gate that counts only failures asks with a cost of 1)
  peek(key: string, cost?: number): RateDecision;
  // Forgets every key (tests, and a configuration change)
  reset(): void;
  // The number of keys held (tests and the health report)
  size(): number;
  readonly windows: readonly RateWindow[];
}

export interface RateLimiterOptions {
  windows: readonly RateWindow[];
  // Milliseconds since the epoch
  now?: () => number;
  // The most keys held at once (50,000 by default). A new key beyond it first sweeps the expired
  // keys it meets and then evicts the least recently counted key, so the memory is bounded however
  // many addresses or accounts appear in a day
  maxKeys?: number;
  // Keys examined for expiry on each counted request (an incremental sweep, 16 by default)
  sweepStep?: number;
}

interface Counter {
  // Start of the window, in whole windows since the epoch
  slot: number;
  used: number;
}

export function createRateLimiter(options: RateLimiterOptions): RateLimiter {
  const windows = [...options.windows];
  if (windows.length === 0) throw new Error('a rate limiter needs at least one window');
  for (const window of windows) {
    if (!Number.isInteger(window.limit) || window.limit < 0 || !Number.isInteger(window.windowSeconds) || window.windowSeconds < 1) {
      throw new Error(`invalid rate window ${window.name}`);
    }
  }
  const now = options.now ?? Date.now;
  const maxKeys = options.maxKeys ?? 50_000;
  const sweepStep = options.sweepStep ?? 16;
  if (!Number.isInteger(maxKeys) || maxKeys < 1 || !Number.isInteger(sweepStep) || sweepStep < 0) throw new Error('invalid rate limiter bounds');
  // Insertion order is the order of the last count: a counted key is deleted and set again, so the
  // first key of the map is the least recently counted one
  const counters = new Map<string, Counter[]>();
  // Where the incremental sweep goes on; restarted when it reaches the end of the map
  let cursor: Iterator<[string, Counter[]]> | undefined;

  // Windows are aligned to the epoch (a day window ends at midnight UTC), so every key of one
  // limiter shares the same boundaries and a counter of a past slot is simply stale
  const slotOf = (window: RateWindow, at: number) => Math.floor(at / 1000 / window.windowSeconds);
  const resetOf = (window: RateWindow, at: number) => Math.max(1, Math.ceil((slotOf(window, at) + 1) * window.windowSeconds - at / 1000));
  const expired = (stored: Counter[], at: number) => stored.every((counter, i) => counter.slot !== slotOf(windows[i]!, at));

  function current(key: string, at: number): number[] {
    const stored = counters.get(key);
    return windows.map((window, i) => {
      const counter = stored?.[i];
      return counter && counter.slot === slotOf(window, at) ? counter.used : 0;
    });
  }

  // Examines the next few keys and drops the expired ones; a bounded amount of work per request,
  // never a walk over the whole map
  function sweep(at: number, steps: number) {
    for (let i = 0; i < steps && counters.size > 0; i++) {
      cursor ??= counters.entries();
      const next = cursor.next();
      if (next.done) {
        cursor = undefined;
        continue;
      }
      const [key, stored] = next.value;
      if (expired(stored, at)) counters.delete(key);
    }
  }

  function store(key: string, value: Counter[], at: number) {
    const known = counters.delete(key);
    if (!known && counters.size >= maxKeys) {
      sweep(at, Math.max(sweepStep, 64));
      if (counters.size >= maxKeys) {
        const oldest = counters.keys().next();
        if (!oldest.done) counters.delete(oldest.value);
      }
    }
    counters.set(key, value);
  }

  function decide(key: string, cost: number, count: boolean): RateDecision {
    const at = now();
    const used = current(key, at);
    const exhausted = windows.filter((window, i) => used[i]! + cost > window.limit);
    const allowed = exhausted.length === 0;
    if (allowed && count && cost > 0) {
      store(
        key,
        windows.map((window, i) => ({ slot: slotOf(window, at), used: used[i]! + cost })),
        at
      );
      sweep(at, sweepStep);
    }
    const spent = allowed && count ? cost : 0;
    const states = windows.map((window, i) => ({ window, remaining: Math.max(0, window.limit - used[i]! - spent), resetSeconds: resetOf(window, at) }));
    return allowed ? { allowed, windows: states } : { allowed, windows: states, retryAfterSeconds: Math.max(...exhausted.map(window => resetOf(window, at))) };
  }

  return {
    windows,
    check: (key, cost = 1) => decide(key, cost, true),
    peek: (key, cost = 0) => decide(key, cost, false),
    reset: () => {
      counters.clear();
      cursor = undefined;
    },
    size: () => counters.size
  };
}

const UNITS: Record<string, number> = {
  s: 1,
  sec: 1,
  second: 1,
  m: 60,
  min: 60,
  minute: 60,
  h: 3600,
  hour: 3600,
  d: 86_400,
  day: 86_400
};
const UNIT_NAMES: Record<number, string> = { 1: 'second', 60: 'minute', 3600: 'hour', 86_400: 'day' };

// Windows from a specification such as "20/minute,500/day" (PUBLIC_RATE_LIMIT of Section 11).
// Units: second, minute, hour, day (or s, min, h, d); a plural s is accepted.
export function parseRateLimit(spec: string): RateWindow[] {
  const windows = spec
    .split(',')
    .map(part => part.trim())
    .filter(Boolean)
    .map(part => {
      const match = /^(\d+)\s*\/\s*([a-z]+?)s?$/iu.exec(part);
      const seconds = match ? UNITS[match[2]!.toLowerCase()] : undefined;
      if (!match || seconds === undefined) throw new Error(`"${part}" is not a rate limit such as 20/minute`);
      return { name: UNIT_NAMES[seconds]!, limit: Number(match[1]), windowSeconds: seconds };
    });
  if (windows.length === 0) throw new Error('the rate limit specification is empty');
  if (new Set(windows.map(window => window.name)).size !== windows.length) throw new Error('a rate limit names one window twice');
  return windows;
}

// The header fields of a decision: RateLimit-Policy names every policy with its quota (q) and window
// (w); RateLimit gives the remaining quota (r) and the seconds to its reset (t) of each policy;
// Retry-After is set when the request is refused
export function rateLimitHeaders(decision: RateDecision): Record<string, string> {
  const headers: Record<string, string> = {
    'RateLimit-Policy': decision.windows.map(({ window }) => `"${window.name}";q=${window.limit};w=${window.windowSeconds}`).join(', '),
    RateLimit: decision.windows.map(({ window, remaining, resetSeconds }) => `"${window.name}";r=${remaining};t=${resetSeconds}`).join(', ')
  };
  if (!decision.allowed && decision.retryAfterSeconds !== undefined) headers['Retry-After'] = String(decision.retryAfterSeconds);
  return headers;
}

// The client address of a request behind the server's Caddy (Section 11). Caddy trusts no earlier
// proxy, so it writes the address of the connection it accepted into X-Forwarded-For, and any
// value a client sent itself would stand before it. Only the last entry, the hop Caddy added, is
// trusted; Next.js sets the header to the socket address only when it is absent (direct access).
export function clientIp(headers: Headers): string {
  const forwarded = headers.get('x-forwarded-for');
  const last = forwarded
    ?.split(',')
    .map(part => part.trim())
    .filter(Boolean)
    .at(-1);
  return normaliseIp(last ?? headers.get('x-real-ip') ?? 'unknown');
}

// One key per address: an IPv4 address mapped into IPv6 is the IPv4 address, and an IPv6 client
// is keyed by its /64 network, the block one subscriber usually holds
function normaliseIp(value: string): string {
  const address = value.replace(/^\[|\](:\d+)?$/gu, '').toLowerCase();
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/u.exec(address);
  if (mapped) return mapped[1]!;
  if (!address.includes(':')) return address.replace(/:\d+$/u, '');
  const expanded = expandIpv6(address);
  return expanded ? `${expanded.slice(0, 4).join(':')}::/64` : address;
}

function expandIpv6(address: string): string[] | null {
  const [head, tail, ...rest] = address.split('::');
  if (rest.length > 0) return null;
  const left = head ? head.split(':') : [];
  const right = tail !== undefined && tail !== '' ? tail.split(':') : [];
  const missing = 8 - left.length - right.length;
  if (missing < 0 || (tail === undefined && missing !== 0)) return null;
  const groups = [...left, ...Array<string>(tail === undefined ? 0 : missing).fill('0'), ...right];
  return groups.length === 8 && groups.every(group => /^[0-9a-f]{1,4}$/u.test(group)) ? groups.map(group => group.replace(/^0+(?=.)/u, '')) : null;
}
