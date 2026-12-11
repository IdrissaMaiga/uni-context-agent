import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createFakeDb } from '../pipeline/__fixtures__/fake-db.ts';
import { createFetcher } from '../pipeline/fetch.ts';
import { QUEUE_WORKER } from '../pipeline/jobs.ts';
import { discoverSources, type DiscoveryInput } from './discover.ts';
import { fileTitle, normaliseUrl, parseSitemap, readPage, robotsSitemaps } from './extract.ts';
import { foldText, lexicalScore, rankCandidates, type RankingEmbedder } from './rank.ts';
import { failInterruptedDiscoveries, runDiscovery, topicKeyOf } from './run.ts';

// Discovery (architecture.md, Section 5.1) against a fixture site on a fake fetch: a host with a
// robots.txt that declares a sitemap index, and a host without a sitemap that is crawled

const html = (title: string, body: string) => `<!doctype html><html><head><title>${title}</title></head><body><nav>menu</nav><main>${body}</main></body></html>`;
const HTML = { 'content-type': 'text/html; charset=utf-8' };
const XML = { 'content-type': 'application/xml' };

const ROUTES: Record<string, { status: number; body?: string; headers?: Record<string, string> }> = {
  'https://uni-obuda.hu/robots.txt': { status: 200, body: 'User-agent: *\nDisallow: /admin\nSitemap: https://uni-obuda.hu/sitemap-index.xml\n' },
  'https://uni-obuda.hu/sitemap-index.xml': { status: 200, headers: XML, body: '<?xml version="1.0"?><sitemapindex><sitemap><loc>https://uni-obuda.hu/sitemap-1.xml</loc></sitemap></sitemapindex>' },
  'https://uni-obuda.hu/sitemap-1.xml': {
    status: 200,
    headers: XML,
    body: [
      '<?xml version="1.0"?><urlset>',
      '<url><loc>https://uni-obuda.hu/hallgatoknak/vizsgaszabalyzat</loc></url>',
      '<url><loc>https://uni-obuda.hu/hirek/sportnap</loc></url>',
      '<url><loc>https://uni-obuda.hu/files/tanulmanyi-es-vizsgaszabalyzat.pdf</loc></url>',
      '<url><loc>https://uni-obuda.hu/images/logo.png</loc></url>',
      '<url><loc>https://uni-obuda.hu/admin/secret</loc></url>',
      '<url><loc>https://example.org/elsewhere</loc></url>',
      '</urlset>'
    ].join('')
  },
  'https://uni-obuda.hu/hallgatoknak/vizsgaszabalyzat': { status: 200, headers: HTML, body: html('Vizsgaszabályzat', '<p>A vizsgára jelentkezés szabályai és határidői.</p>') },
  'https://uni-obuda.hu/hirek/sportnap': { status: 200, headers: HTML, body: html('Sportnap 2026', '<p>Futóverseny és foci a campuson.</p>') },
  'https://nik.uni-obuda.hu/robots.txt': { status: 404 },
  'https://nik.uni-obuda.hu/sitemap.xml': { status: 404 },
  'https://nik.uni-obuda.hu/': {
    status: 200,
    headers: HTML,
    body: html('NIK', '<a href="/tanulmanyi/vizsgak">Vizsgák</a> <a href="/docs/vizsgarend.pdf">Vizsgarend 2026 (PDF)</a> <a href="mailto:x@y.hu">mail</a> <a href="https://example.org/x">external</a>')
  },
  'https://nik.uni-obuda.hu/tanulmanyi/vizsgak': { status: 200, headers: HTML, body: html('Vizsgák a karon', '<p>Vizsgaidőszak, vizsgajelentkezés.</p><a href="/tanulmanyi/vizsgak/ujravizsga">Újravizsga</a>') },
  'https://nik.uni-obuda.hu/tanulmanyi/vizsgak/ujravizsga': { status: 200, headers: HTML, body: html('Újravizsga', '<p>Javítóvizsga szabályai.</p>') }
};

function fakeFetcher() {
  const requested: string[] = [];
  const fetchFn: typeof fetch = async input => {
    const url = String(input);
    requested.push(url);
    const route = ROUTES[url];
    if (!route) return new Response('not found', { status: 404 });
    return new Response(route.body ?? '', { status: route.status, headers: route.headers ?? {} });
  };
  const fetcher = createFetcher({
    allowedHosts: ['uni-obuda.hu'],
    filesDir: mkdtempSync(join(tmpdir(), 'discovery-')),
    fetch: fetchFn,
    resolve: async host => (host.endsWith('uni-obuda.hu') ? ['193.224.70.5'] : ['10.0.0.1']),
    sleep: async () => undefined
  });
  return { fetcher, requested };
}

// A fake embedder: one dimension for exams, one for sport, so the cosine follows the topic
const fakeEmbedder: RankingEmbedder & { calls: number } = {
  calls: 0,
  async embed(texts) {
    this.calls++;
    return { vectors: texts.map(text => [foldText(text).includes('vizsg') ? 1 : 0, foldText(text).includes('sport') ? 1 : 0, 0.1]), tokens: texts.length * 10 };
  },
  async embedQuery(text) {
    return [foldText(text).includes('vizsg') ? 1 : 0, foldText(text).includes('sport') ? 1 : 0, 0.1];
  }
};

const input = (overrides: Partial<DiscoveryInput> = {}): DiscoveryInput => ({
  topic: 'vizsgaszabályzat',
  allowedHosts: ['uni-obuda.hu'],
  seeds: ['https://nik.uni-obuda.hu/'],
  known: new Set(),
  rejected: new Set(),
  ...overrides
});

describe('the parts of discovery', () => {
  it('reads sitemaps, sitemap indexes and the sitemaps of robots.txt', () => {
    expect(robotsSitemaps('User-agent: *\nSitemap: /a.xml\nsitemap: https://x.hu/b.xml', 'https://x.hu')).toEqual(['https://x.hu/a.xml', 'https://x.hu/b.xml']);
    expect(parseSitemap('<sitemapindex><sitemap><loc>https://x.hu/1.xml</loc></sitemap></sitemapindex>')).toEqual({ kind: 'index', locations: ['https://x.hu/1.xml'] });
    expect(parseSitemap('<urlset><url><loc><![CDATA[https://x.hu/a?b=1&amp;c=2]]></loc></url></urlset>').locations).toEqual(['https://x.hu/a?b=1&c=2']);
    expect(parseSitemap('<html></html>').kind).toBe('unknown');
  });

  it('normalises addresses and names files', () => {
    expect(normaliseUrl('/a/b/#top', 'https://x.hu/c')).toBe('https://x.hu/a/b');
    expect(normaliseUrl('mailto:a@b.hu')).toBeNull();
    expect(fileTitle('https://x.hu/files/tanulmanyi_es-vizsgaszabalyzat.pdf')).toBe('tanulmanyi es vizsgaszabalyzat');
    expect(fileTitle('https://x.hu/f.pdf', 'Vizsgarend 2026')).toBe('Vizsgarend 2026');
  });

  it('reads the title, the first text and the allowed links of a page', () => {
    const page = readPage(html('T', '<p>Body text</p><a href="/x">X</a><a href="/f.pdf">F</a><a href="/img.png">I</a><a href="https://evil.example/">E</a>'), 'https://uni-obuda.hu/', ['uni-obuda.hu']);
    expect(page.title).toBe('T');
    expect(page.text).toContain('Body text');
    expect(page.links.map(link => link.url)).toEqual(['https://uni-obuda.hu/x', 'https://uni-obuda.hu/f.pdf']);
  });

  it('scores the topic lexically without diacritics and ranks by cosine within the cap', async () => {
    expect(lexicalScore('vizsgaszabályzat', { url: 'https://x.hu/vizsgaszabalyzat', title: '', snippet: null })).toBeGreaterThan(0);
    expect(lexicalScore('vizsgaszabályzat', { url: 'https://x.hu/sport', title: 'Sport', snippet: null })).toBe(0);
    // A compound written in another form scores part of a match, below the whole term
    const partial = lexicalScore('vizsgaszabályzat', { url: 'https://x.hu/szabalyzatok', title: 'Szabályzatok', snippet: null });
    expect(partial).toBeGreaterThan(0);
    expect(partial).toBeLessThan(lexicalScore('vizsgaszabályzat', { url: 'https://x.hu/a', title: 'Vizsgaszabályzat', snippet: null }));
    expect(lexicalScore('vizsgaszabályzat', { url: 'https://x.hu/hirek', title: 'Sportnap a campuson', snippet: null })).toBe(0);
    const items = [
      { url: 'https://x.hu/sport', title: 'Sportnap', snippet: null },
      { url: 'https://x.hu/v', title: 'Vizsga', snippet: null },
      { url: 'https://x.hu/w', title: 'Egyéb', snippet: null }
    ];
    const ranked = await rankCandidates('vizsga', items, fakeEmbedder, 2);
    expect(ranked.embedded).toBe(2);
    expect(ranked.ranked.map(entry => entry.item.url)[0]).toBe('https://x.hu/v');
    expect(ranked.ranked).toHaveLength(2);
    const lexical = await rankCandidates('vizsga', items, null);
    expect(lexical.ranked[0]!.item.url).toBe('https://x.hu/v');
    expect(lexical.embedded).toBe(0);
  });

  it('keys a topic in lower case with its spaces collapsed', () => {
    expect(topicKeyOf('  Vizsga   Szabályzat ')).toBe('vizsga szabályzat');
  });
});

describe('a discovery run on the fixture site', () => {
  it('finds pages and files through the sitemap and the crawl, on the allowed hosts only, honouring robots.txt', async () => {
    const { fetcher, requested } = fakeFetcher();
    const result = await discoverSources(input(), { request: url => fetcher.request(url), embedder: fakeEmbedder });
    const urls = result.candidates.map(candidate => candidate.url);
    expect(urls).toEqual(
      expect.arrayContaining([
        'https://uni-obuda.hu/hallgatoknak/vizsgaszabalyzat',
        'https://uni-obuda.hu/files/tanulmanyi-es-vizsgaszabalyzat.pdf',
        'https://nik.uni-obuda.hu/tanulmanyi/vizsgak',
        'https://nik.uni-obuda.hu/docs/vizsgarend.pdf',
        'https://nik.uni-obuda.hu/tanulmanyi/vizsgak/ujravizsga'
      ])
    );
    // Images, other hosts and a path robots.txt disallows are never proposed or fetched
    expect(urls).not.toContain('https://uni-obuda.hu/images/logo.png');
    expect(urls.some(url => url.startsWith('https://example.org'))).toBe(false);
    expect(requested.some(url => url.includes('/admin/'))).toBe(false);
    expect(requested.some(url => url.startsWith('https://example.org'))).toBe(false);
    // The exam pages rank above the sports day, and the types follow the address or the MIME type
    const score = (url: string) => result.candidates.find(candidate => candidate.url === url)!.score;
    expect(score('https://uni-obuda.hu/hallgatoknak/vizsgaszabalyzat')).toBeGreaterThan(score('https://uni-obuda.hu/hirek/sportnap'));
    expect(result.candidates.find(candidate => candidate.url.endsWith('vizsgarend.pdf'))).toMatchObject({ type: 'pdf', title: 'Vizsgarend 2026 (PDF)', origin: 'crawl' });
    expect(result.candidates.find(candidate => candidate.url.endsWith('/hallgatoknak/vizsgaszabalyzat'))).toMatchObject({ type: 'web_page', title: 'Vizsgaszabályzat', origin: 'sitemap' });
    expect(result.stats.sitemaps).toBe(2);
    expect(result.stats.embedded).toBe(result.candidates.length);
    expect(result.stats.costUsd).toBeGreaterThan(0);
  });

  it('marks addresses that are already sources as duplicates and leaves rejected ones out', async () => {
    const { fetcher } = fakeFetcher();
    const result = await discoverSources(
      input({ known: new Set(['https://nik.uni-obuda.hu/tanulmanyi/vizsgak']), rejected: new Set(['https://uni-obuda.hu/hirek/sportnap']) }),
      { request: url => fetcher.request(url), embedder: null }
    );
    expect(result.candidates.find(candidate => candidate.url === 'https://nik.uni-obuda.hu/tanulmanyi/vizsgak')?.duplicate).toBe(true);
    expect(result.candidates.find(candidate => candidate.url === 'https://uni-obuda.hu/hallgatoknak/vizsgaszabalyzat')?.duplicate).toBe(false);
    expect(result.candidates.some(candidate => candidate.url === 'https://uni-obuda.hu/hirek/sportnap')).toBe(false);
    expect(result.stats.skippedRejected).toBe(1);
  });

  it('stops fetching at the page budget', async () => {
    const { fetcher, requested } = fakeFetcher();
    const result = await discoverSources(input({ maxPages: 3 }), { request: url => fetcher.request(url), embedder: null });
    expect(result.stats.pagesFetched).toBe(3);
    // Without the fetcher's count only the addresses asked for are counted
    expect(requested.filter(url => !url.endsWith('/robots.txt')).length).toBeLessThanOrEqual(3);
  });

  it('counts every request that reached a host against the budget, robots.txt loads and redirects included', async () => {
    const { fetcher, requested } = fakeFetcher();
    const result = await discoverSources(input({ maxPages: 3 }), { request: url => fetcher.request(url), requestsSent: () => fetcher.requestsSent!(), embedder: null });
    expect(result.stats.pagesFetched).toBe(requested.length);
    expect(requested.length).toBeLessThanOrEqual(3 + 1);
    expect(fetcher.requestsSent!()).toBe(requested.length);
  });
});

describe('interrupted discovery runs', () => {
  it('fails the runs whose job this worker claimed whatever their age, runs whose job no longer runs, and stale ones; never a live command-line run', async () => {
    const now = new Date('2026-10-19T12:00:00Z');
    const fake = createFakeDb({ now: () => now });
    const make = (job: { claimedBy: string; status: string; startedAt: string } | null, createdAt: string) => {
      const jobRow = job ? fake.insert('ingestionJob', { stage: 'discover', trigger: 'discovery', ...job, startedAt: new Date(job.startedAt) }) : null;
      return fake.insert('discoveryRun', { topic: 't', topicKey: 't', status: 'running', jobId: jobRow?.id ?? null, createdAt: new Date(createdAt) }).id as string;
    };
    const own = make({ claimedBy: QUEUE_WORKER, status: 'running', startedAt: '2026-10-19T11:58:00Z' }, '2026-10-19T11:58:00Z');
    const staleJob = make({ claimedBy: 'cli:laptop:1', status: 'failed', startedAt: '2026-10-19T11:50:00Z' }, '2026-10-19T11:50:00Z');
    const laptop = make({ claimedBy: 'cli:laptop:2', status: 'running', startedAt: '2026-10-19T11:50:00Z' }, '2026-10-19T09:00:00Z');
    const deadLaptop = make({ claimedBy: 'cli:laptop:3', status: 'running', startedAt: '2026-10-19T10:00:00Z' }, '2026-10-19T10:00:00Z');
    const fresh = make(null, '2026-10-19T11:59:00Z');
    expect(await failInterruptedDiscoveries(fake.db, () => now)).toBe(3);
    const status = (id: string) => fake.tables.discoveryRun.find(row => row.id === id)!.status;
    expect([status(own), status(staleJob), status(laptop), status(deadLaptop), status(fresh)]).toEqual(['failed', 'failed', 'running', 'failed', 'running']);
    // The run's own job row is closed with it
    expect(fake.tables.ingestionJob.filter(row => row.status === 'running').map(row => row.claimedBy)).toEqual(['cli:laptop:2']);
  });
});

describe('running a discovery run from the command line', () => {
  it('refuses a running run whose job still runs, and takes it once that job has stopped', async () => {
    const fake = createFakeDb({ now: () => new Date('2026-10-19T12:00:00Z') });
    const job = fake.insert('ingestionJob', { stage: 'discover', trigger: 'discovery', claimedBy: QUEUE_WORKER, status: 'running', startedAt: new Date('2026-10-19T11:59:00Z') });
    const runId = fake.insert('discoveryRun', { topic: 't', topicKey: 't', status: 'running', jobId: job.id, createdAt: new Date('2026-10-19T11:59:00Z') }).id as string;
    const deps = { fetcher: { request: async () => Promise.reject(new Error('no request expected')) }, allowedHosts: ['uni-obuda.hu'], embedder: null } as unknown as Parameters<typeof runDiscovery>[2];
    await expect(runDiscovery(fake.db, runId, deps)).rejects.toThrow(/is running in job/u);
    expect(fake.tables.ingestionJob).toHaveLength(1);
    // The worker's job has stopped (failed by the stale-job recovery): the run may be run here
    job.status = 'failed';
    const outcome = await runDiscovery(fake.db, runId, deps);
    expect(outcome.runId).toBe(runId);
    expect(fake.tables.ingestionJob).toHaveLength(2);
  });
});
