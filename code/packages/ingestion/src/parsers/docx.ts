import mammoth from 'mammoth';
import type { ParsedDocument } from '@rag/shared';
import { parseHtml } from './html.ts';

// DOCX: mammoth to HTML, then the HTML path (architecture.md, Section 5.2).
// Word heading styles become h1 to h4 through mammoth's default style map.
export async function parseDocx(bytes: Uint8Array): Promise<ParsedDocument> {
  const { value: html, messages } = await mammoth.convertToHtml({ buffer: Buffer.from(bytes) });
  const parsed = parseHtml(html, { fragment: true });
  const warnings = messages
    .filter(message => message.type === 'error' || message.type === 'warning')
    .map(message => `docx: ${message.message}`);
  return { ...parsed, warnings: [...parsed.warnings, ...warnings] };
}
