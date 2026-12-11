import { existsSync, mkdirSync, mkdtempSync, readdirSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createFakeDb } from './__fixtures__/fake-db.ts';
import { cleanupSummaryLine, planCleanup, runCleanup } from './cleanup.ts';
import { bm25Directory, writeOriginal } from './files.ts';

const NOW = new Date('2026-12-01T12:00:00Z');
const DAY = 24 * 60 * 60 * 1000;
const daysAgo = (days: number) => new Date(NOW.getTime() - days * DAY);

// A volume and a registry with every case the job must tell apart
function setup() {
  const fake = createFakeDb({ now: () => NOW });
  const filesDir = mkdtempSync(join(tmpdir(), 'cleanup-'));
  fake.insert('chunkConfiguration', { id: 'cfg-s', name: 'structure-512-64' });
  fake.insert('chunkConfiguration', { id: 'cfg-f', name: 'fixed-256-64' });
  fake.insert('activeConfiguration', { id: 1, chunkConfigurationId: 'cfg-s', embeddingConfigurationId: 'e5', bm25Generation: 2 });
  // An evaluation run of the fixed configuration recorded generation 1
  fake.insert('evaluationRun', { id: 'run', chunkConfigurationId: 'cfg-f', summary: { chunk: { name: 'fixed-256-64', bm25Generation: 1 } } });
  fake.insert('document', { id: 'doc', sourceId: 'src', canonicalUrl: 'u', title: 'T', documentType: 'procedure', language: 'hu', status: 'active', currentVersionId: 'v-current' });
  const version = (id: string, n: number, supersededAt: Date | null) => {
    fake.insert('documentVersion', { id, documentId: 'doc', version: n, contentHash: id, filePath: writeOriginal(filesDir, id, 'text/html', Buffer.from(id)), mimeType: 'text/html', parseStatus: 'parsed', supersededAt });
  };
  version('v-old', 1, daysAgo(90));
  version('v-cited', 2, daysAgo(60));
  version('v-recent', 3, daysAgo(5));
  version('v-current', 4, null);
  fake.insert('message', { id: 'm1', citedSources: [{ chunkId: 'c-gone', documentVersionId: 'v-cited' }], citedChunkIds: ['c-gone'] });
  // Versions that never became current (item 34): a failed parse long ago, and the newest version of
  // a document under review, which waits for its approval and stays
  fake.insert('documentVersion', { id: 'v-failed', documentId: 'doc', version: 5, contentHash: 'f', filePath: writeOriginal(filesDir, 'v-failed', 'text/html', Buffer.from('f')), mimeType: 'text/html', parseStatus: 'failed', supersededAt: null, fetchedAt: daysAgo(40) });
  fake.insert('document', { id: 'review', sourceId: 'src', canonicalUrl: 'r', title: 'R', documentType: 'procedure', language: 'hu', status: 'pending_review', currentVersionId: null });
  fake.insert('documentVersion', { id: 'v-review', documentId: 'review', version: 1, contentHash: 'r', filePath: 'documents/v-review/original.html', mimeType: 'text/html', parseStatus: 'parsed', supersededAt: null, fetchedAt: daysAgo(40) });
  // The frozen snapshot keeps even an old superseded version
  fake.insert('source', { id: 'snap', name: 'snapshot-2026-10-15', kind: 'upload', location: 'snapshot:2026-10-15:sha256:abc' });
  fake.insert('document', { id: 'frozen', sourceId: 'snap', canonicalUrl: 'f', title: 'F', documentType: 'regulation', language: 'hu', status: 'active', currentVersionId: 'v-frozen-2' });
  fake.insert('documentVersion', { id: 'v-frozen-1', documentId: 'frozen', version: 1, contentHash: 'f1', filePath: 'documents/v-frozen-1/original.pdf', mimeType: 'application/pdf', parseStatus: 'parsed', supersededAt: daysAgo(90) });
  fake.insert('documentVersion', { id: 'v-frozen-2', documentId: 'frozen', version: 2, contentHash: 'f2', filePath: 'documents/v-frozen-2/original.pdf', mimeType: 'application/pdf', parseStatus: 'parsed', supersededAt: null });
  // Index files: structure has 1..5 with 2 active; fixed has 1..4 with 1 recorded; an unknown configuration
  const bm25 = bm25Directory(filesDir);
  mkdirSync(bm25, { recursive: true });
  for (const generation of [1, 2, 3, 4, 5]) writeFileSync(join(bm25, `bm25-structure-512-64-${generation}.idx`), 'x');
  for (const generation of [1, 2, 3, 4]) writeFileSync(join(bm25, `bm25-fixed-256-64-${generation}.idx`), 'x');
  writeFileSync(join(bm25, 'bm25-experiment-1.idx'), 'x');
  // Index jobs of the worker made the later generations; generation 1 of each is a build of the
  // command line (the stage 1 builds), which the cleanup never removes
  for (const generation of [3, 4, 5]) fake.insert('indexGeneration', { chunkConfigurationId: 'cfg-s', generation, origin: 'job', host: 'kvm8' });
  for (const generation of [2, 3, 4]) fake.insert('indexGeneration', { chunkConfigurationId: 'cfg-f', generation, origin: 'job', host: 'kvm8' });
  fake.insert('indexGeneration', { chunkConfigurationId: 'cfg-s', generation: 1, origin: 'build', host: 'laptop' });
  // Directories without a row: one old, one written a moment ago
  for (const [name, age] of [['orphan-old', 3], ['orphan-new', 0]] as const) {
    const dir = join(filesDir, 'documents', name);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'original.bin'), 'x');
    const at = daysAgo(age);
    utimesSync(dir, at, at);
  }
  return { fake, filesDir, bm25 };
}

describe('cleanup', () => {
  it('plans without touching anything: old uncited versions, index files beyond the two newest generations, old orphan directories', async () => {
    const { fake, filesDir, bm25 } = setup();
    const plan = await planCleanup(fake.db, { filesDir, now: () => NOW });
    expect(plan.versions.map(version => `${version.id}:${version.reason}`)).toEqual(['v-failed:never_current', 'v-old:superseded']);
    expect(plan.citedKept).toBe(1);
    expect(plan.indexFiles).toEqual(['bm25-fixed-256-64-2.idx', 'bm25-structure-512-64-3.idx']);
    expect(plan.keptGenerations).toEqual({ experiment: [1], 'fixed-256-64': [1, 3, 4], 'structure-512-64': [1, 2, 4, 5] });
    expect(plan.orphanDirectories).toEqual(['orphan-old']);
    // A dry run removes nothing
    const dry = await runCleanup(fake.db, { filesDir, now: () => NOW, apply: false });
    expect(cleanupSummaryLine(dry)).toMatch(/^cleanup \(dry run\) would remove 2 versions .* 2 index files, 1 orphan directories/);
    expect(fake.tables.documentVersion).toHaveLength(8);
    expect(readdirSync(bm25)).toHaveLength(10);
  });

  it('applies the plan with a deleted event per version, and never removes the current, cited, recent or protected items', async () => {
    const { fake, filesDir, bm25 } = setup();
    const result = await runCleanup(fake.db, { filesDir, now: () => NOW, apply: true });
    expect(result.applied).toBe(true);
    expect(fake.tables.documentVersion.map(version => version.id).sort()).toEqual(['v-cited', 'v-current', 'v-frozen-1', 'v-frozen-2', 'v-recent', 'v-review']);
    expect(existsSync(join(filesDir, 'documents', 'v-old'))).toBe(false);
    expect(existsSync(join(filesDir, 'documents', 'v-cited'))).toBe(true);
    expect(existsSync(join(filesDir, 'documents', 'orphan-old'))).toBe(false);
    expect(existsSync(join(filesDir, 'documents', 'orphan-new'))).toBe(true);
    expect(readdirSync(bm25).sort()).toEqual([
      'bm25-experiment-1.idx',
      'bm25-fixed-256-64-1.idx',
      'bm25-fixed-256-64-3.idx',
      'bm25-fixed-256-64-4.idx',
      'bm25-structure-512-64-1.idx',
      'bm25-structure-512-64-2.idx',
      'bm25-structure-512-64-4.idx',
      'bm25-structure-512-64-5.idx'
    ]);
    expect(fake.tables.registryEvent).toEqual([
      expect.objectContaining({ subject: 'document', subjectId: 'doc', action: 'deleted', detail: { cleanup: true, versionId: 'v-failed', version: 5, reason: 'never_current' } }),
      expect.objectContaining({ subject: 'document', subjectId: 'doc', action: 'deleted', detail: { cleanup: true, versionId: 'v-old', version: 1, reason: 'superseded' } })
    ]);

    // A second run finds nothing more
    const again = await runCleanup(fake.db, { filesDir, now: () => NOW, apply: true });
    expect([again.versions.length, again.indexFiles.length, again.orphanDirectories.length]).toEqual([0, 0, 0]);
  });

  it('keeps every superseded version inside the retention period', async () => {
    const { fake, filesDir } = setup();
    const plan = await planCleanup(fake.db, { filesDir, now: () => NOW, retentionDays: 365 });
    expect(plan.versions).toEqual([]);
    expect(plan.citedKept).toBe(0);
  });

  it('keeps the newest version of a document under review although its parse failed, and removes its older failed one', async () => {
    const { fake, filesDir } = setup();
    fake.insert('document', { id: 'failing', sourceId: 'src', canonicalUrl: 'x', title: 'X', documentType: 'procedure', language: 'hu', status: 'pending_review', currentVersionId: null });
    for (const n of [1, 2]) {
      fake.insert('documentVersion', { id: `v-failing-${n}`, documentId: 'failing', version: n, contentHash: `x${n}`, filePath: `documents/v-failing-${n}/original.html`, mimeType: 'text/html', parseStatus: 'failed', supersededAt: null, fetchedAt: daysAgo(40) });
    }
    const plan = await planCleanup(fake.db, { filesDir, now: () => NOW });
    expect(plan.versions.map(version => version.id)).toContain('v-failing-1');
    expect(plan.versions.map(version => version.id)).not.toContain('v-failing-2');
  });
});
