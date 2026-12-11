import type { NextRequest } from 'next/server';
import {
  createContextStore,
  createModuleRegistry,
  createNeptunModule,
  createProfileContext,
  plannedModules,
  promptProfileBlock,
  type ContextStore,
  type ModuleRegistry,
  type ProfileBlock,
  type ProfileContext,
  type SettingsValues,
  type ToolCallTrace
} from '@rag/profile';
import { authConfig } from '../config.ts';
import { db } from '../db.ts';
import { log, type Logger } from '../log.ts';
import { neptun } from '../neptun.ts';
import { ACCESS_COOKIE, CSRF_COOKIE } from '../auth/cookies.ts';
import { checkCsrf, CSRF_HEADER, requestHost } from '../auth/csrf.ts';
import { verifyAccessToken } from '../auth/tokens.ts';
import { checkNeptunLinkAttempt } from '../request-limits.ts';
import { endSessionLinks, ensureKeptLink, expireEndedLinks, sweepModuleLinks, type ProfileRouteDependencies } from './handlers.ts';
import { prismaModuleLinkStore, prismaSettingsStore, sessionEnd } from './prisma-stores.ts';

// The profile of the process (architecture.md, Section 8.5): the module registry with the Neptun
// module over the port and link store of lib/neptun.ts, and the session context store, kept on
// globalThis like the Neptun module so that a reload in development does not drop them. The
// production wiring of the profile routes, and the functions the chat and logout routes call. The
// Neptun module renews an idle link's token before it expires (Section 8.2, step 5); a link that
// ends on its own loses its facts at once and its ModuleLink row is marked expired, and a sweep at
// start and every five minutes marks the rows of links that ended unobserved (Section 4.2).

const SWEEP_INTERVAL_MS = 5 * 60_000;

export interface ProfileRuntime {
  registry: ModuleRegistry;
  store: ContextStore;
  context: ProfileContext;
}

const holder = globalThis as typeof globalThis & { ragProfile?: ProfileRuntime };

export function profile(): ProfileRuntime {
  if (!holder.ragProfile) {
    const { port, links } = neptun();
    const store = createContextStore();
    const rows = () => ({ modules: registry, moduleLinks: prismaModuleLinkStore(db()) });
    const neptunModule = createNeptunModule({
      port,
      links,
      keepAlive: true,
      onEnded: ({ sid, userId }) => {
        store.forget(sid, 'neptun');
        if (userId) void expireEndedLinks(rows(), userId).catch(() => undefined);
      }
    });
    const registry = createModuleRegistry([neptunModule, ...plannedModules()]);
    holder.ragProfile = { registry, store, context: createProfileContext(store, registry) };
    // A restart has lost every link: the first sweep marks the rows the earlier process left active
    const sweep = () => void sweepModuleLinks(rows()).catch(() => undefined);
    sweep();
    setInterval(sweep, SWEEP_INTERVAL_MS).unref();
  }
  return holder.ragProfile;
}

export function profileRouteDependencies(): ProfileRouteDependencies {
  const { registry, context } = profile();
  return {
    claims: request => verifyAccessToken(request.cookies.get(ACCESS_COOKIE)?.value, authConfig().secret),
    csrfValid: (request: NextRequest) =>
      checkCsrf({
        cookie: request.cookies.get(CSRF_COOKIE)?.value,
        submitted: request.headers.get(CSRF_HEADER),
        origin: request.headers.get('origin'),
        host: requestHost(request.headers)
      }),
    settings: prismaSettingsStore(db()),
    moduleLinks: prismaModuleLinkStore(db()),
    sessionExpiresAt: sid => sessionEnd(db(), sid),
    modules: registry,
    context,
    linkAttempt: ({ neptunCode }) => checkNeptunLinkAttempt(neptunCode)
    // No credential store: the Neptun password is used for the one login request and never kept, so
    // a link lasts for its session only and every new session links with the student's own login
  };
}

// For the chat service and the login route (Section 8.2, the kept link): a session that holds no
// Neptun link is linked from the account's kept credentials, when it has any; nothing else changes
export async function ensureKeptSessionLink(claims: { sub: string; sid: string }): Promise<void> {
  await ensureKeptLink(profileRouteDependencies(), claims).catch(() => undefined);
}

// For the chat service (Section 7.2): the profile block of the prompt from the stored settings and
// the session's current term. The answer never waits for the port here (Section 8.5): a stale term
// is served at once, marked with the time it was read, and read again in the background, joining a
// refresh that is already running; a session without a stored term gets none.
export async function sessionProfileBlock(sid: string, settings: SettingsValues): Promise<ProfileBlock> {
  return promptProfileBlock(profile().context, sid, settings).block;
}

// One tool call in the log: the module, the tool, whether the session's facts or the port answered
// it, and the number of rows; no value and no session id. The chat passes its request's logger, so
// the line carries the request id.
export function logToolCall(call: ToolCallTrace, logger: Logger = log): void {
  logger.info('tool_call', { module: call.module, tool: call.tool, source: call.source, rows: call.rows });
}

// For the chat service (Sections 7.4 and 8.5): the tool definitions of the session's linked modules,
// answering a call from the session's fresh result set of the same call before they ask the module.
// The chat service calls this once per request, and only while the session has a live link, so the
// first request of a conversation starts here the refresh of the stale facts. It runs in the
// background and the answer never waits for it; one refresh per session runs at a time, and a
// context whose facts are all fresh costs nothing.
export function sessionTools(sid: string, onCall: (call: ToolCallTrace) => void = logToolCall): ReturnType<ModuleRegistry['tools']> {
  const { context } = profile();
  void context.refreshStale(sid);
  return context.tools(sid, { onCall });
}

// For the logout route (Section 8.2, step 6): every link of the session ends, its facts with it, and
// the ModuleLink rows of the links it held are marked unlinked
export async function endSessionProfile(sid: string): Promise<void> {
  const { registry, context } = profile();
  const row = await db()
    .session.findUnique({ where: { id: sid }, select: { userId: true } })
    .catch(() => null);
  await endSessionLinks({ modules: registry, context, moduleLinks: prismaModuleLinkStore(db()) }, sid, row?.userId ?? null);
}

// For the health route: the number of sessions holding facts, beside the number of links
export function profileContextSize(): number {
  return profile().store.size();
}
