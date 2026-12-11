import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DOC_EN, DOC_HU, DUMP } from './__fixtures__/questions.ts';
import { sha256 } from './manifest.ts';
import { loadSnapshotTexts, snapshotAvailable } from './snapshot-texts.ts';

// A workspace root with a manifest and one dump, in the layout of code/corpus
function workspace(options: { dumpChecksum?: string; frozen?: string } = {}): string {
  const root = mkdtempSync(join(tmpdir(), 'snapshot-'));
  mkdirSync(join(root, 'corpus', 'dump'), { recursive: true });
  writeFileSync(join(root, 'corpus', 'dump', 'test.jsonl'), DUMP);
  const manifest = {
    frozen: options.frozen ?? '2026-10-15',
    snapshot_sha256: 'c'.repeat(64),
    files: [{ path: 'corpus/dump/test.jsonl', sha256: options.dumpChecksum ?? sha256(DUMP) }]
  };
  writeFileSync(join(root, 'corpus', 'snapshot-manifest.json'), JSON.stringify(manifest));
  return root;
}

describe('snapshot texts', () => {
  it('reads the dumps named in the manifest and records the freeze date and checksum', () => {
    const root = workspace();
    expect(snapshotAvailable(root, ['corpus/dump/test.jsonl'])).toBe(true);
    expect(snapshotAvailable(root)).toBe(false);
    const snapshot = loadSnapshotTexts(root, ['corpus/dump/test.jsonl']);
    expect(snapshot.date).toBe('2026-10-15');
    expect(snapshot.checksum).toBe('c'.repeat(64));
    expect(snapshot.dumps).toEqual([{ path: 'corpus/dump/test.jsonl', sha256: sha256(DUMP) }]);
    expect([...snapshot.texts.keys()].sort()).toEqual([DOC_HU, DOC_EN].sort());
    expect(snapshot.texts.get(DOC_HU)!.blocks).toHaveLength(2);
  });

  it('refuses a dump that is not the frozen one or not in the manifest', () => {
    expect(() => loadSnapshotTexts(workspace({ dumpChecksum: 'd'.repeat(64) }), ['corpus/dump/test.jsonl'])).toThrow(/does not match the frozen snapshot/);
    expect(() => loadSnapshotTexts(workspace(), ['corpus/dump/other.jsonl'])).toThrow(/not in the frozen snapshot/);
    expect(() => loadSnapshotTexts(workspace({ frozen: 'soon' }), ['corpus/dump/test.jsonl'])).toThrow(/no freeze date/);
  });
});
