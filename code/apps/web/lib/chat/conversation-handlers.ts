import { NextResponse, type NextRequest } from 'next/server';
import { CSRF_FAILED, DATABASE_UNAVAILABLE, problem, SESSION_REQUIRED } from '../http.ts';
import type { AccessClaims } from '../auth/tokens.ts';
import type { ConversationStore, StoredMessage } from './conversations.ts';
import { isErrorNotice, isPersonal } from './persistence.ts';
import { BodyTooLargeError, readLimitedJson, tooLarge } from '../request-limits.ts';
import { ConversationIdSchema, MAX_TITLE_LENGTH, RenameConversationSchema } from './request.ts';
import type { SessionTextStore } from './session-texts.ts';
import type { ConversationListResponse, ConversationMessage, ConversationResponse } from './shapes.ts';

// The conversation routes (architecture.md, Sections 3.1, 3.2 and 4.2): the student's own
// conversations, the messages of one of them with the rating and comment of each answer, and the
// renaming and the deletion of a conversation with its messages and feedback. The rating itself is
// the route of app/api/feedback. Every route checks the
// session, the mutating ones the CSRF token as well, and every failure is a problem detail. A
// conversation or message of another student is answered as not found. The wiring is injected, so
// that the routes are tested against the in-memory store.

export interface ConversationRouteDependencies {
  claims(request: NextRequest): Promise<AccessClaims | null>;
  csrfValid(request: NextRequest): boolean;
  conversations: ConversationStore;
  sessionTexts: SessionTextStore;
}

const unauthorised = () => problem(401, 'Unauthorised', SESSION_REQUIRED);
const forbidden = () => problem(403, 'Forbidden', CSRF_FAILED);
const notFound = (what: string) => problem(404, 'Not found', `No such ${what}.`);
const unavailable = () => problem(503, 'Service unavailable', DATABASE_UNAVAILABLE);

const json = <T>(body: T, status = 200): NextResponse => NextResponse.json(body, { status, headers: { 'cache-control': 'no-store' } });

// The text of a personal answer comes from the session store while it lives; the stored
// placeholder takes its place once it is gone
export function messageShape(message: StoredMessage, sid: string, texts: SessionTextStore): ConversationMessage {
  const personal = isPersonal(message);
  const kept = personal ? texts.get(sid, message.id) : null;
  return {
    id: message.id,
    role: message.role,
    text: kept ?? message.text,
    language: message.language,
    branch: message.branch,
    citedSources: message.citedSources,
    createdAt: message.createdAt.toISOString(),
    rating: message.rating,
    comment: message.comment,
    stub: personal && kept === null,
    notice: isErrorNotice(message)
  };
}

export async function handleListConversations(request: NextRequest, deps: ConversationRouteDependencies): Promise<Response> {
  const claims = await deps.claims(request);
  if (!claims) return unauthorised();
  try {
    const conversations = await deps.conversations.list(claims.sub);
    return json<ConversationListResponse>({
      conversations: conversations.map(conversation => ({ ...conversation, updatedAt: conversation.updatedAt.toISOString() }))
    });
  } catch {
    return unavailable();
  }
}

export async function handleGetConversation(request: NextRequest, id: string, deps: ConversationRouteDependencies): Promise<Response> {
  const claims = await deps.claims(request);
  if (!claims) return unauthorised();
  if (!ConversationIdSchema.safeParse(id).success) return notFound('conversation');
  try {
    const conversation = await deps.conversations.find(id, claims.sub);
    if (!conversation) return notFound('conversation');
    const messages = (await deps.conversations.messages(conversation.id)).map(message => messageShape(message, claims.sid, deps.sessionTexts));
    return json<ConversationResponse>({ id: conversation.id, title: conversation.title, messages });
  } catch {
    return unavailable();
  }
}

export async function handleDeleteConversation(request: NextRequest, id: string, deps: ConversationRouteDependencies): Promise<Response> {
  const claims = await deps.claims(request);
  if (!claims) return unauthorised();
  if (!deps.csrfValid(request)) return forbidden();
  if (!ConversationIdSchema.safeParse(id).success) return notFound('conversation');
  try {
    if (!(await deps.conversations.delete(id, claims.sub))) return notFound('conversation');
    return new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } });
  } catch {
    return unavailable();
  }
}

// PATCH /api/conversations/:id with { title }: the student renames an own conversation
export async function handleRenameConversation(request: NextRequest, id: string, deps: ConversationRouteDependencies): Promise<Response> {
  const claims = await deps.claims(request);
  if (!claims) return unauthorised();
  if (!deps.csrfValid(request)) return forbidden();
  if (!ConversationIdSchema.safeParse(id).success) return notFound('conversation');
  let body: unknown;
  try {
    body = await readLimitedJson(request);
  } catch (error) {
    if (error instanceof BodyTooLargeError) return tooLarge(error);
    throw error;
  }
  const parsed = RenameConversationSchema.safeParse(body);
  if (!parsed.success) return problem(400, 'Bad request', `The body must hold title, 1 to ${MAX_TITLE_LENGTH} characters on one line, and nothing else.`);
  try {
    if (!(await deps.conversations.rename(id, claims.sub, parsed.data.title))) return notFound('conversation');
    return json({ id, title: parsed.data.title });
  } catch {
    return unavailable();
  }
}
