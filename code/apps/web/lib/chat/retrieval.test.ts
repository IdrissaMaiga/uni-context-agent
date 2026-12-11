import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Db } from '@rag/db';
import { buildBm25Index, writeIndexFile } from '@rag/retrieval';
import { tokeniserCacheDir } from '@rag/ingestion/tokeniser';
import { vectorCacheDir } from '@rag/models';
import { createRerankTokeniserSource } from '../rerank-tokeniser.ts';
import { bm25Directory, chatRetrievalOptions, configurationKey, retrievalService, SINGLE_QUERY } from './retrieval.ts';
import { todayInBudapest } from './service.ts';

// The chat refuses to serve, and says why, until every part of the active configuration exists
// (architecture.md, Section 4.3). A fake client stands in for the database.

let activation = 0;

function active(overrides: Record<string, unknown> = {}, embedding: Record<string, unknown> = {}) {
  return {
    id: 1,
    chunkConfigurationId: '0199d000-0000-7000-8000-000000000001',
    chunkConfiguration: { name: 'structure-512-64' },
    embeddingConfiguration: {
      name: 'e5_large',
      model: 'intfloat/multilingual-e5-large',
      endpoint: 'https://openrouter.ai/api/v1',
      provider: 'DeepInfra',
      dimensions: 1024,
      passagePrefix: 'passage: ',
      queryPrefix: 'query: ',
      maxInputTokens: 512,
      threshold: 0.82,
      ...embedding
    },
    rerankerConfiguration: null,
    retrievalMethod: 'hybrid',
    rerankingEnabled: false,
    contextTokenBudget: 3000,
    candidates: 30,
    rrfK: 10,
    bm25Generation: 1,
    // A new activation per case, so that no built service is reused between cases
    activatedAt: new Date(Date.UTC(2026, 9, 14, 0, 0, activation++)),
    ...overrides
  };
}

const fakeDb = (row: unknown) => ({ activeConfiguration: { findUnique: async () => row } }) as unknown as Db;
const env = { FILES_DIR: 'D:/data', OPENROUTER_API_KEY: 'sk-or-test' };

describe('retrieval service of the chat', () => {
  it('names the missing part while the knowledge base cannot serve', async () => {
    const cases: Array<[unknown, typeof env | Partial<typeof env>, RegExp]> = [
      [null, env, /No active configuration/],
      [active({}, { threshold: null }), env, /embedding configuration has no calibrated evidence threshold/],
      [active({ rerankingEnabled: true, rerankerConfiguration: { threshold: null } }), env, /reranker configuration has no calibrated evidence threshold/],
      [active({ bm25Generation: 0 }), env, /No BM25 index generation/],
      [active(), { OPENROUTER_API_KEY: 'k' }, /FILES_DIR/],
      [active(), { FILES_DIR: 'D:/data' }, /OPENROUTER_API_KEY/],
      [active(), env, /does not exist/]
    ];
    for (const [row, environment, reason] of cases) {
      const service = await retrievalService(fakeDb(row), environment);
      expect(service.ready).toBe(false);
      if (!service.ready) expect(service.reason).toMatch(reason);
    }
  });

  it('serves once the index file of the active generation exists, with the thresholds of the configuration', async () => {
    const filesDir = mkdtempSync(join(tmpdir(), 'rag-files-'));
    mkdirSync(bm25Directory(filesDir));
    writeIndexFile(bm25Directory(filesDir), buildBm25Index([], { chunkConfiguration: 'structure-512-64', generation: 1 }));

    const service = await retrievalService(fakeDb(active()), { FILES_DIR: filesDir, OPENROUTER_API_KEY: 'sk-or-test' });
    expect(service.ready).toBe(true);
    if (service.ready) expect(service.thresholds).toEqual({ cosine: 0.82, rerank: null });
  });

  it('turns the retrieval additions of the chat on unless their switches turn them off', () => {
    expect(chatRetrievalOptions({})).toEqual({ crossLingual: true, crossLingualFrom: ['en'], upcomingDocuments: true, languagePreference: 'context' });
    expect(chatRetrievalOptions({ CHAT_CROSS_LINGUAL: 'both' }).crossLingualFrom).toEqual(['hu', 'en']);
    expect(chatRetrievalOptions({ CHAT_CROSS_LINGUAL: 'off', CHAT_UPCOMING_DOCUMENTS: 'off', CHAT_LANGUAGE_PREFERENCE: 'ranked_list' })).toEqual({
      crossLingual: false,
      crossLingualFrom: [],
      upcomingDocuments: false,
      languagePreference: 'ranked_list'
    });
  });

  it('dates a question in the university time zone', () => {
    expect(todayInBudapest(new Date('2026-10-14T22:30:00Z'))).toBe('2026-10-15');
    expect(todayInBudapest(new Date('2026-10-14T08:00:00Z'))).toBe('2026-10-14');
  });

  it('loads the pinned tokeniser for the reranker, serves without it while it cannot, and never asks for it with reranking off', async () => {
    const filesDir = mkdtempSync(join(tmpdir(), 'rag-files-'));
    mkdirSync(bm25Directory(filesDir));
    writeIndexFile(bm25Directory(filesDir), buildBm25Index([], { chunkConfiguration: 'structure-512-64', generation: 1 }));
    const reranked = (activation: Date) =>
      active({
        rerankingEnabled: true,
        rerankerConfiguration: { name: 'qwen3_reranker_8b', model: 'qwen/qwen3-reranker-8b', endpoint: 'https://openrouter.ai/api/v1', provider: 'DeepInfra', threshold: 0.5, depth: 10, maxDocumentTokens: 256 },
        activatedAt: activation
      });
    const environment = { FILES_DIR: filesDir, OPENROUTER_API_KEY: 'sk-or-test' };
    const warnings: string[] = [];
    const offline = createRerankTokeniserSource(async () => Promise.reject(new Error('offline')), { warn: error => void warnings.push(error.message) });
    const failing = await retrievalService(fakeDb(reranked(new Date(Date.UTC(2026, 9, 20)))), environment, { ...SINGLE_QUERY, rerankTokeniser: offline });
    // The reranker reads whole chunks meanwhile, and the failure is logged once
    expect(failing.ready).toBe(true);
    expect(warnings).toEqual(['offline']);
    let loads = 0;
    const tokeniser = { tokenise: (text: string) => ({ spans: [{ start: 0, end: text.length }] }) };
    const serving = await retrievalService(fakeDb(reranked(new Date(Date.UTC(2026, 9, 21)))), environment, {
      ...SINGLE_QUERY,
      rerankTokeniser: createRerankTokeniserSource(async () => (loads++, tokeniser))
    });
    expect(serving.ready).toBe(true);
    expect(loads).toBe(1);
    // With reranking off, the tokeniser is not asked for at all
    let asked = 0;
    const unused = { wait: async () => (asked++, undefined), loaded: () => (asked++, undefined) };
    expect((await retrievalService(fakeDb(active({ activatedAt: new Date(Date.UTC(2026, 9, 22)) })), environment, { ...SINGLE_QUERY, rerankTokeniser: unused })).ready).toBe(true);
    expect(asked).toBe(0);
  });

  it('keys the built service by every field of the active configuration', () => {
    const at = new Date(Date.UTC(2026, 9, 14));
    const base = active({ activatedAt: at });
    expect(configurationKey(base)).toBe(configurationKey(active({ activatedAt: at })));
    for (const change of [{ candidates: 40 }, { rrfK: 60 }, { contextTokenBudget: 2000 }, { retrievalMethod: 'bm25' }, { chunkConfiguration: { name: 'fixed-256-64' } }]) {
      expect(configurationKey(active({ ...change, activatedAt: at }))).not.toBe(configurationKey(base));
    }
  });

  it('places the tokeniser and vector caches where the environment names them, as the containers do', () => {
    expect(tokeniserCacheDir({ TOKENISER_CACHE_DIR: '/data/files/.cache/tokenisers' })).toMatch(/[\\/]data[\\/]files[\\/]\.cache[\\/]tokenisers[\\/]$/u);
    expect(vectorCacheDir({ VECTOR_CACHE_DIR: '/data/files/.cache/embeddings' })).toMatch(/[\\/]data[\\/]files[\\/]\.cache[\\/]embeddings[\\/]$/u);
    // Without the variable, beside the workspace: code/.cache
    expect(tokeniserCacheDir({})).toMatch(/[\\/]\.cache[\\/]tokenisers[\\/]$/u);
    expect(vectorCacheDir({ VECTOR_CACHE_DIR: '  ' })).toMatch(/[\\/]\.cache[\\/]embeddings[\\/]$/u);
  });
});
