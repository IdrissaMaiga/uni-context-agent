import { createHash } from 'node:crypto';
import { blockText, type ParsedDocument } from '@rag/shared';

// One line of the block dump (architecture.md, Section 10.1): the address of every block
// of a document version, so ground-truth sentences can be located before annotation starts.
export interface DumpRecord {
  document: string;
  sha256: string;
  block: number;
  type: string;
  level?: number;
  page: number | null;
  ocr: boolean;
  text: string;
}

export function dumpBlocks(document: string, bytes: Uint8Array, parsed: ParsedDocument): DumpRecord[] {
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const ocrPages = new Set(parsed.ocrPages);
  return parsed.blocks.map((block, index) => ({
    document,
    sha256,
    block: index + 1,
    type: block.type,
    ...(block.type === 'heading' && { level: block.level }),
    page: block.page,
    ocr: block.page !== null && ocrPages.has(block.page),
    text: blockText(block)
  }));
}
