import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { BODY_LIMITS } from '../request-limits.ts';
import { signatureFormat, signatureOf, type UploadFormat } from './signature.ts';
import type { StoredUpload } from './store.ts';

// Uploads of the admin pages (architecture.md, Sections 5.1 and 9): a public file an administrator
// uploads as an upload source or as a new version of a document. It is checked for type, content
// signature and size before anything is written, and stored on the data volume outside the web
// root, under documents/<version id>/original.<ext> as the fetcher stores its versions, so the
// worker's parse stage finds it.
//
// The content signature is the rule of the author's parsers (packages/ingestion/src/parsers,
// detectFormat), repeated here because the web application does not load the parsers: %PDF- in the
// first kilobyte, a ZIP archive holding word/document.xml or xl/workbook.xml, or HTML markup or an
// HTML MIME type; a TXT or MD file, which has no signature, must decode as UTF-8 without a NUL
// byte. A test of the worker checks this function against detectFormat on the same
// files, and the parse stage applies detectFormat itself, so a file that slipped through still
// fails its parse and is never served.

export { UPLOAD_FORMATS, signatureFormat, type SignatureFormat, type UploadFormat } from './signature.ts';
// The largest file the admin pages accept: the body cap the request proxy applies to the upload
// path (request-limits.ts), which stays below the reverse proxy's own cap; the multipart envelope
// takes a few hundred bytes of it
export const MAX_UPLOAD_BYTES = BODY_LIMITS.upload;
export const uploadLimitLabel = (bytes: number = MAX_UPLOAD_BYTES) => (bytes >= 1024 * 1024 ? `${Math.round((bytes / (1024 * 1024)) * 10) / 10} MB` : `${Math.round(bytes / 1024)} kB`);

export const MIME_OF: Readonly<Record<UploadFormat, string>> = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  html: 'text/html',
  txt: 'text/plain; charset=utf-8',
  md: 'text/markdown; charset=utf-8'
};

const EXTENSIONS: Readonly<Record<string, UploadFormat>> = { pdf: 'pdf', docx: 'docx', xlsx: 'xlsx', html: 'html', htm: 'html', txt: 'txt', md: 'md', markdown: 'md' };

export const ACCEPTED_TYPES_LABEL = 'PDF, DOCX, XLSX, HTML, TXT and MD';

// The format the file claims by its name or its declared type, or null when it claims none of the six
export function declaredFormat(fileName: string | null, mimeType: string): UploadFormat | null {
  const extension = fileName?.split('.').pop()?.toLowerCase() ?? '';
  if (EXTENSIONS[extension]) return EXTENSIONS[extension]!;
  const mime = mimeType.split(';')[0]?.trim().toLowerCase() ?? '';
  if (mime === 'text/plain') return 'txt';
  if (mime === 'text/markdown') return 'md';
  return (Object.entries(MIME_OF).find(([, value]) => value === mime)?.[0] as UploadFormat | undefined) ?? (mime === 'application/xhtml+xml' ? 'html' : null);
}

export type UploadCheck = { ok: true; format: UploadFormat; mimeType: string } | { ok: false; reason: 'empty' | 'too_large' | 'type' | 'signature' | 'mismatch'; detail: string };

export function checkUpload(bytes: Uint8Array, fileName: string | null, declaredType: string, maxBytes: number = MAX_UPLOAD_BYTES): UploadCheck {
  if (bytes.byteLength === 0) return { ok: false, reason: 'empty', detail: 'The file is empty.' };
  if (bytes.byteLength > maxBytes) return { ok: false, reason: 'too_large', detail: `The file has ${bytes.byteLength} bytes; at most ${maxBytes} are accepted.` };
  const declared = declaredFormat(fileName, declaredType);
  if (!declared) return { ok: false, reason: 'type', detail: `Only ${ACCEPTED_TYPES_LABEL} files are accepted.` };
  const expected = signatureOf(declared);
  // A text file is checked as the text it claims to be, whatever type the browser declared for it
  const found = signatureFormat(bytes, expected === 'text' ? MIME_OF[declared] : declaredType);
  if (!found) return { ok: false, reason: 'signature', detail: expected === 'text' ? `The content of the file is not ${declared.toUpperCase()} text (it is not UTF-8 text without NUL bytes).` : `The content of the file is not a ${declared.toUpperCase()} document (its signature does not match).` };
  if (found !== expected) return { ok: false, reason: 'mismatch', detail: `The file is named or declared as ${declared.toUpperCase()} but its content is ${found.toUpperCase()}.` };
  if (expected === 'text') return { ok: true, format: declared, mimeType: MIME_OF[declared] };
  const charset = /charset=["']?([\w.:-]+)/iu.exec(declaredType)?.[1]?.toLowerCase();
  return { ok: true, format: declared, mimeType: declared === 'html' && charset ? `${MIME_OF.html}; charset=${charset}` : MIME_OF[declared] };
}

// Writes a checked file under a new version id on the data volume; the path is relative to FILES_DIR
export function storeUpload(filesDir: string, bytes: Uint8Array, check: { format: UploadFormat; mimeType: string }, fileName: string | null): StoredUpload {
  const versionId = randomUUID();
  const directory = posix.join('documents', versionId);
  const filePath = posix.join(directory, `original.${check.format}`);
  mkdirSync(join(filesDir, directory), { recursive: true });
  writeFileSync(join(filesDir, filePath), bytes);
  return { versionId, filePath, mimeType: check.mimeType, contentHash: createHash('sha256').update(bytes).digest('hex'), bytes: bytes.byteLength, format: check.format, fileName: fileName?.slice(0, 200) ?? null };
}

// A text an administrator pasted (Section 4.1), stored as a TXT or MD file under a new version id,
// as an upload is, so the parse stage reads it like any other version
export function storeText(filesDir: string, text: string, format: 'txt' | 'md'): StoredUpload {
  const bytes = new TextEncoder().encode(text.replace(/\r\n?/gu, '\n'));
  return storeUpload(filesDir, bytes, { format, mimeType: MIME_OF[format] }, null);
}
