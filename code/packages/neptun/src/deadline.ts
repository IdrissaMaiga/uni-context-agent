// The deadline rule of get_messages (architecture.md, Section 8.1). Neptun does not label a message
// as a deadline announcement, so a message matches when its subject or body contains a date or a
// deadline expression from the stated lists below, and only the sentences that carry one leave the
// tool, at most MAX_MESSAGE_SENTENCES per message: the sentence that answers a question need not be
// the first dated one of its message. Known misses, which Appendix A.3 lists: a sentence that names
// neither a date nor one of the expressions, such as "a feltöltés vasárnap éjfélig lehetséges" (a
// weekday and a time only), and relative dates such as "jövő héten" or "next Friday".

// The inbox window of get_messages: the most recent messages the tool reads (Section 8.1)
export const MESSAGE_WINDOW = 50;
// The matching sentences of one message that leave the tool, in the order of the body
export const MAX_MESSAGE_SENTENCES = 3;

const HU_MONTHS = 'január|február|március|április|május|június|július|augusztus|szeptember|október|november|december';
const EN_MONTHS = 'January|February|March|April|May|June|July|August|September|October|November|December';

// Dates as Hungarian and English notices write them
export const DATE_PATTERNS: readonly RegExp[] = [
  // 2026.10.30., 2026. 10. 30.
  /\b20\d{2}\.\s?(0?[1-9]|1[0-2])\.\s?(0?[1-9]|[12]\d|3[01])\.?/u,
  // 2026-10-30
  /\b20\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])\b/u,
  // (2026.) október 26-án, október 30-ig
  new RegExp(`(?<![\\p{L}])(${HU_MONTHS})\\s+(0?[1-9]|[12]\\d|3[01])\\b`, 'iu'),
  // December 1, 2026; 1 December 2026
  new RegExp(`\\b(${EN_MONTHS})\\s+(0?[1-9]|[12]\\d|3[01])\\b`, 'iu'),
  new RegExp(`\\b(0?[1-9]|[12]\\d|3[01])\\s+(${EN_MONTHS})\\b`, 'iu'),
  // 30/10/2026, 10/30/2026
  /\b\d{1,2}\/\d{1,2}\/20\d{2}\b/u
];

// Words that announce a deadline without a date in the same sentence
export const DEADLINE_EXPRESSIONS: readonly RegExp[] = [/határid/iu, /legkésőbb/iu, /\bdeadline/iu, /\bdue\s+(by|on)\b/iu, /\bno later than\b/iu];

export function matchesDeadlineRule(text: string): boolean {
  return DATE_PATTERNS.some(pattern => pattern.test(text)) || DEADLINE_EXPRESSIONS.some(pattern => pattern.test(text));
}

// The text of an HTML message body: tags removed, entities of the common kinds decoded, paragraph
// and line breaks kept as sentence boundaries
export function htmlToText(html: string): string {
  return html
    .replace(/<\s*(br|\/p|\/div|\/li|\/h\d)\b[^>]*>/giu, '\n')
    .replace(/<[^>]+>/gu, '')
    .replace(/&nbsp;/gu, ' ')
    .replace(/&amp;/gu, '&')
    .replace(/&lt;/gu, '<')
    .replace(/&gt;/gu, '>')
    .replace(/&quot;/gu, '"')
    .replace(/&#39;/gu, "'")
    .replace(/[ \t]+/gu, ' ')
    .trim();
}

// Sentences end at a full stop, question or exclamation mark followed by a space and a capital
// letter, or at a line break. A date such as "2026. október 26-án" keeps its full stop inside the
// sentence because a lower-case word follows it.
export function sentences(text: string): string[] {
  return text
    .split(/\n+|(?<=[.!?])\s+(?=[\p{Lu}])/u)
    .map(sentence => sentence.trim())
    .filter(Boolean);
}

export interface DeadlineMatch {
  matched: boolean;
  // The sentences of the body that carry a date or an expression, in the order of the body and at
  // most MAX_MESSAGE_SENTENCES of them; empty when only the subject did
  sentences: string[];
}

export function applyDeadlineRule(subject: string, htmlBody: string): DeadlineMatch {
  const matching = sentences(htmlToText(htmlBody)).filter(matchesDeadlineRule).slice(0, MAX_MESSAGE_SENTENCES);
  return { matched: matching.length > 0 || matchesDeadlineRule(subject), sentences: matching };
}
