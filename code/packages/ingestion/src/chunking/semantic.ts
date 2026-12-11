import type { Chunk } from '@rag/shared';
import { appendRange, finishDraft, newDraft, wordStartAtOrBefore, type ChunkContext } from './draft.ts';
import { rangeText, type TokenRange, type Unit } from './units.ts';

// Semantic chunking (architecture.md, Section 5.4): the sentences of the document are embedded by
// an injected function (the e5 adapter in the real pass, a fake in tests) and a boundary is drawn
// where the cosine distance between consecutive sentences exceeds a percentile of all distances.
// A heading always starts a new group. A group longer than the cap is split at its largest inner
// distance until every part fits; a single sentence longer than the cap is cut at word starts.

export type EmbedSentences = (sentences: string[]) => Promise<number[][]>;

interface Sentence extends TokenRange {
  unit: Unit;
  text: string;
  section: string;
}

export async function chunkSemantic(units: readonly Unit[], ctx: ChunkContext, embedSentences: EmbedSentences, percentile: number): Promise<Chunk[]> {
  const sentences: Sentence[] = [];
  for (const unit of units) {
    if (unit.block.type === 'heading') continue;
    const section = unit.headingPath.join('\n');
    for (const range of unit.sentences) sentences.push({ unit, ...range, text: rangeText(unit, range), section });
  }
  if (sentences.length === 0) return [];

  const vectors = await embedSentences(sentences.map(sentence => sentence.text));
  if (vectors.length !== sentences.length) throw new Error(`embedSentences returned ${vectors.length} vectors for ${sentences.length} sentences`);

  // distances[i] lies between sentence i and i + 1; a section change is an unconditional boundary
  const distances = sentences.slice(1).map((sentence, i) =>
    sentence.section === sentences[i]!.section ? cosineDistance(vectors[i]!, vectors[i + 1]!) : Number.POSITIVE_INFINITY
  );
  const finite = distances.filter(Number.isFinite);
  const threshold = finite.length > 0 ? percentileOf(finite, percentile) : Number.POSITIVE_INFINITY;

  const chunks: Chunk[] = [];
  const emit = (from: number, to: number) => {
    const draft = newDraft(sentences[from]!.unit.headingPath);
    for (let i = from; i < to; i++) appendRange(draft, sentences[i]!.unit, sentences[i]!.start, sentences[i]!.end);
    chunks.push(finishDraft(ctx, draft, chunks.length));
  };
  const emitCut = (sentence: Sentence, room: number) => {
    let at = sentence.start;
    while (at < sentence.end) {
      let cut = Math.min(sentence.end, at + room);
      if (cut < sentence.end) {
        const word = wordStartAtOrBefore(ctx, sentence.unit, cut, at);
        if (word > at) cut = word;
      }
      const draft = newDraft(sentence.unit.headingPath);
      appendRange(draft, sentence.unit, at, cut);
      chunks.push(finishDraft(ctx, draft, chunks.length));
      at = cut;
    }
  };
  const fit = (from: number, to: number): void => {
    let tokens = 0;
    for (let i = from; i < to; i++) tokens += sentences[i]!.end - sentences[i]!.start;
    const room = Math.max(1, ctx.config.size - ctx.reserve - ctx.headingTokens(sentences[from]!.unit.headingPath));
    if (tokens <= room) return emit(from, to);
    if (to - from === 1) return emitCut(sentences[from]!, room);
    let split = from;
    for (let i = from + 1; i < to - 1; i++) if (distances[i]! > distances[split]!) split = i;
    fit(from, split + 1);
    fit(split + 1, to);
  };

  let from = 0;
  for (let i = 0; i < distances.length; i++) {
    if (distances[i]! > threshold) {
      fit(from, i + 1);
      from = i + 1;
    }
  }
  fit(from, sentences.length);
  return chunks;
}

export function cosineDistance(a: readonly number[], b: readonly number[]): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i]! * (b[i] ?? 0);
    normA += a[i]! * a[i]!;
    normB += (b[i] ?? 0) * (b[i] ?? 0);
  }
  if (normA === 0 || normB === 0) return 1;
  return 1 - dot / Math.sqrt(normA * normB);
}

// Nearest-rank percentile
export function percentileOf(values: readonly number[], percentile: number): number {
  const sorted = [...values].sort((x, y) => x - y);
  const rank = Math.ceil((percentile / 100) * sorted.length);
  return sorted[Math.min(sorted.length - 1, Math.max(0, rank - 1))]!;
}
