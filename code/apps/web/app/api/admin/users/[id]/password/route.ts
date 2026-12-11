import type { NextRequest } from 'next/server';
import { userRouteDependencies } from '../../../../../../lib/admin/user-server.ts';
import { resetUserPassword } from '../../../../../../lib/admin/users.ts';

// POST /api/admin/users/:id/password: an administrator sets a new password for an account, the way
// back into an account whose password is forgotten, since the server sends no e-mail; every session
// of the account ends (architecture.md, Sections 3.2 and 9)
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  return resetUserPassword(request, (await context.params).id, userRouteDependencies());
}
