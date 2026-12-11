import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import type { Role } from '../auth/roles.ts';
import type { AccessClaims } from '../auth/tokens.ts';
import { CSRF_FAILED, DATABASE_UNAVAILABLE, problem, SESSION_REQUIRED, seeOther } from '../http.ts';
import { BodyTooLargeError, readLimitedForm, readLimitedJson, tooLarge } from '../request-limits.ts';
import { CANDIDATE_SORTS, CANDIDATE_STATUSES, MAX_TOPIC_LENGTH, DAILY_RUN_LIMIT, type CandidateSummary, type DiscoveryStore } from './discovery-store.ts';
import { adminReturnPath, INLINE_HEADER, stillAdministrator } from './handlers.ts';
import { firstIssue, Id, listField, PAGE_SIZE, queryObject } from './request.ts';
import { DOCUMENT_TYPES, REVIEW_POLICIES, type AdminStore, type EditableSourceKind, type SourceCreateInput } from './store.ts';

// The discovery routes of the admin page (architecture.md, Sections 3.2 and 5.1, "Discovery"):
// start a run, read the runs and a run's candidates, accept candidates (each becomes a source
// exactly as "Add source by link" makes one: the fetcher's URL guard, the admin store's create,
// its tags, and a fetch job) and reject them. Every route checks the session and the role on the
// server, every change the CSRF token, every body Zod; a failure is an RFC 9457 problem detail, and
// a form of the pages comes back with a 303 and a notice or error code.

export interface DiscoveryRouteDependencies {
  claims(request: NextRequest): Promise<AccessClaims | null>;
  csrfValid(request: NextRequest, fields: Record<string, string>): boolean;
  // The role the database holds now for the session (handlers.ts, stillAdministrator)
  sessionRole(claims: AccessClaims): Promise<Role | null>;
  checkUrl(url: string): Promise<string | null>;
  admin: AdminStore;
  discovery: DiscoveryStore;
}

// The web search of OpenRouter is not offered: its `web` plugin takes no domain restriction in the
// provider package the application uses (@openrouter/ai-sdk-provider 3.1.0: max_results,
// search_prompt and engine only), so it could not be held to the allowed hosts
export const WEB_SEARCH_UNAVAILABLE =
  'A web search is not offered: the web search of the model gateway cannot be restricted to the university’s hosts, so discovery reads only the allowed hosts’ sitemaps and pages.';

// The notice and error codes the discovery routes return; the English text is the API-level detail
// for RFC 9457 problem responses, the UI pages look the codes up in the i18n tables instead
const DISCOVERY_NOTICES_EN = {
  discovery_queued: 'The discovery run is queued; the worker runs it next and its candidates appear here when it finishes.',
  candidates_accepted: 'The accepted candidates are sources now, and a fetch job is queued for each. Follow them under Sources and Jobs.',
  candidates_partly: 'Some candidates became sources; the others were already sources or their address was refused. The list shows each status.',
  candidates_rejected: 'The candidates are rejected; later runs of the same topic do not propose them again unless asked.',
  nothing_accepted: 'No candidate became a source: each was already a source or its address was refused.'
} as const;

const DISCOVERY_ERRORS_EN = {
  invalid_topic: `Name a topic of 1 to ${MAX_TOPIC_LENGTH} characters.`,
  web_search_unavailable: WEB_SEARCH_UNAVAILABLE,
  discovery_busy: 'A discovery run is already queued or running; start the next one when it has finished.',
  discovery_limit: `At most ${DAILY_RUN_LIMIT} discovery runs are started in 24 hours.`,
  no_candidates: 'Select at least one candidate.',
  invalid_accept: 'The candidates were not accepted: a field was not valid.',
  run_unknown: 'No discovery run has this id.',
  unavailable: 'The database could not be reached. Please try again later.'
} as const;

export type DiscoveryNotice = keyof typeof DISCOVERY_NOTICES_EN;
export type DiscoveryError = keyof typeof DISCOVERY_ERRORS_EN;

export type DiscoveryNoticeTable = Record<string, string>;
export type DiscoveryErrorTable = Record<string, string | ((...args: number[]) => string)>;

export const discoveryNotice = (code: string | undefined, table: DiscoveryNoticeTable): string | null => (code !== undefined && Object.hasOwn(table, code) ? table[code] ?? null : null);
export const discoveryError = (code: string | undefined, table: DiscoveryErrorTable): string | null => {
  if (code === undefined || !Object.hasOwn(table, code)) return null;
  const entry = table[code];
  return typeof entry === 'string' ? entry : null;
};

const NO_STORE = { 'cache-control': 'no-store' };
const checked = (value: string | undefined) => value === 'true' || value === 'on';

export const RunBody = z
  .object({
    topic: z.string().trim().min(1).max(MAX_TOPIC_LENGTH),
    includeRejected: z.boolean().default(false),
    webSearch: z.boolean().default(false)
  })
  .strict();

export const ACCEPT_KINDS = ['auto', 'page', 'file', 'listing'] as const;

export const AcceptBody = z
  .object({
    candidateIds: z.array(Id).min(1).max(100),
    kind: z.enum(ACCEPT_KINDS).default('auto'),
    // The name of a single accepted candidate; otherwise each source takes its candidate's title
    name: z.string().trim().min(1).max(200).optional(),
    documentType: z.enum(DOCUMENT_TYPES).nullable().default(null),
    programmes: z.array(z.string().trim().min(1).max(200)).max(20).default([]),
    tagIds: z.array(Id).max(50).default([]),
    reviewPolicy: z.enum(REVIEW_POLICIES).default('review')
  })
  .strict();

export const RejectBody = z.object({ candidateIds: z.array(Id).min(1).max(500) }).strict();

export const CandidatesQuery = z.object({
  type: z.string().trim().min(1).max(20).optional(),
  status: z.enum(CANDIDATE_STATUSES).optional(),
  sort: z.enum(CANDIDATE_SORTS).optional()
});

export const RunsQuery = z.object({ page: z.coerce.number().int().min(1).max(100_000).default(1) });

interface Post {
  page: boolean;
  inline: boolean;
  fields: Record<string, string>;
  lists: { candidateIds: string[]; tagIds: string[] };
  body: unknown;
}

// A form (with its repeated fields gathered) or a JSON body, read under the cap of the admin paths;
// a larger body throws BodyTooLargeError, which `change` answers with 413
async function readPost(request: Request): Promise<Post> {
  const type = request.headers.get('content-type') ?? '';
  if (type.includes('application/x-www-form-urlencoded') || type.includes('multipart/form-data')) {
    const form = await readLimitedForm(request).catch((error: unknown) => {
      if (error instanceof BodyTooLargeError) throw error;
      return new FormData();
    });
    const strings = [...form.entries()].filter((entry): entry is [string, string] => typeof entry[1] === 'string');
    const all = (name: string) => strings.filter(([key]) => key === name).map(([, value]) => value);
    return { page: true, inline: request.headers.get(INLINE_HEADER) === '1', fields: Object.fromEntries(strings), lists: { candidateIds: all('candidateIds'), tagIds: all('tagIds') }, body: null };
  }
  const body: unknown = type.includes('application/json')
    ? await readLimitedJson(request).catch((error: unknown) => {
        if (error instanceof BodyTooLargeError) throw error;
        return null;
      })
    : null;
  const fields = body && typeof body === 'object' ? Object.fromEntries(Object.entries(body).filter((entry): entry is [string, string] => typeof entry[1] === 'string')) : {};
  return { page: false, inline: false, fields, lists: { candidateIds: [], tagIds: [] }, body };
}

type Outcome = { ok: true; code: DiscoveryNotice; status: number; body: unknown; next?: string } | { ok: false; code: DiscoveryError; status: number; title: string; detail: string };

function respond(post: Post, outcome: Outcome): NextResponse {
  if (post.page && (outcome.ok || !post.inline)) {
    const next = outcome.ok && outcome.next ? outcome.next : post.fields.next;
    return seeOther(adminReturnPath(next ?? '/admin/discover', outcome.ok ? 'notice' : 'error', outcome.code));
  }
  if (!outcome.ok) return problem(outcome.status, outcome.title, outcome.detail);
  return NextResponse.json(outcome.body, { status: outcome.status, headers: NO_STORE });
}

const fail = (code: DiscoveryError, status: number, title: string, detail: string = DISCOVERY_ERRORS_EN[code]): Outcome => ({ ok: false, code, status, title, detail });

async function administrator(request: NextRequest, deps: DiscoveryRouteDependencies): Promise<AccessClaims | NextResponse> {
  const claims = await deps.claims(request);
  if (!claims) return problem(401, 'Unauthorised', SESSION_REQUIRED);
  if (claims.role !== 'administrator') return problem(403, 'Forbidden', 'This route is for administrators only.');
  return claims;
}

async function change(request: NextRequest, deps: DiscoveryRouteDependencies): Promise<{ claims: AccessClaims; post: Post } | NextResponse> {
  const claims = await administrator(request, deps);
  if (claims instanceof NextResponse) return claims;
  let post: Post;
  try {
    post = await readPost(request);
  } catch (error) {
    if (error instanceof BodyTooLargeError) return tooLarge(error);
    throw error;
  }
  if (!deps.csrfValid(request, post.fields)) return problem(403, 'Forbidden', CSRF_FAILED);
  const refused = await stillAdministrator(claims, deps);
  if (refused) return refused;
  return { claims, post };
}

// No error text leaves the server: it may hold the connection string
async function attempt(post: Post | null, run: () => Promise<NextResponse>): Promise<NextResponse> {
  try {
    return await run();
  } catch {
    if (post?.page) return seeOther(adminReturnPath(post.fields.next ?? '/admin/discover', 'error', 'unavailable'));
    return problem(503, 'Service unavailable', DATABASE_UNAVAILABLE);
  }
}

// GET /api/admin/discovery?page=
export async function listRuns(request: NextRequest, deps: DiscoveryRouteDependencies): Promise<NextResponse> {
  const claims = await administrator(request, deps);
  if (claims instanceof NextResponse) return claims;
  const query = RunsQuery.safeParse(queryObject(request.nextUrl.searchParams));
  if (!query.success) return problem(400, 'Bad request', firstIssue(query.error));
  return attempt(null, async () => {
    const runs = await deps.discovery.listRuns({ page: query.data.page, pageSize: PAGE_SIZE });
    return NextResponse.json({ runs: runs.items, total: runs.total, page: runs.page, pageSize: runs.pageSize }, { headers: NO_STORE });
  });
}

// POST /api/admin/discovery: a new run of a topic, queued for the worker
export async function createRun(request: NextRequest, deps: DiscoveryRouteDependencies): Promise<NextResponse> {
  const start = await change(request, deps);
  if (start instanceof NextResponse) return start;
  const { claims, post } = start;
  const body = RunBody.safeParse(post.page ? { topic: post.fields.topic ?? '', includeRejected: checked(post.fields.includeRejected), webSearch: checked(post.fields.webSearch) } : post.body);
  if (!body.success) return respond(post, fail('invalid_topic', 400, 'Bad request', firstIssue(body.error)));
  if (body.data.webSearch) return respond(post, fail('web_search_unavailable', 400, 'Bad request'));
  return attempt(post, async () => {
    const outcome = await deps.discovery.createRun({ topic: body.data.topic, includeRejected: body.data.includeRejected }, claims.sub);
    if (outcome.kind === 'busy') return respond(post, fail('discovery_busy', 409, 'Conflict', `${DISCOVERY_ERRORS_EN.discovery_busy} The open run is ${outcome.runId}.`));
    if (outcome.kind === 'daily_limit') return respond(post, fail('discovery_limit', 429, 'Too many requests'));
    const run = await deps.discovery.getRun(outcome.id);
    return respond(post, { ok: true, code: 'discovery_queued', status: 201, body: { run }, next: `/admin/discover/${outcome.id}` });
  });
}

// GET /api/admin/discovery/:id?type=&status=&sort=: the run with its candidates
export async function getRun(request: NextRequest, id: string, deps: DiscoveryRouteDependencies): Promise<NextResponse> {
  const claims = await administrator(request, deps);
  if (claims instanceof NextResponse) return claims;
  if (!Id.safeParse(id).success) return problem(400, 'Bad request', 'The run id must be a UUID.');
  const query = CandidatesQuery.safeParse(queryObject(request.nextUrl.searchParams));
  if (!query.success) return problem(400, 'Bad request', firstIssue(query.error));
  return attempt(null, async () => {
    const run = await deps.discovery.getRun(id);
    if (!run) return problem(404, 'Not found', DISCOVERY_ERRORS_EN.run_unknown);
    return NextResponse.json({ run, candidates: await deps.discovery.listCandidates(id, query.data) }, { headers: NO_STORE });
  });
}

// The kind of the source a candidate becomes: a website (listing) when asked, a file for a file, a page otherwise
export function kindFor(candidate: Pick<CandidateSummary, 'type'>, kind: (typeof ACCEPT_KINDS)[number]): EditableSourceKind {
  if (kind !== 'auto') return kind;
  return ['pdf', 'word', 'spreadsheet', 'text'].includes(candidate.type) ? 'file' : 'page';
}

export interface AcceptResult {
  accepted: Array<{ candidateId: string; sourceId: string; fetchJobId: string | null }>;
  duplicates: Array<{ candidateId: string; sourceId: string }>;
  refused: Array<{ candidateId: string; reason: string }>;
  skipped: Array<{ candidateId: string; status: string }>;
}

// POST /api/admin/discovery/:id/accept
export async function acceptCandidates(request: NextRequest, id: string, deps: DiscoveryRouteDependencies): Promise<NextResponse> {
  const start = await change(request, deps);
  if (start instanceof NextResponse) return start;
  const { claims, post } = start;
  if (!Id.safeParse(id).success) return respond(post, fail('run_unknown', 400, 'Bad request', 'The run id must be a UUID.'));
  // "Reject selected" shares the form of "Accept selected" and names its decision
  if (post.fields.decision === 'reject') return reject(post, id, claims, deps);
  const raw = post.page
    ? {
        candidateIds: post.lists.candidateIds,
        ...(post.fields.kind && { kind: post.fields.kind }),
        ...(post.fields.name?.trim() && { name: post.fields.name }),
        documentType: post.fields.documentType?.trim() ? post.fields.documentType : null,
        programmes: listField(post.fields.programmes),
        tagIds: post.lists.tagIds,
        ...(post.fields.reviewPolicy && { reviewPolicy: post.fields.reviewPolicy })
      }
    : post.body;
  const body = AcceptBody.safeParse(raw);
  if (!body.success) {
    const empty = post.page && post.lists.candidateIds.length === 0;
    return respond(post, fail(empty ? 'no_candidates' : 'invalid_accept', 400, 'Bad request', firstIssue(body.error)));
  }
  const input = body.data;
  return attempt(post, async () => {
    const run = await deps.discovery.getRun(id);
    if (!run) return respond(post, fail('run_unknown', 404, 'Not found'));
    const candidates = await deps.discovery.getCandidates(id, input.candidateIds);
    const result: AcceptResult = { accepted: [], duplicates: [], refused: [], skipped: [] };
    for (const candidateId of input.candidateIds) if (!candidates.some(candidate => candidate.id === candidateId)) result.skipped.push({ candidateId, status: 'unknown' });
    for (const candidate of candidates) {
      if (candidate.status === 'accepted' || candidate.status === 'duplicate') {
        result.skipped.push({ candidateId: candidate.id, status: candidate.status });
        continue;
      }
      const refused = await deps.checkUrl(candidate.url);
      if (refused) {
        result.refused.push({ candidateId: candidate.id, reason: refused });
        continue;
      }
      const source: SourceCreateInput = {
        name: (candidates.length === 1 && input.name ? input.name : candidate.title).slice(0, 200),
        kind: kindFor(candidate, input.kind),
        location: candidate.url,
        includePrefix: null,
        includeTypes: [],
        reviewPolicy: input.reviewPolicy,
        defaultDocumentType: input.documentType,
        defaultProgrammes: input.programmes,
        defaultLanguage: null,
        defaultValidity: null,
        enabled: true
      };
      const created = await deps.admin.createSource(source, claims.sub);
      if (created.kind === 'duplicate_location') {
        await deps.discovery.markDuplicate(candidate.id, created.sourceId);
        result.duplicates.push({ candidateId: candidate.id, sourceId: created.sourceId });
        continue;
      }
      if (input.tagIds.length > 0) await deps.admin.setSourceTags(created.id, created.version, input.tagIds, claims.sub);
      const fetched = await deps.admin.requestFetch(created.id, claims.sub);
      await deps.discovery.markAccepted(candidate.id, created.id, claims.sub);
      result.accepted.push({ candidateId: candidate.id, sourceId: created.id, fetchJobId: fetched.kind === 'created' ? fetched.jobId : null });
    }
    const code: DiscoveryNotice = result.accepted.length === 0 ? 'nothing_accepted' : result.duplicates.length + result.refused.length + result.skipped.length > 0 ? 'candidates_partly' : 'candidates_accepted';
    return respond(post, { ok: true, code, status: 200, body: result });
  });
}

// POST /api/admin/discovery/:id/reject
export async function rejectCandidates(request: NextRequest, id: string, deps: DiscoveryRouteDependencies): Promise<NextResponse> {
  const start = await change(request, deps);
  if (start instanceof NextResponse) return start;
  const { claims, post } = start;
  if (!Id.safeParse(id).success) return respond(post, fail('run_unknown', 400, 'Bad request', 'The run id must be a UUID.'));
  return reject(post, id, claims, deps);
}

function reject(post: Post, id: string, claims: AccessClaims, deps: DiscoveryRouteDependencies): Promise<NextResponse> {
  const body = RejectBody.safeParse(post.page ? { candidateIds: post.lists.candidateIds } : post.body);
  if (!body.success) return Promise.resolve(respond(post, fail('no_candidates', 400, 'Bad request', firstIssue(body.error))));
  return attempt(post, async () => {
    const run = await deps.discovery.getRun(id);
    if (!run) return respond(post, fail('run_unknown', 404, 'Not found'));
    const rejected = await deps.discovery.rejectCandidates(id, body.data.candidateIds, claims.sub);
    return respond(post, { ok: true, code: 'candidates_rejected', status: 200, body: { rejected } });
  });
}
