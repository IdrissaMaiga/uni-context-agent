import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Tokeniser } from '../chunking/index.ts';
import { createFakeDb, type FakeDb } from './__fixtures__/fake-db.ts';
import { embedChunks, embedderFor, embeddingCostUsd, insertVectorsSql, missingVectorsSql, sentenceEmbedder, vectorText } from './embed.ts';
import type { EmbeddingConfigurationRow } from './types.ts';

const E5: EmbeddingConfigurationRow = { id: 'emb', name: 'e5_large', model: 'intfloat/multilingual-e5-large', endpoint: 'https://openrouter.ai/api/v1', provider: 'DeepInfra', dimensions: 4, passagePrefix: 'passage: ', queryPrefix: 'query: ', maxInputTokens: 512 };
const CFG = 'cfg';

// Counts characters as tokens; the chunkers are not involved here
const tokeniser: Tokeniser = { id: 'test', countTokens: text => text.length, tokenise: text => ({ pieces: [text], spans: [{ start: 0, end: text.length }] }), isWordStart: () => true };

// A fake embeddings endpoint, as in the models tests: the vector of a text follows from its
// length, every request is recorded, and the requests listed in `failures` answer 400
function fakeEmbeddings(failures: number[] = []) {
  const requests: string[][] = [];
  const fetchFn: typeof fetch = async (_input, init) => {
    const body = JSON.parse(String(init?.body)) as { input: string[]; model: string };
    requests.push(body.input);
    if (failures.includes(requests.length)) return new Response(JSON.stringify({ error: { code: 400, message: 'bad request' } }), { status: 400, headers: { 'content-type': 'application/json' } });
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
  return { requests, fetchFn };
}

function seed(fake: FakeDb, count: number) {
  fake.insert('document', { id: 'd', sourceId: 's', canonicalUrl: 'u', title: 'T', documentType: 'regulation', language: 'hu', status: 'active', currentVersionId: 'v' });
  fake.insert('documentVersion', { id: 'v', documentId: 'd', version: 1, contentHash: 'h', filePath: 'documents/v/original.html', mimeType: 'text/html', parseStatus: 'parsed' });
  for (let i = 1; i <= count; i++) {
    fake.insert('chunk', { id: `c${i}`, documentVersionId: 'v', chunkConfigurationId: CFG, chunkIndex: i - 1, text: `chunk ${i}`, tokenCount: 5, contentHash: `h${i}`, headingPath: ['H'], sectionNumber: null, page: null, bodyStart: 0, bodyEnd: 1, language: 'hu', programmes: [], documentType: 'regulation', validFrom: null, validTo: null, tags: [] });
  }
}

const embedderWith = (fetchFn: typeof fetch, batchSize: number) => embedderFor(E5, { apiKey: 'k', tokeniser, cacheDir: mkdtempSync(join(tmpdir(), 'cache-')), fetch: fetchFn, batchSize, maxRetries: 0 });

describe('embedChunks', () => {
  it('embeds the chunks without a vector and inserts them, 50 per statement with nine significant digits', async () => {
    const fake = createFakeDb();
    seed(fake, 120);
    const { requests, fetchFn } = fakeEmbeddings();
    const result = await embedChunks(fake.db, CFG, E5, { embedder: embedderWith(fetchFn, 100) });
    expect(result).toMatchObject({ missing: 120, inserted: 120, embedded: 120, cached: 0, tokens: 840, truncated: [], servedBy: ['DeepInfra'] });
    expect(requests.map(r => r.length)).toEqual([100, 20]);
    expect(requests[0]![0]).toBe('passage: H\nchunk 1');
    const table = fake.vectors.get('chunk_embedding_e5_large')!;
    expect(table.size).toBe(120);
    expect(table.get('c1')).toEqual({ configurationId: CFG, vector: vectorText([0, 1, 2, 3].map(d => ('passage: H\nchunk 1'.length + d) / 100)) });
    expect(fake.statements.filter(sql => sql.startsWith('INSERT INTO "chunk_embedding_e5_large"'))).toHaveLength(3);
    expect(fake.statements.find(sql => sql.startsWith('INSERT'))).toBe(insertVectorsSql('chunk_embedding_e5_large', 'vector(4)'));
    expect(vectorText([0.123456789123, 1 / 3])).toBe('[0.123456789,0.333333333]');

    // A second run finds nothing missing and sends no request
    const again = await embedChunks(fake.db, CFG, E5, { embedder: embedderWith(fetchFn, 100) });
    expect(again).toMatchObject({ missing: 0, inserted: 0, embedded: 0 });
    expect(requests).toHaveLength(2);
  });

  it('resumes after a crash from the file cache: the second call embeds only what the first did not', async () => {
    const fake = createFakeDb();
    seed(fake, 5);
    // Requests of two texts each; the second request fails, after the first batch was cached
    const { requests, fetchFn } = fakeEmbeddings([2]);
    const cacheDir = mkdtempSync(join(tmpdir(), 'cache-'));
    const embedder = () => embedderFor(E5, { apiKey: 'k', tokeniser, cacheDir, fetch: fetchFn, batchSize: 2, maxRetries: 0 });

    await expect(embedChunks(fake.db, CFG, E5, { embedder: embedder() })).rejects.toThrow();
    expect(requests).toEqual([['passage: H\nchunk 1', 'passage: H\nchunk 2'], ['passage: H\nchunk 3', 'passage: H\nchunk 4']]);
    expect(fake.vectors.get('chunk_embedding_e5_large')?.size ?? 0).toBe(0);

    const result = await embedChunks(fake.db, CFG, E5, { embedder: embedder() });
    expect(result).toMatchObject({ missing: 5, inserted: 5, embedded: 3, cached: 2 });
    expect(requests.slice(2)).toEqual([['passage: H\nchunk 3', 'passage: H\nchunk 4'], ['passage: H\nchunk 5']]);
    expect(fake.vectors.get('chunk_embedding_e5_large')!.size).toBe(5);
  });

  it('resumes from the table as well: vectors inserted before a crash are not embedded again', async () => {
    const fake = createFakeDb();
    seed(fake, 5);
    const { requests, fetchFn } = fakeEmbeddings([2]);
    const cacheDir = mkdtempSync(join(tmpdir(), 'cache-'));
    const embedder = () => embedderFor(E5, { apiKey: 'k', tokeniser, cacheDir, fetch: fetchFn, batchSize: 2, maxRetries: 0 });

    // Rounds of two chunks: the first round is inserted, the second fails before its insert
    await expect(embedChunks(fake.db, CFG, E5, { embedder: embedder(), chunkBatch: 2 })).rejects.toThrow();
    expect(fake.vectors.get('chunk_embedding_e5_large')!.size).toBe(2);

    const result = await embedChunks(fake.db, CFG, E5, { embedder: embedder(), chunkBatch: 2 });
    expect(result).toMatchObject({ missing: 3, inserted: 3, embedded: 3, cached: 0 });
    expect(requests.slice(2)).toEqual([['passage: H\nchunk 3', 'passage: H\nchunk 4'], ['passage: H\nchunk 5']]);
    expect(fake.vectors.get('chunk_embedding_e5_large')!.size).toBe(5);
  });

  it('reports the chunks whose input exceeds the model limit', async () => {
    const fake = createFakeDb();
    seed(fake, 2);
    fake.tables.chunk[1]!.text = 'x'.repeat(600);
    const { fetchFn } = fakeEmbeddings();
    const result = await embedChunks(fake.db, CFG, E5, { embedder: embedderWith(fetchFn, 32) });
    expect(result.truncated).toEqual(['c2']);
  });

  it('names the price of each configuration and the missing-vector query', () => {
    expect(embeddingCostUsd(3_000_000, 'e5_large')).toBeCloseTo(0.03, 10);
    expect(embeddingCostUsd(1_000_000, 'qwen3_4b')).toBeCloseTo(0.02, 10);
    expect(embeddingCostUsd(1, 'other')).toBeNull();
    expect(missingVectorsSql('chunk_embedding_bge_m3')).toContain('LEFT JOIN "chunk_embedding_bge_m3" e ON e."chunk_id" = c."id"');
  });

  it('serves the sentence pass of the semantic chunker from the same embedder', async () => {
    const { requests, fetchFn } = fakeEmbeddings();
    const embed = sentenceEmbedder(embedderWith(fetchFn, 32));
    const vectors = await embed(['Első mondat.', 'Második mondat.']);
    expect(vectors).toHaveLength(2);
    expect(requests[0]).toEqual(['passage: Első mondat.', 'passage: Második mondat.']);
  });
});
