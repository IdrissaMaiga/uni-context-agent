import type { IngestionStatus } from '@rag/db';
import { OPENROUTER_URL } from '@rag/shared';

// GET /api/health (architecture.md, Section 11): the database, the index generation (the active
// chunk configuration and BM25 generation in the database against the generation each retrieval
// service has loaded, the chat's and the public API's), the session store, the provider (OpenRouter
// reachability, probed at most once a minute), the fetcher's last finished run, and warnings such
// as uncalibrated evidence thresholds. Only the database decides the overall status; the other
// parts are information. Every probe is injected and runs under a timeout, and no error text
// leaves the server: it may hold the connection string. An anonymous caller from outside gets the
// status alone; the full report is for administrators and for callers on the server itself
// (audit round 2, D16 and items 20 and 24).

export const PROBE_TIMEOUT_MS = 3000;
export const PROVIDER_PROBE_TTL_MS = 60_000;
export interface IndexState {
  chunkConfiguration: string;
  generation: number;
}

export interface FetcherRun {
  status: IngestionStatus;
  startedAt: Date | null;
  finishedAt: Date | null;
}

// The BM25 generation each retrieval service holds in memory; null while it has loaded none
export interface LoadedGenerations {
  chat: number | null;
  publicApi: number | null;
}

export interface HealthProbes {
  database(): Promise<unknown>;
  // The active chunk configuration and BM25 generation; null without an active configuration
  index(): Promise<IndexState | null>;
  loadedGenerations(): LoadedGenerations;
  // Room for other stores beside the Neptun links
  sessionStore(): { neptunLinks: number; personalTexts: number; profileFacts: number };
  // Null when no OPENROUTER_API_KEY is configured: the probe is skipped
  provider: (() => Promise<ProviderProbe>) | null;
  // The latest fetch job that has finished (succeeded or failed); null when none has
  fetcher(): Promise<FetcherRun | null>;
  // Conditions that do not stop the service but must be seen, such as uncalibrated thresholds
  warnings?(): Promise<string[]>;
}

export type IndexStatus = 'ok' | 'stale' | 'not_loaded' | 'not_built' | 'not_configured' | 'unknown';

export interface HealthReport {
  status: 'ok' | 'unavailable';
  database: { status: 'ok'; latencyMs: number } | { status: 'unavailable' };
  index: {
    status: IndexStatus;
    chunkConfiguration: string | null;
    generation: number | null;
    // The generation the report compares: a stale one if any service holds one, else any loaded one
    loadedGeneration: number | null;
    loadedBy: LoadedGenerations;
    matches: boolean;
  };
  sessionStore: { neptunLinks: number; personalTexts: number; profileFacts: number };
  provider: { status: 'reachable'; latencyMs: number; httpStatus: number; checkedAt: string } | { status: 'unreachable'; checkedAt: string } | { status: 'not_configured' };
  fetcher: { status: IngestionStatus; startedAt: string | null; finishedAt: string | null } | null;
  warnings: string[];
}

// What an anonymous caller from outside sees
export interface PublicHealthReport {
  status: HealthReport['status'];
}

type Probed<T> = { ok: true; value: T; latencyMs: number } | { ok: false };

async function probe<T>(run: () => Promise<T>, timeoutMs: number): Promise<Probed<T>> {
  const started = performance.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('probe timeout')), timeoutMs);
    });
    const value = await Promise.race([run(), timeout]);
    return { ok: true, value, latencyMs: Math.round(performance.now() - started) };
  } catch {
    return { ok: false };
  } finally {
    clearTimeout(timer);
  }
}

const noneLoaded: LoadedGenerations = { chat: null, publicApi: null };

export function indexReport(probed: Probed<IndexState | null>, loadedBy: LoadedGenerations = noneLoaded): HealthReport['index'] {
  const loaded = [loadedBy.chat, loadedBy.publicApi].filter((value): value is number => value !== null);
  if (!probed.ok) return { status: 'unknown', chunkConfiguration: null, generation: null, loadedGeneration: loaded[0] ?? null, loadedBy, matches: false };
  if (!probed.value) return { status: 'not_configured', chunkConfiguration: null, generation: null, loadedGeneration: loaded[0] ?? null, loadedBy, matches: false };
  const { chunkConfiguration, generation } = probed.value;
  const stale = loaded.find(value => value !== generation);
  const loadedGeneration = stale ?? loaded[0] ?? null;
  const matches = loaded.length > 0 && stale === undefined;
  const status: IndexStatus = matches ? 'ok' : generation < 1 ? 'not_built' : loaded.length === 0 ? 'not_loaded' : 'stale';
  return { status, chunkConfiguration, generation, loadedGeneration, loadedBy, matches };
}

const iso = (date: Date | null) => (date ? date.toISOString() : null);

export async function checkHealth(probes: HealthProbes, timeoutMs = PROBE_TIMEOUT_MS, now: () => Date = () => new Date()): Promise<HealthReport> {
  const checkedAt = now().toISOString();
  const [database, index, provider, fetcher, warnings] = await Promise.all([
    probe(() => probes.database(), timeoutMs),
    probe(() => probes.index(), timeoutMs),
    probes.provider ? probe(probes.provider, timeoutMs) : null,
    probe(() => probes.fetcher(), timeoutMs),
    probes.warnings ? probe(probes.warnings, timeoutMs) : null
  ]);
  return {
    status: database.ok ? 'ok' : 'unavailable',
    database: database.ok ? { status: 'ok', latencyMs: database.latencyMs } : { status: 'unavailable' },
    index: indexReport(index, probes.loadedGenerations()),
    sessionStore: probes.sessionStore(),
    provider:
      provider === null
        ? { status: 'not_configured' }
        : provider.ok
          ? { status: 'reachable', latencyMs: provider.value.latencyMs ?? provider.latencyMs, httpStatus: provider.value.httpStatus, checkedAt: provider.value.checkedAt?.toISOString() ?? checkedAt }
          : { status: 'unreachable', checkedAt },
    fetcher: fetcher.ok && fetcher.value ? { status: fetcher.value.status, startedAt: iso(fetcher.value.startedAt), finishedAt: iso(fetcher.value.finishedAt) } : null,
    warnings: warnings === null ? [] : warnings.ok ? warnings.value : ['the warnings could not be read']
  };
}

export function publicHealth(report: HealthReport): PublicHealthReport {
  return { status: report.status };
}

// The models list of the configured OpenRouter base URL (the public endpoint that needs no key)
export function providerModelsUrl(baseUrl: string | undefined): string {
  return `${(baseUrl || OPENROUTER_URL).replace(/\/+$/, '')}/models`;
}

// A GET with no key and no body; any HTTP answer within the timeout counts as reachable
export async function probeProvider(url: string, timeoutMs = PROBE_TIMEOUT_MS, fetchImpl: typeof fetch = fetch): Promise<{ httpStatus: number }> {
  const response = await fetchImpl(url, { method: 'GET', headers: { accept: 'application/json' }, signal: AbortSignal.timeout(timeoutMs) });
  await response.body?.cancel();
  return { httpStatus: response.status };
}

export interface ProviderProbe {
  httpStatus: number;
  // Set by a cached probe: when it ran and how long it took
  latencyMs?: number;
  checkedAt?: Date;
}

// The provider probe with its outcome, success or failure, kept for a while: the health route then
// makes at most one outbound request a minute however often it is called, and concurrent callers
// share the one request in flight
export function cachedProbe(run: () => Promise<{ httpStatus: number }>, ttlMs = PROVIDER_PROBE_TTL_MS, now: () => number = Date.now): () => Promise<ProviderProbe> {
  let entry: { at: number; result: Promise<ProviderProbe> } | undefined;
  return () => {
    const at = now();
    if (!entry || at - entry.at >= ttlMs) {
      const started = performance.now();
      const result = run().then(value => ({ httpStatus: value.httpStatus, latencyMs: Math.round(performance.now() - started), checkedAt: new Date(at) }));
      // A failure is kept as well; the caught copy keeps an unobserved rejection out of the log
      result.catch(() => undefined);
      entry = { at, result };
    }
    return entry.result;
  };
}

// The address of a caller on the server itself: loopback, or a private network address, which only
// a request that did not pass the server's Caddy can carry (Caddy writes the client's public
// address as the last X-Forwarded-For entry; a direct request to the container's port comes from
// the host through the bridge network). Such a caller may read the full report.
export function isLocalAddress(address: string): boolean {
  const value = address.toLowerCase();
  // clientIp keys an IPv6 address by its /64, so the loopback ::1 arrives as the network ::/64
  if (value === '::1' || value === '0:0:0:0::/64' || value === 'localhost') return true;
  const v4 = /^(\d+)\.(\d+)\.\d+\.\d+$/u.exec(value);
  if (v4) {
    const a = Number(v4[1]);
    const b = Number(v4[2]);
    return a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
  }
  // IPv6 unique local (fc00::/7) is keyed by its /64 network by clientIp
  return /^f[cd][0-9a-f]{2}:/u.test(value);
}
