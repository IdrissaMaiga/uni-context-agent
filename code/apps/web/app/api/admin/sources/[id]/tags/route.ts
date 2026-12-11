import type { NextRequest } from 'next/server';
import { setTags } from '../../../../../../lib/admin/handlers.ts';
import { adminRouteDependencies } from '../../../../../../lib/admin/server.ts';
import { emptyPublicCache } from '../../../../../../lib/public/server.ts';

// PUT /api/admin/sources/:id/tags with If-Match: the whole tag set of a source, which its documents
// inherit (architecture.md, Sections 3.2 and 4.1); POST takes the same from the form of the admin pages
export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ id: string }> };

export async function PUT(request: NextRequest, context: Context) {
  const response = await setTags(request, 'source', (await context.params).id, adminRouteDependencies());
  // A cached public answer filtered by tag (Section 6.6) may hold the old tag set
  if (response.status < 400) emptyPublicCache();
  return response;
}

export const POST = PUT;
