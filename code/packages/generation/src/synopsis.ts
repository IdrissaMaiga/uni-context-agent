import { generateText, type LanguageModel } from 'ai';
import { GENERATION_SETTINGS, MINIMAL_REASONING_OPTIONS } from '@rag/models';
import { escapeDelimiters, CONVERSATION_WINDOW, type ConversationTurn } from './prompt.ts';

// Conversation synopsis (architecture.md, Sections 4.2 and 7.5): a short summary of the conversation
// so far, generated only from turns without Neptun tool results, so that it holds no personal data.
// It is stored on the Conversation row and included in the rewrite prompt and the system prompt when
// the conversation exceeds the six-turn window, so that the model retains context of the earlier
// exchange. The synopsis is regenerated each time the turn count passes a multiple of the window
// size, so long conversations accumulate at most one extra model call per six turns.

export const SYNOPSIS_MAX_OUTPUT_TOKENS = 400;
// The synopsis is regenerated when the turn count passes a multiple of the window size
export const SYNOPSIS_INTERVAL = CONVERSATION_WINDOW;

// True when the synopsis should be regenerated: the conversation has grown past the window
// and the total number of turns is a multiple of the interval
export function shouldGenerateSynopsis(turnCount: number): boolean {
  return turnCount > CONVERSATION_WINDOW && turnCount % SYNOPSIS_INTERVAL === 0;
}

export const SYNOPSIS_SYSTEM_PROMPT =
  'You summarise a conversation between a university study assistant and a student. ' +
  'Write a concise summary (three to five sentences) of the topics discussed and the key facts established. ' +
  'Keep subject codes, dates, amounts and document titles exactly as written. ' +
  'Do not include the student\'s personal data (grades, timetable, exam dates from Neptun). ' +
  'Write in the language of the majority of the turns. Reply with the summary only.';

export function synopsisUserMessage(turns: readonly ConversationTurn[]): string {
  return turns
    .map((turn, i) => `<turn number="${i + 1}">\nStudent: ${escapeDelimiters(turn.question)}\nAssistant: ${escapeDelimiters(turn.answer.slice(0, 400))}\n</turn>`)
    .join('\n');
}

// Filters out personal turns (those whose answer came from the student's Neptun record),
// as the architecture requires the synopsis to hold no personal data
export function documentTurnsOnly(turns: readonly ConversationTurn[]): ConversationTurn[] {
  return turns.filter(turn => turn.personal !== true);
}

export async function generateSynopsis(
  model: LanguageModel,
  turns: readonly ConversationTurn[],
  abortSignal?: AbortSignal
): Promise<string | null> {
  const safe = documentTurnsOnly(turns);
  if (safe.length === 0) return null;
  const { text } = await generateText({
    model,
    system: SYNOPSIS_SYSTEM_PROMPT,
    prompt: synopsisUserMessage(safe),
    ...GENERATION_SETTINGS,
    maxOutputTokens: SYNOPSIS_MAX_OUTPUT_TOKENS,
    providerOptions: MINIMAL_REASONING_OPTIONS,
    maxRetries: 1,
    ...(abortSignal && { abortSignal })
  });
  const trimmed = text.trim();
  return trimmed.length > 0 ? trimmed : null;
}
