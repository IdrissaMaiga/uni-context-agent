import { describe, expect, it } from 'vitest';
import { NeptunLinkExpiredError, type NeptunLink } from '../port.ts';
import { ExamResultSchema, GradeResultSchema, LessonResultSchema, MessageResultSchema, ProfileResultSchema, RegisteredSubjectResultSchema } from '../schemas.ts';
import { SIMULATOR_ACCOUNTS, SIMULATOR_ONE_TIME_CODE, SIMULATOR_PASSWORD } from './seed.ts';
import { createNeptunSimulator, weekOf } from './simulator.ts';

// Wed 14 October 2026, 10:00 in Budapest
const WEDNESDAY = new Date('2026-10-14T08:00:00Z');

function clock(start: Date) {
  let time = start.getTime();
  return { now: () => new Date(time), advance: (minutes: number) => (time += minutes * 60_000) };
}

async function linked(now = () => WEDNESDAY) {
  const port = createNeptunSimulator({ now });
  const outcome = await port.authenticate({ neptunCode: SIMULATOR_ACCOUNTS.plain, password: SIMULATOR_PASSWORD });
  if (outcome.status !== 'linked') throw new Error('not linked');
  return { port, link: outcome.link };
}

describe('simulator login contract', () => {
  it('links the plain account at once with a 15-minute token and no cookies', async () => {
    const port = createNeptunSimulator({ now: () => WEDNESDAY });
    const outcome = await port.authenticate({ neptunCode: 'sim001', password: SIMULATOR_PASSWORD });
    expect(outcome.status).toBe('linked');
    if (outcome.status !== 'linked') return;
    expect(outcome.link.neptunCode).toBe('SIM001');
    expect(outcome.link.expiresAt.getTime() - WEDNESDAY.getTime()).toBe(15 * 60_000);
    expect(outcome.link.cookies).toEqual([]);
  });

  it('asks for the one-time code and links with the code and password posted again', async () => {
    const port = createNeptunSimulator({ now: () => WEDNESDAY });
    const credentials = { neptunCode: SIMULATOR_ACCOUNTS.twoFactor, password: SIMULATOR_PASSWORD };
    expect(await port.authenticate(credentials)).toEqual({ status: 'two_factor_required' });
    expect(await port.authenticate({ ...credentials, oneTimeCode: '000000' })).toEqual({ status: 'refused' });
    expect((await port.authenticate({ ...credentials, oneTimeCode: SIMULATOR_ONE_TIME_CODE })).status).toBe('linked');
  });

  it('stops at a captcha and refuses a wrong password or an unknown code', async () => {
    const port = createNeptunSimulator({ now: () => WEDNESDAY });
    expect(await port.authenticate({ neptunCode: SIMULATOR_ACCOUNTS.captcha, password: SIMULATOR_PASSWORD })).toEqual({ status: 'captcha_required' });
    expect(await port.authenticate({ neptunCode: SIMULATOR_ACCOUNTS.plain, password: 'wrong' })).toEqual({ status: 'refused' });
    expect(await port.authenticate({ neptunCode: 'ABC123', password: SIMULATOR_PASSWORD })).toEqual({ status: 'refused' });
  });

  it('answers no tool after expiry or logout, and renews a live token into a new one', async () => {
    const time = clock(WEDNESDAY);
    const { port, link } = await linked(time.now);
    const renewed = await port.renew(link);
    expect(renewed.token).not.toBe(link.token);
    await expect(port.getProfile(link)).rejects.toBeInstanceOf(NeptunLinkExpiredError);
    expect(await port.getProfile(renewed)).toHaveLength(1);

    time.advance(16);
    await expect(port.getProfile(renewed)).rejects.toBeInstanceOf(NeptunLinkExpiredError);
    await expect(port.renew(renewed)).rejects.toBeInstanceOf(NeptunLinkExpiredError);

    const again = await linked(time.now);
    await again.port.logout(again.link);
    await expect(again.port.getExams(again.link)).rejects.toBeInstanceOf(NeptunLinkExpiredError);
  });

  it('refuses a token it never issued', async () => {
    const port = createNeptunSimulator({ now: () => WEDNESDAY });
    const forged: NeptunLink = { token: 'sim-forged', neptunCode: 'SIM001', expiresAt: new Date(WEDNESDAY.getTime() + 60_000), cookies: [] };
    await expect(port.getGrades(forged, {})).rejects.toBeInstanceOf(NeptunLinkExpiredError);
  });
});

describe('simulator results (contract test against the result schemas of Section 8.1)', () => {
  it('satisfies every result schema, and no row carries a name, a Neptun code or a token', async () => {
    const { port, link } = await linked();
    const results = {
      profile: ProfileResultSchema.array().parse(await port.getProfile(link)),
      subjects: RegisteredSubjectResultSchema.array().parse(await port.getRegisteredSubjects(link, {})),
      grades: GradeResultSchema.array().parse(await port.getGrades(link, {})),
      exams: ExamResultSchema.array().parse(await port.getExams(link)),
      timetable: LessonResultSchema.array().parse(await port.getTimetable(link, {})),
      messages: MessageResultSchema.array().parse(await port.getMessages(link))
    };
    for (const rows of Object.values(results)) expect(rows.length).toBeGreaterThan(0);
    const serialised = JSON.stringify(results);
    expect(serialised).not.toContain(link.token);
    expect(serialised).not.toContain(link.neptunCode);
    const fields = [...new Set(Object.values(results).flatMap(rows => rows.flatMap(row => Object.keys(row))))].sort();
    expect(fields).toEqual(
      [
        'attempt', 'courseType', 'credits', 'currentSemester', 'currentTerm', 'date', 'day', 'end', 'grade', 'gradeName', 'group', 'languageOfStudy',
        'passed', 'programme', 'registered', 'room', 'semester', 'sentences', 'specialisation', 'start', 'subject', 'subjectCode', 'subjectName', 'time'
      ].sort()
    );
  });

  it('gives the third-semester profile and the registered subjects of the current term by default', async () => {
    const { port, link } = await linked();
    expect(await port.getProfile(link)).toEqual([
      { programme: 'Mérnökinformatikus BSc (nappali, F tanterv)', specialisation: null, currentSemester: 3, currentTerm: '2026/27/1', languageOfStudy: 'magyar' }
    ]);
    const current = await port.getRegisteredSubjects(link, {});
    expect(current.map(subject => subject.subjectCode)).toEqual(['NMXAN2HBNF', 'NSXAA1HBNF', 'NSXHSFHBNF', 'NKXEL1HBNF', 'NKXDR1HBNF', 'NMXDM1HBNF']);
    expect(current.reduce((sum, subject) => sum + subject.credits, 0)).toBe(26);
    expect(await port.getRegisteredSubjects(link, { semester: '2025/26/1' })).toHaveLength(4);
  });

  it('answers the credit question in one call: 42 credits passed, a failed subject taken again', async () => {
    const { port, link } = await linked();
    const grades = await port.getGrades(link, {});
    expect(grades.filter(row => row.passed).reduce((sum, row) => sum + row.credits, 0)).toBe(42);
    const discrete = grades.filter(row => row.subjectCode === 'NMXDM1HBNF');
    expect(discrete).toEqual([
      expect.objectContaining({ semester: '2025/26/2', grade: 1, gradeName: 'elégtelen (1)', passed: false, attempt: 1 }),
      expect.objectContaining({ semester: '2026/27/1', grade: null, gradeName: null, passed: null, attempt: 2 })
    ]);
    expect(await port.getGrades(link, { semester: '2025/26/2' })).toHaveLength(5);
  });

  it('lists the exam occasions of the registered subjects, some registered and some open', async () => {
    const { port, link } = await linked();
    const exams = await port.getExams(link);
    expect(exams.some(exam => exam.registered)).toBe(true);
    expect(exams.some(exam => !exam.registered)).toBe(true);
    // None in the administrative break of 21 December to 4 January
    expect(exams.every(exam => exam.date < '2026-12-21' || exam.date > '2027-01-04')).toBe(true);
  });

  it('gives the classes of the current week, and none on the holiday of 23 October', async () => {
    const { port, link } = await linked();
    const week = await port.getTimetable(link, {});
    expect(new Set(week.map(lesson => lesson.date))).toEqual(new Set(['2026-10-12', '2026-10-13', '2026-10-14', '2026-10-15', '2026-10-16']));
    expect(week.find(lesson => lesson.day === 'Wednesday')).toMatchObject({ subjectCode: 'NSXHSFHBNF', start: '12:00', room: 'BC.1.14', group: 'L3' });

    const holiday = await port.getTimetable(link, { from: '2026-10-23', to: '2026-10-23' });
    expect(holiday).toEqual([]);
    // The rectoral break of Wed 18 November from 12:30 takes the afternoon laboratory
    expect(await port.getTimetable(link, { from: '2026-11-18', to: '2026-11-18' })).toEqual([]);
    // Outside the study period there are no classes
    expect(await port.getTimetable(link, { from: '2026-12-14', to: '2026-12-20' })).toEqual([]);
  });

  it('returns only the messages that match the deadline rule, with the sentences that carry the date', async () => {
    const { port, link } = await linked();
    const messages = await port.getMessages(link);
    expect(messages).toEqual([
      { subject: 'Exam registration', date: '2026-10-12', sentences: ['Exam registration for the winter exam period opens on December 1, 2026.'] },
      { subject: 'Tutorálás: jelentkezés', date: '2026-10-06', sentences: ['A jelentkezési határidő: 2026.10.30.'] },
      { subject: 'Analízis II.: első zárthelyi dolgozat', date: '2026-10-05', sentences: ['Az első zárthelyi dolgozatot 2026. október 26-án 8:00-kor írjuk a BA.1.10 teremben.'] }
    ]);
  });
});

describe('week of a date', () => {
  it('runs from Monday to Sunday', () => {
    expect(weekOf('2026-10-14')).toEqual({ from: '2026-10-12', to: '2026-10-18' });
    expect(weekOf('2026-10-18')).toEqual({ from: '2026-10-12', to: '2026-10-18' });
    expect(weekOf('2026-10-12')).toEqual({ from: '2026-10-12', to: '2026-10-18' });
  });
});
