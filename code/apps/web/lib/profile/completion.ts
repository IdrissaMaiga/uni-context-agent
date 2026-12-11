import type { Language } from '@rag/db';
import type { Role } from '../auth/roles.ts';

// The completion gate (architecture.md, Section 8.5). A student account needs the basic profile
// before the chat: the name, a programme, the current semester and the answer language, each
// filled in. The programme is free text: one that names no known programme still counts as given
// (it applies no programme filter, so it hides nothing). The specialisation may be empty ("not
// chosen yet"). Administrators are exempt.

export interface CompletionState {
  role: Role;
  name: string | null;
  // The resolved known programme and the text as typed; either one counts as given
  programme: string | null;
  programmeText?: string | null;
  specialisation: string | null;
  semester: number | null;
  // Null when the account has no profile row yet
  answerLanguage: Language | null;
}

export type GateField = 'name' | 'programme' | 'semester' | 'answerLanguage';

export function missingFields(state: CompletionState): GateField[] {
  const missing: GateField[] = [];
  if (!state.name?.trim()) missing.push('name');
  if (!(state.programmeText?.trim() || state.programme?.trim())) missing.push('programme');
  if (state.semester === null) missing.push('semester');
  if (state.answerLanguage === null) missing.push('answerLanguage');
  return missing;
}

export function needsCompletion(state: CompletionState): boolean {
  return state.role === 'student' && missingFields(state).length > 0;
}

export const COMPLETION_PATH = '/profile/complete';
