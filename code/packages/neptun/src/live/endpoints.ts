import type { z } from 'zod';
import { expectOk, NeptunHttpError, type HttpClient, type LiveSession, type QueryParams } from './http.ts';
import {
  ActualTerm,
  ClassInstances,
  ExamSubjects,
  Inbox,
  LooseRows,
  Posts,
  RegisteredCourses,
  Specialisations,
  SubjectDetails,
  TakenSubjects,
  TermRows,
  Trainings
} from './responses.ts';

// The endpoints of docs/neptun-port.md, Section 2, one function each: the path, its parameters as
// the Angular client sends them, and the response schema the answer is parsed with. Nothing else of
// the student web is reachable from the code (rule 1), and every read is a GET.

async function read<T>(http: HttpClient, session: LiveSession, endpoint: string, schema: z.ZodType<T>, params?: QueryParams): Promise<T> {
  const payload = expectOk(endpoint, await http.get(endpoint, session, params));
  const parsed = schema.safeParse(payload);
  if (!parsed.success) throw new NeptunHttpError(`${endpoint} (an answer of another shape)`, 200);
  return parsed.data;
}

// A list answer that may arrive as the list itself or as an object holding it under some key
function listOf(payload: unknown): unknown[] {
  if (Array.isArray(payload)) return payload;
  if (typeof payload === 'object' && payload !== null) {
    for (const value of Object.values(payload)) if (Array.isArray(value)) return value;
  }
  return [];
}

export const endpoints = {
  // Profile
  trainings: (http: HttpClient, session: LiveSession) => read(http, session, 'MyTrainings', Trainings),
  actualTerm: (http: HttpClient, session: LiveSession) => read(http, session, 'dashboard/actualterm', ActualTerm),
  specialisations: (http: HttpClient, session: LiveSession) => read(http, session, 'Specialization/GetSpecializationListData', Specialisations),

  // Subjects and results
  takenSubjectTerms: (http: HttpClient, session: LiveSession) => read(http, session, 'TakenSubjects/Terms', TermRows),
  takenSubjects: (http: HttpClient, session: LiveSession, termId: string) =>
    read(http, session, 'TakenSubjects', TakenSubjects, { 'request.termId': termId, 'sortAndPage.firstRow': 0, 'sortAndPage.lastRow': 1000, 'sortAndPage.subjectName': 'asc' }),
  subjectDetails: (http: HttpClient, session: LiveSession, subjectId: string) => read(http, session, 'SubjectCourse/GetSubjectDetails', SubjectDetails, { subjectId }),

  // Exams
  examTerms: (http: HttpClient, session: LiveSession) => read(http, session, 'Exam/GetTerms', TermRows),
  examSubjects: (http: HttpClient, session: LiveSession, termId: string) => read(http, session, 'ExamRegistration/GetExamSubjects', ExamSubjects, { termId }),
  examOccasions: async (http: HttpClient, session: LiveSession, subjectId: string, termId: string) =>
    LooseRows.parse(listOf(expectOk('ExamRegistration/GetExamsList', await http.get('ExamRegistration/GetExamsList', session, { subjectId, termId })))),
  registeredExams: async (http: HttpClient, session: LiveSession) =>
    LooseRows.parse(listOf(expectOk('ExamRegisteredExams/GetRegisteredExamsList', await http.get('ExamRegisteredExams/GetRegisteredExamsList', session, { 'sortAndPage.firstRow': 0, 'sortAndPage.lastRow': 9999 })))),

  // Timetable
  courseTerms: (http: HttpClient, session: LiveSession) => read(http, session, 'RegisteredCourses/GetTerms', TermRows),
  registeredCourses: async (http: HttpClient, session: LiveSession, termId: string) =>
    RegisteredCourses.parse(listOf(expectOk('RegisteredCourses/GetRegisteredCourses', await http.get('RegisteredCourses/GetRegisteredCourses', session, { 'request.termId': termId, 'sortAndPage.subjectName': 'asc' })))),
  classInstances: (http: HttpClient, session: LiveSession, courseId: string) => read(http, session, 'SubjectCourse/GetCourseTimetableDetails', ClassInstances, { courseId }),

  // Messages
  inbox: (http: HttpClient, session: LiveSession, lastRow: number) => read(http, session, 'Message/GetReceivedMessages', Inbox, { firstRow: 0, lastRow, filterType: 0 }),
  posts: (http: HttpClient, session: LiveSession, messageId: string) => read(http, session, `Messages/${encodeURIComponent(messageId)}/Posts`, Posts, { messageId })
} as const;
