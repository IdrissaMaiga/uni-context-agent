import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';
import type { Role } from '@rag/db';
import { CSRF_COOKIE } from '../auth/cookies.ts';
import { checkCsrf, CSRF_FIELD, CSRF_HEADER, requestHost } from '../auth/csrf.ts';
import type { AccessClaims } from '../auth/tokens.ts';
import { deleteUser, listUsers, resetUserPassword, setUserRole, type UserRouteDependencies, type UserStore, type UserSummary } from './users.ts';

// The account routes of the admin area with an in-memory store: the password reset ends every
// session, the last administrator stays one, an administrator's own account is left alone

const ADMIN = '0199d000-0000-7000-8000-00000000a001';
const OTHER_ADMIN = '0199d000-0000-7000-8000-00000000a002';
const STUDENT = '0199d000-0000-7000-8000-00000000a003';
const ORIGIN = 'http://localhost:3000';
const TOKEN = 'csrf-token-of-this-browser';

const admin: AccessClaims = { sub: ADMIN, sid: 's-admin', role: 'administrator' };

const csrfValid = (request: NextRequest, fields: Record<string, string>) =>
  checkCsrf({ cookie: request.cookies.get(CSRF_COOKIE)?.value, submitted: request.headers.get(CSRF_HEADER) ?? fields[CSRF_FIELD], origin: request.headers.get('origin'), host: requestHost(request.headers) });

interface Row extends UserSummary {
  passwordHash: string;
  sessions: Array<{ id: string; revoked: boolean }>;
}

function memoryUsers(rows: Row[]) {
  const events: Array<{ subjectId: string; action: string; detail: unknown }> = [];
  const admins = () => rows.filter(row => row.role === 'administrator');
  const revoke = (row: Row) => {
    const live = row.sessions.filter(session => !session.revoked);
    for (const session of live) session.revoked = true;
    return live.map(session => session.id);
  };
  const strip = ({ passwordHash: _hash, sessions: _sessions, ...user }: Row): UserSummary => user;
  const store: UserStore = {
    async listUsers(filter, paging) {
      const items = rows.filter(row => (!filter.q || row.email.includes(filter.q.toLowerCase())) && (!filter.role || row.role === filter.role)).map(strip);
      return { items: items.slice((paging.page - 1) * paging.pageSize, paging.page * paging.pageSize), total: items.length, ...paging };
    },
    async getUser(id) {
      const row = rows.find(user => user.id === id);
      return row ? strip(row) : null;
    },
    async sessionIds(userId) {
      return rows.find(user => user.id === userId)?.sessions.map(session => session.id) ?? [];
    },
    async resetPassword(userId, passwordHash, actorId) {
      const row = rows.find(user => user.id === userId);
      if (!row) return { kind: 'not_found' };
      row.passwordHash = passwordHash;
      const sessionIds = revoke(row);
      events.push({ subjectId: userId, action: 'edited', detail: { password: 'reset', sessionsEnded: sessionIds.length, actorId } });
      return { kind: 'done', sessionIds };
    },
    async setRole(userId, role: Role, actorId) {
      if (userId === actorId) return { kind: 'own_account' };
      const row = rows.find(user => user.id === userId);
      if (!row) return { kind: 'not_found' };
      if (row.role === role) return { kind: 'unchanged' };
      if (row.role === 'administrator' && admins().length <= 1) return { kind: 'last_administrator' };
      events.push({ subjectId: userId, action: 'edited', detail: { changes: { role: { from: row.role, to: role } } } });
      row.role = role;
      return { kind: 'done', sessionIds: revoke(row) };
    },
    async deleteUser(userId, actorId) {
      if (userId === actorId) return { kind: 'own_account' };
      const index = rows.findIndex(user => user.id === userId);
      if (index < 0) return { kind: 'not_found' };
      if (rows[index]!.role === 'administrator' && admins().length <= 1) return { kind: 'last_administrator' };
      events.push({ subjectId: userId, action: 'deleted', detail: { role: rows[index]!.role } });
      rows.splice(index, 1);
      return { kind: 'deleted' };
    }
  };
  return { store, events };
}

const user = (id: string, email: string, role: Role, sessions: string[] = [], neptunKept = false): Row => ({
  id,
  email,
  role,
  createdAt: new Date('2026-10-19T08:00:00Z'),
  lastSignInAt: sessions.length > 0 ? new Date('2026-10-26T08:00:00Z') : null,
  neptunKept,
  passwordHash: 'old-hash',
  sessions: sessions.map(id => ({ id, revoked: false }))
});

function setup(rows: Row[] = [user(ADMIN, 'administrator@example.org', 'administrator', ['s-admin']), user(STUDENT, 'student@example.com', 'student', ['s1', 's2'], true)], claims: AccessClaims | null = admin, sessionRole: UserRouteDependencies['sessionRole'] = async () => 'administrator') {
  const memory = memoryUsers(rows);
  const forgotten: string[] = [];
  const deps: UserRouteDependencies = {
    claims: async () => claims,
    csrfValid,
    sessionRole,
    users: memory.store,
    hashPassword: async password => `hash(${password})`,
    forgetSession: async sid => void forgotten.push(sid)
  };
  return { deps, rows, events: memory.events, forgotten };
}

const json = (method: string, path: string, body?: unknown) =>
  new NextRequest(`${ORIGIN}${path}`, {
    method,
    headers: { origin: ORIGIN, host: 'localhost:3000', cookie: `${CSRF_COOKIE}=${TOKEN}`, [CSRF_HEADER]: TOKEN, 'content-type': 'application/json' },
    ...(body !== undefined && { body: JSON.stringify(body) })
  });

const form = (path: string, fields: Record<string, string>) =>
  new NextRequest(`${ORIGIN}${path}`, {
    method: 'POST',
    headers: { origin: ORIGIN, host: 'localhost:3000', cookie: `${CSRF_COOKIE}=${TOKEN}`, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ [CSRF_FIELD]: TOKEN, next: '/admin/users', ...fields }).toString()
  });

describe('GET /api/admin/users', () => {
  it('lists the accounts with role, sign-in and a yes or no for a kept Neptun link, searchable by e-mail', async () => {
    const { deps } = setup();
    const response = await listUsers(json('GET', '/api/admin/users?q=student'), deps);
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.total).toBe(1);
    expect(body.users[0]).toMatchObject({ id: STUDENT, email: 'student@example.com', role: 'student', neptunKept: true });
    expect(Object.keys(body.users[0]).sort()).toEqual(['createdAt', 'email', 'id', 'lastSignInAt', 'neptunKept', 'role']);
  });

  it('is for administrators only', async () => {
    expect((await listUsers(json('GET', '/api/admin/users'), setup(undefined, { sub: STUDENT, sid: 's1', role: 'student' }).deps)).status).toBe(403);
    expect((await listUsers(json('GET', '/api/admin/users'), setup(undefined, null).deps)).status).toBe(401);
  });
});

describe('POST /api/admin/users/:id/password', () => {
  it('sets the new password, ends every session of the account and records the event', async () => {
    const { deps, rows, events, forgotten } = setup();
    const response = await resetUserPassword(json('POST', `/api/admin/users/${STUDENT}/password`, { password: 'a new long password', confirmPassword: 'a new long password' }), STUDENT, deps);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ id: STUDENT, sessionsEnded: 2 });
    expect(rows.find(row => row.id === STUDENT)?.passwordHash).toBe('hash(a new long password)');
    expect(forgotten).toEqual(['s1', 's2']);
    expect(events).toEqual([{ subjectId: STUDENT, action: 'edited', detail: { password: 'reset', sessionsEnded: 2, actorId: ADMIN } }]);
  });

  it('refuses a short password or two that differ, and returns a form to its page with the code', async () => {
    const { deps, rows } = setup();
    expect((await resetUserPassword(json('POST', `/api/admin/users/${STUDENT}/password`, { password: 'short', confirmPassword: 'short' }), STUDENT, deps)).status).toBe(400);
    const differ = await resetUserPassword(form(`/api/admin/users/${STUDENT}/password`, { password: 'a new long password', confirmPassword: 'another long one' }), STUDENT, deps);
    expect(differ.status).toBe(303);
    expect(differ.headers.get('location')).toBe('/admin/users?error=passwords_differ');
    expect(rows.find(row => row.id === STUDENT)?.passwordHash).toBe('old-hash');
    const done = await resetUserPassword(form(`/api/admin/users/${STUDENT}/password`, { password: 'a new long password', confirmPassword: 'a new long password' }), STUDENT, deps);
    expect(done.headers.get('location')).toBe('/admin/users?notice=user_password_reset');
  });

  it('checks the CSRF token and answers 404 for an unknown account', async () => {
    const { deps } = setup();
    const unknown = '0199d000-0000-7000-8000-00000000afff';
    expect((await resetUserPassword(json('POST', `/api/admin/users/${unknown}/password`, { password: 'a new long password', confirmPassword: 'a new long password' }), unknown, deps)).status).toBe(404);
    const noToken = new NextRequest(`${ORIGIN}/api/admin/users/${STUDENT}/password`, { method: 'POST', headers: { 'content-type': 'application/json', origin: ORIGIN }, body: '{}' });
    expect((await resetUserPassword(noToken, STUDENT, deps)).status).toBe(403);
  });
});

describe('role changes and removal', () => {
  it('keeps the last administrator and leaves the own account alone', async () => {
    const { deps, rows } = setup([user(ADMIN, 'administrator@example.org', 'administrator'), user(OTHER_ADMIN, 'other@iditechs.com', 'administrator'), user(STUDENT, 'student@example.com', 'student')]);
    expect((await setUserRole(json('PATCH', `/api/admin/users/${ADMIN}`, { role: 'student' }), ADMIN, deps)).status).toBe(409);
    expect((await deleteUser(json('DELETE', `/api/admin/users/${ADMIN}`), ADMIN, deps)).status).toBe(409);
    // Another administrator can be demoted while one remains
    expect((await setUserRole(json('PATCH', `/api/admin/users/${OTHER_ADMIN}`, { role: 'student' }), OTHER_ADMIN, deps)).status).toBe(200);
    expect(rows.find(row => row.id === OTHER_ADMIN)?.role).toBe('student');
  });

  it('refuses to demote or remove the last administrator, whoever asks', async () => {
    // A session that still says administrator after its account was demoted
    const { deps, rows } = setup([user(ADMIN, 'administrator@example.org', 'student'), user(OTHER_ADMIN, 'other@iditechs.com', 'administrator')]);
    const demote = await setUserRole(json('PATCH', `/api/admin/users/${OTHER_ADMIN}`, { role: 'student' }), OTHER_ADMIN, deps);
    expect(demote.status).toBe(409);
    expect((await demote.json()).detail).toContain('last administrator');
    expect((await deleteUser(json('DELETE', `/api/admin/users/${OTHER_ADMIN}`), OTHER_ADMIN, deps)).status).toBe(409);
    expect(rows.find(row => row.id === OTHER_ADMIN)?.role).toBe('administrator');
  });

  it('promotes a student, ending its sessions, and removes an account after forgetting its sessions', async () => {
    const { deps, rows, forgotten, events } = setup();
    const promoted = await setUserRole(form(`/api/admin/users/${STUDENT}`, { role: 'administrator' }), STUDENT, deps);
    expect(promoted.headers.get('location')).toBe('/admin/users?notice=user_role_changed');
    expect(forgotten).toEqual(['s1', 's2']);
    const removed = await deleteUser(form(`/api/admin/users/${STUDENT}/delete`, {}), STUDENT, deps);
    expect(removed.headers.get('location')).toBe('/admin/users?notice=user_deleted');
    expect(rows.map(row => row.id)).toEqual([ADMIN]);
    expect(events.at(-1)).toEqual({ subjectId: STUDENT, action: 'deleted', detail: { role: 'administrator' } });
  });

  it('forgets the sessions of an account only once its deletion has happened', async () => {
    const { deps, forgotten } = setup();
    deps.users = { ...deps.users, deleteUser: async () => ({ kind: 'last_administrator' }) };
    expect((await deleteUser(json('DELETE', `/api/admin/users/${STUDENT}`), STUDENT, deps)).status).toBe(409);
    deps.users = { ...deps.users, deleteUser: async () => Promise.reject(new Error('connection lost')) };
    expect((await deleteUser(json('DELETE', `/api/admin/users/${STUDENT}`), STUDENT, deps)).status).toBe(503);
    expect(forgotten).toEqual([]);
  });

  it('refuses an unknown role', async () => {
    const { deps } = setup();
    expect((await setUserRole(json('PATCH', `/api/admin/users/${STUDENT}`, { role: 'owner' }), STUDENT, deps)).status).toBe(400);
  });
});

describe('a session demoted or removed since its access token was issued', () => {
  // The memory rows as the database: the role of the account behind a session that is not revoked
  const fromRows = (rows: Row[]): UserRouteDependencies['sessionRole'] => async claims => {
    const row = rows.find(user => user.id === claims.sub);
    return row?.sessions.some(session => session.id === claims.sid && !session.revoked) ? row.role : null;
  };

  it('acts no more once the account is demoted, although the token still says administrator', async () => {
    const rows = [user(ADMIN, 'administrator@example.org', 'administrator', ['s-admin']), user(OTHER_ADMIN, 'other@iditechs.com', 'administrator', ['s-other']), user(STUDENT, 'student@example.com', 'student', ['s1'])];
    const other: AccessClaims = { sub: OTHER_ADMIN, sid: 's-other', role: 'administrator' };
    const first = setup(rows, admin, fromRows(rows));
    expect((await setUserRole(json('PATCH', `/api/admin/users/${OTHER_ADMIN}`, { role: 'student' }), OTHER_ADMIN, first.deps)).status).toBe(200);
    // The demotion revoked the session: the old token is refused before anything changes
    const demoted = setup(rows, other, fromRows(rows));
    expect((await deleteUser(json('DELETE', `/api/admin/users/${STUDENT}`), STUDENT, demoted.deps)).status).toBe(401);
    expect(rows.map(row => row.id)).toContain(STUDENT);
    // A session that is live but whose account is a student's now is refused with 403
    const live = setup(rows, other, async () => 'student');
    expect((await setUserRole(json('PATCH', `/api/admin/users/${STUDENT}`, { role: 'administrator' }), STUDENT, live.deps)).status).toBe(403);
    expect(rows.find(row => row.id === STUDENT)?.role).toBe('student');
  });

  it('answers 503 when the session cannot be checked', async () => {
    const { deps } = setup(undefined, admin, async () => Promise.reject(new Error('connection lost')));
    expect((await resetUserPassword(json('POST', `/api/admin/users/${STUDENT}/password`, { password: 'a new long password', confirmPassword: 'a new long password' }), STUDENT, deps)).status).toBe(503);
  });
});
