import { describe, expect, it } from 'vitest';
import { measureBuilds, type BuildStore } from './builds.ts';

// A store of two chunk configurations and two vector tables, one of them empty
function store(): BuildStore & { tables: string[] } {
  const tables: string[] = [];
  return {
    tables,
    chunkConfigurations: async () => [
      { id: 'c-structure', name: 'structure-512-64' },
      { id: 'c-fixed', name: 'fixed-256-64' }
    ],
    embeddingConfigurations: async () => [
      { name: 'e5_large', table: 'chunk_embedding_e5_large', dimensions: 1024 },
      { name: 'qwen3_4b', table: 'chunk_embedding_qwen3_4b', dimensions: 2560 }
    ],
    vectors: async table => {
      tables.push(table);
      return table === 'chunk_embedding_e5_large'
        ? [
            { chunkConfigurationId: 'c-structure', vectors: 3000, vectorBytes: 3000 * 4104 },
            { chunkConfigurationId: 'c-fixed', vectors: 1000, vectorBytes: 1000 * 4104 }
          ]
        : [];
    },
    tableSizes: async table => ({
      heapBytes: 100,
      totalBytes: 900,
      indexes: table === 'chunk_embedding_e5_large' ? [{ name: 'chunk_embedding_e5_large_embedding_hnsw', method: 'hnsw', bytes: 800 }, { name: 'chunk_embedding_e5_large_pkey', method: 'btree', bytes: 40 }] : []
    })
  };
}

describe('index build sizes', () => {
  it('records the vectors of every build, the table and HNSW sizes, the estimated share of the index and the BM25 files', async () => {
    const s = store();
    const record = await measureBuilds(s, chunk => (chunk === 'fixed-256-64' ? [{ generation: 1, bytes: 2_000_000 }] : [{ generation: 1, bytes: 5_000_000 }, { generation: 2, bytes: 5_100_000 }]), new Date('2026-11-09T09:00:00Z'));
    expect(s.tables).toEqual(['chunk_embedding_e5_large', 'chunk_embedding_qwen3_4b']);
    expect(record.measuredAt).toBe('2026-11-09T09:00:00.000Z');
    expect(record.tables[0]).toMatchObject({ embedding: 'e5_large', vectors: 4000, heapBytes: 100, totalBytes: 900, hnswBytes: 800 });
    expect(record.tables[1]).toMatchObject({ embedding: 'qwen3_4b', vectors: 0, hnswBytes: 0 });
    expect(record.builds).toEqual([
      { chunk: 'fixed-256-64', embedding: 'e5_large', vectors: 1000, vectorBytes: 4_104_000, hnswBytesEstimate: 200 },
      { chunk: 'structure-512-64', embedding: 'e5_large', vectors: 3000, vectorBytes: 12_312_000, hnswBytesEstimate: 600 }
    ]);
    expect(record.bm25).toEqual([
      { chunk: 'fixed-256-64', files: [{ generation: 1, bytes: 2_000_000 }] },
      { chunk: 'structure-512-64', files: [{ generation: 1, bytes: 5_000_000 }, { generation: 2, bytes: 5_100_000 }] }
    ]);
    expect(record.note).toMatch(/hnswBytesEstimate is the share of the table index by vector count/);
  });

  it('refuses vectors of a chunk configuration it does not know', async () => {
    const s = store();
    s.vectors = async () => [{ chunkConfigurationId: 'c-gone', vectors: 1, vectorBytes: 1 }];
    await expect(measureBuilds(s, () => [])).rejects.toThrow(/unknown chunk configuration c-gone/);
  });
});
