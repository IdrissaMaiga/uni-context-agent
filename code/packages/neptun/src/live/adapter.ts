import { applyDeadlineRule, MESSAGE_WINDOW } from '../deadline.ts';
import { NeptunLinkExpiredError, type LinkOutcome, type NeptunCredentials, type NeptunLink, type NeptunPort } from '../port.ts';
import type { ExamResult, GradeResult, LessonResult, MessageResult, ProfileResult, RegisteredSubjectResult, SemesterArgs, TimetableArgs } from '../schemas.ts';
import { endpoints } from './endpoints.ts';
import { createHttpClient, LCID, mergeCookies, NeptunHttpError, NO_SESSION, unwrap, type HttpClient, type HttpOptions, type LiveSession } from './http.ts';
import { LoginAnswer, RenewAnswer, type ClassInstanceRow, type LooseRow, type TermRowValue } from './responses.ts';
import { createScrubber } from './scrub.ts';

// The live adapter (architecture.md, Sections 8.2 and 8.3; docs/neptun-port.md, Section 4):
// NeptunPort over the student web of the Óbuda instance. It holds the base URL only; the token and
// the login cookies travel in the link the session store keeps, and the password and the one-time
// code are used for the login request and discarded. Every endpoint answer is parsed with its
// response schema (endpoints.ts), the tool results are the projections of Section 8.1, and a
// scrubber is the last step before a result leaves (scrub.ts). Nothing here writes to Neptun.

export interface LiveAdapterOptions extends HttpOptions {
  // The clock that decides the current week, the current term and token expiry; injected in tests
  now?: (() => Date) | undefined;
  // Parallel requests to the student web within one tool call (the transcript reads one subject
  // per request, the inbox one message per request)
  concurrency?: number | undefined;
}

// sessionTimeoutInMinutes of the login answer on the Óbuda instance, when the answer omits it
const DEFAULT_TOKEN_MINUTES = 15;

// The expiry the bearer token states about itself. The token is a JSON Web Token, and its `exp`
// claim (seconds since the epoch) may lie well before the session timeout of the login answer: the
// timeout is the idle limit of the student web's own page, which renews its token meanwhile. A link
// taken to live for the whole timeout is renewed too late, and its first call after an idle spell
// is answered 401 (seen on 9 December 2026: a grades read failed a few minutes after the link was
// made and worked once the link was made again). Null when the token is no such token or states no
// expiry; nothing of the token is kept or logged.
export function tokenExpiry(token: string): Date | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const claims: unknown = JSON.parse(Buffer.from(parts[1]!, 'base64url').toString('utf8'));
    const exp = typeof claims === 'object' && claims !== null ? (claims as { exp?: unknown }).exp : undefined;
    return typeof exp === 'number' && Number.isFinite(exp) && exp > 0 ? new Date(exp * 1000) : null;
  } catch {
    return null;
  }
}

// The inbox window of get_messages (Section 8.1)
const INBOX_ROWS = MESSAGE_WINDOW;
const MAX_TIMETABLE_DAYS = 31;
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;
type Weekday = (typeof DAYS)[number];
const TERM_LABEL = /\d{4}\/\d{2}\/[12]/u;

const isoDate = (date: Date) => date.toISOString().slice(0, 10);

function addDays(date: string, days: number): string {
  const day = new Date(`${date}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() + days);
  return isoDate(day);
}

// Monday to Sunday of the week that holds the date
function weekOf(date: string): { from: string; to: string } {
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  const from = addDays(date, -((weekday + 6) % 7));
  return { from, to: addDays(from, 6) };
}

const weekdayOf = (date: string): Weekday => DAYS[new Date(`${date}T00:00:00Z`).getUTCDay()]!;

// The term label of a date: the autumn term runs from August to January, the spring term from
// February to July; "2026/27/1" is the autumn of 2026
export function termOfDate(date: string): string {
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(5, 7));
  const start = month >= 8 ? year : year - 1;
  const half = month >= 8 || month <= 1 ? 1 : 2;
  return `${start}/${String((start + 1) % 100).padStart(2, '0')}/${half}`;
}

// The term label inside a Neptun term text such as "2026/27/1" or "2026/27/1 (aktuális)"
export const termLabel = (text: string): string | null => TERM_LABEL.exec(text)?.[0] ?? null;

// The term rows that carry a label, the "0. félév" row of TakenSubjects/Terms left out
const labelled = (rows: readonly TermRowValue[]) => rows.flatMap(row => (termLabel(row.text) ? [{ id: row.value, label: termLabel(row.text)! }] : []));

// The row of the term asked for, or of the term the date falls in, or the last labelled row
function pickTerm(rows: readonly TermRowValue[], wanted: string | null, date: string): { id: string; label: string } | null {
  const terms = labelled(rows);
  if (wanted) return terms.find(term => term.label === wanted) ?? null;
  return terms.find(term => term.label === termOfDate(date)) ?? terms.at(-1) ?? null;
}

// Neptun sends local date-times without a zone, such as 2026-10-22T08:00:00; the text is read as it
// is, so that no conversion moves a class to another hour
const datePart = (dateTime: string) => dateTime.slice(0, 10);
const timePart = (dateTime: string) => dateTime.slice(11, 16);
const DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/u;

// The first string of a row under one of the given keys, in order
function firstString(row: LooseRow, keys: readonly string[]): string | null {
  for (const key of keys) {
    const value = row[key];
    if (typeof value === 'string' && value.trim()) return value;
  }
  return null;
}

// An identifier as text, whether Neptun sends it as a string or as a number
function firstId(row: LooseRow, keys: readonly string[]): string | null {
  for (const key of keys) {
    const value = row[key];
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
    if (typeof value === 'string' && value.trim()) return value;
  }
  return null;
}

function firstBoolean(row: LooseRow, keys: readonly string[]): boolean | null {
  for (const key of keys) if (typeof row[key] === 'boolean') return row[key] as boolean;
  return null;
}

// The room of an exam occasion or a class: a room field, or the room codes of a rooms list
function roomOf(row: { roomsDatasList?: ReadonlyArray<{ roomCode?: string | null | undefined; roomName?: string | null | undefined }> | null | undefined } & LooseRow): string {
  const named = firstString(row, ['roomName', 'room', 'rooms', 'examRoom', 'roomCode']);
  if (named) return named;
  const codes = (row.roomsDatasList ?? []).map(room => room.roomCode || room.roomName || '').filter(Boolean);
  return codes.join(', ');
}

async function mapLimit<T, R>(items: readonly T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await fn(items[index]!);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

export function createNeptunLiveAdapter(options: LiveAdapterOptions = {}): NeptunPort {
  const http: HttpClient = createHttpClient(options);
  const now = options.now ?? (() => new Date());
  const concurrency = Math.max(1, options.concurrency ?? 4);

  const session = (link: NeptunLink): LiveSession => ({ token: link.token, cookies: link.cookies });

  // The link lasts until the session timeout of the answer or the expiry the token itself states,
  // whichever comes first; a stated expiry that already lies in the past is not believed
  const expiryOf = (data: { accessToken: string; sessionTimeoutInMinutes?: number | null | undefined }): Date => {
    const time = now().getTime();
    const bySession = time + (data.sessionTimeoutInMinutes || DEFAULT_TOKEN_MINUTES) * 60_000;
    const stated = tokenExpiry(data.accessToken)?.getTime();
    return new Date(stated !== undefined && stated > time ? Math.min(bySession, stated) : bySession);
  };

  const linkOf = (data: { accessToken: string; neptunCode?: string | null | undefined; sessionTimeoutInMinutes?: number | null | undefined }, neptunCode: string, cookies: readonly string[]): NeptunLink => ({
    token: data.accessToken,
    neptunCode: (data.neptunCode || neptunCode).trim().toUpperCase(),
    expiresAt: expiryOf(data),
    cookies
  });

  // One login request; the one-time code goes in the `token` field, as the official client sends it
  const login = async (credentials: NeptunCredentials, oneTimeCode: string | undefined, cookies: readonly string[]) => {
    const payload = { userName: credentials.neptunCode.trim(), password: credentials.password, lcid: LCID, ...(oneTimeCode !== undefined && { token: oneTimeCode }) };
    const answer = await http.post('Account/Authenticate', { token: null, cookies }, payload);
    if (answer.status === 400) return { status: 'refused' as const, cookies };
    if (answer.status !== 200 && answer.status !== 202) throw new NeptunHttpError('Account/Authenticate', answer.status);
    const data = LoginAnswer.parse(unwrap(answer.body) ?? {});
    const merged = mergeCookies(cookies, answer.setCookies);
    if (data.accessToken) return { status: 'linked' as const, link: linkOf({ ...data, accessToken: data.accessToken }, credentials.neptunCode, merged) };
    if (data.isCaptchaRequired) return { status: 'captcha_required' as const, cookies: merged };
    if (data.isTwoFactorRequired) return { status: 'two_factor_required' as const, cookies: merged };
    return { status: 'refused' as const, cookies: merged };
  };

  // The rows of every call pass the scrubber of the link before they leave
  const scrubbed = <T>(link: NeptunLink, rows: T[]): T[] => createScrubber(link)(rows);

  return {
    mode: 'live',

    async authenticate(credentials): Promise<LinkOutcome> {
      // The official client posts the login first without the code, and again with it after the
      // 202 challenge; a code sent with the first post is kept for the second
      const first = await login(credentials, undefined, []);
      if (first.status !== 'two_factor_required') return first.status === 'linked' ? { status: 'linked', link: first.link } : { status: first.status };
      if (credentials.oneTimeCode === undefined) return { status: 'two_factor_required' };
      const second = await login(credentials, credentials.oneTimeCode, first.cookies);
      if (second.status === 'linked') return { status: 'linked', link: second.link };
      // A second challenge means the code was rejected
      return { status: second.status === 'two_factor_required' ? 'refused' : second.status };
    },

    async renew(link) {
      const answer = await http.post('Account/GetNewTokens', session(link), {});
      if (answer.status === 401) throw new NeptunLinkExpiredError();
      if (answer.status !== 200) throw new NeptunHttpError('Account/GetNewTokens', answer.status);
      const data = RenewAnswer.parse(unwrap(answer.body) ?? {});
      return linkOf({ ...data, neptunCode: link.neptunCode }, link.neptunCode, mergeCookies(link.cookies, answer.setCookies));
    },

    async logout(link) {
      // A token that is already gone answers 401; the link is over either way
      await http.post('account/logout', session(link), {}).catch(() => undefined);
    },

    async getProfile(link): Promise<ProfileResult[]> {
      const current = session(link);
      const [trainings, term] = await Promise.all([endpoints.trainings(http, current), endpoints.actualTerm(http, current)]);
      const training = trainings.find(row => row.hasActualTerm) ?? trainings.find(row => !row.isArchived && !row.isClosedTraining) ?? trainings[0];
      if (!training) return [];
      // The specialisation list is empty on an account without one; a failing read counts as none
      const specialisations = await endpoints.specialisations(http, current).catch(() => []);
      const specialisation = specialisations.map(row => firstString(row, ['specializationName', 'name', 'text', 'label'])).find(Boolean) ?? null;
      return scrubbed(link, [
        {
          programme: training.trainingName,
          specialisation,
          currentSemester: Math.max(0, Math.trunc(term.semester)),
          currentTerm: termLabel(term.term) ?? termOfDate(isoDate(now())),
          languageOfStudy: training.language ?? ''
        }
      ]);
    },

    async getRegisteredSubjects(link, args: SemesterArgs): Promise<RegisteredSubjectResult[]> {
      const current = session(link);
      const term = pickTerm(await endpoints.takenSubjectTerms(http, current), args.semester ?? null, isoDate(now()));
      if (!term) return [];
      const subjects = await endpoints.takenSubjects(http, current, term.id);
      return scrubbed(
        link,
        subjects.map(subject => ({
          subjectCode: subject.subjectCode,
          subjectName: subject.subjectName,
          credits: Math.max(0, subject.subjectCredit),
          courseType: subject.requirementType ?? '',
          semester: term.label
        }))
      );
    },

    async getGrades(link, args: SemesterArgs): Promise<GradeResult[]> {
      const current = session(link);
      const rows = await endpoints.takenSubjectTerms(http, current);
      const terms = args.semester ? labelled(rows).filter(term => term.label === args.semester) : labelled(rows);
      const results: GradeResult[] = [];
      for (const term of terms) {
        const subjects = await endpoints.takenSubjects(http, current, term.id);
        // One subject whose details fail must not abort the transcript: it is listed without a result
        const details = await mapLimit(subjects, concurrency, subject =>
          endpoints.subjectDetails(http, current, subject.subjectId).catch(error => {
            if (error instanceof NeptunLinkExpiredError) throw error;
            return { subjectResult: null };
          })
        );
        subjects.forEach((subject, index) => {
          const result = details[index]?.subjectResult ?? null;
          const value = result?.resultValue ?? null;
          results.push({
            subjectCode: subject.subjectCode,
            subjectName: subject.subjectName,
            semester: term.label,
            credits: Math.max(0, subject.subjectCredit),
            grade: value !== null && value >= 1 && value <= 5 ? value : null,
            gradeName: result?.resultName ?? null,
            passed: result?.passed ?? null,
            attempt: Math.max(1, subject.numberOfTimesTakingSubject ?? 1)
          });
        });
      }
      return scrubbed(link, results);
    },

    async getExams(link): Promise<ExamResult[]> {
      const current = session(link);
      const term = pickTerm(await endpoints.examTerms(http, current), null, isoDate(now()));
      if (!term) return [];
      const [subjects, registered] = await Promise.all([endpoints.examSubjects(http, current, term.id), endpoints.registeredExams(http, current).catch(() => [] as LooseRow[])]);
      const registeredIds = new Set(registered.map(row => firstId(row, ['examId', 'id'])).filter(Boolean));
      // One subject whose occasions fail must not abort the list: its occasions are left out
      const occasions = await mapLimit(subjects, concurrency, subject =>
        endpoints
          .examOccasions(http, current, subject.subjectId, term.id)
          .then(rows => rows.map(row => ({ subject, row })))
          .catch(error => {
            if (error instanceof NeptunLinkExpiredError) throw error;
            return [];
          })
      );
      const results: ExamResult[] = [];
      const dropped = new Set<string>();
      for (const { subject, row } of occasions.flat()) {
        // The occasion shape was not recorded (no occasion existed on 2 October); the known names
        // of the Angular client are read, and a row without a start is left out
        const start = firstString(row, ['startDate', 'examStartDate', 'examDate', 'start', 'date']);
        if (!start || !DATE_TIME.test(start)) {
          for (const key of Object.keys(row)) dropped.add(key);
          continue;
        }
        const id = firstId(row, ['examId', 'id']);
        results.push({
          subjectCode: firstString(row, ['subjectCode']) ?? subject.subjectCode,
          subjectName: firstString(row, ['subjectName']) ?? subject.subjectName,
          date: datePart(start),
          time: timePart(start),
          room: roomOf(row),
          registered: firstBoolean(row, ['isSignedUp', 'isRegistered', 'signedUp', 'registered', 'isStudentSignedUp']) ?? (id !== null && registeredIds.has(id))
        });
      }
      // A shape the guessed names miss would look like "no exams": the key names (never the values)
      // of the rows left out go to the server log, for the shape record of live-check --shapes
      if (dropped.size > 0) console.warn(`neptun: exam occasions without a known start field were left out; their keys: ${[...dropped].sort().join(', ')}`);
      return scrubbed(link, results);
    },

    async getTimetable(link, args: TimetableArgs): Promise<LessonResult[]> {
      const current = session(link);
      const week = weekOf(isoDate(now()));
      const from = args.from ?? (args.to ? addDays(args.to, -6) : week.from);
      const to = args.to ?? (args.from ? addDays(args.from, 6) : week.to);
      const last = addDays(from, MAX_TIMETABLE_DAYS - 1) < to ? addDays(from, MAX_TIMETABLE_DAYS - 1) : to;
      // The classes of the term the first day falls in
      const terms = await endpoints.courseTerms(http, current);
      const term = pickTerm(terms, termOfDate(from), from) ?? pickTerm(terms, null, from);
      if (!term) return [];
      const courses = await endpoints.registeredCourses(http, current, term.id);
      const instances = await mapLimit(courses, concurrency, course => endpoints.classInstances(http, current, course.courseId).then(rows => rows.map(row => ({ course, row }))));
      const lessons: LessonResult[] = [];
      for (const { course, row } of instances.flat()) {
        if (!DATE_TIME.test(row.startDate) || !DATE_TIME.test(row.endDate)) continue;
        const date = datePart(row.startDate);
        if (date < from || date > last) continue;
        lessons.push({
          subjectCode: course.subjectCode,
          subjectName: course.subjectName,
          date,
          day: weekdayOf(date),
          start: timePart(row.startDate),
          end: timePart(row.endDate),
          room: roomOf(row as ClassInstanceRow & LooseRow),
          group: course.courseCode
        });
      }
      lessons.sort((a, b) => (a.date === b.date ? a.start.localeCompare(b.start) : a.date.localeCompare(b.date)));
      return scrubbed(link, lessons);
    },

    async getMessages(link): Promise<MessageResult[]> {
      const current = session(link);
      const inbox = await endpoints.inbox(http, current, INBOX_ROWS);
      const messages = inbox.receivedMessages.slice(0, INBOX_ROWS);
      // Reading the posts of a message does not mark it read (docs/neptun-shapes.md, second pass)
      const bodies = await mapLimit(messages, concurrency, message =>
        endpoints
          .posts(http, current, message.messageId)
          .then(answer => answer.posts.map(post => post.htmlText ?? '').join('\n'))
          .catch(error => {
            if (error instanceof NeptunLinkExpiredError) throw error;
            return '';
          })
      );
      const results: MessageResult[] = [];
      messages.forEach((message, index) => {
        const { matched, sentences } = applyDeadlineRule(message.subject, bodies[index] ?? '');
        if (matched) results.push({ subject: message.subject, date: datePart(message.lastPostDate), sentences });
      });
      return scrubbed(link, results);
    }
  };
}
