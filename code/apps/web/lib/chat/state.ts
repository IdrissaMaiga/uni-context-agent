import type { ChatEvent, ReplaceReason, SourceEntry, ToolStatus } from '@rag/generation/events';
import type { ConversationMessage } from './shapes.ts';

// The state of one exchange on the chat page, driven by the events of the answer stream
// (architecture.md, Section 7.6) or loaded from a stored conversation (Section 3.1). Text is shown
// as it arrives; the sources panel is filled from the sources event, before the first text, and
// narrowed to the cited blocks when the answer is done, or, for a not-found answer, filled with the
// closest sources it names. A done event with `replace` swaps the content of the answer bubble, so
// an answer the post-check rejected ends up displayed as the not-found answer. The done event also
// names the stored assistant message, which the rating uses. A stored error notice comes back as a
// failed exchange, without sources or rating.

export interface ChatTurn {
  id: string;
  question: string;
  answer: string;
  status: 'streaming' | 'done' | 'error';
  sources: SourceEntry[];
  tools: Array<{ tool: string; status: ToolStatus; rows?: number }>;
  citations: number[];
  // The answer carries the [Neptun] provenance marker
  neptun: boolean;
  replaced: ReplaceReason | null;
  error: string | null;
  // The stored assistant message, from the done event or the history; the rating names it
  messageId: string | null;
  rating: number | null;
  // The comment stored with the rating
  comment: string | null;
  // A personal answer whose text has left the session: the stored placeholder is shown
  stub: boolean;
}

export function newTurn(id: string, question: string): ChatTurn {
  return {
    id,
    question,
    answer: '',
    status: 'streaming',
    sources: [],
    tools: [],
    citations: [],
    neptun: false,
    replaced: null,
    error: null,
    messageId: null,
    rating: null,
    comment: null,
    stub: false
  };
}

export function applyEvent(turn: ChatTurn, event: ChatEvent): ChatTurn {
  switch (event.type) {
    case 'sources':
      return { ...turn, sources: event.sources };
    case 'text-delta':
      return { ...turn, answer: turn.answer + event.text };
    case 'tool-status': {
      const entry = { tool: event.tool, status: event.status, ...(event.rows !== undefined && { rows: event.rows }) };
      const index = turn.tools.findIndex(tool => tool.tool === event.tool && tool.status === 'running');
      const tools = index === -1 ? [...turn.tools, entry] : turn.tools.map((tool, i) => (i === index ? entry : tool));
      return { ...turn, tools };
    }
    case 'done':
      return {
        ...turn,
        status: 'done',
        answer: event.replace ? event.replace.text : turn.answer,
        replaced: event.replace?.reason ?? null,
        citations: event.citations,
        neptun: event.neptun,
        messageId: event.messageId,
        sources: event.closest ?? turn.sources.filter(source => event.citations.includes(source.citation))
      };
    case 'error':
      // Text already shown may be wrong or cut off; the notice takes its place
      return { ...turn, status: 'error', answer: '', sources: [], error: event.message };
  }
}

// A refused request (problem detail) or a broken connection ends the exchange with its message
export function failTurn(turn: ChatTurn, message: string): ChatTurn {
  return { ...turn, status: 'error', answer: '', sources: [], error: message };
}

// The rating the student gave, and the comment when one was sent, once the server has them
export function rateTurn(turn: ChatTurn, rating: number, comment?: string | null): ChatTurn {
  return { ...turn, rating, ...(comment !== undefined && { comment }) };
}

export const NO_STORED_ANSWER = 'No answer was stored for this question.';

const unanswered = (question: ConversationMessage): ChatTurn => failTurn(newTurn(question.id, question.text), NO_STORED_ANSWER);

// The stored messages of a conversation as turns: each question with the answer that followed it,
// with the stored sources of the answer, its rating and comment, and the placeholder of a lost
// personal answer; a stored error notice is a failed exchange
export function turnsFromStored(messages: readonly ConversationMessage[]): ChatTurn[] {
  const turns: ChatTurn[] = [];
  let question: ConversationMessage | null = null;
  for (const message of messages) {
    if (message.role === 'user') {
      if (question) turns.push(unanswered(question));
      question = message;
      continue;
    }
    if (!question) continue;
    if (message.notice) {
      turns.push({ ...failTurn(newTurn(question.id, question.text), message.text), messageId: message.id });
      question = null;
      continue;
    }
    const sources = message.citedSources ?? [];
    turns.push({
      ...newTurn(question.id, question.text),
      status: 'done',
      answer: message.text,
      sources,
      citations: sources.map(source => source.citation),
      neptun: message.branch === 'personal',
      messageId: message.id,
      rating: message.rating,
      comment: message.comment,
      stub: message.stub
    });
    question = null;
  }
  if (question) turns.push(unanswered(question));
  return turns;
}
