import { z } from 'zod';

// The six read-only tools of architecture.md, Section 8.1: their arguments and their result
// schemas. The result schemas are projections chosen by the design, not endpoint answers: the
// simulator produces them directly and the live adapter (live/adapter.ts) maps the recorded endpoint
// shapes of docs/neptun-shapes.md onto them. They are whitelists: a field that is not named here is
// dropped by the parse, whatever the port returned (docs/neptun-port.md, rule 3). No result carries
// the student's name, Neptun code, lecturers, examiners or senders.

// A term as Neptun labels it, e.g. "2026/27/1"
export const TermSchema = z.string().regex(/^\d{4}\/\d{2}\/[12]$/u, 'a term such as 2026/27/1');
const IsoDate = z.iso.date();
const Clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/u, 'a time such as 08:00');

export const ProfileResultSchema = z.object({
  programme: z.string(),
  specialisation: z.string().nullable(),
  // The semester number of the student and the term it falls in (dashboard/actualterm)
  currentSemester: z.number().int().min(0),
  currentTerm: TermSchema,
  languageOfStudy: z.string()
});

export const RegisteredSubjectResultSchema = z.object({
  subjectCode: z.string(),
  subjectName: z.string(),
  credits: z.number().int().min(0),
  courseType: z.string(),
  semester: TermSchema
});

export const GradeResultSchema = z.object({
  subjectCode: z.string(),
  subjectName: z.string(),
  semester: TermSchema,
  credits: z.number().int().min(0),
  // Null while the subject has no result (subjectResult is null)
  grade: z.number().int().min(1).max(5).nullable(),
  gradeName: z.string().nullable(),
  passed: z.boolean().nullable(),
  attempt: z.number().int().min(1)
});

export const ExamResultSchema = z.object({
  subjectCode: z.string(),
  subjectName: z.string(),
  date: IsoDate,
  time: Clock,
  room: z.string(),
  // True when the student is registered for this occasion
  registered: z.boolean()
});

export const LessonResultSchema = z.object({
  subjectCode: z.string(),
  subjectName: z.string(),
  date: IsoDate,
  day: z.enum(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']),
  start: Clock,
  end: Clock,
  room: z.string(),
  group: z.string()
});

export const MessageResultSchema = z.object({
  subject: z.string(),
  date: IsoDate,
  // The sentences of the body that carry a date or a deadline expression, in the order of the body
  // and at most MAX_MESSAGE_SENTENCES of them; empty when only the subject line matched the rule
  sentences: z.array(z.string())
});

export type ProfileResult = z.infer<typeof ProfileResultSchema>;
export type RegisteredSubjectResult = z.infer<typeof RegisteredSubjectResultSchema>;
export type GradeResult = z.infer<typeof GradeResultSchema>;
export type ExamResult = z.infer<typeof ExamResultSchema>;
export type LessonResult = z.infer<typeof LessonResultSchema>;
export type MessageResult = z.infer<typeof MessageResultSchema>;

export const NoArguments = z.object({});
export const SemesterArguments = z.object({
  semester: TermSchema.optional().describe('A term such as 2026/27/1; omit it for the default')
});
export const TimetableArguments = z
  .object({
    from: IsoDate.optional().describe('First day, YYYY-MM-DD; omit both dates for the current week'),
    to: IsoDate.optional().describe('Last day, YYYY-MM-DD, at most 31 days after the first')
  })
  .refine(range => !range.from || !range.to || range.from <= range.to, 'the first day must not be after the last day')
  .refine(
    range => !range.from || !range.to || (Date.parse(`${range.to}T00:00:00Z`) - Date.parse(`${range.from}T00:00:00Z`)) / 86_400_000 <= 30,
    'a range covers at most 31 days; ask for a longer range in parts'
  );

export type SemesterArgs = z.infer<typeof SemesterArguments>;
export type TimetableArgs = z.infer<typeof TimetableArguments>;
