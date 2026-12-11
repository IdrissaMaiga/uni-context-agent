import { describe, expect, it } from 'vitest';
import { memoryConversationStore } from './memory-conversations.ts';
import { createSessionTextStore } from './session-texts.ts';

// The texts of personal answers live in process memory, per session and message, until the
// session ends (architecture.md, Section 7.5)

describe('session text store', () => {
  it('keeps a text under its session and message until the session expires', () => {
    let now = new Date('2026-10-14T10:00:00Z');
    const store = createSessionTextStore(() => now);
    const end = new Date('2026-10-14T22:00:00Z');
    store.put('s1', 'm1', 'first', end);
    store.put('s1', 'm2', 'second', end);
    store.put('s2', 'm3', 'other session', end);

    expect(store.get('s1', 'm1')).toBe('first');
    expect(store.get('s1', 'm2')).toBe('second');
    expect(store.get('s2', 'm1')).toBeNull();
    expect(store.get('s1', 'm3')).toBeNull();
    expect(store.size()).toBe(3);

    now = new Date('2026-10-14T22:00:00Z');
    expect(store.get('s1', 'm1')).toBeNull();
    expect(store.get('s2', 'm3')).toBeNull();
    expect(store.size()).toBe(0);
  });

  it('drops the texts of a session on clear and keeps nothing that has already expired', () => {
    const now = new Date('2026-10-14T10:00:00Z');
    const store = createSessionTextStore(() => now);
    store.put('s1', 'm1', 'kept', new Date('2026-10-14T22:00:00Z'));
    store.put('s1', 'm2', 'already over', new Date('2026-10-14T09:00:00Z'));
    expect(store.get('s1', 'm2')).toBeNull();
    expect(store.size()).toBe(1);

    store.put('s1', 'm1', 'replaced', new Date('2026-10-14T22:00:00Z'));
    expect(store.get('s1', 'm1')).toBe('replaced');

    store.clear('s1');
    expect(store.get('s1', 'm1')).toBeNull();
    expect(store.size()).toBe(0);
    store.clear('unknown');
  });

  it('forgets the personal texts of a deleted conversation, in every session, and nothing else', async () => {
    const now = new Date('2026-10-14T10:00:00Z');
    const end = new Date('2026-10-14T22:00:00Z');
    const texts = createSessionTextStore(() => now);
    const { store } = memoryConversationStore(() => now, { onDeleted: ids => texts.forget(ids) });
    const { id: kept } = await store.create('u1', 'kept');
    const { id: removed } = await store.create('u1', 'removed');
    const answer = async (conversationId: string, text: string) => {
      await store.addMessage({ conversationId, role: 'user', text: 'q', language: 'hu', branch: null, toolNames: [], trace: null, citedChunkIds: [], citedSources: null });
      return (await store.addMessage({ conversationId, role: 'assistant', text: 'stub', language: 'hu', branch: 'personal', toolNames: ['get_grades'], trace: { kind: 'personal' }, citedChunkIds: [], citedSources: null })).id;
    };
    const keptId = await answer(kept, 'a');
    const removedId = await answer(removed, 'b');
    texts.put('s1', keptId, 'kept text', end);
    texts.put('s1', removedId, 'removed text', end);
    texts.put('s2', removedId, 'removed text in another session', end);

    expect(await store.delete(removed, 'u1')).toBe(true);
    expect(texts.get('s1', removedId)).toBeNull();
    expect(texts.get('s2', removedId)).toBeNull();
    expect(texts.get('s1', keptId)).toBe('kept text');
    expect(texts.size()).toBe(1);
  });
});
