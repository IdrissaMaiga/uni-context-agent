import { redirect } from 'next/navigation';
import type { Db } from '@rag/db';
import { db } from '../db.ts';
import type { AccessClaims } from '../auth/tokens.ts';
import { DATABASE_UNAVAILABLE, problem, SESSION_REQUIRED } from '../http.ts';
import { COMPLETION_PATH, needsCompletion, type CompletionState } from './completion.ts';

// The account as the signed-in pages show it, and the completion gate on the server (architecture.md,
// Section 8.5). The request proxy does not read the database by design, so the gate runs where the
// account is read anyway: the chat and profile pages, which show the name in the sidebar, and the
// chat route, which reads the profile for every answer. One query by primary key per request.

export interface AccountSummary extends CompletionState {
  email: string;
  // The version of the StudentProfile row, which the completion form sends back (Section 8.5); null
  // when the account has no row yet
  version: number | null;
}

export async function readAccount(database: Db, userId: string): Promise<AccountSummary | null> {
  const row = await database.user.findUnique({
    where: { id: userId },
    select: { email: true, name: true, role: true, profile: { select: { programme: true, programmeText: true, specialisation: true, semester: true, answerLanguage: true, version: true } } }
  });
  if (!row) return null;
  return {
    email: row.email,
    name: row.name,
    role: row.role,
    programme: row.profile?.programme ?? null,
    programmeText: row.profile?.programmeText ?? null,
    specialisation: row.profile?.specialisation ?? null,
    semester: row.profile?.semester ?? null,
    answerLanguage: row.profile?.answerLanguage ?? null,
    version: row.profile?.version ?? null
  };
}

// For the pages before the chat: an account that no longer exists logs in again, and a student
// with an incomplete profile goes to the completion page first
export async function requireCompleteAccount(claims: AccessClaims): Promise<AccountSummary> {
  const account = await readAccount(db(), claims.sub);
  if (!account) return redirect('/login');
  if (needsCompletion(account)) return redirect(COMPLETION_PATH);
  return account;
}

export const PROFILE_INCOMPLETE =
  'Complete your profile first: your name, programme, current semester and answer language. Open the completion page at /profile/complete.';

// The gate of POST /api/chat: null lets the request through to the chat handler, which checks the
// session itself; a student with an incomplete profile gets a problem detail
export async function chatGate(claims: AccessClaims | null, read: (userId: string) => Promise<CompletionState | null>): Promise<Response | null> {
  if (!claims || claims.role !== 'student') return null;
  let state: CompletionState | null;
  try {
    state = await read(claims.sub);
  } catch {
    return problem(503, 'Service unavailable', DATABASE_UNAVAILABLE);
  }
  if (!state) return problem(401, 'Unauthorised', SESSION_REQUIRED);
  return needsCompletion(state) ? problem(409, 'Profile incomplete', PROFILE_INCOMPLETE) : null;
}
