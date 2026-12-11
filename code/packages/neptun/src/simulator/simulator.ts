import { randomUUID } from 'node:crypto';
import { applyDeadlineRule, MESSAGE_WINDOW } from '../deadline.ts';
import { NeptunLinkExpiredError, type LinkOutcome, type NeptunCredentials, type NeptunLink, type NeptunPort } from '../port.ts';
import type { ExamResult, GradeResult, LessonResult, MessageResult, RegisteredSubjectResult } from '../schemas.ts';
import {
  CURRENT_TERM,
  EXAM_OCCASIONS,
  MESSAGES,
  NO_TEACHING_AFTER,
  NO_TEACHING_DAYS,
  PROFILE,
  SIMULATOR_ACCOUNTS,
  SIMULATOR_ONE_TIME_CODE,
  SIMULATOR_PASSWORD,
  STUDY_PERIOD,
  SUBJECTS,
  TOKEN_LIFETIME_MINUTES,
  WEEKLY_LESSONS,
  type Weekday
} from './seed.ts';

// The simulator (architecture.md, Section 8.4): NeptunPort over the seeded test student, with the
// login contract of Section 8.2 (HTTP 200, the 202 second-factor branch and the captcha stop) and
// tokens that expire and renew like the live ones. It is deterministic for a given clock and makes
// no network request. It produces the tool results directly; only the live adapter maps endpoint
// answers.

export interface SimulatorOptions {
  // The clock that decides the current week and token expiry; injected in tests
  now?: () => Date;
}

const DAYS: readonly Weekday[] = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const subjectName = (code: string) => SUBJECTS.find(subject => subject.code === code)?.name ?? code;
const isoDate = (date: Date) => date.toISOString().slice(0, 10);
const MAX_TIMETABLE_DAYS = 31;

function addDays(date: string, days: number): string {
  const day = new Date(`${date}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() + days);
  return isoDate(day);
}

// Monday to Sunday of the week that holds the date
export function weekOf(date: string): { from: string; to: string } {
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  const from = addDays(date, -((weekday + 6) % 7));
  return { from, to: addDays(from, 6) };
}

export function createNeptunSimulator(options: SimulatorOptions = {}): NeptunPort {
  const now = options.now ?? (() => new Date());
  // Tokens issued and not logged out, with their expiry
  const tokens = new Map<string, number>();

  const issue = (neptunCode: string): NeptunLink => {
    const token = `sim-${randomUUID()}`;
    const expiresAt = new Date(now().getTime() + TOKEN_LIFETIME_MINUTES * 60_000);
    tokens.set(token, expiresAt.getTime());
    return { token, neptunCode, expiresAt, cookies: [] };
  };

  // Every tool call checks the token, as the student web answers 401 to an expired one
  const authorise = (link: NeptunLink) => {
    const expiry = tokens.get(link.token);
    if (expiry === undefined || expiry <= now().getTime()) {
      tokens.delete(link.token);
      throw new NeptunLinkExpiredError();
    }
  };

  const accounts: readonly string[] = Object.values(SIMULATOR_ACCOUNTS);

  return {
    mode: 'simulator',

    async authenticate(credentials: NeptunCredentials): Promise<LinkOutcome> {
      const code = credentials.neptunCode.trim().toUpperCase();
      if (!accounts.includes(code) || credentials.password !== SIMULATOR_PASSWORD) return { status: 'refused' };
      if (code === SIMULATOR_ACCOUNTS.captcha) return { status: 'captcha_required' };
      if (code === SIMULATOR_ACCOUNTS.twoFactor) {
        if (credentials.oneTimeCode === undefined) return { status: 'two_factor_required' };
        if (credentials.oneTimeCode !== SIMULATOR_ONE_TIME_CODE) return { status: 'refused' };
      }
      return { status: 'linked', link: issue(code) };
    },

    async renew(link) {
      authorise(link);
      tokens.delete(link.token);
      return issue(link.neptunCode);
    },

    async logout(link) {
      tokens.delete(link.token);
    },

    async getProfile(link) {
      authorise(link);
      return [{ ...PROFILE }];
    },

    async getRegisteredSubjects(link, args): Promise<RegisteredSubjectResult[]> {
      authorise(link);
      const term = args.semester ?? CURRENT_TERM;
      return SUBJECTS.filter(subject => subject.term === term).map(subject => ({
        subjectCode: subject.code,
        subjectName: subject.name,
        credits: subject.credits,
        courseType: subject.courseType,
        semester: subject.term
      }));
    },

    async getGrades(link, args): Promise<GradeResult[]> {
      authorise(link);
      return SUBJECTS.filter(subject => !args.semester || subject.term === args.semester).map(subject => ({
        subjectCode: subject.code,
        subjectName: subject.name,
        semester: subject.term,
        credits: subject.credits,
        grade: subject.result?.grade ?? null,
        gradeName: subject.result?.gradeName ?? null,
        passed: subject.result?.passed ?? null,
        attempt: subject.attempt
      }));
    },

    async getExams(link): Promise<ExamResult[]> {
      authorise(link);
      return EXAM_OCCASIONS.map(occasion => ({
        subjectCode: occasion.code,
        subjectName: subjectName(occasion.code),
        date: occasion.date,
        time: occasion.time,
        room: occasion.room,
        registered: occasion.registered
      }));
    },

    async getTimetable(link, args): Promise<LessonResult[]> {
      authorise(link);
      const week = weekOf(isoDate(now()));
      const from = args.from ?? (args.to ? addDays(args.to, -6) : week.from);
      const to = args.to ?? (args.from ? addDays(args.from, 6) : week.to);
      const lessons: LessonResult[] = [];
      for (let day = from, count = 0; day <= to && count < MAX_TIMETABLE_DAYS; day = addDays(day, 1), count++) {
        if (day < STUDY_PERIOD.from || day > STUDY_PERIOD.to || NO_TEACHING_DAYS.includes(day)) continue;
        const weekday = DAYS[new Date(`${day}T00:00:00Z`).getUTCDay()]!;
        const breakFrom = NO_TEACHING_AFTER[day];
        for (const lesson of WEEKLY_LESSONS) {
          // A class that runs into a rectoral break does not take place
          if (lesson.day !== weekday || (breakFrom && lesson.end > breakFrom)) continue;
          lessons.push({
            subjectCode: lesson.code,
            subjectName: subjectName(lesson.code),
            date: day,
            day: weekday,
            start: lesson.start,
            end: lesson.end,
            room: lesson.room,
            group: lesson.group
          });
        }
      }
      return lessons;
    },

    async getMessages(link): Promise<MessageResult[]> {
      authorise(link);
      return MESSAGES.slice(0, MESSAGE_WINDOW).flatMap(message => {
        const { matched, sentences } = applyDeadlineRule(message.subject, message.htmlText);
        return matched ? [{ subject: message.subject, date: message.lastPostDate.slice(0, 10), sentences }] : [];
      });
    }
  };
}
