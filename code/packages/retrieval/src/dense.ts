import type { Language, RetrievalFilters } from '@rag/shared';

// The dense branch (architecture.md, Sections 6.1 and 6.2): cosine search over the vector table of
// the active embedding configuration, with the filters applied in the query, so that each search
// returns N chunks that satisfy them. The search itself is a function of the db package (pgvector);
// it is injected here so that the retrieval logic is tested without a database.

export interface DenseHit {
  chunkId: string;
  // Cosine similarity, 1 - cosine distance
  similarity: number;
}

export interface DenseSearchOptions {
  n: number;
  filters: RetrievalFilters;
}

export interface DenseSearcher {
  search(vector: readonly number[], options: DenseSearchOptions): Promise<DenseHit[]>;
}

export const CORPUS_LANGUAGES: readonly Language[] = ['hu', 'en'];

// The query runs once per corpus language with the same query vector, so that the best chunks of
// each language compete on similarity even when one language holds most of the corpus. The
// per-language lists are merged by similarity and the merged list is cut to N, so the dense branch
// passes as many candidates to the fusion as the BM25 branch (student's decision, 24 Oct 2026); a
// language filter of the request, when one is given, leaves only that language.
export async function searchDensePerLanguage(
  searcher: DenseSearcher,
  vector: readonly number[],
  options: DenseSearchOptions & { languages?: readonly Language[] }
): Promise<{ hits: DenseHit[]; perLanguage: Partial<Record<Language, number>>; merged: number }> {
  const languages = options.filters.language ? [options.filters.language] : (options.languages ?? CORPUS_LANGUAGES);
  const lists = await Promise.all(languages.map(language => searcher.search(vector, { n: options.n, filters: { ...options.filters, language } })));
  const perLanguage: Partial<Record<Language, number>> = {};
  languages.forEach((language, i) => (perLanguage[language] = lists[i]!.length));
  const best = new Map<string, DenseHit>();
  for (const hit of lists.flat()) {
    const known = best.get(hit.chunkId);
    if (!known || hit.similarity > known.similarity) best.set(hit.chunkId, hit);
  }
  const merged = [...best.values()].sort((x, y) => y.similarity - x.similarity || (x.chunkId < y.chunkId ? -1 : x.chunkId > y.chunkId ? 1 : 0));
  return { hits: merged.slice(0, options.n), perLanguage, merged: merged.length };
}
