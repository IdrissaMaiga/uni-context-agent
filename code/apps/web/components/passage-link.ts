import type { SourceEntry } from '@rag/generation/events';

// The link from a source card to the passage the answer used (architecture.md, Sections 3.1 and
// 4.2). The card renders the copy stored with the message, so the text is the chunk exactly as the
// answer saw it, whatever version the document has reached since. A PDF opens at the page of the
// chunk (#page=N, which the browsers' PDF viewers follow). A web page opens at the passage itself
// through a text fragment (#:~:text=) made of the first words of the chunk; a browser without
// fragment support, or a page whose text has changed, simply opens the page at the top.

const FRAGMENT_WORDS = 8;

// The characters a text fragment reserves ("-", "&", ",") are escaped beyond encodeURIComponent
const fragmentEncode = (text: string) => encodeURIComponent(text).replaceAll('-', '%2D');

export function fragmentStart(text: string): string | null {
  const all = text.replace(/\s+/gu, ' ').trim().split(' ');
  // Leading section signs, list markers and numbering are often laid out apart from the sentence;
  // from the first word on, the words stay contiguous, as a text fragment must match them
  const first = all.findIndex(word => /\p{L}/u.test(word));
  if (first === -1) return null;
  const words = all.slice(first, first + FRAGMENT_WORDS);
  return words.length >= 3 ? words.join(' ') : null;
}

export interface PassageLink {
  href: string;
  kind: 'page' | 'fragment';
}

export function passageLink(source: Pick<SourceEntry, 'url' | 'page' | 'text'>): PassageLink | null {
  if (!source.url) return null;
  const base = source.url.split('#', 1)[0]!;
  if (source.page !== null) return { href: `${base}#page=${source.page}`, kind: 'page' };
  if (/\.pdf(?:$|\?)/iu.test(base)) return null;
  const start = fragmentStart(source.text);
  return start ? { href: `${base}#:~:text=${fragmentEncode(start)}`, kind: 'fragment' } : null;
}

// The document itself, at the page of the chunk when it has one (the title link of the card)
export function documentLink(source: Pick<SourceEntry, 'url' | 'page'>): string | null {
  if (!source.url) return null;
  return source.page !== null ? `${source.url}#page=${source.page}` : source.url;
}
