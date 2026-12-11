import type { NextRequest } from 'next/server';
import { reindexDocument } from '../../../../../../lib/admin/handlers.ts';
import { adminRouteDependencies } from '../../../../../../lib/admin/server.ts';

// POST /api/admin/documents/:id/reindex (architecture.md, Sections 3.2 and 5.6): queues an
// index-stage job for the document and records the `reindexed` event
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return reindexDocument(request, id, adminRouteDependencies());
}
