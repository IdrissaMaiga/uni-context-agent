import type { SourceType } from '@rag/shared';
import type { FetchedResponse } from '../pipeline/fetch.ts';
import { decodeHtml } from '../parsers/index.ts';
import { hostAllowed } from '../pipeline/url-guard.ts';
import { candidateType, fileTitle, isCandidateUrl, isFileUrl, isPageUrl, normaliseUrl, parseSitemap, readPage, robotsSitemaps, SNIPPET_CHARACTERS } from './extract.ts';
import { MAX_EMBEDDED_CANDIDATES, rankCandidates, type RankingEmbedder } from './rank.ts';

// One discovery run (architecture.md, Section 5.1, "Discovery"): candidate sources on the
// university's own sites for a topic. Every request goes through the fetcher's `request`, so the URL
// guard with the allow-list (FETCH_ALLOWED_HOSTS), robots.txt, the one-second pause per host, the
// deadline, the size cap and the user agent with the contact address apply as for any fetch.
//
// For each host (the allowed hosts and the hosts of the registered sources) the sitemaps that
// robots.txt declares, else /sitemap.xml, give the addresses; a sitemap index is followed to a
// bounded number of sitemaps. A host without a sitemap is crawled from its home page and the
// registered pages on it, breadth first to depth 2. The candidates are pages and files (PDF, Word,
// spreadsheets, text); the best by a lexical score are read for their title and first text within
// the page budget, then ranked by embedding similarity to the topic (rank.ts). Addresses that are
// already sources are marked duplicates; addresses rejected in an earlier run of the same topic are
// left out unless the run asks for them. Nothing here writes to the database.

export const MAX_PAGES_PER_RUN = 300;
export const MAX_CRAWL_DEPTH = 2;
export const MAX_SITEMAPS_PER_HOST = 10;
export const MAX_SITEMAP_URLS = 20_000;
export const MAX_HOSTS = 20;

export type CandidateOrigin = 'sitemap' | 'crawl';

export interface DiscoveredCandidate {
  url: string;
  title: string;
  type: SourceType;
  snippet: string | null;
  score: number;
  origin: CandidateOrigin;
  // The address is already a source (a registry address or a document's address)
  duplicate: boolean;
}

export interface DiscoveryInput {
  topic: string;
  allowedHosts: readonly string[];
  // Addresses of the registered sources: crawl seeds, and hosts whose sitemaps are read
  seeds: readonly string[];
  // Addresses that are already sources, normalised
  known: ReadonlySet<string>;
  // Addresses rejected in an earlier run of the same topic, normalised; left out of this run
  rejected: ReadonlySet<string>;
  maxPages?: number;
  maxCandidates?: number;
}

export interface DiscoveryDeps {
  // The fetcher's guarded request
  request(url: string): Promise<FetchedResponse>;
  // The fetcher's count of the HTTP requests it sent, redirects and robots.txt loads included; with
  // it the page budget counts every request that reached a host, not only the addresses asked for
  requestsSent?: () => number;
  embedder: RankingEmbedder | null;
  log?: (line: Record<string, unknown>) => void;
}

export interface DiscoveryStats {
  hosts: number;
  sitemaps: number;
  pagesFetched: number;
  failures: number;
  found: number;
  skippedRejected: number;
  embedded: number;
  tokens: number;
  costUsd: number;
}

export interface DiscoveryResult {
  candidates: DiscoveredCandidate[];
  stats: DiscoveryStats;
}

// USD per million tokens of the e5 configuration (embed.ts)
export const E5_PRICE_PER_MILLION_TOKENS = 0.01;

interface Found {
  url: string;
  title: string;
  snippet: string | null;
  mimeType: string | null;
  origin: CandidateOrigin;
  // Read: the page was fetched, so its title and text are its own
  read: boolean;
}

const hostOf = (url: string): string | null => {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
};

const isOk = (fetched: FetchedResponse) => fetched.response.status >= 200 && fetched.response.status < 300;
const mimeOf = (fetched: FetchedResponse) => fetched.response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() ?? '';
const isHtml = (mime: string) => mime === 'text/html' || mime === 'application/xhtml+xml';

export async function discoverSources(input: DiscoveryInput, deps: DiscoveryDeps): Promise<DiscoveryResult> {
  const maxPages = Math.min(input.maxPages ?? MAX_PAGES_PER_RUN, MAX_PAGES_PER_RUN);
  const cap = Math.min(input.maxCandidates ?? MAX_EMBEDDED_CANDIDATES, MAX_EMBEDDED_CANDIDATES);
  const stats: DiscoveryStats = { hosts: 0, sitemaps: 0, pagesFetched: 0, failures: 0, found: 0, skippedRejected: 0, embedded: 0, tokens: 0, costUsd: 0 };
  const found = new Map<string, Found>();
  const log = deps.log ?? (() => undefined);

  // One request within the page budget; null when the budget is spent or the request failed. The
  // budget counts the HTTP requests the fetcher sent for it (its redirects and a robots.txt it read
  // for its own rules), so the last request may pass the budget by its own redirects at most.
  async function get(url: string): Promise<FetchedResponse | null> {
    if (stats.pagesFetched >= maxPages) return null;
    const before = deps.requestsSent?.();
    stats.pagesFetched++;
    try {
      return await requestCounted(url);
    } finally {
      if (before !== undefined) stats.pagesFetched += Math.max(0, deps.requestsSent!() - before - 1);
    }
  }

  async function requestCounted(url: string): Promise<FetchedResponse | null> {
    try {
      const fetched = await deps.request(url);
      if (!isOk(fetched)) {
        stats.failures++;
        return null;
      }
      return fetched;
    } catch (error) {
      stats.failures++;
      log({ event: 'discovery_request_failed', url, error: (error as Error).message.slice(0, 200) });
      return null;
    }
  }

  // The first sighting keeps its origin; a read page replaces an unread sighting of the same address
  const add = (entry: Found) => {
    const existing = found.get(entry.url);
    if (!existing) found.set(entry.url, entry);
    else if (!existing.read && entry.read) found.set(entry.url, { ...entry, origin: existing.origin });
  };

  // The hosts: allowed hosts that are host names, and the hosts of the registered sources on them
  const hosts: string[] = [];
  for (const host of [...input.allowedHosts, ...input.seeds.map(hostOf)]) {
    if (host && hostAllowed(host, input.allowedHosts) && !hosts.includes(host) && hosts.length < MAX_HOSTS) hosts.push(host);
  }
  stats.hosts = hosts.length;

  const crawlSeeds: string[] = [];
  for (const host of hosts) {
    const origin = `https://${host}`;
    const robots = await get(`${origin}/robots.txt`);
    const declared = robots ? robotsSitemaps(new TextDecoder('utf-8').decode(robots.bytes), origin) : [];
    const queue = declared.length > 0 ? declared : [`${origin}/sitemap.xml`];
    let read = 0;
    let listed = 0;
    while (queue.length > 0 && read < MAX_SITEMAPS_PER_HOST) {
      const next = queue.shift()!;
      const fetched = await get(next);
      read++;
      if (!fetched) continue;
      const sitemap = parseSitemap(new TextDecoder('utf-8').decode(fetched.bytes));
      if (sitemap.kind === 'unknown') continue;
      stats.sitemaps++;
      if (sitemap.kind === 'index') {
        queue.push(...sitemap.locations.filter(location => hostOf(location) === host));
        continue;
      }
      for (const location of sitemap.locations) {
        if (found.size >= MAX_SITEMAP_URLS) break;
        const locationHost = hostOf(location);
        if (!locationHost || !hostAllowed(locationHost, input.allowedHosts) || !isCandidateUrl(location)) continue;
        add({ url: location, title: '', snippet: null, mimeType: null, origin: 'sitemap', read: false });
        listed++;
      }
    }
    // A host without a sitemap is crawled from its home page and the registered pages on it
    if (listed === 0) {
      crawlSeeds.push(normaliseUrl(`${origin}/`)!);
      for (const seed of input.seeds) if (hostOf(seed) === host && isPageUrl(seed)) crawlSeeds.push(normaliseUrl(seed) ?? seed);
    }
  }

  // The bounded crawl, breadth first
  let frontier = [...new Set(crawlSeeds)];
  const visited = new Set<string>();
  for (let depth = 0; depth <= MAX_CRAWL_DEPTH && frontier.length > 0; depth++) {
    const next: string[] = [];
    for (const url of frontier) {
      if (visited.has(url) || stats.pagesFetched >= maxPages) continue;
      visited.add(url);
      const fetched = await get(url);
      if (!fetched) continue;
      const mime = mimeOf(fetched);
      if (!isHtml(mime)) {
        add({ url, title: fileTitle(url), snippet: null, mimeType: mime, origin: 'crawl', read: true });
        continue;
      }
      const page = readPage(decodeHtml(fetched.bytes, fetched.response.headers.get('content-type') ?? ''), fetched.url, input.allowedHosts);
      add({ url, title: page.title, snippet: page.text.slice(0, SNIPPET_CHARACTERS) || null, mimeType: mime, origin: 'crawl', read: true });
      for (const link of page.links) {
        if (isFileUrl(link.url)) add({ url: link.url, title: fileTitle(link.url, link.text), snippet: null, mimeType: null, origin: 'crawl', read: false });
        else {
          if (!found.has(link.url)) add({ url: link.url, title: link.text || link.url, snippet: null, mimeType: null, origin: 'crawl', read: false });
          if (depth < MAX_CRAWL_DEPTH) next.push(link.url);
        }
      }
    }
    frontier = next;
  }

  // Leave out the rejected addresses, then read the best unread pages within what is left of the budget
  const pool: Found[] = [];
  for (const entry of found.values()) {
    if (input.rejected.has(entry.url)) stats.skippedRejected++;
    else pool.push(entry);
  }
  stats.found = pool.length;
  const preliminary = await rankCandidates(input.topic, pool.map(entry => ({ ...entry, title: entry.title || fileTitle(entry.url) })), null, cap);
  for (const { item } of preliminary.ranked) {
    const entry = found.get(item.url)!;
    if (entry.read) continue;
    if (isFileUrl(entry.url)) {
      if (!entry.title) entry.title = fileTitle(entry.url);
      continue;
    }
    if (input.known.has(entry.url)) continue;
    const fetched = await get(entry.url);
    if (!fetched) continue;
    const mime = mimeOf(fetched);
    entry.mimeType = mime;
    entry.read = true;
    if (isHtml(mime)) {
      const page = readPage(decodeHtml(fetched.bytes, fetched.response.headers.get('content-type') ?? ''), fetched.url, input.allowedHosts);
      entry.title = page.title;
      entry.snippet = page.text.slice(0, SNIPPET_CHARACTERS) || null;
    }
  }

  const shortlist = preliminary.ranked.map(({ item }) => {
    const entry = found.get(item.url)!;
    return { ...entry, title: entry.title || fileTitle(entry.url) };
  });
  const ranked = await rankCandidates(input.topic, shortlist, deps.embedder, cap);
  stats.embedded = ranked.embedded;
  stats.tokens = ranked.tokens;
  stats.costUsd = (ranked.tokens / 1_000_000) * E5_PRICE_PER_MILLION_TOKENS;
  return {
    candidates: ranked.ranked.map(({ item, score }) => ({
      url: item.url,
      title: item.title.slice(0, 300),
      type: candidateType(item.url, item.mimeType),
      snippet: item.snippet,
      score: Math.round(score * 10_000) / 10_000,
      origin: item.origin,
      duplicate: input.known.has(item.url)
    })),
    stats
  };
}
