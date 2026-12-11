import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { ParsedDocumentSchema, type ParsedDocument } from '@rag/shared';

// The data volume (architecture.md, Sections 3.4 and 11): the original file of every document
// version and its parsed blocks under documents/<version id>/, and the BM25 index files under
// bm25/. Every stage after registration or parsing reads the blocks from here, so a frozen
// document is never parsed twice. Paths stored on DocumentVersion.filePath are relative to FILES_DIR.

export const DOCUMENTS_DIR = 'documents';
export const BM25_DIR = 'bm25';
export const BLOCKS_FILE = 'blocks.json';

const EXTENSION_BY_MIME: Readonly<Record<string, string>> = {
  'application/pdf': 'pdf',
  'text/html': 'html',
  'application/xhtml+xml': 'html',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx'
};

export function extensionOf(mimeType: string): string {
  const type = mimeType.split(';')[0]?.trim().toLowerCase() ?? '';
  return EXTENSION_BY_MIME[type] ?? 'bin';
}

// The directory of a version, relative to FILES_DIR. Relative paths are stored on the version row
// and the volume is shared between platforms, so they always use forward slashes.
export function versionDirectory(versionId: string): string {
  if (!/^[\w-]+$/u.test(versionId)) throw new Error(`version id "${versionId}" cannot name a directory`);
  return posix.join(DOCUMENTS_DIR, versionId);
}

export function originalRelativePath(versionId: string, mimeType: string): string {
  return posix.join(versionDirectory(versionId), `original.${extensionOf(mimeType)}`);
}

export function blocksRelativePath(versionId: string): string {
  return posix.join(versionDirectory(versionId), BLOCKS_FILE);
}

export function bm25Directory(filesDir: string): string {
  return join(filesDir, BM25_DIR);
}

export function writeOriginal(filesDir: string, versionId: string, mimeType: string, bytes: Uint8Array): string {
  const relative = originalRelativePath(versionId, mimeType);
  const absolute = join(filesDir, relative);
  mkdirSync(join(filesDir, versionDirectory(versionId)), { recursive: true });
  writeFileSync(absolute, bytes);
  return relative;
}

export function readOriginal(filesDir: string, filePath: string): Uint8Array {
  return new Uint8Array(readFileSync(join(filesDir, filePath)));
}

export function writeBlocks(filesDir: string, versionId: string, parsed: ParsedDocument): string {
  const relative = blocksRelativePath(versionId);
  mkdirSync(join(filesDir, versionDirectory(versionId)), { recursive: true });
  writeFileSync(join(filesDir, relative), JSON.stringify(ParsedDocumentSchema.parse(parsed)));
  return relative;
}

export function hasBlocks(filesDir: string, versionId: string): boolean {
  return existsSync(join(filesDir, blocksRelativePath(versionId)));
}

export function readBlocks(filesDir: string, versionId: string): ParsedDocument {
  const path = join(filesDir, blocksRelativePath(versionId));
  if (!existsSync(path)) throw new Error(`no parsed blocks for document version ${versionId} on the data volume (${path})`);
  return ParsedDocumentSchema.parse(JSON.parse(readFileSync(path, 'utf8')));
}

// FILES_DIR is the one setting the pipeline cannot run without; the message names it
export function requireFilesDir(value: string | undefined): string {
  if (!value) throw new Error('FILES_DIR is not set: the data volume holds the original files, the parsed blocks and the BM25 index files (code/.env in development, /data/files in the container)');
  mkdirSync(value, { recursive: true });
  return value;
}
