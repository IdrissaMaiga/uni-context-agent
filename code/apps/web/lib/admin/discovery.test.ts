import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';
import { CSRF_COOKIE } from '../auth/cookies.ts';
import { checkCsrf, CSRF_FIELD, CSRF_HEADER, requestHost } from '../auth/csrf.ts';
import type { AccessClaims } from '../auth/tokens.ts';
import { acceptCandidates, createRun, getRun, kindFor, listRuns, rejectCandidates, type DiscoveryRouteDependencies } from './discovery-handlers.ts';
import { memoryDiscoveryStore } from './discovery-memory.ts';
import { DAILY_RUN_LIMIT, sortCandidates, type CandidateSummary, type DiscoveryRunSummary } from './discovery-store.ts';
import { ids, memoryAdminStore, sampleRows } from './memory-store.ts';

// The discovery routes (architecture.md, Section 5.1, "Discovery") with in-memory stores: starting
// a run with its limits, accepting candidates as sources exactly as "Add source by link" does,
// duplicates, refused addresses and rejection

const admin: AccessClaims = { sub: ids.admin, sid: 's1', role: 'administrator' };
const student: AccessClaims = { sub: ids.student, sid: 's2', role: 'student' };
const ORIGIN = 'http://localhost:3000';
const TOKEN = 'csrf-token-of-this-browser';
const browser = { cookie: `${CSRF_COOKIE}=${TOKEN}`, origin: ORIGIN, 'x-forwarded-host': 'localhost:3000' };
const csrfValid = (request: NextRequest, fields: Record<string, string>) =>
  checkCsrf({ cookie: request.cookies.get(CSRF_COOKIE)?.value, submitted: request.headers.get(CSRF_HEADER) ?? fields[CSRF_FIELD], origin: request.headers.get('origin'), host: requestHost(request.headers) });
const checkUrl = async (url: string) => (new URL(url).hostname.endsWith('uni-obuda.hu') ? null : `${url}: host is not on the allow-list (uni-obuda.hu)`);

const RUN = '0199d000-0000-7000-8000-00000000d001';
const C1 = '0199d000-0000-7000-8000-00000000c001';
const C2 = '0199d000-0000-7000-8000-00000000c002';
const C3 = '0199d000-0000-7000-8000-00000000c003';
const C4 = '0199d000-0000-7000-8000-00000000c004';

const run = (overrides: Partial<DiscoveryRunSummary> = {}): DiscoveryRunSummary => ({
  id: RUN,
  topic: 'vizsgaszabályzat',
  status: 'succeeded',
  webSearch: false,
  options: { includeRejected: false },
  stats: { pagesFetched: 12, embedded: 4, costUsd: 0.00001 },
  createdAt: new Date('2026-10-19T08:00:00Z'),
  finishedAt: new Date('2026-10-19T08:03:00Z'),
  error: null,
  jobId: null,
  requestedBy: null,
  counts: { proposed: 0, accepted: 0, rejected: 0, duplicate: 0, total: 0 },
  ...overrides
});

const candidate = (id: string, url: string, overrides: Partial<CandidateSummary> = {}): CandidateSummary => ({
  id,
  runId: RUN,
  url,
  title: `Title of ${url.split('/').pop()}`,
  type: url.endsWith('.pdf') ? 'pdf' : 'web_page',
  snippet: null,
  score: 0.5,
  origin: 'sitemap',
  status: 'proposed',
  sourceId: null,
  decidedAt: null,
  ...overrides
});

function setup(claims: AccessClaims | null = admin, options: { runs?: DiscoveryRunSummary[]; now?: () => Date } = {}) {
  const adminMemory = memoryAdminStore(sampleRows());
  const discovery = memoryDiscoveryStore(
    {
      runs: options.runs ?? [run()],
      candidates: [
        candidate(C1, 'https://uni-obuda.hu/vizsgaszabalyzat', { score: 0.9 }),
        candidate(C2, 'https://uni-obuda.hu/files/tvsz.pdf', { score: 0.8 }),
        candidate(C3, 'https://elsewhere.example/page', { score: 0.4 }),
        candidate(C4, 'https://uni-obuda.hu/sport', { score: 0.2 })
      ]
    },
    options.now
  );
  const deps: DiscoveryRouteDependencies = { claims: async () => claims, csrfValid, sessionRole: async current => current.role, checkUrl, admin: adminMemory.store, discovery: discovery.store };
  return { deps, adminRows: adminMemory.rows, discovery, adminStore: adminMemory.store };
}

function postForm(path: string, fields: Record<string, string | string[]> = {}) {
  const body = new URLSearchParams();
  body.set(CSRF_FIELD, TOKEN);
  for (const [name, value] of Object.entries(fields)) for (const item of [value].flat()) body.append(name, item);
  return new NextRequest(`${ORIGIN}${path}`, { method: 'POST', headers: { ...browser, 'content-type': 'application/x-www-form-urlencoded' }, body: body.toString() });
}
const postJson = (path: string, body: unknown, token: string | null = TOKEN) =>
  new NextRequest(`${ORIGIN}${path}`, { method: 'POST', headers: { ...browser, 'content-type': 'application/json', ...(token !== null && { [CSRF_HEADER]: token }) }, body: JSON.stringify(body) });
const get = (path: string) => new NextRequest(`${ORIGIN}${path}`, { headers: browser });
const redirect = (response: Response) => {
  expect(response.status).toBe(303);
  return new URL(response.headers.get('location')!, ORIGIN);
};

describe('starting a discovery run', () => {
  it('is for administrators with a valid CSRF token', async () => {
    expect((await createRun(postJson('/api/admin/discovery', { topic: 'x' }), setup(null).deps)).status).toBe(401);
    expect((await createRun(postJson('/api/admin/discovery', { topic: 'x' }), setup(student).deps)).status).toBe(403);
    expect((await createRun(postJson('/api/admin/discovery', { topic: 'x' }, null), setup().deps)).status).toBe(403);
  });

  it('queues a run of a topic of at most 200 characters, with its event, and goes to its page', async () => {
    const { deps, discovery } = setup();
    const location = redirect(await createRun(postForm('/api/admin/discovery', { topic: '  Erasmus pályázat ', next: '/admin/discover' }), deps));
    const created = discovery.runs.find(entry => entry.topic === 'Erasmus pályázat')!;
    expect(created.status).toBe('queued');
    expect(location.pathname).toBe(`/admin/discover/${created.id}`);
    expect(location.searchParams.get('notice')).toBe('discovery_queued');
    expect(discovery.events).toContainEqual(expect.objectContaining({ subjectId: created.id, action: 'created' }));
    expect((await createRun(postJson('/api/admin/discovery', { topic: 'x'.repeat(201) }), setup().deps)).status).toBe(400);
  });

  it('refuses the web search, a second open run and the 21st run of a day', async () => {
    expect((await createRun(postJson('/api/admin/discovery', { topic: 'x', webSearch: true }), setup().deps)).status).toBe(400);
    const busy = setup(admin, { runs: [run({ status: 'running' })] });
    expect((await createRun(postJson('/api/admin/discovery', { topic: 'x' }), busy.deps)).status).toBe(409);
    const now = new Date('2026-10-19T12:00:00Z');
    const many = Array.from({ length: DAILY_RUN_LIMIT }, (_, i) => run({ id: `0199d000-0000-7000-8000-0000000e${String(i).padStart(4, '0')}`, createdAt: new Date(now.getTime() - i * 60_000) }));
    const full = setup(admin, { runs: many, now: () => now });
    expect((await createRun(postJson('/api/admin/discovery', { topic: 'x' }), full.deps)).status).toBe(429);
  });
});

describe('reading runs', () => {
  it('lists runs and shows a run with its candidates, best first, filtered by type', async () => {
    const { deps } = setup();
    const runs = await (await listRuns(get('/api/admin/discovery'), deps)).json();
    expect(runs.runs[0]).toMatchObject({ id: RUN, counts: { proposed: 4, total: 4 } });
    const one = await (await getRun(get(`/api/admin/discovery/${RUN}?type=pdf`), RUN, deps)).json();
    expect(one.candidates.map((entry: CandidateSummary) => entry.id)).toEqual([C2]);
    const all = await (await getRun(get(`/api/admin/discovery/${RUN}`), RUN, deps)).json();
    expect(all.candidates.map((entry: CandidateSummary) => entry.id)).toEqual([C1, C2, C3, C4]);
    expect((await getRun(get('/api/admin/discovery/x'), 'x', deps)).status).toBe(400);
  });

  it('sorts by title or type when asked', () => {
    const list = [candidate(C1, 'https://a.hu/b', { title: 'B', score: 0.9 }), candidate(C2, 'https://a.hu/a.pdf', { title: 'A', score: 0.1 })];
    expect(sortCandidates(list, 'title').map(entry => entry.title)).toEqual(['A', 'B']);
    expect(sortCandidates(list, 'type').map(entry => entry.type)).toEqual(['pdf', 'web_page']);
  });
});

describe('accepting and rejecting candidates', () => {
  it('makes each candidate a source as adding by link does: a page or a file by its type, with tags and a fetch job', async () => {
    const { deps, adminRows, discovery, adminStore } = setup();
    const tag = (await adminStore.listTags())[0];
    const response = await acceptCandidates(postJson(`/api/admin/discovery/${RUN}/accept`, { candidateIds: [C1, C2], documentType: 'regulation', programmes: ['Mérnökinformatikus BSc'], ...(tag && { tagIds: [tag.id] }) }), RUN, deps);
    expect(response.status).toBe(200);
    const result = await response.json();
    expect(result.accepted).toHaveLength(2);
    const created = adminRows.sources.filter(source => source.location.startsWith('https://uni-obuda.hu/'));
    expect(created.map(source => [source.location, source.kind, source.defaultDocumentType])).toEqual(
      expect.arrayContaining([
        ['https://uni-obuda.hu/vizsgaszabalyzat', 'page', 'regulation'],
        ['https://uni-obuda.hu/files/tvsz.pdf', 'file', 'regulation']
      ])
    );
    expect(result.accepted.every((entry: { fetchJobId: string | null }) => entry.fetchJobId !== null)).toBe(true);
    expect(discovery.candidates.find(entry => entry.id === C1)).toMatchObject({ status: 'accepted', sourceId: result.accepted[0].sourceId });
    expect(discovery.events.filter(event => event.action === 'accepted')).toHaveLength(2);
    if (tag) expect((await adminStore.getSource(result.accepted[0].sourceId))?.tags.map(entry => entry.id)).toEqual([tag.id]);
  });

  it('accepts one candidate under its own name and kind from the form, and comes back to the run', async () => {
    const { deps, adminRows } = setup();
    const location = redirect(await acceptCandidates(postForm(`/api/admin/discovery/${RUN}/accept`, { candidateIds: C1, name: 'Vizsgaszabályzat oldal', kind: 'listing', next: `/admin/discover/${RUN}` }), RUN, deps));
    expect(location.searchParams.get('notice')).toBe('candidates_accepted');
    expect(adminRows.sources.find(source => source.location === 'https://uni-obuda.hu/vizsgaszabalyzat')).toMatchObject({ name: 'Vizsgaszabályzat oldal', kind: 'listing' });
  });

  it('marks an address that is a source already as a duplicate and refuses an address off the allow-list', async () => {
    const { deps, discovery, adminRows } = setup();
    const existing = adminRows.sources[0]!;
    discovery.candidates.push(candidate('0199d000-0000-7000-8000-00000000c005', existing.location));
    const result = await (await acceptCandidates(postJson(`/api/admin/discovery/${RUN}/accept`, { candidateIds: ['0199d000-0000-7000-8000-00000000c005', C3] }), RUN, deps)).json();
    expect(result.duplicates).toEqual([{ candidateId: '0199d000-0000-7000-8000-00000000c005', sourceId: existing.id }]);
    expect(result.refused[0]).toMatchObject({ candidateId: C3 });
    expect(result.accepted).toHaveLength(0);
    expect(discovery.candidates.find(entry => entry.id === C3)?.status).toBe('proposed');
  });

  it('rejects candidates with their events, also from the shared form, and an empty selection is refused', async () => {
    const { deps, discovery } = setup();
    expect((await rejectCandidates(postJson(`/api/admin/discovery/${RUN}/reject`, { candidateIds: [C4] }), RUN, deps)).status).toBe(200);
    expect(discovery.candidates.find(entry => entry.id === C4)?.status).toBe('rejected');
    const location = redirect(await acceptCandidates(postForm(`/api/admin/discovery/${RUN}/accept`, { candidateIds: [C3], decision: 'reject', next: `/admin/discover/${RUN}` }), RUN, deps));
    expect(location.searchParams.get('notice')).toBe('candidates_rejected');
    expect(discovery.candidates.find(entry => entry.id === C3)?.status).toBe('rejected');
    expect(discovery.events.filter(event => event.action === 'rejected')).toHaveLength(2);
    const empty = redirect(await acceptCandidates(postForm(`/api/admin/discovery/${RUN}/accept`, { next: `/admin/discover/${RUN}` }), RUN, deps));
    expect(empty.searchParams.get('error')).toBe('no_candidates');
  });

  it('chooses the kind by the type unless told', () => {
    expect(kindFor({ type: 'pdf' }, 'auto')).toBe('file');
    expect(kindFor({ type: 'web_page' }, 'auto')).toBe('page');
    expect(kindFor({ type: 'web_page' }, 'listing')).toBe('listing');
  });
});
