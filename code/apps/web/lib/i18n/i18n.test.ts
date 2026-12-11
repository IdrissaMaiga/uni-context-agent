import { describe, expect, it } from 'vitest';
import { guessLanguage } from './detect.ts';
import { en } from './en.ts';
import { hu } from './hu.ts';
import { localeCookie, localeFromAcceptLanguage, resolveLocale } from './locale.ts';
import { formatDateTime, messages, problemText, serverText } from './messages.ts';

// The interface languages (architecture.md, Section 3.1): how the language is chosen, and that the
// two catalogues have the same shape and follow the writing rules

type Leaf = { path: string; kind: 'string' | 'function' };

function leaves(value: unknown, path = ''): Leaf[] {
  if (typeof value === 'string') return [{ path, kind: 'string' }];
  if (typeof value === 'function') return [{ path, kind: 'function' }];
  if (value && typeof value === 'object') return Object.entries(value).flatMap(([key, child]) => leaves(child, path ? `${path}.${key}` : key));
  return [];
}

// The maps that only the Hungarian side fills (the English pages show the server's own text)
const HUNGARIAN_ONLY = /^problems\.(titles|texts)\./u;

function strings(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (typeof value === 'function') {
    const result = (value as (...args: unknown[]) => unknown)(3, 'X', 'Y', 'Z');
    return typeof result === 'string' ? [result] : [];
  }
  if (value && typeof value === 'object') return Object.values(value).flatMap(strings);
  return [];
}

describe('language choice', () => {
  it('takes the cookie first, then the profile answer language, then Accept-Language, then English', () => {
    expect(resolveLocale({ cookie: 'hu', profileLanguage: 'en', acceptLanguage: 'en' })).toBe('hu');
    expect(resolveLocale({ cookie: 'de', profileLanguage: 'hu', acceptLanguage: 'en' })).toBe('hu');
    expect(resolveLocale({ cookie: null, profileLanguage: null, acceptLanguage: 'hu-HU,hu;q=0.9,en;q=0.8' })).toBe('hu');
    expect(resolveLocale({})).toBe('en');
  });

  it('reads Accept-Language by quality and order, ignoring unsupported languages', () => {
    expect(localeFromAcceptLanguage('de-DE,de;q=0.9,en;q=0.5,hu;q=0.7')).toBe('hu');
    expect(localeFromAcceptLanguage('en-GB,hu;q=0.9')).toBe('en');
    expect(localeFromAcceptLanguage('fr,de')).toBeNull();
    expect(localeFromAcceptLanguage('hu;q=0')).toBeNull();
    expect(localeFromAcceptLanguage(null)).toBeNull();
  });

  it('writes the cookie for a year, Secure only on HTTPS', () => {
    expect(localeCookie('hu', true)).toBe('rag_lang=hu; Path=/; Max-Age=31536000; SameSite=Lax; Secure');
    expect(localeCookie('en', false)).not.toContain('Secure');
  });
});

describe('catalogues', () => {
  it('have the same keys, with a function where the other has one', () => {
    const english = leaves(en).filter(leaf => !HUNGARIAN_ONLY.test(leaf.path));
    const hungarian = leaves(hu).filter(leaf => !HUNGARIAN_ONLY.test(leaf.path));
    expect(hungarian).toEqual(english);
  });

  it('hold no empty text', () => {
    for (const text of [...strings(en), ...strings(hu)]) expect(text.trim()).not.toBe('');
  });

  it('keep the writing rules: no dash as a clause break, no contraction in English', () => {
    for (const text of [...strings(en), ...strings(hu)]) {
      expect(text).not.toMatch(/—| -- | - /u);
      expect(text).not.toMatch(/ – /u);
    }
    for (const text of strings(en)) expect(text).not.toMatch(/\b(?:can't|don't|isn't|won't|doesn't|it's|you're|we're|didn't|wasn't|aren't)\b/iu);
  });

  it('call what a student uses a source, never a document (the developers page has its own words)', () => {
    const studentFacing = (catalogue: Record<string, unknown>) => Object.entries(catalogue).filter(([key]) => key !== 'developers').flatMap(([, value]) => strings(value));
    for (const text of studentFacing(en)) expect(text).not.toMatch(/document/iu);
    for (const text of studentFacing(hu)) expect(text).not.toMatch(/dokumentum/iu);
  });

  it('use the faculty terms in Hungarian', () => {
    expect(hu.fields.programme).toBe('Szak');
    expect(hu.fields.specialisation).toBe('Szakirány');
    expect(hu.fields.semester).toBe('Jelenlegi félév');
    expect(hu.chat.tools.get_registered_subjects).toBe('a felvett tantárgyaid');
  });

  it('close every Hungarian quotation opened with „ with ”, never with a straight quote', () => {
    const texts = strings(hu);
    expect(texts.some(text => text.includes('„X”'))).toBe(true);
    for (const text of texts) expect(text).not.toMatch(/„[^”]*"/u);
  });
});

describe('server messages', () => {
  it('shows a known problem in the page language and an unknown one as the server wrote it', () => {
    expect(problemText({ status: 429, title: 'Too many questions', detail: 'Wait.' }, messages('hu'))).toContain('sok kérdést');
    expect(problemText({ status: 429, title: 'Too many questions', detail: 'Wait.' }, messages('en'))).toBe('Too many questions: Wait.');
    expect(problemText({ status: 418, title: 'Teapot' }, messages('hu'))).toBe('Teapot');
    expect(problemText({ status: 502 }, messages('hu'))).toBe('A kérés nem sikerült (HTTP 502).');
  });

  it('translates the field messages of the registration form', () => {
    expect(serverText('Enter a valid e-mail address.', messages('hu'))).toBe('Adj meg egy érvényes e-mail-címet.');
    expect(serverText('Enter a valid e-mail address.', messages('en'))).toBe('Enter a valid e-mail address.');
  });

  it('writes dates the way each language does, in Budapest time', () => {
    expect(formatDateTime('2026-10-19T10:00:00.000Z', 'en')).toMatch(/19 Oct 2026/u);
    expect(formatDateTime('2026-10-19T10:00:00.000Z', 'hu')).toMatch(/2026\. okt\. 19\./u);
  });
});

describe('turn language', () => {
  it('reads Hungarian and English questions, and keeps the fallback on a tie', () => {
    expect(guessLanguage('Mikor kezdődik a vizsgaidőszak ebben a félévben?', 'en')).toBe('hu');
    expect(guessLanguage('How many credits do I need for the final exam?', 'hu')).toBe('en');
    expect(guessLanguage('NIKXPROG1', 'hu')).toBe('hu');
    expect(guessLanguage('NIKXPROG1', 'en')).toBe('en');
  });
});
