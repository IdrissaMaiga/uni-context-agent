// The content signature of an upload (architecture.md, Sections 5.2 and 9): the rule of the
// author's parsers (packages/ingestion/src/parsers, detectFormat), repeated here because the web
// application does not load the parsers. No import of the web framework, so the worker's test can
// hold it to detectFormat over the same bytes.

// The formats of an uploaded file; a TXT or MD file is stored under its own extension, and both
// are the format `text` of the parsers
export const UPLOAD_FORMATS = ['pdf', 'docx', 'xlsx', 'html', 'txt', 'md'] as const;
export type UploadFormat = (typeof UPLOAD_FORMATS)[number];
// The formats the content signature names, as the parsers name them
export type SignatureFormat = 'pdf' | 'docx' | 'xlsx' | 'html' | 'text';
export const TEXT_MIME_TYPES = ['text/plain', 'text/markdown'] as const;
export const signatureOf = (format: UploadFormat): SignatureFormat => (format === 'txt' || format === 'md' ? 'text' : format);

// Valid UTF-8 without NUL bytes
export function isUtf8Text(bytes: Uint8Array): boolean {
  if (bytes.includes(0)) return false;
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return true;
  } catch {
    return false;
  }
}

const startsWith = (bytes: Uint8Array, signature: readonly number[]) => signature.every((byte, i) => bytes[i] === byte);
const containsAscii = (bytes: Uint8Array, text: string) => Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).includes(text, 0, 'latin1');

// The format the content signature names, or null
export function signatureFormat(bytes: Uint8Array, mimeType = ''): SignatureFormat | null {
  const head = Buffer.from(bytes.subarray(0, 1024)).toString('latin1');
  if (head.includes('%PDF-')) return 'pdf';
  if (startsWith(bytes, [0x50, 0x4b, 0x03, 0x04])) {
    if (containsAscii(bytes, 'word/document.xml')) return 'docx';
    if (containsAscii(bytes, 'xl/workbook.xml')) return 'xlsx';
    return null;
  }
  const mime = mimeType.split(';')[0]?.trim().toLowerCase() ?? '';
  if (mime === 'text/html' || mime === 'application/xhtml+xml') return 'html';
  const markup = head.replace(/^\xEF\xBB\xBF/u, '').replace(/^\s*<\?xml[^>]*>/iu, '');
  if (/^\s*(<!--[\s\S]*?-->\s*)*(<!doctype html|<html|<head|<body)/iu.test(markup)) return 'html';
  // Text has no signature: only declared text that decodes as UTF-8 cleanly
  if ((TEXT_MIME_TYPES as readonly string[]).includes(mime) && bytes.byteLength > 0 && isUtf8Text(bytes)) return 'text';
  return null;
}
