import type { NextRequest } from 'next/server';
import { handleDeleteConversation, handleGetConversation, handleRenameConversation } from '../../../../lib/chat/conversation-handlers.ts';
import { conversationRouteDependencies } from '../../../../lib/chat/service.ts';

// GET /api/conversations/:id: the messages of one of the student's own conversations with their
// sources and ratings; PATCH /api/conversations/:id with { title }: a new title; DELETE
// /api/conversations/:id: the conversation with its messages and feedback (architecture.md,
// Section 3.2)
export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, context: Context) {
  const { id } = await context.params;
  return handleGetConversation(request, id, conversationRouteDependencies);
}

export async function PATCH(request: NextRequest, context: Context) {
  const { id } = await context.params;
  return handleRenameConversation(request, id, conversationRouteDependencies);
}

export async function DELETE(request: NextRequest, context: Context) {
  const { id } = await context.params;
  return handleDeleteConversation(request, id, conversationRouteDependencies);
}
