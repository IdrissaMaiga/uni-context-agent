import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { NextResponse, type NextRequest } from 'next/server';
import { safeNext } from '../auth/guard.ts';
import type { Role } from '../auth/roles.ts';
import type { AccessClaims } from '../auth/tokens.ts';
import { CSRF_FAILED, DATABASE_UNAVAILABLE, problem, SESSION_REQUIRED, seeOther } from '../http.ts';
import { BodyTooLargeError, readLimitedForm, readLimitedJson, tooLarge as bodyTooLarge } from '../request-limits.ts';
import type { ErrorCode, NoticeCode } from './notices.ts';
import {
  documentFromForm,
  DocumentPatch,
  DocumentsQuery,
  etagOf,
  EventsQuery,
  expectedVersion,
  firstIssue,
  Id,
  JobsBody,
  JobsQuery,
  queryObject,
  SourceBody,
  sourceFromForm,
  SourcePatch,
  SourcesQuery,
  TagBody,
  tagFromForm,
  TagPatch,
  TagSetBody,
  LinkSourceBody,
  linkFromForm,
  TextSourceBody,
  textSourceFromForm,
  UploadSourceBody,
  uploadSourceFromForm,
  VisibilityBody
} from './request.ts';
import type { AdminStore, DocumentMetadataInput, JobScope, MetadataField, SourceCreateInput, SourceInput, StoredUpload, TagInput } from './store.ts';
import { randomUUID } from 'node:crypto';
import type { LinkDetection, LinkType } from './link-type.ts';
import { checkUpload, MAX_UPLOAD_BYTES, storeText, storeUpload } from './upload.ts';

// The administrator routes (architecture.md, Sections 3.2 and 9). Every handler checks the session
// and the role on the server, every change the CSRF token, every query string and body Zod, and
// every failure is an RFC 9457 problem detail. An edit names the version it read in If-Match (a
// form of the admin pages in its `version` field), and a stale one is refused with 412. A form
// post comes back to the page it was sent from with a 303 and a notice or error code instead. The
// wiring is injected, so that the handlers are tested with an in-memory store and without a database.

export interface AdminRouteDependencies {
  claims(request: NextRequest): Promise<AccessClaims | null>;
  // The CSRF check of a change: the token from the request header or from the `csrf` field of a form
  csrfValid(request: NextRequest, fields: Record<string, string>): boolean;
  // The role the database holds now for the session of the claims, null when the session is revoked
  // or the account gone: a change acts only for a session that is still an administrator's
  sessionRole(claims: AccessClaims): Promise<Role | null>;
  // The URL guard of the fetcher (Section 5.1), applied when a source is saved: the reason of a refusal, or null
  checkUrl(url: string): Promise<string | null>;
  store: AdminStore;
  // The data volume where uploads are stored (FILES_DIR); null where none is mounted
  filesDir: string | null;
  // The type of a pasted link, found by a request under the fetcher's rules (link-type.ts)
  detectLink(url: string): Promise<LinkDetection>;
  // The origin of the addresses the system gives uploaded files and pasted texts (PUBLIC_BASE_URL)
  publicBaseUrl: string;
}

// The addresses the system gives a source without one of its own (Section 5.1)
export const uploadAddress = (base: string, documentId: string) => `${base}/sources/${documentId}/file`;
export const textAddress = (base: string, documentId: string) => `${base}/sources/${documentId}`;

// A name from an address: the last part of its path, else its host
export function nameFromUrl(url: string): string {
  const parsed = new URL(url);
  const last = decodeURIComponent(parsed.pathname.split('/').filter(Boolean).pop() ?? '').replace(/\.[a-z0-9]{2,5}$/iu, '').replace(/[-_]+/gu, ' ').trim();
  return (last || parsed.hostname).slice(0, 200);
}

const LINK_NOTICES: Readonly<Record<LinkType, NoticeCode>> = { web_page: 'link_web_page', pdf: 'link_pdf', word: 'link_word', spreadsheet: 'link_spreadsheet', text: 'link_text' };

export const NO_CONFIGURATION = 'No active configuration exists. Run the seed of the database package.';
export const PRECONDITION_REQUIRED = 'Send the version you edited, the ETag of the resource, in If-Match.';
export const FROZEN_READ_ONLY = 'This source is read-only because the evaluation uses it: it is not edited, reviewed, tagged, re-indexed, retried or given new versions here.';
export const NO_FILES_DIR = 'No data volume is configured (FILES_DIR), so no file can be stored.';

const NO_STORE = { 'cache-control': 'no-store' };

// The session of an administrator, or the problem detail that refuses the request
export async function administrator(request: NextRequest, deps: Pick<AdminRouteDependencies, 'claims'>): Promise<AccessClaims | NextResponse> {
  const claims = await deps.claims(request);
  if (!claims) return problem(401, 'Unauthorised', SESSION_REQUIRED);
  if (claims.role !== 'administrator') return problem(403, 'Forbidden', 'This route is for administrators only.');
  return claims;
}

// A request body: the fields of a form (strings, with the list fields gathered) or a JSON body
export interface Post {
  form: boolean;
  // A post of the admin pages, answered with a redirect; a script that posts a multipart file
  // without the `next` field of the pages gets JSON and problem details
  page: boolean;
  // A form posted by the script of the admin pages, which shows a refusal in place, with the values
  // typed so far kept, instead of following a redirect
  inline: boolean;
  fields: Record<string, string>;
  // The repeated fields of a form: the source ids of a job request, the fields to unlock, the tags
  // of a tag set, the file types of a listing's include rule
  lists: { sourceIds: string[]; unlock: string[]; tagIds: string[]; includeTypes: string[] };
  // The files of a multipart form
  files: Record<string, File>;
  body: unknown;
}

const NO_LISTS = { sourceIds: [], unlock: [], tagIds: [], includeTypes: [] };

const stringEntries = (entries: Iterable<[string, unknown]>): Record<string, string> =>
  Object.fromEntries([...entries].filter((entry): entry is [string, string] => typeof entry[1] === 'string'));

// The body is read under the cap of its path (request-limits.ts: 50 MB on the upload paths, 256 KB on
// the other admin paths); a larger one throws BodyTooLargeError, which `change` answers with 413
export async function readPost(request: Request): Promise<Post> {
  const type = request.headers.get('content-type') ?? '';
  if (type.includes('application/x-www-form-urlencoded') || type.includes('multipart/form-data')) {
    const form = await readLimitedForm(request).catch((error: unknown) => {
      if (error instanceof BodyTooLargeError) throw error;
      return new FormData();
    });
    const fields = stringEntries(form.entries());
    const all = (name: string) => form.getAll(name).filter((value): value is string => typeof value === 'string');
    const sourceIds = all('sourceIds');
    const files = Object.fromEntries([...form.entries()].filter((entry): entry is [string, File] => typeof entry[1] !== 'string'));
    const inline = request.headers.get(INLINE_HEADER) === '1';
    return {
      form: true,
      page: type.includes('application/x-www-form-urlencoded') || inline || fields.next !== undefined,
      inline,
      fields,
      lists: { sourceIds, unlock: all('unlock'), tagIds: all('tagIds'), includeTypes: all('includeTypes') },
      files,
      body: { ...fields, ...(sourceIds.length > 0 && { sourceIds }) }
    };
  }
  const body: unknown = type.includes('application/json')
    ? await readLimitedJson(request).catch((error: unknown) => {
        if (error instanceof BodyTooLargeError) throw error;
        return null;
      })
    : null;
  return { form: false, page: false, inline: false, fields: body && typeof body === 'object' ? stringEntries(Object.entries(body)) : {}, lists: NO_LISTS, files: {}, body };
}

export type Outcome =
  | { ok: true; code: NoticeCode; status: number; body: unknown; headers?: Record<string, string>; next?: string }
  | { ok: false; code: ErrorCode; status: number; title: string; detail: string };

export const success = (code: NoticeCode, status: number, body: unknown, extra: { headers?: Record<string, string>; next?: string } = {}): Outcome => ({ ok: true, code, status, body, ...extra });
export const failure = (code: ErrorCode, status: number, title: string, detail: string): Outcome => ({ ok: false, code, status, title, detail });

// Where a form post returns to: an admin page, with the code of the outcome and without any earlier one
export function adminReturnPath(next: string | undefined, kind: 'notice' | 'error', code: string): string {
  const path = safeNext(next, '/admin');
  const url = new URL(path === '/admin' || path.startsWith('/admin?') || path.startsWith('/admin/') ? path : '/admin', 'http://localhost');
  url.searchParams.delete('notice');
  url.searchParams.delete('error');
  url.searchParams.set(kind, code);
  return `${url.pathname}${url.search}`;
}

export const INLINE_HEADER = 'x-admin-inline';

export function respond(post: Post, outcome: Outcome): NextResponse {
  if (post.page && (outcome.ok || !post.inline)) {
    // A successful create may name the page of the new item instead of the page the form came from
    const next = outcome.ok && outcome.next ? outcome.next : post.fields.next;
    return seeOther(adminReturnPath(next, outcome.ok ? 'notice' : 'error', outcome.code));
  }
  if (!outcome.ok) return problem(outcome.status, outcome.title, outcome.detail);
  return NextResponse.json(outcome.body, { status: outcome.status, headers: { ...NO_STORE, ...outcome.headers } });
}

// No error text leaves the server: it may hold the connection string
export async function attempt(post: Post | null, run: () => Promise<NextResponse>): Promise<NextResponse> {
  try {
    return await run();
  } catch {
    if (post?.page) return seeOther(adminReturnPath(post.fields.next, 'error', 'unavailable'));
    return problem(503, 'Service unavailable', DATABASE_UNAVAILABLE);
  }
}

export const json = (body: unknown, headers: Record<string, string> = {}) => NextResponse.json(body, { headers: { ...NO_STORE, ...headers } });

// The session of the claims checked against the database before a change: the access token is
// trusted for 15 minutes, but a demotion or a removal revokes every session of the account at once,
// so a change asks the session row and the account's current role (one query) and is refused when
// the session has ended (401) or the account is no longer an administrator's (403)
export async function stillAdministrator(claims: AccessClaims, deps: Pick<AdminRouteDependencies, 'sessionRole'>): Promise<NextResponse | null> {
  let role: Role | null;
  try {
    role = await deps.sessionRole(claims);
  } catch {
    return problem(503, 'Service unavailable', DATABASE_UNAVAILABLE);
  }
  if (role === null) return problem(401, 'Unauthorised', SESSION_REQUIRED);
  if (role !== 'administrator') return problem(403, 'Forbidden', 'This route is for administrators only.');
  return null;
}

// The common start of a change: the administrator, the body, the CSRF token, and the session and
// role as the database holds them now
export async function change(request: NextRequest, deps: Pick<AdminRouteDependencies, 'claims' | 'csrfValid' | 'sessionRole'>): Promise<{ claims: AccessClaims; post: Post } | NextResponse> {
  const claims = await administrator(request, deps);
  if (claims instanceof NextResponse) return claims;
  let post: Post;
  try {
    post = await readPost(request);
  } catch (error) {
    if (error instanceof BodyTooLargeError) return bodyTooLarge(error);
    throw error;
  }
  if (!deps.csrfValid(request, post.fields)) return problem(403, 'Forbidden', CSRF_FAILED);
  const refused = await stillAdministrator(claims, deps);
  if (refused) return refused;
  return { claims, post };
}

const LOCATION_REFUSED = (reason: string) => `The address was refused by the fetcher's rules: ${reason}`;

// GET /api/admin/sources?tag=
export async function listSources(request: NextRequest, deps: AdminRouteDependencies): Promise<NextResponse> {
  const claims = await administrator(request, deps);
  if (claims instanceof NextResponse) return claims;
  const query = SourcesQuery.safeParse(queryObject(request.nextUrl.searchParams));
  if (!query.success) return problem(400, 'Bad request', firstIssue(query.error));
  return attempt(null, async () => json({ sources: await deps.store.listSources(query.data) }));
}

// A file of a multipart form, checked for size, type and content signature and stored on the data
// volume, or the refusal. The request's declared length is checked before the body is read.
async function receiveFile(post: Post, deps: AdminRouteDependencies): Promise<{ stored: StoredUpload } | { refused: Outcome }> {
  const file = post.files.file;
  if (!file) return { refused: failure('upload_invalid', 400, 'Bad request', 'Choose a file to upload (the form field "file").') };
  if (!deps.filesDir) return { refused: failure('unavailable', 503, 'Service unavailable', NO_FILES_DIR) };
  if (file.size > MAX_UPLOAD_BYTES) return { refused: failure('upload_too_large', 413, 'Content too large', `The file has ${file.size} bytes; at most ${MAX_UPLOAD_BYTES} are accepted.`) };
  const bytes = new Uint8Array(await file.arrayBuffer());
  const check = checkUpload(bytes, file.name || null, file.type);
  if (!check.ok) return { refused: failure(check.reason === 'too_large' ? 'upload_too_large' : 'upload_refused', check.reason === 'too_large' ? 413 : 415, check.reason === 'too_large' ? 'Content too large' : 'Unsupported media type', check.detail) };
  return { stored: storeUpload(deps.filesDir, bytes, check, file.name || null) };
}

// The stored file of an upload the store did not take
function discardUpload(deps: AdminRouteDependencies, stored: StoredUpload): void {
  if (deps.filesDir) rmSync(join(deps.filesDir, 'documents', stored.versionId), { recursive: true, force: true });
}

// The declared size of a request body above the upload cap is refused before the body is read
const tooLarge = (request: NextRequest) => Number(request.headers.get('content-length') ?? 0) > MAX_UPLOAD_BYTES + 64 * 1024;

// GET /api/admin/sources/:id, with the version as the ETag
export async function getSource(request: NextRequest, id: string, deps: AdminRouteDependencies): Promise<NextResponse> {
  const claims = await administrator(request, deps);
  if (claims instanceof NextResponse) return claims;
  if (!Id.safeParse(id).success) return problem(400, 'Bad request', 'The source id must be a UUID.');
  return attempt(null, async () => {
    const source = await deps.store.getSource(id);
    return source ? json({ source }, { etag: etagOf(source.version) }) : problem(404, 'Not found', 'No source has this id.');
  });
}

// POST /api/admin/sources: a new source, its address checked by the guard of the fetcher; a
// multipart form of kind `upload` adds an upload source with its file
export async function createSource(request: NextRequest, deps: AdminRouteDependencies): Promise<NextResponse> {
  if (tooLarge(request)) return problem(413, 'Content too large', `A file of at most ${MAX_UPLOAD_BYTES} bytes is accepted.`);
  const start = await change(request, deps);
  if (start instanceof NextResponse) return start;
  const { claims, post } = start;
  if (post.fields.kind === 'upload' || post.files.file) return createUploadSource(post, claims, deps);
  if (post.fields.kind === 'text') return createTextSource(post, claims, deps);
  // A pasted link: the form of the dialog, or a script that names no kind
  if (post.fields.form === 'link' || (!post.form && post.fields.kind === undefined)) return createLinkSource(post, claims, deps);
  const body = SourceBody.safeParse(post.form ? sourceFromForm(post.fields, { checkboxes: true }, post.lists) : post.body);
  if (!body.success) return respond(post, failure('invalid_source', 400, 'Bad request', firstIssue(body.error)));
  const input: SourceCreateInput = body.data;
  return attempt(post, async () => {
    const refused = await deps.checkUrl(input.location);
    if (refused) return respond(post, failure('location_refused', 400, 'Bad request', LOCATION_REFUSED(refused)));
    const outcome = await deps.store.createSource(input, claims.sub);
    if (outcome.kind === 'duplicate_location') return respond(post, failure('location_exists', 409, 'Conflict', `The source ${outcome.sourceId} already has this address.`));
    const source = await deps.store.getSource(outcome.id);
    return respond(post, success('source_created', 201, { source }, { headers: { etag: etagOf(outcome.version), location: `/api/admin/sources/${outcome.id}` }, next: `/admin/sources/${outcome.id}` }));
  });
}

// POST /api/admin/sources with a pasted link: the address is checked by the URL guard, its type is
// found by a request under the fetcher's rules, and it becomes one source of kind page (a web page)
// or file (PDF, DOCX, XLSX, TXT, MD) whose first fetch is queued at once
async function createLinkSource(post: Post, claims: AccessClaims, deps: AdminRouteDependencies): Promise<NextResponse> {
  const body = LinkSourceBody.safeParse(post.form ? linkFromForm(post.fields, post.lists.tagIds) : post.body);
  if (!body.success) return respond(post, failure('invalid_link', 400, 'Bad request', 'Paste the address of a page or a file: an http or https address.'));
  const { location, title, tagIds } = body.data;
  return attempt(post, async () => {
    const refused = await deps.checkUrl(location);
    if (refused) return respond(post, failure('location_refused', 400, 'Bad request', LOCATION_REFUSED(refused)));
    const detected = await deps.detectLink(location);
    if (!detected.ok) {
      if (detected.reason === 'refused') return respond(post, failure('location_refused', 400, 'Bad request', detected.detail));
      if (detected.reason === 'unsupported') return respond(post, failure('link_unsupported', 415, 'Unsupported media type', detected.detail));
      return respond(post, failure('link_unreachable', 422, 'Address not reachable', detected.detail));
    }
    const outcome = await deps.store.createSource(
      { name: title ?? nameFromUrl(location), kind: detected.kind, location, includePrefix: null, includeTypes: [], reviewPolicy: 'review', defaultDocumentType: null, defaultProgrammes: [], defaultLanguage: null, defaultValidity: null, enabled: true },
      claims.sub
    );
    if (outcome.kind === 'duplicate_location') return respond(post, failure('location_exists', 409, 'Conflict', `The source ${outcome.sourceId} already has this address.`));
    let version = outcome.version;
    if (tagIds.length > 0) {
      const tagged = await deps.store.setSourceTags(outcome.id, version, tagIds, claims.sub);
      if (tagged.kind === 'unknown_tag') return respond(post, failure('tag_unknown', 400, 'Bad request', `No tag has the id ${tagged.tagId}.`));
      if (tagged.kind === 'done') version = tagged.version;
    }
    const fetch = await deps.store.requestFetch(outcome.id, claims.sub);
    return respond(
      post,
      success(
        LINK_NOTICES[detected.type],
        201,
        { sourceId: outcome.id, type: detected.type, kind: detected.kind, mimeType: detected.mimeType, fetchJobId: fetch.kind === 'created' ? fetch.jobId : null },
        { headers: { etag: etagOf(version), location: `/api/admin/sources/${outcome.id}` }, next: `/admin/sources/${outcome.id}` }
      )
    );
  });
}

// POST /api/admin/sources with a multipart form of kind `upload`: an upload source with its file
async function createUploadSource(post: Post, claims: AccessClaims, deps: AdminRouteDependencies): Promise<NextResponse> {
  if (!post.form) return respond(post, failure('upload_invalid', 415, 'Unsupported media type', 'An upload source is created with a multipart form that carries the file.'));
  const body = UploadSourceBody.safeParse(uploadSourceFromForm(post.fields));
  if (!body.success) return respond(post, failure('invalid_source', 400, 'Bad request', firstIssue(body.error)));
  return attempt(post, async () => {
    const received = await receiveFile(post, deps);
    if ('refused' in received) return respond(post, received.refused);
    // The system gives the file its address, under which the file route serves the original
    const documentId = randomUUID();
    const name = body.data.name ?? (received.stored.fileName?.replace(/\.[a-z0-9]{2,8}$/iu, '') || 'Uploaded file');
    const outcome = await deps.store.createUploadSource({ ...body.data, name, documentId, location: uploadAddress(deps.publicBaseUrl, documentId) }, received.stored, claims.sub);
    if (outcome.kind === 'duplicate_location') {
      discardUpload(deps, received.stored);
      return respond(post, failure('location_exists', 409, 'Conflict', `The source ${outcome.sourceId} already has this address.`));
    }
    return respond(post, success('upload_created', 201, { sourceId: outcome.id, documentId: outcome.documentId, jobId: outcome.jobId }, { headers: { location: `/api/admin/sources/${outcome.id}` }, next: `/admin/sources/${outcome.documentId}` }));
  });
}

// POST /api/admin/sources of kind `text`: a pasted text, stored as a plain-text file on the data
// volume and parsed as text blocks (Section 4.1). It needs no public address, and it is internal
// to the assistant unless the administrator marks it public.
async function createTextSource(post: Post, claims: AccessClaims, deps: AdminRouteDependencies): Promise<NextResponse> {
  const body = TextSourceBody.safeParse(post.form ? textSourceFromForm(post.fields) : post.body);
  if (!body.success) return respond(post, failure('invalid_text', 400, 'Bad request', firstIssue(body.error)));
  if (!deps.filesDir) return respond(post, failure('unavailable', 503, 'Service unavailable', NO_FILES_DIR));
  const { text, format, kind: _kind, ...input } = body.data;
  const filesDir = deps.filesDir;
  return attempt(post, async () => {
    const stored = storeText(filesDir, text, format);
    const documentId = randomUUID();
    try {
      const outcome = await deps.store.createTextSource({ ...input, documentId, location: textAddress(deps.publicBaseUrl, documentId) }, stored, claims.sub);
      if (outcome.kind !== 'created') {
        discardUpload(deps, stored);
        return respond(post, failure('invalid_text', 409, 'Conflict', 'The text was not added.'));
      }
      return respond(post, success('text_created', 201, { sourceId: outcome.documentId, registryId: outcome.id, jobId: outcome.jobId }, { headers: { location: `/api/admin/sources/${outcome.id}` }, next: `/admin/sources/${outcome.documentId}` }));
    } catch (error) {
      discardUpload(deps, stored);
      throw error;
    }
  });
}

// POST /api/admin/documents/:id/visibility (PATCH from a script): whether the public API may serve
// a source, against its metadata version
export async function setVisibility(request: NextRequest, id: string, deps: AdminRouteDependencies): Promise<NextResponse> {
  const start = await change(request, deps);
  if (start instanceof NextResponse) return start;
  const { claims, post } = start;
  if (!Id.safeParse(id).success) return respond(post, failure('invalid', 400, 'Bad request', 'The source id must be a UUID.'));
  const expected = expectedVersion(request.headers.get('if-match'), post.fields.version);
  if (expected === null) return respond(post, failure('precondition_required', 428, 'Precondition required', PRECONDITION_REQUIRED));
  const body = VisibilityBody.safeParse(post.form ? { isPublic: post.fields.isPublic === 'true' } : post.body);
  if (!body.success) return respond(post, failure('invalid', 400, 'Bad request', firstIssue(body.error)));
  return attempt(post, async () => {
    const outcome = await deps.store.setDocumentVisibility(id, expected, body.data.isPublic, claims.sub);
    switch (outcome.kind) {
      case 'not_found':
        return respond(post, failure('document_unknown', 404, 'Not found', 'No source has this id.'));
      case 'protected':
        return respond(post, failure('document_protected', 409, 'Conflict', FROZEN_READ_ONLY));
      case 'stale':
        return respond(post, failure('stale', 412, 'Precondition failed', `The source was changed since you read it; it is at version ${outcome.version} now. Reload it and edit again.`));
      case 'updated':
        return respond(post, success(outcome.version === expected ? 'unchanged' : 'visibility_updated', 200, { isPublic: body.data.isPublic }, { headers: { etag: etagOf(outcome.version) } }));
    }
  });
}

// PATCH /api/admin/sources/:id (and POST from the forms of the admin pages): an edit, an enable or a disable
export async function updateSource(request: NextRequest, id: string, deps: AdminRouteDependencies): Promise<NextResponse> {
  const start = await change(request, deps);
  if (start instanceof NextResponse) return start;
  const { claims, post } = start;
  if (!Id.safeParse(id).success) return respond(post, failure('invalid', 400, 'Bad request', 'The source id must be a UUID.'));
  const expected = expectedVersion(request.headers.get('if-match'), post.fields.version);
  if (expected === null) return respond(post, failure('precondition_required', 428, 'Precondition required', PRECONDITION_REQUIRED));
  const body = SourcePatch.safeParse(post.form ? sourceFromForm(post.fields, { checkboxes: post.fields.form === 'source' }, post.lists) : post.body);
  if (!body.success) return respond(post, failure('invalid_source', 400, 'Bad request', firstIssue(body.error)));
  const patch = Object.fromEntries(Object.entries(body.data).filter(([, value]) => value !== undefined)) as Partial<SourceInput>;
  return attempt(post, async () => {
    if (patch.location !== undefined) {
      const refused = await deps.checkUrl(patch.location);
      if (refused) return respond(post, failure('location_refused', 400, 'Bad request', LOCATION_REFUSED(refused)));
    }
    const outcome = await deps.store.updateSource(id, expected, patch, claims.sub);
    switch (outcome.kind) {
      case 'not_found':
        return respond(post, failure('source_unknown', 404, 'Not found', 'No source has this id.'));
      case 'protected':
        return respond(post, failure('source_protected', 409, 'Conflict', 'A source the evaluation uses is not edited here, and an uploaded file or a pasted text keeps its kind and its address.'));
      case 'stale':
        return respond(post, failure('stale', 412, 'Precondition failed', `The source was changed by someone else since you read it; it is at version ${outcome.version} now. Reload it and edit again.`));
      case 'duplicate_location':
        return respond(post, failure('location_exists', 409, 'Conflict', `The source ${outcome.sourceId} already has this address.`));
      case 'updated': {
        const source = await deps.store.getSource(id);
        const code = outcome.changed.length === 1 && outcome.changed[0] === 'enabled' ? (patch.enabled ? 'source_enabled' : 'source_disabled') : outcome.changed.length === 0 ? 'unchanged' : 'source_updated';
        return respond(post, success(code, 200, { source, changed: outcome.changed }, { headers: { etag: etagOf(outcome.version) } }));
      }
    }
  });
}

// POST /api/admin/sources/:id/fetch
export async function fetchSource(request: NextRequest, id: string, deps: AdminRouteDependencies): Promise<NextResponse> {
  const start = await change(request, deps);
  if (start instanceof NextResponse) return start;
  const { claims, post } = start;
  const sourceId = Id.safeParse(id);
  if (!sourceId.success) return respond(post, failure('invalid', 400, 'Bad request', 'The source id must be a UUID.'));
  return attempt(post, async () => {
    const outcome = await deps.store.requestFetch(sourceId.data, claims.sub);
    switch (outcome.kind) {
      case 'not_found':
        return respond(post, failure('source_unknown', 404, 'Not found', 'No source has this id.'));
      case 'not_fetchable':
        return respond(post, failure('source_protected', 400, 'Bad request', 'An upload source has no address to fetch.'));
      case 'protected':
        return respond(post, failure('source_protected', 409, 'Conflict', FROZEN_READ_ONLY));
      case 'disabled':
        return respond(post, failure('source_disabled', 400, 'Bad request', 'The source is disabled, so it is not fetched.'));
      case 'duplicate':
        return respond(post, failure('job_exists', 409, 'Conflict', `A fetch job of this source is already queued or running: ${outcome.jobId}.`));
      case 'created':
        return respond(post, success('fetch_queued', 201, { job: { id: outcome.jobId, stage: 'fetch', status: 'queued', sourceId: sourceId.data } }));
    }
  });
}

// GET /api/admin/documents?sourceId=&status=&documentType=&programme=&q=&page=&pageSize=
export async function listDocuments(request: NextRequest, deps: AdminRouteDependencies): Promise<NextResponse> {
  const claims = await administrator(request, deps);
  if (claims instanceof NextResponse) return claims;
  const query = DocumentsQuery.safeParse(queryObject(request.nextUrl.searchParams));
  if (!query.success) return problem(400, 'Bad request', firstIssue(query.error));
  const { page, pageSize, ...filter } = query.data;
  return attempt(null, async () => {
    const result = await deps.store.listDocuments(filter, { page, pageSize });
    return json({ documents: result.items, total: result.total, page, pageSize });
  });
}

// GET /api/admin/documents/:id, with the metadata version as the ETag
export async function getDocument(request: NextRequest, id: string, deps: AdminRouteDependencies): Promise<NextResponse> {
  const claims = await administrator(request, deps);
  if (claims instanceof NextResponse) return claims;
  if (!Id.safeParse(id).success) return problem(400, 'Bad request', 'The document id must be a UUID.');
  return attempt(null, async () => {
    const document = await deps.store.getDocument(id);
    return document ? json({ document }, { etag: etagOf(document.metadataVersion) }) : problem(404, 'Not found', 'No document has this id.');
  });
}

// PATCH /api/admin/documents/:id (and POST from the form): a metadata edit that locks the changed fields
export async function updateDocument(request: NextRequest, id: string, deps: AdminRouteDependencies): Promise<NextResponse> {
  const start = await change(request, deps);
  if (start instanceof NextResponse) return start;
  const { claims, post } = start;
  if (!Id.safeParse(id).success) return respond(post, failure('invalid', 400, 'Bad request', 'The document id must be a UUID.'));
  const expected = expectedVersion(request.headers.get('if-match'), post.fields.version);
  if (expected === null) return respond(post, failure('precondition_required', 428, 'Precondition required', PRECONDITION_REQUIRED));
  const body = DocumentPatch.safeParse(post.form ? documentFromForm(post.fields, post.lists.unlock) : post.body);
  if (!body.success) return respond(post, failure('invalid_document', 400, 'Bad request', firstIssue(body.error)));
  const { unlock = [], ...fields } = body.data;
  const patch = Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined)) as Partial<DocumentMetadataInput>;
  return attempt(post, async () => {
    const outcome = await deps.store.updateDocument(id, expected, patch, unlock as MetadataField[], claims.sub);
    switch (outcome.kind) {
      case 'not_found':
        return respond(post, failure('document_unknown', 404, 'Not found', 'No document has this id.'));
      case 'protected':
        return respond(post, failure('document_protected', 409, 'Conflict', FROZEN_READ_ONLY));
      case 'stale':
        return respond(post, failure('stale', 412, 'Precondition failed', `The document was changed since you read it; it is at version ${outcome.version} now. Reload it and edit again.`));
      case 'updated': {
        const document = await deps.store.getDocument(id);
        const code = outcome.version === expected ? 'unchanged' : 'document_updated';
        return respond(post, success(code, 200, { document, changed: outcome.changed, jobId: outcome.jobId }, { headers: { etag: etagOf(outcome.version) } }));
      }
    }
  });
}

// POST /api/admin/documents/:id/approve and /exclude: the review decisions, each with an index job
export async function reviewDocument(request: NextRequest, id: string, decision: 'approve' | 'exclude', deps: AdminRouteDependencies): Promise<NextResponse> {
  const start = await change(request, deps);
  if (start instanceof NextResponse) return start;
  const { claims, post } = start;
  if (!Id.safeParse(id).success) return respond(post, failure('invalid', 400, 'Bad request', 'The document id must be a UUID.'));
  return attempt(post, async () => {
    const outcome = decision === 'approve' ? await deps.store.approveDocument(id, claims.sub) : await deps.store.excludeDocument(id, claims.sub);
    switch (outcome.kind) {
      case 'not_found':
        return respond(post, failure('document_unknown', 404, 'Not found', 'No document has this id.'));
      case 'protected':
        return respond(post, failure('document_protected', 409, 'Conflict', FROZEN_READ_ONLY));
      case 'invalid_status':
        return respond(post, failure('invalid_status', 409, 'Conflict', `A document that is ${outcome.status.replaceAll('_', ' ')} cannot be ${decision === 'approve' ? 'approved' : 'excluded'}.`));
      case 'done':
        return respond(post, success(decision === 'approve' ? 'document_approved' : 'document_excluded', 200, { jobId: outcome.jobId }, { headers: { etag: etagOf(outcome.version) } }));
    }
  });
}

// POST /api/admin/documents/:id/reindex
export async function reindexDocument(request: NextRequest, id: string, deps: AdminRouteDependencies): Promise<NextResponse> {
  const start = await change(request, deps);
  if (start instanceof NextResponse) return start;
  const { claims, post } = start;
  const documentId = Id.safeParse(id);
  if (!documentId.success) return respond(post, failure('invalid', 400, 'Bad request', 'The document id must be a UUID.'));
  return attempt(post, async () => {
    const outcome = await deps.store.requestReindex(documentId.data, claims.sub);
    switch (outcome.kind) {
      case 'not_found':
        return respond(post, failure('document_unknown', 404, 'Not found', 'No document has this id.'));
      case 'protected':
        return respond(post, failure('document_protected', 409, 'Conflict', FROZEN_READ_ONLY));
      case 'duplicate':
        return respond(post, failure('job_exists', 409, 'Conflict', `An index job of this document is already queued or running: ${outcome.jobId}.`));
      case 'created':
        return respond(post, success('reindex_queued', 201, { job: { id: outcome.jobId, stage: 'index', status: 'queued', documentId: documentId.data } }));
    }
  });
}

// POST /api/admin/documents/:id/retry: the newest version, when it is not served, is parsed again (D7)
export async function retryDocument(request: NextRequest, id: string, deps: AdminRouteDependencies): Promise<NextResponse> {
  const start = await change(request, deps);
  if (start instanceof NextResponse) return start;
  const { claims, post } = start;
  if (!Id.safeParse(id).success) return respond(post, failure('invalid', 400, 'Bad request', 'The document id must be a UUID.'));
  return attempt(post, async () => {
    const outcome = await deps.store.requestRetry(id, claims.sub);
    switch (outcome.kind) {
      case 'not_found':
        return respond(post, failure('document_unknown', 404, 'Not found', 'No document has this id.'));
      case 'protected':
        return respond(post, failure('document_protected', 409, 'Conflict', FROZEN_READ_ONLY));
      case 'nothing_to_retry':
        return respond(post, failure('nothing_to_retry', 409, 'Conflict', 'The newest version of this document is the one served; there is nothing to parse again. Re-index it instead.'));
      case 'duplicate':
        return respond(post, failure('job_exists', 409, 'Conflict', `A parse job of this document is already queued or running: ${outcome.jobId}.`));
      case 'created':
        return respond(post, success('retry_queued', 201, { job: { id: outcome.jobId, stage: 'parse', status: 'queued', documentId: id }, version: outcome.versionNumber }));
    }
  });
}

// POST /api/admin/documents/:id/versions: a new version uploaded by hand (multipart, field "file")
export async function uploadVersion(request: NextRequest, id: string, deps: AdminRouteDependencies): Promise<NextResponse> {
  if (tooLarge(request)) return problem(413, 'Content too large', `A file of at most ${MAX_UPLOAD_BYTES} bytes is accepted.`);
  const start = await change(request, deps);
  if (start instanceof NextResponse) return start;
  const { claims, post } = start;
  if (!Id.safeParse(id).success) return respond(post, failure('invalid', 400, 'Bad request', 'The document id must be a UUID.'));
  if (!post.form) return respond(post, failure('upload_invalid', 415, 'Unsupported media type', 'A version is uploaded with a multipart form that carries the file.'));
  return attempt(post, async () => {
    const document = await deps.store.getDocument(id);
    if (!document) return respond(post, failure('document_unknown', 404, 'Not found', 'No document has this id.'));
    if (document.frozen) return respond(post, failure('document_protected', 409, 'Conflict', FROZEN_READ_ONLY));
    const received = await receiveFile(post, deps);
    if ('refused' in received) return respond(post, received.refused);
    const outcome = await deps.store.uploadVersion(id, received.stored, claims.sub);
    if (outcome.kind !== 'created') discardUpload(deps, received.stored);
    switch (outcome.kind) {
      case 'not_found':
        return respond(post, failure('document_unknown', 404, 'Not found', 'No document has this id.'));
      case 'protected':
        return respond(post, failure('document_protected', 409, 'Conflict', FROZEN_READ_ONLY));
      case 'unchanged':
        return respond(post, failure('upload_unchanged', 409, 'Conflict', `The file is the same as version ${outcome.versionNumber}; no version was added.`));
      case 'created':
        return respond(post, success('version_uploaded', 201, { version: outcome.versionNumber, job: { id: outcome.jobId, stage: 'parse', status: 'queued', documentId: id } }));
    }
  });
}

// POST /api/admin/jobs with { stage: 'fetch' | 'index', sourceIds?: string[] }
export async function createJobs(request: NextRequest, deps: AdminRouteDependencies): Promise<NextResponse> {
  const start = await change(request, deps);
  if (start instanceof NextResponse) return start;
  const { claims, post } = start;
  const body = JobsBody.safeParse(post.body);
  if (!body.success) {
    return respond(post, failure('invalid', 400, 'Bad request', 'The body needs a stage (fetch or index) and, optionally, a list of 1 to 100 source ids or a tag slug. A full re-chunking runs through the worker command line.'));
  }
  const { stage, sourceIds, tag } = body.data;
  const scope: JobScope = sourceIds ? { sourceIds } : tag ? { tag } : null;
  return attempt(post, async () => {
    const outcome = await deps.store.requestJobs(stage, scope, claims.sub);
    switch (outcome.kind) {
      case 'unknown_tag':
        return respond(post, failure('tag_unknown', 404, 'Not found', `No tag has the slug ${outcome.tag}.`));
      case 'unknown_source':
        return respond(post, failure('source_unknown', 404, 'Not found', `No source has the id ${outcome.sourceId}.`));
      case 'disabled':
        return respond(post, failure('source_disabled', 400, 'Bad request', `The source ${outcome.sourceId} is disabled or has no address, so it is not fetched.`));
      case 'no_sources':
        return respond(post, failure('no_sources', 400, 'Bad request', tag ? `No source that the stage applies to carries the tag ${tag}.` : 'No enabled source with an address exists. Add a source first.'));
      case 'duplicate':
        return respond(
          post,
          failure('job_exists', 409, 'Conflict', `A ${stage} job is already queued or running for ${outcome.sourceId ? `the source ${outcome.sourceId}` : 'the whole corpus'}: ${outcome.jobId}.`)
        );
      case 'no_configuration':
        return respond(post, failure('no_configuration', 503, 'No active configuration', NO_CONFIGURATION));
      case 'created':
        return respond(post, success('jobs_queued', 201, { jobs: outcome.jobs.map(job => ({ id: job.jobId, stage, status: 'queued', sourceId: job.sourceId })) }));
    }
  });
}

// GET /api/admin/jobs?status=&page=&pageSize=
export async function listJobs(request: NextRequest, deps: AdminRouteDependencies): Promise<NextResponse> {
  const claims = await administrator(request, deps);
  if (claims instanceof NextResponse) return claims;
  const query = JobsQuery.safeParse(queryObject(request.nextUrl.searchParams));
  if (!query.success) return problem(400, 'Bad request', firstIssue(query.error));
  const { page, pageSize, ...filter } = query.data;
  return attempt(null, async () => {
    const result = await deps.store.listJobs(filter, { page, pageSize });
    return json({ jobs: result.items, total: result.total, page, pageSize });
  });
}

// GET /api/admin/events?subject=&subjectId=&sourceId=&action=&tagId=&page=&pageSize=
export async function listEvents(request: NextRequest, deps: AdminRouteDependencies): Promise<NextResponse> {
  const claims = await administrator(request, deps);
  if (claims instanceof NextResponse) return claims;
  const query = EventsQuery.safeParse(queryObject(request.nextUrl.searchParams));
  if (!query.success) return problem(400, 'Bad request', firstIssue(query.error));
  const { page, pageSize, ...filter } = query.data;
  return attempt(null, async () => {
    const result = await deps.store.listEvents(filter, { page, pageSize });
    return json({ events: result.items, total: result.total, page, pageSize });
  });
}

// GET /api/admin/configuration
export async function getConfiguration(request: NextRequest, deps: AdminRouteDependencies): Promise<NextResponse> {
  const claims = await administrator(request, deps);
  if (claims instanceof NextResponse) return claims;
  return attempt(null, async () => {
    const configuration = await deps.store.activeConfiguration();
    return configuration ? json({ configuration }) : problem(404, 'No active configuration', NO_CONFIGURATION);
  });
}

// The tag library (architecture.md, Sections 3.1, 3.2 and 4.1)

// GET /api/admin/tags
export async function listTags(request: NextRequest, deps: AdminRouteDependencies): Promise<NextResponse> {
  const claims = await administrator(request, deps);
  if (claims instanceof NextResponse) return claims;
  return attempt(null, async () => json({ tags: await deps.store.listTags() }));
}

// GET /api/admin/tags/:id, with the version as the ETag
export async function getTag(request: NextRequest, id: string, deps: AdminRouteDependencies): Promise<NextResponse> {
  const claims = await administrator(request, deps);
  if (claims instanceof NextResponse) return claims;
  if (!Id.safeParse(id).success) return problem(400, 'Bad request', 'The tag id must be a UUID.');
  return attempt(null, async () => {
    const tag = await deps.store.getTag(id);
    return tag ? json({ tag }, { etag: etagOf(tag.version) }) : problem(404, 'Not found', 'No tag has this id.');
  });
}

const tagConflict = (tagId: string) => failure('slug_exists', 409, 'Conflict', `The tag ${tagId} already has this slug.`);

// POST /api/admin/tags
export async function createTag(request: NextRequest, deps: AdminRouteDependencies): Promise<NextResponse> {
  const start = await change(request, deps);
  if (start instanceof NextResponse) return start;
  const { claims, post } = start;
  const { csrf: _csrf, next: _next, ...fields } = post.fields;
  const body = TagBody.safeParse(post.form ? tagFromForm(fields) : post.body);
  if (!body.success) return respond(post, failure('invalid_tag', 400, 'Bad request', firstIssue(body.error)));
  return attempt(post, async () => {
    const outcome = await deps.store.createTag(body.data as TagInput, claims.sub);
    if (outcome.kind === 'duplicate_slug') return respond(post, tagConflict(outcome.tagId));
    if (outcome.kind !== 'done') return respond(post, failure('invalid_tag', 400, 'Bad request', 'The tag was not created.'));
    const tag = await deps.store.getTag(outcome.id);
    return respond(post, success('tag_created', 201, { tag }, { headers: { etag: etagOf(outcome.version), location: `/api/admin/tags/${outcome.id}` } }));
  });
}

// PATCH /api/admin/tags/:id (and POST from the form) with the version in If-Match
export async function updateTag(request: NextRequest, id: string, deps: AdminRouteDependencies): Promise<NextResponse> {
  const start = await change(request, deps);
  if (start instanceof NextResponse) return start;
  const { claims, post } = start;
  if (!Id.safeParse(id).success) return respond(post, failure('invalid', 400, 'Bad request', 'The tag id must be a UUID.'));
  const expected = expectedVersion(request.headers.get('if-match'), post.fields.version);
  if (expected === null) return respond(post, failure('precondition_required', 428, 'Precondition required', PRECONDITION_REQUIRED));
  const { csrf: _csrf, next: _next, version: _version, ...fields } = post.fields;
  const body = TagPatch.safeParse(post.form ? tagFromForm(fields) : post.body);
  if (!body.success) return respond(post, failure('invalid_tag', 400, 'Bad request', firstIssue(body.error)));
  return attempt(post, async () => {
    const outcome = await deps.store.updateTag(id, expected, body.data as Partial<TagInput>, claims.sub);
    switch (outcome.kind) {
      case 'not_found':
        return respond(post, failure('tag_unknown', 404, 'Not found', 'No tag has this id.'));
      case 'stale':
        return respond(post, failure('stale', 412, 'Precondition failed', `The tag was changed since you read it; it is at version ${outcome.version} now. Reload it and edit again.`));
      case 'duplicate_slug':
        return respond(post, tagConflict(outcome.tagId));
      case 'done': {
        const tag = await deps.store.getTag(id);
        return respond(post, success(outcome.version === expected ? 'unchanged' : 'tag_updated', 200, { tag, jobs: outcome.jobs }, { headers: { etag: etagOf(outcome.version) } }));
      }
    }
  });
}

// DELETE /api/admin/tags/:id with If-Match (and POST /api/admin/tags/:id/delete from the form): only a tag nothing carries
export async function deleteTag(request: NextRequest, id: string, deps: AdminRouteDependencies): Promise<NextResponse> {
  const start = await change(request, deps);
  if (start instanceof NextResponse) return start;
  const { claims, post } = start;
  if (!Id.safeParse(id).success) return respond(post, failure('invalid', 400, 'Bad request', 'The tag id must be a UUID.'));
  const expected = expectedVersion(request.headers.get('if-match'), post.fields.version);
  if (expected === null) return respond(post, failure('precondition_required', 428, 'Precondition required', PRECONDITION_REQUIRED));
  return attempt(post, async () => {
    const outcome = await deps.store.deleteTag(id, expected, claims.sub);
    switch (outcome.kind) {
      case 'not_found':
        return respond(post, failure('tag_unknown', 404, 'Not found', 'No tag has this id.'));
      case 'stale':
        return respond(post, failure('stale', 412, 'Precondition failed', `The tag was changed since you read it; it is at version ${outcome.version} now. Reload it and try again.`));
      case 'in_use':
        return respond(post, failure('tag_in_use', 409, 'Conflict', `The tag is carried by ${outcome.sources} source(s) and ${outcome.documents} document(s); take it off them first.`));
      case 'deleted':
        return respond(post, success('tag_deleted', 200, { deleted: id }, { next: '/admin/tags' }));
    }
  });
}

// PUT /api/admin/sources/:id/tags and /api/admin/documents/:id/tags (and POST from the forms): the whole tag set
export async function setTags(request: NextRequest, subject: 'source' | 'document', id: string, deps: AdminRouteDependencies): Promise<NextResponse> {
  const start = await change(request, deps);
  if (start instanceof NextResponse) return start;
  const { claims, post } = start;
  if (!Id.safeParse(id).success) return respond(post, failure('invalid', 400, 'Bad request', `The ${subject} id must be a UUID.`));
  const expected = expectedVersion(request.headers.get('if-match'), post.fields.version);
  if (expected === null) return respond(post, failure('precondition_required', 428, 'Precondition required', PRECONDITION_REQUIRED));
  const body = TagSetBody.safeParse(post.form ? { tagIds: post.lists.tagIds } : post.body);
  if (!body.success) return respond(post, failure('invalid_tag', 400, 'Bad request', firstIssue(body.error)));
  return attempt(post, async () => {
    const outcome = subject === 'source' ? await deps.store.setSourceTags(id, expected, body.data.tagIds, claims.sub) : await deps.store.setDocumentTags(id, expected, body.data.tagIds, claims.sub);
    switch (outcome.kind) {
      case 'not_found':
        return respond(post, failure(subject === 'source' ? 'source_unknown' : 'document_unknown', 404, 'Not found', `No ${subject} has this id.`));
      case 'protected':
        return respond(post, failure(subject === 'source' ? 'source_protected' : 'document_protected', 409, 'Conflict', FROZEN_READ_ONLY));
      case 'stale':
        return respond(post, failure('stale', 412, 'Precondition failed', `The ${subject} was changed since you read it; it is at version ${outcome.version} now. Reload it and try again.`));
      case 'unknown_tag':
        return respond(post, failure('tag_unknown', 400, 'Bad request', `No tag has the id ${outcome.tagId}.`));
      case 'done':
        return respond(post, success(outcome.tagged.length + outcome.untagged.length === 0 ? 'unchanged' : 'tags_saved', 200, { tagged: outcome.tagged, untagged: outcome.untagged, jobId: outcome.jobId }, { headers: { etag: etagOf(outcome.version) } }));
    }
  });
}
