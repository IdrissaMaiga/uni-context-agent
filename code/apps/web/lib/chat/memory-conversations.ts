import { randomUUID } from 'node:crypto';
import type { ConversationStore, ConversationStoreHooks, StoredMessage } from './conversations.ts';

// An in-memory conversation store with the behaviour of the Prisma one, for the unit tests of the
// chat and conversation handlers (architecture.md, Section 4.2)

interface Row {
  id: string;
  userId: string;
  title: string | null;
  synopsis: string | null;
  updatedAt: Date;
}

export function memoryConversationStore(now: () => Date = () => new Date(), hooks: ConversationStoreHooks = {}) {
  const conversations = new Map<string, Row>();
  const messages = new Map<string, StoredMessage>();
  // The ratings by message id: one per message, the latest wins
  const ratings = new Map<string, number>();
  const comments = new Map<string, string>();

  const ordered = (conversationId: string) =>
    [...messages.values()]
      .filter(message => message.conversationId === conversationId)
      .sort((x, y) => x.createdAt.getTime() - y.createdAt.getTime() || x.id.localeCompare(y.id));

  const store: ConversationStore = {
    async list(userId) {
      return [...conversations.values()]
        .filter(row => row.userId === userId)
        .sort((x, y) => y.updatedAt.getTime() - x.updatedAt.getTime())
        .map(row => ({ id: row.id, title: row.title, updatedAt: row.updatedAt, messageCount: ordered(row.id).length }));
    },
    async find(id, userId) {
      const row = conversations.get(id);
      return row && row.userId === userId ? { id: row.id, title: row.title, synopsis: row.synopsis } : null;
    },
    async create(userId, title) {
      const id = randomUUID();
      conversations.set(id, { id, userId, title, synopsis: null, updatedAt: now() });
      return { id };
    },
    async messages(conversationId) {
      return ordered(conversationId).map(message => ({ ...message, rating: ratings.get(message.id) ?? null, comment: comments.get(message.id) ?? null }));
    },
    async addMessage(message) {
      const row = conversations.get(message.conversationId);
      if (!row) throw new Error('no such conversation');
      const id = message.id ?? randomUUID();
      const { id: _given, ...rest } = message;
      messages.set(id, { ...rest, id, createdAt: now(), rating: null, comment: null });
      row.updatedAt = now();
      return { id };
    },
    async updateSynopsis(conversationId, synopsis) {
      const row = conversations.get(conversationId);
      if (row) row.synopsis = synopsis;
    },
    async delete(id, userId) {
      const row = conversations.get(id);
      if (!row || row.userId !== userId) return false;
      conversations.delete(id);
      const removed = ordered(id);
      for (const message of removed) {
        messages.delete(message.id);
        ratings.delete(message.id);
        comments.delete(message.id);
      }
      const answers = removed.filter(message => message.role === 'assistant').map(message => message.id);
      if (answers.length > 0) hooks.onDeleted?.(answers);
      return true;
    },
    async rename(id, userId, title) {
      const row = conversations.get(id);
      if (!row || row.userId !== userId) return false;
      row.title = title;
      return true;
    },
    async rate(messageId, userId, rating, comment = null) {
      const message = messages.get(messageId);
      if (!message || message.role !== 'assistant') return false;
      const row = conversations.get(message.conversationId);
      if (!row || row.userId !== userId) return false;
      ratings.set(messageId, rating);
      if (comment === null) comments.delete(messageId);
      else comments.set(messageId, comment);
      return true;
    }
  };
  return { store, conversations, messages, ratings, comments };
}
