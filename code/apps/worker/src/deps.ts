import { createFetcher, embedderFor, loadTokeniser, parseAllowedHosts, priceOf, requireFilesDir, type EmbeddingConfigurationRow, type GuideDeps, type PipelineDeps, type Tokeniser } from '@rag/ingestion';
import { createGenerator, createOcrFromConfig, describeGenerator, type Embedder } from '@rag/models';
import { isGeneratorConfigured, isOcrConfigured, loadGeneratorConfig, loadOcrConfig, readProjectEnv } from '@rag/shared';

// The dependencies of the pipeline built from the environment (architecture.md, Sections 3.3
// and 11): the data volume (FILES_DIR), the pinned tokeniser loaded once, one cached embedder per
// embedding configuration with the OpenRouter key, the OCR adapter when OCR_MODEL is set, and the
// fetcher with its allow-list (FETCH_ALLOWED_HOSTS) and contact address (FETCH_CONTACT, read from
// the process environment of the worker alone), and the generator of the source guides when
// GENERATOR_MODEL is set (Section 4.1).

export type Env = ReturnType<typeof readProjectEnv>;

export function createPipelineDeps(env: Env = readProjectEnv()): PipelineDeps {
  const filesDir = requireFilesDir(env.FILES_DIR);
  let tokeniser: Promise<Tokeniser> | undefined;
  const loadOnce = () => (tokeniser ??= loadTokeniser());
  const embedders = new Map<string, Embedder>();
  const ocr = isOcrConfigured(env) ? loadOcrConfig(env) : null;
  return {
    filesDir,
    tokeniser: loadOnce,
    async embedderFor(embedding: EmbeddingConfigurationRow) {
      let embedder = embedders.get(embedding.name);
      if (!embedder) {
        embedder = embedderFor(embedding, { apiKey: env.OPENROUTER_API_KEY, tokeniser: await loadOnce() });
        embedders.set(embedding.name, embedder);
      }
      return embedder;
    },
    ocr: ocr ? createOcrFromConfig(ocr) : undefined,
    ocrModel: ocr ? { model: ocr.model, provider: ocr.backend === 'openrouter' ? ocr.provider : ocr.baseURL } : undefined,
    guides: guideDeps(env, filesDir),
    fetcher: createFetcher({ allowedHosts: parseAllowedHosts(env.FETCH_ALLOWED_HOSTS), filesDir, contact: process.env.FETCH_CONTACT || undefined })
  };
}

export function ocrRecord(env: Env): { model?: string | undefined; provider?: string | undefined } {
  return { model: env.OCR_MODEL, provider: env.OCR_PROVIDER };
}

// The generator of the source guides, the chat's own configuration with its routing policy; absent
// when no generator is configured, so the worker writes no guide
export function guideDeps(env: Env, filesDir?: string): GuideDeps | undefined {
  if (!isGeneratorConfigured(env)) return undefined;
  const config = loadGeneratorConfig(env);
  const { model, provider } = describeGenerator(config);
  return { generator: createGenerator(config), model, provider, price: priceOf(model, provider), filesDir };
}
