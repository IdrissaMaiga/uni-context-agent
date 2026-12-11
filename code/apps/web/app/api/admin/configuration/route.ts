import type { NextRequest } from 'next/server';
import { getConfiguration } from '../../../../lib/admin/handlers.ts';
import { adminRouteDependencies } from '../../../../lib/admin/server.ts';

// GET /api/admin/configuration (architecture.md, Sections 3.2 and 4.3): the active configuration
// with the names of its chunk, embedding and reranker configurations
export const dynamic = 'force-dynamic';

export function GET(request: NextRequest) {
  return getConfiguration(request, adminRouteDependencies());
}
