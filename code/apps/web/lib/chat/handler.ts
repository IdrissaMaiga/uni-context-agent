import type { NextRequest } from 'next/server';
import type { AnswerDependencies, AnswerRecord, AnswerRequest, ChatEvent, ConversationTurn } from '@rag/generation';
import { CONVERSATION_WINDOW, generateSynopsis, shouldGenerateSynopsis } from '@rag/generation';
import { toEventStream } from '@rag/generation/sse';
import { guardLanguageModel, type Generator } from '@rag/models';
import { detectLanguage } from '@rag/retrieval';
import { CSRF_FAILED, DATABASE_UNAVAILABLE, problem, SESSION_REQUIRED } from '../http.ts';
import { requestLogger, type Logger } from '../log.ts';
import { BodyTooLargeError, BODY_LIMITS, readLimitedJson, tooLarge } from '../request-limits.ts';
import type { AccessClaims } from '../auth/tokens.ts';
import type { ConversationStore } from './conversations.ts';
import { allCompletedTurns, assistantMessage, titleOf } from './persistence.ts';
import { ChatRequestSchema } from './request.ts';
import type { SessionTextStore } from './session-texts.ts';
import { CONVERSATION_ID_HEADER } from './shapes.ts';

export { CONVERSATION_ID_HEADER };

// POST /api/chat (architecture.md, Sections 3.2, 4.2, 7.5 and 7.6): checks the session, the CSRF
// token and the body, then streams the answer as server-sent events. The question joins the named
// conversation, which must be the student's own, or starts a new one; the conversation window is
// built from the stored turns; the question is stored before the answer and the answer after it,
// a personal answer as a stub whose text goes to the session store. Without a configured generator
// it answers at once with a problem detail that says so; the generator is not chosen here. What the
// operator must fix (the environment variable that is missing, the part of the knowledge base that
// is not built) goes to the server log with the request id, never to the student. The body is read
// under the chat's size cap. Once the answer is stored the stream ends; the synopsis of a long
// conversation is written afterwards, without holding the stream, under a timeout and through the
// payload guard while the student has a Neptun link (Sections 7.5 and 7.7). The wiring is injected,
// so that the route is tested with a mocked pipeline and without a database.

export const GENERATOR_NOT_CONFIGURED = 'The answering model is not set up yet, so no question can be answered at the moment.';
export const KNOWLEDGE_BASE_NOT_READY = 'The knowledge base cannot answer questions yet. Please try again later.';

// The synopsis call may take this long; a slower one is abandoned and tried at the next trigger
export const SYNOPSIS_TIMEOUT_MS = 30_000;

// What the pipeline needs besides the generator, prepared for one student
export type PreparedAnswer =
  | { ready: true; deps: Omit<AnswerDependencies, 'generator'>; request: Omit<AnswerRequest, 'question' | 'history' | 'synopsis' | 'abortSignal'> }
  | { ready: false; reason: string };

export interface ChatRouteDependencies {
  claims(request: NextRequest): Promise<AccessClaims | null>;
  csrfValid(request: NextRequest): boolean;
  // Null when no generator model is configured; throws, naming the variable, when the configuration
  // names a model but cannot build it (GENERATOR_PROVIDER empty on OpenRouter, for example)
  generator(): Generator | null;
  // `sourceIds`: an optional restriction to some sources; absent (as the chat sends it) means every source
  // `context.log`: the route's logger, so that the lines of the preparation and of the answer carry the request id
  prepare(claims: AccessClaims, selection?: { sourceIds?: readonly string[] | undefined }, context?: { log?: Logger }): Promise<PreparedAnswer>;
  answer(request: AnswerRequest, deps: AnswerDependencies): AsyncIterable<ChatEvent>;
  conversations: ConversationStore;
  sessionTexts: SessionTextStore;
  // The end of the session, which caps the life of a personal answer text; null for an unknown or
  // ended session, so that the text is kept nowhere
  sessionExpiresAt(sid: string): Promise<Date | null>;
  // Called with the synopsis task once it has started, so that tests can wait for it
  background?(task: Promise<void>): void;
}

export const EVENT_STREAM_HEADERS = {
  'content-type': 'text/event-stream; charset=utf-8',
  'cache-control': 'no-store, no-transform',
  // Caddy and nginx pass the events on at once instead of buffering them
  'x-accel-buffering': 'no'
};

// The stream ends only after the answer is stored, so that a history request that follows sees it
async function* storedBeforeEnd(events: AsyncIterable<ChatEvent>, pending: () => Promise<void>): AsyncGenerator<ChatEvent> {
  try {
    for await (const event of events) yield event;
  } finally {
    await pending();
  }
}

export async function handleChat(request: NextRequest, deps: ChatRouteDependencies): Promise<Response> {
  const log: Logger = requestLogger(request);
  const claims = await deps.claims(request);
  if (!claims) return problem(401, 'Unauthorised', SESSION_REQUIRED);
  if (!deps.csrfValid(request)) return problem(403, 'Forbidden', CSRF_FAILED);

  let body: unknown;
  try {
    body = await readLimitedJson(request, BODY_LIMITS.chat);
  } catch (error) {
    if (error instanceof BodyTooLargeError) return tooLarge(error);
    body = null;
  }
  const parsed = ChatRequestSchema.safeParse(body);
  if (!parsed.success) return problem(400, 'Bad request', 'The question must be between 1 and 2000 characters, the conversation id, when given, a UUID, and the source restriction, when given, a list of at least one source id.');
  const { question, conversationId: requested, sourceIds } = parsed.data;

  // A conversation of another student does not exist for this one
  let conversation: { id: string; synopsis: string | null } | null = null;
  if (requested) {
    try {
      conversation = await deps.conversations.find(requested, claims.sub);
    } catch {
      return problem(503, 'Service unavailable', DATABASE_UNAVAILABLE);
    }
    if (!conversation) return problem(404, 'Not found', 'No such conversation.');
  }

  let generator: Generator | null;
  try {
    generator = deps.generator();
  } catch (error) {
    log.error('generator_misconfigured', { error: (error as Error).message });
    return problem(503, 'Generator not configured', GENERATOR_NOT_CONFIGURED);
  }
  if (!generator) {
    log.warn('generator_not_configured', { missing: 'GENERATOR_MODEL' });
    return problem(503, 'Generator not configured', GENERATOR_NOT_CONFIGURED);
  }
  const answering = generator;

  let prepared: PreparedAnswer;
  try {
    prepared = await deps.prepare(claims, sourceIds ? { sourceIds } : undefined, { log });
  } catch {
    return problem(503, 'Service unavailable', DATABASE_UNAVAILABLE);
  }
  if (!prepared.ready) {
    log.warn('knowledge_base_not_ready', { reason: prepared.reason });
    return problem(503, 'Knowledge base not ready', KNOWLEDGE_BASE_NOT_READY);
  }
  const answerable = prepared;

  // The window of the completed turns so far, then the question itself, stored before the answer
  const language = detectLanguage(question, answerable.request.fallbackLanguage);
  let conversationId: string;
  let history: ConversationTurn[];
  let totalTurnCount: number;
  let synopsis: string | null = null;
  try {
    conversationId = conversation?.id ?? (await deps.conversations.create(claims.sub, titleOf(question))).id;
    const storedMessages = await deps.conversations.messages(conversationId);
    const personalText = (messageId: string) => deps.sessionTexts.get(claims.sid, messageId);
    const allTurns = allCompletedTurns(storedMessages, personalText);
    totalTurnCount = allTurns.length;
    history = allTurns.slice(-CONVERSATION_WINDOW);
    // Read the stored synopsis so the rewrite and prompt carry context from before the window
    if (conversation) synopsis = conversation.synopsis;
    await deps.conversations.addMessage({ conversationId, role: 'user', text: question, language, branch: null, toolNames: [], trace: null, citedChunkIds: [], citedSources: null });
  } catch {
    return problem(503, 'Service unavailable', DATABASE_UNAVAILABLE);
  }

  // The assistant message id is chosen here, so that the done event names the stored row
  const assistantId = crypto.randomUUID();
  let stored: Promise<void> = Promise.resolve();
  let synopsisDue = false;
  const store = async (record: AnswerRecord): Promise<void> => {
    await deps.conversations.addMessage(assistantMessage(record, conversationId));
    if ((record.branch === 'personal' || record.sessionOnly) && record.outcome !== 'error' && record.text !== null) {
      const expiresAt = await deps.sessionExpiresAt(claims.sid);
      if (expiresAt) deps.sessionTexts.put(claims.sid, record.messageId, record.text, expiresAt);
    }
    // A synopsis is due when the conversation has grown past the window (Section 7.5)
    synopsisDue = record.outcome !== 'error' && shouldGenerateSynopsis(totalTurnCount + 1);
  };
  // The synopsis call goes through the payload guard while the student has a Neptun link
  const secrets = answerable.deps.secrets;
  const writeSynopsis = async (): Promise<void> => {
    try {
      const allMessages = await deps.conversations.messages(conversationId);
      const allTurns = allCompletedTurns(allMessages, messageId => deps.sessionTexts.get(claims.sid, messageId));
      const model = secrets ? guardLanguageModel(answering.model, secrets) : answering.model;
      const text = await generateSynopsis(model, allTurns, AbortSignal.timeout(SYNOPSIS_TIMEOUT_MS));
      if (text) await deps.conversations.updateSynopsis(conversationId, text);
    } catch (error) {
      // A failed synopsis does not fail the request; the next trigger will try again
      log.warn('synopsis_failed', { conversationId, error: (error as Error).name });
    }
  };
  const onComplete = (record: AnswerRecord): void => {
    answerable.deps.onComplete?.(record);
    stored = store(record).catch(() => log.error('answer_not_stored', { messageId: record.messageId, conversationId }));
  };
  // The stream ends once the answer is stored; a due synopsis then runs without being waited for
  const afterStored = async (): Promise<void> => {
    await stored;
    if (!synopsisDue) return;
    const task = writeSynopsis();
    deps.background?.(task);
  };

  const events = deps.answer(
    { ...answerable.request, question, history, synopsis, abortSignal: request.signal },
    { ...answerable.deps, generator: answering, messageId: () => assistantId, onComplete }
  );
  return new Response(toEventStream(storedBeforeEnd(events, afterStored)), {
    status: 200,
    headers: { ...EVENT_STREAM_HEADERS, [CONVERSATION_ID_HEADER]: conversationId }
  });
}
