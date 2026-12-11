import { createDb, type Db } from '@rag/db';
import { readProjectEnv } from '@rag/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createFakeDb } from './__fixtures__/fake-db.ts';
import { claimJob, createRunningJob, enqueueJob, failInterruptedJobs, failStaleJobs, finishJob, hasOpenJob, QUEUE_WORKER, STAGES, startJob, WORKER_RESTARTED } from './jobs.ts';

describe('jobs', () => {
  it('fails the jobs a dead worker left running at start-up, and a job running past the stale timeout, so they no longer block their source', async () => {
    const now = new Date('2026-10-19T12:00:00Z');
    const fake = createFakeDb({ now: () => now });
    const old = await enqueueJob(fake.db, { stage: 'fetch', trigger: 'schedule', sourceId: 'src-1' });
    const recent = await enqueueJob(fake.db, { stage: 'index', trigger: 'administrator', documentId: 'doc-1' });
    const queued = await enqueueJob(fake.db, { stage: 'index', trigger: 'administrator', documentId: 'doc-2' });
    Object.assign(fake.tables.ingestionJob[0]!, { status: 'running', startedAt: new Date('2026-10-19T04:00:00Z') });
    Object.assign(fake.tables.ingestionJob[1]!, { status: 'running', startedAt: new Date('2026-10-19T11:30:00Z') });
    expect(await hasOpenJob(fake.db, { sourceId: 'src-1', stage: 'fetch' })).toBe(true);

    expect(await failStaleJobs(fake.db, 6 * 3_600_000, () => now)).toBe(1);
    expect(fake.tables.ingestionJob.find(row => row.id === old.id)).toMatchObject({ status: 'failed', finishedAt: now, error: expect.stringMatching(/^stale: .* 6 h/) });
    expect(fake.tables.ingestionJob.find(row => row.id === recent.id)).toMatchObject({ status: 'running' });
    expect(await hasOpenJob(fake.db, { sourceId: 'src-1', stage: 'fetch' })).toBe(false);

    expect(await failInterruptedJobs(fake.db, () => now)).toBe(1);
    expect(fake.tables.ingestionJob.find(row => row.id === recent.id)).toMatchObject({ status: 'failed', error: WORKER_RESTARTED });
    expect(fake.tables.ingestionJob.find(row => row.id === queued.id)).toMatchObject({ status: 'queued', error: null });
  });

  it('fails at start-up only its own running jobs, rows without a runner and stale ones, never a live laptop build (D14)', async () => {
    const now = new Date('2026-10-19T12:00:00Z');
    const fake = createFakeDb({ now: () => now });
    const make = async (claimedBy: string | null, startedAt: string) => {
      const job = await enqueueJob(fake.db, { stage: 'index', trigger: 'administrator' });
      Object.assign(fake.tables.ingestionJob.find(row => row.id === job.id)!, { status: 'running', claimedBy, startedAt: new Date(startedAt) });
      return job.id;
    };
    const own = await make(QUEUE_WORKER, '2026-10-19T11:55:00Z');
    const legacy = await make(null, '2026-10-19T11:55:00Z');
    const laptop = await make('cli:laptop:4242', '2026-10-19T11:50:00Z');
    const deadLaptop = await make('cli:laptop:4000', '2026-10-19T04:00:00Z');
    expect(await failInterruptedJobs(fake.db, () => now)).toBe(3);
    const status = (id: string) => fake.tables.ingestionJob.find(row => row.id === id)!.status;
    expect([status(own), status(legacy), status(laptop), status(deadLaptop)]).toEqual(['failed', 'failed', 'running', 'failed']);
    // A claim records the runner
    await enqueueJob(fake.db, { stage: 'fetch', trigger: 'schedule' });
    expect(await claimJob(fake.db)).toMatchObject({ claimedBy: QUEUE_WORKER });
    // The command line takes only a queued row, never one a runner holds already
    expect(await startJob(fake.db, laptop, 'cli:other:1', () => now)).toBe(false);
    expect(fake.tables.ingestionJob.find(row => row.id === laptop)).toMatchObject({ claimedBy: 'cli:laptop:4242' });
    const waiting = await enqueueJob(fake.db, { stage: 'index', trigger: 'administrator' });
    expect(await startJob(fake.db, waiting.id, 'cli:other:1', () => now)).toBe(true);
    expect(fake.tables.ingestionJob.find(row => row.id === waiting.id)).toMatchObject({ status: 'running', claimedBy: 'cli:other:1' });
  });

  it('writes a command-line job as running from the start, so the claim of a worker never takes it', async () => {
    const now = new Date('2026-10-19T12:00:00Z');
    const fake = createFakeDb({ now: () => now });
    const job = await createRunningJob(fake.db, { stage: 'fetch', trigger: 'administrator', sourceId: 'src-1' }, 'cli:laptop:1', () => now);
    expect(job).toMatchObject({ status: 'running', startedAt: now, sourceId: 'src-1' });
    expect(fake.tables.ingestionJob[0]).toMatchObject({ claimedBy: 'cli:laptop:1' });
    expect(await claimJob(fake.db)).toBeNull();
  });

  it('keeps the reason of a skipped job in the error column', async () => {
    const fake = createFakeDb();
    const job = await enqueueJob(fake.db, { stage: 'fetch', trigger: 'schedule', sourceId: 'src-1' });
    await finishJob(fake.db, job.id, { status: 'skipped_unchanged', note: 'the source was disabled' });
    expect(fake.tables.ingestionJob[0]).toMatchObject({ status: 'skipped_unchanged', error: 'the source was disabled' });
  });

  it('enqueues, claims the oldest queued job and finishes it with its outcome and counts', async () => {
    const fake = createFakeDb({ now: () => new Date('2026-10-19T10:00:00Z') });
    const first = await enqueueJob(fake.db, { stage: 'index', trigger: 'administrator', documentId: 'doc-1', requestedById: 'admin' });
    fake.tables.ingestionJob[0]!.createdAt = new Date('2026-10-19T09:00:00Z');
    const second = await enqueueJob(fake.db, { stage: 'fetch', trigger: 'schedule', sourceId: 'src-1' });
    expect(first).toMatchObject({ stage: 'index', status: 'queued', documentId: 'doc-1', sourceId: null, requestedById: 'admin', startedAt: null });
    expect(second).toMatchObject({ stage: 'fetch', trigger: 'schedule', sourceId: 'src-1', documentId: null });
    expect(await hasOpenJob(fake.db, { sourceId: 'src-1', stage: 'fetch' })).toBe(true);

    const claimed = await claimJob(fake.db);
    expect(claimed?.id).toBe(first.id);
    expect(claimed).toMatchObject({ status: 'running', startedAt: new Date('2026-10-19T10:00:00Z') });

    await finishJob(fake.db, claimed!.id, { status: 'failed', error: 'no index', chunksCount: 3 }, fake.now);
    expect(fake.tables.ingestionJob[0]).toMatchObject({ status: 'failed', error: 'no index', chunksCount: 3, documentsCount: 0, finishedAt: new Date('2026-10-19T10:00:00Z') });

    expect((await claimJob(fake.db))?.id).toBe(second.id);
    expect(await claimJob(fake.db)).toBeNull();
    await finishJob(fake.db, second.id, { status: 'skipped_unchanged', documentsCount: 1 });
    expect(await hasOpenJob(fake.db, { sourceId: 'src-1' })).toBe(false);
    expect(STAGES).toEqual(['fetch', 'parse', 'chunk', 'embed', 'index', 'switch']);
    await expect(enqueueJob(createFakeDb().db, { stage: 'guide', trigger: 'schedule' })).rejects.toThrow(/never queued/);
    await expect(enqueueJob(createFakeDb().db, { stage: 'discover', trigger: 'discovery' })).rejects.toThrow(/never queued/);
  });
});

// Claim semantics against the database on the server (through the tunnel). They run only when
// RAG_DB_TESTS=1 is set and DATABASE_URL is reachable; the rows they create are deleted at the end.
const url = readProjectEnv().DATABASE_URL;
const enabled = process.env.RAG_DB_TESTS === '1' && Boolean(url);

describe.skipIf(!enabled)('job claim on the database', () => {
  let db: Db;
  const ids: string[] = [];
  beforeAll(() => {
    db = createDb(url);
  });
  afterAll(async () => {
    if (ids.length > 0) await db.ingestionJob.deleteMany({ where: { id: { in: ids } } });
    await db?.$disconnect();
  });

  it('gives two concurrent claims two different jobs and the third claim nothing', async () => {
    const active = await db.activeConfiguration.findUniqueOrThrow({ where: { id: 1 } });
    const scope = { chunkConfigurationId: active.chunkConfigurationId, embeddingConfigurationId: active.embeddingConfigurationId };
    const older = await enqueueJob(db, { stage: 'index', trigger: 'administrator', ...scope });
    const newer = await enqueueJob(db, { stage: 'index', trigger: 'administrator', ...scope });
    ids.push(older.id, newer.id);
    const [x, y] = await Promise.all([claimJob(db), claimJob(db)]);
    expect([x?.id, y?.id].sort()).toEqual([older.id, newer.id].sort());
    expect(x).toMatchObject({ status: 'running' });
    expect(x?.startedAt).toBeInstanceOf(Date);
    expect(await claimJob(db)).toBeNull();
    for (const id of ids) await finishJob(db, id, { status: 'succeeded' });
    const rows = await db.ingestionJob.findMany({ where: { id: { in: ids } } });
    expect(rows.every(row => row.status === 'succeeded' && row.finishedAt !== null)).toBe(true);
  });
});
