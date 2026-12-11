import type { NextRequest } from 'next/server';
import { fetchSource } from '../../../../../../lib/admin/handlers.ts';
import { adminRouteDependencies } from '../../../../../../lib/admin/server.ts';

// POST /api/admin/sources/:id/fetch (architecture.md, Section 3.2): queues a fetch job for the source
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return fetchSource(request, id, adminRouteDependencies());
}
