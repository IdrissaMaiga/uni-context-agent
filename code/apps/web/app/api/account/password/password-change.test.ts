import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';
import type { AccessClaims } from '../../../../lib/auth/tokens.ts';
import { createRateLimiter } from '../../../../lib/rate-limit.ts';
import { PASSWORD_CHANGE_WINDOWS } from '../../../../lib/request-limits.ts';
import { CURRENT_PASSWORD_REFUSED, handlePasswordChange, type PasswordChangeDependencies } from './password-change.ts';

// POST /api/account/password: the current password confirms, the new one follows the registration
// rule, every other session of the account ends and the current one stays

const USER: AccessClaims = { sub: 'user-1', sid: 'sid-current', role: 'student' } as AccessClaims;
const CURRENT = 'correct horse battery';
const NEXT = 'a much longer new password';

function setup(overrides: Partial<PasswordChangeDependencies> = {}) {
  const calls: string[] = [];
  const deps: PasswordChangeDependencies = {
    claims: async () => USER,
    csrfValid: () => true,
    limiter: createRateLimiter({ windows: PASSWORD_CHANGE_WINDOWS }),
    findPasswordHash: async () => 'stored-hash',
    verifyPassword: async (_hash, password) => password === CURRENT,
    hashPassword: async password => `hash(${password})`,
    setPassword: async (userId, hash, keepSid) => {
      calls.push(`set ${userId} ${hash} keep ${keepSid}`);
      return ['sid-other', 'sid-third'];
    },
    forgetSession: async sid => void calls.push(`forget ${sid}`),
    ...overrides
  };
  return { deps, calls };
}

const post = (body: unknown) => new NextRequest('http://localhost/api/account/password', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });
const change = (current: string, next = NEXT, confirm = next) => post({ currentPassword: current, newPassword: next, confirmPassword: confirm });

describe('password change', () => {
  it('sets the new hash, ends every other session and keeps the current one', async () => {
    const { deps, calls } = setup();
    const response = await handlePasswordChange(change(CURRENT), deps);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ sessionsEnded: 2 });
    expect(calls).toEqual([`set user-1 hash(${NEXT}) keep sid-current`, 'forget sid-other', 'forget sid-third']);
  });

  it('refuses a wrong current password and changes nothing', async () => {
    const { deps, calls } = setup();
    const response = await handlePasswordChange(change('wrong'), deps);
    expect(response.status).toBe(403);
    expect((await response.json()).title).toBe(CURRENT_PASSWORD_REFUSED);
    expect(calls).toEqual([]);
  });

  it('applies the registration rule and checks that the two new passwords agree', async () => {
    const { deps, calls } = setup();
    expect((await handlePasswordChange(change(CURRENT, 'short'), deps)).status).toBe(400);
    const differ = await handlePasswordChange(change(CURRENT, NEXT, `${NEXT}!`), deps);
    expect(differ.status).toBe(400);
    expect((await differ.json()).detail).toBe('The two new passwords differ.');
    expect((await handlePasswordChange(post({ currentPassword: CURRENT, newPassword: NEXT, confirmPassword: NEXT, extra: 1 }), deps)).status).toBe(400);
    expect(calls).toEqual([]);
  });

  it('refuses a missing session and a failed CSRF check', async () => {
    expect((await handlePasswordChange(change(CURRENT), setup({ claims: async () => null }).deps)).status).toBe(401);
    expect((await handlePasswordChange(change(CURRENT), setup({ csrfValid: () => false }).deps)).status).toBe(403);
  });

  it('limits wrong current passwords per account, counting only refusals', async () => {
    const { deps } = setup();
    for (let i = 0; i < 10; i += 1) expect((await handlePasswordChange(change('wrong'), deps)).status).toBe(403);
    const limited = await handlePasswordChange(change(CURRENT), deps);
    expect(limited.status).toBe(429);
    expect(limited.headers.get('retry-after')).not.toBeNull();
    // Successful changes are not counted
    const fresh = setup();
    for (let i = 0; i < 12; i += 1) expect((await handlePasswordChange(change(CURRENT), fresh.deps)).status).toBe(200);
  });

  it('answers 503 when the database is out of reach', async () => {
    const { deps } = setup({
      findPasswordHash: async () => {
        throw new Error('down');
      }
    });
    expect((await handlePasswordChange(change(CURRENT), deps)).status).toBe(503);
  });
});
