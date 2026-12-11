import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readIndexFile } from '@rag/retrieval';
import { XLM_R_TOKENISER, type Block } from '@rag/shared';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadTokeniser, type Tokeniser } from '../chunking/index.ts';
import { createFakeDb, type FakeDb } from './__fixtures__/fake-db.ts';
import { embedderFor } from './embed.ts';
import type { Fetcher } from './fetch.ts';
import { bm25Directory, writeBlocks } from './files.ts';
import type { JobRow } from './jobs.ts';
import { claimGeneration } from './indexer.ts';
import { configurationsFor, FROZEN_SNAPSHOT_REFUSED, IN_PLACE_REBUILD_REFUSED, UNQUEUED_STAGE_REFUSED, indexStage, isEvaluationConfiguration, runCorpusBuild, runJob, runVectorBuild, SOURCE_DISABLED_SKIPPED, switchStage, type PipelineDeps } from './run.ts';

const CHUNK = { id: 'cfg-structure', name: 'structure-512-64', strategy: 'structure', size: 512, overlap: 64, tokeniser: XLM_R_TOKENISER };
const E5 = { id: 'emb-e5', name: 'e5_large', model: 'intfloat/multilingual-e5-large', endpoint: 'https://openrouter.ai/api/v1', provider: 'DeepInfra', dimensions: 4, passagePrefix: 'passage: ', queryPrefix: 'query: ', maxInputTokens: 512, threshold: null };
const BGE = { id: 'emb-bge', name: 'bge_m3', model: 'BAAI/bge-m3', endpoint: 'https://openrouter.ai/api/v1', provider: 'Parasail', dimensions: 4, passagePrefix: '', queryPrefix: '', maxInputTokens: 8192, threshold: null };

const blocksOf = (title: string): Block[] => [
  { type: 'heading', level: 1, text: title, page: null },
  { type: 'paragraph', text: `${title}: a hallgató a félév első hetében iratkozik be a Neptun rendszerben.`, page: null }
];

function fakeEmbeddings() {
  const requests: string[][] = [];
  const fetchFn: typeof fetch = async (_input, init) => {
    const body = JSON.parse(String(init?.body)) as { input: string[]; model: string };
    requests.push(body.input);
    return new Response(
      JSON.stringify({ object: 'list', model: body.model, provider: 'DeepInfra', data: body.input.map((text, index) => ({ object: 'embedding', index, embedding: [0, 1, 2, 3].map(d => (text.length + d) / 100) })), usage: { prompt_tokens: 7 * body.input.length, total_tokens: 7 * body.input.length } }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    );
  };
  return { requests, fetchFn };
}

// Three served documents with their blocks on the volume and the MVP active configuration
function seed(fake: FakeDb, filesDir: string) {
  fake.insert('chunkConfiguration', CHUNK);
  fake.insert('embeddingConfiguration', E5);
  fake.insert('activeConfiguration', { id: 1, chunkConfigurationId: CHUNK.id, embeddingConfigurationId: E5.id, retrievalMethod: 'hybrid', contextTokenBudget: 3000, candidates: 30, rrfK: 10, bm25Generation: 0 });
  fake.insert('source', { id: 'src', name: 'snapshot', kind: 'upload', location: 'snapshot', enabled: false });
  for (const [n, title] of [['1', 'Beiratkozás'], ['2', 'Vizsgák'], ['3', 'Díjak']] as const) {
    fake.insert('document', { id: `d${n}`, sourceId: 'src', canonicalUrl: `u${n}`, title, documentType: 'procedure', language: 'hu', status: 'active', currentVersionId: `v${n}`, firstSeenAt: new Date(`2026-10-19T10:00:0${n}Z`) });
    fake.insert('documentVersion', { id: `v${n}`, documentId: `d${n}`, version: 1, contentHash: `h${n}`, filePath: `documents/v${n}/original.html`, mimeType: 'text/html', parseStatus: 'parsed' });
    writeBlocks(filesDir, `v${n}`, { blocks: blocksOf(title), pageCount: null, ocrPages: [], warnings: [] });
  }
}

const job = (overrides: Partial<JobRow>): JobRow => ({ id: 'job', sourceId: null, documentId: null, stage: 'chunk', status: 'running', trigger: 'administrator', requestedById: null, chunkConfigurationId: null, embeddingConfigurationId: null, startedAt: null, createdAt: new Date(), ...overrides });

describe('runJob and runCorpusBuild', () => {
  let tokeniser: Tokeniser;
  beforeAll(async () => {
    tokeniser = await loadTokeniser();
  });

  function depsFor(filesDir: string, fetchFn: typeof fetch, fetcher?: Fetcher): PipelineDeps {
    const cacheDir = mkdtempSync(join(tmpdir(), 'cache-'));
    return {
      filesDir,
      tokeniser: async () => tokeniser,
      embedderFor: embedding => embedderFor(embedding, { apiKey: 'k', tokeniser, cacheDir, fetch: fetchFn, maxRetries: 0 }),
      fetcher,
      now: () => new Date('2026-10-19T12:00:00Z')
    };
  }

  it('runs a whole-corpus build as one job row per stage and switches the active generation', async () => {
    const fake = createFakeDb();
    const filesDir = mkdtempSync(join(tmpdir(), 'files-'));
    seed(fake, filesDir);
    const { requests, fetchFn } = fakeEmbeddings();

    const summary = await runCorpusBuild(fake.db, { chunk: 'structure-512-64', embedding: 'e5_large' }, depsFor(filesDir, fetchFn));
    expect(summary).toMatchObject({ chunkConfiguration: 'structure-512-64', embeddingConfiguration: 'e5_large', documents: 3, chunks: 3, generation: 1, switched: true, activeGeneration: 1, truncated: 0, servedBy: ['DeepInfra'] });
    expect(summary.vectors).toEqual({ missing: 3, inserted: 3, embedded: 3, cached: 0 });
    expect(summary.tokens).toBe(21);
    expect(summary.costUsd).toBeCloseTo(21 / 1_000_000 * 0.01, 12);
    expect(summary.jobs.map(j => `${j.stage}:${j.status}`)).toEqual(['chunk:succeeded', 'embed:succeeded', 'index:succeeded', 'switch:succeeded']);
    expect(fake.tables.ingestionJob.map(row => [row.stage, row.status, row.chunkConfigurationId, row.embeddingConfigurationId])).toEqual([
      ['chunk', 'succeeded', CHUNK.id, E5.id],
      ['embed', 'succeeded', CHUNK.id, E5.id],
      ['index', 'succeeded', CHUNK.id, E5.id],
      ['switch', 'succeeded', CHUNK.id, E5.id]
    ]);
    expect(fake.tables.ingestionJob.every(row => row.startedAt instanceof Date && row.finishedAt instanceof Date)).toBe(true);
    expect(fake.tables.activeConfiguration[0]!.bm25Generation).toBe(1);
    expect(readIndexFile(bm25Directory(filesDir), 'structure-512-64', 1).chunks).toHaveLength(3);
    expect(requests.flat()).toHaveLength(3);

    // A second build pays nothing: every vector comes from the cache, and a new generation is switched to
    const again = await runCorpusBuild(fake.db, { chunk: 'structure-512-64', embedding: 'e5_large' }, depsFor(filesDir, fetchFn));
    expect(again.vectors).toMatchObject({ missing: 3, inserted: 3 });
    expect(again.generation).toBe(2);
    expect(fake.tables.activeConfiguration[0]!.bm25Generation).toBe(2);
  });

  it('embeds another configuration over the existing chunks without re-chunking, re-indexing or switching', async () => {
    const fake = createFakeDb();
    const filesDir = mkdtempSync(join(tmpdir(), 'files-'));
    seed(fake, filesDir);
    fake.insert('embeddingConfiguration', BGE);
    const { requests, fetchFn } = fakeEmbeddings();
    const deps = depsFor(filesDir, fetchFn);
    await expect(runVectorBuild(fake.db, { chunk: 'structure-512-64', embedding: 'bge_m3' }, deps)).rejects.toThrow(/no chunks exist/);

    await runCorpusBuild(fake.db, { chunk: 'structure-512-64', embedding: 'e5_large' }, deps);
    const chunkIds = fake.tables.chunk.map(row => row.id).sort();
    const jobsBefore = fake.tables.ingestionJob.length;

    const summary = await runVectorBuild(fake.db, { chunk: 'structure-512-64', embedding: 'bge_m3' }, deps);
    expect(summary).toMatchObject({ chunkConfiguration: 'structure-512-64', embeddingConfiguration: 'bge_m3', chunks: 3, truncated: 0, servedBy: ['DeepInfra'] });
    expect(summary.vectors).toEqual({ missing: 3, inserted: 3, embedded: 3, cached: 0 });
    expect(summary.jobs.map(j => `${j.stage}:${j.status}`)).toEqual(['embed:succeeded']);
    expect(fake.tables.ingestionJob).toHaveLength(jobsBefore + 1);
    expect(fake.tables.ingestionJob.at(-1)).toMatchObject({ stage: 'embed', status: 'succeeded', chunkConfigurationId: CHUNK.id, embeddingConfigurationId: BGE.id });
    // The chunk rows, the vectors of the first model and the served generation are untouched
    expect(fake.tables.chunk.map(row => row.id).sort()).toEqual(chunkIds);
    expect([...fake.vectors.get('chunk_embedding_e5_large')!.keys()].sort()).toEqual(chunkIds);
    expect([...fake.vectors.get('chunk_embedding_bge_m3')!.keys()].sort()).toEqual(chunkIds);
    expect(fake.tables.activeConfiguration[0]!.bm25Generation).toBe(1);
    expect(requests.flat()).toHaveLength(6);

    // Run again: nothing is missing, nothing is embedded
    const again = await runVectorBuild(fake.db, { chunk: 'structure-512-64', embedding: 'bge_m3' }, deps);
    expect(again.vectors).toEqual({ missing: 0, inserted: 0, embedded: 0, cached: 0 });
    expect(requests.flat()).toHaveLength(6);
  });

  it('limits the dry run to the first documents and does not switch', async () => {
    const fake = createFakeDb();
    const filesDir = mkdtempSync(join(tmpdir(), 'files-'));
    seed(fake, filesDir);
    const summary = await runCorpusBuild(fake.db, { chunk: 'structure-512-64', embedding: 'e5_large', limit: 2 }, depsFor(filesDir, fakeEmbeddings().fetchFn));
    expect(summary).toMatchObject({ documents: 2, chunks: 2, generation: 1, switched: false, activeGeneration: null });
    expect(fake.tables.chunk.map(row => row.documentVersionId)).toEqual(['v1', 'v2']);
    expect(fake.tables.activeConfiguration[0]!.bm25Generation).toBe(0);
    expect(summary.jobs.map(j => j.stage)).toEqual(['chunk', 'embed', 'index']);
  });

  it('runs a document job at the index stage as a rebuild and switch, and refuses one at the chunk stage', async () => {
    const fake = createFakeDb();
    const filesDir = mkdtempSync(join(tmpdir(), 'files-'));
    seed(fake, filesDir);
    const deps = depsFor(filesDir, fakeEmbeddings().fetchFn);
    await runCorpusBuild(fake.db, { chunk: 'structure-512-64', embedding: 'e5_large' }, deps);
    const chunkIds = fake.tables.chunk.map(row => row.id);

    const indexed = await runJob(fake.db, job({ stage: 'index', documentId: 'd2' }), deps);
    expect(indexed.outcome).toEqual({ status: 'succeeded', documentsCount: 1, chunksCount: 3 });
    expect(indexed.summary.chunk).toBeUndefined();
    expect(indexed.summary.index?.generation).toBe(2);
    expect(indexed.summary.switch).toMatchObject({ switched: 0, activeGeneration: 2 });
    expect(fake.tables.chunk.map(row => row.id)).toEqual(chunkIds);

    // A document chunk job would rewrite its served rows in place (round 1 gap 6): refused, nothing changes
    const rechunked = await runJob(fake.db, job({ stage: 'chunk', documentId: 'd2' }), deps);
    expect(rechunked.outcome).toEqual({ status: 'failed', error: IN_PLACE_REBUILD_REFUSED, chunksCount: 0 });
    expect(fake.tables.chunk.map(row => row.id)).toEqual(chunkIds);
  });

  it('never runs a guide or discover job from the queue, so no stage index of -1 reaches the pipeline', async () => {
    const fake = createFakeDb();
    const filesDir = mkdtempSync(join(tmpdir(), 'files-'));
    seed(fake, filesDir);
    const deps = depsFor(filesDir, fakeEmbeddings().fetchFn);
    await runCorpusBuild(fake.db, { chunk: 'structure-512-64', embedding: 'e5_large' }, deps);
    const chunkIds = fake.tables.chunk.map(row => row.id);
    for (const stage of ['guide', 'discover'] as const) {
      for (const scope of [{}, { documentId: 'd2' }, { sourceId: 'src' }]) {
        const result = await runJob(fake.db, job({ stage, ...scope }), deps);
        expect(result.outcome).toEqual({ status: 'failed', error: `${UNQUEUED_STAGE_REFUSED}: ${stage}`, chunksCount: 0 });
      }
    }
    expect(fake.tables.chunk.map(row => row.id)).toEqual(chunkIds);
  });

  it('runs a fetch job through parse, chunk, embed, index and switch when the content changed, and skips when unchanged', async () => {
    const fake = createFakeDb();
    const filesDir = mkdtempSync(join(tmpdir(), 'files-'));
    seed(fake, filesDir);
    const { fetchFn } = fakeEmbeddings();
    fake.insert('source', { id: 'page', name: 'Faculty page', kind: 'page', location: 'https://nik.uni-obuda.hu/x/', reviewPolicy: 'auto', defaultDocumentType: 'procedure', defaultLanguage: 'hu', checkInterval: 60 });
    let outcome: Awaited<ReturnType<Fetcher['fetchSource']>> = { outcome: 'unchanged', status: 304, documentId: null };
    const fetcher: Fetcher = {
      request: async () => {
        throw new Error('not used');
      },
      fetchSource: async () => outcome
    };
    const deps = depsFor(filesDir, fetchFn, fetcher);
    await runCorpusBuild(fake.db, { chunk: 'structure-512-64', embedding: 'e5_large' }, deps);

    const skipped = await runJob(fake.db, job({ stage: 'fetch', sourceId: 'page' }), deps);
    expect(skipped.outcome).toEqual({ status: 'skipped_unchanged', documentsCount: 0 });

    // A changed answer: the fetcher created the document and its pending version with the original on the volume
    fake.insert('document', { id: 'd4', sourceId: 'page', canonicalUrl: 'https://nik.uni-obuda.hu/x/', title: 'Faculty page', documentType: 'procedure', language: 'hu', status: 'active' });
    const { writeOriginal } = await import('./files.ts');
    const filePath = writeOriginal(filesDir, 'v4', 'text/html', Buffer.from('<html><body><main><h1>Határidők</h1><p>A kérelmet a regisztrációs hét végéig kell benyújtani a Neptun rendszerben, a tanulmányi osztály felé.</p></main></body></html>'));
    fake.insert('documentVersion', { id: 'v4', documentId: 'd4', version: 1, contentHash: 'h4', filePath, mimeType: 'text/html', parseStatus: 'pending' });
    outcome = { outcome: 'changed', status: 200, documentId: 'd4', versionId: 'v4', version: 1, documentCreated: true };

    const changed = await runJob(fake.db, job({ stage: 'fetch', sourceId: 'page' }), deps);
    expect(changed.outcome).toEqual({ status: 'succeeded', documentsCount: 1, chunksCount: 1 });
    expect(changed.summary.parse).toMatchObject({ versionId: 'v4', parseStatus: 'parsed', blocks: 2 });
    expect(fake.tables.documentVersion.find(row => row.id === 'v4')).toMatchObject({ parseStatus: 'parsed' });
    expect(fake.tables.document.find(row => row.id === 'd4')!.currentVersionId).toBe('v4');
    expect(changed.summary.switch).toMatchObject({ switched: 1, superseded: 0, activeGeneration: 2 });
    expect(readIndexFile(bm25Directory(filesDir), 'structure-512-64', 2).chunks).toHaveLength(4);

    const failed = await runJob(fake.db, job({ stage: 'fetch', sourceId: 'page' }), { ...deps, fetcher: undefined });
    expect(failed.outcome).toMatchObject({ status: 'failed', error: expect.stringMatching(/no fetcher/) });
  });

  it('refuses a whole-corpus job at the fetch stage and resolves the active configurations', async () => {
    const fake = createFakeDb();
    const filesDir = mkdtempSync(join(tmpdir(), 'files-'));
    seed(fake, filesDir);
    const deps = depsFor(filesDir, fakeEmbeddings().fetchFn);
    expect(await configurationsFor(fake.db, {})).toMatchObject({ chunk: { name: 'structure-512-64' }, embedding: { name: 'e5_large' } });
    const result = await runJob(fake.db, job({ stage: 'fetch' }), deps);
    expect(result.outcome).toMatchObject({ status: 'failed', error: expect.stringMatching(/cannot start at the fetch stage/) });
  });

  it('copies the edited metadata of a document into its chunk rows and the BM25 file on a re-index', async () => {
    const fake = createFakeDb();
    const filesDir = mkdtempSync(join(tmpdir(), 'files-'));
    seed(fake, filesDir);
    const deps = depsFor(filesDir, fakeEmbeddings().fetchFn);
    await runCorpusBuild(fake.db, { chunk: 'structure-512-64', embedding: 'e5_large' }, deps);
    // An administrator's edit: the edited fields are locked, so the derivation of the re-index keeps them
    Object.assign(fake.tables.document.find(row => row.id === 'd2')!, { documentType: 'regulation', programmes: ['MI-BSc'], language: 'en', validFrom: new Date('2026-09-01T00:00:00Z'), lockedFields: ['documentType', 'programmes', 'language', 'validFrom'] });

    const result = await runJob(fake.db, job({ stage: 'index', documentId: 'd2' }), deps);
    expect(result.outcome.status).toBe('succeeded');
    expect(result.summary.refreshed).toBe(1);
    expect(fake.tables.chunk.find(row => row.documentVersionId === 'v2')).toMatchObject({ documentType: 'regulation', programmes: ['MI-BSc'], language: 'en', validFrom: new Date('2026-09-01T00:00:00Z') });
    const record = readIndexFile(bm25Directory(filesDir), 'structure-512-64', 2).chunks.find(chunk => chunk.filters.documentVersionId === 'v2');
    expect(record?.filters).toMatchObject({ documentType: 'regulation', programmes: ['MI-BSc'], language: 'en', validFrom: '2026-09-01' });
    // The other documents keep their values
    expect(fake.tables.chunk.find(row => row.documentVersionId === 'v1')).toMatchObject({ documentType: 'procedure', language: 'hu' });
  });

  describe('fetch jobs', () => {
    const PAGE_HTML = '<html><body><main><h1>Határidők 2026/2027</h1><p>A kérelmet a regisztrációs hét végéig kell benyújtani a Neptun rendszerben, a tanulmányi osztály felé.</p></main></body></html>';

    // A fetcher that writes the given body as the next version of the page's one document, as the real one does
    async function pageSetup(options: { reviewPolicy?: 'auto' | 'review'; lockedFields?: string[]; body?: string } = {}) {
      const fake = createFakeDb();
      const filesDir = mkdtempSync(join(tmpdir(), 'files-'));
      seed(fake, filesDir);
      fake.insert('source', { id: 'page', name: 'Faculty page', kind: 'page', location: 'https://nik.uni-obuda.hu/x/', reviewPolicy: options.reviewPolicy ?? 'auto', defaultDocumentType: 'procedure', defaultLanguage: 'hu', checkInterval: 60 });
      fake.insert('document', { id: 'd4', sourceId: 'page', canonicalUrl: 'https://nik.uni-obuda.hu/x/', title: 'Faculty page', documentType: 'procedure', language: 'hu', status: options.reviewPolicy === 'review' ? 'pending_review' : 'active', lockedFields: options.lockedFields ?? [] });
      const { writeOriginal } = await import('./files.ts');
      let n = 0;
      const fetcher: Fetcher = {
        request: async () => {
          throw new Error('not used');
        },
        fetchSource: async () => {
          n++;
          const id = `v4-${n}`;
          const filePath = writeOriginal(filesDir, id, 'text/html', Buffer.from(options.body ?? PAGE_HTML));
          fake.insert('documentVersion', { id, documentId: 'd4', version: n, contentHash: id, filePath, mimeType: 'text/html', parseStatus: 'pending' });
          return { outcome: 'changed', status: 200, documentId: 'd4', versionId: id, version: n, documentCreated: n === 1 };
        }
      };
      const deps = depsFor(filesDir, fakeEmbeddings().fetchFn, fetcher);
      await runCorpusBuild(fake.db, { chunk: 'structure-512-64', embedding: 'e5_large' }, deps);
      return { fake, filesDir, deps, document: () => fake.tables.document.find(row => row.id === 'd4')! };
    }

    it('derives the metadata of a fetched version into the unlocked fields and keeps an edited field as edited', async () => {
      const { fake, deps, document } = await pageSetup({ lockedFields: ['title'] });
      const result = await runJob(fake.db, job({ stage: 'fetch', sourceId: 'page' }), deps);
      expect(result.outcome.status).toBe('succeeded');
      expect(result.summary.metadata).toEqual({ changed: ['validFrom', 'validTo'], kept: ['title'] });
      expect(document()).toMatchObject({ title: 'Faculty page', validFrom: new Date('2026-09-01T00:00:00Z'), validTo: new Date('2027-08-31T00:00:00Z'), currentVersionId: 'v4-1' });
      expect(fake.tables.chunk.find(row => row.documentVersionId === 'v4-1')).toMatchObject({ validFrom: new Date('2026-09-01T00:00:00Z') });
    });

    it('skips a fetch whose source was disabled after queueing, with the reason', async () => {
      const { fake, deps } = await pageSetup();
      fake.tables.source.find(row => row.id === 'page')!.enabled = false;
      const result = await runJob(fake.db, job({ stage: 'fetch', sourceId: 'page' }), deps);
      expect(result.outcome).toEqual({ status: 'skipped_unchanged', note: SOURCE_DISABLED_SKIPPED });
      expect(fake.tables.documentVersion.filter(row => row.documentId === 'd4')).toHaveLength(0);
    });

    it('never makes an empty parse current', async () => {
      const { fake, deps, document } = await pageSetup({ body: '<html><body></body></html>' });
      const result = await runJob(fake.db, job({ stage: 'fetch', sourceId: 'page' }), deps);
      expect(result.outcome).toMatchObject({ status: 'failed', error: expect.stringMatching(/produced no block|failed/) });
      expect(fake.tables.documentVersion.find(row => row.id === 'v4-1')).toMatchObject({ parseStatus: 'failed' });
      expect(document().currentVersionId).toBeNull();
      // A later index job of the document does not pick the failed version
      const indexed = await runJob(fake.db, job({ stage: 'index', documentId: 'd4' }), deps);
      expect(indexed.outcome).toMatchObject({ status: 'failed', error: expect.stringMatching(/no parsed version/) });
      expect(document().currentVersionId).toBeNull();
    });

    it('gives a document under review no current version until it is approved, then the index job switches to it', async () => {
      const { fake, deps, document, filesDir } = await pageSetup({ reviewPolicy: 'review' });
      const result = await runJob(fake.db, job({ stage: 'fetch', sourceId: 'page' }), deps);
      expect(result.outcome.status).toBe('succeeded');
      expect(result.summary.switch).toMatchObject({ switched: 0 });
      expect(document()).toMatchObject({ status: 'pending_review', currentVersionId: null });
      expect(readIndexFile(bm25Directory(filesDir), 'structure-512-64', 2).chunks).toHaveLength(3);

      document().status = 'active';
      const approved = await runJob(fake.db, job({ stage: 'index', documentId: 'd4' }), deps);
      expect(approved.summary.switch).toMatchObject({ switched: 1 });
      expect(document().currentVersionId).toBe('v4-1');
      expect(readIndexFile(bm25Directory(filesDir), 'structure-512-64', 3).chunks).toHaveLength(4);
    });

    it('runs a document fetch job as a fetch of its source', async () => {
      const { fake, deps, document } = await pageSetup();
      const result = await runJob(fake.db, job({ stage: 'fetch', documentId: 'd4' }), deps);
      expect(result.summary.fetch).toMatchObject({ outcome: 'changed', versionId: 'v4-1' });
      expect(document().currentVersionId).toBe('v4-1');
    });
  });

  describe('round 2 of the audit', () => {
    const FROZEN = 'snapshot:2026-10-15:sha256:abc';

    it('never fetches, parses or embeds a document of the frozen snapshot, and an index job leaves its rows as they were (D2)', async () => {
      const fake = createFakeDb();
      const filesDir = mkdtempSync(join(tmpdir(), 'files-'));
      seed(fake, filesDir);
      Object.assign(fake.tables.source.find(row => row.id === 'src')!, { location: FROZEN });
      const deps = depsFor(filesDir, fakeEmbeddings().fetchFn);
      await runCorpusBuild(fake.db, { chunk: 'structure-512-64', embedding: 'e5_large' }, deps);
      const rows = JSON.stringify(fake.tables.chunk);
      for (const scope of [{ documentId: 'd1' }, { sourceId: 'src' }]) {
        for (const stage of ['fetch', 'parse', 'embed'] as const) {
          const refused = await runJob(fake.db, job({ stage, ...scope }), deps);
          expect(refused.outcome).toEqual({ status: 'failed', error: FROZEN_SNAPSHOT_REFUSED, chunksCount: 0 });
        }
      }
      // A metadata change that slipped in (it cannot through the admin area) is not copied into the evaluation rows
      fake.tables.document.find(row => row.id === 'd1')!.documentType = 'regulation';
      const indexed = await runJob(fake.db, job({ stage: 'index' }), deps);
      expect(indexed.outcome.status).toBe('succeeded');
      expect(indexed.summary.refreshed).toBe(0);
      expect(JSON.stringify(fake.tables.chunk)).toBe(rows);
    });

    it('parses a failed version again on a retry and serves it once it parses (D7)', async () => {
      const fake = createFakeDb();
      const filesDir = mkdtempSync(join(tmpdir(), 'files-'));
      seed(fake, filesDir);
      fake.insert('source', { id: 'page', name: 'Page', kind: 'page', location: 'https://nik.uni-obuda.hu/p/', reviewPolicy: 'auto' });
      fake.insert('document', { id: 'd5', sourceId: 'page', canonicalUrl: 'https://nik.uni-obuda.hu/p/', title: 'Page', documentType: 'procedure', language: 'hu', status: 'active' });
      const { writeOriginal } = await import('./files.ts');
      const filePath = writeOriginal(filesDir, 'v5', 'text/html', Buffer.from('<html><body><main><h1>Díjak</h1><p>A díjat a félév elején kell befizetni a Neptun rendszerben, átutalással.</p></main></body></html>'));
      fake.insert('documentVersion', { id: 'v5', documentId: 'd5', version: 1, contentHash: 'h5', filePath, mimeType: 'text/html', parseStatus: 'failed', parseWarnings: ['OCR provider unavailable'] });
      const deps = depsFor(filesDir, fakeEmbeddings().fetchFn);
      await runCorpusBuild(fake.db, { chunk: 'structure-512-64', embedding: 'e5_large' }, deps);
      const retried = await runJob(fake.db, job({ stage: 'parse', documentId: 'd5' }), deps);
      expect(retried.outcome).toMatchObject({ status: 'succeeded', documentsCount: 1 });
      expect(fake.tables.documentVersion.find(row => row.id === 'v5')).toMatchObject({ parseStatus: 'parsed' });
      expect(fake.tables.document.find(row => row.id === 'd5')).toMatchObject({ currentVersionId: 'v5', title: 'Díjak' });
      expect(fake.vectors.get('chunk_embedding_e5_large')!.size).toBe(fake.tables.chunk.length);
    });

    it('runs the discovery job of a listing over every new version at once, leaving a failed parse unserved', async () => {
      const fake = createFakeDb();
      const filesDir = mkdtempSync(join(tmpdir(), 'files-'));
      seed(fake, filesDir);
      fake.insert('source', { id: 'list', name: 'Listing', kind: 'listing', location: 'https://nik.uni-obuda.hu/l/', reviewPolicy: 'auto' });
      const { writeOriginal } = await import('./files.ts');
      const html = (title: string) => `<html><body><main><h1>${title}</h1><p>${title}: a hallgató a kérelmet a tanulmányi osztályon nyújtja be a határidő előtt.</p></main></body></html>`;
      for (const [id, body] of [['g1', html('Kérelmek')], ['g2', html('Határidők')], ['g3', 'not a document at all']] as const) {
        fake.insert('document', { id, sourceId: 'list', canonicalUrl: `https://nik.uni-obuda.hu/l/${id}`, title: 'Listing', documentType: 'procedure', language: 'hu', status: 'active' });
        fake.insert('documentVersion', { id: `${id}v`, documentId: id, version: 1, contentHash: id, filePath: writeOriginal(filesDir, `${id}v`, 'text/html', Buffer.from(body)), mimeType: id === 'g3' ? 'application/octet-stream' : 'text/html', parseStatus: 'pending' });
      }
      const deps = depsFor(filesDir, fakeEmbeddings().fetchFn);
      await runCorpusBuild(fake.db, { chunk: 'structure-512-64', embedding: 'e5_large' }, deps);
      const generation = fake.tables.activeConfiguration[0]!.bm25Generation as number;
      const result = await runJob(fake.db, job({ stage: 'parse', sourceId: 'list', trigger: 'discovery' }), deps);
      expect(result.outcome).toMatchObject({ status: 'succeeded', documentsCount: 2, note: expect.stringMatching(/1 version\(s\) failed to parse/) });
      expect(fake.tables.document.filter(row => row.sourceId === 'list').map(row => row.currentVersionId)).toEqual(['g1v', 'g2v', null]);
      // One index build for the two versions
      expect(fake.tables.activeConfiguration[0]!.bm25Generation).toBe(generation + 1);
      expect(fake.tables.documentVersion.find(row => row.id === 'g3v')).toMatchObject({ parseStatus: 'failed' });
    });

    it('builds a configuration that is not an evaluation build into staging rows and swaps them in at the switch (round 1 gap 6)', async () => {
      const fake = createFakeDb();
      const filesDir = mkdtempSync(join(tmpdir(), 'files-'));
      seed(fake, filesDir);
      const EXTRA = { id: 'cfg-extra', name: 'structure-384-32', strategy: 'structure', size: 384, overlap: 32, tokeniser: XLM_R_TOKENISER };
      fake.insert('chunkConfiguration', EXTRA);
      const deps = depsFor(filesDir, fakeEmbeddings().fetchFn);
      expect(isEvaluationConfiguration('structure-512-64')).toBe(true);
      expect(isEvaluationConfiguration(EXTRA.name)).toBe(false);
      await runCorpusBuild(fake.db, { chunk: EXTRA.name, embedding: 'e5_large' }, deps);
      const first = fake.tables.chunk.filter(row => row.chunkConfigurationId === EXTRA.id).map(row => row.id).sort();
      expect(first).toHaveLength(3);
      // The second build writes new rows under a staging configuration; the switch swaps them in and drops the staging row
      let seenDuringEmbed: string[] = [];
      const embedder = deps.embedderFor;
      deps.embedderFor = async embedding => {
        seenDuringEmbed = fake.tables.chunk.filter(row => row.chunkConfigurationId === EXTRA.id).map(row => row.id as string).sort();
        return embedder(embedding);
      };
      const summary = await runCorpusBuild(fake.db, { chunk: EXTRA.name, embedding: 'e5_large' }, deps);
      expect(summary.switched).toBe(true);
      expect(seenDuringEmbed).toEqual(first);
      const second = fake.tables.chunk.filter(row => row.chunkConfigurationId === EXTRA.id).map(row => row.id).sort();
      expect(second).toHaveLength(3);
      expect(second.some(id => first.includes(id))).toBe(false);
      expect(fake.tables.chunkConfiguration.map(row => row.name).sort()).toEqual(['structure-384-32', 'structure-512-64']);
      const vectors = fake.vectors.get('chunk_embedding_e5_large')!;
      expect(second.every(id => vectors.get(id as string)?.configurationId === EXTRA.id)).toBe(true);
      expect(first.every(id => !vectors.has(id as string))).toBe(true);
      expect(fake.tables.indexGeneration.map(row => `${row.generation}:${row.origin}`)).toEqual(['1:build', '2:build']);
    });

    it('refuses the switch when the served documents changed while the index was built (D15)', async () => {
      const fake = createFakeDb();
      const filesDir = mkdtempSync(join(tmpdir(), 'files-'));
      seed(fake, filesDir);
      const deps = depsFor(filesDir, fakeEmbeddings().fetchFn);
      await runCorpusBuild(fake.db, { chunk: 'structure-512-64', embedding: 'e5_large' }, deps);
      const index = await indexStage(fake.db, CHUNK as never, deps, []);
      // An exclusion commits between the index build and the switch
      fake.tables.document.find(row => row.id === 'd3')!.status = 'excluded';
      await expect(switchStage(fake.db, { chunk: CHUNK as never, embedding: E5 as never }, index, [], deps)).rejects.toThrow(/served documents changed/);
      expect(fake.tables.activeConfiguration[0]!.bm25Generation).toBe(1);
    });

    it('claims the next generation in the database above the database, the directory and the active row (D13)', async () => {
      const fake = createFakeDb();
      const filesDir = mkdtempSync(join(tmpdir(), 'files-'));
      seed(fake, filesDir);
      // The laptop claimed 4 for a file the server's directory does not have
      fake.insert('indexGeneration', { chunkConfigurationId: CHUNK.id, generation: 4, origin: 'build', host: 'laptop' });
      expect(await claimGeneration(fake.db, CHUNK, bm25Directory(filesDir), 'job', 'kvm8')).toBe(5);
      expect(await claimGeneration(fake.db, CHUNK, bm25Directory(filesDir), 'job', 'kvm8')).toBe(6);
      fake.tables.activeConfiguration[0]!.bm25Generation = 9;
      expect(await claimGeneration(fake.db, CHUNK, bm25Directory(filesDir), 'job', 'kvm8')).toBe(10);
      // A claim that loses a race to the same number takes the next one
      const create = fake.db.indexGeneration.create.bind(fake.db.indexGeneration);
      let raced = false;
      (fake.db.indexGeneration as unknown as { create: unknown }).create = async (args: Parameters<typeof create>[0]) => {
        if (!raced) {
          raced = true;
          fake.insert('indexGeneration', { chunkConfigurationId: CHUNK.id, generation: 11, origin: 'build', host: 'laptop' });
        }
        return create(args);
      };
      expect(await claimGeneration(fake.db, CHUNK, bm25Directory(filesDir), 'job', 'kvm8')).toBe(12);
    });

    it('derives a field returned to derivation at the next index job of the document, without a new version (gaps 4 and 11)', async () => {
      const fake = createFakeDb();
      const filesDir = mkdtempSync(join(tmpdir(), 'files-'));
      seed(fake, filesDir);
      fake.insert('source', { id: 'page', name: 'Page', kind: 'page', location: 'https://nik.uni-obuda.hu/p/', reviewPolicy: 'auto' });
      fake.insert('document', { id: 'd6', sourceId: 'page', canonicalUrl: 'https://nik.uni-obuda.hu/p/', title: 'Hand title', documentType: 'procedure', language: 'hu', status: 'active', currentVersionId: 'v6', lockedFields: [] });
      fake.insert('documentVersion', { id: 'v6', documentId: 'd6', version: 1, contentHash: 'h6', filePath: 'documents/v6/original.html', mimeType: 'text/html', parseStatus: 'parsed' });
      writeBlocks(filesDir, 'v6', { blocks: blocksOf('Ösztöndíjak'), pageCount: null, ocrPages: [], warnings: [] });
      const deps = depsFor(filesDir, fakeEmbeddings().fetchFn);
      await runCorpusBuild(fake.db, { chunk: 'structure-512-64', embedding: 'e5_large' }, deps);
      // The title was unlocked by the administrator: the index job derives it again from the blocks
      const result = await runJob(fake.db, job({ stage: 'index', documentId: 'd6' }), deps);
      expect(result.summary.metadata).toMatchObject({ changed: ['title'] });
      expect(fake.tables.document.find(row => row.id === 'd6')).toMatchObject({ title: 'Ösztöndíjak' });
    });
  });

  it('refuses a chunk job over a source or the whole corpus, which would rewrite the served chunks in place', async () => {
    const fake = createFakeDb();
    const filesDir = mkdtempSync(join(tmpdir(), 'files-'));
    seed(fake, filesDir);
    const deps = depsFor(filesDir, fakeEmbeddings().fetchFn);
    for (const scope of [{ sourceId: 'src' }, {}]) {
      const result = await runJob(fake.db, job({ stage: 'chunk', ...scope }), deps);
      expect(result.outcome).toEqual({ status: 'failed', error: IN_PLACE_REBUILD_REFUSED, chunksCount: 0 });
    }
    expect(fake.tables.chunk).toHaveLength(0);
  });
});
