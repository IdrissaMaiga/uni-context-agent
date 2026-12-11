import type { NextRequest } from 'next/server';
import { getRun } from '../../../../../lib/admin/discovery-handlers.ts';
import { discoveryRouteDependencies } from '../../../../../lib/admin/discovery-server.ts';

// GET /api/admin/discovery/:id: a discovery run with its candidates (architecture.md, Section 5.1)
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return getRun(request, id, discoveryRouteDependencies());
}
