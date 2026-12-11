import type { NextRequest } from 'next/server';
import { postNeptunRefresh } from '../../../../../../lib/profile/handlers.ts';
import { profileRouteDependencies } from '../../../../../../lib/profile/server.ts';

// POST /api/profile/modules/neptun/refresh: reads the session's facts again (architecture.md,
// Section 3.2)
export const dynamic = 'force-dynamic';

export function POST(request: NextRequest) {
  return postNeptunRefresh(request, profileRouteDependencies());
}
