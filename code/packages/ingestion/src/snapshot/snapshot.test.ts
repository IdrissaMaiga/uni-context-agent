import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { blockText, isKnownProgramme } from '@rag/shared';
import { describe, expect, it } from 'vitest';
import { blockOfDumpLine, documentsFromDump, languageVersionOf, mimeTypeOf, readSnapshot, SNAPSHOT_DOCUMENTS, SNAPSHOT_PROGRAMME, snapshotChecksum, subjectPageMeta } from './index.ts';

const sha256 = (data: string | Uint8Array) => createHash('sha256').update(data).digest('hex');

const line = (document: string, sha: string, block: number, type: string, text: string, extra: Record<string, unknown> = {}) =>
  JSON.stringify({ document, sha256: sha, block, type, page: 1, ocr: false, text, ...extra });

// A snapshot directory of two documents and one subject page, with their manifest, in a temp dir
function writeFixture(options: { breakFile?: boolean; withoutPartner?: boolean } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'snapshot-'));
  mkdirSync(join(root, 'corpus', 'subjects'), { recursive: true });
  mkdirSync(join(root, 'corpus', 'dump'), { recursive: true });
  const files: Array<{ path: string; content: string }> = [
    { path: 'corpus/golyaknak-2026-osz.html', content: '<html><body><h1>Gólyáknak</h1><p>Beiratkozás szeptemberben.</p></body></html>' },
    { path: 'corpus/for-newly-admitted-2026.html', content: '<html><body><h1>For newly admitted</h1><p>Enrolment in September.</p></body></html>' },
    { path: 'corpus/subjects/NSXSFAHBNF-hu-szoftverfejlesztes-alapjai.html', content: '<html><body><h1>Szoftverfejlesztés alapjai</h1></body></html>' }
  ];
  if (options.withoutPartner) files.splice(0, 1);
  for (const file of files) writeFileSync(join(root, file.path), file.content);
  const shaOf = (path: string) => sha256(files.find(file => file.path === path)!.content);
  const dumpLines = [
    ...(options.withoutPartner
      ? []
      : [
          line('golyaknak-2026-osz.html', shaOf('corpus/golyaknak-2026-osz.html'), 1, 'heading', 'Gólyáknak', { level: 1, page: null }),
          line('golyaknak-2026-osz.html', shaOf('corpus/golyaknak-2026-osz.html'), 2, 'paragraph', 'Beiratkozás szeptemberben.', { page: null })
        ]),
    line('for-newly-admitted-2026.html', shaOf('corpus/for-newly-admitted-2026.html'), 1, 'heading', 'For newly admitted', { level: 1, page: null }),
    line('for-newly-admitted-2026.html', shaOf('corpus/for-newly-admitted-2026.html'), 2, 'table_header', 'Deadline | Date', { page: 2, ocr: true }),
    line('for-newly-admitted-2026.html', shaOf('corpus/for-newly-admitted-2026.html'), 3, 'table_row', 'Enrolment | 2026-09-01', { page: 2, ocr: true })
  ];
  const subjectLines = [line('NSXSFAHBNF-hu-szoftverfejlesztes-alapjai.html', shaOf('corpus/subjects/NSXSFAHBNF-hu-szoftverfejlesztes-alapjai.html'), 1, 'heading', 'Szoftverfejlesztés alapjai', { level: 1, page: null })];
  const dumps = [
    { path: 'corpus/dump/snapshot.jsonl', content: `${dumpLines.join('\n')}\n`, files: 'corpus' },
    { path: 'corpus/dump/subjects.jsonl', content: `${subjectLines.join('\n')}\n`, files: 'corpus/subjects' }
  ];
  for (const dump of dumps) writeFileSync(join(root, dump.path), dump.content);
  const manifestFiles = [...files.map(file => ({ path: file.path, bytes: Buffer.byteLength(file.content), sha256: sha256(file.content) })), ...dumps.map(dump => ({ path: dump.path, bytes: Buffer.byteLength(dump.content), sha256: sha256(dump.content) }))];
  writeFileSync(join(root, 'corpus', 'snapshot-manifest.json'), JSON.stringify({ frozen: '2026-10-15', snapshot_sha256: snapshotChecksum(manifestFiles), files: manifestFiles }));
  writeFileSync(
    join(root, 'corpus', 'subjects', '_snapshot.json'),
    JSON.stringify({ kept: [{ code: 'NSXSFAHBNF', title: 'Szoftverfejlesztés alapjai', language: 'hu', url: 'https://nik.uni-obuda.hu/targyleirasok/tantargyak/szoftverfejlesztes-alapjai/', file: 'NSXSFAHBNF-hu-szoftverfejlesztes-alapjai.html' }] })
  );
  if (options.breakFile) writeFileSync(join(root, 'corpus/for-newly-admitted-2026.html'), '<html><body>changed after the freeze</body></html>');
  return { root, dumps: dumps.map(dump => ({ path: dump.path, files: dump.files })) };
}

describe('readSnapshot', () => {
  it('yields one entry per document with the metadata, the rebuilt blocks, the OCR pages and the file checksum', () => {
    const { root, dumps } = writeFixture();
    const snapshot = readSnapshot({ root, dumps });
    expect(snapshot.frozen).toBe('2026-10-15');
    expect(snapshot.entries.map(entry => entry.id)).toEqual(['S10', 'S11', 'NSXSFAHBNF']);
    const en = snapshot.entries[1]!;
    expect(en.meta).toMatchObject({ language: 'en', documentType: 'procedure', languageVersionOf: 'golyaknak-2026-osz.html' });
    expect(en.path).toBe('corpus/for-newly-admitted-2026.html');
    expect(en.mimeType).toBe('text/html');
    expect(en.parsed.blocks).toHaveLength(3);
    // Block n of the dump is index n - 1 of the blocks
    expect(en.parsed.blocks[1]).toEqual({ type: 'table_header', cells: ['Deadline', 'Date'], page: 2 });
    expect(en.pageCount).toBe(2);
    expect(en.ocrPages).toEqual([2]);
    expect(en.ocrTranscriptions).toEqual([{ page: 2, text: 'Deadline | Date\nEnrolment | 2026-09-01' }]);
    const subject = snapshot.entries[2]!;
    expect(subject.meta).toMatchObject({ documentType: 'subject_sheet', title: 'Szoftverfejlesztés alapjai', language: 'hu' });
    expect(subject.path).toBe('corpus/subjects/NSXSFAHBNF-hu-szoftverfejlesztes-alapjai.html');
  });

  it('refuses a file that changed after the freeze', () => {
    const { root, dumps } = writeFixture({ breakFile: true });
    expect(() => readSnapshot({ root, dumps })).toThrow(/for-newly-admitted-2026\.html has \d+ bytes|does not match the frozen snapshot/);
  });

  it('refuses a language version whose partner is not in the snapshot', () => {
    const { root, dumps } = writeFixture({ withoutPartner: true });
    expect(() => readSnapshot({ root, dumps })).toThrow(/other language version/);
  });

  it('refuses a dump that is not in the manifest', () => {
    const { root, dumps } = writeFixture();
    expect(() => readSnapshot({ root, dumps: [{ path: 'corpus/dump/other.jsonl', files: 'corpus' }, ...dumps.slice(1)] })).toThrow(/not in the frozen snapshot/);
  });
});

describe('documentsFromDump', () => {
  it('rebuilds the blocks of each document in dump order, with table cells and OCR pages', () => {
    const dump = [
      line('a.pdf', 'sha-a', 1, 'heading', '1. §', { level: 1 }),
      line('a.pdf', 'sha-a', 2, 'table_header', 'Kód | Tantárgy'),
      line('a.pdf', 'sha-a', 3, 'paragraph', 'Szöveg.', { page: 3, ocr: true }),
      line('b.html', 'sha-b', 1, 'list_item', 'Pont', { page: null })
    ].join('\n');
    const docs = documentsFromDump(dump);
    expect(docs.map(d => d.file)).toEqual(['a.pdf', 'b.html']);
    expect(docs[0]!.parsed.blocks[1]).toEqual({ type: 'table_header', cells: ['Kód', 'Tantárgy'], page: 1 });
    expect(docs[0]!.parsed.pageCount).toBe(3);
    expect(docs[0]!.parsed.ocrPages).toEqual([3]);
    expect(docs[0]!.ocrTranscriptions).toEqual([{ page: 3, text: 'Szöveg.' }]);
    expect(docs[1]!.parsed.pageCount).toBeNull();
  });

  it('gives back the dump text of every block', () => {
    const record = { document: 'a', sha256: 's', block: 1, type: 'table_row', page: 2, ocr: false, text: 'x |  | y' };
    expect(blockText(blockOfDumpLine(record))).toBe(record.text);
  });

  it('refuses a document with a missing block', () => {
    expect(() => documentsFromDump([line('a.pdf', 's', 1, 'paragraph', 'x'), line('a.pdf', 's', 3, 'paragraph', 'y')].join('\n'))).toThrow(/lacks block 2/);
  });
});

describe('snapshot metadata', () => {
  it('covers S01 to S14 and links the language versions to documents of the table', () => {
    const ids = Object.values(SNAPSHOT_DOCUMENTS).map(meta => meta.id).sort();
    expect(ids).toEqual(Array.from({ length: 14 }, (_, i) => `S${String(i + 1).padStart(2, '0')}`));
    for (const meta of Object.values(SNAPSHOT_DOCUMENTS)) if (meta.languageVersionOf) expect(SNAPSHOT_DOCUMENTS[meta.languageVersionOf]).toBeDefined();
    expect(languageVersionOf('hkr-hu.pdf')).toBe('hkr-en.pdf');
    expect(languageVersionOf('hkr-en.pdf')).toBe('hkr-hu.pdf');
    expect(languageVersionOf('thesis-guide-en.pdf')).toBe('szakdolgozat-tajekoztato-hu.pdf');
    expect(languageVersionOf('for-newly-admitted-2026.html')).toBe('golyaknak-2026-osz.html');
    expect(languageVersionOf('tanulmanyi-ugyek.html')).toBeNull();
  });

  it('types subject pages and refuses an unknown language', () => {
    expect(subjectPageMeta({ code: 'X', title: 'T', language: 'en', url: 'u', file: 'f' })).toMatchObject({ documentType: 'subject_sheet', language: 'en' });
    expect(() => subjectPageMeta({ code: 'X', title: 'T', language: 'de', url: 'u', file: 'f' })).toThrow();
    expect(mimeTypeOf('a.XLSX')).toMatch(/spreadsheetml/);
    expect(() => mimeTypeOf('a.txt')).toThrow();
  });
});

// The profile offers only the programmes of the shared list, and the retrieval filter compares
// exactly, so every programme the snapshot gives its documents must be on that list
describe('the programmes of the snapshot', () => {
  it('are on the shared programme list', () => {
    expect(isKnownProgramme(SNAPSHOT_PROGRAMME)).toBe(true);
    for (const meta of Object.values(SNAPSHOT_DOCUMENTS)) for (const programme of meta.programmes) expect(isKnownProgramme(programme)).toBe(true);
  });
});
