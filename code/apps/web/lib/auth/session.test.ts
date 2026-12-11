import { describe, expect, it } from 'vitest';
import { memorySessionStore } from './memory-store.ts';
import { hashToken, newRefreshToken, SessionService, tokenFamily, type SessionUser } from './session.ts';

const student: SessionUser = { id: 'u-student', email: 'student@stud.uni-obuda.hu', role: 'student' };
const secret = new TextEncoder().encode('a-test-secret-of-at-least-32-characters');
const times = { sessionTtlSeconds: 12 * 3600, graceSeconds: 30, secret };

function setup() {
  let now = new Date('2026-10-13T08:00:00Z');
  const { store, rows } = memorySessionStore([student]);
  const service = new SessionService(store, times, () => now);
  const advance = (seconds: number) => {
    now = new Date(now.getTime() + seconds * 1000);
  };
  return { service, rows, advance };
}

describe('sessions', () => {
  it('starts a session that stores only the hash of its refresh token', async () => {
    const { service, rows } = setup();
    const session = await service.start(student);
    const row = rows.get(session.sid)!;
    expect(row.refreshHash).toBe(hashToken(session.refreshToken));
    expect(row.refreshHash).not.toContain(session.refreshToken);
    expect(session.expiresAt.toISOString()).toBe('2026-10-13T20:00:00.000Z');
  });

  it('rotates the refresh token and keeps the sid and the absolute end', async () => {
    const { service, advance } = setup();
    const first = await service.start(student);
    advance(600);
    const outcome = await service.refresh(first.refreshToken);
    expect(outcome.kind).toBe('rotated');
    if (outcome.kind !== 'rotated') return;
    expect(outcome.session.sid).toBe(first.sid);
    expect(outcome.session.user).toEqual(student);
    expect(outcome.session.refreshToken).not.toBe(first.refreshToken);
    expect(outcome.session.expiresAt).toEqual(first.expiresAt);
  });

  it('answers a just-replaced token as stale without ending the session', async () => {
    const { service, advance } = setup();
    const first = await service.start(student);
    const rotated = await service.refresh(first.refreshToken);
    advance(10);
    expect(await service.refresh(first.refreshToken)).toEqual({ kind: 'stale' });
    if (rotated.kind !== 'rotated') throw new Error('not rotated');
    expect((await service.refresh(rotated.session.refreshToken)).kind).toBe('rotated');
  });

  it('ends the session when a replaced token comes back after the grace period', async () => {
    const { service, rows, advance } = setup();
    const first = await service.start(student);
    const rotated = await service.refresh(first.refreshToken);
    if (rotated.kind !== 'rotated') throw new Error('not rotated');
    advance(31);
    expect(await service.refresh(first.refreshToken)).toEqual({ kind: 'reused' });
    expect(rows.get(first.sid)!.revokedAt).not.toBeNull();
    // The current token of the copied session is dead as well
    expect(await service.refresh(rotated.session.refreshToken)).toEqual({ kind: 'invalid' });
  });

  it('refuses unknown, missing and expired tokens', async () => {
    const { service, advance } = setup();
    const session = await service.start(student);
    expect(await service.refresh('unknown')).toEqual({ kind: 'invalid' });
    expect(await service.refresh(undefined)).toEqual({ kind: 'invalid' });
    advance(12 * 3600);
    expect(await service.refresh(session.refreshToken)).toEqual({ kind: 'invalid' });
  });

  it('lets only one of two concurrent refreshes rotate', async () => {
    const { service } = setup();
    const session = await service.start(student);
    const outcomes = await Promise.all([service.refresh(session.refreshToken), service.refresh(session.refreshToken)]);
    expect(outcomes.map(outcome => outcome.kind).sort()).toEqual(['rotated', 'stale']);
  });

  it('revokes the session at logout, so its refresh token no longer rotates', async () => {
    const { service, rows } = setup();
    const session = await service.start(student);
    await service.end(session.refreshToken);
    expect(rows.get(session.sid)!.revokedAt).not.toBeNull();
    expect(await service.refresh(session.refreshToken)).toEqual({ kind: 'invalid' });
    // Logging out without a token, or twice, is harmless
    await service.end(undefined);
    await service.end(session.refreshToken);
  });

  // Audit round 2, D24: reuse is detected for any older token of the family, not only the last one
  it('revokes the whole family when a token two or more rotations old is replayed', async () => {
    const { service, rows, advance } = setup();
    const first = await service.start(student);
    advance(60);
    const second = await service.refresh(first.refreshToken);
    if (second.kind !== 'rotated') throw new Error('not rotated');
    advance(60);
    const third = await service.refresh(second.session.refreshToken);
    if (third.kind !== 'rotated') throw new Error('not rotated');
    // The first token is two generations back: the row no longer holds its hash
    expect(rows.get(first.sid)!.previousHash).not.toBe(hashToken(first.refreshToken));
    expect(await service.refresh(first.refreshToken)).toEqual({ kind: 'reused' });
    expect(rows.get(first.sid)!.revokedAt).not.toBeNull();
    expect(await service.refresh(third.session.refreshToken)).toEqual({ kind: 'invalid' });
  });

  it('names the session in the token under a MAC, so a forged token revokes nothing', async () => {
    const { service, rows } = setup();
    const session = await service.start(student);
    expect(tokenFamily(secret, session.refreshToken)).toBe(session.sid);
    const [sid, random] = session.refreshToken.split('.');
    const forged = `${sid}.${random!.replace(/^./, c => (c === 'A' ? 'B' : 'A'))}.AAAAAAAAAAAAAAAAAAAAAA`;
    expect(tokenFamily(secret, forged)).toBeNull();
    expect(await service.refresh(forged)).toEqual({ kind: 'invalid' });
    // A well-formed token under another secret is not of the family either
    const other = newRefreshToken(new TextEncoder().encode('another-secret-of-at-least-32-characters'), session.sid);
    expect(await service.refresh(other)).toEqual({ kind: 'invalid' });
    expect(rows.get(session.sid)!.revokedAt).toBeNull();
    expect((await service.refresh(session.refreshToken)).kind).toBe('rotated');
  });

  it('logs out with any token of the family', async () => {
    const { service, rows, advance } = setup();
    const first = await service.start(student);
    advance(60);
    const second = await service.refresh(first.refreshToken);
    if (second.kind !== 'rotated') throw new Error('not rotated');
    advance(60);
    await service.refresh(second.session.refreshToken);
    expect(await service.end(first.refreshToken)).toBe(first.sid);
    expect(rows.get(first.sid)!.revokedAt).not.toBeNull();
  });
});
