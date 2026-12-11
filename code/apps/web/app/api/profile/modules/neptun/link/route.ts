import type { NextRequest } from 'next/server';
import { deleteNeptunLink, postNeptunLink } from '../../../../../../lib/profile/handlers.ts';
import { profileRouteDependencies } from '../../../../../../lib/profile/server.ts';

// POST and DELETE /api/profile/modules/neptun/link: the Neptun link of the session
// (architecture.md, Sections 3.2 and 8.2)
export const dynamic = 'force-dynamic';

export function POST(request: NextRequest) {
  return postNeptunLink(request, profileRouteDependencies());
}

export function DELETE(request: NextRequest) {
  return deleteNeptunLink(request, profileRouteDependencies());
}
