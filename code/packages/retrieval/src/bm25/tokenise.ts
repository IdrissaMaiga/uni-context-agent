import type { Language } from '@rag/shared';
import { stem } from './stem.ts';
import { isStopWord } from './stopwords.ts';

// BM25 tokenisation (architecture.md, Section 5.6): lower-casing, accent-preserving word splitting,
// stop words removed and Snowball stems by language, with identifiers preserved exactly: section
// numbers ("48. §" and "§ 48" both become "48.§"), subject codes (NSXSFAHBNF), decimal headings
// (2.1) and ISO dates (2026-09-01) are neither stemmed nor dropped. The same function serves the
// index and the query, with the language of the chunk or of the question respectively.

export interface Token {
  term: string;
  identifier: boolean;
}

const TOKEN = /(\d+)\s*\.?\s*§|§\s*(\d+)|\d{4}-\d{2}-\d{2}|\d+(?:\.\d+)+|[\p{L}\p{N}]+/gu;
// Upper-case letters and digits, six or more, as the university's subject codes are written
const SUBJECT_CODE = /^[A-Z][A-Z0-9]{5,}$/u;

export function tokenise(text: string, language: Language): Token[] {
  const tokens: Token[] = [];
  for (const match of text.matchAll(TOKEN)) {
    const section = match[1] ?? match[2];
    if (section !== undefined) {
      tokens.push({ term: `${section}.§`, identifier: true });
      continue;
    }
    const raw = match[0];
    if (/\d/u.test(raw) && /[-.]/u.test(raw)) {
      tokens.push({ term: raw, identifier: true });
      continue;
    }
    if (SUBJECT_CODE.test(raw)) {
      tokens.push({ term: raw.toLowerCase(), identifier: true });
      continue;
    }
    const word = raw.toLowerCase();
    if (isStopWord(word, language)) continue;
    tokens.push({ term: stem(word, language), identifier: false });
  }
  return tokens;
}

export const terms = (text: string, language: Language): string[] => tokenise(text, language).map(token => token.term);
