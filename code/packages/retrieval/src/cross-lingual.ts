import type { Language } from '@rag/shared';
import { assembleContext } from './context.ts';
import { reciprocalRankFusion } from './fusion.ts';
import { retrieve, type RankedCandidate, type RetrievalConfiguration, type RetrievalDependencies, type RetrievalRequest } from './retrieve.ts';
import { branchRequest, withoutExpired, type ContextRetrieval, type ContextRetrievalOptions } from './retrieve-context.ts';

// The cross-lingual query of the chat (architecture.md, Section 6.1): a production addition, not a
// factor of the comparison. The question is translated into the other corpus language, both queries
// are retrieved with the active configuration, each in its own language (so BM25 stems the
// translation with the stemmer of its language), and the two ranked lists are fused by reciprocal
// rank fusion with the k of the configuration. Context assembly then runs once on the fused list,
// with the language preference the caller passes. The evidence gate keeps reading the trace of the
// question itself, so its calibrated scale and its refusals are unchanged. In the chat a failed or
// empty translation leaves the retrieval of the question alone, and the trace records the error.
// The evaluation harness reaches this function in the translation contrast of docs/evaluation-method.md,
// section 3 (evaluate run --cross-lingual): it passes the chat's context rule, reads the error from
// the trace, retries the question and fails the run when the translation still fails, so the
// question's own retrieval is never scored as a run with the translation on.

export const otherLanguage = (language: Language): Language => (language === 'hu' ? 'en' : 'hu');

// Translates a question; null when no translation is available
export type QueryTranslator = (query: string, from: Language, to: Language) => Promise<string | null>;

export interface CrossLingualTrace {
  // The translated query, null when the translation failed or was empty
  query: string | null;
  language: Language;
  // The best cosine similarity of the translated query, recorded beside the gate's score
  bestSimilarity: number | null;
  error: string | null;
  translateMs: number;
  // The translation was of a rewrite that the trace must not keep (Section 6.1)
  withheld?: boolean;
  // Why reranking of the translated query fell back to its fused order; absent when it ran or was off
  rerankFallback?: string;
}

export interface CrossLingualRetrieval extends ContextRetrieval {
  crossLingual: CrossLingualTrace;
}

// Fuses the ranked lists of the question and of its translation; ranks and scores of the question's
// own list are kept where the chunk is in it
export function fuseCrossLingual(own: readonly RankedCandidate[], translated: readonly RankedCandidate[], k: number): RankedCandidate[] {
  const byId = new Map<string, RankedCandidate>();
  for (const candidate of [...translated, ...own]) byId.set(candidate.chunkId, candidate);
  return reciprocalRankFusion([own, translated], k).map(hit => ({ ...byId.get(hit.chunkId)!, fusedScore: hit.score }));
}

export async function retrieveContextCrossLingual(
  request: RetrievalRequest,
  config: RetrievalConfiguration,
  deps: RetrievalDependencies,
  options: ContextRetrievalOptions & { translate: QueryTranslator; now?: () => number }
): Promise<CrossLingualRetrieval> {
  const now = options.now ?? (() => performance.now());
  const target = otherLanguage(request.language);
  const trace: CrossLingualTrace = { query: null, language: target, bestSimilarity: null, error: null, translateMs: 0 };

  const translatedRetrieval = async () => {
    const started = now();
    try {
      const translated = (await options.translate(request.query, request.language, target))?.trim() ?? '';
      trace.translateMs = now() - started;
      if (!translated || translated.toLowerCase() === request.query.trim().toLowerCase()) return null;
      trace.query = translated;
      return await retrieve(branchRequest({ ...request, query: translated, language: target }, options), config, deps);
    } catch (error) {
      trace.translateMs = now() - started;
      trace.error = error instanceof Error ? error.message : String(error);
      trace.query = null;
      return null;
    }
  };

  const [own, translated] = await Promise.all([retrieve(branchRequest(request, options), config, deps), translatedRetrieval()]);
  trace.bestSimilarity = translated?.trace.bestSimilarity ?? null;
  if (translated?.trace.rerankFallback !== undefined) trace.rerankFallback = translated.trace.rerankFallback;
  const ranked = translated ? fuseCrossLingual(own.ranked, translated.ranked, config.rrfK) : own.ranked;
  const chunks = withoutExpired(await options.loadChunks(ranked.map(candidate => candidate.chunkId)), request.filters?.date, options);
  const context = assembleContext(chunks, { budget: options.budget, language: request.language, ...(options.languagePreference && { languagePreference: options.languagePreference }) });
  const ownTrace = { ...own.trace, filters: request.filters ?? {}, ...(options.validity === 'current_or_upcoming' && { validity: 'current_or_upcoming' as const }) };
  return { ranked, context, trace: { ...ownTrace, crossLingual: trace }, crossLingual: trace };
}
