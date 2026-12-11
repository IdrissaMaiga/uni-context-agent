import type { NextRequest } from 'next/server';
import { uploadVersion } from '../../../../../../lib/admin/handlers.ts';
import { adminRouteDependencies } from '../../../../../../lib/admin/server.ts';

// POST /api/admin/documents/:id/versions (architecture.md, Sections 3.2, 5.1 and 9): a new version
// uploaded by hand as a multipart form, checked for type, content signature and size, stored on
// the data volume, and parsed by the worker
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  return uploadVersion(request, (await context.params).id, adminRouteDependencies());
}
