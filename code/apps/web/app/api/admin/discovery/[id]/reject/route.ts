import type { NextRequest } from 'next/server';
import { rejectCandidates } from '../../../../../../lib/admin/discovery-handlers.ts';
import { discoveryRouteDependencies } from '../../../../../../lib/admin/discovery-server.ts';

// POST /api/admin/discovery/:id/reject: the chosen candidates are rejected and not proposed again
// by later runs of the same topic (architecture.md, Section 5.1)
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return rejectCandidates(request, id, discoveryRouteDependencies());
}
