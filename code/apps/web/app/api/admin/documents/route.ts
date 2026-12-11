import type { NextRequest } from 'next/server';
import { listDocuments } from '../../../../lib/admin/handlers.ts';
import { adminRouteDependencies } from '../../../../lib/admin/server.ts';

// GET /api/admin/documents?sourceId=&status= (architecture.md, Section 3.2): the documents by
// source and status, the review queue among them
export const dynamic = 'force-dynamic';

export function GET(request: NextRequest) {
  return listDocuments(request, adminRouteDependencies());
}
