import type { Language } from '@rag/shared';

// Context assembly (architecture.md, Section 6.5). Chunks are taken in rank order until the token
// budget is reached; near-duplicates are removed; where two language versions of one document both
// qualify, the version in the language of the question is kept. The context is ordered with the
// highest-ranked chunk first and the second-highest last, and every block carries its citation
// number and provenance. There is no cap on the number of chunks: the budget alone decides, so the
// evaluation's Recall@budget and the deployed context are the same object (Section 10.3).

export const DEFAULT_CONTEXT_BUDGET = 3000;
// A chunk is a near-duplicate when more than this share of its body lies inside the body of one
// higher-ranked chunk of the same document version; neighbours sharing only the overlap are kept
export const NEAR_DUPLICATE_SHARE = 0.5;

export interface ContextChunk {
  chunkId: string;
  documentId: string;
  documentVersionId: string;
  title: string;
  url: string | null;
  language: Language;
  headingPath: string[];
  sectionNumber: string | null;
  page: number | null;
  validFrom: string | null;
  validTo: string | null;
  // The chunk body
  text: string;
  // Counted by the pinned tokeniser of the chunk configuration, heading path and reserve included
  tokenCount: number;
  // Span of the body in the normalised text of the document version
  bodyStart: number;
  bodyEnd: number;
  // Documents that are language versions of one another share this key; null when none is known
  translationGroup?: string | null;
}

export interface ContextBlock extends ContextChunk {
  // Citation number, in the order the blocks are presented
  citation: number;
  // 1-based position of the chunk in the ranked list
  rank: number;
}

export type DropReason = 'near_duplicate' | 'other_language_version' | 'budget';

export interface AssembledContext {
  // In presentation order
  blocks: ContextBlock[];
  // The chunks of the context in rank order: the list Recall@budget reads
  rankedChunkIds: string[];
  usedTokens: number;
  budget: number;
  dropped: Array<{ chunkId: string; rank: number; reason: DropReason }>;
}

export interface AssembleOptions {
  budget?: number;
  // The language of the question, which decides between two equally valid language versions
  language: Language;
  // Where a language version must be to displace its other-language version: anywhere in the ranked
  // list, or among the chunks already kept for the context, so that a low-ranked chunk of one version
  // cannot remove the only chunk that holds the answer (the rule of the chat, the public API and the
  // evaluation, Section 6.5)
  languagePreference?: 'ranked_list' | 'context';
}

export function assembleContext(ranked: readonly ContextChunk[], options: AssembleOptions): AssembledContext {
  const budget = options.budget ?? DEFAULT_CONTEXT_BUDGET;
  const dropped: AssembledContext['dropped'] = [];

  // Translation groups in which a version in the language of the question qualifies
  const groupsWithQuestionLanguage = new Set(
    ranked.flatMap(chunk => (chunk.translationGroup && chunk.language === options.language ? [chunk.translationGroup] : []))
  );

  const kept: Array<{ chunk: ContextChunk; rank: number }> = [];
  let usedTokens = 0;
  let full = false;
  ranked.forEach((chunk, index) => {
    const rank = index + 1;
    if (full) return dropped.push({ chunkId: chunk.chunkId, rank, reason: 'budget' });
    const displacedBy =
      options.languagePreference === 'context'
        ? kept.some(({ chunk: higher }) => higher.translationGroup === chunk.translationGroup && higher.language === options.language)
        : groupsWithQuestionLanguage.has(chunk.translationGroup ?? '');
    if (chunk.translationGroup && chunk.language !== options.language && displacedBy) {
      return dropped.push({ chunkId: chunk.chunkId, rank, reason: 'other_language_version' });
    }
    if (kept.some(({ chunk: higher }) => isNearDuplicate(chunk, higher))) {
      return dropped.push({ chunkId: chunk.chunkId, rank, reason: 'near_duplicate' });
    }
    if (usedTokens + chunk.tokenCount > budget) {
      full = true;
      return dropped.push({ chunkId: chunk.chunkId, rank, reason: 'budget' });
    }
    usedTokens += chunk.tokenCount;
    kept.push({ chunk, rank });
  });

  const blocks = presentationOrder(kept).map(({ chunk, rank }, i) => ({ ...chunk, rank, citation: i + 1 }));
  return { blocks, rankedChunkIds: kept.map(({ chunk }) => chunk.chunkId), usedTokens, budget, dropped };
}

// More than half of the body of `chunk` lies inside the body of `higher`, in the same document version
export function isNearDuplicate(chunk: ContextChunk, higher: ContextChunk): boolean {
  if (chunk.documentVersionId !== higher.documentVersionId) return false;
  const length = chunk.bodyEnd - chunk.bodyStart;
  if (length <= 0) return false;
  const overlap = Math.min(chunk.bodyEnd, higher.bodyEnd) - Math.max(chunk.bodyStart, higher.bodyStart);
  return overlap > NEAR_DUPLICATE_SHARE * length;
}

// Ranks 1, 3, 5, ... from the front and ..., 6, 4, 2 towards the end: the highest-ranked chunk
// first and the second-highest last
export function presentationOrder<T>(rankOrder: readonly T[]): T[] {
  const front = rankOrder.filter((_, i) => i % 2 === 0);
  const back = rankOrder.filter((_, i) => i % 2 === 1).reverse();
  return [...front, ...back];
}

// One block as the prompt shows it: citation number, title, heading path, section, validity window
// and source URL with page, then the body
export function renderContextBlock(block: ContextBlock): string {
  const lines = [`[${block.citation}] ${block.title}`];
  if (block.headingPath.length > 0) lines.push(`Section path: ${block.headingPath.join(' > ')}`);
  if (block.sectionNumber) lines.push(`Section: ${block.sectionNumber}`);
  if (block.validFrom || block.validTo) lines.push(`Valid: ${block.validFrom ?? 'open'} to ${block.validTo ?? 'open'}`);
  if (block.url) lines.push(`Source: ${block.url}${block.page !== null ? ` (page ${block.page})` : ''}`);
  lines.push('', block.text);
  return lines.join('\n');
}

export function renderContext(context: AssembledContext): string {
  return context.blocks.map(renderContextBlock).join('\n\n');
}
