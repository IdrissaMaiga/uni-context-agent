import type { SourceEntry } from '@rag/generation/events';
import type { Language } from '@rag/shared';

// The response bodies of the conversation routes (architecture.md, Section 3.2), as
// the handlers send them and the chat page reads them, and the header that names the conversation
// of a streamed answer. No runtime import: the page takes this file into the browser bundle.

// The response header of POST /api/chat that names the conversation the answer belongs to
export const CONVERSATION_ID_HEADER = 'x-conversation-id';

// The longest title of a conversation, generated from its first question or given by the student
export const MAX_TITLE_LENGTH = 80;

export interface ConversationListItem {
  id: string;
  title: string | null;
  updatedAt: string;
  messageCount: number;
}

export interface ConversationListResponse {
  conversations: ConversationListItem[];
}

export interface ConversationMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  language: Language | null;
  branch: 'document' | 'personal' | null;
  citedSources: SourceEntry[] | null;
  createdAt: string;
  rating: number | null;
  // The comment given with the rating, so that the rating control shows it again
  comment: string | null;
  // A personal answer whose text has left the session store: the placeholder is shown
  stub: boolean;
  // An error notice stored in place of an answer: shown as a notice, never rated
  notice: boolean;
}

export interface ConversationResponse {
  id: string;
  title: string | null;
  messages: ConversationMessage[];
}
