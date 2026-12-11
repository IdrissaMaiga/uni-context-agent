import { isFresh, type Fact, type FactKey, type LinkMethod, type ModuleId, type ModuleStatus, type Scope, type Sensitivity } from '@rag/profile';
import type { KeptOutcome } from './credentials.ts';
import type { LinkStatus } from './links.ts';
import type { AnswerLanguage, Origin, ProfileSettings } from './settings.ts';

// The JSON shapes the profile routes answer and the page renders (architecture.md, Sections 3.1 and
// 3.2). Dates travel as ISO strings. Nothing here carries a credential or a token.

export interface OriginView {
  value: string | number | null;
  origin: Origin;
  confirmedAt: string | null;
}

export interface SettingsView {
  name: string | null;
  // value is the text as the student typed it; matched is the known programme or specialisation
  // it resolves to, null when it names none (then no programme filter applies, Section 8.5)
  programme: OriginView & { value: string | null; matched: string | null };
  specialisation: OriginView & { value: string | null; matched: string | null };
  semester: OriginView & { value: number | null };
  answerLanguage: AnswerLanguage;
  personalisation: boolean;
  version: number;
  updatedAt: string;
}

export function settingsView(settings: ProfileSettings): SettingsView {
  return {
    name: settings.name,
    programme: {
      value: settings.programmeText ?? settings.programme,
      matched: settings.programme,
      origin: settings.programmeOrigin,
      confirmedAt: settings.programmeConfirmedAt?.toISOString() ?? null
    },
    specialisation: {
      value: settings.specialisationText ?? settings.specialisation,
      matched: settings.specialisationText !== null && settings.specialisation === settings.specialisationText ? null : settings.specialisation,
      origin: settings.specialisationOrigin,
      confirmedAt: settings.specialisationConfirmedAt?.toISOString() ?? null
    },
    semester: { value: settings.semester, origin: settings.semesterOrigin, confirmedAt: settings.semesterConfirmedAt?.toISOString() ?? null },
    answerLanguage: settings.answerLanguage,
    personalisation: settings.personalisation,
    version: settings.version,
    updatedAt: settings.updatedAt.toISOString()
  };
}

export interface OfferedValuesView {
  programme: string | null;
  specialisation: string | null;
  semester: number | null;
  currentTerm: string | null;
}

export interface FactView {
  key: FactKey;
  value: unknown;
  source: ModuleId;
  fetchedAt: string;
  ttlSeconds: number;
  // When the fact becomes stale: fetched at plus the time to live
  staleAt: string;
  sensitivity: Sensitivity;
  fresh: boolean;
}

export function factView(fact: Fact, now: Date): FactView {
  return {
    key: fact.key,
    value: fact.value,
    source: fact.source,
    fetchedAt: fact.fetchedAt.toISOString(),
    ttlSeconds: Math.round(fact.ttlMs / 1000),
    staleAt: new Date(fact.fetchedAt.getTime() + fact.ttlMs).toISOString(),
    sensitivity: fact.sensitivity,
    fresh: isFresh(fact, now)
  };
}

export interface ContextView {
  facts: FactView[];
}

export interface ModuleLinkView {
  status: LinkStatus;
  scopes: Scope[];
  linkedAt: string;
  lastRefreshedAt: string | null;
  expiresAt: string | null;
  // True when this assistant session holds the link in process memory
  live: boolean;
}

// The kept credentials of the module under the account (Section 8.2, the kept link): since when,
// whether they still open (Neptun has not refused them), and the last attempt with them
export interface KeptView {
  since: string;
  valid: boolean;
  lastOutcome: KeptOutcome | null;
  lastOutcomeAt: string | null;
}

export interface ModuleView {
  id: ModuleId;
  name: string;
  status: ModuleStatus;
  linkMethod: LinkMethod;
  scopes: Scope[];
  // The ModuleLink state under the account; null when the module was never linked
  link: ModuleLinkView | null;
  // The kept credentials of the account for this module; null when none are kept
  kept: KeptView | null;
}

export interface ModulesView {
  modules: ModuleView[];
}

export type LinkResultView =
  | { status: 'linked'; scopes: Scope[]; linkedAt: string; expiresAt: string; facts: FactView[]; kept: boolean }
  | { status: 'two_factor_required' };

export const FACT_LABELS: Record<FactKey, string> = {
  currentTerm: 'Current term',
  registeredSubjects: 'Registered subjects of the term',
  classesThisWeek: 'Classes of this week',
  upcomingExams: 'Upcoming exam occasions',
  completedCredits: 'Completed credits'
};

export const SCOPE_LABELS: Record<Scope, string> = {
  programme: 'programme, specialisation, semester and term',
  subjects: 'registered subjects',
  timetable: 'timetable',
  exams: 'exam occasions',
  grades: 'grades and credits',
  messages: 'messages with a date or a deadline',
  mail: 'e-mail',
  calendar: 'calendar'
};
