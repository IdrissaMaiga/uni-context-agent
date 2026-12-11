import type { NextRequest } from 'next/server';
import { createRun, listRuns } from '../../../../lib/admin/discovery-handlers.ts';
import { discoveryRouteDependencies } from '../../../../lib/admin/discovery-server.ts';

// GET /api/admin/discovery: the discovery runs, newest first; POST: a new run of a topic, queued
// for the worker (architecture.md, Sections 3.2 and 5.1)
export const dynamic = 'force-dynamic';

export function GET(request: NextRequest) {
  return listRuns(request, discoveryRouteDependencies());
}

export function POST(request: NextRequest) {
  return createRun(request, discoveryRouteDependencies());
}
