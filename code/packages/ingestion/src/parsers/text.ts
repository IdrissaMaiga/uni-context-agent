import { tidyText, type Block, type ParsedDocument } from '@rag/shared';
import { markdownToBlocks } from './markdown.ts';

// Plain text and Markdown (architecture.md, Section 5.2): a text an administrator pasted or a TXT
// or MD file. Markdown goes through the block rules of the OCR path; plain text becomes one
// paragraph per run of lines between blank lines. Neither has pages.

export type TextFlavour = 'plain' | 'markdown';

// Valid UTF-8 without NUL bytes: the only text the parsers accept, so a binary file declared as
// text is refused instead of being read as noise
export function isUtf8Text(bytes: Uint8Array): boolean {
  if (bytes.includes(0)) return false;
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return true;
  } catch {
    return false;
  }
}

export function decodeText(bytes: Uint8Array): string {
  return new TextDecoder('utf-8').decode(bytes).replace(/^﻿/u, '');
}

export function plainTextToBlocks(text: string): Block[] {
  return text
    .replace(/\r\n?/gu, '\n')
    .split(/\n\s*\n/u)
    .map(paragraph => tidyText(paragraph.replace(/\s*\n\s*/gu, ' ')))
    .filter(paragraph => paragraph.length > 0)
    .map(paragraph => ({ type: 'paragraph' as const, text: paragraph, page: null }));
}

export function parseText(bytes: Uint8Array, flavour: TextFlavour): ParsedDocument {
  const text = decodeText(bytes);
  const blocks = flavour === 'markdown' ? markdownToBlocks(text, null) : plainTextToBlocks(text);
  return { blocks, pageCount: null, ocrPages: [], warnings: [] };
}
