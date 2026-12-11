import { describe, expect, it } from 'vitest';
import type { Db } from './client.ts';
import { seed } from './seed.ts';
import { MVP_ACTIVE_CONFIGURATION } from './seed-data.ts';

// The seed on a fake client: what it writes to the active configuration row when it creates it and
// when it runs again after `cli activate`

function fakeDb() {
  const upserts: Array<{ create: Record<string, unknown>; update: Record<string, unknown> }> = [];
  const byName = (name: string) => ({ id: `id-of-${name}`, name });
  const table = { upsert: async () => undefined, findUniqueOrThrow: async ({ where }: { where: { name: string } }) => byName(where.name) };
  const db = {
    embeddingConfiguration: table,
    rerankerConfiguration: table,
    chunkConfiguration: table,
    activeConfiguration: { upsert: async (args: { create: Record<string, unknown>; update: Record<string, unknown> }) => void upserts.push(args) }
  } as unknown as Db;
  return { db, upserts };
}

describe('seed', () => {
  it('creates the active row with the MVP configuration, and leaves the configuration, generation and reranker of an existing row alone', async () => {
    const { db, upserts } = fakeDb();
    await seed(db);
    const [{ create, update }] = upserts as [(typeof upserts)[number]];
    expect(create).toMatchObject({
      id: 1,
      chunkConfigurationId: `id-of-${MVP_ACTIVE_CONFIGURATION.chunkConfiguration}`,
      embeddingConfigurationId: `id-of-${MVP_ACTIVE_CONFIGURATION.embeddingConfiguration}`,
      bm25Generation: MVP_ACTIVE_CONFIGURATION.bm25Generation,
      rerankerConfigurationId: null
    });
    for (const field of ['chunkConfigurationId', 'embeddingConfigurationId', 'bm25Generation', 'rerankingEnabled', 'rerankerConfigurationId']) expect(update).not.toHaveProperty(field);
    expect(update).toMatchObject({ retrievalMethod: MVP_ACTIVE_CONFIGURATION.retrievalMethod, rrfK: MVP_ACTIVE_CONFIGURATION.rrfK });
    expect(update.activatedAt).toBeInstanceOf(Date);
  });
});
