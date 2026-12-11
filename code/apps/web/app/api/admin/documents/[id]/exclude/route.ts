import type { NextRequest } from 'next/server';
import { reviewDocument } from '../../../../../../lib/admin/handlers.ts';
import { adminRouteDependencies } from '../../../../../../lib/admin/server.ts';

// POST /api/admin/documents/:id/exclude (architecture.md, Sections 3.1, 3.2 and 5.1): a review decision, with an index job
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  return reviewDocument(request, (await context.params).id, 'exclude', adminRouteDependencies());
}
