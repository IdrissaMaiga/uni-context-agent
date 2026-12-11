import type { NextRequest } from 'next/server';
import { getSource, updateSource } from '../../../../../lib/admin/handlers.ts';
import { adminRouteDependencies, sourceDeletionDependencies } from '../../../../../lib/admin/server.ts';
import { deleteSource } from '../../../../../lib/admin/source-deletion.ts';

// GET /api/admin/sources/:id with its version as the ETag; PATCH with If-Match edits, enables or
// disables it (architecture.md, Section 3.2). POST takes the same edit from the forms of the admin
// pages, which cannot send PATCH, with the version in a form field. DELETE with If-Match removes
// the source the id names (the id of its page: a document, a website or a waiting registry entry)
// with everything stored for it; a source of the evaluation is refused with 409.
export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, context: Context) {
  return getSource(request, (await context.params).id, adminRouteDependencies());
}

export async function PATCH(request: NextRequest, context: Context) {
  return updateSource(request, (await context.params).id, adminRouteDependencies());
}

export async function POST(request: NextRequest, context: Context) {
  return updateSource(request, (await context.params).id, adminRouteDependencies());
}

export async function DELETE(request: NextRequest, context: Context) {
  return deleteSource(request, (await context.params).id, sourceDeletionDependencies());
}
