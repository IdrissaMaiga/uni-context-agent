import { tool, type ToolSet } from 'ai';
import type { z } from 'zod';
import { NeptunLinkExpiredError, NeptunToolFailedError, type NeptunLink, type NeptunPort } from './port.ts';
import {
  ExamResultSchema,
  GradeResultSchema,
  LessonResultSchema,
  MessageResultSchema,
  NoArguments,
  ProfileResultSchema,
  RegisteredSubjectResultSchema,
  SemesterArguments,
  TimetableArguments,
  type GradeResult,
  type MessageResult
} from './schemas.ts';
import { MAX_MESSAGE_SENTENCES, MESSAGE_WINDOW } from './deadline.ts';

// The six tool definitions of architecture.md, Section 8.1, for the tool loop of Section 7.4. Each
// runs on the server through the port with the session's link; the model sees only the result,
// parsed with its result schema, which drops every field the schema does not name. The token and
// the credentials never enter a result. No tool writes. With a fact source (Section 8.5) a call
// that the session already answered with the same arguments, within the freshness window of its
// facts, is answered from the stored rows without a port call; any other call goes to the port and
// its minimised rows are handed back to the fact source.

export const NEPTUN_TOOL_NAMES = ['get_profile', 'get_registered_subjects', 'get_grades', 'get_exams', 'get_timetable', 'get_messages'] as const;
export type NeptunToolName = (typeof NEPTUN_TOOL_NAMES)[number];

// Every tool answers with its rows, so that "a tool returned rows" (Section 7.3) is one test
export interface ToolRows<T> {
  rows: T[];
}

// The sums of a grades result. They are computed here, so that the model quotes them and adds no
// rows itself: the credits of the passed rows in all and per term, and the rows of a later attempt.
export interface GradeTotals {
  passedCredits: number;
  passedCreditsByTerm: Array<{ semester: string; credits: number }>;
  repeated: Array<{ subjectCode: string; subjectName: string; semester: string; attempt: number }>;
}

export function gradeTotals(rows: readonly GradeResult[]): GradeTotals {
  const byTerm = new Map<string, number>();
  for (const row of rows) {
    if (row.passed === true) byTerm.set(row.semester, (byTerm.get(row.semester) ?? 0) + row.credits);
  }
  const passedCreditsByTerm = [...byTerm].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([semester, credits]) => ({ semester, credits }));
  return {
    passedCredits: passedCreditsByTerm.reduce((sum, term) => sum + term.credits, 0),
    passedCreditsByTerm,
    repeated: rows.filter(row => row.attempt > 1).map(({ subjectCode, subjectName, semester, attempt }) => ({ subjectCode, subjectName, semester, attempt }))
  };
}

// What a messages result covers. The tool reads a window of the most recent messages and returns
// those that match the deadline rule, so "no message says this" is a statement about that window
// only; the counts let the model say so. latestMessages is the size of the window, an upper bound
// when the inbox holds fewer messages.
export interface MessagesRead {
  latestMessages: number;
  withDateOrDeadline: number;
}

export function messagesRead(rows: readonly MessageResult[]): MessagesRead {
  return { latestMessages: MESSAGE_WINDOW, withDateOrDeadline: rows.length };
}

// Where the rows of a call came from: the session's stored facts or the port
export type NeptunToolSource = 'facts' | 'port';

export type NeptunToolArgs = Readonly<Record<string, unknown>>;

// The session's stored results of earlier calls (Section 8.5). It decides what is kept and for how
// long; the tools only ask and report. Rows read from it are parsed with the result schema again.
export interface NeptunFactSource {
  // The stored rows of the same tool with the same arguments while they are fresh; null otherwise
  read(tool: NeptunToolName, args: NeptunToolArgs): readonly unknown[] | null;
  // The rows a call through the port returned, already minimised by the result schema
  write(tool: NeptunToolName, args: NeptunToolArgs, rows: readonly unknown[]): void;
}

// One completed call, for the trace: the tool, the source of its rows and their count, no value
export interface NeptunToolCall {
  tool: NeptunToolName;
  source: NeptunToolSource;
  rows: number;
}

export interface NeptunToolsOptions {
  // Called after each call that returned rows; the trace keeps the tool name and the count only
  onRows?: (tool: NeptunToolName, count: number, source: NeptunToolSource) => void;
  // Called after each completed call, with or without rows
  onCall?: (call: NeptunToolCall) => void;
  facts?: NeptunFactSource;
}

// The arguments of a call in one canonical form: keys sorted, absent values dropped, so that
// {} and { semester: undefined } are the same call
export function toolCallKey(tool: NeptunToolName, args: NeptunToolArgs): string {
  const entries = Object.entries(args)
    .filter(([, value]) => value !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `${tool}${JSON.stringify(Object.fromEntries(entries))}`;
}

const READ_ONLY = 'Read-only: it changes nothing in Neptun.';

const DESCRIPTIONS: Record<NeptunToolName, string> = {
  get_profile: `The student's own programme, specialisation, current semester number, current term and language of study, from Neptun. ${READ_ONLY}`,
  get_registered_subjects: `The subjects the student registered for in a term (default: the current term), with subject code, name, credits and course type. ${READ_ONLY}`,
  get_grades: `The student's subjects with their results in every term, or in one term if given: credits, grade (1 to 5, null while there is no result), grade name, passed flag and attempt number. The result also carries totals: the credits of the passed rows summed in all (passedCredits) and per term (passedCreditsByTerm), and the rows of a second or later attempt (repeated). State completed credits from totals and never add the rows yourself. ${READ_ONLY}`,
  get_exams: `The exam occasions of the student's registered subjects in the current term, with date, time, room and whether the student is registered for each. ${READ_ONLY}`,
  get_timetable: `The student's own classes between two dates (default: the current week), with date, weekday, start, end, room and group. ${READ_ONLY}`,
  get_messages: `The student's recent Neptun messages that carry a date or a deadline: the subject, the date the message was sent and up to ${MAX_MESSAGE_SENTENCES} sentences of its body that carry a date or a deadline (none when only the subject matched). The result also carries read: the size of the inbox window, that is how many of the most recent messages the tool reads at most (latestMessages), and how many of them carry a date or a deadline (withDateOrDeadline, the rows returned). A message without a date or a deadline is not returned, and older messages are not read. When no returned message is about what was asked, say so with these counts and name the dated items nearest to today. ${READ_ONLY}`
};

// The link of a call. A provider that renews the token when it is close to expiry (the link store's
// `fresh`) keeps an idle link alive within the session (Section 8.2, step 5); null, also after a
// rejected renewal, ends the call with the fixed message of the expired link.
export type NeptunLinkProvider = () => NeptunLink | null | Promise<NeptunLink | null>;

export function createNeptunTools(port: NeptunPort, link: NeptunLinkProvider, options: NeptunToolsOptions = {}): ToolSet {
  const report = (name: NeptunToolName, source: NeptunToolSource, count: number): void => {
    if (count > 0) options.onRows?.(name, count, source);
    options.onCall?.({ tool: name, source, rows: count });
  };

  // Stored rows that no longer parse, or a fact source that fails, count as no stored rows
  const stored = <T>(name: NeptunToolName, schema: z.ZodType<T>, args: NeptunToolArgs): T[] | null => {
    try {
      const rows = options.facts?.read(name, args);
      if (!rows) return null;
      const parsed = schema.array().safeParse(rows);
      return parsed.success ? parsed.data : null;
    } catch {
      return null;
    }
  };

  const run = async <T>(name: NeptunToolName, schema: z.ZodType<T>, args: NeptunToolArgs, call: (link: NeptunLink) => Promise<unknown[]>): Promise<ToolRows<T>> => {
    // The facts of a session end with its link, so a call without a live link fails either way
    let current: NeptunLink | null;
    try {
      current = await link();
    } catch {
      current = null;
    }
    if (!current) throw new NeptunLinkExpiredError();
    const fresh = stored(name, schema, args);
    if (fresh) {
      report(name, 'facts', fresh.length);
      return { rows: fresh };
    }
    let rows: T[];
    try {
      rows = schema.array().parse(await call(current));
    } catch (error) {
      // Only the two fixed messages reach the model; anything else is replaced, cause kept
      if (error instanceof NeptunLinkExpiredError) throw error;
      throw new NeptunToolFailedError({ cause: error });
    }
    try {
      options.facts?.write(name, args, rows);
    } catch {
      // A fact source that cannot keep the rows costs the next call a port call, nothing more
    }
    report(name, 'port', rows.length);
    return { rows };
  };

  return {
    get_profile: tool({
      description: DESCRIPTIONS.get_profile,
      inputSchema: NoArguments,
      execute: () => run('get_profile', ProfileResultSchema, {}, current => port.getProfile(current))
    }),
    get_registered_subjects: tool({
      description: DESCRIPTIONS.get_registered_subjects,
      inputSchema: SemesterArguments,
      execute: args => run('get_registered_subjects', RegisteredSubjectResultSchema, args, current => port.getRegisteredSubjects(current, args))
    }),
    get_grades: tool({
      description: DESCRIPTIONS.get_grades,
      inputSchema: SemesterArguments,
      execute: async args => {
        const result = await run('get_grades', GradeResultSchema, args, current => port.getGrades(current, args));
        return { ...result, totals: gradeTotals(result.rows) };
      }
    }),
    get_exams: tool({
      description: DESCRIPTIONS.get_exams,
      inputSchema: NoArguments,
      execute: () => run('get_exams', ExamResultSchema, {}, current => port.getExams(current))
    }),
    get_timetable: tool({
      description: DESCRIPTIONS.get_timetable,
      inputSchema: TimetableArguments,
      execute: args => run('get_timetable', LessonResultSchema, args, current => port.getTimetable(current, args))
    }),
    get_messages: tool({
      description: DESCRIPTIONS.get_messages,
      inputSchema: NoArguments,
      execute: async () => {
        const result = await run('get_messages', MessageResultSchema, {}, current => port.getMessages(current));
        return { ...result, read: messagesRead(result.rows) };
      }
    })
  };
}

// True when a tool output is a result with at least one row
export function hasRows(output: unknown): boolean {
  return typeof output === 'object' && output !== null && Array.isArray((output as { rows?: unknown }).rows) && (output as { rows: unknown[] }).rows.length > 0;
}
