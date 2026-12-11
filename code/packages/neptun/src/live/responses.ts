import { z } from 'zod';

// The response schemas of the endpoints the six tools read, written from the shapes recorded on the
// author's own account on 2 October 2026 (docs/neptun-shapes.md). Each names the fields the adapter
// uses and drops the rest; a field recorded as null-able is nullish here. A changed endpoint fails
// in the parse, with the endpoint named, and not in an answer to a student (docs/neptun-port.md,
// rule 2). The shapes of the exam occasions and of the registered exams were not recorded (no
// occasion existed on 2 October), so those two schemas keep every field and the adapter reads the
// known names of the Angular client from them.

// Account/Authenticate (200 and 202): a token on success, the two flags otherwise
export const LoginAnswer = z.object({
  neptunCode: z.string().nullish(),
  accessToken: z.string().nullish(),
  isCaptchaRequired: z.boolean().nullish(),
  isTwoFactorRequired: z.boolean().nullish(),
  sessionTimeoutInMinutes: z.number().nullish()
});

// Account/GetNewTokens (200)
export const RenewAnswer = z.object({
  accessToken: z.string(),
  sessionTimeoutInMinutes: z.number().nullish()
});

// MyTrainings
export const Training = z.object({
  studentTrainingId: z.string(),
  trainingName: z.string(),
  trainingLevel: z.string().nullish(),
  faculty: z.string().nullish(),
  language: z.string().nullish(),
  isArchived: z.boolean().nullish(),
  hasActualTerm: z.boolean().nullish(),
  isClosedTraining: z.boolean().nullish()
});
export const Trainings = z.array(Training);

// dashboard/actualterm
export const ActualTerm = z.object({
  semester: z.number(),
  term: z.string()
});

// Specialization/GetSpecializationListData: an empty list on the author's account, so the fields of
// a row are not recorded; the adapter reads a name from the usual keys
export const Specialisations = z.array(z.record(z.string(), z.unknown()));

// TakenSubjects/Terms, Exam/GetTerms and RegisteredCourses/GetTerms: a term id and its label
export const TermRow = z.object({
  value: z.string(),
  text: z.string()
});
export const TermRows = z.array(TermRow);

// TakenSubjects
export const TakenSubject = z.object({
  subjectId: z.string(),
  subjectName: z.string(),
  subjectCode: z.string(),
  subjectCredit: z.number(),
  requirementType: z.string().nullish(),
  numberOfTimesTakingSubject: z.number().nullish(),
  termId: z.string().nullish()
});
export const TakenSubjects = z.array(TakenSubject);

// SubjectCourse/GetSubjectDetails: the result of the subject, null while it has none
export const SubjectDetails = z.object({
  subjectResult: z
    .object({
      resultName: z.string().nullish(),
      resultValue: z.number().nullish(),
      passed: z.boolean().nullish()
    })
    .nullish()
});

// ExamRegistration/GetExamSubjects
export const ExamSubject = z.object({
  subjectId: z.string(),
  subjectName: z.string(),
  subjectCode: z.string()
});
export const ExamSubjects = z.array(ExamSubject);

// ExamRegistration/GetExamsList and ExamRegisteredExams/GetRegisteredExamsList: shape not recorded
export const LooseRows = z.array(z.record(z.string(), z.unknown()));

// RegisteredCourses/GetRegisteredCourses
export const RegisteredCourse = z.object({
  subjectName: z.string(),
  subjectCode: z.string(),
  courseId: z.string(),
  courseCode: z.string(),
  courseType: z.string().nullish()
});
export const RegisteredCourses = z.array(RegisteredCourse);

// SubjectCourse/GetCourseTimetableDetails: the class instances of one course
export const ClassInstance = z.object({
  startDate: z.string(),
  endDate: z.string(),
  weekDay: z.string().nullish(),
  roomsDatasList: z
    .array(
      z.object({
        roomCode: z.string().nullish(),
        roomName: z.string().nullish()
      })
    )
    .nullish()
});
export const ClassInstances = z.array(ClassInstance);

// Message/GetReceivedMessages
export const Inbox = z.object({
  receivedMessages: z.array(
    z.object({
      messageId: z.string(),
      subject: z.string(),
      lastPostDate: z.string()
    })
  )
});

// Messages/{id}/Posts
export const Posts = z.object({
  posts: z.array(
    z.object({
      htmlText: z.string().nullish(),
      sendDate: z.string().nullish()
    })
  )
});

export type TrainingRow = z.infer<typeof Training>;
export type TermRowValue = z.infer<typeof TermRow>;
export type TakenSubjectRow = z.infer<typeof TakenSubject>;
export type ExamSubjectRow = z.infer<typeof ExamSubject>;
export type RegisteredCourseRow = z.infer<typeof RegisteredCourse>;
export type ClassInstanceRow = z.infer<typeof ClassInstance>;
export type LooseRow = Record<string, unknown>;
