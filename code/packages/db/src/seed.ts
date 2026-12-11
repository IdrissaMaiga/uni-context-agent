import type { Db } from './client.ts';
import { CHUNK_CONFIGURATIONS, EMBEDDING_CONFIGURATIONS, RECORDS_CHUNK_CONFIGURATIONS, MVP_ACTIVE_CONFIGURATION, RERANKER_CONFIGURATION } from './seed-data.ts';

// Inserts the configuration rows (seed-data.ts) and the MVP active configuration. Upserts by
// name, so a re-run updates the rows in place and keeps their ids. The active row is created with
// the MVP configuration when it is absent; a re-run keeps its chunk and embedding configuration and
// its BM25 generation, which `cli activate` switches together and only the indexer advances
// (Section 5.7), and its reranker fields, and takes a new activation time. A re-run never touches the evidence
// thresholds: they are calibrated on the development set (Section 6.4) and written only by the
// calibration, so the seed sets them only when it creates a row.
const withoutThreshold = <T extends { threshold?: unknown }>({ threshold: _threshold, ...rest }: T) => rest;

export async function seed(db: Db): Promise<void> {
  for (const config of EMBEDDING_CONFIGURATIONS) {
    await db.embeddingConfiguration.upsert({ where: { name: config.name }, create: config, update: withoutThreshold(config) });
  }
  await db.rerankerConfiguration.upsert({
    where: { name: RERANKER_CONFIGURATION.name },
    create: RERANKER_CONFIGURATION,
    update: withoutThreshold(RERANKER_CONFIGURATION)
  });
  for (const config of [...CHUNK_CONFIGURATIONS, ...RECORDS_CHUNK_CONFIGURATIONS]) {
    await db.chunkConfiguration.upsert({ where: { name: config.name }, create: config, update: config });
  }

  const chunk = await db.chunkConfiguration.findUniqueOrThrow({ where: { name: MVP_ACTIVE_CONFIGURATION.chunkConfiguration } });
  const embedding = await db.embeddingConfiguration.findUniqueOrThrow({ where: { name: MVP_ACTIVE_CONFIGURATION.embeddingConfiguration } });
  const retrieval = {
    retrievalMethod: MVP_ACTIVE_CONFIGURATION.retrievalMethod,
    contextTokenBudget: MVP_ACTIVE_CONFIGURATION.contextTokenBudget,
    candidates: MVP_ACTIVE_CONFIGURATION.candidates,
    rrfK: MVP_ACTIVE_CONFIGURATION.rrfK
  };
  // A re-run keeps the configuration ids with the BM25 generation built for them (an activated
  // configuration would otherwise be named with another configuration's generation) and the
  // reranker fields, which an administrator or the week 11 freeze set, and records the time of the
  // change, so that the services built from the old row are built again
  await db.activeConfiguration.upsert({
    where: { id: 1 },
    create: {
      id: 1,
      chunkConfigurationId: chunk.id,
      embeddingConfigurationId: embedding.id,
      ...retrieval,
      rerankingEnabled: MVP_ACTIVE_CONFIGURATION.rerankingEnabled,
      rerankerConfigurationId: null,
      bm25Generation: MVP_ACTIVE_CONFIGURATION.bm25Generation
    },
    update: { ...retrieval, activatedAt: new Date() }
  });
}
