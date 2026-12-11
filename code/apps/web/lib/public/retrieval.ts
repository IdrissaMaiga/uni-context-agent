import { join } from 'node:path';
import { createDenseSearcher, loadChunkTexts, loadServedContextChunks, type Db } from '@rag/db';
import { backendOfEndpoint, createEmbedderFromSettings, createRerankAdapter, INTERACTIVE_MODEL_LIMITS } from '@rag/models';
import { assertCalibrated, evidenceGate, readIndexFile, retrieveContext, type EvidenceThresholds, type RetrievalConfiguration, type RetrievalDependencies } from '@rag/retrieval';
import type { ConfigurationInfo } from '@rag/shared';
import type { RetrievalEnv } from '../chat/retrieval.ts';
import { rerankTokeniser, type RerankTokeniserSource } from '../rerank-tokeniser.ts';
import type { PublicRetrieval, PublicRetriever, RetrieverState } from './types.ts';

// The retrieval of the public API (architecture.md, Section 6.6): the production retrieval
// function and context assembly (retrieveContext of @rag/retrieval) with the active configuration,
// built as the chat's retrieval service builds it (lib/chat/retrieval.ts) and refusing to serve
// for the same reasons. Two things differ, both by design: the caller's token budget replaces the
// budget of the active configuration, and the chat's cross-lingual query is not used, because it
// calls the generator and the API never generates. The evaluation measures this function with the
// same context rule as the chat ("context", Section 6.5), so the API's retrieval accuracy is the reported Recall@budget of the production configuration;
// like the evaluation, the reranker reads each chunk cut by the pinned XLM-R tokeniser (whole
// chunks while it cannot be loaded, lib/rerank-tokeniser.ts), and the
// query embedding and the reranker run with the limits of an interactive call (one retry, 20 s).
// Nothing of the chat is loaded at run time (the import above is a type only), so the generation
// package and the Neptun tools it carries are not in the API's module graph.

// The BM25 index files on the data volume, <FILES_DIR>/bm25 (Section 11), as bm25Directory of
// lib/chat/retrieval.ts and of the ingestion pipeline name them
const bm25Directory = (filesDir: string) => join(filesDir, 'bm25');

interface Built {
  key: string;
  state: Extract<RetrieverState, { ready: true }>;
  thresholds: EvidenceThresholds;
  config: RetrievalConfiguration;
  deps: RetrievalDependencies;
  // The tokeniser of the reranker, null while reranking is off
  tokenisers: RerankTokeniserSource | null;
}

function retrievalName(method: string, rrfK: number): string {
  return method === 'hybrid' ? `hybrid-rrf-k${rrfK}` : method;
}

// The BM25 generation the public API's retriever has loaded, for the health report (Section 11;
// audit round 2, item 20): the chat and the API each load the index, and the report reads both.
// Kept on globalThis so that the health route sees it whichever copy of this module it loads.
const loaded = globalThis as typeof globalThis & { ragPublicLoadedGeneration?: number | null };

export function publicLoadedBm25Generation(): number | null {
  return loaded.ragPublicLoadedGeneration ?? null;
}

export function createPublicRetriever(db: () => Db, env: () => RetrievalEnv, rerankTokenisers: () => RerankTokeniserSource = rerankTokeniser): PublicRetriever {
  let built: Built | undefined;

  async function build(): Promise<Built | { ready: false; reason: string }> {
    const active = await db().activeConfiguration.findUnique({
      where: { id: 1 },
      include: { chunkConfiguration: true, embeddingConfiguration: true, rerankerConfiguration: true }
    });
    if (!active) return { ready: false, reason: 'no active configuration exists.' };
    const embedding = active.embeddingConfiguration;
    const reranker = active.rerankingEnabled ? active.rerankerConfiguration : null;
    const key = [active.activatedAt.toISOString(), active.chunkConfiguration.name, active.bm25Generation, embedding.name, embedding.threshold, active.retrievalMethod, active.rrfK, active.candidates, reranker?.name, reranker?.threshold, reranker?.depth, reranker?.maxDocumentTokens].join(':');
    if (built?.key === key) return built;

    const thresholds: EvidenceThresholds = { cosine: embedding.threshold, rerank: reranker?.threshold ?? null };
    try {
      assertCalibrated(thresholds, active.rerankingEnabled);
    } catch (error) {
      return { ready: false, reason: `${(error as Error).message}.` };
    }
    if (active.rerankingEnabled && !reranker) return { ready: false, reason: 'reranking is on but no reranker configuration is active.' };
    if (active.bm25Generation < 1) return { ready: false, reason: 'no index generation has been built yet.' };
    const { FILES_DIR: filesDir, OPENROUTER_API_KEY: apiKey } = env();
    if (!filesDir) return { ready: false, reason: 'the index files are not configured.' };
    const needsKey = backendOfEndpoint(embedding.endpoint) === 'openrouter' || (reranker !== null && backendOfEndpoint(reranker.endpoint) === 'openrouter');
    if (needsKey && !apiKey) return { ready: false, reason: 'the model provider is not configured.' };

    let bm25;
    try {
      bm25 = readIndexFile(bm25Directory(filesDir), active.chunkConfiguration.name, active.bm25Generation);
    } catch {
      return { ready: false, reason: 'the index file of the active generation cannot be read.' };
    }
    // Asked for only while reranking is on; a tokeniser that cannot be loaded leaves the reranker
    // with whole chunks until a later load succeeds
    const tokenisers = reranker ? rerankTokenisers() : null;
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
      { apiKey, ...INTERACTIVE_MODEL_LIMITS }
    );
    const configuration: ConfigurationInfo = {
      chunking: active.chunkConfiguration.name,
      embedding: embedding.model,
      retrieval: retrievalName(active.retrievalMethod, active.rrfK),
      reranking: reranker !== null,
      reranker: reranker?.model ?? null,
      index_generation: active.bm25Generation
    };
    built = {
      key,
      state: { ready: true, generationKey: key, configuration, modelCallsPerQuery: reranker ? 2 : 1 },
      thresholds,
      tokenisers,
      config: {
        method: active.retrievalMethod,
        candidates: active.candidates,
        rrfK: active.rrfK,
        reranking: reranker ? { depth: reranker.depth, maxDocumentTokens: reranker.maxDocumentTokens } : false
      },
      deps: {
        bm25,
        embedQuery: (text: string) => embedder.embedQuery(text),
        dense: createDenseSearcher(db(), { embeddingConfiguration: embedding.name, chunkConfigurationId: active.chunkConfigurationId, dimensions: embedding.dimensions }),
        ...(reranker && {
          reranker: createRerankAdapter({ name: reranker.name, model: reranker.model, endpoint: reranker.endpoint, provider: reranker.provider }, { apiKey, ...INTERACTIVE_MODEL_LIMITS }),
          ...(tokeniser && { rerankTokeniser: tokeniser }),
          chunkTexts: (ids: readonly string[]) => loadChunkTexts(db(), ids)
        })
      }
    };
    loaded.ragPublicLoadedGeneration = active.bm25Generation;
    return built;
  }

  return {
    async state() {
      const result = await build();
      return 'state' in result ? result.state : result;
    },
    async retrieve(request): Promise<PublicRetrieval> {
      const result = await build();
      if (!('state' in result)) throw new Error(`retrieval is not ready: ${result.reason}`);
      const tokeniser = result.deps.rerankTokeniser ?? result.tokenisers?.loaded();
      if (tokeniser && !result.deps.rerankTokeniser) result.deps = { ...result.deps, rerankTokeniser: tokeniser };
      const { context, trace } = await retrieveContext(request, result.config, result.deps, {
        loadChunks: (ids: readonly string[]) => loadServedContextChunks(db(), ids),
        budget: request.budget,
        // The context rule of the chat and the evaluation (Section 6.5)
        languagePreference: 'context'
      });
      return { context, trace, gate: evidenceGate(trace, result.thresholds) };
    }
  };
}
