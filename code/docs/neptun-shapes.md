# Neptun response shapes (live read-only check)

Recorded on 2 October 2026 on the author's own account at `https://neptun.uni-obuda.hu/ujhallgato/api/`, one call per endpoint, with the Python wrapper `neptun-api` 0.1.1 as the HTTP client. Field names and types only; no value is recorded. Every answer arrives in an envelope whose `data` field holds the payload described below. The endpoints are those of `code/docs/neptun-port.md`, Section 2; the Zod response schemas of the TypeScript package are written from this record.

Does reading a message mark it read (Section 8.1 of the design note)? The inbox has no `isNew` field; it has `unreadedPostCount`. Second pass: reading the posts left unreadedPostCount unchanged on an unread message: the GET does not mark it read.

| Step | Method | Endpoint | HTTP status | Note |
|---|---|---|---|---|
| 1 | POST | `Account/Authenticate` | 200 | envelope: data; body: userName, password, lcid; sessionTimeoutInMinutes = 15 |
| 2 | GET | `MyTrainings` | 200 | envelope: data plus notification (list) |
| 3 | GET | `dashboard/actualterm` | 200 | envelope: data plus notification (list) |
| 4 | GET | `Advancement/GetCurrentSpecializations` | 404 |  |
| 5 | GET | `Advancement/GetGeneralTrainingData` | 404 |  |
| 6 | GET | `TakenSubjects/Terms` | 200 | envelope: data plus notification (list) |
| 7 | GET | `TakenSubjects` | 200 | envelope: data plus notification (list); one term, the latest of TakenSubjects/Terms |
| 8 | GET | `SubjectCourse/GetSubjectDetails` | 200 | envelope: data plus notification (list); one subject of step 7 |
| 9 | GET | `Exam/GetTerms` | 200 | envelope: data plus notification (list) |
| 10 | GET | `ExamRegistration/GetExamSubjects` | 200 | envelope: data plus notification (list); the latest term of Exam/GetTerms |
| 11 | GET | `ExamRegistration/GetExamsList` | 200 | envelope: data plus notification (list); one subject of step 10 |
| 12 | GET | `ExamRegisteredExams/GetRegisteredExamsList` | 200 | envelope: data plus notification (list) |
| 13 | GET | `Calendar/GetCalendarEvents` | 200 | envelope: data plus notification (list); the current week, classes only |
| 14 | GET | `Message/GetReceivedMessages` | 200 | envelope: data plus notification (list) |
| 17a | POST | `Account/GetNewTokens` | 401 | sent with the bearer token alone, no cookies: not renewed |
| 17b | POST | `Account/GetNewTokens` | 200 | sent through the login session, cookies included: renewed |
| 18 | POST | `account/logout` | 200 | envelope: data plus notification (list) |

## Shapes

### 1. POST `Account/Authenticate` (200)

```
neptunCode: string
accessToken: string
numberOfDaysUntilADPasswordExpires: integer
isCaptchaRequired: boolean
isTwoFactorRequired: boolean
sessionTimeoutInMinutes: integer
```

### 2. GET `MyTrainings` (200)

```
list of:
  studentTrainingId: string (uuid)
  startingDate: string (date-time)
  code: string
  enrolmentYear: string
  faculty: string
  trainingName: string
  isArchived: boolean
  trainingLevel: string
  language: string
  hasTermForTraining: boolean
  hasActualTerm: boolean
  isClosedTraining: boolean
  actualTermId: string (uuid)
```

### 3. GET `dashboard/actualterm` (200)

```
termDataStatus: string
financialStatus: string
semester: integer
registration: string (date-time)
closing: null
class: string (empty)
usedSupportedSemestersInTotal: integer
studentTrainingTermDataId: string (uuid)
term: string
termId: integer
```

### 4. GET `Advancement/GetCurrentSpecializations` (404)

```
message: string
```

### 5. GET `Advancement/GetGeneralTrainingData` (404)

```
message: string
```

### 6. GET `TakenSubjects/Terms` (200)

```
list of:
  creditSum: integer
  completedCredit: integer
  isClosed: boolean
  value: string (uuid)
  text: string
```

### 7. GET `TakenSubjects` (200)

```
list of:
  indexLineId: string (uuid)
  subjectId: string (uuid)
  subjectName: string
  subjectCode: string
  subjectCredit: integer
  requirementType: string
  numberOfTimesTakingSubject: integer
  termId: string (uuid)
  isSubjectSignOutDisabled: boolean
  uiDisplayState:
    type: integer
    reasons:
      [] (empty list)
```

### 8. GET `SubjectCourse/GetSubjectDetails` (200)

```
id: string (uuid)
indexlineId: string (uuid)
subjectName: string
subjectCode: string
originalSubjectName: string (empty)
credit: integer
signupType: string
requirementType: string
preRequirement: string (empty)
finalRequirement: string (empty)
ownerPrintName: string
interiorOrganization: string
administrativeOrganization: string
classesPerWeek:
  list of:
    courseType: string
    classesPerWeek: integer
classesPerTerm:
  [] (empty list)
recommendedTerm: integer
minTermNumber: null
maxTermNumber: null
webAddress: string
note: string
description: string (empty)
studentsTabIsVisible: boolean
downloadSubjectThematicsEnabled: boolean
isRatingEnabled: boolean
virtualSpaceId: string (uuid)
canPanoptoBeOpened: boolean
isTabularRequirements: boolean
isGeneralRequirements: boolean
isMinMaxTermNumberVisilbe: boolean
curriculumTemplateLineId: string (uuid)
termId: string (uuid)
curriculumTemplateName: null
resultsCount: integer
curriculumTemplateId: string (uuid)
subjectStatus:
  isWaiting: boolean
  isCompleted: boolean
  isRequirementNotCompleted: boolean
  isAcknowledged: boolean
  isRegistered: boolean
  hasNoRegisteredCourse: boolean
  statusText: string
linkCounts:
  subjectCourseCount: integer
  subjectTopicCount: integer
  lectureNoteCount: integer
  studentCount: integer
  electricCurriculumCount: integer
  subjectPrerequirementCount: integer
subjectResult: null
isCompleted: boolean
isRetakeableCompletedSubject: boolean
```

### 9. GET `Exam/GetTerms` (200)

```
list of:
  value: string (uuid)
  text: string
```

### 10. GET `ExamRegistration/GetExamSubjects` (200)

```
list of:
  subjectId: string (uuid)
  subjectName: string
  subjectCode: string
```

### 11. GET `ExamRegistration/GetExamsList` (200)

```
[] (empty list)
```

### 12. GET `ExamRegisteredExams/GetRegisteredExamsList` (200)

```
[] (empty list)
```

### 13. GET `Calendar/GetCalendarEvents` (200)

```
[] (empty list)
```

### 14. GET `Message/GetReceivedMessages` (200)

```
receivedMessages:
  list of:
    messageId: string (uuid)
    senderUserId: string (uuid)
    isCurrentUserMessageCreator: boolean
    senderName: string
    isSystemMessage: boolean
    subject: string
    lastPostDate: string (date-time)
    unreadedPostCount: integer
    hasAttachment: boolean
    taskId: null
    taskName: string (empty)
    taskDeadlineType: null
    uiDisplayState:
      type: integer
      reasons:
        [] (empty list)
messagePrintFormType: string (uuid)
isCommunicationEnabled: boolean
```

### 17a. POST `Account/GetNewTokens` (401)

```
(no JSON body)```

### 17b. POST `Account/GetNewTokens` (200)

```
accessToken: string
sessionTimeoutInMinutes: integer
```

### 18. POST `account/logout` (200)

```
null
```

## Second pass, the same day

A second login for the shapes the first pass could not record: an earlier term with results, a spring week with classes, and the profile endpoint candidates.

| Step | Method | Endpoint | HTTP status | Note |
|---|---|---|---|---|
| 19 | GET | `Message/GetReceivedMessages` | 200 |  |
| 20 | GET | `Messages/{id}/Posts` | 200 | one message of step 19, an unread one if any |
| 21 | GET | `Message/GetReceivedMessages` | 200 | read again after step 20 |
| 22 | GET | `TakenSubjects/Terms` | 200 |  |
| 23 | GET | `SubjectCourse/GetSubjectDetails` | 200 | a subject of an earlier term with a result |
| 24 | GET | `Calendar/GetCalendarEvents` | 200 | the spring semester of 2026, every event type |
| 26 | GET | `Exam/GetTerms` | 200 |  |
| 28 | GET | `ExamRegistration/GetExamsList` | not recorded | no exam occasion listed for the first four subjects of the earlier terms |
| 29 | GET | `Calendar/GetStudentTrainings` | 200 |  |
| 30 | GET | `Advancement/GetStudyDetails` | 404 |  |
| 31 | GET | `Advancement/GetStudentTrainingTerms` | 404 |  |
| 32 | GET | `Specialization/GetSpecializationListData` | 200 |  |
| 33 | POST | `account/logout` | 200 |  |

### Shapes of the second pass

### 19. GET `Message/GetReceivedMessages` (200)

```
receivedMessages:
  list of:
    messageId: string (uuid)
    senderUserId: string (uuid)
    isCurrentUserMessageCreator: boolean
    senderName: string
    isSystemMessage: boolean
    subject: string
    lastPostDate: string (date-time)
    unreadedPostCount: integer
    hasAttachment: boolean
    taskId: null
    taskName: string (empty)
    taskDeadlineType: null
    uiDisplayState:
      type: integer
      reasons:
        [] (empty list)
messagePrintFormType: string (uuid)
isCommunicationEnabled: boolean
```

### 20. GET `Messages/{id}/Posts` (200)

```
messageData:
  isCurrentUserMessageOwner: boolean
  isSecretMessage: boolean
  isSystemMessage: boolean
  isReplyEnabled: boolean
  description: string (empty)
  endDate: null
  subject: string
  taskId: null
  taskName: null
  taskDeadlineType: null
recipients:
  list of:
    userId: string (uuid)
    printName: string
posts:
  list of:
    postId: string (uuid)
    parentPostId: null
    senderUserId: string (uuid)
    plainTextPreview: null
    htmlText: string
    sendDate: string (date-time)
    expectedAttachmentsDeletionDate: null
    attachments:
      [] (empty list)
    isRead: boolean
```

### 21. GET `Message/GetReceivedMessages` (200)

```
receivedMessages:
  list of:
    messageId: string (uuid)
    senderUserId: string (uuid)
    isCurrentUserMessageCreator: boolean
    senderName: string
    isSystemMessage: boolean
    subject: string
    lastPostDate: string (date-time)
    unreadedPostCount: integer
    hasAttachment: boolean
    taskId: null
    taskName: string (empty)
    taskDeadlineType: null
    uiDisplayState:
      type: integer
      reasons:
        [] (empty list)
messagePrintFormType: string (uuid)
isCommunicationEnabled: boolean
```

### 22. GET `TakenSubjects/Terms` (200)

```
list of:
  creditSum: integer
  completedCredit: integer
  isClosed: boolean
  value: string (uuid)
  text: string
```

### 23. GET `SubjectCourse/GetSubjectDetails` (200)

```
id: string (uuid)
indexlineId: string (uuid)
subjectName: string
subjectCode: string
originalSubjectName: string (empty)
credit: integer
signupType: string
requirementType: string
preRequirement: string (empty)
finalRequirement: string (empty)
ownerPrintName: string
interiorOrganization: string
administrativeOrganization: string (empty)
classesPerWeek:
  list of:
    courseType: string
    classesPerWeek: integer
classesPerTerm:
  [] (empty list)
recommendedTerm: integer
minTermNumber: null
maxTermNumber: null
webAddress: string
note: string
description: string (empty)
studentsTabIsVisible: boolean
downloadSubjectThematicsEnabled: boolean
isRatingEnabled: boolean
virtualSpaceId: string (uuid)
canPanoptoBeOpened: boolean
isTabularRequirements: boolean
isGeneralRequirements: boolean
isMinMaxTermNumberVisilbe: boolean
curriculumTemplateLineId: string (uuid)
termId: string (uuid)
curriculumTemplateName: null
resultsCount: integer
curriculumTemplateId: string (uuid)
subjectStatus:
  isWaiting: boolean
  isCompleted: boolean
  isRequirementNotCompleted: boolean
  isAcknowledged: boolean
  isRegistered: boolean
  hasNoRegisteredCourse: boolean
  statusText: string
linkCounts:
  subjectCourseCount: integer
  subjectTopicCount: integer
  lectureNoteCount: integer
  studentCount: integer
  electricCurriculumCount: integer
  subjectPrerequirementCount: integer
subjectResult:
  typeName: string
  resultName: string
  resultValue: integer
  passed: boolean
  resultIcon: integer
  resultColor: integer
isCompleted: boolean
isRetakeableCompletedSubject: boolean
```

### 24. GET `Calendar/GetCalendarEvents` (200)

```
[] (empty list)
```

### 26. GET `Exam/GetTerms` (200)

```
list of:
  value: string (uuid)
  text: string
```

### 29. GET `Calendar/GetStudentTrainings` (200)

```
list of:
  actualStudentTraining: boolean
  studentTrainingId: string (uuid)
  studentTrainingName: string
```

### 30. GET `Advancement/GetStudyDetails` (404)

```
message: string
```

### 31. GET `Advancement/GetStudentTrainingTerms` (404)

```
message: string
```

### 32. GET `Specialization/GetSpecializationListData` (200)

```
[] (empty list)
```

## Third pass, the same day

A third login for the timetable: the calendar with the training id, and the registered courses with their details.

| Step | Method | Endpoint | HTTP status | Note |
|---|---|---|---|---|
| 34 | GET | `Calendar/GetCalendarEvents` | 200 | the spring semester of 2026, every event type, with studentTrainingIds[0] |
| 35 | GET | `RegisteredCourses/GetTerms` | 200 |  |
| 36 | GET | `RegisteredCourses/GetRegisteredCourses` | 200 | a term of RegisteredCourses/GetTerms, the latest with courses |
| 37 | GET | `SubjectCourse/GetCourseDetails` | 200 | one course of step 36 |
| 38 | GET | `SubjectCourse/GetCourseTimetableDetails` | 200 | the same course |
| 39 | POST | `account/logout` | 200 |  |

### Shapes of the third pass

### 34. GET `Calendar/GetCalendarEvents` (200)

```
[] (empty list)
```

### 35. GET `RegisteredCourses/GetTerms` (200)

```
list of:
  value: string (uuid)
  text: string
```

### 36. GET `RegisteredCourses/GetRegisteredCourses` (200)

```
list of:
  subjectId: string (uuid)
  subjectName: string
  subjectCode: string
  courseId: string (uuid)
  courseCode: string
  courseType: string
  courseTypeIdentifier: string (empty)
  classesPerTimeUnit: integer
  timeTableInformation: string
  courseTutor: string
  rankingOrder: null
  maxLimit: integer
  faculty: string
  requiresApproval: boolean
  notStart: boolean
  isWaiting: boolean
  score: null
  teachingMethod: string
  indexlineId: string (uuid)
  isRanked: boolean
  uiDisplayState:
    type: integer
    reasons:
      [] (empty list)
```

### 37. GET `SubjectCourse/GetCourseDetails` (200)

```
courseCode: string
subjectName: string
subjectCode: string
courseType: string
courseTypeidentifier: string (empty)
examType: string
courseTimetableInformation: string
courseLanguage: string
courseTerm: string
courseSignInRequirementText: string (empty)
courseClassesPerWeek: integer
courseClassesPerTerm: integer
coursePrice: integer
courseURL: string (empty)
courseNote: string (empty)
courseDescription: string (empty)
virtualSpaceId: null
tutors: string
isOnline: boolean
teachingMethod: string
extraFields:
  [] (empty list)
courseStrength: integer
courseMinLimit: integer
courseMaxLimit: integer
courseStrengthFromCurriculum: integer
courseMaxLimitFromCurriculum: null
courseStrengthFromOthers: integer
courseMaxLimitFromOthers: null
courseWaitingStrengthFromOthers: integer
courseMaxWaitingStrengthFromOthers: null
subjectCourseStrength: integer
subjectCourseMaxStrength: null
courseWaitingStrength: integer
courseMaxWaitingStrength: integer
courseWaitingStrengthFromCurriculum: integer
courseMaxWaitingStrengthFromCurriculum: null
isStudentTabVisible: boolean
isUnderRanking: boolean
canPanoptoBeOpened: boolean
rankingOrder: null
rankingPoint1: null
rankingPoint2: null
expectedRankigPoint: integer
isCompleted: boolean
```

### 38. GET `SubjectCourse/GetCourseTimetableDetails` (200)

```
list of:
  startDate: string (date-time)
  endDate: string (date-time)
  roomsDatasList:
    list of:
      roomName: null
      roomCode: string
  tutorsNameList:
    list of string
  attendanceTypeId: null
  attendanceTypeName: string (empty)
  weekDay: string
  classInstanceId: string (uuid)
  uiDisplayState:
    type: integer
    reasons:
      list of string (empty)
```

## Fourth pass, 22 October 2026, through the TypeScript adapter

Run on 22 October 2026 at 15:21 with `pnpm --filter @rag/neptun live-check --shapes` on the author's own account, through the live adapter of `packages/neptun/src/live/` instead of the Python wrapper: one login (HTTP 200, two login cookies, a 15-minute token), the six tools once, the raw shape of every endpoint the tools read, one renewal through the login session (200) and the logout (200). Every shape matched the record above field for field (`MyTrainings`, `dashboard/actualterm`, `Specialization/GetSpecializationListData`, `TakenSubjects/Terms`, `TakenSubjects`, `SubjectCourse/GetSubjectDetails` with a `subjectResult`, `Exam/GetTerms`, `RegisteredCourses/GetTerms`, `RegisteredCourses/GetRegisteredCourses`, `SubjectCourse/GetCourseTimetableDetails`, `Message/GetReceivedMessages`, `Messages/{id}/Posts`), so the response schemas of the adapter stand. The tools: `get_profile` 1 row, with the current term as the dashboard names it; `get_registered_subjects` 2 rows; `get_grades` 42 rows over 7 terms, 34 of them with a result, in 2.0 s; `get_exams` 0 rows; `get_timetable` 2 rows for the week; `get_messages` 28 rows of the 50 read, in 1.3 s.

| Step | Method | Endpoint | HTTP status | Note |
|---|---|---|---|---|
| 40 | GET | `ExamRegistration/GetExamsList` | 200 | `[]` for both subjects of 2026/27/1: no occasion listed yet (the exam period starts on 14 December) |
| 41 | GET | `ExamRegisteredExams/GetRegisteredExamsList` | 200 | `[]` |

The two shapes stay unrecorded until Neptun lists exam occasions; the check records them by itself when it is run again after exam registration opens. Until then the adapter reads the field names of the Angular client from those rows (`packages/neptun/src/live/adapter.ts`).
