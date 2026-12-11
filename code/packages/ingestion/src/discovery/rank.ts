// The ranking of discovery candidates (architecture.md, Section 5.1, "Discovery"). A cheap lexical
// score on the title, the address and the snippet orders every candidate and keeps the best ones
// when there are more than the run embeds; those are then scored by the cosine similarity of the
// topic's query embedding and each candidate's passage embedding, through the embedder of the
// e5 configuration with its query and passage prefixes, with the lexical score added at a small
// weight. Without an embedder the lexical score stands.

export const MAX_EMBEDDED_CANDIDATES = 200;
// Candidates that share no term with the topic are embedded only to fill the shortlist up to this
// many, so a topic named in other words (English for a Hungarian site) still finds its pages, while
// a topic with many hits is not padded with unrelated pages (the first live run, Mon 19 October)
export const MIN_SHORTLIST = 50;
// The weight of the lexical score beside the cosine: the cosine of e5 lies in a narrow band
// (0.78 to 0.86 for related and unrelated university pages alike), so a term the title or the
// address shares with the topic separates what the cosine alone barely orders
export const LEXICAL_WEIGHT = 0.15;

// Lower case without diacritics, so "vizsgaszabályzat" matches the address slug "vizsgaszabalyzat"
export function foldText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase();
}

export function terms(text: string): string[] {
  return foldText(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(term => term.length >= 3);
}

export interface RankInput {
  url: string;
  title: string;
  snippet: string | null;
}

// The share of the topic's terms the candidate holds, with a term counted when a word of the
// candidate starts with it or contains it (Hungarian compounds and suffixes), title hits weighted
// over address and snippet hits; between 0 and 1
export function lexicalScore(topic: string, candidate: RankInput): number {
  const wanted = [...new Set(terms(topic))];
  if (wanted.length === 0) return 0;
  const title = foldText(candidate.title);
  const address = foldText(decodeSafe(candidate.url));
  const snippet = foldText(candidate.snippet ?? '');
  let score = 0;
  for (const term of wanted) {
    // A long term also matches by its stem, so "szabályzata" finds "szabályzat"
    const stem = term.length > 6 ? term.slice(0, term.length - 2) : term;
    if (title.includes(stem)) score += 0.6;
    else if (address.includes(stem)) score += 0.3;
    else score += 0.3 * Math.max(partialMatch(term, title), partialMatch(term, address) / 2);
    if (snippet.includes(stem)) score += 0.1;
  }
  return Math.min(1, score / wanted.length);
}

// A Hungarian compound such as "vizsgaszabályzat" is often written apart or in another form
// ("szabályzatok", "vizsgaidőszak"): the share of the term's six-character pieces the text holds,
// counted from a quarter of them up, so that a stray shared syllable scores nothing
export function partialMatch(term: string, text: string): number {
  if (term.length < 8) return 0;
  const pieces: string[] = [];
  for (let i = 0; i + 6 <= term.length; i++) pieces.push(term.slice(i, i + 6));
  const share = pieces.filter(piece => text.includes(piece)).length / pieces.length;
  return share >= 0.25 ? share : 0;
}

function decodeSafe(url: string): string {
  try {
    return decodeURIComponent(url);
  } catch {
    return url;
  }
}

export function cosine(x: readonly number[], y: readonly number[]): number {
  let dot = 0;
  let nx = 0;
  let ny = 0;
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    dot += x[i]! * y[i]!;
    nx += x[i]! * x[i]!;
    ny += y[i]! * y[i]!;
  }
  return nx === 0 || ny === 0 ? 0 : dot / Math.sqrt(nx * ny);
}

// What the ranking needs of an embedder (the Embedder of @rag/models)
export interface RankingEmbedder {
  embed(texts: readonly string[], input: 'passage' | 'query'): Promise<{ vectors: number[][]; tokens: number }>;
  embedQuery(text: string): Promise<number[]>;
}

// The text a candidate is embedded by: its title, its address and its first text
export const passageOf = (candidate: RankInput): string => [candidate.title, decodeSafe(candidate.url), candidate.snippet ?? ''].filter(Boolean).join('\n').slice(0, 1200);

export interface Ranked<T> {
  item: T;
  score: number;
  lexical: number;
  embedded: boolean;
}

export interface RankResult<T> {
  ranked: Array<Ranked<T>>;
  embedded: number;
  tokens: number;
}

// Orders the candidates by lexical score, keeps those that share a term with the topic (filled up
// to MIN_SHORTLIST with the others), embeds at most `cap` of them and orders those by the blended
// score; the rest are dropped, so a run stores at most `cap` candidates
export async function rankCandidates<T extends RankInput>(topic: string, candidates: readonly T[], embedder: RankingEmbedder | null, cap: number = MAX_EMBEDDED_CANDIDATES): Promise<RankResult<T>> {
  const ordered = candidates.map((item, index) => ({ item, lexical: lexicalScore(topic, item), index })).sort((x, y) => y.lexical - x.lexical || x.index - y.index);
  const hits = ordered.filter(entry => entry.lexical > 0);
  const fill = ordered.filter(entry => entry.lexical === 0).slice(0, Math.max(0, MIN_SHORTLIST - hits.length));
  const lexical = [...hits, ...fill].slice(0, cap);
  if (!embedder || lexical.length === 0) {
    return { ranked: lexical.map(entry => ({ item: entry.item, score: entry.lexical, lexical: entry.lexical, embedded: false })), embedded: 0, tokens: 0 };
  }
  const query = await embedder.embedQuery(topic);
  const passages = await embedder.embed(
    lexical.map(entry => passageOf(entry.item)),
    'passage'
  );
  const ranked = lexical
    .map((entry, i) => ({ item: entry.item, lexical: entry.lexical, score: (1 - LEXICAL_WEIGHT) * cosine(query, passages.vectors[i] ?? []) + LEXICAL_WEIGHT * entry.lexical, embedded: true }))
    .sort((x, y) => y.score - x.score || y.lexical - x.lexical);
  return { ranked, embedded: lexical.length, tokens: passages.tokens };
}
