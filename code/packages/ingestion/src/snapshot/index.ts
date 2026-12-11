import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ParsedDocument } from '@rag/shared';
import { documentsFromDump, mimeTypeOf, SNAPSHOT_DOCUMENTS, subjectPageMeta, type SnapshotDocumentMeta, type SubjectPageEntry } from './corpus.ts';

export * from './corpus.ts';

// The snapshot connector (architecture.md, Sections 5.1 and 10.3): evaluation builds ingest from
// the frozen snapshot directory, never from the live URLs. It reads the manifest, checks every
// file of the snapshot against it, reads the kept subject pages and the two frozen block dumps,
// and yields one registry entry per document version with the metadata of the corpus table, the
// blocks rebuilt from the dump, the page count, the OCR pages, the MIME type, the SHA-256 and the
// path of the original file. The corpus is local only, so the paths are read relative to the
// workspace root (code/).

// code/packages/ingestion/src/snapshot -> code/
export const WORKSPACE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');

export const SNAPSHOT_MANIFEST = 'corpus/snapshot-manifest.json';
export const SNAPSHOT_SUBJECT_INDEX = 'corpus/subjects/_snapshot.json';
// Each dump with the directory, relative to the workspace root, that holds the files it records
export const SNAPSHOT_DUMPS: ReadonlyArray<{ path: string; files: string }> = [
  { path: 'corpus/dump/snapshot-2026-10-12.jsonl', files: 'corpus' },
  { path: 'corpus/dump/subjects-2026-10-14.jsonl', files: 'corpus/subjects' }
];
// The source every snapshot document belongs to in the registry (Section 4.1): an upload source,
// manual only and disabled, so the fetcher never re-checks it
export const SNAPSHOT_SOURCE_NAME = 'snapshot-2026-10-15';

export interface SnapshotManifestFile {
  path: string;
  bytes: number;
  sha256: string;
}

export interface SnapshotManifest {
  frozen: string;
  snapshot_sha256: string;
  files: SnapshotManifestFile[];
}

export interface SnapshotEntry {
  // Inventory id (S01 to S14) or the subject code
  id: string;
  // File name as the dump records it
  file: string;
  // Path of the original file, relative to the workspace root
  path: string;
  // Absolute path of the original file
  absolutePath: string;
  sha256: string;
  mimeType: string;
  meta: SnapshotDocumentMeta;
  parsed: ParsedDocument;
  pageCount: number | null;
  ocrPages: number[];
  ocrTranscriptions: Array<{ page: number; text: string }>;
}

export interface Snapshot {
  frozen: string;
  checksum: string;
  manifestPath: string;
  entries: SnapshotEntry[];
}

export interface SnapshotOptions {
  root?: string;
  manifest?: string;
  subjectIndex?: string;
  dumps?: ReadonlyArray<{ path: string; files: string }>;
}

const sha256 = (data: Uint8Array | string) => createHash('sha256').update(data).digest('hex');

// The checksum of the whole snapshot, as tools/freeze_snapshot.py computes it: the lines
// "<sha256>  <path>" of the files sorted by path
export function snapshotChecksum(files: ReadonlyArray<{ path: string; sha256: string }>): string {
  const sorted = [...files].sort((x, y) => (x.path < y.path ? -1 : x.path > y.path ? 1 : 0));
  return sha256(sorted.map(file => `${file.sha256}  ${file.path}\n`).join(''));
}

// Checks every file of the manifest against the disk: size and SHA-256
export function verifyManifest(root: string, manifest: SnapshotManifest): void {
  for (const file of manifest.files) {
    const absolute = join(root, file.path);
    const size = statSync(absolute, { throwIfNoEntry: false })?.size;
    if (size === undefined) throw new Error(`${file.path} of the frozen snapshot is missing`);
    if (size !== file.bytes) throw new Error(`${file.path} has ${size} bytes, the frozen snapshot records ${file.bytes}`);
    const actual = sha256(readFileSync(absolute));
    if (actual !== file.sha256) throw new Error(`${file.path} does not match the frozen snapshot (sha256 ${actual})`);
  }
  const checksum = snapshotChecksum(manifest.files);
  if (checksum !== manifest.snapshot_sha256) throw new Error(`the manifest's file list does not match its snapshot checksum (${checksum})`);
}

export function readSnapshot(options: SnapshotOptions = {}): Snapshot {
  const root = options.root ?? WORKSPACE_ROOT;
  const manifestPath = options.manifest ?? SNAPSHOT_MANIFEST;
  const manifest = JSON.parse(readFileSync(join(root, manifestPath), 'utf8')) as SnapshotManifest;
  verifyManifest(root, manifest);
  const recorded = new Map(manifest.files.map(file => [file.path, file.sha256]));

  const subjects = new Map(
    (JSON.parse(readFileSync(join(root, options.subjectIndex ?? SNAPSHOT_SUBJECT_INDEX), 'utf8')) as { kept: SubjectPageEntry[] }).kept.map(entry => [entry.file, entry])
  );

  const entries: SnapshotEntry[] = [];
  const seen = new Set<string>();
  for (const dump of options.dumps ?? SNAPSHOT_DUMPS) {
    if (!recorded.has(dump.path)) throw new Error(`${dump.path} is not in the frozen snapshot (${manifestPath})`);
    for (const doc of documentsFromDump(readFileSync(join(root, dump.path), 'utf8'))) {
      const subject = subjects.get(doc.file);
      const meta = SNAPSHOT_DOCUMENTS[doc.file] ?? (subject ? subjectPageMeta(subject) : undefined);
      if (!meta) throw new Error(`no snapshot metadata for ${doc.file}`);
      const path = `${dump.files}/${doc.file}`;
      if (recorded.get(path) !== doc.sha256) throw new Error(`${path} in the dump is not the frozen version`);
      if (seen.has(path)) throw new Error(`${path} appears twice in the dumps`);
      seen.add(path);
      entries.push({
        id: meta.id,
        file: doc.file,
        path,
        absolutePath: join(root, path),
        sha256: doc.sha256,
        mimeType: mimeTypeOf(doc.file),
        meta,
        parsed: doc.parsed,
        pageCount: doc.parsed.pageCount,
        ocrPages: doc.parsed.ocrPages,
        ocrTranscriptions: doc.ocrTranscriptions
      });
    }
  }
  for (const entry of entries) {
    if (entry.meta.languageVersionOf && !entries.some(other => other.file === entry.meta.languageVersionOf)) {
      throw new Error(`${entry.file} names ${entry.meta.languageVersionOf} as its other language version, which is not in the snapshot`);
    }
  }
  return { frozen: manifest.frozen, checksum: manifest.snapshot_sha256, manifestPath, entries };
}
