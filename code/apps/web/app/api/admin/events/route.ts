import type { NextRequest } from 'next/server';
import { listEvents } from '../../../../lib/admin/handlers.ts';
import { adminRouteDependencies } from '../../../../lib/admin/server.ts';

// GET /api/admin/events?subject=&subjectId=&limit= (architecture.md, Sections 3.2 and 4.3): the
// change history of the registry, newest first
export const dynamic = 'force-dynamic';

export function GET(request: NextRequest) {
  return listEvents(request, adminRouteDependencies());
}
