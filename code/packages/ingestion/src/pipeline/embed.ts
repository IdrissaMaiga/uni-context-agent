import { join } from 'node:path';
import { vectorTableName, vectorType, type Db } from '@rag/db';
import { createEmbedderFromSettings, openFileVectorCache, VECTOR_CACHE_DIR, type Embedder } from '@rag/models';
import { chunkEmbeddingText } from '@rag/shared';
import { SPECIAL_TOKENS, type EmbedSentences, type Tokeniser } from '../chunking/index.ts';
import { byString, type EmbeddingConfigurationRow } from './types.ts';

// The embed stage for one chunk configuration and one embedding configuration (architecture.md,
// Sections 5.5 and 5.6): every Chunk row of the configuration whose vector is missing from the
// configuration's table is embedded through the cached embedder and inserted, 50 vectors per
// statement with nine significant digits. The embedder writes its file cache after every batch,
// so a build that crashes resumes without paying again, and a chunk already in the table is
// never embedded again either.

// USD per million input tokens on the pinned endpoint (Section 5.5)
export const EMBEDDING_PRICE_PER_MILLION_TOKENS: Readonly<Record<string, number>> = {
  e5_large: 0.01,
  bge_m3: 0.01,
  qwen3_4b: 0.02
};

export function embeddingCostUsd(tokens: number, configurationName: string): number | null {
  const price = EMBEDDING_PRICE_PER_MILLION_TOKENS[configurationName];
  return price === undefined ? null : (tokens / 1_000_000) * price;
}

// Vectors per INSERT, which keeps each statement under about 1 MB on its way through the tunnel
export const VECTOR_BATCH = 50;
// Chunk rows read and embedded per round; the embedder batches the requests itself
export const DEFAULT_CHUNK_BATCH = 256;

// Nine significant digits give back a float32 exactly, the precision pgvector stores
export const vectorText = (vector: readonly number[]) => `[${vector.map(x => Number(x.toPrecision(9))).join(',')}]`;

// The chunk ids of a configuration without a vector in the table, in id order
export function missingVectorsSql(table: string): string {
  return `SELECT c."id"::text AS "id" FROM "Chunk" c LEFT JOIN "${table}" e ON e."chunk_id" = c."id" WHERE c."chunkConfigurationId" = $1::uuid AND e."chunk_id" IS NULL ORDER BY c."id"`;
}

export function insertVectorsSql(table: string, type: string): string {
  return `INSERT INTO "${table}" ("chunk_id", "chunk_configuration_id", "embedding") SELECT x.id, $2::uuid, x.v::${type} FROM unnest($1::uuid[], $3::text[]) AS x(id, v)`;
}

export interface EmbedOptions {
  embedder: Embedder;
  chunkBatch?: number;
}

export interface EmbedStageResult {
  chunkConfigurationId: string;
  embeddingConfiguration: string;
  missing: number;
  inserted: number;
  embedded: number;
  cached: number;
  tokens: number;
  // Chunk ids whose input exceeded the model's input limit, as the embedder reported them
  truncated: string[];
  servedBy: string[];
}

export async function embedChunks(db: Db, chunkConfigurationId: string, embedding: EmbeddingConfigurationRow, options: EmbedOptions): Promise<EmbedStageResult> {
  const table = vectorTableName(embedding.name);
  const type = vectorType(embedding.dimensions);
  const chunkBatch = options.chunkBatch ?? DEFAULT_CHUNK_BATCH;
  const missing = (await db.$queryRawUnsafe<Array<{ id: string }>>(missingVectorsSql(table), chunkConfigurationId)).map(row => row.id);
  const result: EmbedStageResult = { chunkConfigurationId, embeddingConfiguration: embedding.name, missing: missing.length, inserted: 0, embedded: 0, cached: 0, tokens: 0, truncated: [], servedBy: [] };
  const servedBy = new Set<string>();

  for (let start = 0; start < missing.length; start += chunkBatch) {
    const ids = missing.slice(start, start + chunkBatch);
    const rows = await db.chunk.findMany({ where: { id: { in: ids } }, select: { id: true, headingPath: true, text: true } });
    rows.sort((x, y) => byString(x.id, y.id));
    const texts = rows.map(row => chunkEmbeddingText(row.headingPath, row.text));
    const embedded = await options.embedder.embed(texts, 'passage');
    result.embedded += embedded.embedded;
    result.cached += embedded.cached;
    result.tokens += embedded.tokens;
    result.truncated.push(...embedded.truncated.map(i => rows[i]!.id));
    for (const provider of embedded.servedBy) servedBy.add(provider);
    for (let i = 0; i < rows.length; i += VECTOR_BATCH) {
      const batch = rows.slice(i, i + VECTOR_BATCH);
      await db.$executeRawUnsafe(
        insertVectorsSql(table, type),
        batch.map(row => row.id),
        chunkConfigurationId,
        batch.map((_, j) => vectorText(embedded.vectors[i + j]!))
      );
      result.inserted += batch.length;
    }
  }
  result.servedBy = [...servedBy];
  return result;
}

export interface EmbedderSettingsOptions {
  apiKey?: string | undefined;
  tokeniser: Tokeniser;
  cacheDir?: string;
  // Injected in tests
  fetch?: typeof fetch;
  batchSize?: number;
  maxRetries?: number;
}

// The cached embedder of an embedding configuration: the file cache VECTOR_CACHE_DIR/<name>.jsonl
// and the token counter of the pinned tokeniser, which reports inputs above the model's limit
export function embedderFor(embedding: EmbeddingConfigurationRow, options: EmbedderSettingsOptions): Embedder {
  return createEmbedderFromSettings(
    {
      name: embedding.name,
      model: embedding.model,
      endpoint: embedding.endpoint,
      provider: embedding.provider,
      dimensions: embedding.dimensions,
      passagePrefix: embedding.passagePrefix,
      queryPrefix: embedding.queryPrefix,
      maxInputTokens: embedding.maxInputTokens
    },
    {
      apiKey: options.apiKey,
      cache: openFileVectorCache(join(options.cacheDir ?? VECTOR_CACHE_DIR, `${embedding.name}.jsonl`)),
      countTokens: text => options.tokeniser.countTokens(text) + SPECIAL_TOKENS,
      ...(options.fetch && { fetch: options.fetch }),
      ...(options.batchSize !== undefined && { batchSize: options.batchSize }),
      ...(options.maxRetries !== undefined && { maxRetries: options.maxRetries })
    }
  );
}

// The sentence pass of the semantic chunker over the same cached embedder (Section 5.4)
export function sentenceEmbedder(embedder: Embedder): EmbedSentences {
  return async sentences => (await embedder.embed(sentences, 'passage')).vectors;
}
