import { readIndexFile } from '@rag/retrieval';
import type { Db } from '@rag/db';
import { bm25Directory } from './files.ts';
import { servedVersionIds } from './indexer.ts';
import { LOCK_ACTIVE_SQL, verifyCounts } from './switch.ts';

// The switch of the active configuration to another chunk configuration (and, when named, another
// embedding configuration and another retrieval method) that is already built (architecture.md, Sections 5.7 and 10.3): the
// command line's `activate`, for the configuration the evaluation selects. Nothing is built here.
// Under the lock on the active row, the switch checks that every served version has chunks of the
// configuration, that the chunk count and the vector count over the served versions are equal (as the
// atomic switch of an index build does), and that the BM25 index file of the generation holds exactly
// those chunks; it then writes the configuration, the generation and the activation time in one
// transaction, so the dense and the lexical branch never serve different chunk sets, and the chat
// and the public API build their services again on the next request.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;
const byIdOrName = (value: string) => (UUID.test(value) ? { id: value } : { name: value });

export interface ActivateOptions {
  // The chunk configuration, by id or name
  configuration: string;
  // The embedding configuration, by id or name; the active one when absent
  embedding?: string | undefined;
  // The BM25 generation; the newest of the configuration when absent
  generation?: number | undefined;
  // The retrieval method the chat and the public API use; the active one when absent
  method?: RetrievalMethodName | undefined;
  filesDir: string;
  now?: () => Date;
}

export const RETRIEVAL_METHODS = ['bm25', 'dense', 'hybrid'] as const;
export type RetrievalMethodName = (typeof RETRIEVAL_METHODS)[number];

export interface ActivateResult {
  chunkConfiguration: string;
  embeddingConfiguration: string;
  method: RetrievalMethodName;
  generation: number | null;
  versions: number;
  chunks: number;
  vectors: number;
  previous: { chunkConfiguration: string; embeddingConfiguration: string; method: RetrievalMethodName; generation: number };
}

export async function activateConfiguration(db: Db, options: ActivateOptions): Promise<ActivateResult> {
  const now = options.now ?? (() => new Date());
  const chunk = await db.chunkConfiguration.findUnique({ where: byIdOrName(options.configuration), select: { id: true, name: true } });
  if (!chunk) throw new Error(`no chunk configuration has the id or name ${options.configuration}`);
  const current = await db.activeConfiguration.findUnique({ where: { id: 1 }, select: { chunkConfigurationId: true, embeddingConfigurationId: true, retrievalMethod: true, bm25Generation: true } });
  if (!current) throw new Error('no active configuration exists: run the seed of the database package first');
  const embedding = await db.embeddingConfiguration.findUnique({ where: options.embedding ? byIdOrName(options.embedding) : { id: current.embeddingConfigurationId }, select: { id: true, name: true } });
  if (!embedding) throw new Error(`no embedding configuration has the id or name ${options.embedding}`);
  const [previousChunk, previousEmbedding] = await Promise.all([
    db.chunkConfiguration.findUnique({ where: { id: current.chunkConfigurationId }, select: { name: true } }),
    db.embeddingConfiguration.findUnique({ where: { id: current.embeddingConfigurationId }, select: { name: true } })
  ]);

  const method = options.method ?? current.retrievalMethod;
  const needsBm25 = method !== 'dense';

  let generation: number | null = null;
  let indexed: Set<string> | null = null;
  if (needsBm25) {
    let gen = options.generation;
    if (gen === undefined) {
      const newest = await db.indexGeneration.findFirst({ where: { chunkConfigurationId: chunk.id }, orderBy: { generation: 'desc' }, select: { generation: true } });
      if (!newest) throw new Error(`the chunk configuration ${chunk.name} has no BM25 index generation: build it first (cli build --chunk ${chunk.name} --embedding ${embedding.name})`);
      gen = newest.generation;
    } else if (!(await db.indexGeneration.findFirst({ where: { chunkConfigurationId: chunk.id, generation: gen }, select: { generation: true } }))) {
      throw new Error(`the chunk configuration ${chunk.name} has no BM25 index generation ${gen}`);
    }
    indexed = new Set(readIndexFile(bm25Directory(options.filesDir), chunk.name, gen).chunks.map(entry => entry.id));
    generation = gen;
  } else if (options.generation !== undefined) {
    throw new Error('--generation is not used with dense retrieval (no BM25 index)');
  }

  return db.$transaction(
    async tx => {
      await tx.$queryRawUnsafe(LOCK_ACTIVE_SQL);
      const versionIds = await servedVersionIds(tx);
      if (versionIds.length === 0) throw new Error('no document is served, so there is nothing to activate');
      const rows = await tx.chunk.findMany({ where: { chunkConfigurationId: chunk.id, documentVersionId: { in: versionIds } }, select: { id: true, documentVersionId: true } });
      const withChunks = new Set(rows.map(row => row.documentVersionId));
      const without = versionIds.filter(id => !withChunks.has(id));
      if (without.length > 0) throw new Error(`no activation: ${without.length} served version(s) have no chunk of ${chunk.name} (first: ${without[0]}); build the configuration again`);
      const counts = await verifyCounts(tx, { chunkConfigurationId: chunk.id, embeddingConfiguration: embedding.name, versionIds });
      if (counts.vectors !== counts.chunks) throw new Error(`no activation: ${counts.chunks} chunks of ${chunk.name} over the served versions but ${counts.vectors} vectors of ${embedding.name}; embed them first (cli embed --chunk ${chunk.name} --embedding ${embedding.name})`);
      if (indexed) {
        const missing = rows.filter(row => !indexed.has(row.id)).length;
        if (missing > 0 || indexed.size !== rows.length) {
          throw new Error(`no activation: BM25 generation ${generation} of ${chunk.name} holds ${indexed.size} chunks, the served versions ${rows.length} (${missing} not in the file); build a new generation first`);
        }
      }
      await tx.activeConfiguration.update({ where: { id: 1 }, data: { chunkConfigurationId: chunk.id, embeddingConfigurationId: embedding.id, retrievalMethod: method, ...(generation !== null && { bm25Generation: generation }), activatedAt: now() } });
      return {
        chunkConfiguration: chunk.name,
        embeddingConfiguration: embedding.name,
        method,
        generation,
        versions: versionIds.length,
        chunks: counts.chunks,
        vectors: counts.vectors,
        previous: { chunkConfiguration: previousChunk?.name ?? current.chunkConfigurationId, embeddingConfiguration: previousEmbedding?.name ?? current.embeddingConfigurationId, method: current.retrievalMethod, generation: current.bm25Generation }
      };
    },
    { timeout: 60_000 }
  );
}
