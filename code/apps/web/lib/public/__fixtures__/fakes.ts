import type { AssembledContext, ContextBlock, GateDecision, RetrievalTrace } from '@rag/retrieval';
import type { DocumentDetail, DocumentSummary, SourceDetail, SourceSummary, TagOut } from '@rag/shared';
import { createPublicApi, type PublicApiDependencies } from '../api.ts';
import type { CorpusOverview, PublicCatalogue, PublicRetrievalRequest, PublicRetriever, RetrieverState, VersionMeta } from '../types.ts';

// Fakes of the two seams of the public API: a retriever that returns a fixed context and records
// its requests, and an in-memory catalogue of two public sources (and, on request, an internal
// pasted text that the catalogue never shows). No database and no network.

export const DOC_TVSZ = '01900000-0000-7000-8000-000000000001';
export const DOC_CAL = '01900000-0000-7000-8000-000000000002';
export const VER_TVSZ = '01900000-0000-7000-8000-0000000000a1';
export const VER_CAL = '01900000-0000-7000-8000-0000000000a2';
// An internal source: a pasted text that is not public
export const DOC_NOTE = '01900000-0000-7000-8000-000000000003';
export const VER_NOTE = '01900000-0000-7000-8000-0000000000a3';

export function block(citation: number, rank: number, overrides: Partial<ContextBlock> = {}): ContextBlock {
  return {
    chunkId: `chunk-${rank}`,
    documentId: DOC_TVSZ,
    documentVersionId: VER_TVSZ,
    title: 'Tanulmányi és Vizsgaszabályzat',
    url: 'https://uni-obuda.hu/tvsz.pdf',
    language: 'hu',
    headingPath: ['III. fejezet', 'Vizsgák'],
    sectionNumber: '45. §',
    page: 23,
    validFrom: '2025-09-01',
    validTo: null,
    text: 'A vizsgára a vizsga napját megelőző munkanap 12 óráig lehet jelentkezni.',
    tokenCount: 120,
    bodyStart: 0,
    bodyEnd: 100,
    citation,
    rank,
    ...overrides
  };
}

export const defaultBlocks = (): ContextBlock[] => [
  block(1, 1),
  block(2, 2, {
    chunkId: 'chunk-cal',
    documentId: DOC_CAL,
    documentVersionId: VER_CAL,
    title: 'A tanév rendje',
    url: 'https://uni-obuda.hu/calendar.html',
    sectionNumber: null,
    page: null,
    headingPath: ['Vizsgaidőszak'],
    text: 'A vizsgaidőszak 2026. december 14-én kezdődik.',
    tokenCount: 80
  })
];

export const trace = (): RetrievalTrace =>
  ({
    method: 'hybrid',
    rrfK: 10,
    candidates: 30,
    filters: {},
    bm25: [],
    dense: [],
    densePerLanguage: {},
    bestSimilarity: 0.88,
    reranked: false,
    rerankServedBy: null,
    bestRerankScore: null,
    timings: { bm25Ms: 1, denseMs: 1, rerankMs: 0, totalMs: 2 }
  }) as RetrievalTrace;

export interface FakeRetriever extends PublicRetriever {
  requests: PublicRetrievalRequest[];
  setGeneration(generation: number): void;
  setGate(gate: GateDecision): void;
  setState(state: RetrieverState | null): void;
}

export function fakeRetriever(blocks: ContextBlock[] = defaultBlocks()): FakeRetriever {
  const requests: PublicRetrievalRequest[] = [];
  let generation = 3;
  let gate: GateDecision = { passed: true, scale: 'cosine', score: 0.88, threshold: 0.8 };
  let override: RetrieverState | null = null;
  return {
    requests,
    setGeneration: value => {
      generation = value;
    },
    setGate: value => {
      gate = value;
    },
    setState: value => {
      override = value;
    },
    async state() {
      return (
        override ?? {
          ready: true,
          generationKey: `generation-${generation}`,
          configuration: {
            chunking: 'structure-512-64',
            embedding: 'intfloat/multilingual-e5-large',
            retrieval: 'hybrid-rrf-k10',
            reranking: false,
            reranker: null,
            index_generation: generation
          },
          modelCallsPerQuery: 1
        }
      );
    },
    async retrieve(request) {
      requests.push(request);
      const context: AssembledContext = {
        blocks,
        rankedChunkIds: blocks.map(item => item.chunkId),
        usedTokens: blocks.reduce((sum, item) => sum + item.tokenCount, 0),
        budget: request.budget,
        dropped: []
      };
      return { context, trace: trace(), gate };
    }
  };
}

const summaries: DocumentSummary[] = [
  {
    id: DOC_TVSZ,
    title: 'Tanulmányi és Vizsgaszabályzat',
    type: 'regulation',
    language: 'hu',
    programmes: [],
    tags: ['exams'],
    valid_from: '2025-09-01',
    valid_to: null,
    status: 'active',
    url: 'https://uni-obuda.hu/tvsz.pdf',
    current_version: { version: 3, fetched_at: '2026-10-18T03:00:00Z', page_count: 60, mime_type: 'application/pdf' },
    language_version_id: null
  },
  {
    id: DOC_CAL,
    title: 'A tanév rendje',
    type: 'calendar',
    language: 'hu',
    programmes: [],
    tags: [],
    valid_from: '2026-08-31',
    valid_to: '2027-02-05',
    status: 'active',
    url: 'https://uni-obuda.hu/calendar.html',
    current_version: { version: 1, fetched_at: '2026-10-12T03:00:00Z', page_count: null, mime_type: 'text/html' },
    language_version_id: null
  }
];

// The same two sources in the shape of /api/v1/sources
const sourceOf = (summary: DocumentSummary): SourceSummary => ({
  source_id: summary.id,
  title: summary.title,
  type: summary.current_version?.mime_type === 'application/pdf' ? 'pdf' : 'web_page',
  category: summary.type,
  language: summary.language,
  programmes: summary.programmes,
  tags: summary.tags,
  valid_from: summary.valid_from,
  valid_to: summary.valid_to,
  status: summary.status,
  url: summary.url,
  website: summary.id === DOC_CAL ? { source_id: '01900000-0000-7000-8000-0000000000f1', title: 'Tanév rendje', url: 'https://uni-obuda.hu/tanev' } : null,
  current_version: summary.current_version,
  language_version_id: summary.language_version_id
});

export interface FakeCatalogue extends PublicCatalogue {
  calls: string[];
}

// With `internal`, a served pasted text that is not public exists beside the two public sources
export function fakeCatalogue(tags: TagOut[] = [], options: { internal?: boolean } = {}): FakeCatalogue {
  const calls: string[] = [];
  const meta: Record<string, VersionMeta> = {
    [VER_TVSZ]: { documentVersionId: VER_TVSZ, version: 3, fetchedAt: new Date('2026-10-18T03:00:00Z'), mimeType: 'application/pdf', documentType: 'regulation', sourceType: 'pdf', tags: ['exams'] },
    [VER_CAL]: { documentVersionId: VER_CAL, version: 1, fetchedAt: new Date('2026-10-12T03:00:00Z'), mimeType: 'text/html', documentType: 'calendar', sourceType: 'web_page', tags: [] }
  };
  // The internal pasted text carries the tag too, so a tag filter alone would admit it
  if (options.internal) meta[VER_NOTE] = { documentVersionId: VER_NOTE, version: 1, fetchedAt: new Date('2026-10-19T08:00:00Z'), mimeType: 'text/plain', documentType: 'procedure', sourceType: 'text', tags: ['exams'] };
  return {
    calls,
    async versionMeta(ids) {
      calls.push('versionMeta');
      return new Map(ids.flatMap(id => (meta[id] ? [[id, meta[id]] as const] : [])));
    },
    async versionIdsWithTags(slugs) {
      calls.push('versionIdsWithTags');
      return Object.values(meta)
        .filter(item => item.tags.some(tag => slugs.includes(tag)))
        .map(item => item.documentVersionId);
    },
    async publicVersionIds() {
      calls.push('publicVersionIds');
      return options.internal ? [VER_TVSZ, VER_CAL] : null;
    },
    async listSources(filters, page) {
      calls.push('listSources');
      return summaries
        .map(sourceOf)
        .filter(item => !filters.sourceTypes || filters.sourceTypes.includes(item.type))
        .filter(item => !filters.categories || filters.categories.includes(item.category))
        .filter(item => !filters.language || item.language === filters.language)
        .filter(item => !filters.tags || item.tags.some(tag => filters.tags!.includes(tag)))
        .filter(item => !page.after || item.source_id > page.after)
        .slice(0, page.limit);
    },
    async getSource(id): Promise<SourceDetail | null> {
      calls.push('getSource');
      const found = summaries.find(item => item.id === id);
      if (!found) return null;
      return { ...sourceOf(found), versions: [{ ...found.current_version!, superseded_at: null, current: true }] };
    },
    async listDocuments(filters, page) {
      calls.push('listDocuments');
      return summaries
        .filter(item => !filters.types || filters.types.includes(item.type))
        .filter(item => !filters.language || item.language === filters.language)
        .filter(item => !filters.tags || item.tags.some(tag => filters.tags!.includes(tag)))
        .filter(item => !page.after || item.id > page.after)
        .slice(0, page.limit);
    },
    async getDocument(id): Promise<DocumentDetail | null> {
      calls.push('getDocument');
      const found = summaries.find(item => item.id === id);
      if (!found) return null;
      return {
        ...found,
        source: { name: 'Szabályzatok', kind: 'listing', url: 'https://uni-obuda.hu/szabalyzatok' },
        versions: [{ ...found.current_version!, superseded_at: null, current: true }]
      };
    },
    async listTags() {
      calls.push('listTags');
      return tags;
    },
    async overview(): Promise<CorpusOverview> {
      calls.push('overview');
      return { documents: 2, byType: { regulation: 1, calendar: 1 }, byLanguage: { hu: 2 }, lastUpdated: new Date('2026-10-18T03:00:00Z') };
    }
  };
}

export const BASE = 'https://uni-context-agent.iditechs.com';

export interface TestApiOptions extends Partial<PublicApiDependencies> {
  retriever?: FakeRetriever;
  catalogue?: FakeCatalogue;
}

export function testApi(options: TestApiOptions = {}) {
  const retriever = options.retriever ?? fakeRetriever();
  const catalogue = options.catalogue ?? fakeCatalogue();
  const log: unknown[] = [];
  let ids = 0;
  let clock = new Date('2026-10-19T10:00:30Z').getTime();
  const api = createPublicApi({
    baseUrl: BASE,
    perIp: [
      { name: 'minute', limit: 20, windowSeconds: 60 },
      { name: 'day', limit: 500, windowSeconds: 86_400 }
    ],
    dailyModelCalls: 2000,
    now: () => new Date(clock),
    requestId: () => `00000000-0000-4000-8000-${String(++ids).padStart(12, '0')}`,
    log: record => log.push(record),
    ...options,
    retriever,
    catalogue
  });
  const advance = (seconds: number) => {
    clock += seconds * 1000;
  };
  return { api, retriever, catalogue, log, advance };
}

export function get(path: string, headers: Record<string, string> = {}): Request {
  return new Request(`${BASE}${path}`, { headers: { 'x-forwarded-for': '203.0.113.7', ...headers } });
}
