import { isStepCount, ToolLoopAgent, type ToolSet } from 'ai';
import type { Language, RetrievalFilters } from '@rag/shared';
import { containsSecret, GENERATION_SETTINGS, guardLanguageModel, MINIMAL_REASONING_OPTIONS, PayloadRefusedError, type Generator, type PayloadSecrets } from '@rag/models';
import { detectLanguage, evidenceGate, extractIdentifiers, type AssembledContext, type EvidenceThresholds, type GateDecision, type RetrievalTrace } from '@rag/retrieval';
import { sourceEntry } from './citations.ts';
import type { ChatEvent, ErrorCode, ReplaceReason, SourceEntry } from './events.ts';
import { MAX_CLOSEST_SOURCES, notFoundAnswer } from './not-found.ts';
import { postCheck } from './post-check.ts';
import { buildMessages, buildSystemPrompt, CONVERSATION_WINDOW, type ConversationTurn, type ProfileBlock } from './prompt.ts';
import { rewriteFollowUp } from './rewrite.ts';
import { anchorTerm } from './term-anchor.ts';
import { createSentenceBuffer } from './sentences.ts';

// One answer, end to end (architecture.md, Sections 6.1, 6.4 and 7): every question follows one
// path. It is retrieved, the evidence gate reads the trace, and the generator is called with the
// grounded prompt and, when the student has a live Neptun link, the six tools; the model decides
// whether a question needs the student's record. Without tools a failed gate gives the not-found
// answer without a model call. With tools a failed gate travels into the prompt as a flag, because
// a question about the student's own record scores low against a corpus that holds nothing about
// the student. The answer streams as typed events; the post-check runs on the finished text and
// its replacement travels on the done event.

// The ToolLoopAgent stops after three tool steps (Section 7.4); the step after them must answer
export const MAX_TOOL_STEPS = 3;

export interface AnswerRequest {
  question: string;
  // The conversation window; only its last six turns are used (Section 7.5)
  history?: readonly ConversationTurn[];
  // Summary of the conversation before the six-turn window (Section 7.5)
  synopsis?: string | null;
  // ISO date of the question: the validity filter and the "today" of the prompt
  date: string;
  // The programme filter of the student profile, and the other request filters
  filters?: Omit<RetrievalFilters, 'date' | 'language'>;
  // With personalisation on (Section 8.5)
  profile?: ProfileBlock | null;
  // The language a question without evidence of its own is answered in
  fallbackLanguage?: Language;
  abortSignal?: AbortSignal;
}

export interface RetrievedContext {
  context: AssembledContext;
  trace: RetrievalTrace;
}

// What the pipeline asks retrieval for: the question, or the self-contained rewrite of a follow-up,
// with the identifiers extracted from it for the exact-match boost of the BM25 branch (Section 6.1)
export interface RetrieveRequest {
  query: string;
  language: Language;
  filters: RetrievalFilters;
  exactTerms?: readonly string[];
  // The secrets of the student's Neptun link while one exists: a model call that retrieval makes
  // itself (the translation of the cross-lingual query) goes through the payload guard (Section 7.7)
  secrets?: () => PayloadSecrets;
  // The student's request; its cancellation stops the reranking
  signal?: AbortSignal;
}

export interface AnswerDependencies {
  retrieve(request: RetrieveRequest): Promise<RetrievedContext>;
  thresholds: EvidenceThresholds;
  generator: Generator;
  // The Neptun tools, attached only while the session has a live link (Section 7.4)
  tools?: ToolSet | null;
  // The secrets of the link, refused in every model request (Section 7.7)
  secrets?: () => PayloadSecrets;
  messageId?: () => string;
  maxToolSteps?: number;
  // The clock of the answer's timings in milliseconds; injected in tests
  now?: () => number;
  // The record of the answer for the message row and the log
  onComplete?: (record: AnswerRecord) => void;
}

export interface AnswerRecord {
  messageId: string;
  language: Language;
  branch: 'document' | 'personal';
  outcome: 'answer' | 'not_found' | 'error';
  // The answer the student keeps; null after an error
  text: string | null;
  cited: SourceEntry[];
  invalidCitations: number[];
  replaced: ReplaceReason | null;
  // An ungrounded answer that was replaced, or a citation that named no block
  review: boolean;
  toolsCalled: string[];
  gate: GateDecision | null;
  provider: string | null;
  model: string | null;
  errorCode: ErrorCode | null;
  // The retrieval trace of a document answer; a personal answer keeps none (Section 4.2)
  retrievalTrace: RetrievalTrace | null;
  // The closest sources a not-found answer names, as entries the sources panel shows; never cited
  closest?: SourceEntry[];
  // The answer may carry values of the student's Neptun record: a tool returned rows, or the
  // conversation window held a personal answer. Such an answer is kept for the session only and
  // stored as a stub, like a personal answer (Sections 4.2 and 7.5)
  sessionOnly: boolean;
  // The time to the first text the student saw and to the end of the answer, from the start of the
  // request in the pipeline (stored with each answer); firstTokenMs
  // is null when no text was shown
  timings?: { firstTokenMs: number | null; totalMs: number };
  // What the context assembly kept and dropped (Section 6.5): identifiers and counts only; null for a
  // personal answer and after an error
  context?: AnswerContextRecord | null;
}

export interface AnswerContextRecord {
  rankedChunkIds: string[];
  usedTokens: number;
  budget: number;
  dropped: AssembledContext['dropped'];
}

const contextRecord = (context: AssembledContext): AnswerContextRecord => ({ rankedChunkIds: context.rankedChunkIds, usedTokens: context.usedTokens, budget: context.budget, dropped: context.dropped });

const NOTICES: Record<ErrorCode, Record<Language, string>> = {
  generator_unavailable: {
    hu: 'A válaszadó modell most nem érhető el. Kérlek, próbáld újra később.',
    en: 'The answering model is not available at the moment. Please try again later.'
  },
  retrieval_unavailable: {
    hu: 'A dokumentumkeresés most nem érhető el. Kérlek, próbáld újra később.',
    en: 'Document search is not available at the moment. Please try again later.'
  },
  payload_refused: {
    hu: 'A kérdés a Neptun-fiókod kódját vagy hozzáférési adatát tartalmazza, ezért nem került a modellhez. Kérlek, kérdezz nélküle.',
    en: 'Your question contains the code or a credential of your Neptun account, so it was not sent to the model. Please ask without it.'
  },
  internal: {
    hu: 'Hiba történt a válasz készítése közben.',
    en: 'Something went wrong while the answer was prepared.'
  }
};

export function errorNotice(code: ErrorCode, language: Language): string {
  return NOTICES[code][language];
}

const rowCount = (output: unknown): number =>
  typeof output === 'object' && output !== null && Array.isArray((output as { rows?: unknown }).rows) ? (output as { rows: unknown[] }).rows.length : 0;

// The documents behind the blocks below the threshold, best rank first, one entry per title, as
// the not-found answer names them; numbered from 1 for the sources panel, never cited in the text
function closestSources(context: AssembledContext): SourceEntry[] {
  const entries: SourceEntry[] = [];
  for (const block of [...context.blocks].sort((x, y) => x.rank - y.rank)) {
    if (entries.length === MAX_CLOSEST_SOURCES) break;
    if (entries.some(entry => entry.title === block.title)) continue;
    entries.push({ ...sourceEntry(block), citation: entries.length + 1 });
  }
  return entries;
}

// The continuity rule of a follow-up (Section 7.5). A follow-up names its subject by a pronoun and
// asks for one more detail of a passage already used, so the reranker scores its rewrite lower than
// the question that opened the topic (acceptance task T2: 0.84 to 0.95
// for the prerequisite of a curriculum row). When the gate fails by score and the context of the
// follow-up holds a chunk that the answer directly before it cited, the gate passes, marked as
// passed by continuity. The grounding rule and the post-check then decide as for any answer: a
// follow-up that the passage does not answer still ends in the not-found answer.
export function continuityGate(gate: GateDecision, context: AssembledContext, history: readonly ConversationTurn[]): GateDecision {
  if (gate.passed) return gate;
  const cited = history[history.length - 1]?.citedChunkIds ?? [];
  if (cited.length === 0) return gate;
  return context.blocks.some(block => cited.includes(block.chunkId)) ? { ...gate, passed: true, continuity: true } : gate;
}

// A translation of a withheld rewrite would carry the rewrite into the stored trace (Section 6.1)
export function withheldTranslation(trace: RetrievalTrace): RetrievalTrace {
  if (!trace.rewrite?.withheld || !trace.crossLingual) return trace;
  return { ...trace, crossLingual: { ...trace.crossLingual, query: null, withheld: true } };
}

export async function* answer(request: AnswerRequest, deps: AnswerDependencies): AsyncGenerator<ChatEvent> {
  const messageId = (deps.messageId ?? (() => crypto.randomUUID()))();
  const clock = deps.now ?? (() => performance.now());
  const started = clock();
  let firstTokenAt: number | null = null;
  const shown = () => {
    if (firstTokenAt === null) firstTokenAt = clock();
  };
  const timings = () => ({ firstTokenMs: firstTokenAt === null ? null : Math.round(firstTokenAt - started), totalMs: Math.round(clock() - started) });
  const language = detectLanguage(request.question, request.fallbackLanguage);
  const { model: modelId, provider } = deps.generator.description;
  const windowPersonal = (request.history ?? []).slice(-CONVERSATION_WINDOW).some(turn => turn.personal === true);
  const base = { messageId, language, cited: [], invalidCitations: [], replaced: null, review: false, toolsCalled: [] as string[], provider: null, model: null, sessionOnly: windowPersonal };
  // A student with a Neptun link is not offered the link again, whatever scopes were granted
  const neptunLinked = Boolean(deps.secrets);

  const fail = (code: ErrorCode, gate: GateDecision | null, toolsCalled: string[], called: boolean): ChatEvent => {
    deps.onComplete?.({
      ...base,
      branch: 'document',
      outcome: 'error',
      text: null,
      toolsCalled,
      gate,
      errorCode: code,
      retrievalTrace: null,
      ...(called && { provider, model: modelId }),
      timings: timings(),
      context: null
    });
    return { type: 'error', code, message: errorNotice(code, language) };
  };

  const history = (request.history ?? []).slice(-CONVERSATION_WINDOW);
  // The payload refusal (Sections 7.7 and 9): while the student has a Neptun link, a question or a
  // window that holds the link's secrets goes to no endpoint at all, neither the generator nor the
  // query embedding, the reranker or the rewrite
  if (deps.secrets && containsSecret(JSON.stringify([request.question, history]), deps.secrets())) {
    yield fail('payload_refused', null, [], false);
    return;
  }
  const model = deps.secrets ? guardLanguageModel(deps.generator.model, deps.secrets) : deps.generator.model;

  // A follow-up is rewritten into a self-contained query for retrieval (Sections 6.1 and 7.5); a
  // failed rewrite leaves the question as it was asked. A rewrite made over a window that holds a
  // personal turn is kept out of the trace, which is persisted (Section 4.2).
  let query = request.question;
  let rewrite: RetrievalTrace['rewrite'];
  if (history.length > 0) {
    const withheld = history.some(turn => turn.personal === true);
    try {
      const rewritten = await rewriteFollowUp(model, request.question, history, language, request.abortSignal, request.synopsis);
      if (rewritten) query = rewritten;
      rewrite = { query: withheld ? null : (rewritten ?? null), withheld, error: null };
    } catch (error) {
      if (error instanceof PayloadRefusedError) {
        yield fail('payload_refused', null, [], true);
        return;
      }
      rewrite = { query: null, withheld, error: error instanceof Error ? error.message : String(error) };
    }
  }

  // Retrieval: an unreachable embedding endpoint ends the request; there is no BM25-only fallback
  let retrieved: RetrievedContext;
  let gate: GateDecision;
  try {
    const exactTerms = extractIdentifiers(query);
    // "This semester" is searched as the current term, which the calendars name
    retrieved = await deps.retrieve({ query: anchorTerm(query, request.date, language), language, filters: { ...request.filters, date: request.date }, ...(exactTerms.length > 0 && { exactTerms }), ...(deps.secrets && { secrets: deps.secrets }), ...(request.abortSignal && { signal: request.abortSignal }) });
    if (rewrite) retrieved = { ...retrieved, trace: withheldTranslation({ ...retrieved.trace, rewrite }) };
    gate = continuityGate(evidenceGate(retrieved.trace, deps.thresholds), retrieved.context, history);
  } catch {
    yield fail('retrieval_unavailable', null, [], false);
    return;
  }

  const toolsAttached = Boolean(deps.tools && Object.keys(deps.tools).length > 0);
  const blocks = gate.passed ? retrieved.context.blocks : [];
  const closest = gate.passed ? [] : closestSources(retrieved.context);
  const closestTitles = closest.map(entry => entry.title);

  // Stage one of the refusal: no evidence and no tools, so no model call
  if (!gate.passed && !toolsAttached) {
    const text = notFoundAnswer(language, { closestSources: closestTitles, offerNeptunLink: !neptunLinked });
    yield { type: 'sources', sources: [] };
    shown();
    yield { type: 'text-delta', text };
    yield { type: 'done', messageId, provider: null, model: null, branch: 'document', outcome: 'not_found', citations: [], neptun: false, ...(closest.length > 0 && { closest }) };
    deps.onComplete?.({ ...base, branch: 'document', outcome: 'not_found', text, gate, errorCode: null, retrievalTrace: retrieved.trace, closest, timings: timings(), context: contextRecord(retrieved.context) });
    return;
  }

  yield { type: 'sources', sources: blocks.map(sourceEntry) };

  const maxToolSteps = deps.maxToolSteps ?? MAX_TOOL_STEPS;
  const agent = new ToolLoopAgent({
    model,
    instructions: buildSystemPrompt({
      language,
      context: gate.passed ? retrieved.context : null,
      toolsAttached,
      documentEvidenceInsufficient: !gate.passed,
      profile: request.profile ?? null,
      synopsis: request.synopsis ?? null,
      today: request.date
    }),
    ...(toolsAttached && { tools: deps.tools! }),
    ...GENERATION_SETTINGS,
    // The generator reasons before it answers; the answer asks for the lowest effort, as every
    // other call does (Section 7.1), so that a short answer does not wait tens of seconds
    providerOptions: MINIMAL_REASONING_OPTIONS,
    stopWhen: isStepCount(maxToolSteps + 1),
    // After the last tool step the model must answer with what it has
    prepareStep: ({ stepNumber }) => (stepNumber >= maxToolSteps ? { toolChoice: 'none' as const } : undefined)
  });

  const buffer = createSentenceBuffer();
  const toolsCalled: string[] = [];
  let streamed = '';
  let toolReturnedRows = false;
  let toolAnswered = false;
  let served = provider;
  try {
    const result = await agent.stream({ messages: buildMessages(request.question, history), ...(request.abortSignal && { abortSignal: request.abortSignal }) });
    for await (const part of result.fullStream) {
      if (part.type === 'text-delta') {
        for (const segment of buffer.push(part.text)) {
          streamed += segment;
          shown();
          yield { type: 'text-delta', text: segment };
        }
      } else if (part.type === 'tool-call') {
        toolsCalled.push(part.toolName);
        yield { type: 'tool-status', tool: part.toolName, status: 'running' };
      } else if (part.type === 'tool-result') {
        const rows = rowCount(part.output);
        toolAnswered = true;
        if (rows > 0) toolReturnedRows = true;
        yield { type: 'tool-status', tool: part.toolName, status: 'done', rows };
      } else if (part.type === 'tool-error') {
        yield { type: 'tool-status', tool: part.toolName, status: 'failed' };
      } else if (part.type === 'error') {
        throw part.error;
      }
    }
    const rest = buffer.flush();
    if (rest) {
      streamed += rest;
      shown();
      yield { type: 'text-delta', text: rest };
    }
    // The endpoint that served the answer, when the response names it; the configuration otherwise
    const metadata = await result.providerMetadata;
    const named = metadata?.openrouter?.provider;
    if (typeof named === 'string' && named) served = named;
  } catch (error) {
    yield fail(error instanceof PayloadRefusedError ? 'payload_refused' : 'generator_unavailable', gate, toolsCalled, true);
    return;
  }

  const checked = postCheck({ text: streamed, language, blocks, toolReturnedRows, toolAnswered, closestSources: closestTitles, toolsAttached, neptunLinked });
  const branch = toolReturnedRows || checked.neptun ? 'personal' : 'document';
  // The closest sources travel with a not-found answer only, which names them
  const shownClosest = checked.outcome === 'not_found' ? closest : [];
  yield {
    type: 'done',
    messageId,
    provider: served,
    model: modelId,
    branch,
    outcome: checked.outcome,
    citations: checked.cited.map(entry => entry.citation),
    neptun: checked.neptun,
    ...(checked.replaced && { replace: { text: checked.text, reason: checked.replaced } }),
    ...(shownClosest.length > 0 && { closest: shownClosest })
  };
  deps.onComplete?.({
    messageId,
    language,
    branch,
    outcome: checked.outcome,
    text: checked.text,
    cited: checked.cited,
    invalidCitations: checked.invalidCitations,
    replaced: checked.replaced ?? null,
    review: checked.review,
    toolsCalled,
    gate,
    provider: served,
    model: modelId,
    errorCode: null,
    retrievalTrace: branch === 'document' ? retrieved.trace : null,
    sessionOnly: windowPersonal || branch === 'personal',
    closest: shownClosest,
    timings: timings(),
    context: branch === 'document' ? contextRecord(retrieved.context) : null
  });
}
