import { describe, expect, it } from 'vitest';
import { sentenceStarts } from './sentences.ts';

const sentences = (text: string) => {
  const starts = sentenceStarts(text);
  return starts.map((start, i) => text.slice(start, starts[i + 1] ?? text.length).trim());
};

describe('sentenceStarts', () => {
  it('splits after a stop, question or exclamation mark before a capital or digit', () => {
    expect(sentences('A hallgató vizsgázik. Mikor? Most! 2026 szeptemberében kezdődik.')).toEqual([
      'A hallgató vizsgázik.',
      'Mikor?',
      'Most!',
      '2026 szeptemberében kezdődik.'
    ]);
  });

  it('keeps Hungarian abbreviations, section signs and short ordinals inside the sentence', () => {
    expect(sentences('A tárgyak (pl. Analízis) a 45. § (2) bek. Szerint kötelezők. A 3. Melléklet sorolja fel őket.')).toEqual([
      'A tárgyak (pl. Analízis) a 45. § (2) bek. Szerint kötelezők.',
      'A 3. Melléklet sorolja fel őket.'
    ]);
    expect(sentences('Dr. Kovács J. Tanszékvezető fogad. Jelentkezés e-mailben.')).toEqual([
      'Dr. Kovács J. Tanszékvezető fogad.',
      'Jelentkezés e-mailben.'
    ]);
  });

  it('keeps English abbreviations and dotted forms together', () => {
    expect(sentences('Submit the form (e.g. Form A) to the office, i.e. Room 101. Prof. Smith signs it. See p. 4.')).toEqual([
      'Submit the form (e.g. Form A) to the office, i.e. Room 101.',
      'Prof. Smith signs it.',
      'See p. 4.'
    ]);
  });

  it('allows closing quotes and brackets after the stop and opening ones before the next sentence', () => {
    expect(sentences('„A kérelem benyújtható.” (A határidő október.) „Később nem.”')).toEqual([
      '„A kérelem benyújtható.”',
      '(A határidő október.)',
      '„Később nem.”'
    ]);
  });

  it('does not split before a lower-case continuation and returns the whole text when there is no boundary', () => {
    expect(sentenceStarts('A szabályzat 2026. szeptember 1-jén lép hatályba')).toEqual([0]);
    expect(sentenceStarts('')).toEqual([0]);
  });
});
