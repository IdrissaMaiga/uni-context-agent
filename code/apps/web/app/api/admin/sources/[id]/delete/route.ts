import type { NextRequest } from 'next/server';
import { sourceDeletionDependencies } from '../../../../../../lib/admin/server.ts';
import { deleteSource } from '../../../../../../lib/admin/source-deletion.ts';

// POST /api/admin/sources/:id/delete: the deletion from the forms of the admin pages, which cannot
// send DELETE; the version comes in a form field (architecture.md, Section 3.2)
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  return deleteSource(request, (await context.params).id, sourceDeletionDependencies());
}
