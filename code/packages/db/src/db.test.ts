import { readProjectEnv } from '@rag/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb, type Db } from './client.ts';
import { seed } from './seed.ts';
import { CHUNK_CONFIGURATIONS, EMBEDDING_CONFIGURATIONS, RECORDS_CHUNK_CONFIGURATIONS, MVP_ACTIVE_CONFIGURATION, vectorTableName } from './seed-data.ts';

// Integration test against the migrated database (the tunnel to the server in development, the
// Compose container on the server). It writes to that database (the seed), so it runs only when
// RAG_DB_TESTS=1 is set, never merely because the tunnel is open; it is skipped, not failed, when
// no database is reachable, so that the unit tests run without one.
const url = process.env.RAG_DB_TESTS === '1' ? readProjectEnv().DATABASE_URL : undefined;

async function reachable(db: Db): Promise<boolean> {
  try {
    await Promise.race([db.$queryRaw`select 1`, new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 3000))]);
    return true;
  } catch {
    return false;
  }
}

describe.skipIf(!url)('database', () => {
  let db: Db;
  let available = false;

  beforeAll(async () => {
    db = createDb(url);
    available = await reachable(db);
    if (!available) console.warn('database tests skipped: DATABASE_URL is not reachable (open the tunnel with tools/tunnel.ps1)');
  });

  afterAll(async () => {
    await db?.$disconnect();
  });

  it('has the vector extension and the three external vector tables with HNSW indexes', async ctx => {
    if (!available) return ctx.skip();
    const [extension] = await db.$queryRaw<{ extversion: string }[]>`select extversion from pg_extension where extname = 'vector'`;
    expect(extension?.extversion).toMatch(/^0\.8\.\d+$|^[1-9]/);
    const tables = await db.$queryRaw<{ tablename: string }[]>`select tablename from pg_tables where schemaname = 'public' and tablename like 'chunk_embedding_%' order by 1`;
    expect(tables.map(t => t.tablename)).toEqual(EMBEDDING_CONFIGURATIONS.map(c => vectorTableName(c.name)).sort());
    const indexes = await db.$queryRaw<{ indexdef: string }[]>`select indexdef from pg_indexes where indexdef like '%USING hnsw%'`;
    expect(indexes).toHaveLength(3);
    for (const { indexdef } of indexes) expect(indexdef).toMatch(/m='16', ef_construction='64'/);
  });

  it('seeds the configurations idempotently and keeps the MVP active configuration', async ctx => {
    if (!available) return ctx.skip();
    await seed(db);
    await seed(db);
    expect(await db.chunkConfiguration.count()).toBe(CHUNK_CONFIGURATIONS.length + RECORDS_CHUNK_CONFIGURATIONS.length);
    expect(await db.embeddingConfiguration.count()).toBe(EMBEDDING_CONFIGURATIONS.length);
    expect(await db.rerankerConfiguration.count()).toBe(1);
    const active = await db.activeConfiguration.findUniqueOrThrow({
      where: { id: 1 },
      include: { chunkConfiguration: true, embeddingConfiguration: true }
    });
    expect(active.chunkConfiguration.name).toBe(MVP_ACTIVE_CONFIGURATION.chunkConfiguration);
    expect(active.embeddingConfiguration.name).toBe(MVP_ACTIVE_CONFIGURATION.embeddingConfiguration);
    expect(active).toMatchObject({ retrievalMethod: 'hybrid', rerankingEnabled: false, contextTokenBudget: 3000, candidates: 30, rrfK: 10 });
  });

  it('refuses a second active configuration row', async ctx => {
    if (!available) return ctx.skip();
    const active = await db.activeConfiguration.findUniqueOrThrow({ where: { id: 1 } });
    await expect(
      db.activeConfiguration.create({
        data: {
          id: 2,
          chunkConfigurationId: active.chunkConfigurationId,
          embeddingConfigurationId: active.embeddingConfigurationId,
          retrievalMethod: active.retrievalMethod,
          contextTokenBudget: 3000,
          candidates: 30,
          rrfK: 10,
          bm25Generation: 0
        }
      })
    ).rejects.toThrow(/single_row/);
  });
});
