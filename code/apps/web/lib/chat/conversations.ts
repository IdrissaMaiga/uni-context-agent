import type { Db, Prisma } from '@rag/db';
import type { SourceEntry } from '@rag/generation/events';
import type { Language } from '@rag/shared';

// The stored conversations (architecture.md, Section 4.2): the store the chat and conversation
// handlers use, and its implementation on the Conversation, Message and Feedback tables. The
// handlers are tested against the in-memory fake of memory-conversations.ts. The database client is
// taken from a function, so that it is opened at request time and never at build time.

export type StoredRole = 'user' | 'assistant';
export type StoredBranch = 'document' | 'personal';

export interface ConversationSummary {
  id: string;
  title: string | null;
  updatedAt: Date;
  messageCount: number;
}

export interface NewMessage {
  // Given for the assistant message, so that the done event of the stream names the stored row
  id?: string;
  conversationId: string;
  role: StoredRole;
  text: string;
  language: Language | null;
  branch: StoredBranch | null;
  toolNames: string[];
  // The retrieval trace of a document answer; identifiers and error codes only for a personal one
  trace: Record<string, unknown> | null;
  citedChunkIds: string[];
  // The denormalised copy the sources panel renders (Section 4.2)
  citedSources: SourceEntry[] | null;
}

export interface StoredMessage extends Omit<NewMessage, 'id'> {
  id: string;
  createdAt: Date;
  // The rating of an assistant message and its comment, when the student gave them
  rating: number | null;
  comment: string | null;
}

export interface ConversationStore {
  // The student's own conversations, newest first
  list(userId: string): Promise<ConversationSummary[]>;
  // The conversation when it belongs to the student, null otherwise
  find(id: string, userId: string): Promise<{ id: string; title: string | null; synopsis: string | null } | null>;
  create(userId: string, title: string): Promise<{ id: string }>;
  // The user and assistant messages of a conversation in order, with their ratings
  messages(conversationId: string): Promise<StoredMessage[]>;
  // Stores the message and bumps the conversation's updatedAt
  addMessage(message: NewMessage): Promise<{ id: string }>;
  // True when the conversation existed and belonged to the student; the messages and their
  // feedback go with it
  delete(id: string, userId: string): Promise<boolean>;
  // A new title for the student's own conversation; its place in the list (updatedAt) stays as it
  // was. False when the conversation is not the student's.
  rename(id: string, userId: string, title: string): Promise<boolean>;
  // One rating per message, with an optional comment: an earlier rating is replaced. False when the
  // message is not an assistant message of the student's own conversation.
  rate(messageId: string, userId: string, rating: number, comment?: string | null): Promise<boolean>;
  // Updates the stored synopsis after a new turn (Section 7.5); a failed generation is not persisted
  updateSynopsis(conversationId: string, synopsis: string): Promise<void>;
}

const asJsonObject = (value: unknown): Record<string, unknown> | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;

const asSources = (value: unknown): SourceEntry[] | null => (Array.isArray(value) ? (value as SourceEntry[]) : null);

export interface ConversationStoreHooks {
  // After a conversation is deleted, with the ids of its assistant messages: the personal answer
  // texts of the session store go with the conversation (Section 4.2)
  onDeleted?(messageIds: readonly string[]): void;
}

export function prismaConversationStore(db: () => Db, hooks: ConversationStoreHooks = {}): ConversationStore {
  return {
    async list(userId) {
      const rows = await db().conversation.findMany({
        where: { userId },
        orderBy: { updatedAt: 'desc' },
        select: { id: true, title: true, updatedAt: true, _count: { select: { messages: true } } }
      });
      return rows.map(row => ({ id: row.id, title: row.title, updatedAt: row.updatedAt, messageCount: row._count.messages }));
    },
    async find(id, userId) {
      return db().conversation.findFirst({ where: { id, userId }, select: { id: true, title: true, synopsis: true } });
    },
    async create(userId, title) {
      return db().conversation.create({ data: { userId, title }, select: { id: true } });
    },
    async messages(conversationId) {
      const rows = await db().message.findMany({
        where: { conversationId, role: { in: ['user', 'assistant'] } },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        include: { feedback: { orderBy: { createdAt: 'desc' }, take: 1, select: { rating: true, comment: true } } }
      });
      return rows.map(row => ({
        id: row.id,
        conversationId: row.conversationId,
        role: row.role as StoredRole,
        text: row.text,
        language: row.language,
        branch: row.branch,
        toolNames: row.toolNames,
        trace: asJsonObject(row.trace),
        citedChunkIds: row.citedChunkIds,
        citedSources: asSources(row.citedSources),
        createdAt: row.createdAt,
        rating: row.feedback[0]?.rating ?? null,
        comment: row.feedback[0]?.comment ?? null
      }));
    },
    async addMessage(message) {
      const data = {
        ...(message.id && { id: message.id }),
        conversationId: message.conversationId,
        role: message.role,
        text: message.text,
        language: message.language,
        branch: message.branch,
        toolNames: message.toolNames,
        ...(message.trace && { trace: message.trace as Prisma.InputJsonValue }),
        citedChunkIds: message.citedChunkIds,
        ...(message.citedSources && { citedSources: message.citedSources as unknown as Prisma.InputJsonValue })
      };
      const [created] = await db().$transaction([
        db().message.create({ data, select: { id: true } }),
        db().conversation.update({ where: { id: message.conversationId }, data: { updatedAt: new Date() } })
      ]);
      return created;
    },
    async updateSynopsis(conversationId, synopsis) {
      await db().conversation.update({ where: { id: conversationId }, data: { synopsis } });
    },
    async delete(id, userId) {
      const messages = hooks.onDeleted ? await db().message.findMany({ where: { conversationId: id, role: 'assistant', conversation: { userId } }, select: { id: true } }) : [];
      const { count } = await db().conversation.deleteMany({ where: { id, userId } });
      if (count === 1 && messages.length > 0) hooks.onDeleted?.(messages.map(message => message.id));
      return count === 1;
    },
    async rename(id, userId, title) {
      const row = await db().conversation.findFirst({ where: { id, userId }, select: { updatedAt: true } });
      if (!row) return false;
      // The updatedAt given explicitly keeps the conversation where it was in the list
      const { count } = await db().conversation.updateMany({ where: { id, userId }, data: { title, updatedAt: row.updatedAt } });
      return count === 1;
    },
    async rate(messageId, userId, rating, comment = null) {
      const message = await db().message.findFirst({ where: { id: messageId, role: 'assistant', conversation: { userId } }, select: { id: true } });
      if (!message) return false;
      // Feedback has no unique key on the message, so the replacement is a delete and an insert in one transaction
      await db().$transaction([db().feedback.deleteMany({ where: { messageId } }), db().feedback.create({ data: { messageId, rating, comment } })]);
      return true;
    }
  };
}
