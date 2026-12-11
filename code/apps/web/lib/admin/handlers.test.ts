import { existsSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';
import { CSRF_COOKIE } from '../auth/cookies.ts';
import { checkCsrf, CSRF_FIELD, CSRF_HEADER, requestHost } from '../auth/csrf.ts';
import type { AccessClaims } from '../auth/tokens.ts';
import {
  adminReturnPath,
  createJobs,
  createSource,
  createTag,
  deleteTag,
  getTag,
  listTags,
  retryDocument,
  setTags,
  setVisibility,
  updateTag,
  uploadVersion,
  fetchSource,
  getConfiguration,
  getDocument,
  getSource,
  INLINE_HEADER,
  listDocuments,
  listEvents,
  listJobs,
  listSources,
  reindexDocument,
  reviewDocument,
  updateDocument,
  updateSource,
  type AdminRouteDependencies
} from './handlers.ts';
import { ids, memoryAdminStore, sampleRows } from './memory-store.ts';
import { expectedVersion, sourceFromForm } from './request.ts';
import type { LinkDetection } from './link-type.ts';
import type { AdminStore } from './store.ts';

// The administrator routes with the in-memory store: no database, no Next.js server, no network

const admin: AccessClaims = { sub: ids.admin, sid: 's1', role: 'administrator' };
const student: AccessClaims = { sub: ids.student, sid: 's2', role: 'student' };
const ORIGIN = 'http://localhost:3000';
const TOKEN = 'csrf-token-of-this-browser';
const RUNNING_JOB = '0199d000-0000-7000-8000-000000000102';

// The real double-submit check, so that a missing or wrong token is refused as in production
const csrfValid = (request: NextRequest, fields: Record<string, string>) =>
  checkCsrf({
    cookie: request.cookies.get(CSRF_COOKIE)?.value,
    submitted: request.headers.get(CSRF_HEADER) ?? fields[CSRF_FIELD],
    origin: request.headers.get('origin'),
    host: requestHost(request.headers)
  });

// The guard of the fetcher stands in: the university hosts pass, an internal address is refused
const checkUrl = async (url: string) => (new URL(url).hostname.endsWith('uni-obuda.hu') ? null : `${url}: host is not on the allow-list (uni-obuda.hu)`);

// The type check of a pasted link stands in: by the extension, a page otherwise; "down" is unreachable
const detectLink = async (url: string): Promise<LinkDetection> => {
  if (url.includes('down')) return { ok: false, reason: 'unreachable', detail: 'The address could not be reached.' };
  if (url.endsWith('.zip')) return { ok: false, reason: 'unsupported', detail: 'The address answers with application/zip.' };
  if (url.endsWith('.pdf')) return { ok: true, type: 'pdf', kind: 'file', mimeType: 'application/pdf', url };
  return { ok: true, type: 'web_page', kind: 'page', mimeType: 'text/html', url };
};
const BASE = 'https://agent.example';

function setup(claims: AccessClaims | null = admin, rows = sampleRows(), filesDir: string | null = null) {
  const memory = memoryAdminStore(rows);
  const deps: AdminRouteDependencies = { claims: async () => claims, csrfValid, sessionRole: async current => current.role, checkUrl, store: memory.store, filesDir, detectLink, publicBaseUrl: BASE };
  return { deps, rows: memory.rows };
}

// A multipart form of the admin pages with a file
function postFile(path: string, file: { name: string; type: string; bytes: Uint8Array | string } | null, fields: Record<string, string> = {}) {
  const form = new FormData();
  form.set(CSRF_FIELD, TOKEN);
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  if (file) form.set('file', new File([typeof file.bytes === 'string' ? file.bytes : Buffer.from(file.bytes)], file.name, { type: file.type }));
  return new NextRequest(`${ORIGIN}${path}`, { method: 'POST', headers: { ...browser, [CSRF_HEADER]: TOKEN }, body: form });
}

const PDF = '%PDF-1.7\n1 0 obj << >> endobj\ntrailer << >>\n%%EOF';

const browser = { cookie: `${CSRF_COOKIE}=${TOKEN}`, origin: ORIGIN, 'x-forwarded-host': 'localhost:3000' };

const get = (path: string) => new NextRequest(`${ORIGIN}${path}`, { headers: browser });

// A form post of the admin pages, with the token in the hidden field unless told otherwise
function postForm(path: string, fields: Record<string, string | string[]> = {}, token: string | null = TOKEN, extra: Record<string, string> = {}) {
  const body = new URLSearchParams();
  if (token !== null) body.set(CSRF_FIELD, token);
  for (const [name, value] of Object.entries(fields)) for (const item of [value].flat()) body.append(name, item);
  return new NextRequest(`${ORIGIN}${path}`, { method: 'POST', headers: { ...browser, 'content-type': 'application/x-www-form-urlencoded', ...extra }, body: body.toString() });
}

// A JSON client, with the token in the request header unless told otherwise
function sendJson(method: string, path: string, body: unknown = undefined, options: { token?: string | null; ifMatch?: string } = {}) {
  const token = options.token === undefined ? TOKEN : options.token;
  return new NextRequest(`${ORIGIN}${path}`, {
    method,
    headers: { ...browser, 'content-type': 'application/json', ...(token !== null && { [CSRF_HEADER]: token }), ...(options.ifMatch && { 'if-match': options.ifMatch }) },
    ...(body !== undefined && { body: JSON.stringify(body) })
  });
}
const postJson = (path: string, body?: unknown, token: string | null = TOKEN) => sendJson('POST', path, body, { token });

const isProblem = async (response: Response, status: number, title?: string) => {
  expect(response.status).toBe(status);
  expect(response.headers.get('content-type')).toBe('application/problem+json');
  const body = await response.json();
  expect(body).toMatchObject({ type: 'about:blank', status, ...(title && { title }) });
  return body as { detail?: string };
};

const location = (response: Response) => {
  expect(response.status).toBe(303);
  return response.headers.get('location');
};

const SOURCE = { name: 'Deadlines', kind: 'page', location: 'https://nik.uni-obuda.hu/hataridok/', checkInterval: 1440, defaultLanguage: 'hu' };

describe('administrator routes', () => {
  it('refuses a student with 403 and a missing session with 401 on every route, before reading anything', async () => {
    for (const claims of [student, null]) {
      const { deps, rows } = setup(claims);
      const status = claims ? 403 : 401;
      const responses = await Promise.all([
        listSources(get('/api/admin/sources'), deps),
        getSource(get(`/api/admin/sources/${ids.sourceA}`), ids.sourceA, deps),
        createSource(postJson('/api/admin/sources', SOURCE), deps),
        updateSource(sendJson('PATCH', `/api/admin/sources/${ids.sourceA}`, { enabled: false }, { ifMatch: '"1"' }), ids.sourceA, deps),
        listDocuments(get('/api/admin/documents'), deps),
        getDocument(get(`/api/admin/documents/${ids.document1}`), ids.document1, deps),
        updateDocument(sendJson('PATCH', `/api/admin/documents/${ids.document1}`, { title: 'x' }, { ifMatch: '"1"' }), ids.document1, deps),
        reviewDocument(postJson(`/api/admin/documents/${ids.document3}/approve`), ids.document3, 'approve', deps),
        listJobs(get('/api/admin/jobs'), deps),
        listEvents(get('/api/admin/events'), deps),
        getConfiguration(get('/api/admin/configuration'), deps),
        reindexDocument(postForm(`/api/admin/documents/${ids.document1}/reindex`), ids.document1, deps),
        fetchSource(postForm(`/api/admin/sources/${ids.sourceA}/fetch`), ids.sourceA, deps),
        createJobs(postJson('/api/admin/jobs', { stage: 'index' }), deps)
      ]);
      for (const response of responses) await isProblem(response, status);
      expect(rows.jobs).toHaveLength(2);
      expect(rows.sources).toHaveLength(4);
    }
  });

  it('refuses a change whose CSRF token is missing or wrong, as a form and as a JSON client', async () => {
    const { deps, rows } = setup();
    const refused = [
      reindexDocument(postForm(`/api/admin/documents/${ids.document1}/reindex`, {}, null), ids.document1, deps),
      reindexDocument(postForm(`/api/admin/documents/${ids.document1}/reindex`, {}, 'another token'), ids.document1, deps),
      fetchSource(postJson(`/api/admin/sources/${ids.sourceA}/fetch`, undefined, null), ids.sourceA, deps),
      createJobs(postJson('/api/admin/jobs', { stage: 'index' }, 'another token'), deps),
      createSource(postJson('/api/admin/sources', SOURCE, null), deps),
      updateSource(sendJson('PATCH', `/api/admin/sources/${ids.sourceA}`, { enabled: false }, { ifMatch: '"1"', token: null }), ids.sourceA, deps),
      updateDocument(postForm(`/api/admin/documents/${ids.document1}`, { title: 'x', version: '1' }, 'another token'), ids.document1, deps),
      // The right token from a foreign origin
      createJobs(new NextRequest(`${ORIGIN}/api/admin/jobs`, { method: 'POST', headers: { ...browser, origin: 'https://evil.example', [CSRF_HEADER]: TOKEN }, body: '{}' }), deps)
    ];
    for (const response of await Promise.all(refused)) await isProblem(response, 403, 'Forbidden');
    expect(rows.jobs).toHaveLength(2);
    expect(rows.events).toHaveLength(2);
  });

  it('refuses a change from a session revoked or demoted since its token was issued, while reads go on until the token expires', async () => {
    const revoked = setup();
    revoked.deps.sessionRole = async () => null;
    await isProblem(await createJobs(postJson('/api/admin/jobs', { stage: 'index' }), revoked.deps), 401);
    await isProblem(await fetchSource(postJson(`/api/admin/sources/${ids.sourceA}/fetch`), ids.sourceA, revoked.deps), 401);
    const demoted = setup();
    demoted.deps.sessionRole = async () => 'student';
    await isProblem(await createJobs(postJson('/api/admin/jobs', { stage: 'index' }), demoted.deps), 403, 'Forbidden');
    await isProblem(await createTag(postJson('/api/admin/tags', { slug: 'deadlines', labelHu: 'Határidők', labelEn: 'Deadlines' }), demoted.deps), 403, 'Forbidden');
    expect(revoked.rows.jobs).toHaveLength(2);
    expect(demoted.rows.jobs).toHaveLength(2);
    expect((await listSources(get('/api/admin/sources'), demoted.deps)).status).toBe(200);
  });

  it('lists the sources, the documents by filter and page, the jobs, the events and the configuration as JSON', async () => {
    const { deps } = setup();
    const sources = await (await listSources(get('/api/admin/sources'), deps)).json();
    expect(sources.sources.map((source: { name: string }) => source.name)).toEqual(['Archive', 'Curricula', 'Regulations', 'snapshot-2026-10-15']);

    const filtered = await (await listDocuments(get(`/api/admin/documents?sourceId=${ids.sourceA}&status=active&q=cse`), deps)).json();
    expect(filtered).toMatchObject({ total: 1, page: 1, pageSize: 25 });
    expect(filtered.documents.map((document: { id: string }) => document.id)).toEqual([ids.document1]);
    const paged = await (await listDocuments(get('/api/admin/documents?status=&page=2&pageSize=2'), deps)).json();
    expect(paged).toMatchObject({ total: 4, page: 2, pageSize: 2 });

    const jobs = await (await listJobs(get('/api/admin/jobs?limit=1'), deps)).json();
    expect(jobs).toMatchObject({ total: 2, pageSize: 1 });
    expect(jobs.jobs[0]).toMatchObject({ id: RUNNING_JOB, stage: 'index', status: 'running', createdAt: '2026-10-19T08:05:00.000Z' });
    expect((await (await listJobs(get('/api/admin/jobs?status=succeeded'), deps)).json()).total).toBe(1);

    const events = await (await listEvents(get(`/api/admin/events?subject=document&subjectId=${ids.document3}`), deps)).json();
    expect(events.events).toHaveLength(1);
    expect(events.events[0]).toMatchObject({ action: 'reindexed', actor: ids.admin, subjectName: 'Study regulations', detail: { jobId: RUNNING_JOB } });
    expect((await (await listEvents(get(`/api/admin/events?sourceId=${ids.sourceA}&action=fetched`), deps)).json()).total).toBe(1);

    const configuration = await (await getConfiguration(get('/api/admin/configuration'), deps)).json();
    expect(configuration.configuration).toMatchObject({ chunkConfiguration: 'structure-512-64', bm25Generation: 3 });
    expect((await listSources(get('/api/admin/sources'), deps)).headers.get('cache-control')).toBe('no-store');
  });

  it('answers 400 for an invalid query string and 404 for an unknown item or without an active configuration', async () => {
    const { deps } = setup();
    await isProblem(await listDocuments(get('/api/admin/documents?status=bogus'), deps), 400, 'Bad request');
    await isProblem(await listDocuments(get('/api/admin/documents?sourceId=not-a-uuid'), deps), 400);
    await isProblem(await listJobs(get('/api/admin/jobs?limit=0'), deps), 400);
    await isProblem(await listJobs(get('/api/admin/jobs?limit=201'), deps), 400);
    await isProblem(await listEvents(get('/api/admin/events?subject=nobody'), deps), 400);
    await isProblem(await getSource(get('/api/admin/sources/x'), 'x', deps), 400);
    await isProblem(await getSource(get(`/api/admin/sources/${ids.unknown}`), ids.unknown, deps), 404);
    await isProblem(await getDocument(get(`/api/admin/documents/${ids.unknown}`), ids.unknown, deps), 404);
    const unconfigured = setup(admin, { ...sampleRows(), configuration: null });
    await isProblem(await getConfiguration(get('/api/admin/configuration'), unconfigured.deps), 404, 'No active configuration');
  });

  describe('sources', () => {
    it('adds a source from JSON with its defaults, an ETag and a created event, and refuses an invalid or duplicate one', async () => {
      const { deps, rows } = setup();
      const response = await createSource(postJson('/api/admin/sources', SOURCE), deps);
      expect(response.status).toBe(201);
      expect(response.headers.get('etag')).toBe('"1"');
      const { source } = await response.json();
      expect(source).toMatchObject({ ...SOURCE, reviewPolicy: 'review', enabled: true, defaultProgrammes: [], defaultDocumentType: null, version: 1 });
      expect(response.headers.get('location')).toBe(`/api/admin/sources/${source.id}`);
      expect(rows.events.at(-1)).toMatchObject({ subject: 'source', action: 'created', actor: ids.admin });

      await isProblem(await createSource(postJson('/api/admin/sources', SOURCE), deps), 409, 'Conflict');
      for (const body of [
        {},
        { ...SOURCE, location: 'ftp://nik.uni-obuda.hu/x' },
        { ...SOURCE, checkInterval: 5 },
        { ...SOURCE, defaultValidity: 'weekly' },
        { ...SOURCE, unknownField: 1 }
      ]) {
        await isProblem(await createSource(postJson('/api/admin/sources', body), deps), 400, 'Bad request');
      }
      // An upload source comes as a multipart form with its file, never as JSON
      await isProblem(await createSource(postJson('/api/admin/sources', { ...SOURCE, kind: 'upload' }), deps), 415);
      expect(rows.sources).toHaveLength(5);
    });

    it('applies the URL guard of the fetcher when a source is saved', async () => {
      const { deps, rows } = setup();
      const refused = await isProblem(await createSource(postJson('/api/admin/sources', { ...SOURCE, location: 'http://10.0.0.1/admin' }), deps), 400);
      expect(refused.detail).toMatch(/refused by the fetcher's rules: .*allow-list/);
      await isProblem(await updateSource(sendJson('PATCH', `/api/admin/sources/${ids.sourceA}`, { location: 'https://evil.example/' }, { ifMatch: '"1"' }), ids.sourceA, deps), 400);
      expect(rows.sources).toHaveLength(4);
      expect(rows.sources.find(row => row.id === ids.sourceA)!.version).toBe(1);
    });

    it('adds a source from the form, turning its strings into the JSON shape, and returns to the sources', async () => {
      const { deps, rows } = setup();
      const response = await createSource(
        postForm('/api/admin/sources', { form: 'source', next: '/admin/sources/new', name: 'Timetables', kind: 'file', location: 'https://nik.uni-obuda.hu/orarend.xlsx', checkInterval: '', reviewPolicy: 'auto', defaultDocumentType: 'timetable', defaultLanguage: '', defaultProgrammes: 'MI-BSc\n MI-MSc ,', defaultValidity: '2026-09-01..' }),
        deps
      );
      expect(location(response)).toBe(`/admin/sources/${rows.sources.at(-1)!.id}?notice=source_created`);
      expect(rows.sources.at(-1)).toMatchObject({ name: 'Timetables', kind: 'file', checkInterval: null, reviewPolicy: 'auto', defaultLanguage: null, defaultProgrammes: ['MI-BSc', 'MI-MSc'], defaultValidity: '2026-09-01..', enabled: false });
      // A refused form comes back to the form, or, posted by the script of the page, gets the problem detail in place
      const invalid = await createSource(postForm('/api/admin/sources', { form: 'source', next: '/admin/sources/new', name: 'X', kind: 'page', location: 'not a url' }), deps);
      expect(location(invalid)).toBe('/admin/sources/new?error=invalid_source');
      const inline = await createSource(postForm('/api/admin/sources', { form: 'source', name: 'X', kind: 'page', location: 'https://example.org/' }, TOKEN, { [INLINE_HEADER]: '1' }), deps);
      expect((await isProblem(inline, 400)).detail).toMatch(/allow-list/);
    });

    it('edits a source with If-Match, refuses a stale or missing version, and never edits the snapshot', async () => {
      const { deps, rows } = setup();
      const path = `/api/admin/sources/${ids.sourceA}`;
      await isProblem(await updateSource(sendJson('PATCH', path, { name: 'X' }), ids.sourceA, deps), 428, 'Precondition required');
      const edited = await updateSource(sendJson('PATCH', path, { name: 'Curricula of CSE', checkInterval: 10080 }, { ifMatch: '"1"' }), ids.sourceA, deps);
      expect(edited.status).toBe(200);
      expect(edited.headers.get('etag')).toBe('"2"');
      expect(await edited.json()).toMatchObject({ source: { name: 'Curricula of CSE', checkInterval: 10080, version: 2 }, changed: ['name', 'checkInterval'] });
      const stale = await isProblem(await updateSource(sendJson('PATCH', path, { name: 'Y' }, { ifMatch: '"1"' }), ids.sourceA, deps), 412, 'Precondition failed');
      expect(stale.detail).toContain('version 2');
      await isProblem(await updateSource(sendJson('PATCH', path, {}, { ifMatch: '"2"' }), ids.sourceA, deps), 400);
      await isProblem(await updateSource(sendJson('PATCH', path, { kind: 'upload' }, { ifMatch: '"2"' }), ids.sourceA, deps), 400);
      await isProblem(await updateSource(sendJson('PATCH', `/api/admin/sources/${ids.snapshot}`, { enabled: true }, { ifMatch: '"1"' }), ids.snapshot, deps), 409);
      await isProblem(await updateSource(sendJson('PATCH', `/api/admin/sources/${ids.unknown}`, { enabled: true }, { ifMatch: '"1"' }), ids.unknown, deps), 404);
      expect(rows.sources.find(row => row.id === ids.snapshot)).toMatchObject({ enabled: false, version: 1 });
    });

    it('disables and enables a source from the row buttons, which send only the switch and the version', async () => {
      const { deps, rows } = setup();
      const path = `/api/admin/sources/${ids.sourceA}`;
      const disabled = await updateSource(postForm(path, { enabled: 'false', version: '1', next: '/admin/sources' }), ids.sourceA, deps);
      expect(location(disabled)).toBe('/admin/sources?notice=source_disabled');
      expect(rows.sources.find(row => row.id === ids.sourceA)).toMatchObject({ enabled: false, name: 'Curricula', version: 2 });
      expect(rows.events.at(-1)).toMatchObject({ action: 'disabled' });
      const stale = await updateSource(postForm(path, { enabled: 'true', version: '1', next: '/admin/sources' }), ids.sourceA, deps);
      expect(location(stale)).toBe('/admin/sources?error=stale');
      const enabled = await updateSource(postForm(path, { enabled: 'true', version: '2', next: '/admin/sources' }), ids.sourceA, deps);
      expect(location(enabled)).toBe('/admin/sources?notice=source_enabled');
      // The full edit form sends the checkbox, which a browser leaves out when it is off
      const form = await updateSource(postForm(path, { form: 'source', version: '3', name: 'Curricula', kind: 'page', location: rows.sources.find(row => row.id === ids.sourceA)!.location, checkInterval: '1440', reviewPolicy: 'review', defaultDocumentType: 'regulation', defaultLanguage: 'hu', defaultProgrammes: '', defaultValidity: '', includePrefix: '' }), ids.sourceA, deps);
      expect(location(form)).toBe('/admin?notice=source_disabled');
    });

    it('queues a fetch job for an enabled source only, once, recorded as fetched', async () => {
      const { deps, rows } = setup();
      const response = await fetchSource(postJson(`/api/admin/sources/${ids.sourceA}/fetch`), ids.sourceA, deps);
      expect(response.status).toBe(201);
      const { job } = await response.json();
      expect(rows.events.at(-1)).toMatchObject({ subject: 'source', action: 'fetched', detail: { jobId: job.id, requested: true } });
      await isProblem(await fetchSource(postJson(`/api/admin/sources/${ids.sourceA}/fetch`), ids.sourceA, deps), 409, 'Conflict');
      await isProblem(await fetchSource(postJson(`/api/admin/sources/${ids.sourceOff}/fetch`), ids.sourceOff, deps), 400, 'Bad request');
      await isProblem(await fetchSource(postJson(`/api/admin/sources/${ids.snapshot}/fetch`), ids.snapshot, deps), 400, 'Bad request');
      await isProblem(await fetchSource(postJson(`/api/admin/sources/${ids.unknown}/fetch`), ids.unknown, deps), 404, 'Not found');
    });
  });

  describe('documents', () => {
    it('edits the metadata with If-Match, locks the changed fields and queues a re-index', async () => {
      const { deps, rows } = setup();
      const path = `/api/admin/documents/${ids.document1}`;
      const read = await getDocument(get(path), ids.document1, deps);
      expect(read.headers.get('etag')).toBe('"1"');
      await isProblem(await updateDocument(sendJson('PATCH', path, { title: 'X' }), ids.document1, deps), 428);
      const edited = await updateDocument(sendJson('PATCH', path, { title: 'Curriculum of CSE', validTo: '2027-08-31' }, { ifMatch: 'W/"1"' }), ids.document1, deps);
      expect(edited.status).toBe(200);
      expect(edited.headers.get('etag')).toBe('"2"');
      const body = await edited.json();
      expect(body).toMatchObject({ document: { title: 'Curriculum of CSE', lockedFields: ['title', 'validTo'], metadataVersion: 2 }, changed: ['title', 'validTo'] });
      expect(rows.jobs.find(job => job.id === body.jobId)).toMatchObject({ stage: 'index', documentId: ids.document1 });
      await isProblem(await updateDocument(sendJson('PATCH', path, { title: 'Y' }, { ifMatch: '"1"' }), ids.document1, deps), 412);
      for (const invalid of [{}, { title: '' }, { validFrom: '2026-13-01' }, { validFrom: '2027-01-01', validTo: '2026-01-01' }, { unlock: ['status'] }, { status: 'active' }]) {
        await isProblem(await updateDocument(sendJson('PATCH', path, invalid, { ifMatch: '"2"' }), ids.document1, deps), 400);
      }
    });

    it('takes the metadata form with its unlock boxes and comes back with a notice', async () => {
      const { deps, rows } = setup();
      const path = `/api/admin/documents/${ids.document1}`;
      const next = `/admin/documents/${ids.document1}`;
      const fields = { next, version: '1', title: 'Curriculum CSE', documentType: 'curriculum', language: 'hu', programmes: 'MI-BSc', validFrom: '2026-09-01', validTo: '' };
      expect(location(await updateDocument(postForm(path, fields), ids.document1, deps))).toBe(`${next}?notice=document_updated`);
      expect(rows.documents.find(row => row.id === ids.document1)).toMatchObject({ documentType: 'curriculum', lockedFields: ['documentType'], metadataVersion: 2 });
      expect(location(await updateDocument(postForm(path, { ...fields, version: '2' }), ids.document1, deps))).toBe(`${next}?notice=unchanged`);
      expect(location(await updateDocument(postForm(path, { ...fields, version: '2', unlock: ['documentType'] }), ids.document1, deps))).toBe(`${next}?notice=document_updated`);
      expect(rows.documents.find(row => row.id === ids.document1)).toMatchObject({ documentType: 'curriculum', lockedFields: [] });
    });

    it('approves and excludes a document, refusing a decision its status does not allow', async () => {
      const { deps, rows } = setup();
      const approved = await reviewDocument(postForm(`/api/admin/documents/${ids.document3}/approve`, { next: '/admin/documents?status=pending_review' }), ids.document3, 'approve', deps);
      expect(location(approved)).toBe('/admin/documents?status=pending_review&notice=document_approved');
      expect(rows.documents.find(row => row.id === ids.document3)!.status).toBe('active');
      await isProblem(await reviewDocument(postJson(`/api/admin/documents/${ids.document3}/approve`), ids.document3, 'approve', deps), 409);
      const excluded = await reviewDocument(postJson(`/api/admin/documents/${ids.document1}/exclude`), ids.document1, 'exclude', deps);
      expect(excluded.status).toBe(200);
      expect(rows.events.at(-1)).toMatchObject({ action: 'excluded' });
      await isProblem(await reviewDocument(postJson(`/api/admin/documents/${ids.unknown}/exclude`), ids.unknown, 'exclude', deps), 404);
    });

    it('queues a re-index job with its event, and answers 404, 409 and 400 as the case is', async () => {
      const { deps, rows } = setup();
      const response = await reindexDocument(postJson(`/api/admin/documents/${ids.document1}/reindex`), ids.document1, deps);
      expect(response.status).toBe(201);
      const { job } = await response.json();
      expect(rows.events.at(-1)).toMatchObject({ subject: 'document', subjectId: ids.document1, action: 'reindexed', detail: { jobId: job.id } });
      expect((await isProblem(await reindexDocument(postJson(`/api/admin/documents/${ids.document1}/reindex`), ids.document1, deps), 409, 'Conflict')).detail).toContain(job.id);
      await isProblem(await reindexDocument(postJson(`/api/admin/documents/${ids.unknown}/reindex`), ids.unknown, deps), 404, 'Not found');
      await isProblem(await reindexDocument(postJson('/api/admin/documents/x/reindex'), 'x', deps), 400, 'Bad request');
    });
  });

  it('queues fetch or index jobs per source, a fetch of every enabled source, or the whole-corpus index; never a chunk job', async () => {
    const { deps, rows } = setup();
    const perSource = await createJobs(postJson('/api/admin/jobs', { stage: 'index', sourceIds: [ids.sourceB, ids.sourceA] }), deps);
    expect(perSource.status).toBe(201);
    expect((await perSource.json()).jobs.map((job: { sourceId: string }) => job.sourceId)).toEqual([ids.sourceA, ids.sourceB]);

    const corpus = await createJobs(postJson('/api/admin/jobs', { stage: 'index' }), deps);
    expect((await corpus.json()).jobs).toEqual([{ id: expect.any(String), stage: 'index', status: 'queued', sourceId: null }]);
    expect(rows.events.at(-1)).toMatchObject({ subject: 'corpus', action: 'reindexed' });
    await isProblem(await createJobs(postJson('/api/admin/jobs', { stage: 'index' }), deps), 409, 'Conflict');

    const fetchAll = await createJobs(postForm('/api/admin/jobs', { stage: 'fetch', next: '/admin' }), deps);
    expect(location(fetchAll)).toBe('/admin?notice=jobs_queued');
    expect(rows.jobs.filter(job => job.stage === 'fetch' && job.status === 'queued')).toHaveLength(2);

    await isProblem(await createJobs(postJson('/api/admin/jobs', { stage: 'index', sourceIds: [ids.unknown] }), deps), 404, 'Not found');
    await isProblem(await createJobs(postJson('/api/admin/jobs', { stage: 'fetch', sourceIds: [ids.sourceOff] }), deps), 400);
    for (const body of [{}, { stage: 'chunk' }, { stage: 'embed' }, { stage: 'index', sourceIds: [] }, { stage: 'index', sourceIds: ['x'] }]) {
      await isProblem(await createJobs(postJson('/api/admin/jobs', body), deps), 400, 'Bad request');
    }
    const unconfigured = setup(admin, { ...sampleRows(), configuration: null });
    await isProblem(await createJobs(postJson('/api/admin/jobs', { stage: 'index' }), unconfigured.deps), 503, 'No active configuration');
  });

  it('answers 503 without the error text when the store fails, and sends a form back with an error', async () => {
    const failing = new Proxy({} as AdminStore, {
      get: () => () => Promise.reject(new Error('connect ECONNREFUSED postgresql://rag:secret@127.0.0.1:5433/rag'))
    });
    const deps: AdminRouteDependencies = { claims: async () => admin, csrfValid, sessionRole: async current => current.role, checkUrl, store: failing, filesDir: null, detectLink, publicBaseUrl: BASE };
    const body = await isProblem(await listSources(get('/api/admin/sources'), deps), 503, 'Service unavailable');
    expect(JSON.stringify(body)).not.toContain('secret');
    expect(JSON.stringify(await isProblem(await reindexDocument(postJson(`/api/admin/documents/${ids.document1}/reindex`), ids.document1, deps), 503))).not.toContain('secret');
    expect(location(await reindexDocument(postForm(`/api/admin/documents/${ids.document1}/reindex`), ids.document1, deps))).toBe(`/admin?error=unavailable`);
  });

  it('returns to an admin page only, with the outcome code replacing any earlier one', () => {
    expect(adminReturnPath(undefined, 'notice', 'fetch_queued')).toBe('/admin?notice=fetch_queued');
    expect(adminReturnPath('/admin/documents?status=active&notice=old&error=old', 'error', 'job_exists')).toBe('/admin/documents?status=active&error=job_exists');
    expect(adminReturnPath('/chat', 'notice', 'x')).toBe('/admin?notice=x');
    expect(adminReturnPath('/administration', 'notice', 'x')).toBe('/admin?notice=x');
    expect(adminReturnPath('//evil.example/admin', 'notice', 'x')).toBe('/admin?notice=x');
    expect(adminReturnPath('https://evil.example/admin', 'notice', 'x')).toBe('/admin?notice=x');
  });

  it('reads the version of an edit from If-Match or the form, and the source form fields', () => {
    expect(expectedVersion('"3"', undefined)).toBe(3);
    expect(expectedVersion('W/"12"', '1')).toBe(12);
    expect(expectedVersion(null, '4')).toBe(4);
    expect(expectedVersion('*', undefined)).toBeNull();
    expect(expectedVersion(null, undefined)).toBeNull();
    expect(sourceFromForm({ enabled: 'false' }, { checkboxes: false })).toEqual({ enabled: false });
    expect(sourceFromForm({ name: 'x' }, { checkboxes: true })).toEqual({ name: 'x', enabled: false });
  });

  describe('round 2 of the audit', () => {
    it('refuses every change to a document of the frozen snapshot with a problem detail, and a form with its code (D2)', async () => {
      const { deps, rows } = setup();
      const id = ids.frozenDocument;
      const before = JSON.stringify(rows.documents);
      const body = await isProblem(await updateDocument(sendJson('PATCH', `/api/admin/documents/${id}`, { title: 'x' }, { ifMatch: '"1"' }), id, deps), 409, 'Conflict');
      expect(body.detail).toMatch(/read-only because the evaluation uses it/);
      expect(body.detail).not.toMatch(/snapshot/u);
      await isProblem(await reviewDocument(postJson(`/api/admin/documents/${id}/approve`), id, 'approve', deps), 409);
      await isProblem(await reviewDocument(postJson(`/api/admin/documents/${id}/exclude`), id, 'exclude', deps), 409);
      await isProblem(await reindexDocument(postJson(`/api/admin/documents/${id}/reindex`), id, deps), 409);
      await isProblem(await retryDocument(postJson(`/api/admin/documents/${id}/retry`), id, deps), 409);
      await isProblem(await setTags(sendJson('PUT', `/api/admin/documents/${id}/tags`, { tagIds: [] }, { ifMatch: '"1"' }), 'document', id, deps), 409);
      await isProblem(await setTags(sendJson('PUT', `/api/admin/sources/${ids.snapshot}/tags`, { tagIds: [] }, { ifMatch: '"1"' }), 'source', ids.snapshot, deps), 409);
      expect(location(await reviewDocument(postForm(`/api/admin/documents/${id}/exclude`, { next: `/admin/documents/${id}` }), id, 'exclude', deps))).toBe(`/admin/documents/${id}?error=document_protected`);
      expect(JSON.stringify(rows.documents)).toBe(before);
      expect(rows.jobs).toHaveLength(2);
    });

    it('queues a retry of a failed version and refuses one when the served version is the newest (D7)', async () => {
      const { deps, rows } = setup();
      await isProblem(await retryDocument(postJson(`/api/admin/documents/${ids.document1}/retry`), ids.document1, deps), 409);
      rows.versions.push({ id: 'failed', documentId: ids.document1, version: 3, contentHash: 'f'.repeat(64), pageCount: null, ocrPages: [], parseStatus: 'failed', fetchedAt: new Date() });
      const response = await retryDocument(postJson(`/api/admin/documents/${ids.document1}/retry`), ids.document1, deps);
      expect(response.status).toBe(201);
      expect(await response.json()).toMatchObject({ job: { stage: 'parse', status: 'queued' }, version: 3 });
    });

    it('stores an uploaded version on the data volume and queues its parse; refuses a wrong type, a forged signature, a mismatch and the same file (item 8)', async () => {
      const filesDir = mkdtempSync(join(tmpdir(), 'uploads-'));
      const { deps, rows } = setup(admin, sampleRows(), filesDir);
      const path = `/api/admin/documents/${ids.document1}/versions`;
      const created = await uploadVersion(postFile(path, { name: 'tanterv.pdf', type: 'application/pdf', bytes: PDF }), ids.document1, deps);
      expect(created.status).toBe(201);
      expect(await created.json()).toMatchObject({ version: 3, job: { stage: 'parse' } });
      const version = rows.versions.at(-1)!;
      expect(version).toMatchObject({ version: 3, mimeType: 'application/pdf', parseStatus: 'pending', uploadedById: ids.admin });
      expect(readFileSync(join(filesDir, version.filePath!), 'utf8')).toBe(PDF);
      expect(rows.events.at(-1)).toMatchObject({ action: 'uploaded', detail: { version: 3, format: 'pdf' } });

      await isProblem(await uploadVersion(postFile(path, { name: 'notes.exe', type: 'application/octet-stream', bytes: 'plain text' }), ids.document1, deps), 415);
      await isProblem(await uploadVersion(postFile(path, { name: 'fake.pdf', type: 'application/pdf', bytes: 'MZ not a pdf' }), ids.document1, deps), 415);
      await isProblem(await uploadVersion(postFile(path, { name: 'real.docx', type: 'application/pdf', bytes: PDF }), ids.document1, deps), 415);
      await isProblem(await uploadVersion(postFile(path, null), ids.document1, deps), 400);
      // The same bytes again: no version, and the stored copy is removed
      const directories = readdirSync(join(filesDir, 'documents')).length;
      await isProblem(await uploadVersion(postFile(path, { name: 'tanterv.pdf', type: 'application/pdf', bytes: PDF }), ids.document1, deps), 409);
      expect(readdirSync(join(filesDir, 'documents'))).toHaveLength(directories);
      // A body that declares more than the cap is refused before it is read
      const huge = new NextRequest(`${ORIGIN}${path}`, { method: 'POST', headers: { ...browser, 'content-length': String(64 * 1024 * 1024) }, body: 'x' });
      await isProblem(await uploadVersion(huge, ids.document1, deps), 413);
      await isProblem(await uploadVersion(postFile(`/api/admin/documents/${ids.frozenDocument}/versions`, { name: 'x.pdf', type: 'application/pdf', bytes: PDF }), ids.frozenDocument, deps), 409);
      expect(rows.versions.filter(row => row.documentId === ids.document1)).toHaveLength(2);
    });

    it('adds an upload source from a multipart form without an address of its own, giving it the address of the file route', async () => {
      const filesDir = mkdtempSync(join(tmpdir(), 'uploads-'));
      const { deps, rows } = setup(admin, sampleRows(), filesDir);
      const fields = { kind: 'upload', name: 'Ösztöndíjszabályzat', title: '', documentType: 'regulation', programmes: '', language: 'hu', validity: '', next: '/admin/sources/new' };
      // From the page: a redirect to the new source
      const page = await createSource(postFile('/api/admin/sources', { name: 'osztondij.pdf', type: 'application/pdf', bytes: PDF }, fields), deps);
      const documentId = rows.documents.at(-1)!.id;
      expect(location(page)).toBe(`/admin/sources/${documentId}?notice=upload_created`);
      // From a script: JSON
      const { next: _next, ...scripted } = fields;
      const { name: _name, ...unnamed } = scripted;
      const response = await createSource(postFile('/api/admin/sources', { name: 'masik.pdf', type: 'application/pdf', bytes: PDF }, unnamed), deps);
      expect(response.status).toBe(201);
      const body = (await response.json()) as { documentId: string; sourceId: string };
      // The system gives the file its address, and the file name its name
      expect(rows.sources.find(row => row.id === body.sourceId)).toMatchObject({ kind: 'upload', name: 'masik', location: `${BASE}/sources/${body.documentId}/file` });
      expect(rows.documents.find(row => row.id === body.documentId)).toMatchObject({ canonicalUrl: `${BASE}/sources/${body.documentId}/file` });
      expect(existsSync(join(filesDir, rows.versions.at(-1)!.filePath!))).toBe(true);
      // An address is no longer a field of the upload
      await isProblem(await createSource(postJson('/api/admin/sources', { kind: 'upload', location: 'https://uni-obuda.hu/a.pdf' }), deps), 415);
      expect(rows.sources.filter(row => row.kind === 'upload')).toHaveLength(3);
    });

    it('adds a pasted text without a public address, internal unless marked public, stored as a text file with its parse job', async () => {
      const filesDir = mkdtempSync(join(tmpdir(), 'texts-'));
      const { deps, rows } = setup(admin, sampleRows(), filesDir);
      const text = 'A vizsgajelentkezés határideje a vizsga előtti második munkanap.\n\nA lemondás díjtalan.';
      const page = await createSource(postForm('/api/admin/sources', { kind: 'text', next: '/admin/sources?add=text', title: 'Vizsgajelentkezés', text, format: 'txt', language: 'hu', documentType: '', programmes: '' }), deps);
      const document = rows.documents.at(-1)!;
      expect(location(page)).toBe(`/admin/sources/${document.id}?notice=text_created`);
      const source = rows.sources.find(row => row.id === document.sourceId)!;
      expect(source).toMatchObject({ kind: 'text', checkInterval: null, enabled: true });
      expect(source.location).toBe(`${BASE}/sources/${document.id}`);
      expect(document.canonicalUrl).toBe(`${BASE}/sources/${document.id}`);
      expect(document).toMatchObject({ title: 'Vizsgajelentkezés', isPublic: false, status: 'active', language: 'hu' });
      const version = rows.versions.at(-1)!;
      expect(version.mimeType).toMatch(/^text\/plain/u);
      expect(readFileSync(join(filesDir, version.filePath!), 'utf8')).toBe(text);
      expect(rows.jobs.at(-1)).toMatchObject({ stage: 'parse', status: 'queued', documentId: document.id });
      // A text has no address to fetch
      expect(await deps.store.requestFetch(source.id, ids.admin)).toEqual({ kind: 'not_fetchable' });
      // From a script, marked public; an empty text or a missing title is refused
      const scripted = await createSource(sendJson('POST', '/api/admin/sources', { kind: 'text', title: 'Public notice', text: '# Heading\n\nBody', format: 'md', isPublic: true }), deps);
      expect(scripted.status).toBe(201);
      expect(rows.documents.at(-1)).toMatchObject({ isPublic: true });
      await isProblem(await createSource(sendJson('POST', '/api/admin/sources', { kind: 'text', title: 'Empty', text: '   ' }), deps), 400);
      await isProblem(await createSource(sendJson('POST', '/api/admin/sources', { kind: 'text', text: 'No title' }), deps), 400);
    });

    it('adds a pasted link as one source of the detected type, with its tags, and queues its first fetch', async () => {
      const { deps, rows } = setup();
      const page = await createSource(postForm('/api/admin/sources', { form: 'link', next: '/admin/sources?add=link', location: 'https://nik.uni-obuda.hu/files/tvsz.pdf', title: '', tagIds: [ids.tagExams] }), deps);
      const source = rows.sources.at(-1)!;
      expect(location(page)).toBe(`/admin/sources/${source.id}?notice=link_pdf`);
      expect(source).toMatchObject({ kind: 'file', name: 'tvsz', location: 'https://nik.uni-obuda.hu/files/tvsz.pdf', enabled: true, reviewPolicy: 'review' });
      expect(rows.sourceTags.filter(link => link.sourceId === source.id).map(link => link.tagId)).toEqual([ids.tagExams]);
      expect(rows.jobs.at(-1)).toMatchObject({ stage: 'fetch', status: 'queued', sourceId: source.id });
      // From a script, without a kind: a web page with the given title
      const scripted = await createSource(postJson('/api/admin/sources', { location: 'https://nik.uni-obuda.hu/hataridok', title: 'Deadlines' }), deps);
      expect(scripted.status).toBe(201);
      expect(await scripted.json()).toMatchObject({ type: 'web_page', kind: 'page' });
      expect(rows.sources.at(-1)).toMatchObject({ kind: 'page', name: 'Deadlines' });
      // Plain words when it cannot be added
      expect(location(await createSource(postForm('/api/admin/sources', { form: 'link', next: '/admin/sources?add=link', location: 'https://nik.uni-obuda.hu/down' }), deps))).toBe('/admin/sources?add=link&error=link_unreachable');
      await isProblem(await createSource(postJson('/api/admin/sources', { location: 'https://nik.uni-obuda.hu/a.zip' }), deps), 415);
      await isProblem(await createSource(postJson('/api/admin/sources', { location: 'https://example.org/page' }), deps), 400);
      await isProblem(await createSource(postJson('/api/admin/sources', { location: 'https://nik.uni-obuda.hu/files/tvsz.pdf' }), deps), 409);
    });

    it('turns the follow setting of an existing source into its kind', () => {
      const shown = { followShown: '1', baseKind: 'file' };
      expect(sourceFromForm({ ...shown, follow: 'true' }, { checkboxes: false })).toMatchObject({ kind: 'listing' });
      expect(sourceFromForm(shown, { checkboxes: false })).toMatchObject({ kind: 'file' });
      expect(sourceFromForm({ followShown: '1', baseKind: 'page' }, { checkboxes: false })).toMatchObject({ kind: 'page' });
    });

    it('marks a source public or internal against its version, and refuses the snapshot', async () => {
      const { deps, rows } = setup();
      const path = `/api/admin/documents/${ids.document1}/visibility`;
      const page = await setVisibility(postForm(path, { next: `/admin/sources/${ids.document1}`, isPublic: 'false', version: '1' }), ids.document1, deps);
      expect(location(page)).toBe(`/admin/sources/${ids.document1}?notice=visibility_updated`);
      expect(rows.documents.find(row => row.id === ids.document1)).toMatchObject({ isPublic: false, metadataVersion: 2 });
      expect(rows.events.at(-1)).toMatchObject({ subject: 'document', action: 'edited', detail: { changes: { isPublic: { from: true, to: false } } } });
      await isProblem(await setVisibility(sendJson('PATCH', path, { isPublic: true }, { ifMatch: '"1"' }), ids.document1, deps), 412);
      await isProblem(await setVisibility(sendJson('PATCH', path, { isPublic: true }), ids.document1, deps), 428);
      const json = await setVisibility(sendJson('PATCH', path, { isPublic: true }, { ifMatch: '"2"' }), ids.document1, deps);
      expect(json.status).toBe(200);
      await isProblem(await setVisibility(sendJson('PATCH', `/api/admin/documents/${ids.frozenDocument}/visibility`, { isPublic: false }, { ifMatch: '"1"' }), ids.frozenDocument, deps), 409);
    });

    it('creates, edits and deletes tags with ETags and If-Match, and sets the tags of a source (item 6)', async () => {
      const { deps, rows } = setup();
      const created = await createTag(postJson('/api/admin/tags', { slug: 'deadlines', labelHu: 'Határidők', labelEn: 'Deadlines', group: 'topic' }), deps);
      expect(created.status).toBe(201);
      expect(created.headers.get('etag')).toBe('"1"');
      const { tag } = (await created.json()) as { tag: { id: string } };
      await isProblem(await createTag(postJson('/api/admin/tags', { slug: 'Bad Slug', labelHu: 'x', labelEn: 'x' }), deps), 400);
      await isProblem(await createTag(postJson('/api/admin/tags', { slug: 'deadlines', labelHu: 'x', labelEn: 'x' }), deps), 409);
      expect((await (await getTag(get(`/api/admin/tags/${tag.id}`), tag.id, deps)).json()).tag).toMatchObject({ slug: 'deadlines', labelHu: 'Határidők' });
      await isProblem(await updateTag(sendJson('PATCH', `/api/admin/tags/${tag.id}`, { labelEn: 'Due dates' }), tag.id, deps), 428);
      const edited = await updateTag(sendJson('PATCH', `/api/admin/tags/${tag.id}`, { labelEn: 'Due dates' }, { ifMatch: '"1"' }), tag.id, deps);
      expect(edited.headers.get('etag')).toBe('"2"');
      await isProblem(await updateTag(sendJson('PATCH', `/api/admin/tags/${tag.id}`, { labelEn: 'x' }, { ifMatch: '"1"' }), tag.id, deps), 412);

      const set = await setTags(sendJson('PUT', `/api/admin/sources/${ids.sourceB}/tags`, { tagIds: [tag.id] }, { ifMatch: '"1"' }), 'source', ids.sourceB, deps);
      expect(set.status).toBe(200);
      expect(await set.json()).toMatchObject({ tagged: ['deadlines'], untagged: [] });
      await isProblem(await deleteTag(sendJson('DELETE', `/api/admin/tags/${tag.id}`, undefined, { ifMatch: '"2"' }), tag.id, deps), 409);
      // From the form: the tag set as repeated fields, then the deletion
      expect(location(await setTags(postForm(`/api/admin/sources/${ids.sourceB}/tags`, { version: '2', next: `/admin/sources/${ids.sourceB}` }), 'source', ids.sourceB, deps))).toBe(`/admin/sources/${ids.sourceB}?notice=tags_saved`);
      expect(location(await deleteTag(postForm(`/api/admin/tags/${tag.id}/delete`, { version: '2' }), tag.id, deps))).toBe('/admin/tags?notice=tag_deleted');
      expect((await (await listTags(get('/api/admin/tags'), deps)).json()).tags.map((row: { slug: string }) => row.slug)).toEqual(['exams', 'fees']);
      expect(rows.events.filter(event => event.subject === 'tag').map(event => event.action)).toEqual(['created', 'edited', 'deleted']);
    });

    it('queues jobs for the sources of a tag and filters the lists by tag (item 6)', async () => {
      const { deps } = setup();
      const response = await createJobs(postJson('/api/admin/jobs', { stage: 'fetch', tag: 'exams' }), deps);
      expect(response.status).toBe(201);
      expect((await response.json()).jobs).toEqual([expect.objectContaining({ sourceId: ids.sourceA, stage: 'fetch' })]);
      await isProblem(await createJobs(postJson('/api/admin/jobs', { stage: 'index', tag: 'nothing' }), deps), 404);
      await isProblem(await createJobs(postJson('/api/admin/jobs', { stage: 'index', tag: 'exams', sourceIds: [ids.sourceA] }), deps), 400);
      expect((await (await listSources(get('/api/admin/sources?tag=exams'), deps)).json()).sources.map((source: { id: string }) => source.id)).toEqual([ids.sourceA]);
      expect((await (await listDocuments(get('/api/admin/documents?tag=exams'), deps)).json()).total).toBe(2);
      await isProblem(await listSources(get('/api/admin/sources?tag=Not%20A%20Slug'), deps), 400);
    });
  });
});
