import { describe, expect, it } from 'vitest';
import { clearedFormStateCookie, formStateCookie, keptValues, readFormState } from './form-state.ts';

describe('the state of a refused form', () => {
  it('never keeps the password or the CSRF token', () => {
    const fields = { email: 'a@example.com', password: 'secret secret', csrf: 'token', name: 'Kiss Anna' };
    expect(keptValues(fields, ['email', 'password', 'csrf', 'name', 'semester'])).toEqual({ email: 'a@example.com', name: 'Kiss Anna' });
  });

  it('round-trips through an httpOnly cookie scoped to the form page, and ignores a forged one', () => {
    const cookie = formStateCookie('/register', { values: { name: 'Kiss Anna' }, errors: { semester: 'Choose.' } }, { secureCookies: true });
    expect(cookie.options).toMatchObject({ httpOnly: true, secure: true, path: '/register', sameSite: 'lax' });
    expect(readFormState(cookie.value)).toEqual({ values: { name: 'Kiss Anna' }, errors: { semester: 'Choose.' } });
    expect(readFormState('not base64 json')).toBeNull();
    expect(readFormState(Buffer.from('{"values":1}').toString('base64url'))).toBeNull();
    expect(readFormState(undefined)).toBeNull();
    expect(clearedFormStateCookie('/register', { secureCookies: false }).options.maxAge).toBe(0);
  });
});
