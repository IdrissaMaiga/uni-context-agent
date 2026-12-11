import { join } from 'node:path';
import { createDenseSearcher, loadChunkTexts, loadServedContextChunks, type Db } from '@rag/db';
import { createQueryTranslator, type RetrievedContext, type RetrieveRequest } from '@rag/generation';
import { backendOfEndpoint, createEmbedderFromSettings, createRerankAdapter, INTERACTIVE_MODEL_LIMITS, type Generator } from '@rag/models';
import { assertCalibrated, readIndexFile, retrieveContext, retrieveContextCrossLingual, type EvidenceThresholds, type RetrievalConfiguration, type RetrievalDependencies } from '@rag/retrieval';
import type { Language } from '@rag/shared';
import { rerankTokeniser, type RerankTokeniserSource } from '../rerank-tokeniser.ts';

// The retrieval module of the chat, built from the active configuration (architecture.md, Sections
// 4.3 and 6): the BM25 index file of the named generation, the embedder and the dense search of the
// active embedding configuration, and the reranker when reranking is on. It refuses to serve, with
// the reason, while a part is missing: no active configuration, an uncalibrated evidence threshold
// (Section 4.3), no index generation built yet, or no key for OpenRouter. A built service is kept
// until the active configuration changes: its key is built from every field of the active row and
// of the configurations it names. The query embedding and the reranker run with the limits of a
// call a student waits for (one retry, 20 s), and the pinned XLM-R tokeniser cuts each chunk to the
// reranker's document limit, as in the evaluation (Section 6.3); while it cannot be loaded, the
// reranker reads whole chunks and the load is tried again later (lib/rerank-tokeniser.ts), and it
// is not loaded at all while reranking is off. The translation of the cross-lingual
// query goes through the payload guard while the student has a Neptun link (Section 7.7).

export type RetrievalService =
  | {
      ready: true;
      thresholds: EvidenceThresholds;
      retrieve(request: RetrieveRequest): Promise<RetrievedContext>;
    }
  | { ready: false; reason: string };

export interface RetrievalEnv {
  FILES_DIR?: string | undefined;
  OPENROUTER_API_KEY?: string | undefined;
}

// Additions of the chat to the retrieval of the active configuration (architecture.md, Sections 6.1
// and 6.5). The harness of Section 10 measures the "context" language rule and the cross-lingual
// path with the same functions of @rag/retrieval (assembleContext and retrieveContextCrossLingual);
// the admission of upcoming documents is the chat's alone, since the harness dates every question
// to the snapshot. Each is on in the chat and has a switch:
// - crossLingual: the question is translated into the other corpus language with the generator and
//   the two ranked lists are fused, for the question languages in crossLingualFrom: English only by
//   default (CHAT_CROSS_LINGUAL=en), both with CHAT_CROSS_LINGUAL=both, none with off; off whenever no
//   generator is given. Hungarian holds nearly every answer of the corpus, so for a Hungarian
//   question the English list only took context places from the Hungarian chunks (docs/probes);
// - upcomingDocuments: a document whose validity window has not begun yet, such as the calendar of
//   the next semester, is admitted; expired documents stay out (CHAT_UPCOMING_DOCUMENTS=off);
// - languagePreference "context": a language version displaces its other-language version only once
//   it is in the context, not from anywhere in the ranked list (CHAT_LANGUAGE_PREFERENCE=ranked_list).
export interface ChatRetrievalOptions {
  crossLingual: boolean;
  crossLingualFrom: Language[];
  upcomingDocuments: boolean;
  languagePreference: 'ranked_list' | 'context';
}

export const SINGLE_QUERY: ChatRetrievalOptions = { crossLingual: false, crossLingualFrom: [], upcomingDocuments: false, languagePreference: 'ranked_list' };

export function chatRetrievalOptions(env: Record<string, string | undefined> = process.env): ChatRetrievalOptions {
  return {
    crossLingual: env.CHAT_CROSS_LINGUAL !== 'off',
    crossLingualFrom: env.CHAT_CROSS_LINGUAL === 'off' ? [] : env.CHAT_CROSS_LINGUAL === 'both' ? ['hu', 'en'] : ['en'],
    upcomingDocuments: env.CHAT_UPCOMING_DOCUMENTS !== 'off',
    languagePreference: env.CHAT_LANGUAGE_PREFERENCE === 'ranked_list' ? 'ranked_list' : 'context'
  };
}

// The BM25 index files live on the data volume beside the original files (Section 11)
export function bm25Directory(filesDir: string): string {
  return join(filesDir, 'bm25');
}

const notReady = (reason: string): RetrievalService => ({ ready: false, reason });

let cached: { key: string; generation: number; service: RetrievalService } | undefined;

// The key of a built service: every field of the active row and of its configurations, with the
// dates as ISO strings, so that any change of the active configuration builds the service again
export function configurationKey(active: unknown): string {
  return JSON.stringify(active, (_key, value: unknown) => (value instanceof Date ? value.toISOString() : typeof value === 'bigint' ? value.toString() : value));
}

// The BM25 generation the cached service has loaded, for the health report (Section 11); null
// while no service is built
export function loadedBm25Generation(): number | null {
  return cached?.generation ?? null;
}

export async function retrievalService(
  db: Db,
  env: RetrievalEnv,
  options: ChatRetrievalOptions & { generator?: Generator | null; rerankTokeniser?: RerankTokeniserSource } = SINGLE_QUERY
): Promise<RetrievalService> {
  const active = await db.activeConfiguration.findUnique({
    where: { id: 1 },
    include: { chunkConfiguration: true, embeddingConfiguration: true, rerankerConfiguration: true }
  });
  if (!active) return notReady('No active configuration exists. Run the seed of the database package.');

  const generator = options.crossLingual && options.generator ? options.generator : null;
  const key = [
    configurationKey(active),
    generator ? JSON.stringify(generator.description) : 'single',
    options.crossLingualFrom.join(','),
    options.upcomingDocuments,
    options.languagePreference,
    env.FILES_DIR ?? '',
    env.OPENROUTER_API_KEY ? 'key' : 'no-key'
  ].join('|');
  if (cached?.key === key && cached.service.ready) return cached.service;

  const embedding = active.embeddingConfiguration;
  const reranker = active.rerankingEnabled ? active.rerankerConfiguration : null;
  const thresholds: EvidenceThresholds = { cosine: embedding.threshold, rerank: reranker?.threshold ?? null };
  try {
    assertCalibrated(thresholds, active.rerankingEnabled);
  } catch (error) {
    return notReady(`${(error as Error).message}. The thresholds are calibrated on the development set (week 11).`);
  }
  if (active.rerankingEnabled && !reranker) return notReady('Reranking is on but no reranker configuration is active.');
  if (active.bm25Generation < 1) return notReady('No BM25 index generation has been built for the active chunk configuration.');
  if (!env.FILES_DIR) return notReady('FILES_DIR is not set, so the BM25 index files cannot be found.');
  const needsKey = backendOfEndpoint(embedding.endpoint) === 'openrouter' || (reranker !== null && backendOfEndpoint(reranker.endpoint) === 'openrouter');
  if (needsKey && !env.OPENROUTER_API_KEY) return notReady('OPENROUTER_API_KEY is not set, and the query must be embedded on every request.');

  let bm25;
  try {
    bm25 = readIndexFile(bm25Directory(env.FILES_DIR), active.chunkConfiguration.name, active.bm25Generation);
  } catch (error) {
    return notReady((error as Error).message);
  }
  // The tokeniser of the reranker, asked for only while reranking is on; while it cannot be loaded
  // the service is built without it and takes it up once a later load succeeds
  const tokenisers = reranker ? (options.rerankTokeniser ?? rerankTokeniser()) : null;
  const tokeniser = tokenisers ? await tokenisers.wait() : undefined;

  const embedder = createEmbedderFromSettings(
    {
      name: embedding.name,
      model: embedding.model,
      endpoint: embedding.endpoint,
      provider: embedding.provider,
      dimensions: embedding.dimensions,
      passagePrefix: embedding.passagePrefix,
      queryPrefix: embedding.queryPrefix,
      maxInputTokens: embedding.maxInputTokens
    },
    { apiKey: env.OPENROUTER_API_KEY, ...INTERACTIVE_MODEL_LIMITS }
  );
  const config: RetrievalConfiguration = {
    method: active.retrievalMethod,
    candidates: active.candidates,
    rrfK: active.rrfK,
    reranking: reranker ? { depth: reranker.depth, maxDocumentTokens: reranker.maxDocumentTokens } : false
  };
  const deps: RetrievalDependencies = {
    bm25,
    embedQuery: (text: string) => embedder.embedQuery(text),
    dense: createDenseSearcher(db, { embeddingConfiguration: embedding.name, chunkConfigurationId: active.chunkConfigurationId, dimensions: embedding.dimensions }),
    ...(reranker && {
      reranker: createRerankAdapter(
        { name: reranker.name, model: reranker.model, endpoint: reranker.endpoint, provider: reranker.provider },
        { apiKey: env.OPENROUTER_API_KEY, ...INTERACTIVE_MODEL_LIMITS }
      ),
      chunkTexts: (ids: readonly string[]) => loadChunkTexts(db, ids)
    })
  };
  // The dependencies of a request, with the tokeniser once it is loaded
  const requestDeps = (): RetrievalDependencies => {
    const current = tokeniser ?? tokenisers?.loaded();
    return current ? { ...deps, rerankTokeniser: current } : deps;
  };

  const service: RetrievalService = {
    ready: true,
    thresholds,
    async retrieve(request) {
      const contextOptions = {
        loadChunks: (ids: readonly string[]) => loadServedContextChunks(db, ids),
        budget: active.contextTokenBudget,
        validity: options.upcomingDocuments ? ('current_or_upcoming' as const) : ('covering' as const),
        languagePreference: options.languagePreference
      };
      // The translator of this request: through the payload guard while the student has a link
      const { secrets, ...query } = request;
      const translate = generator && options.crossLingualFrom.includes(query.language) ? createQueryTranslator(generator, { ...(secrets && { secrets }) }) : null;
      const { context, trace } = translate
        ? await retrieveContextCrossLingual(query, config, requestDeps(), { ...contextOptions, translate })
        : await retrieveContext(query, config, requestDeps(), contextOptions);
      return { context, trace };
    }
  };
  cached = { key, generation: active.bm25Generation, service };
  return service;
}
