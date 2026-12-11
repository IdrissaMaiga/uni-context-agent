# Neptun port: what is kept from the Python wrapper and how it is used

Working record, 2 October 2026; sections 4 and 5 brought up to date on Thu 22 Oct 2026, sections 2, 4 and 5 on Tue 27 Oct 2026. Reference: `neptun-api` (Python, MIT, version 0.1.1 of 1 September 2026, local clone `D:\Projects\NeptuneAI`). The design that this note serves is Section 8 of `code/docs/architecture.md`; the recorded response shapes go into `code/docs/neptun-shapes.md` (live check) and later into Appendix A.3 of the thesis.

## 1. What the wrapper is

One class, `NeptunAPI`, with about 1,100 methods over 75 controllers of the Neptun student web (`/ujhallgato/api/`), reverse-engineered from the Angular client. Each method is one line: a GET or POST to a controller action, with the `data` field of the JSON answer unwrapped. Around it: login with two-factor and captcha handling, token renewal, automatic re-login on 401, raw access to any endpoint, a Playwright survey filler, an MCP server with 23 tools and a credential scrubber, and personal grade scripts. Tests: unit tests with mocked responses (among them the HTTP 202 two-factor fixture) and one live smoke test over about 60 read endpoints.

## 2. What the assistant needs

Six read-only tools (architecture note, Section 8.1). The table gives the wrapper method behind each, the endpoint it calls, and the number of requests per tool call. Nothing else of the wrapper is ported.

| Tool | Wrapper methods | Endpoints (all GET unless stated) | Requests per call |
|---|---|---|---|
| `get_profile` | `get_trainings`, `get_dashboard_actual_term`, `get_specialization_list_data` | `MyTrainings` (programme, level, faculty, language of study, enrolment year); `dashboard/actualterm` (current semester and term); `Specialization/GetSpecializationListData` (specialisation, when one is listed) | 3 |
| `get_registered_subjects` | `get_taken_subjects_terms`, `get_taken_subjects` | `TakenSubjects/Terms`; `TakenSubjects?request.termId=…&sortAndPage.firstRow=0&sortAndPage.lastRow=1000` | 2 (1 + 1 per semester asked) |
| `get_grades` | `get_all_grades`, which composes `get_taken_subjects_terms`, `get_taken_subjects` and `get_subject_grade` | `TakenSubjects/Terms`; `TakenSubjects?…` per term; `SubjectCourse/GetSubjectDetails?subjectId=…` per subject, reading `subjectResult` | 1 + terms + subjects (about 47 for six semesters of about 40 subjects) |
| `get_exams` | `get_exam_terms`, `get_exam_subjects`, `get_exams_list`, `get_registered_exams` | `Exam/GetTerms`; `ExamRegistration/GetExamSubjects?termId=…`; `ExamRegistration/GetExamsList?subjectId=…&termId=…` per subject; `ExamRegisteredExams/GetRegisteredExamsList` | 3 + subjects |
| `get_timetable` | `get_registered_courses_terms`, `get_registered_courses`, `get_course_timetable_details` | `RegisteredCourses/GetTerms`; `RegisteredCourses/GetRegisteredCourses?request.termId=…`; `SubjectCourse/GetCourseTimetableDetails?courseId=…` per course (class instances with start, end, weekday and room codes) | 2 + courses |
| `get_messages` | `get_received_messages`, `get_message_posts` | `Message/GetReceivedMessages?firstRow=0&lastRow=50&filterType=0`; `Messages/{id}/Posts` per message | 1 + up to 50 |

Login and session (architecture note, Section 8.2): `POST Account/Authenticate` with `userName`, `password` and `lcid` (1038); an HTTP 202 answer with `isTwoFactorRequired` is answered by the same POST with the six-digit code in `token`; `isCaptchaRequired` without a token stops the link. `POST Account/GetNewTokens` renews the bearer token; `POST account/logout` ends it. The login answer carries `accessToken`, `neptunCode` and `sessionTimeoutInMinutes` (15 on the Óbuda instance). The renewal needs the cookies set at login: with the bearer token alone `Account/GetNewTokens` answers 401, through the login session it answers 200 (live check of 2 October 2026). The client therefore keeps the login cookie jar together with the token.

Facts settled on the Óbuda instance, by the wrapper and by the live check of 2 October 2026 (`code/docs/neptun-shapes.md`):

- Grades come from `subjectResult` of `SubjectCourse/GetSubjectDetails`. The dedicated results endpoints are useless there: `SubjectCourse/GetSubjectResult` answers 404 and `SubjectCourse/GetSubjectResultsList` returns an empty list. One subject that fails must not abort the transcript.
- `TakenSubjects` is paged (`sortAndPage.firstRow`, `sortAndPage.lastRow`) and the first term of `TakenSubjects/Terms` is the "0. félév" row.
- Dates are sent as `YYYY-MM-DDTHH:MM:SS.000`; the calendar takes `studentTrainingIds[i]` when more than one training exists.
- `Messages/{id}/Posts/Processed` marks posts read; it is a write and is never called. The inbox has no `isNew` field but `unreadedPostCount`, and reading `Messages/{id}/Posts` leaves it unchanged, so the message tool does not mark anything read. The posts carry the body as `htmlText`, which the deadline rule reads as text; `recipients[].printName` and `senderName` are never returned.
- `subjectResult` of `SubjectCourse/GetSubjectDetails` has `typeName`, `resultName`, `resultValue` (integer), `passed` (boolean) and two display fields; it is null for a subject without a result.
- `Advancement/GetCurrentSpecializations`, `Advancement/GetGeneralTrainingData`, `Advancement/GetStudyDetails` and `Advancement/GetStudentTrainingTerms` answer 404 on the Óbuda instance. `MyTrainings` carries the training name, level, faculty, language and enrolment year, and `dashboard/actualterm` the current semester number and term.
- `Calendar/GetCalendarEvents` returned no event for the author's account in either semester, with or without `studentTrainingIds[i]`, so the timetable tool reads the registered courses and their class instances instead.
- `ExamRegistration/GetExamsList` listed no occasion for the subjects checked outside the exam period, so its shape is recorded by the author's live check (`pnpm --filter @rag/neptun live-check --shapes`), which prints the raw field names of that list and of the registered exams. Until that run the field names the adapter reads from an occasion row (the start among `startDate`, `examStartDate`, `examDate`, `start` and `date`; the id `examId` or `id`; the registered flag among `isSignedUp`, `isRegistered`, `signedUp`, `registered` and `isStudentSignedUp`) are those of the Angular client and are unverified. Since Tue 27 Oct 2026 the adapter accepts an exam id sent as a number, leaves out the occasions of a subject whose request fails (an expired link still ends the call), and writes the key names, never the values, of the rows it leaves out for want of a known start field to the server log.

## 3. What is left out, and why

- Every write: exam sign-up and change, subject and course registration, course change, request forms (`RequestFormCore`), message replies and recipients, appointments, bank account, personal data, documents, survey filling. The design is read-only by construction (architecture note, Section 1).
- The request-form submission flow is also the weak part of the wrapper: template ids are session-bound GUIDs, one form is active per session, pages advance server-side, and a payload in the wrong format is accepted with HTTP 200 and saved blank. None of this is needed.
- Finances, personal data, documents, student card, theses, Erasmus, dormitory, MeetStreet, publications and the rest of the 75 controllers: no tool reads them.
- Raw access (`raw_get`, `raw_post`, `call_method`): the adapter exposes the six tools and nothing else.
- Automatic re-login with the stored password on 401: the adapter never keeps the password (Section 8.2), so a 401 after a failed renewal ends the link and the student is asked to link again. The web application stores no Neptun password either, so every session links with the student's own login.
- TOTP secrets and code generation: the student types the one-time code on the link screen; no secret is stored.
- The MCP server and the Playwright survey filler.
- `UserInfo` and `Dashboard/GetAverages`: they carry the name and averages, which no tool returns.

Kept as a pattern, not as code: the MCP server's scrubber (credential-bearing keys, JWT and token-in-URL patterns redacted from every result) becomes the last step of the adapter, after the result schemas have already dropped everything the tools do not return.

## 4. The TypeScript package

`code/packages/neptun/`, one package of the pnpm workspace, with no dependency on the web application. Plain functions over one small HTTP client; no 1,100-method class. As built since Wed 14 Oct 2026 (the link renewal and the fixed tool error since Mon 19 Oct):

```
src/
  schemas.ts       the arguments and the result schemas of the six tools, the projections of
                   Section 8.1, as whitelists
  port.ts          NeptunPort: the login contract (200, 202 two-factor, captcha), the six tools,
                   link, unlink, renew; the link record without the password; the errors of an
                   expired link and a failed call
  tools.ts         the six tool definitions for the model over a NeptunPort, each result parsed with
                   its schema; a failed call throws a fixed error and keeps the cause on the server
  deadline.ts      the deadline rule of get_messages
  session.ts       the in-process link store keyed by the session claim, which renews a token close
                   to expiry before a call; the timer that renews an idle link lives in the Neptun
                   module of the profile package (packages/profile/src/neptun-module.ts)
  simulator/       simulator.ts and seed.ts: NeptunPort with seeded data for the fictitious student,
                   same login contract (202 included)
  tools.test.ts, simulator/simulator.test.ts
                   the contract tests: the result schemas satisfied by the simulator, the 202 branch,
                   the expired link, the failed call
```

Built on Thu 22 Oct 2026 (student's decision of that day: real Neptun data everywhere a user or the thesis sees them; the simulator serves the automated tests only), ahead of its week 12 slot; `NEPTUN_MODE=live` is the default:

```
src/live/
  http.ts          base URL, bearer header, the login cookies on every request, JSON in and out, a
                   30 s timeout, the answer unwrapped from its envelope; no credentials after login
  responses.ts     the Zod response schemas of the endpoint answers, from neptun-shapes.md; the two
                   unrecorded shapes (exam occasions, registered exams) kept loose
  endpoints.ts     one function per endpoint of section 2, typed parameters, each answer parsed with
                   its response schema
  scrub.ts         the last step: JSON Web Tokens, the link's token and cookies and the Neptun code
                   redacted from every string that leaves
  adapter.ts       the live adapter: NeptunPort over client and endpoints (the login contract with the
                   202 branch posted as the official client posts it, renewal through the login
                   cookies, logout, the six mappings)
  fixtures.ts, adapter.test.ts
                   the recorded shapes with synthetic values behind a fake student web; the login
                   branches, the renewal, the expired token, the six mappings, the scrubbing
scripts/live-check.ts
                   the live check on the author's own account (pnpm --filter @rag/neptun live-check):
                   the code and password typed at the terminal, the six tools run once, row counts
                   and field names printed, never a value; the raw field names of the two unrecorded
                   shapes; renewal and logout
```

Rules of the port:

1. Only the endpoints of Section 2 exist in the code, as functions of the single file `live/endpoints.ts`. A new endpoint is a new function there with its response schema in `live/responses.ts` and a fixture, not a raw call.
2. Every endpoint answer is parsed with its response schema before use, so a moved or changed endpoint fails loudly in the mapping test and not in an answer to a student.
3. The result schemas are whitelists. A field that is not in the schema does not leave the tool, whatever the endpoint returns.
4. The client holds the bearer token and the base URL only. The password and the one-time code are used for the login request and discarded.
5. One `NeptunPort` for the adapter and the simulator, so the application, the tests and the user acceptance test are written against the same interface.
6. The Neptun module of the student profile (architecture note, Section 8.5) wraps `NeptunPort`. Its `refresh` fills the session's profile context from `get_profile`, `get_registered_subjects`, `get_timetable` and `get_exams`, and from `get_grades` for the completed credits alone (the grade rows are never kept), and the tools answer from that context while its facts are fresh; grades and messages are otherwise read only on request. Since Tue 27 Oct 2026 each scope is read on its own, so one that fails costs its own facts and not those of the others, while an expired link ends the refresh; a data call that Neptun answers as expired ends the link of the session at once; and the timetable arguments are refused beyond a range of 31 days.

## 5. Order of work

- Fri 2 Oct (week 5), done: the live read-only check with the Python wrapper on the author's own account, three logins, each endpoint of Section 2 once, shapes without values in `code/docs/neptun-shapes.md`.
- Wed 14 Oct (week 7), done: the package as built in section 4 (the schemas, the port, the six tools, the deadline rule, the session store, the simulator and the contract tests), with the generation package; the link renewal and the fixed tool error followed on Mon 19 Oct. This record had placed the package in week 11; the build went ahead beside the reading (the student's decision of Mon 12 Oct).
- Thu 22 Oct (week 8), done: the live adapter built as above, ahead of its week 12 slot, tested on the fixtures and deployed with `NEPTUN_MODE=live` as the default (student's decision: real Neptun data everywhere a user or the thesis sees them; the simulator serves the automated tests only). The live check ran the same day at 15:21 (`neptun-shapes.md`, fourth pass): every shape matched the record, the six tools answered, the renewal and the logout worked; the exam lists were empty, so the two shapes are recorded by running the check again with `--shapes` once exam registration opens.
- Tue 27 Oct (week 9), done: the corrections of section 2 and rule 6 (numeric exam ids, a failing subject or scope left out instead of failing the call, the key names of unread occasion rows in the log, the expired answer that ends the link, the 31-day limit of the timetable), with tests.
