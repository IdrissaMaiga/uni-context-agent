import { blockOffsets, blockText, normalisedBlockTexts, normaliseText, type Block, type ParsedDocument } from '@rag/shared';
import { sentenceStarts } from './sentences.ts';
import type { Tokeniser, TokenSpan } from './tokeniser.ts';

// The document as the chunkers read it: every block tokenised once, with its heading path, its
// section number, its sentence boundaries as token ranges and its place in the normalised text of
// the document version (architecture.md, Sections 4.1 and 10.1). All strategies work on these units.

export interface TokenRange {
  // Piece indices, end exclusive
  start: number;
  end: number;
}

export interface Unit {
  index: number;
  block: Block;
  text: string;
  pieces: string[];
  spans: TokenSpan[];
  normalisedStart: number;
  normalisedText: string;
  // The path in force for this block; a heading's own path includes it
  headingPath: string[];
  sectionNumber: string | null;
  page: number | null;
  // Sentences of a paragraph or list item; a table row is one unit of its own
  sentences: TokenRange[];
}

export function buildUnits(parsed: ParsedDocument, tokeniser: Tokeniser): Unit[] {
  const texts = normalisedBlockTexts(parsed.blocks);
  const offsets = blockOffsets(texts);
  const stack: Array<{ level: number; text: string }> = [];
  return parsed.blocks.map((block, index) => {
    if (block.type === 'heading') {
      while (stack.length > 0 && stack[stack.length - 1]!.level >= block.level) stack.pop();
      stack.push({ level: block.level, text: block.text });
    }
    const headingPath = stack.map(heading => heading.text);
    const text = blockText(block);
    const { pieces, spans } = tokeniser.tokenise(text);
    const sentences =
      block.type === 'paragraph' || block.type === 'list_item'
        ? sentenceRanges(text, spans)
        : block.type === 'heading' || pieces.length === 0
          ? []
          : [{ start: 0, end: pieces.length }];
    return {
      index,
      block,
      text,
      pieces,
      spans,
      normalisedStart: offsets[index]!,
      normalisedText: texts[index]!,
      headingPath,
      sectionNumber: sectionNumberOf(headingPath),
      page: block.page,
      sentences
    };
  });
}

function sentenceRanges(text: string, spans: readonly TokenSpan[]): TokenRange[] {
  if (spans.length === 0) return [];
  const ranges: TokenRange[] = [];
  let tokenStart = 0;
  let j = 0;
  for (const charStart of sentenceStarts(text).slice(1)) {
    while (j < spans.length && spans[j]!.start < charStart) j++;
    if (j > tokenStart && j < spans.length) {
      ranges.push({ start: tokenStart, end: j });
      tokenStart = j;
    }
  }
  if (tokenStart < spans.length) ranges.push({ start: tokenStart, end: spans.length });
  return ranges;
}

const PARAGRAPH_SIGN = /^(\d+)\.?\s*§/u;
const PARAGRAPH_SIGN_FIRST = /^§\s*(\d+)/u;
const DECIMAL = /^(\d+(?:\.\d+)+)\.?(?=\s|$)/u;

// The section number of a heading path: a regulation paragraph ("45. §") or a decimal heading
// ("2.1"), taken from the deepest heading that carries one (Section 5.3)
export function sectionNumberOf(headingPath: readonly string[]): string | null {
  for (let i = headingPath.length - 1; i >= 0; i--) {
    const heading = headingPath[i]!;
    const paragraph = PARAGRAPH_SIGN.exec(heading) ?? PARAGRAPH_SIGN_FIRST.exec(heading);
    if (paragraph) return `${paragraph[1]}. §`;
    const decimal = DECIMAL.exec(heading);
    if (decimal) return decimal[1]!;
  }
  return null;
}

// The text of a token range of a unit
export function rangeText(unit: Unit, range: TokenRange): string {
  return unit.text.slice(unit.spans[range.start]!.start, unit.spans[range.end - 1]!.end);
}

// Offsets in the normalised document text of a character position of a unit's text. The prefix is
// normalised like the block itself, so collapsed whitespace and case changes are accounted for; a
// sentinel keeps a trailing space of a start prefix from being trimmed away.
const SENTINEL = 'x';

export function normalisedStartOf(unit: Unit, char: number): number {
  return unit.normalisedStart + normaliseText(unit.text.slice(0, char) + SENTINEL).length - 1;
}

export function normalisedEndOf(unit: Unit, char: number): number {
  return unit.normalisedStart + normaliseText(unit.text.slice(0, char)).length;
}
