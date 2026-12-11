import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';
import type { SourceEntry } from '@rag/generation/events';
import type { AccessClaims } from '../auth/tokens.ts';
import { handleDeleteConversation, handleGetConversation, handleListConversations, handleRenameConversation, type ConversationRouteDependencies } from './conversation-handlers.ts';
import { memoryConversationStore } from './memory-conversations.ts';
import { PERSONAL_PLACEHOLDER } from './persistence.ts';
import { createSessionTextStore } from './session-texts.ts';
import type { ConversationListResponse, ConversationResponse } from './shapes.ts';

// The conversation routes against the in-memory store: no database

const student: AccessClaims = { sub: 'u1', sid: 's1', role: 'student' };
const SESSION_END = new Date('2026-10-14T22:00:00Z');
const source: SourceEntry = {
  citation: 1,
  chunkId: '0199d000-0000-7000-8000-000000000c01',
  documentId: 'd1',
  documentVersionId: 'v1',
  title: 'Tanulmányi és vizsgaszabályzat',
  headingPath: [],
  sectionNumber: null,
  page: null,
  url: null,
  validFrom: null,
  validTo: null,
  text: 'text'
};

function setup(overrides: Partial<ConversationRouteDependencies> = {}) {
  let tick = 0;
  const memory = memoryConversationStore(() => new Date(1_700_000_000_000 + tick++ * 1000));
  const sessionTexts = createSessionTextStore(() => new Date('2026-10-14T10:00:00Z'));
  const deps: ConversationRouteDependencies = { claims: async () => student, csrfValid: () => true, conversations: memory.store, sessionTexts, ...overrides };
  return { deps, store: memory.store, sessionTexts };
}

// A conversation of the user with one document turn and one personal turn
async function seed(store: ReturnType<typeof setup>['store'], userId: string, title = 'Vizsgaidőszak') {
  const { id } = await store.create(userId, title);
  const user = (text: string) => store.addMessage({ conversationId: id, role: 'user', text, language: 'hu', branch: null, toolNames: [], trace: null, citedChunkIds: [], citedSources: null });
  await user('q1');
  const { id: documentAnswer } = await store.addMessage({
    conversationId: id,
    role: 'assistant',
    text: 'a1 [1]',
    language: 'hu',
    branch: 'document',
    toolNames: [],
    trace: { kind: 'document' },
    citedChunkIds: [source.chunkId],
    citedSources: [source]
  });
  await user('q2');
  const { id: personalAnswer } = await store.addMessage({
    conversationId: id,
    role: 'assistant',
    text: PERSONAL_PLACEHOLDER.hu,
    language: 'hu',
    branch: 'personal',
    toolNames: ['get_grades'],
    trace: { kind: 'personal' },
    citedChunkIds: [],
    citedSources: null
  });
  return { id, documentAnswer, personalAnswer };
}

const get = (path: string) => new NextRequest(`http://localhost:3000${path}`, { method: 'GET' });
const del = (path: string) => new NextRequest(`http://localhost:3000${path}`, { method: 'DELETE' });

describe('GET /api/conversations', () => {
  it('lists the student’s own conversations newest first with their message counts', async () => {
    const { deps, store } = setup();
    const older = await seed(store, 'u1', 'Első');
    const newer = await seed(store, 'u1', 'Második');
    await seed(store, 'u2', 'Másé');
    const response = await handleListConversations(get('/api/conversations'), deps);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    const body = (await response.json()) as ConversationListResponse;
    expect(body.conversations.map(conversation => [conversation.id, conversation.title, conversation.messageCount])).toEqual([
      [newer.id, 'Második', 4],
      [older.id, 'Első', 4]
    ]);
    expect(body.conversations[0]!.updatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/u);
  });

  it('needs a session and hides a store failure', async () => {
    expect((await handleListConversations(get('/api/conversations'), setup({ claims: async () => null }).deps)).status).toBe(401);
    const failing = setup();
    failing.deps.conversations = { ...failing.store, list: async () => Promise.reject(new Error('postgresql://rag:secret@127.0.0.1:5433')) };
    const response = await handleListConversations(get('/api/conversations'), failing.deps);
    expect(response.status).toBe(503);
    expect(JSON.stringify(await response.json())).not.toContain('secret');
  });
});

describe('GET /api/conversations/:id', () => {
  it('returns the messages in order with sources and ratings, the personal text from the session store while it lives', async () => {
    const { deps, store, sessionTexts } = setup();
    const { id, documentAnswer, personalAnswer } = await seed(store, 'u1');
    await store.rate(documentAnswer, 'u1', 4, 'Clear.');
    sessionTexts.put('s1', personalAnswer, '42 kredited van [Neptun].', SESSION_END);

    const response = await handleGetConversation(get(`/api/conversations/${id}`), id, deps);
    expect(response.status).toBe(200);
    const body = (await response.json()) as ConversationResponse;
    expect(body.id).toBe(id);
    expect(body.title).toBe('Vizsgaidőszak');
    expect(body.messages.map(message => [message.role, message.text, message.rating, message.stub])).toEqual([
      ['user', 'q1', null, false],
      ['assistant', 'a1 [1]', 4, false],
      ['user', 'q2', null, false],
      ['assistant', '42 kredited van [Neptun].', null, false]
    ]);
    expect(body.messages[1]).toMatchObject({ id: documentAnswer, language: 'hu', branch: 'document', citedSources: [source], comment: 'Clear.', notice: false });
    expect(body.messages[3]).toMatchObject({ id: personalAnswer, branch: 'personal', citedSources: null });
    expect(body.messages[1]!.createdAt < body.messages[3]!.createdAt).toBe(true);

    // The session ended, or another session asks: the placeholder stands in
    sessionTexts.clear('s1');
    const later = (await (await handleGetConversation(get(`/api/conversations/${id}`), id, deps)).json()) as ConversationResponse;
    expect(later.messages[3]).toMatchObject({ text: PERSONAL_PLACEHOLDER.hu, stub: true });
  });

  it('flags a stored error notice, so that the page shows it without a rating', async () => {
    const { deps, store } = setup();
    const { id } = await store.create('u1', 'Hiba');
    await store.addMessage({ conversationId: id, role: 'user', text: 'q', language: 'hu', branch: null, toolNames: [], trace: null, citedChunkIds: [], citedSources: null });
    await store.addMessage({ conversationId: id, role: 'assistant', text: 'A válasz nem készült el.', language: 'hu', branch: 'document', toolNames: [], trace: { kind: 'error' }, citedChunkIds: [], citedSources: null });
    const body = (await (await handleGetConversation(get(`/api/conversations/${id}`), id, deps)).json()) as ConversationResponse;
    expect(body.messages.map(message => message.notice)).toEqual([false, true]);
  });

  it('answers 404 for a conversation of another student, an unknown id or a malformed id', async () => {
    const { deps, store } = setup();
    const foreign = await seed(store, 'u2');
    for (const id of [foreign.id, '0199d000-0000-7000-8000-00000000ffff', 'not-a-uuid']) {
      const response = await handleGetConversation(get(`/api/conversations/${id}`), id, deps);
      expect(response.status).toBe(404);
      expect(response.headers.get('content-type')).toBe('application/problem+json');
    }
    expect((await handleGetConversation(get('/api/conversations/x'), foreign.id, setup({ claims: async () => null }).deps)).status).toBe(401);
  });
});

describe('DELETE /api/conversations/:id', () => {
  it('deletes the student’s own conversation with its messages and ratings', async () => {
    const { deps, store } = setup();
    const { id, documentAnswer } = await seed(store, 'u1');
    const kept = await seed(store, 'u1', 'Marad');
    await store.rate(documentAnswer, 'u1', 5);

    const response = await handleDeleteConversation(del(`/api/conversations/${id}`), id, deps);
    expect(response.status).toBe(204);
    expect(await store.find(id, 'u1')).toBeNull();
    expect(await store.messages(id)).toEqual([]);
    expect(await store.rate(documentAnswer, 'u1', 1)).toBe(false);
    expect((await store.list('u1')).map(conversation => conversation.id)).toEqual([kept.id]);
  });

  it('refuses without a session or CSRF token, and answers 404 for a foreign or unknown conversation', async () => {
    const { deps, store } = setup();
    const own = await seed(store, 'u1');
    const foreign = await seed(store, 'u2');
    expect((await handleDeleteConversation(del(`/api/conversations/${own.id}`), own.id, setup({ claims: async () => null }).deps)).status).toBe(401);
    expect((await handleDeleteConversation(del(`/api/conversations/${own.id}`), own.id, { ...deps, csrfValid: () => false })).status).toBe(403);
    expect((await handleDeleteConversation(del(`/api/conversations/${foreign.id}`), foreign.id, deps)).status).toBe(404);
    expect((await handleDeleteConversation(del('/api/conversations/not-a-uuid'), 'not-a-uuid', deps)).status).toBe(404);
    expect(await store.find(own.id, 'u1')).not.toBeNull();
    expect(await store.find(foreign.id, 'u2')).not.toBeNull();
  });
});

describe('PATCH /api/conversations/:id', () => {
  const patch = (id: string, body: unknown) =>
    new NextRequest(`http://localhost:3000/api/conversations/${id}`, { method: 'PATCH', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });

  it('renames the student’s own conversation on one line and keeps its place in the list', async () => {
    const { deps, store } = setup();
    const older = await seed(store, 'u1', 'Régi');
    const newer = await seed(store, 'u1', 'Új');
    const response = await handleRenameConversation(patch(older.id, { title: '  Vizsga\n  jelentkezés  ' }), older.id, deps);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ id: older.id, title: 'Vizsga jelentkezés' });
    expect((await store.find(older.id, 'u1'))?.title).toBe('Vizsga jelentkezés');
    expect((await store.list('u1')).map(conversation => conversation.id)).toEqual([newer.id, older.id]);
  });

  it('refuses an empty or too long title, an extra field, a foreign conversation, and a request without session or CSRF token', async () => {
    const { deps, store } = setup();
    const own = await seed(store, 'u1');
    const foreign = await seed(store, 'u2');
    expect((await handleRenameConversation(patch(own.id, { title: '   ' }), own.id, deps)).status).toBe(400);
    expect((await handleRenameConversation(patch(own.id, { title: 'x'.repeat(81) }), own.id, deps)).status).toBe(400);
    expect((await handleRenameConversation(patch(own.id, { title: 'ok', extra: 1 }), own.id, deps)).status).toBe(400);
    expect((await handleRenameConversation(patch(foreign.id, { title: 'Mine now' }), foreign.id, deps)).status).toBe(404);
    expect((await handleRenameConversation(patch(own.id, { title: 'ok' }), own.id, setup({ claims: async () => null }).deps)).status).toBe(401);
    expect((await handleRenameConversation(patch(own.id, { title: 'ok' }), own.id, { ...deps, csrfValid: () => false })).status).toBe(403);
    expect((await store.find(own.id, 'u1'))?.title).toBe('Vizsgaidőszak');
    expect((await store.find(foreign.id, 'u2'))?.title).toBe('Vizsgaidőszak');
  });
});
