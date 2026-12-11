import type { NextRequest } from 'next/server';
import { retryDocument } from '../../../../../../lib/admin/handlers.ts';
import { adminRouteDependencies } from '../../../../../../lib/admin/server.ts';

// POST /api/admin/documents/:id/retry (architecture.md, Sections 3.2 and 5.7; audit round 2, D7):
// the newest version, when it is not the one served, is parsed again and taken to the switch
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  return retryDocument(request, (await context.params).id, adminRouteDependencies());
}
