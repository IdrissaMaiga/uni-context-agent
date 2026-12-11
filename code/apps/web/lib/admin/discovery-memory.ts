import { randomUUID } from 'node:crypto';
import { DAILY_RUN_LIMIT, DAY_MS, sortCandidates, topicKeyOf, type CandidateSummary, type DiscoveryRunSummary, type DiscoveryStore } from './discovery-store.ts';

// The discovery store in memory, for the tests of the routes and pages: no database. It keeps the
// rules of the Prisma store: one open run at a time, at most DAILY_RUN_LIMIT a day, decisions
// recorded with their events.

export interface MemoryEvent {
  subjectId: string;
  action: 'created' | 'accepted' | 'rejected';
  actor: string;
  detail: Record<string, unknown>;
}

export function memoryDiscoveryStore(initial: { runs?: DiscoveryRunSummary[]; candidates?: CandidateSummary[] } = {}, now: () => Date = () => new Date()) {
  const runs: DiscoveryRunSummary[] = [...(initial.runs ?? [])];
  const candidates: CandidateSummary[] = [...(initial.candidates ?? [])];
  const events: MemoryEvent[] = [];

  const withCounts = (run: DiscoveryRunSummary): DiscoveryRunSummary => {
    const counts = { proposed: 0, accepted: 0, rejected: 0, duplicate: 0, total: 0 };
    for (const candidate of candidates) {
      if (candidate.runId !== run.id) continue;
      counts[candidate.status]++;
      counts.total++;
    }
    return { ...run, counts };
  };

  const store: DiscoveryStore = {
    async createRun(input, actorId) {
      const open = runs.find(run => run.status === 'queued' || run.status === 'running');
      if (open) return { kind: 'busy', runId: open.id };
      if (runs.filter(run => run.createdAt.getTime() >= now().getTime() - DAY_MS).length >= DAILY_RUN_LIMIT) return { kind: 'daily_limit', limit: DAILY_RUN_LIMIT };
      const id = randomUUID();
      runs.push({
        id,
        topic: input.topic.trim(),
        status: 'queued',
        webSearch: false,
        options: { includeRejected: input.includeRejected },
        stats: null,
        createdAt: now(),
        finishedAt: null,
        error: null,
        jobId: null,
        requestedBy: { id: actorId, email: 'admin@example.org' },
        counts: { proposed: 0, accepted: 0, rejected: 0, duplicate: 0, total: 0 }
      });
      events.push({ subjectId: id, action: 'created', actor: actorId, detail: { topic: input.topic.trim(), topicKey: topicKeyOf(input.topic) } });
      return { kind: 'created', id };
    },
    async listRuns(paging) {
      const sorted = [...runs].sort((x, y) => y.createdAt.getTime() - x.createdAt.getTime());
      return { items: sorted.slice((paging.page - 1) * paging.pageSize, paging.page * paging.pageSize).map(withCounts), total: runs.length, ...paging };
    },
    async getRun(id) {
      const run = runs.find(entry => entry.id === id);
      return run ? withCounts(run) : null;
    },
    async listCandidates(runId, filter = {}) {
      return sortCandidates(
        candidates.filter(candidate => candidate.runId === runId && (!filter.type || candidate.type === filter.type) && (!filter.status || candidate.status === filter.status)),
        filter.sort
      );
    },
    async getCandidates(runId, ids) {
      return candidates.filter(candidate => candidate.runId === runId && ids.includes(candidate.id));
    },
    async rejectCandidates(runId, ids, actorId) {
      const rejected: string[] = [];
      for (const candidate of candidates) {
        if (candidate.runId !== runId || !ids.includes(candidate.id) || (candidate.status !== 'proposed' && candidate.status !== 'duplicate')) continue;
        candidate.status = 'rejected';
        candidate.decidedAt = now();
        rejected.push(candidate.id);
        events.push({ subjectId: runId, action: 'rejected', actor: actorId, detail: { candidateId: candidate.id, url: candidate.url } });
      }
      return rejected;
    },
    async markAccepted(candidateId, sourceId, actorId) {
      const candidate = candidates.find(entry => entry.id === candidateId);
      if (!candidate) throw new Error('no such candidate');
      candidate.status = 'accepted';
      candidate.sourceId = sourceId;
      candidate.decidedAt = now();
      events.push({ subjectId: candidate.runId, action: 'accepted', actor: actorId, detail: { candidateId, url: candidate.url, sourceId } });
    },
    async markDuplicate(candidateId, sourceId) {
      const candidate = candidates.find(entry => entry.id === candidateId);
      if (!candidate) throw new Error('no such candidate');
      candidate.status = 'duplicate';
      candidate.sourceId = sourceId;
    }
  };
  return { store, runs, candidates, events };
}
