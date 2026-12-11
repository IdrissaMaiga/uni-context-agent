// The live check of the Neptun adapter on the student's own account (docs/neptun-port.md,
// Section 5): links with the code and password typed here, runs the six tools once, and prints,
// per tool, the number of rows and the field names of the first row. It never prints a value, a
// token or the password, and it logs out at the end. With --shapes it also prints the shape of
// each endpoint answer the tools read (field names and types, no values), in the form of
// docs/neptun-shapes.md, so that an unrecorded shape can be pinned in the response schemas.
//
//   pnpm --filter @rag/neptun live-check [--shapes]
//   (NEPTUN_BASE_URL in the environment for another instance; the code and the password are read
//   from the terminal, or from two lines of a pipe)
import { createNeptunLiveAdapter, termLabel, termOfDate } from '../src/live/adapter.ts';
import { endpoints } from '../src/live/endpoints.ts';
import { createHttpClient, expectOk, type LiveSession } from '../src/live/http.ts';
import type { NeptunLink } from '../src/port.ts';

const baseUrl = process.env.NEPTUN_BASE_URL?.trim() || undefined;
const withShapes = process.argv.includes('--shapes');

// Lines of the standard input, served in order; a pipe may deliver several lines in one chunk
let buffered = '';
let ended = false;
const waiting: Array<() => void> = [];
function readLine(): Promise<string> {
  return new Promise(resolve => {
    const take = (): boolean => {
      const match = /^(.*?)\r?\n/u.exec(buffered);
      if (match) {
        buffered = buffered.slice(match[0].length);
        resolve(match[1] ?? '');
        return true;
      }
      if (ended) {
        const rest = buffered;
        buffered = '';
        resolve(rest);
        return true;
      }
      return false;
    };
    if (!take()) waiting.push(() => take());
  });
}
if (!process.stdin.isTTY) {
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', chunk => {
    buffered += chunk.toString();
    while (waiting.length > 0 && waiting[0]!()) waiting.shift();
  });
  process.stdin.on('end', () => {
    ended = true;
    while (waiting.length > 0 && waiting[0]!()) waiting.shift();
  });
}

// One line from the terminal, without echo when hidden; from a pipe, the next line
function ask(prompt: string, hidden: boolean): Promise<string> {
  const input = process.stdin;
  const output = process.stderr;
  output.write(prompt);
  if (!input.isTTY) return readLine();
  return new Promise((resolve, reject) => {
    let value = '';
    const finish = (error?: Error) => {
      input.setRawMode(false);
      input.pause();
      input.off('data', onData);
      output.write('\n');
      if (error) reject(error);
      else resolve(value);
    };
    const onData = (chunk: Buffer | string) => {
      for (const char of chunk.toString()) {
        if (char === '\r' || char === '\n' || char === '\u0004') return finish();
        if (char === '\u0003') return finish(new Error('cancelled'));
        if (char === '\u007f' || char === '\b') value = value.slice(0, -1);
        else if (char >= ' ') {
          value += char;
          if (!hidden) output.write(char);
        }
      }
    };
    input.setRawMode(true);
    input.on('data', onData);
    input.resume();
  });
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;
const DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/u;

// The shape of a value in the form of docs/neptun-shapes.md: names and types, never a value
function shape(value: unknown, indent = ''): string[] {
  if (Array.isArray(value)) {
    if (value.length === 0) return [`${indent}[] (empty list)`];
    const first = value[0];
    if (typeof first === 'object' && first !== null) return [`${indent}list of:`, ...shape(first, `${indent}  `)];
    return [`${indent}list of ${typeOf(first)}`];
  }
  if (typeof value === 'object' && value !== null) {
    const lines: string[] = [];
    for (const [key, inner] of Object.entries(value as Record<string, unknown>)) {
      if ((typeof inner === 'object' && inner !== null) || Array.isArray(inner)) {
        lines.push(`${indent}${key}:`, ...shape(inner, `${indent}  `));
      } else lines.push(`${indent}${key}: ${typeOf(inner)}`);
    }
    return lines;
  }
  return [`${indent}${typeOf(value)}`];
}

function typeOf(value: unknown): string {
  if (value === null) return 'null';
  if (typeof value === 'string') {
    if (value === '') return 'string (empty)';
    if (UUID.test(value)) return 'string (uuid)';
    if (DATE_TIME.test(value)) return 'string (date-time)';
    return 'string';
  }
  if (typeof value === 'number') return Number.isInteger(value) ? 'integer' : 'number';
  return typeof value;
}

const keysOf = (rows: readonly unknown[]): string => {
  const first = rows[0];
  return typeof first === 'object' && first !== null ? Object.keys(first as object).sort().join(', ') : '(none)';
};

async function timed<T>(name: string, call: () => Promise<T>): Promise<T | null> {
  const started = Date.now();
  try {
    const result = await call();
    const rows = Array.isArray(result) ? result : [];
    console.log(`${name}: ${rows.length} row(s) in ${((Date.now() - started) / 1000).toFixed(1)} s; fields: ${keysOf(rows)}`);
    return result;
  } catch (error) {
    console.log(`${name}: failed in ${((Date.now() - started) / 1000).toFixed(1)} s: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}

const neptunCode = (await ask('Neptun code: ', false)).trim();
const password = await ask('Password (not shown): ', true);
const port = createNeptunLiveAdapter({ ...(baseUrl && { baseUrl }) });
let outcome = await port.authenticate({ neptunCode, password });
if (outcome.status === 'two_factor_required') {
  const oneTimeCode = (await ask('One-time code: ', false)).trim();
  outcome = await port.authenticate({ neptunCode, password, oneTimeCode });
}
if (outcome.status !== 'linked') {
  console.log(`not linked: ${outcome.status}`);
  process.exit(1);
}
const link: NeptunLink = outcome.link;
console.log(`linked; the token expires at ${link.expiresAt.toISOString()}; ${link.cookies.length} login cookie(s)`);

const profile = await timed('get_profile', () => port.getProfile(link));
if (profile && profile[0]) console.log(`  current term ${profile[0].currentTerm} (the term of today is ${termOfDate(new Date().toISOString().slice(0, 10))})`);
await timed('get_registered_subjects', () => port.getRegisteredSubjects(link, {}));
const grades = await timed('get_grades', () => port.getGrades(link, {}));
if (grades) console.log(`  ${grades.filter(row => row.grade !== null).length} row(s) with a result, ${new Set(grades.map(row => row.semester)).size} term(s)`);
await timed('get_exams', () => port.getExams(link));
await timed('get_timetable (this week)', () => port.getTimetable(link, {}));
await timed('get_messages', () => port.getMessages(link));

const http = createHttpClient({ ...(baseUrl && { baseUrl }) });
const session: LiveSession = { token: link.token, cookies: link.cookies };
const raw = async (endpoint: string, params?: Record<string, string | number>) => expectOk(endpoint, await http.get(endpoint, session, params));

// The raw shapes of the two answers that were not recorded, and with --shapes of every answer read
try {
  const examTerms = await endpoints.examTerms(http, session);
  const examTerm = examTerms.find(row => termLabel(row.text) === termOfDate(new Date().toISOString().slice(0, 10))) ?? examTerms.at(-1);
  if (examTerm) {
    const subjects = await endpoints.examSubjects(http, session, examTerm.value);
    let occasions: unknown = [];
    for (const subject of subjects) {
      occasions = await raw('ExamRegistration/GetExamsList', { subjectId: subject.subjectId, termId: examTerm.value });
      if (Array.isArray(occasions) ? occasions.length > 0 : occasions !== null) break;
    }
    console.log(`\n### ExamRegistration/GetExamsList (${subjects.length} subject(s) in ${termLabel(examTerm.text) ?? examTerm.text})\n${shape(occasions).join('\n')}`);
  }
  console.log(`\n### ExamRegisteredExams/GetRegisteredExamsList\n${shape(await raw('ExamRegisteredExams/GetRegisteredExamsList', { 'sortAndPage.firstRow': 0, 'sortAndPage.lastRow': 9999 })).join('\n')}`);
  if (withShapes) {
    const reads: Array<[string, Record<string, string | number> | undefined]> = [
      ['MyTrainings', undefined],
      ['dashboard/actualterm', undefined],
      ['Specialization/GetSpecializationListData', undefined],
      ['TakenSubjects/Terms', undefined],
      ['Exam/GetTerms', undefined],
      ['RegisteredCourses/GetTerms', undefined],
      ['Message/GetReceivedMessages', { firstRow: 0, lastRow: 1, filterType: 0 }]
    ];
    for (const [endpoint, params] of reads) console.log(`\n### GET ${endpoint}\n${shape(await raw(endpoint, params)).join('\n')}`);
    const terms = await endpoints.takenSubjectTerms(http, session);
    const term = terms.at(-1);
    if (term) {
      const subjects = await endpoints.takenSubjects(http, session, term.value);
      console.log(`\n### GET TakenSubjects\n${shape(subjects).join('\n')}`);
      const first = subjects[0];
      if (first) console.log(`\n### GET SubjectCourse/GetSubjectDetails\n${shape(await raw('SubjectCourse/GetSubjectDetails', { subjectId: first.subjectId })).join('\n')}`);
    }
    const courseTerms = await endpoints.courseTerms(http, session);
    const courseTerm = courseTerms.find(row => termLabel(row.text) === termOfDate(new Date().toISOString().slice(0, 10))) ?? courseTerms.at(-1);
    if (courseTerm) {
      const courses = await raw('RegisteredCourses/GetRegisteredCourses', { 'request.termId': courseTerm.value, 'sortAndPage.subjectName': 'asc' });
      console.log(`\n### GET RegisteredCourses/GetRegisteredCourses\n${shape(courses).join('\n')}`);
      const list = Array.isArray(courses) ? courses : [];
      const course = list[0] as { courseId?: string } | undefined;
      if (course?.courseId) console.log(`\n### GET SubjectCourse/GetCourseTimetableDetails\n${shape(await raw('SubjectCourse/GetCourseTimetableDetails', { courseId: course.courseId })).join('\n')}`);
    }
    const inbox = await endpoints.inbox(http, session, 1);
    const message = inbox.receivedMessages[0];
    if (message) console.log(`\n### GET Messages/{id}/Posts\n${shape(await raw(`Messages/${encodeURIComponent(message.messageId)}/Posts`, { messageId: message.messageId })).join('\n')}`);
  }
} catch (error) {
  console.log(`raw shapes: ${error instanceof Error ? error.message : String(error)}`);
}

const renewed = await port.renew(link).catch(error => {
  console.log(`renewal failed: ${error instanceof Error ? error.message : String(error)}`);
  return null;
});
if (renewed) console.log(`renewed; the new token expires at ${renewed.expiresAt.toISOString()}`);
await port.logout(renewed ?? link);
console.log('logged out');
