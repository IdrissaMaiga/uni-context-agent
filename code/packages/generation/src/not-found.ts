import type { Language } from '@rag/shared';

// The not-found answer (architecture.md, Sections 6.4 and 7.3) in the language of the question.
// Its first sentence is the refusal sentence the prompt asks the model to give verbatim when neither
// the context blocks nor the tool results hold the answer. The server completes it: it names the
// closest sources when the gate found candidates below the threshold (by title, without citation
// numbers; the done event carries them as source entries for the sources panel), and, when no
// Neptun tool was attached, its last sentence offers the Neptun link for questions about the
// student's own record. When a Neptun tool answered during the request and the model still refused,
// the first sentence names the Neptun data beside the documents: the student asked about their own
// record, and "the documents" alone would misstate where the assistant looked.

export const REFUSAL_SENTENCE: Record<Language, string> = {
  hu: 'A rendelkezésemre álló dokumentumok nem tartalmazzák a választ erre a kérdésre.',
  en: 'The documents available to me do not contain the answer to this question.'
};

// The first sentence of the not-found answer after a Neptun tool has answered. The model is never
// asked for it: the prompt gives REFUSAL_SENTENCE, and the server writes this one in its place.
export const REFUSAL_SENTENCE_AFTER_NEPTUN: Record<Language, string> = {
  hu: 'Sem a Neptunból most beolvasott adatok, sem a rendelkezésemre álló dokumentumok nem tartalmazzák a választ erre a kérdésre.',
  en: 'Neither the data just read from Neptun nor the documents available to me contain the answer to this question.'
};

const CLOSEST: Record<Language, (titles: string) => string> = {
  hu: titles => `A témához legközelebb álló források: ${titles}.`,
  en: titles => `The closest sources I found are: ${titles}.`
};

const NEPTUN_OFFER: Record<Language, string> = {
  hu: 'Ha a kérdés a saját tanulmányaidra vonatkozik (tárgyak, jegyek, vizsgák, órarend), kapcsold össze a Neptun-fiókodat a profil oldalon, és kérdezz újra.',
  en: 'If your question is about your own studies (subjects, grades, exams, timetable), link your Neptun account on the profile page and ask again.'
};

export interface NotFoundOptions {
  // Titles of the closest documents below the threshold, best first
  closestSources: readonly string[];
  offerNeptunLink: boolean;
  // A Neptun tool answered during the request, with or without rows
  neptunRead?: boolean;
}

export const MAX_CLOSEST_SOURCES = 3;

export function notFoundAnswer(language: Language, options: NotFoundOptions): string {
  const parts = [options.neptunRead ? REFUSAL_SENTENCE_AFTER_NEPTUN[language] : REFUSAL_SENTENCE[language]];
  const titles = [...new Set(options.closestSources)].slice(0, MAX_CLOSEST_SOURCES);
  if (titles.length > 0) parts.push(CLOSEST[language](titles.join('; ')));
  if (options.offerNeptunLink) parts.push(NEPTUN_OFFER[language]);
  return parts.join(' ');
}

const normalise = (text: string) => text.replace(/\s+/gu, ' ').trim();

// True when the answer begins with a refusal sentence of either language: a refusal, whatever
// follows it. The server replaces its text with the canonical not-found answer.
export function isRefusal(text: string): boolean {
  const answer = normalise(text);
  return [...Object.values(REFUSAL_SENTENCE), ...Object.values(REFUSAL_SENTENCE_AFTER_NEPTUN)].some(sentence => answer.startsWith(sentence));
}
