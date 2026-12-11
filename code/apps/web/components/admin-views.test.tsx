import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { formatDuration, pathWith, summariseEvent } from '../lib/admin/format.ts';
import { ids, memoryAdminStore, sampleRows } from '../lib/admin/memory-store.ts';
import { messages } from '../lib/i18n/messages.ts';
import { AdminDocumentForm } from './admin-document-form.tsx';
import { listSources, matchesQuery, type SourceEntry } from '../lib/sources/catalogue.ts';
import { AddSourceDialog } from './admin-add-source.tsx';
import { DocumentActions } from './admin-documents.tsx';
import { AdminSourceGuide } from './admin-source-detail.tsx';
import { AdminSourceList } from './admin-source-list.tsx';
import { AdminEventsTable } from './admin-events.tsx';
import { AdminJobsTable } from './admin-jobs.tsx';
import { AdminSourceForm } from './admin-source-form.tsx';
import { SourceActions } from './admin-sources.tsx';
import { AdminTagForm, AdminTagPicker, AdminTagTable } from './admin-tags.tsx';
import { AdminUploadSourceForm, AdminUploadVersionForm } from './admin-upload.tsx';
import { currentView } from './admin-tabs.tsx';
import { AdminPager } from './admin-ui.tsx';
import { AdminRatingList } from './admin-ratings.tsx';

// The views of the admin area rendered from the in-memory store: the row actions each item allows,
// the marks, the one-line event summaries without raw JSON in the table cell, the pager and the tabs

const ta = messages('en').admin;
const es = ta.eventSummaries;
const labels = ta.formatLabels;
const PAGE = { page: 1, pageSize: 25 };

// One source as the catalogue gives it (lib/sources/catalogue.ts)
function entry(overrides: Partial<SourceEntry> & { id: string; title: string }): SourceEntry {
  return {
    entity: 'document',
    registryId: 'r',
    registryKind: 'page',
    documentId: overrides.id,
    type: 'web_page',
    url: `https://nik.uni-obuda.hu/${overrides.id}`,
    state: 'active',
    served: true,
    updatedAt: new Date('2026-10-15T10:00:00Z'),
    language: 'hu',
    documentType: 'regulation',
    programmes: [],
    tags: [],
    parentId: null,
    parentTitle: null,
    frozen: false,
    isPublic: true,
    enabled: true,
    consecutiveFailures: 0,
    childCount: 0,
    parseFailed: false,
    versionNumber: 1,
    guide: null,
    version: 1,
    ...overrides
  };
}

const CATALOGUE: SourceEntry[] = [
  entry({ id: 'w1', title: 'Faculty regulations', entity: 'website', type: 'website', documentId: null, state: 'website', childCount: 2, served: false, registryId: 'w1', registryKind: 'listing' }),
  entry({ id: 'd1', title: 'Exam rules', type: 'pdf', parentId: 'w1', parentTitle: 'Faculty regulations', registryKind: 'listing', registryId: 'w1' }),
  entry({ id: 'd2', title: 'Fees', type: 'word', parentId: 'w1', parentTitle: 'Faculty regulations', registryKind: 'listing', registryId: 'w1', state: 'pending_review', served: false }),
  entry({ id: 'd3', title: 'Deadlines page', consecutiveFailures: 3 }),
  entry({ id: 'd4', title: 'Notice on registration', type: 'text', url: 'https://assistant.test/sources/d4', registryKind: 'text', isPublic: false }),
  entry({ id: 's1', title: 'Tanulmányi és Vizsgaszabályzat', type: 'pdf', frozen: true, registryKind: 'upload' }),
  entry({ id: 's2', title: 'Curriculum CSE', type: 'spreadsheet', frozen: true, registryKind: 'upload' })
];

describe('admin views', () => {
  it('names the sources of a rated answer that found no evidence the closest ones, and gives the answer region a name', () => {
    const rating = { id: 'r1', rating: 2, comment: null, ratedAt: new Date('2026-10-26T09:00:00Z'), question: 'Q', personal: false, answer: 'A', answeredAt: new Date('2026-10-26T08:59:00Z'), sources: ['Tanulmányi és vizsgaszabályzat'] };
    const answered = renderToStaticMarkup(<AdminRatingList ratings={[{ ...rating, outcome: 'answer' }]} ta={ta} />);
    expect(answered).toContain('<dt>Cited sources</dt>');
    const notFound = renderToStaticMarkup(<AdminRatingList ratings={[{ ...rating, outcome: 'not_found' }]} ta={ta} />);
    expect(notFound).toContain('<dt>Closest sources</dt>');
    expect(notFound).not.toContain('Cited sources');
    expect(notFound).toContain('role="region" aria-label="The rated answer"');
    const hu = renderToStaticMarkup(<AdminRatingList ratings={[{ ...rating, outcome: 'not_found' }]} ta={messages('hu').admin} />);
    expect(hu).toContain('<dt>Legközelebbi források</dt>');
  });

  it('offers fetch and disable for an enabled source, enable for a disabled one, and nothing for the snapshot', async () => {
    const { store } = memoryAdminStore(sampleRows());
    const sources = await store.listSources();
    const actions = (name: string) => renderToStaticMarkup(<SourceActions source={sources.find(source => source.name === name)!} csrf="t" next="/admin/sources" ta={ta} />);
    expect(actions('Curricula')).toContain(`/api/admin/sources/${ids.sourceA}/fetch`);
    expect(actions('Curricula')).toContain('Disable');
    expect(actions('Curricula')).toContain('data-confirm');
    expect(actions('Archive')).toContain('Enable');
    expect(actions('Archive')).not.toContain('Fetch now');
    expect(actions('snapshot-2026-10-15')).toContain('read only');
    expect(actions('snapshot-2026-10-15')).not.toContain('<form');
  });

  it('lists every source once in one flat list by title, a website and its pages as separate rows', () => {
    const listed = listSources(CATALOGUE);
    expect(listed.map(item => item.id)).toEqual(['s2', 'd3', 'd1', 'w1', 'd2', 'd4', 's1']);
    const html = renderToStaticMarkup(<AdminSourceList entries={listed} ta={ta} />);
    expect(html).toContain('href="/admin/sources/w1"');
    expect(html).toContain('found on <a href="/admin/sources/w1">Faculty regulations</a>');
    expect(html).toContain('source-type-pdf');
    expect(html).toContain('source-type-text');
    expect(html).toContain('Pasted text');
    expect(html).toContain('>internal<');
    expect(html).toContain('failing (3 checks in a row)');
    // A source the evaluation uses: a lock with its reason, and nothing else
    expect(html.match(/title="Read-only: used by the evaluation"/gu)).toHaveLength(2);
    expect(html).not.toMatch(/snapshot|collection|evaluation corpus|read only/iu);
    expect(html).not.toContain('<details');
    expect(html).not.toMatch(/>[^<]*\bdocuments?\b[^<]*</iu);
    // Every cell carries its label for the stacked cards of a narrow screen
    expect(html.match(/<td(?![^>]*data-label)/gu)).toBeNull();
  });

  it('filters by text, type, status and tag, a matching page standing on its own', () => {
    expect(matchesQuery(CATALOGUE[1]!, { q: 'exam' })).toBe(true);
    expect(matchesQuery(CATALOGUE[1]!, { type: 'word' })).toBe(false);
    expect(listSources(CATALOGUE, { type: 'word' }).map(item => item.id)).toEqual(['d2']);
    expect(listSources(CATALOGUE, { state: 'failing' }).map(item => item.id)).toEqual(['d3']);
    expect(listSources(CATALOGUE, { q: 'vizsga' }).map(item => item.id)).toEqual(['s1']);
  });

  it('offers the three ways to add a source, each a form of the new-source route', () => {
    const html = renderToStaticMarkup(<AddSourceDialog csrf="t" initial="text" limit="2 MB" tags={[{ id: 't1', label: 'Exams' }]} />);
    for (const label of ['Upload a file', 'Paste a link', 'Paste text']) expect(html).toContain(label);
    expect(html.match(/action="\/api\/admin\/sources"/gu)).toHaveLength(3);
    expect(html).toContain('name="kind" value="upload"');
    // The link asks for the address, a title and tags only: no type, no following of links
    expect(html).toContain('name="form" value="link"');
    expect(html).toContain('name="tagIds" value="t1"');
    expect(html).not.toContain('value="listing"');
    expect(html).not.toContain('value="file"');
    // The upload asks for no address
    const upload = html.slice(html.indexOf('id="add-panel-upload"'), html.indexOf('id="add-panel-link"'));
    expect(upload).not.toContain('name="location"');
    expect(html).toContain('name="kind" value="text"');
    expect(html).toContain('name="isPublic" value="true"');
    expect(html).toContain('.txt,.md');
    // The text mode is the open panel
    expect(html).toMatch(/id="add-panel-text"(?![^>]*hidden)/u);
    expect(html).toMatch(/id="add-panel-upload"[^>]*hidden/u);
  });

  it('shows the source guide with its topics and the English version', () => {
    const source = entry({ id: 'g', title: 'TVSZ' });
    const html = renderToStaticMarkup(
      <AdminSourceGuide guide={{ language: 'hu', summary: 'A szabályzat a vizsgákat rendezi.', topics: ['vizsgák', 'határidők'], summaryEn: 'The regulation governs exams.', topicsEn: ['exams', 'deadlines'] }} entry={source} ta={ta} />
    );
    expect(html).toContain('lang="hu"');
    expect(html).toContain('<li>vizsgák</li>');
    expect(html).toContain('In English');
    expect(html).toContain('The regulation governs exams.');
    expect(renderToStaticMarkup(<AdminSourceGuide guide={null} entry={source} ta={ta} />)).toContain('No guide yet');
  });

  it('offers approve and exclude for a source under review, serve again for an excluded one, and re-index for a served one', async () => {
    const { store } = memoryAdminStore(sampleRows());
    const { items } = await store.listDocuments({}, PAGE);
    const row = (title: string) => renderToStaticMarkup(<DocumentActions document={items.find(item => item.title === title)!} csrf="t" next="/admin/sources" ta={ta} />);
    expect(row('Study regulations')).toContain(`/api/admin/documents/${ids.document3}/approve`);
    expect(row('Study regulations')).toContain(`/api/admin/documents/${ids.document3}/exclude`);
    expect(row('Study regulations')).not.toContain('/reindex');
    expect(row('Curriculum old')).toContain('Serve again');
    expect(row('Curriculum CSE')).toContain('/reindex');
    expect(row('Curriculum CSE')).not.toContain('/approve');
  });

  it('fills the source form for an edit with its version, and the metadata form with its locks', async () => {
    const { store } = memoryAdminStore(sampleRows());
    const source = (await store.getSource(ids.sourceA))!;
    const form = renderToStaticMarkup(<AdminSourceForm source={source} csrf="t" ta={ta} />);
    expect(form).toContain(`action="/api/admin/sources/${ids.sourceA}"`);
    expect(form).toContain('name="version" value="1"');
    expect(form).toContain('value="Curricula"');
    // Following links is a setting of an existing source, off unless it is a website
    expect(form).toContain('name="follow" value="true"');
    expect(form).not.toContain('<select name="kind"');
    expect(renderToStaticMarkup(<AdminSourceForm csrf="t" ta={ta} />)).toContain('action="/api/admin/sources"');

    await store.updateDocument(ids.document1, 1, { title: 'Edited' }, [], ids.admin);
    const document = (await store.getDocument(ids.document1))!;
    const metadata = renderToStaticMarkup(<AdminDocumentForm document={document} csrf="t" ta={ta} />);
    expect(metadata).toContain('name="version" value="2"');
    expect(metadata).toContain('edited by hand');
    expect(metadata).toContain('name="unlock" value="title"');
    expect(metadata).not.toContain('name="unlock" value="language"');
  });

  it('summarises each event in one line, with the raw detail behind a disclosure', async () => {
    const { store } = memoryAdminStore(sampleRows());
    await store.updateSource(ids.sourceA, 1, { enabled: false }, ids.admin);
    await store.requestJobs('index', null, ids.admin);
    const { items } = await store.listEvents({}, PAGE);
    const html = renderToStaticMarkup(<AdminEventsTable events={items} ta={ta} />);
    expect(html).toContain('Source disabled');
    expect(html).toContain('Re-index of the whole corpus requested');
    expect(html).toContain('<summary>Details</summary>');
    // JSON appears only inside the disclosure
    expect(html.replace(/<details[\s\S]*?<\/details>/gu, '')).not.toMatch(/\{&quot;/u);

    expect(summariseEvent({ subject: 'document', action: 'changed', detail: { version: 2, mimeType: 'text/html; charset=utf-8', bytes: 2048 } }, es, labels)).toBe('New version 2 (text/html, 2.0 kB)');
    expect(summariseEvent({ subject: 'document', action: 'edited', detail: { derived: { title: 'x', validFrom: 'y' }, locked: ['language'] } }, es, labels)).toBe('Metadata derived from the new version: title, valid from; kept as edited: language');
    expect(summariseEvent({ subject: 'source', action: 'failed', detail: { status: 404, consecutive: 2 } }, es, labels)).toBe('Check failed (HTTP 404), 2 in a row');
    expect(summariseEvent({ subject: 'source', action: 'edited', detail: { jobId: 'j', action: 'fetch_requested' } }, es, labels)).toBe('Fetch requested');
    expect(summariseEvent({ subject: 'document', action: 'deleted', detail: { cleanup: true, version: 1 } }, es, labels)).toBe('Superseded version 1 removed by the cleanup');
  });

  it('shows the error of a failed job on demand only', async () => {
    const rows = sampleRows();
    rows.jobs![0] = { ...rows.jobs![0]!, status: 'failed', error: 'HTTP 503' };
    const { store } = memoryAdminStore(rows);
    const html = renderToStaticMarkup(<AdminJobsTable jobs={(await store.listJobs({}, PAGE)).items} ta={ta} />);
    expect(html).toContain('<summary>Show error</summary>');
    expect(html).toContain('HTTP 503');
    expect(formatDuration(new Date(0), new Date(90_000))).toBe('90 s');
  });

  it('pages with the query kept, and marks the current view', () => {
    const html = renderToStaticMarkup(<AdminPager path="/admin/documents" query={{ status: 'active', q: undefined }} page={2} pageSize={25} total={60} tc={ta.components} />);
    expect(html).toContain('26 to 50 of 60');
    expect(html).toContain('href="/admin/documents?status=active&amp;page=1"');
    expect(html).toContain('href="/admin/documents?status=active&amp;page=3"');
    expect(renderToStaticMarkup(<AdminPager path="/admin/jobs" query={{}} page={1} pageSize={25} total={0} tc={ta.components} />)).toBe('');
    expect(pathWith('/admin/history', { subject: 'source', action: '', page: 1 })).toBe('/admin/history?subject=source&page=1');
    expect(currentView('/admin')).toBe('/admin');
    expect(currentView('/admin/sources/new')).toBe('/admin/sources');
    expect(currentView(`/admin/sources/${ids.document1}`)).toBe('/admin/sources');
    expect(currentView('/admin/history')).toBe('/admin/history');
    expect(currentView('/admin/discover/1')).toBe('/admin/sources');
  });

  describe('round 2 of the audit', () => {
    it('shows a source the evaluation uses read-only, without any form', async () => {
      const { store } = memoryAdminStore(sampleRows());
      const { items } = await store.listDocuments({ sourceId: ids.snapshot }, PAGE);
      const html = items.map(item => renderToStaticMarkup(<DocumentActions document={item} csrf="t" next="/admin/sources" ta={ta} />)).join('');
      expect(html).toContain('read only');
      expect(html).not.toContain('<form');
      const list = renderToStaticMarkup(<AdminSourceList entries={CATALOGUE.filter(item => item.frozen)} ta={ta} />);
      expect(list).toContain('Read-only: used by the evaluation');
      expect(list).not.toContain('<form');
    });

    it('offers a retry for a failed parse of a source', async () => {
      const rows = sampleRows();
      rows.versions!.push({ id: 'failed', documentId: ids.document1, version: 3, contentHash: 'f'.repeat(64), pageCount: null, ocrPages: [], parseStatus: 'failed', fetchedAt: new Date() });
      rows.documentTags = [{ documentId: ids.document1, tagId: ids.tagFees }];
      const { store } = memoryAdminStore(rows);
      const document = (await store.getDocument(ids.document1))!;
      const html = renderToStaticMarkup(<DocumentActions document={document} csrf="t" next="/admin/sources" ta={ta} />);
      expect(html).toContain(`/api/admin/documents/${ids.document1}/retry`);
      expect(html).toContain('Retry parse');
      expect(document.newestVersion?.parseStatus).toBe('failed');
      expect(document.tags.own.map(tag => tag.slug)).toEqual(['fees']);
    });

    it('lists the tag library with its jobs by tag, and a picker that keeps inherited tags fixed', async () => {
      const { store } = memoryAdminStore(sampleRows());
      const tags = await store.listTags();
      const table = renderToStaticMarkup(<AdminTagTable tags={tags} csrf="t" ta={ta} />);
      expect(table).toContain('Vizsgák');
      expect(table).toContain('name="tag" value="exams"');
      expect(table).not.toContain('name="tag" value="fees"');
      const picker = renderToStaticMarkup(
        <AdminTagPicker action={`/api/admin/documents/${ids.document2}/tags`} csrf="t" next="/x" version={1} library={tags} selected={[]} inherited={[tags[0]!]} ta={ta} />
      );
      expect(picker).toContain('name="version" value="1"');
      expect(picker.match(/disabled=""/gu)).toHaveLength(1);
      expect(renderToStaticMarkup(<AdminTagForm csrf="t" ta={ta} />)).toContain('pattern="[a-z0-9][a-z0-9\\-]{0,62}"');
    });

    it('asks a listing for its file types, and a new source for the schedule of its type by default', () => {
      const html = renderToStaticMarkup(<AdminSourceForm csrf="t" ta={ta} />);
      expect(html).toContain('name="includeTypes" value="pdf"');
      expect(html).toContain('value="default" selected=""');
      expect(html).not.toContain('not built');
    });

    it('sends the upload forms as multipart without an address, which the system gives the file', () => {
      const source = renderToStaticMarkup(<AdminUploadSourceForm csrf="t" ta={ta} />);
      expect(source.toLowerCase()).toContain('enctype="multipart/form-data"');
      expect(source).not.toContain('name="location"');
      expect(renderToStaticMarkup(<AdminUploadVersionForm documentId={ids.document1} csrf="t" ta={ta} />)).toContain(`/api/admin/documents/${ids.document1}/versions`);
    });

    it('summarises the new events in one line', () => {
      expect(summariseEvent({ subject: 'source', action: 'enabled', detail: {} }, es, labels)).toBe('Source enabled');
      expect(summariseEvent({ subject: 'source', action: 'tagged', detail: { tag: 'exams' } }, es, labels)).toBe('Tag attached: exams; re-index queued');
      expect(summariseEvent({ subject: 'document', action: 'missing', detail: { delisted: true } }, es, labels)).toMatch(/listing no longer links it/u);
      expect(summariseEvent({ subject: 'source', action: 'fetched', detail: { status: 200, links: 4, gained: 1, changed: 2, lost: 1, jobId: 'j' } }, es, labels)).toBe('Listing checked (HTTP 200): 4 links, 1 gained, 2 changed, 1 lost; discovery job queued');
      expect(summariseEvent({ subject: 'document', action: 'uploaded', detail: { version: 2, format: 'pdf', bytes: 2048 } }, es, labels)).toBe('Version 2 uploaded (PDF, 2.0 kB); parse queued');
      expect(summariseEvent({ subject: 'document', action: 'reindexed', detail: { retry: true, version: 3 } }, es, labels)).toMatch(/^Retry of version 3 requested/u);
      expect(summariseEvent({ subject: 'tag', action: 'deleted', detail: { slug: 'fees' } }, es, labels)).toBe('Tag removed from the library: fees');
    });
  });
});
