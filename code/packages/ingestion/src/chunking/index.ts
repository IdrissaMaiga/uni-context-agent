import { ChunkConfigurationSchema, type Chunk, type ChunkConfiguration, type ParsedDocument } from '@rag/shared';
import { createChunkContext } from './draft.ts';
import { chunkFixed } from './fixed.ts';
import { chunkSemantic, type EmbedSentences } from './semantic.ts';
import { chunkByStructure } from './structure.ts';
import type { Tokeniser } from './tokeniser.ts';
import { buildUnits, type Unit } from './units.ts';

export { alignPieces, createTokeniser, loadTokeniser, parseTokeniserId, TOKENISER_CACHE_DIR, tokeniserCacheDir, type Tokenised, type Tokeniser, type TokenSpan } from './tokeniser.ts';
export { sentenceStarts } from './sentences.ts';
export { buildUnits, sectionNumberOf, type Unit } from './units.ts';
export { cosineDistance, percentileOf, type EmbedSentences } from './semantic.ts';

// One chunker interface with the five configurations of the evaluation behind it, selected by the
// chunk configuration (architecture.md, Sections 5.4 and 10.2). Token counts come from the one
// pinned tokeniser; the cap of every configuration includes the heading path and the reserve below.

export interface ChunkingContext {
  tokeniser: Tokeniser;
  // The passage prefix whose tokens are reserved in every chunk; the e5 prefix by default, the
  // longest among the configured models, so the boundaries stay fixed across embedding models
  passagePrefix?: string;
  // Sentence embeddings for the semantic strategy
  embedSentences?: EmbedSentences;
  // Semantic strategy: the percentile of consecutive-sentence distances above which a boundary is drawn
  breakpointPercentile?: number;
}

export const DEFAULT_PASSAGE_PREFIX = 'passage: ';
// <s> and </s>, which the XLM-R models add around the input
export const SPECIAL_TOKENS = 2;
export const DEFAULT_BREAKPOINT_PERCENTILE = 90;

export async function chunkDocument(parsed: ParsedDocument, configuration: ChunkConfiguration, context: ChunkingContext): Promise<Chunk[]> {
  const config = ChunkConfigurationSchema.parse(configuration);
  if (config.tokeniser !== context.tokeniser.id) {
    throw new Error(`chunk configuration "${config.name}" pins tokeniser ${config.tokeniser}, but ${context.tokeniser.id} was given`);
  }
  const prefix = context.passagePrefix ?? DEFAULT_PASSAGE_PREFIX;
  const reserve = (prefix ? context.tokeniser.countTokens(prefix) : 0) + SPECIAL_TOKENS;
  const ctx = createChunkContext(config, context.tokeniser, reserve);
  const units = buildUnits(parsed, context.tokeniser);

  switch (config.strategy) {
    case 'structure':
      // A document without usable structure falls back to fixed-size with the same cap and overlap
      return hasStructure(units) ? chunkByStructure(units, ctx) : chunkFixed(units, ctx);
    case 'fixed':
      return chunkFixed(units, ctx);
    case 'semantic': {
      if (!context.embedSentences) throw new Error('semantic chunking needs an embedSentences function');
      return chunkSemantic(units, ctx, context.embedSentences, context.breakpointPercentile ?? DEFAULT_BREAKPOINT_PERCENTILE);
    }
  }
}

export function hasStructure(units: readonly Unit[]): boolean {
  return units.some(unit => unit.block.type === 'heading');
}
