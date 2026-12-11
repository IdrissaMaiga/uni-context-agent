import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Db } from '@rag/db';
import type { Generator } from '@rag/models';
import { writeIndexFile } from '@rag/retrieval';
import { matchesFilters, type RetrievalFilters } from '@rag/shared';
import { bm25Directory, loadedBm25Generation, retrievalService, type RetrievalService } from '../chat/retrieval.ts';
import { ask, bm25IndexOver, CORPUS, cosine, createHarness, filterRecord, PROGRAMME, TODAY, topicVector, type CorpusChunk } from './harness.ts';

// The retrieval wiring of the chat (architecture.md, Sections 4.3, 6.1, 6.2 and 6.5): the service of
// apps/web/lib/chat/retrieval.ts built from an active configuration, over the BM25 index file of the
// named generation on disk, the query embedder of the embedding configuration (the OpenRouter
// endpoint replaced by a fake) and the dense search of the db package over a fake client whose
// vector table holds injected vectors and applies the filters of the query. The context is
// assembled by retrieveContext as the chat uses it.

const EXAM_QUESTION = 'Mikor kezdődik a vizsgaidőszak?';
const CHUNK_CONFIGURATION_ID = '0199d000-0000-7000-8000-000000000001';
let activation = 0;

function activeRow() {
  return {
    id: 1,
    chunkConfigurationId: CHUNK_CONFIGURATION_ID,
    chunkConfiguration: { name: 'structure-512-64' },
    embeddingConfigurationId: '0199d000-0000-7000-8000-000000000002',
    embeddingConfiguration: {
      name: 'e5_large',
      model: 'intfloat/multilingual-e5-large',
      endpoint: 'https://openrouter.ai/api/v1',
      provider: 'DeepInfra',
      dimensions: 4,
      passagePrefix: 'passage: ',
      queryPrefix: 'query: ',
      maxInputTokens: 512,
      threshold: 0.8
    },
    rerankerConfigurationId: null,
    rerankerConfiguration: null,
    retrievalMethod: 'hybrid',
    rerankingEnabled: false,
    contextTokenBudget: 3000,
    candidates: 30,
    rrfK: 10,
    bm25Generation: 1,
    // A new activation per case, so that no built service is reused between cases
    activatedAt: new Date(Date.UTC(2026, 9, 14, 0, 0, activation++))
  };
}

// The OpenRouter embeddings endpoint: the vector of a text is its topic, and every request is kept
function fakeEmbeddingsEndpoint() {
  const requests: Array<{ url: string; body: { input: string[]; model: string; provider?: unknown } }> = [];
  const fetchFn: typeof fetch = async (input, init) => {
    const url = String(input);
    const body = JSON.parse(String(init?.body)) as { input: string[]; model: string; provider?: unknown };
    requests.push({ url, body });
    return new Response(
      JSON.stringify({
        object: 'list',
        model: body.model,
        provider: 'DeepInfra',
        data: body.input.map((text, index) => ({ object: 'embedding', index, embedding: topicVector(text.replace(/^query: /u, '')) })),
        usage: { prompt_tokens: 7 * body.input.length, total_tokens: 7 * body.input.length }
      }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    );
  };
  return { requests, fetchFn };
}

// The filters of a dense query, read back from the casts of its parameters (packages/db/src/dense.ts)
function filtersOf(sql: string, params: readonly unknown[]): RetrievalFilters {
  const filters: RetrievalFilters = {};
  for (const match of sql.matchAll(/\$(\d+)::(text\[\]|uuid\[\]|"DocumentType"\[\]|date|"Language"|text)/gu)) {
    const value = params[Number(match[1]) - 1];
    switch (match[2]) {
      case 'text':
        filters.programme = value as string;
        break;
      case '"DocumentType"[]':
        filters.documentTypes = value as RetrievalFilters['documentTypes'];
        break;
      case 'date':
        filters.date = value as string;
        break;
      case '"Language"':
        filters.language = value as RetrievalFilters['language'];
        break;
      case 'text[]':
        filters.tags = value as string[];
        break;
      case 'uuid[]':
        filters.documentVersionIds = value as string[];
        break;
    }
  }
  return filters;
}

// A fake client: the active configuration, the chunk rows with their documents, and the two raw
// statements of a dense search over the injected vectors
function fakeDb(corpus: readonly CorpusChunk[], active: ReturnType<typeof activeRow>) {
  const dense: Array<{ sql: string; params: unknown[]; filters: RetrievalFilters }> = [];
  const settings: string[] = [];
  const rows = corpus.map(entry => ({
    id: entry.chunkId,
    documentVersionId: entry.documentVersionId,
    language: entry.language,
    headingPath: entry.headingPath,
    sectionNumber: entry.sectionNumber,
    page: entry.page,
    validFrom: entry.validFrom ? new Date(`${entry.validFrom}T00:00:00Z`) : null,
    validTo: entry.validTo ? new Date(`${entry.validTo}T00:00:00Z`) : null,
    text: entry.text,
    tokenCount: entry.tokenCount,
    bodyStart: entry.bodyStart,
    bodyEnd: entry.bodyEnd,
    documentVersion: {
      contentHash: `hash-${entry.documentVersionId}`,
      document: {
        id: entry.documentId,
        title: entry.title,
        canonicalUrl: entry.url ?? '',
        // The Hungarian regulation names its English version; the English one is named by it
        languageVersionId: entry.chunkId === 'chunk-tvsz-hu' ? 'doc-tvsz-en' : null,
        languageVersionOf: entry.chunkId === 'chunk-tvsz-en' ? { id: 'doc-tvsz-hu' } : null
      }
    }
  }));
  const transaction = {
    async $executeRawUnsafe(sql: string) {
      settings.push(sql);
      return 0;
    },
    async $queryRawUnsafe(sql: string, ...params: unknown[]) {
      const filters = filtersOf(sql, params);
      dense.push({ sql, params, filters });
      const vector = JSON.parse(params[0] as string) as number[];
      expect(params[1]).toBe(CHUNK_CONFIGURATION_ID);
      return corpus
        .filter(entry => matchesFilters(filterRecord(entry), filters))
        .map(entry => ({ chunkId: entry.chunkId, similarity: cosine(vector, entry.vector) }))
        .sort((x, y) => y.similarity - x.similarity || (x.chunkId < y.chunkId ? -1 : 1))
        .slice(0, params[2] as number);
    }
  };
  const db = {
    activeConfiguration: { findUnique: async () => active },
    chunk: {
      async findMany(args: { where: { id: { in: string[] } }; select?: Record<string, boolean> }) {
        const found = rows.filter(row => args.where.id.in.includes(row.id));
        return args.select ? found.map(row => ({ id: row.id, headingPath: row.headingPath, text: row.text })) : found;
      }
    },
    $transaction: async <T>(fn: (tx: typeof transaction) => Promise<T>) => fn(transaction)
  } as unknown as Db;
  return { db, dense, settings };
}

function filesDirWithIndex(generation = 1): string {
  const filesDir = mkdtempSync(join(tmpdir(), 'rag-files-'));
  mkdirSync(bm25Directory(filesDir));
  writeIndexFile(bm25Directory(filesDir), bm25IndexOver(CORPUS, generation));
  return filesDir;
}

async function readyService(db: Db, filesDir: string): Promise<Extract<RetrievalService, { ready: true }>> {
  const service = await retrievalService(db, { FILES_DIR: filesDir, OPENROUTER_API_KEY: 'sk-or-test' });
  if (!service.ready) throw new Error(service.reason);
  return service;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the retrieval service of the chat over the index file and the dense search', () => {
  it('runs the cross-lingual query when the chat gives it a generator: the translation is embedded too and the trace records it', async () => {
    const endpoint = fakeEmbeddingsEndpoint();
    vi.stubGlobal('fetch', endpoint.fetchFn);
    const fake = fakeDb(CORPUS, activeRow());
    const translations: string[] = [];
    // A language model of the AI SDK's specification that answers every call with the translation
    const model = {
      specificationVersion: 'v4',
      provider: 'fake',
      modelId: 'fake-generator',
      supportedUrls: {},
      doStream: async () => {
        throw new Error('not streamed');
      },
      doGenerate: async (options: any) => {
        translations.push(JSON.stringify(options.prompt));
        return {
          content: [{ type: 'text', text: EXAM_QUESTION }],
          finishReason: { unified: 'stop', raw: 'stop' },
          usage: { inputTokens: { total: 5, noCache: 5, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 5, text: 5, reasoning: 0 } },
          warnings: []
        } as any;
      }
    } as unknown as Generator['model'];
    const generator: Generator = { model, description: { backend: 'openrouter', model: 'fake/generator', provider: 'fake-provider' } };
    const service = await retrievalService(fake.db, { FILES_DIR: filesDirWithIndex(), OPENROUTER_API_KEY: 'sk-or-test' }, { crossLingual: true, crossLingualFrom: ['en'], upcomingDocuments: false, languagePreference: 'ranked_list', generator });
    if (!service.ready) throw new Error(service.reason);

    const { context, trace } = await service.retrieve({ query: 'When does the exam period begin?', language: 'en', filters: { programme: PROGRAMME, date: TODAY } });
    expect(translations).toHaveLength(1);
    expect(translations[0]).toContain('When does the exam period begin?');
    expect(endpoint.requests.map(request => request.body.input[0]).sort()).toEqual([`query: ${EXAM_QUESTION}`, 'query: When does the exam period begin?'].sort());
    expect(trace.crossLingual).toMatchObject({ query: EXAM_QUESTION, language: 'hu', error: null });
    // The English version of the regulation is kept for the English question (Section 6.5)
    expect(context.blocks.map(block => block.chunkId)).toContain('chunk-tvsz-en');
    // A Hungarian question is not translated while only English questions are named
    const hungarian = await service.retrieve({ query: EXAM_QUESTION, language: 'hu', filters: { programme: PROGRAMME, date: TODAY } });
    expect(translations).toHaveLength(1);
    expect(hungarian.trace.crossLingual).toBeUndefined();

    // Without a generator the service retrieves the question alone
    const single = await retrievalService(fake.db, { FILES_DIR: filesDirWithIndex(), OPENROUTER_API_KEY: 'sk-or-test' }, { crossLingual: true, crossLingualFrom: ['en'], upcomingDocuments: false, languagePreference: 'ranked_list', generator: null });
    if (!single.ready) throw new Error(single.reason);
    expect((await single.retrieve({ query: EXAM_QUESTION, language: 'hu', filters: {} })).trace.crossLingual).toBeUndefined();
  });

  it('runs both branches with the filters of the request, embeds the query under the routing policy and assembles the context', async () => {
    const endpoint = fakeEmbeddingsEndpoint();
    vi.stubGlobal('fetch', endpoint.fetchFn);
    const fake = fakeDb(CORPUS, activeRow());
    const service = await readyService(fake.db, filesDirWithIndex());
    expect(service.thresholds).toEqual({ cosine: 0.8, rerank: null });
    expect(loadedBm25Generation()).toBe(1);

    const { context, trace } = await service.retrieve({ query: EXAM_QUESTION, language: 'hu', filters: { programme: PROGRAMME, date: TODAY } });

    // The query left for the embedding endpoint once, with the query prefix of the configuration and the
    // routing policy pinned to the provider (Sections 5.5 and 7.7)
    expect(endpoint.requests).toHaveLength(1);
    expect(endpoint.requests[0]!.url).toBe('https://openrouter.ai/api/v1/embeddings');
    expect(endpoint.requests[0]!.body.input).toEqual([`query: ${EXAM_QUESTION}`]);
    expect(endpoint.requests[0]!.body.provider).toMatchObject({ data_collection: 'deny', zdr: true, order: ['DeepInfra'], allow_fallbacks: false });

    // The dense branch ran once per corpus language with the same filters, under the HNSW settings of the query
    expect(fake.dense.map(call => call.filters)).toEqual([
      { programme: PROGRAMME, date: TODAY, language: 'hu' },
      { programme: PROGRAMME, date: TODAY, language: 'en' }
    ]);
    // The two searches run in parallel, each in its own transaction with the query-time settings
    expect([...fake.settings].sort()).toEqual(['SET LOCAL hnsw.ef_search = 200', 'SET LOCAL hnsw.ef_search = 200', 'SET LOCAL hnsw.iterative_scan = strict_order', 'SET LOCAL hnsw.iterative_scan = strict_order']);
    expect(trace).toMatchObject({ method: 'hybrid', rrfK: 10, candidates: 30, filters: { programme: PROGRAMME, date: TODAY }, reranked: false, bestSimilarity: 1 });
    // Three Hungarian chunks and one English chunk satisfy the filters
    expect(trace.densePerLanguage).toEqual({ hu: 3, en: 1 });

    // Neither branch returns the expired calendar or the other programme's curriculum (Section 6.2)
    const candidates = [...trace.bm25.map(hit => hit.chunkId), ...trace.dense.map(hit => hit.chunkId)];
    expect(trace.bm25[0]?.chunkId).toBe('chunk-tvsz-hu');
    expect(candidates).not.toContain('chunk-calendar-old');
    expect(candidates).not.toContain('chunk-vi-curriculum');
    expect(trace.dense.map(hit => hit.chunkId).slice(0, 2).sort()).toEqual(['chunk-tvsz-en', 'chunk-tvsz-hu']);

    // The context: the Hungarian version first, its English version dropped, each block with its provenance (Section 6.5)
    expect(context.blocks[0]).toMatchObject({
      citation: 1,
      rank: 1,
      chunkId: 'chunk-tvsz-hu',
      title: 'Tanulmányi és vizsgaszabályzat',
      headingPath: ['Vizsgaidőszak'],
      sectionNumber: '12',
      page: 3,
      validFrom: '2026-09-01',
      validTo: null,
      url: 'https://nik.uni-obuda.hu/doc-tvsz-hu.pdf',
      translationGroup: 'doc-tvsz-en'
    });
    expect(context.dropped).toContainEqual(expect.objectContaining({ chunkId: 'chunk-tvsz-en', reason: 'other_language_version' }));
    expect(context.usedTokens).toBeLessThanOrEqual(context.budget);
  });

  it('applies the validity date and the programme of the request: another date serves last year, no programme serves every curriculum', async () => {
    const endpoint = fakeEmbeddingsEndpoint();
    vi.stubGlobal('fetch', endpoint.fetchFn);
    const fake = fakeDb(CORPUS, activeRow());
    const service = await readyService(fake.db, filesDirWithIndex());

    const lastYear = await service.retrieve({ query: EXAM_QUESTION, language: 'hu', filters: { programme: PROGRAMME, date: '2026-06-01' } });
    const lastYearIds = [...lastYear.trace.bm25.map(hit => hit.chunkId), ...lastYear.trace.dense.map(hit => hit.chunkId)];
    expect(lastYearIds).toContain('chunk-calendar-old');
    expect(lastYearIds).not.toContain('chunk-tvsz-hu');
    expect(lastYear.context.blocks[0]?.chunkId).toBe('chunk-calendar-old');

    const anyProgramme = await service.retrieve({ query: EXAM_QUESTION, language: 'hu', filters: { date: TODAY } });
    expect(anyProgramme.trace.dense.map(hit => hit.chunkId)).toContain('chunk-vi-curriculum');
    expect(anyProgramme.context.blocks.map(block => block.chunkId)).toContain('chunk-vi-curriculum');
    expect(anyProgramme.context.blocks[0]?.chunkId).toBe('chunk-tvsz-hu');
  });

  it('serves the chat endpoint: a document question is answered with a citation of the block the service assembled', async () => {
    const endpoint = fakeEmbeddingsEndpoint();
    vi.stubGlobal('fetch', endpoint.fetchFn);
    const fake = fakeDb(CORPUS, activeRow());
    const service = await readyService(fake.db, filesDirWithIndex());
    const harness = createHarness({ retrieve: request => service.retrieve(request) });
    const browser = await harness.login();

    const exchange = await ask(harness, browser, EXAM_QUESTION);
    expect(endpoint.requests.map(request => request.body.input)).toEqual([[`query: ${EXAM_QUESTION}`]]);
    expect(fake.dense.map(call => call.filters.language)).toEqual(['hu', 'en']);
    expect(exchange.text).toBe('A vizsgaidőszak 2026. december 14-én kezdődik [1].');
    expect(exchange.done).toMatchObject({ branch: 'document', outcome: 'answer', citations: [1] });
    expect(exchange.record?.cited.map(source => source.chunkId)).toEqual(['chunk-tvsz-hu']);
    expect(exchange.record?.retrievalTrace?.bestSimilarity).toBe(1);
  });
});
