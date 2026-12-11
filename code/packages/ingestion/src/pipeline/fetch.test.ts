import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createFakeDb, type FakeDb } from './__fixtures__/fake-db.ts';
import { createFetcher, listingLinks, PRODUCT_TOKEN, storedMimeType, userAgentFor, type Fetcher } from './fetch.ts';

interface Scripted {
  status: number;
  body?: string;
  headers?: Record<string, string>;
}

// A fake site: responses by URL, every request recorded with its headers
function fakeSite(routes: Record<string, Scripted | ((request: { headers: Headers; count: number }) => Scripted)>) {
  const requests: Array<{ url: string; headers: Headers }> = [];
  const counts = new Map<string, number>();
  const fetchFn: typeof fetch = async (input, init) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    requests.push({ url, headers });
    const count = (counts.get(url) ?? 0) + 1;
    counts.set(url, count);
    const route = routes[url];
    if (!route) return new Response('not found', { status: 404 });
    const scripted = typeof route === 'function' ? route({ headers, count }) : route;
    const nullBody = scripted.status === 204 || scripted.status === 205 || scripted.status === 304;
    return new Response(nullBody ? null : (scripted.body ?? ''), { status: scripted.status, headers: scripted.headers ?? {} });
  };
  return { requests, fetchFn };
}

const resolve = async (host: string) => (host.endsWith('uni-obuda.hu') ? ['193.224.70.5'] : ['10.0.0.1']);

function fetcherWith(fake: FakeDb, fetchFn: typeof fetch, extra: Partial<Parameters<typeof createFetcher>[0]> = {}): { fetcher: Fetcher; filesDir: string; sleeps: number[] } {
  const filesDir = mkdtempSync(join(tmpdir(), 'files-'));
  const sleeps: number[] = [];
  let clock = Date.parse('2026-10-19T10:00:00Z');
  const fetcher = createFetcher({
    allowedHosts: ['uni-obuda.hu'],
    filesDir,
    fetch: fetchFn,
    resolve,
    contact: 'assistant@example.org',
    now: () => new Date(clock),
    sleep: async ms => {
      sleeps.push(ms);
      clock += ms;
    },
    ...extra
  });
  void fake;
  return { fetcher, filesDir, sleeps };
}

const PAGE = 'https://nik.uni-obuda.hu/tanulmanyi-ugyek/';
const ROBOTS = 'https://nik.uni-obuda.hu/robots.txt';

function seedSource(fake: FakeDb, overrides: Record<string, unknown> = {}) {
  fake.insert('source', { id: 'src', name: 'Tanulmányi ügyek', kind: 'page', location: PAGE, reviewPolicy: 'auto', defaultDocumentType: 'procedure', defaultLanguage: 'hu', defaultProgrammes: [], checkInterval: 1440, ...overrides });
}

describe('fetcher requests', () => {
  it('sends the user agent with the contact, reads robots.txt once per host and waits a second between requests', async () => {
    const fake = createFakeDb();
    const { requests, fetchFn } = fakeSite({ [ROBOTS]: { status: 200, body: 'User-agent: *\nDisallow: /wp-admin/' }, [PAGE]: { status: 200, body: '<html><body><main><h1>Ügyek</h1></main></body></html>', headers: { 'content-type': 'text/html; charset=utf-8' } } });
    const { fetcher, sleeps } = fetcherWith(fake, fetchFn);
    const first = await fetcher.request(PAGE);
    const second = await fetcher.request(PAGE);
    expect(first.response.status).toBe(200);
    expect(second.url).toBe(PAGE);
    expect(requests.map(r => r.url)).toEqual([ROBOTS, PAGE, PAGE]);
    expect(requests[0]!.headers.get('user-agent')).toBe(userAgentFor('assistant@example.org'));
    expect(userAgentFor(undefined)).toContain(PRODUCT_TOKEN);
    expect(sleeps).toEqual([1000, 1000]);
  });

  it('honours robots.txt for its own token', async () => {
    const fake = createFakeDb();
    const { requests, fetchFn } = fakeSite({ [ROBOTS]: { status: 200, body: `User-agent: ${PRODUCT_TOKEN}\nDisallow: /tanulmanyi-ugyek/` }, [PAGE]: { status: 200 } });
    const { fetcher } = fetcherWith(fake, fetchFn);
    await expect(fetcher.request(PAGE)).rejects.toThrow(/disallowed by robots\.txt/);
    expect(requests.map(r => r.url)).toEqual([ROBOTS]);
  });

  it('follows redirects one by one and checks every hop against the guard', async () => {
    const fake = createFakeDb();
    const moved = 'https://nik.uni-obuda.hu/old/';
    const { requests, fetchFn } = fakeSite({
      [moved]: { status: 301, headers: { location: '/tanulmanyi-ugyek/' } },
      [PAGE]: { status: 302, headers: { location: 'https://evil.example/steal' } }
    });
    const { fetcher } = fetcherWith(fake, fetchFn);
    await expect(fetcher.request(moved)).rejects.toThrow(/evil\.example.*not on the allow-list/);
    expect(requests.map(r => r.url)).toEqual([ROBOTS, moved, PAGE]);
  });

  it('refuses a source whose host is off the list or resolves privately before any request', async () => {
    const fake = createFakeDb();
    const { requests, fetchFn } = fakeSite({});
    const { fetcher } = fetcherWith(fake, fetchFn);
    await expect(fetcher.request('https://example.org/')).rejects.toThrow(/not on the allow-list/);
    await expect(fetcher.request('http://localhost:3000/')).rejects.toThrow(/not on the allow-list/);
    expect(requests).toEqual([]);
  });
});

describe('fetchSource', () => {
  it('creates the document and the first version from a 200 answer and records the validators', async () => {
    const fake = createFakeDb();
    seedSource(fake);
    const { requests, fetchFn } = fakeSite({ [PAGE]: { status: 200, body: '<html><body>v1</body></html>', headers: { 'content-type': 'text/html; charset=utf-8', etag: '"e1"', 'last-modified': 'Mon, 19 Oct 2026 08:00:00 GMT' } } });
    const { fetcher, filesDir } = fetcherWith(fake, fetchFn);

    const result = await fetcher.fetchSource(fake.db, 'src');
    expect(result).toMatchObject({ outcome: 'changed', status: 200, version: 1, documentCreated: true });
    expect(requests.find(r => r.url === PAGE)!.headers.has('if-none-match')).toBe(false);
    const document = fake.tables.document[0]!;
    expect(document).toMatchObject({ sourceId: 'src', canonicalUrl: PAGE, title: 'Tanulmányi ügyek', status: 'active', documentType: 'procedure', language: 'hu', currentVersionId: null });
    const version = fake.tables.documentVersion[0]!;
    expect(version).toMatchObject({ documentId: document.id, version: 1, mimeType: 'text/html; charset=utf-8', parseStatus: 'pending' });
    expect(readFileSync(join(filesDir, version.filePath as string), 'utf8')).toBe('<html><body>v1</body></html>');
    expect(fake.tables.source[0]).toMatchObject({ lastStatus: '200', etag: '"e1"', lastModified: 'Mon, 19 Oct 2026 08:00:00 GMT' });
    // One second after the start: the page request waited for the polite interval after robots.txt
    expect(fake.tables.source[0]!.lastChangeAt).toEqual(new Date('2026-10-19T10:00:01Z'));
    expect(fake.tables.registryEvent.map(e => e.action)).toEqual(['discovered', 'changed']);
  });

  it('sends the stored validators and records unchanged on 304 and on an equal hash', async () => {
    const fake = createFakeDb();
    seedSource(fake, { etag: '"e1"', lastModified: 'Mon, 19 Oct 2026 08:00:00 GMT' });
    fake.insert('document', { id: 'doc', sourceId: 'src', canonicalUrl: PAGE, title: 'T', documentType: 'procedure', language: 'hu', status: 'active', currentVersionId: 'v1' });
    fake.insert('documentVersion', { id: 'v1', documentId: 'doc', version: 1, contentHash: '3c3e4b1c8d0e26c7a8a2b1d1a57b1a3a8b2c9a0f6f4d7c7c2d5c3b1f3a3a8c21', filePath: 'documents/v1/original.html', mimeType: 'text/html', parseStatus: 'parsed' });
    let answer: Scripted = { status: 304 };
    const { requests, fetchFn } = fakeSite({ [PAGE]: () => answer });
    const { fetcher } = fetcherWith(fake, fetchFn);

    expect(await fetcher.fetchSource(fake.db, 'src')).toEqual({ outcome: 'unchanged', status: 304, documentId: 'doc' });
    const headers = requests.find(r => r.url === PAGE)!.headers;
    expect(headers.get('if-none-match')).toBe('"e1"');
    expect(headers.get('if-modified-since')).toBe('Mon, 19 Oct 2026 08:00:00 GMT');
    expect(fake.tables.source[0]!.lastStatus).toBe('304');

    // The same bytes under a new ETag: the hash decides
    const body = '<html><body>same</body></html>';
    const { createHash } = await import('node:crypto');
    fake.tables.documentVersion[0]!.contentHash = createHash('sha256').update(body).digest('hex');
    answer = { status: 200, body, headers: { etag: '"e2"', 'content-type': 'text/html' } };
    expect(await fetcher.fetchSource(fake.db, 'src')).toEqual({ outcome: 'unchanged', status: 200, documentId: 'doc' });
    expect(fake.tables.documentVersion).toHaveLength(1);
    expect(fake.tables.source[0]).toMatchObject({ lastStatus: '200', etag: '"e2"', lastChangeAt: null });
    expect(fake.tables.registryEvent.map(e => e.action)).toEqual(['unchanged', 'unchanged']);
  });

  it('creates the next version when the content changed, leaving the current one in place until the switch', async () => {
    const fake = createFakeDb();
    seedSource(fake);
    fake.insert('document', { id: 'doc', sourceId: 'src', canonicalUrl: PAGE, title: 'T', documentType: 'procedure', language: 'hu', status: 'active', currentVersionId: 'v1' });
    fake.insert('documentVersion', { id: 'v1', documentId: 'doc', version: 1, contentHash: 'old', filePath: 'documents/v1/original.html', mimeType: 'text/html', parseStatus: 'parsed' });
    const { fetchFn } = fakeSite({ [PAGE]: { status: 200, body: '<html>new</html>', headers: { 'content-type': 'text/html' } } });
    const { fetcher, filesDir } = fetcherWith(fake, fetchFn);

    const result = await fetcher.fetchSource(fake.db, 'src');
    expect(result).toMatchObject({ outcome: 'changed', documentId: 'doc', version: 2, documentCreated: false });
    expect(fake.tables.document[0]!.currentVersionId).toBe('v1');
    const created = fake.tables.documentVersion[1]!;
    expect(created).toMatchObject({ version: 2, parseStatus: 'pending' });
    expect(existsSync(join(filesDir, created.filePath as string))).toBe(true);
    expect(fake.tables.registryEvent.map(e => e.action)).toEqual(['changed']);
  });

  it('marks the document missing on the second 404 in a row, never deletes it, and restores it when it answers again', async () => {
    const fake = createFakeDb();
    seedSource(fake);
    fake.insert('document', { id: 'doc', sourceId: 'src', canonicalUrl: PAGE, title: 'T', documentType: 'procedure', language: 'hu', status: 'active', currentVersionId: 'v1' });
    fake.insert('documentVersion', { id: 'v1', documentId: 'doc', version: 1, contentHash: 'old', filePath: 'documents/v1/original.html', mimeType: 'text/html', parseStatus: 'parsed' });
    let answer: Scripted = { status: 404 };
    const { fetchFn } = fakeSite({ [PAGE]: () => answer });
    const { fetcher } = fetcherWith(fake, fetchFn);

    expect(await fetcher.fetchSource(fake.db, 'src')).toEqual({ outcome: 'not_found', status: 404, documentId: 'doc' });
    expect(fake.tables.document[0]!.status).toBe('active');
    expect(fake.tables.source[0]!.lastStatus).toBe('404');
    expect(await fetcher.fetchSource(fake.db, 'src')).toEqual({ outcome: 'missing', status: 404, documentId: 'doc' });
    expect(fake.tables.document[0]!.status).toBe('missing');
    expect(fake.tables.document).toHaveLength(1);
    expect(fake.tables.documentVersion).toHaveLength(1);

    answer = { status: 200, body: '<html>back</html>', headers: { 'content-type': 'text/html' } };
    expect(await fetcher.fetchSource(fake.db, 'src')).toMatchObject({ outcome: 'changed', version: 2 });
    expect(fake.tables.document[0]!.status).toBe('active');
    expect(fake.tables.registryEvent.map(e => e.action)).toEqual(['failed', 'missing', 'changed']);
  });

  it('keeps a document under review out of the served set after two 404 answers', async () => {
    const fake = createFakeDb();
    seedSource(fake, { reviewPolicy: 'review', lastStatus: '404' });
    fake.insert('document', { id: 'doc', sourceId: 'src', canonicalUrl: PAGE, title: 'T', documentType: 'procedure', language: 'hu', status: 'pending_review' });
    const { fetchFn } = fakeSite({ [PAGE]: { status: 404 } });
    const { fetcher } = fetcherWith(fake, fetchFn);
    expect(await fetcher.fetchSource(fake.db, 'src')).toEqual({ outcome: 'not_found', status: 404, documentId: 'doc' });
    expect(fake.tables.document[0]!.status).toBe('pending_review');
    expect(fake.tables.registryEvent.map(e => e.action)).toEqual(['failed']);
  });

  it('fails an upload source without a request', async () => {
    const fake = createFakeDb();
    seedSource(fake, { id: 'upload', kind: 'upload', location: 'https://nik.uni-obuda.hu/file.pdf' });
    const { requests, fetchFn } = fakeSite({});
    const { fetcher } = fetcherWith(fake, fetchFn);
    expect(await fetcher.fetchSource(fake.db, 'upload')).toMatchObject({ outcome: 'failed', error: expect.stringMatching(/upload source/) });
    expect(requests).toEqual([]);
    expect(fake.tables.registryEvent.map(e => `${e.subject as string}:${e.action as string}`)).toEqual(['source:failed']);
  });

  it('fails a pasted text without a request', async () => {
    const fake = createFakeDb();
    seedSource(fake, { id: 'text', kind: 'text', location: 'text:0001' });
    const { requests, fetchFn } = fakeSite({});
    const { fetcher } = fetcherWith(fake, fetchFn);
    expect(await fetcher.fetchSource(fake.db, 'text')).toMatchObject({ outcome: 'failed', error: expect.stringMatching(/pasted text/) });
    expect(requests).toEqual([]);
  });

  it('records a refused URL and a server error as failed checks', async () => {
    const fake = createFakeDb();
    seedSource(fake, { id: 'off', location: 'https://example.org/page' });
    seedSource(fake, { id: 'err', location: PAGE });
    const { fetchFn } = fakeSite({ [PAGE]: { status: 503 } });
    const { fetcher } = fetcherWith(fake, fetchFn);
    expect(await fetcher.fetchSource(fake.db, 'off')).toMatchObject({ outcome: 'failed', status: null, error: expect.stringMatching(/allow-list/) });
    expect(await fetcher.fetchSource(fake.db, 'err')).toEqual({ outcome: 'failed', status: 503, error: 'HTTP 503' });
    expect(fake.tables.source.find(row => row.id === 'err')!.lastStatus).toBe('503');
    expect(fake.tables.source.find(row => row.id === 'off')!.lastCheckedAt).toBeInstanceOf(Date);
  });

  it('counts the failed checks in a row, marks nothing itself and resets the count on an answer it can use', async () => {
    const fake = createFakeDb();
    seedSource(fake);
    let answer: Scripted = { status: 503 };
    const { fetchFn } = fakeSite({ [PAGE]: () => answer });
    const { fetcher } = fetcherWith(fake, fetchFn);
    await fetcher.fetchSource(fake.db, 'src');
    await fetcher.fetchSource(fake.db, 'src');
    answer = { status: 404 };
    await fetcher.fetchSource(fake.db, 'src');
    expect(fake.tables.source[0]!.consecutiveFailures).toBe(3);
    answer = { status: 304 };
    await fetcher.fetchSource(fake.db, 'src');
    expect(fake.tables.source[0]!.consecutiveFailures).toBe(0);
  });

  it('keeps the charset of the answer on the version, so that a header-only ISO-8859-2 page is decoded right', async () => {
    expect(storedMimeType('Text/HTML; Charset="ISO-8859-2"; boundary=x')).toBe('text/html; charset=iso-8859-2');
    expect(storedMimeType('application/pdf')).toBe('application/pdf');
    expect(storedMimeType(null)).toBe('application/octet-stream');
    const fake = createFakeDb();
    seedSource(fake);
    const { fetchFn } = fakeSite({ [PAGE]: { status: 200, body: 'x', headers: { 'content-type': 'text/html; charset=windows-1250' } } });
    const { fetcher } = fetcherWith(fake, fetchFn);
    await fetcher.fetchSource(fake.db, 'src');
    expect(fake.tables.documentVersion[0]!.mimeType).toBe('text/html; charset=windows-1250');
    expect(fake.tables.documentVersion[0]!.filePath).toMatch(/original\.html$/);
  });
});

describe('fetcher limits (D6) and the pinned connection (D9)', () => {
  it('gives up on a host that never answers, and on a body that never ends, within the deadline', async () => {
    const fake = createFakeDb();
    seedSource(fake);
    const hanging: typeof fetch = async (input, init) => {
      if (String(input) === ROBOTS) return new Response('', { status: 404 });
      return new Promise<Response>((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(new Error('aborted'))));
    };
    const { fetcher } = fetcherWith(fake, hanging, { timeoutMs: 50 });
    await expect(fetcher.request(PAGE)).rejects.toThrow(/no complete answer within/);
    const result = await fetcher.fetchSource(fake.db, 'src');
    expect(result).toMatchObject({ outcome: 'failed', status: null, error: expect.stringMatching(/no complete answer/) });
    expect(fake.tables.source[0]!.consecutiveFailures).toBe(1);

    // Headers arrive, the body stalls
    const stalling: typeof fetch = async input => {
      if (String(input) === ROBOTS) return new Response('', { status: 404 });
      const body = new ReadableStream<Uint8Array>({ start: controller => controller.enqueue(new TextEncoder().encode('<html>')) });
      return new Response(body, { status: 200, headers: { 'content-type': 'text/html' } });
    };
    const second = fetcherWith(fake, stalling, { timeoutMs: 50 });
    await expect(second.fetcher.request(PAGE)).rejects.toThrow(/no complete answer/);
  });

  it('reads the body in chunks and stops at the cap, whatever Content-Length says', async () => {
    const fake = createFakeDb();
    seedSource(fake);
    const big = 'x'.repeat(5000);
    const chunked: typeof fetch = async input => {
      if (String(input) === ROBOTS) return new Response('', { status: 404 });
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          for (let i = 0; i < 5; i++) controller.enqueue(new TextEncoder().encode(big.slice(i * 1000, (i + 1) * 1000)));
          controller.close();
        }
      });
      // No Content-Length: the answer is chunked
      return new Response(body, { status: 200, headers: { 'content-type': 'text/html' } });
    };
    const { fetcher } = fetcherWith(fake, chunked, { maxBodyBytes: 2500 });
    await expect(fetcher.request(PAGE)).rejects.toThrow(/exceeds the limit of 2500 bytes/);
    expect(await fetcher.fetchSource(fake.db, 'src')).toMatchObject({ outcome: 'failed', error: expect.stringMatching(/exceeds the limit/) });
    expect(fake.tables.documentVersion).toHaveLength(0);

    const declared: typeof fetch = async input => (String(input) === ROBOTS ? new Response('', { status: 404 }) : new Response('small', { status: 200, headers: { 'content-length': '999999' } }));
    const second = fetcherWith(fake, declared, { maxBodyBytes: 2500 });
    await expect(second.fetcher.request(PAGE)).rejects.toThrow(/body of 999999 bytes exceeds the limit of 2500/);
  });

  it('connects to the address the guard checked and resolves the host once per request', async () => {
    let lookups = 0;
    // A rebinding name: public to the first lookup, private to every later one
    const rebinding = async () => (lookups++ === 0 ? ['193.224.70.5'] : ['127.0.0.1']);
    const seen: Array<{ url: string; address: string }> = [];
    const transport = async (url: URL, init: { address: string }) => {
      seen.push({ url: url.href, address: init.address });
      return new Response(url.pathname === '/robots.txt' ? '' : 'page', { status: url.pathname === '/robots.txt' ? 404 : 200 });
    };
    const filesDir = mkdtempSync(join(tmpdir(), 'files-'));
    const fetcher = createFetcher({ allowedHosts: ['uni-obuda.hu'], filesDir, transport, resolve: rebinding, minIntervalMs: 0 });
    // robots.txt took the public answer and went to that address; the page lookup is the rebinding one and is refused before any connection
    await expect(fetcher.request(PAGE)).rejects.toThrow(/private, loopback or link-local/);
    expect(seen).toEqual([{ url: ROBOTS, address: '193.224.70.5' }]);
  });

  it('sends the request to the pinned address with the host name in the Host header', async () => {
    const { createServer } = await import('node:http');
    const { pinnedTransport } = await import('./transport.ts');
    const hosts: string[] = [];
    const server = createServer((request, response) => {
      hosts.push(request.headers.host ?? '');
      response.writeHead(200, { 'content-type': 'text/plain', 'set-cookie': ['a=1', 'b=2'] });
      response.end('pinned');
    });
    await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
    const port = (server.address() as { port: number }).port;
    try {
      const response = await pinnedTransport(new URL(`http://nik.uni-obuda.hu:${port}/x`), { headers: { 'user-agent': 'test' }, signal: new AbortController().signal, address: '127.0.0.1' });
      expect(response.status).toBe(200);
      expect(await response.text()).toBe('pinned');
      expect(hosts).toEqual([`nik.uni-obuda.hu:${port}`]);
      await expect(pinnedTransport(new URL('http://nik.uni-obuda.hu/'), { headers: {}, signal: new AbortController().signal, address: 'not-an-address' })).rejects.toThrow(/not an address/);
    } finally {
      await new Promise<void>(done => server.close(() => done()));
    }
  });
});

describe('robots.txt (D17)', () => {
  it('keeps the rules for a day and reads them again after that', async () => {
    const { requests, fetchFn } = fakeSite({ [ROBOTS]: { status: 200, body: 'User-agent: *\nDisallow: /private/' }, [PAGE]: { status: 200, body: 'p' } });
    let clock = Date.parse('2026-10-19T10:00:00Z');
    const filesDir = mkdtempSync(join(tmpdir(), 'files-'));
    const fetcher = createFetcher({ allowedHosts: ['uni-obuda.hu'], filesDir, fetch: fetchFn, resolve, now: () => new Date(clock), sleep: async ms => void (clock += ms), robotsTtlMs: 60_000 });
    await fetcher.request(PAGE);
    await fetcher.request(PAGE);
    clock += 61_000;
    await fetcher.request(PAGE);
    expect(requests.map(r => r.url)).toEqual([ROBOTS, PAGE, PAGE, ROBOTS, PAGE]);
  });

  it('treats an unreachable robots.txt as disallowing the host for that run only', async () => {
    const fake = createFakeDb();
    seedSource(fake);
    let robots: Scripted = { status: 503 };
    const { requests, fetchFn } = fakeSite({ [ROBOTS]: () => robots, [PAGE]: { status: 200, body: '<html>p</html>', headers: { 'content-type': 'text/html' } } });
    const { fetcher } = fetcherWith(fake, fetchFn);
    expect(await fetcher.fetchSource(fake.db, 'src')).toMatchObject({ outcome: 'failed', error: expect.stringMatching(/robots\.txt answered HTTP 503; nothing is fetched from the host in this run/) });
    expect(requests.map(r => r.url)).toEqual([ROBOTS]);
    // The next run asks again, and a readable answer lets the page through
    robots = { status: 200, body: 'User-agent: *\nDisallow:' };
    expect(await fetcher.fetchSource(fake.db, 'src')).toMatchObject({ outcome: 'changed' });
    expect(requests.map(r => r.url)).toEqual([ROBOTS, ROBOTS, PAGE]);

    // A network error disallows as well
    const failing: typeof fetch = async input => {
      if (String(input) === ROBOTS) throw new Error('connection reset');
      return new Response('x', { status: 200 });
    };
    const other = fetcherWith(fake, failing);
    await expect(other.fetcher.request(PAGE)).rejects.toThrow(/robots\.txt could not be read: connection reset/);
  });
});

describe('fetcher writes (D8, item 28)', () => {
  it('records nothing of the old address once an administrator changed it during the fetch', async () => {
    const fake = createFakeDb();
    seedSource(fake, { etag: '"old"' });
    const { fetchFn } = fakeSite({
      [PAGE]: () => {
        // The administrator saves a new address while the answer is on its way
        Object.assign(fake.tables.source[0]!, { location: 'https://nik.uni-obuda.hu/uj/', etag: null, version: 2 });
        return { status: 200, body: '<html>old address</html>', headers: { 'content-type': 'text/html', etag: '"from-old"' } };
      }
    });
    const { fetcher } = fetcherWith(fake, fetchFn);
    expect(await fetcher.fetchSource(fake.db, 'src')).toMatchObject({ outcome: 'failed', error: expect.stringMatching(/address of the source changed/) });
    expect(fake.tables.source[0]).toMatchObject({ location: 'https://nik.uni-obuda.hu/uj/', etag: null, lastStatus: null });
    expect(fake.tables.documentVersion).toHaveLength(0);
  });

  it('raises the version of a document it marks missing, so a stale administrator edit is refused', async () => {
    const fake = createFakeDb();
    seedSource(fake, { lastStatus: '404' });
    fake.insert('document', { id: 'doc', sourceId: 'src', canonicalUrl: PAGE, title: 'T', documentType: 'procedure', language: 'hu', status: 'active', currentVersionId: 'v1', version: 4 });
    const { fetchFn } = fakeSite({ [PAGE]: { status: 404 } });
    const { fetcher } = fetcherWith(fake, fetchFn);
    expect(await fetcher.fetchSource(fake.db, 'src')).toMatchObject({ outcome: 'missing' });
    expect(fake.tables.document[0]).toMatchObject({ status: 'missing', version: 5 });
  });

  it('never marks missing a document an administrator excluded after the fetcher read it', async () => {
    const fake = createFakeDb();
    seedSource(fake, { lastStatus: '404' });
    fake.insert('document', { id: 'doc', sourceId: 'src', canonicalUrl: PAGE, title: 'T', documentType: 'procedure', language: 'hu', status: 'active', currentVersionId: 'v1', version: 1 });
    const { fetchFn } = fakeSite({
      [PAGE]: () => {
        // The exclusion commits while the fetcher waits for the answer
        Object.assign(fake.tables.document[0]!, { status: 'excluded', version: 2 });
        return { status: 404 };
      }
    });
    const { fetcher } = fetcherWith(fake, fetchFn);
    expect(await fetcher.fetchSource(fake.db, 'src')).toMatchObject({ outcome: 'not_found' });
    expect(fake.tables.document[0]).toMatchObject({ status: 'excluded', version: 2 });
  });
});

describe('listing discovery (item 7)', () => {
  const LISTING = 'https://nik.uni-obuda.hu/szabalyzatok/';
  const A = 'https://nik.uni-obuda.hu/files/a.pdf';
  const B = 'https://nik.uni-obuda.hu/files/b.pdf';
  const D = 'https://nik.uni-obuda.hu/files/d.pdf';
  const page = (links: string[]) =>
    `<html><body><main><h1>Szabalyzatok</h1>${links.map(link => `<a href="${link}">${link}</a>`).join('')}<a href="/files/c.docx">c</a><a href="/other/x.pdf">x</a><a href="mailto:a@b.hu">m</a><a href="https://example.org/files/e.pdf">e</a><a href="#top">top</a></main></body></html>`;
  const pdf = (text: string) => `%PDF-1.4 ${text}`;

  it('keeps the links of the include rule, resolved, on the allowed hosts and without duplicates', () => {
    const html = page(['/files/a.pdf', 'b.pdf#p2', '/files/a.pdf', 'https://www.uni-obuda.hu/files/f.PDF', '/files/page']);
    expect(listingLinks(html, 'https://nik.uni-obuda.hu/files/index.html', { prefix: '/files/', types: ['pdf'] }, ['uni-obuda.hu'])).toEqual({
      links: ['https://nik.uni-obuda.hu/files/a.pdf', 'https://nik.uni-obuda.hu/files/b.pdf', 'https://www.uni-obuda.hu/files/f.PDF'],
      truncated: false
    });
    expect(listingLinks(html, LISTING, { prefix: null, types: ['html', 'docx'] }, ['uni-obuda.hu']).links).toEqual(['https://nik.uni-obuda.hu/files/c.docx', 'https://nik.uni-obuda.hu/files/page']);
    expect(listingLinks(html, LISTING, { prefix: 'https://nik.uni-obuda.hu/other/', types: [] }, ['uni-obuda.hu']).links).toEqual(['https://nik.uni-obuda.hu/other/x.pdf']);
    expect(listingLinks(page(['/files/1.pdf', '/files/2.pdf', '/files/3.pdf']), LISTING, { prefix: '/files/', types: ['pdf'] }, ['uni-obuda.hu'], 2)).toEqual({ links: ['https://nik.uni-obuda.hu/files/1.pdf', 'https://nik.uni-obuda.hu/files/2.pdf'], truncated: true });
  });

  it('gains, changes and loses links: new documents under review, a new version, a delisted document missing, one discovery job', async () => {
    const fake = createFakeDb();
    fake.insert('source', { id: 'list', name: 'Szabalyzatok', kind: 'listing', location: LISTING, includePrefix: '/files/', includeTypes: ['pdf'], reviewPolicy: 'review', defaultDocumentType: 'regulation', defaultLanguage: 'hu', defaultProgrammes: [], checkInterval: 10080 });
    let listing = page(['/files/a.pdf', '/files/b.pdf']);
    let bodyB = pdf('B one');
    const { requests, fetchFn } = fakeSite({
      [LISTING]: () => ({ status: 200, body: listing, headers: { 'content-type': 'text/html; charset=utf-8' } }),
      [A]: { status: 200, body: pdf('A one'), headers: { 'content-type': 'application/pdf' } },
      [B]: () => ({ status: 200, body: bodyB, headers: { 'content-type': 'application/pdf' } }),
      [D]: { status: 200, body: pdf('D one'), headers: { 'content-type': 'application/pdf' } }
    });
    const { fetcher } = fetcherWith(fake, fetchFn);

    const first = await fetcher.fetchSource(fake.db, 'list');
    expect(first).toMatchObject({ outcome: 'listing', status: 200, links: 2, gained: 2, changed: 2, unchanged: 0, lost: 0, failed: 0 });
    expect(requests.map(r => r.url)).toEqual([ROBOTS, LISTING, A, B]);
    const docs = () => Object.fromEntries(fake.tables.document.map(row => [row.canonicalUrl as string, row]));
    expect(docs()[A]).toMatchObject({ status: 'pending_review', documentType: 'regulation', title: 'Szabalyzatok' });
    expect(fake.tables.documentVersion).toHaveLength(2);
    const jobs = fake.tables.ingestionJob;
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({ stage: 'parse', trigger: 'discovery', sourceId: 'list', documentId: null, status: 'queued' });
    if (first.outcome !== 'listing') throw new Error('not a listing outcome');
    expect(first.jobId).toBe(jobs[0]!.id);
    expect(fake.tables.registryEvent.map(e => `${e.subject as string}:${e.action as string}`)).toEqual(['document:discovered', 'document:changed', 'document:discovered', 'document:changed', 'source:fetched']);

    // A is approved and served; then the listing drops A, B changes and D appears
    Object.assign(docs()[A]!, { status: 'active' });
    listing = page(['/files/b.pdf', '/files/d.pdf']);
    bodyB = pdf('B two');
    fake.tables.ingestionJob[0]!.status = 'succeeded';
    const second = await fetcher.fetchSource(fake.db, 'list');
    expect(second).toMatchObject({ outcome: 'listing', links: 2, gained: 1, changed: 2, unchanged: 0, lost: 1, failed: 0 });
    expect(docs()[A]).toMatchObject({ status: 'missing', version: 2 });
    expect(docs()[D]).toMatchObject({ status: 'pending_review' });
    const versionsOfB = fake.tables.documentVersion.filter(row => row.documentId === docs()[B]!.id).map(row => row.version);
    expect(versionsOfB).toEqual([1, 2]);
    expect(fake.tables.ingestionJob.filter(job => job.status === 'queued')).toHaveLength(1);
    const missing = fake.tables.registryEvent.find(e => e.action === 'missing')!;
    expect(missing).toMatchObject({ subjectId: docs()[A]!.id, detail: { delisted: true } });

    // Nothing changed: a third check gains, changes and loses nothing and queues no job
    fake.tables.ingestionJob.forEach(job => (job.status = 'succeeded'));
    const third = await fetcher.fetchSource(fake.db, 'list');
    expect(third).toMatchObject({ outcome: 'listing', gained: 0, changed: 0, unchanged: 2, lost: 0, jobId: null });
    expect(fake.tables.ingestionJob.filter(job => job.status === 'queued')).toHaveLength(0);
  });

  it('asks every linked document with the validators of its own last answer and counts a 304 as unchanged', async () => {
    const fake = createFakeDb();
    fake.insert('source', { id: 'list', name: 'Szabalyzatok', kind: 'listing', location: LISTING, includePrefix: '/files/', includeTypes: ['pdf'], reviewPolicy: 'auto', defaultDocumentType: 'regulation', defaultLanguage: 'hu', defaultProgrammes: [], checkInterval: 10080 });
    const { requests, fetchFn } = fakeSite({
      [LISTING]: { status: 200, body: page(['/files/a.pdf']), headers: { 'content-type': 'text/html; charset=utf-8' } },
      [A]: ({ headers }) => (headers.get('if-none-match') === '"a1"' ? { status: 304 } : { status: 200, body: pdf('A one'), headers: { 'content-type': 'application/pdf', etag: '"a1"', 'last-modified': 'Mon, 19 Oct 2026 08:00:00 GMT' } })
    });
    const { fetcher } = fetcherWith(fake, fetchFn);
    expect(await fetcher.fetchSource(fake.db, 'list')).toMatchObject({ changed: 1, unchanged: 0 });
    expect(fake.tables.document[0]).toMatchObject({ etag: '"a1"', lastModified: 'Mon, 19 Oct 2026 08:00:00 GMT' });
    expect(requests.find(r => r.url === A)!.headers.has('if-none-match')).toBe(false);

    fake.tables.ingestionJob.forEach(job => (job.status = 'succeeded'));
    const second = await fetcher.fetchSource(fake.db, 'list');
    expect(second).toMatchObject({ changed: 0, unchanged: 1, failed: 0 });
    const asked = requests.filter(r => r.url === A)[1]!.headers;
    expect(asked.get('if-none-match')).toBe('"a1"');
    expect(asked.get('if-modified-since')).toBe('Mon, 19 Oct 2026 08:00:00 GMT');
    expect(fake.tables.documentVersion).toHaveLength(1);
  });
});

describe('an unserved newest version (a build that failed after the fetch)', () => {
  it('queues one document job when the source answers its content again: from the parse without chunks, from the embedding with them', async () => {
    const { createHash } = await import('node:crypto');
    const body = '<html><body>v2</body></html>';
    const fake = createFakeDb();
    seedSource(fake);
    fake.insert('activeConfiguration', { chunkConfigurationId: 'cc', embeddingConfigurationId: 'ec', bm25Generation: 1 });
    fake.insert('document', { id: 'doc', sourceId: 'src', canonicalUrl: PAGE, title: 'T', documentType: 'procedure', language: 'hu', status: 'active', currentVersionId: 'v1' });
    fake.insert('documentVersion', { id: 'v1', documentId: 'doc', version: 1, contentHash: 'old', filePath: 'documents/v1/original.html', mimeType: 'text/html', parseStatus: 'parsed' });
    fake.insert('documentVersion', { id: 'v2', documentId: 'doc', version: 2, contentHash: createHash('sha256').update(body).digest('hex'), filePath: 'documents/v2/original.html', mimeType: 'text/html', parseStatus: 'parsed' });
    const { fetchFn } = fakeSite({ [PAGE]: { status: 200, body, headers: { 'content-type': 'text/html' } } });
    const { fetcher } = fetcherWith(fake, fetchFn);

    expect(await fetcher.fetchSource(fake.db, 'src')).toMatchObject({ outcome: 'unchanged' });
    expect(fake.tables.ingestionJob).toHaveLength(1);
    expect(fake.tables.ingestionJob[0]).toMatchObject({ stage: 'parse', documentId: 'doc', sourceId: 'src', status: 'queued' });
    // While that job is open, another check queues nothing more
    await fetcher.fetchSource(fake.db, 'src');
    expect(fake.tables.ingestionJob).toHaveLength(1);

    // A build that failed within the day is not queued again at the next check
    fake.tables.ingestionJob[0]!.status = 'failed';
    fake.tables.ingestionJob[0]!.finishedAt = new Date('2026-10-19T09:00:00Z');
    fake.insert('chunk', { id: 'c1', documentVersionId: 'v2', chunkConfigurationId: 'cc' });
    await fetcher.fetchSource(fake.db, 'src');
    expect(fake.tables.ingestionJob).toHaveLength(1);
    // A day after the failure it is
    fake.tables.ingestionJob[0]!.finishedAt = new Date('2026-10-18T09:00:00Z');
    await fetcher.fetchSource(fake.db, 'src');
    expect(fake.tables.ingestionJob[1]).toMatchObject({ stage: 'embed', documentId: 'doc', status: 'queued' });

    // A served newest version, or one whose parse failed, queues nothing
    fake.tables.ingestionJob.forEach(job => (job.status = 'succeeded'));
    fake.tables.documentVersion[1]!.parseStatus = 'failed';
    await fetcher.fetchSource(fake.db, 'src');
    expect(fake.tables.ingestionJob).toHaveLength(2);
  });

  it('parses a version again, which may run OCR, at most once a day', async () => {
    const { createHash } = await import('node:crypto');
    const body = '<html><body>v2</body></html>';
    const fake = createFakeDb();
    seedSource(fake);
    fake.insert('activeConfiguration', { chunkConfigurationId: 'cc', embeddingConfigurationId: 'ec', bm25Generation: 1 });
    fake.insert('document', { id: 'doc', sourceId: 'src', canonicalUrl: PAGE, title: 'T', documentType: 'procedure', language: 'hu', status: 'active', currentVersionId: 'v1' });
    fake.insert('documentVersion', { id: 'v1', documentId: 'doc', version: 1, contentHash: 'old', filePath: 'documents/v1/original.html', mimeType: 'text/html', parseStatus: 'parsed' });
    fake.insert('documentVersion', { id: 'v2', documentId: 'doc', version: 2, contentHash: createHash('sha256').update(body).digest('hex'), filePath: 'documents/v2/original.html', mimeType: 'text/html', parseStatus: 'parsed' });
    // A parse of the document that succeeded this morning left no chunk of the active configuration
    fake.insert('ingestionJob', { stage: 'parse', trigger: 'discovery', sourceId: 'src', documentId: 'doc', status: 'succeeded', createdAt: new Date('2026-10-19T06:00:00Z'), finishedAt: new Date('2026-10-19T06:05:00Z') });
    const { fetchFn } = fakeSite({ [PAGE]: { status: 200, body, headers: { 'content-type': 'text/html' } } });
    const { fetcher } = fetcherWith(fake, fetchFn);
    await fetcher.fetchSource(fake.db, 'src');
    expect(fake.tables.ingestionJob).toHaveLength(1);
    fake.tables.ingestionJob[0]!.createdAt = new Date('2026-10-18T06:00:00Z');
    await fetcher.fetchSource(fake.db, 'src');
    expect(fake.tables.ingestionJob[1]).toMatchObject({ stage: 'parse', documentId: 'doc', status: 'queued' });
  });
});
