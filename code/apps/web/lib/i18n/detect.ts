import type { Locale } from './locale.ts';

// The language of a question or an answer on the chat page, for the lang attribute of the turn
// (architecture.md, Section 3.1, accessibility), so that a screen reader reads Hungarian text with
// Hungarian rules inside an English page and the other way round. The server detects the question
// language with the stop-word lists of the retrieval package, which the browser does not load; this
// is the same idea on a short list: words only one language uses and the letters only Hungarian
// writes. A tie keeps the fallback. Stored turns carry the language the server detected instead.

const HUNGARIAN_WORDS = new Set(
  'a az és hogy nem is van volt lesz meg már csak mint vagy de ha mi mit mikor hol hogyan miért melyik milyen kell lehet kérem egy ez azt ezt ebben abban ennek annak nekem neked nincs vannak lehet mennyi meddig hány tárgy tantárgy félév vizsga vizsgaidőszak kredit jegy órarend szak szakirány tanterv'.split(' ')
);
const ENGLISH_WORDS = new Set(
  'the and of to in is are was be for on with that this which what when where how why who can do does did i my me you your it its from by at an or not have has will would should must there their they please'.split(' ')
);
const HUNGARIAN_ONLY_LETTERS = /[őű]/giu;
const HUNGARIAN_LETTERS = /[áéíóöúü]/giu;

export function guessLanguage(text: string, fallback: Locale): Locale {
  const words = text.toLowerCase().match(/\p{L}+/gu) ?? [];
  let hu = 0;
  let en = 0;
  for (const word of words) {
    // "a" is Hungarian and English alike, so it carries no weight
    if (word === 'a') continue;
    if (HUNGARIAN_WORDS.has(word)) hu += 2;
    if (ENGLISH_WORDS.has(word)) en += 2;
  }
  hu += 3 * (text.match(HUNGARIAN_ONLY_LETTERS)?.length ?? 0) + (text.match(HUNGARIAN_LETTERS)?.length ?? 0);
  if (hu === en) return fallback;
  return hu > en ? 'hu' : 'en';
}
