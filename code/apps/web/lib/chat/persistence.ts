import { CONVERSATION_WINDOW, errorNotice, type AnswerRecord, type ConversationTurn } from '@rag/generation';
import type { Language } from '@rag/shared';
import type { NewMessage, StoredMessage } from './conversations.ts';
import { MAX_TITLE_LENGTH } from './request.ts';

// What the chat stores of an answer and reads back for the next question (architecture.md,
// Sections 4.2 and 7.5). The assistant message is built from the record of the pipeline: a document
// answer keeps its text and the full retrieval trace; a personal answer is persisted as a stub,
// whose text is a placeholder and whose trace holds identifiers and error codes only; an error
// keeps the notice the student saw and the error code. Every kind keeps the answer's timings (the
// time to the first text and to the end, which the user acceptance test reads), and a document
// answer the context assembly's kept chunk ids, used tokens and dropped chunks (Section 6.5): both
// are identifiers and counts, never a value of the student's record. The conversation window of the next
// question is the last six completed turns, with the text of a personal answer taken from the
// session store while it lives and the placeholder once it is gone.

export const PERSONAL_PLACEHOLDER: Record<Language, string> = {
  hu: 'Ez a válasz a saját Neptun-adataidból készült, és csak ebben a munkamenetben őrződik meg.',
  en: 'This answer came from your own Neptun record and is kept for this session only.'
};

// The title of a new conversation: its first question, on one line, cut to the title length
export function titleOf(question: string): string {
  const text = question.replace(/\s+/gu, ' ').trim();
  return [...text].slice(0, MAX_TITLE_LENGTH).join('').trimEnd();
}

export function assistantMessage(record: AnswerRecord, conversationId: string): NewMessage {
  const identifiers = {
    model: record.model,
    provider: record.provider,
    toolNames: record.toolsCalled,
    outcome: record.outcome,
    gate: record.gate && { passed: record.gate.passed, scale: record.gate.scale, ...(record.gate.continuity && { continuity: true as const }) },
    errorCode: record.errorCode,
    ...(record.timings && { timings: record.timings })
  };
  const base = { id: record.messageId, conversationId, role: 'assistant' as const, language: record.language, toolNames: record.toolsCalled };

  if (record.outcome === 'error') {
    return {
      ...base,
      text: errorNotice(record.errorCode ?? 'internal', record.language),
      branch: record.branch,
      trace: { kind: 'error', ...identifiers },
      citedChunkIds: [],
      citedSources: null
    };
  }

  // A not-found answer keeps the closest sources it names, so that the panel shows them again;
  // they are never cited, so the cited chunk ids stay empty
  const shown = record.outcome === 'not_found' && record.closest && record.closest.length > 0 ? record.closest : record.cited;
  const cited = { citedChunkIds: record.cited.map(source => source.chunkId), citedSources: shown };
  if (record.branch === 'personal' || record.sessionOnly) {
    return { ...base, text: PERSONAL_PLACEHOLDER[record.language], branch: 'personal', trace: { kind: 'personal', ...identifiers }, ...cited };
  }
  return {
    ...base,
    text: record.text ?? '',
    branch: 'document',
    trace: {
      kind: 'document',
      ...identifiers,
      gate: record.gate,
      replaced: record.replaced,
      review: record.review,
      invalidCitations: record.invalidCitations,
      retrieval: record.retrievalTrace,
      ...(record.context && { context: record.context })
    },
    ...cited
  };
}

export const isPersonal = (message: StoredMessage): boolean => message.role === 'assistant' && message.branch === 'personal';

export const isErrorNotice = (message: StoredMessage): boolean => message.trace?.kind === 'error';

// All completed turns of a conversation, without the six-turn window limit: failed exchanges and
// unanswered questions are left out, like in the window
export function allCompletedTurns(messages: readonly StoredMessage[], personalText: (messageId: string) => string | null): ConversationTurn[] {
  const turns: ConversationTurn[] = [];
  let question: StoredMessage | null = null;
  for (const message of messages) {
    if (message.role === 'user') {
      question = message;
      continue;
    }
    if (question && !isErrorNotice(message)) {
      const personal = isPersonal(message);
      const answer = personal ? (personalText(message.id) ?? message.text) : message.text;
      // The cited chunks of a document answer travel with the turn, for the continuity rule of a follow-up
      turns.push({ question: question.text, answer, ...(personal && { personal }), ...(message.citedChunkIds.length > 0 && { citedChunkIds: message.citedChunkIds }) });
    }
    question = null;
  }
  return turns;
}

// The window the pipeline receives: each stored question with the answer that followed it, failed
// exchanges and unanswered questions left out, the last six
export function historyWindow(messages: readonly StoredMessage[], personalText: (messageId: string) => string | null): ConversationTurn[] {
  return allCompletedTurns(messages, personalText).slice(-CONVERSATION_WINDOW);
}
