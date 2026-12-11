// The size of every index build (docs/evaluation-method.md, section 4: index build time and size are
// secondary measures; architecture.md, Section 10.3): per (chunk configuration, embedding
// configuration) pair the vector count and the bytes of its vectors, per vector table its heap and
// total size with the HNSW index, and per chunk configuration the bytes of its BM25 files. Each
// embedding configuration has one vector table with one HNSW index over every chunk configuration,
// so the index size of one build is not stored apart; it is estimated as the build's share of the
// table's vectors and labelled as an estimate. The store does read-only queries only.

export interface VectorTableSizes {
  heapBytes: number;
  // Heap, TOAST and every index
  totalBytes: number;
  indexes: Array<{ name: string; method: string; bytes: number }>;
}

export interface BuildStore {
  chunkConfigurations(): Promise<Array<{ id: string; name: string }>>;
  embeddingConfigurations(): Promise<Array<{ name: string; table: string; dimensions: number }>>;
  // Per chunk configuration id: the vectors of the table and the bytes their column values take
  vectors(table: string): Promise<Array<{ chunkConfigurationId: string; vectors: number; vectorBytes: number }>>;
  tableSizes(table: string): Promise<VectorTableSizes>;
}

export interface Bm25File {
  generation: number;
  bytes: number;
}

export interface BuildRecord {
  chunk: string;
  embedding: string;
  vectors: number;
  vectorBytes: number;
  // The build's share of the table's HNSW index by vector count: an estimate, not a measurement
  hnswBytesEstimate: number;
}

export interface BuildsRecord {
  measuredAt: string;
  tables: Array<{ embedding: string; table: string; dimensions: number; vectors: number } & VectorTableSizes & { hnswBytes: number }>;
  builds: BuildRecord[];
  bm25: Array<{ chunk: string; files: Bm25File[] }>;
  note: string;
}

export const BUILDS_NOTE =
  'One HNSW index per vector table serves every chunk configuration, so hnswBytesEstimate is the share of the table index by vector count; vectorBytes is the measured size of the build\'s vector values.';

export async function measureBuilds(store: BuildStore, bm25Files: (chunk: string) => Bm25File[], measuredAt: Date = new Date()): Promise<BuildsRecord> {
  const chunks = await store.chunkConfigurations();
  const chunkName = new Map(chunks.map(c => [c.id, c.name]));
  const tables: BuildsRecord['tables'] = [];
  const builds: BuildRecord[] = [];
  for (const embedding of await store.embeddingConfigurations()) {
    const rows = await store.vectors(embedding.table);
    const sizes = await store.tableSizes(embedding.table);
    const hnswBytes = sizes.indexes.filter(index => index.method === 'hnsw').reduce((sum, index) => sum + index.bytes, 0);
    const total = rows.reduce((sum, row) => sum + row.vectors, 0);
    tables.push({ embedding: embedding.name, table: embedding.table, dimensions: embedding.dimensions, vectors: total, ...sizes, hnswBytes });
    for (const row of rows) {
      const chunk = chunkName.get(row.chunkConfigurationId);
      if (!chunk) throw new Error(`${embedding.table} holds vectors of an unknown chunk configuration ${row.chunkConfigurationId}`);
      builds.push({ chunk, embedding: embedding.name, vectors: row.vectors, vectorBytes: row.vectorBytes, hnswBytesEstimate: total > 0 ? Math.round((hnswBytes * row.vectors) / total) : 0 });
    }
  }
  builds.sort((x, y) => (x.chunk + x.embedding < y.chunk + y.embedding ? -1 : 1));
  return {
    measuredAt: measuredAt.toISOString(),
    tables,
    builds,
    bm25: chunks.map(c => ({ chunk: c.name, files: bm25Files(c.name) })).sort((x, y) => (x.chunk < y.chunk ? -1 : 1)),
    note: BUILDS_NOTE
  };
}
