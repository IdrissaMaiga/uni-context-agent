import type { Language } from '@rag/shared';
import { isStopWord } from './bm25/stopwords.ts';
import { tokenise } from './bm25/tokenise.ts';

// Language detection on the question (architecture.md, Section 6.1): the result selects the BM25
// stemmer and the answer language, and never filters. A question is short, so the detector scores
// two kinds of evidence a sentence of either language carries: function words that only one of
// the two stop-word lists holds, and the letters only Hungarian uses (ő and ű count three times,
// the other accented vowels once). Subject codes, section numbers and names carry no weight.
// A tie, such as a bare subject code, goes to the fallback: the student's answer language, or
// Hungarian.

const HUNGARIAN_ONLY_LETTERS = /[őű]/giu;
const HUNGARIAN_LETTERS = /[áéíóöúü]/giu;

export interface LanguageScore {
  hu: number;
  en: number;
}

export function scoreLanguage(text: string): LanguageScore {
  const words = text.toLowerCase().match(/\p{L}+/gu) ?? [];
  let hu = 0;
  let en = 0;
  for (const word of words) {
    const inHu = isStopWord(word, 'hu');
    const inEn = isStopWord(word, 'en');
    if (inHu && !inEn) hu += 2;
    if (inEn && !inHu) en += 2;
  }
  hu += 3 * (text.match(HUNGARIAN_ONLY_LETTERS)?.length ?? 0) + (text.match(HUNGARIAN_LETTERS)?.length ?? 0);
  return { hu, en };
}

export function detectLanguage(text: string, fallback: Language = 'hu'): Language {
  const { hu, en } = scoreLanguage(text);
  if (hu === en) return fallback;
  return hu > en ? 'hu' : 'en';
}

// Identifier extraction (Section 6.1): the subject codes, section numbers ("48. §"), decimal
// headings and ISO dates of the question, as the BM25 tokeniser keeps them whole, for the exact-match
// boost of the BM25 branch. The chat supplies them; the evaluation harness does not.
export function extractIdentifiers(text: string): string[] {
  return [...new Set(tokenise(text, 'en').flatMap(token => (token.identifier ? [token.term] : [])))];
}
