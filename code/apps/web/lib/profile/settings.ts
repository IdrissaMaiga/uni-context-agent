import type { Language, ProfileOrigin } from '@rag/db';

// The settings kept under the account (architecture.md, Sections 4.2 and 8.5): the StudentProfile
// row with the origin of the programme, the specialisation and the semester (`manual`, or `neptun`
// with the time the student confirmed the value), and the version that the ETag reflects. An edit
// must name the version it saw in If-Match and is refused with 412 when the row moved on (Section 3.2).

export type AnswerLanguage = Language;
export type Origin = ProfileOrigin;

export interface ProfileSettings {
  userId: string;
  // The full name kept on the account (User.name); it shares the version of the settings, so an
  // edit of the name is checked against If-Match like the other settings
  name: string | null;
  // The known programme the typed text resolves to (the retrieval filter reads it), and the text
  programme: string | null;
  programmeText: string | null;
  programmeOrigin: Origin;
  programmeConfirmedAt: Date | null;
  specialisation: string | null;
  specialisationText: string | null;
  specialisationOrigin: Origin;
  specialisationConfirmedAt: Date | null;
  semester: number | null;
  semesterOrigin: Origin;
  semesterConfirmedAt: Date | null;
  answerLanguage: AnswerLanguage;
  personalisation: boolean;
  version: number;
  updatedAt: Date;
}

export type SettingsPatch = Partial<Omit<ProfileSettings, 'userId' | 'version' | 'updatedAt'>>;

export const DEFAULT_SETTINGS: Omit<ProfileSettings, 'userId' | 'updatedAt'> = {
  name: null,
  programme: null,
  programmeText: null,
  programmeOrigin: 'manual',
  programmeConfirmedAt: null,
  specialisation: null,
  specialisationText: null,
  specialisationOrigin: 'manual',
  specialisationConfirmedAt: null,
  semester: null,
  semesterOrigin: 'manual',
  semesterConfirmedAt: null,
  answerLanguage: 'hu',
  personalisation: true,
  version: 1
};

export interface SettingsStore {
  // The row of the student, created with the defaults at the first visit
  getOrCreate(userId: string): Promise<ProfileSettings>;
  // Applies the patch only while the row still has the expected version; null when it moved on
  update(userId: string, expectedVersion: number, patch: SettingsPatch, at: Date): Promise<ProfileSettings | null>;
}

// The three settings a module can offer, each with its origin fields
export const ORIGIN_FIELDS = ['programme', 'specialisation', 'semester'] as const;
export type OriginField = (typeof ORIGIN_FIELDS)[number];

export function etagOf(version: number): string {
  return `"${version}"`;
}

// The version named by If-Match: a number from a strong or weak ETag; null when the header is
// missing or malformed, and for "*", which would skip the version check (Section 3.2)
export function ifMatchVersion(header: string | null): number | null {
  if (header === null) return null;
  const value = header.trim();
  const match = /^(?:W\/)?"(\d+)"$/u.exec(value) ?? /^(\d+)$/u.exec(value);
  return match ? Number(match[1]) : null;
}
