import type { Chunk } from '@rag/shared';
import { appendRange, finishDraft, newDraft, type ChunkContext } from './draft.ts';
import type { Unit } from './units.ts';

// Fixed-size chunking (architecture.md, Section 5.4): the document is one stream of tokens over
// all blocks, headings included, and chunks are cut at token positions, which may fall inside a
// sentence. A cut is moved back to the last word start so that no word is split; the next chunk
// starts `config.overlap` tokens before the cut, again at a word start. The cap includes the
// heading path in force at the chunk's first token and the passage-prefix reserve.

interface StreamToken {
  unit: Unit;
  token: number;
}

export function chunkFixed(units: readonly Unit[], ctx: ChunkContext): Chunk[] {
  const { size, overlap } = ctx.config;
  const stream: StreamToken[] = [];
  for (const unit of units) for (let token = 0; token < unit.pieces.length; token++) stream.push({ unit, token });
  const total = stream.length;
  const isWordStart = (i: number) => {
    const at = stream[i];
    return !at || at.token === 0 || ctx.tokeniser.isWordStart(at.unit.pieces, at.token);
  };

  const chunks: Chunk[] = [];
  let start = 0;
  while (start < total) {
    const path = stream[start]!.unit.headingPath;
    const room = Math.max(1, size - ctx.reserve - ctx.headingTokens(path));
    let end = Math.min(total, start + room);
    if (end < total) {
      let word = end;
      while (word > start && !isWordStart(word)) word--;
      if (word > start) end = word;
    }
    const draft = newDraft(path);
    for (let i = start; i < end; i++) appendRange(draft, stream[i]!.unit, stream[i]!.token, stream[i]!.token + 1);
    chunks.push(finishDraft(ctx, draft, chunks.length));
    if (end >= total) break;
    let next = Math.max(start + 1, end - overlap);
    while (next < end && !isWordStart(next)) next++;
    start = next;
  }
  return chunks;
}
