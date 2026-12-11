import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SNAPSHOT_DOCUMENTS, SNAPSHOT_SOURCE_NAME, type Snapshot, type SnapshotEntry } from '../snapshot/index.ts';
import { createFakeDb } from './__fixtures__/fake-db.ts';
import { readBlocks } from './files.ts';
import { registerSnapshot } from './register.ts';

function entry(file: string, content: string, options: { ocr?: boolean } = {}): SnapshotEntry {
  const dir = mkdtempSync(join(tmpdir(), 'original-'));
  const absolutePath = join(dir, file);
  writeFileSync(absolutePath, content);
  const meta = SNAPSHOT_DOCUMENTS[file]!;
  const blocks = [
    { type: 'heading' as const, level: 1, text: meta.title, page: options.ocr ? 1 : null },
    { type: 'paragraph' as const, text: `Text of ${file}.`, page: options.ocr ? 2 : null }
  ];
  return {
    id: meta.id,
    file,
    path: `corpus/${file}`,
    absolutePath,
    sha256: `sha-${file}`,
    mimeType: 'text/html',
    meta,
    parsed: { blocks, pageCount: options.ocr ? 2 : null, ocrPages: options.ocr ? [2] : [], warnings: [] },
    pageCount: options.ocr ? 2 : null,
    ocrPages: options.ocr ? [2] : [],
    ocrTranscriptions: options.ocr ? [{ page: 2, text: `Text of ${file}.` }] : []
  };
}

function snapshot(): Snapshot {
  return {
    frozen: '2026-10-15',
    checksum: 'abc',
    manifestPath: 'corpus/snapshot-manifest.json',
    entries: [entry('golyaknak-2026-osz.html', '<p>hu</p>'), entry('for-newly-admitted-2026.html', '<p>en</p>', { ocr: true })]
  };
}

describe('registerSnapshot', () => {
  it('writes the source, documents, versions, files, transcriptions, links and events, and is idempotent', async () => {
    const fake = createFakeDb();
    const filesDir = mkdtempSync(join(tmpdir(), 'files-'));
    const first = await registerSnapshot(fake.db, snapshot(), { filesDir, ocr: { model: 'google/gemini-2.5-flash-lite', provider: 'Google' } });

    expect(first).toMatchObject({ sourceCreated: true, documentsCreated: 2, versionsCreated: 2, unchanged: 0, transcriptionsStored: 1, languageLinks: 1 });
    const source = fake.tables.source[0]!;
    expect(source).toMatchObject({ name: SNAPSHOT_SOURCE_NAME, kind: 'upload', enabled: false, checkInterval: null });
    expect(source.location).toBe('snapshot:2026-10-15:sha256:abc');

    const [hu, en] = fake.tables.document;
    expect(hu).toMatchObject({ title: 'Gólyáknak, 2026 ősz', status: 'active', language: 'hu', documentType: 'procedure', lockedFields: [] });
    expect(hu!.validFrom).toEqual(new Date('2026-08-01T00:00:00Z'));
    expect(en!.languageVersionId).toBe(hu!.id);
    expect(hu!.languageVersionId).toBeNull();

    const versions = fake.tables.documentVersion;
    expect(versions).toHaveLength(2);
    for (const version of versions) {
      expect(version).toMatchObject({ version: 1, parseStatus: 'parsed', mimeType: 'text/html' });
      expect(version.filePath).toBe(`documents/${version.id as string}/original.html`);
      expect(existsSync(join(filesDir, version.filePath as string))).toBe(true);
      expect(readBlocks(filesDir, version.id as string).blocks).toHaveLength(2);
      const document = fake.tables.document.find(row => row.id === version.documentId)!;
      expect(document.currentVersionId).toBe(version.id);
    }
    const enVersion = versions.find(version => version.documentId === en!.id)!;
    expect(readFileSync(join(filesDir, enVersion.filePath as string), 'utf8')).toBe('<p>en</p>');
    expect(enVersion.ocrPages).toEqual([2]);
    expect(fake.tables.ocrTranscription).toEqual([expect.objectContaining({ documentVersionId: enVersion.id, page: 2, model: 'google/gemini-2.5-flash-lite', provider: 'Google', text: 'Text of for-newly-admitted-2026.html.' })]);

    const actions = fake.tables.registryEvent.map(event => `${event.subject as string}:${event.action as string}`);
    expect(actions).toEqual(['source:created', 'document:created', 'document:uploaded', 'document:created', 'document:uploaded']);
    expect(fake.tables.registryEvent.every(event => event.actor === 'fetcher')).toBe(true);

    const second = await registerSnapshot(fake.db, snapshot(), { filesDir });
    expect(second).toMatchObject({ sourceCreated: false, documentsCreated: 0, versionsCreated: 0, unchanged: 2, transcriptionsStored: 0, languageLinks: 0 });
    expect(fake.tables.documentVersion).toHaveLength(2);
    expect(fake.tables.registryEvent).toHaveLength(5);
    expect(second.versions.map(version => version.versionId).sort()).toEqual(first.versions.map(version => version.versionId).sort());
  });

  it('records unknown as the OCR model when the environment names none', async () => {
    const fake = createFakeDb();
    await registerSnapshot(fake.db, snapshot(), { filesDir: mkdtempSync(join(tmpdir(), 'files-')) });
    expect(fake.tables.ocrTranscription[0]).toMatchObject({ model: 'unknown', provider: 'unknown' });
  });
});
