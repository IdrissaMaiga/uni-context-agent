import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Db } from '@rag/db';
import { enqueueJob, WORKER_RESTARTED, type PipelineDeps } from '@rag/ingestion';
import { describe, expect, it } from 'vitest';
import { createFakeDb } from '../../../packages/ingestion/src/pipeline/__fixtures__/fake-db.ts';
import { buildSummaryLine, fetchOne, parseArgs, vectorSummaryLine } from './cli.ts';
import { abortableSleep, CLEANUP_INTERVAL_MS, CLEANUP_MARKER, cleanupDue, enqueueDueFetches, isDue, jobLine, runLoop, runOnce, scheduledCleanup } from './loop.ts';

const NOW = new Date('2026-10-19T12:00:00Z');

describe('schedule', () => {
  it('marks a source due when enabled, not manual, and checked longer ago than its interval', () => {
    expect(isDue({ id: 's', enabled: true, checkInterval: 60, lastCheckedAt: null }, NOW)).toBe(true);
    expect(isDue({ id: 's', enabled: true, checkInterval: 60, lastCheckedAt: new Date('2026-10-19T11:00:00Z') }, NOW)).toBe(true);
    expect(isDue({ id: 's', enabled: true, checkInterval: 60, lastCheckedAt: new Date('2026-10-19T11:30:00Z') }, NOW)).toBe(false);
    expect(isDue({ id: 's', enabled: true, checkInterval: null, lastCheckedAt: null }, NOW)).toBe(false);
    expect(isDue({ id: 's', enabled: false, checkInterval: 60, lastCheckedAt: null }, NOW)).toBe(false);
  });

  it('enqueues one fetch job per due source and none while one is open', async () => {
    const jobs: Array<Record<string, unknown>> = [];
    const lines: Array<Record<string, unknown>> = [];
    const db = {
      source: { findMany: async () => [{ id: 'due', enabled: true, checkInterval: 60, lastCheckedAt: null }, { id: 'fresh', enabled: true, checkInterval: 60, lastCheckedAt: NOW }, { id: 'open', enabled: true, checkInterval: 60, lastCheckedAt: null }] },
      ingestionJob: {
        count: async (args: { where: { sourceId: string } }) => (args.where.sourceId === 'open' ? 1 : 0),
        create: async (args: { data: Record<string, unknown> }) => {
          jobs.push(args.data);
          return { id: `job-${jobs.length}`, ...args.data };
        }
      }
    } as unknown as Db;
    expect(await enqueueDueFetches(db, NOW, line => lines.push(line))).toBe(1);
    expect(jobs).toEqual([expect.objectContaining({ stage: 'fetch', trigger: 'schedule', sourceId: 'due' })]);
    expect(lines).toEqual([{ at: NOW.toISOString(), event: 'scheduled', jobId: 'job-1', sourceId: 'due' }]);
  });
});

describe('loop', () => {
  it('writes one JSON line per job without personal data', () => {
    const job = { id: 'j', sourceId: null, documentId: 'd', stage: 'index' as const, status: 'running' as const, trigger: 'administrator' as const, requestedById: 'admin-user-id', chunkConfigurationId: null, embeddingConfigurationId: null, startedAt: null, createdAt: NOW };
    const line = jobLine(job, { status: 'failed', error: 'no index', chunksCount: 2 }, 12.6, NOW);
    expect(line).toEqual({ at: NOW.toISOString(), event: 'job', jobId: 'j', stage: 'index', trigger: 'administrator', sourceId: null, documentId: 'd', status: 'failed', documentsCount: 0, chunksCount: 2, ms: 13, error: 'no index' });
    expect(JSON.stringify(line)).not.toContain('admin-user-id');
  });

  it('claims, runs and finishes one job at a time and stops after the running job on abort', async () => {
    const queue = [{ id: 'j1', sourceId: null, documentId: null, stage: 'fetch', status: 'queued', trigger: 'schedule', requestedById: null, chunkConfigurationId: null, embeddingConfigurationId: null, startedAt: null, createdAt: NOW }];
    const finished: Array<Record<string, unknown>> = [];
    const db = {
      $queryRawUnsafe: async () => (queue.length ? [queue.shift()] : []),
      source: { findMany: async () => [] },
      ingestionJob: { update: async (args: { where: { id: string }; data: Record<string, unknown> }) => finished.push({ id: args.where.id, ...args.data }), updateMany: async () => ({ count: 0 }) }
    } as unknown as Db;
    const deps = { filesDir: '', tokeniser: async () => ({}) as never, embedderFor: () => ({}) as never } as PipelineDeps;
    const lines: Array<Record<string, unknown>> = [];
    expect(await runOnce(db, deps, line => lines.push(line), () => NOW)).toBe(true);
    // A whole-corpus job at the fetch stage is refused by the pipeline: the loop records the failure and goes on
    expect(finished[0]).toMatchObject({ id: 'j1', status: 'failed' });
    expect(lines[0]).toMatchObject({ event: 'job', jobId: 'j1', status: 'failed' });
    expect(await runOnce(db, deps, line => lines.push(line), () => NOW)).toBe(false);

    const controller = new AbortController();
    let polls = 0;
    const sleep = async () => {
      if (++polls === 2) controller.abort();
    };
    await runLoop(db, deps, { signal: controller.signal, log: line => lines.push(line), now: () => NOW, sleep, pollMs: 1, scheduleMs: 1000 });
    expect(lines.map(line => line.event)).toEqual(['job', 'start', 'stop']);
    expect(polls).toBe(2);
    await expect(abortableSleep(10_000, AbortSignal.abort())).resolves.toBeUndefined();
  });
});

describe('cli', () => {
  it('parses the commands and their options', () => {
    expect(parseArgs(['register-snapshot'])).toEqual({ command: 'register-snapshot' });
    expect(parseArgs(['retry', '--document', 'doc-1'])).toEqual({ command: 'retry', document: 'doc-1' });
    expect(() => parseArgs(['retry'])).toThrow(/retry needs --document/);
    expect(parseArgs(['build', '--chunk', 'structure-512-64', '--embedding', 'e5_large', '--limit', '10'])).toEqual({ command: 'build', chunk: 'structure-512-64', embedding: 'e5_large', limit: 10 });
    expect(parseArgs(['embed', '--chunk', 'structure-512-64', '--embedding', 'bge_m3'])).toEqual({ command: 'embed', chunk: 'structure-512-64', embedding: 'bge_m3' });
    expect(() => parseArgs(['embed', '--embedding', 'bge_m3'])).toThrow(/embed needs --chunk/);
    expect(() => parseArgs(['embed', '--chunk', 'x', '--embedding', 'y', '--limit', '3'])).toThrow(/no --limit/);
    expect(parseArgs(['fetch', '--source', 'abc'])).toEqual({ command: 'fetch', source: 'abc' });
    expect(parseArgs(['run'])).toEqual({ command: 'run' });
    expect(() => parseArgs(['build', '--chunk', 'x'])).toThrow(/needs --chunk/);
    expect(() => parseArgs(['build', '--chunk', 'x', '--embedding', 'y', '--limit', '0'])).toThrow(/positive integer/);
    expect(() => parseArgs(['explode'])).toThrow(/unknown command/);
    expect(() => parseArgs([])).toThrow(/usage/);
  });

  it('writes the summary line of a build', () => {
    const line = buildSummaryLine({ chunkConfiguration: 'structure-512-64', embeddingConfiguration: 'e5_large', documents: 114, chunks: 2500, vectors: { missing: 2500, inserted: 2500, embedded: 1000, cached: 1500 }, tokens: 300_000, costUsd: 0.003, truncated: 0, servedBy: ['DeepInfra'], generation: 3, switched: true, activeGeneration: 3, seconds: 42.5, jobs: [] });
    expect(line).toBe('build structure-512-64 with e5_large: 114 documents, 2500 chunks, 2500 vectors (1000 embedded, 1500 from the cache), 300000 tokens reported, USD 0.0030, 0 truncated, served by DeepInfra, 42.5 s, generation 3 (active: 3)');
    expect(buildSummaryLine({ chunkConfiguration: 'c', embeddingConfiguration: 'e', documents: 10, chunks: 20, vectors: { missing: 20, inserted: 20, embedded: 20, cached: 0 }, tokens: 100, costUsd: null, truncated: 1, servedBy: [], generation: 1, switched: false, activeGeneration: null, seconds: 1, jobs: [] })).toContain('unknown price, 1 truncated, served by nobody, 1 s, generation 1 (not switched)');
  });

  it('writes the summary line of a vector build', () => {
    const line = vectorSummaryLine({ chunkConfiguration: 'structure-512-64', embeddingConfiguration: 'bge_m3', chunks: 1464, vectors: { missing: 1464, inserted: 1464, embedded: 1464, cached: 0 }, tokens: 400_000, costUsd: 0.004, truncated: 0, servedBy: ['Parasail'], seconds: 90, jobs: [] });
    expect(line).toBe('embed structure-512-64 with bge_m3: 1464 chunks, 1464 vectors (1464 embedded, 0 from the cache), 400000 tokens reported, USD 0.0040, 0 truncated, served by Parasail, 90 s, chunks and index unchanged');
  });
});

describe('recovery and cleanup', () => {
  it('fails the jobs a dead worker left running when the loop starts, so they no longer block their source', async () => {
    const fake = createFakeDb({ now: () => NOW });
    await enqueueJob(fake.db, { stage: 'fetch', trigger: 'schedule', sourceId: 'src' });
    Object.assign(fake.tables.ingestionJob[0]!, { status: 'running', startedAt: NOW });
    const lines: Array<Record<string, unknown>> = [];
    const controller = new AbortController();
    controller.abort();
    await runLoop(fake.db, { filesDir: '' } as PipelineDeps, { signal: controller.signal, log: line => lines.push(line), now: () => NOW });
    expect(fake.tables.ingestionJob[0]).toMatchObject({ status: 'failed', error: WORKER_RESTARTED });
    expect(lines.map(line => line.event)).toEqual(['start', 'recovered', 'stop']);
  });

  it('runs the cleanup once a week by the marker on the volume, and not at the first start', async () => {
    const filesDir = mkdtempSync(join(tmpdir(), 'worker-cleanup-'));
    const fake = createFakeDb({ now: () => NOW });
    const lines: Array<Record<string, unknown>> = [];
    expect(cleanupDue(filesDir, NOW)).toBe(false);
    expect(readFileSync(join(filesDir, CLEANUP_MARKER), 'utf8')).toBe(NOW.toISOString());
    expect(await scheduledCleanup(fake.db, filesDir, new Date(NOW.getTime() + 60_000), line => lines.push(line))).toBe(false);
    const nextWeek = new Date(NOW.getTime() + CLEANUP_INTERVAL_MS);
    expect(await scheduledCleanup(fake.db, filesDir, nextWeek, line => lines.push(line))).toBe(true);
    expect(lines[0]).toMatchObject({ event: 'cleanup', versions: 0, indexFiles: 0, orphanDirectories: 0 });
    expect(readFileSync(join(filesDir, CLEANUP_MARKER), 'utf8')).toBe(nextWeek.toISOString());
    expect(cleanupDue(filesDir, new Date(nextWeek.getTime() + 1000))).toBe(false);
  });

  it('parses the cleanup command as a dry run unless --apply is given, and refuses to fetch a disabled source', async () => {
    expect(parseArgs(['cleanup'])).toEqual({ command: 'cleanup' });
    expect(parseArgs(['cleanup', '--apply', '--retention-days', '60'])).toEqual({ command: 'cleanup', apply: true, retentionDays: 60 });
    expect(() => parseArgs(['cleanup', '--retention-days', '0'])).toThrow(/positive integer/);
    expect(() => parseArgs(['fetch', '--apply'])).toThrow(/--apply belongs to the cleanup and guides commands/);
    const fake = createFakeDb({ now: () => NOW });
    fake.insert('source', { id: 'off', name: 'Archive', kind: 'page', location: 'https://nik.uni-obuda.hu/a/', enabled: false });
    await expect(fetchOne(fake.db, { filesDir: '' } as PipelineDeps, 'off')).rejects.toThrow(/is disabled/);
    await expect(fetchOne(fake.db, { filesDir: '' } as PipelineDeps, 'none')).rejects.toThrow(/no source/);
    expect(fake.tables.ingestionJob).toHaveLength(0);
  });
});
