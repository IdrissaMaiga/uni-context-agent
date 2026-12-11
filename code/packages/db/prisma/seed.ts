// Seeds the configuration rows: `pnpm --filter @rag/db seed`, or through `prisma migrate dev`
// and `prisma db seed` (prisma.config.ts names this script).
import { createDb } from '../src/client.ts';
import { seed } from '../src/seed.ts';

const db = createDb();
try {
  await seed(db);
  const [chunks, embeddings, rerankers, active] = await Promise.all([
    db.chunkConfiguration.count(),
    db.embeddingConfiguration.count(),
    db.rerankerConfiguration.count(),
    db.activeConfiguration.findUnique({ where: { id: 1 }, include: { chunkConfiguration: true, embeddingConfiguration: true } })
  ]);
  console.error(`Seeded ${chunks} chunk, ${embeddings} embedding and ${rerankers} reranker configurations.`);
  console.error(`Active: ${active?.chunkConfiguration.name} with ${active?.embeddingConfiguration.name}, ${active?.retrievalMethod}, reranking ${active?.rerankingEnabled ? 'on' : 'off'}.`);
} finally {
  await db.$disconnect();
}
