import type { NextRequest } from 'next/server';
import { createTag, listTags } from '../../../../lib/admin/handlers.ts';
import { adminRouteDependencies } from '../../../../lib/admin/server.ts';

// GET /api/admin/tags lists the tag library with what carries each tag; POST adds a tag
// (architecture.md, Sections 3.2 and 4.1)
export const dynamic = 'force-dynamic';

export function GET(request: NextRequest) {
  return listTags(request, adminRouteDependencies());
}

export function POST(request: NextRequest) {
  return createTag(request, adminRouteDependencies());
}
