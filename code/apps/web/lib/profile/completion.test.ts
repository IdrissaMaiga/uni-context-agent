import { describe, expect, it } from 'vitest';
import type { AccessClaims } from '../auth/tokens.ts';
import { chatGate } from './account.ts';
import { missingFields, needsCompletion, type CompletionState } from './completion.ts';

// The completion gate of Section 8.5: the decision, and the refusal of POST /api/chat

const CSE = 'Mérnökinformatikus BSc (nappali, F tanterv)';
const complete: CompletionState = { role: 'student', name: 'Kiss Anna', programme: CSE, specialisation: null, semester: 3, answerLanguage: 'hu' };
const student: AccessClaims = { sub: 'u1', sid: 's1', role: 'student' };
const administrator: AccessClaims = { sub: 'a1', sid: 's2', role: 'administrator' };

describe('the completion gate', () => {
  it('lets a complete student through, with the specialisation not chosen yet', () => {
    expect(missingFields(complete)).toEqual([]);
    expect(needsCompletion(complete)).toBe(false);
  });

  it('names each missing field: name, programme, semester, answer language', () => {
    expect(missingFields({ ...complete, name: null })).toEqual(['name']);
    expect(missingFields({ ...complete, name: '   ' })).toEqual(['name']);
    expect(missingFields({ ...complete, programme: null })).toEqual(['programme']);
    expect(missingFields({ ...complete, semester: null })).toEqual(['semester']);
    // No profile row yet
    expect(missingFields({ ...complete, answerLanguage: null })).toEqual(['answerLanguage']);
    // An account created before registration asked for the profile
    expect(missingFields({ role: 'student', name: null, programme: null, specialisation: null, semester: null, answerLanguage: 'hu' })).toEqual([
      'name',
      'programme',
      'semester'
    ]);
  });

  it('counts a typed programme as given even when it names no known programme', () => {
    // Free text (Section 8.5): an unknown programme applies no filter, so it hides nothing
    expect(missingFields({ ...complete, programme: null, programmeText: 'Gépészmérnök BSc' })).toEqual([]);
    expect(needsCompletion({ ...complete, programme: null, programmeText: 'Gépészmérnök BSc' })).toBe(false);
    expect(missingFields({ ...complete, programme: 'Mérnökinformatikus BSc' })).toEqual([]);
    // Blank text is not a programme
    expect(missingFields({ ...complete, programme: null, programmeText: '   ' })).toEqual(['programme']);
  });

  it('exempts administrators', () => {
    expect(needsCompletion({ ...complete, role: 'administrator', name: null, programme: null, semester: null })).toBe(false);
  });
});

describe('the gate of POST /api/chat', () => {
  const reader = (state: CompletionState | null) => async () => state;

  it('lets a complete student, an administrator and a request without a session through to the handler', async () => {
    expect(await chatGate(student, reader(complete))).toBeNull();
    expect(await chatGate(administrator, reader({ ...complete, role: 'administrator', name: null }))).toBeNull();
    // The handler answers 401 itself
    expect(await chatGate(null, reader(null))).toBeNull();
  });

  it('answers an incomplete student with a problem detail that asks to complete the profile', async () => {
    const response = (await chatGate(student, reader({ ...complete, semester: null })))!;
    expect(response.status).toBe(409);
    expect(response.headers.get('content-type')).toBe('application/problem+json');
    const body = (await response.json()) as { title: string; detail: string };
    expect(body.title).toBe('Profile incomplete');
    expect(body.detail).toContain('/profile/complete');
  });

  it('answers 503 when the account cannot be read and 401 when it no longer exists', async () => {
    expect((await chatGate(student, async () => Promise.reject(new Error('connection refused'))))!.status).toBe(503);
    expect((await chatGate(student, reader(null)))!.status).toBe(401);
  });
});
