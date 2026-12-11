import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import type { Db } from '@rag/db';
import type { AccessClaims } from '../../../lib/auth/tokens.ts';
import { CSRF_FAILED, DATABASE_UNAVAILABLE, problem, SESSION_REQUIRED } from '../../../lib/http.ts';

// POST /api/feedback (architecture.md, Sections 3.1, 3.2 and 4.2): the rating of one of the
// student's own answers, 1 to 5, with an optional comment of at most 1000 characters, stored on the
// Feedback row of the message. One rating per message: a new one replaces the row. A rating sent
// without a comment keeps the comment given earlier; a comment sent empty removes it. Only answers
// are rated: an error notice the chat stored in place of an answer (trace kind "error") is refused
// with 409, so that notices do not enter the ratings the user test reports (round 2 audit, D18). A message of another
// student is answered as not found. The store is injected, so that the handler is tested without a
// database.

export const MAX_COMMENT_LENGTH = 1000;

export const FeedbackWithCommentSchema = z.strictObject({
  messageId: z.uuid(),
  rating: z.number().int().min(1).max(5),
  comment: z.string().trim().max(MAX_COMMENT_LENGTH).optional()
});

export type FeedbackWithComment = z.infer<typeof FeedbackWithCommentSchema>;

export type RateOutcome = { kind: 'rated'; comment: string | null } | { kind: 'not_found' } | { kind: 'notice' };

export interface FeedbackStore {
  // comment undefined keeps the earlier comment, null removes it
  rate(messageId: string, userId: string, rating: number, comment: string | null | undefined): Promise<RateOutcome>;
}

export interface FeedbackDependencies {
  claims(request: NextRequest): Promise<AccessClaims | null>;
  csrfValid(request: NextRequest): boolean;
  store: FeedbackStore;
}

export interface FeedbackResponseBody {
  messageId: string;
  rating: number;
  comment: string | null;
}

export async function handleFeedbackWithComment(request: NextRequest, deps: FeedbackDependencies): Promise<Response> {
  const claims = await deps.claims(request);
  if (!claims) return problem(401, 'Unauthorised', SESSION_REQUIRED);
  if (!deps.csrfValid(request)) return problem(403, 'Forbidden', CSRF_FAILED);

  const parsed = FeedbackWithCommentSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return problem(
      400,
      'Bad request',
      `The body must hold messageId, a UUID, rating, an integer from 1 to 5, and optionally comment, at most ${MAX_COMMENT_LENGTH} characters, and nothing else.`
    );
  }
  const { messageId, rating, comment } = parsed.data;

  let outcome: RateOutcome;
  try {
    outcome = await deps.store.rate(messageId, claims.sub, rating, comment === undefined ? undefined : comment === '' ? null : comment);
  } catch {
    return problem(503, 'Service unavailable', DATABASE_UNAVAILABLE);
  }
  if (outcome.kind === 'not_found') return problem(404, 'Not found', 'No such answer.');
  if (outcome.kind === 'notice') return problem(409, 'Not rateable', 'Only answers can be rated; this message is an error notice.');
  return NextResponse.json<FeedbackResponseBody>({ messageId, rating, comment: outcome.comment }, { headers: { 'cache-control': 'no-store' } });
}

const traceKind = (trace: unknown): unknown => (typeof trace === 'object' && trace !== null && !Array.isArray(trace) ? (trace as { kind?: unknown }).kind : undefined);

export function prismaFeedbackStore(db: () => Db): FeedbackStore {
  return {
    async rate(messageId, userId, rating, comment) {
      const message = await db().message.findFirst({
        where: { id: messageId, role: 'assistant', conversation: { userId } },
        select: { id: true, trace: true, feedback: { orderBy: { createdAt: 'desc' }, take: 1, select: { comment: true } } }
      });
      if (!message) return { kind: 'not_found' };
      if (traceKind(message.trace) === 'error') return { kind: 'notice' };
      const kept = comment === undefined ? (message.feedback[0]?.comment ?? null) : comment;
      // Feedback has no unique key on the message, so the replacement is a delete and an insert in one transaction
      await db().$transaction([db().feedback.deleteMany({ where: { messageId } }), db().feedback.create({ data: { messageId, rating, comment: kept } })]);
      return { kind: 'rated', comment: kept };
    }
  };
}
