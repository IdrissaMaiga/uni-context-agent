import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';
import type { AccessClaims } from '../../../lib/auth/tokens.ts';
import { accountDeletionLimiter, handleDeleteAccount, PASSWORD_NOT_ACCEPTED, type DeleteAccountDependencies } from './delete-account.ts';

// DELETE /api/account (architecture.md, Section 4.4): the password confirms, every session of the
// account is forgotten as at logout before the row goes, administrators are refused

const STUDENT: AccessClaims = { sub: 'user-1', sid: 'sid-current', role: 'student' } as AccessClaims;

function setup(overrides: Partial<DeleteAccountDependencies> = {}) {
  const calls: string[] = [];
  const deps: DeleteAccountDependencies = {
    claims: async () => STUDENT,
    csrfValid: () => true,
    limiter: accountDeletionLimiter(),
    findAccount: async () => ({ role: 'student', passwordHash: 'hash' }),
    verifyPassword: async (_hash, password) => password === 'correct horse battery',
    sessionIds: async () => ['sid-current', 'sid-other'],
    forgetSession: async sid => void calls.push(`forget ${sid}`),
    deleteAccount: async userId => {
      calls.push(`delete ${userId}`);
      return true;
    },
    ...overrides
  };
  return { deps, calls };
}

const remove = (body: unknown) =>
  new NextRequest('http://localhost/api/account', { method: 'DELETE', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });

describe('account deletion', () => {
  it('forgets every session of the account, then deletes it', async () => {
    const { deps, calls } = setup();
    const response = await handleDeleteAccount(remove({ password: 'correct horse battery' }), deps);
    expect(response.status).toBe(204);
    expect(calls).toEqual(['forget sid-current', 'forget sid-other', 'delete user-1']);
  });

  it('refuses a wrong password and deletes nothing', async () => {
    const { deps, calls } = setup();
    const response = await handleDeleteAccount(remove({ password: 'wrong' }), deps);
    expect(response.status).toBe(403);
    expect((await response.json()).title).toBe(PASSWORD_NOT_ACCEPTED);
    expect(calls).toEqual([]);
  });

  it('refuses administrators, a missing session, a failed CSRF check and a malformed body', async () => {
    const administrator = await handleDeleteAccount(remove({ password: 'x' }), setup({ claims: async () => ({ ...STUDENT, role: 'administrator' }) as AccessClaims }).deps);
    expect(administrator.status).toBe(403);
    expect((await administrator.json()).detail).toBe('An administrator account is not deleted here: another administrator removes it under Accounts in the admin area.');
    expect((await handleDeleteAccount(remove({ password: 'x' }), setup({ claims: async () => null }).deps)).status).toBe(401);
    expect((await handleDeleteAccount(remove({ password: 'x' }), setup({ csrfValid: () => false }).deps)).status).toBe(403);
    expect((await handleDeleteAccount(remove({ password: '' }), setup().deps)).status).toBe(400);
    expect((await handleDeleteAccount(remove({ password: 'x', extra: 1 }), setup().deps)).status).toBe(400);
  });

  it('limits password attempts per account', async () => {
    const { deps } = setup();
    for (let i = 0; i < 10; i += 1) expect((await handleDeleteAccount(remove({ password: 'wrong' }), deps)).status).toBe(403);
    const limited = await handleDeleteAccount(remove({ password: 'correct horse battery' }), deps);
    expect(limited.status).toBe(429);
    expect(limited.headers.get('retry-after')).not.toBeNull();
  });

  it('answers 503 when the database fails, before anything is forgotten', async () => {
    const { deps, calls } = setup({ findAccount: async () => Promise.reject(new Error('down')) });
    expect((await handleDeleteAccount(remove({ password: 'correct horse battery' }), deps)).status).toBe(503);
    expect(calls).toEqual([]);
  });
});
