import { hostname } from 'node:os';
import type { Db, IngestionStage, IngestionStatus, IngestionTrigger } from '@rag/db';
import type { Client } from './types.ts';

// IngestionJob handling (architecture.md, Sections 3.3 and 4.3): the web application and the
// worker enqueue jobs, the worker claims the oldest queued one in a single UPDATE guarded by the
// queued status, so two workers never take the same job, and finishes it with its outcome and counts.

export const STAGES: readonly IngestionStage[] = ['fetch', 'parse', 'chunk', 'embed', 'index', 'switch'];
export type IngestionStageName = IngestionStage;

export interface JobRow {
  id: string;
  sourceId: string | null;
  documentId: string | null;
  stage: IngestionStage;
  status: IngestionStatus;
  trigger: IngestionTrigger;
  requestedById: string | null;
  chunkConfigurationId: string | null;
  embeddingConfigurationId: string | null;
  startedAt: Date | null;
  createdAt: Date;
}

export interface EnqueueInput {
  stage: IngestionStage;
  trigger: IngestionTrigger;
  sourceId?: string | null | undefined;
  documentId?: string | null | undefined;
  requestedById?: string | null | undefined;
  chunkConfigurationId?: string | null | undefined;
  embeddingConfigurationId?: string | null | undefined;
}

// Who runs a job (IngestionJob.claimedBy). The queue worker has one fixed name, because one worker
// runs the queue (Section 3.3) and its container's host name changes with every redeploy; a run of
// the command line names its host and process. WORKER_NAME may name a second queue worker.
export const QUEUE_WORKER = `worker:${process.env.WORKER_NAME || 'queue'}`;
export const cliRunner = (): string => `cli:${hostname()}:${process.pid}`;

const JOB_SELECT = {
  id: true,
  sourceId: true,
  documentId: true,
  stage: true,
  status: true,
  trigger: true,
  requestedById: true,
  chunkConfigurationId: true,
  embeddingConfigurationId: true,
  startedAt: true,
  createdAt: true
} as const;

// The stages written as running rows by the process that runs them and never queued: a worker
// that does not know one would read its stage index as -1 and run every pipeline stage
export const UNQUEUED_STAGES: readonly IngestionStage[] = ['guide', 'discover'];

export async function enqueueJob(db: Client, input: EnqueueInput): Promise<JobRow> {
  if (UNQUEUED_STAGES.includes(input.stage)) throw new Error(`a ${input.stage} job is never queued; it is written as running by the process that runs it`);
  return db.ingestionJob.create({
    data: {
      stage: input.stage,
      trigger: input.trigger,
      sourceId: input.sourceId ?? null,
      documentId: input.documentId ?? null,
      requestedById: input.requestedById ?? null,
      chunkConfigurationId: input.chunkConfigurationId ?? null,
      embeddingConfigurationId: input.embeddingConfigurationId ?? null
    },
    select: JOB_SELECT
  });
}

// The oldest queued job becomes running in one statement; the status guard in the WHERE clause
// and the locked subselect keep a second worker from taking the same row
export const CLAIM_SQL = [
  `UPDATE "IngestionJob" SET "status" = 'running', "startedAt" = now(), "claimedBy" = $1`,
  `WHERE "id" = (SELECT "id" FROM "IngestionJob" WHERE "status" = 'queued' ORDER BY "createdAt", "id" LIMIT 1 FOR UPDATE SKIP LOCKED) AND "status" = 'queued'`,
  `RETURNING "id"::text AS "id", "sourceId"::text AS "sourceId", "documentId"::text AS "documentId", "stage"::text AS "stage", "status"::text AS "status",`,
  `"trigger"::text AS "trigger", "requestedById"::text AS "requestedById", "chunkConfigurationId"::text AS "chunkConfigurationId",`,
  `"embeddingConfigurationId"::text AS "embeddingConfigurationId", "startedAt", "createdAt"`
].join(' ');

export async function claimJob(db: Db, claimedBy: string = QUEUE_WORKER): Promise<JobRow | null> {
  const rows = await db.$queryRawUnsafe<JobRow[]>(CLAIM_SQL, claimedBy);
  return rows[0] ?? null;
}

export type JobOutcome =
  // A skipped job may carry the reason (a source disabled after queueing), kept in the error column
  | { status: 'succeeded' | 'skipped_unchanged'; documentsCount?: number; chunksCount?: number; note?: string }
  | { status: 'failed'; error: string; documentsCount?: number; chunksCount?: number };

export async function finishJob(db: Client, id: string, outcome: JobOutcome, now: () => Date = () => new Date()): Promise<void> {
  await db.ingestionJob.update({
    where: { id },
    data: {
      status: outcome.status,
      finishedAt: now(),
      error: outcome.status === 'failed' ? outcome.error.slice(0, 2000) : (outcome.note?.slice(0, 2000) ?? null),
      documentsCount: outcome.documentsCount ?? 0,
      chunksCount: outcome.chunksCount ?? 0
    }
  });
}

// Whether a fetch job for the source is already queued or running, so the schedule enqueues one at a time
export async function hasOpenJob(db: Client, where: { sourceId?: string; documentId?: string; stage?: IngestionStage }): Promise<boolean> {
  const count = await db.ingestionJob.count({ where: { ...where, status: { in: ['queued', 'running'] } } });
  return count > 0;
}

// Recovery of jobs that a dead worker left running (architecture.md, Sections 3.3 and 4.3). The
// claim takes queued rows only, and the schedule and the admin routes refuse a second job while one
// is running, so such a row would block its source for ever. At start-up the worker fails the
// running rows it claimed itself (its name is fixed, so a restarted worker knows them), the rows
// that name no runner (written before runners were recorded) and any row running longer than the
// stale timeout; a job of the command line that is still running on the laptop is left alone. While
// it runs, a row running longer than the stale timeout is failed too, which covers a command line
// whose process died, and the fetcher's deadline keeps its own fetch from hanging that long.

export const WORKER_RESTARTED = 'worker restarted: the job was running when its worker stopped';
export const DEFAULT_STALE_JOB_MS = 6 * 60 * 60 * 1000;

export async function failInterruptedJobs(db: Client, now: () => Date = () => new Date(), options: { runner?: string; staleMs?: number } = {}): Promise<number> {
  const runner = options.runner ?? QUEUE_WORKER;
  const cutoff = new Date(now().getTime() - (options.staleMs ?? DEFAULT_STALE_JOB_MS));
  const { count } = await db.ingestionJob.updateMany({
    where: { status: 'running', OR: [{ claimedBy: runner }, { claimedBy: null }, { startedAt: { lt: cutoff } }] },
    data: { status: 'failed', finishedAt: now(), error: WORKER_RESTARTED }
  });
  return count;
}

export async function failStaleJobs(db: Client, staleMs: number = DEFAULT_STALE_JOB_MS, now: () => Date = () => new Date()): Promise<number> {
  const cutoff = new Date(now().getTime() - staleMs);
  const hours = Math.round((staleMs / 3_600_000) * 10) / 10;
  const { count } = await db.ingestionJob.updateMany({
    where: { status: 'running', startedAt: { lt: cutoff } },
    data: { status: 'failed', finishedAt: now(), error: `stale: the job was running for more than ${hours} h without finishing` }
  });
  return count;
}

// A job the command line runs itself, recorded as running under its runner. The update is guarded by
// the queued status, so a job a worker has claimed in the meantime is never taken a second time.
export async function startJob(db: Client, id: string, runner: string, now: () => Date = () => new Date()): Promise<boolean> {
  const { count } = await db.ingestionJob.updateMany({ where: { id, status: 'queued' }, data: { status: 'running', startedAt: now(), claimedBy: runner } });
  return count === 1;
}

// A job the command line runs itself, written as running under its runner from the start (like the
// guide job rows), so it is never a queued row that the worker's claim could take as well
export async function createRunningJob(db: Client, input: EnqueueInput, runner: string, now: () => Date = () => new Date()): Promise<JobRow> {
  return db.ingestionJob.create({
    data: {
      stage: input.stage,
      trigger: input.trigger,
      status: 'running',
      startedAt: now(),
      claimedBy: runner,
      sourceId: input.sourceId ?? null,
      documentId: input.documentId ?? null,
      requestedById: input.requestedById ?? null,
      chunkConfigurationId: input.chunkConfigurationId ?? null,
      embeddingConfigurationId: input.embeddingConfigurationId ?? null
    },
    select: JOB_SELECT
  });
}
