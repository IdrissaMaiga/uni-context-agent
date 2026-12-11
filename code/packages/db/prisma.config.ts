import { defineConfig } from 'prisma/config';
import { readProjectEnv } from '@rag/shared';

// Prisma 7 configuration (architecture.md, Section 3.4). The CLI and the client are pinned to
// major version 7. The vector tables are external: Migrate neither creates nor drops them, and
// their raw SQL migration sits in prisma/migrations beside the generated relational ones, so
// `prisma migrate deploy` applies both in order. The connection string comes from code/.env
// through the shared loader; without it only `prisma generate` works.
const url = readProjectEnv().DATABASE_URL;

export default defineConfig({
  schema: 'prisma/schema.prisma',
  experimental: { externalTables: true },
  tables: {
    external: ['public.chunk_embedding_e5_large', 'public.chunk_embedding_bge_m3', 'public.chunk_embedding_qwen3_4b']
  },
  migrations: { path: 'prisma/migrations', seed: 'node prisma/seed.ts' },
  ...(url && { datasource: { url } })
});
