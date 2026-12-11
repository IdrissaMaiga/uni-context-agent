import { describe, expect, it } from 'vitest';
import { createLinkStore, createNeptunSimulator, SIMULATOR_ACCOUNTS, SIMULATOR_PASSWORD, type NeptunPort } from '@rag/neptun';
import { createContextStore } from './context.ts';
import { createNeptunModule } from './neptun-module.ts';
import { plannedModules } from './planned.ts';
import { createProfileContext, promptProfileBlock } from './profile-context.ts';
import { createModuleRegistry } from './registry.ts';

// The session's profile context over the store and the registry: filled at link, answered from the
// store while fresh, read again when stale or missing, and gone with the link

const WEDNESDAY = new Date('2026-10-14T08:00:00Z');
const SESSION_END = new Date(WEDNESDAY.getTime() + 12 * 60 * 60_000);

function harness() {
  let time = WEDNESDAY.getTime();
  const now = () => new Date(time);
  const calls = { profile: 0, subjects: 0, timetable: 0, exams: 0, grades: 0 };
  const simulator = createNeptunSimulator({ now });
  const port: NeptunPort = {
    ...simulator,
    getProfile: link => (calls.profile++, simulator.getProfile(link)),
    getRegisteredSubjects: (link, args) => (calls.subjects++, simulator.getRegisteredSubjects(link, args)),
    getTimetable: (link, args) => (calls.timetable++, simulator.getTimetable(link, args)),
    getExams: link => (calls.exams++, simulator.getExams(link)),
    getGrades: (link, args) => (calls.grades++, simulator.getGrades(link, args))
  };
  const links = createLinkStore({ now });
  const neptun = createNeptunModule({ port, links, now });
  const registry = createModuleRegistry([neptun, ...plannedModules()]);
  const store = createContextStore({ now });
  const context = createProfileContext(store, registry);
  const link = (sid = 'sid-1') => neptun.link({ sid, credentials: { method: 'password', username: SIMULATOR_ACCOUNTS.plain, password: SIMULATOR_PASSWORD }, sessionExpiresAt: SESSION_END });
  const advance = (minutes: number) => (time += minutes * 60_000);
  // Time passes while the student keeps using the assistant: a request every minute renews the
  // token through the link store when it is close to expiry, as every chat request does
  // (Section 8.2, step 5); a refresh of no scope reads nothing
  const idle = async (minutes: number) => {
    for (let left = minutes; left > 0; left -= 1) {
      advance(1);
      await neptun.refresh('sid-1', []);
    }
  };
  return { now, advance, idle, calls, neptun, store, context, link };
}

describe('profile context', () => {
  it('fills the five facts when the module is linked and lists them with source and time', async () => {
    const { context, neptun, link, now, store } = harness();
    expect(await context.fill('sid-1', neptun)).toEqual([]);
    await link();
    const facts = await context.fill('sid-1', neptun);
    expect(facts).toHaveLength(5);
    expect(context.facts('sid-1').map(fact => [fact.key, fact.source, fact.fetchedAt])).toEqual(
      ['currentTerm', 'registeredSubjects', 'classesThisWeek', 'upcomingExams', 'completedCredits'].map(key => [key, 'neptun', now()])
    );
    expect(store.size()).toBe(1);
  });

  it('keeps nothing of a scope the student no longer grants when the module is linked again', async () => {
    const { context, neptun, link, store } = harness();
    await link();
    await context.fill('sid-1', neptun);
    expect(context.facts('sid-1')).toHaveLength(5);

    // The new link replaces the earlier one with two of its six scopes
    const outcome = await neptun.link({
      sid: 'sid-1',
      credentials: { method: 'password', username: SIMULATOR_ACCOUNTS.plain, password: SIMULATOR_PASSWORD },
      scopes: ['programme', 'subjects'],
      sessionExpiresAt: SESSION_END
    });
    expect(outcome.status).toBe('linked');
    const facts = await context.fill('sid-1', neptun);
    expect(facts.map(fact => fact.key)).toEqual(['currentTerm', 'registeredSubjects']);
    expect(context.facts('sid-1').map(fact => fact.key)).toEqual(['currentTerm', 'registeredSubjects']);
    expect(await context.fact('sid-1', 'classesThisWeek')).toBeNull();
    expect(store.size()).toBe(1);
  });

  it('answers a fresh fact from the store and reads a stale one again through its module', async () => {
    const { context, neptun, link, calls, idle } = harness();
    await link();
    await context.fill('sid-1', neptun);
    expect(calls).toEqual({ profile: 1, subjects: 1, timetable: 1, exams: 1, grades: 1 });

    expect((await context.fact('sid-1', 'classesThisWeek'))?.value).toHaveLength(8);
    expect((await context.fact('sid-1', 'currentTerm'))?.value).toBe('2026/27/1');
    expect(calls).toEqual({ profile: 1, subjects: 1, timetable: 1, exams: 1, grades: 1 });

    // After 16 minutes the classes and the exams are stale, the subjects, the term and the credits are not
    await idle(16);
    const classes = await context.fact('sid-1', 'classesThisWeek');
    expect(classes?.fetchedAt.getTime()).toBe(WEDNESDAY.getTime() + 16 * 60_000);
    expect((await context.fact('sid-1', 'registeredSubjects'))?.fetchedAt).toEqual(WEDNESDAY);
    expect((await context.fact('sid-1', 'upcomingExams'))?.fetchedAt.getTime()).toBe(WEDNESDAY.getTime() + 16 * 60_000);
    expect(calls).toEqual({ profile: 1, subjects: 1, timetable: 2, exams: 2, grades: 1 });

    await idle(45);
    expect((await context.fact('sid-1', 'completedCredits'))?.value).toBe(42);
    expect(calls.grades).toBe(2);
  });

  it('reads a missing fact through a linked module that provides it, and answers null without one', async () => {
    const { context, neptun, link, calls } = harness();
    expect(await context.fact('sid-1', 'currentTerm')).toBeNull();
    expect(calls.profile).toBe(0);

    await link();
    expect((await context.fact('sid-1', 'currentTerm'))?.value).toBe('2026/27/1');
    expect(calls.profile).toBe(1);
    expect(context.facts('sid-1').map(fact => fact.key)).toEqual(['currentTerm']);

    context.clear('sid-1');
    expect(context.facts('sid-1')).toEqual([]);
    expect((await context.fact('sid-1', 'completedCredits'))?.value).toBe(42);
    await neptun.unlink('sid-1');
    context.clear('sid-1');
    expect(await context.fact('sid-1', 'completedCredits')).toBeNull();
  });

  it('serves no fact once the link has ended, and ends the facts with the assistant session', async () => {
    const { context, neptun, link, advance, store } = harness();
    await link();
    await context.fill('sid-1', neptun);
    await neptun.unlink('sid-1');
    expect(context.facts('sid-1')).toEqual([]);
    expect(store.size()).toBe(0);
    advance(16);
    expect(await context.fact('sid-1', 'classesThisWeek')).toBeNull();

    await link('sid-2');
    await context.fill('sid-2', neptun);
    advance(12 * 60);
    expect(store.get('sid-2')).toEqual([]);
    expect(await context.fact('sid-2', 'currentTerm')).toBeNull();
  });
});

describe('the profile block of a chat request', () => {
  const settings = { programme: 'Mérnökinformatikus BSc (nappali, F tanterv)', specialisation: null, semester: 3 };

  it('serves a stale current term marked as such and refreshes it in the background (round 1, gap 10)', async () => {
    const { context, neptun, link, idle, calls } = harness();
    await link();
    await context.fill('sid-1', neptun);
    const before = calls.profile;

    // Fresh: the term as it is, nothing read
    const fresh = promptProfileBlock(context, 'sid-1', settings, new Date(WEDNESDAY.getTime()));
    expect(fresh.block).toEqual({ ...settings, currentTerm: '2026/27/1', currentTermStale: false });
    expect(fresh.refresh).toBeNull();

    // An hour later the term is stale: it is served at once with the time it was read, and the
    // port is asked only by the background refresh, which the block did not wait for
    await idle(61);
    const later = new Date(WEDNESDAY.getTime() + 61 * 60_000);
    const stale = promptProfileBlock(context, 'sid-1', settings, later);
    expect(stale.block.currentTermStale).toBe(true);
    expect(stale.block.currentTerm).toBe('2026/27/1 (as read from Neptun at 2026-10-14 10:00 Budapest time; it may have changed since)');
    expect(calls.profile).toBe(before);
    expect(stale.refresh).not.toBeNull();
    await stale.refresh;
    expect(calls.profile).toBe(before + 1);

    // The next request finds the term fresh again
    const again = promptProfileBlock(context, 'sid-1', settings, later);
    expect(again.block).toMatchObject({ currentTerm: '2026/27/1', currentTermStale: false });
    expect(again.refresh).toBeNull();
  });

  it('gives no term, and reads nothing, when the session holds none', () => {
    const { context, calls } = harness();
    const { block, refresh } = promptProfileBlock(context, 'sid-1', settings, WEDNESDAY);
    expect(block).toEqual({ ...settings, currentTerm: null, currentTermStale: false });
    expect(refresh).toBeNull();
    expect(calls.profile).toBe(0);
  });
});
