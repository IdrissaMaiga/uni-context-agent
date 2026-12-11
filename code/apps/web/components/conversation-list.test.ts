import { describe, expect, it } from 'vitest';
import { filterConversations } from './conversation-list.tsx';

// The search over the conversation titles of the chat sidebar (architecture.md, Section 3.1)

const list = [
  { id: 'a', title: 'Vizsgaidőszak' },
  { id: 'b', title: 'Erasmus pályázat' },
  { id: 'c', title: null },
  { id: 'd', title: 'Exam period' }
];

describe('conversation search', () => {
  it('keeps every conversation for an empty query, in the list order', () => {
    expect(filterConversations(list, '   ', 'Untitled').map(row => row.id)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('matches part of a title without regard to case, accents as typed', () => {
    expect(filterConversations(list, 'VIZSGA', 'Untitled').map(row => row.id)).toEqual(['a']);
    expect(filterConversations(list, 'pályá', 'Untitled').map(row => row.id)).toEqual(['b']);
    expect(filterConversations(list, 'ex', 'Untitled').map(row => row.id)).toEqual(['d']);
  });

  it('reads an untitled conversation by the label the list shows', () => {
    expect(filterConversations(list, 'untit', 'Untitled').map(row => row.id)).toEqual(['c']);
    expect(filterConversations(list, 'nincs', 'Untitled')).toEqual([]);
  });
});
