import { createHash, randomUUID } from 'node:crypto';
import * as cheerio from 'cheerio';
import type { Db, DocumentType, Language, Prisma, ReviewPolicy } from '@rag/db';
import { decodeHtml } from '../parsers/index.ts';
import { writeDocumentGuarded } from './documents.ts';
import { writeOriginal } from './files.ts';
import { enqueueJob, hasOpenJob } from './jobs.ts';
import { parseRobots, robotsAllows, type RobotsRules } from './robots.ts';
import { fetchTransport, pinnedTransport, type Transport } from './transport.ts';
import { FETCHER_ACTOR, type Client } from './types.ts';
import { assertFetchable, dnsResolver, hostAllowed, type Resolver } from './url-guard.ts';

// The fetcher (architecture.md, Section 5.1) for page, file and listing sources. It sends
// conditional requests with the stored validators, hashes the body, records unchanged or creates
// the next document version on the data volume with a changed event, marks a document that
// answers 404 twice in a row missing and never deletes anything. It identifies itself with a user
// agent and a contact address, honours robots.txt, waits at least one second between requests to
// one host, checks every URL and every redirect against the guard and connects to the address the
// guard checked. Every request has a deadline and a size cap that hold while the body streams.
//
// A listing source is a page whose links lead to documents. The fetcher reads its links, keeps
// those that match the include rule (a path prefix and the file types), and compares them with the
// documents of the source: a gained link becomes a document under review (or served at once under
// the `auto` policy), a document the listing no longer links becomes missing (still served, flagged
// on the admin page), and every linked document is fetched and gets a new version when its content
// changed. The new versions are parsed, chunked, embedded and indexed by one job with the trigger
// `discovery`, so a listing check that changes ten documents builds the index once.
//
// The fetcher writes a Document under its version (documents.ts), so an exclusion or a lock that an
// administrator commits meanwhile is never overwritten, and each change is written in one
// transaction with its RegistryEvent. The check of a source is recorded only while the source still
// has the address that was fetched.

export { PRODUCT_TOKEN, userAgentFor } from '@rag/shared/url-guard';
import { PRODUCT_TOKEN, userAgentFor } from '@rag/shared/url-guard';
export const MAX_REDIRECTS = 5;
export const DEFAULT_MIN_INTERVAL_MS = 1000;
export const MAX_BODY_BYTES = 64 * 1024 * 1024;
// A whole request, redirects and body included; a stalled host fails the check instead of holding
// the single worker loop (and the stale-job check that runs in it)
export const DEFAULT_TIMEOUT_MS = 60_000;
// RFC 9309: a robots.txt may be cached for a day; an unreachable one disallows the host for the run
export const ROBOTS_TTL_MS = 24 * 60 * 60 * 1000;
export const MAX_ROBOTS_BYTES = 512 * 1024;
export const MAX_LISTING_LINKS = 200;
// How long an unserved newest version waits after a failed build, and between two parses (and so
// OCR runs), before an unchanged answer of its source queues it again
export const RETRY_COOL_DOWN_MS = 24 * 60 * 60 * 1000;
// The file types an include rule names; `html` covers pages (no extension, .html, .htm, .php, .asp, .aspx)
export const LISTING_FILE_TYPES = ['pdf', 'docx', 'xlsx', 'html'] as const;
export type ListingFileType = (typeof LISTING_FILE_TYPES)[number];


export interface FetcherOptions {
  allowedHosts: readonly string[];
  filesDir: string;
  // Injected in tests: a scripted site (fetch) or a transport that sees the pinned address
  fetch?: typeof fetch;
  transport?: Transport;
  resolve?: Resolver;
  contact?: string | undefined;
  minIntervalMs?: number;
  now?: () => Date;
  sleep?: (ms: number) => Promise<void>;
  timeoutMs?: number;
  maxBodyBytes?: number;
  robotsTtlMs?: number;
}

export interface ListingCounts {
  links: number;
  gained: number;
  changed: number;
  unchanged: number;
  lost: number;
  restored: number;
  failed: number;
  // More links matched than the fetcher follows in one check
  truncated: boolean;
}

export type FetchOutcome =
  | { outcome: 'unchanged'; status: number; documentId: string | null }
  | { outcome: 'changed'; status: number; documentId: string; versionId: string; version: number; documentCreated: boolean }
  | { outcome: 'not_found'; status: 404; documentId: string | null }
  | { outcome: 'missing'; status: 404; documentId: string }
  | { outcome: 'failed'; status: number | null; error: string }
  | ({ outcome: 'listing'; status: number; versions: Array<{ documentId: string; versionId: string }>; jobId: string | null } & ListingCounts);

export interface FetchedResponse {
  // Status and headers of the final answer; its body is already read into `bytes`
  response: Response;
  url: string;
  redirects: number;
  bytes: Uint8Array;
}

export interface Fetcher {
  // One guarded, rate-limited request with redirects followed one by one, read within the deadline and the size cap
  request(url: string, headers?: Record<string, string>): Promise<FetchedResponse>;
  fetchSource(db: Db, sourceId: string): Promise<FetchOutcome>;
  // The HTTP requests this fetcher has sent so far, every redirect hop and robots.txt load included,
  // so that a request budget (discovery's) counts what reached the hosts
  requestsSent?(): number;
}

// The MIME type kept on the version: the type in lower case and, when the answer names one, its
// charset, which the HTML parser needs to decode a page that declares ISO-8859-2 or windows-1250 in
// the header alone (Section 5.2); other parameters are dropped
export function storedMimeType(contentType: string | null): string {
  const [type, ...parameters] = (contentType ?? '').split(';');
  const base = type?.trim().toLowerCase() || 'application/octet-stream';
  const charset = parameters.map(parameter => /^\s*charset\s*=\s*["']?([\w.:-]+)["']?\s*$/iu.exec(parameter)?.[1]).find(Boolean);
  return charset ? `${base}; charset=${charset.toLowerCase()}` : base;
}

const PAGE_EXTENSIONS = new Set(['', 'html', 'htm', 'php', 'asp', 'aspx']);

function extensionOfPath(pathname: string): string {
  const segment = pathname.split('/').pop() ?? '';
  const dot = segment.lastIndexOf('.');
  return dot > 0 ? segment.slice(dot + 1).toLowerCase() : '';
}

export interface IncludeRule {
  // A path prefix ("/sites/default/files/") or an address prefix ("https://uni-obuda.hu/docs/")
  prefix: string | null;
  // Empty: every type
  types: readonly string[];
}

// The links of a listing page that the include rule keeps, resolved against the page, without
// fragments, on the allowed hosts, sorted and without duplicates; at most MAX_LISTING_LINKS
export function listingLinks(html: string, pageUrl: string, rule: IncludeRule, allowedHosts: readonly string[], max: number = MAX_LISTING_LINKS): { links: string[]; truncated: boolean } {
  const $ = cheerio.load(html);
  const page = new URL(pageUrl);
  page.hash = '';
  const found = new Set<string>();
  $('a[href]').each((_index, element) => {
    const href = $(element).attr('href')?.trim();
    if (!href) return;
    let url: URL;
    try {
      url = new URL(href, page);
    } catch {
      return;
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return;
    if (url.username || url.password) return;
    url.hash = '';
    if (url.href === page.href) return;
    if (!hostAllowed(url.hostname, allowedHosts)) return;
    if (rule.prefix) {
      const matches = /^https?:\/\//iu.test(rule.prefix) ? url.href.startsWith(rule.prefix) : url.pathname.startsWith(rule.prefix);
      if (!matches) return;
    }
    if (rule.types.length > 0) {
      const extension = extensionOfPath(url.pathname);
      const type = PAGE_EXTENSIONS.has(extension) ? 'html' : extension;
      if (!rule.types.includes(type)) return;
    }
    found.add(url.href);
  });
  const links = [...found].sort();
  return { links: links.slice(0, max), truncated: links.length > max };
}

const sha256 = (data: Uint8Array) => createHash('sha256').update(data).digest('hex');
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const ALLOW_ALL: RobotsRules = { groups: [] };
const DISALLOW_ALL: RobotsRules = { groups: [{ agents: ['*'], allow: [], disallow: ['/'] }] };

export class FetchTimeoutError extends Error {}
export class BodyTooLargeError extends Error {}

interface RobotsEntry {
  rules: RobotsRules;
  // Why the host is disallowed for this run, when robots.txt could not be read
  reason?: string;
  // An unreachable robots.txt is not cached beyond the run
  cacheable: boolean;
}

// One check of a source: the robots.txt answers it has read, including the failed ones
interface Run {
  robots: Map<string, RobotsEntry>;
}

const newRun = (): Run => ({ robots: new Map() });

// A promise that loses to the deadline
function raced<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    if (signal.aborted) {
      promise.catch(() => undefined);
      reject(signal.reason);
      return;
    }
    const onAbort = () => reject(signal.reason);
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      value => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      error => {
        signal.removeEventListener('abort', onAbort);
        reject(error);
      }
    );
  });
}

// Reads a body up to the cap, chunk by chunk, so an answer without Content-Length (or with a false
// one) is never read whole into memory
async function readBody(response: Response, max: number, signal: AbortSignal, url: string): Promise<Uint8Array> {
  const declared = Number(response.headers.get('content-length') ?? Number.NaN);
  if (Number.isFinite(declared) && declared > max) {
    await response.body?.cancel().catch(() => undefined);
    throw new BodyTooLargeError(`${url}: body of ${declared} bytes exceeds the limit of ${max}`);
  }
  if (!response.body) return new Uint8Array(0);
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await raced(reader.read(), signal);
      if (done) break;
      total += value.byteLength;
      if (total > max) throw new BodyTooLargeError(`${url}: body exceeds the limit of ${max} bytes`);
      chunks.push(value);
    }
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    throw error;
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

async function discard(response: Response): Promise<void> {
  await response.body?.cancel().catch(() => undefined);
}

export function createFetcher(options: FetcherOptions): Fetcher {
  const transport = options.transport ?? (options.fetch ? fetchTransport(options.fetch) : pinnedTransport);
  const resolve = options.resolve ?? dnsResolver;
  const now = options.now ?? (() => new Date());
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>(done => setTimeout(done, ms)));
  const minInterval = options.minIntervalMs ?? DEFAULT_MIN_INTERVAL_MS;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxBody = options.maxBodyBytes ?? MAX_BODY_BYTES;
  const robotsTtl = options.robotsTtlMs ?? ROBOTS_TTL_MS;
  const userAgent = userAgentFor(options.contact);
  const lastRequestAt = new Map<string, number>();
  const robotsCache = new Map<string, { entry: RobotsEntry; expiresAt: number }>();
  let sent = 0;

  function deadline(): { signal: AbortSignal; clear: () => void } {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new FetchTimeoutError(`no complete answer within ${Math.round(timeoutMs / 100) / 10} s`)), timeoutMs);
    timer.unref?.();
    return { signal: controller.signal, clear: () => clearTimeout(timer) };
  }

  // The guard resolves the host and checks every address; the connection goes to the first of them
  async function politeFetch(url: URL, headers: Record<string, string>, signal: AbortSignal): Promise<Response> {
    const addresses = await assertFetchable(url, { allowedHosts: options.allowedHosts, resolve });
    const host = url.host.toLowerCase();
    const earliest = (lastRequestAt.get(host) ?? Number.NEGATIVE_INFINITY) + minInterval;
    const wait = earliest - now().getTime();
    if (wait > 0) await sleep(wait);
    lastRequestAt.set(host, now().getTime());
    sent++;
    return raced(transport(url, { headers: { 'user-agent': userAgent, accept: '*/*', ...headers }, signal, address: addresses[0]! }), signal);
  }

  async function loadRobots(origin: string, signal: AbortSignal): Promise<RobotsEntry> {
    let current = new URL('/robots.txt', origin);
    try {
      for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
        const response = await politeFetch(current, {}, signal);
        const location = response.headers.get('location');
        if (REDIRECT_STATUSES.has(response.status) && location) {
          await discard(response);
          current = new URL(location, current);
          continue;
        }
        if (response.status >= 200 && response.status < 300) {
          const text = new TextDecoder('utf-8').decode(await readBody(response, MAX_ROBOTS_BYTES, signal, current.href));
          return { rules: parseRobots(text), cacheable: true };
        }
        await discard(response);
        // A missing robots.txt (4xx) allows everything; an unreachable one (5xx) disallows the host
        if (response.status >= 400 && response.status < 500) return { rules: ALLOW_ALL, cacheable: true };
        return { rules: DISALLOW_ALL, reason: `robots.txt answered HTTP ${response.status}`, cacheable: false };
      }
      return { rules: ALLOW_ALL, cacheable: true };
    } catch (error) {
      return { rules: DISALLOW_ALL, reason: `robots.txt could not be read: ${(error as Error).message}`, cacheable: false };
    }
  }

  async function robotsOf(url: URL, run: Run, signal: AbortSignal): Promise<RobotsEntry> {
    const host = url.host.toLowerCase();
    const seen = run.robots.get(host);
    if (seen) return seen;
    const cached = robotsCache.get(host);
    if (cached && cached.expiresAt > now().getTime()) {
      run.robots.set(host, cached.entry);
      return cached.entry;
    }
    const entry = await loadRobots(url.origin, signal);
    run.robots.set(host, entry);
    if (entry.cacheable) robotsCache.set(host, { entry, expiresAt: now().getTime() + robotsTtl });
    else robotsCache.delete(host);
    return entry;
  }

  async function requestIn(run: Run, url: string, headers: Record<string, string> = {}): Promise<FetchedResponse> {
    const limit = deadline();
    try {
      let current = new URL(url);
      for (let redirects = 0; ; redirects++) {
        const robots = await robotsOf(current, run, limit.signal);
        if (!robotsAllows(robots.rules, PRODUCT_TOKEN, `${current.pathname}${current.search}`)) {
          throw new Error(`${current.href}: disallowed by robots.txt${robots.reason ? ` (${robots.reason}; nothing is fetched from the host in this run)` : ''}`);
        }
        const response = await politeFetch(current, headers, limit.signal);
        const location = response.headers.get('location');
        if (REDIRECT_STATUSES.has(response.status) && location) {
          await discard(response);
          if (redirects >= MAX_REDIRECTS) throw new Error(`${url}: more than ${MAX_REDIRECTS} redirects`);
          current = new URL(location, current);
          continue;
        }
        const bytes = await readBody(response, maxBody, limit.signal, current.href);
        return { response, url: current.href, redirects, bytes };
      }
    } catch (error) {
      if (limit.signal.aborted && !(error instanceof BodyTooLargeError)) throw new FetchTimeoutError(`${url}: ${(limit.signal.reason as Error).message}`);
      throw error;
    } finally {
      limit.clear();
    }
  }

  // A failed check (an error, a refused URL, a 404) adds one to the source's failures in a row and
  // any answer the fetcher could use resets them; three or more mark the source (Section 5.1). The
  // check is recorded only while the source has the address that was fetched: an edit of the
  // address in the meantime reset the validators and the failures, and the old address's answer
  // must not come back over them.
  async function recordCheck(
    db: Client,
    source: { id: string; location: string },
    data: { lastStatus: string; failed: boolean; etag?: string | null; lastModified?: string | null; changed?: boolean }
  ): Promise<boolean> {
    const { count } = await db.source.updateMany({
      where: { id: source.id, location: source.location },
      data: {
        lastCheckedAt: now(),
        lastStatus: data.lastStatus.slice(0, 200),
        consecutiveFailures: data.failed ? { increment: 1 } : 0,
        ...(data.etag !== undefined && { etag: data.etag }),
        ...(data.lastModified !== undefined && { lastModified: data.lastModified }),
        ...(data.changed && { lastChangeAt: now() })
      }
    });
    return count === 1;
  }

  type Action = 'unchanged' | 'changed' | 'missing' | 'failed' | 'fetched' | 'discovered';

  async function event(db: Client, sourceId: string, action: Action, detail: Prisma.InputJsonObject, documentId: string | null): Promise<void> {
    await db.registryEvent.create({
      data: { subject: documentId ? 'document' : 'source', subjectId: documentId ?? sourceId, sourceId, actor: FETCHER_ACTOR, action, detail }
    });
  }

  async function stillAt(db: Client, source: { id: string; location: string }): Promise<boolean> {
    const current = await db.source.findUnique({ where: { id: source.id }, select: { location: true } });
    return current?.location === source.location;
  }

  // A new document found by the fetcher, with its `discovered` event in the same transaction
  async function createDocument(
    db: Db,
    source: { id: string; name: string; reviewPolicy: ReviewPolicy; defaultDocumentType: DocumentType | null; defaultProgrammes: string[]; defaultLanguage: Language | null },
    canonicalUrl: string,
    detail: Prisma.InputJsonObject
  ): Promise<string> {
    const documentId = randomUUID();
    await db.$transaction(async tx => {
      await tx.document.create({
        data: {
          id: documentId,
          sourceId: source.id,
          canonicalUrl,
          title: source.name,
          documentType: source.defaultDocumentType ?? 'procedure',
          programmes: source.defaultProgrammes,
          language: source.defaultLanguage ?? 'hu',
          status: source.reviewPolicy === 'auto' ? 'active' : 'pending_review',
          lockedFields: []
        }
      });
      await event(tx, source.id, 'discovered', { ...detail, reviewPolicy: source.reviewPolicy }, documentId);
    });
    return documentId;
  }

  // A missing document that answers again is served again, written under its version
  const restoreData = (state: { status: string }) => (state.status === 'missing' ? { status: 'active' as const } : null);

  // A newest version that is not the current one of a served document, although the source answers
  // its content again, failed after it was stored (an OCR or embedding outage, a stopped worker). An
  // unchanged answer would otherwise leave it unserved for ever, so the check queues one document job
  // for it: from the embedding when it parsed and has chunks of the active configuration, else from
  // the parse. A version whose parse failed stays as it is (`cli retry` parses it again), and nothing
  // is queued while a job of the document, or a parse job of its source, is still open. A build that
  // keeps failing is not queued again on every check: nothing is queued within a day of a failed
  // build job of the document, and a parse, which may run OCR, at most once a day.
  async function retryUnserved(tx: Client, sourceId: string, documentId: string): Promise<string | null> {
    const document = await tx.document.findUnique({ where: { id: documentId }, select: { status: true, currentVersionId: true } });
    if (!document || (document.status !== 'active' && document.status !== 'missing')) return null;
    const latest = await tx.documentVersion.findFirst({ where: { documentId }, orderBy: { version: 'desc' }, select: { id: true, parseStatus: true } });
    if (!latest || latest.id === document.currentVersionId || latest.parseStatus === 'failed') return null;
    // The fetch job that runs this check may name the document; it is not a build of the version
    const open = await tx.ingestionJob.count({ where: { documentId, stage: { not: 'fetch' }, status: { in: ['queued', 'running'] } } });
    if (open > 0 || (await hasOpenJob(tx, { sourceId, stage: 'parse' }))) return null;
    const since = new Date(now().getTime() - RETRY_COOL_DOWN_MS);
    const recently = { OR: [{ finishedAt: { gte: since } }, { finishedAt: null, createdAt: { gte: since } }] };
    const failed = await tx.ingestionJob.count({ where: { documentId, stage: { in: ['parse', 'chunk', 'embed'] }, status: 'failed', ...recently } });
    if (failed > 0) return null;
    let stage: 'parse' | 'embed' = 'parse';
    if (latest.parseStatus === 'parsed') {
      const active = await tx.activeConfiguration.findUnique({ where: { id: 1 }, select: { chunkConfigurationId: true } });
      if (active && (await tx.chunk.count({ where: { documentVersionId: latest.id, chunkConfigurationId: active.chunkConfigurationId } })) > 0) stage = 'embed';
    }
    if (stage === 'parse' && (await tx.ingestionJob.count({ where: { documentId, stage: 'parse', createdAt: { gte: since } } })) > 0) return null;
    const job = await enqueueJob(tx, { stage, trigger: 'discovery', sourceId, documentId });
    await event(tx, sourceId, 'fetched', { versionId: latest.id, retried: true, stage, jobId: job.id }, documentId);
    return job.id;
  }

  // An answer with the content of the newest version (an equal hash, or 304 to a conditional
  // request): the restoration of a missing document, the retry of an unserved newest version and the
  // caller's records in one transaction
  async function keepUnchanged(
    db: Db,
    source: { id: string; location: string },
    documentId: string,
    answer: { status: number; url: string },
    after?: (tx: Client, kind: 'unchanged' | 'changed') => Promise<void>
  ): Promise<{ unchanged: true; restored: boolean; retryJobId: string | null }> {
    let restored = false;
    let retryJobId: string | null = null;
    await db.$transaction(async tx => {
      const state = await writeDocumentGuarded(tx, documentId, restoreData);
      if (state) {
        restored = true;
        await event(tx, source.id, 'fetched', { status: answer.status, url: answer.url, restored: true }, documentId);
      }
      retryJobId = await retryUnserved(tx, source.id, documentId);
      await after?.(tx, 'unchanged');
    });
    return { unchanged: true, restored, retryJobId };
  }

  // The next version of a document from a fetched body: the original on the volume first (a crash
  // before the commit leaves a directory that the cleanup removes), then the row, the restoration of
  // a missing document and the `changed` event in one transaction
  async function storeVersion(
    db: Db,
    source: { id: string; location: string },
    documentId: string,
    body: { bytes: Uint8Array; contentHash: string; mimeType: string; status: number; url: string },
    after?: (tx: Client, kind: 'unchanged' | 'changed') => Promise<void>
  ): Promise<{ versionId: string; version: number } | { unchanged: true; restored: boolean; retryJobId: string | null } | { moved: true }> {
    const latest = await db.documentVersion.findFirst({ where: { documentId }, orderBy: { version: 'desc' }, select: { version: true, contentHash: true } });
    if (latest && latest.contentHash === body.contentHash) return keepUnchanged(db, source, documentId, body, after);
    const versionId = randomUUID();
    const version = (latest?.version ?? 0) + 1;
    const filePath = writeOriginal(options.filesDir, versionId, body.mimeType, body.bytes);
    let moved = false;
    await db.$transaction(async tx => {
      if (!(await stillAt(tx, source))) {
        moved = true;
        return;
      }
      await tx.documentVersion.create({
        data: { id: versionId, documentId, version, contentHash: body.contentHash, filePath, mimeType: body.mimeType, ocrPages: [], parseWarnings: [], fetchedAt: now(), parseStatus: 'pending' }
      });
      await writeDocumentGuarded(tx, documentId, restoreData);
      await event(tx, source.id, 'changed', { status: body.status, url: body.url, versionId, version, contentHash: body.contentHash, mimeType: body.mimeType, bytes: body.bytes.byteLength }, documentId);
      await after?.(tx, 'changed');
    });
    return moved ? { moved: true } : { versionId, version };
  }

  async function fetchSource(db: Db, sourceId: string): Promise<FetchOutcome> {
    const source = await db.source.findUniqueOrThrow({ where: { id: sourceId } });
    const run = newRun();
    const fail = async (error: string, status: number | null): Promise<FetchOutcome> => {
      await db.$transaction(async tx => {
        await recordCheck(tx, source, { lastStatus: status === null ? error : String(status), failed: true });
        await event(tx, sourceId, 'failed', { status, error }, null);
      });
      return { outcome: 'failed', status, error };
    };
    if (source.kind === 'upload') return fail('an upload source has no URL to fetch; a new version is uploaded by hand', null);
    if (source.kind === 'text') return fail('a pasted text has no URL to fetch; a new version is pasted or uploaded by hand', null);
    if (source.kind === 'listing') return fetchListing(db, source, run, fail);

    const document = await db.document.findFirst({ where: { sourceId }, orderBy: { firstSeenAt: 'asc' }, select: { id: true, status: true } });
    const conditional: Record<string, string> = {};
    if (source.etag) conditional['if-none-match'] = source.etag;
    if (source.lastModified) conditional['if-modified-since'] = source.lastModified;

    let fetched: FetchedResponse;
    try {
      fetched = await requestIn(run, source.location, conditional);
    } catch (error) {
      return fail((error as Error).message, null);
    }
    const { response, url, bytes } = fetched;
    const status = response.status;

    if (status === 304) {
      await db.$transaction(async tx => {
        await recordCheck(tx, source, { lastStatus: '304', failed: false });
        await event(tx, sourceId, 'unchanged', { status, url }, document?.id ?? null);
        if (document) await retryUnserved(tx, sourceId, document.id);
      });
      return { outcome: 'unchanged', status, documentId: document?.id ?? null };
    }

    if (status === 404) {
      const second = source.lastStatus === '404';
      return db.$transaction(async tx => {
        await recordCheck(tx, source, { lastStatus: '404', failed: true });
        // Only a served document becomes missing (it stays served and is flagged); a document under review or excluded keeps its status
        if (second && document) {
          const marked = await writeDocumentGuarded(tx, document.id, state => (state.status === 'active' ? { status: 'missing' } : null));
          const state = marked ?? (await tx.document.findUnique({ where: { id: document.id }, select: { status: true } }));
          if (state?.status === 'missing') {
            await event(tx, sourceId, 'missing', { status, url, consecutive: 2 }, document.id);
            return { outcome: 'missing', status: 404, documentId: document.id } as const;
          }
        }
        await event(tx, sourceId, 'failed', { status, url, consecutive: second ? 2 : 1 }, document?.id ?? null);
        return { outcome: 'not_found', status: 404, documentId: document?.id ?? null } as const;
      });
    }

    if (status < 200 || status >= 300) return fail(`HTTP ${status}`, status);

    const contentHash = sha256(bytes);
    const mimeType = storedMimeType(response.headers.get('content-type'));
    const validators = { etag: response.headers.get('etag'), lastModified: response.headers.get('last-modified') };

    let documentId = document?.id ?? null;
    let documentCreated = false;
    if (!documentId) {
      documentId = await createDocument(db, source, source.location, { url });
      documentCreated = true;
    }

    const target = documentId;
    const stored = await storeVersion(db, source, target, { bytes, contentHash, mimeType, status, url }, async (tx, kind) => {
      await recordCheck(tx, source, { lastStatus: String(status), failed: false, ...validators, changed: kind === 'changed' });
      if (kind === 'unchanged') await event(tx, sourceId, 'unchanged', { status, url, contentHash }, target);
    });
    if ('moved' in stored) return { outcome: 'failed', status, error: 'the address of the source changed while it was fetched; the next check fetches the new one' };
    if ('unchanged' in stored) return { outcome: 'unchanged', status, documentId };
    return { outcome: 'changed', status, documentId, versionId: stored.versionId, version: stored.version, documentCreated };
  }

  // Whether the fetcher's last event on the document was a 404, so this one is the second in a row
  async function second404(db: Client, documentId: string): Promise<boolean> {
    const last = await db.registryEvent.findFirst({ where: { subject: 'document', subjectId: documentId, actor: FETCHER_ACTOR }, orderBy: { at: 'desc' }, select: { action: true, detail: true } });
    return last?.action === 'failed' && (last.detail as { status?: unknown } | null)?.status === 404;
  }

  type SourceRow = Awaited<ReturnType<Db['source']['findUniqueOrThrow']>>;

  async function fetchListing(db: Db, source: SourceRow, run: Run, fail: (error: string, status: number | null) => Promise<FetchOutcome>): Promise<FetchOutcome> {
    const conditional: Record<string, string> = {};
    if (source.etag) conditional['if-none-match'] = source.etag;
    if (source.lastModified) conditional['if-modified-since'] = source.lastModified;
    let fetched: FetchedResponse;
    try {
      fetched = await requestIn(run, source.location, conditional);
    } catch (error) {
      return fail((error as Error).message, null);
    }
    const status = fetched.response.status;
    // A listing that answers 404 is a failed check; its documents are not delisted by a broken page
    if (status !== 304 && (status < 200 || status >= 300)) return fail(`HTTP ${status}`, status);

    const known = await db.document.findMany({ where: { sourceId: source.id }, select: { id: true, canonicalUrl: true, status: true, etag: true, lastModified: true }, orderBy: { firstSeenAt: 'asc' } });
    const byUrl = new Map(known.map(document => [document.canonicalUrl, document]));
    let links: string[];
    let truncated = false;
    let delisting = true;
    if (status === 304) {
      // The links are the ones of the last check: the documents that are neither excluded nor delisted
      links = known.filter(document => document.status === 'active' || document.status === 'pending_review').map(document => document.canonicalUrl);
      delisting = false;
    } else {
      const html = decodeHtml(fetched.bytes, storedMimeType(fetched.response.headers.get('content-type')));
      ({ links, truncated } = listingLinks(html, fetched.url, { prefix: source.includePrefix, types: source.includeTypes }, options.allowedHosts));
    }

    const counts: ListingCounts = { links: links.length, gained: 0, changed: 0, unchanged: 0, lost: 0, restored: 0, failed: 0, truncated };
    const linked = new Set(links);

    // Lost: a served document the listing no longer links stays served, flagged missing
    if (delisting) {
      for (const document of known) {
        if (linked.has(document.canonicalUrl) || document.status !== 'active') continue;
        await db.$transaction(async tx => {
          const marked = await writeDocumentGuarded(tx, document.id, state => (state.status === 'active' ? { status: 'missing' } : null));
          if (marked) {
            await event(tx, source.id, 'missing', { url: document.canonicalUrl, delisted: true, listing: source.location }, document.id);
            counts.lost++;
          }
        });
      }
    }

    const versions: Array<{ documentId: string; versionId: string }> = [];
    for (const link of links) {
      let document = byUrl.get(link);
      if (document?.status === 'excluded') continue;
      if (!document) {
        const id = await createDocument(db, source, link, { url: link, listing: source.location });
        document = { id, canonicalUrl: link, status: source.reviewPolicy === 'auto' ? 'active' : 'pending_review', etag: null, lastModified: null };
        counts.gained++;
      }
      const documentId = document.id;
      // A linked document is asked with the validators of its own last answer
      const linkConditional: Record<string, string> = {};
      if (document.etag) linkConditional['if-none-match'] = document.etag;
      if (document.lastModified) linkConditional['if-modified-since'] = document.lastModified;
      let answer: FetchedResponse;
      try {
        answer = await requestIn(run, link, linkConditional);
      } catch (error) {
        await event(db, source.id, 'failed', { url: link, error: (error as Error).message }, documentId);
        counts.failed++;
        continue;
      }
      const linkStatus = answer.response.status;
      if (linkStatus === 304) {
        const hasVersion = (await db.documentVersion.count({ where: { documentId } })) > 0;
        if (!hasVersion) {
          // Validators without a stored version: they are dropped, and the next check fetches the whole body
          await db.document.updateMany({ where: { id: documentId }, data: { etag: null, lastModified: null } });
          await event(db, source.id, 'failed', { status: 304, url: link, error: 'not modified, but no version is stored' }, documentId);
          counts.failed++;
          continue;
        }
        const kept = await keepUnchanged(db, source, documentId, { status: 304, url: answer.url });
        counts.unchanged++;
        if (kept.restored) counts.restored++;
        continue;
      }
      if (linkStatus === 404) {
        const second = await second404(db, documentId);
        await db.$transaction(async tx => {
          const marked = second ? await writeDocumentGuarded(tx, documentId, state => (state.status === 'active' ? { status: 'missing' } : null)) : null;
          if (marked) await event(tx, source.id, 'missing', { status: 404, url: link, consecutive: 2 }, documentId);
          else await event(tx, source.id, 'failed', { status: 404, url: link, consecutive: second ? 2 : 1 }, documentId);
        });
        counts.failed++;
        continue;
      }
      if (linkStatus < 200 || linkStatus >= 300) {
        await event(db, source.id, 'failed', { status: linkStatus, url: link }, documentId);
        counts.failed++;
        continue;
      }
      const linkValidators = { etag: answer.response.headers.get('etag'), lastModified: answer.response.headers.get('last-modified') };
      const stored = await storeVersion(
        db,
        source,
        documentId,
        {
          bytes: answer.bytes,
          contentHash: sha256(answer.bytes),
          mimeType: storedMimeType(answer.response.headers.get('content-type')),
          status: linkStatus,
          url: answer.url
        },
        // The validators are kept with the version they describe, in the same transaction
        async tx => {
          await tx.document.updateMany({ where: { id: documentId }, data: linkValidators });
        }
      );
      if ('moved' in stored) return { outcome: 'failed', status, error: 'the address of the listing changed while it was checked; the next check reads the new one' };
      if ('unchanged' in stored) {
        counts.unchanged++;
        if (stored.restored) counts.restored++;
        continue;
      }
      versions.push({ documentId, versionId: stored.versionId });
      counts.changed++;
    }

    // One job parses, chunks, embeds and indexes every new version of the check (trigger discovery)
    return db.$transaction(async tx => {
      let jobId: string | null = null;
      if (versions.length > 0) {
        const queued = await tx.ingestionJob.findFirst({ where: { sourceId: source.id, documentId: null, stage: 'parse', status: 'queued' }, select: { id: true } });
        jobId = queued?.id ?? (await enqueueJob(tx, { stage: 'parse', trigger: 'discovery', sourceId: source.id })).id;
      }
      const recorded = await recordCheck(tx, source, {
        lastStatus: String(status),
        failed: false,
        ...(status !== 304 && { etag: fetched.response.headers.get('etag'), lastModified: fetched.response.headers.get('last-modified') }),
        changed: versions.length > 0 || counts.gained > 0 || counts.lost > 0
      });
      if (recorded) await event(tx, source.id, 'fetched', { status, url: fetched.url, ...counts, ...(jobId && { jobId }) }, null);
      return { outcome: 'listing', status, versions, jobId, ...counts } as const;
    });
  }

  return { request: (url, headers) => requestIn(newRun(), url, headers), fetchSource, requestsSent: () => sent };
}
