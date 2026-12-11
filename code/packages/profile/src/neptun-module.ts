import type { ToolSet } from 'ai';
import {
  createNeptunTools,
  ExamResultSchema,
  LessonResultSchema,
  NeptunLinkExpiredError,
  ProfileResultSchema,
  RegisteredSubjectResultSchema,
  toolCallKey,
  type ExamResult,
  type GradeResult,
  type LessonResult,
  type LinkStore,
  type NeptunFactSource,
  type NeptunLink,
  type NeptunPort,
  type NeptunToolArgs,
  type NeptunToolName,
  type ProfileResult,
  type RegisteredSubjectResult
} from '@rag/neptun';
import { FACT_TTL_MS, makeFact, type Fact, type FactKey } from './facts.ts';
import { grantedScopes, type LinkState, type ModuleFactAccess, type ProfileModule, type Scope } from './module.ts';

// The Neptun module (architecture.md, Section 8.5): ProfileModule over the NeptunPort of Section 8.1,
// so that the live adapter and the simulator serve it alike. It links through the port's login
// contract of Section 8.2 and keeps the token in the link store of the neptun package, keyed by the
// session id; here only the granted scopes and the session's end are kept, no secret. The facts it
// fills are the five of Section 8.5; grades and messages stay behind the tools. Given the session's
// profile context, its tools answer a call from the stored result set of the same call while it is
// fresh, and a call that goes to the port updates the result set and the facts it reads. Every call
// takes the link through the store's renewal, so a token close to expiry is renewed first; with
// keep-alive on, a timer also renews it shortly before it expires, so that an idle link lasts as long
// as the assistant session (Section 8.2, step 5). A rejected renewal, or the end of the session, ends
// the link and is reported through `onEnded`, so that the ModuleLink row can be marked expired.

// Runs a callback after a delay and returns its cancellation; injected in tests
export type Scheduler = (callback: () => void, delayMs: number) => () => void;

export const timerScheduler: Scheduler = (callback, delayMs) => {
  const timer = setTimeout(callback, delayMs);
  // A pending renewal does not keep the process alive
  timer.unref?.();
  return () => clearTimeout(timer);
};

// A link that ended without an unlink: its renewal was rejected, its token expired unrenewed, or
// the assistant session reached its end
export interface EndedLink {
  sid: string;
  userId: string | null;
}

export interface NeptunModuleOptions {
  // Null when no port is configured for the mode: linking is unavailable
  port: NeptunPort | null;
  links: LinkStore;
  now?: () => Date;
  // Renews the token shortly before it expires while the session lasts, so that an idle link does
  // not end after the token's lifetime (Section 8.2, step 5). Off by default, for the tests
  keepAlive?: boolean;
  schedule?: Scheduler;
  onEnded?: (ended: EndedLink) => void;
}

// The shortest wait between two keep-alive renewals of one link, against a port that issues tokens
// whose lifetime is shorter than the renewal margin
const MIN_KEEP_ALIVE_MS = 1_000;

export const NEPTUN_SCOPES: readonly Scope[] = ['programme', 'subjects', 'timetable', 'exams', 'grades', 'messages'];

const FACTS_OF_SCOPE: Readonly<Partial<Record<Scope, readonly FactKey[]>>> = {
  programme: ['currentTerm'],
  subjects: ['registeredSubjects'],
  timetable: ['classesThisWeek'],
  exams: ['upcomingExams'],
  grades: ['completedCredits']
};

const TOOL_OF_SCOPE: Readonly<Partial<Record<Scope, NeptunToolName>>> = {
  programme: 'get_profile',
  subjects: 'get_registered_subjects',
  timetable: 'get_timetable',
  exams: 'get_exams',
  grades: 'get_grades',
  messages: 'get_messages'
};

// The date in the university's time zone, for "upcoming" exam occasions
export function todayInBudapest(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Budapest', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

// How long the result set of a call answers the same call again: the time to live of the fact the
// call fills (Section 8.5). get_grades and get_messages have none, because grades and messages are
// read only when a question needs them and are never kept; a get_grades call still updates the
// completed credits.
export const TOOL_RESULT_TTL_MS: Readonly<Partial<Record<NeptunToolName, number>>> = {
  get_profile: FACT_TTL_MS.currentTerm,
  get_registered_subjects: FACT_TTL_MS.registeredSubjects,
  get_timetable: FACT_TTL_MS.classesThisWeek,
  get_exams: FACT_TTL_MS.upcomingExams
};

// The key of a stored call carries the day in Budapest, because the defaults of a call (the current
// week, the current term) move with the date
export function storedCallKey(tool: NeptunToolName, args: NeptunToolArgs, at: Date): string {
  return `${todayInBudapest(at)} ${toolCallKey(tool, args)}`;
}

// The facts a call with the default arguments reads again; a call with arguments reads none
export function factsOfCall(tool: NeptunToolName, args: NeptunToolArgs, rows: readonly unknown[], at: Date): Fact[] {
  if (Object.values(args).some(value => value !== undefined)) return [];
  switch (tool) {
    case 'get_profile': {
      const [profile] = rows as readonly ProfileResult[];
      return profile ? [makeFact('currentTerm', profile.currentTerm, 'neptun', at)] : [];
    }
    case 'get_registered_subjects':
      return [makeFact('registeredSubjects', (rows as readonly RegisteredSubjectResult[]).map(({ subjectCode, subjectName, credits }) => ({ subjectCode, subjectName, credits })), 'neptun', at)];
    case 'get_timetable':
      return [makeFact('classesThisWeek', [...(rows as readonly LessonResult[])], 'neptun', at)];
    case 'get_exams': {
      const today = todayInBudapest(at);
      return [makeFact('upcomingExams', (rows as readonly ExamResult[]).filter(occasion => occasion.date >= today), 'neptun', at)];
    }
    case 'get_grades': {
      const completed = (rows as readonly GradeResult[]).filter(grade => grade.passed === true).reduce((sum, grade) => sum + grade.credits, 0);
      return [makeFact('completedCredits', completed, 'neptun', at)];
    }
    default:
      return [];
  }
}

// The fact source of the Neptun tools over the session's profile context
function factSource(access: ModuleFactAccess, now: () => Date): NeptunFactSource {
  return {
    read: (tool, args) => (TOOL_RESULT_TTL_MS[tool] === undefined ? null : access.result(storedCallKey(tool, args, now()))),
    write(tool, args, rows) {
      const at = now();
      const ttl = TOOL_RESULT_TTL_MS[tool];
      if (ttl !== undefined) access.record(storedCallKey(tool, args, at), rows, ttl, at);
      const facts = factsOfCall(tool, args, rows, at);
      if (facts.length > 0) access.update(facts);
    }
  };
}

export function createNeptunModule(options: NeptunModuleOptions): ProfileModule {
  const { port, links } = options;
  const now = options.now ?? (() => new Date());
  const schedule = options.schedule ?? timerScheduler;
  // The granted scopes, the session's end, the account and the pending keep-alive renewal per
  // session id; dropped with the link
  interface Grant {
    state: LinkState;
    userId: string | null;
    cancel?: (() => void) | undefined;
  }
  const grants = new Map<string, Grant>();

  const drop = (sid: string): Grant | null => {
    const grant = grants.get(sid) ?? null;
    grant?.cancel?.();
    grants.delete(sid);
    return grant;
  };

  // The link ended on its own: the token leaves the store and the end is reported
  const ended = (sid: string): void => {
    const grant = drop(sid);
    links.remove(sid);
    if (grant) options.onEnded?.({ sid, userId: grant.userId });
  };

  const linked = (sid: string): LinkState | null => {
    const grant = grants.get(sid);
    if (!grant) return null;
    if (!links.get(sid)) {
      ended(sid);
      return null;
    }
    return grant.state;
  };

  // The next keep-alive renewal of the session's link: shortly before the token expires, or at the
  // end of the session, whichever comes first
  const keepAlive = (sid: string): void => {
    const grant = grants.get(sid);
    if (!options.keepAlive || !port || !grant) return;
    grant.cancel?.();
    grant.cancel = undefined;
    const link = links.get(sid);
    if (!link) {
      ended(sid);
      return;
    }
    const renewAt = link.expiresAt.getTime() - links.renewBeforeMs / 2;
    const delay = Math.max(MIN_KEEP_ALIVE_MS, Math.min(renewAt, grant.state.expiresAt.getTime()) - now().getTime());
    grant.cancel = schedule(() => void renewIdle(sid, grant), delay);
  };

  const renewIdle = async (sid: string, grant: Grant): Promise<void> => {
    if (grants.get(sid) !== grant || !port) return;
    grant.cancel = undefined;
    const link = await links.fresh(sid, port);
    // A link replaced or unlinked while the renewal ran is left to its new owner
    if (grants.get(sid) !== grant) return;
    if (link) keepAlive(sid);
    else ended(sid);
  };

  // The link of a call, renewed when it is close to expiry; a rejected renewal ends it
  const current = async (sid: string): Promise<NeptunLink | null> => {
    const grant = grants.get(sid);
    if (!port || !grant) return null;
    const link = await links.fresh(sid, port);
    if (grants.get(sid) !== grant) return link;
    if (link) keepAlive(sid);
    else ended(sid);
    return link;
  };

  // The port as the session's calls use it: a call that Neptun answers as expired (its token was
  // revoked or timed out between renewals) ends the link at once, so that it is not kept as live and
  // a kept link can sign in again on the next request. Only a call made with the token the session
  // still holds ends it: a call that was still running with a token renewed or replaced meanwhile
  // says nothing about the live link.
  const portOf = (sid: string, inner: NeptunPort): NeptunPort => {
    const read = async <T>(link: NeptunLink, call: () => Promise<T>): Promise<T> => {
      try {
        return await call();
      } catch (error) {
        if (error instanceof NeptunLinkExpiredError && grants.has(sid) && links.get(sid)?.token === link.token) ended(sid);
        throw error;
      }
    };
    return {
      mode: inner.mode,
      authenticate: credentials => inner.authenticate(credentials),
      renew: link => inner.renew(link),
      logout: link => inner.logout(link),
      getProfile: link => read(link, () => inner.getProfile(link)),
      getRegisteredSubjects: (link, args) => read(link, () => inner.getRegisteredSubjects(link, args)),
      getGrades: (link, args) => read(link, () => inner.getGrades(link, args)),
      getExams: link => read(link, () => inner.getExams(link)),
      getTimetable: (link, args) => read(link, () => inner.getTimetable(link, args)),
      getMessages: link => read(link, () => inner.getMessages(link))
    };
  };

  const module: ProfileModule = {
    id: 'neptun',
    name: 'Neptun',
    status: 'active',
    linkMethod: 'password',
    scopes: NEPTUN_SCOPES,
    facts: FACTS_OF_SCOPE,

    async link(request) {
      const { sid, credentials, scopes, sessionExpiresAt } = request;
      if (!port) return { status: 'unavailable' };
      if (credentials.method !== 'password') return { status: 'refused' };
      const granted = grantedScopes(module, scopes);
      if (granted.length === 0) return { status: 'refused' };

      const outcome = await port.authenticate({ neptunCode: credentials.username, password: credentials.password, oneTimeCode: credentials.oneTimeCode });
      if (outcome.status !== 'linked') return { status: outcome.status };

      // A new link replaces the session's earlier one, which is logged out
      drop(sid);
      const previous = links.remove(sid);
      if (previous) await port.logout(previous).catch(() => undefined);
      links.put(sid, outcome.link, sessionExpiresAt);
      const state: LinkState = { scopes: granted, expiresAt: sessionExpiresAt };
      grants.set(sid, { state, userId: request.userId ?? null });
      keepAlive(sid);
      return { status: 'linked', ...state };
    },

    linked,

    linkedFor(userId) {
      for (const [sid, grant] of [...grants]) if (grant.userId === userId && linked(sid)) return true;
      return false;
    },

    async refresh(sid, scopes, context) {
      const state = linked(sid);
      if (!port || !state) throw new NeptunLinkExpiredError();
      if (!(await current(sid))) throw new NeptunLinkExpiredError();
      const session = portOf(sid, port);
      // Each scope reads with the link as it is then: a renewal between two reads replaces the token
      const live = async (): Promise<NeptunLink> => {
        const link = await current(sid);
        if (!link) throw new NeptunLinkExpiredError();
        return link;
      };
      const at = now();
      const wanted = scopes.filter(scope => state.scopes.includes(scope));
      const facts: Fact[] = [];
      // The rows of each default call give its facts and, minimised, its result set for the tools
      const read = (tool: NeptunToolName, rows: readonly unknown[], minimised: { success: boolean; data?: readonly unknown[] | undefined }): void => {
        facts.push(...factsOfCall(tool, {}, rows, at));
        const ttl = TOOL_RESULT_TTL_MS[tool];
        if (context && ttl !== undefined && minimised.success && minimised.data) context.record(storedCallKey(tool, {}, at), minimised.data, ttl, at);
      };
      // Each scope is read on its own: one that fails costs its own facts, not those of the others;
      // an expired link ends the refresh, and so does a refresh in which every scope failed (Neptun
      // down), so that the facts the session holds are kept rather than replaced by nothing
      let readCount = 0;
      let lastError: unknown = null;
      const each = async (scope: Scope, step: () => Promise<void>): Promise<void> => {
        if (!wanted.includes(scope)) return;
        try {
          await step();
          readCount += 1;
        } catch (error) {
          if (error instanceof NeptunLinkExpiredError) throw error;
          lastError = error;
        }
      };
      await each('programme', async () => {
        const rows = await session.getProfile(await live());
        read('get_profile', rows, ProfileResultSchema.array().safeParse(rows));
      });
      await each('subjects', async () => {
        const rows = await session.getRegisteredSubjects(await live(), {});
        read('get_registered_subjects', rows, RegisteredSubjectResultSchema.array().safeParse(rows));
      });
      await each('timetable', async () => {
        const rows = LessonResultSchema.array().parse(await session.getTimetable(await live(), {}));
        read('get_timetable', rows, { success: true, data: rows });
      });
      await each('exams', async () => {
        const rows = ExamResultSchema.array().parse(await session.getExams(await live()));
        read('get_exams', rows, { success: true, data: rows });
      });
      // The grades give the completed credits only; the rows themselves are never kept
      await each('grades', async () => {
        facts.push(...factsOfCall('get_grades', {}, await session.getGrades(await live(), {}), at));
      });
      if (readCount === 0 && lastError !== null) throw lastError;
      return facts;
    },

    // The link is gone from the session before the port is told, so a failing logout (thrown to the
    // caller, who reports it) never leaves the session linked
    async unlink(sid) {
      drop(sid);
      const link = links.remove(sid);
      if (link && port) await port.logout(link);
    },

    tools(sid, toolOptions = {}): ToolSet {
      const state = linked(sid);
      if (!port || !state) return {};
      const names = state.scopes.map(scope => TOOL_OF_SCOPE[scope]).filter((name): name is NeptunToolName => name !== undefined);
      const { facts, onCall } = toolOptions;
      // Each call renews a token close to expiry first; a rejected renewal ends the link with the
      // fixed message of the expired link (Section 8.2, step 5)
      const all = createNeptunTools(portOf(sid, port), () => current(sid), {
        ...(facts && { facts: factSource(facts, now) }),
        ...(onCall && { onCall: call => onCall({ module: 'neptun', ...call }) })
      });
      return Object.fromEntries(Object.entries(all).filter(([name]) => names.includes(name as NeptunToolName)));
    },

    async settings(sid) {
      const state = linked(sid);
      if (!port || !state || !state.scopes.includes('programme')) return null;
      const link = await current(sid);
      if (!link) return null;
      const [profile] = await portOf(sid, port).getProfile(link);
      if (!profile) return null;
      return { programme: profile.programme, specialisation: profile.specialisation, semester: profile.currentSemester, currentTerm: profile.currentTerm };
    }
  };

  return module;
}
