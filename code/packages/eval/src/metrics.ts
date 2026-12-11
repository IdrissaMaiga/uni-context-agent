import type { Span } from './questions.ts';

// The hit rule and the retrieval metrics (architecture.md, Sections 10.1 and 10.3). A marked unit
// counts as retrieved when its span is covered by the union of the body spans of the retrieved
// chunks of its document version; the union matters because the fixed-size levels may cut inside a
// sentence. Per-question recall is 1 when one complete group is retrieved, and otherwise the best
// share of the required units of one group.

export interface RetrievedChunk {
  chunkId: string;
  // Document version key, the SHA-256 the question set uses
  document: string;
  bodyStart: number;
  bodyEnd: number;
}

// True when the characters between two chunk bodies are all blank, so the two spans join. A cut
// without overlap leaves the space between two words outside both bodies.
export type GapIsBlank = (document: string, from: number, to: number) => boolean;

const NO_GAPS: GapIsBlank = () => false;

// The union of the body spans per document, as sorted disjoint intervals
export function coveredIntervals(chunks: readonly RetrievedChunk[], gapIsBlank: GapIsBlank = NO_GAPS): Map<string, Array<[number, number]>> {
  const byDocument = new Map<string, Array<[number, number]>>();
  for (const chunk of chunks) {
    if (chunk.bodyEnd <= chunk.bodyStart) continue;
    const list = byDocument.get(chunk.document) ?? [];
    list.push([chunk.bodyStart, chunk.bodyEnd]);
    byDocument.set(chunk.document, list);
  }
  for (const [document, list] of byDocument) {
    list.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
    const merged: Array<[number, number]> = [];
    for (const [start, end] of list) {
      const last = merged[merged.length - 1];
      if (last && (start <= last[1] || gapIsBlank(document, last[1], start))) last[1] = Math.max(last[1], end);
      else merged.push([start, end]);
    }
    byDocument.set(document, merged);
  }
  return byDocument;
}

export function isCovered(span: Span, intervals: ReadonlyMap<string, ReadonlyArray<readonly [number, number]>>): boolean {
  return (intervals.get(span.document) ?? []).some(([start, end]) => start <= span.start && span.end <= end);
}

export function questionRecall(spanGroups: readonly (readonly Span[])[], chunks: readonly RetrievedChunk[], gapIsBlank?: GapIsBlank): number {
  if (spanGroups.length === 0) return 0;
  const intervals = coveredIntervals(chunks, gapIsBlank);
  return Math.max(...spanGroups.map(group => group.filter(span => isCovered(span, intervals)).length / group.length));
}

// The indices of the groups whose units are all covered: the complete answers in the chunks
export function completeGroups(spanGroups: readonly (readonly Span[])[], chunks: readonly RetrievedChunk[], gapIsBlank?: GapIsBlank): number[] {
  const intervals = coveredIntervals(chunks, gapIsBlank);
  return spanGroups.flatMap((group, i) => (group.every(span => isCovered(span, intervals)) ? [i] : []));
}

export function recallAtK(spanGroups: readonly (readonly Span[])[], ranked: readonly RetrievedChunk[], k: number, gapIsBlank?: GapIsBlank): number {
  return questionRecall(spanGroups, ranked.slice(0, k), gapIsBlank);
}

// Recall after each rank of the list: the curve the rank-based metrics read
export function recallCurve(spanGroups: readonly (readonly Span[])[], ranked: readonly RetrievedChunk[], depth: number, gapIsBlank?: GapIsBlank): number[] {
  return Array.from({ length: Math.min(depth, ranked.length) }, (_, i) => questionRecall(spanGroups, ranked.slice(0, i + 1), gapIsBlank));
}

// Reciprocal of the first rank at which the retrieved chunks hold a complete answer (recall 1), and 0
// when the first `depth` chunks never do. The evaluation cuts at MRR_K, so that the depth does not
// differ between methods whose lists differ in length (a hybrid list holds up to 2N candidates)
export function reciprocalRank(spanGroups: readonly (readonly Span[])[], ranked: readonly RetrievedChunk[], gapIsBlank?: GapIsBlank, depth: number = ranked.length): number {
  const curve = recallCurve(spanGroups, ranked, depth, gapIsBlank);
  const first = curve.findIndex(recall => recall >= 1);
  return first === -1 ? 0 : 1 / (first + 1);
}

// nDCG@k with the gain of a rank equal to the recall it adds; the ideal list holds the whole answer
// at rank 1, so the ideal DCG is 1 and the score is 1 only when the first chunk answers alone
export function ndcgAtK(spanGroups: readonly (readonly Span[])[], ranked: readonly RetrievedChunk[], k: number, gapIsBlank?: GapIsBlank): number {
  const curve = recallCurve(spanGroups, ranked, k, gapIsBlank);
  return curve.reduce((dcg, recall, i) => dcg + (recall - (i > 0 ? curve[i - 1]! : 0)) / Math.log2(i + 2), 0);
}

export const NDCG_K = 10;
export const MRR_K = 10;

export interface QuestionMetrics {
  'recall@1': number;
  'recall@3': number;
  'recall@5': number;
  'recall@10': number;
  // MRR cut at rank 10; runs recorded before the cut carry "mrr" over the whole list instead
  'mrr@10': number;
  'ndcg@10': number;
  'recall@budget': number;
}
export type MetricName = keyof QuestionMetrics;
export const METRIC_NAMES: readonly MetricName[] = ['recall@1', 'recall@3', 'recall@5', 'recall@10', 'mrr@10', 'ndcg@10', 'recall@budget'];

// All metrics of one answerable question: the ranked list for the rank metrics, the list the
// production context assembler returned for Recall@budget
export function questionMetrics(
  spanGroups: readonly (readonly Span[])[],
  ranked: readonly RetrievedChunk[],
  context: readonly RetrievedChunk[],
  gapIsBlank?: GapIsBlank
): QuestionMetrics {
  return {
    'recall@1': recallAtK(spanGroups, ranked, 1, gapIsBlank),
    'recall@3': recallAtK(spanGroups, ranked, 3, gapIsBlank),
    'recall@5': recallAtK(spanGroups, ranked, 5, gapIsBlank),
    'recall@10': recallAtK(spanGroups, ranked, 10, gapIsBlank),
    'mrr@10': reciprocalRank(spanGroups, ranked, gapIsBlank, MRR_K),
    'ndcg@10': ndcgAtK(spanGroups, ranked, NDCG_K, gapIsBlank),
    'recall@budget': questionRecall(spanGroups, context, gapIsBlank)
  };
}

export function mean(values: readonly number[]): number {
  return values.length === 0 ? Number.NaN : values.reduce((sum, x) => sum + x, 0) / values.length;
}
