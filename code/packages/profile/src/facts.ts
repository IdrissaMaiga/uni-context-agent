import type { ExamResult, LessonResult } from '@rag/neptun';
import type { ModuleId } from './module.ts';

// The facts of the session's profile context (architecture.md, Section 8.5): each has a key, a
// typed value, the module it came from, the time it was fetched, a time to live and a sensitivity.
// Neptun provides the five keys below; grades and messages are never facts, they are read by a tool
// only when a question needs them. A fact is fresh while it is younger than its time to live.

export interface RegisteredSubjectFact {
  subjectCode: string;
  subjectName: string;
  credits: number;
}

export interface FactValues {
  // The term the student is in, e.g. "2026/27/1"
  currentTerm: string;
  // The registered subjects of the current term: codes, names and credits
  registeredSubjects: RegisteredSubjectFact[];
  // The classes of the current week, Monday to Sunday
  classesThisWeek: LessonResult[];
  // The exam occasions of the registered subjects from today on, registered or not
  upcomingExams: ExamResult[];
  // The sum of the credits of the passed grades
  completedCredits: number;
}

export const FACT_KEYS = ['currentTerm', 'registeredSubjects', 'classesThisWeek', 'upcomingExams', 'completedCredits'] as const;
export type FactKey = (typeof FACT_KEYS)[number];

export type Sensitivity = 'low' | 'medium' | 'high';

export interface FactOf<K extends FactKey> {
  key: K;
  value: FactValues[K];
  source: ModuleId;
  fetchedAt: Date;
  ttlMs: number;
  sensitivity: Sensitivity;
}

export type Fact = { [K in FactKey]: FactOf<K> }[FactKey];

const MINUTE = 60_000;

// The times to live of Section 8.5: 15 minutes for the classes and the exams, one hour for the
// subjects and the credits, and the term with the subjects
export const FACT_TTL_MS: Readonly<Record<FactKey, number>> = {
  currentTerm: 60 * MINUTE,
  registeredSubjects: 60 * MINUTE,
  classesThisWeek: 15 * MINUTE,
  upcomingExams: 15 * MINUTE,
  completedCredits: 60 * MINUTE
};

// The term is a calendar label; the subjects, classes and exams describe the student's term; the
// completed credits are derived from the grades
export const FACT_SENSITIVITY: Readonly<Record<FactKey, Sensitivity>> = {
  currentTerm: 'low',
  registeredSubjects: 'medium',
  classesThisWeek: 'medium',
  upcomingExams: 'medium',
  completedCredits: 'high'
};

export function makeFact<K extends FactKey>(key: K, value: FactValues[K], source: ModuleId, fetchedAt: Date): FactOf<K> {
  return { key, value, source, fetchedAt, ttlMs: FACT_TTL_MS[key], sensitivity: FACT_SENSITIVITY[key] };
}

export function isFresh(fact: Pick<Fact, 'fetchedAt' | 'ttlMs'>, now: Date): boolean {
  return now.getTime() - fact.fetchedAt.getTime() < fact.ttlMs;
}

export function isFactKey(value: unknown): value is FactKey {
  return typeof value === 'string' && (FACT_KEYS as readonly string[]).includes(value);
}
