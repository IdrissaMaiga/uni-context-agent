import { describe, expect, it } from 'vitest';
import { profileBlock } from './block.ts';
import { makeFact } from './facts.ts';

// The profile block of the prompt from the settings and the context

const WEDNESDAY = new Date('2026-10-14T08:00:00Z');
const settings = { programme: 'Mérnökinformatikus BSc', specialisation: null, semester: 3 };

describe('profile block', () => {
  it('joins the settings with the fresh current term of the context', () => {
    const facts = [makeFact('currentTerm', '2026/27/1', 'neptun', WEDNESDAY), makeFact('completedCredits', 42, 'neptun', WEDNESDAY)];
    expect(profileBlock(settings, facts, WEDNESDAY)).toEqual({ ...settings, currentTerm: '2026/27/1', currentTermStale: false });
  });

  it('leaves the term out when the context has none', () => {
    expect(profileBlock(settings, [], WEDNESDAY)).toEqual({ ...settings, currentTerm: null, currentTermStale: false });
    expect(profileBlock({ programme: null, specialisation: null, semester: null }, [], WEDNESDAY)).toEqual({
      programme: null,
      specialisation: null,
      semester: null,
      currentTerm: null,
      currentTermStale: false
    });
  });

  it('serves a stale term at once, marked with the time it was read in Budapest', () => {
    // Read at 08:59 Budapest time, 61 minutes before the question
    const stale = makeFact('currentTerm', '2026/27/1', 'neptun', new Date(WEDNESDAY.getTime() - 61 * 60_000));
    const block = profileBlock(settings, [stale], WEDNESDAY);
    expect(block.currentTermStale).toBe(true);
    expect(block.currentTerm).toBe('2026/27/1 (as read from Neptun at 2026-10-14 08:59 Budapest time; it may have changed since)');
  });
});
