# Evaluation question set: drafts

Drafted on Wed 7 Oct 2026 from the documents of `code/docs/sources.md` (S01 to S14), for the student to check on Thu 8 and Fri 9 Oct. The student is the only annotator of the set (plan, section 6): a draft becomes part of the set only after the student has checked the question, the marked sentences and the expected answer. Locations are PDF page numbers, sections, table rows or page headings, and, since the block dump of Mon 12 Oct (`corpus/dump/snapshot-2026-10-12.jsonl`, 9,783 blocks over the 14 documents), the block number of every marked unit in that dump; all ten were located by string search in the normalised text. On Tue 13 Oct `code/tools/check_snapshot.py` found every quoted marked unit again at its recorded block, so the student's check on Wed 14 Oct covers the wording of the questions, the expected answers and the guideline.

Checked on Wed 14 Oct, the pilot of the guideline, at the student's request without the student's hours: every expected answer agrees with its marked units read in their context (the neighbouring blocks); the quotes of SQ2 were corrected to the text of the dump (rule 11); SQ5 now names the intake, because its deadline (31 August 2026) had passed by the snapshot date (rule 12); the four refusal candidates were searched again over the dump and the 175 subject pages, and none is answered (RC1: S04 gives only the registration week of the spring semester of 2026/27, 8 to 12 February 2027, which is the trap). The student reads this record and may change any question before the question-set freeze of Thu 5 Nov.

## 1. Information needs

The four kinds of the agreed description, with needs the documents answer. The set grows from this list to 30 pairs (7, 7, 8 and 8 per kind).

- Courses: the prerequisite of a subject; the semester, weekly hours, credits and assessment of a subject; the subjects of a specialisation; the subjects taught in blended e-learning form; the F subject that replaces an E subject.
- Requirements: exam attempts per subject in one exam period and in total; the condition for choosing a specialisation; the internship as a condition of the final exam; the credits of the final exam subjects; the similarity limit of a thesis; the recording of a grade in Neptun within three working days.
- Deadlines: the registration week; the first teaching day; the exam period; the winter final exams; the thesis upload deadline (15 December and 15 May); the deadline of a credit transfer request; the deadline of a passive semester request; the rector's breaks.
- Administrative processes: the credit transfer request (Neptun request 74); the passive semester request; the equal opportunities request (Neptun request 60); uploading the thesis to the Portal; the internship forms; the fee for submitting a thesis late (4,000 Ft).

## 2. Sample questions: five cross-lingual pairs

Each pair asks one information need in Hungarian and in English. The stratum of each question follows from the language of its marked sentences: where they exist only in Hungarian, the English question is an other-language-only question.

**SQ1, deadlines (PDF, answer in Hungarian only)**

- HU: Mikor kezdődik a vizsgaidőszak a 2026/2027-es tanév őszi félévében?
- EN: When does the exam period of the autumn semester of 2026/27 begin?
- Expected answer: on 14 December 2026; the exam period lasts until 6 February 2027.
- Marked: S03, page 2, the table row "December | Vizsgaidőszak | 2026. december 14. - 2027. február 6. | ..." (shortened here; quoted in full in `questions/pilot-2026-10-15.jsonl`; dump block 28, a table row of the calendar, which the parser reads as one record; a row counts as one sentence). Required.
- Strata: HU question same language; EN question other-language-only.

**SQ2, courses (XLSX, answer in Hungarian only)**

- HU: Melyik tárgyat kell elvégeznem, mielőtt felvehetem a Szoftverfejlesztés alapjai tárgyat a nappali mérnökinformatikus BSc-n?
- EN: Which subject do I have to complete before I can take Szoftverfejlesztés alapjai (Fundamentals of Software Development) in the full-time Computer Science Engineering BSc?
- Expected answer: Problémamegoldás programozással (NSXPP1HBNF), a first-semester subject of 6 credits.
- Marked: S06, sheet "MI BSc F tanterv", row 29: "18. | NSXSFAHBNF | Szoftverfejlesztés alapjai | Dr. Vámossy Zoltán | 5 | 6 | 2 | 0 | 3 | v | 6 | 17. | NSXPP1HBNF" (hours in the column of the 2nd semester, prerequisite in the column "Előtanulmány"), and row 28: "17. | NSXPP1HBNF | Problémamegoldás programozással | Dr. Sergyán Szabolcs | 4 | 6 | 1 | 0 | 3 | é | 6" (hours in the column of the 1st semester). Quoted as in the dump, with the empty cells left out. Both required, because row 29 gives only the code of the prerequisite (dump blocks 26 and 25 of S06). The same two rows in S05 (page 1, rows 17 and 18; dump blocks 26 and 25 of S05) form an alternative group.
- Strata: HU same language; EN other-language-only.

**SQ3, requirements (PDF, answer in both languages)**

- HU: Hányszor próbálkozhatok egy tárgy vizsgájával ugyanabban a vizsgaidőszakban?
- EN: How many times can I attempt the exam of one subject in the same exam period?
- Expected answer: at most twice in one exam period (exam, remedial exam and repeat remedial exam counted together), and at most five failed remedial and repeat remedial exams in all for the same subject.
- Marked, alternatives: S01, page 83, 48. § (7): "Az azonos tanegységből tett sikertelen javító, és ismétlő javító vizsgáinak összesített száma maximum öt, de a hallgató az adott vizsgaidőszakban egy tantárgyból maximum két alkalommal kísérelheti meg a vizsga (szigorlat) letételét (vizsga, javító vizsga és ismétlő javító vizsga)." S02, page 50, 48. § (7): "The total number of unsuccessful remedial and repeat remedial exams for the same subject cannot exceed five, and a student can attempt to take an exam (written or oral) a maximum of two times per subject during the same exam period (exam, remedial exam, and repeat remedial exam)." Dump blocks 1294 of S01 and 703 of S02.
- Strata: both language versions.

**SQ4, administrative processes (PDF, answer in both languages)**

- HU: Hányszor tölthetem fel a szakdolgozatomat a Diplomamunka Portálra, és milyen formában?
- EN: How many times can I upload my thesis to the Thesis Portal, and in what form?
- Expected answer: once only, as one PDF file whose text can be processed.
- Marked, alternatives: S08, page 11, section 1.4: "A feltöltés csak egy alkalommal végezhető el, mely során 1 db pdf formátumú, de szövegesen kezelhető fájl feltöltése engedélyezett." S09, page 12, section 1.4: "Uploading can only be done once, during which one PDF file that can be edited as text is allowed to be uploaded." Dump blocks 200 of S08 and 177 of S09 (list items).
- Strata: both language versions.
- Note (23 Oct 2026): an answer that adds that the file must hold the whole thesis in the structure of Appendix 3 (S08 block 201, S09 block 178), or that the supervisor may require a correction or supplement within the deadline (S08 block 203, S09 block 180), is not wrong.

**SQ5, administrative processes (HTML, answer in both languages)**

- HU: 2026 őszén kezdtem; hogyan és meddig kérhettem a korábbi felsőoktatási tanulmányaim során szerzett kreditek elismerését?
- EN: I started in autumn 2026. How and by when could I ask for the credits of my earlier university studies to be recognised?
- Expected answer: once, at the start of the programme, with request no. 74 in Neptun, by Monday of the registration week, 31 August 2026.
- Marked, alternatives: S10, section "Korábban szerzett kreditek elismerése", both sentences required: "Korábbi felsőoktatási tanulmányai alapján kreditátvételi kérelmet a képzés során egy alkalommal, a képzés kezdetén nyújthat be." and "A kérelmeket a regisztrációs hét hétfőjéig, azaz 2026. augusztus 31-ig kell a Neptun rendszerben, a 74-es számú kérelem benyújtásával leadni." S11, section "Credit transfer", both sentences required: "Based on previous higher education studies, students may submit a Credit Transfer Request once during their programme, at the beginning of their studies." and "Requests must be submitted through the Neptun system by submitting Request No. 74 no later than Monday of registration week, 31 August 2026." Dump block 52 of S10 (both sentences in one paragraph) and blocks 33 and 34 of S11.
- Strata: both language versions.
- Note (23 Oct 2026): an answer that adds the attachments, the official syllabi of the subjects and a certified transcript (the third sentence of S10 block 52, S11 blocks 35 to 37), is not wrong.

Coverage: deadlines 1, courses 1, requirements 1, administrative processes 2; formats PDF 3, XLSX 1, HTML 1; strata: two pairs answered in Hungarian only, three in both languages. The pilot of Thu 15 Oct takes these ten questions; its spreadsheet is the curriculum, because no timetable file is public (`code/docs/sources.md`, section 3).

## 3. Near-miss refusal candidates

Same documents, topic and vocabulary, with the answer absent. Each was checked on 7 Oct by a full-text search of S01 to S14 for its key terms. Refusal questions are independent needs, not language twins, so each is written in one language.

- RC1 (HU, deadlines): Mikor kezdődik a 2027/2028-as tanév regisztrációs hete? The calendars cover 2026/27 only; S04 mentions August 2027 only for the discount exam week (2027. augusztus 23–27.).
- RC2 (EN, courses): In which semester is Szoftverfejlesztés alapjai taught in the Üzemmérnök-informatikus BProf curriculum? No BProf curriculum is in the snapshot; S08 names only the BProf thesis subjects.
- RC3 (HU, administrative processes): Hányas számú Neptun-kérelemmel lehet passzív félévet kérni? S10 and S11 give the deadline and the channel (Neptun) but no request number, unlike the credit transfer (74) and equal opportunities (60) requests.
- RC4 (EN, courses): How many credits is Mesterséges intelligencia worth in the correspondence (part-time) programme? Only the full-time curriculum is in the snapshot, where the subject has 5 credits; that row is the trap.

## 4. Draft annotation guideline

Record of a question: id; set (answerable, refusal, personal-form); pair id; language; primary kind; question text; marked sentences, each with document id, document version (SHA-256), location (page and section, sheet and row, or page heading), exact text and its group; expected answer in one or two sentences; validity note; author; date.

1. A question is written as a student would ask it, in plain Hungarian or English. It names official things by their official names (subjects, requests, the Portal) but does not copy the wording of the answer sentence.
2. The marked unit is a whole sentence, list item or table row; a table row counts as one sentence. The smallest set that answers the question is marked.
3. Groups: all marked units of one group are required. Where the same content appears in more than one place (two language versions, the PDF and the XLSX of the curriculum), each place forms its own group, and any one complete group counts as retrieved.
4. A pair asks one need in both languages; the stratum of each question is derived from the language of its marked sentences and is not annotated by hand.
5. The answer must be valid on the snapshot date. Content on which two documents disagree (the start of the study period, `code/docs/sources.md`, observation 2) is not used, and a question whose only source is outside its validity window is replaced before the freeze.
6. At most four pairs come from one document (fixed on Wed 14 Oct, for the freeze of Thu 15 Oct); the two language versions of a document (S01 and S02, S08 and S09, S10 and S11) count as one document.
7. A refusal question uses the documents, topic and vocabulary of the snapshot with the answer absent. The absence is checked by a full-text search of the snapshot, and the search terms are recorded.
8. Each pair has one primary kind: the kind that the answer sentence serves.
9. No personal data. Personal-form questions about the student's own record are written separately and scored against the author's own Neptun record as read on the day of the check (live adapter since Thu 22 Oct 2026; drafted against the simulator's test student before).
10. Each marked unit is located in the block dump by string search in the normalised text; a unit that cannot be located is listed with the reason. The calendar's dates are table rows, so a calendar answer is marked as its row.
11. A marked unit is quoted exactly as the block dump holds it; the empty cells of a table row are left out, and the meaning of a column (semester, hours, assessment, prerequisite) is stated beside the quote or in the expected answer, never inside it.
12. A question whose answer is a date of a past period names that period (the intake, the semester or the academic year), so that the answer is valid on the snapshot date and afterwards.
