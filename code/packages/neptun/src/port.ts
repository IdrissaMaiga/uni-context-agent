import type { ExamResult, GradeResult, LessonResult, MessageResult, ProfileResult, RegisteredSubjectResult, SemesterArgs, TimetableArgs } from './schemas.ts';

// NeptunPort (architecture.md, Section 8.1; docs/neptun-port.md, Section 4): the one interface the
// live adapter and the simulator implement, so that the application, the tests and the user
// acceptance test are written against the same thing. It holds the login contract of Section 8.2
// and the six read-only tools; nothing in it writes to Neptun.

export interface NeptunCredentials {
  neptunCode: string;
  password: string;
  // The six-digit one-time code, sent with the code and password after a second-factor request
  oneTimeCode?: string | undefined;
}

// A live link: what the in-process store keeps for a session. The password is never part of it.
export interface NeptunLink {
  token: string;
  neptunCode: string;
  // Token lifetime from sessionTimeoutInMinutes (15 on the Óbuda instance)
  expiresAt: Date;
  // The login cookies the token renewal needs (live check of 2 October 2026); empty in the simulator
  cookies: readonly string[];
}

export type LinkOutcome =
  | { status: 'linked'; link: NeptunLink }
  // HTTP 202 with isTwoFactorRequired: ask for the one-time code and post the login again
  | { status: 'two_factor_required' }
  // isCaptchaRequired: linking stops; the student logs in once on the Neptun website
  | { status: 'captcha_required' }
  | { status: 'refused' };

// The token is no longer valid and could not be renewed: the link ends
export class NeptunLinkExpiredError extends Error {
  constructor() {
    super('the Neptun link has expired; link the account again on the profile page');
    this.name = 'NeptunLinkExpiredError';
  }
}

// A tool call failed for any other reason (the student web unreachable, an unexpected answer, a
// result that does not parse). The message is fixed: the agent passes a tool's error text to the
// model as the tool result, and the server's error text (host names, addresses, stack details)
// must not leave the server (Sections 7.4 and 7.7); the cause stays on the server for the log.
export class NeptunToolFailedError extends Error {
  constructor(options?: { cause?: unknown }) {
    super('the Neptun service could not answer this request', options);
    this.name = 'NeptunToolFailedError';
  }
}

export interface NeptunPort {
  readonly mode: 'simulator' | 'live';
  authenticate(credentials: NeptunCredentials): Promise<LinkOutcome>;
  renew(link: NeptunLink): Promise<NeptunLink>;
  logout(link: NeptunLink): Promise<void>;

  getProfile(link: NeptunLink): Promise<ProfileResult[]>;
  // Default: the current term
  getRegisteredSubjects(link: NeptunLink, args: SemesterArgs): Promise<RegisteredSubjectResult[]>;
  // Default: every term
  getGrades(link: NeptunLink, args: SemesterArgs): Promise<GradeResult[]>;
  // The exam occasions of the registered subjects of the current term, registered or not
  getExams(link: NeptunLink): Promise<ExamResult[]>;
  // Default: the current week, Monday to Sunday
  getTimetable(link: NeptunLink, args: TimetableArgs): Promise<LessonResult[]>;
  // The messages of the 50 most recent that match the deadline rule
  getMessages(link: NeptunLink): Promise<MessageResult[]>;
}
