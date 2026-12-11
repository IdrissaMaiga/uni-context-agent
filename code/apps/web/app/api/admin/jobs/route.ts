import type { NextRequest } from 'next/server';
import { createJobs, listJobs } from '../../../../lib/admin/handlers.ts';
import { adminRouteDependencies } from '../../../../lib/admin/server.ts';

// GET /api/admin/jobs?status=&page=&pageSize= lists the ingestion jobs newest first; POST queues a
// fetch or index job per source, the whole-corpus index job, or a fetch of every enabled source
// (architecture.md, Sections 3.2 and 5.7; a full re-chunking runs through the worker command line)
export const dynamic = 'force-dynamic';

export function GET(request: NextRequest) {
  return listJobs(request, adminRouteDependencies());
}

export function POST(request: NextRequest) {
  return createJobs(request, adminRouteDependencies());
}
