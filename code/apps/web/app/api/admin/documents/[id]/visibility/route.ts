import type { NextRequest } from 'next/server';
import { setVisibility } from '../../../../../../lib/admin/handlers.ts';
import { adminRouteDependencies } from '../../../../../../lib/admin/server.ts';
import { emptyPublicCache } from '../../../../../../lib/public/server.ts';

// POST and PATCH /api/admin/documents/:id/visibility (architecture.md, Sections 3.2 and 6.6): whether the public API may serve a source
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const response = await setVisibility(request, (await context.params).id, adminRouteDependencies());
  // A cached public answer may hold a source that is internal now
  if (response.status < 400) emptyPublicCache();
  return response;
}

export const PATCH = POST;
