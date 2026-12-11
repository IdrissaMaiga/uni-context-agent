import type { ParsedDocument } from '@rag/shared';
import type { OcrAdapter } from '@rag/models';
import { parseDocx } from './docx.ts';
import { parseHtml } from './html.ts';
import { parsePdf } from './pdf.ts';
import { parseXlsx } from './xlsx.ts';
import { isUtf8Text, parseText } from './text.ts';
import { curriculumRecords } from './curriculum.ts';

export { parseDocx } from './docx.ts';
export { parseHtml } from './html.ts';
export { parsePdf } from './pdf.ts';
export { parseXlsx } from './xlsx.ts';
export { markdownToBlocks } from './markdown.ts';
export { isUtf8Text, parseText, plainTextToBlocks } from './text.ts';
export { curriculumRecords, isCurriculumHeader } from './curriculum.ts';

export type DocumentFormat = 'pdf' | 'html' | 'docx' | 'xlsx' | 'text';

// The MIME types of a text source (a pasted text, a TXT or an MD file)
export const TEXT_MIME_TYPES = ['text/plain', 'text/markdown'] as const;

export class UnsupportedFormatError extends Error {}

export interface ParseOptions {
  // MIME type from the response or the upload, used together with the content signature
  mimeType?: string;
  ocr?: OcrAdapter;
  // Rewrites the subject rows of curriculum tables as records with their column names
  // (curriculum.ts). Off by default, so the blocks of earlier parses and dumps are reproduced.
  curriculumRecords?: boolean;
}

const startsWith = (bytes: Uint8Array, signature: number[]) => signature.every((byte, i) => bytes[i] === byte);
const containsAscii = (bytes: Uint8Array, text: string) => Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).includes(text, 0, 'latin1');

// The content signature decides; the MIME type only breaks ties (architecture.md, Section 9)
export function detectFormat(bytes: Uint8Array, mimeType = ''): DocumentFormat | null {
  const head = Buffer.from(bytes.subarray(0, 1024)).toString('latin1');
  if (head.includes('%PDF-')) return 'pdf';

  if (startsWith(bytes, [0x50, 0x4b, 0x03, 0x04])) {
    if (containsAscii(bytes, 'word/document.xml')) return 'docx';
    if (containsAscii(bytes, 'xl/workbook.xml')) return 'xlsx';
    return null;
  }

  const mime = mimeType.split(';')[0]?.trim().toLowerCase() ?? '';
  if (mime === 'text/html' || mime === 'application/xhtml+xml') return 'html';
  // The head is decoded as Latin-1, so a UTF-8 byte-order mark appears as the characters EF BB BF
  const markup = head.replace(/^\xEF\xBB\xBF/, '').replace(/^\s*<\?xml[^>]*>/i, '');
  if (/^\s*(<!--[\s\S]*?-->\s*)*(<!doctype html|<html|<head|<body)/i.test(markup)) return 'html';
  // Text has no signature: it is accepted only when declared as text and decoded as UTF-8 cleanly
  if ((TEXT_MIME_TYPES as readonly string[]).includes(mime) && bytes.byteLength > 0 && isUtf8Text(bytes)) return 'text';
  return null;
}

// HTML is decoded with the charset from the MIME type, a byte-order mark or a meta tag.
// Older Hungarian pages still use ISO-8859-2 or windows-1250.
export function decodeHtml(bytes: Uint8Array, mimeType = ''): string {
  if (startsWith(bytes, [0xef, 0xbb, 0xbf])) return new TextDecoder('utf-8').decode(bytes.subarray(3));
  const fromMime = /charset=["']?([\w-]+)/i.exec(mimeType)?.[1];
  const head = Buffer.from(bytes.subarray(0, 4096)).toString('latin1');
  const fromMeta = /<meta[^>]+charset=["']?([\w-]+)/i.exec(head)?.[1];
  const charset = (fromMime ?? fromMeta ?? 'utf-8').toLowerCase();
  try {
    return new TextDecoder(charset).decode(bytes);
  } catch {
    return new TextDecoder('utf-8').decode(bytes);
  }
}

export async function parseDocument(bytes: Uint8Array, options: ParseOptions = {}): Promise<ParsedDocument> {
  const parsed = await parseByFormat(bytes, options);
  return options.curriculumRecords ? { ...parsed, blocks: curriculumRecords(parsed.blocks) } : parsed;
}

async function parseByFormat(bytes: Uint8Array, options: ParseOptions): Promise<ParsedDocument> {
  const format = detectFormat(bytes, options.mimeType);
  switch (format) {
    case 'pdf':
      return parsePdf(bytes, options.ocr ? { ocr: options.ocr } : {});
    case 'html':
      return parseHtml(decodeHtml(bytes, options.mimeType));
    case 'docx':
      return parseDocx(bytes);
    case 'xlsx':
      return parseXlsx(bytes);
    case 'text':
      return parseText(bytes, options.mimeType?.toLowerCase().includes('markdown') ? 'markdown' : 'plain');
    default:
      throw new UnsupportedFormatError(`Unsupported content (MIME type "${options.mimeType ?? 'unknown'}"): expected PDF, HTML, DOCX, XLSX, plain text or Markdown`);
  }
}
