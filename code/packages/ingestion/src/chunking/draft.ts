import { HEADING_PATH_JOINER, type Chunk, type ChunkConfiguration } from '@rag/shared';
import type { Tokeniser } from './tokeniser.ts';
import { normalisedEndOf, normalisedStartOf, rangeText, sectionNumberOf, type TokenRange, type Unit } from './units.ts';

// A chunk under construction, shared by the three strategies: token ranges of units in document
// order, plus a carried table header that is part of the text but not of the body span
// (architecture.md, Section 5.4). The token count of a draft is the count of the text the embedder
// reads (heading path and body) plus the passage-prefix reserve.

export interface Segment extends TokenRange {
  unit: Unit;
}

export interface Draft {
  headingPath: string[];
  carried: Segment | null;
  segments: Segment[];
  bodyTokens: number;
}

export interface ChunkContext {
  config: ChunkConfiguration;
  tokeniser: Tokeniser;
  // Tokens reserved for the passage prefix and the special tokens the model adds
  reserve: number;
  headingTokens(path: readonly string[]): number;
}

export function createChunkContext(config: ChunkConfiguration, tokeniser: Tokeniser, reserve: number): ChunkContext {
  const cache = new Map<string, number>();
  return {
    config,
    tokeniser,
    reserve,
    headingTokens(path) {
      const joined = path.join(HEADING_PATH_JOINER);
      let count = cache.get(joined);
      if (count === undefined) {
        count = joined ? tokeniser.countTokens(joined) : 0;
        cache.set(joined, count);
      }
      return count;
    }
  };
}

export function newDraft(headingPath: readonly string[], carried: Segment | null = null): Draft {
  return { headingPath: [...headingPath], carried, segments: [], bodyTokens: 0 };
}

export function isEmpty(draft: Draft): boolean {
  return draft.segments.length === 0;
}

// Appends a token range; a range that continues the last segment of the same unit extends it
export function appendRange(draft: Draft, unit: Unit, start: number, end: number): void {
  if (end <= start) return;
  const last = draft.segments[draft.segments.length - 1];
  if (last && last.unit === unit && last.end === start) last.end = end;
  else draft.segments.push({ unit, start, end });
  draft.bodyTokens += end - start;
}

export function draftTokens(ctx: ChunkContext, draft: Draft): number {
  const carried = draft.carried ? draft.carried.end - draft.carried.start : 0;
  return ctx.reserve + ctx.headingTokens(draft.headingPath) + carried + draft.bodyTokens;
}

// Tokens the draft can still take under the cap
export function capacity(ctx: ChunkContext, draft: Draft): number {
  return ctx.config.size - draftTokens(ctx, draft);
}

// The smallest word start at or after `index`, at most `limit`
export function wordStartAtOrAfter(ctx: ChunkContext, unit: Unit, index: number, limit: number): number {
  let i = Math.max(0, index);
  while (i < limit && !ctx.tokeniser.isWordStart(unit.pieces, i)) i++;
  return Math.min(i, limit);
}

// The largest word start at or before `index` that is above `floor`; `floor` when there is none
export function wordStartAtOrBefore(ctx: ChunkContext, unit: Unit, index: number, floor: number): number {
  let i = Math.min(index, unit.pieces.length);
  while (i > floor && !(i < unit.pieces.length && ctx.tokeniser.isWordStart(unit.pieces, i))) i--;
  return i;
}

export function finishDraft(ctx: ChunkContext, draft: Draft, index: number): Chunk {
  const first = draft.segments[0];
  const last = draft.segments[draft.segments.length - 1];
  if (!first || !last) throw new Error('an empty draft cannot become a chunk');
  const parts = draft.carried ? [rangeText(draft.carried.unit, draft.carried)] : [];
  for (const segment of draft.segments) parts.push(rangeText(segment.unit, segment));
  return {
    index,
    text: parts.join('\n'),
    tokenCount: draftTokens(ctx, draft),
    headingPath: [...draft.headingPath],
    sectionNumber: sectionNumberOf(draft.headingPath),
    page: first.unit.page,
    bodyStart: normalisedStartOf(first.unit, first.unit.spans[first.start]!.start),
    bodyEnd: normalisedEndOf(last.unit, last.unit.spans[last.end - 1]!.end)
  };
}
