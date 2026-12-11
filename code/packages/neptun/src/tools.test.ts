import { describe, expect, it } from 'vitest';
import { applyDeadlineRule, htmlToText, matchesDeadlineRule, MAX_MESSAGE_SENTENCES, MESSAGE_WINDOW, sentences } from './deadline.ts';
import { NeptunLinkExpiredError, NeptunToolFailedError, type NeptunLink, type NeptunPort } from './port.ts';
import { createLinkStore, linkSecrets } from './session.ts';
import { createNeptunSimulator } from './simulator/simulator.ts';
import { SIMULATOR_ACCOUNTS, SIMULATOR_PASSWORD } from './simulator/seed.ts';
import type { GradeResult, MessageResult } from './schemas.ts';
import { createNeptunTools, gradeTotals, hasRows, messagesRead, NEPTUN_TOOL_NAMES, toolCallKey, type GradeTotals, type MessagesRead, type NeptunFactSource, type NeptunToolCall } from './tools.ts';

const WEDNESDAY = new Date('2026-10-14T08:00:00Z');
const options = { toolCallId: 'c1', messages: [] } as never;

async function simulatorLink(now = () => WEDNESDAY) {
  const port = createNeptunSimulator({ now });
  const outcome = await port.authenticate({ neptunCode: SIMULATOR_ACCOUNTS.plain, password: SIMULATOR_PASSWORD });
  if (outcome.status !== 'linked') throw new Error('not linked');
  return { port, link: outcome.link };
}

describe('Neptun tools', () => {
  it('defines the six read-only tools of Section 8.1 and nothing else', async () => {
    const { port, link } = await simulatorLink();
    const tools = createNeptunTools(port, () => link);
    expect(Object.keys(tools).sort()).toEqual([...NEPTUN_TOOL_NAMES].sort());
    for (const definition of Object.values(tools)) expect(definition.description).toMatch(/Read-only/);
  });

  it('answers through the port with the rows of the result schema and reports the count', async () => {
    const { port, link } = await simulatorLink();
    const counted: Array<[string, number]> = [];
    const tools = createNeptunTools(port, () => link, { onRows: (tool, count) => counted.push([tool, count]) });

    const result = (await tools.get_grades!.execute!({ semester: '2025/26/1' }, options)) as { rows: unknown[] };
    expect(result.rows).toHaveLength(4);
    expect(hasRows(result)).toBe(true);
    expect(counted).toEqual([['get_grades', 4]]);
  });

  it('says what a messages result covers: the inbox window and the messages with a date in it', async () => {
    const { port, link } = await simulatorLink();
    const tools = createNeptunTools(port, () => link);
    const result = (await tools.get_messages!.execute!({}, options)) as { rows: MessageResult[]; read: MessagesRead };
    expect(result.rows).toHaveLength(3);
    expect(result.rows.every(row => Array.isArray(row.sentences) && row.sentences.length <= MAX_MESSAGE_SENTENCES)).toBe(true);
    expect(result.read).toEqual({ latestMessages: MESSAGE_WINDOW, withDateOrDeadline: 3 });
    expect(hasRows(result)).toBe(true);
    // The description tells the model what the counts mean and what to do when no row fits
    expect(tools.get_messages!.description).toMatch(/latestMessages/);
    expect(tools.get_messages!.description).toMatch(/withDateOrDeadline/);
    expect(tools.get_messages!.description).toMatch(/When no returned message is about what was asked, say so/);
    // No message in the window: the counts still say what was read
    expect(messagesRead([])).toEqual({ latestMessages: MESSAGE_WINDOW, withDateOrDeadline: 0 });
  });

  it('gives the sums of a grades result with its rows, so that no row has to be added by the model', async () => {
    const { port, link } = await simulatorLink();
    const result = (await createNeptunTools(port, () => link).get_grades!.execute!({}, options)) as { rows: GradeResult[]; totals: GradeTotals };
    const passed = result.rows.filter(row => row.passed === true);
    expect(passed.length).toBeGreaterThan(0);
    expect(result.totals.passedCredits).toBe(passed.reduce((sum, row) => sum + row.credits, 0));
    expect(result.totals.passedCreditsByTerm.reduce((sum, term) => sum + term.credits, 0)).toBe(result.totals.passedCredits);
    expect(result.totals.passedCreditsByTerm.map(term => term.semester)).toEqual([...new Set(passed.map(row => row.semester))].sort());
    expect(result.totals.repeated.map(row => row.subjectCode)).toEqual(result.rows.filter(row => row.attempt > 1).map(row => row.subjectCode));
  });

  it('sums the passed rows per term and names the rows of a later attempt', () => {
    const row = (subjectCode: string, semester: string, credits: number, passed: boolean | null, attempt = 1): GradeResult => ({
      subjectCode,
      subjectName: subjectCode,
      semester,
      credits,
      grade: passed ? 4 : null,
      gradeName: null,
      passed,
      attempt
    });
    const totals = gradeTotals([row('A', '2025/26/2', 4, true), row('B', '2025/26/1', 5, true), row('C', '2025/26/1', 1, true), row('D', '2025/26/2', 6, false), row('E', '2026/27/1', 15, null), row('D', '2026/27/1', 6, null, 2)]);
    expect(totals).toEqual({
      passedCredits: 10,
      passedCreditsByTerm: [
        { semester: '2025/26/1', credits: 6 },
        { semester: '2025/26/2', credits: 4 }
      ],
      repeated: [{ subjectCode: 'D', subjectName: 'D', semester: '2026/27/1', attempt: 2 }]
    });
  });

  it('drops every field the result schema does not name, whatever the port returns', async () => {
    const { port, link } = await simulatorLink();
    const leaky: NeptunPort = {
      ...port,
      getExams: async current => (await port.getExams(current)).map(exam => ({ ...exam, examiner: 'Dr. Példa Péter', neptunCode: current.neptunCode, token: current.token }))
    };
    const result = (await createNeptunTools(leaky, () => link).get_exams!.execute!({}, options)) as { rows: Array<Record<string, unknown>> };
    expect(Object.keys(result.rows[0]!).sort()).toEqual(['date', 'registered', 'room', 'subjectCode', 'subjectName', 'time']);
    expect(JSON.stringify(result)).not.toContain(link.token);
  });

  it('fails a call without a live link instead of answering', async () => {
    const { port } = await simulatorLink();
    const tools = createNeptunTools(port, () => null);
    await expect(tools.get_profile!.execute!({}, options)).rejects.toBeInstanceOf(NeptunLinkExpiredError);
  });

  it('counts an empty result as no rows', () => {
    expect(hasRows({ rows: [] })).toBe(false);
    expect(hasRows({ rows: [{}] })).toBe(true);
    expect(hasRows(null)).toBe(false);
    expect(hasRows('rows')).toBe(false);
  });
});

// A fact source over a map, keeping what the tools hand it, as the profile context does
function mapFacts(fresh = true) {
  const kept = new Map<string, readonly unknown[]>();
  const source: NeptunFactSource = {
    read: (tool, args) => (fresh ? (kept.get(toolCallKey(tool, args)) ?? null) : null),
    write: (tool, args, rows) => void kept.set(toolCallKey(tool, args), rows)
  };
  return { kept, source };
}

function countingPort(port: NeptunPort) {
  const calls: string[] = [];
  const counted: NeptunPort = {
    ...port,
    getTimetable: (link, args) => (calls.push('get_timetable'), port.getTimetable(link, args)),
    getExams: link => (calls.push('get_exams'), port.getExams(link))
  };
  return { calls, port: counted };
}

describe('Neptun tools with a fact source', () => {
  it('answers a call the fact source holds without a port call, and the trace names the facts', async () => {
    const { port: simulator, link } = await simulatorLink();
    const { calls, port } = countingPort(simulator);
    const { source } = mapFacts();
    const trace: NeptunToolCall[] = [];
    const sources: string[] = [];
    const tools = createNeptunTools(port, () => link, { facts: source, onCall: call => trace.push(call), onRows: (_tool, _count, from) => sources.push(from) });

    const first = (await tools.get_timetable!.execute!({}, options)) as { rows: unknown[] };
    const second = (await tools.get_timetable!.execute!({ from: undefined }, options)) as { rows: unknown[] };
    expect(second).toEqual(first);
    expect(calls).toEqual(['get_timetable']);
    expect(trace).toEqual([
      { tool: 'get_timetable', source: 'port', rows: first.rows.length },
      { tool: 'get_timetable', source: 'facts', rows: first.rows.length }
    ]);
    expect(sources).toEqual(['port', 'facts']);
  });

  it('calls the port when the stored rows are stale or the arguments differ', async () => {
    const { port: simulator, link } = await simulatorLink();
    const { calls, port } = countingPort(simulator);
    const stale = mapFacts(false);
    const tools = createNeptunTools(port, () => link, { facts: stale.source });
    await tools.get_exams!.execute!({}, options);
    await tools.get_exams!.execute!({}, options);
    expect(calls).toEqual(['get_exams', 'get_exams']);
    expect(stale.kept.has('get_exams{}')).toBe(true);

    const fresh = mapFacts();
    const other = createNeptunTools(port, () => link, { facts: fresh.source });
    await other.get_timetable!.execute!({ from: '2026-10-12', to: '2026-10-18' }, options);
    await other.get_timetable!.execute!({ from: '2026-10-19', to: '2026-10-25' }, options);
    await other.get_timetable!.execute!({ to: '2026-10-25', from: '2026-10-19' }, options);
    expect(calls.filter(name => name === 'get_timetable')).toHaveLength(2);
    expect([...fresh.kept.keys()]).toEqual(['get_timetable{"from":"2026-10-12","to":"2026-10-18"}', 'get_timetable{"from":"2026-10-19","to":"2026-10-25"}']);
  });

  it('hands the fact source only the minimised rows, and parses stored rows again', async () => {
    const { port, link } = await simulatorLink();
    const leaky: NeptunPort = {
      ...port,
      getExams: async current => (await port.getExams(current)).map(exam => ({ ...exam, examiner: 'Dr. Példa Péter', token: current.token }))
    };
    const { kept, source } = mapFacts();
    await createNeptunTools(leaky, () => link, { facts: source }).get_exams!.execute!({}, options);
    expect(JSON.stringify([...kept.values()])).not.toMatch(/examiner|Példa/u);
    expect(JSON.stringify([...kept.values()])).not.toContain(link.token);

    kept.set('get_exams{}', [{ subjectCode: 'X', examiner: 'Dr. Példa Péter', token: link.token }]);
    const result = (await createNeptunTools(port, () => link, { facts: source }).get_exams!.execute!({}, options)) as { rows: unknown[] };
    // A stored row that no longer parses is no stored row: the port answers
    expect(JSON.stringify(result)).not.toMatch(/Példa/u);
    expect(result.rows.length).toBeGreaterThan(1);
  });

  it('keeps the fixed failure message and stores nothing when the port fails; a failing fact source costs a port call only', async () => {
    const { port, link } = await simulatorLink();
    const failing: NeptunPort = { ...port, getTimetable: () => Promise.reject(new Error('connect ECONNREFUSED 10.0.0.7:443')) };
    const { kept, source } = mapFacts();
    const call = createNeptunTools(failing, () => link, { facts: source }).get_timetable!.execute!({}, options);
    await expect(call).rejects.toBeInstanceOf(NeptunToolFailedError);
    await expect(call).rejects.toThrow(/^the Neptun service could not answer this request$/u);
    expect(kept.size).toBe(0);

    const broken: NeptunFactSource = {
      read: () => {
        throw new Error('store gone');
      },
      write: () => {
        throw new Error('store gone');
      }
    };
    const result = (await createNeptunTools(port, () => link, { facts: broken }).get_profile!.execute!({}, options)) as { rows: unknown[] };
    expect(result.rows).toHaveLength(1);
  });

  it('serves nothing from the facts without a live link', async () => {
    const { port, link } = await simulatorLink();
    const { source } = mapFacts();
    await createNeptunTools(port, () => link, { facts: source }).get_profile!.execute!({}, options);
    await expect(createNeptunTools(port, () => null, { facts: source }).get_profile!.execute!({}, options)).rejects.toBeInstanceOf(NeptunLinkExpiredError);
  });
});

describe('deadline rule', () => {
  it('matches the date forms of the stated list and the deadline expressions', () => {
    for (const text of [
      'A jelentkezési határidő: 2026.10.30.',
      'Leadás: 2026. 11. 5.',
      'Due 2026-11-05.',
      'A dolgozatot október 26-án írjuk.',
      'Registration opens on December 1, 2026.',
      'Submit by 1 December.',
      'Beadás 30/11/2026-ig.',
      'A pótlás határideje a hét vége.',
      'Legkésőbb pénteken jelezze.',
      'The deadline is Friday.'
    ]) {
      expect(matchesDeadlineRule(text), text).toBe(true);
    }
  });

  it('misses what the rule states it misses, and leaves unrelated text alone', () => {
    // The stated miss of Appendix A.3: a weekday and a time, no date and no listed expression
    expect(matchesDeadlineRule('A feltöltés vasárnap éjfélig lehetséges.')).toBe(false);
    expect(matchesDeadlineRule('A könyvtár hétfőtől péntekig 8 és 20 óra között tart nyitva.')).toBe(false);
    expect(matchesDeadlineRule('Megjelent a kari hírlevél októberi száma.')).toBe(false);
  });

  it('extracts the sentence that carries the date from an HTML body', () => {
    const body = '<p>Kedves Hallgatók!</p><p>Az első zárthelyi dolgozatot 2026. október 26-án 8:00-kor írjuk. Számológép&nbsp;használható.</p>';
    expect(htmlToText(body)).toBe('Kedves Hallgatók!\nAz első zárthelyi dolgozatot 2026. október 26-án 8:00-kor írjuk. Számológép használható.');
    expect(sentences(htmlToText(body))).toEqual(['Kedves Hallgatók!', 'Az első zárthelyi dolgozatot 2026. október 26-án 8:00-kor írjuk.', 'Számológép használható.']);
    expect(applyDeadlineRule('ZH', body)).toEqual({ matched: true, sentences: ['Az első zárthelyi dolgozatot 2026. október 26-án 8:00-kor írjuk.'] });
    expect(applyDeadlineRule('Határidő módosítás', '<p>Részletek a honlapon.</p>')).toEqual({ matched: true, sentences: [] });
    expect(applyDeadlineRule('Hírlevél', '<p>Új szám.</p>')).toEqual({ matched: false, sentences: [] });
  });

  it('keeps every sentence that carries a date, in the order of the body, up to the cap', () => {
    // The sentence that answers a question need not be the first dated one of its message
    const body = [
      '<p>Kedves Hallgatók!</p>',
      '<p>A szorgalmi időszak 2026. december 12-én ér véget. A vizsgaidőszak 2026. december 14-én kezdődik.</p>',
      '<p>A vizsgajelentkezés 2026. december 7-én 8:00-kor nyílik. Részletek a honlapon.</p>',
      '<p>A pótlási hét utolsó napja 2026. december 19.</p>'
    ].join('');
    expect(MAX_MESSAGE_SENTENCES).toBe(3);
    expect(applyDeadlineRule('Tájékoztató a félév végéről', body)).toEqual({
      matched: true,
      sentences: ['A szorgalmi időszak 2026. december 12-én ér véget.', 'A vizsgaidőszak 2026. december 14-én kezdődik.', 'A vizsgajelentkezés 2026. december 7-én 8:00-kor nyílik.']
    });
  });
});

describe('link store', () => {
  it('keeps a link under the session id until the token or the session ends', async () => {
    let time = WEDNESDAY.getTime();
    const now = () => new Date(time);
    const { link } = await simulatorLink(now);
    const store = createLinkStore({ now });

    store.put('sid-1', link, new Date(time + 10 * 60_000));
    expect(store.get('sid-1')).toBe(link);
    expect(store.get('sid-2')).toBeNull();
    expect(store.size()).toBe(1);

    // The assistant session ends before the 15-minute token: the session caps the link
    time += 11 * 60_000;
    expect(store.get('sid-1')).toBeNull();
    expect(store.size()).toBe(0);
  });

  it('renews a token close to expiry and ends the link when the renewal is refused', async () => {
    let time = WEDNESDAY.getTime();
    const now = () => new Date(time);
    const { port, link } = await simulatorLink(now);
    const store = createLinkStore({ now });
    store.put('sid-1', link, new Date(time + 12 * 60 * 60_000));

    expect(await store.fresh('sid-1', port)).toBe(link);
    time += 14 * 60_000;
    const renewed = await store.fresh('sid-1', port);
    expect(renewed).not.toBeNull();
    expect(renewed!.token).not.toBe(link.token);
    expect(store.get('sid-1')).toBe(renewed);

    const refusing: NeptunPort = { ...port, renew: async () => Promise.reject(new NeptunLinkExpiredError()) };
    time += 14 * 60_000;
    expect(await store.fresh('sid-1', refusing)).toBeNull();
    expect(store.size()).toBe(0);
  });

  it('names the token, the cookies and the Neptun code as the secrets of a link', () => {
    const link: NeptunLink = { token: 't', neptunCode: 'SIM001', expiresAt: WEDNESDAY, cookies: ['c=1'] };
    expect(linkSecrets(link)).toEqual({ tokens: ['t', 'c=1'], identifiers: ['SIM001'] });
    expect(linkSecrets(null)).toEqual({ tokens: [], identifiers: [] });
  });

describe('tool failures', () => {
  it('replaces the error text of the server with a fixed failure and keeps the cause', async () => {
    const link = { token: 't' } as unknown as NeptunLink;
    const failing = { mode: 'live', getGrades: async () => Promise.reject(new Error('connect ECONNREFUSED neptun.uni-obuda.hu:443')) } as unknown as NeptunPort;
    const tools = createNeptunTools(failing, () => link);
    const error = await tools.get_grades!.execute!({}, options).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(NeptunToolFailedError);
    expect((error as Error).message).not.toContain('ECONNREFUSED');
    expect(((error as Error).cause as Error).message).toContain('ECONNREFUSED');
  });

  it('passes the expired link through unchanged', async () => {
    const link = { token: 't' } as unknown as NeptunLink;
    const expired = { mode: 'live', getProfile: async () => Promise.reject(new NeptunLinkExpiredError()) } as unknown as NeptunPort;
    await expect(createNeptunTools(expired, () => link).get_profile!.execute!({}, options)).rejects.toBeInstanceOf(NeptunLinkExpiredError);
  });
});
});

describe('token renewal before a call (Section 8.2, step 5)', () => {
  it('takes the link of each call from an asynchronous provider, and ends the call with the fixed message without one', async () => {
    let time = WEDNESDAY.getTime();
    const now = () => new Date(time);
    const { port, link } = await simulatorLink(now);
    const store = createLinkStore({ now });
    store.put('sid-1', link, new Date(time + 12 * 60 * 60_000));
    const tools = createNeptunTools(port, () => store.fresh('sid-1', port));

    // Idle for 14 of the token's 15 minutes: the call renews the token first and is answered
    time += 14 * 60_000;
    expect(((await tools.get_profile!.execute!({}, options)) as { rows: unknown[] }).rows).toHaveLength(1);
    expect(store.get('sid-1')!.token).not.toBe(link.token);

    // A renewal Neptun refuses ends the link; the model sees only the fixed message
    const refusing: NeptunPort = { ...port, renew: async () => Promise.reject(new Error('401 from GetNewTokens at 10.0.0.5')) };
    const ended = createNeptunTools(refusing, () => store.fresh('sid-1', refusing));
    time += 14 * 60_000;
    const error = await ended.get_profile!.execute!({}, options).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(NeptunLinkExpiredError);
    expect((error as Error).message).toBe('the Neptun link has expired; link the account again on the profile page');
    expect(store.size()).toBe(0);

    // A provider that fails counts as no link
    const broken = createNeptunTools(port, () => Promise.reject(new Error('store failure')));
    await expect(broken.get_profile!.execute!({}, options)).rejects.toBeInstanceOf(NeptunLinkExpiredError);
  });

  it('shares one renewal between concurrent calls, since the port invalidates the old token', async () => {
    let time = WEDNESDAY.getTime();
    const now = () => new Date(time);
    const { port, link } = await simulatorLink(now);
    let renewals = 0;
    const counting: NeptunPort = { ...port, renew: async current => (renewals++, port.renew(current)) };
    const store = createLinkStore({ now });
    store.put('sid-1', link, new Date(time + 12 * 60 * 60_000));
    time += 14 * 60_000;
    const [a, b, c] = await Promise.all([store.fresh('sid-1', counting), store.fresh('sid-1', counting), store.fresh('sid-1', counting)]);
    expect(renewals).toBe(1);
    expect(a).not.toBeNull();
    expect(b).toBe(a);
    expect(c).toBe(a);
    expect(store.get('sid-1')).toBe(a);
  });

  it('does not bring back a link removed while its renewal ran', async () => {
    let time = WEDNESDAY.getTime();
    const now = () => new Date(time);
    const { port, link } = await simulatorLink(now);
    const store = createLinkStore({ now });
    store.put('sid-1', link, new Date(time + 12 * 60 * 60_000));
    time += 14 * 60_000;
    const renewal = store.fresh('sid-1', port);
    store.remove('sid-1');
    expect(await renewal).toBeNull();
    expect(store.size()).toBe(0);
  });
});
