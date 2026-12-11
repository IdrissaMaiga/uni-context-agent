import type { NextRequest } from 'next/server';
import { acceptCandidates } from '../../../../../../lib/admin/discovery-handlers.ts';
import { discoveryRouteDependencies } from '../../../../../../lib/admin/discovery-server.ts';

// POST /api/admin/discovery/:id/accept: the chosen candidates become sources, each with a fetch job
// (architecture.md, Section 5.1)
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return acceptCandidates(request, id, discoveryRouteDependencies());
}
