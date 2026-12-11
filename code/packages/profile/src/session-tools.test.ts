import { describe, expect, it } from 'vitest';
import { createLinkStore, createNeptunSimulator, NeptunLinkExpiredError, NeptunToolFailedError, TimetableArguments, SIMULATOR_ACCOUNTS, SIMULATOR_PASSWORD, type NeptunPort } from '@rag/neptun';
import { createContextStore } from './context.ts';
import type { ToolCallTrace } from './module.ts';
import { createNeptunModule, storedCallKey } from './neptun-module.ts';
import { plannedModules } from './planned.ts';
import { createProfileContext } from './profile-context.ts';
import { createModuleRegistry } from './registry.ts';

// The tools of the session's linked modules over the profile context (architecture.md, Sections 7.4
// and 8.5): a call answered from a fresh result set of the same call needs no port call and is
// traced as such; a stale, missing or different call goes to the port and updates the facts; the
// stale facts are refreshed once in the background of a chat request

const WEDNESDAY = new Date('2026-10-14T08:00:00Z');
const SESSION_END = new Date(WEDNESDAY.getTime() + 12 * 60 * 60_000);
const options = { toolCallId: 'c1', messages: [] } as never;

function harness() {
  let time = WEDNESDAY.getTime();
  const now = () => new Date(time);
  const calls = { profile: 0, subjects: 0, timetable: 0, exams: 0, grades: 0, messages: 0 };
  const failing = { timetable: false, expired: false, exams: false };
  const simulator = createNeptunSimulator({ now });
  const port: NeptunPort = {
    ...simulator,
    getProfile: link => (calls.profile++, simulator.getProfile(link)),
    getRegisteredSubjects: (link, args) => (calls.subjects++, simulator.getRegisteredSubjects(link, args)),
    getTimetable: (link, args) => {
      calls.timetable++;
      if (failing.expired) return Promise.reject(new NeptunLinkExpiredError());
      if (failing.timetable) return Promise.reject(new Error('connect ECONNREFUSED 10.0.0.7:443'));
      return simulator.getTimetable(link, args);
    },
    getExams: link => (calls.exams++, failing.exams ? Promise.reject(new Error('HTTP 500')) : simulator.getExams(link)),
    getGrades: (link, args) => (calls.grades++, simulator.getGrades(link, args)),
    getMessages: link => (calls.messages++, simulator.getMessages(link))
  };
  const links = createLinkStore({ now });
  const neptun = createNeptunModule({ port, links, now });
  const registry = createModuleRegistry([neptun, ...plannedModules()]);
  const store = createContextStore({ now });
  const context = createProfileContext(store, registry);
  const trace: ToolCallTrace[] = [];
  const tools = () => context.tools('sid-1', { onCall: call => void trace.push(call) });
  const linked = async () => {
    await neptun.link({ sid: 'sid-1', credentials: { method: 'password', username: SIMULATOR_ACCOUNTS.plain, password: SIMULATOR_PASSWORD }, sessionExpiresAt: SESSION_END });
    await context.fill('sid-1', neptun);
  };
  // A request every minute keeps the token renewed, as the chat requests do (Section 8.2, step 5)
  const idle = async (minutes: number) => {
    for (let left = minutes; left > 0; left -= 1) {
      time += 60_000;
      await neptun.refresh('sid-1', []);
    }
  };
  return { now, calls, failing, neptun, store, context, trace, tools, linked, idle };
}

const run = async (tools: ReturnType<ReturnType<typeof harness>['tools']>, name: string, args: Record<string, unknown> = {}) =>
  (await tools[name]!.execute!(args, options)) as { rows: Array<Record<string, unknown>> };

describe('session tools over the profile context', () => {
  it('ends the link at once when Neptun answers a call as expired', async () => {
    const { linked, tools, neptun, failing } = harness();
    await linked();
    expect(neptun.linked('sid-1')).not.toBeNull();
    failing.expired = true;
    // Another week than the stored one, so the call goes to the port
    await expect(run(tools(), 'get_timetable', { from: '2026-10-19', to: '2026-10-23' })).rejects.toBeInstanceOf(NeptunLinkExpiredError);
    // The link is not kept as live, so a kept link can sign in again on the next request
    expect(neptun.linked('sid-1')).toBeNull();
    expect(tools()).toEqual({});
  });

  it('reads each scope of a refresh on its own: one failing scope costs only its own facts', async () => {
    const { linked, neptun, failing } = harness();
    await linked();
    failing.exams = true;
    const facts = await neptun.refresh('sid-1', ['programme', 'subjects', 'exams', 'grades']);
    expect(facts.map(fact => fact.key).sort()).toEqual(['completedCredits', 'currentTerm', 'registeredSubjects']);
  });

  it('fails a refresh in which every scope failed, so that the stored facts are kept', async () => {
    const { linked, neptun, failing, context } = harness();
    await linked();
    const held = context.facts('sid-1').length;
    failing.timetable = true;
    failing.exams = true;
    await expect(neptun.refresh('sid-1', ['timetable', 'exams'])).rejects.toThrow();
    expect(context.facts('sid-1')).toHaveLength(held);
    expect(neptun.linked('sid-1')).not.toBeNull();
  });

  it('refuses a timetable range of more than 31 days', () => {
    expect(TimetableArguments.safeParse({ from: '2026-10-01', to: '2026-10-31' }).success).toBe(true);
    expect(TimetableArguments.safeParse({ from: '2026-10-01', to: '2026-11-01' }).success).toBe(false);
  });

  it('answers a call from the fresh result set of the same call without a port call, and traces it', async () => {
    const { calls, linked, tools, trace } = harness();
    await linked();
    expect(calls).toEqual({ profile: 1, subjects: 1, timetable: 1, exams: 1, grades: 1, messages: 0 });

    const set = tools();
    const classes = await run(set, 'get_timetable');
    const exams = await run(set, 'get_exams');
    const subjects = await run(set, 'get_registered_subjects', { semester: undefined });
    const profile = await run(set, 'get_profile');
    expect(classes.rows).toHaveLength(8);
    expect(exams.rows.length).toBeGreaterThan(0);
    expect(Object.keys(subjects.rows[0]!).sort()).toEqual(['courseType', 'credits', 'semester', 'subjectCode', 'subjectName']);
    expect(profile.rows[0]).toMatchObject({ currentTerm: '2026/27/1' });
    expect(calls).toEqual({ profile: 1, subjects: 1, timetable: 1, exams: 1, grades: 1, messages: 0 });
    expect(trace.map(call => [call.tool, call.source])).toEqual([
      ['get_timetable', 'facts'],
      ['get_exams', 'facts'],
      ['get_registered_subjects', 'facts'],
      ['get_profile', 'facts']
    ]);
    expect(trace[0]).toEqual({ module: 'neptun', tool: 'get_timetable', source: 'facts', rows: 8 });
  });

  it('reads a stale result set again through the port and updates the fact', async () => {
    const { calls, linked, tools, trace, idle, context, now } = harness();
    await linked();
    // After 16 minutes the classes are stale; the subjects are fresh for an hour
    await idle(16);
    const set = tools();
    expect((await run(set, 'get_timetable')).rows).toHaveLength(8);
    await run(set, 'get_registered_subjects');
    expect(calls.timetable).toBe(2);
    expect(calls.subjects).toBe(1);
    expect(trace.map(call => [call.tool, call.source])).toEqual([
      ['get_timetable', 'port'],
      ['get_registered_subjects', 'facts']
    ]);
    const classes = context.facts('sid-1').find(fact => fact.key === 'classesThisWeek');
    expect(classes?.fetchedAt).toEqual(now());

    // The call that went to the port is answered from its new result set
    await run(set, 'get_timetable');
    expect(calls.timetable).toBe(2);
    expect(trace.at(-1)?.source).toBe('facts');
  });

  it('calls the port for different arguments, then answers the same arguments from the facts', async () => {
    const { calls, linked, tools, trace, context } = harness();
    await linked();
    const set = tools();
    const range = { from: '2026-10-19', to: '2026-10-25' };
    const next = await run(set, 'get_timetable', range);
    expect(calls.timetable).toBe(2);
    await run(set, 'get_timetable', { to: range.to, from: range.from });
    expect(calls.timetable).toBe(2);
    await run(set, 'get_registered_subjects', { semester: '2025/26/2' });
    expect(calls.subjects).toBe(2);
    expect(trace.map(call => call.source)).toEqual(['port', 'facts', 'port']);
    // A call with arguments reads no fact: the classes of this week stay those of this week
    const classes = context.facts('sid-1').find(fact => fact.key === 'classesThisWeek');
    expect(classes?.value).not.toEqual(next.rows);
  });

  it('never keeps grades or messages, but a grade call updates the completed credits', async () => {
    const { calls, linked, tools, trace, store, idle, context, now } = harness();
    await linked();
    await idle(61);
    const set = tools();
    await run(set, 'get_grades');
    await run(set, 'get_grades');
    await run(set, 'get_messages');
    await run(set, 'get_messages');
    expect(calls.grades).toBe(3);
    expect(calls.messages).toBe(2);
    expect(trace.every(call => call.source === 'port')).toBe(true);
    expect(store.result('sid-1', 'neptun', storedCallKey('get_grades', {}, now()))).toBeNull();
    expect(context.facts('sid-1').find(fact => fact.key === 'completedCredits')).toMatchObject({ value: 42 });
    expect((await context.fact('sid-1', 'completedCredits'))?.fetchedAt.getTime()).toBe(WEDNESDAY.getTime() + 61 * 60_000);
  });

  it('refreshes only the stale facts at the start of a conversation, once, and the tools then answer from them', async () => {
    const { calls, linked, tools, trace, idle, context, now } = harness();
    await linked();
    // A context whose facts are all fresh costs nothing
    expect(await context.refreshStale('sid-1')).toEqual([]);
    expect(calls).toEqual({ profile: 1, subjects: 1, timetable: 1, exams: 1, grades: 1, messages: 0 });

    await idle(16);
    // Two requests at once share one refresh
    const [first, second] = await Promise.all([context.refreshStale('sid-1'), context.refreshStale('sid-1')]);
    expect(first.map(fact => fact.key)).toEqual(['classesThisWeek', 'upcomingExams']);
    expect(second).toBe(first);
    expect(calls).toEqual({ profile: 1, subjects: 1, timetable: 2, exams: 2, grades: 1, messages: 0 });
    expect(context.facts('sid-1').find(fact => fact.key === 'upcomingExams')?.fetchedAt).toEqual(now());

    await run(tools(), 'get_exams');
    expect(calls.exams).toBe(2);
    expect(trace.map(call => call.source)).toEqual(['facts']);

    // Without a link nothing is read
    expect(await context.refreshStale('sid-2')).toEqual([]);
  });

  it('keeps the fixed failure message, keeps nothing of a failed call, and a failed refresh never rejects', async () => {
    const { calls, linked, tools, idle, failing, context, store, now } = harness();
    await linked();
    await idle(16);
    failing.timetable = true;
    const set = tools();
    const failure = run(set, 'get_timetable');
    await expect(failure).rejects.toBeInstanceOf(NeptunToolFailedError);
    await expect(failure).rejects.toThrow(/^the Neptun service could not answer this request$/u);
    await expect(failure).rejects.not.toThrow(/10\.0\.0\.7/u);
    expect(calls.timetable).toBe(2);
    // The stale fact is neither renewed nor answered from
    expect(store.fact('sid-1', 'classesThisWeek')).toBeNull();
    expect(store.result('sid-1', 'neptun', storedCallKey('get_timetable', {}, now()))).toBeNull();

    // The background refresh fails on the timetable alone and resolves; the other scopes are read,
    // and the stale facts stay listed
    const refreshed = await context.refreshStale('sid-1');
    expect(refreshed.map(fact => fact.key)).not.toContain('classesThisWeek');
    expect(context.facts('sid-1')).toHaveLength(5);
    failing.timetable = false;
    await run(set, 'get_timetable');
    expect(calls.timetable).toBe(4);
  });

  it('serves nothing from the facts once the link has ended', async () => {
    const { linked, tools, neptun, store, context } = harness();
    await linked();
    const set = tools();
    await neptun.unlink('sid-1');
    await expect(run(set, 'get_timetable')).rejects.toThrow(/link has expired/u);
    expect(tools()).toEqual({});
    expect(store.result('sid-1', 'neptun', storedCallKey('get_timetable', {}, new Date(WEDNESDAY)))).not.toBeNull();
    expect(context.facts('sid-1')).toEqual([]);
    expect(store.result('sid-1', 'neptun', storedCallKey('get_timetable', {}, new Date(WEDNESDAY)))).toBeNull();
  });
});
