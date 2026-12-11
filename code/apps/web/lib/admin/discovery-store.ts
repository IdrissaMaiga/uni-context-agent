import type { CandidateStatus, Db, DiscoveryOrigin, IngestionStatus, Prisma } from '@rag/db';
import type { Page, Paging } from './store.ts';

// The discovery runs of the admin page (architecture.md, Sections 3.1 and 5.1, "Discovery"): an
// administrator names a topic, the worker finds candidate sources on the university's own sites,
// and the administrator accepts or rejects each. The queue is the DiscoveryRun table: a run is
// written here as `queued` and claimed by the worker, never as a queued IngestionJob. One run is
// queued or running at a time, and at most DAILY_RUN_LIMIT are started in 24 hours. Accepting a
// candidate creates the source through the admin store, exactly as adding a source by link does;
// this store records the decision and its history event.

export const MAX_TOPIC_LENGTH = 200;
export const DAILY_RUN_LIMIT = 20;
export const DAY_MS = 24 * 60 * 60 * 1000;
export const CANDIDATE_STATUSES = ['proposed', 'accepted', 'rejected', 'duplicate'] as const satisfies readonly CandidateStatus[];
export const CANDIDATE_SORTS = ['score', 'title', 'type'] as const;
export type CandidateSort = (typeof CANDIDATE_SORTS)[number];

export interface RunOptions {
  includeRejected: boolean;
}

export interface RunStats {
  hosts?: number;
  sitemaps?: number;
  pagesFetched?: number;
  failures?: number;
  found?: number;
  skippedRejected?: number;
  embedded?: number;
  tokens?: number;
  costUsd?: number;
}

export interface DiscoveryRunSummary {
  id: string;
  topic: string;
  status: IngestionStatus;
  webSearch: boolean;
  options: RunOptions;
  stats: RunStats | null;
  createdAt: Date;
  finishedAt: Date | null;
  error: string | null;
  jobId: string | null;
  requestedBy: { id: string; email: string } | null;
  counts: Record<CandidateStatus, number> & { total: number };
}

export interface CandidateSummary {
  id: string;
  runId: string;
  url: string;
  title: string;
  type: string;
  snippet: string | null;
  score: number;
  origin: DiscoveryOrigin;
  status: CandidateStatus;
  sourceId: string | null;
  decidedAt: Date | null;
}

export interface CandidateFilter {
  type?: string | undefined;
  status?: CandidateStatus | undefined;
  sort?: CandidateSort | undefined;
}

export type CreateRunOutcome = { kind: 'created'; id: string } | { kind: 'busy'; runId: string } | { kind: 'daily_limit'; limit: number };

export interface DiscoveryStore {
  createRun(input: { topic: string; includeRejected: boolean }, actorId: string): Promise<CreateRunOutcome>;
  listRuns(paging: Paging): Promise<Page<DiscoveryRunSummary>>;
  getRun(id: string): Promise<DiscoveryRunSummary | null>;
  listCandidates(runId: string, filter?: CandidateFilter): Promise<CandidateSummary[]>;
  getCandidates(runId: string, ids: readonly string[]): Promise<CandidateSummary[]>;
  // Proposed (or duplicate) candidates become rejected, each with a `rejected` event; returns their ids
  rejectCandidates(runId: string, ids: readonly string[], actorId: string): Promise<string[]>;
  // A candidate became the source, with an `accepted` event
  markAccepted(candidateId: string, sourceId: string, actorId: string): Promise<void>;
  // A candidate whose address turned out to be a source already
  markDuplicate(candidateId: string, sourceId: string): Promise<void>;
}

export const topicKeyOf = (topic: string): string => topic.trim().replace(/\s+/gu, ' ').toLocaleLowerCase('hu');

const emptyCounts = (): DiscoveryRunSummary['counts'] => ({ proposed: 0, accepted: 0, rejected: 0, duplicate: 0, total: 0 });

function readOptions(stats: unknown): RunOptions {
  const options = stats && typeof stats === 'object' ? (stats as { options?: { includeRejected?: unknown } }).options : undefined;
  return { includeRejected: options?.includeRejected === true };
}

function readStats(stats: unknown): RunStats | null {
  if (!stats || typeof stats !== 'object') return null;
  const { options: _options, ...rest } = stats as Record<string, unknown>;
  return Object.keys(rest).length > 0 ? (rest as RunStats) : null;
}

// Candidates in the order the page shows them: by score, title or type, the best score first within a type
export function sortCandidates(candidates: CandidateSummary[], sort: CandidateSort = 'score'): CandidateSummary[] {
  const byScore = (x: CandidateSummary, y: CandidateSummary) => y.score - x.score || x.url.localeCompare(y.url);
  return [...candidates].sort((x, y) => (sort === 'title' ? x.title.localeCompare(y.title, 'hu') || byScore(x, y) : sort === 'type' ? x.type.localeCompare(y.type) || byScore(x, y) : byScore(x, y)));
}

const RUN_INCLUDE = { _count: { select: { candidates: true } } } as const;

export function prismaDiscoveryStore(db: Db): DiscoveryStore {
  async function summaries(runs: Prisma.DiscoveryRunGetPayload<{ include: typeof RUN_INCLUDE }>[]): Promise<DiscoveryRunSummary[]> {
    if (runs.length === 0) return [];
    const ids = runs.map(run => run.id);
    const requesterIds = [...new Set(runs.flatMap(run => (run.requestedById ? [run.requestedById] : [])))];
    const [counts, users] = await Promise.all([
      db.discoveryCandidate.groupBy({ by: ['runId', 'status'], where: { runId: { in: ids } }, _count: { _all: true } }),
      requesterIds.length === 0 ? [] : db.user.findMany({ where: { id: { in: requesterIds } }, select: { id: true, email: true } })
    ]);
    const emails = new Map(users.map(user => [user.id, user.email]));
    return runs.map(run => {
      const tally = emptyCounts();
      for (const row of counts) {
        if (row.runId !== run.id) continue;
        tally[row.status] += row._count._all;
        tally.total += row._count._all;
      }
      return {
        id: run.id,
        topic: run.topic,
        status: run.status,
        webSearch: run.webSearch,
        options: readOptions(run.stats),
        stats: readStats(run.stats),
        createdAt: run.createdAt,
        finishedAt: run.finishedAt,
        error: run.error,
        jobId: run.jobId,
        requestedBy: run.requestedById ? { id: run.requestedById, email: emails.get(run.requestedById) ?? 'deleted account' } : null,
        counts: tally
      };
    });
  }

  const candidateOf = (row: Prisma.DiscoveryCandidateGetPayload<object>): CandidateSummary => ({
    id: row.id,
    runId: row.runId,
    url: row.url,
    title: row.title,
    type: row.type,
    snippet: row.snippet,
    score: row.score,
    origin: row.origin,
    status: row.status,
    sourceId: row.sourceId,
    decidedAt: row.decidedAt
  });

  return {
    createRun(input, actorId) {
      return db.$transaction(async tx => {
        // One administrator at a time decides whether a run may start
        await tx.$executeRaw`select pg_advisory_xact_lock(hashtext('discovery-run'))`;
        const open = await tx.discoveryRun.findFirst({ where: { status: { in: ['queued', 'running'] } }, select: { id: true } });
        if (open) return { kind: 'busy', runId: open.id };
        const recent = await tx.discoveryRun.count({ where: { createdAt: { gte: new Date(Date.now() - DAY_MS) } } });
        if (recent >= DAILY_RUN_LIMIT) return { kind: 'daily_limit', limit: DAILY_RUN_LIMIT };
        const topic = input.topic.trim();
        const run = await tx.discoveryRun.create({
          data: { topic, topicKey: topicKeyOf(topic), webSearch: false, status: 'queued', requestedById: actorId, stats: { options: { includeRejected: input.includeRejected } } },
          select: { id: true }
        });
        await tx.registryEvent.create({ data: { subject: 'discovery', subjectId: run.id, actor: actorId, action: 'created', detail: { topic, includeRejected: input.includeRejected } } });
        return { kind: 'created', id: run.id };
      });
    },

    async listRuns(paging) {
      const [total, runs] = await Promise.all([
        db.discoveryRun.count(),
        db.discoveryRun.findMany({ orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], include: RUN_INCLUDE, skip: (paging.page - 1) * paging.pageSize, take: paging.pageSize })
      ]);
      return { items: await summaries(runs), total, ...paging };
    },

    async getRun(id) {
      const run = await db.discoveryRun.findUnique({ where: { id }, include: RUN_INCLUDE });
      return run ? ((await summaries([run]))[0] ?? null) : null;
    },

    async listCandidates(runId, filter = {}) {
      const rows = await db.discoveryCandidate.findMany({
        where: { runId, ...(filter.type && { type: filter.type }), ...(filter.status && { status: filter.status }) },
        orderBy: [{ score: 'desc' }, { url: 'asc' }]
      });
      return sortCandidates(rows.map(candidateOf), filter.sort);
    },

    async getCandidates(runId, ids) {
      const rows = await db.discoveryCandidate.findMany({ where: { runId, id: { in: [...ids] } } });
      return rows.map(candidateOf);
    },

    rejectCandidates(runId, ids, actorId) {
      return db.$transaction(async tx => {
        const rows = await tx.discoveryCandidate.findMany({ where: { runId, id: { in: [...ids] }, status: { in: ['proposed', 'duplicate'] } }, select: { id: true, url: true, sourceId: true } });
        if (rows.length === 0) return [];
        await tx.discoveryCandidate.updateMany({ where: { id: { in: rows.map(row => row.id) } }, data: { status: 'rejected', decidedBy: actorId, decidedAt: new Date() } });
        await tx.registryEvent.createMany({
          data: rows.map(row => ({ subject: 'discovery' as const, subjectId: runId, actor: actorId, action: 'rejected' as const, detail: { candidateId: row.id, url: row.url } }))
        });
        return rows.map(row => row.id);
      });
    },

    async markAccepted(candidateId, sourceId, actorId) {
      await db.$transaction(async tx => {
        const candidate = await tx.discoveryCandidate.update({ where: { id: candidateId }, data: { status: 'accepted', sourceId, decidedBy: actorId, decidedAt: new Date() }, select: { runId: true, url: true } });
        await tx.registryEvent.create({ data: { subject: 'discovery', subjectId: candidate.runId, sourceId, actor: actorId, action: 'accepted', detail: { candidateId, url: candidate.url, sourceId } } });
      });
    },

    async markDuplicate(candidateId, sourceId) {
      await db.discoveryCandidate.update({ where: { id: candidateId }, data: { status: 'duplicate', sourceId } });
    }
  };
}
