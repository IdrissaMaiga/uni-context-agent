// The seeded test student of the simulator (architecture.md, Section 8.4): a fictitious student of
// the Computer Science Engineering BSc (Mérnökinformatikus BSc, full time, curriculum F) in the third
// semester, term 2026/27/1. Subject codes, names, credits and recommended semesters are those of the
// F curriculum in the corpus snapshot (tanterv-minf-bsc-nappali-f, ekvivalencia-e-f); the holidays and
// breaks are those of the academic calendar of 2026/27/1 (tanev-rendje-2026-2027-1). The values follow
// the conventions of the recorded endpoint shapes (docs/neptun-shapes.md): terms labelled like
// "2026/27/1", results as resultValue with a Hungarian resultName, room codes, message bodies as HTML.
// Rooms, times, grades and messages are invented. Nothing here belongs to a real student.

export const SIMULATOR_PASSWORD = 'simulator';
export const SIMULATOR_ONE_TIME_CODE = '123456';

// Three accounts with the same record, one per branch of the login contract (Section 8.2)
export const SIMULATOR_ACCOUNTS = {
  // Answers the login at once (HTTP 200)
  plain: 'SIM001',
  // Asks for the one-time code (HTTP 202 with isTwoFactorRequired)
  twoFactor: 'SIM2FA',
  // Demands a captcha, which stops the link
  captcha: 'SIMCAP'
} as const;

// sessionTimeoutInMinutes of the login answer on the Óbuda instance
export const TOKEN_LIFETIME_MINUTES = 15;

export const CURRENT_TERM = '2026/27/1';

export const PROFILE = {
  programme: 'Mérnökinformatikus BSc (nappali, F tanterv)',
  specialisation: null,
  currentSemester: 3,
  currentTerm: CURRENT_TERM,
  languageOfStudy: 'magyar'
};

// The study period of the term; lessons run on weekdays inside it (31 Aug to Sat 12 Dec 2026)
export const STUDY_PERIOD = { from: '2026-08-31', to: '2026-12-12' };
// Days without teaching, and afternoons from the hour given (rectoral breaks)
export const NO_TEACHING_DAYS: readonly string[] = ['2026-10-23', '2026-11-23', '2026-11-24', '2026-11-25'];
export const NO_TEACHING_AFTER: Readonly<Record<string, string>> = { '2026-09-25': '12:35', '2026-11-18': '12:30' };

export interface SeedSubject {
  code: string;
  name: string;
  credits: number;
  term: string;
  courseType: string;
  // Null while the subject has no result
  result: { grade: number; gradeName: string; passed: boolean } | null;
  attempt: number;
}

const grade = (value: 1 | 2 | 3 | 4 | 5) => ({
  grade: value,
  gradeName: { 1: 'elégtelen (1)', 2: 'elégséges (2)', 3: 'közepes (3)', 4: 'jó (4)', 5: 'jeles (5)' }[value],
  passed: value > 1
});

export const SUBJECTS: readonly SeedSubject[] = [
  { code: 'NMXMA1HBNF', name: 'Matematikai alapismeretek', credits: 6, term: '2025/26/1', courseType: 'Elmélet, Gyakorlat', result: grade(4), attempt: 1 },
  { code: 'NMXIMAHBNF', name: 'Az informatika matematikai alapjai', credits: 6, term: '2025/26/1', courseType: 'Elmélet, Gyakorlat', result: grade(3), attempt: 1 },
  { code: 'NBXTM1HBNF', name: 'Tanulásmódszertan', credits: 6, term: '2025/26/1', courseType: 'Gyakorlat', result: grade(5), attempt: 1 },
  { code: 'KTXFIBHBNF', name: 'Fizika', credits: 4, term: '2025/26/1', courseType: 'Elmélet, Gyakorlat', result: grade(2), attempt: 1 },
  { code: 'NMXAN1HBNF', name: 'Analízis I.', credits: 4, term: '2025/26/2', courseType: 'Elmélet, Gyakorlat', result: grade(4), attempt: 1 },
  { code: 'NMXDM1HBNF', name: 'Diszkrét matematika és lineáris algebra', credits: 4, term: '2025/26/2', courseType: 'Elmélet, Gyakorlat', result: grade(1), attempt: 1 },
  { code: 'NKXEAIHBNF', name: 'Elektronikai alapismeretek', credits: 5, term: '2025/26/2', courseType: 'Elmélet, Labor', result: grade(5), attempt: 1 },
  { code: 'NSXSFAHBNF', name: 'Szoftverfejlesztés alapjai', credits: 6, term: '2025/26/2', courseType: 'Elmélet, Labor', result: grade(5), attempt: 1 },
  { code: 'NKXAB1HBNF', name: 'Adatbázisok', credits: 5, term: '2025/26/2', courseType: 'Elmélet, Labor', result: grade(4), attempt: 1 },
  { code: 'NMXAN2HBNF', name: 'Analízis II.', credits: 4, term: CURRENT_TERM, courseType: 'Elmélet, Gyakorlat', result: null, attempt: 1 },
  { code: 'NSXAA1HBNF', name: 'Algoritmusok és adatszerkezetek', credits: 5, term: CURRENT_TERM, courseType: 'Elmélet, Gyakorlat', result: null, attempt: 1 },
  { code: 'NSXHSFHBNF', name: 'Haladó szoftverfejlesztés', credits: 4, term: CURRENT_TERM, courseType: 'Labor', result: null, attempt: 1 },
  { code: 'NKXEL1HBNF', name: 'Elektronika', credits: 5, term: CURRENT_TERM, courseType: 'Elmélet, Labor', result: null, attempt: 1 },
  { code: 'NKXDR1HBNF', name: 'Digitális rendszerek', credits: 4, term: CURRENT_TERM, courseType: 'Elmélet, Labor', result: null, attempt: 1 },
  // Failed in the spring, taken again
  { code: 'NMXDM1HBNF', name: 'Diszkrét matematika és lineáris algebra', credits: 4, term: CURRENT_TERM, courseType: 'Elmélet, Gyakorlat', result: null, attempt: 2 }
];

export type Weekday = 'Monday' | 'Tuesday' | 'Wednesday' | 'Thursday' | 'Friday' | 'Saturday' | 'Sunday';

// The weekly classes of the current term
export const WEEKLY_LESSONS: ReadonlyArray<{ code: string; day: Weekday; start: string; end: string; room: string; group: string }> = [
  { code: 'NMXAN2HBNF', day: 'Monday', start: '08:00', end: '09:30', room: 'BA.1.10', group: 'E' },
  { code: 'NMXAN2HBNF', day: 'Monday', start: '09:45', end: '11:15', room: 'BA.2.12', group: 'GY2' },
  { code: 'NSXAA1HBNF', day: 'Tuesday', start: '10:00', end: '11:30', room: 'BA.0.13', group: 'E' },
  { code: 'NSXAA1HBNF', day: 'Tuesday', start: '12:00', end: '13:30', room: 'BC.1.14', group: 'GY1' },
  { code: 'NSXHSFHBNF', day: 'Wednesday', start: '12:00', end: '15:15', room: 'BC.1.14', group: 'L3' },
  { code: 'NKXEL1HBNF', day: 'Thursday', start: '08:00', end: '09:30', room: 'BA.1.10', group: 'E' },
  { code: 'NKXDR1HBNF', day: 'Thursday', start: '14:00', end: '15:30', room: 'BC.2.05', group: 'L1' },
  { code: 'NMXDM1HBNF', day: 'Friday', start: '10:00', end: '11:30', room: 'BA.2.13', group: 'GY4' }
];

// The exam occasions of the registered subjects (exam period from 14 Dec 2026; no exams in the
// administrative break of 21 Dec to 4 Jan); some registered, some still open
export const EXAM_OCCASIONS: ReadonlyArray<{ code: string; date: string; time: string; room: string; registered: boolean }> = [
  { code: 'NMXAN2HBNF', date: '2026-12-16', time: '09:00', room: 'BA.1.10', registered: true },
  { code: 'NMXAN2HBNF', date: '2027-01-07', time: '09:00', room: 'BA.1.10', registered: false },
  { code: 'NSXAA1HBNF', date: '2026-12-18', time: '10:00', room: 'BA.0.13', registered: false },
  { code: 'NSXAA1HBNF', date: '2027-01-12', time: '10:00', room: 'BA.0.13', registered: false },
  { code: 'NKXEL1HBNF', date: '2027-01-05', time: '08:00', room: 'BA.1.10', registered: true },
  { code: 'NMXDM1HBNF', date: '2027-01-14', time: '09:00', room: 'BA.2.13', registered: false }
];

// Received messages, newest first, with HTML bodies as Messages/{id}/Posts returns them. Three
// match the deadline rule, one is its stated miss, two are unrelated.
export const MESSAGES: ReadonlyArray<{ subject: string; lastPostDate: string; htmlText: string }> = [
  {
    subject: 'Exam registration',
    lastPostDate: '2026-10-12T09:15:00',
    htmlText: '<p>Dear Students,</p><p>Exam registration for the winter exam period opens on December 1, 2026. Please check your registered subjects before then.</p>'
  },
  {
    subject: 'Haladó szoftverfejlesztés: beadandó',
    lastPostDate: '2026-10-09T16:40:00',
    htmlText: '<p>Kedves Hallgatók!</p><p>A beadandó feltöltése vasárnap éjfélig lehetséges.</p>'
  },
  {
    subject: 'Kari hírlevél',
    lastPostDate: '2026-10-07T08:00:00',
    htmlText: '<p>Megjelent a kari hírlevél októberi száma.</p>'
  },
  {
    subject: 'Tutorálás: jelentkezés',
    lastPostDate: '2026-10-06T11:20:00',
    htmlText: '<p>Kedves Hallgatók!</p><p>A tutorprogramba a Neptunban lehet jelentkezni. A jelentkezési határidő: 2026.10.30.</p>'
  },
  {
    subject: 'Analízis II.: első zárthelyi dolgozat',
    lastPostDate: '2026-10-05T10:00:00',
    htmlText: '<p>Kedves Hallgatók!</p><p>Az első zárthelyi dolgozatot 2026. október 26-án 8:00-kor írjuk a BA.1.10 teremben. A dolgozathoz zsebszámológép használható.</p><p>Üdvözlettel</p>'
  },
  {
    subject: 'Könyvtári nyitvatartás',
    lastPostDate: '2026-09-28T12:00:00',
    htmlText: '<p>A könyvtár hétfőtől péntekig 8 és 20 óra között tart nyitva.</p>'
  }
];
