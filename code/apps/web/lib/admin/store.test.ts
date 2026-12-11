import { describe, expect, it } from 'vitest';
import { ids, memoryAdminStore, sampleRows } from './memory-store.ts';
import { chunkCounts, documentCounts, metadataChanges, nextLocks, sourceChanges, type SourceInput } from './store.ts';

// The contract of the admin store, on the in-memory fake: counts, filters, order and pages, the
// source and metadata edits with their versions, locks and events, the review decisions, and the
// jobs and events the requests write

const RUNNING_JOB = '0199d000-0000-7000-8000-000000000102';
const ALL = { page: 1, pageSize: 50 };

const NEW_SOURCE: SourceInput = {
  name: 'Deadlines',
  kind: 'page',
  location: 'https://nik.uni-obuda.hu/hataridok/',
  includePrefix: null,
  includeTypes: [],
  checkInterval: 1440,
  reviewPolicy: 'review',
  defaultDocumentType: 'procedure',
  defaultProgrammes: [],
  defaultLanguage: 'hu',
  defaultValidity: null,
  enabled: true
};

describe('admin store', () => {
  it('shapes the document counts by status and the chunk counts by configuration', () => {
    expect(documentCounts([])).toEqual({ pending_review: 0, active: 0, excluded: 0, missing: 0, total: 0 });
    expect(
      documentCounts([
        { status: 'active', count: 3 },
        { status: 'missing', count: 1 },
        { status: 'active', count: 2 }
      ])
    ).toEqual({ pending_review: 0, active: 5, excluded: 0, missing: 1, total: 6 });
    expect(
      chunkCounts([
        { chunkConfiguration: 'structure-512-64', count: 2 },
        { chunkConfiguration: 'fixed-256-64', count: 1 },
        { chunkConfiguration: 'structure-512-64', count: 1 }
      ])
    ).toEqual({ 'structure-512-64': 3, 'fixed-256-64': 1 });
  });

  it('computes the changes of an edit and the locks after it', () => {
    expect(sourceChanges(NEW_SOURCE, { name: 'Deadlines', checkInterval: null, defaultProgrammes: [] })).toEqual({ checkInterval: { from: 1440, to: null } });
    const metadata = { title: 'A', documentType: 'regulation' as const, programmes: ['X'], language: 'hu' as const, validFrom: '2026-09-01', validTo: null };
    expect(metadataChanges(metadata, { title: 'A', programmes: ['X', 'Y'], validTo: '2027-01-31' })).toEqual({ programmes: { from: ['X'], to: ['X', 'Y'] }, validTo: { from: null, to: '2027-01-31' } });
    expect(nextLocks(['title'], ['programmes'], [])).toEqual(['title', 'programmes']);
    expect(nextLocks(['title', 'language'], [], ['title'])).toEqual(['language']);
    // A field changed and unlocked in the same edit stays locked
    expect(nextLocks([], ['title'], ['title'])).toEqual(['title']);
  });

  it('lists the sources by name with their document counts, failures and versions', async () => {
    const { store } = memoryAdminStore(sampleRows());
    const sources = await store.listSources();
    expect(sources.map(source => source.name)).toEqual(['Archive', 'Curricula', 'Regulations', 'snapshot-2026-10-15']);
    expect(sources.find(source => source.id === ids.sourceA)!.documents).toEqual({ pending_review: 0, active: 1, excluded: 1, missing: 0, total: 2 });
    expect(sources.find(source => source.id === ids.sourceB)!).toMatchObject({ consecutiveFailures: 3, version: 1, documents: { pending_review: 1, total: 1 } });
    expect(await store.getSource(ids.unknown)).toBeNull();
  });

  it('adds a source with a created event and refuses a second source with the same address', async () => {
    const { store, rows } = memoryAdminStore(sampleRows());
    const created = await store.createSource(NEW_SOURCE, ids.admin);
    expect(created).toMatchObject({ kind: 'created', version: 1 });
    if (created.kind !== 'created') return;
    expect(await store.getSource(created.id)).toMatchObject({ ...NEW_SOURCE, consecutiveFailures: 0, lastCheckedAt: null });
    expect(rows.events.at(-1)).toMatchObject({ subject: 'source', subjectId: created.id, sourceId: created.id, actor: ids.admin, action: 'created', detail: { location: NEW_SOURCE.location } });
    expect(await store.createSource({ ...NEW_SOURCE, name: 'Again' }, ids.admin)).toEqual({ kind: 'duplicate_location', sourceId: created.id });
  });

  it('edits, disables and enables a source against its version, and never edits an upload source', async () => {
    const { store, rows } = memoryAdminStore(sampleRows());
    const edited = await store.updateSource(ids.sourceA, 1, { name: 'Curricula of CSE', checkInterval: 10080 }, ids.admin);
    expect(edited).toEqual({ kind: 'updated', version: 2, changed: ['name', 'checkInterval'] });
    expect(rows.events.at(-1)).toMatchObject({ action: 'edited', detail: { changes: { name: { from: 'Curricula', to: 'Curricula of CSE' }, checkInterval: { from: 1440, to: 10080 } } } });
    // The version read before the edit is stale now
    expect(await store.updateSource(ids.sourceA, 1, { enabled: false }, ids.admin)).toEqual({ kind: 'stale', version: 2 });
    expect(await store.updateSource(ids.sourceA, 2, { enabled: false }, ids.admin)).toEqual({ kind: 'updated', version: 3, changed: ['enabled'] });
    expect(rows.events.at(-1)).toMatchObject({ action: 'disabled' });
    expect(await store.updateSource(ids.sourceA, 3, { enabled: true }, ids.admin)).toMatchObject({ kind: 'updated', version: 4 });
    // Enabling has its own action in the history (round 1 gap 3)
    expect(rows.events.at(-1)).toMatchObject({ action: 'enabled', detail: { changes: { enabled: { from: false, to: true } } } });
    // Nothing changed: no new version, no event
    const events = rows.events.length;
    expect(await store.updateSource(ids.sourceA, 4, { enabled: true }, ids.admin)).toEqual({ kind: 'updated', version: 4, changed: [] });
    expect(rows.events).toHaveLength(events);
    // A new address takes over neither the failures of the old one nor another source's address
    expect(await store.updateSource(ids.sourceB, 1, { location: rows.sources.find(row => row.id === ids.sourceA)!.location }, ids.admin)).toMatchObject({ kind: 'duplicate_location', sourceId: ids.sourceA });
    expect(await store.updateSource(ids.sourceB, 1, { location: 'https://nik.uni-obuda.hu/new' }, ids.admin)).toMatchObject({ kind: 'updated', version: 2 });
    expect(rows.sources.find(row => row.id === ids.sourceB)).toMatchObject({ consecutiveFailures: 0 });
    expect(await store.updateSource(ids.snapshot, 1, { enabled: true }, ids.admin)).toEqual({ kind: 'protected' });
    expect(await store.updateSource(ids.unknown, 1, { enabled: true }, ids.admin)).toEqual({ kind: 'not_found' });
  });

  it('lists the documents with their current version and chunk counts, searched, filtered and paged', async () => {
    const { store } = memoryAdminStore(sampleRows());
    const all = await store.listDocuments({}, ALL);
    expect(all.total).toBe(4);
    expect(all.items.map(document => document.title)).toEqual(['Curriculum CSE', 'Curriculum old', 'Study regulations', 'Hallgatói követelményrendszer']);
    expect(all.items[0]).toMatchObject({
      sourceName: 'Curricula',
      status: 'active',
      validFrom: '2026-09-01',
      metadataVersion: 1,
      lockedFields: [],
      version: { number: 2, contentHash: 'a'.repeat(64), pageCount: 12, ocrPages: 2, parseStatus: 'parsed' },
      chunks: { 'structure-512-64': 2, 'fixed-256-64': 1 }
    });
    expect(all.items[1]).toMatchObject({ status: 'excluded', version: null, chunks: {} });
    expect((await store.listDocuments({ sourceId: ids.sourceB }, ALL)).items.map(document => document.id)).toEqual([ids.document3]);
    expect((await store.listDocuments({ q: 'curriculum' }, ALL)).total).toBe(2);
    expect((await store.listDocuments({ programme: 'MI-BSc', status: 'excluded' }, ALL)).items.map(document => document.id)).toEqual([ids.document2]);
    expect((await store.listDocuments({ documentType: 'calendar' }, ALL)).total).toBe(0);
    const second = await store.listDocuments({}, { page: 2, pageSize: 2 });
    expect(second).toMatchObject({ total: 4, page: 2, pageSize: 2 });
    expect(second.items.map(document => document.title)).toEqual(['Study regulations', 'Hallgatói követelményrendszer']);
    expect(await store.documentProgrammes()).toEqual(['MI-BSc']);
  });

  it('edits the metadata against the version, locks the changed fields, unlocks on request and queues one index job', async () => {
    const { store, rows } = memoryAdminStore(sampleRows());
    const edited = await store.updateDocument(ids.document1, 1, { title: 'Curriculum of CSE', validTo: '2027-08-31', language: 'hu' }, [], ids.admin);
    expect(edited).toMatchObject({ kind: 'updated', version: 2, changed: ['title', 'validTo'], locked: ['title', 'validTo'] });
    if (edited.kind !== 'updated') return;
    expect(rows.jobs.find(job => job.id === edited.jobId)).toMatchObject({ stage: 'index', status: 'queued', documentId: ids.document1, sourceId: ids.sourceA, chunkConfigurationId: ids.chunkStructure });
    expect(rows.events.at(-1)).toMatchObject({ subject: 'document', action: 'edited', detail: { changes: { title: { from: 'Curriculum CSE', to: 'Curriculum of CSE' } }, locked: ['title', 'validTo'], jobId: edited.jobId } });
    expect(await store.updateDocument(ids.document1, 1, { title: 'Late' }, [], ids.admin)).toEqual({ kind: 'stale', version: 2 });

    // A second edit reuses the queued index job; unlocking returns a field to derivation, and the
    // queued index job derives it again at once (round 1 gaps 4 and 11)
    const again = await store.updateDocument(ids.document1, 2, { programmes: ['MI-BSc', 'MI-MSc'] }, ['validTo'], ids.admin);
    expect(again).toMatchObject({ kind: 'updated', version: 3, locked: ['title', 'programmes'], jobId: edited.jobId });
    expect(rows.jobs.filter(job => job.documentId === ids.document1)).toHaveLength(1);
    const unlocked = await store.updateDocument(ids.document1, 3, {}, ['title'], ids.admin);
    expect(unlocked).toMatchObject({ kind: 'updated', version: 4, changed: [], locked: ['programmes'], jobId: edited.jobId });
    expect(rows.events.at(-1)).toMatchObject({ detail: { unlocked: ['title'] } });
    expect(await store.updateDocument(ids.unknown, 1, { title: 'x' }, [], ids.admin)).toEqual({ kind: 'not_found' });
  });

  it('approves a document under review and excludes a served one, each with its event and an index job', async () => {
    const { store, rows } = memoryAdminStore(sampleRows());
    const approved = await store.approveDocument(ids.document3, ids.admin);
    expect(approved).toMatchObject({ kind: 'done', version: 2 });
    expect(rows.documents.find(row => row.id === ids.document3)!.status).toBe('active');
    expect(rows.events.at(-1)).toMatchObject({ action: 'approved', detail: { from: 'pending_review' } });
    expect(await store.approveDocument(ids.document3, ids.admin)).toEqual({ kind: 'invalid_status', status: 'active' });

    const excluded = await store.excludeDocument(ids.document1, ids.admin);
    expect(excluded).toMatchObject({ kind: 'done' });
    if (excluded.kind !== 'done') return;
    expect(rows.jobs.find(job => job.id === excluded.jobId)).toMatchObject({ stage: 'index', documentId: ids.document1 });
    expect(await store.excludeDocument(ids.document1, ids.admin)).toEqual({ kind: 'invalid_status', status: 'excluded' });
    expect(await store.approveDocument(ids.unknown, ids.admin)).toEqual({ kind: 'not_found' });
  });

  it('lists the jobs newest first, by status and page, with their scope, configuration and requester', async () => {
    const { store } = memoryAdminStore(sampleRows());
    const jobs = await store.listJobs({}, ALL);
    expect(jobs.items.map(job => job.stage)).toEqual(['index', 'fetch']);
    expect(jobs.items[0]).toMatchObject({
      id: RUNNING_JOB,
      status: 'running',
      sourceName: 'Regulations',
      documentTitle: 'Study regulations',
      requestedBy: { id: ids.admin, email: 'admin@uni-obuda.hu' },
      chunkConfiguration: 'structure-512-64',
      embeddingConfiguration: 'e5_large'
    });
    expect(jobs.items[1]).toMatchObject({ trigger: 'schedule', sourceName: 'Curricula', documentTitle: null, requestedBy: null });
    expect((await store.listJobs({ status: 'running' }, ALL)).total).toBe(1);
    expect((await store.listJobs({}, { page: 2, pageSize: 1 })).items.map(job => job.stage)).toEqual(['fetch']);
  });

  it('lists the events newest first, filtered by subject, subject id, source and action, with names', async () => {
    const { store } = memoryAdminStore(sampleRows());
    const all = await store.listEvents({}, ALL);
    expect(all.items.map(event => event.action)).toEqual(['reindexed', 'fetched']);
    expect(all.items[0]).toMatchObject({ subjectName: 'Study regulations', actorEmail: 'admin@uni-obuda.hu' });
    expect(all.items[1]).toMatchObject({ subjectName: 'Curricula', actorEmail: null });
    expect((await store.listEvents({ subject: 'source' }, ALL)).items.map(event => event.actor)).toEqual(['fetcher']);
    expect((await store.listEvents({ subject: 'document', subjectId: ids.document3 }, ALL)).items.map(event => event.detail)).toEqual([{ jobId: RUNNING_JOB }]);
    expect((await store.listEvents({ sourceId: ids.sourceB }, ALL)).total).toBe(1);
    expect((await store.listEvents({ action: 'fetched' }, ALL)).total).toBe(1);
    expect((await store.listEvents({}, { page: 1, pageSize: 1 })).items).toHaveLength(1);
  });

  it('names the configurations of the active configuration', async () => {
    const { store } = memoryAdminStore(sampleRows());
    expect(await store.activeConfiguration()).toMatchObject({ chunkConfiguration: 'structure-512-64', embeddingConfiguration: 'e5_large', bm25Generation: 3 });
    expect(await memoryAdminStore({ configuration: null }).store.activeConfiguration()).toBeNull();
  });

  it('queues an index job for a document once, with its reindexed event', async () => {
    const { store, rows } = memoryAdminStore(sampleRows());
    expect(await store.requestReindex(ids.unknown, ids.admin)).toEqual({ kind: 'not_found' });
    const created = await store.requestReindex(ids.document1, ids.admin);
    expect(created.kind).toBe('created');
    const job = rows.jobs.find(row => row.documentId === ids.document1)!;
    expect(rows.events.at(-1)).toMatchObject({ subject: 'document', subjectId: ids.document1, action: 'reindexed', detail: { jobId: job.id } });
    expect(await store.requestReindex(ids.document1, ids.admin)).toEqual({ kind: 'duplicate', jobId: job.id });
    expect(await store.requestReindex(ids.document3, ids.admin)).toEqual({ kind: 'duplicate', jobId: RUNNING_JOB });
  });

  it('queues a fetch job for an enabled source once, recorded as fetched (requested), never for an upload source', async () => {
    const { store, rows } = memoryAdminStore(sampleRows());
    expect(await store.requestFetch(ids.unknown, ids.admin)).toEqual({ kind: 'not_found' });
    expect(await store.requestFetch(ids.sourceOff, ids.admin)).toEqual({ kind: 'disabled' });
    expect(await store.requestFetch(ids.snapshot, ids.admin)).toEqual({ kind: 'not_fetchable' });
    const created = await store.requestFetch(ids.sourceA, ids.admin);
    expect(created.kind).toBe('created');
    const job = rows.jobs.at(-1)!;
    expect(rows.events.at(-1)).toMatchObject({ subject: 'source', subjectId: ids.sourceA, action: 'fetched', detail: { jobId: job.id, requested: true } });
    expect(await store.requestFetch(ids.sourceA, ids.admin)).toEqual({ kind: 'duplicate', jobId: job.id });
  });

  it('queues fetch or index jobs per source, a fetch of every enabled source, or the whole-corpus index with a corpus event', async () => {
    const { store, rows } = memoryAdminStore(sampleRows());
    expect(await store.requestJobs('index', { sourceIds: [ids.sourceA, ids.unknown] }, ids.admin)).toEqual({ kind: 'unknown_source', sourceId: ids.unknown });
    expect(await store.requestJobs('fetch', { sourceIds: [ids.sourceOff] }, ids.admin)).toEqual({ kind: 'disabled', sourceId: ids.sourceOff });

    const perSource = await store.requestJobs('index', { sourceIds: [ids.sourceB, ids.sourceA, ids.sourceA] }, ids.admin);
    expect(perSource.kind).toBe('created');
    if (perSource.kind !== 'created') return;
    expect(perSource.jobs.map(job => job.sourceId)).toEqual([ids.sourceA, ids.sourceB]);
    expect(rows.events.filter(event => event.action === 'reindexed' && event.subject === 'source')).toHaveLength(2);
    expect(await store.requestJobs('index', { sourceIds: [ids.sourceA] }, ids.admin)).toEqual({ kind: 'duplicate', jobId: perSource.jobs[0]!.jobId, sourceId: ids.sourceA });

    // Every enabled source with an address: the two enabled pages, not the disabled one nor the snapshot
    const all = await store.requestJobs('fetch', null, ids.admin);
    expect(all).toMatchObject({ kind: 'created' });
    if (all.kind !== 'created') return;
    expect(all.jobs.map(job => job.sourceId).sort()).toEqual([ids.sourceA, ids.sourceB].sort());
    expect(rows.events.filter(event => event.action === 'fetched')).toHaveLength(3);
    expect((await store.requestJobs('fetch', null, ids.admin)).kind).toBe('duplicate');

    const corpus = await store.requestJobs('index', null, ids.admin);
    expect(corpus).toMatchObject({ kind: 'created', jobs: [{ sourceId: null }] });
    if (corpus.kind !== 'created') return;
    expect(rows.events.at(-1)).toMatchObject({ subject: 'corpus', subjectId: corpus.jobs[0]!.jobId, sourceId: null, actor: ids.admin, action: 'reindexed', detail: { stage: 'index' } });
    expect(await store.requestJobs('index', null, ids.admin)).toEqual({ kind: 'duplicate', jobId: corpus.jobs[0]!.jobId, sourceId: null });

    const empty = memoryAdminStore({ ...sampleRows(), sources: [] });
    expect(await empty.store.requestJobs('fetch', null, ids.admin)).toEqual({ kind: 'no_sources' });
    const unconfigured = memoryAdminStore({ ...sampleRows(), configuration: null });
    expect(await unconfigured.store.requestJobs('index', null, ids.admin)).toEqual({ kind: 'no_configuration' });
  });

  describe('round 2 of the audit', () => {
    const FILE = { versionId: '0199d000-0000-7000-8000-00000000f001', filePath: 'documents/x/original.pdf', mimeType: 'application/pdf', contentHash: 'd'.repeat(64), bytes: 1234, format: 'pdf', fileName: 'szabalyzat.pdf' };

    it('keeps the frozen snapshot read-only: no edit, review, re-index, retry, tag or upload reaches its documents (D2)', async () => {
      const { store, rows } = memoryAdminStore(sampleRows());
      const before = JSON.stringify(rows.documents);
      const id = ids.frozenDocument;
      expect(await store.updateDocument(id, 1, { title: 'x' }, [], ids.admin)).toEqual({ kind: 'protected' });
      expect(await store.approveDocument(id, ids.admin)).toEqual({ kind: 'protected' });
      expect(await store.excludeDocument(id, ids.admin)).toEqual({ kind: 'protected' });
      expect(await store.requestReindex(id, ids.admin)).toEqual({ kind: 'protected' });
      expect(await store.requestRetry(id, ids.admin)).toEqual({ kind: 'protected' });
      expect(await store.setDocumentTags(id, 1, [ids.tagExams], ids.admin)).toEqual({ kind: 'protected' });
      expect(await store.uploadVersion(id, FILE, ids.admin)).toEqual({ kind: 'protected' });
      expect(await store.setSourceTags(ids.snapshot, 1, [ids.tagExams], ids.admin)).toEqual({ kind: 'protected' });
      expect(await store.requestJobs('index', { sourceIds: [ids.snapshot] }, ids.admin)).toEqual({ kind: 'disabled', sourceId: ids.snapshot });
      expect(JSON.stringify(rows.documents)).toBe(before);
      expect(rows.jobs).toHaveLength(2);
      expect(rows.events).toHaveLength(2);
      expect((await store.getDocument(id))!.frozen).toBe(true);
      expect((await store.getSource(ids.snapshot))!.frozen).toBe(true);
    });

    it('queues a retry of the newest version only when it is not the one served (D7)', async () => {
      const { store, rows } = memoryAdminStore(sampleRows());
      expect(await store.requestRetry(ids.document1, ids.admin)).toEqual({ kind: 'nothing_to_retry' });
      rows.versions.push({ id: 'failed', documentId: ids.document1, version: 3, contentHash: 'f'.repeat(64), pageCount: null, ocrPages: [], parseStatus: 'failed', fetchedAt: new Date(), parseWarnings: ['OCR unavailable'] });
      expect((await store.getDocument(ids.document1))!.newestVersion).toMatchObject({ number: 3, parseStatus: 'failed', warnings: ['OCR unavailable'] });
      const retry = await store.requestRetry(ids.document1, ids.admin);
      expect(retry).toMatchObject({ kind: 'created', versionNumber: 3 });
      if (retry.kind !== 'created') return;
      expect(rows.jobs.find(job => job.id === retry.jobId)).toMatchObject({ stage: 'parse', documentId: ids.document1, sourceId: ids.sourceA, status: 'queued' });
      expect(rows.events.at(-1)).toMatchObject({ action: 'reindexed', detail: { retry: true, stage: 'parse', version: 3 } });
      expect(await store.requestRetry(ids.document1, ids.admin)).toEqual({ kind: 'duplicate', jobId: retry.jobId });
    });

    it('gives a new source the schedule of its document type unless one is given (item 10)', async () => {
      const { store } = memoryAdminStore(sampleRows());
      const { checkInterval: _drop, ...noSchedule } = NEW_SOURCE;
      const weekly = await store.createSource({ ...noSchedule, location: 'https://nik.uni-obuda.hu/a', defaultDocumentType: 'regulation' }, ids.admin);
      const daily = await store.createSource({ ...noSchedule, location: 'https://nik.uni-obuda.hu/b', defaultDocumentType: 'timetable' }, ids.admin);
      const manual = await store.createSource({ ...noSchedule, location: 'https://nik.uni-obuda.hu/c', checkInterval: null }, ids.admin);
      const interval = async (outcome: Awaited<ReturnType<typeof store.createSource>>) => (outcome.kind === 'created' ? (await store.getSource(outcome.id))!.checkInterval : undefined);
      expect([await interval(weekly), await interval(daily), await interval(manual)]).toEqual([10080, 1440, null]);
    });

    it('keeps a tag library with Hungarian and English labels, edits it against its version and deletes only an unused tag (item 6)', async () => {
      const { store, rows } = memoryAdminStore(sampleRows());
      const created = await store.createTag({ slug: 'deadlines', labelHu: 'Határidők', labelEn: 'Deadlines', group: 'topic', description: null, colour: '#1f3a5f' }, ids.admin);
      expect(created).toMatchObject({ kind: 'done', version: 1 });
      if (created.kind !== 'done') return;
      expect(rows.events.at(-1)).toMatchObject({ subject: 'tag', subjectId: created.id, sourceId: null, action: 'created' });
      expect(await store.createTag({ slug: 'deadlines', labelHu: 'x', labelEn: 'x', group: null, description: null, colour: null }, ids.admin)).toEqual({ kind: 'duplicate_slug', tagId: created.id });
      expect(await store.updateTag(created.id, 1, { labelEn: 'Due dates' }, ids.admin)).toMatchObject({ kind: 'done', version: 2, jobs: 0 });
      expect(await store.updateTag(created.id, 1, { labelEn: 'Late' }, ids.admin)).toEqual({ kind: 'stale', version: 2 });
      expect(await store.updateTag(created.id, 2, { slug: 'exams' }, ids.admin)).toEqual({ kind: 'duplicate_slug', tagId: ids.tagExams });
      // A new slug of a tag carried by a source re-indexes that source
      const renamed = await store.updateTag(ids.tagExams, 1, { slug: 'exam-period' }, ids.admin);
      expect(renamed).toMatchObject({ kind: 'done', version: 2, jobs: 1 });
      expect(rows.jobs.at(-1)).toMatchObject({ stage: 'index', sourceId: ids.sourceA, documentId: null });
      expect(await store.deleteTag(ids.tagExams, 2, ids.admin)).toEqual({ kind: 'in_use', sources: 1, documents: 0 });
      expect(await store.deleteTag(created.id, 1, ids.admin)).toEqual({ kind: 'stale', version: 2 });
      expect(await store.deleteTag(created.id, 2, ids.admin)).toEqual({ kind: 'deleted' });
      expect(rows.events.at(-1)).toMatchObject({ subject: 'tag', action: 'deleted', detail: { slug: 'deadlines' } });
      expect((await store.listTags()).map(tag => `${tag.slug}:${tag.sources}:${tag.documents}`)).toEqual(['exam-period:1:0', 'fees:0:0']);
    });

    it('sets the tags of a source and a document with tagged and untagged events and one index job, and filters by tag (item 6)', async () => {
      const { store, rows } = memoryAdminStore(sampleRows());
      const onSource = await store.setSourceTags(ids.sourceB, 1, [ids.tagFees, ids.tagExams], ids.admin);
      expect(onSource).toMatchObject({ kind: 'done', version: 2, tagged: ['exams', 'fees'], untagged: [] });
      if (onSource.kind !== 'done') return;
      expect(rows.jobs.find(job => job.id === onSource.jobId)).toMatchObject({ stage: 'index', sourceId: ids.sourceB, documentId: null });
      expect(rows.events.slice(-2).map(event => `${event.subject}:${event.action}:${(event.detail as { tag: string }).tag}`)).toEqual(['source:tagged:exams', 'source:tagged:fees']);
      expect(await store.setSourceTags(ids.sourceB, 1, [], ids.admin)).toEqual({ kind: 'stale', version: 2 });
      expect(await store.setSourceTags(ids.sourceB, 2, [ids.unknown], ids.admin)).toEqual({ kind: 'unknown_tag', tagId: ids.unknown });
      const untagged = await store.setSourceTags(ids.sourceB, 2, [ids.tagExams], ids.admin);
      expect(untagged).toMatchObject({ tagged: [], untagged: ['fees'], jobId: onSource.jobId });

      const onDocument = await store.setDocumentTags(ids.document1, 1, [ids.tagFees], ids.admin);
      expect(onDocument).toMatchObject({ kind: 'done', version: 2, tagged: ['fees'] });
      const document = await store.getDocument(ids.document1);
      expect(document!.tags).toEqual({ own: [expect.objectContaining({ slug: 'fees' })], inherited: [expect.objectContaining({ slug: 'exams', labelHu: 'Vizsgák' })] });
      // Lists filter on the document's own tags and on those of its source
      expect((await store.listDocuments({ tag: 'fees' }, ALL)).items.map(item => item.id)).toEqual([ids.document1]);
      expect((await store.listDocuments({ tag: 'exams' }, ALL)).items.map(item => item.id).sort()).toEqual([ids.document1, ids.document2, ids.document3].sort());
      expect((await store.listSources({ tag: 'exams' })).map(source => source.id).sort()).toEqual([ids.sourceA, ids.sourceB].sort());
      // The history of a tag holds its attachments
      expect((await store.listEvents({ tagId: ids.tagFees }, ALL)).items.map(event => `${event.subject}:${event.action}`).sort()).toEqual(['document:tagged', 'source:tagged', 'source:untagged']);
    });

    it('queues fetch and index jobs for the sources of a tag (item 6)', async () => {
      const { store, rows } = memoryAdminStore(sampleRows());
      const fetched = await store.requestJobs('fetch', { tag: 'exams' }, ids.admin);
      expect(fetched).toMatchObject({ kind: 'created', jobs: [{ sourceId: ids.sourceA }] });
      expect(rows.events.at(-1)).toMatchObject({ action: 'fetched', detail: { tag: 'exams' } });
      expect(await store.requestJobs('index', { tag: 'fees' }, ids.admin)).toEqual({ kind: 'no_sources' });
      expect(await store.requestJobs('index', { tag: 'nothing' }, ids.admin)).toEqual({ kind: 'unknown_tag', tag: 'nothing' });
    });

    it('creates an upload source with its document, its first version and a parse job, and takes a new version only when it differs (item 8)', async () => {
      const { store, rows } = memoryAdminStore(sampleRows());
      const created = await store.createUploadSource({ documentId: '0199d000-0000-7000-8000-00000000d001', name: 'Ösztöndíjszabályzat', location: 'https://agent.example/sources/0199d000-0000-7000-8000-00000000d001/file', title: 'Ösztöndíjszabályzat 2026', documentType: 'regulation', programmes: [], language: 'hu', validity: null }, FILE, ids.admin);
      expect(created).toMatchObject({ kind: 'created' });
      if (created.kind !== 'created') return;
      expect(await store.getSource(created.id)).toMatchObject({ kind: 'upload', frozen: false, checkInterval: null });
      expect(await store.getDocument(created.documentId)).toMatchObject({ status: 'active', title: 'Ösztöndíjszabályzat 2026', lockedFields: ['title'], frozen: false, newestVersion: { number: 1, parseStatus: 'pending' } });
      expect(rows.jobs.find(job => job.id === created.jobId)).toMatchObject({ stage: 'parse', documentId: created.documentId });
      expect(rows.events.at(-1)).toMatchObject({ action: 'uploaded', detail: { version: 1, format: 'pdf' } });
      expect(await store.createUploadSource({ documentId: '0199d000-0000-7000-8000-00000000d002', name: 'Again', location: 'https://agent.example/sources/0199d000-0000-7000-8000-00000000d001/file', title: null, documentType: null, programmes: [], language: null, validity: null }, FILE, ids.admin)).toEqual({ kind: 'duplicate_location', sourceId: created.id });
      expect(await store.uploadVersion(created.documentId, FILE, ids.admin)).toEqual({ kind: 'unchanged', versionNumber: 1 });
      const second = await store.uploadVersion(created.documentId, { ...FILE, versionId: '0199d000-0000-7000-8000-00000000f002', contentHash: 'e'.repeat(64) }, ids.admin);
      expect(second).toMatchObject({ kind: 'created', versionNumber: 2, jobId: created.jobId });
      // An upload source keeps its address, and its other fields are edited
      expect(await store.updateSource(created.id, 1, { location: 'https://uni-obuda.hu/other.pdf' }, ids.admin)).toEqual({ kind: 'protected' });
      expect(await store.updateSource(created.id, 1, { name: 'Ösztöndíj' }, ids.admin)).toMatchObject({ kind: 'updated', version: 2 });
    });
  });
});
