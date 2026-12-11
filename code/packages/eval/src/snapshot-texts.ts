import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileChecksum } from './manifest.ts';
import { documentTextsFromDump, type DocumentText } from './questions.ts';

// The normalised document texts of the frozen snapshot (architecture.md, Section 10.1), read from
// its block dumps and checked against the snapshot manifest, so that a run resolves its ground truth
// against the same bytes the index builds were made from. The manifest also gives the date and
// checksum of the snapshot that every run manifest records.

export const SNAPSHOT_MANIFEST = 'corpus/snapshot-manifest.json';
export const SNAPSHOT_DUMPS: readonly string[] = ['corpus/dump/snapshot-2026-10-12.jsonl', 'corpus/dump/subjects-2026-10-14.jsonl'];

export interface SnapshotTexts {
  // The freeze date, passed as the date of every question
  date: string;
  // The checksum of the whole snapshot, as the manifest records it
  checksum: string;
  dumps: Array<{ path: string; sha256: string }>;
  texts: Map<string, DocumentText>;
}

interface Manifest {
  frozen: string;
  snapshot_sha256: string;
  files: Array<{ path: string; sha256: string }>;
}

export function snapshotAvailable(root: string, dumps: readonly string[] = SNAPSHOT_DUMPS): boolean {
  return existsSync(join(root, SNAPSHOT_MANIFEST)) && dumps.every(dump => existsSync(join(root, dump)));
}

// The documents of the frozen snapshot by their name in the block dumps, with the language and the
// language-version family that the source cap and the split count by (the two language versions of
// a document count as one; docs/question-set.md, rule 6). The database records the links of the
// three documents of this table (Document.languageVersionId), and this table lets the checks that
// need no database count them. A subject page is named <code>-<language>-<title>.html, and its two
// language versions share the code; the database holds no link between them, so their family comes
// from the code alone.
export const SNAPSHOT_LANGUAGE_VERSIONS: Readonly<Record<string, string>> = {
  'hkr-en.pdf': 'hkr-hu.pdf',
  'thesis-guide-en.pdf': 'szakdolgozat-tajekoztato-hu.pdf',
  'for-newly-admitted-2026.html': 'golyaknak-2026-osz.html'
};
const ENGLISH_DOCUMENTS: ReadonlySet<string> = new Set(['hkr-en.pdf', 'thesis-guide-en.pdf', 'for-newly-admitted-2026.html', 'study-administration.html']);
const SUBJECT_PAGE = /^([A-Za-z0-9]+)-(hu|en)-/u;

export interface SnapshotDocument {
  name: string;
  language: 'hu' | 'en';
  family: string;
}

export function snapshotDocumentInfo(name: string): SnapshotDocument {
  const subject = SUBJECT_PAGE.exec(name);
  if (subject) return { name, language: subject[2] as 'hu' | 'en', family: `SUB:${subject[1]}` };
  return { name, language: ENGLISH_DOCUMENTS.has(name) ? 'en' : 'hu', family: SNAPSHOT_LANGUAGE_VERSIONS[name] ?? name };
}

// Every document version of the dumps (SHA-256) with its name, language and family
export function snapshotDocumentsFromDumps(contents: readonly string[]): Map<string, SnapshotDocument> {
  const documents = new Map<string, SnapshotDocument>();
  for (const content of contents)
    for (const line of content.split(/\r?\n/u)) {
      if (!line.trim()) continue;
      const record = JSON.parse(line) as { document: string; sha256: string };
      if (!documents.has(record.sha256)) documents.set(record.sha256, snapshotDocumentInfo(record.document));
    }
  return documents;
}

export function loadSnapshotDocuments(root: string, dumps: readonly string[] = SNAPSHOT_DUMPS): Map<string, SnapshotDocument> {
  return snapshotDocumentsFromDumps(dumps.map(dump => readFileSync(join(root, dump), 'utf8')));
}

export function loadSnapshotTexts(root: string, dumps: readonly string[] = SNAPSHOT_DUMPS): SnapshotTexts {
  const manifest = JSON.parse(readFileSync(join(root, SNAPSHOT_MANIFEST), 'utf8')) as Manifest;
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(manifest.frozen)) throw new Error(`${SNAPSHOT_MANIFEST} has no freeze date`);
  const texts = new Map<string, DocumentText>();
  const checked: SnapshotTexts['dumps'] = [];
  for (const dump of dumps) {
    const recorded = manifest.files.find(file => file.path === dump)?.sha256;
    if (!recorded) throw new Error(`${dump} is not in the frozen snapshot (${SNAPSHOT_MANIFEST})`);
    const actual = fileChecksum(join(root, dump));
    if (actual !== recorded) throw new Error(`${dump} does not match the frozen snapshot (sha256 ${actual})`);
    for (const [sha256, text] of documentTextsFromDump(readFileSync(join(root, dump), 'utf8'))) {
      if (texts.has(sha256)) throw new Error(`document version ${sha256} appears in two dumps`);
      texts.set(sha256, text);
    }
    checked.push({ path: dump, sha256: actual });
  }
  return { date: manifest.frozen, checksum: manifest.snapshot_sha256, dumps: checked, texts };
}
