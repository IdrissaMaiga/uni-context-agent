# Requests of the official Neptun student web, seen in the author's browser

Purpose: to check that the read-only adapter (`packages/neptun/src/live/`) sends the same requests as the official Neptun student web, so that it reads only what a signed-in student sees.

Method: the author signed in to the student web (`https://neptun.uni-obuda.hu/ujhallgato/`) in their own Chrome and opened the pages behind the six tools. The browser's network log of that tab (read through the browser extension, filtered on `/ujhallgato/api/`) recorded every request the official client sent. Nothing was typed into Neptun and nothing was registered, dropped or sent; the only write the client made by itself was saving a table's column order (`ContextUserProfile/SaveColumnOrderType`). Opening the inbox made the client open the newest message. Below are the request paths only; identifiers and query values are left out, and no value from the record is kept.

| Adapter endpoint (Appendix A) | Tool | Seen in the official client | Page that sent it |
|---|---|---|---|
| `MyTrainings` | `get_profile` | yes | Start page |
| `dashboard/actualterm` | `get_profile` | yes | Start page, Results card |
| `Specialization/GetSpecializationListData` | `get_profile` | not seen | The training data page used `RegistrySheet/GetCurrentSpecializations` instead |
| `TakenSubjects/Terms` | `get_registered_subjects`, `get_grades` | yes | Subject, Registered subjects |
| `TakenSubjects` (paged, per term) | `get_registered_subjects`, `get_grades` | yes | Subject, Registered subjects |
| `SubjectCourse/GetSubjectDetails` | `get_grades` | yes | A subject's details |
| `Exam/GetTerms` | `get_exams` | yes | Exams, Take exam and Taken exams |
| `ExamRegistration/GetExamSubjects` | `get_exams` | yes | Exams, Take exam, filter |
| `ExamRegistration/GetExamsList` | `get_exams` | yes | Exams, Take exam |
| `ExamRegisteredExams/GetRegisteredExamsList` | `get_exams` | yes | Exams, Taken exams |
| `RegisteredCourses/GetTerms` | `get_timetable` | yes | Subject, Taken courses |
| `RegisteredCourses/GetRegisteredCourses` | `get_timetable` | yes | Subject, Taken courses |
| `SubjectCourse/GetCourseTimetableDetails` | `get_timetable` | yes | A course, More class schedule information |
| `Message/GetReceivedMessages` | `get_messages` | yes | Messages, Inbox |
| `Messages/{id}/Posts` | `get_messages` | yes | Messages, Inbox (the opened message) |
| `Account/GetNewTokens` (token renewal) | all | yes | Sent by the client itself when its token expired |

Result: 14 of the 15 data endpoints and the token renewal were sent by the official client in the author's own session. `Specialization/GetSpecializationListData` was not sent on the pages opened; it comes from the open-source wrapper the adapter is ported from. The sign-in (`Account/Authenticate`) and the logout (`account/logout`) were not in the log, as the session was signed in before the log started and was not signed out.

Every data request of the official client was a GET request in the same bearer-token session, as the adapter's are; its two POST requests were the token renewal and the saved column order.

## Screenshots

Taken by the author from the browser's developer tools (Network panel, filter `api/`) on the official student web, cropped above the response headers, so that no session cookie and no personal value is in them:

- `registered-subjects.png`: Registered subjects, the request `TakenSubjects` selected (URL, GET, 200 OK).
- `taken-exams-requests.png`: the request list after Taken exams (`GetNewTokens`, `GetTerms`, `GetRegisteredExamsList`).
- `messages.png`: the Messages inbox, the request `Message/GetReceivedMessages` selected; the same picture is Figure A.1 of the thesis.

