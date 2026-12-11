import { randomUUID } from 'node:crypto';
import { createDb, type Db } from '@rag/db';
import type { SourceEntry } from '@rag/generation/events';
import { readProjectEnv } from '@rag/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prismaConversationStore } from './conversations.ts';

// Checks of the Prisma store against the database on the server (through the tunnel). They run only
// when RAG_DB_TESTS=1 is set and DATABASE_URL is reachable, as the database tests of the db package
// do. They write under two throwaway accounts, which they delete at the end with everything under
// them, and touch no other row.
const url = readProjectEnv().DATABASE_URL;
const enabled = process.env.RAG_DB_TESTS === '1' && Boolean(url);

const source: SourceEntry = {
  citation: 1,
  chunkId: '0199d000-0000-7000-8000-000000000c01',
  documentId: 'd1',
  documentVersionId: 'v1',
  title: 'Doc',
  headingPath: ['A', 'B'],
  sectionNumber: '1.2',
  page: 4,
  url: 'https://example.invalid/doc.pdf',
  validFrom: null,
  validTo: null,
  text: 'text'
};

describe.skipIf(!enabled)('conversation store on the database', () => {
  let db: Db;
  let userId: string;
  let otherId: string;

  beforeAll(async () => {
    db = createDb(url);
    const stamp = randomUUID();
    userId = (await db.user.create({ data: { email: `store-test-${stamp}@example.invalid`, passwordHash: 'none' }, select: { id: true } })).id;
    otherId = (await db.user.create({ data: { email: `store-test-other-${stamp}@example.invalid`, passwordHash: 'none' }, select: { id: true } })).id;
  });

  afterAll(async () => {
    await db?.user.deleteMany({ where: { id: { in: [userId, otherId] } } });
    await db?.$disconnect();
  });

  it('creates, lists newest first with counts, finds own conversations only, stores messages, rates with replacement and deletes with cascade', async () => {
    const store = prismaConversationStore(() => db);
    const first = await store.create(userId, 'First');
    const second = await store.create(userId, 'Second');
    const foreign = await store.create(otherId, 'Foreign');

    const user = await store.addMessage({ conversationId: first.id, role: 'user', text: 'q1', language: 'hu', branch: null, toolNames: [], trace: null, citedChunkIds: [], citedSources: null });
    const assistantId = randomUUID();
    const assistant = await store.addMessage({
      id: assistantId,
      conversationId: first.id,
      role: 'assistant',
      text: 'a1 [1]',
      language: 'hu',
      branch: 'document',
      toolNames: [],
      trace: { kind: 'document', retrieval: { method: 'hybrid', bm25: [] } },
      citedChunkIds: [source.chunkId],
      citedSources: [source]
    });
    expect(assistant.id).toBe(assistantId);

    // The first conversation was bumped by its messages, so it is the newest now
    expect((await store.list(userId)).map(conversation => [conversation.id, conversation.title, conversation.messageCount])).toEqual([
      [first.id, 'First', 2],
      [second.id, 'Second', 0]
    ]);
    expect(await store.find(first.id, userId)).toEqual({ id: first.id, title: 'First', synopsis: null });
    expect(await store.find(foreign.id, userId)).toBeNull();

    const messages = await store.messages(first.id);
    expect(messages.map(message => [message.id, message.role, message.text, message.rating])).toEqual([
      [user.id, 'user', 'q1', null],
      [assistantId, 'assistant', 'a1 [1]', null]
    ]);
    expect(messages[1]).toMatchObject({ language: 'hu', branch: 'document', citedChunkIds: [source.chunkId], citedSources: [source], trace: { kind: 'document', retrieval: { method: 'hybrid', bm25: [] } } });
    expect(messages[0]).toMatchObject({ trace: null, citedSources: null });

    expect(await store.rate(assistantId, userId, 3)).toBe(true);
    expect(await store.rate(assistantId, userId, 5)).toBe(true);
    expect(await store.rate(user.id, userId, 5)).toBe(false);
    expect(await store.rate(assistantId, otherId, 1)).toBe(false);
    expect((await store.messages(first.id))[1]!.rating).toBe(5);
    expect(await db.feedback.count({ where: { messageId: assistantId } })).toBe(1);

    expect(await store.delete(first.id, otherId)).toBe(false);
    expect(await store.delete(first.id, userId)).toBe(true);
    expect(await store.delete(first.id, userId)).toBe(false);
    expect(await db.message.count({ where: { conversationId: first.id } })).toBe(0);
    expect(await db.feedback.count({ where: { messageId: assistantId } })).toBe(0);
    expect((await store.list(userId)).map(conversation => conversation.id)).toEqual([second.id]);
  });
});
