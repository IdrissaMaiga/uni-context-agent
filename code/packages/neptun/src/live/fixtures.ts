// Fixtures of the live adapter's tests: the recorded shapes of docs/neptun-shapes.md with synthetic
// values. Nothing here belongs to a real student; ids are made up, names are those of the F
// curriculum in the corpus snapshot, dates fall in the term 2026/27/1.

export const TOKEN = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJzeW50aGV0aWMiLCJleHAiOjF9.c3ludGhldGljLXNpZ25hdHVyZS12YWx1ZQ';
export const RENEWED_TOKEN = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJyZW5ld2VkIiwiZXhwIjoyfQ.cmVuZXdlZC1zaWduYXR1cmUtdmFsdWUtMQ';
export const NEPTUN_CODE = 'ABC123';
export const PASSWORD = 'correct horse battery staple';
export const ONE_TIME_CODE = '654321';
export const LOGIN_COOKIE = 'ASP.NET_SessionId=synthetic-session-id';

export const TERM_NOW = { id: 'term-2026-27-1', label: '2026/27/1' };
export const TERM_SPRING = { id: 'term-2025-26-2', label: '2025/26/2' };

export const login = {
  success: { data: { neptunCode: NEPTUN_CODE.toLowerCase(), accessToken: TOKEN, numberOfDaysUntilADPasswordExpires: 90, isCaptchaRequired: false, isTwoFactorRequired: false, sessionTimeoutInMinutes: 15 } },
  twoFactorChallenge: { data: { neptunCode: null, accessToken: null, numberOfDaysUntilADPasswordExpires: 0, isCaptchaRequired: false, isTwoFactorRequired: true, sessionTimeoutInMinutes: 0 }, notification: [] },
  captcha: { data: { neptunCode: null, accessToken: null, numberOfDaysUntilADPasswordExpires: 0, isCaptchaRequired: true, isTwoFactorRequired: false, sessionTimeoutInMinutes: 0 } },
  badPassword: { modelStateErrors: [{ key: 'password', errors: ['Hibás felhasználónév vagy jelszó'] }] },
  renewed: { data: { accessToken: RENEWED_TOKEN, sessionTimeoutInMinutes: 15 } }
};

export const trainings = {
  data: [
    {
      studentTrainingId: 'training-1',
      startingDate: '2024-09-01T00:00:00',
      code: 'MINF-BSC-F',
      enrolmentYear: '2024',
      faculty: 'Neumann János Informatikai Kar',
      trainingName: 'Mérnökinformatikus BSc (nappali, F tanterv)',
      isArchived: false,
      trainingLevel: 'BSc',
      language: 'magyar',
      hasTermForTraining: true,
      hasActualTerm: true,
      isClosedTraining: false,
      actualTermId: TERM_NOW.id
    }
  ],
  notification: []
};

export const actualTerm = {
  data: { termDataStatus: 'Aktív', financialStatus: 'Rendezett', semester: 5, registration: '2026-09-01T00:00:00', closing: null, class: '', usedSupportedSemestersInTotal: 4, studentTrainingTermDataId: 'termdata-1', term: '2026/27/1', termId: 12 },
  notification: []
};

export const specialisations = { data: [], notification: [] };

export const takenSubjectTerms = {
  data: [
    { creditSum: 0, completedCredit: 0, isClosed: true, value: 'term-0', text: '0. félév' },
    { creditSum: 30, completedCredit: 26, isClosed: true, value: TERM_SPRING.id, text: TERM_SPRING.label },
    { creditSum: 28, completedCredit: 0, isClosed: false, value: TERM_NOW.id, text: `${TERM_NOW.label} (aktuális)` }
  ],
  notification: []
};

const taken = (subjectId: string, code: string, name: string, credit: number, type: string, termId: string, times = 1) => ({
  indexLineId: `index-${subjectId}`,
  subjectId,
  subjectName: name,
  subjectCode: code,
  subjectCredit: credit,
  requirementType: type,
  numberOfTimesTakingSubject: times,
  termId,
  isSubjectSignOutDisabled: true,
  uiDisplayState: { type: 0, reasons: [] }
});

export const takenSubjectsByTerm: Record<string, unknown> = {
  [TERM_SPRING.id]: {
    data: [
      taken('subject-an1', 'NMXAN1HBNF', 'Analízis I.', 4, 'Vizsga', TERM_SPRING.id),
      taken('subject-dm1', 'NMXDM1HBNF', 'Diszkrét matematika és lineáris algebra', 4, 'Vizsga', TERM_SPRING.id)
    ],
    notification: []
  },
  [TERM_NOW.id]: {
    data: [taken('subject-aa1', 'NSXAA1HBNF', 'Algoritmusok és adatszerkezetek', 5, 'Vizsga', TERM_NOW.id), taken('subject-dm1b', 'NMXDM1HBNF', 'Diszkrét matematika és lineáris algebra', 4, 'Vizsga', TERM_NOW.id, 2)],
    notification: []
  }
};

const details = (code: string, name: string, credit: number, result: { typeName: string; resultName: string; resultValue: number; passed: boolean } | null) => ({
  data: {
    id: `subject-${code}`,
    indexlineId: `index-${code}`,
    subjectName: name,
    subjectCode: code,
    originalSubjectName: '',
    credit,
    signupType: 'Normál',
    requirementType: 'Vizsga',
    preRequirement: '',
    finalRequirement: '',
    ownerPrintName: 'Dr. Példa Tanár',
    interiorOrganization: 'NIK',
    administrativeOrganization: '',
    classesPerWeek: [{ courseType: 'Elmélet', classesPerWeek: 2 }],
    classesPerTerm: [],
    recommendedTerm: 3,
    minTermNumber: null,
    maxTermNumber: null,
    webAddress: '',
    note: '',
    description: '',
    studentsTabIsVisible: true,
    downloadSubjectThematicsEnabled: false,
    isRatingEnabled: false,
    virtualSpaceId: 'space-1',
    canPanoptoBeOpened: false,
    isTabularRequirements: false,
    isGeneralRequirements: true,
    isMinMaxTermNumberVisilbe: false,
    curriculumTemplateLineId: 'line-1',
    termId: TERM_NOW.id,
    curriculumTemplateName: null,
    resultsCount: result ? 1 : 0,
    curriculumTemplateId: 'template-1',
    subjectStatus: { isWaiting: false, isCompleted: Boolean(result?.passed), isRequirementNotCompleted: false, isAcknowledged: false, isRegistered: true, hasNoRegisteredCourse: false, statusText: '' },
    linkCounts: { subjectCourseCount: 1, subjectTopicCount: 0, lectureNoteCount: 0, studentCount: 40, electricCurriculumCount: 0, subjectPrerequirementCount: 0 },
    subjectResult: result ? { ...result, resultIcon: 1, resultColor: 1 } : null,
    isCompleted: Boolean(result?.passed),
    isRetakeableCompletedSubject: false
  },
  notification: []
});

export const subjectDetailsById: Record<string, unknown> = {
  'subject-an1': details('NMXAN1HBNF', 'Analízis I.', 4, { typeName: 'Vizsga', resultName: 'jó (4)', resultValue: 4, passed: true }),
  'subject-dm1': details('NMXDM1HBNF', 'Diszkrét matematika és lineáris algebra', 4, { typeName: 'Vizsga', resultName: 'elégtelen (1)', resultValue: 1, passed: false }),
  'subject-aa1': details('NSXAA1HBNF', 'Algoritmusok és adatszerkezetek', 5, null)
  // subject-dm1b: no fixture, so its details answer HTTP 500 in the tests
};

export const examTerms = { data: [{ value: TERM_SPRING.id, text: TERM_SPRING.label }, { value: TERM_NOW.id, text: TERM_NOW.label }], notification: [] };
export const examSubjects = { data: [{ subjectId: 'subject-aa1', subjectName: 'Algoritmusok és adatszerkezetek', subjectCode: 'NSXAA1HBNF' }], notification: [] };
// The occasion shape was not recorded; the fixture uses the names of the Angular client
export const examOccasions = {
  data: [
    { examId: 'exam-1', subjectCode: 'NSXAA1HBNF', subjectName: 'Algoritmusok és adatszerkezetek', startDate: '2026-12-18T10:00:00', endDate: '2026-12-18T12:00:00', roomsDatasList: [{ roomName: null, roomCode: 'BA.0.13' }], isSignedUp: false },
    { examId: 'exam-2', subjectCode: 'NSXAA1HBNF', subjectName: 'Algoritmusok és adatszerkezetek', startDate: '2027-01-12T10:00:00', endDate: '2027-01-12T12:00:00', roomsDatasList: [{ roomName: null, roomCode: 'BA.0.13' }] },
    { examId: 'exam-3', note: 'an occasion without a start, which the adapter leaves out' }
  ],
  notification: []
};
export const registeredExams = { data: [{ examId: 'exam-2', subjectCode: 'NSXAA1HBNF' }], notification: [] };

export const courseTerms = { data: [{ value: TERM_SPRING.id, text: TERM_SPRING.label }, { value: TERM_NOW.id, text: TERM_NOW.label }], notification: [] };
export const registeredCourses = {
  data: [
    {
      subjectId: 'subject-aa1',
      subjectName: 'Algoritmusok és adatszerkezetek',
      subjectCode: 'NSXAA1HBNF',
      courseId: 'course-aa1-e',
      courseCode: 'NSXAA1HBNF-E',
      courseType: 'Elmélet',
      courseTypeIdentifier: '',
      classesPerTimeUnit: 2,
      timeTableInformation: 'K:10:00-11:30(BA.0.13)',
      courseTutor: 'Dr. Példa Tanár',
      rankingOrder: null,
      maxLimit: 120,
      faculty: 'NIK',
      requiresApproval: false,
      notStart: false,
      isWaiting: false,
      score: null,
      teachingMethod: 'Jelenléti',
      indexlineId: 'index-subject-aa1',
      isRanked: false,
      uiDisplayState: { type: 0, reasons: [] }
    },
    {
      subjectId: 'subject-dm1b',
      subjectName: 'Diszkrét matematika és lineáris algebra',
      subjectCode: 'NMXDM1HBNF',
      courseId: 'course-dm1-gy',
      courseCode: 'NMXDM1HBNF-GY4',
      courseType: 'Gyakorlat',
      courseTypeIdentifier: '',
      classesPerTimeUnit: 2,
      timeTableInformation: 'P:10:00-11:30(BA.2.13)',
      courseTutor: 'Példa Oktató',
      rankingOrder: null,
      maxLimit: 30,
      faculty: 'NIK',
      requiresApproval: false,
      notStart: false,
      isWaiting: false,
      score: null,
      teachingMethod: 'Jelenléti',
      indexlineId: 'index-subject-dm1b',
      isRanked: false,
      uiDisplayState: { type: 0, reasons: [] }
    }
  ],
  notification: []
};

const instance = (start: string, end: string, room: string, weekDay: string) => ({
  startDate: start,
  endDate: end,
  roomsDatasList: [{ roomName: null, roomCode: room }],
  tutorsNameList: ['Példa Oktató'],
  attendanceTypeId: null,
  attendanceTypeName: '',
  weekDay,
  classInstanceId: `instance-${start}`,
  uiDisplayState: { type: 0, reasons: [] }
});

export const classInstancesByCourse: Record<string, unknown> = {
  'course-aa1-e': {
    data: [instance('2026-10-13T10:00:00', '2026-10-13T11:30:00', 'BA.0.13', 'Kedd'), instance('2026-10-20T10:00:00', '2026-10-20T11:30:00', 'BA.0.13', 'Kedd'), instance('2026-10-27T10:00:00', '2026-10-27T11:30:00', 'BA.0.13', 'Kedd')],
    notification: []
  },
  'course-dm1-gy': {
    data: [instance('2026-10-16T10:00:00', '2026-10-16T11:30:00', 'BA.2.13', 'Péntek'), instance('2026-10-23T10:00:00', '2026-10-23T11:30:00', 'BA.2.13', 'Péntek')],
    notification: []
  }
};

export const inbox = {
  data: {
    receivedMessages: [
      { messageId: 'message-1', senderUserId: 'user-1', isCurrentUserMessageCreator: false, senderName: 'Tanulmányi Osztály', isSystemMessage: false, subject: 'Exam registration', lastPostDate: '2026-10-12T09:15:00', unreadedPostCount: 1, hasAttachment: false, taskId: null, taskName: '', taskDeadlineType: null, uiDisplayState: { type: 0, reasons: [] } },
      { messageId: 'message-2', senderUserId: 'user-2', isCurrentUserMessageCreator: false, senderName: 'Könyvtár', isSystemMessage: false, subject: 'Könyvtári nyitvatartás', lastPostDate: '2026-09-28T12:00:00', unreadedPostCount: 0, hasAttachment: false, taskId: null, taskName: '', taskDeadlineType: null, uiDisplayState: { type: 0, reasons: [] } },
      { messageId: 'message-3', senderUserId: 'user-3', isCurrentUserMessageCreator: false, senderName: 'Rendszer', isSystemMessage: true, subject: 'Tutorálás: jelentkezés', lastPostDate: '2026-10-06T11:20:00', unreadedPostCount: 0, hasAttachment: false, taskId: null, taskName: '', taskDeadlineType: null, uiDisplayState: { type: 0, reasons: [] } }
    ],
    messagePrintFormType: 'form-1',
    isCommunicationEnabled: true
  },
  notification: []
};

const post = (html: string, sendDate: string) => ({
  messageData: { isCurrentUserMessageOwner: false, isSecretMessage: false, isSystemMessage: false, isReplyEnabled: true, description: '', endDate: null, subject: '', taskId: null, taskName: null, taskDeadlineType: null },
  recipients: [{ userId: 'user-9', printName: 'Példa Hallgató' }],
  posts: [{ postId: `post-${sendDate}`, parentPostId: null, senderUserId: 'user-1', plainTextPreview: null, htmlText: html, sendDate, expectedAttachmentsDeletionDate: null, attachments: [], isRead: false }]
});

export const postsByMessage: Record<string, unknown> = {
  'message-1': { data: post('<p>Dear Students,</p><p>Exam registration for the winter exam period opens on December 1, 2026. Please check your registered subjects before then.</p>', '2026-10-12T09:15:00'), notification: [] },
  'message-2': { data: post('<p>A könyvtár hétfőtől péntekig 8 és 20 óra között tart nyitva.</p>', '2026-09-28T12:00:00'), notification: [] },
  'message-3': { data: post(`<p>Kedves Hallgatók!</p><p>A tutorprogramba a Neptunban lehet jelentkezni. A ${NEPTUN_CODE} kódú hallgató jelentkezési határideje: 2026.10.30.</p>`, '2026-10-06T11:20:00'), notification: [] }
};
