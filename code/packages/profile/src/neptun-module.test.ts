import { describe, expect, it } from 'vitest';
import { createLinkStore, createNeptunSimulator, NeptunLinkExpiredError, SIMULATOR_ACCOUNTS, SIMULATOR_ONE_TIME_CODE, SIMULATOR_PASSWORD, type NeptunPort } from '@rag/neptun';
import type { Fact } from './facts.ts';
import type { LinkCredentials } from './module.ts';
import { createNeptunModule, NEPTUN_SCOPES, todayInBudapest, type EndedLink, type Scheduler } from './neptun-module.ts';

// The Neptun module over the simulator: the three login outcomes, the granted scopes, the five
// facts, the offered settings and the unlink

// Wed 14 October 2026, 10:00 in Budapest
const WEDNESDAY = new Date('2026-10-14T08:00:00Z');
const SESSION_END = new Date(WEDNESDAY.getTime() + 12 * 60 * 60_000);

function harness(start = WEDNESDAY) {
  let time = start.getTime();
  const now = () => new Date(time);
  const port = createNeptunSimulator({ now });
  const links = createLinkStore({ now });
  const module = createNeptunModule({ port, links, now });
  return { now, advance: (minutes: number) => (time += minutes * 60_000), port, links, module };
}

const password = (username: string = SIMULATOR_ACCOUNTS.plain, oneTimeCode?: string): LinkCredentials => ({
  method: 'password',
  username,
  password: SIMULATOR_PASSWORD,
  ...(oneTimeCode !== undefined && { oneTimeCode })
});

describe('Neptun module', () => {
  it('describes itself as the active module linked by password with the six scopes', () => {
    const { module } = harness();
    expect(module).toMatchObject({ id: 'neptun', name: 'Neptun', status: 'active', linkMethod: 'password' });
    expect(module.scopes).toEqual(['programme', 'subjects', 'timetable', 'exams', 'grades', 'messages']);
    expect(module.facts).toEqual({
      programme: ['currentTerm'],
      subjects: ['registeredSubjects'],
      timetable: ['classesThisWeek'],
      exams: ['upcomingExams'],
      grades: ['completedCredits']
    });
  });

  it('links the plain account at once, keeps the token in the link store under the session id and grants every scope', async () => {
    const { module, links } = harness();
    const outcome = await module.link({ sid: 'sid-1', credentials: password(), sessionExpiresAt: SESSION_END });
    expect(outcome).toEqual({ status: 'linked', scopes: NEPTUN_SCOPES, expiresAt: SESSION_END });
    expect(module.linked('sid-1')).toEqual({ scopes: NEPTUN_SCOPES, expiresAt: SESSION_END });
    expect(module.linked('sid-2')).toBeNull();
    expect(links.get('sid-1')?.neptunCode).toBe('SIM001');
    expect(links.size()).toBe(1);
  });

  it('asks for the one-time code, stops at a captcha and refuses a wrong password', async () => {
    const { module } = harness();
    const twoFactor = { sid: 'sid-1', sessionExpiresAt: SESSION_END };
    expect(await module.link({ ...twoFactor, credentials: password(SIMULATOR_ACCOUNTS.twoFactor) })).toEqual({ status: 'two_factor_required' });
    expect(module.linked('sid-1')).toBeNull();
    expect(await module.link({ ...twoFactor, credentials: password(SIMULATOR_ACCOUNTS.twoFactor, '000000') })).toEqual({ status: 'refused' });
    expect((await module.link({ ...twoFactor, credentials: password(SIMULATOR_ACCOUNTS.twoFactor, SIMULATOR_ONE_TIME_CODE) })).status).toBe('linked');

    expect(await module.link({ sid: 'sid-2', credentials: password(SIMULATOR_ACCOUNTS.captcha), sessionExpiresAt: SESSION_END })).toEqual({ status: 'captcha_required' });
    expect(await module.link({ sid: 'sid-3', credentials: { method: 'password', username: 'SIM001', password: 'wrong' }, sessionExpiresAt: SESSION_END })).toEqual({ status: 'refused' });
    expect(await module.link({ sid: 'sid-4', credentials: { method: 'key', key: 'k' }, sessionExpiresAt: SESSION_END })).toEqual({ status: 'refused' });
  });

  it('is unavailable without a port, as in live mode before the adapter exists', async () => {
    const module = createNeptunModule({ port: null, links: createLinkStore() });
    expect(await module.link({ sid: 'sid-1', credentials: password(), sessionExpiresAt: SESSION_END })).toEqual({ status: 'unavailable' });
    expect(module.linked('sid-1')).toBeNull();
    expect(module.tools('sid-1')).toEqual({});
    expect(await module.settings('sid-1')).toBeNull();
  });

  it('grants fewer scopes when asked, and attaches only their tools and facts', async () => {
    const { module } = harness();
    const outcome = await module.link({ sid: 'sid-1', credentials: password(), scopes: ['timetable', 'subjects', 'mail'], sessionExpiresAt: SESSION_END });
    expect(outcome).toMatchObject({ status: 'linked', scopes: ['subjects', 'timetable'] });
    expect(Object.keys(module.tools('sid-1')).sort()).toEqual(['get_registered_subjects', 'get_timetable']);
    expect((await module.refresh('sid-1', NEPTUN_SCOPES)).map(fact => fact.key)).toEqual(['registeredSubjects', 'classesThisWeek']);
    // The settings need the programme scope
    expect(await module.settings('sid-1')).toBeNull();
    expect(await module.link({ sid: 'sid-2', credentials: password(), scopes: ['mail'], sessionExpiresAt: SESSION_END })).toEqual({ status: 'refused' });
  });

  it('fills the five facts of Section 8.5 from the seeded student without any secret', async () => {
    const { module, links, now } = harness();
    await module.link({ sid: 'sid-1', credentials: password(), sessionExpiresAt: SESSION_END });
    const facts = await module.refresh('sid-1', NEPTUN_SCOPES);
    const byKey = Object.fromEntries(facts.map(fact => [fact.key, fact])) as Record<string, Fact>;

    expect(facts.map(fact => fact.key)).toEqual(['currentTerm', 'registeredSubjects', 'classesThisWeek', 'upcomingExams', 'completedCredits']);
    for (const fact of facts) expect(fact).toMatchObject({ source: 'neptun', fetchedAt: now() });
    expect(byKey.currentTerm!.value).toBe('2026/27/1');
    const subjects = byKey.registeredSubjects!.value as Array<Record<string, unknown>>;
    expect(subjects).toHaveLength(6);
    expect(Object.keys(subjects[0]!).sort()).toEqual(['credits', 'subjectCode', 'subjectName']);
    expect(subjects.map(subject => subject.credits).reduce((a, b) => (a as number) + (b as number), 0)).toBe(26);
    // The week of Wed 14 October has no break: all eight weekly classes
    expect(byKey.classesThisWeek!.value).toHaveLength(8);
    expect((byKey.classesThisWeek!.value as Array<{ date: string }>).every(lesson => lesson.date >= '2026-10-12' && lesson.date <= '2026-10-18')).toBe(true);
    // Every seeded occasion lies in the exam period, after today
    expect(byKey.upcomingExams!.value).toHaveLength(6);
    // The passed grades of the first two terms: 22 and 20 credits
    expect(byKey.completedCredits!.value).toBe(42);

    const serialised = JSON.stringify(facts);
    expect(serialised).not.toContain(links.get('sid-1')!.token);
    expect(serialised).not.toContain('SIM001');
    expect(serialised).not.toContain(SIMULATOR_PASSWORD);
  });

  it('leaves past exam occasions out of the upcoming ones', async () => {
    const { module } = harness(new Date('2027-01-06T08:00:00Z'));
    await module.link({ sid: 'sid-1', credentials: password(), sessionExpiresAt: new Date('2027-01-06T20:00:00Z') });
    const [exams] = await module.refresh('sid-1', ['exams']);
    expect((exams!.value as Array<{ date: string }>).map(occasion => occasion.date)).toEqual(['2027-01-07', '2027-01-12', '2027-01-14']);
    expect(todayInBudapest(new Date('2026-10-14T23:30:00Z'))).toBe('2026-10-15');
  });

  it('offers the programme, the specialisation, the semester and the term for the settings', async () => {
    const { module } = harness();
    expect(await module.settings('sid-1')).toBeNull();
    await module.link({ sid: 'sid-1', credentials: password(), sessionExpiresAt: SESSION_END });
    expect(await module.settings('sid-1')).toEqual({
      programme: 'Mérnökinformatikus BSc (nappali, F tanterv)',
      specialisation: null,
      semester: 3,
      currentTerm: '2026/27/1'
    });
  });

  it('logs out at unlink, after which nothing answers, and ends with the assistant session', async () => {
    const { module, links, port, advance } = harness();
    await module.link({ sid: 'sid-1', credentials: password(), sessionExpiresAt: SESSION_END });
    const link = links.get('sid-1')!;
    await module.unlink('sid-1');

    expect(module.linked('sid-1')).toBeNull();
    expect(links.size()).toBe(0);
    expect(module.tools('sid-1')).toEqual({});
    await expect(module.refresh('sid-1', ['programme'])).rejects.toBeInstanceOf(NeptunLinkExpiredError);
    await expect(port.getProfile(link)).rejects.toBeInstanceOf(NeptunLinkExpiredError);
    // Unlinking twice is harmless
    await module.unlink('sid-1');

    await module.link({ sid: 'sid-2', credentials: password(), sessionExpiresAt: new Date(WEDNESDAY.getTime() + 10 * 60_000) });
    advance(11);
    expect(module.linked('sid-2')).toBeNull();
    await expect(module.refresh('sid-2', ['programme'])).rejects.toBeInstanceOf(NeptunLinkExpiredError);
  });

  it('drops the link before the port is told, so a failing Neptun logout leaves nothing linked', async () => {
    const now = () => WEDNESDAY;
    const simulator = createNeptunSimulator({ now });
    const port = new Proxy(simulator, {
      get: (target, key, receiver) =>
        key === 'logout'
          ? async () => {
              throw new Error('Neptun did not answer');
            }
          : (Reflect.get(target, key, receiver) as unknown)
    });
    const links = createLinkStore({ now });
    const module = createNeptunModule({ port, links, now });
    await module.link({ sid: 'sid-1', credentials: password(), sessionExpiresAt: SESSION_END });
    await expect(module.unlink('sid-1')).rejects.toThrow('Neptun did not answer');
    expect(module.linked('sid-1')).toBeNull();
    expect(links.size()).toBe(0);
    expect(module.tools('sid-1')).toEqual({});
  });

  it('renews the token through the link store during a long session', async () => {
    const { module, links, advance } = harness();
    await module.link({ sid: 'sid-1', credentials: password(), sessionExpiresAt: SESSION_END });
    const first = links.get('sid-1')!.token;
    advance(14);
    const [term] = await module.refresh('sid-1', ['programme']);
    expect(term?.value).toBe('2026/27/1');
    expect(links.get('sid-1')!.token).not.toBe(first);
  });

  it('replaces an earlier link of the same session', async () => {
    const { module, links, port } = harness();
    await module.link({ sid: 'sid-1', credentials: password(), sessionExpiresAt: SESSION_END });
    const first = links.get('sid-1')!;
    await module.link({ sid: 'sid-1', credentials: password(SIMULATOR_ACCOUNTS.twoFactor, SIMULATOR_ONE_TIME_CODE), scopes: ['programme'], sessionExpiresAt: SESSION_END });
    expect(links.get('sid-1')!.neptunCode).toBe('SIM2FA');
    expect(module.linked('sid-1')?.scopes).toEqual(['programme']);
    await expect(port.getProfile(first)).rejects.toBeInstanceOf(NeptunLinkExpiredError);
  });
});

// A scheduler on the test clock: a callback runs when the clock passes its time
function manualScheduler(now: () => Date) {
  const pending: Array<{ at: number; callback: () => void; cancelled: boolean }> = [];
  const schedule: Scheduler = (callback, delayMs) => {
    const entry = { at: now().getTime() + delayMs, callback, cancelled: false };
    pending.push(entry);
    return () => {
      entry.cancelled = true;
    };
  };
  // Runs every callback that is due, in time order, letting each renewal settle
  const due = async () => {
    for (;;) {
      const next = pending.filter(entry => !entry.cancelled && entry.at <= now().getTime()).sort((a, b) => a.at - b.at)[0];
      if (!next) return;
      next.cancelled = true;
      next.callback();
      for (let i = 0; i < 5; i += 1) await Promise.resolve();
    }
  };
  const active = () => pending.filter(entry => !entry.cancelled).length;
  return { schedule, due, active };
}

const callOptions = { toolCallId: 'c1', messages: [] } as never;

describe('token renewal and the end of a link (Section 8.2, step 5)', () => {
  function renewing(options: { keepAlive?: boolean; refuseRenewal?: () => boolean; sessionEnd?: Date } = {}) {
    let time = WEDNESDAY.getTime();
    const now = () => new Date(time);
    const simulator = createNeptunSimulator({ now });
    let renewals = 0;
    const port: NeptunPort = {
      ...simulator,
      renew: async link => {
        renewals += 1;
        if (options.refuseRenewal?.()) throw new NeptunLinkExpiredError();
        return simulator.renew(link);
      }
    };
    const links = createLinkStore({ now });
    const scheduler = manualScheduler(now);
    const ended: EndedLink[] = [];
    const module = createNeptunModule({ port, links, now, keepAlive: options.keepAlive ?? false, schedule: scheduler.schedule, onEnded: link => ended.push(link) });
    const linkIt = () => module.link({ sid: 'sid-1', userId: 'u1', credentials: password(), sessionExpiresAt: options.sessionEnd ?? SESSION_END });
    // Time passes in steps of a minute, and the keep-alive renewals that fall due run
    const pass = async (minutes: number) => {
      for (let left = minutes; left > 0; left -= 1) {
        time += 60_000;
        await scheduler.due();
      }
    };
    return { module, links, scheduler, ended, linkIt, pass, renewals: () => renewals };
  }

  it('renews a token close to expiry before a tool call, so the call is answered', async () => {
    const { module, links, linkIt, pass, renewals } = renewing();
    await linkIt();
    const first = links.get('sid-1')!.token;
    await pass(14);
    const result = (await module.tools('sid-1').get_profile!.execute!({}, callOptions)) as { rows: unknown[] };
    expect(result.rows).toHaveLength(1);
    expect(renewals()).toBe(1);
    expect(links.get('sid-1')!.token).not.toBe(first);
    expect(module.linked('sid-1')).not.toBeNull();
  });

  it('ends the link with the fixed message when Neptun refuses the renewal, and reports the end', async () => {
    const { module, links, linkIt, pass, ended } = renewing({ refuseRenewal: () => true });
    await linkIt();
    const tools = module.tools('sid-1');
    await pass(14);
    const error = await tools.get_timetable!.execute!({}, callOptions).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(NeptunLinkExpiredError);
    expect((error as Error).message).toBe('the Neptun link has expired; link the account again on the profile page');
    expect(module.linked('sid-1')).toBeNull();
    expect(module.linkedFor('u1')).toBe(false);
    expect(links.size()).toBe(0);
    expect(ended).toEqual([{ sid: 'sid-1', userId: 'u1' }]);
  });

  it('without keep-alive an idle link ends with its token, and the end is reported once', async () => {
    const { module, linkIt, pass, ended, scheduler } = renewing();
    await linkIt();
    expect(scheduler.active()).toBe(0);
    expect(module.linkedFor('u1')).toBe(true);
    expect(module.linkedFor('u2')).toBe(false);
    await pass(16);
    expect(module.linkedFor('u1')).toBe(false);
    expect(module.linked('sid-1')).toBeNull();
    expect(ended).toEqual([{ sid: 'sid-1', userId: 'u1' }]);
  });

  it('with keep-alive an idle link lives as long as the assistant session, then ends with it', async () => {
    const sessionEnd = new Date(WEDNESDAY.getTime() + 3 * 60 * 60_000);
    const { module, linkIt, pass, ended, renewals, scheduler } = renewing({ keepAlive: true, sessionEnd });
    await linkIt();
    // Three idle hours: the token is renewed shortly before each of its 15-minute lifetimes ends
    await pass(179);
    expect(module.linked('sid-1')).not.toBeNull();
    expect(renewals()).toBeGreaterThanOrEqual(11);
    expect(scheduler.active()).toBe(1);
    const result = (await module.tools('sid-1').get_exams!.execute!({}, callOptions)) as { rows: unknown[] };
    expect(result.rows.length).toBeGreaterThan(0);
    expect(ended).toEqual([]);
    // The session's end caps the link, and the end is reported without waiting for a request
    await pass(2);
    expect(ended).toEqual([{ sid: 'sid-1', userId: 'u1' }]);
    expect(module.linked('sid-1')).toBeNull();
    expect(scheduler.active()).toBe(0);
  });

  it('with keep-alive a refused renewal ends the idle link and reports it', async () => {
    let refuse = false;
    const { module, linkIt, pass, ended, scheduler } = renewing({ keepAlive: true, refuseRenewal: () => refuse });
    await linkIt();
    await pass(20);
    expect(module.linked('sid-1')).not.toBeNull();
    refuse = true;
    await pass(15);
    expect(module.linked('sid-1')).toBeNull();
    expect(ended).toEqual([{ sid: 'sid-1', userId: 'u1' }]);
    expect(scheduler.active()).toBe(0);
  });

  it('cancels the keep-alive renewal at unlink, without reporting an end', async () => {
    const { module, linkIt, ended, scheduler } = renewing({ keepAlive: true });
    await linkIt();
    expect(scheduler.active()).toBe(1);
    await module.unlink('sid-1');
    expect(scheduler.active()).toBe(0);
    expect(ended).toEqual([]);
  });
});
