import { detectLanguage, type ContextBlock } from '@rag/retrieval';
import {
  ContextRequestSchema,
  ContextResponseSchema,
  DEFAULT_PAGE_SIZE,
  DEFAULT_PUBLIC_BUDGET,
  DocumentDetailSchema,
  DocumentsRequestSchema,
  DocumentsResponseSchema,
  PUBLIC_PROGRAMMES,
  resolveProgramme,
  SourceDetailSchema,
  SourcesRequestSchema,
  SourcesResponseSchema,
  TagsResponseSchema,
  USAGE_NOTE,
  type ContextBlockOut,
  type ContextResponse,
  type DocumentDetail,
  type DocumentsResponse,
  type ProblemType,
  type RetrievalFilters,
  type SourceDetail,
  type SourceDocument,
  type SourcesResponse,
  type TagsResponse
} from '@rag/shared';
import type { z } from 'zod';
import { todayInBudapest } from '../chat/date.ts';
import type { RateLimiter } from '../rate-limit.ts';
import type { GenerationCache } from './cache.ts';
import type { PublicCatalogue, PublicRetriever, VersionMeta } from './types.ts';

// The resources of the public API without their transport (architecture.md, Section 6.6): the
// HTTP routes and the MCP tools both call these functions, so they share the validation, the
// cache and the daily cap on model calls. The context resource calls the production retrieval and
// context assembly through the retriever seam and reports the evidence gate; it never generates,
// and the question is used for the retrieval and the cache key only, never stored or logged.
// Everything it serves is a source (Section 4.1); the documents resources are the deprecated
// first shape of the catalogue. An internal source (Document.isPublic false) is never served: the
// catalogue leaves it out, and while one is served the context runs under a version filter of the
// public sources, which is absent otherwise, so the API keeps the retrieval the evaluation measures.

export type Outcome<T> =
  | { ok: true; value: T; cache?: 'hit' | 'miss'; evidence?: boolean; language?: string }
  | { ok: false; type: ProblemType; detail: string; errors?: Array<{ path: string; message: string }>; retryAfterSeconds?: number };

export interface CoreDependencies {
  retriever: PublicRetriever;
  catalogue: PublicCatalogue;
  // The global daily cap on the model calls behind the context (PUBLIC_DAILY_MODEL_CALLS)
  modelCalls: RateLimiter;
  cache: GenerationCache<ContextResponse>;
  now?: () => Date;
}

export interface PublicCore {
  context(input: unknown): Promise<Outcome<ContextResponse>>;
  sources(input: unknown): Promise<Outcome<SourcesResponse>>;
  source(id: string): Promise<Outcome<SourceDetail>>;
  // The deprecated first shape of the catalogue (/api/v1/documents)
  documents(input: unknown): Promise<Outcome<DocumentsResponse>>;
  document(id: string): Promise<Outcome<DocumentDetail>>;
  tags(): Promise<Outcome<TagsResponse>>;
}

const MODEL_CAP_KEY = 'public-api';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

export function invalid(error: z.ZodError): Outcome<never> {
  const errors = error.issues.map(issue => ({ path: issue.path.join('.') || '(request)', message: issue.message }));
  return { ok: false, type: 'invalid-request', detail: errors.map(item => `${item.path}: ${item.message}`).join('; '), errors };
}

const unknownProgramme = (value: string): Outcome<never> => ({
  ok: false,
  type: 'invalid-request',
  detail: `Unknown programme "${value}". Known codes: ${PUBLIC_PROGRAMMES.map(programme => programme.code).join(', ')}.`,
  errors: [{ path: 'programme', message: 'unknown programme' }]
});

const isoDate = (date: Date) => date.toISOString().replace(/\.\d{3}Z$/u, 'Z');

// The URL of a block with the page anchor of a PDF page
function blockUrl(url: string | null, page: number | null, meta: VersionMeta | undefined): string | null {
  if (!url) return null;
  const pdf = meta?.mimeType === 'application/pdf' || /\.pdf$/iu.test(url.split(/[?#]/u, 1)[0]!);
  return pdf && page !== null && !url.includes('#') ? `${url}#page=${page}` : url;
}

function citeAs(n: number, block: ContextBlock): string {
  const section = block.sectionNumber ?? block.headingPath.at(-1) ?? null;
  return [`[${n}] ${block.title}`, section, block.page !== null ? `p. ${block.page}` : null].filter(Boolean).join(', ');
}

function toBlock(block: ContextBlock, meta: VersionMeta | undefined): ContextBlockOut {
  return {
    n: block.citation,
    text: block.text,
    source_id: block.documentId,
    source_type: meta?.sourceType ?? null,
    document_id: block.documentId,
    title: block.title,
    version: meta?.version ?? null,
    section: block.sectionNumber,
    page: block.page,
    heading_path: block.headingPath,
    type: meta?.documentType ?? null,
    language: block.language,
    valid_from: block.validFrom,
    valid_to: block.validTo,
    tags: meta?.tags ?? [],
    url: blockUrl(block.url, block.page, meta),
    cite_as: citeAs(block.citation, block)
  };
}

// The distinct documents of the blocks, in the order given
function sourcesOf(blocks: readonly ContextBlock[], meta: Map<string, VersionMeta>): SourceDocument[] {
  const seen = new Set<string>();
  return blocks.flatMap(block => {
    if (seen.has(block.documentId)) return [];
    seen.add(block.documentId);
    const version = meta.get(block.documentVersionId);
    return [{ source_id: block.documentId, source_type: version?.sourceType ?? null, document_id: block.documentId, title: block.title, version: version?.version ?? null, url: block.url, fetched_at: version ? isoDate(version.fetchedAt) : null }];
  });
}

export function createPublicCore(deps: CoreDependencies): PublicCore {
  const now = deps.now ?? (() => new Date());

  async function context(input: unknown): Promise<Outcome<ContextResponse>> {
    const parsed = ContextRequestSchema.safeParse(input);
    if (!parsed.success) return invalid(parsed.error);
    const request = parsed.data;
    const programme = resolveProgramme(request.programme);
    if (!programme) return unknownProgramme(request.programme!);

    const state = await deps.retriever.state();
    if (!state.ready) return { ok: false, type: 'service-unavailable', detail: `Retrieval is not available: ${state.reason}` };

    const language = request.lang ?? detectLanguage(request.q, 'hu');
    const validOn = request.date ?? todayInBudapest(now());
    const budget = request.budget ?? DEFAULT_PUBLIC_BUDGET;
    const types = request.type ? [...new Set(request.type)].sort() : undefined;
    const tags = request.tags ? [...new Set(request.tags)].sort() : undefined;
    const key = JSON.stringify([request.q, language, programme, types ?? null, tags ?? null, validOn, budget]);

    const cached = deps.cache.get(key, state.generationKey);
    if (cached) return { ok: true, value: cached, cache: 'hit', evidence: cached.evidence.sufficient, language };

    // The cap counts the model calls before they are made; a cached answer costs none
    const cap = deps.modelCalls.check(MODEL_CAP_KEY, state.modelCallsPerQuery);
    if (!cap.allowed) {
      return {
        ok: false,
        type: 'daily-model-cap',
        detail: 'The daily number of model calls of the public API is reached. Cached answers are still served.',
        ...(cap.retryAfterSeconds !== undefined && { retryAfterSeconds: cap.retryAfterSeconds })
      };
    }

    const filters: RetrievalFilters = { programme, date: validOn };
    if (types) filters.documentTypes = types;
    if (tags) filters.documentVersionIds = await deps.catalogue.versionIdsWithTags(tags);
    // Internal sources never reach the context; the filter exists only while one is served
    const publicIds = await deps.catalogue.publicVersionIds();
    if (publicIds) {
      const allowed = new Set(publicIds);
      filters.documentVersionIds = filters.documentVersionIds ? filters.documentVersionIds.filter(id => allowed.has(id)) : publicIds;
    }

    const retrievedAt = now();
    const { context: assembled, gate } = await deps.retriever.retrieve({ query: request.q, language, filters, budget });
    const meta = await deps.catalogue.versionMeta([...new Set(assembled.blocks.map(block => block.documentVersionId))]);

    // With insufficient evidence no passage is returned, only the closest documents in rank order
    const blocks = gate.passed ? assembled.blocks : [];
    const sources = gate.passed ? sourcesOf(assembled.blocks, meta) : sourcesOf([...assembled.blocks].sort((a, b) => a.rank - b.rank), meta);
    const response: ContextResponse = ContextResponseSchema.parse({
      query: request.q,
      language,
      programme,
      valid_on: validOn,
      retrieved_at: isoDate(retrievedAt),
      configuration: state.configuration,
      evidence: { sufficient: gate.passed, score: gate.score, threshold: gate.threshold, measure: gate.scale === 'rerank' ? 'reranker' : 'cosine' },
      budget: { limit: budget, used: gate.passed ? assembled.usedTokens : 0 },
      context: blocks.map(block => toBlock(block, meta.get(block.documentVersionId))),
      sources,
      usage_note: USAGE_NOTE
    });
    deps.cache.set(key, state.generationKey, response);
    return { ok: true, value: response, cache: 'miss', evidence: gate.passed, language };
  }

  // The programme and the cursor of a catalogue request, shared by both shapes
  function pageOf(request: { programme?: string | undefined; cursor?: string | undefined; limit?: number | undefined }): Outcome<never> | { programme: string | undefined; after: string | undefined; limit: number } {
    let programme: string | undefined;
    if (request.programme !== undefined) {
      programme = resolveProgramme(request.programme) ?? undefined;
      if (!programme) return unknownProgramme(request.programme);
    }
    let after: string | undefined;
    if (request.cursor !== undefined) {
      after = Buffer.from(request.cursor, 'base64url').toString('utf8');
      if (!UUID.test(after)) return { ok: false, type: 'invalid-request', detail: 'The cursor is not a next_cursor of this API.', errors: [{ path: 'cursor', message: 'invalid cursor' }] };
    }
    return { programme, after, limit: request.limit ?? DEFAULT_PAGE_SIZE };
  }

  const cursorAfter = <T>(rows: readonly T[], limit: number, id: (row: T) => string) => ({
    page: rows.slice(0, limit),
    next: rows.length > limit ? Buffer.from(id(rows[limit - 1]!), 'utf8').toString('base64url') : null
  });

  async function sources(input: unknown): Promise<Outcome<SourcesResponse>> {
    const parsed = SourcesRequestSchema.safeParse(input);
    if (!parsed.success) return invalid(parsed.error);
    const request = parsed.data;
    const paging = pageOf(request);
    if ('ok' in paging) return paging;
    const rows = await deps.catalogue.listSources(
      { sourceTypes: request.type, categories: request.category, language: request.lang, programme: paging.programme, tags: request.tags },
      { after: paging.after, limit: paging.limit + 1 }
    );
    const { page, next } = cursorAfter(rows, paging.limit, row => row.source_id);
    return { ok: true, value: SourcesResponseSchema.parse({ sources: page, next_cursor: next }) };
  }

  async function source(id: string): Promise<Outcome<SourceDetail>> {
    const found = UUID.test(id) ? await deps.catalogue.getSource(id.toLowerCase()) : null;
    if (!found) return { ok: false, type: 'not-found', detail: 'No served source has this id.' };
    return { ok: true, value: SourceDetailSchema.parse(found) };
  }

  async function documents(input: unknown): Promise<Outcome<DocumentsResponse>> {
    const parsed = DocumentsRequestSchema.safeParse(input);
    if (!parsed.success) return invalid(parsed.error);
    const request = parsed.data;
    const paging = pageOf(request);
    if ('ok' in paging) return paging;
    const rows = await deps.catalogue.listDocuments({ types: request.type, language: request.lang, programme: paging.programme, tags: request.tags }, { after: paging.after, limit: paging.limit + 1 });
    const { page, next } = cursorAfter(rows, paging.limit, row => row.id);
    return { ok: true, value: DocumentsResponseSchema.parse({ documents: page, next_cursor: next }) };
  }

  async function document(id: string): Promise<Outcome<DocumentDetail>> {
    const found = UUID.test(id) ? await deps.catalogue.getDocument(id.toLowerCase()) : null;
    if (!found) return { ok: false, type: 'not-found', detail: 'No served source has this id.' };
    return { ok: true, value: DocumentDetailSchema.parse(found) };
  }

  async function tags(): Promise<Outcome<TagsResponse>> {
    return { ok: true, value: TagsResponseSchema.parse({ tags: await deps.catalogue.listTags() }) };
  }

  return { context, sources, source, documents, document, tags };
}
