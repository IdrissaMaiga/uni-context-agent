import type { NextRequest } from 'next/server';
import { conversationRouteDependencies } from '../../../lib/chat/service.ts';
import { db } from '../../../lib/db.ts';
import { handleFeedbackWithComment, prismaFeedbackStore } from './feedback.ts';

// POST /api/feedback: the rating of one of the student's own answers with an optional comment
// (architecture.md, Section 3.2; the handler is feedback.ts). The session and CSRF checks are the
// conversation routes' own.
export const dynamic = 'force-dynamic';

const store = prismaFeedbackStore(db);

export function POST(request: NextRequest) {
  return handleFeedbackWithComment(request, { claims: conversationRouteDependencies.claims, csrfValid: conversationRouteDependencies.csrfValid, store });
}
