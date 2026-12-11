import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { createFetcher, embedderFor, enqueueJob, loadTokeniser, bm25Directory, versionDirectory, type PipelineDeps, type Tokeniser } from '@rag/ingestion';
import { XLM_R_TOKENISER } from '@rag/shared';
import { createFakeDb, type FakeDb } from '../../../packages/ingestion/src/pipeline/__fixtures__/fake-db.ts';
import { readIndexFile } from '../../../packages/retrieval/src/bm25/file.ts';
import { runLoop } from './loop.ts';

// Ingestion jobs through the worker loop (architecture.md, Sections 3.3, 5.1, 5.7 and 10.5): the
// loop enqueues the fetch job of a due source, claims it and runs the single-source fetcher with
// conditional requests over a fake site, then parse, chunk, embed, index and the atomic switch over
// the fake database and a files directory, with the pinned tokeniser and the embedding endpoint
// replaced by a fake. A job that fails is recorded as failed with its error. No network, no model,
// no database.

const CHUNK = { id: 'cfg-structure', name: 'structure-512-64', strategy: 'structure', size: 512, overlap: 64, tokeniser: XLM_R_TOKENISER };
const E5 = {
  id: 'emb-e5',
  name: 'e5_large',
  model: 'intfloat/multilingual-e5-large',
  endpoint: 'https://openrouter.ai/api/v1',
  provider: 'DeepInfra',
  dimensions: 4,
  passagePrefix: 'passage: ',
  queryPrefix: 'query: ',
  maxInputTokens: 512,
  threshold: null
};
const PAGE = 'https://nik.uni-obuda.hu/hataridok/';
const ROBOTS = 'https://nik.uni-obuda.hu/robots.txt';
const HTML = { 'content-type': 'text/html; charset=utf-8' };
const V1 = '<html><body><main><h1>Határidők</h1><p>A kérelmet a regisztrációs hét végéig kell benyújtani a Neptun rendszerben.</p></main></body></html>';
const V2 = '<html><body><main><h1>Határidők</h1><p>A kérelmet a szorgalmi időszak második hetének végéig kell benyújtani a Neptun rendszerben.</p></main></body></html>';
const HOUR = 60 * 60_000;

interface Answer {
  status: number;
  body?: string;
  headers?: Record<string, string>;
}

// A fake site: one page whose answer the test sets between fetches, every page request recorded
function fakeSite() {
  let answer: Answer = { status: 200, body: V1, headers: { ...HTML, etag: '"v1"', 'last-modified': 'Mon, 19 Oct 2026 08:00:00 GMT' } };
  const requests: Headers[] = [];
  const fetchFn: typeof fetch = async (input, init) => {
    const url = String(input);
    if (url === ROBOTS) return new Response('User-agent: *\nDisallow: /wp-admin/', { status: 200 });
    if (url !== PAGE) return new Response('not found', { status: 404 });
    requests.push(new Headers(init?.headers));
    const nullBody = answer.status === 304;
    return new Response(nullBody ? null : (answer.body ?? ''), { status: answer.status, headers: answer.headers ?? {} });
  };
  return { fetchFn, requests, answer: (next: Answer) => void (answer = next) };
}

// A fake embeddings endpoint: four dimensions derived from the text length, every input recorded
function fakeEmbeddings() {
  const inputs: string[] = [];
  const fetchFn: typeof fetch = async (_input, init) => {
    const body = JSON.parse(String(init?.body)) as { input: string[]; model: string };
    inputs.push(...body.input);
    return new Response(
      JSON.stringify({
        object: 'list',
        model: body.model,
        provider: 'DeepInfra',
        data: body.input.map((text, index) => ({ object: 'embedding', index, embedding: [0, 1, 2, 3].map(d => (text.length + d) / 100) })),
        usage: { prompt_tokens: 7 * body.input.length, total_tokens: 7 * body.input.length }
      }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    );
  };
  return { fetchFn, inputs };
}

let tokeniser: Tokeniser;
beforeAll(async () => {
  tokeniser = await loadTokeniser();
});

function harness(options: { source?: boolean } = {}) {
  let time = Date.parse('2026-10-19T10:00:00Z');
  const clock = { now: () => new Date(time), advance: (ms: number) => void (time += ms) };
  const fake: FakeDb = createFakeDb({ now: clock.now });
  const filesDir = mkdtempSync(join(tmpdir(), 'worker-files-'));
  const cacheDir = mkdtempSync(join(tmpdir(), 'worker-cache-'));
  fake.insert('chunkConfiguration', CHUNK);
  fake.insert('embeddingConfiguration', E5);
  fake.insert('activeConfiguration', { id: 1, chunkConfigurationId: CHUNK.id, embeddingConfigurationId: E5.id, retrievalMethod: 'hybrid', contextTokenBudget: 3000, candidates: 30, rrfK: 10, bm25Generation: 0 });
  if (options.source !== false) {
    fake.insert('source', { id: 'page', name: 'Határidők', kind: 'page', location: PAGE, reviewPolicy: 'auto', defaultDocumentType: 'procedure', defaultLanguage: 'hu', checkInterval: 60, enabled: true });
  }
  const site = fakeSite();
  const embeddings = fakeEmbeddings();
  const fetcher = createFetcher({
    allowedHosts: ['uni-obuda.hu'],
    filesDir,
    fetch: site.fetchFn,
    resolve: async () => ['193.224.70.5'],
    contact: 'assistant@example.org',
    now: clock.now,
    sleep: async ms => clock.advance(ms)
  });
  const deps: PipelineDeps = {
    filesDir,
    tokeniser: async () => tokeniser,
    embedderFor: embedding => embedderFor(embedding, { apiKey: 'k', tokeniser, cacheDir, fetch: embeddings.fetchFn, maxRetries: 0 }),
    fetcher,
    now: clock.now
  };
  const lines: Array<Record<string, unknown>> = [];
  // One pass of the loop: it enqueues what is due, runs every queued job and stops at the first idle poll
  const runUntilIdle = async (): Promise<Array<Record<string, unknown>>> => {
    const from = lines.length;
    const controller = new AbortController();
    await runLoop(fake.db, deps, { signal: controller.signal, log: line => lines.push(line), now: clock.now, sleep: async () => controller.abort(), pollMs: 1, scheduleMs: 0 });
    return lines.slice(from);
  };
  const jobs = () => fake.tables.ingestionJob.map(row => ({ stage: row.stage, status: row.status, documentsCount: row.documentsCount, chunksCount: row.chunksCount, error: row.error }));
  const events = () => fake.tables.registryEvent.map(row => row.action);
  return { fake, filesDir, clock, site, embeddings, deps, runUntilIdle, jobs, events };
}

describe('the worker loop over the fetcher and the pipeline', () => {
  it('fetches a due source and runs the changed page through parse, chunk, embed, index and switch; later checks find it unchanged, gone and back', async () => {
    const h = harness();

    // First run: the source is due, its page is new
    const first = await h.runUntilIdle();
    expect(first.map(line => line.event)).toEqual(['start', 'scheduled', 'job', 'stop']);
    expect(first[2]).toMatchObject({ event: 'job', stage: 'fetch', trigger: 'schedule', sourceId: 'page', status: 'succeeded', documentsCount: 1, chunksCount: 1 });
    expect(h.jobs()).toEqual([{ stage: 'fetch', status: 'succeeded', documentsCount: 1, chunksCount: 1, error: null }]);
    expect(h.fake.tables.ingestionJob[0]).toMatchObject({ startedAt: expect.any(Date), finishedAt: expect.any(Date) });

    // The fetcher: the document with the review policy of the source, the first version on the volume, the validators recorded
    const document = h.fake.tables.document[0]!;
    expect(document).toMatchObject({ sourceId: 'page', canonicalUrl: PAGE, title: 'Határidők', status: 'active', documentType: 'procedure', language: 'hu' });
    const v1 = h.fake.tables.documentVersion[0]!;
    expect(v1).toMatchObject({ documentId: document.id, version: 1, mimeType: 'text/html; charset=utf-8', parseStatus: 'parsed', supersededAt: null });
    expect(h.fake.tables.source[0]).toMatchObject({ lastStatus: '200', etag: '"v1"', lastModified: 'Mon, 19 Oct 2026 08:00:00 GMT', lastCheckedAt: expect.any(Date), lastChangeAt: expect.any(Date) });
    expect(h.site.requests[0]!.has('if-none-match')).toBe(false);

    // The stages: blocks on the volume, one chunk row, its vector, the index file of generation 1 and the switch
    expect(h.fake.tables.chunk).toHaveLength(1);
    expect(h.fake.tables.chunk[0]).toMatchObject({ documentVersionId: v1.id, chunkConfigurationId: CHUNK.id, language: 'hu' });
    expect(h.embeddings.inputs).toHaveLength(1);
    expect(h.embeddings.inputs[0]!.startsWith('passage: ')).toBe(true);
    expect([...h.fake.vectors.get('chunk_embedding_e5_large')!.keys()]).toEqual([h.fake.tables.chunk[0]!.id]);
    expect(readIndexFile(bm25Directory(h.filesDir), CHUNK.name, 1).chunks.map(chunk => chunk.id)).toEqual([h.fake.tables.chunk[0]!.id]);
    expect(document.currentVersionId).toBe(v1.id);
    expect(h.fake.tables.activeConfiguration[0]!.bm25Generation).toBe(1);
    expect(h.events()).toEqual(['discovered', 'changed']);

    // Not due yet: another pass enqueues nothing
    expect((await h.runUntilIdle()).map(line => line.event)).toEqual(['start', 'stop']);

    // Unchanged: the conditional request with the stored validators is answered 304
    h.clock.advance(HOUR + 60_000);
    h.site.answer({ status: 304 });
    const unchanged = await h.runUntilIdle();
    expect(unchanged.map(line => line.event)).toEqual(['start', 'scheduled', 'job', 'stop']);
    expect(unchanged[2]).toMatchObject({ status: 'skipped_unchanged', documentsCount: 1, chunksCount: 0 });
    expect(h.site.requests.at(-1)!.get('if-none-match')).toBe('"v1"');
    expect(h.site.requests.at(-1)!.get('if-modified-since')).toBe('Mon, 19 Oct 2026 08:00:00 GMT');
    expect(h.fake.tables.documentVersion).toHaveLength(1);
    expect(h.events().at(-1)).toBe('unchanged');

    // Changed: a new version is parsed, chunked, embedded and indexed under the next generation, then switched to (Section 5.7)
    h.clock.advance(HOUR + 60_000);
    h.site.answer({ status: 200, body: V2, headers: { ...HTML, etag: '"v2"' } });
    const changed = await h.runUntilIdle();
    expect(changed[2]).toMatchObject({ event: 'job', status: 'succeeded', documentsCount: 1, chunksCount: 1 });
    const v2 = h.fake.tables.documentVersion[1]!;
    expect(v2).toMatchObject({ documentId: document.id, version: 2, parseStatus: 'parsed' });
    expect(document.currentVersionId).toBe(v2.id);
    expect(v1.supersededAt).toEqual(h.clock.now());
    const generation2 = readIndexFile(bm25Directory(h.filesDir), CHUNK.name, 2);
    expect(generation2.chunks.map(chunk => chunk.filters.documentVersionId)).toEqual([v2.id]);
    expect(h.fake.tables.activeConfiguration[0]!.bm25Generation).toBe(2);
    expect(h.fake.tables.source[0]).toMatchObject({ lastStatus: '200', etag: '"v2"' });
    expect(h.events().slice(-1)).toEqual(['changed']);

    // Gone: a first 404 is a failed check, a second in a row marks the document missing; nothing is deleted
    h.clock.advance(HOUR + 60_000);
    h.site.answer({ status: 404, body: 'gone' });
    const firstMiss = await h.runUntilIdle();
    expect(firstMiss[2]).toMatchObject({ status: 'skipped_unchanged', documentsCount: 1 });
    expect(document.status).toBe('active');
    expect(h.fake.tables.source[0]!.lastStatus).toBe('404');
    h.clock.advance(HOUR + 60_000);
    const secondMiss = await h.runUntilIdle();
    expect(secondMiss[2]).toMatchObject({ status: 'succeeded', documentsCount: 1, chunksCount: 0 });
    expect(document.status).toBe('missing');
    expect(h.events().slice(-2)).toEqual(['failed', 'missing']);
    expect(h.fake.tables.document).toHaveLength(1);
    expect(h.fake.tables.documentVersion).toHaveLength(2);
    expect(document.currentVersionId).toBe(v2.id);

    // Back, with the same content: served again, nothing rebuilt
    h.clock.advance(HOUR + 60_000);
    h.site.answer({ status: 200, body: V2, headers: { ...HTML, etag: '"v2"' } });
    const back = await h.runUntilIdle();
    expect(back[2]).toMatchObject({ status: 'skipped_unchanged', documentsCount: 1 });
    expect(document.status).toBe('active');
    expect(h.events().slice(-2)).toEqual(['fetched', 'unchanged']);
    expect(h.fake.tables.documentVersion).toHaveLength(2);
    expect(h.fake.tables.activeConfiguration[0]!.bm25Generation).toBe(2);
    expect(h.jobs().map(job => job.status)).toEqual(['succeeded', 'skipped_unchanged', 'succeeded', 'skipped_unchanged', 'succeeded', 'skipped_unchanged']);
  });

  it('records a job that fails as failed with its error, and the loop goes on', async () => {
    const h = harness({ source: false });
    // A version whose original is not a supported format: the parse stage fails
    h.fake.insert('document', { id: 'd9', sourceId: 'src', canonicalUrl: 'https://nik.uni-obuda.hu/x.bin', title: 'Nem dokumentum', documentType: 'procedure', language: 'hu', status: 'active' });
    const filePath = `${versionDirectory('v9')}/original.bin`;
    mkdirSync(join(h.filesDir, versionDirectory('v9')), { recursive: true });
    writeFileSync(join(h.filesDir, filePath), Buffer.from('this is not a document in any supported format'));
    h.fake.insert('documentVersion', { id: 'v9', documentId: 'd9', version: 1, contentHash: 'h9', filePath, mimeType: 'application/octet-stream', parseStatus: 'pending' });
    await enqueueJob(h.fake.db, { stage: 'parse', trigger: 'administrator', documentId: 'd9' });

    const lines = await h.runUntilIdle();
    expect(lines.map(line => line.event)).toEqual(['start', 'job', 'stop']);
    expect(lines[1]).toMatchObject({ event: 'job', stage: 'parse', documentId: 'd9', status: 'failed', error: expect.stringMatching(/parse of version v9 failed/u) });
    expect(h.jobs()).toEqual([{ stage: 'parse', status: 'failed', documentsCount: 0, chunksCount: 0, error: expect.stringMatching(/parse of version v9 failed/u) }]);
    expect(h.fake.tables.ingestionJob[0]).toMatchObject({ finishedAt: expect.any(Date) });
    expect(h.fake.tables.documentVersion[0]).toMatchObject({ parseStatus: 'failed' });
    // Nothing was served: no chunk, no vector, no index generation
    expect(h.fake.tables.chunk).toHaveLength(0);
    expect(h.fake.tables.document[0]!.currentVersionId).toBeNull();
    expect(h.fake.tables.activeConfiguration[0]!.bm25Generation).toBe(0);
    expect(h.embeddings.inputs).toHaveLength(0);
  });
});
