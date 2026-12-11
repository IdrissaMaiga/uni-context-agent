import { createStemmer } from 'multilingual-stemmer';
import type { Language } from '@rag/shared';

// Snowball stemming for Hungarian and English (architecture.md, Section 5.6), from the Snowball
// algorithms compiled to WebAssembly (multilingual-stemmer, Snowball 3.1.1). The stemmer of a chunk
// is chosen by the chunk's language, that of a query by the language of the question (Section 6.1).

type Stemmer = (word: string) => string;

const stemmers: Partial<Record<Language, Stemmer>> = {};
const caches: Record<Language, Map<string, string>> = { hu: new Map(), en: new Map() };

export function stem(word: string, language: Language): string {
  const cache = caches[language];
  const cached = cache.get(word);
  if (cached !== undefined) return cached;
  const stemmer = (stemmers[language] ??= createStemmer(language));
  const stemmed = stemmer(word);
  cache.set(word, stemmed);
  return stemmed;
}
