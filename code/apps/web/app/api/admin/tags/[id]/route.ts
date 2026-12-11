import type { NextRequest } from 'next/server';
import { deleteTag, getTag, updateTag } from '../../../../../lib/admin/handlers.ts';
import { adminRouteDependencies } from '../../../../../lib/admin/server.ts';
import { emptyPublicCache } from '../../../../../lib/public/server.ts';

// GET /api/admin/tags/:id with its version as the ETag; PATCH with If-Match edits it (POST from the
// form); DELETE with If-Match removes a tag that nothing carries (architecture.md, Sections 3.2 and 4.1)
export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, context: Context) {
  return getTag(request, (await context.params).id, adminRouteDependencies());
}

export async function PATCH(request: NextRequest, context: Context) {
  const response = await updateTag(request, (await context.params).id, adminRouteDependencies());
  // A renamed slug changes what a cached public answer filtered by tag (Section 6.6) matched
  if (response.status < 400) emptyPublicCache();
  return response;
}

export const POST = PATCH;

export async function DELETE(request: NextRequest, context: Context) {
  return deleteTag(request, (await context.params).id, adminRouteDependencies());
}
