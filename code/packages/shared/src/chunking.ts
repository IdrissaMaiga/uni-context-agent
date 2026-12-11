import { z } from 'zod';

// Chunking and filtering contracts (architecture.md, Sections 4.1, 5.4 and 5.6). The Prisma models
// of packages/db mirror these fields; the chunkers and the BM25 index use the schemas directly.

export const LanguageSchema = z.enum(['hu', 'en']);
export type Language = z.infer<typeof LanguageSchema>;

export const DocumentTypeSchema = z.enum(['regulation', 'curriculum', 'subject_sheet', 'timetable', 'calendar', 'procedure']);
export type DocumentType = z.infer<typeof DocumentTypeSchema>;

export const ChunkStrategySchema = z.enum(['structure', 'fixed', 'semantic']);
export type ChunkStrategy = z.infer<typeof ChunkStrategySchema>;

// The pinned tokeniser of every chunk configuration (Section 5.4): the SentencePiece model of
// XLM-R, named by its Hub repository and commit. The ingestion package loads it from this id.
export const XLM_R_TOKENISER = 'FacebookAI/xlm-roberta-base@e73636d4f797dec63c3081bb6ed5c7b0bb3f2089';

// The text the embedder reads for a chunk: the heading path, then the body. The chunker counts
// the heading path with the same joiner, so the stored token count is the count of this text
// plus the passage-prefix reserve.
export const HEADING_PATH_JOINER = ' > ';
export function chunkEmbeddingText(headingPath: readonly string[], text: string): string {
  return headingPath.length > 0 ? `${headingPath.join(HEADING_PATH_JOINER)}\n${text}` : text;
}

// Boundaries belong to the chunk configuration, never to the embedding model that reads it.
// `size` is the cap in tokens of the pinned tokeniser, heading path and passage-prefix reserve included.
export const ChunkConfigurationSchema = z
  .object({
    name: z.string().min(1),
    strategy: ChunkStrategySchema,
    size: z.number().int().positive(),
    overlap: z.number().int().nonnegative(),
    tokeniser: z.string().min(1)
  })
  .refine(config => config.overlap < config.size, { message: 'overlap must be smaller than size' });
export type ChunkConfiguration = z.infer<typeof ChunkConfigurationSchema>;

// One chunk as the chunker emits it. The two offsets give the span of its body in the normalised
// text of the document version (document-text.ts); the filter fields of the document are copied
// onto the stored row later, so they are not here.
export const ChunkSchema = z.object({
  index: z.number().int().nonnegative(),
  text: z.string().min(1),
  tokenCount: z.number().int().positive(),
  headingPath: z.array(z.string()),
  sectionNumber: z.string().nullable(),
  page: z.number().int().positive().nullable(),
  bodyStart: z.number().int().nonnegative(),
  bodyEnd: z.number().int().nonnegative()
});
export type Chunk = z.infer<typeof ChunkSchema>;

// The filter record the BM25 index file carries per chunk, so that filtering happens during
// scoring and the top N honours the filters (Section 5.6). Dates are ISO calendar dates.
export const ChunkFilterRecordSchema = z.object({
  programmes: z.array(z.string()),
  documentType: DocumentTypeSchema,
  validFrom: z.iso.date().nullable(),
  validTo: z.iso.date().nullable(),
  language: LanguageSchema,
  tags: z.array(z.string()),
  documentVersionId: z.string().min(1)
});
export type ChunkFilterRecord = z.infer<typeof ChunkFilterRecordSchema>;

// The filters of one retrieval request (Section 6.1). A chunk whose document names no programme
// applies to every programme; a chunk passes the date filter when its validity window covers the date.
export const RetrievalFiltersSchema = z.object({
  programme: z.string().min(1).optional(),
  documentTypes: z.array(DocumentTypeSchema).optional(),
  date: z.iso.date().optional(),
  language: LanguageSchema.optional(),
  tags: z.array(z.string()).optional(),
  documentVersionIds: z.array(z.string()).optional()
});
export type RetrievalFilters = z.infer<typeof RetrievalFiltersSchema>;

export function matchesFilters(record: ChunkFilterRecord, filters: RetrievalFilters): boolean {
  if (filters.programme && record.programmes.length > 0 && !record.programmes.includes(filters.programme)) return false;
  if (filters.documentTypes && !filters.documentTypes.includes(record.documentType)) return false;
  if (filters.date) {
    if (record.validFrom && record.validFrom > filters.date) return false;
    if (record.validTo && record.validTo < filters.date) return false;
  }
  if (filters.language && record.language !== filters.language) return false;
  if (filters.tags && !filters.tags.every(tag => record.tags.includes(tag))) return false;
  if (filters.documentVersionIds && !filters.documentVersionIds.includes(record.documentVersionId)) return false;
  return true;
}
