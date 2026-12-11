import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import type { Db, Prisma, Role } from '@rag/db';
import { NewPassword } from '../auth/accounts.ts';
import { problem } from '../http.ts';
import { administrator, attempt, change, failure, json, respond, success, type AdminRouteDependencies } from './handlers.ts';
import { firstIssue, Id, PAGE_SIZE, MAX_LIST_LIMIT, queryObject } from './request.ts';
import type { Page, Paging } from './store.ts';

// The accounts of the admin area (architecture.md, Sections 3.1, 3.2 and 9): every account with its
// e-mail address, role, creation time, last sign-in and whether a Neptun link is kept on it (yes or
// no only), searchable by e-mail. An administrator sets a new password for an account, which is the
// way back into an account whose password is forgotten, since the server sends no e-mail; changes
// an account's role; and removes an account with everything stored under it. Each of these ends
// every session of the account, and what the process holds under each session goes as at logout.
// The last administrator can be neither demoted nor removed, and an administrator changes the own
// role or removes the own account nowhere here. Nothing of an account's conversations, ratings or
// Neptun data is read. Every action is recorded as a RegistryEvent with the subject `user`.

export const ROLES = ['student', 'administrator'] as const satisfies readonly Role[];

export interface UserSummary {
  id: string;
  email: string;
  role: Role;
  createdAt: Date;
  // The start of the account's newest session, null when it never signed in
  lastSignInAt: Date | null;
  // Whether a Neptun link is kept on the account (Section 8.2): yes or no, nothing of it
  neptunKept: boolean;
}

export interface UserFilter {
  // Part of the e-mail address, case-insensitive
  q?: string | undefined;
  role?: Role | undefined;
}

export type ResetPasswordOutcome = { kind: 'done'; sessionIds: string[] } | { kind: 'not_found' };
export type SetRoleOutcome = { kind: 'done'; sessionIds: string[] } | { kind: 'unchanged' } | { kind: 'not_found' } | { kind: 'last_administrator' } | { kind: 'own_account' };
export type DeleteUserOutcome = { kind: 'deleted' } | { kind: 'not_found' } | { kind: 'last_administrator' } | { kind: 'own_account' };

export interface UserStore {
  listUsers(filter: UserFilter, paging: Paging): Promise<Page<UserSummary>>;
  getUser(id: string): Promise<UserSummary | null>;
  // Every session id of the account, revoked or not
  sessionIds(userId: string): Promise<string[]>;
  // The new hash, every live session revoked, and the event, in one transaction
  resetPassword(userId: string, passwordHash: string, actorId: string): Promise<ResetPasswordOutcome>;
  // The new role, every live session revoked, and the event; the last administrator stays one
  setRole(userId: string, role: Role, actorId: string): Promise<SetRoleOutcome>;
  // The account with everything under it (the database cascades), and the event
  deleteUser(userId: string, actorId: string): Promise<DeleteUserOutcome>;
}

export const UsersQuery = z.object({
  q: z.string().trim().min(1).max(254).optional(),
  role: z.enum(ROLES).optional(),
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(MAX_LIST_LIMIT).default(PAGE_SIZE)
});

export const PasswordResetBody = z
  .strictObject({ password: NewPassword, confirmPassword: z.string().max(256) })
  .refine(body => body.password === body.confirmPassword, { message: 'The two passwords differ.', path: ['confirmPassword'] });

export const RoleBody = z.strictObject({ role: z.enum(ROLES) });

export interface UserRouteDependencies extends Pick<AdminRouteDependencies, 'claims' | 'csrfValid' | 'sessionRole'> {
  users: UserStore;
  hashPassword(password: string): Promise<string>;
  // What logout drops for one session id
  forgetSession(sid: string): Promise<void>;
}

const forgetAll = async (deps: UserRouteDependencies, sessionIds: readonly string[]) => {
  for (const sid of sessionIds) await deps.forgetSession(sid).catch(() => undefined);
};

const USER_UNKNOWN = () => failure('user_unknown', 404, 'Not found', 'No account has this id.');
const LAST_ADMINISTRATOR = () => failure('last_administrator', 409, 'Conflict', 'This is the last administrator account: make another account an administrator first.');
const OWN_ACCOUNT = () => failure('own_account', 409, 'Conflict', 'Your own role and account are not changed here; another administrator does it.');

// GET /api/admin/users?q=&role=&page=&pageSize=
export async function listUsers(request: NextRequest, deps: UserRouteDependencies): Promise<NextResponse> {
  const claims = await administrator(request, deps);
  if (claims instanceof NextResponse) return claims;
  const query = UsersQuery.safeParse(queryObject(request.nextUrl.searchParams));
  if (!query.success) return problem(400, 'Bad request', firstIssue(query.error));
  const { page, pageSize, ...filter } = query.data;
  return attempt(null, async () => {
    const result = await deps.users.listUsers(filter, { page, pageSize });
    return json({ users: result.items, total: result.total, page, pageSize });
  });
}

// POST /api/admin/users/:id/password: a new password the administrator types, twice
export async function resetUserPassword(request: NextRequest, id: string, deps: UserRouteDependencies): Promise<NextResponse> {
  const start = await change(request, deps);
  if (start instanceof NextResponse) return start;
  const { claims, post } = start;
  if (!Id.safeParse(id).success) return respond(post, failure('invalid', 400, 'Bad request', 'The account id must be a UUID.'));
  const body = PasswordResetBody.safeParse(post.form ? { password: post.fields.password ?? '', confirmPassword: post.fields.confirmPassword ?? '' } : post.body);
  if (!body.success) {
    const differ = body.error.issues.some(issue => issue.path[0] === 'confirmPassword');
    return respond(post, differ ? failure('passwords_differ', 400, 'Bad request', 'The two passwords differ.') : failure('invalid_password', 400, 'Bad request', 'Use a password of 12 to 256 characters.'));
  }
  return attempt(post, async () => {
    const outcome = await deps.users.resetPassword(id, await deps.hashPassword(body.data.password), claims.sub);
    if (outcome.kind === 'not_found') return respond(post, USER_UNKNOWN());
    await forgetAll(deps, outcome.sessionIds);
    return respond(post, success('user_password_reset', 200, { id, sessionsEnded: outcome.sessionIds.length }));
  });
}

// PATCH /api/admin/users/:id with { role } (and POST from the form)
export async function setUserRole(request: NextRequest, id: string, deps: UserRouteDependencies): Promise<NextResponse> {
  const start = await change(request, deps);
  if (start instanceof NextResponse) return start;
  const { claims, post } = start;
  if (!Id.safeParse(id).success) return respond(post, failure('invalid', 400, 'Bad request', 'The account id must be a UUID.'));
  const body = RoleBody.safeParse(post.form ? { role: post.fields.role } : post.body);
  if (!body.success) return respond(post, failure('invalid', 400, 'Bad request', 'The body names role: student or administrator.'));
  if (id === claims.sub) return respond(post, OWN_ACCOUNT());
  return attempt(post, async () => {
    const outcome = await deps.users.setRole(id, body.data.role, claims.sub);
    switch (outcome.kind) {
      case 'not_found':
        return respond(post, USER_UNKNOWN());
      case 'own_account':
        return respond(post, OWN_ACCOUNT());
      case 'last_administrator':
        return respond(post, LAST_ADMINISTRATOR());
      case 'unchanged':
        return respond(post, success('unchanged', 200, { id, role: body.data.role }));
      case 'done':
        await forgetAll(deps, outcome.sessionIds);
        return respond(post, success('user_role_changed', 200, { id, role: body.data.role, sessionsEnded: outcome.sessionIds.length }));
    }
  });
}

// DELETE /api/admin/users/:id (and POST /api/admin/users/:id/delete from the form)
export async function deleteUser(request: NextRequest, id: string, deps: UserRouteDependencies): Promise<NextResponse> {
  const start = await change(request, deps);
  if (start instanceof NextResponse) return start;
  const { claims, post } = start;
  if (!Id.safeParse(id).success) return respond(post, failure('invalid', 400, 'Bad request', 'The account id must be a UUID.'));
  if (id === claims.sub) return respond(post, OWN_ACCOUNT());
  return attempt(post, async () => {
    const user = await deps.users.getUser(id);
    if (!user) return respond(post, USER_UNKNOWN());
    if (user.role === 'administrator') {
      const admins = await deps.users.listUsers({ role: 'administrator' }, { page: 1, pageSize: 1 });
      if (admins.total <= 1) return respond(post, LAST_ADMINISTRATOR());
    }
    // The session ids are read before the deletion, whose cascade removes the rows, and the process
    // state goes only once the account is gone, so that a refused or failed deletion leaves the
    // account's Neptun links and session texts in place. The module link rows that the profile
    // module would mark unlinked are gone with the account.
    const sessionIds = await deps.users.sessionIds(id);
    const outcome = await deps.users.deleteUser(id, claims.sub);
    switch (outcome.kind) {
      case 'not_found':
        return respond(post, USER_UNKNOWN());
      case 'own_account':
        return respond(post, OWN_ACCOUNT());
      case 'last_administrator':
        return respond(post, LAST_ADMINISTRATOR());
      case 'deleted':
        await forgetAll(deps, sessionIds);
        return respond(post, success('user_deleted', 200, { deleted: id }, { next: '/admin/users' }));
    }
  });
}

const USER_SELECT = {
  id: true,
  email: true,
  role: true,
  createdAt: true,
  sessions: { orderBy: { createdAt: 'desc' as const }, take: 1, select: { createdAt: true } },
  credentials: { where: { module: 'neptun' as const, ciphertext: { not: null } }, select: { module: true } }
} as const;

type UserRow = Prisma.UserGetPayload<{ select: typeof USER_SELECT }>;

const summary = (row: UserRow): UserSummary => ({
  id: row.id,
  email: row.email,
  role: row.role,
  createdAt: row.createdAt,
  lastSignInAt: row.sessions[0]?.createdAt ?? null,
  neptunKept: row.credentials.length > 0
});

type Tx = Parameters<Parameters<Db['$transaction']>[0]>[0];

// The administrator rows locked, so that two demotions or removals cannot both take the second-last one
async function lockedAdministrators(tx: Tx): Promise<string[]> {
  const rows = await tx.$queryRaw<{ id: string }[]>`select id from "User" where role = 'administrator' order by id for update`;
  return rows.map(row => row.id);
}

async function revokeSessions(tx: Tx, userId: string): Promise<string[]> {
  const live = await tx.session.findMany({ where: { userId, revokedAt: null }, select: { id: true } });
  if (live.length > 0) await tx.session.updateMany({ where: { id: { in: live.map(row => row.id) } }, data: { revokedAt: new Date() } });
  return live.map(row => row.id);
}

export function prismaUserStore(db: Db): UserStore {
  return {
    async listUsers(filter, paging) {
      const where: Prisma.UserWhereInput = {
        ...(filter.q !== undefined && { email: { contains: filter.q, mode: 'insensitive' as const } }),
        ...(filter.role !== undefined && { role: filter.role })
      };
      const [total, rows] = await Promise.all([
        db.user.count({ where }),
        db.user.findMany({ where, orderBy: [{ email: 'asc' }, { id: 'asc' }], skip: (paging.page - 1) * paging.pageSize, take: paging.pageSize, select: USER_SELECT })
      ]);
      return { items: rows.map(summary), total, ...paging };
    },

    async getUser(id) {
      const row = await db.user.findUnique({ where: { id }, select: USER_SELECT });
      return row ? summary(row) : null;
    },

    async sessionIds(userId) {
      return (await db.session.findMany({ where: { userId }, select: { id: true } })).map(row => row.id);
    },

    resetPassword(userId, passwordHash, actorId) {
      return db.$transaction(async tx => {
        const { count } = await tx.user.updateMany({ where: { id: userId }, data: { passwordHash } });
        if (count !== 1) return { kind: 'not_found' };
        const sessionIds = await revokeSessions(tx, userId);
        await tx.registryEvent.create({ data: { subject: 'user', subjectId: userId, sourceId: null, actor: actorId, action: 'edited', detail: { password: 'reset', sessionsEnded: sessionIds.length } } });
        return { kind: 'done', sessionIds };
      });
    },

    setRole(userId, role, actorId) {
      return db.$transaction(async tx => {
        if (userId === actorId) return { kind: 'own_account' };
        const administrators = await lockedAdministrators(tx);
        const user = await tx.user.findUnique({ where: { id: userId }, select: { role: true } });
        if (!user) return { kind: 'not_found' };
        if (user.role === role) return { kind: 'unchanged' };
        if (user.role === 'administrator' && administrators.filter(id => id !== userId).length === 0) return { kind: 'last_administrator' };
        await tx.user.update({ where: { id: userId }, data: { role } });
        // A session carries the role in its access token: every session ends, so the next login has the new one
        const sessionIds = await revokeSessions(tx, userId);
        await tx.registryEvent.create({
          data: { subject: 'user', subjectId: userId, sourceId: null, actor: actorId, action: 'edited', detail: { changes: { role: { from: user.role, to: role } }, sessionsEnded: sessionIds.length } }
        });
        return { kind: 'done', sessionIds };
      });
    },

    deleteUser(userId, actorId) {
      return db.$transaction(async tx => {
        if (userId === actorId) return { kind: 'own_account' };
        const administrators = await lockedAdministrators(tx);
        const user = await tx.user.findUnique({ where: { id: userId }, select: { role: true } });
        if (!user) return { kind: 'not_found' };
        if (user.role === 'administrator' && administrators.filter(id => id !== userId).length === 0) return { kind: 'last_administrator' };
        // The cascades remove the sessions, the profile, the module links and kept credentials, and
        // the conversations with their messages and ratings (Section 4.4)
        await tx.user.delete({ where: { id: userId } });
        // No e-mail address in the history: the role is enough to read the event
        await tx.registryEvent.create({ data: { subject: 'user', subjectId: userId, sourceId: null, actor: actorId, action: 'deleted', detail: { role: user.role } } });
        return { kind: 'deleted' };
      });
    }
  };
}
