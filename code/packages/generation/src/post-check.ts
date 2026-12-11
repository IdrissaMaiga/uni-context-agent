import type { Language } from '@rag/shared';
import type { ContextBlock } from '@rag/retrieval';
import { mapCitations, parseCitations } from './citations.ts';
import type { ReplaceReason, SourceEntry } from './events.ts';
import { isRefusal, notFoundAnswer } from './not-found.ts';

// The post-check, stage two of the two-stage refusal (architecture.md, Section 7.3). It runs on the
// finished answer and branches on the evidence the request actually had: an answer is grounded when
// it cites a valid context block, or when a Neptun tool answered during the request and the answer
// carries the [Neptun] marker. A tool that answered with no rows grounds the answer too: "Neptun lists
// no exam occasions" is a fact read from Neptun, not a gap in the documents. A refusal is accepted and given the canonical not-found form.
// Anything else is replaced by the not-found answer and flagged for review.

export interface PostCheckInput {
  text: string;
  language: Language;
  // The blocks the prompt carried: empty when the gate failed
  blocks: readonly ContextBlock[];
  // One boolean out of the tool loop: a Neptun tool executed and returned rows
  toolReturnedRows: boolean;
  // A Neptun tool executed without failing, with or without rows
  toolAnswered?: boolean;
  closestSources: readonly string[];
  toolsAttached: boolean;
  // The student has a Neptun link, with or without granted scopes: no offer to link it
  neptunLinked?: boolean;
}

export interface PostCheckResult {
  outcome: 'answer' | 'not_found';
  // The answer the student keeps
  text: string;
  // Set when the final text differs from the streamed one
  replaced?: ReplaceReason;
  cited: SourceEntry[];
  // Block numbers that name no block of the context; kept for review
  invalidCitations: number[];
  neptun: boolean;
  // An ungrounded answer that was replaced is logged for review
  review: boolean;
}

export function postCheck(input: PostCheckInput): PostCheckResult {
  // A refusal of the model after a Neptun tool has answered names the Neptun data beside the
  // documents. An ungrounded answer keeps the sentence of the documents: what the tool returned may
  // hold the answer, and the model failed to mark it.
  const neptunRead = input.toolReturnedRows || input.toolAnswered === true;
  const notFound = (reason: ReplaceReason) =>
    notFoundAnswer(input.language, {
      closestSources: input.closestSources,
      offerNeptunLink: !input.toolsAttached && !input.neptunLinked,
      neptunRead: neptunRead && reason === 'not_found'
    });
  const replaceWithNotFound = (reason: ReplaceReason, invalidCitations: number[] = [], review = false): PostCheckResult => {
    const text = notFound(reason);
    return { outcome: 'not_found', text, ...(text !== input.text.trim() && { replaced: reason }), cited: [], invalidCitations, neptun: false, review };
  };

  if (input.text.trim() === '') return replaceWithNotFound('empty');
  if (isRefusal(input.text)) return replaceWithNotFound('not_found');

  const parsed = parseCitations(input.text);
  const { cited, invalid } = mapCitations(parsed.numbers, input.blocks);
  // An empty result grounds a statement that Neptun lists nothing, which needs no number or date;
  // an answer that states one on an empty result has nothing to rest it on
  const emptyOnly = !input.toolReturnedRows && input.toolAnswered === true;
  const toolAnswered = input.toolReturnedRows || (emptyOnly && !/\d/u.test(input.text));
  const neptun = parsed.neptun && toolAnswered;
  if (cited.length > 0 || neptun) {
    // A cited number that names no block, a [Neptun] marker without a tool result, or a Neptun
    // answer that rests on an empty result alone, is kept for review
    const review = invalid.length > 0 || (parsed.neptun && !toolAnswered) || (neptun && emptyOnly && cited.length === 0);
    return { outcome: 'answer', text: input.text, cited, invalidCitations: invalid, neptun, review };
  }
  return replaceWithNotFound('ungrounded', invalid, true);
}
