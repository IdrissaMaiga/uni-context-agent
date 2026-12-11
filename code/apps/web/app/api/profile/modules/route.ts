import type { NextRequest } from 'next/server';
import { getModules } from '../../../../lib/profile/handlers.ts';
import { profileRouteDependencies } from '../../../../lib/profile/server.ts';

// GET /api/profile/modules: every module with its status and scopes, and the link state of a
// linked one (architecture.md, Section 3.2)
export const dynamic = 'force-dynamic';

export function GET(request: NextRequest) {
  return getModules(request, profileRouteDependencies());
}
