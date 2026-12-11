import type { NextRequest } from 'next/server';
import { userRouteDependencies } from '../../../../lib/admin/user-server.ts';
import { listUsers } from '../../../../lib/admin/users.ts';

// GET /api/admin/users?q=&role=&page=&pageSize=: the accounts, with their role, creation time, last
// sign-in and whether a Neptun link is kept (architecture.md, Sections 3.1 and 3.2)
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  return listUsers(request, userRouteDependencies());
}
