import { createHash, randomUUID } from 'node:crypto';
import { isRecordsConfiguration, type Db } from '@rag/db';
import { chunkEmbeddingText, type ChunkConfiguration } from '@rag/shared';
import { chunkDocument, DEFAULT_PASSAGE_PREFIX, type EmbedSentences, type Tokeniser } from '../chunking/index.ts';
import { readBlocks } from './files.ts';
import { recordsView } from './records.ts';
import { isFrozenSnapshot, type ChunkConfigurationRow, type Client } from './types.ts';

// The chunk stage for one document version and one chunk configuration (architecture.md,
// Sections 4.1 and 5.4): the blocks are read from the data volume and cut with the pinned
// tokeniser and the e5 passage prefix; the semantic strategy embeds the sentences through the
// injected function. The version's existing Chunk rows of the configuration are replaced in one
// transaction, each row carrying the filter fields and the tag slugs of its document.

export const CHUNK_ROW_BATCH = 1000;

export const sha256 = (data: string | Uint8Array) => createHash('sha256').update(data).digest('hex');

export interface ChunkOptions {
  filesDir: string;
  tokeniser: Tokeniser;
  passagePrefix?: string;
  // Sentence embeddings for the semantic strategy, always multilingual-e5-large (Section 5.4)
  embedSentences?: EmbedSentences | undefined;
  breakpointPercentile?: number;
}

export interface ChunkResult {
  versionId: string;
  documentId: string;
  chunks: number;
  chunkIds: string[];
  tokens: number;
}

// The tags of a document are those of its source together with its own (Section 4.1)
export async function documentTagSlugs(db: Client, documentId: string, sourceId: string): Promise<string[]> {
  const [own, inherited] = await Promise.all([
    db.documentTag.findMany({ where: { documentId }, select: { tagId: true } }),
    db.sourceTag.findMany({ where: { sourceId }, select: { tagId: true } })
  ]);
  const ids = [...new Set([...own, ...inherited].map(link => link.tagId))];
  if (ids.length === 0) return [];
  const tags = await db.tag.findMany({ where: { id: { in: ids } }, select: { slug: true } });
  return tags.map(tag => tag.slug).sort();
}

export async function chunkVersion(db: Db, versionId: string, configuration: ChunkConfigurationRow, options: ChunkOptions): Promise<ChunkResult> {
  const version = await db.documentVersion.findUniqueOrThrow({ where: { id: versionId }, select: { id: true, documentId: true } });
  const document = await db.document.findUniqueOrThrow({
    where: { id: version.documentId },
    select: { id: true, sourceId: true, language: true, programmes: true, documentType: true, validFrom: true, validTo: true }
  });
  const tags = await documentTagSlugs(db, document.id, document.sourceId);
  const stored = readBlocks(options.filesDir, versionId);
  // A records configuration cuts the curriculum rows as records; its offsets address the stored text
  const view = isRecordsConfiguration(configuration.name) ? recordsView(stored) : null;
  const parsed = view?.parsed ?? stored;
  const config: ChunkConfiguration = { name: configuration.name, strategy: configuration.strategy, size: configuration.size, overlap: configuration.overlap, tokeniser: configuration.tokeniser };
  const cut = await chunkDocument(parsed, config, {
    tokeniser: options.tokeniser,
    passagePrefix: options.passagePrefix ?? DEFAULT_PASSAGE_PREFIX,
    ...(options.embedSentences && { embedSentences: options.embedSentences }),
    ...(options.breakpointPercentile !== undefined && { breakpointPercentile: options.breakpointPercentile })
  });
  const chunks = view ? cut.map(chunk => ({ ...chunk, bodyStart: view.mapStart(chunk.bodyStart), bodyEnd: view.mapEnd(chunk.bodyEnd) })) : cut;

  const rows = chunks.map(chunk => ({
    id: randomUUID(),
    documentVersionId: versionId,
    chunkConfigurationId: configuration.id,
    chunkIndex: chunk.index,
    text: chunk.text,
    tokenCount: chunk.tokenCount,
    contentHash: sha256(chunkEmbeddingText(chunk.headingPath, chunk.text)),
    headingPath: chunk.headingPath,
    sectionNumber: chunk.sectionNumber,
    page: chunk.page,
    bodyStart: chunk.bodyStart,
    bodyEnd: chunk.bodyEnd,
    language: document.language,
    programmes: document.programmes,
    documentType: document.documentType,
    validFrom: document.validFrom,
    validTo: document.validTo,
    tags
  }));

  await db.$transaction(async tx => {
    await tx.chunk.deleteMany({ where: { documentVersionId: versionId, chunkConfigurationId: configuration.id } });
    for (let i = 0; i < rows.length; i += CHUNK_ROW_BATCH) {
      await tx.chunk.createMany({ data: rows.slice(i, i + CHUNK_ROW_BATCH) });
    }
  });

  return {
    versionId,
    documentId: document.id,
    chunks: rows.length,
    chunkIds: rows.map(row => row.id),
    tokens: rows.reduce((sum, row) => sum + row.tokenCount, 0)
  };
}

// The filter fields of the chunk rows of the given versions, copied again from their documents
// (architecture.md, Sections 3.1 and 5.6): a metadata or tag edit changes the document, and the
// re-index that follows refreshes the rows before the BM25 file is built from them, so the lexical
// and the dense branch filter on the edited values. Only the rows of the given chunk configuration
// are touched; the rows of the other configurations of the evaluation keep the values they were
// built with. The title is not copied: context assembly reads it from the document. The rows of the
// frozen snapshot are never touched: they are the evaluation's stage 1 rows, and its metadata cannot
// be edited anyway.
export async function refreshChunkMetadata(db: Client, versionIds: readonly string[], chunkConfigurationId: string): Promise<number> {
  let updated = 0;
  for (const versionId of versionIds) {
    const version = await db.documentVersion.findUnique({ where: { id: versionId }, select: { documentId: true } });
    if (!version) continue;
    const document = await db.document.findUniqueOrThrow({
      where: { id: version.documentId },
      select: { id: true, sourceId: true, language: true, programmes: true, documentType: true, validFrom: true, validTo: true }
    });
    const source = await db.source.findUnique({ where: { id: document.sourceId }, select: { kind: true, location: true } });
    if (source && isFrozenSnapshot(source)) continue;
    const tags = await documentTagSlugs(db, document.id, document.sourceId);
    const { count } = await db.chunk.updateMany({
      where: { documentVersionId: versionId, chunkConfigurationId },
      data: { language: document.language, programmes: document.programmes, documentType: document.documentType, validFrom: document.validFrom, validTo: document.validTo, tags }
    });
    updated += count;
  }
  return updated;
}
