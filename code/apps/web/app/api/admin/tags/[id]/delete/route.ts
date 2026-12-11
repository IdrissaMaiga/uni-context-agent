import type { NextRequest } from 'next/server';
import { deleteTag } from '../../../../../../lib/admin/handlers.ts';
import { adminRouteDependencies } from '../../../../../../lib/admin/server.ts';

// POST /api/admin/tags/:id/delete: the deletion from the form of the admin pages, which cannot send
// DELETE; the version comes in a form field (architecture.md, Section 3.2)
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  return deleteTag(request, (await context.params).id, adminRouteDependencies());
}
