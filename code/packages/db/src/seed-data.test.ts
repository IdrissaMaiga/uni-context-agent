import { describe, expect, it } from 'vitest';
import { CHUNK_CONFIGURATIONS, EMBEDDING_CONFIGURATIONS, MVP_ACTIVE_CONFIGURATION, RERANKER_CONFIGURATION, vectorTableName, XLM_R_TOKENISER } from './seed-data.ts';

describe('seed data', () => {
  it('holds the three embedding configurations of Section 5.5 with their prefixes and limits', () => {
    expect(EMBEDDING_CONFIGURATIONS.map(c => [c.name, c.model, c.provider, c.dimensions, c.maxInputTokens, c.threshold])).toEqual([
      ['e5_large', 'intfloat/multilingual-e5-large', 'DeepInfra', 1024, 512, null],
      ['bge_m3', 'BAAI/bge-m3', 'Parasail', 1024, 8192, null],
      ['qwen3_4b', 'Qwen/Qwen3-Embedding-4B', 'DeepInfra', 2560, 32768, null]
    ]);
    const [e5, bge, qwen] = EMBEDDING_CONFIGURATIONS;
    expect([e5!.passagePrefix, e5!.queryPrefix]).toEqual(['passage: ', 'query: ']);
    expect([bge!.passagePrefix, bge!.queryPrefix]).toEqual(['', '']);
    expect(qwen!.passagePrefix).toBe('');
    expect(qwen!.queryPrefix.startsWith('Instruct: ')).toBe(true);
    expect(qwen!.queryPrefix.endsWith('\nQuery: ')).toBe(true);
    expect(EMBEDDING_CONFIGURATIONS.every(c => c.endpoint === 'https://openrouter.ai/api/v1')).toBe(true);
  });

  it('names the vector table of each embedding configuration after its slug', () => {
    expect(EMBEDDING_CONFIGURATIONS.map(c => vectorTableName(c.name))).toEqual([
      'chunk_embedding_e5_large',
      'chunk_embedding_bge_m3',
      'chunk_embedding_qwen3_4b'
    ]);
  });

  it('holds the reranker of Section 6.3', () => {
    expect(RERANKER_CONFIGURATION).toMatchObject({ model: 'Qwen/Qwen3-Reranker-8B', provider: 'Fireworks', depth: 10, maxDocumentTokens: 256, threshold: null });
  });

  it('holds the five chunk configurations of Section 10.2 on one pinned tokeniser', () => {
    expect(CHUNK_CONFIGURATIONS.map(c => [c.name, c.strategy, c.size, c.overlap])).toEqual([
      ['structure-512-64', 'structure', 512, 64],
      ['fixed-256-64', 'fixed', 256, 64],
      ['fixed-512-64', 'fixed', 512, 64],
      ['fixed-384-0', 'fixed', 384, 0],
      ['semantic-512', 'semantic', 512, 0]
    ]);
    expect(new Set(CHUNK_CONFIGURATIONS.map(c => c.tokeniser))).toEqual(new Set([XLM_R_TOKENISER]));
    expect(XLM_R_TOKENISER).toMatch(/^FacebookAI\/xlm-roberta-base@[0-9a-f]{40}$/);
  });

  it('describes the MVP configuration of Section 6', () => {
    expect(MVP_ACTIVE_CONFIGURATION).toEqual({
      chunkConfiguration: 'structure-512-64',
      embeddingConfiguration: 'e5_large',
      retrievalMethod: 'hybrid',
      rerankingEnabled: false,
      contextTokenBudget: 3000,
      candidates: 30,
      rrfK: 10,
      bm25Generation: 0
    });
    expect(CHUNK_CONFIGURATIONS.some(c => c.name === MVP_ACTIVE_CONFIGURATION.chunkConfiguration)).toBe(true);
    expect(EMBEDDING_CONFIGURATIONS.some(c => c.name === MVP_ACTIVE_CONFIGURATION.embeddingConfiguration)).toBe(true);
  });
});
