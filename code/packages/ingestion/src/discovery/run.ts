import type { Db, Prisma } from '@rag/db';
import type { Fetcher } from '../pipeline/fetch.ts';
import { finishJob, QUEUE_WORKER } from '../pipeline/jobs.ts';
import { FETCHER_ACTOR, type EmbeddingConfigurationRow } from '../pipeline/types.ts';
import { discoverSources, type DiscoveryStats } from './discover.ts';
import { normaliseUrl } from './extract.ts';
import type { RankingEmbedder } from './rank.ts';

// The discovery runs of the admin page in the database (architecture.md, Section 5.1,
// "Discovery"). The queue is the DiscoveryRun table itself: the admin route writes a run as
// `queued`, and the worker (or `cli discover`) claims it in one guarded UPDATE. The run's
// IngestionJob row (stage `discover`, trigger `discovery`) is written as already running under its
// runner and finished with the outcome, so it is never a queued job that a worker without the stage
// could claim. The candidates are stored with the run; nothing else changes: a source is created
// only when an administrator accepts a candidate on the admin page.

// The embedding configuration that ranks the candidates
export const DISCOVERY_EMBEDDING = 'e5_large';
// A run still running after this long was left by a stopped worker or command line
export const DISCOVERY_STALE_MS = 60 * 60 * 1000;
// The limits of the admin page (apps/web/lib/admin/discovery-store.ts), which the command line keeps
// too: one run queued or running at a time, at most this many started in 24 hours
export const DISCOVERY_DAILY_RUN_LIMIT = 20;
const DAY_MS = 24 * 60 * 60 * 1000;

export const topicKeyOf = (topic: string): string => topic.trim().replace(/\s+/gu, ' ').toLocaleLowerCase('hu');

export interface RunOptions {
  includeRejected?: boolean;
  maxPages?: number;
}

export interface DiscoveryRunDeps {
  fetcher: Fetcher;
  allowedHosts: readonly string[];
  embedder: RankingEmbedder | null;
  // Who runs it: the queue worker or `cli:<host>:<pid>`
  runner?: string;
  now?: () => Date;
  log?: (line: Record<string, unknown>) => void;
}

export interface DiscoveryRunOutcome {
  runId: string;
  status: 'succeeded' | 'failed';
  candidates: number;
  duplicates: number;
  stats: DiscoveryStats | null;
  error?: string;
}

const CLAIM_RUN_SQL = [
  `UPDATE "DiscoveryRun" SET "status" = 'running'`,
  `WHERE "id" = (SELECT "id" FROM "DiscoveryRun" WHERE "status" = 'queued' ORDER BY "createdAt", "id" LIMIT 1 FOR UPDATE SKIP LOCKED) AND "status" = 'queued'`,
  `RETURNING "id"::text AS "id"`
].join(' ');

// The oldest queued run becomes running; null when none waits
export async function claimDiscoveryRun(db: Db): Promise<string | null> {
  const rows = await db.$queryRawUnsafe<Array<{ id: string }>>(CLAIM_RUN_SQL);
  return rows[0]?.id ?? null;
}

// Runs left running by a stopped worker or command line are failed, so the one-at-a-time rule frees
// again. The worker runs one thing at a time, so when it calls this (at start-up and on every
// schedule tick) none of its own runs is in progress: a running run whose job it claimed is failed
// whatever its age, as is a run whose job is no longer running (failed by the stale-job recovery).
// Any other running run is failed once it has run longer than the stale time, counted from its job's
// start (or from its creation while it has no job yet), which covers a command line whose process died.
export async function failInterruptedDiscoveries(db: Db, now: () => Date = () => new Date(), options: { runner?: string; staleMs?: number } = {}): Promise<number> {
  const runner = options.runner ?? QUEUE_WORKER;
  const cutoff = now().getTime() - (options.staleMs ?? DISCOVERY_STALE_MS);
  const runs = await db.discoveryRun.findMany({ where: { status: 'running' }, select: { id: true, jobId: true, createdAt: true } });
  if (runs.length === 0) return 0;
  const jobIds = runs.map(run => run.jobId).filter((id): id is string => id !== null);
  const jobs = jobIds.length === 0 ? [] : await db.ingestionJob.findMany({ where: { id: { in: jobIds } }, select: { id: true, status: true, claimedBy: true, startedAt: true } });
  const jobById = new Map(jobs.map(job => [job.id, job]));
  const interrupted = runs
    .filter(run => {
      const job = run.jobId ? jobById.get(run.jobId) : undefined;
      if (job) return job.claimedBy === runner || job.status !== 'running' || (job.startedAt ?? run.createdAt).getTime() < cutoff;
      return run.createdAt.getTime() < cutoff;
    })
    .map(run => run.id);
  if (interrupted.length === 0) return 0;
  const { count } = await db.discoveryRun.updateMany({
    where: { id: { in: interrupted }, status: 'running' },
    data: { status: 'failed', finishedAt: now(), error: 'interrupted: the run was left running when its worker stopped' }
  });
  // The run's own job row, if a stale timeout has not failed it already
  const openJobs = interrupted.map(id => runs.find(run => run.id === id)!.jobId).filter((id): id is string => id !== null && jobById.get(id)?.status === 'running');
  if (openJobs.length > 0) await db.ingestionJob.updateMany({ where: { id: { in: openJobs }, status: 'running' }, data: { status: 'failed', finishedAt: now(), error: 'interrupted: the discovery run was left running when its worker stopped' } });
  return count;
}

// The embedder of the e5 configuration, or null when it is not configured
export async function discoveryEmbedder(db: Db, embedderFor: (row: EmbeddingConfigurationRow) => RankingEmbedder | Promise<RankingEmbedder>): Promise<RankingEmbedder | null> {
  const row = await db.embeddingConfiguration.findUnique({ where: { name: DISCOVERY_EMBEDDING } });
  if (!row) return null;
  try {
    return await embedderFor(row);
  } catch {
    return null;
  }
}

const optionsOf = (stats: Prisma.JsonValue | null): RunOptions => {
  const options = stats && typeof stats === 'object' && !Array.isArray(stats) ? (stats as Record<string, unknown>).options : undefined;
  return options && typeof options === 'object' ? (options as RunOptions) : {};
};

// What discovery compares against: the registered addresses with their source, and the crawl seeds
async function registryAddresses(db: Db): Promise<{ known: Map<string, string>; seeds: string[] }> {
  const [sources, documents] = await Promise.all([
    db.source.findMany({ select: { id: true, kind: true, location: true, enabled: true } }),
    db.document.findMany({ select: { canonicalUrl: true, sourceId: true } })
  ]);
  const known = new Map<string, string>();
  const seeds: string[] = [];
  for (const source of sources) {
    const url = normaliseUrl(source.location);
    if (!url) continue;
    known.set(url, source.id);
    if (source.enabled && (source.kind === 'page' || source.kind === 'listing')) seeds.push(url);
  }
  for (const document of documents) {
    const url = normaliseUrl(document.canonicalUrl);
    if (url && !known.has(url)) known.set(url, document.sourceId);
  }
  return { known, seeds };
}

// The addresses rejected in earlier runs of the same topic
async function rejectedAddresses(db: Db, topicKey: string, runId: string): Promise<Set<string>> {
  const rows = await db.discoveryCandidate.findMany({ where: { status: 'rejected', run: { topicKey, id: { not: runId } } }, select: { url: true } });
  return new Set(rows.map(row => row.url));
}

export async function runDiscovery(db: Db, runId: string, deps: DiscoveryRunDeps): Promise<DiscoveryRunOutcome> {
  const now = deps.now ?? (() => new Date());
  const runner = deps.runner ?? QUEUE_WORKER;
  const run = await db.discoveryRun.findUniqueOrThrow({ where: { id: runId } });
  if (run.status === 'queued') {
    // Guarded by the queued status, so the worker and the command line never run the same run twice
    const { count } = await db.discoveryRun.updateMany({ where: { id: runId, status: 'queued' }, data: { status: 'running' } });
    if (count === 0) throw new Error(`discovery run ${runId} was taken by another runner`);
  } else if (run.status !== 'running') throw new Error(`discovery run ${runId} is ${run.status}, not queued`);
  else if (run.jobId) {
    // A running run with a job is someone's run in progress (the worker's, or another command
    // line's): it is run here only once its job no longer runs. A run the command line has just
    // created has no job yet.
    const job = await db.ingestionJob.findUnique({ where: { id: run.jobId }, select: { status: true, claimedBy: true } });
    if (job?.status === 'running') throw new Error(`discovery run ${runId} is running in job ${run.jobId} (${job.claimedBy ?? 'unknown runner'}); wait until it has finished`);
  }
  const job = await db.ingestionJob.create({
    data: { stage: 'discover', trigger: 'discovery', status: 'running', startedAt: now(), claimedBy: runner, requestedById: run.requestedById },
    select: { id: true }
  });
  await db.discoveryRun.update({ where: { id: runId }, data: { jobId: job.id } });
  const options = optionsOf(run.stats);
  try {
    const { known, seeds } = await registryAddresses(db);
    const rejected = options.includeRejected ? new Set<string>() : await rejectedAddresses(db, run.topicKey, runId);
    const result = await discoverSources(
      { topic: run.topic, allowedHosts: deps.allowedHosts, seeds, known: new Set(known.keys()), rejected, ...(options.maxPages !== undefined && { maxPages: options.maxPages }) },
      { request: url => deps.fetcher.request(url), ...(deps.fetcher.requestsSent && { requestsSent: () => deps.fetcher.requestsSent!() }), embedder: deps.embedder, ...(deps.log && { log: deps.log }) }
    );
    if (result.candidates.length > 0) {
      await db.discoveryCandidate.createMany({
        data: result.candidates.map(candidate => ({
          runId,
          url: candidate.url,
          title: candidate.title,
          type: candidate.type,
          snippet: candidate.snippet,
          score: candidate.score,
          origin: candidate.origin,
          status: candidate.duplicate ? ('duplicate' as const) : ('proposed' as const),
          sourceId: candidate.duplicate ? (known.get(candidate.url) ?? null) : null
        })),
        skipDuplicates: true
      });
    }
    const duplicates = result.candidates.filter(candidate => candidate.duplicate).length;
    const stats = { options, ...result.stats, candidates: result.candidates.length, duplicates } as unknown as Prisma.InputJsonObject;
    await db.$transaction([
      db.discoveryRun.update({ where: { id: runId }, data: { status: 'succeeded', finishedAt: now(), stats } }),
      db.registryEvent.create({ data: { subject: 'discovery', subjectId: runId, actor: FETCHER_ACTOR, action: 'discovered', detail: { topic: run.topic, jobId: job.id, ...result.stats, candidates: result.candidates.length, duplicates } } })
    ]);
    await finishJob(db, job.id, { status: 'succeeded', documentsCount: result.candidates.length, note: `discovery "${run.topic}": ${result.stats.pagesFetched} requests, ${result.candidates.length} candidates, ${duplicates} already sources` }, now);
    return { runId, status: 'succeeded', candidates: result.candidates.length, duplicates, stats: result.stats };
  } catch (error) {
    const message = (error as Error).message.slice(0, 2000);
    await db.discoveryRun.update({ where: { id: runId }, data: { status: 'failed', finishedAt: now(), error: message, stats: { options } as unknown as Prisma.InputJsonObject } });
    await finishJob(db, job.id, { status: 'failed', error: message }, now);
    return { runId, status: 'failed', candidates: 0, duplicates: 0, stats: null, error: message };
  }
}

// The worker's turn: claims the oldest queued run and runs it; null when none waits
export async function runNextDiscovery(db: Db, deps: DiscoveryRunDeps): Promise<DiscoveryRunOutcome | null> {
  const runId = await claimDiscoveryRun(db);
  return runId ? runDiscovery(db, runId, deps) : null;
}

// A run created by the command line, for one run without the admin page. It keeps the page's limits
// under the same advisory lock: no run while another is queued or running, and at most
// DISCOVERY_DAILY_RUN_LIMIT started in 24 hours. It is written as running, because the command line
// runs it at once (runDiscovery), so the worker's claim never takes it as well.
export async function createDiscoveryRun(db: Db, topic: string, options: RunOptions = {}, requestedById: string | null = null, now: () => Date = () => new Date()): Promise<string> {
  return db.$transaction(async tx => {
    await tx.$executeRaw`select pg_advisory_xact_lock(hashtext('discovery-run'))`;
    const open = await tx.discoveryRun.findFirst({ where: { status: { in: ['queued', 'running'] } }, select: { id: true, status: true } });
    if (open) throw new Error(`discovery run ${open.id} is ${open.status}; start the next one when it has finished (or run it with --run ${open.id})`);
    const recent = await tx.discoveryRun.count({ where: { createdAt: { gte: new Date(now().getTime() - DAY_MS) } } });
    if (recent >= DISCOVERY_DAILY_RUN_LIMIT) throw new Error(`at most ${DISCOVERY_DAILY_RUN_LIMIT} discovery runs are started in 24 hours`);
    const run = await tx.discoveryRun.create({
      data: { topic: topic.trim(), topicKey: topicKeyOf(topic), webSearch: false, status: 'running', requestedById, stats: { options } as unknown as Prisma.InputJsonObject },
      select: { id: true }
    });
    await tx.registryEvent.create({ data: { subject: 'discovery', subjectId: run.id, actor: requestedById ?? 'cli', action: 'created', detail: { topic: topic.trim(), ...options } } });
    return run.id;
  });
}

// Whether the command line may run the queued run of this id now: no other run is running
export async function assertDiscoveryMayRun(db: Db, runId: string): Promise<void> {
  const other = await db.discoveryRun.findFirst({ where: { status: 'running', id: { not: runId } }, select: { id: true } });
  if (other) throw new Error(`discovery run ${other.id} is running; one run at a time`);
}
