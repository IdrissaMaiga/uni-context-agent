import { ChunkFilterRecordSchema, matchesFilters, type ChunkFilterRecord, type Language, type RetrievalFilters } from '@rag/shared';
import { z } from 'zod';
import { tokenise } from './tokenise.ts';

// Okapi BM25 (architecture.md, Section 5.6): k1 = 1.2, b = 0.75, one inverted index per chunk
// configuration over both languages. The index carries a filter record per chunk, so the filters
// of a request are applied while scoring and the top N holds only chunks that satisfy them.

export const BM25_K1 = 1.2;
export const BM25_B = 0.75;
export const DEFAULT_TOP_N = 30;

export interface IndexableChunk {
  chunkId: string;
  language: Language;
  // The text the embedder also reads: heading path and body (chunkEmbeddingText)
  text: string;
  filters: ChunkFilterRecord;
}

const IndexedChunkSchema = z.object({
  id: z.string().min(1),
  language: z.enum(['hu', 'en']),
  length: z.number().int().nonnegative(),
  filters: ChunkFilterRecordSchema
});

// Postings are flat arrays [chunk index, term frequency, chunk index, term frequency, ...]
export const Bm25IndexSchema = z.object({
  format: z.literal('bm25-index'),
  version: z.literal(1),
  chunkConfiguration: z.string().min(1),
  generation: z.number().int().nonnegative(),
  k1: z.number().positive(),
  b: z.number().min(0).max(1),
  chunks: z.array(IndexedChunkSchema),
  averageLength: z.number().nonnegative(),
  postings: z.record(z.string(), z.array(z.number().int().nonnegative()))
});
export type Bm25Index = z.infer<typeof Bm25IndexSchema>;

export interface BuildOptions {
  chunkConfiguration: string;
  generation: number;
  k1?: number;
  b?: number;
}

export function buildBm25Index(chunks: readonly IndexableChunk[], options: BuildOptions): Bm25Index {
  const postings = new Map<string, number[]>();
  const indexed: Bm25Index['chunks'] = [];
  let totalLength = 0;

  chunks.forEach((chunk, index) => {
    const counts = new Map<string, number>();
    const tokens = tokenise(chunk.text, chunk.language);
    for (const token of tokens) counts.set(token.term, (counts.get(token.term) ?? 0) + 1);
    for (const [term, count] of counts) {
      let list = postings.get(term);
      if (!list) postings.set(term, (list = []));
      list.push(index, count);
    }
    indexed.push({ id: chunk.chunkId, language: chunk.language, length: tokens.length, filters: ChunkFilterRecordSchema.parse(chunk.filters) });
    totalLength += tokens.length;
  });

  return {
    format: 'bm25-index',
    version: 1,
    chunkConfiguration: options.chunkConfiguration,
    generation: options.generation,
    k1: options.k1 ?? BM25_K1,
    b: options.b ?? BM25_B,
    chunks: indexed,
    averageLength: indexed.length > 0 ? totalLength / indexed.length : 0,
    postings: Object.fromEntries(postings)
  };
}

// The weight of an identifier extracted from the question against a term of the tokenised query
export const EXACT_TERM_BOOST = 2;

export interface SearchOptions {
  // The language of the question selects the stemmer (Section 6.1)
  language: Language;
  n?: number;
  filters?: RetrievalFilters;
  // Identifiers extracted from the question, matched exactly beside the tokenised query
  exactTerms?: readonly string[];
}

export interface Bm25Hit {
  chunkId: string;
  score: number;
}

// Inverse document frequency with the usual floor at zero: ln(1 + (N - df + 0.5) / (df + 0.5))
export function idf(documents: number, documentFrequency: number): number {
  return Math.log(1 + (documents - documentFrequency + 0.5) / (documentFrequency + 0.5));
}

export function searchBm25(index: Bm25Index, query: string, options: SearchOptions): Bm25Hit[] {
  const n = options.n ?? DEFAULT_TOP_N;
  const filters = options.filters ?? {};
  // Each term with its weight: an identifier extracted from the question counts EXACT_TERM_BOOST
  // times, also when the tokenised query holds it already (Section 6.1)
  const queryTerms = new Map<string, number>(tokenise(query, options.language).map(token => [token.term, 1]));
  for (const term of options.exactTerms ?? []) queryTerms.set(term.toLowerCase(), EXACT_TERM_BOOST);
  const documents = index.chunks.length;
  if (documents === 0 || queryTerms.size === 0) return [];

  // Filter decisions are made once per chunk, while its first posting is scored
  const admitted: Array<boolean | undefined> = new Array<boolean | undefined>(documents);
  const scores = new Map<number, number>();
  for (const [term, weight] of queryTerms) {
    const list = index.postings[term];
    if (!list) continue;
    const termIdf = idf(documents, list.length / 2);
    for (let i = 0; i < list.length; i += 2) {
      const chunkIndex = list[i]!;
      const frequency = list[i + 1]!;
      const chunk = index.chunks[chunkIndex]!;
      const pass = (admitted[chunkIndex] ??= matchesFilters(chunk.filters, filters));
      if (!pass) continue;
      const lengthNorm = 1 - index.b + (index.b * chunk.length) / (index.averageLength || 1);
      const termScore = termIdf * ((frequency * (index.k1 + 1)) / (frequency + index.k1 * lengthNorm));
      scores.set(chunkIndex, (scores.get(chunkIndex) ?? 0) + weight * termScore);
    }
  }

  return [...scores.entries()]
    .sort((x, y) => y[1] - x[1] || x[0] - y[0])
    .slice(0, n)
    .map(([chunkIndex, score]) => ({ chunkId: index.chunks[chunkIndex]!.id, score }));
}
