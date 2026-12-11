import type { NextRequest } from 'next/server';
import { createSource, listSources } from '../../../../lib/admin/handlers.ts';
import { adminRouteDependencies } from '../../../../lib/admin/server.ts';

// GET /api/admin/sources: the source registry with document counts; POST: a new source
// (architecture.md, Sections 3.1 and 3.2)
export const dynamic = 'force-dynamic';

export function GET(request: NextRequest) {
  return listSources(request, adminRouteDependencies());
}

export function POST(request: NextRequest) {
  return createSource(request, adminRouteDependencies());
}
