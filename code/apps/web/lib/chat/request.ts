import { z } from 'zod';
import { MAX_SELECTED_SOURCES } from '@rag/shared';
import { MAX_TITLE_LENGTH } from './shapes.ts';

// The bodies of the chat routes (architecture.md, Section 3.2), validated with Zod like every route
// (Section 9). The page no longer sends the conversation window: it is built on the server from the
// stored conversation (Section 7.5), so a question carries only its text and, inside an open
// conversation, the conversation id. The rating with its optional comment is validated by the
// feedback route itself (app/api/feedback/feedback.ts).

export const MAX_QUESTION_LENGTH = 2000;
// The title of a new conversation is its first question, cut to this length (shapes.ts, which the
// browser bundle takes as well)
export { MAX_TITLE_LENGTH };

export const ChatRequestSchema = z.object({
  question: z.string().trim().min(1).max(MAX_QUESTION_LENGTH),
  conversationId: z.uuid().optional(),
  // An optional restriction to some sources, as document ids; absent means every source, and the
  // chat page never sends it.
  // An empty selection is refused, since it would leave nothing to answer from (Section 6.1).
  sourceIds: z.array(z.uuid()).min(1).max(MAX_SELECTED_SOURCES).optional()
});

export type ChatRequest = z.infer<typeof ChatRequestSchema>;

export const ConversationIdSchema = z.uuid();

// A title the student gives a conversation: on one line, at most as long as a generated title
export const RenameConversationSchema = z.strictObject({
  title: z
    .string()
    .max(MAX_QUESTION_LENGTH)
    .transform(title => title.replace(/\s+/gu, ' ').trim())
    .pipe(z.string().min(1).max(MAX_TITLE_LENGTH))
});
