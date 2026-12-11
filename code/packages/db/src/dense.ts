import { RetrievalFiltersSchema, type RetrievalFilters } from '@rag/shared';
import type { PrismaClient } from '../generated/client.ts';
import { EMBEDDING_CONFIGURATIONS, vectorTableName } from './seed-data.ts';

// Dense search over the vector table of an embedding configuration (architecture.md, Sections 4.1,
// 6.1 and 6.2). The filters of the request are applied in the query, on the filter columns the chunk
// copies from its document, with the same meaning as matchesFilters in packages/shared, which the
// BM25 branch applies while scoring; so each branch returns N chunks that satisfy them. Only chunks
// of the current version of a served document (active or missing) are returned. pgvector's HNSW
// search runs with ef_search = 200 (raised from 100 by the storage acceptance test of Mon 19 October,
// docs/storage-test.md, section 10) and iterative scans in strict order, which continue until N rows
// pass the filters or hnsw.max_scan_tuples is reached.

export const HNSW_EF_SEARCH = 200;

export interface SqlFragment {
  sql: string;
  params: unknown[];
}

// The WHERE conditions of the filters on the "Chunk" row aliased `c`. Parameters are numbered from
// `firstParam`, so the fragment can follow the parameters of the query around it.
export function filtersToSql(filters: RetrievalFilters, firstParam: number, alias = 'c'): SqlFragment {
  const parsed = RetrievalFiltersSchema.parse(filters);
  const conditions: string[] = [];
  const params: unknown[] = [];
  const param = (value: unknown, cast: string) => {
    params.push(value);
    return `$${firstParam + params.length - 1}::${cast}`;
  };
  const col = (name: string) => `${alias}."${name}"`;

  // A chunk whose document names no programme applies to every programme
  if (parsed.programme !== undefined) conditions.push(`(coalesce(cardinality(${col('programmes')}), 0) = 0 OR ${param(parsed.programme, 'text')} = ANY(${col('programmes')}))`);
  if (parsed.documentTypes !== undefined) conditions.push(`${col('documentType')} = ANY(${param(parsed.documentTypes, '"DocumentType"[]')})`);
  if (parsed.date !== undefined) {
    const date = param(parsed.date, 'date');
    conditions.push(`(${col('validFrom')} IS NULL OR ${col('validFrom')} <= ${date})`, `(${col('validTo')} IS NULL OR ${col('validTo')} >= ${date})`);
  }
  if (parsed.language !== undefined) conditions.push(`${col('language')} = ${param(parsed.language, '"Language"')}`);
  if (parsed.tags !== undefined) conditions.push(`coalesce(${col('tags')}, '{}') @> ${param(parsed.tags, 'text[]')}`);
  if (parsed.documentVersionIds !== undefined) conditions.push(`${col('documentVersionId')} = ANY(${param(parsed.documentVersionIds, 'uuid[]')})`);
  return { sql: conditions.join(' AND '), params };
}

// The vector type of a configuration's table: vector(n) up to 2000 dimensions, halfvec(n) above
export function vectorType(dimensions: number): string {
  if (!Number.isInteger(dimensions) || dimensions < 1 || dimensions > 4000) throw new Error(`no vector type holds ${dimensions} dimensions`);
  return dimensions <= 2000 ? `vector(${dimensions})` : `halfvec(${dimensions})`;
}

export function vectorLiteral(vector: readonly number[]): string {
  if (vector.some(x => !Number.isFinite(x))) throw new Error('a query vector holds a value that is not finite');
  return `[${vector.join(',')}]`;
}

export interface DenseQueryOptions {
  // Name of the embedding configuration, which names its vector table
  embeddingConfiguration: string;
  dimensions: number;
  chunkConfigurationId: string;
  vector: readonly number[];
  n: number;
  filters: RetrievalFilters;
}

export function denseSearchSql(options: DenseQueryOptions): SqlFragment {
  if (!/^[a-z0-9_]+$/u.test(options.embeddingConfiguration)) throw new Error(`"${options.embeddingConfiguration}" cannot name a vector table`);
  if (options.vector.length !== options.dimensions) throw new Error(`the query vector has ${options.vector.length} dimensions, the table ${options.dimensions}`);
  if (!Number.isInteger(options.n) || options.n < 1) throw new Error(`N must be a positive integer, got ${options.n}`);
  const type = vectorType(options.dimensions);
  // $1 query vector, $2 chunk configuration, $3 N, then the filters
  const filters = filtersToSql(options.filters, 4);
  const sql = [
    `SELECT e."chunk_id"::text AS "chunkId", 1 - (e."embedding" <=> $1::${type}) AS "similarity"`,
    `FROM "${vectorTableName(options.embeddingConfiguration)}" e`,
    `JOIN "Chunk" c ON c."id" = e."chunk_id"`,
    `JOIN "DocumentVersion" v ON v."id" = c."documentVersionId"`,
    `JOIN "Document" d ON d."id" = v."documentId"`,
    `WHERE e."chunk_configuration_id" = $2::uuid`,
    `AND d."currentVersionId" = v."id" AND d."status" IN ('active', 'missing')`,
    ...(filters.sql ? [`AND ${filters.sql}`] : []),
    `ORDER BY e."embedding" <=> $1::${type}`,
    `LIMIT $3::int`
  ].join('\n');
  return { sql, params: [vectorLiteral(options.vector), options.chunkConfigurationId, options.n, ...filters.params] };
}

export interface DenseHitRow {
  chunkId: string;
  similarity: number;
}

// Runs one dense search in a transaction that sets the HNSW parameters for this query only
export async function searchDense(db: PrismaClient, options: DenseQueryOptions): Promise<DenseHitRow[]> {
  const { sql, params } = denseSearchSql(options);
  return db.$transaction(async tx => {
    await tx.$executeRawUnsafe(`SET LOCAL hnsw.ef_search = ${HNSW_EF_SEARCH}`);
    await tx.$executeRawUnsafe(`SET LOCAL hnsw.iterative_scan = strict_order`);
    const rows = await tx.$queryRawUnsafe<Array<{ chunkId: string; similarity: number | string }>>(sql, ...params);
    return rows.map(row => ({ chunkId: row.chunkId, similarity: Number(row.similarity) }));
  });
}

// A dense searcher for the retrieval package, bound to one embedding and one chunk configuration
export function createDenseSearcher(db: PrismaClient, binding: { embeddingConfiguration: string; chunkConfigurationId: string; dimensions?: number }) {
  const dimensions = binding.dimensions ?? EMBEDDING_CONFIGURATIONS.find(c => c.name === binding.embeddingConfiguration)?.dimensions;
  if (dimensions === undefined) throw new Error(`unknown embedding configuration "${binding.embeddingConfiguration}"`);
  return {
    search: (vector: readonly number[], options: { n: number; filters: RetrievalFilters }) =>
      searchDense(db, { embeddingConfiguration: binding.embeddingConfiguration, chunkConfigurationId: binding.chunkConfigurationId, dimensions, vector, ...options })
  };
}
