import { assembleContext, type AssembledContext, type AssembleOptions, type ContextChunk } from './context.ts';
import { retrieve, type RankedCandidate, type RetrievalConfiguration, type RetrievalDependencies, type RetrievalRequest, type RetrievalTrace } from './retrieve.ts';

// Retrieval and context assembly as one call (architecture.md, Sections 6.2 to 6.5): the ranked
// candidates are read with their provenance and assembled under the token budget, with the language
// preference of the question. The chat, the harness and the public API use the same two steps; the
// evidence gate of Section 6.4 reads the trace afterwards, so the context is assembled even when the
// gate later fails, which lets the not-found answer name the closest sources.

export interface ContextRetrieval {
  ranked: RankedCandidate[];
  context: AssembledContext;
  trace: RetrievalTrace;
}

export interface ContextRetrievalOptions {
  // Reads the ranked chunks with their provenance, in rank order (loadContextChunks of the db package)
  loadChunks: (chunkIds: readonly string[]) => Promise<ContextChunk[]>;
  budget: number;
  // The validity rule: a window that covers the date of the question (the filter of Section 6.1), or
  // also a window that has not begun yet, so that the calendar of the next semester answers a
  // question asked before it starts; expired documents stay out either way (the chat's option)
  validity?: 'covering' | 'current_or_upcoming';
  languagePreference?: AssembleOptions['languagePreference'];
}

// The request as the branches receive it: under the upcoming rule the date leaves the filters, and
// expired chunks are removed after loading
export function branchRequest(request: RetrievalRequest, options: Pick<ContextRetrievalOptions, 'validity'>): RetrievalRequest {
  if (options.validity !== 'current_or_upcoming' || !request.filters?.date) return request;
  const { date: _date, ...filters } = request.filters;
  return { ...request, filters };
}

export function withoutExpired<T extends Pick<ContextChunk, 'validTo'>>(chunks: readonly T[], date: string | undefined, options: Pick<ContextRetrievalOptions, 'validity'>): T[] {
  if (options.validity !== 'current_or_upcoming' || !date) return [...chunks];
  return chunks.filter(chunk => chunk.validTo === null || chunk.validTo >= date);
}

export async function retrieveContext(
  request: RetrievalRequest,
  config: RetrievalConfiguration,
  deps: RetrievalDependencies,
  options: ContextRetrievalOptions
): Promise<ContextRetrieval> {
  const { ranked, trace } = await retrieve(branchRequest(request, options), config, deps);
  const chunks = withoutExpired(await options.loadChunks(ranked.map(candidate => candidate.chunkId)), request.filters?.date, options);
  const context = assembleContext(chunks, { budget: options.budget, language: request.language, ...(options.languagePreference && { languagePreference: options.languagePreference }) });
  return { ranked, context, trace: { ...trace, filters: request.filters ?? {}, ...(options.validity === 'current_or_upcoming' && { validity: 'current_or_upcoming' as const }) } };
}
