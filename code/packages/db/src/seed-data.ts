import { XLM_R_TOKENISER } from '@rag/shared';

// The configuration rows of the evaluation and the MVP (architecture.md, Sections 5.4, 5.5, 6,
// 6.3 and 10.2). The seed script upserts them by name, so it can be run again after a change.

export const OPENROUTER_ENDPOINT = 'https://openrouter.ai/api/v1';
export { XLM_R_TOKENISER };

// Qwen3-Embedding-4B embeds passages as they are and queries behind a one-line task instruction
// whose wording is fixed here (Section 5.5)
export const QWEN3_QUERY_PREFIX =
  'Instruct: Given a question from a university student, retrieve the passages of the university’s regulations, curricula, timetables and notices that answer it\nQuery: ';

export interface EmbeddingConfigurationSeed {
  name: string;
  model: string;
  endpoint: string;
  provider: string;
  dimensions: number;
  passagePrefix: string;
  queryPrefix: string;
  maxInputTokens: number;
  threshold: number | null;
}

// Names are slugs because the vector table of a configuration is chunk_embedding_<name>
export const EMBEDDING_CONFIGURATIONS: readonly EmbeddingConfigurationSeed[] = [
  {
    name: 'e5_large',
    model: 'intfloat/multilingual-e5-large',
    endpoint: OPENROUTER_ENDPOINT,
    provider: 'DeepInfra',
    dimensions: 1024,
    passagePrefix: 'passage: ',
    queryPrefix: 'query: ',
    maxInputTokens: 512,
    threshold: null
  },
  {
    name: 'bge_m3',
    model: 'BAAI/bge-m3',
    endpoint: OPENROUTER_ENDPOINT,
    provider: 'Parasail',
    dimensions: 1024,
    passagePrefix: '',
    queryPrefix: '',
    maxInputTokens: 8192,
    threshold: null
  },
  {
    name: 'qwen3_4b',
    model: 'Qwen/Qwen3-Embedding-4B',
    endpoint: OPENROUTER_ENDPOINT,
    provider: 'DeepInfra',
    dimensions: 2560,
    passagePrefix: '',
    queryPrefix: QWEN3_QUERY_PREFIX,
    maxInputTokens: 32768,
    threshold: null
  }
];

export const vectorTableName = (embeddingConfigurationName: string) => `chunk_embedding_${embeddingConfigurationName}`;

export interface RerankerConfigurationSeed {
  name: string;
  model: string;
  endpoint: string;
  provider: string;
  depth: number;
  maxDocumentTokens: number;
  threshold: number | null;
}

export const RERANKER_CONFIGURATION: RerankerConfigurationSeed = {
  name: 'qwen3_reranker_8b',
  model: 'Qwen/Qwen3-Reranker-8B',
  endpoint: OPENROUTER_ENDPOINT,
  provider: 'Fireworks',
  depth: 10,
  maxDocumentTokens: 256,
  threshold: null
};

export interface ChunkConfigurationSeed {
  name: string;
  strategy: 'structure' | 'fixed' | 'semantic';
  size: number;
  overlap: number;
  tokeniser: string;
}

// The five chunk configurations of Stage 1 (Section 10.2). The note gives the overlap of the
// structure-aware baseline (64) and none for the fixed levels with overlap, which take the same value.
export const CHUNK_CONFIGURATIONS: readonly ChunkConfigurationSeed[] = [
  { name: 'structure-512-64', strategy: 'structure', size: 512, overlap: 64, tokeniser: XLM_R_TOKENISER },
  { name: 'fixed-256-64', strategy: 'fixed', size: 256, overlap: 64, tokeniser: XLM_R_TOKENISER },
  { name: 'fixed-512-64', strategy: 'fixed', size: 512, overlap: 64, tokeniser: XLM_R_TOKENISER },
  { name: 'fixed-384-0', strategy: 'fixed', size: 384, overlap: 0, tokeniser: XLM_R_TOKENISER },
  { name: 'semantic-512', strategy: 'semantic', size: 512, overlap: 0, tokeniser: XLM_R_TOKENISER }
];

// Beside the five chunk configurations of the comparisons: the same strategies with the subject rows of
// the curriculum tables rewritten as records with their column names before chunking
// (ingestion/src/parsers/curriculum.ts). The suffix selects the rewriting in the chunk stage; the
// stored blocks and the body offsets stay those of the parsed document.
export const RECORDS_SUFFIX = '-records';
export const isRecordsConfiguration = (name: string) => name.endsWith(RECORDS_SUFFIX);
export const RECORDS_CHUNK_CONFIGURATIONS: readonly ChunkConfigurationSeed[] = ['structure-512-64', 'fixed-256-64', 'semantic-512'].map(base => {
  const seed = CHUNK_CONFIGURATIONS.find(configuration => configuration.name === base)!;
  return { ...seed, name: `${base}${RECORDS_SUFFIX}` };
});

// The MVP configuration (Section 6): the prototype runs with it until the comparison of week 11
export const MVP_ACTIVE_CONFIGURATION = {
  chunkConfiguration: 'structure-512-64',
  embeddingConfiguration: 'e5_large',
  retrievalMethod: 'hybrid' as const,
  rerankingEnabled: false,
  contextTokenBudget: 3000,
  candidates: 30,
  rrfK: 10,
  bm25Generation: 0
};
