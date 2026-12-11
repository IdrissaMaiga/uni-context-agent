import type { NextRequest } from 'next/server';
import { deleteContext, getContext } from '../../../../lib/profile/handlers.ts';
import { profileRouteDependencies } from '../../../../lib/profile/server.ts';

// GET and DELETE /api/profile/context: the session's facts, and forgetting them
// (architecture.md, Section 3.2)
export const dynamic = 'force-dynamic';

export function GET(request: NextRequest) {
  return getContext(request, profileRouteDependencies());
}

export function DELETE(request: NextRequest) {
  return deleteContext(request, profileRouteDependencies());
}
