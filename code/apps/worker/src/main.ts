// The ingestion worker (architecture.md, Section 3.3): the second process of the same code base,
// started with `pnpm --filter @rag/worker worker` (node apps/worker/src/main.ts in the container).
// It polls the job table, runs one job at a time through the pipeline and enqueues the fetch jobs
// of the schedule. Configuration comes from code/.env in development and from the environment in
// the container: DATABASE_URL, FILES_DIR, OPENROUTER_API_KEY, the OCR variables (optional),
// FETCH_ALLOWED_HOSTS and FETCH_CONTACT. SIGTERM finishes the running job and stops.

import { createDb } from '@rag/db';
import { parseAllowedHosts } from '@rag/ingestion';
import { readProjectEnv } from '@rag/shared';
import { createPipelineDeps } from './deps.ts';
import { runLoop } from './loop.ts';

const controller = new AbortController();
for (const signal of ['SIGTERM', 'SIGINT'] as const) process.once(signal, () => controller.abort());

const deps = createPipelineDeps();
const db = createDb();
try {
  await runLoop(db, deps, { signal: controller.signal, discovery: { allowedHosts: parseAllowedHosts(readProjectEnv().FETCH_ALLOWED_HOSTS) } });
} finally {
  await db.$disconnect();
}
