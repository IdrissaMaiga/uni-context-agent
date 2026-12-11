import { describe, expect, it } from 'vitest';
import { detectLanguage, extractIdentifiers, scoreLanguage } from './query.ts';

describe('question language', () => {
  it('tells Hungarian and English questions apart', () => {
    for (const question of [
      'Mennyi lett az Analízis jegyem?',
      'Mikor kezdődik a vizsgaidőszak?',
      'Hány kreditet kell teljesíteni a szakdolgozathoz?',
      'mi a határidő a tantárgyfelvételre',
      'Hol lesz holnap az órám?'
    ]) {
      expect(detectLanguage(question), question).toBe('hu');
    }
    for (const question of [
      'When does the exam period start?',
      'How many credits do I need for the thesis?',
      'What is the deadline for course registration?',
      'Where is my class tomorrow?',
      'Can I retake an exam twice?'
    ]) {
      expect(detectLanguage(question), question).toBe('en');
    }
  });

  it('gives a question without evidence to the fallback', () => {
    expect(scoreLanguage('NMXAN2HBNF')).toEqual({ hu: 0, en: 0 });
    expect(detectLanguage('NMXAN2HBNF')).toBe('hu');
    expect(detectLanguage('NMXAN2HBNF', 'en')).toBe('en');
    expect(detectLanguage('')).toBe('hu');
  });

  it('weighs the letters only Hungarian uses above a shared function word', () => {
    // "a" is a stop word in both lists and counts for neither
    expect(detectLanguage('a ZH-ről')).toBe('hu');
  });
});

describe('identifier extraction', () => {
  it('takes subject codes, section numbers, decimal headings and ISO dates, once each, and no words', () => {
    expect(extractIdentifiers('Mi az NSXSFAHBNF előfeltétele a 48. § szerint, és az NSXSFAHBNF kreditje?')).toEqual(['nsxsfahbnf', '48.§']);
    expect(extractIdentifiers('Does section 2.1 apply from 2026-09-01 to KTXFIBHBNF?')).toEqual(['2.1', '2026-09-01', 'ktxfibhbnf']);
    expect(extractIdentifiers('When does the exam period begin?')).toEqual([]);
  });
});
