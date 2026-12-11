import type { NextRequest } from 'next/server';
import { userRouteDependencies } from '../../../../../../lib/admin/user-server.ts';
import { deleteUser } from '../../../../../../lib/admin/users.ts';

// POST /api/admin/users/:id/delete: the removal of an account from the form of the admin pages,
// which cannot send DELETE (architecture.md, Section 3.2)
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  return deleteUser(request, (await context.params).id, userRouteDependencies());
}
