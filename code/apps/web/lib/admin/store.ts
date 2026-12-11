import type {
  Db,
  DocumentStatus,
  DocumentType,
  IngestionStage,
  IngestionStatus,
  IngestionTrigger,
  Language,
  ParseStatus,
  Prisma,
  RegistryAction,
  RegistrySubject,
  RetrievalMethod,
  ReviewPolicy,
  SourceKind
} from '@rag/db';

// The store of the admin pages and routes (architecture.md, Sections 3.1, 3.2, 4.1 and 4.3): the
// source registry with its edits, the documents with their metadata edits, review, re-index, retry
// and uploaded versions, the tag library, the ingestion jobs, the change history and the active
// configuration. Every change and its registry event are written in one transaction, under a lock
// on the row it concerns, so that two administrators cannot queue the same job twice or overwrite
// each other's edit unseen: an edit names the version it read, and a stale one is refused
// (optimistic concurrency, Section 3.2). The worker claims the queued jobs; the service never runs
// ingestion itself. The frozen snapshot of the evaluation, its source and its documents are
// read-only here: no edit, review decision, tag, upload, re-index or retry reaches them.

export const DOCUMENT_STATUSES = ['pending_review', 'active', 'excluded', 'missing'] as const satisfies readonly DocumentStatus[];
export const DOCUMENT_TYPES = ['regulation', 'curriculum', 'subject_sheet', 'timetable', 'calendar', 'procedure'] as const satisfies readonly DocumentType[];
export const LANGUAGES = ['hu', 'en'] as const satisfies readonly Language[];
// The kinds an administrator registers by address; an upload source is created with its file
export const EDITABLE_SOURCE_KINDS = ['page', 'file', 'listing'] as const satisfies readonly SourceKind[];
export const SOURCE_KINDS = ['page', 'file', 'listing', 'upload', 'text'] as const satisfies readonly SourceKind[];
// The kinds without an address the fetcher reads: an uploaded file and a pasted text
export const UNFETCHABLE_KINDS: readonly SourceKind[] = ['upload', 'text'];
// The address of a pasted text, which has no public one (Section 4.1)
export const TEXT_LOCATION_PREFIX = 'text:';
export const REVIEW_POLICIES = ['review', 'auto'] as const satisfies readonly ReviewPolicy[];
export const JOB_STATUSES = ['queued', 'running', 'succeeded', 'failed', 'skipped_unchanged'] as const satisfies readonly IngestionStatus[];
export const REGISTRY_SUBJECTS = ['source', 'document', 'tag', 'corpus', 'discovery', 'user'] as const satisfies readonly RegistrySubject[];
export const REGISTRY_ACTIONS = [
  'created',
  'edited',
  'enabled',
  'disabled',
  'fetched',
  'unchanged',
  'changed',
  'discovered',
  'approved',
  'excluded',
  'missing',
  'failed',
  'uploaded',
  'reindexed',
  'tagged',
  'untagged',
  'deleted',
  'accepted',
  'rejected'
] as const satisfies readonly RegistryAction[];
// The file types the include rule of a listing names (packages/ingestion, fetch.ts)
export const LISTING_FILE_TYPES = ['pdf', 'docx', 'xlsx', 'html'] as const;
// The stages an administrator can request for a list of sources, for the sources of a tag or for
// every source. `chunk` is not among them: a source or whole-corpus chunk job would rewrite the
// served chunk rows in place before the atomic switch of Section 5.7, so a re-chunking runs only
// through the worker's `cli build` command.
export const JOB_STAGES = ['fetch', 'index'] as const satisfies readonly IngestionStage[];
export const ACTIVE_JOB_STATUSES = ['queued', 'running'] as const satisfies readonly IngestionStatus[];
// The metadata fields of a document an administrator edits and locks (Section 4.1)
export const METADATA_FIELDS = ['title', 'documentType', 'programmes', 'language', 'validFrom', 'validTo'] as const;
export type MetadataField = (typeof METADATA_FIELDS)[number];
// The default schedule of a new source by its document type (Section 5.1): weekly for regulations,
// curricula and subject sheets, daily for deadline pages, calendars and timetables; minutes
export const DAILY = 1440;
export const WEEKLY = 10_080;
export const SCHEDULE_DEFAULTS: Readonly<Record<DocumentType, number>> = {
  regulation: WEEKLY,
  curriculum: WEEKLY,
  subject_sheet: WEEKLY,
  timetable: DAILY,
  calendar: DAILY,
  procedure: DAILY
};
export const defaultCheckInterval = (type: DocumentType | null): number => SCHEDULE_DEFAULTS[type ?? 'procedure'];

// The frozen snapshot is the upload source whose location names the snapshot; an address an
// administrator types is always http or https (packages/ingestion, types.ts)
export const SNAPSHOT_LOCATION_PREFIX = 'snapshot:';
export const isFrozenSource = (source: { kind: string; location: string }): boolean => source.kind === 'upload' && source.location.startsWith(SNAPSHOT_LOCATION_PREFIX);

export type JobStage = (typeof JOB_STAGES)[number];
export type EditableSourceKind = (typeof EDITABLE_SOURCE_KINDS)[number];

export type DocumentCounts = Record<DocumentStatus, number> & { total: number };

export interface TagRef {
  id: string;
  slug: string;
  labelHu: string;
  labelEn: string;
  colour: string | null;
}

export interface TagSummary extends TagRef {
  group: string | null;
  description: string | null;
  version: number;
  // What carries the tag now
  sources: number;
  documents: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface TagInput {
  slug: string;
  labelHu: string;
  labelEn: string;
  group: string | null;
  description: string | null;
  colour: string | null;
}

export interface SourceSummary {
  id: string;
  name: string;
  kind: SourceKind;
  location: string;
  includePrefix: string | null;
  includeTypes: string[];
  enabled: boolean;
  // Minutes between checks; null means manual only
  checkInterval: number | null;
  reviewPolicy: ReviewPolicy;
  defaultDocumentType: DocumentType | null;
  defaultProgrammes: string[];
  defaultLanguage: Language | null;
  defaultValidity: string | null;
  lastCheckedAt: Date | null;
  lastChangeAt: Date | null;
  lastStatus: string | null;
  consecutiveFailures: number;
  // The version an edit sends back in If-Match
  version: number;
  // The frozen snapshot of the evaluation, read-only here
  frozen: boolean;
  tags: TagRef[];
  documents: DocumentCounts;
}

export interface VersionSummary {
  number: number;
  contentHash: string;
  pageCount: number | null;
  ocrPages: number;
  parseStatus: ParseStatus;
  fetchedAt: Date;
}

export interface DocumentSummary {
  id: string;
  sourceId: string;
  sourceName: string;
  sourceKind: SourceKind;
  title: string;
  canonicalUrl: string;
  documentType: DocumentType;
  language: Language;
  programmes: string[];
  // ISO dates
  validFrom: string | null;
  validTo: string | null;
  status: DocumentStatus;
  lockedFields: string[];
  // The version of the document's metadata, which an edit sends back in If-Match
  metadataVersion: number;
  // The current version; null while none has been switched to
  version: VersionSummary | null;
  // The newest version when it is not the current one: a version waiting for its parse, its approval
  // or the switch, or one whose parse failed (which a retry parses again)
  newestVersion: (VersionSummary & { warnings: string[] }) | null;
  // Chunks of the current version per chunk configuration name
  chunks: Record<string, number>;
  frozen: boolean;
  // Its own tags, and those it inherits from its source (Section 4.1)
  tags: { own: TagRef[]; inherited: TagRef[] };
  // Whether the public API may serve it (Section 6.6); a pasted text starts internal
  isPublic: boolean;
}

export interface JobSummary {
  id: string;
  stage: IngestionStage;
  status: IngestionStatus;
  trigger: IngestionTrigger;
  // The scope: a document, a source, or the whole corpus when both are null
  sourceId: string | null;
  sourceName: string | null;
  documentId: string | null;
  documentTitle: string | null;
  requestedBy: { id: string; email: string } | null;
  createdAt: Date;
  startedAt: Date | null;
  finishedAt: Date | null;
  error: string | null;
  documentsCount: number;
  chunksCount: number;
  chunkConfiguration: string | null;
  embeddingConfiguration: string | null;
}

export interface EventSummary {
  id: string;
  subject: RegistrySubject;
  subjectId: string;
  // The name of the source, the title of the document or the slug of the tag, when it still exists
  subjectName: string | null;
  sourceId: string | null;
  actor: string;
  // The e-mail address of an administrator actor, when the account still exists
  actorEmail: string | null;
  action: RegistryAction;
  detail: unknown;
  at: Date;
}

export interface ConfigurationSummary {
  chunkConfiguration: string;
  embeddingConfiguration: string;
  rerankerConfiguration: string | null;
  rerankingEnabled: boolean;
  retrievalMethod: RetrievalMethod;
  contextTokenBudget: number;
  candidates: number;
  rrfK: number;
  bm25Generation: number;
  activatedAt: Date;
}

export interface Paging {
  page: number;
  pageSize: number;
}

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface SourceFilter {
  // The slug of a tag the source carries
  tag?: string | undefined;
}

export interface DocumentFilter {
  sourceId?: string | undefined;
  status?: DocumentStatus | undefined;
  documentType?: DocumentType | undefined;
  programme?: string | undefined;
  // The slug of a tag the document carries, its own or its source's
  tag?: string | undefined;
  // Part of the title, case-insensitive
  q?: string | undefined;
}

export interface JobFilter {
  status?: IngestionStatus | undefined;
  // The jobs of one source of the registry or of one document
  sourceId?: string | undefined;
  documentId?: string | undefined;
}

export interface EventFilter {
  subject?: RegistrySubject | undefined;
  subjectId?: string | undefined;
  // Every event of a source, its documents' events included
  sourceId?: string | undefined;
  action?: RegistryAction | undefined;
  // Every event of a tag: its own, and its attachment to sources and documents
  tagId?: string | undefined;
}

// The fields of a source an administrator sets (Sections 4.1 and 5.1)
export interface SourceInput {
  name: string;
  kind: EditableSourceKind;
  location: string;
  includePrefix: string | null;
  includeTypes: string[];
  checkInterval: number | null;
  reviewPolicy: ReviewPolicy;
  defaultDocumentType: DocumentType | null;
  defaultProgrammes: string[];
  defaultLanguage: Language | null;
  defaultValidity: string | null;
  enabled: boolean;
}

// A new source: without a schedule, the default of its document type applies (item 10)
export type SourceCreateInput = Omit<SourceInput, 'checkInterval'> & { checkInterval?: number | null | undefined };

export interface DocumentMetadataInput {
  title: string;
  documentType: DocumentType;
  programmes: string[];
  language: Language;
  validFrom: string | null;
  validTo: string | null;
}

// A file the handler checked and wrote to the data volume (upload.ts)
export interface StoredUpload {
  versionId: string;
  filePath: string;
  mimeType: string;
  contentHash: string;
  bytes: number;
  format: string;
  fileName: string | null;
}

// An upload source (Section 5.1): its document id is chosen first, because its address, which the
// system gives it, names it: <PUBLIC_BASE_URL>/sources/<documentId>/file
export interface UploadSourceInput {
  documentId: string;
  name: string;
  location: string;
  title: string | null;
  documentType: DocumentType | null;
  programmes: string[];
  language: Language | null;
  validity: string | null;
}

// A pasted text (Section 4.1): stored as a plain-text file and parsed as text blocks; it has no
// public address and is internal to the assistant until an administrator marks it public
export interface TextSourceInput {
  // Chosen first, as for an upload; the address is <PUBLIC_BASE_URL>/sources/<documentId>
  documentId: string;
  location: string;
  title: string;
  documentType: DocumentType | null;
  programmes: string[];
  language: Language | null;
  isPublic: boolean;
}

export type VisibilityOutcome = { kind: 'updated'; version: number } | { kind: 'not_found' } | { kind: 'protected' } | { kind: 'stale'; version: number };

export type ReindexOutcome = { kind: 'created'; jobId: string } | { kind: 'not_found' } | { kind: 'duplicate'; jobId: string } | { kind: 'protected' };
export type FetchOutcome = ReindexOutcome | { kind: 'disabled' } | { kind: 'not_fetchable' };
export type RetryOutcome = { kind: 'created'; jobId: string; versionNumber: number } | { kind: 'not_found' } | { kind: 'duplicate'; jobId: string } | { kind: 'protected' } | { kind: 'nothing_to_retry' };
export interface CreatedJob {
  jobId: string;
  // Null for the whole-corpus job
  sourceId: string | null;
}

// The sources a job request names: a list, the sources of a tag, or (null) every source
export type JobScope = { sourceIds: readonly string[] } | { tag: string } | null;

export type JobsOutcome =
  | { kind: 'created'; jobs: CreatedJob[] }
  | { kind: 'unknown_source'; sourceId: string }
  | { kind: 'unknown_tag'; tag: string }
  | { kind: 'disabled'; sourceId: string }
  // No enabled source with an address to fetch (of the tag)
  | { kind: 'no_sources' }
  // The source with the queued or running job of the stage; null for the whole corpus
  | { kind: 'duplicate'; jobId: string; sourceId: string | null }
  | { kind: 'no_configuration' };

export type CreateSourceOutcome = { kind: 'created'; id: string; version: number } | { kind: 'duplicate_location'; sourceId: string };
export type UploadSourceOutcome = { kind: 'created'; id: string; documentId: string; jobId: string } | { kind: 'duplicate_location'; sourceId: string };
export type UploadVersionOutcome =
  | { kind: 'created'; versionNumber: number; jobId: string }
  | { kind: 'not_found' }
  | { kind: 'protected' }
  // The file is the same as the newest version
  | { kind: 'unchanged'; versionNumber: number };
export type UpdateSourceOutcome =
  | { kind: 'updated'; version: number; changed: string[] }
  | { kind: 'not_found' }
  | { kind: 'stale'; version: number }
  // The frozen snapshot of the evaluation, or the address of an upload source
  | { kind: 'protected' }
  | { kind: 'duplicate_location'; sourceId: string };
export type UpdateDocumentOutcome =
  | { kind: 'updated'; version: number; changed: MetadataField[]; locked: string[]; jobId: string | null }
  | { kind: 'not_found' }
  | { kind: 'protected' }
  | { kind: 'stale'; version: number };
export type ReviewOutcome = { kind: 'done'; version: number; jobId: string } | { kind: 'not_found' } | { kind: 'protected' } | { kind: 'invalid_status'; status: DocumentStatus };
export type TagOutcome = { kind: 'done'; id: string; version: number; jobs: number } | { kind: 'not_found' } | { kind: 'stale'; version: number } | { kind: 'duplicate_slug'; tagId: string };
export type DeleteTagOutcome = { kind: 'deleted' } | { kind: 'not_found' } | { kind: 'stale'; version: number } | { kind: 'in_use'; sources: number; documents: number };
export type SetTagsOutcome =
  | { kind: 'done'; version: number; tagged: string[]; untagged: string[]; jobId: string | null }
  | { kind: 'not_found' }
  | { kind: 'protected' }
  | { kind: 'stale'; version: number }
  | { kind: 'unknown_tag'; tagId: string };

export interface AdminStore {
  listSources(filter?: SourceFilter): Promise<SourceSummary[]>;
  getSource(id: string): Promise<SourceSummary | null>;
  createSource(input: SourceCreateInput, actorId: string): Promise<CreateSourceOutcome>;
  // An upload source with its document and first version, and the parse job of the version
  createUploadSource(input: UploadSourceInput, file: StoredUpload, actorId: string): Promise<UploadSourceOutcome>;
  // A pasted text with its document and first version, and the parse job of the version
  createTextSource(input: TextSourceInput, file: StoredUpload, actorId: string): Promise<UploadSourceOutcome>;
  // Whether the public API may serve a document, against its metadata version
  setDocumentVisibility(id: string, expectedVersion: number, isPublic: boolean, actorId: string): Promise<VisibilityOutcome>;
  // A partial edit against the version the administrator read; enabling and disabling are edits too
  updateSource(id: string, expectedVersion: number, patch: Partial<SourceInput>, actorId: string): Promise<UpdateSourceOutcome>;
  listDocuments(filter: DocumentFilter, paging: Paging): Promise<Page<DocumentSummary>>;
  getDocument(id: string): Promise<DocumentSummary | null>;
  // The programmes the documents carry, for the filter
  documentProgrammes(): Promise<string[]>;
  // A metadata edit: the changed fields are locked against the fetcher, `unlock` returns fields to
  // derivation, and an index job of the document follows, which also derives an unlocked field again (Section 5.6)
  updateDocument(id: string, expectedVersion: number, patch: Partial<DocumentMetadataInput>, unlock: readonly MetadataField[], actorId: string): Promise<UpdateDocumentOutcome>;
  // Approval serves a document under review (or excluded) and excluding takes it out; each queues an index job
  approveDocument(id: string, actorId: string): Promise<ReviewOutcome>;
  excludeDocument(id: string, actorId: string): Promise<ReviewOutcome>;
  // A new version uploaded by hand, with the parse job that takes it to the switch
  uploadVersion(documentId: string, file: StoredUpload, actorId: string): Promise<UploadVersionOutcome>;
  // The parse of the newest version again, when it is not the current one (a failed parse among them)
  requestRetry(documentId: string, actorId: string): Promise<RetryOutcome>;
  // Newest first
  listJobs(filter: JobFilter, paging: Paging): Promise<Page<JobSummary>>;
  listEvents(filter: EventFilter, paging: Paging): Promise<Page<EventSummary>>;
  activeConfiguration(): Promise<ConfigurationSummary | null>;
  // An index job for one document, with a `reindexed` event on the document
  requestReindex(documentId: string, actorId: string): Promise<ReindexOutcome>;
  // A fetch job for one enabled source, with a `fetched` event (requested) on the source; the
  // fetcher records what the check found when it runs
  requestFetch(sourceId: string, actorId: string): Promise<FetchOutcome>;
  // One job per source of the scope, or for null: the whole-corpus index job, or a fetch of every enabled source
  requestJobs(stage: JobStage, scope: JobScope, actorId: string): Promise<JobsOutcome>;
  // The tag library (Section 4.1)
  listTags(): Promise<TagSummary[]>;
  getTag(id: string): Promise<TagSummary | null>;
  createTag(input: TagInput, actorId: string): Promise<TagOutcome>;
  // An edit of a slug re-indexes everything that carries the tag, since the chunk rows hold slugs
  updateTag(id: string, expectedVersion: number, patch: Partial<TagInput>, actorId: string): Promise<TagOutcome>;
  // Only a tag that nothing carries leaves the library
  deleteTag(id: string, expectedVersion: number, actorId: string): Promise<DeleteTagOutcome>;
  // The whole tag set of a source or a document, against its version; an index job follows
  setSourceTags(sourceId: string, expectedVersion: number, tagIds: readonly string[], actorId: string): Promise<SetTagsOutcome>;
  setDocumentTags(documentId: string, expectedVersion: number, tagIds: readonly string[], actorId: string): Promise<SetTagsOutcome>;
}

export function documentCounts(rows: ReadonlyArray<{ status: DocumentStatus; count: number }>): DocumentCounts {
  const counts: DocumentCounts = { pending_review: 0, active: 0, excluded: 0, missing: 0, total: 0 };
  for (const row of rows) {
    counts[row.status] += row.count;
    counts.total += row.count;
  }
  return counts;
}

export function chunkCounts(rows: ReadonlyArray<{ chunkConfiguration: string; count: number }>): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const row of rows) counts[row.chunkConfiguration] = (counts[row.chunkConfiguration] ?? 0) + row.count;
  return counts;
}

export const isoDate = (date: Date | null): string | null => (date ? date.toISOString().slice(0, 10) : null);
const dateOf = (iso: string | null | undefined): Date | null => (iso ? new Date(`${iso}T00:00:00Z`) : null);
const sameValue = (x: unknown, y: unknown) => JSON.stringify(x) === JSON.stringify(y);

// The fields of a source edit that differ from the source, with their old and new values
export function sourceChanges(current: SourceInput, patch: Partial<SourceInput>): Record<string, { from: unknown; to: unknown }> {
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  for (const [field, value] of Object.entries(patch) as Array<[keyof SourceInput, unknown]>) {
    if (value !== undefined && !sameValue(current[field], value)) changes[field] = { from: current[field], to: value };
  }
  return changes;
}

// The metadata fields of an edit that differ from the document
export function metadataChanges(current: DocumentMetadataInput, patch: Partial<DocumentMetadataInput>): Partial<Record<MetadataField, { from: unknown; to: unknown }>> {
  const changes: Partial<Record<MetadataField, { from: unknown; to: unknown }>> = {};
  for (const field of METADATA_FIELDS) {
    const value = patch[field];
    if (value !== undefined && !sameValue(current[field], value)) changes[field] = { from: current[field], to: value };
  }
  return changes;
}

// The locks after an edit: every changed field is locked, an unlocked field returns to derivation
// unless the same edit changed it
export function nextLocks(locked: readonly string[], changed: readonly string[], unlock: readonly string[]): string[] {
  const set = new Set([...locked, ...changed]);
  for (const field of unlock) if (!changed.includes(field)) set.delete(field);
  return METADATA_FIELDS.filter(field => set.has(field));
}

// The action of a source edit in the history: enabling and disabling have their own (gap 3)
export function sourceEditAction(changes: Record<string, { from: unknown; to: unknown }>): 'enabled' | 'disabled' | 'edited' {
  if (Object.keys(changes).length === 1 && changes.enabled) return changes.enabled.to === true ? 'enabled' : 'disabled';
  if (changes.enabled?.to === false) return 'disabled';
  return 'edited';
}

// The schedule of a new source: the one given, or the default of its document type
export const scheduleOf = (input: SourceCreateInput): number | null => (input.checkInterval === undefined ? defaultCheckInterval(input.defaultDocumentType) : input.checkInterval);

export const sourceInputOf = (source: Omit<SourceSummary, 'documents' | 'tags' | 'frozen'>): SourceInput => ({
  name: source.name,
  kind: source.kind as EditableSourceKind,
  location: source.location,
  includePrefix: source.includePrefix,
  includeTypes: source.includeTypes,
  checkInterval: source.checkInterval,
  reviewPolicy: source.reviewPolicy,
  defaultDocumentType: source.defaultDocumentType,
  defaultProgrammes: source.defaultProgrammes,
  defaultLanguage: source.defaultLanguage,
  defaultValidity: source.defaultValidity,
  enabled: source.enabled
});

// Tags by slug order
export const bySlug = (x: { slug: string }, y: { slug: string }) => (x.slug < y.slug ? -1 : x.slug > y.slug ? 1 : 0);

// The client inside an interactive transaction
type Tx = Parameters<Parameters<Db['$transaction']>[0]>[0];

interface ActiveIds {
  chunkConfigurationId: string | null;
  embeddingConfigurationId: string | null;
}

async function activeIds(tx: Tx): Promise<ActiveIds | null> {
  return tx.activeConfiguration.findUnique({ where: { id: 1 }, select: { chunkConfigurationId: true, embeddingConfigurationId: true } });
}

// A job of the stage with exactly this scope (a null id means "none", not "any") in one of the statuses
async function activeJob(tx: Tx, scope: { sourceId: string | null; documentId: string | null }, stage: IngestionStage, statuses: readonly IngestionStatus[] = ACTIVE_JOB_STATUSES): Promise<{ id: string } | null> {
  return tx.ingestionJob.findFirst({ where: { ...scope, stage, status: { in: [...statuses] } }, select: { id: true } });
}

async function createJob(
  tx: Tx,
  data: { stage: IngestionStage; sourceId: string | null; documentId: string | null; requestedById: string; ids: ActiveIds | null }
): Promise<string> {
  const job = await tx.ingestionJob.create({
    data: {
      stage: data.stage,
      status: 'queued',
      trigger: 'administrator',
      sourceId: data.sourceId,
      documentId: data.documentId,
      requestedById: data.requestedById,
      chunkConfigurationId: data.ids?.chunkConfigurationId ?? null,
      embeddingConfigurationId: data.ids?.embeddingConfigurationId ?? null
    },
    select: { id: true }
  });
  return job.id;
}

// The job that follows a change: a queued one of the same scope is reused, since it has not read
// the change yet; a running one may have, so another is queued behind it
async function queueJob(tx: Tx, stage: IngestionStage, scope: { sourceId: string | null; documentId: string | null }, actorId: string): Promise<string> {
  const queued = await activeJob(tx, scope, stage, ['queued']);
  if (queued) return queued.id;
  return createJob(tx, { stage, ...scope, requestedById: actorId, ids: await activeIds(tx) });
}

const queueDocumentIndex = (tx: Tx, documentId: string, sourceId: string, actorId: string) => queueJob(tx, 'index', { sourceId, documentId }, actorId);

const isUniqueViolation = (error: unknown) => (error as { code?: string } | null)?.code === 'P2002';

const TAG_REF_SELECT = { id: true, slug: true, labelHu: true, labelEn: true, colour: true } as const;
const TAG_LINKS = { select: { tag: { select: TAG_REF_SELECT } } } as const;
const tagRefs = (links: ReadonlyArray<{ tag: TagRef }>): TagRef[] => links.map(link => link.tag).sort(bySlug);

const SOURCE_SELECT = {
  id: true,
  name: true,
  kind: true,
  location: true,
  includePrefix: true,
  includeTypes: true,
  enabled: true,
  checkInterval: true,
  reviewPolicy: true,
  defaultDocumentType: true,
  defaultProgrammes: true,
  defaultLanguage: true,
  defaultValidity: true,
  lastCheckedAt: true,
  lastChangeAt: true,
  lastStatus: true,
  consecutiveFailures: true,
  version: true,
  tags: TAG_LINKS
} as const;

type SourceRow = Prisma.SourceGetPayload<{ select: typeof SOURCE_SELECT }>;

const VERSION_SELECT = { id: true, version: true, contentHash: true, pageCount: true, ocrPages: true, parseStatus: true, fetchedAt: true, parseWarnings: true } as const;

const DOCUMENT_INCLUDE = {
  source: { select: { name: true, kind: true, location: true, tags: TAG_LINKS } },
  tags: TAG_LINKS,
  currentVersion: { select: VERSION_SELECT },
  versions: { orderBy: { version: 'desc' as const }, take: 1, select: VERSION_SELECT }
} as const;

type DocumentRow = Prisma.DocumentGetPayload<{ include: typeof DOCUMENT_INCLUDE }>;

function tagWhere(slug: string): Prisma.DocumentWhereInput {
  return { OR: [{ tags: { some: { tag: { slug } } } }, { source: { tags: { some: { tag: { slug } } } } }] };
}

function documentWhere(filter: DocumentFilter): Prisma.DocumentWhereInput {
  return {
    ...(filter.sourceId !== undefined && { sourceId: filter.sourceId }),
    ...(filter.status !== undefined && { status: filter.status }),
    ...(filter.documentType !== undefined && { documentType: filter.documentType }),
    ...(filter.programme !== undefined && { programmes: { has: filter.programme } }),
    ...(filter.q !== undefined && { title: { contains: filter.q, mode: 'insensitive' as const } }),
    ...(filter.tag !== undefined && tagWhere(filter.tag))
  };
}

function eventWhere(filter: EventFilter): Prisma.RegistryEventWhereInput {
  return {
    ...(filter.subject !== undefined && { subject: filter.subject }),
    ...(filter.subjectId !== undefined && { subjectId: filter.subjectId }),
    ...(filter.sourceId !== undefined && { sourceId: filter.sourceId }),
    ...(filter.action !== undefined && { action: filter.action }),
    ...(filter.tagId !== undefined && { OR: [{ subject: 'tag' as const, subjectId: filter.tagId }, { detail: { path: ['tagId'], equals: filter.tagId } }] })
  };
}

const versionSummary = (version: { version: number; contentHash: string; pageCount: number | null; ocrPages: number[]; parseStatus: ParseStatus; fetchedAt: Date }): VersionSummary => ({
  number: version.version,
  contentHash: version.contentHash,
  pageCount: version.pageCount,
  ocrPages: version.ocrPages.length,
  parseStatus: version.parseStatus,
  fetchedAt: version.fetchedAt
});

// The tags of a set, with the ones that are not in the library
async function tagsById(tx: Tx, tagIds: readonly string[]): Promise<{ found: TagRef[]; unknown: string | null }> {
  const unique = [...new Set(tagIds)];
  const found = await tx.tag.findMany({ where: { id: { in: unique } }, select: TAG_REF_SELECT });
  const known = new Set(found.map(tag => tag.id));
  return { found, unknown: unique.find(id => !known.has(id)) ?? null };
}

export function prismaAdminStore(db: Db): AdminStore {
  async function documentSummaries(documents: DocumentRow[]): Promise<DocumentSummary[]> {
    const versionIds = documents.flatMap(document => (document.currentVersionId ? [document.currentVersionId] : []));
    const [chunkRows, configurations] = await Promise.all([
      versionIds.length === 0 ? [] : db.chunk.groupBy({ by: ['documentVersionId', 'chunkConfigurationId'], where: { documentVersionId: { in: versionIds } }, _count: { _all: true } }),
      db.chunkConfiguration.findMany({ select: { id: true, name: true } })
    ]);
    const names = new Map(configurations.map(configuration => [configuration.id, configuration.name]));
    return documents.map(document => {
      const newest = document.versions[0];
      return {
        id: document.id,
        sourceId: document.sourceId,
        sourceName: document.source.name,
        sourceKind: document.source.kind,
        title: document.title,
        canonicalUrl: document.canonicalUrl,
        documentType: document.documentType,
        language: document.language,
        programmes: document.programmes,
        validFrom: isoDate(document.validFrom),
        validTo: isoDate(document.validTo),
        status: document.status,
        lockedFields: document.lockedFields,
        metadataVersion: document.version,
        version: document.currentVersion ? versionSummary(document.currentVersion) : null,
        newestVersion: newest && newest.id !== document.currentVersionId ? { ...versionSummary(newest), warnings: newest.parseWarnings } : null,
        chunks: chunkCounts(
          chunkRows
            .filter(row => row.documentVersionId === document.currentVersionId)
            .map(row => ({ chunkConfiguration: names.get(row.chunkConfigurationId) ?? row.chunkConfigurationId, count: row._count._all }))
        ),
        frozen: isFrozenSource(document.source),
        tags: { own: tagRefs(document.tags), inherited: tagRefs(document.source.tags) },
        isPublic: document.isPublic
      };
    });
  }

  async function sourceSummaries(sources: SourceRow[]): Promise<SourceSummary[]> {
    if (sources.length === 0) return [];
    const counts = await db.document.groupBy({ by: ['sourceId', 'status'], where: { sourceId: { in: sources.map(source => source.id) } }, _count: { _all: true } });
    return sources.map(({ tags, ...source }) => ({
      ...source,
      frozen: isFrozenSource(source),
      tags: tagRefs(tags),
      documents: documentCounts(counts.filter(row => row.sourceId === source.id).map(row => ({ status: row.status, count: row._count._all })))
    }));
  }

  // The document row locked for a change, with whether it belongs to the frozen snapshot
  async function lockDocument(tx: Tx, id: string): Promise<{ id: string; sourceId: string; status: DocumentStatus; version: number; frozen: boolean } | null> {
    const [document] = await tx.$queryRaw<{ id: string; sourceId: string; status: DocumentStatus; version: number }[]>`select id, "sourceId", status, version from "Document" where id = ${id}::uuid for update`;
    if (!document) return null;
    const source = await tx.source.findUniqueOrThrow({ where: { id: document.sourceId }, select: { kind: true, location: true } });
    return { ...document, frozen: isFrozenSource(source) };
  }

  // Review decisions share their shape: lock the row, check the status, change it, record, queue the index job
  function review(id: string, actorId: string, to: 'active' | 'excluded', allowed: readonly DocumentStatus[], action: 'approved' | 'excluded'): Promise<ReviewOutcome> {
    return db.$transaction(async tx => {
      const document = await lockDocument(tx, id);
      if (!document) return { kind: 'not_found' };
      if (document.frozen) return { kind: 'protected' };
      if (!allowed.includes(document.status)) return { kind: 'invalid_status', status: document.status };
      const version = document.version + 1;
      await tx.document.update({ where: { id }, data: { status: to, version } });
      const jobId = await queueDocumentIndex(tx, id, document.sourceId, actorId);
      await tx.registryEvent.create({ data: { subject: 'document', subjectId: id, sourceId: document.sourceId, actor: actorId, action, detail: { from: document.status, jobId } } });
      return { kind: 'done', version, jobId };
    });
  }

  // Index jobs for everything that carries a tag: one per source, one per document tagged on its own
  async function reindexTagged(tx: Tx, tagId: string, actorId: string): Promise<number> {
    const [sources, documents] = await Promise.all([
      tx.sourceTag.findMany({ where: { tagId }, select: { source: { select: { id: true, kind: true, location: true } } } }),
      tx.documentTag.findMany({ where: { tagId }, select: { document: { select: { id: true, sourceId: true, source: { select: { kind: true, location: true } } } } } })
    ]);
    const queuedSources = new Set<string>();
    for (const { source } of sources) {
      if (isFrozenSource(source)) continue;
      await queueJob(tx, 'index', { sourceId: source.id, documentId: null }, actorId);
      queuedSources.add(source.id);
    }
    let jobs = queuedSources.size;
    for (const { document } of documents) {
      if (queuedSources.has(document.sourceId) || isFrozenSource(document.source)) continue;
      await queueDocumentIndex(tx, document.id, document.sourceId, actorId);
      jobs++;
    }
    return jobs;
  }

  async function tagSummaries(where: Prisma.TagWhereInput = {}): Promise<TagSummary[]> {
    const tags = await db.tag.findMany({ where, orderBy: { slug: 'asc' }, include: { _count: { select: { sources: true, documents: true } } } });
    return tags.map(({ _count, createdById: _created, ...tag }) => ({ ...tag, sources: _count.sources, documents: _count.documents }));
  }

  async function nextVersionOf(tx: Tx, documentId: string): Promise<{ number: number; contentHash: string | null }> {
    const newest = await tx.documentVersion.findFirst({ where: { documentId }, orderBy: { version: 'desc' }, select: { version: true, contentHash: true } });
    return { number: (newest?.version ?? 0) + 1, contentHash: newest?.contentHash ?? null };
  }

  return {
    async listSources(filter = {}) {
      const where: Prisma.SourceWhereInput = filter.tag !== undefined ? { tags: { some: { tag: { slug: filter.tag } } } } : {};
      return sourceSummaries(await db.source.findMany({ where, orderBy: { name: 'asc' }, select: SOURCE_SELECT }));
    },

    async getSource(id) {
      const source = await db.source.findUnique({ where: { id }, select: SOURCE_SELECT });
      return source ? ((await sourceSummaries([source]))[0] ?? null) : null;
    },

    async createSource(input, actorId) {
      try {
        return await db.$transaction(async tx => {
          const existing = await tx.source.findFirst({ where: { location: input.location }, select: { id: true } });
          if (existing) return { kind: 'duplicate_location', sourceId: existing.id };
          const data = { ...input, checkInterval: scheduleOf(input) };
          const source = await tx.source.create({ data: { ...data, createdById: actorId, updatedById: actorId }, select: { id: true, version: true } });
          await tx.registryEvent.create({
            data: { subject: 'source', subjectId: source.id, sourceId: source.id, actor: actorId, action: 'created', detail: { ...data } as Prisma.InputJsonObject }
          });
          return { kind: 'created', id: source.id, version: source.version };
        });
      } catch (error) {
        // The unique index on the address decides a race between two administrators
        if (!isUniqueViolation(error)) throw error;
        const other = await db.source.findFirst({ where: { location: input.location }, select: { id: true } });
        return { kind: 'duplicate_location', sourceId: other?.id ?? '' };
      }
    },

    async createUploadSource(input, file, actorId) {
      try {
        return await db.$transaction(async tx => {
          const existing = await tx.source.findFirst({ where: { location: input.location }, select: { id: true } });
          if (existing) return { kind: 'duplicate_location', sourceId: existing.id };
          const source = await tx.source.create({
            data: {
              name: input.name,
              kind: 'upload',
              location: input.location,
              includeTypes: [],
              checkInterval: null,
              reviewPolicy: 'auto',
              defaultDocumentType: input.documentType,
              defaultProgrammes: input.programmes,
              defaultLanguage: input.language,
              defaultValidity: input.validity,
              enabled: true,
              createdById: actorId,
              updatedById: actorId
            },
            select: { id: true }
          });
          const locked = [...(input.title ? ['title'] : [])];
          const document = await tx.document.create({
            data: {
              id: input.documentId,
              sourceId: source.id,
              canonicalUrl: input.location,
              title: input.title ?? input.name,
              documentType: input.documentType ?? 'procedure',
              programmes: input.programmes,
              language: input.language ?? 'hu',
              status: 'active',
              lockedFields: locked
            },
            select: { id: true }
          });
          await tx.documentVersion.create({
            data: { id: file.versionId, documentId: document.id, version: 1, contentHash: file.contentHash, filePath: file.filePath, mimeType: file.mimeType, ocrPages: [], parseWarnings: [], uploadedById: actorId, parseStatus: 'pending' }
          });
          const jobId = await queueJob(tx, 'parse', { sourceId: source.id, documentId: document.id }, actorId);
          await tx.registryEvent.create({
            data: { subject: 'source', subjectId: source.id, sourceId: source.id, actor: actorId, action: 'created', detail: { name: input.name, kind: 'upload', location: input.location } }
          });
          await tx.registryEvent.create({
            data: { subject: 'document', subjectId: document.id, sourceId: source.id, actor: actorId, action: 'uploaded', detail: { versionId: file.versionId, version: 1, bytes: file.bytes, format: file.format, contentHash: file.contentHash, jobId } }
          });
          return { kind: 'created', id: source.id, documentId: document.id, jobId };
        });
      } catch (error) {
        if (!isUniqueViolation(error)) throw error;
        const other = await db.source.findFirst({ where: { location: input.location }, select: { id: true } });
        return { kind: 'duplicate_location', sourceId: other?.id ?? '' };
      }
    },

    createTextSource(input, file, actorId) {
      return db.$transaction(async tx => {
        const location = input.location;
        const source = await tx.source.create({
          data: {
            name: input.title,
            kind: 'text',
            location,
            includeTypes: [],
            checkInterval: null,
            reviewPolicy: 'auto',
            defaultDocumentType: input.documentType,
            defaultProgrammes: input.programmes,
            defaultLanguage: input.language,
            enabled: true,
            createdById: actorId,
            updatedById: actorId
          },
          select: { id: true }
        });
        const document = await tx.document.create({
          data: {
            id: input.documentId,
            sourceId: source.id,
            canonicalUrl: location,
            title: input.title,
            documentType: input.documentType ?? 'procedure',
            programmes: input.programmes,
            language: input.language ?? 'hu',
            status: 'active',
            isPublic: input.isPublic,
            // The title is set by hand; the language and the category when chosen
            lockedFields: ['title', ...(input.language ? ['language'] : []), ...(input.documentType ? ['documentType'] : [])]
          },
          select: { id: true }
        });
        await tx.documentVersion.create({
          data: { id: file.versionId, documentId: document.id, version: 1, contentHash: file.contentHash, filePath: file.filePath, mimeType: file.mimeType, ocrPages: [], parseWarnings: [], uploadedById: actorId, parseStatus: 'pending' }
        });
        const jobId = await queueJob(tx, 'parse', { sourceId: source.id, documentId: document.id }, actorId);
        await tx.registryEvent.create({ data: { subject: 'source', subjectId: source.id, sourceId: source.id, actor: actorId, action: 'created', detail: { name: input.title, kind: 'text', isPublic: input.isPublic } } });
        await tx.registryEvent.create({
          data: { subject: 'document', subjectId: document.id, sourceId: source.id, actor: actorId, action: 'uploaded', detail: { versionId: file.versionId, version: 1, bytes: file.bytes, format: file.format, contentHash: file.contentHash, jobId } }
        });
        return { kind: 'created', id: source.id, documentId: document.id, jobId };
      });
    },

    setDocumentVisibility(id, expectedVersion, isPublic, actorId) {
      return db.$transaction(async tx => {
        const document = await lockDocument(tx, id);
        if (!document) return { kind: 'not_found' };
        if (document.frozen) return { kind: 'protected' };
        if (document.version !== expectedVersion) return { kind: 'stale', version: document.version };
        const current = await tx.document.findUniqueOrThrow({ where: { id }, select: { isPublic: true } });
        if (current.isPublic === isPublic) return { kind: 'updated', version: document.version };
        const version = document.version + 1;
        await tx.document.update({ where: { id }, data: { isPublic, version } });
        await tx.registryEvent.create({ data: { subject: 'document', subjectId: id, sourceId: document.sourceId, actor: actorId, action: 'edited', detail: { changes: { isPublic: { from: current.isPublic, to: isPublic } } } } });
        return { kind: 'updated', version };
      });
    },

    async updateSource(id, expectedVersion, patch, actorId) {
      try {
        return await db.$transaction(async tx => {
          const [locked] = await tx.$queryRaw<{ id: string }[]>`select id from "Source" where id = ${id}::uuid for update`;
          if (!locked) return { kind: 'not_found' };
          const source = await tx.source.findUniqueOrThrow({ where: { id }, select: SOURCE_SELECT });
          if (isFrozenSource(source)) return { kind: 'protected' };
          // An upload source keeps its kind and its address; its name, defaults and state are edited
          if (UNFETCHABLE_KINDS.includes(source.kind) && (patch.kind !== undefined || patch.location !== undefined)) return { kind: 'protected' };
          if (source.version !== expectedVersion) return { kind: 'stale', version: source.version };
          const changes = sourceChanges(sourceInputOf(source), patch);
          const changed = Object.keys(changes);
          if (changed.length === 0) return { kind: 'updated', version: source.version, changed };
          if (changes.location) {
            const other = await tx.source.findFirst({ where: { location: patch.location!, id: { not: id } }, select: { id: true } });
            if (other) return { kind: 'duplicate_location', sourceId: other.id };
          }
          const version = source.version + 1;
          const data: Prisma.SourceUpdateInput = Object.fromEntries(changed.map(field => [field, changes[field]!.to]));
          // A new address starts without the validators and the failures of the old one
          if (changes.location) Object.assign(data, { etag: null, lastModified: null, consecutiveFailures: 0, lastStatus: null });
          await tx.source.update({ where: { id }, data: { ...data, version, updatedBy: { connect: { id: actorId } } } });
          await tx.registryEvent.create({ data: { subject: 'source', subjectId: id, sourceId: id, actor: actorId, action: sourceEditAction(changes), detail: { changes } as Prisma.InputJsonObject } });
          return { kind: 'updated', version, changed };
        });
      } catch (error) {
        if (!isUniqueViolation(error) || patch.location === undefined) throw error;
        const other = await db.source.findFirst({ where: { location: patch.location }, select: { id: true } });
        return { kind: 'duplicate_location', sourceId: other?.id ?? '' };
      }
    },

    async listDocuments(filter, paging) {
      const where = documentWhere(filter);
      const [total, documents] = await Promise.all([
        db.document.count({ where }),
        db.document.findMany({
          where,
          orderBy: [{ source: { name: 'asc' } }, { title: 'asc' }, { id: 'asc' }],
          include: DOCUMENT_INCLUDE,
          skip: (paging.page - 1) * paging.pageSize,
          take: paging.pageSize
        })
      ]);
      return { items: await documentSummaries(documents), total, ...paging };
    },

    async getDocument(id) {
      const document = await db.document.findUnique({ where: { id }, include: DOCUMENT_INCLUDE });
      return document ? ((await documentSummaries([document]))[0] ?? null) : null;
    },

    async documentProgrammes() {
      const rows = await db.$queryRaw<{ programme: string }[]>`select distinct unnest(programmes) as programme from "Document" order by 1`;
      return rows.map(row => row.programme);
    },

    updateDocument(id, expectedVersion, patch, unlock, actorId) {
      return db.$transaction(async tx => {
        const lockedRow = await lockDocument(tx, id);
        if (!lockedRow) return { kind: 'not_found' };
        if (lockedRow.frozen) return { kind: 'protected' };
        const document = await tx.document.findUniqueOrThrow({
          where: { id },
          select: { sourceId: true, title: true, documentType: true, programmes: true, language: true, validFrom: true, validTo: true, lockedFields: true, version: true }
        });
        if (document.version !== expectedVersion) return { kind: 'stale', version: document.version };
        const current: DocumentMetadataInput = { ...document, validFrom: isoDate(document.validFrom), validTo: isoDate(document.validTo) };
        const changes = metadataChanges(current, patch);
        const changed = Object.keys(changes) as MetadataField[];
        const lockedFields = nextLocks(document.lockedFields, changed, unlock);
        const unlocked = document.lockedFields.filter(field => !lockedFields.includes(field));
        if (changed.length === 0 && unlocked.length === 0) return { kind: 'updated', version: document.version, changed, locked: document.lockedFields, jobId: null };
        const version = document.version + 1;
        const data: Prisma.DocumentUpdateInput = { lockedFields, version };
        for (const field of changed) {
          const value = changes[field]!.to;
          (data as Record<string, unknown>)[field] = field === 'validFrom' || field === 'validTo' ? dateOf(value as string | null) : value;
        }
        await tx.document.update({ where: { id }, data });
        // The chunk rows and the lexical index carry their own copy of the filter fields (Section 5.6),
        // and the index job derives an unlocked field again from the current version at once
        const jobId = await queueDocumentIndex(tx, id, document.sourceId, actorId);
        await tx.registryEvent.create({
          data: { subject: 'document', subjectId: id, sourceId: document.sourceId, actor: actorId, action: 'edited', detail: { changes, locked: lockedFields, ...(unlocked.length > 0 && { unlocked }), jobId } as Prisma.InputJsonObject }
        });
        return { kind: 'updated', version, changed, locked: lockedFields, jobId };
      });
    },

    approveDocument(id, actorId) {
      return review(id, actorId, 'active', ['pending_review', 'excluded'], 'approved');
    },

    excludeDocument(id, actorId) {
      return review(id, actorId, 'excluded', ['pending_review', 'active', 'missing'], 'excluded');
    },

    uploadVersion(documentId, file, actorId) {
      return db.$transaction(async tx => {
        const document = await lockDocument(tx, documentId);
        if (!document) return { kind: 'not_found' };
        if (document.frozen) return { kind: 'protected' };
        const next = await nextVersionOf(tx, documentId);
        if (next.contentHash === file.contentHash) return { kind: 'unchanged', versionNumber: next.number - 1 };
        await tx.documentVersion.create({
          data: { id: file.versionId, documentId, version: next.number, contentHash: file.contentHash, filePath: file.filePath, mimeType: file.mimeType, ocrPages: [], parseWarnings: [], uploadedById: actorId, parseStatus: 'pending' }
        });
        const jobId = await queueJob(tx, 'parse', { sourceId: document.sourceId, documentId }, actorId);
        await tx.registryEvent.create({
          data: { subject: 'document', subjectId: documentId, sourceId: document.sourceId, actor: actorId, action: 'uploaded', detail: { versionId: file.versionId, version: next.number, bytes: file.bytes, format: file.format, contentHash: file.contentHash, jobId } }
        });
        return { kind: 'created', versionNumber: next.number, jobId };
      });
    },

    requestRetry(documentId, actorId) {
      return db.$transaction(async tx => {
        const document = await lockDocument(tx, documentId);
        if (!document) return { kind: 'not_found' };
        if (document.frozen) return { kind: 'protected' };
        const row = await tx.document.findUniqueOrThrow({ where: { id: documentId }, select: { currentVersionId: true } });
        const newest = await tx.documentVersion.findFirst({ where: { documentId }, orderBy: { version: 'desc' }, select: { id: true, version: true } });
        if (!newest || newest.id === row.currentVersionId) return { kind: 'nothing_to_retry' };
        const existing = await activeJob(tx, { sourceId: document.sourceId, documentId }, 'parse');
        if (existing) return { kind: 'duplicate', jobId: existing.id };
        const jobId = await createJob(tx, { stage: 'parse', sourceId: document.sourceId, documentId, requestedById: actorId, ids: await activeIds(tx) });
        await tx.registryEvent.create({
          data: { subject: 'document', subjectId: documentId, sourceId: document.sourceId, actor: actorId, action: 'reindexed', detail: { jobId, retry: true, stage: 'parse', versionId: newest.id, version: newest.version } }
        });
        return { kind: 'created', jobId, versionNumber: newest.version };
      });
    },

    async listJobs(filter, paging) {
      const where = {
        ...(filter.status !== undefined && { status: filter.status }),
        ...(filter.sourceId !== undefined && { sourceId: filter.sourceId }),
        ...(filter.documentId !== undefined && { documentId: filter.documentId })
      };
      const [total, jobs] = await Promise.all([
        db.ingestionJob.count({ where }),
        db.ingestionJob.findMany({
          where,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          skip: (paging.page - 1) * paging.pageSize,
          take: paging.pageSize,
          include: {
            source: { select: { name: true } },
            document: { select: { title: true } },
            requestedBy: { select: { id: true, email: true } },
            chunkConfiguration: { select: { name: true } },
            embeddingConfiguration: { select: { name: true } }
          }
        })
      ]);
      const items = jobs.map(job => ({
        id: job.id,
        stage: job.stage,
        status: job.status,
        trigger: job.trigger,
        sourceId: job.sourceId,
        sourceName: job.source?.name ?? null,
        documentId: job.documentId,
        documentTitle: job.document?.title ?? null,
        requestedBy: job.requestedBy,
        createdAt: job.createdAt,
        startedAt: job.startedAt,
        finishedAt: job.finishedAt,
        error: job.error,
        documentsCount: job.documentsCount,
        chunksCount: job.chunksCount,
        chunkConfiguration: job.chunkConfiguration?.name ?? null,
        embeddingConfiguration: job.embeddingConfiguration?.name ?? null
      }));
      return { items, total, ...paging };
    },

    async listEvents(filter, paging) {
      const where = eventWhere(filter);
      const [total, events] = await Promise.all([
        db.registryEvent.count({ where }),
        db.registryEvent.findMany({ where, orderBy: [{ at: 'desc' }, { id: 'desc' }], skip: (paging.page - 1) * paging.pageSize, take: paging.pageSize })
      ]);
      const idsOf = (subject: RegistrySubject) => [...new Set(events.filter(event => event.subject === subject).map(event => event.subjectId))];
      const actorIds = [...new Set([...events.map(event => event.actor).filter(actor => /^[0-9a-f-]{36}$/u.test(actor)), ...idsOf('user')])];
      const [sources, documents, tags, users] = await Promise.all([
        db.source.findMany({ where: { id: { in: idsOf('source') } }, select: { id: true, name: true } }),
        db.document.findMany({ where: { id: { in: idsOf('document') } }, select: { id: true, title: true } }),
        db.tag.findMany({ where: { id: { in: idsOf('tag') } }, select: { id: true, slug: true } }),
        db.user.findMany({ where: { id: { in: actorIds } }, select: { id: true, email: true } })
      ]);
      const emails = new Map(users.map(user => [user.id, user.email]));
      // An account is named by its e-mail address while it exists
      const accounts = idsOf('user').flatMap(id => (emails.has(id) ? [[id, emails.get(id)!] as const] : []));
      const names = new Map<string, string>([...sources.map(row => [row.id, row.name] as const), ...documents.map(row => [row.id, row.title] as const), ...tags.map(row => [row.id, row.slug] as const), ...accounts]);
      const items = events.map(event => ({
        id: event.id,
        subject: event.subject,
        subjectId: event.subjectId,
        subjectName: event.subject === 'corpus' ? 'whole corpus' : (names.get(event.subjectId) ?? null),
        sourceId: event.sourceId,
        actor: event.actor,
        actorEmail: emails.get(event.actor) ?? null,
        action: event.action,
        detail: event.detail ?? null,
        at: event.at
      }));
      return { items, total, ...paging };
    },

    async activeConfiguration() {
      const row = await db.activeConfiguration.findUnique({
        where: { id: 1 },
        include: { chunkConfiguration: { select: { name: true } }, embeddingConfiguration: { select: { name: true } }, rerankerConfiguration: { select: { name: true } } }
      });
      if (!row) return null;
      return {
        chunkConfiguration: row.chunkConfiguration.name,
        embeddingConfiguration: row.embeddingConfiguration.name,
        rerankerConfiguration: row.rerankerConfiguration?.name ?? null,
        rerankingEnabled: row.rerankingEnabled,
        retrievalMethod: row.retrievalMethod,
        contextTokenBudget: row.contextTokenBudget,
        candidates: row.candidates,
        rrfK: row.rrfK,
        bm25Generation: row.bm25Generation,
        activatedAt: row.activatedAt
      };
    },

    requestReindex(documentId, actorId) {
      return db.$transaction(async tx => {
        // The lock serialises two requests for the same document; the row also tells the source
        const document = await lockDocument(tx, documentId);
        if (!document) return { kind: 'not_found' };
        if (document.frozen) return { kind: 'protected' };
        const existing = await activeJob(tx, { sourceId: document.sourceId, documentId }, 'index');
        if (existing) return { kind: 'duplicate', jobId: existing.id };
        const jobId = await createJob(tx, { stage: 'index', sourceId: document.sourceId, documentId, requestedById: actorId, ids: await activeIds(tx) });
        await tx.registryEvent.create({
          data: { subject: 'document', subjectId: documentId, sourceId: document.sourceId, actor: actorId, action: 'reindexed', detail: { jobId } }
        });
        return { kind: 'created', jobId };
      });
    },

    requestFetch(sourceId, actorId) {
      return db.$transaction(async tx => {
        const [source] = await tx.$queryRaw<{ id: string; enabled: boolean; kind: SourceKind }[]>`select id, enabled, kind from "Source" where id = ${sourceId}::uuid for update`;
        if (!source) return { kind: 'not_found' };
        if (UNFETCHABLE_KINDS.includes(source.kind)) return { kind: 'not_fetchable' };
        if (!source.enabled) return { kind: 'disabled' };
        const existing = await activeJob(tx, { sourceId, documentId: null }, 'fetch');
        if (existing) return { kind: 'duplicate', jobId: existing.id };
        const jobId = await createJob(tx, { stage: 'fetch', sourceId, documentId: null, requestedById: actorId, ids: await activeIds(tx) });
        await tx.registryEvent.create({ data: { subject: 'source', subjectId: sourceId, sourceId, actor: actorId, action: 'fetched', detail: { jobId, requested: true } } });
        return { kind: 'created', jobId };
      });
    },

    requestJobs(stage, scope, actorId) {
      return db.$transaction(async tx => {
        const [ids] = await tx.$queryRaw<ActiveIds[]>`select "chunkConfigurationId", "embeddingConfigurationId" from "ActiveConfiguration" where id = 1 for update`;
        if (!ids) return { kind: 'no_configuration' };
        const action = stage === 'fetch' ? 'fetched' : 'reindexed';
        if (scope === null && stage === 'index') {
          const existing = await activeJob(tx, { sourceId: null, documentId: null }, stage);
          if (existing) return { kind: 'duplicate', jobId: existing.id, sourceId: null };
          const jobId = await createJob(tx, { stage, sourceId: null, documentId: null, requestedById: actorId, ids });
          // A whole-corpus request is recorded with the corpus as its subject and the job as its id
          await tx.registryEvent.create({ data: { subject: 'corpus', subjectId: jobId, sourceId: null, actor: actorId, action, detail: { jobId, stage } } });
          return { kind: 'created', jobs: [{ jobId, sourceId: null }] };
        }
        let ordered: string[];
        let tag: { id: string; slug: string } | null = null;
        if (scope === null || 'tag' in scope) {
          if (scope !== null) {
            tag = await tx.tag.findUnique({ where: { slug: scope.tag }, select: { id: true, slug: true } });
            if (!tag) return { kind: 'unknown_tag', tag: scope.tag };
          }
          // Every source of the scope that the stage applies to: an enabled source with an address for
          // a fetch, any source but the frozen snapshot for an index job; one that already has a job of
          // the stage queued or running is left as it is
          const where: Prisma.SourceWhereInput = {
            ...(tag && { tags: { some: { tagId: tag.id } } }),
            ...(stage === 'fetch' ? { enabled: true, kind: { in: [...EDITABLE_SOURCE_KINDS] } } : {})
          };
          const sources = (await tx.source.findMany({ where, select: { id: true, kind: true, location: true }, orderBy: { id: 'asc' } })).filter(source => !isFrozenSource(source));
          if (sources.length === 0) return { kind: 'no_sources' };
          ordered = [];
          for (const source of sources) if (!(await activeJob(tx, { sourceId: source.id, documentId: null }, stage))) ordered.push(source.id);
          if (ordered.length === 0) {
            const open = await activeJob(tx, { sourceId: sources[0]!.id, documentId: null }, stage);
            return { kind: 'duplicate', jobId: open?.id ?? '', sourceId: sources[0]!.id };
          }
        } else {
          // Locked in id order, so that two overlapping requests cannot wait for each other
          ordered = [...new Set(scope.sourceIds)].sort();
          for (const sourceId of ordered) {
            const [source] = await tx.$queryRaw<{ id: string; enabled: boolean; kind: SourceKind; location: string }[]>`select id, enabled, kind, location from "Source" where id = ${sourceId}::uuid for update`;
            if (!source) return { kind: 'unknown_source', sourceId };
            if (stage === 'fetch' && (!source.enabled || UNFETCHABLE_KINDS.includes(source.kind))) return { kind: 'disabled', sourceId };
            if (isFrozenSource(source)) return { kind: 'disabled', sourceId };
            const existing = await activeJob(tx, { sourceId, documentId: null }, stage);
            if (existing) return { kind: 'duplicate', jobId: existing.id, sourceId };
          }
        }
        const jobs: CreatedJob[] = [];
        for (const sourceId of ordered) {
          const jobId = await createJob(tx, { stage, sourceId, documentId: null, requestedById: actorId, ids });
          await tx.registryEvent.create({ data: { subject: 'source', subjectId: sourceId, sourceId, actor: actorId, action, detail: { jobId, requested: true, ...(tag && { tag: tag.slug }) } } });
          jobs.push({ jobId, sourceId });
        }
        return { kind: 'created', jobs };
      });
    },

    listTags() {
      return tagSummaries();
    },

    async getTag(id) {
      return (await tagSummaries({ id }))[0] ?? null;
    },

    async createTag(input, actorId) {
      try {
        return await db.$transaction(async tx => {
          const existing = await tx.tag.findUnique({ where: { slug: input.slug }, select: { id: true } });
          if (existing) return { kind: 'duplicate_slug', tagId: existing.id };
          const tag = await tx.tag.create({ data: { ...input, createdById: actorId }, select: { id: true, version: true } });
          await tx.registryEvent.create({ data: { subject: 'tag', subjectId: tag.id, sourceId: null, actor: actorId, action: 'created', detail: { ...input } as Prisma.InputJsonObject } });
          return { kind: 'done', id: tag.id, version: tag.version, jobs: 0 };
        });
      } catch (error) {
        if (!isUniqueViolation(error)) throw error;
        const other = await db.tag.findUnique({ where: { slug: input.slug }, select: { id: true } });
        return { kind: 'duplicate_slug', tagId: other?.id ?? '' };
      }
    },

    async updateTag(id, expectedVersion, patch, actorId) {
      try {
        return await db.$transaction(async tx => {
          const [locked] = await tx.$queryRaw<{ id: string }[]>`select id from "Tag" where id = ${id}::uuid for update`;
          if (!locked) return { kind: 'not_found' };
          const tag = await tx.tag.findUniqueOrThrow({ where: { id } });
          if (tag.version !== expectedVersion) return { kind: 'stale', version: tag.version };
          const changes: Record<string, { from: unknown; to: unknown }> = {};
          for (const [field, value] of Object.entries(patch) as Array<[keyof TagInput, unknown]>) {
            if (value !== undefined && !sameValue(tag[field], value)) changes[field] = { from: tag[field], to: value };
          }
          if (Object.keys(changes).length === 0) return { kind: 'done', id, version: tag.version, jobs: 0 };
          if (changes.slug) {
            const other = await tx.tag.findFirst({ where: { slug: patch.slug!, id: { not: id } }, select: { id: true } });
            if (other) return { kind: 'duplicate_slug', tagId: other.id };
          }
          const version = tag.version + 1;
          await tx.tag.update({ where: { id }, data: { ...Object.fromEntries(Object.entries(changes).map(([field, change]) => [field, change.to])), version } });
          // The chunk rows and the index files carry the slug: a new slug reaches them through index jobs
          const jobs = changes.slug ? await reindexTagged(tx, id, actorId) : 0;
          await tx.registryEvent.create({ data: { subject: 'tag', subjectId: id, sourceId: null, actor: actorId, action: 'edited', detail: { changes, ...(jobs > 0 && { jobs }) } as Prisma.InputJsonObject } });
          return { kind: 'done', id, version, jobs };
        });
      } catch (error) {
        if (!isUniqueViolation(error) || patch.slug === undefined) throw error;
        const other = await db.tag.findUnique({ where: { slug: patch.slug }, select: { id: true } });
        return { kind: 'duplicate_slug', tagId: other?.id ?? '' };
      }
    },

    deleteTag(id, expectedVersion, actorId) {
      return db.$transaction(async tx => {
        const [locked] = await tx.$queryRaw<{ id: string }[]>`select id from "Tag" where id = ${id}::uuid for update`;
        if (!locked) return { kind: 'not_found' };
        const tag = await tx.tag.findUniqueOrThrow({ where: { id }, select: { slug: true, labelHu: true, labelEn: true, version: true } });
        if (tag.version !== expectedVersion) return { kind: 'stale', version: tag.version };
        const [sources, documents] = await Promise.all([tx.sourceTag.count({ where: { tagId: id } }), tx.documentTag.count({ where: { tagId: id } })]);
        if (sources + documents > 0) return { kind: 'in_use', sources, documents };
        await tx.tag.delete({ where: { id } });
        await tx.registryEvent.create({ data: { subject: 'tag', subjectId: id, sourceId: null, actor: actorId, action: 'deleted', detail: { slug: tag.slug, labelHu: tag.labelHu, labelEn: tag.labelEn } } });
        return { kind: 'deleted' };
      });
    },

    setSourceTags(sourceId, expectedVersion, tagIds, actorId) {
      return db.$transaction(async tx => {
        const [locked] = await tx.$queryRaw<{ id: string; kind: SourceKind; location: string; version: number }[]>`select id, kind, location, version from "Source" where id = ${sourceId}::uuid for update`;
        if (!locked) return { kind: 'not_found' };
        if (isFrozenSource(locked)) return { kind: 'protected' };
        if (locked.version !== expectedVersion) return { kind: 'stale', version: locked.version };
        const { found, unknown } = await tagsById(tx, tagIds);
        if (unknown) return { kind: 'unknown_tag', tagId: unknown };
        const current = await tx.sourceTag.findMany({ where: { sourceId }, select: { tag: { select: TAG_REF_SELECT } } });
        const wanted = new Set(found.map(tag => tag.id));
        const had = new Set(current.map(link => link.tag.id));
        const added = found.filter(tag => !had.has(tag.id));
        const removed = current.map(link => link.tag).filter(tag => !wanted.has(tag.id));
        if (added.length === 0 && removed.length === 0) return { kind: 'done', version: locked.version, tagged: [], untagged: [], jobId: null };
        if (removed.length > 0) await tx.sourceTag.deleteMany({ where: { sourceId, tagId: { in: removed.map(tag => tag.id) } } });
        if (added.length > 0) await tx.sourceTag.createMany({ data: added.map(tag => ({ sourceId, tagId: tag.id })) });
        const version = locked.version + 1;
        await tx.source.update({ where: { id: sourceId }, data: { version, updatedBy: { connect: { id: actorId } } } });
        // Its documents inherit the tags: one index job of the source copies them into the chunk rows
        const jobId = await queueJob(tx, 'index', { sourceId, documentId: null }, actorId);
        for (const tag of added) await tx.registryEvent.create({ data: { subject: 'source', subjectId: sourceId, sourceId, actor: actorId, action: 'tagged', detail: { tagId: tag.id, tag: tag.slug, jobId } } });
        for (const tag of removed) await tx.registryEvent.create({ data: { subject: 'source', subjectId: sourceId, sourceId, actor: actorId, action: 'untagged', detail: { tagId: tag.id, tag: tag.slug, jobId } } });
        return { kind: 'done', version, tagged: added.map(tag => tag.slug), untagged: removed.map(tag => tag.slug), jobId };
      });
    },

    setDocumentTags(documentId, expectedVersion, tagIds, actorId) {
      return db.$transaction(async tx => {
        const document = await lockDocument(tx, documentId);
        if (!document) return { kind: 'not_found' };
        if (document.frozen) return { kind: 'protected' };
        if (document.version !== expectedVersion) return { kind: 'stale', version: document.version };
        const { found, unknown } = await tagsById(tx, tagIds);
        if (unknown) return { kind: 'unknown_tag', tagId: unknown };
        const current = await tx.documentTag.findMany({ where: { documentId }, select: { tag: { select: TAG_REF_SELECT } } });
        const wanted = new Set(found.map(tag => tag.id));
        const had = new Set(current.map(link => link.tag.id));
        const added = found.filter(tag => !had.has(tag.id));
        const removed = current.map(link => link.tag).filter(tag => !wanted.has(tag.id));
        if (added.length === 0 && removed.length === 0) return { kind: 'done', version: document.version, tagged: [], untagged: [], jobId: null };
        if (removed.length > 0) await tx.documentTag.deleteMany({ where: { documentId, tagId: { in: removed.map(tag => tag.id) } } });
        if (added.length > 0) await tx.documentTag.createMany({ data: added.map(tag => ({ documentId, tagId: tag.id })) });
        const version = document.version + 1;
        await tx.document.update({ where: { id: documentId }, data: { version } });
        const jobId = await queueDocumentIndex(tx, documentId, document.sourceId, actorId);
        for (const tag of added) await tx.registryEvent.create({ data: { subject: 'document', subjectId: documentId, sourceId: document.sourceId, actor: actorId, action: 'tagged', detail: { tagId: tag.id, tag: tag.slug, jobId } } });
        for (const tag of removed) await tx.registryEvent.create({ data: { subject: 'document', subjectId: documentId, sourceId: document.sourceId, actor: actorId, action: 'untagged', detail: { tagId: tag.id, tag: tag.slug, jobId } } });
        return { kind: 'done', version, tagged: added.map(tag => tag.slug), untagged: removed.map(tag => tag.slug), jobId };
      });
    }
  };
}
