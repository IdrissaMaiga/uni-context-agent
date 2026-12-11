import { closeSync, fsyncSync, mkdirSync, openSync } from 'node:fs';
import { hostname } from 'node:os';
import type { Db } from '@rag/db';
import { buildBm25Index, listGenerations, writeIndexFile, type IndexableChunk } from '@rag/retrieval';
import { chunkEmbeddingText, type DocumentType, type Language } from '@rag/shared';
import { bm25Directory } from './files.ts';
import { byString, isoDate, type Client } from './types.ts';

// The index stage for one chunk configuration (architecture.md, Sections 5.6 and 5.7): the BM25
// index over every Chunk row of the versions to be served, built under the next generation of the
// configuration in <FILES_DIR>/bm25/, written once and flushed to disk. The chunks are sorted by id
// before the build, so the file is reproducible from the rows. The generation number is claimed in
// the database (IndexGeneration) above every number the database, the local directory and the
// active row know, so the laptop's command line and the server's worker, which write into different
// data directories, never write two different files under one number (audit round 2, D13).

export interface PendingVersion {
  documentId: string;
  versionId: string;
}

export interface IndexOptions {
  filesDir: string;
  // Versions that replace the current version of their document in this build (Section 5.7)
  pending?: ReadonlyArray<PendingVersion>;
  // `build` for a whole-corpus build of the command line, `job` for an index job of the worker
  origin?: GenerationOrigin;
  // The chunk rows to index when they sit under a staging configuration (a re-chunking build, run.ts)
  rowsConfigurationId?: string;
}

export type GenerationOrigin = 'build' | 'job';
export const MAX_GENERATION_CLAIMS = 5;

const isUniqueViolation = (error: unknown) => (error as { code?: string } | null)?.code === 'P2002' || /unique constraint/iu.test((error as Error | null)?.message ?? '');

// Claims the next generation number of a chunk configuration in the database
export async function claimGeneration(db: Client, configuration: { id: string; name: string }, directory: string, origin: GenerationOrigin, host: string = hostname()): Promise<number> {
  for (let attempt = 0; attempt < MAX_GENERATION_CLAIMS; attempt++) {
    const [top, active] = await Promise.all([
      db.indexGeneration.findFirst({ where: { chunkConfigurationId: configuration.id }, orderBy: { generation: 'desc' }, select: { generation: true } }),
      db.activeConfiguration.findUnique({ where: { id: 1 }, select: { chunkConfigurationId: true, bm25Generation: true } })
    ]);
    const onDisk = listGenerations(directory, configuration.name);
    const generation = Math.max(top?.generation ?? 0, onDisk.at(-1) ?? 0, active?.chunkConfigurationId === configuration.id ? active.bm25Generation : 0) + 1;
    try {
      await db.indexGeneration.create({ data: { chunkConfigurationId: configuration.id, generation, origin, host: host.slice(0, 200) } });
      return generation;
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
    }
  }
  throw new Error(`no generation of ${configuration.name} could be claimed in ${MAX_GENERATION_CLAIMS} attempts`);
}

export interface IndexResult {
  chunkConfigurationId: string;
  generation: number;
  path: string;
  chunks: number;
  // The versions the file was built over, which the switch verifies
  versionIds: string[];
}

export interface ChunkRecordRow {
  id: string;
  language: Language;
  headingPath: string[];
  text: string;
  programmes: string[];
  documentType: DocumentType;
  validFrom: Date | null;
  validTo: Date | null;
  tags: string[];
  documentVersionId: string;
}

// The BM25 record of a chunk, from the fields the Chunk row holds
export function indexableChunk(row: ChunkRecordRow): IndexableChunk {
  return {
    chunkId: row.id,
    language: row.language,
    text: chunkEmbeddingText(row.headingPath, row.text),
    filters: {
      programmes: row.programmes,
      documentType: row.documentType,
      validFrom: isoDate(row.validFrom),
      validTo: isoDate(row.validTo),
      language: row.language,
      tags: row.tags,
      documentVersionId: row.documentVersionId
    }
  };
}

// The current versions of the served documents (active or missing, Section 6.2), with the
// pending versions in place of the current ones of their documents. A pending version of a
// document that is not served (under review) is not indexed, as the dense branch would not return it.
export async function servedVersionIds(db: Client, pending: ReadonlyArray<PendingVersion> = []): Promise<string[]> {
  const documents = await db.document.findMany({
    where: { status: { in: ['active', 'missing'] } },
    select: { id: true, currentVersionId: true }
  });
  const replacement = new Map(pending.map(p => [p.documentId, p.versionId]));
  const ids = new Set<string>();
  for (const document of documents) {
    const versionId = replacement.get(document.id) ?? document.currentVersionId;
    if (versionId) ids.add(versionId);
  }
  return [...ids].sort(byString);
}

export async function buildIndex(db: Db, configuration: { id: string; name: string }, options: IndexOptions): Promise<IndexResult> {
  const versionIds = await servedVersionIds(db, options.pending);
  const rows: ChunkRecordRow[] = await db.chunk.findMany({
    where: { chunkConfigurationId: options.rowsConfigurationId ?? configuration.id, documentVersionId: { in: versionIds } },
    select: { id: true, language: true, headingPath: true, text: true, programmes: true, documentType: true, validFrom: true, validTo: true, tags: true, documentVersionId: true }
  });
  rows.sort((x, y) => byString(x.id, y.id));
  const directory = bm25Directory(options.filesDir);
  mkdirSync(directory, { recursive: true });
  const generation = await claimGeneration(db, configuration, directory, options.origin ?? 'job');
  const index = buildBm25Index(rows.map(indexableChunk), { chunkConfiguration: configuration.name, generation });
  const path = writeIndexFile(directory, index);
  // Flushed before the switch commits, so a crash cannot leave the active row naming a file that is not on disk
  const fd = openSync(path, 'r+');
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  return { chunkConfigurationId: configuration.id, generation, path, chunks: rows.length, versionIds };
}
