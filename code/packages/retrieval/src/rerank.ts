// The reranking step (architecture.md, Section 6.3). When reranking is on, the reranker scores the
// top candidates against the question and reorders them; the depth is a configuration field (10 by
// default, not N) and each chunk is cut to 256 tokens before it is sent. Candidates below the depth
// keep their fused order after the reranked ones. The reranker itself is an adapter of the models
// package (Qwen3-Reranker-8B through OpenRouter), injected here so that tests use a fake.

export interface Reranker {
  // One relevance score per document, in the order given
  rerank(query: string, documents: readonly string[], options?: { signal?: AbortSignal }): Promise<{ scores: number[]; servedBy?: string | null }>;
}

// The span of every token in a text; the pinned XLM-R tokeniser of the ingestion package fits
export interface SpanTokeniser {
  tokenise(text: string): { spans: ReadonlyArray<{ start: number; end: number }> };
}

export const DEFAULT_RERANK_DEPTH = 10;
export const DEFAULT_RERANK_MAX_TOKENS = 256;

// Cuts a text after its first `maxTokens` tokens, at the end of the last whole token
export function truncateToTokens(tokeniser: SpanTokeniser, text: string, maxTokens: number): string {
  const { spans } = tokeniser.tokenise(text);
  if (spans.length <= maxTokens) return text;
  return text.slice(0, spans[maxTokens - 1]!.end).trimEnd();
}

export interface RerankOptions {
  depth?: number;
  maxDocumentTokens?: number;
  // Without a tokeniser the documents are sent whole
  tokeniser?: SpanTokeniser;
  // The caller's cancellation, passed on to the reranker's request
  signal?: AbortSignal;
}

export interface RerankedHit<T> {
  item: T;
  // Null below the rerank depth
  rerankScore: number | null;
}

export async function rerankTop<T>(
  reranker: Reranker,
  query: string,
  ranked: readonly T[],
  textOf: (item: T) => string,
  options: RerankOptions = {}
): Promise<{ hits: Array<RerankedHit<T>>; servedBy: string | null }> {
  const depth = options.depth ?? DEFAULT_RERANK_DEPTH;
  const maxTokens = options.maxDocumentTokens ?? DEFAULT_RERANK_MAX_TOKENS;
  const head = ranked.slice(0, depth);
  const tail = ranked.slice(depth);
  const documents = head.map(item => {
    const text = textOf(item);
    return options.tokeniser ? truncateToTokens(options.tokeniser, text, maxTokens) : text;
  });
  const { scores, servedBy } = await (options.signal ? reranker.rerank(query, documents, { signal: options.signal }) : reranker.rerank(query, documents));
  if (scores.length !== head.length) throw new Error(`the reranker returned ${scores.length} scores for ${head.length} documents`);
  const reranked = head
    .map((item, i) => ({ item, rerankScore: scores[i]!, position: i }))
    // A stable order on equal scores: the fused rank decides
    .sort((x, y) => y.rerankScore - x.rerankScore || x.position - y.position)
    .map(({ item, rerankScore }) => ({ item, rerankScore }));
  return { hits: [...reranked, ...tail.map(item => ({ item, rerankScore: null }))], servedBy: servedBy ?? null };
}
