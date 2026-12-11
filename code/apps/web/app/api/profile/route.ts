import type { NextRequest } from 'next/server';
import { getProfile, patchProfile } from '../../../lib/profile/handlers.ts';
import { profileRouteDependencies } from '../../../lib/profile/server.ts';

// GET and PATCH /api/profile: the settings with their origins and the version as the ETag
// (architecture.md, Section 3.2)
export const dynamic = 'force-dynamic';

export function GET(request: NextRequest) {
  return getProfile(request, profileRouteDependencies());
}

export function PATCH(request: NextRequest) {
  return patchProfile(request, profileRouteDependencies());
}
