import { chunkEmbeddingText } from '@rag/shared';
import type { PrismaClient } from '../generated/client.ts';

// Reads the chunks the retrieval module ranked, with the provenance of their document, in the shape
// context assembly takes (architecture.md, Section 6.5). The order of the ids is kept; an id that no
// longer exists is left out. A document linked to its version in the other corpus language shares a
// translation group with it, which the assembler's language preference reads.
//
// The chat and the public API read served chunks only (servedOnly): a chunk of a document that is
// excluded or under review, or of a version that is no longer current, is left out, as the dense
// branch leaves it out (dense.ts), so a BM25 index file built before an exclusion cannot bring it
// back into a context. The evaluation reads the frozen versions of its builds, whatever is served
// now, and so calls without the option.

export interface LoadContextOptions {
  // Only chunks of the current version of a document that is active or missing
  servedOnly?: boolean;
}

export interface ContextChunkRow {
  chunkId: string;
  documentId: string;
  documentVersionId: string;
  title: string;
  url: string | null;
  language: 'hu' | 'en';
  headingPath: string[];
  sectionNumber: string | null;
  page: number | null;
  validFrom: string | null;
  validTo: string | null;
  text: string;
  tokenCount: number;
  bodyStart: number;
  bodyEnd: number;
  // Shared by the two language versions of a document; null for a document without a link
  translationGroup: string | null;
  // SHA-256 of the document version, the address the block dump and the question set use
  contentHash: string;
}

const isoDate = (date: Date | null) => (date ? date.toISOString().slice(0, 10) : null);

// The key of a document and its other-language version: the smaller of the two ids, so that both
// documents compute the same key whichever of them stores the link (Document.languageVersionId)
export function translationGroupKey(documentId: string, partnerId: string | null | undefined): string | null {
  if (!partnerId || partnerId === documentId) return null;
  return documentId < partnerId ? documentId : partnerId;
}

export async function loadContextChunks(db: PrismaClient, chunkIds: readonly string[], options: LoadContextOptions = {}): Promise<ContextChunkRow[]> {
  if (chunkIds.length === 0) return [];
  const rows = await db.chunk.findMany({
    where: { id: { in: [...chunkIds] }, ...(options.servedOnly && { documentVersion: { currentOf: { is: { status: { in: ['active', 'missing'] } } } } }) },
    include: { documentVersion: { select: { contentHash: true, document: { select: { id: true, title: true, canonicalUrl: true, languageVersionId: true, languageVersionOf: { select: { id: true } } } } } } }
  });
  const byId = new Map(rows.map(row => [row.id, row]));
  return chunkIds.flatMap(id => {
    const row = byId.get(id);
    if (!row) return [];
    const document = row.documentVersion.document;
    return [
      {
        chunkId: row.id,
        documentId: document.id,
        documentVersionId: row.documentVersionId,
        title: document.title,
        url: document.canonicalUrl || null,
        language: row.language,
        headingPath: row.headingPath,
        sectionNumber: row.sectionNumber,
        page: row.page,
        validFrom: isoDate(row.validFrom),
        validTo: isoDate(row.validTo),
        text: row.text,
        tokenCount: row.tokenCount,
        bodyStart: row.bodyStart,
        bodyEnd: row.bodyEnd,
        translationGroup: translationGroupKey(document.id, document.languageVersionId ?? document.languageVersionOf?.id),
        contentHash: row.documentVersion.contentHash
      }
    ];
  });
}

// The chunks of the served documents' current versions, for the chat and the public API
export const loadServedContextChunks = (db: PrismaClient, chunkIds: readonly string[]): Promise<ContextChunkRow[]> => loadContextChunks(db, chunkIds, { servedOnly: true });

// The texts the reranker reads: heading path and body, as the embedder reads them
export async function loadChunkTexts(db: PrismaClient, chunkIds: readonly string[]): Promise<Map<string, string>> {
  if (chunkIds.length === 0) return new Map();
  const rows = await db.chunk.findMany({ where: { id: { in: [...chunkIds] } }, select: { id: true, headingPath: true, text: true } });
  return new Map(rows.map(row => [row.id, chunkEmbeddingText(row.headingPath, row.text)]));
}
