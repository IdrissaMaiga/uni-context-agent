import { describe, expect, it } from 'vitest';
import { NeptunLinkExpiredError, type NeptunLink } from '../port.ts';
import { ExamResultSchema, GradeResultSchema, LessonResultSchema, MessageResultSchema, ProfileResultSchema, RegisteredSubjectResultSchema } from '../schemas.ts';
import { createNeptunLiveAdapter, termLabel, termOfDate, tokenExpiry } from './adapter.ts';
import * as fx from './fixtures.ts';
import { mergeCookies, NeptunHttpError, OBUDA_BASE_URL } from './http.ts';

// Thu 22 October 2026, 10:00 in Budapest: the week of Mon 19 to Sun 25 October, the term 2026/27/1
const THURSDAY = new Date('2026-10-22T08:00:00Z');

interface Recorded {
  method: string;
  path: string;
  query: URLSearchParams;
  headers: Record<string, string>;
  body: unknown;
}

// A student web made of the fixtures: every request is recorded, and a route may be overridden
function studentWeb(overrides: Record<string, (request: Recorded) => Response | Promise<Response>> = {}) {
  const requests: Recorded[] = [];
  const json = (body: unknown, status = 200, setCookies: string[] = []) => {
    const headers = new Headers({ 'content-type': 'application/json' });
    for (const cookie of setCookies) headers.append('set-cookie', cookie);
    return new Response(JSON.stringify(body), { status, headers });
  };
  const routes: Record<string, (request: Recorded) => Response | Promise<Response>> = {
    'POST Account/Authenticate': request => {
      const body = request.body as { userName: string; password: string; token?: string };
      if (body.password !== fx.PASSWORD) return json(fx.login.badPassword, 400);
      if (body.userName === 'twofactor') {
        if (body.token === undefined) return json(fx.login.twoFactorChallenge, 202, [`${fx.LOGIN_COOKIE}; Path=/; HttpOnly`]);
        return body.token === fx.ONE_TIME_CODE ? json(fx.login.success, 200) : json(fx.login.twoFactorChallenge, 202);
      }
      if (body.userName === 'captcha') return json(fx.login.captcha, 202);
      return json(fx.login.success, 200, [`${fx.LOGIN_COOKIE}; Path=/; HttpOnly; Secure`, 'TS01=abc; Path=/']);
    },
    'POST Account/GetNewTokens': request => (request.headers.cookie?.includes(fx.LOGIN_COOKIE) ? json(fx.login.renewed) : new Response('', { status: 401 })),
    'POST account/logout': () => json({ data: null, notification: [] }),
    'GET MyTrainings': () => json(fx.trainings),
    'GET dashboard/actualterm': () => json(fx.actualTerm),
    'GET Specialization/GetSpecializationListData': () => json(fx.specialisations),
    'GET TakenSubjects/Terms': () => json(fx.takenSubjectTerms),
    'GET TakenSubjects': request => json(fx.takenSubjectsByTerm[request.query.get('request.termId') ?? ''] ?? { data: [] }),
    'GET SubjectCourse/GetSubjectDetails': request => {
      const details = fx.subjectDetailsById[request.query.get('subjectId') ?? ''];
      return details ? json(details) : new Response('', { status: 500 });
    },
    'GET Exam/GetTerms': () => json(fx.examTerms),
    'GET ExamRegistration/GetExamSubjects': () => json(fx.examSubjects),
    'GET ExamRegistration/GetExamsList': () => json(fx.examOccasions),
    'GET ExamRegisteredExams/GetRegisteredExamsList': () => json(fx.registeredExams),
    'GET RegisteredCourses/GetTerms': () => json(fx.courseTerms),
    'GET RegisteredCourses/GetRegisteredCourses': () => json(fx.registeredCourses),
    'GET SubjectCourse/GetCourseTimetableDetails': request => json(fx.classInstancesByCourse[request.query.get('courseId') ?? ''] ?? { data: [] }),
    'GET Message/GetReceivedMessages': () => json(fx.inbox),
    ...overrides
  };
  const fetchImpl = async (input: string, init: RequestInit): Promise<Response> => {
    const url = new URL(input);
    const path = url.pathname.replace('/ujhallgato/api/', '');
    const headers = Object.fromEntries(Object.entries((init.headers ?? {}) as Record<string, string>).map(([name, value]) => [name.toLowerCase(), value]));
    const request: Recorded = { method: init.method ?? 'GET', path, query: url.searchParams, headers, body: init.body ? JSON.parse(String(init.body)) : undefined };
    requests.push(request);
    // The token of a linked session is required on every read
    if (path !== 'Account/Authenticate' && headers.authorization !== `Bearer ${fx.TOKEN}` && headers.authorization !== `Bearer ${fx.RENEWED_TOKEN}`) return new Response('', { status: 401 });
    const posts = /^Messages\/([^/]+)\/Posts$/u.exec(path);
    if (posts) return json(fx.postsByMessage[decodeURIComponent(posts[1]!)] ?? { data: { posts: [] } });
    const route = routes[`${request.method} ${path}`];
    return route ? route(request) : new Response('', { status: 404 });
  };
  return { requests, fetch: fetchImpl, json };
}

function adapter(web = studentWeb(), options: { now?: () => Date } = {}) {
  return createNeptunLiveAdapter({ fetch: web.fetch, now: options.now ?? (() => THURSDAY), concurrency: 2 });
}

async function linked(web = studentWeb()) {
  const port = adapter(web);
  const outcome = await port.authenticate({ neptunCode: fx.NEPTUN_CODE, password: fx.PASSWORD });
  if (outcome.status !== 'linked') throw new Error(`not linked: ${outcome.status}`);
  return { port, link: outcome.link, web };
}

describe('live adapter login contract', () => {
  it('posts the credentials as the official client does and keeps the token and the login cookies', async () => {
    const web = studentWeb();
    const { link } = await linked(web);
    const request = web.requests[0]!;
    expect(request.path).toBe('Account/Authenticate');
    expect(request.body).toEqual({ userName: fx.NEPTUN_CODE, password: fx.PASSWORD, lcid: 1038 });
    expect(request.headers.authorization).toBeUndefined();
    expect(link.token).toBe(fx.TOKEN);
    expect(link.neptunCode).toBe('ABC123');
    expect(link.expiresAt.getTime() - THURSDAY.getTime()).toBe(15 * 60_000);
    expect(link.cookies).toEqual([fx.LOGIN_COOKIE, 'TS01=abc']);
    expect(JSON.stringify(link)).not.toContain(fx.PASSWORD);
  });

  it('refuses a wrong password (HTTP 400) and a captcha demand stops the link', async () => {
    const port = adapter();
    expect(await port.authenticate({ neptunCode: fx.NEPTUN_CODE, password: 'wrong' })).toEqual({ status: 'refused' });
    expect(await port.authenticate({ neptunCode: 'captcha', password: fx.PASSWORD })).toEqual({ status: 'captcha_required' });
  });

  it('answers the 202 challenge with two_factor_required and posts the code in the token field', async () => {
    const web = studentWeb();
    const port = adapter(web);
    expect(await port.authenticate({ neptunCode: 'twofactor', password: fx.PASSWORD })).toEqual({ status: 'two_factor_required' });
    const outcome = await port.authenticate({ neptunCode: 'twofactor', password: fx.PASSWORD, oneTimeCode: fx.ONE_TIME_CODE });
    expect(outcome.status).toBe('linked');
    const logins = web.requests.filter(request => request.path === 'Account/Authenticate');
    expect(logins).toHaveLength(3);
    expect((logins[1]!.body as { token?: string }).token).toBeUndefined();
    expect((logins[2]!.body as { token?: string }).token).toBe(fx.ONE_TIME_CODE);
    // The cookies of the challenge go with the second post
    expect(logins[2]!.headers.cookie).toBe(fx.LOGIN_COOKIE);
    expect(await port.authenticate({ neptunCode: 'twofactor', password: fx.PASSWORD, oneTimeCode: '000000' })).toEqual({ status: 'refused' });
  });

  it('ends the link at the expiry the token states when that comes before the session timeout', async () => {
    // A synthetic token of the shape of the real one, stating an expiry five minutes after the login
    const stating = (exp: number) => `${Buffer.from('{"alg":"HS256"}').toString('base64url')}.${Buffer.from(JSON.stringify({ sub: 'synthetic', exp })).toString('base64url')}.c3ludGhldGljLXNpZ25hdHVyZQ`;
    const seconds = Math.floor(THURSDAY.getTime() / 1000);
    const short = stating(seconds + 5 * 60);
    expect(tokenExpiry(short)?.getTime()).toBe(THURSDAY.getTime() + 5 * 60_000);
    const answering = (token: string) => studentWeb({ 'POST Account/Authenticate': () => new Response(JSON.stringify({ data: { ...fx.login.success.data, accessToken: token } }), { status: 200, headers: { 'content-type': 'application/json' } }) });
    expect((await linked(answering(short))).link.expiresAt.getTime() - THURSDAY.getTime()).toBe(5 * 60_000);
    // A stated expiry after the session timeout leaves the timeout in place
    expect((await linked(answering(stating(seconds + 3600)))).link.expiresAt.getTime() - THURSDAY.getTime()).toBe(15 * 60_000);
    // An expiry in the past is not believed, and a token that states none, or is no such token, has none
    expect((await linked(answering(stating(seconds - 60)))).link.expiresAt.getTime() - THURSDAY.getTime()).toBe(15 * 60_000);
    expect(tokenExpiry('opaque-token')).toBeNull();
    expect(tokenExpiry('a.b.c')).toBeNull();
    expect(tokenExpiry(`${Buffer.from('{}').toString('base64url')}.${Buffer.from('{"sub":"x"}').toString('base64url')}.sig`)).toBeNull();
  });

  it('renews the token through the login session and ends the link when the renewal answers 401', async () => {
    const web = studentWeb();
    const { port, link } = await linked(web);
    const renewed = await port.renew(link);
    expect(renewed.token).toBe(fx.RENEWED_TOKEN);
    expect(renewed.neptunCode).toBe(link.neptunCode);
    expect(renewed.cookies).toEqual(link.cookies);
    expect(web.requests.at(-1)!.headers.cookie).toContain(fx.LOGIN_COOKIE);
    await expect(port.renew({ ...link, cookies: [] })).rejects.toBeInstanceOf(NeptunLinkExpiredError);
  });

  it('logs out through the student web and ignores a failing logout', async () => {
    const web = studentWeb({ 'POST account/logout': () => new Response('', { status: 401 }) });
    const { port, link } = await linked(web);
    await expect(port.logout(link)).resolves.toBeUndefined();
    expect(web.requests.at(-1)!.path).toBe('account/logout');
  });

  it('reads an expired token as the end of the link on every tool', async () => {
    const { port, link } = await linked();
    const stale: NeptunLink = { ...link, token: 'expired' };
    await expect(port.getProfile(stale)).rejects.toBeInstanceOf(NeptunLinkExpiredError);
    await expect(port.getMessages(stale)).rejects.toBeInstanceOf(NeptunLinkExpiredError);
  });

  it('names an answer of another shape and keeps the status on the error', async () => {
    const web = studentWeb({ 'GET dashboard/actualterm': () => new Response(JSON.stringify({ data: { unexpected: true } }), { status: 200, headers: { 'content-type': 'application/json' } }) });
    const { port, link } = await linked(web);
    await expect(port.getProfile(link)).rejects.toBeInstanceOf(NeptunHttpError);
  });
});

describe('live adapter tool results', () => {
  it('get_profile maps the training, the actual term and the empty specialisation list', async () => {
    const { port, link } = await linked();
    const rows = await port.getProfile(link);
    expect(ProfileResultSchema.array().parse(rows)).toEqual([{ programme: 'Mérnökinformatikus BSc (nappali, F tanterv)', specialisation: null, currentSemester: 5, currentTerm: '2026/27/1', languageOfStudy: 'magyar' }]);
  });

  it('get_registered_subjects reads the current term by default, a named term on request, and nothing for an unknown term', async () => {
    const { port, link, web } = await linked();
    const rows = RegisteredSubjectResultSchema.array().parse(await port.getRegisteredSubjects(link, {}));
    expect(rows.map(row => [row.subjectCode, row.credits, row.courseType, row.semester])).toEqual([
      ['NSXAA1HBNF', 5, 'Vizsga', '2026/27/1'],
      ['NMXDM1HBNF', 4, 'Vizsga', '2026/27/1']
    ]);
    const taken = web.requests.find(request => request.path === 'TakenSubjects')!;
    expect(taken.query.get('request.termId')).toBe(fx.TERM_NOW.id);
    expect(taken.query.get('sortAndPage.lastRow')).toBe('1000');
    expect((await port.getRegisteredSubjects(link, { semester: '2025/26/2' })).map(row => row.subjectCode)).toEqual(['NMXAN1HBNF', 'NMXDM1HBNF']);
    expect(await port.getRegisteredSubjects(link, { semester: '2023/24/1' })).toEqual([]);
  });

  it('get_grades walks every labelled term, reads subjectResult per subject, and lists a subject whose details fail without a result', async () => {
    const { port, link, web } = await linked();
    const rows = GradeResultSchema.array().parse(await port.getGrades(link, {}));
    expect(rows).toEqual([
      { subjectCode: 'NMXAN1HBNF', subjectName: 'Analízis I.', semester: '2025/26/2', credits: 4, grade: 4, gradeName: 'jó (4)', passed: true, attempt: 1 },
      { subjectCode: 'NMXDM1HBNF', subjectName: 'Diszkrét matematika és lineáris algebra', semester: '2025/26/2', credits: 4, grade: 1, gradeName: 'elégtelen (1)', passed: false, attempt: 1 },
      { subjectCode: 'NSXAA1HBNF', subjectName: 'Algoritmusok és adatszerkezetek', semester: '2026/27/1', credits: 5, grade: null, gradeName: null, passed: null, attempt: 1 },
      { subjectCode: 'NMXDM1HBNF', subjectName: 'Diszkrét matematika és lineáris algebra', semester: '2026/27/1', credits: 4, grade: null, gradeName: null, passed: null, attempt: 2 }
    ]);
    // The "0. félév" row is never read
    expect(web.requests.filter(request => request.path === 'TakenSubjects').map(request => request.query.get('request.termId'))).toEqual([fx.TERM_SPRING.id, fx.TERM_NOW.id]);
    expect(web.requests.filter(request => request.path === 'SubjectCourse/GetSubjectDetails')).toHaveLength(4);
    expect((await port.getGrades(link, { semester: '2026/27/1' })).map(row => row.semester)).toEqual(['2026/27/1', '2026/27/1']);
  });

  it('get_exams reads the occasions of the current exam term and marks the registered one', async () => {
    const { port, link } = await linked();
    const rows = ExamResultSchema.array().parse(await port.getExams(link));
    expect(rows).toEqual([
      { subjectCode: 'NSXAA1HBNF', subjectName: 'Algoritmusok és adatszerkezetek', date: '2026-12-18', time: '10:00', room: 'BA.0.13', registered: false },
      { subjectCode: 'NSXAA1HBNF', subjectName: 'Algoritmusok és adatszerkezetek', date: '2027-01-12', time: '10:00', room: 'BA.0.13', registered: true }
    ]);
  });

  it('get_timetable reads the class instances of the registered courses in the current week, and a given range', async () => {
    const { port, link } = await linked();
    const week = LessonResultSchema.array().parse(await port.getTimetable(link, {}));
    expect(week).toEqual([
      { subjectCode: 'NSXAA1HBNF', subjectName: 'Algoritmusok és adatszerkezetek', date: '2026-10-20', day: 'Tuesday', start: '10:00', end: '11:30', room: 'BA.0.13', group: 'NSXAA1HBNF-E' },
      { subjectCode: 'NMXDM1HBNF', subjectName: 'Diszkrét matematika és lineáris algebra', date: '2026-10-23', day: 'Friday', start: '10:00', end: '11:30', room: 'BA.2.13', group: 'NMXDM1HBNF-GY4' }
    ]);
    const range = await port.getTimetable(link, { from: '2026-10-12', to: '2026-10-31' });
    expect(range.map(lesson => lesson.date)).toEqual(['2026-10-13', '2026-10-16', '2026-10-20', '2026-10-23', '2026-10-27']);
    // A range longer than 31 days is cut at its 31st day
    expect((await port.getTimetable(link, { from: '2026-09-01', to: '2026-12-31' })).map(lesson => lesson.date).every(date => date <= '2026-10-01')).toBe(true);
  });

  it('get_messages applies the deadline rule to the subject and the posts, and redacts the Neptun code from a sentence', async () => {
    const { port, link, web } = await linked();
    const rows = MessageResultSchema.array().parse(await port.getMessages(link));
    expect(rows).toEqual([
      { subject: 'Exam registration', date: '2026-10-12', sentences: ['Exam registration for the winter exam period opens on December 1, 2026.'] },
      { subject: 'Tutorálás: jelentkezés', date: '2026-10-06', sentences: ['A [redacted] kódú hallgató jelentkezési határideje: 2026.10.30.'] }
    ]);
    const inbox = web.requests.find(request => request.path === 'Message/GetReceivedMessages')!;
    expect(inbox.query.get('lastRow')).toBe('50');
    expect(web.requests.filter(request => /\/Posts$/u.test(request.path))).toHaveLength(3);
    // No request marks a post read
    expect(web.requests.some(request => request.path.endsWith('/Processed'))).toBe(false);
  });

  it('sends the bearer token and the login cookies on every read and never the password', async () => {
    const { port, link, web } = await linked();
    await port.getProfile(link);
    for (const request of web.requests.slice(1)) {
      expect(request.headers.authorization).toBe(`Bearer ${fx.TOKEN}`);
      expect(request.headers.cookie).toContain(fx.LOGIN_COOKIE);
      expect(JSON.stringify(request)).not.toContain(fx.PASSWORD);
    }
  });
});

describe('live adapter helpers', () => {
  it('derives the term of a date and reads a term label out of a Neptun term text', () => {
    expect(termOfDate('2026-10-22')).toBe('2026/27/1');
    expect(termOfDate('2027-01-15')).toBe('2026/27/1');
    expect(termOfDate('2026-03-01')).toBe('2025/26/2');
    expect(termLabel('2026/27/1 (aktuális)')).toBe('2026/27/1');
    expect(termLabel('0. félév')).toBeNull();
  });

  it('merges cookies by name and keeps the base URL of the Óbuda instance', () => {
    expect(mergeCookies(['a=1', 'b=2'], ['a=3'])).toEqual(['a=3', 'b=2']);
    expect(OBUDA_BASE_URL).toBe('https://neptun.uni-obuda.hu/ujhallgato/api/');
  });
});
