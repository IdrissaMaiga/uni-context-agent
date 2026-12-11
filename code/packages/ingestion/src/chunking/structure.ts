import type { Chunk } from '@rag/shared';
import { appendRange, capacity, finishDraft, isEmpty, newDraft, wordStartAtOrAfter, wordStartAtOrBefore, type ChunkContext, type Draft, type Segment } from './draft.ts';
import type { Unit } from './units.ts';

// Structure-aware chunking, the baseline (architecture.md, Section 5.4): blocks are appended under
// their heading path until the cap would be exceeded; the chunk then closes at the last sentence
// boundary and the next one starts with an overlap of `config.overlap` tokens, cut at a word start.
// A heading closes the chunk, so a chunk never spans two heading paths. A table row is never split,
// and a chunk that continues a table carries the table's header row (in the text, outside the body
// span). A sentence longer than an empty chunk is cut at word starts, as the fixed strategy would.

export function chunkByStructure(units: readonly Unit[], ctx: ChunkContext): Chunk[] {
  const { overlap } = ctx.config;
  const chunks: Chunk[] = [];
  let draft: Draft | null = null;
  // The chunk just closed by the cap within the section: the source of the overlap
  let previous: Draft | null = null;
  // The table header in force within the section
  let header: Unit | null = null;

  const close = (byCap: boolean) => {
    if (draft && !isEmpty(draft)) {
      chunks.push(finishDraft(ctx, draft, chunks.length));
      previous = byCap ? draft : null;
    }
    draft = null;
  };

  // A new chunk in the section, with the overlap taken from the previous one when that leaves room
  // for what is about to be appended
  const open = (unit: Unit, needed: number): Draft => {
    const next = newDraft(unit.headingPath);
    if (previous && overlap > 0) addOverlap(ctx, next, previous, Math.min(overlap, capacity(ctx, next) - needed));
    previous = null;
    return next;
  };

  for (const unit of units) {
    const type = unit.block.type;
    if (type === 'heading') {
      close(false);
      previous = null;
      header = null;
      continue;
    }
    if (unit.pieces.length === 0) continue;

    if (type === 'table_header' || type === 'table_row') {
      const tokens = unit.pieces.length;
      if (type === 'table_header') header = unit;
      if (draft && capacity(ctx, draft) < tokens) close(true);
      if (!draft) {
        const carried: Segment | null = type === 'table_row' && header ? { unit: header, start: 0, end: header.pieces.length } : null;
        draft = newDraft(unit.headingPath, carried);
        previous = null;
      }
      appendRange(draft, unit, 0, tokens);
      continue;
    }

    for (const sentence of unit.sentences) {
      const tokens = sentence.end - sentence.start;
      if (draft && capacity(ctx, draft) >= tokens) {
        appendRange(draft, unit, sentence.start, sentence.end);
        continue;
      }
      if (draft && !isEmpty(draft)) close(true);
      draft ??= open(unit, tokens);
      if (capacity(ctx, draft) >= tokens) {
        appendRange(draft, unit, sentence.start, sentence.end);
        continue;
      }
      // Longer than an empty chunk: cut at word starts
      let at = sentence.start;
      while (at < sentence.end) {
        const room = Math.max(1, capacity(ctx, draft));
        let cut = Math.min(sentence.end, at + room);
        if (cut < sentence.end) {
          const word = wordStartAtOrBefore(ctx, unit, cut, at);
          if (word > at) cut = word;
        }
        appendRange(draft, unit, at, cut);
        at = cut;
        if (at < sentence.end) {
          close(true);
          draft = open(unit, Math.min(room, sentence.end - at));
        }
      }
    }
  }
  close(false);
  return chunks;
}

// Copies the last `tokens` tokens of `previous` into `draft`: whole trailing segments, then the
// tail of the next one from a word start. A table row is taken whole or not at all.
function addOverlap(ctx: ChunkContext, draft: Draft, previous: Draft, tokens: number): void {
  const taken: Segment[] = [];
  let remaining = tokens;
  for (let i = previous.segments.length - 1; i >= 0 && remaining > 0; i--) {
    const segment = previous.segments[i]!;
    const length = segment.end - segment.start;
    if (length <= remaining) {
      taken.unshift({ ...segment });
      remaining -= length;
      continue;
    }
    const isRow = segment.unit.block.type === 'table_row' || segment.unit.block.type === 'table_header';
    if (!isRow) {
      const start = wordStartAtOrAfter(ctx, segment.unit, segment.end - remaining, segment.end);
      if (start < segment.end) taken.unshift({ unit: segment.unit, start, end: segment.end });
    }
    break;
  }
  for (const segment of taken) appendRange(draft, segment.unit, segment.start, segment.end);
}
