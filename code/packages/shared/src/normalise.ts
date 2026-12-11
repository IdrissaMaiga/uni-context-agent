// The one normalisation function of the block dump, the chunk offsets and the hit rule
// (architecture.md, Section 10.1): NFKC, dehyphenate, collapse whitespace, casefold.
// Every parser version must go through it, so changing it changes every stored offset.

const SOFT_HYPHEN = /\u00AD/g;
// A hyphen at a line break between two letters: "hall-\ngató" -> "hallgató"
const BROKEN_WORD = /(\p{L})-[ \t]*\r?\n[ \t]*(\p{Ll})/gu;
const WHITESPACE = /\s+/gu;

export function normaliseText(input: string): string {
  return input
    .normalize('NFKC')
    .replace(SOFT_HYPHEN, '')
    .replace(BROKEN_WORD, '$1$2')
    .replace(WHITESPACE, ' ')
    .trim()
    .toLowerCase();
}

// Whitespace and Unicode cleanup for block text, without casefolding.
// Parsers use it so stored block text stays readable.
export function tidyText(input: string): string {
  return input
    .normalize('NFKC')
    .replace(SOFT_HYPHEN, '')
    .replace(WHITESPACE, ' ')
    .trim();
}
