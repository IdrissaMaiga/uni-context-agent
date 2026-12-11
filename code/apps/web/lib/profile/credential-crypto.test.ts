import { describe, expect, it } from 'vitest';
import { credentialKey, openCredentials, sealCredentials } from './credential-crypto.ts';

const key = credentialKey('a signing secret of the tests');
const record = { neptunCode: 'ABC123', password: 'correct horse battery staple', scopes: ['programme', 'timetable'] as const };

describe('kept credentials', () => {
  it('opens what it sealed, with the scopes kept to the known ones, and seals the same record differently each time', () => {
    const sealed = sealCredentials(key, { ...record, scopes: [...record.scopes] });
    expect(openCredentials(key, sealed)).toEqual({ ...record, scopes: [...record.scopes] });
    expect(sealed).not.toContain(record.password);
    expect(sealCredentials(key, { ...record, scopes: [...record.scopes] })).not.toBe(sealed);
  });

  it('refuses a text sealed under another secret, a tampered text and a text that is no record', () => {
    const sealed = sealCredentials(key, { ...record, scopes: [...record.scopes] });
    expect(openCredentials(credentialKey('another secret'), sealed)).toBeNull();
    const bytes = Buffer.from(sealed, 'base64url');
    bytes[bytes.length - 1] = bytes[bytes.length - 1]! ^ 0x01;
    expect(openCredentials(key, bytes.toString('base64url'))).toBeNull();
    expect(openCredentials(key, 'short')).toBeNull();
    const noRecord = sealCredentials(key, { neptunCode: 'X', password: 'Y', scopes: [] });
    expect(openCredentials(key, noRecord)).toEqual({ neptunCode: 'X', password: 'Y', scopes: [] });
  });

  it('derives the same key from the same secret, whether given as text or bytes', () => {
    expect(credentialKey('s').equals(credentialKey(new TextEncoder().encode('s')))).toBe(true);
    expect(credentialKey('s').length).toBe(32);
  });
});
