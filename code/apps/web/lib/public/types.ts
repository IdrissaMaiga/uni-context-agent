import type { AssembledContext, GateDecision, RetrievalTrace } from '@rag/retrieval';
import type { ConfigurationInfo, DocumentDetail, DocumentSummary, DocumentType, Language, RetrievalFilters, SourceDetail, SourceSummary, TagOut } from '@rag/shared';

// The seams of the public API (architecture.md, Section 6.6). The retrieval and the database are
// reached only through these two interfaces, so the tests run without a database and without a
// network, and nothing else of the application (no session store, no Neptun tool, no generator)
// is in reach of the API.

export type RetrieverState =
  | { ready: false; reason: string }
  | {
      ready: true;
      // Changes with every new index generation or configuration; the cache is keyed with it
      generationKey: string;
      configuration: ConfigurationInfo;
      // Model calls behind one retrieval: the query embedding, and the rerank call when reranking is on
      modelCallsPerQuery: number;
    };

export interface PublicRetrievalRequest {
  query: string;
  language: Language;
  filters: RetrievalFilters;
  budget: number;
}

export interface PublicRetrieval {
  context: AssembledContext;
  trace: RetrievalTrace;
  // The evidence gate of Section 6.4 on the trace
  gate: GateDecision;
}

export interface PublicRetriever {
  state(): Promise<RetrieverState>;
  retrieve(request: PublicRetrievalRequest): Promise<PublicRetrieval>;
}

// What a context block needs of its document version beyond the chunk's own provenance
export interface VersionMeta {
  documentVersionId: string;
  version: number;
  fetchedAt: Date;
  mimeType: string;
  documentType: DocumentType;
  // The type of the source (Section 4.1), from the MIME type, the address and the registry kind
  sourceType: SourceSummary['type'];
  // The tags of the document: its own and those of its source
  tags: string[];
}

export interface DocumentFilters {
  types?: DocumentType[] | undefined;
  language?: Language | undefined;
  programme?: string | undefined;
  tags?: string[] | undefined;
}

// The filters of the sources catalogue: the source types beside the categories (document types)
export interface SourceFilters extends Omit<DocumentFilters, 'types'> {
  sourceTypes?: Array<SourceSummary['type']> | undefined;
  categories?: DocumentType[] | undefined;
}

export interface CorpusOverview {
  documents: number;
  byType: Partial<Record<DocumentType, number>>;
  byLanguage: Partial<Record<Language, number>>;
  lastUpdated: Date | null;
}

// The served public sources only: status active or missing, and not internal (Document.isPublic,
// Sections 4.1 and 6.6); a pasted text stays internal until an administrator marks it public
export interface PublicCatalogue {
  versionMeta(documentVersionIds: readonly string[]): Promise<Map<string, VersionMeta>>;
  // The versions of the served public documents that carry any of the tags
  versionIdsWithTags(slugs: readonly string[]): Promise<string[]>;
  // The versions of the served public documents while at least one served document is internal;
  // null when none is, so that the context runs the evaluated retrieval without a version filter
  publicVersionIds(): Promise<string[] | null>;
  // Ordered by id; `after` is the id of the last source of the previous page
  listSources(filters: SourceFilters, page: { after?: string | undefined; limit: number }): Promise<SourceSummary[]>;
  getSource(id: string): Promise<SourceDetail | null>;
  // Ordered by id; `after` is the id of the last document of the previous page
  listDocuments(filters: DocumentFilters, page: { after?: string | undefined; limit: number }): Promise<DocumentSummary[]>;
  getDocument(id: string): Promise<DocumentDetail | null>;
  listTags(): Promise<TagOut[]>;
  overview(): Promise<CorpusOverview>;
}
