import { matchesFilters, readProjectEnv, type ChunkFilterRecord, type RetrievalFilters } from '@rag/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb, type Db } from './client.ts';
import { createDenseSearcher, denseSearchSql, filtersToSql, searchDense, vectorLiteral, vectorType } from './dense.ts';

const CONFIG_ID = '0199d000-0000-7000-8000-000000000001';

describe('filters in SQL', () => {
  it('writes each filter of the request as a condition on the chunk row, numbered after the query parameters', () => {
    const { sql, params } = filtersToSql(
      { programme: 'MI-BSc', documentTypes: ['regulation', 'calendar'], date: '2026-10-13', language: 'hu', tags: ['exams'], documentVersionIds: [CONFIG_ID] },
      4
    );
    expect(sql.split(' AND ')).toEqual([
      `(coalesce(cardinality(c."programmes"), 0) = 0 OR $4::text = ANY(c."programmes"))`,
      `c."documentType" = ANY($5::"DocumentType"[])`,
      `(c."validFrom" IS NULL OR c."validFrom" <= $6::date)`,
      `(c."validTo" IS NULL OR c."validTo" >= $6::date)`,
      `c."language" = $7::"Language"`,
      `coalesce(c."tags", '{}') @> $8::text[]`,
      `c."documentVersionId" = ANY($9::uuid[])`
    ]);
    expect(params).toEqual(['MI-BSc', ['regulation', 'calendar'], '2026-10-13', 'hu', ['exams'], [CONFIG_ID]]);
    expect(filtersToSql({}, 1)).toEqual({ sql: '', params: [] });
  });

  it('refuses filters outside the shared schema', () => {
    expect(() => filtersToSql({ date: '13/10/2026' } as RetrievalFilters, 1)).toThrow();
    expect(() => filtersToSql({ documentTypes: ['thesis'] } as unknown as RetrievalFilters, 1)).toThrow();
  });
});

describe('dense search query', () => {
  it('orders by cosine distance over the configuration table, current versions of served documents only', () => {
    const { sql, params } = denseSearchSql({
      embeddingConfiguration: 'e5_large',
      dimensions: 3,
      chunkConfigurationId: CONFIG_ID,
      vector: [0.5, -0.25, 1],
      n: 30,
      filters: { date: '2026-10-13' }
    });
    expect(sql).toContain('FROM "chunk_embedding_e5_large" e');
    expect(sql).toContain('1 - (e."embedding" <=> $1::vector(3)) AS "similarity"');
    expect(sql).toContain('ORDER BY e."embedding" <=> $1::vector(3)');
    expect(sql).toContain(`AND d."currentVersionId" = v."id" AND d."status" IN ('active', 'missing')`);
    expect(sql).toContain('AND (c."validFrom" IS NULL OR c."validFrom" <= $4::date)');
    expect(params).toEqual(['[0.5,-0.25,1]', CONFIG_ID, 30, '2026-10-13']);
  });

  it('uses halfvec above 2000 dimensions, as the Qwen3 table does, and guards its inputs', () => {
    expect(vectorType(1024)).toBe('vector(1024)');
    expect(vectorType(2560)).toBe('halfvec(2560)');
    expect(() => vectorType(4001)).toThrow();
    expect(() => vectorLiteral([1, Number.NaN])).toThrow();
    const base = { embeddingConfiguration: 'e5_large', dimensions: 2, chunkConfigurationId: CONFIG_ID, vector: [1, 0], n: 5, filters: {} };
    expect(() => denseSearchSql({ ...base, embeddingConfiguration: 'e5"; drop table x; --' })).toThrow(/cannot name/);
    expect(() => denseSearchSql({ ...base, vector: [1] })).toThrow(/1 dimensions/);
    expect(() => denseSearchSql({ ...base, n: 0 })).toThrow(/positive/);
    expect(() => createDenseSearcher({} as Db, { embeddingConfiguration: 'unknown', chunkConfigurationId: CONFIG_ID })).toThrow(/unknown/);
  });
});

// Read-only checks against the database on the server (through the tunnel). They run only when
// RAG_DB_TESTS=1 is set and DATABASE_URL is reachable, and write nothing.
const url = readProjectEnv().DATABASE_URL;
const enabled = process.env.RAG_DB_TESTS === '1' && Boolean(url);

describe.skipIf(!enabled)('dense search on the database', () => {
  let db: Db;
  beforeAll(() => {
    db = createDb(url);
  });
  afterAll(async () => {
    await db?.$disconnect();
  });

  it('applies the SQL filters exactly as matchesFilters does for the BM25 branch', async () => {
    const records: ChunkFilterRecord[] = [
      { programmes: [], documentType: 'regulation', validFrom: null, validTo: null, language: 'hu', tags: [], documentVersionId: CONFIG_ID },
      { programmes: ['MI-BSc'], documentType: 'calendar', validFrom: '2026-09-01', validTo: '2027-08-31', language: 'en', tags: ['exams', 'deadlines'], documentVersionId: CONFIG_ID },
      { programmes: ['GI-BSc'], documentType: 'curriculum', validFrom: '2025-09-01', validTo: '2026-08-31', language: 'hu', tags: ['courses'], documentVersionId: CONFIG_ID }
    ];
    const filterSets: RetrievalFilters[] = [
      {},
      { programme: 'MI-BSc' },
      { documentTypes: ['calendar', 'curriculum'] },
      { date: '2026-10-13' },
      { date: '2026-09-01' },
      { language: 'en' },
      { tags: ['exams'] },
      { tags: [] },
      { documentVersionIds: ['0199d000-0000-7000-8000-000000000002'] },
      { programme: 'GI-BSc', date: '2026-10-13' }
    ];
    for (const record of records) {
      for (const filters of filterSets) {
        const { sql, params } = filtersToSql(filters, 8);
        const query =
          `SELECT ${sql || 'true'} AS "pass" FROM (SELECT $1::text[] AS "programmes", $2::"DocumentType" AS "documentType", $3::date AS "validFrom", ` +
          `$4::date AS "validTo", $5::"Language" AS "language", $6::text[] AS "tags", $7::uuid AS "documentVersionId") c`;
        const [row] = await db.$queryRawUnsafe<Array<{ pass: boolean }>>(
          query,
          record.programmes, record.documentType, record.validFrom, record.validTo, record.language, record.tags, record.documentVersionId, ...params
        );
        expect([filters, row?.pass]).toEqual([filters, matchesFilters(record, filters)]);
      }
    }
  });

  it('runs the HNSW search with the query-time settings on the seeded configuration', async () => {
    const config = await db.chunkConfiguration.findUniqueOrThrow({ where: { name: 'structure-512-64' } });
    const vector = Array.from({ length: 1024 }, (_, i) => (i === 0 ? 1 : 0));
    const hits = await searchDense(db, { embeddingConfiguration: 'e5_large', dimensions: 1024, chunkConfigurationId: config.id, vector, n: 5, filters: { date: '2026-10-13' } });
    expect(Array.isArray(hits)).toBe(true);
    expect(hits.length).toBeLessThanOrEqual(5);
  });
});
