-- Vector tables (docs/architecture.md, Sections 3.4 and 4.1): one per embedding configuration,
-- written by hand because a vector(n) column has a fixed dimension per configuration. They are
-- listed as external in prisma.config.ts, so Prisma Migrate neither diffs nor drops them; this
-- file is applied by `prisma migrate deploy` in order with the relational migrations.
-- Dimensions up to 2000 use vector(n); Qwen3-Embedding-4B with 2560 needs halfvec(n).
-- Each table has an HNSW index (cosine, M = 16, ef_construction = 64) and a B-tree on the
-- chunk configuration id. Query time sets hnsw.ef_search = 100 and hnsw.iterative_scan.

CREATE EXTENSION IF NOT EXISTS vector;

-- intfloat/multilingual-e5-large, 1024 dimensions
CREATE TABLE "chunk_embedding_e5_large" (
    "chunk_id" UUID NOT NULL,
    "chunk_configuration_id" UUID NOT NULL,
    "embedding" vector(1024) NOT NULL,
    CONSTRAINT "chunk_embedding_e5_large_pkey" PRIMARY KEY ("chunk_id"),
    CONSTRAINT "chunk_embedding_e5_large_chunk_id_fkey" FOREIGN KEY ("chunk_id") REFERENCES "Chunk"("id") ON DELETE CASCADE,
    CONSTRAINT "chunk_embedding_e5_large_chunk_configuration_id_fkey" FOREIGN KEY ("chunk_configuration_id") REFERENCES "ChunkConfiguration"("id") ON DELETE CASCADE
);
CREATE INDEX "chunk_embedding_e5_large_embedding_hnsw" ON "chunk_embedding_e5_large" USING hnsw ("embedding" vector_cosine_ops) WITH (m = 16, ef_construction = 64);
CREATE INDEX "chunk_embedding_e5_large_chunk_configuration_id_idx" ON "chunk_embedding_e5_large" ("chunk_configuration_id");

-- BAAI/bge-m3, 1024 dimensions
CREATE TABLE "chunk_embedding_bge_m3" (
    "chunk_id" UUID NOT NULL,
    "chunk_configuration_id" UUID NOT NULL,
    "embedding" vector(1024) NOT NULL,
    CONSTRAINT "chunk_embedding_bge_m3_pkey" PRIMARY KEY ("chunk_id"),
    CONSTRAINT "chunk_embedding_bge_m3_chunk_id_fkey" FOREIGN KEY ("chunk_id") REFERENCES "Chunk"("id") ON DELETE CASCADE,
    CONSTRAINT "chunk_embedding_bge_m3_chunk_configuration_id_fkey" FOREIGN KEY ("chunk_configuration_id") REFERENCES "ChunkConfiguration"("id") ON DELETE CASCADE
);
CREATE INDEX "chunk_embedding_bge_m3_embedding_hnsw" ON "chunk_embedding_bge_m3" USING hnsw ("embedding" vector_cosine_ops) WITH (m = 16, ef_construction = 64);
CREATE INDEX "chunk_embedding_bge_m3_chunk_configuration_id_idx" ON "chunk_embedding_bge_m3" ("chunk_configuration_id");

-- Qwen/Qwen3-Embedding-4B, 2560 dimensions
CREATE TABLE "chunk_embedding_qwen3_4b" (
    "chunk_id" UUID NOT NULL,
    "chunk_configuration_id" UUID NOT NULL,
    "embedding" halfvec(2560) NOT NULL,
    CONSTRAINT "chunk_embedding_qwen3_4b_pkey" PRIMARY KEY ("chunk_id"),
    CONSTRAINT "chunk_embedding_qwen3_4b_chunk_id_fkey" FOREIGN KEY ("chunk_id") REFERENCES "Chunk"("id") ON DELETE CASCADE,
    CONSTRAINT "chunk_embedding_qwen3_4b_chunk_configuration_id_fkey" FOREIGN KEY ("chunk_configuration_id") REFERENCES "ChunkConfiguration"("id") ON DELETE CASCADE
);
CREATE INDEX "chunk_embedding_qwen3_4b_embedding_hnsw" ON "chunk_embedding_qwen3_4b" USING hnsw ("embedding" halfvec_cosine_ops) WITH (m = 16, ef_construction = 64);
CREATE INDEX "chunk_embedding_qwen3_4b_chunk_configuration_id_idx" ON "chunk_embedding_qwen3_4b" ("chunk_configuration_id");
