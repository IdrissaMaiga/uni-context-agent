import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';
import { createLinkStore, createNeptunSimulator, SIMULATOR_ACCOUNTS, SIMULATOR_ONE_TIME_CODE, SIMULATOR_PASSWORD } from '@rag/neptun';
import { createContextStore, createModuleRegistry, createNeptunModule, createProfileContext, plannedModules } from '@rag/profile';
import type { AccessClaims } from '../auth/tokens.ts';
import {
  deleteContext,
  deleteNeptunLink,
  endSessionLinks,
  getContext,
  getModules,
  getNeptunValues,
  getProfile,
  patchProfile,
  postNeptunLink,
  postNeptunRefresh,
  postNeptunValues,
  sweepModuleLinks,
  type ProfileRouteDependencies
} from './handlers.ts';
import { checkNeptunLinkAttempt, createRequestLimits, NEPTUN_CODE_WINDOWS } from '../request-limits.ts';
import { credentialKey, openCredentials, sealCredentials } from './credential-crypto.ts';
import { memoryModuleCredentialStore, memoryModuleLinkStore, memorySettingsStore } from './memory-stores.ts';
import type { ContextView, LinkResultView, ModulesView, SettingsView } from './views.ts';

// The profile routes with the in-memory stores and the simulator: no database, no network

// Wed 14 October 2026, 10:00 in Budapest
const WEDNESDAY = new Date('2026-10-14T08:00:00Z');
const SESSION_END = new Date(WEDNESDAY.getTime() + 12 * 60 * 60_000);
const student: AccessClaims = { sub: 'u1', sid: 's1', role: 'student' };
const CSE = 'Mérnökinformatikus BSc (nappali, F tanterv)';

function harness(overrides: Partial<ProfileRouteDependencies> = {}, options: { failingLogout?: boolean } = {}) {
  let time = WEDNESDAY.getTime();
  const now = () => new Date(time);
  const simulator = createNeptunSimulator({ now });
  // A port whose logout fails, as when Neptun cannot be reached at that moment
  const port = options.failingLogout
    ? new Proxy(simulator, {
        get: (target, key, receiver) =>
          key === 'logout'
            ? async () => {
                throw new Error('Neptun did not answer');
              }
            : (Reflect.get(target, key, receiver) as unknown)
      })
    : simulator;
  const links = createLinkStore({ now });
  const registry = createModuleRegistry([createNeptunModule({ port, links, now }), ...plannedModules()]);
  const store = createContextStore({ now });
  const settings = memorySettingsStore(now);
  const moduleLinks = memoryModuleLinkStore();
  const deps: ProfileRouteDependencies = {
    claims: async () => student,
    csrfValid: () => true,
    settings: settings.store,
    moduleLinks: moduleLinks.store,
    sessionExpiresAt: async () => SESSION_END,
    modules: registry,
    context: createProfileContext(store, registry),
    now,
    ...overrides
  };
  return { deps, links, store, settings, moduleLinks, advance: (minutes: number) => (time += minutes * 60_000) };
}

type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';

function request(method: Method, path: string, options: { body?: unknown; raw?: string; ifMatch?: string } = {}): NextRequest {
  const headers: Record<string, string> = {};
  if (options.ifMatch !== undefined) headers['if-match'] = options.ifMatch;
  const body = options.raw ?? (options.body === undefined ? undefined : JSON.stringify(options.body));
  if (body !== undefined) headers['content-type'] = 'application/json';
  return new NextRequest(`http://localhost:3000${path}`, { method, headers, ...(body !== undefined && { body }) });
}

const linkBody = (neptunCode: string = SIMULATOR_ACCOUNTS.plain, extra: Record<string, unknown> = {}) => ({ neptunCode, password: SIMULATOR_PASSWORD, ...extra });

async function link(deps: ProfileRouteDependencies, body: unknown = linkBody()) {
  return postNeptunLink(request('POST', '/api/profile/modules/neptun/link', { body }), deps);
}

async function problemOf(response: Response) {
  expect(response.headers.get('content-type')).toBe('application/problem+json');
  return (await response.json()) as { type: string; title: string; status: number; detail?: string };
}

describe('GET and PATCH /api/profile', () => {
  it('creates the settings with their defaults at the first visit and names the version in the ETag', async () => {
    const { deps } = harness();
    const response = await getProfile(request('GET', '/api/profile'), deps);
    expect(response.status).toBe(200);
    expect(response.headers.get('etag')).toBe('"1"');
    expect(response.headers.get('cache-control')).toBe('no-store');
    const view = (await response.json()) as SettingsView;
    expect(view).toMatchObject({
      programme: { value: null, matched: null, origin: 'manual', confirmedAt: null },
      specialisation: { value: null, matched: null, origin: 'manual', confirmedAt: null },
      semester: { value: null, origin: 'manual', confirmedAt: null },
      answerLanguage: 'hu',
      personalisation: true,
      version: 1
    });
  });

  it('requires If-Match, refuses a stale version with 412 and applies a current one', async () => {
    const { deps } = harness();
    await getProfile(request('GET', '/api/profile'), deps);

    const missing = await patchProfile(request('PATCH', '/api/profile', { body: { programme: CSE } }), deps);
    expect(missing.status).toBe(428);
    expect(await problemOf(missing)).toMatchObject({ title: 'Precondition required', status: 428 });

    const applied = await patchProfile(request('PATCH', '/api/profile', { body: { programme: CSE, semester: 3 }, ifMatch: '"1"' }), deps);
    expect(applied.status).toBe(200);
    expect(applied.headers.get('etag')).toBe('"2"');
    expect((await applied.json()) as SettingsView).toMatchObject({ programme: { value: CSE, origin: 'manual' }, semester: { value: 3, origin: 'manual' }, version: 2 });

    const stale = await patchProfile(request('PATCH', '/api/profile', { body: { programme: null }, ifMatch: '"1"' }), deps);
    expect(stale.status).toBe(412);
    expect(await problemOf(stale)).toMatchObject({ title: 'Precondition failed', status: 412 });
    expect(((await (await getProfile(request('GET', '/api/profile'), deps)).json()) as SettingsView).programme.value).toBe(CSE);

    // "*" would skip the version check: it is refused like a missing header
    const any = await patchProfile(request('PATCH', '/api/profile', { body: { answerLanguage: 'en' }, ifMatch: '*' }), deps);
    expect(any.status).toBe(428);
    const current = await patchProfile(request('PATCH', '/api/profile', { body: { answerLanguage: 'en', personalisation: false, specialisation: null }, ifMatch: '"2"' }), deps);
    expect((await current.json()) as SettingsView).toMatchObject({ answerLanguage: 'en', personalisation: false, version: 3 });
  });

  it('edits the name under the same version as the settings', async () => {
    const { deps } = harness();
    const named = await patchProfile(request('PATCH', '/api/profile', { body: { name: '  Kiss Anna ' }, ifMatch: '"1"' }), deps);
    expect(named.status).toBe(200);
    expect((await named.json()) as SettingsView).toMatchObject({ name: 'Kiss Anna', version: 2 });
    expect((await patchProfile(request('PATCH', '/api/profile', { body: { name: 'Nagy Béla' }, ifMatch: '"1"' }), deps)).status).toBe(412);
    expect((await patchProfile(request('PATCH', '/api/profile', { body: { name: '' }, ifMatch: '"2"' }), deps)).status).toBe(400);
    expect((await patchProfile(request('PATCH', '/api/profile', { body: { name: null }, ifMatch: '"2"' }), deps)).status).toBe(400);
  });

  it('keeps the typed programme and resolves it to the known one the filter reads, or to none', async () => {
    const { deps, settings } = harness();
    // An alias, typed loosely, resolves to the known programme
    const alias = await patchProfile(request('PATCH', '/api/profile', { body: { programme: '  mérnökinfó ', specialisation: 'artificial intelligence' }, ifMatch: '"1"' }), deps);
    expect(alias.status).toBe(200);
    expect(((await alias.json()) as SettingsView).programme).toMatchObject({ value: 'mérnökinfó', matched: CSE });
    expect(settings.rows.get('u1')).toMatchObject({ programme: CSE, programmeText: 'mérnökinfó', specialisation: 'Mesterséges intelligencia', specialisationText: 'artificial intelligence' });
    // Text that names no known programme is kept, and the filter column stays empty
    const unknown = await patchProfile(request('PATCH', '/api/profile', { body: { programme: 'Gépészmérnök BSc' }, ifMatch: '"2"' }), deps);
    expect(((await unknown.json()) as SettingsView).programme).toMatchObject({ value: 'Gépészmérnök BSc', matched: null });
    expect(settings.rows.get('u1')).toMatchObject({ programme: null, programmeText: 'Gépészmérnök BSc', specialisation: 'Mesterséges intelligencia' });
    // A free-text specialisation is kept as typed; null is "not chosen yet"
    const free = await patchProfile(request('PATCH', '/api/profile', { body: { specialisation: 'Underwater basket weaving' }, ifMatch: '"3"' }), deps);
    expect(((await free.json()) as SettingsView).specialisation).toMatchObject({ value: 'Underwater basket weaving', matched: null });
    expect((await patchProfile(request('PATCH', '/api/profile', { body: { specialisation: null }, ifMatch: '"4"' }), deps)).status).toBe(200);
    // Too short or too long text is refused
    expect((await patchProfile(request('PATCH', '/api/profile', { body: { programme: 'x' }, ifMatch: '"5"' }), deps)).status).toBe(400);
    expect((await patchProfile(request('PATCH', '/api/profile', { body: { programme: 'x'.repeat(121) }, ifMatch: '"5"' }), deps)).status).toBe(400);
  });

  it('answers bad input with a problem detail and changes nothing', async () => {
    const { deps } = harness();
    for (const body of [{}, { programme: '' }, { programme: 'x'.repeat(201) }, { semester: 0 }, { semester: 15 }, { semester: 1.5 }, { answerLanguage: 'de' }, { personalisation: 'yes' }, { unknown: 1 }, []]) {
      const response = await patchProfile(request('PATCH', '/api/profile', { body, ifMatch: '"1"' }), deps);
      expect(response.status, JSON.stringify(body)).toBe(400);
      expect(await problemOf(response)).toMatchObject({ type: 'about:blank', title: 'Bad request', status: 400 });
    }
    const malformed = await patchProfile(request('PATCH', '/api/profile', { raw: '{not json', ifMatch: '"1"' }), deps);
    expect(malformed.status).toBe(400);
    expect((await getProfile(request('GET', '/api/profile'), deps)).headers.get('etag')).toBe('"1"');
  });
});

describe('POST /api/profile/modules/neptun/link', () => {
  it('links the plain account, records the ModuleLink without any secret and fills the context', async () => {
    const { deps, links, moduleLinks } = harness();
    const response = await link(deps);
    expect(response.status).toBe(200);
    const view = (await response.json()) as LinkResultView;
    expect(view.status).toBe('linked');
    if (view.status !== 'linked') return;
    expect(view.scopes).toEqual(['programme', 'subjects', 'timetable', 'exams', 'grades', 'messages']);
    expect(view.linkedAt).toBe(WEDNESDAY.toISOString());
    expect(view.expiresAt).toBe(SESSION_END.toISOString());
    expect(view.facts.map(fact => fact.key)).toEqual(['currentTerm', 'registeredSubjects', 'classesThisWeek', 'upcomingExams', 'completedCredits']);

    expect(links.get('s1')?.neptunCode).toBe('SIM001');
    const rows = [...moduleLinks.rows.values()];
    expect(rows).toEqual([{ module: 'neptun', status: 'active', scopes: view.scopes, linkedAt: WEDNESDAY, lastRefreshedAt: WEDNESDAY, expiresAt: SESSION_END }]);
    const serialised = JSON.stringify(view) + JSON.stringify(rows);
    expect(serialised).not.toContain(SIMULATOR_PASSWORD);
    expect(serialised).not.toContain(links.get('s1')!.token);

    const context = (await (await getContext(request('GET', '/api/profile/context'), deps)).json()) as ContextView;
    expect(context.facts).toHaveLength(5);
    expect(context.facts[0]).toMatchObject({ key: 'currentTerm', value: '2026/27/1', source: 'neptun', fetchedAt: WEDNESDAY.toISOString(), ttlSeconds: 3600, sensitivity: 'low', fresh: true });
    expect(context.facts[4]).toMatchObject({ key: 'completedCredits', value: 42, sensitivity: 'high' });
  });

  it('replaces the facts when the account is linked again with fewer scopes', async () => {
    const { deps } = harness();
    expect((await link(deps)).status).toBe(200);
    const again = await link(deps, linkBody(SIMULATOR_ACCOUNTS.plain, { scopes: ['programme', 'subjects'] }));
    expect(again.status).toBe(200);
    const view = (await again.json()) as LinkResultView;
    expect(view.status === 'linked' && view.facts.map(fact => fact.key)).toEqual(['currentTerm', 'registeredSubjects']);

    const context = (await (await getContext(request('GET', '/api/profile/context'), deps)).json()) as ContextView;
    expect(context.facts.map(fact => fact.key)).toEqual(['currentTerm', 'registeredSubjects']);
    const modules = (await (await getModules(request('GET', '/api/profile/modules'), deps)).json()) as ModulesView;
    expect(modules.modules.find(module => module.id === 'neptun')?.link?.scopes).toEqual(['programme', 'subjects']);
  });

  it('answers 202 for the second factor, links with the one-time code, 409 at a captcha and 401 when refused', async () => {
    const { deps, links } = harness();
    const asked = await link(deps, linkBody(SIMULATOR_ACCOUNTS.twoFactor));
    expect(asked.status).toBe(202);
    expect(await asked.json()).toEqual({ status: 'two_factor_required' });
    expect(links.size()).toBe(0);

    const wrongCode = await link(deps, linkBody(SIMULATOR_ACCOUNTS.twoFactor, { oneTimeCode: '000000' }));
    expect(wrongCode.status).toBe(401);
    expect(await problemOf(wrongCode)).toMatchObject({ title: 'Neptun refused the login', status: 401 });

    const linked = await link(deps, linkBody(SIMULATOR_ACCOUNTS.twoFactor, { oneTimeCode: SIMULATOR_ONE_TIME_CODE, scopes: ['programme', 'exams'] }));
    expect(linked.status).toBe(200);
    expect(((await linked.json()) as LinkResultView & { scopes: string[] }).scopes).toEqual(['programme', 'exams']);
    expect(links.get('s1')?.neptunCode).toBe('SIM2FA');

    const captcha = await link(deps, linkBody(SIMULATOR_ACCOUNTS.captcha));
    expect(captcha.status).toBe(409);
    expect((await problemOf(captcha)).detail).toMatch(/Log in once on the Neptun website/u);

    const refused = await link(deps, { neptunCode: 'SIM001', password: 'wrong' });
    expect(refused.status).toBe(401);
    expect(JSON.stringify(await refused.json())).not.toContain('wrong');
  });

  it('refuses bad input, scopes Neptun cannot provide, and a session that has ended', async () => {
    const { deps } = harness();
    for (const body of [{}, { neptunCode: 'SIM001' }, { password: 'p' }, { neptunCode: '', password: 'p' }, { neptunCode: 'SIM001', password: 'p', oneTimeCode: '12' }, { neptunCode: 'SIM001', password: 'p', scopes: [] }, { neptunCode: 'SIM001', password: 'p', scopes: ['nothing'] }, { neptunCode: 'SIM001', password: 'p', extra: 1 }]) {
      const response = await link(deps, body);
      expect(response.status, JSON.stringify(body)).toBe(400);
      expect(await problemOf(response)).toMatchObject({ title: 'Bad request', status: 400 });
    }
    const mail = await link(deps, linkBody(SIMULATOR_ACCOUNTS.plain, { scopes: ['mail'] }));
    expect(mail.status).toBe(400);

    const ended = harness({ sessionExpiresAt: async () => null });
    expect((await link(ended.deps)).status).toBe(401);
    expect(ended.links.size()).toBe(0);
  });
});

describe('the modules, the context, the refresh and the unlink', () => {
  it('lists every module with its status and scopes, and the link state of a linked one', async () => {
    const { deps } = harness();
    const before = (await (await getModules(request('GET', '/api/profile/modules'), deps)).json()) as ModulesView;
    expect(before.modules.map(module => [module.id, module.status, module.link])).toEqual([
      ['neptun', 'active', null],
      ['email', 'planned', null],
      ['calendar', 'planned', null],
      ['lms', 'planned', null],
      ['custom', 'planned', null]
    ]);
    expect(before.modules[0]).toMatchObject({ name: 'Neptun', linkMethod: 'password', scopes: ['programme', 'subjects', 'timetable', 'exams', 'grades', 'messages'] });

    await link(deps, linkBody(SIMULATOR_ACCOUNTS.plain, { scopes: ['subjects'] }));
    const after = (await (await getModules(request('GET', '/api/profile/modules'), deps)).json()) as ModulesView;
    expect(after.modules[0]?.link).toEqual({
      status: 'active',
      scopes: ['subjects'],
      linkedAt: WEDNESDAY.toISOString(),
      lastRefreshedAt: WEDNESDAY.toISOString(),
      expiresAt: SESSION_END.toISOString(),
      live: true
    });

    // Another session of the same account sees the row but holds no link
    const other = { ...deps, claims: async () => ({ ...student, sid: 's2' }) };
    const elsewhere = (await (await getModules(request('GET', '/api/profile/modules'), other)).json()) as ModulesView;
    expect(elsewhere.modules[0]?.link).toMatchObject({ status: 'expired', live: false });
  });

  it('refreshes the facts on request and refuses without a link', async () => {
    const { deps, moduleLinks, advance } = harness();
    const unlinked = await postNeptunRefresh(request('POST', '/api/profile/modules/neptun/refresh'), deps);
    expect(unlinked.status).toBe(409);
    expect(await problemOf(unlinked)).toMatchObject({ title: 'Neptun is not linked', status: 409 });

    await link(deps);
    advance(5);
    const refreshed = await postNeptunRefresh(request('POST', '/api/profile/modules/neptun/refresh'), deps);
    expect(refreshed.status).toBe(200);
    const context = (await refreshed.json()) as ContextView;
    expect(context.facts).toHaveLength(5);
    expect(context.facts.every(fact => fact.fetchedAt === new Date(WEDNESDAY.getTime() + 5 * 60_000).toISOString())).toBe(true);
    expect([...moduleLinks.rows.values()][0]?.lastRefreshedAt).toEqual(new Date(WEDNESDAY.getTime() + 5 * 60_000));
  });

  it('forgets the facts on request while the link stays', async () => {
    const { deps, links } = harness();
    await link(deps);
    const forgotten = await deleteContext(request('DELETE', '/api/profile/context'), deps);
    expect(forgotten.status).toBe(204);
    expect(((await (await getContext(request('GET', '/api/profile/context'), deps)).json()) as ContextView).facts).toEqual([]);
    expect(links.size()).toBe(1);
    expect((await postNeptunRefresh(request('POST', '/api/profile/modules/neptun/refresh'), deps)).status).toBe(200);
    expect(((await (await getContext(request('GET', '/api/profile/context'), deps)).json()) as ContextView).facts).toHaveLength(5);
  });

  it('unlinks: logout through the port, the link store and the context emptied, the row unlinked', async () => {
    const { deps, links, store, moduleLinks } = harness();
    await link(deps);
    const response = await deleteNeptunLink(request('DELETE', '/api/profile/modules/neptun/link'), deps);
    expect(response.status).toBe(204);
    expect(links.size()).toBe(0);
    expect(store.size()).toBe(0);
    expect([...moduleLinks.rows.values()][0]?.status).toBe('unlinked');
    const modules = (await (await getModules(request('GET', '/api/profile/modules'), deps)).json()) as ModulesView;
    expect(modules.modules[0]?.link).toMatchObject({ status: 'unlinked', live: false });
    expect((await postNeptunRefresh(request('POST', '/api/profile/modules/neptun/refresh'), deps)).status).toBe(409);
    // Unlinking without a link is harmless
    expect((await deleteNeptunLink(request('DELETE', '/api/profile/modules/neptun/link'), deps)).status).toBe(204);
  });

  it('marks the row expired and clears the context when the Neptun token can no longer be renewed', async () => {
    const { deps, moduleLinks, store, advance } = harness();
    await link(deps);
    // Idle beyond the token's 15 minutes: the link store drops the token
    advance(16);
    const response = await postNeptunRefresh(request('POST', '/api/profile/modules/neptun/refresh'), deps);
    expect(response.status).toBe(409);
    expect(store.get('s1')).toEqual([]);
    const modules = (await (await getModules(request('GET', '/api/profile/modules'), deps)).json()) as ModulesView;
    expect(modules.modules[0]?.link).toMatchObject({ status: 'expired', live: false });
    expect([...moduleLinks.rows.values()][0]?.status).toBe('expired');
    // A row unlinked by the student stays unlinked
    await link(deps);
    await deleteNeptunLink(request('DELETE', '/api/profile/modules/neptun/link'), deps);
    expect((await postNeptunRefresh(request('POST', '/api/profile/modules/neptun/refresh'), deps)).status).toBe(409);
    expect([...moduleLinks.rows.values()][0]?.status).toBe('unlinked');
  });
});

describe('unlink and logout when the Neptun logout fails', () => {
  it('unlink clears the facts, marks the row unlinked and answers a problem detail', async () => {
    const { deps, links, store, moduleLinks } = harness({}, { failingLogout: true });
    await link(deps);
    expect(store.size()).toBe(1);
    const response = await deleteNeptunLink(request('DELETE', '/api/profile/modules/neptun/link'), deps);
    expect(response.status).toBe(502);
    expect(await problemOf(response)).toMatchObject({ title: 'Neptun logout failed', status: 502 });
    expect(links.size()).toBe(0);
    expect(store.size()).toBe(0);
    expect([...moduleLinks.rows.values()][0]?.status).toBe('unlinked');
    expect(deps.modules.get('neptun')?.linked('s1')).toBeNull();
  });

  it('logout ends the links of the session, clears its facts and marks its rows, whatever the port does', async () => {
    for (const failingLogout of [false, true]) {
      const { deps, links, store, moduleLinks } = harness({}, { failingLogout });
      await link(deps);
      await endSessionLinks(deps, 's1', 'u1');
      expect(links.size()).toBe(0);
      expect(store.size()).toBe(0);
      expect([...moduleLinks.rows.values()][0]?.status).toBe('unlinked');
    }
  });

  it('logout leaves the row of a link another session holds', async () => {
    const { deps, moduleLinks } = harness();
    await link(deps);
    await endSessionLinks(deps, 'another-session', 'u1');
    expect([...moduleLinks.rows.values()][0]?.status).toBe('active');
  });

  it('marks a row expired once the session that made it has ended', async () => {
    const { deps, moduleLinks, advance } = harness();
    await link(deps);
    advance(13 * 60);
    const modules = (await (await getModules(request('GET', '/api/profile/modules'), deps)).json()) as ModulesView;
    expect(modules.modules[0]?.link).toMatchObject({ status: 'expired', live: false });
    expect([...moduleLinks.rows.values()][0]?.status).toBe('expired');
  });
});

describe('the values Neptun offers for the settings', () => {
  it('answers 409 without a link and applies the confirmed values with the origin neptun', async () => {
    const { deps } = harness();
    expect((await getNeptunValues(request('GET', '/api/profile/neptun-values'), deps)).status).toBe(409);
    expect((await postNeptunValues(request('POST', '/api/profile/neptun-values', { ifMatch: '"1"' }), deps)).status).toBe(409);

    await link(deps);
    const offered = await getNeptunValues(request('GET', '/api/profile/neptun-values'), deps);
    expect(offered.status).toBe(200);
    expect(await offered.json()).toEqual({ programme: 'Mérnökinformatikus BSc (nappali, F tanterv)', specialisation: null, semester: 3, currentTerm: '2026/27/1' });

    expect((await postNeptunValues(request('POST', '/api/profile/neptun-values', { body: { fields: ['programme'] } }), deps)).status).toBe(428);
    expect((await postNeptunValues(request('POST', '/api/profile/neptun-values', { body: { fields: [] }, ifMatch: '"1"' }), deps)).status).toBe(400);
    expect((await postNeptunValues(request('POST', '/api/profile/neptun-values', { body: { fields: ['programme'] }, ifMatch: '"7"' }), deps)).status).toBe(412);

    const applied = await postNeptunValues(request('POST', '/api/profile/neptun-values', { body: { fields: ['programme', 'semester'] }, ifMatch: '"1"' }), deps);
    expect(applied.status).toBe(200);
    expect(applied.headers.get('etag')).toBe('"2"');
    const view = (await applied.json()) as SettingsView;
    expect(view.programme).toEqual({ value: 'Mérnökinformatikus BSc (nappali, F tanterv)', matched: 'Mérnökinformatikus BSc (nappali, F tanterv)', origin: 'neptun', confirmedAt: WEDNESDAY.toISOString() });
    expect(view.semester).toEqual({ value: 3, origin: 'neptun', confirmedAt: WEDNESDAY.toISOString() });
    expect(view.specialisation).toEqual({ value: null, matched: null, origin: 'manual', confirmedAt: null });

    // The default applies all three, except a value Neptun does not give, which is left alone; an
    // edit afterwards makes the value the student's own again
    const all = (await (await postNeptunValues(request('POST', '/api/profile/neptun-values', { ifMatch: '"2"' }), deps)).json()) as SettingsView;
    expect(all.specialisation).toEqual({ value: null, matched: null, origin: 'manual', confirmedAt: null });
    const edited = (await (await patchProfile(request('PATCH', '/api/profile', { body: { semester: 4 }, ifMatch: '"3"' }), deps)).json()) as SettingsView;
    expect(edited.semester).toEqual({ value: 4, origin: 'manual', confirmedAt: null });
    expect(edited.programme.origin).toBe('neptun');
  });

  it('needs the programme scope', async () => {
    const { deps } = harness();
    await link(deps, linkBody(SIMULATOR_ACCOUNTS.plain, { scopes: ['grades'] }));
    expect((await getNeptunValues(request('GET', '/api/profile/neptun-values'), deps)).status).toBe(409);
  });
});

describe('session and CSRF checks', () => {
  it('refuses every route without a session and every mutation with a failed CSRF check', async () => {
    const anonymous = harness({ claims: async () => null }).deps;
    const forged = harness({ csrfValid: () => false }).deps;
    const reads = [
      () => getProfile(request('GET', '/api/profile'), anonymous),
      () => getNeptunValues(request('GET', '/api/profile/neptun-values'), anonymous),
      () => getContext(request('GET', '/api/profile/context'), anonymous),
      () => getModules(request('GET', '/api/profile/modules'), anonymous)
    ];
    for (const read of reads) expect((await read()).status).toBe(401);

    const mutations = (deps: ProfileRouteDependencies) => [
      () => patchProfile(request('PATCH', '/api/profile', { body: { programme: 'x' }, ifMatch: '"1"' }), deps),
      () => postNeptunValues(request('POST', '/api/profile/neptun-values', { ifMatch: '"1"' }), deps),
      () => deleteContext(request('DELETE', '/api/profile/context'), deps),
      () => postNeptunLink(request('POST', '/api/profile/modules/neptun/link', { body: linkBody() }), deps),
      () => postNeptunRefresh(request('POST', '/api/profile/modules/neptun/refresh'), deps),
      () => deleteNeptunLink(request('DELETE', '/api/profile/modules/neptun/link'), deps)
    ];
    for (const mutate of mutations(anonymous)) expect((await mutate()).status).toBe(401);
    for (const mutate of mutations(forged)) {
      const response = await mutate();
      expect(response.status).toBe(403);
      expect(await problemOf(response)).toMatchObject({ title: 'Forbidden', status: 403 });
    }
  });
});

describe('ModuleLink rows of links that ended (item 18, round 1 gap 13)', () => {
  it('marks the row expired at logout when the link had already ended with its token', async () => {
    const { deps, moduleLinks, advance } = harness();
    await link(deps);
    // Idle beyond the token's 15 minutes without keep-alive: the token is gone before the logout
    advance(16);
    await endSessionLinks(deps, 's1', 'u1');
    expect([...moduleLinks.rows.values()][0]?.status).toBe('expired');
  });

  it('marks the rows a restart left active as expired, on read and by the sweep, and leaves live links alone', async () => {
    const before = harness();
    await link(before.deps);
    await link({ ...before.deps, claims: async () => ({ sub: 'u2', sid: 's2', role: 'student' }) });
    expect([...before.moduleLinks.rows.values()].map(row => row.status)).toEqual(['active', 'active']);

    // A new process: the same rows, a new module registry that holds no link
    const after = harness({ moduleLinks: before.moduleLinks.store });
    const modules = (await (await getModules(request('GET', '/api/profile/modules'), after.deps)).json()) as ModulesView;
    expect(modules.modules[0]?.link).toMatchObject({ status: 'expired', live: false });
    expect(before.moduleLinks.rows.get('u1:neptun')?.status).toBe('expired');
    expect(before.moduleLinks.rows.get('u2:neptun')?.status).toBe('active');

    // u2 links again in the new process before the sweep: that row stays active
    await link({ ...after.deps, claims: async () => ({ sub: 'u2', sid: 's3', role: 'student' }) });
    expect(await sweepModuleLinks(after.deps)).toBe(0);
    expect(before.moduleLinks.rows.get('u2:neptun')?.status).toBe('active');

    // In the old process u2's link is unknown: its sweep would expire u2, but only the row it saw
    const stale = harness({ moduleLinks: before.moduleLinks.store });
    expect(await before.moduleLinks.store.expire('u2', 'neptun', new Date(0))).toBe(false);
    expect(await sweepModuleLinks(stale.deps)).toBe(1);
    expect(before.moduleLinks.rows.get('u2:neptun')?.status).toBe('expired');
    expect(await sweepModuleLinks(stale.deps)).toBe(0);
  });

  it('marks the row expired when the link ends on its own, as the module reports it', async () => {
    const { deps, moduleLinks, advance } = harness();
    await link(deps);
    advance(16);
    // Nothing read the row yet: the sweep finds the link gone
    expect(moduleLinks.rows.get('u1:neptun')?.status).toBe('active');
    expect(await sweepModuleLinks(deps)).toBe(1);
    expect(moduleLinks.rows.get('u1:neptun')?.status).toBe('expired');
  });

  it('keeps the row active when another session of the account still holds a link at unlink', async () => {
    const { deps, moduleLinks } = harness();
    await link(deps);
    const other = { ...deps, claims: async () => ({ ...student, sid: 's2' }) };
    await link(other);
    expect((await deleteNeptunLink(request('DELETE', '/api/profile/modules/neptun/link'), other)).status).toBe(204);
    expect(moduleLinks.rows.get('u1:neptun')?.status).toBe('active');
    expect((await deleteNeptunLink(request('DELETE', '/api/profile/modules/neptun/link'), deps)).status).toBe(204);
    expect(moduleLinks.rows.get('u1:neptun')?.status).toBe('unlinked');
  });

  it('answers a problem detail, not a bare error, when the unlinked state cannot be saved', async () => {
    const failing = memoryModuleLinkStore();
    const { deps, links, store } = harness({
      moduleLinks: {
        ...failing.store,
        update: async () => {
          throw new Error('database unreachable');
        }
      }
    });
    await link(deps);
    const response = await deleteNeptunLink(request('DELETE', '/api/profile/modules/neptun/link'), deps);
    expect(response.status).toBe(503);
    expect(await problemOf(response)).toMatchObject({ title: 'Link state not saved', status: 503 });
    expect(links.size()).toBe(0);
    expect(store.size()).toBe(0);
  });
});

describe('password attempts on the Neptun link route (D10)', () => {
  it('wires the limit per Neptun code: counted before the password is sent, wrong passwords included, then 429', async () => {
    let time = WEDNESDAY.getTime();
    const limits = createRequestLimits(() => time);
    const tried: string[] = [];
    const { deps } = harness({
      linkAttempt: ({ neptunCode }) => {
        tried.push(neptunCode);
        return checkNeptunLinkAttempt(neptunCode, limits);
      }
    });
    const hourly = NEPTUN_CODE_WINDOWS[0].limit;
    for (let attempt = 0; attempt < hourly - 1; attempt += 1) {
      expect((await link(deps, { neptunCode: SIMULATOR_ACCOUNTS.plain, password: 'wrong' })).status).toBe(401);
    }
    expect((await link(deps)).status).toBe(200);
    // The same code from another account, in other letter case, meets the same limit
    const other = { ...deps, claims: async () => ({ sub: 'u2', sid: 's2', role: 'student' as const }) };
    const limited = await link(other, linkBody(SIMULATOR_ACCOUNTS.plain.toLowerCase()));
    expect(limited.status).toBe(429);
    expect(await problemOf(limited)).toMatchObject({ title: 'Too many Neptun attempts', status: 429 });
    expect(Number(limited.headers.get('retry-after'))).toBeGreaterThan(0);

    // Bad input is refused before it counts; another code has its own attempts
    const counted = tried.length;
    expect((await link(other, { neptunCode: '' })).status).toBe(400);
    expect(tried).toHaveLength(counted);
    expect((await link(other, linkBody(SIMULATOR_ACCOUNTS.twoFactor))).status).toBe(202);

    // The next window admits the code again
    time += NEPTUN_CODE_WINDOWS[0].windowSeconds * 1000;
    expect((await link(deps)).status).toBe(200);
  });
});

describe('the kept link (Section 8.2)', () => {
  const key = credentialKey('the signing secret of the tests');
  const otherSession: AccessClaims = { sub: 'u1', sid: 's2', role: 'student' };

  function kept() {
    const credentials = memoryModuleCredentialStore();
    const base = harness({ credentials: credentials.store, credentialKey: key });
    const asOther = { ...base.deps, claims: async () => otherSession };
    return { ...base, credentials, asOther };
  }

  it('keeps the sealed credentials at a link with keep, and a new session of the account links by itself with the facts', async () => {
    const { deps, credentials, asOther, store } = kept();
    const linked = await link(deps, linkBody(SIMULATOR_ACCOUNTS.plain, { keep: true, scopes: ['programme', 'timetable'] }));
    expect(linked.status).toBe(200);
    expect(((await linked.json()) as LinkResultView & { kept: boolean }).kept).toBe(true);
    const row = credentials.rows.get('u1:neptun');
    expect(row?.sealed).toBeTruthy();
    expect(row?.sealed).not.toContain(SIMULATOR_PASSWORD);
    expect(openCredentials(key, row!.sealed!)).toEqual({ neptunCode: SIMULATOR_ACCOUNTS.plain, password: SIMULATOR_PASSWORD, scopes: ['programme', 'timetable'] });
    // Another session of the account: the profile page shows it linked without any request from the student
    const view = (await (await getModules(request('GET', '/api/profile/modules'), asOther)).json()) as ModulesView;
    const neptun = view.modules.find(module => module.id === 'neptun')!;
    expect(neptun.link?.live).toBe(true);
    expect(neptun.link?.scopes).toEqual(['programme', 'timetable']);
    expect(neptun.kept).toMatchObject({ valid: true, lastOutcome: 'linked' });
    // The facts are read in the background, after the request that linked
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(store.size()).toBe(2);
    const facts = (await (await getContext(request('GET', '/api/profile/context'), asOther)).json()) as ContextView;
    expect(facts.facts.map(fact => fact.key)).toContain('currentTerm');
  });

  it('refuses to keep a link made with a one-time code, and a link without keep keeps nothing', async () => {
    const { deps, credentials } = kept();
    const refused = await link(deps, linkBody(SIMULATOR_ACCOUNTS.twoFactor, { keep: true, oneTimeCode: SIMULATOR_ONE_TIME_CODE }));
    expect(refused.status).toBe(400);
    expect((await problemOf(refused)).title).toBe('Kept link not possible');
    expect((await link(deps, linkBody())).status).toBe(200);
    expect(credentials.rows.size).toBe(0);
    const view = (await (await getModules(request('GET', '/api/profile/modules'), deps)).json()) as ModulesView;
    expect(view.modules.find(module => module.id === 'neptun')?.kept).toBeNull();
  });

  it('drops the kept credentials when Neptun refuses them and says so on the profile page', async () => {
    const { credentials, asOther } = kept();
    await credentials.store.put('u1', 'neptun', sealCredentials(key, { neptunCode: SIMULATOR_ACCOUNTS.plain, password: 'no longer valid', scopes: ['programme'] }), new Date());
    const view = (await (await getModules(request('GET', '/api/profile/modules'), asOther)).json()) as ModulesView;
    const neptun = view.modules.find(module => module.id === 'neptun')!;
    expect(neptun.link).toBeNull();
    expect(neptun.kept).toMatchObject({ valid: false, lastOutcome: 'refused' });
    expect(credentials.rows.get('u1:neptun')?.sealed).toBeNull();
  });

  it('forgets the kept credentials at unlink, so that no later session links by itself', async () => {
    const { deps, credentials, asOther } = kept();
    expect((await link(deps, linkBody(SIMULATOR_ACCOUNTS.plain, { keep: true }))).status).toBe(200);
    expect((await deleteNeptunLink(request('DELETE', '/api/profile/modules/neptun/link'), deps)).status).toBe(204);
    expect(credentials.rows.size).toBe(0);
    const view = (await (await getModules(request('GET', '/api/profile/modules'), asOther)).json()) as ModulesView;
    const neptun = view.modules.find(module => module.id === 'neptun')!;
    expect(neptun.link?.live).toBeFalsy();
    expect(neptun.kept).toBeNull();
  });

  it('signs a session in from the kept credentials at most once in five minutes', async () => {
    const { deps, asOther } = kept();
    expect((await link(deps, linkBody(SIMULATOR_ACCOUNTS.plain, { keep: true }))).status).toBe(200);
    const live = async () => ((await (await getModules(request('GET', '/api/profile/modules'), asOther)).json()) as ModulesView).modules.find(module => module.id === 'neptun')!.link?.live;
    expect(await live()).toBe(true);
    // Neptun ends the link soon after (an answer it treats as expired): no new password login yet
    await deps.modules.get('neptun')!.unlink('s2');
    expect(await live()).toBeFalsy();
  });

  it('does not retry a sealed text that no longer opens, and records it', async () => {
    const { credentials, asOther } = kept();
    await credentials.store.put('u1', 'neptun', sealCredentials(credentialKey('another secret'), { neptunCode: SIMULATOR_ACCOUNTS.plain, password: SIMULATOR_PASSWORD, scopes: [] }), new Date());
    const view = (await (await getModules(request('GET', '/api/profile/modules'), asOther)).json()) as ModulesView;
    expect(view.modules.find(module => module.id === 'neptun')?.kept).toMatchObject({ valid: false, lastOutcome: 'failed' });
  });
});
