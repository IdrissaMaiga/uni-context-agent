import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Db } from '@rag/db';
import {
  claimJob,
  cleanupSummaryLine,
  DEFAULT_RETENTION_DAYS,
  DEFAULT_STALE_JOB_MS,
  claimDiscoveryRun,
  discoveryEmbedder,
  enqueueJob,
  failInterruptedDiscoveries,
  failInterruptedJobs,
  failStaleJobs,
  finishJob,
  hasOpenJob,
  runCleanup,
  runJob,
  runDiscovery,
  writeMissingGuides,
  QUEUE_WORKER,
  type JobRow,
  type PipelineDeps
} from '@rag/ingestion';

// The worker loop (architecture.md, Section 3.3): it polls the job table every few seconds,
// claims and runs one job at a time through the pipeline, writes one structured JSON line per
// job without personal data, and enqueues a fetch job for every due source of the schedule. A
// stop request (SIGTERM) lets the running job finish and then ends the loop. At start-up it fails
// the jobs a dead worker left running, on every schedule tick it fails a job running past the stale
// timeout (and, with discovery on, a discovery run it left running or that went stale), and once a week it runs the cleanup job of Section 5.7 with its protections; the time of
// the last cleanup is kept on the data volume, so a redeploy does not postpone it.

export type Log = (line: Record<string, unknown>) => void;

export const DEFAULT_POLL_MS = 5000;
export const DEFAULT_SCHEDULE_MS = 60_000;
export const CLEANUP_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000;
export const CLEANUP_MARKER = '.cleanup-last';

export const jsonLog: Log = line => console.log(JSON.stringify(line));

export interface LoopOptions {
  pollMs?: number;
  scheduleMs?: number;
  signal?: AbortSignal;
  log?: Log;
  now?: () => Date;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  staleJobMs?: number;
  // The weekly cleanup; off when false, and when the pipeline has no data volume
  cleanup?: false | { intervalMs?: number; retentionDays?: number };
  // The discovery runs of the admin page (Section 5.1), claimed from the DiscoveryRun table when no
  // ingestion job waits; off unless given, and without a fetcher
  discovery?: { allowedHosts: readonly string[] };
}

// Claims the oldest queued discovery run and runs it with the fetcher and the e5 embedder; returns
// whether a run was found
export async function runDiscoveryOnce(db: Db, deps: PipelineDeps, allowedHosts: readonly string[], log: Log, now: () => Date = () => new Date()): Promise<boolean> {
  if (!deps.fetcher) return false;
  const fetcher = deps.fetcher;
  const started = performance.now();
  const runId = await claimDiscoveryRun(db);
  if (!runId) return false;
  const outcome = await runDiscovery(db, runId, { fetcher, allowedHosts, embedder: await discoveryEmbedder(db, deps.embedderFor), now, log });
  log({ at: now().toISOString(), event: 'discovery', runId: outcome.runId, status: outcome.status, candidates: outcome.candidates, duplicates: outcome.duplicates, requests: outcome.stats?.pagesFetched ?? 0, ms: Math.round(performance.now() - started), ...(outcome.error && { error: outcome.error }) });
  return true;
}

// Whether the weekly cleanup is due, from the marker on the data volume. A volume without a marker
// starts the week now: the first cleanup comes a week after the first start of this worker, which
// leaves time to read the dry run of `cli cleanup` before anything is removed.
export function cleanupDue(filesDir: string, now: Date, intervalMs: number = CLEANUP_INTERVAL_MS): boolean {
  const marker = join(filesDir, CLEANUP_MARKER);
  if (!existsSync(marker)) {
    writeFileSync(marker, now.toISOString());
    return false;
  }
  const last = Date.parse(readFileSync(marker, 'utf8').trim());
  return Number.isNaN(last) || now.getTime() - last >= intervalMs;
}

export async function scheduledCleanup(db: Db, filesDir: string, now: Date, log: Log, options: { intervalMs?: number; retentionDays?: number } = {}): Promise<boolean> {
  if (!cleanupDue(filesDir, now, options.intervalMs)) return false;
  const result = await runCleanup(db, { filesDir, retentionDays: options.retentionDays ?? DEFAULT_RETENTION_DAYS, now: () => now, apply: true });
  writeFileSync(join(filesDir, CLEANUP_MARKER), now.toISOString());
  log({ at: now.toISOString(), event: 'cleanup', versions: result.versions.length, citedKept: result.citedKept, indexFiles: result.indexFiles.length, orphanDirectories: result.orphanDirectories.length, summary: cleanupSummaryLine(result) });
  return true;
}

export interface ScheduledSource {
  id: string;
  enabled: boolean;
  checkInterval: number | null;
  lastCheckedAt: Date | null;
}

// A source is due when it is enabled, not manual, and was last checked longer ago than its interval (minutes)
export function isDue(source: ScheduledSource, now: Date): boolean {
  if (!source.enabled || source.checkInterval === null) return false;
  if (!source.lastCheckedAt) return true;
  return now.getTime() - source.lastCheckedAt.getTime() >= source.checkInterval * 60_000;
}

export async function enqueueDueFetches(db: Db, now: Date, log: Log): Promise<number> {
  const sources = await db.source.findMany({ where: { enabled: true, checkInterval: { not: null } }, select: { id: true, enabled: true, checkInterval: true, lastCheckedAt: true } });
  let enqueued = 0;
  for (const source of sources) {
    if (!isDue(source, now)) continue;
    if (await hasOpenJob(db, { sourceId: source.id, stage: 'fetch' })) continue;
    const job = await enqueueJob(db, { stage: 'fetch', trigger: 'schedule', sourceId: source.id });
    log({ at: now.toISOString(), event: 'scheduled', jobId: job.id, sourceId: source.id });
    enqueued++;
  }
  return enqueued;
}

export function jobLine(job: JobRow, outcome: { status: string; error?: string; documentsCount?: number; chunksCount?: number }, ms: number, now: Date): Record<string, unknown> {
  return {
    at: now.toISOString(),
    event: 'job',
    jobId: job.id,
    stage: job.stage,
    trigger: job.trigger,
    sourceId: job.sourceId,
    documentId: job.documentId,
    status: outcome.status,
    documentsCount: outcome.documentsCount ?? 0,
    chunksCount: outcome.chunksCount ?? 0,
    ms: Math.round(ms),
    ...(outcome.error !== undefined && { error: outcome.error })
  };
}

// Claims one job and runs it; returns whether a job was found
export async function runOnce(db: Db, deps: PipelineDeps, log: Log, now: () => Date = () => new Date()): Promise<boolean> {
  const job = await claimJob(db);
  if (!job) return false;
  const started = performance.now();
  const { outcome } = await runJob(db, job, deps);
  await finishJob(db, job.id, outcome, now);
  log(jobLine(job, outcome, performance.now() - started, now()));
  return true;
}

export const abortableSleep = (ms: number, signal?: AbortSignal): Promise<void> =>
  new Promise(resolve => {
    if (signal?.aborted) return resolve();
    const timer = setTimeout(done, ms);
    function done() {
      signal?.removeEventListener('abort', done);
      clearTimeout(timer);
      resolve();
    }
    signal?.addEventListener('abort', done, { once: true });
  });

// The source guides of new current versions (Section 4.1): on each schedule tick, at most this many
// served versions without a guide, outside the frozen snapshot; a failure is logged and recorded on
// its guide job row and never stops the loop
export const GUIDES_PER_TICK = 5;

export async function scheduledGuides(db: Db, deps: PipelineDeps, log: Log, now: () => Date = () => new Date()): Promise<void> {
  if (!deps.guides) return;
  try {
    const result = await writeMissingGuides(db, deps.guides, { limit: GUIDES_PER_TICK, runner: QUEUE_WORKER, now });
    if (result.written + result.failed > 0) log({ at: now().toISOString(), event: 'guides', written: result.written, failed: result.failed, costUsd: Math.round(result.costUsd * 1e6) / 1e6 });
  } catch (error) {
    log({ at: now().toISOString(), event: 'error', stage: 'guide', error: (error as Error).message });
  }
}

export async function runLoop(db: Db, deps: PipelineDeps, options: LoopOptions = {}): Promise<void> {
  const log = options.log ?? jsonLog;
  const now = options.now ?? (() => new Date());
  const sleep = options.sleep ?? abortableSleep;
  const pollMs = options.pollMs ?? DEFAULT_POLL_MS;
  const scheduleMs = options.scheduleMs ?? DEFAULT_SCHEDULE_MS;
  const signal = options.signal;
  let lastSchedule = Number.NEGATIVE_INFINITY;
  const staleJobMs = options.staleJobMs ?? DEFAULT_STALE_JOB_MS;
  const cleanup = options.cleanup === false || !deps.filesDir ? null : (options.cleanup ?? {});
  log({ at: now().toISOString(), event: 'start', pollMs, scheduleMs });
  try {
    const interrupted = await failInterruptedJobs(db, now);
    if (interrupted > 0) log({ at: now().toISOString(), event: 'recovered', failed: interrupted, reason: 'worker restarted' });
    if (options.discovery) {
      const runs = await failInterruptedDiscoveries(db, now);
      if (runs > 0) log({ at: now().toISOString(), event: 'recovered', discoveryRuns: runs, reason: 'worker restarted' });
    }
  } catch (error) {
    log({ at: now().toISOString(), event: 'error', error: (error as Error).message });
  }
  while (!signal?.aborted) {
    try {
      if (now().getTime() - lastSchedule >= scheduleMs) {
        lastSchedule = now().getTime();
        const stale = await failStaleJobs(db, staleJobMs, now);
        if (stale > 0) log({ at: now().toISOString(), event: 'recovered', failed: stale, reason: 'stale' });
        if (options.discovery) {
          // Between two turns no run of this worker is in progress, so its own running runs are interrupted ones
          const runs = await failInterruptedDiscoveries(db, now);
          if (runs > 0) log({ at: now().toISOString(), event: 'recovered', discoveryRuns: runs, reason: 'interrupted' });
        }
        await enqueueDueFetches(db, now(), log);
        if (cleanup) await scheduledCleanup(db, deps.filesDir, now(), log, cleanup);
        if (deps.guides) await scheduledGuides(db, deps, log, now);
      }
      const ran = await runOnce(db, deps, log, now);
      if (ran) continue;
      if (options.discovery && (await runDiscoveryOnce(db, deps, options.discovery.allowedHosts, log, now))) continue;
    } catch (error) {
      log({ at: now().toISOString(), event: 'error', error: (error as Error).message });
    }
    await sleep(pollMs, signal);
  }
  log({ at: now().toISOString(), event: 'stop' });
}
