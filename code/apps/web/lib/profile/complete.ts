import { NextResponse, type NextRequest } from 'next/server';
import type { Db } from '@rag/db';
import type { AuthConfig } from '../config.ts';
import { clearedFormStateCookie, formStateCookie, keptValues } from '../auth/form-state.ts';
import type { AccessClaims } from '../auth/tokens.ts';
import { CSRF_FAILED, problem, SESSION_REQUIRED, seeOther, setCookies } from '../http.ts';
import { COMPLETION_PATH } from './completion.ts';
import { fieldErrors, PROFILE_FIELDS, ProfileFieldsInput, storedProfileFields } from './fields.ts';
import { ifMatchVersion } from './settings.ts';

// POST /api/profile/complete (architecture.md, Section 8.5): the completion page of an account whose
// basic profile is incomplete posts the same fields as the registration form. The name goes to the
// account and the settings to its StudentProfile row in one transaction, as the student's own values
// (origin manual) confirmed now; the row's version moves on, so that an open profile page sees the
// change. The post names the version of the row it saw, like a settings edit (D21): in If-Match, or
// for the page's form, which cannot set a header, in the hidden field `version` ("0" when the account
// had no row yet). A missing version is refused, and a stale one does not overwrite the row. A form
// post goes on to the chat, or back to the page with the values and the messages; a script posting
// JSON gets 204 or a problem detail.

export type CompletionOutcome = 'completed' | 'stale' | 'missing';

export interface CompletionStore {
  // 'stale' when the row's version is no longer the expected one (0: no row may exist yet);
  // 'missing' when the account no longer exists
  complete(userId: string, fields: ProfileFieldsInput, at: Date, expectedVersion: number): Promise<CompletionOutcome>;
}

export const VERSION_FIELD = 'version';

// The version the post names: If-Match first, then the form field; null when neither is valid
export function completionVersion(request: NextRequest, fields: Record<string, string>): number | null {
  const header = ifMatchVersion(request.headers.get('if-match'));
  if (header !== null) return header;
  const field = fields[VERSION_FIELD];
  return field !== undefined && /^\d{1,9}$/u.test(field.trim()) ? Number(field.trim()) : null;
}

export interface CompleteDependencies {
  claims(request: NextRequest): Promise<AccessClaims | null>;
  csrfValid(request: NextRequest, fields: Record<string, string>): boolean;
  readFields(request: NextRequest): Promise<Record<string, string>>;
  store: CompletionStore;
  config: Pick<AuthConfig, 'secureCookies'>;
  now?: () => Date;
}

export async function postComplete(request: NextRequest, deps: CompleteDependencies): Promise<NextResponse> {
  const json = (request.headers.get('content-type') ?? '').includes('application/json');
  const claims = await deps.claims(request);
  if (!claims) return json ? problem(401, 'Unauthorised', SESSION_REQUIRED) : seeOther(`/login?next=${encodeURIComponent(COMPLETION_PATH)}`);
  if (claims.role !== 'student') return problem(403, 'Forbidden', 'The basic profile belongs to student accounts.');

  const fields = await deps.readFields(request);
  if (!deps.csrfValid(request, fields)) {
    return json ? problem(403, 'Forbidden', CSRF_FAILED) : seeOther(`${COMPLETION_PATH}?error=expired`);
  }

  const version = completionVersion(request, fields);
  if (version === null) {
    if (json) return problem(428, 'Precondition required', 'Send the version of the profile, the ETag of GET /api/profile, in If-Match; "*" is not accepted.');
    return seeOther(`${COMPLETION_PATH}?error=expired`);
  }

  const input = ProfileFieldsInput.safeParse(fields);
  if (!input.success) {
    const errors = fieldErrors(input.error);
    if (json) return problem(400, 'Bad request', `Check these fields: ${Object.keys(errors).join(', ')}.`);
    return setCookies(seeOther(`${COMPLETION_PATH}?error=fields`), [formStateCookie(COMPLETION_PATH, { values: keptValues(fields, PROFILE_FIELDS), errors }, deps.config)]);
  }

  const at = (deps.now ?? (() => new Date()))();
  const outcome = await deps.store.complete(claims.sub, input.data, at, version);
  if (outcome === 'missing') return problem(401, 'Unauthorised', 'The account no longer exists.');
  if (outcome === 'stale') {
    if (json) return problem(412, 'Precondition failed', 'The profile changed since it was read. Read it again and resend the values.');
    // The page shows the stored values again with a notice; the student's own entries are kept
    return setCookies(seeOther(`${COMPLETION_PATH}?error=stale`), [formStateCookie(COMPLETION_PATH, { values: keptValues(fields, PROFILE_FIELDS), errors: {} }, deps.config)]);
  }
  if (json) return new NextResponse(null, { status: 204, headers: { 'cache-control': 'no-store' } });
  return setCookies(seeOther('/chat'), [clearedFormStateCookie(COMPLETION_PATH, deps.config)]);
}

// The completion on the User and StudentProfile tables, in one transaction. The row is written only
// while it still has the expected version, or created when 0 was expected and none exists; the name
// is written after that check, so a stale post changes nothing.
export function prismaCompletionStore(database: Db): CompletionStore {
  return {
    async complete(userId, fields, at, expectedVersion) {
      const settings = {
        ...storedProfileFields(fields),
        programmeOrigin: 'manual' as const,
        programmeConfirmedAt: at,
        specialisationOrigin: 'manual' as const,
        specialisationConfirmedAt: at,
        semester: fields.semester,
        semesterOrigin: 'manual' as const,
        semesterConfirmedAt: at,
        answerLanguage: fields.answerLanguage
      };
      try {
        return await database.$transaction(async (tx): Promise<CompletionOutcome> => {
          const user = await tx.user.findUnique({ where: { id: userId }, select: { id: true } });
          if (!user) return 'missing';
          if (expectedVersion === 0) {
            if (await tx.studentProfile.findUnique({ where: { userId }, select: { userId: true } })) return 'stale';
            await tx.studentProfile.create({ data: { userId, ...settings } });
          } else {
            const { count } = await tx.studentProfile.updateMany({ where: { userId, version: expectedVersion }, data: { ...settings, version: { increment: 1 } } });
            if (count !== 1) return 'stale';
          }
          await tx.user.update({ where: { id: userId }, data: { name: fields.name } });
          return 'completed';
        });
      } catch (error) {
        // Two first posts at once: the second create meets the row of the first
        if ((error as { code?: unknown } | null)?.code === 'P2002') return 'stale';
        throw error;
      }
    }
  };
}

// In memory, for the unit tests; a stored row starts at version 1, as the table's default
export function memoryCompletionStore(userIds: readonly string[]) {
  const rows = new Map<string, ProfileFieldsInput & { confirmedAt: Date; version: number }>();
  const store: CompletionStore = {
    async complete(userId, fields, at, expectedVersion) {
      if (!userIds.includes(userId)) return 'missing';
      const current = rows.get(userId)?.version ?? 0;
      if (current !== expectedVersion) return 'stale';
      rows.set(userId, { ...fields, confirmedAt: at, version: current + 1 });
      return 'completed';
    }
  };
  return { store, rows };
}
