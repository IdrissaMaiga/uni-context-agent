import type { NextRequest } from 'next/server';
import { userRouteDependencies } from '../../../../../lib/admin/user-server.ts';
import { deleteUser, setUserRole } from '../../../../../lib/admin/users.ts';

// PATCH /api/admin/users/:id with { role } changes an account's role (POST from the form); DELETE
// removes the account with everything stored under it. The last administrator stays, and an
// administrator's own account is changed by another administrator (architecture.md, Section 3.2).
export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: NextRequest, context: Context) {
  return setUserRole(request, (await context.params).id, userRouteDependencies());
}

export async function POST(request: NextRequest, context: Context) {
  return setUserRole(request, (await context.params).id, userRouteDependencies());
}

export async function DELETE(request: NextRequest, context: Context) {
  return deleteUser(request, (await context.params).id, userRouteDependencies());
}
