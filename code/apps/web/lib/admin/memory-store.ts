import { randomUUID } from 'node:crypto';
import type { DocumentStatus, IngestionStage, IngestionStatus, IngestionTrigger, ParseStatus, RegistryAction, RegistrySubject } from '@rag/db';
import {
  ACTIVE_JOB_STATUSES,
  bySlug,
  chunkCounts,
  documentCounts,
  EDITABLE_SOURCE_KINDS,
  isFrozenSource,
  metadataChanges,
  nextLocks,
  scheduleOf,
  sourceChanges,
  sourceEditAction,
  sourceInputOf,
  type AdminStore,
  type ConfigurationSummary,
  type DocumentFilter,
  type DocumentMetadataInput,
  type DocumentSummary,
  type MetadataField,
  type Paging,
  type ReviewOutcome,
  type SetTagsOutcome,
  type SourceSummary,
  type TagInput,
  type TagRef,
  type TagSummary,
  type VersionSummary
} from './store.ts';

// An in-memory store with the behaviour of the Prisma one, for the unit tests of the handlers and
// the pages. The rows are plain records, so a test seeds them and reads the jobs and events written.

export type SourceRow = Omit<SourceSummary, 'documents' | 'tags' | 'frozen'>;

export type DocumentRow = Omit<DocumentSummary, 'sourceName' | 'sourceKind' | 'version' | 'newestVersion' | 'chunks' | 'frozen' | 'tags' | 'isPublic'> & { currentVersionId: string | null; isPublic?: boolean };

export interface VersionRow {
  id: string;
  documentId: string;
  version: number;
  contentHash: string;
  pageCount: number | null;
  ocrPages: number[];
  parseStatus: ParseStatus;
  fetchedAt: Date;
  parseWarnings?: string[];
  filePath?: string;
  mimeType?: string;
  uploadedById?: string | null;
}

export interface JobRow {
  id: string;
  stage: IngestionStage;
  status: IngestionStatus;
  trigger: IngestionTrigger;
  sourceId: string | null;
  documentId: string | null;
  requestedById: string | null;
  createdAt: Date;
  startedAt: Date | null;
  finishedAt: Date | null;
  error: string | null;
  documentsCount: number;
  chunksCount: number;
  chunkConfigurationId: string | null;
  embeddingConfigurationId: string | null;
}

export interface EventRow {
  id: string;
  subject: RegistrySubject;
  subjectId: string;
  sourceId: string | null;
  actor: string;
  action: RegistryAction;
  detail: unknown;
  at: Date;
}

export type TagRow = Omit<TagSummary, 'sources' | 'documents'>;

export type ConfigurationRow = ConfigurationSummary & { chunkConfigurationId: string; embeddingConfigurationId: string };

export interface MemoryRows {
  users: Array<{ id: string; email: string }>;
  sources: SourceRow[];
  documents: DocumentRow[];
  versions: VersionRow[];
  chunkConfigurations: Array<{ id: string; name: string }>;
  chunks: Array<{ documentVersionId: string; chunkConfigurationId: string }>;
  jobs: JobRow[];
  events: EventRow[];
  tags: TagRow[];
  sourceTags: Array<{ sourceId: string; tagId: string }>;
  documentTags: Array<{ documentId: string; tagId: string }>;
  configuration: ConfigurationRow | null;
}

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);
const pageOf = <T>(items: T[], paging: Paging) => ({ items: items.slice((paging.page - 1) * paging.pageSize, paging.page * paging.pageSize), total: items.length, ...paging });
const sameValue = (x: unknown, y: unknown) => JSON.stringify(x) === JSON.stringify(y);

export function memoryAdminStore(initial: Partial<MemoryRows> = {}, now: () => Date = () => new Date()) {
  const rows: MemoryRows = {
    users: [],
    sources: [],
    documents: [],
    versions: [],
    chunkConfigurations: [],
    chunks: [],
    jobs: [],
    events: [],
    tags: [],
    sourceTags: [],
    documentTags: [],
    configuration: null,
    ...initial
  };

  const isActive = (status: IngestionStatus, statuses: readonly IngestionStatus[] = ACTIVE_JOB_STATUSES) => statuses.includes(status);
  const activeJob = (scope: { sourceId: string | null; documentId: string | null }, stage: IngestionStage, statuses?: readonly IngestionStatus[]) =>
    rows.jobs.find(job => job.stage === stage && isActive(job.status, statuses) && job.sourceId === scope.sourceId && job.documentId === scope.documentId);
  const activeIds = () =>
    rows.configuration && { chunkConfigurationId: rows.configuration.chunkConfigurationId, embeddingConfigurationId: rows.configuration.embeddingConfigurationId };

  function createJob(data: { stage: IngestionStage; sourceId: string | null; documentId: string | null; requestedById: string }): string {
    const ids = activeIds();
    const job: JobRow = {
      id: randomUUID(),
      status: 'queued',
      trigger: 'administrator',
      createdAt: now(),
      startedAt: null,
      finishedAt: null,
      error: null,
      documentsCount: 0,
      chunksCount: 0,
      chunkConfigurationId: ids?.chunkConfigurationId ?? null,
      embeddingConfigurationId: ids?.embeddingConfigurationId ?? null,
      ...data
    };
    rows.jobs.push(job);
    return job.id;
  }

  const queueJob = (stage: IngestionStage, scope: { sourceId: string | null; documentId: string | null }, actorId: string) =>
    activeJob(scope, stage, ['queued'])?.id ?? createJob({ stage, ...scope, requestedById: actorId });
  const queueDocumentIndex = (documentId: string, sourceId: string, actorId: string) => queueJob('index', { sourceId, documentId }, actorId);

  function record(event: Omit<EventRow, 'id' | 'at'>): void {
    rows.events.push({ id: randomUUID(), at: now(), ...event });
  }

  const sourceOf = (id: string) => rows.sources.find(source => source.id === id);
  const frozenDocument = (document: DocumentRow) => {
    const source = sourceOf(document.sourceId);
    return source !== undefined && isFrozenSource(source);
  };
  const tagRef = ({ id, slug, labelHu, labelEn, colour }: TagRow): TagRef => ({ id, slug, labelHu, labelEn, colour });
  const tagsOf = (ids: string[]) => rows.tags.filter(tag => ids.includes(tag.id)).map(tagRef).sort(bySlug);
  const sourceTagRefs = (sourceId: string) => tagsOf(rows.sourceTags.filter(link => link.sourceId === sourceId).map(link => link.tagId));
  const documentTagRefs = (documentId: string) => tagsOf(rows.documentTags.filter(link => link.documentId === documentId).map(link => link.tagId));

  const summariseSource = (source: SourceRow): SourceSummary => ({
    ...source,
    frozen: isFrozenSource(source),
    tags: sourceTagRefs(source.id),
    documents: documentCounts(rows.documents.filter(document => document.sourceId === source.id).map(document => ({ status: document.status, count: 1 })))
  });

  const versionSummary = (version: VersionRow): VersionSummary => ({
    number: version.version,
    contentHash: version.contentHash,
    pageCount: version.pageCount,
    ocrPages: version.ocrPages.length,
    parseStatus: version.parseStatus,
    fetchedAt: version.fetchedAt
  });

  function summariseDocument({ currentVersionId, ...document }: DocumentRow): DocumentSummary {
    const names = new Map(rows.chunkConfigurations.map(configuration => [configuration.id, configuration.name]));
    const version = rows.versions.find(row => row.id === currentVersionId) ?? null;
    const newest = rows.versions.filter(row => row.documentId === document.id).sort((x, y) => y.version - x.version)[0];
    const source = sourceOf(document.sourceId);
    return {
      ...document,
      sourceName: source?.name ?? '',
      sourceKind: source?.kind ?? 'page',
      version: version && versionSummary(version),
      newestVersion: newest && newest.id !== currentVersionId ? { ...versionSummary(newest), warnings: newest.parseWarnings ?? [] } : null,
      chunks: chunkCounts(
        rows.chunks
          .filter(chunk => chunk.documentVersionId === currentVersionId)
          .map(chunk => ({ chunkConfiguration: names.get(chunk.chunkConfigurationId) ?? chunk.chunkConfigurationId, count: 1 }))
      ),
      frozen: source !== undefined && isFrozenSource(source),
      tags: { own: documentTagRefs(document.id), inherited: sourceTagRefs(document.sourceId) },
      isPublic: document.isPublic ?? true
    };
  }

  const tagSlugsOfDocument = (document: DocumentRow) =>
    new Set([...rows.documentTags.filter(link => link.documentId === document.id), ...rows.sourceTags.filter(link => link.sourceId === document.sourceId)].map(link => rows.tags.find(tag => tag.id === link.tagId)?.slug));

  const matchesDocument = (document: DocumentRow, filter: DocumentFilter) =>
    (filter.sourceId === undefined || document.sourceId === filter.sourceId) &&
    (filter.status === undefined || document.status === filter.status) &&
    (filter.documentType === undefined || document.documentType === filter.documentType) &&
    (filter.programme === undefined || document.programmes.includes(filter.programme)) &&
    (filter.tag === undefined || tagSlugsOfDocument(document).has(filter.tag)) &&
    (filter.q === undefined || document.title.toLowerCase().includes(filter.q.toLowerCase()));

  function review(id: string, actorId: string, to: 'active' | 'excluded', allowed: readonly DocumentStatus[], action: 'approved' | 'excluded'): ReviewOutcome {
    const document = rows.documents.find(row => row.id === id);
    if (!document) return { kind: 'not_found' };
    if (frozenDocument(document)) return { kind: 'protected' };
    if (!allowed.includes(document.status)) return { kind: 'invalid_status', status: document.status };
    const from = document.status;
    document.status = to;
    document.metadataVersion += 1;
    const jobId = queueDocumentIndex(id, document.sourceId, actorId);
    record({ subject: 'document', subjectId: id, sourceId: document.sourceId, actor: actorId, action, detail: { from, jobId } });
    return { kind: 'done', version: document.metadataVersion, jobId };
  }

  const summariseTag = (tag: TagRow): TagSummary => ({
    ...tag,
    sources: rows.sourceTags.filter(link => link.tagId === tag.id).length,
    documents: rows.documentTags.filter(link => link.tagId === tag.id).length
  });

  function reindexTagged(tagId: string, actorId: string): number {
    const queued = new Set<string>();
    for (const link of rows.sourceTags.filter(row => row.tagId === tagId)) {
      const source = sourceOf(link.sourceId);
      if (!source || isFrozenSource(source)) continue;
      queueJob('index', { sourceId: source.id, documentId: null }, actorId);
      queued.add(source.id);
    }
    let jobs = queued.size;
    for (const link of rows.documentTags.filter(row => row.tagId === tagId)) {
      const document = rows.documents.find(row => row.id === link.documentId);
      if (!document || queued.has(document.sourceId) || frozenDocument(document)) continue;
      queueDocumentIndex(document.id, document.sourceId, actorId);
      jobs++;
    }
    return jobs;
  }

  // The shared part of setting the tags of a source or a document
  function setTags(
    links: Array<{ tagId: string }>,
    tagIds: readonly string[],
    apply: (added: TagRow[], removed: TagRow[]) => void
  ): { added: TagRow[]; removed: TagRow[] } | { unknown: string } {
    const unique = [...new Set(tagIds)];
    const unknown = unique.find(id => !rows.tags.some(tag => tag.id === id));
    if (unknown) return { unknown };
    const had = new Set(links.map(link => link.tagId));
    const added = rows.tags.filter(tag => unique.includes(tag.id) && !had.has(tag.id));
    const removed = rows.tags.filter(tag => had.has(tag.id) && !unique.includes(tag.id));
    if (added.length > 0 || removed.length > 0) apply(added, removed);
    return { added, removed };
  }

  const store: AdminStore = {
    async listSources(filter = {}) {
      const tag = filter.tag === undefined ? null : rows.tags.find(row => row.slug === filter.tag);
      if (filter.tag !== undefined && !tag) return [];
      return [...rows.sources]
        .filter(source => !tag || rows.sourceTags.some(link => link.sourceId === source.id && link.tagId === tag.id))
        .sort(byName)
        .map(summariseSource);
    },

    async getSource(id) {
      const source = sourceOf(id);
      return source ? summariseSource(source) : null;
    },

    async createSource(input, actorId) {
      const existing = rows.sources.find(row => row.location === input.location);
      if (existing) return { kind: 'duplicate_location', sourceId: existing.id };
      const id = randomUUID();
      const data = { ...input, checkInterval: scheduleOf(input) };
      rows.sources.push({ id, ...data, lastCheckedAt: null, lastChangeAt: null, lastStatus: null, consecutiveFailures: 0, version: 1 });
      record({ subject: 'source', subjectId: id, sourceId: id, actor: actorId, action: 'created', detail: { ...data } });
      return { kind: 'created', id, version: 1 };
    },

    async createUploadSource(input, file, actorId) {
      const existing = rows.sources.find(row => row.location === input.location);
      if (existing) return { kind: 'duplicate_location', sourceId: existing.id };
      const id = randomUUID();
      rows.sources.push({
        id,
        name: input.name,
        kind: 'upload',
        location: input.location,
        includePrefix: null,
        includeTypes: [],
        enabled: true,
        checkInterval: null,
        reviewPolicy: 'auto',
        defaultDocumentType: input.documentType,
        defaultProgrammes: input.programmes,
        defaultLanguage: input.language,
        defaultValidity: input.validity,
        lastCheckedAt: null,
        lastChangeAt: null,
        lastStatus: null,
        consecutiveFailures: 0,
        version: 1
      });
      const documentId = input.documentId;
      rows.documents.push({
        id: documentId,
        sourceId: id,
        title: input.title ?? input.name,
        canonicalUrl: input.location,
        documentType: input.documentType ?? 'procedure',
        language: input.language ?? 'hu',
        programmes: input.programmes,
        validFrom: null,
        validTo: null,
        status: 'active',
        lockedFields: input.title ? ['title'] : [],
        metadataVersion: 1,
        currentVersionId: null
      });
      rows.versions.push({ id: file.versionId, documentId, version: 1, contentHash: file.contentHash, pageCount: null, ocrPages: [], parseStatus: 'pending', fetchedAt: now(), filePath: file.filePath, mimeType: file.mimeType, uploadedById: actorId });
      const jobId = queueJob('parse', { sourceId: id, documentId }, actorId);
      record({ subject: 'source', subjectId: id, sourceId: id, actor: actorId, action: 'created', detail: { name: input.name, kind: 'upload', location: input.location } });
      record({ subject: 'document', subjectId: documentId, sourceId: id, actor: actorId, action: 'uploaded', detail: { versionId: file.versionId, version: 1, bytes: file.bytes, format: file.format, contentHash: file.contentHash, jobId } });
      return { kind: 'created', id, documentId, jobId };
    },

    async createTextSource(input, file, actorId) {
      const id = randomUUID();
      const location = input.location;
      rows.sources.push({
        id,
        name: input.title,
        kind: 'text',
        location,
        includePrefix: null,
        includeTypes: [],
        enabled: true,
        checkInterval: null,
        reviewPolicy: 'auto',
        defaultDocumentType: input.documentType,
        defaultProgrammes: input.programmes,
        defaultLanguage: input.language,
        defaultValidity: null,
        lastCheckedAt: null,
        lastChangeAt: null,
        lastStatus: null,
        consecutiveFailures: 0,
        version: 1
      });
      const documentId = input.documentId;
      rows.documents.push({
        id: documentId,
        sourceId: id,
        title: input.title,
        canonicalUrl: location,
        documentType: input.documentType ?? 'procedure',
        language: input.language ?? 'hu',
        programmes: input.programmes,
        validFrom: null,
        validTo: null,
        status: 'active',
        lockedFields: ['title', ...(input.language ? ['language'] : []), ...(input.documentType ? ['documentType'] : [])],
        metadataVersion: 1,
        currentVersionId: null,
        isPublic: input.isPublic
      });
      rows.versions.push({ id: file.versionId, documentId, version: 1, contentHash: file.contentHash, pageCount: null, ocrPages: [], parseStatus: 'pending', fetchedAt: now(), filePath: file.filePath, mimeType: file.mimeType, uploadedById: actorId });
      const jobId = queueJob('parse', { sourceId: id, documentId }, actorId);
      record({ subject: 'source', subjectId: id, sourceId: id, actor: actorId, action: 'created', detail: { name: input.title, kind: 'text', isPublic: input.isPublic } });
      record({ subject: 'document', subjectId: documentId, sourceId: id, actor: actorId, action: 'uploaded', detail: { versionId: file.versionId, version: 1, bytes: file.bytes, format: file.format, contentHash: file.contentHash, jobId } });
      return { kind: 'created', id, documentId, jobId };
    },

    async setDocumentVisibility(id, expectedVersion, isPublic, actorId) {
      const document = rows.documents.find(row => row.id === id);
      if (!document) return { kind: 'not_found' };
      const source = sourceOf(document.sourceId);
      if (source && isFrozenSource(source)) return { kind: 'protected' };
      if (document.metadataVersion !== expectedVersion) return { kind: 'stale', version: document.metadataVersion };
      const current = document.isPublic ?? true;
      if (current === isPublic) return { kind: 'updated', version: document.metadataVersion };
      document.isPublic = isPublic;
      document.metadataVersion += 1;
      record({ subject: 'document', subjectId: id, sourceId: document.sourceId, actor: actorId, action: 'edited', detail: { changes: { isPublic: { from: current, to: isPublic } } } });
      return { kind: 'updated', version: document.metadataVersion };
    },

    async updateSource(id, expectedVersion, patch, actorId) {
      const source = sourceOf(id);
      if (!source) return { kind: 'not_found' };
      if (isFrozenSource(source)) return { kind: 'protected' };
      if ((source.kind === 'upload' || source.kind === 'text') && (patch.kind !== undefined || patch.location !== undefined)) return { kind: 'protected' };
      if (source.version !== expectedVersion) return { kind: 'stale', version: source.version };
      const changes = sourceChanges(sourceInputOf(source), patch);
      const changed = Object.keys(changes);
      if (changed.length === 0) return { kind: 'updated', version: source.version, changed };
      if (changes.location) {
        const other = rows.sources.find(row => row.location === patch.location && row.id !== id);
        if (other) return { kind: 'duplicate_location', sourceId: other.id };
        Object.assign(source, { consecutiveFailures: 0, lastStatus: null });
      }
      for (const field of changed) (source as unknown as Record<string, unknown>)[field] = changes[field]!.to;
      source.version += 1;
      record({ subject: 'source', subjectId: id, sourceId: id, actor: actorId, action: sourceEditAction(changes), detail: { changes } });
      return { kind: 'updated', version: source.version, changed };
    },

    async listDocuments(filter, paging) {
      const sourceName = (id: string) => sourceOf(id)?.name ?? '';
      const matching = rows.documents
        .filter(document => matchesDocument(document, filter))
        .sort((a, b) => sourceName(a.sourceId).localeCompare(sourceName(b.sourceId)) || a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
      const page = pageOf(matching, paging);
      return { ...page, items: page.items.map(summariseDocument) };
    },

    async getDocument(id) {
      const document = rows.documents.find(row => row.id === id);
      return document ? summariseDocument(document) : null;
    },

    async documentProgrammes() {
      return [...new Set(rows.documents.flatMap(document => document.programmes))].sort();
    },

    async updateDocument(id, expectedVersion, patch, unlock, actorId) {
      const document = rows.documents.find(row => row.id === id);
      if (!document) return { kind: 'not_found' };
      if (frozenDocument(document)) return { kind: 'protected' };
      if (document.metadataVersion !== expectedVersion) return { kind: 'stale', version: document.metadataVersion };
      const current: DocumentMetadataInput = document;
      const changes = metadataChanges(current, patch);
      const changed = Object.keys(changes) as MetadataField[];
      const lockedFields = nextLocks(document.lockedFields, changed, unlock);
      const unlocked = document.lockedFields.filter(field => !lockedFields.includes(field));
      if (changed.length === 0 && unlocked.length === 0) return { kind: 'updated', version: document.metadataVersion, changed, locked: document.lockedFields, jobId: null };
      for (const field of changed) (document as unknown as Record<string, unknown>)[field] = changes[field]!.to;
      document.lockedFields = lockedFields;
      document.metadataVersion += 1;
      const jobId = queueDocumentIndex(id, document.sourceId, actorId);
      record({ subject: 'document', subjectId: id, sourceId: document.sourceId, actor: actorId, action: 'edited', detail: { changes, locked: lockedFields, ...(unlocked.length > 0 && { unlocked }), jobId } });
      return { kind: 'updated', version: document.metadataVersion, changed, locked: lockedFields, jobId };
    },

    async approveDocument(id, actorId) {
      return review(id, actorId, 'active', ['pending_review', 'excluded'], 'approved');
    },

    async excludeDocument(id, actorId) {
      return review(id, actorId, 'excluded', ['pending_review', 'active', 'missing'], 'excluded');
    },

    async uploadVersion(documentId, file, actorId) {
      const document = rows.documents.find(row => row.id === documentId);
      if (!document) return { kind: 'not_found' };
      if (frozenDocument(document)) return { kind: 'protected' };
      const newest = rows.versions.filter(row => row.documentId === documentId).sort((x, y) => y.version - x.version)[0];
      if (newest?.contentHash === file.contentHash) return { kind: 'unchanged', versionNumber: newest.version };
      const versionNumber = (newest?.version ?? 0) + 1;
      rows.versions.push({ id: file.versionId, documentId, version: versionNumber, contentHash: file.contentHash, pageCount: null, ocrPages: [], parseStatus: 'pending', fetchedAt: now(), filePath: file.filePath, mimeType: file.mimeType, uploadedById: actorId });
      const jobId = queueJob('parse', { sourceId: document.sourceId, documentId }, actorId);
      record({ subject: 'document', subjectId: documentId, sourceId: document.sourceId, actor: actorId, action: 'uploaded', detail: { versionId: file.versionId, version: versionNumber, bytes: file.bytes, format: file.format, contentHash: file.contentHash, jobId } });
      return { kind: 'created', versionNumber, jobId };
    },

    async requestRetry(documentId, actorId) {
      const document = rows.documents.find(row => row.id === documentId);
      if (!document) return { kind: 'not_found' };
      if (frozenDocument(document)) return { kind: 'protected' };
      const newest = rows.versions.filter(row => row.documentId === documentId).sort((x, y) => y.version - x.version)[0];
      if (!newest || newest.id === document.currentVersionId) return { kind: 'nothing_to_retry' };
      const existing = activeJob({ sourceId: document.sourceId, documentId }, 'parse');
      if (existing) return { kind: 'duplicate', jobId: existing.id };
      const jobId = createJob({ stage: 'parse', sourceId: document.sourceId, documentId, requestedById: actorId });
      record({ subject: 'document', subjectId: documentId, sourceId: document.sourceId, actor: actorId, action: 'reindexed', detail: { jobId, retry: true, stage: 'parse', versionId: newest.id, version: newest.version } });
      return { kind: 'created', jobId, versionNumber: newest.version };
    },

    async listJobs(filter, paging) {
      const sorted = [...rows.jobs]
        .filter(job => (filter.status === undefined || job.status === filter.status) && (filter.sourceId === undefined || job.sourceId === filter.sourceId) && (filter.documentId === undefined || job.documentId === filter.documentId))
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id));
      const page = pageOf(sorted, paging);
      return {
        ...page,
        items: page.items.map(({ chunkConfigurationId, embeddingConfigurationId, requestedById, ...job }) => {
          const user = rows.users.find(row => row.id === requestedById);
          return {
            ...job,
            sourceName: sourceOf(job.sourceId ?? '')?.name ?? null,
            documentTitle: rows.documents.find(document => document.id === job.documentId)?.title ?? null,
            requestedBy: user ? { id: user.id, email: user.email } : null,
            chunkConfiguration: rows.chunkConfigurations.find(configuration => configuration.id === chunkConfigurationId)?.name ?? null,
            embeddingConfiguration: embeddingConfigurationId === null ? null : (rows.configuration?.embeddingConfiguration ?? null)
          };
        })
      };
    },

    async listEvents(filter, paging) {
      const tagOf = (event: EventRow) => (event.detail && typeof event.detail === 'object' ? (event.detail as { tagId?: unknown }).tagId : undefined);
      const sorted = [...rows.events]
        .filter(
          event =>
            (filter.subject === undefined || event.subject === filter.subject) &&
            (filter.subjectId === undefined || event.subjectId === filter.subjectId) &&
            (filter.sourceId === undefined || event.sourceId === filter.sourceId) &&
            (filter.action === undefined || event.action === filter.action) &&
            (filter.tagId === undefined || (event.subject === 'tag' && event.subjectId === filter.tagId) || tagOf(event) === filter.tagId)
        )
        .sort((a, b) => b.at.getTime() - a.at.getTime() || b.id.localeCompare(a.id));
      const page = pageOf(sorted, paging);
      const nameOf = (event: EventRow) =>
        event.subject === 'corpus'
          ? 'whole corpus'
          : event.subject === 'source'
            ? (sourceOf(event.subjectId)?.name ?? null)
            : event.subject === 'document'
              ? (rows.documents.find(row => row.id === event.subjectId)?.title ?? null)
              : (rows.tags.find(row => row.id === event.subjectId)?.slug ?? null);
      return { ...page, items: page.items.map(event => ({ ...event, subjectName: nameOf(event), actorEmail: rows.users.find(user => user.id === event.actor)?.email ?? null })) };
    },

    async activeConfiguration() {
      if (!rows.configuration) return null;
      const { chunkConfigurationId: _chunk, embeddingConfigurationId: _embedding, ...summary } = rows.configuration;
      return summary;
    },

    async requestReindex(documentId, actorId) {
      const document = rows.documents.find(row => row.id === documentId);
      if (!document) return { kind: 'not_found' };
      if (frozenDocument(document)) return { kind: 'protected' };
      const existing = activeJob({ sourceId: document.sourceId, documentId }, 'index');
      if (existing) return { kind: 'duplicate', jobId: existing.id };
      const jobId = createJob({ stage: 'index', sourceId: document.sourceId, documentId, requestedById: actorId });
      record({ subject: 'document', subjectId: documentId, sourceId: document.sourceId, actor: actorId, action: 'reindexed', detail: { jobId } });
      return { kind: 'created', jobId };
    },

    async requestFetch(sourceId, actorId) {
      const source = sourceOf(sourceId);
      if (!source) return { kind: 'not_found' };
      if (source.kind === 'upload' || source.kind === 'text') return { kind: 'not_fetchable' };
      if (!source.enabled) return { kind: 'disabled' };
      const existing = activeJob({ sourceId, documentId: null }, 'fetch');
      if (existing) return { kind: 'duplicate', jobId: existing.id };
      const jobId = createJob({ stage: 'fetch', sourceId, documentId: null, requestedById: actorId });
      record({ subject: 'source', subjectId: sourceId, sourceId, actor: actorId, action: 'fetched', detail: { jobId, requested: true } });
      return { kind: 'created', jobId };
    },

    async requestJobs(stage, scope, actorId) {
      if (!rows.configuration) return { kind: 'no_configuration' };
      const action = stage === 'fetch' ? 'fetched' : 'reindexed';
      if (scope === null && stage === 'index') {
        const existing = activeJob({ sourceId: null, documentId: null }, stage);
        if (existing) return { kind: 'duplicate', jobId: existing.id, sourceId: null };
        const jobId = createJob({ stage, sourceId: null, documentId: null, requestedById: actorId });
        record({ subject: 'corpus', subjectId: jobId, sourceId: null, actor: actorId, action, detail: { jobId, stage } });
        return { kind: 'created', jobs: [{ jobId, sourceId: null }] };
      }
      let ordered: string[];
      let tag: TagRow | null = null;
      if (scope === null || 'tag' in scope) {
        if (scope !== null) {
          tag = rows.tags.find(row => row.slug === scope.tag) ?? null;
          if (!tag) return { kind: 'unknown_tag', tag: scope.tag };
        }
        const sources = rows.sources
          .filter(source => !isFrozenSource(source))
          .filter(source => !tag || rows.sourceTags.some(link => link.sourceId === source.id && link.tagId === tag!.id))
          .filter(source => stage !== 'fetch' || (source.enabled && (EDITABLE_SOURCE_KINDS as readonly string[]).includes(source.kind)))
          .sort((a, b) => a.id.localeCompare(b.id));
        if (sources.length === 0) return { kind: 'no_sources' };
        ordered = sources.filter(source => !activeJob({ sourceId: source.id, documentId: null }, stage)).map(source => source.id);
        if (ordered.length === 0) return { kind: 'duplicate', jobId: activeJob({ sourceId: sources[0]!.id, documentId: null }, stage)!.id, sourceId: sources[0]!.id };
      } else {
        ordered = [...new Set(scope.sourceIds)].sort();
        for (const sourceId of ordered) {
          const source = sourceOf(sourceId);
          if (!source) return { kind: 'unknown_source', sourceId };
          if (stage === 'fetch' && (!source.enabled || source.kind === 'upload' || source.kind === 'text')) return { kind: 'disabled', sourceId };
          if (isFrozenSource(source)) return { kind: 'disabled', sourceId };
          const existing = activeJob({ sourceId, documentId: null }, stage);
          if (existing) return { kind: 'duplicate', jobId: existing.id, sourceId };
        }
      }
      const jobs = ordered.map(sourceId => {
        const jobId = createJob({ stage, sourceId, documentId: null, requestedById: actorId });
        record({ subject: 'source', subjectId: sourceId, sourceId, actor: actorId, action, detail: { jobId, requested: true, ...(tag && { tag: tag.slug }) } });
        return { jobId, sourceId };
      });
      return { kind: 'created', jobs };
    },

    async listTags() {
      return [...rows.tags].sort(bySlug).map(summariseTag);
    },

    async getTag(id) {
      const tag = rows.tags.find(row => row.id === id);
      return tag ? summariseTag(tag) : null;
    },

    async createTag(input, actorId) {
      const existing = rows.tags.find(row => row.slug === input.slug);
      if (existing) return { kind: 'duplicate_slug', tagId: existing.id };
      const id = randomUUID();
      rows.tags.push({ id, ...input, version: 1, createdAt: now(), updatedAt: now() });
      record({ subject: 'tag', subjectId: id, sourceId: null, actor: actorId, action: 'created', detail: { ...input } });
      return { kind: 'done', id, version: 1, jobs: 0 };
    },

    async updateTag(id, expectedVersion, patch, actorId) {
      const tag = rows.tags.find(row => row.id === id);
      if (!tag) return { kind: 'not_found' };
      if (tag.version !== expectedVersion) return { kind: 'stale', version: tag.version };
      const changes: Record<string, { from: unknown; to: unknown }> = {};
      for (const [field, value] of Object.entries(patch) as Array<[keyof TagInput, unknown]>) {
        if (value !== undefined && !sameValue(tag[field], value)) changes[field] = { from: tag[field], to: value };
      }
      if (Object.keys(changes).length === 0) return { kind: 'done', id, version: tag.version, jobs: 0 };
      if (changes.slug) {
        const other = rows.tags.find(row => row.slug === patch.slug && row.id !== id);
        if (other) return { kind: 'duplicate_slug', tagId: other.id };
      }
      for (const [field, change] of Object.entries(changes)) (tag as unknown as Record<string, unknown>)[field] = change.to;
      tag.version += 1;
      tag.updatedAt = now();
      const jobs = changes.slug ? reindexTagged(id, actorId) : 0;
      record({ subject: 'tag', subjectId: id, sourceId: null, actor: actorId, action: 'edited', detail: { changes, ...(jobs > 0 && { jobs }) } });
      return { kind: 'done', id, version: tag.version, jobs };
    },

    async deleteTag(id, expectedVersion, actorId) {
      const tag = rows.tags.find(row => row.id === id);
      if (!tag) return { kind: 'not_found' };
      if (tag.version !== expectedVersion) return { kind: 'stale', version: tag.version };
      const summary = summariseTag(tag);
      if (summary.sources + summary.documents > 0) return { kind: 'in_use', sources: summary.sources, documents: summary.documents };
      rows.tags = rows.tags.filter(row => row.id !== id);
      record({ subject: 'tag', subjectId: id, sourceId: null, actor: actorId, action: 'deleted', detail: { slug: tag.slug, labelHu: tag.labelHu, labelEn: tag.labelEn } });
      return { kind: 'deleted' };
    },

    async setSourceTags(sourceId, expectedVersion, tagIds, actorId): Promise<SetTagsOutcome> {
      const source = sourceOf(sourceId);
      if (!source) return { kind: 'not_found' };
      if (isFrozenSource(source)) return { kind: 'protected' };
      if (source.version !== expectedVersion) return { kind: 'stale', version: source.version };
      let jobId: string | null = null;
      const result = setTags(
        rows.sourceTags.filter(link => link.sourceId === sourceId),
        tagIds,
        (added, removed) => {
          rows.sourceTags = rows.sourceTags.filter(link => link.sourceId !== sourceId || !removed.some(tag => tag.id === link.tagId));
          rows.sourceTags.push(...added.map(tag => ({ sourceId, tagId: tag.id })));
          source.version += 1;
          jobId = queueJob('index', { sourceId, documentId: null }, actorId);
          for (const tag of added) record({ subject: 'source', subjectId: sourceId, sourceId, actor: actorId, action: 'tagged', detail: { tagId: tag.id, tag: tag.slug, jobId } });
          for (const tag of removed) record({ subject: 'source', subjectId: sourceId, sourceId, actor: actorId, action: 'untagged', detail: { tagId: tag.id, tag: tag.slug, jobId } });
        }
      );
      if ('unknown' in result) return { kind: 'unknown_tag', tagId: result.unknown };
      return { kind: 'done', version: source.version, tagged: result.added.map(tag => tag.slug), untagged: result.removed.map(tag => tag.slug), jobId };
    },

    async setDocumentTags(documentId, expectedVersion, tagIds, actorId): Promise<SetTagsOutcome> {
      const document = rows.documents.find(row => row.id === documentId);
      if (!document) return { kind: 'not_found' };
      if (frozenDocument(document)) return { kind: 'protected' };
      if (document.metadataVersion !== expectedVersion) return { kind: 'stale', version: document.metadataVersion };
      let jobId: string | null = null;
      const result = setTags(
        rows.documentTags.filter(link => link.documentId === documentId),
        tagIds,
        (added, removed) => {
          rows.documentTags = rows.documentTags.filter(link => link.documentId !== documentId || !removed.some(tag => tag.id === link.tagId));
          rows.documentTags.push(...added.map(tag => ({ documentId, tagId: tag.id })));
          document.metadataVersion += 1;
          jobId = queueDocumentIndex(documentId, document.sourceId, actorId);
          for (const tag of added) record({ subject: 'document', subjectId: documentId, sourceId: document.sourceId, actor: actorId, action: 'tagged', detail: { tagId: tag.id, tag: tag.slug, jobId } });
          for (const tag of removed) record({ subject: 'document', subjectId: documentId, sourceId: document.sourceId, actor: actorId, action: 'untagged', detail: { tagId: tag.id, tag: tag.slug, jobId } });
        }
      );
      if ('unknown' in result) return { kind: 'unknown_tag', tagId: result.unknown };
      return { kind: 'done', version: document.metadataVersion, tagged: result.added.map(tag => tag.slug), untagged: result.removed.map(tag => tag.slug), jobId };
    }
  };

  return { store, rows };
}

// Fixed ids for the tests of the store and the handlers (UUID version 7, as the database issues)
export const ids = {
  admin: '0199d000-0000-7000-8000-00000000a001',
  student: '0199d000-0000-7000-8000-00000000a002',
  sourceA: '0199d000-0000-7000-8000-0000000000a1',
  sourceB: '0199d000-0000-7000-8000-0000000000b2',
  sourceOff: '0199d000-0000-7000-8000-0000000000c3',
  snapshot: '0199d000-0000-7000-8000-0000000000c4',
  document1: '0199d000-0000-7000-8000-0000000000d1',
  document2: '0199d000-0000-7000-8000-0000000000d2',
  document3: '0199d000-0000-7000-8000-0000000000d3',
  frozenDocument: '0199d000-0000-7000-8000-0000000000d4',
  version1: '0199d000-0000-7000-8000-0000000000e1',
  version2: '0199d000-0000-7000-8000-0000000000e2',
  frozenVersion: '0199d000-0000-7000-8000-0000000000e4',
  tagExams: '0199d000-0000-7000-8000-0000000000b1',
  tagFees: '0199d000-0000-7000-8000-0000000000b3',
  chunkStructure: '0199d000-0000-7000-8000-0000000000f1',
  chunkFixed: '0199d000-0000-7000-8000-0000000000f2',
  embedding: '0199d000-0000-7000-8000-0000000000f9',
  unknown: '0199d000-0000-7000-8000-0000000000ff'
} as const;

// A registry with three sources and the frozen snapshot, three documents and one of the snapshot,
// two versions, and a tag library of two tags, one on a source, as the tests see it
export function sampleRows(): Partial<MemoryRows> {
  const at = (minutes: number) => new Date(Date.UTC(2026, 9, 19, 8, minutes));
  const source = (id: string, name: string, enabled: boolean, failures = 0): SourceRow => ({
    id,
    name,
    kind: 'page',
    location: `https://nik.uni-obuda.hu/${name.toLowerCase()}`,
    includePrefix: null,
    includeTypes: [],
    enabled,
    checkInterval: enabled ? 1440 : null,
    reviewPolicy: 'review',
    defaultDocumentType: 'regulation',
    defaultProgrammes: [],
    defaultLanguage: 'hu',
    defaultValidity: null,
    lastCheckedAt: at(0),
    lastChangeAt: null,
    lastStatus: failures > 0 ? '503' : '200',
    consecutiveFailures: failures,
    version: 1
  });
  const document = (id: string, sourceId: string, title: string, status: DocumentStatus, currentVersionId: string | null): DocumentRow => ({
    id,
    sourceId,
    title,
    canonicalUrl: `https://nik.uni-obuda.hu/${id}.pdf`,
    documentType: 'regulation',
    language: 'hu',
    programmes: ['MI-BSc'],
    validFrom: '2026-09-01',
    validTo: null,
    status,
    lockedFields: [],
    metadataVersion: 1,
    currentVersionId
  });
  const tag = (id: string, slug: string, labelHu: string, labelEn: string): TagRow => ({ id, slug, labelHu, labelEn, group: 'topic', description: null, colour: null, version: 1, createdAt: at(0), updatedAt: at(0) });
  return {
    users: [{ id: ids.admin, email: 'admin@uni-obuda.hu' }],
    sources: [
      source(ids.sourceB, 'Regulations', true, 3),
      source(ids.sourceA, 'Curricula', true),
      source(ids.sourceOff, 'Archive', false),
      { ...source(ids.snapshot, 'snapshot-2026-10-15', false), kind: 'upload', location: 'snapshot:2026-10-15:sha256:abc', reviewPolicy: 'auto', checkInterval: null }
    ],
    documents: [
      document(ids.document1, ids.sourceA, 'Curriculum CSE', 'active', ids.version1),
      document(ids.document2, ids.sourceA, 'Curriculum old', 'excluded', null),
      document(ids.document3, ids.sourceB, 'Study regulations', 'pending_review', ids.version2),
      document(ids.frozenDocument, ids.snapshot, 'Hallgatói követelményrendszer', 'active', ids.frozenVersion)
    ],
    versions: [
      { id: ids.version1, documentId: ids.document1, version: 2, contentHash: 'a'.repeat(64), pageCount: 12, ocrPages: [3, 4], parseStatus: 'parsed', fetchedAt: at(1) },
      { id: ids.version2, documentId: ids.document3, version: 1, contentHash: 'b'.repeat(64), pageCount: null, ocrPages: [], parseStatus: 'pending', fetchedAt: at(2) },
      { id: ids.frozenVersion, documentId: ids.frozenDocument, version: 1, contentHash: 'c'.repeat(64), pageCount: 180, ocrPages: [167], parseStatus: 'parsed', fetchedAt: at(0) }
    ],
    chunkConfigurations: [
      { id: ids.chunkStructure, name: 'structure-512-64' },
      { id: ids.chunkFixed, name: 'fixed-256-64' }
    ],
    chunks: [
      { documentVersionId: ids.version1, chunkConfigurationId: ids.chunkStructure },
      { documentVersionId: ids.version1, chunkConfigurationId: ids.chunkStructure },
      { documentVersionId: ids.version1, chunkConfigurationId: ids.chunkFixed },
      { documentVersionId: ids.version2, chunkConfigurationId: ids.chunkStructure }
    ],
    tags: [tag(ids.tagExams, 'exams', 'Vizsgák', 'Exams'), tag(ids.tagFees, 'fees', 'Díjak', 'Fees')],
    sourceTags: [{ sourceId: ids.sourceA, tagId: ids.tagExams }],
    documentTags: [],
    jobs: [
      {
        id: '0199d000-0000-7000-8000-000000000101',
        stage: 'fetch',
        status: 'succeeded',
        trigger: 'schedule',
        sourceId: ids.sourceA,
        documentId: null,
        requestedById: null,
        createdAt: at(1),
        startedAt: at(1),
        finishedAt: at(2),
        error: null,
        documentsCount: 2,
        chunksCount: 0,
        chunkConfigurationId: null,
        embeddingConfigurationId: null
      },
      {
        id: '0199d000-0000-7000-8000-000000000102',
        stage: 'index',
        status: 'running',
        trigger: 'administrator',
        sourceId: ids.sourceB,
        documentId: ids.document3,
        requestedById: ids.admin,
        createdAt: at(5),
        startedAt: at(6),
        finishedAt: null,
        error: null,
        documentsCount: 1,
        chunksCount: 0,
        chunkConfigurationId: ids.chunkStructure,
        embeddingConfigurationId: ids.embedding
      }
    ],
    events: [
      { id: '0199d000-0000-7000-8000-000000000201', subject: 'source', subjectId: ids.sourceA, sourceId: ids.sourceA, actor: 'fetcher', action: 'fetched', detail: { status: 200 }, at: at(2) },
      { id: '0199d000-0000-7000-8000-000000000202', subject: 'document', subjectId: ids.document3, sourceId: ids.sourceB, actor: ids.admin, action: 'reindexed', detail: { jobId: '0199d000-0000-7000-8000-000000000102' }, at: at(5) }
    ],
    configuration: {
      chunkConfigurationId: ids.chunkStructure,
      embeddingConfigurationId: ids.embedding,
      chunkConfiguration: 'structure-512-64',
      embeddingConfiguration: 'e5_large',
      rerankerConfiguration: null,
      rerankingEnabled: false,
      retrievalMethod: 'hybrid',
      contextTokenBudget: 3000,
      candidates: 30,
      rrfK: 10,
      bm25Generation: 3,
      activatedAt: at(0)
    }
  };
}
