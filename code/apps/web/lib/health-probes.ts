import type { Db } from '@rag/db';
import { assertCalibrated } from '@rag/retrieval';
import type { FetcherRun, IndexState } from './health.ts';

// The probes of the health report that read the database, shared by the health route and the
// start-up check of instrumentation.ts (architecture.md, Section 11)

export async function activeIndex(db: Db): Promise<IndexState | null> {
  const row = await db.activeConfiguration.findUnique({ where: { id: 1 }, select: { bm25Generation: true, chunkConfiguration: { select: { name: true } } } });
  return row && { chunkConfiguration: row.chunkConfiguration.name, generation: row.bm25Generation };
}

// The fetcher's last run that has finished; a queued or running job has no outcome yet
export function lastFinishedFetch(db: Db): Promise<FetcherRun | null> {
  return db.ingestionJob.findFirst({
    where: { stage: 'fetch', finishedAt: { not: null } },
    orderBy: { finishedAt: 'desc' },
    select: { status: true, startedAt: true, finishedAt: true }
  });
}

// The evidence thresholds of the active configuration (Section 4.3): an uncalibrated threshold
// makes the chat and the public API refuse to serve. It is reported as a warning, at start-up and
// in the health report, not as a crash, so that the administrator pages and the health route stay
// up while the calibration is outstanding (audit round 2, item 24).
export async function thresholdWarnings(db: Db): Promise<string[]> {
  const active = await db.activeConfiguration.findUnique({
    where: { id: 1 },
    select: { rerankingEnabled: true, embeddingConfiguration: { select: { name: true, threshold: true } }, rerankerConfiguration: { select: { name: true, threshold: true } } }
  });
  if (!active) return ['no active configuration exists, so retrieval does not serve'];
  try {
    assertCalibrated({ cosine: active.embeddingConfiguration.threshold, rerank: active.rerankerConfiguration?.threshold ?? null }, active.rerankingEnabled);
    return [];
  } catch (error) {
    return [`${(error as Error).message}: the chat and the public API refuse to answer until the threshold is calibrated`];
  }
}
