import type { Language, RetrievalFilters } from '@rag/shared';
import { DEFAULT_TOP_N, searchBm25, type Bm25Hit, type Bm25Index } from './bm25/index.ts';
import { searchDensePerLanguage, type DenseHit, type DenseSearcher } from './dense.ts';
import type { CrossLingualTrace } from './cross-lingual.ts';
import { DEFAULT_RRF_K, reciprocalRankFusion } from './fusion.ts';
import { DEFAULT_RERANK_DEPTH, DEFAULT_RERANK_MAX_TOKENS, rerankTop, type Reranker, type SpanTokeniser } from './rerank.ts';

// Candidate retrieval, fusion and reranking (architecture.md, Sections 6.2 and 6.3). The branches
// run in parallel and each returns at most N candidates that satisfy the filters. The method of the active
// configuration selects BM25 only, dense only or both; the dense branch runs even for BM25 only,
// because the evidence gate needs a score on a known scale (Section 6.4), and its list is then
// recorded for the gate but not ranked. The harness of Section 10 calls this same function.

export type RetrievalMethod = 'bm25' | 'dense' | 'hybrid';

export interface RetrievalConfiguration {
  method: RetrievalMethod;
  // N candidates per branch
  candidates: number;
  rrfK: number;
  reranking: false | { depth: number; maxDocumentTokens: number };
}

export const MVP_RETRIEVAL: RetrievalConfiguration = {
  method: 'hybrid',
  candidates: DEFAULT_TOP_N,
  rrfK: DEFAULT_RRF_K,
  reranking: false
};

export const DEFAULT_RERANKING = { depth: DEFAULT_RERANK_DEPTH, maxDocumentTokens: DEFAULT_RERANK_MAX_TOKENS } as const;

export interface RetrievalRequest {
  // The question, or the self-contained rewrite of a follow-up
  query: string;
  // Language of the question: selects the BM25 stemmer, never filters
  language: Language;
  filters?: RetrievalFilters;
  // Identifiers extracted from the question, matched exactly in the BM25 branch
  exactTerms?: readonly string[];
  // The request of the student: once it is cancelled the reranker is not called, or its call is
  // cut, and the cancellation ends the retrieval instead of falling back to the fused order
  signal?: AbortSignal;
}

export interface RetrievalDependencies {
  bm25?: Bm25Index;
  embedQuery?: (text: string) => Promise<number[]>;
  dense?: DenseSearcher;
  reranker?: Reranker;
  // Cuts each chunk to the reranker's token limit; the pinned XLM-R tokeniser
  rerankTokeniser?: SpanTokeniser;
  // The texts the reranker reads (heading path and body), by chunk id
  chunkTexts?: (chunkIds: readonly string[]) => Promise<ReadonlyMap<string, string>>;
  languages?: readonly Language[];
  now?: () => number;
}

export interface RankedCandidate {
  chunkId: string;
  // RRF score of the ranked lists
  fusedScore: number;
  bm25Rank: number | null;
  denseRank: number | null;
  similarity: number | null;
  rerankScore: number | null;
}

export interface RetrievalTrace {
  method: RetrievalMethod;
  rrfK: number;
  candidates: number;
  filters: RetrievalFilters;
  bm25: Bm25Hit[];
  dense: DenseHit[];
  // Dense list length per language before the merge; a list shorter than N is recorded (Section 4.1)
  densePerLanguage: Partial<Record<Language, number>>;
  // Distinct chunks of the merged per-language lists before the cut to N; the dense list itself holds
  // at most N
  denseMerged?: number;
  // The best cosine similarity of the dense branch, the score of the evidence gate without reranking
  bestSimilarity: number | null;
  reranked: boolean;
  rerankServedBy: string | null;
  bestRerankScore: number | null;
  timings: { bm25Ms: number; denseMs: number; rerankMs: number; totalMs: number };
  // The chat's cross-lingual query (cross-lingual.ts), absent when it did not run
  crossLingual?: CrossLingualTrace;
  // Why reranking fell back to the fused order; absent when it ran or was off
  rerankFallback?: string;
  // Set when the chat admitted documents whose validity window has not begun (retrieve-context.ts)
  validity?: 'current_or_upcoming';
  // The self-contained query a follow-up was rewritten into (Section 6.1); absent for a first
  // question, and withheld when the conversation window holds a personal turn
  rewrite?: { query: string | null; withheld: boolean; error: string | null };
}

export interface RetrievalResult {
  ranked: RankedCandidate[];
  trace: RetrievalTrace;
}

// An abort of the caller (not a timeout of the endpoint, which is a failure the fallback covers)
const isAbort = (error: unknown): boolean => error instanceof Error && error.name === 'AbortError';

export async function retrieve(request: RetrievalRequest, config: RetrievalConfiguration, deps: RetrievalDependencies): Promise<RetrievalResult> {
  const now = deps.now ?? (() => performance.now());
  const filters = request.filters ?? {};
  const useLexical = config.method !== 'dense';
  const useDense = config.method !== 'bm25';
  if (useLexical && !deps.bm25) throw new Error(`retrieval method ${config.method} needs a BM25 index`);
  const denseAvailable = Boolean(deps.dense && deps.embedQuery);
  if (useDense && !denseAvailable) throw new Error(`retrieval method ${config.method} needs a query embedder and a dense searcher`);
  if (config.reranking && !(deps.reranker && deps.chunkTexts)) throw new Error('reranking needs a reranker and the chunk texts');

  const started = now();
  const lexical = async () => {
    const t = now();
    const hits = useLexical
      ? searchBm25(deps.bm25!, request.query, { language: request.language, n: config.candidates, filters, ...(request.exactTerms && { exactTerms: request.exactTerms }) })
      : [];
    return { hits, ms: now() - t };
  };
  const dense = async () => {
    const t = now();
    if (!denseAvailable) return { hits: [] as DenseHit[], perLanguage: {}, merged: 0, ms: 0 };
    const vector = await deps.embedQuery!(request.query);
    const result = await searchDensePerLanguage(deps.dense!, vector, { n: config.candidates, filters, ...(deps.languages && { languages: deps.languages }) });
    return { ...result, ms: now() - t };
  };
  const [bm25, denseResult] = await Promise.all([lexical(), dense()]);

  const lists = [...(useLexical ? [bm25.hits] : []), ...(useDense ? [denseResult.hits] : [])];
  const fused = reciprocalRankFusion(lists, config.rrfK);
  const bm25Ranks = new Map(bm25.hits.map((hit, i) => [hit.chunkId, i + 1]));
  const denseRanks = new Map(denseResult.hits.map((hit, i) => [hit.chunkId, { rank: i + 1, similarity: hit.similarity }]));
  let ranked: RankedCandidate[] = fused.map(hit => ({
    chunkId: hit.chunkId,
    fusedScore: hit.score,
    bm25Rank: bm25Ranks.get(hit.chunkId) ?? null,
    denseRank: useDense ? (denseRanks.get(hit.chunkId)?.rank ?? null) : null,
    similarity: denseRanks.get(hit.chunkId)?.similarity ?? null,
    rerankScore: null
  }));

  let rerankMs = 0;
  let rerankServedBy: string | null = null;
  let rerankFallback: string | undefined;
  if (config.reranking && ranked.length > 0) {
    const t = now();
    // A failed reranker leaves the fused order and no rerank score, so the cosine gate decides;
    // the trace records the fallback (Section 3.5). A cancelled request is not a failure: it ends here.
    request.signal?.throwIfAborted();
    try {
      const head = ranked.slice(0, config.reranking.depth);
      const texts = await deps.chunkTexts!(head.map(candidate => candidate.chunkId));
      const { hits, servedBy } = await rerankTop(
        deps.reranker!,
        request.query,
        ranked,
        candidate => {
          const text = texts.get(candidate.chunkId);
          if (text === undefined) throw new Error(`no text for chunk ${candidate.chunkId}`);
          return text;
        },
        { depth: config.reranking.depth, maxDocumentTokens: config.reranking.maxDocumentTokens, ...(deps.rerankTokeniser && { tokeniser: deps.rerankTokeniser }), ...(request.signal && { signal: request.signal }) }
      );
      ranked = hits.map(({ item, rerankScore }) => ({ ...item, rerankScore }));
      rerankServedBy = servedBy;
    } catch (error) {
      if (request.signal?.aborted || isAbort(error)) throw error;
      rerankFallback = error instanceof Error ? error.message : String(error);
    }
    rerankMs = now() - t;
  }

  const rerankScores = ranked.flatMap(candidate => (candidate.rerankScore === null ? [] : [candidate.rerankScore]));
  return {
    ranked,
    trace: {
      method: config.method,
      rrfK: config.rrfK,
      candidates: config.candidates,
      filters,
      bm25: bm25.hits,
      dense: denseResult.hits,
      densePerLanguage: denseResult.perLanguage,
      denseMerged: denseResult.merged,
      bestSimilarity: denseResult.hits[0]?.similarity ?? null,
      reranked: Boolean(config.reranking),
      rerankServedBy,
      bestRerankScore: rerankScores.length > 0 ? Math.max(...rerankScores) : null,
      timings: { bm25Ms: bm25.ms, denseMs: denseResult.ms, rerankMs, totalMs: now() - started },
      ...(rerankFallback !== undefined && { rerankFallback })
    }
  };
}
