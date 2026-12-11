import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';
import { FORM_STATE_COOKIE, readFormState } from '../auth/form-state.ts';
import { readFields } from '../auth/server.ts';
import type { AccessClaims } from '../auth/tokens.ts';
import { memoryCompletionStore, postComplete, VERSION_FIELD, type CompleteDependencies } from './complete.ts';

// POST /api/profile/complete with an in-memory store: no database

const CSE = 'Mérnökinformatikus BSc (nappali, F tanterv)';
const AT = new Date('2026-10-19T10:00:00Z');
const student: AccessClaims = { sub: 'u1', sid: 's1', role: 'student' };

// The page sends the version of the row it saw; "0" when the account had no row yet
const form = { name: 'Kiss Anna', programme: CSE, specialisation: 'Mesterséges intelligencia', semester: '5', answerLanguage: 'en', [VERSION_FIELD]: '0' };

function harness(claims: AccessClaims | null = student, csrf = true) {
  const completion = memoryCompletionStore(['u1']);
  const deps: CompleteDependencies = {
    claims: async () => claims,
    csrfValid: () => csrf,
    readFields,
    store: completion.store,
    config: { secureCookies: false },
    now: () => AT
  };
  return { deps, rows: completion.rows };
}

function post(fields: Record<string, string>, json = false, ifMatch?: string): NextRequest {
  return json
    ? new NextRequest('http://localhost:3000/api/profile/complete', {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(ifMatch !== undefined && { 'if-match': ifMatch }) },
        body: JSON.stringify(fields)
      })
    : new NextRequest('http://localhost:3000/api/profile/complete', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams(fields).toString()
      });
}

describe('POST /api/profile/complete', () => {
  it('stores the name and the settings, confirmed now, and goes on to the chat', async () => {
    const { deps, rows } = harness();
    const response = await postComplete(post(form), deps);
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe('/chat');
    expect(rows.get('u1')).toEqual({ name: 'Kiss Anna', programme: CSE, specialisation: 'Mesterséges intelligencia', semester: 5, answerLanguage: 'en', confirmedAt: AT, version: 1 });
    // The kept form state is cleared
    expect(response.cookies.get(FORM_STATE_COOKIE)?.value).toBe('');
  });

  it('stores "not chosen yet" as no specialisation', async () => {
    const { deps, rows } = harness();
    await postComplete(post({ ...form, specialisation: 'none' }), deps);
    expect(rows.get('u1')?.specialisation).toBeNull();
  });

  it('accepts a programme that names no known one, as typed', async () => {
    const { deps, rows } = harness();
    const response = await postComplete(post({ ...form, programme: '  Gépészmérnök   BSc ', specialisation: '' }), deps);
    expect(response.headers.get('location')).toBe('/chat');
    expect(rows.get('u1')).toMatchObject({ programme: 'Gépészmérnök BSc', specialisation: null });
  });

  it('sends a refused form back with the values and a message per field, and stores nothing', async () => {
    const { deps, rows } = harness();
    const response = await postComplete(post({ ...form, name: ' ', programme: 'x' }), deps);
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe('/profile/complete?error=fields');
    const cookie = response.cookies.get(FORM_STATE_COOKIE)!;
    expect(cookie.path).toBe('/profile/complete');
    expect(cookie.httpOnly).toBe(true);
    const state = readFormState(cookie.value)!;
    expect(Object.keys(state.errors).sort()).toEqual(['name', 'programme']);
    expect(state.values).toMatchObject({ programme: 'x', semester: '5', answerLanguage: 'en' });
    expect(rows.size).toBe(0);
  });

  it('answers a script with 204 or a problem detail naming the fields', async () => {
    const { deps, rows } = harness();
    const { [VERSION_FIELD]: _version, ...fields } = form;
    expect((await postComplete(post(fields, true, '"0"'), deps)).status).toBe(204);
    expect(rows.size).toBe(1);
    const refused = await postComplete(post({ ...fields, semester: '15' }, true, '"1"'), deps);
    expect(refused.status).toBe(400);
    expect(((await refused.json()) as { detail: string }).detail).toBe('Check these fields: semester.');
  });

  it('needs a student session and the CSRF token', async () => {
    expect((await postComplete(post(form), harness(null).deps)).headers.get('location')).toBe('/login?next=%2Fprofile%2Fcomplete');
    expect((await postComplete(post(form, true), harness(null).deps)).status).toBe(401);
    expect((await postComplete(post(form), harness({ ...student, role: 'administrator' }).deps)).status).toBe(403);
    const expired = harness(student, false);
    expect((await postComplete(post(form), expired.deps)).headers.get('location')).toBe('/profile/complete?error=expired');
    expect(expired.rows.size).toBe(0);
  });

  it('names the version of the profile like a settings edit: missing is refused, stale changes nothing (D21)', async () => {
    const { deps, rows } = harness();
    const { [VERSION_FIELD]: _version, ...fields } = form;
    // Without a version: 428 for a script, back to the page for a form
    const missing = await postComplete(post(fields, true), deps);
    expect(missing.status).toBe(428);
    expect((await postComplete(post(fields, true, '*'), deps)).status).toBe(428);
    expect((await postComplete(post(fields), deps)).headers.get('location')).toBe('/profile/complete?error=expired');
    expect(rows.size).toBe(0);

    // The first completion creates the row at version 1; a second post that saw no row is stale
    expect((await postComplete(post(form), deps)).headers.get('location')).toBe('/chat');
    const stale = await postComplete(post({ ...form, name: 'Nagy Béla' }), deps);
    expect(stale.headers.get('location')).toBe('/profile/complete?error=stale');
    // The student's own entries come back with the page, without a field message
    expect(readFormState(stale.cookies.get(FORM_STATE_COOKIE)!.value)).toMatchObject({ values: { name: 'Nagy Béla' }, errors: {} });
    expect((await postComplete(post({ ...fields, name: 'Nagy Béla' }, true, '"7"'), deps)).status).toBe(412);
    expect(rows.get('u1')).toMatchObject({ name: 'Kiss Anna', version: 1 });

    // The current version, in If-Match or in the form, is applied and moves the version on
    expect((await postComplete(post({ ...fields, name: 'Nagy Béla' }, true, 'W/"1"'), deps)).status).toBe(204);
    expect((await postComplete(post({ ...form, semester: '6', [VERSION_FIELD]: '2' }), deps)).headers.get('location')).toBe('/chat');
    expect(rows.get('u1')).toMatchObject({ name: 'Kiss Anna', semester: 6, version: 3 });
  });

  it('refuses an account that no longer exists', async () => {
    const { deps } = harness({ ...student, sub: 'gone' });
    expect((await postComplete(post(form), deps)).status).toBe(401);
  });
});
