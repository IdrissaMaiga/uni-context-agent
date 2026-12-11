import { blockText, type Block } from './blocks.ts';
import { normaliseText } from './normalise.ts';

// The normalised text of a document version (architecture.md, Sections 4.1 and 10.1): the
// normalised text of every block, joined by one space in block order. Chunk body offsets, the hit
// rule of the evaluation and the near-duplicate rule of context assembly all address this one
// string, so it is defined here once and nowhere else.
const BLOCK_SEPARATOR = ' ';

export function normalisedBlockTexts(blocks: readonly Block[]): string[] {
  return blocks.map(block => normaliseText(blockText(block)));
}

export function normalisedDocumentText(blocks: readonly Block[]): string {
  return normalisedBlockTexts(blocks).join(BLOCK_SEPARATOR);
}

// The start offset of every block in the normalised document text, from the normalised block texts
export function blockOffsets(texts: readonly string[]): number[] {
  const offsets: number[] = [];
  let offset = 0;
  for (const text of texts) {
    offsets.push(offset);
    offset += text.length + BLOCK_SEPARATOR.length;
  }
  return offsets;
}
