import { describe, expect, it } from 'vitest';
import { createContextStore } from './context.ts';
import { FACT_SENSITIVITY, FACT_TTL_MS, isFresh, makeFact } from './facts.ts';

// The in-process context store: facts by key, times to live, the session cap and clearing

const WEDNESDAY = new Date('2026-10-14T08:00:00Z');

function clock(start = WEDNESDAY) {
  let time = start.getTime();
  return { now: () => new Date(time), advance: (minutes: number) => (time += minutes * 60_000) };
}

describe('context store', () => {
  it('keeps facts by key with their source, time, time to live and sensitivity', () => {
    const { now } = clock();
    const store = createContextStore({ now });
    const term = makeFact('currentTerm', '2026/27/1', 'neptun', now());
    const credits = makeFact('completedCredits', 42, 'neptun', now());
    store.put('sid-1', [term, credits]);

    expect(store.get('sid-1')).toEqual([term, credits]);
    expect(store.get('sid-2')).toEqual([]);
    expect(term).toMatchObject({ ttlMs: 60 * 60_000, sensitivity: 'low' });
    expect(credits).toMatchObject({ ttlMs: 60 * 60_000, sensitivity: 'high' });
    expect(FACT_TTL_MS.classesThisWeek).toBe(15 * 60_000);
    expect(FACT_TTL_MS.upcomingExams).toBe(15 * 60_000);
    expect(FACT_TTL_MS.registeredSubjects).toBe(60 * 60_000);
    expect(FACT_SENSITIVITY.registeredSubjects).toBe('medium');
    expect(store.size()).toBe(1);

    // A later put replaces a fact of the same key and keeps the others
    const later = makeFact('completedCredits', 46, 'neptun', now());
    store.put('sid-1', [later]);
    expect(store.get('sid-1')).toEqual([term, later]);
  });

  it('answers a fact while it is fresh and only the stored copy once it is older than its time to live', () => {
    const { now, advance } = clock();
    const store = createContextStore({ now });
    store.put('sid-1', [makeFact('classesThisWeek', [], 'neptun', now()), makeFact('registeredSubjects', [], 'neptun', now())]);

    expect(store.fact('sid-1', 'classesThisWeek')).not.toBeNull();
    advance(16);
    expect(store.fact('sid-1', 'classesThisWeek')).toBeNull();
    expect(store.stored('sid-1', 'classesThisWeek')).not.toBeNull();
    expect(isFresh(store.stored('sid-1', 'classesThisWeek')!, now())).toBe(false);
    expect(store.fact('sid-1', 'registeredSubjects')).not.toBeNull();
    advance(45);
    expect(store.fact('sid-1', 'registeredSubjects')).toBeNull();
    expect(store.fact('sid-1', 'currentTerm')).toBeNull();
  });

  it('ends the entry at the expiry given at put, and clears it on request', () => {
    const { now, advance } = clock();
    const store = createContextStore({ now });
    store.put('sid-1', [makeFact('currentTerm', '2026/27/1', 'neptun', now())], { expiresAt: new Date(now().getTime() + 10 * 60_000) });
    store.put('sid-2', [makeFact('currentTerm', '2026/27/1', 'neptun', now())]);
    expect(store.size()).toBe(2);

    advance(11);
    expect(store.get('sid-1')).toEqual([]);
    expect(store.fact('sid-1', 'currentTerm')).toBeNull();
    expect(store.size()).toBe(1);

    store.clear('sid-2');
    expect(store.get('sid-2')).toEqual([]);
    expect(store.size()).toBe(0);
  });

  it('forgets the facts of one module and drops an entry that has none left', () => {
    const { now } = clock();
    const store = createContextStore({ now });
    store.put('sid-1', [makeFact('currentTerm', '2026/27/1', 'neptun', now()), makeFact('completedCredits', 42, 'neptun', now())]);
    store.forget('sid-1', 'email');
    expect(store.get('sid-1')).toHaveLength(2);
    store.forget('sid-1', 'neptun');
    expect(store.get('sid-1')).toEqual([]);
    expect(store.size()).toBe(0);
  });
});
