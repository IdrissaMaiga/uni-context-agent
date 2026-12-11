import type { NextRequest } from 'next/server';
import { getDocument, updateDocument } from '../../../../../lib/admin/handlers.ts';
import { adminRouteDependencies } from '../../../../../lib/admin/server.ts';

// GET /api/admin/documents/:id with its metadata version as the ETag; PATCH with If-Match edits
// the metadata and locks the edited fields (architecture.md, Sections 3.2 and 4.1). POST takes the
// same edit from the form of the admin pages, with the version in a form field.
export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, context: Context) {
  return getDocument(request, (await context.params).id, adminRouteDependencies());
}

export async function PATCH(request: NextRequest, context: Context) {
  return updateDocument(request, (await context.params).id, adminRouteDependencies());
}

export async function POST(request: NextRequest, context: Context) {
  return updateDocument(request, (await context.params).id, adminRouteDependencies());
}
