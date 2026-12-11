import type { NextRequest } from 'next/server';
import { handleListConversations } from '../../../lib/chat/conversation-handlers.ts';
import { conversationRouteDependencies } from '../../../lib/chat/service.ts';

// GET /api/conversations: the student's own conversations, newest first (architecture.md, Section 3.2)
export const dynamic = 'force-dynamic';

export function GET(request: NextRequest) {
  return handleListConversations(request, conversationRouteDependencies);
}
