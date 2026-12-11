import { findProgramme, isKnownProgramme, matchProgramme, matchSpecialisation, specialisationAllowed } from '@rag/shared';
import { z } from 'zod';
import { MAX_SEMESTER, NOT_CHOSEN, PROFILE_FIELDS, type ProfileField } from './field-constants.ts';

// The basic profile a student gives at registration and on the completion page (architecture.md,
// Section 8.5): the full name, the programme, the specialisation, the current semester and the
// answer language. The programme and the specialisation are free text that the student types (the
// forms suggest the known values; student's decision, Mon 19 October 2026): any text of 2 to 120
// characters is accepted and kept as typed. storedProfileFields() resolves it to a known programme
// and specialisation (case, accents and spacing do not count; labels and aliases match). The
// resolved programme is the value the retrieval filter reads; typed text that names no known
// programme keeps the column null, so no programme filter applies and no answer is hidden. The
// specialisation is optional: empty is "not chosen yet". Form posts send strings, so the semester
// is read from text. This module is for the server and the tests; the client components take the
// options as props and the constants from field-constants.ts, which imports nothing.

export { MAX_SEMESTER, NOT_CHOSEN, PROFILE_FIELDS, type ProfileField };

export const MIN_TEXT = 2;
export const MAX_TEXT = 120;

export const FIELD_MESSAGES: Record<ProfileField, string> = {
  name: 'Enter your full name.',
  programme: `Type your programme, ${MIN_TEXT} to ${MAX_TEXT} characters.`,
  specialisation: `Type your specialisation in ${MIN_TEXT} to ${MAX_TEXT} characters, or leave it empty if you have not chosen one yet.`,
  semester: `Enter your current semester, 1 to ${MAX_SEMESTER}.`,
  answerLanguage: 'Choose Hungarian or English.'
};

export const NameSchema = z.string().trim().min(1, FIELD_MESSAGES.name).max(200, 'Use at most 200 characters for the name.');

// The programme as typed: trimmed, inner runs of spaces kept as one
export const ProgrammeTextSchema = z
  .string(FIELD_MESSAGES.programme)
  .transform(value => value.replace(/\s+/gu, ' ').trim())
  .pipe(z.string().min(MIN_TEXT, FIELD_MESSAGES.programme).max(MAX_TEXT, FIELD_MESSAGES.programme));

// The specialisation as typed; empty (or the former "not chosen yet" value) is null
export const SpecialisationTextSchema = z
  .string(FIELD_MESSAGES.specialisation)
  .transform(value => value.replace(/\s+/gu, ' ').trim())
  .transform(value => (value === '' || value === NOT_CHOSEN ? null : value))
  .refine(value => value === null || (value.length >= MIN_TEXT && value.length <= MAX_TEXT), FIELD_MESSAGES.specialisation);

export const profileFieldsShape = {
  name: NameSchema,
  programme: ProgrammeTextSchema,
  specialisation: SpecialisationTextSchema.optional().transform(value => value ?? null),
  semester: z.coerce.number(FIELD_MESSAGES.semester).int(FIELD_MESSAGES.semester).min(1, FIELD_MESSAGES.semester).max(MAX_SEMESTER, FIELD_MESSAGES.semester),
  answerLanguage: z.enum(['hu', 'en'], FIELD_MESSAGES.answerLanguage)
};

// Kept for the registration schema, which refines with it: any specialisation text is accepted
// now, so there is nothing to check across the two fields
export function checkSpecialisation(_data: { programme: string; specialisation: string | null }, _context: z.RefinementCtx): void {}

export const ProfileFieldsInput = z.object(profileFieldsShape);
export type ProfileFieldsInput = z.infer<typeof ProfileFieldsInput>;

export interface StoredProgrammeFields {
  // The known programme, the value the retrieval filter reads; null when the text names none
  programme: string | null;
  programmeText: string | null;
  // The known specialisation when the text names one, the text itself otherwise
  specialisation: string | null;
  specialisationText: string | null;
}

// The columns of StudentProfile for a typed programme and specialisation
export function storedProgrammeFields(programmeText: string | null, specialisationText: string | null): StoredProgrammeFields {
  const programme = matchProgramme(programmeText);
  const specialisation = matchSpecialisation(specialisationText, programme);
  return {
    programme: programme?.value ?? null,
    programmeText,
    specialisation: specialisation?.value ?? specialisationText,
    specialisationText
  };
}

export function storedProfileFields(fields: Pick<ProfileFieldsInput, 'programme' | 'specialisation'>): StoredProgrammeFields {
  return storedProgrammeFields(fields.programme, fields.specialisation);
}

// The first message of each field that failed, for the form to show beside the field
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const issue of error.issues) {
    const field = issue.path[0];
    if (typeof field === 'string' && !(field in errors)) errors[field] = issue.message;
  }
  return errors;
}

export { findProgramme, isKnownProgramme, matchProgramme, matchSpecialisation, specialisationAllowed };
