import { describe, expect, it } from 'vitest';
import { dummyHash, hashPassword, verifyPassword } from './password.ts';

describe('password hashing', () => {
  it('stores Argon2id as a PHC string with its parameters and a fresh salt', async () => {
    const a = await hashPassword('correct horse battery staple');
    const b = await hashPassword('correct horse battery staple');
    expect(a).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$[A-Za-z0-9+/]{22}\$[A-Za-z0-9+/]{43}$/);
    expect(a).not.toBe(b);
  });

  it('accepts the right password and refuses a wrong one', async () => {
    const stored = await hashPassword('correct horse battery staple');
    expect(await verifyPassword(stored, 'correct horse battery staple')).toBe(true);
    expect(await verifyPassword(stored, 'correct horse battery stapler')).toBe(false);
    expect(await verifyPassword(stored, '')).toBe(false);
  });

  it('refuses a stored value that is not an Argon2id hash', async () => {
    expect(await verifyPassword('plain text', 'plain text')).toBe(false);
    expect(await verifyPassword('$argon2i$v=19$m=19456,t=2,p=1$c2FsdHNhbHQ$aGFzaA', 'x')).toBe(false);
  });

  it('verifies with the parameters stored in the hash', async () => {
    const stored = await hashPassword('a long enough password');
    const tag = stored.split('$').at(-1)!;
    // A different tag of the same length under the same parameters must not verify
    const forged = stored.slice(0, -tag.length) + (tag[0] === 'A' ? 'B' : 'A') + tag.slice(1);
    expect(await verifyPassword(forged, 'a long enough password')).toBe(false);
  });

  it('keeps one dummy hash for unknown accounts', async () => {
    const first = await dummyHash();
    expect(await dummyHash()).toBe(first);
    expect(await verifyPassword(first, 'anything')).toBe(false);
  });
});
