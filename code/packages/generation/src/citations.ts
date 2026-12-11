import type { ContextBlock } from '@rag/retrieval';
import type { SourceEntry } from './events.ts';

// Citations (architecture.md, Sections 7.2 and 7.3). A statement from a context block cites the
// block by its number in square brackets, "[2]", also written "[1, 3]" or "[1][3]"; a statement from
// a Neptun tool result carries the fixed marker "[Neptun]". Cited numbers are mapped to the blocks
// of the context the request had; a number that names no block is invalid.

export const NEPTUN_MARKER = '[Neptun]';

export interface ParsedCitations {
  // Every block number the answer cites, in order of first appearance
  numbers: number[];
  neptun: boolean;
}

export function parseCitations(text: string): ParsedCitations {
  const numbers: number[] = [];
  for (const match of text.matchAll(/\[(\s*\d+\s*(?:[,;]\s*\d+\s*)*)\]/gu)) {
    for (const part of match[1]!.split(/[,;]/u)) {
      const value = Number(part.trim());
      if (!numbers.includes(value)) numbers.push(value);
    }
  }
  return { numbers, neptun: /\[\s*Neptun\s*\]/iu.test(text) };
}

// The denormalised copy of a block that the sources panel and the message row keep (Section 4.2)
export function sourceEntry(block: ContextBlock): SourceEntry {
  return {
    citation: block.citation,
    chunkId: block.chunkId,
    documentId: block.documentId,
    documentVersionId: block.documentVersionId,
    title: block.title,
    headingPath: block.headingPath,
    sectionNumber: block.sectionNumber,
    page: block.page,
    url: block.url,
    validFrom: block.validFrom,
    validTo: block.validTo,
    text: block.text
  };
}

export interface MappedCitations {
  cited: SourceEntry[];
  invalid: number[];
}

export function mapCitations(numbers: readonly number[], blocks: readonly ContextBlock[]): MappedCitations {
  const byNumber = new Map(blocks.map(block => [block.citation, block]));
  const cited: SourceEntry[] = [];
  const invalid: number[] = [];
  for (const number of numbers) {
    const block = byNumber.get(number);
    if (block) cited.push(sourceEntry(block));
    else invalid.push(number);
  }
  return { cited, invalid };
}
