import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';
import type { AccessClaims } from '../../../lib/auth/tokens.ts';
import { handleFeedbackWithComment, MAX_COMMENT_LENGTH, type FeedbackStore, type RateOutcome } from './feedback.ts';

// POST /api/feedback with the comment (architecture.md, Sections 3.1 and 4.2) and the refusal of
// error notices (round 2 audit, D18), against an in-memory store

const CLAIMS: AccessClaims = { sub: 'user-1', sid: 'sid-1', role: 'student' } as AccessClaims;
const ANSWER = '0192a7c4-0000-7000-8000-000000000001';
const NOTICE = '0192a7c4-0000-7000-8000-000000000002';

function memoryStore() {
  const rows = new Map<string, { rating: number; comment: string | null }>();
  const store: FeedbackStore = {
    async rate(messageId, userId, rating, comment): Promise<RateOutcome> {
      if (userId !== CLAIMS.sub) return { kind: 'not_found' };
      if (messageId === NOTICE) return { kind: 'notice' };
      if (messageId !== ANSWER) return { kind: 'not_found' };
      const kept = comment === undefined ? (rows.get(messageId)?.comment ?? null) : comment;
      rows.set(messageId, { rating, comment: kept });
      return { kind: 'rated', comment: kept };
    }
  };
  return { store, rows };
}

const post = (body: unknown) => new NextRequest('http://localhost/api/feedback', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });

function deps(store: FeedbackStore, claims: AccessClaims | null = CLAIMS, csrf = true) {
  return { claims: async () => claims, csrfValid: () => csrf, store };
}

describe('feedback with a comment', () => {
  it('stores the rating with its comment, keeps the comment on a later rating without one, and removes it when sent empty', async () => {
    const { store, rows } = memoryStore();
    const first = await handleFeedbackWithComment(post({ messageId: ANSWER, rating: 2, comment: '  The deadline is wrong.  ' }), deps(store));
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({ messageId: ANSWER, rating: 2, comment: 'The deadline is wrong.' });

    const second = await handleFeedbackWithComment(post({ messageId: ANSWER, rating: 4 }), deps(store));
    expect(await second.json()).toEqual({ messageId: ANSWER, rating: 4, comment: 'The deadline is wrong.' });

    await handleFeedbackWithComment(post({ messageId: ANSWER, rating: 4, comment: '   ' }), deps(store));
    expect(rows.get(ANSWER)).toEqual({ rating: 4, comment: null });
  });

  it('accepts a comment of 1000 characters and refuses a longer one or an unknown field', async () => {
    const { store } = memoryStore();
    expect((await handleFeedbackWithComment(post({ messageId: ANSWER, rating: 5, comment: 'x'.repeat(MAX_COMMENT_LENGTH) }), deps(store))).status).toBe(200);
    expect((await handleFeedbackWithComment(post({ messageId: ANSWER, rating: 5, comment: 'x'.repeat(MAX_COMMENT_LENGTH + 1) }), deps(store))).status).toBe(400);
    expect((await handleFeedbackWithComment(post({ messageId: ANSWER, rating: 5, note: 'x' }), deps(store))).status).toBe(400);
    expect((await handleFeedbackWithComment(post({ messageId: ANSWER, rating: 6 }), deps(store))).status).toBe(400);
  });

  it('refuses to rate an error notice with 409', async () => {
    const { store } = memoryStore();
    const response = await handleFeedbackWithComment(post({ messageId: NOTICE, rating: 1 }), deps(store));
    expect(response.status).toBe(409);
    expect((await response.json()).title).toBe('Not rateable');
  });

  it('checks the session and the CSRF token first, and answers another message as not found', async () => {
    const { store } = memoryStore();
    expect((await handleFeedbackWithComment(post({ messageId: ANSWER, rating: 3 }), deps(store, null))).status).toBe(401);
    expect((await handleFeedbackWithComment(post({ messageId: ANSWER, rating: 3 }), deps(store, CLAIMS, false))).status).toBe(403);
    expect((await handleFeedbackWithComment(post({ messageId: '0192a7c4-0000-7000-8000-000000000009', rating: 3 }), deps(store))).status).toBe(404);
  });

  it('answers 503 when the store fails', async () => {
    const failing: FeedbackStore = { rate: async () => Promise.reject(new Error('down')) };
    expect((await handleFeedbackWithComment(post({ messageId: ANSWER, rating: 3 }), deps(failing))).status).toBe(503);
  });
});
