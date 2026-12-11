import { NextResponse, type NextRequest } from 'next/server';
import { NeptunLinkExpiredError } from '@rag/neptun';
import { grantedScopes, type ModuleRegistry, type ProfileContext, type ProfileModule } from '@rag/profile';
import type { AccessClaims } from '../auth/tokens.ts';
import { CSRF_FAILED, DATABASE_UNAVAILABLE, problem, SESSION_REQUIRED } from '../http.ts';
import { openCredentials, sealCredentials } from './credential-crypto.ts';
import type { KeptOutcome, ModuleCredentialStore } from './credentials.ts';
import type { ModuleLinkRecord, ModuleLinkStore } from './links.ts';
import { fieldErrors, storedProgrammeFields } from './fields.ts';
import { NeptunLinkSchema, NeptunValuesSchema, SettingsPatchSchema, type SettingsPatchBody } from './schemas.ts';
import { etagOf, ifMatchVersion, ORIGIN_FIELDS, type OriginField, type ProfileSettings, type SettingsPatch, type SettingsStore } from './settings.ts';
import { factView, settingsView, type ContextView, type LinkResultView, type ModulesView, type OfferedValuesView } from './views.ts';

// The profile routes of architecture.md, Section 3.2, as functions with injected dependencies, so
// that they are tested with the in-memory stores and the simulator. Every mutation checks the CSRF
// token; every failure is a problem detail. The settings are versioned: a PATCH names the version
// it saw in If-Match and a stale one is refused with 412. The Neptun password and one-time code are
// used for the one login request and are never logged or echoed; the password is stored, sealed, only
// when the student keeps the link (Section 8.2, ensureKeptLink below).

export interface ProfileRouteDependencies {
  claims(request: NextRequest): Promise<AccessClaims | null>;
  csrfValid(request: NextRequest): boolean;
  settings: SettingsStore;
  moduleLinks: ModuleLinkStore;
  // The end of the assistant session from its row; null when unknown, revoked or over
  sessionExpiresAt(sid: string): Promise<Date | null>;
  modules: ModuleRegistry;
  context: ProfileContext;
  // The limit of the Neptun link attempts that needs the body (Section 9, D10): each attempt posts
  // a password to Neptun from the server's address. The request proxy limits the attempts per
  // account and per address before the route runs; this check, per Neptun code, runs once the code
  // is read. Null admits the attempt; otherwise the 429 answer. Unlimited when absent (unit tests)
  linkAttempt?: ((attempt: { userId: string; neptunCode: string }) => NextResponse | null) | undefined;
  // The kept credentials of the account (Section 8.2, the kept link) and the key that seals them;
  // without them a link cannot be kept and no session links by itself
  credentials?: ModuleCredentialStore | undefined;
  credentialKey?: Buffer | undefined;
  now?: () => Date;
}

const NO_STORE = { 'cache-control': 'no-store' };

const unauthorised = () => problem(401, 'Unauthorised', SESSION_REQUIRED);
const forbidden = () => problem(403, 'Forbidden', CSRF_FAILED);
const notLinked = () => problem(409, 'Neptun is not linked', 'Link the Neptun account on the profile page first.');
const preconditionRequired = () =>
  problem(428, 'Precondition required', 'Send the version of the settings, the ETag of GET /api/profile, in If-Match; "*" is not accepted.');
const stale = () => problem(412, 'Precondition failed', 'The settings changed since the page was loaded. Reload the page and try again.');

function json(body: unknown, status = 200, headers: Record<string, string> = {}): NextResponse {
  return NextResponse.json(body, { status, headers: { ...NO_STORE, ...headers } });
}

function settingsResponse(settings: ProfileSettings): NextResponse {
  return json(settingsView(settings), 200, { etag: etagOf(settings.version) });
}

type Guarded = { claims: AccessClaims } | { refused: NextResponse };

async function guard(request: NextRequest, deps: ProfileRouteDependencies, mutating: boolean): Promise<Guarded> {
  const claims = await deps.claims(request);
  if (!claims) return { refused: unauthorised() };
  if (mutating && !deps.csrfValid(request)) return { refused: forbidden() };
  return { claims };
}

async function body(request: NextRequest): Promise<unknown> {
  const text = await request.text().catch(() => '');
  if (text.trim() === '') return {};
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

function neptunModule(deps: ProfileRouteDependencies): ProfileModule | null {
  return deps.modules.get('neptun');
}

// An edited value is the student's own: origin manual, no confirmation time. The programme and the
// specialisation are kept as typed and resolved to the known ones (Section 8.5); the specialisation
// is resolved within the programme the row will hold.
export function manualPatch(data: SettingsPatchBody, current?: Pick<ProfileSettings, 'programmeText' | 'specialisationText'>): SettingsPatch {
  const patch: SettingsPatch = {};
  if (data.name !== undefined) patch.name = data.name;
  if (data.programme !== undefined || data.specialisation !== undefined) {
    const programmeText = data.programme !== undefined ? data.programme : (current?.programmeText ?? null);
    const specialisationText = data.specialisation !== undefined ? data.specialisation : (current?.specialisationText ?? null);
    const stored = storedProgrammeFields(programmeText, specialisationText);
    if (data.programme !== undefined) Object.assign(patch, { programme: stored.programme, programmeText: stored.programmeText, programmeOrigin: 'manual', programmeConfirmedAt: null });
    if (data.specialisation !== undefined) {
      Object.assign(patch, { specialisation: stored.specialisation, specialisationText: stored.specialisationText, specialisationOrigin: 'manual', specialisationConfirmedAt: null });
    } else if (data.programme !== undefined) {
      // A new programme may resolve the kept specialisation text differently
      Object.assign(patch, { specialisation: stored.specialisation });
    }
  }
  if (data.semester !== undefined) Object.assign(patch, { semester: data.semester, semesterOrigin: 'manual', semesterConfirmedAt: null });
  if (data.answerLanguage !== undefined) patch.answerLanguage = data.answerLanguage;
  if (data.personalisation !== undefined) patch.personalisation = data.personalisation;
  return patch;
}

// A value the student confirmed from a module: origin neptun with the confirmation time. A value
// Neptun does not give (null) is left alone, so that filling from Neptun never wipes a setting.
export function neptunPatch(offered: OfferedValuesView, fields: readonly OriginField[], at: Date): SettingsPatch {
  const patch: SettingsPatch = {};
  // Neptun's values are text like the student's own, resolved the same way
  const stored = storedProgrammeFields(offered.programme, offered.specialisation);
  if (fields.includes('programme') && offered.programme !== null) Object.assign(patch, { programme: stored.programme, programmeText: stored.programmeText, programmeOrigin: 'neptun', programmeConfirmedAt: at });
  if (fields.includes('specialisation') && offered.specialisation !== null) {
    Object.assign(patch, { specialisation: stored.specialisation, specialisationText: stored.specialisationText, specialisationOrigin: 'neptun', specialisationConfirmedAt: at });
  }
  if (fields.includes('semester') && offered.semester !== null) Object.assign(patch, { semester: offered.semester, semesterOrigin: 'neptun', semesterConfirmedAt: at });
  return patch;
}

// GET /api/profile: the settings with their origins; the version is the ETag
export async function getProfile(request: NextRequest, deps: ProfileRouteDependencies): Promise<NextResponse> {
  const guarded = await guard(request, deps, false);
  if ('refused' in guarded) return guarded.refused;
  return settingsResponse(await deps.settings.getOrCreate(guarded.claims.sub));
}

// PATCH /api/profile: name, programme, specialisation, semester, answer language, personalisation.
// The programme and the specialisation are free text (2 to 120 characters, or null), kept as typed
// and resolved to the known ones; text that names no known programme applies no programme filter.
export async function patchProfile(request: NextRequest, deps: ProfileRouteDependencies): Promise<NextResponse> {
  const guarded = await guard(request, deps, true);
  if ('refused' in guarded) return guarded.refused;
  const expected = ifMatchVersion(request.headers.get('if-match'));
  if (expected === null) return preconditionRequired();

  const parsed = SettingsPatchSchema.safeParse(await body(request));
  if (!parsed.success) {
    const errors = Object.entries(fieldErrors(parsed.error)).filter(([field]) => field !== '');
    if (errors.length > 0) return problem(400, 'Bad request', errors.map(([, message]) => message).join(' '));
    return problem(
      400,
      'Bad request',
      "Send at least one of name, programme (text of 2 to 120 characters, or null), specialisation (text of 2 to 120 characters, or null), semester (1 to 14 or null), answerLanguage (hu or en) and personalisation (true or false)."
    );
  }

  const now = (deps.now ?? (() => new Date()))();
  const current = await deps.settings.getOrCreate(guarded.claims.sub);
  const updated = await deps.settings.update(guarded.claims.sub, expected, manualPatch(parsed.data, current), now);
  return updated ? settingsResponse(updated) : stale();
}

// GET /api/profile/neptun-values: the values the linked Neptun module offers, for the page to show
export async function getNeptunValues(request: NextRequest, deps: ProfileRouteDependencies): Promise<NextResponse> {
  const guarded = await guard(request, deps, false);
  if ('refused' in guarded) return guarded.refused;
  const offered = await offeredValues(deps, guarded.claims.sid);
  return offered ? json(offered) : notLinked();
}

async function offeredValues(deps: ProfileRouteDependencies, sid: string): Promise<OfferedValuesView | null> {
  const module = neptunModule(deps);
  if (!module) return null;
  try {
    return await module.settings(sid);
  } catch (error) {
    if (error instanceof NeptunLinkExpiredError) return null;
    throw error;
  }
}

// POST /api/profile/neptun-values: applies the offered values the student confirmed, origin neptun
export async function postNeptunValues(request: NextRequest, deps: ProfileRouteDependencies): Promise<NextResponse> {
  const guarded = await guard(request, deps, true);
  if ('refused' in guarded) return guarded.refused;
  const expected = ifMatchVersion(request.headers.get('if-match'));
  if (expected === null) return preconditionRequired();

  const parsed = NeptunValuesSchema.safeParse(await body(request));
  if (!parsed.success) return problem(400, 'Bad request', 'fields, when given, lists one or more of programme, specialisation and semester.');

  const offered = await offeredValues(deps, guarded.claims.sid);
  if (!offered) return notLinked();
  const fields = parsed.data.fields ?? ORIGIN_FIELDS;
  const now = (deps.now ?? (() => new Date()))();
  // The row exists before the update, as for a PATCH: created with the defaults at the first visit
  await deps.settings.getOrCreate(guarded.claims.sub);
  const updated = await deps.settings.update(guarded.claims.sub, expected, neptunPatch(offered, fields, now), now);
  return updated ? settingsResponse(updated) : stale();
}

// GET /api/profile/context: what the assistant knows now, with source and time
export async function getContext(request: NextRequest, deps: ProfileRouteDependencies): Promise<NextResponse> {
  const guarded = await guard(request, deps, false);
  if ('refused' in guarded) return guarded.refused;
  return json(contextView(deps, guarded.claims.sid));
}

function contextView(deps: ProfileRouteDependencies, sid: string): ContextView {
  const now = (deps.now ?? (() => new Date()))();
  return { facts: deps.context.facts(sid).map(fact => factView(fact, now)) };
}

// DELETE /api/profile/context: forgets the session's facts
export async function deleteContext(request: NextRequest, deps: ProfileRouteDependencies): Promise<NextResponse> {
  const guarded = await guard(request, deps, true);
  if ('refused' in guarded) return guarded.refused;
  deps.context.clear(guarded.claims.sid);
  return new NextResponse(null, { status: 204, headers: NO_STORE });
}

// GET /api/profile/modules: every module with its status and scopes, and the link state of a linked one
export async function getModules(request: NextRequest, deps: ProfileRouteDependencies): Promise<NextResponse> {
  const guarded = await guard(request, deps, false);
  if ('refused' in guarded) return guarded.refused;
  // A session without a link is linked from the account's kept credentials first, so that the page
  // shows the link it will have (Section 8.2, the kept link)
  await ensureKeptLink(deps, guarded.claims);
  // A row still active whose link no session of the account holds any more is marked expired here
  const rows = await expireEndedLinks(deps, guarded.claims.sub);
  const kept = deps.credentials ? await deps.credentials.get(guarded.claims.sub, 'neptun').catch(() => null) : null;
  const view: ModulesView = {
    modules: deps.modules.list().map(module => {
      const row = rows.find(candidate => candidate.module === module.id);
      const live = module.linked(guarded.claims.sid);
      return {
        id: module.id,
        name: module.name,
        status: module.status,
        linkMethod: module.linkMethod,
        scopes: [...module.scopes],
        link: row
          ? {
              // A row that says active while this session holds no link: the link ended with its
              // session or a restart, or another session made it
              status: row.status === 'active' && !live ? 'expired' : row.status,
              scopes: live ? [...live.scopes] : row.scopes,
              linkedAt: row.linkedAt.toISOString(),
              lastRefreshedAt: row.lastRefreshedAt?.toISOString() ?? null,
              expiresAt: row.expiresAt?.toISOString() ?? null,
              live: live !== null
            }
          : null,
        kept:
          module.id === 'neptun' && kept
            ? { since: kept.savedAt.toISOString(), valid: kept.sealed !== null, lastOutcome: kept.lastOutcome, lastOutcomeAt: kept.lastOutcomeAt?.toISOString() ?? null }
            : null
      };
    })
  };
  return json(view);
}

// After a link or a refusal with the kept credentials, further attempts wait this long
const KEPT_RETRY_MS = 5 * 60_000;
// One attempt per session at a time: the chat, the profile page and the login may ask together
const keptAttempts = new Map<string, Promise<KeptLinkResult>>();
// When each session last signed in from the kept credentials. A link that Neptun ends soon after
// (an answer it treats as expired) is not signed in again within five minutes, so that a fault on
// its side does not turn every request into a password login
// (kept per credential store: one in the running application)
const keptLinkedAtByStore = new WeakMap<object, Map<string, number>>();

export type KeptLinkResult = 'live' | 'none' | KeptOutcome;

// The kept link (Section 8.2): a session that holds no link of the module is linked from the
// account's kept credentials, as the student's own link would be, with the scopes kept with them.
// Neptun's refusal drops the sealed credentials, so that no later session retries a password that is
// no longer valid; a one-time code or a captcha demand cannot be answered here and is recorded, and
// the attempt is not repeated within five minutes. The password leaves the sealed text for the one
// login request and nothing else.
export async function ensureKeptLink(deps: ProfileRouteDependencies, claims: Pick<AccessClaims, 'sub' | 'sid'>): Promise<KeptLinkResult> {
  const module = neptunModule(deps);
  if (!module || !deps.credentials || !deps.credentialKey) return 'none';
  if (module.linked(claims.sid)) return 'live';
  const pending = keptAttempts.get(claims.sid);
  if (pending) return pending;
  const { credentials, credentialKey } = deps;
  let keptLinkedAt = keptLinkedAtByStore.get(credentials);
  if (!keptLinkedAt) keptLinkedAtByStore.set(credentials, (keptLinkedAt = new Map()));
  const now = (deps.now ?? (() => new Date()))();
  const attempt = (async (): Promise<KeptLinkResult> => {
    try {
      const record = await credentials.get(claims.sub, 'neptun');
      if (!record?.sealed) return 'none';
      if (record.lastOutcome && record.lastOutcome !== 'linked' && record.lastOutcomeAt && now.getTime() - record.lastOutcomeAt.getTime() < KEPT_RETRY_MS) return record.lastOutcome;
      const linkedAt = keptLinkedAt.get(claims.sid);
      if (linkedAt !== undefined && now.getTime() - linkedAt < KEPT_RETRY_MS) return 'failed';
      const kept = openCredentials(credentialKey, record.sealed);
      if (!kept) {
        await credentials.outcome(claims.sub, 'neptun', 'failed', now, true);
        return 'failed';
      }
      const sessionExpiresAt = await deps.sessionExpiresAt(claims.sid);
      if (!sessionExpiresAt) return 'none';
      const outcome = await module.link({
        sid: claims.sid,
        credentials: { method: 'password', username: kept.neptunCode, password: kept.password },
        scopes: kept.scopes.length > 0 ? kept.scopes : undefined,
        sessionExpiresAt,
        userId: claims.sub
      });
      if (outcome.status === 'linked') {
        await deps.moduleLinks.upsert(claims.sub, { module: 'neptun', status: 'active', scopes: [...outcome.scopes], linkedAt: now, lastRefreshedAt: now, expiresAt: outcome.expiresAt });
        await credentials.outcome(claims.sub, 'neptun', 'linked', now, false);
        keptLinkedAt.set(claims.sid, now.getTime());
        // The map holds recent sign-ins only
        for (const [sid, at] of keptLinkedAt) if (now.getTime() - at >= KEPT_RETRY_MS) keptLinkedAt.delete(sid);
        // The facts are read in the background: the answer that asked for the link never waits for
        // them (Section 8.5), and its tools read Neptun directly meanwhile
        void deps.context.fill(claims.sid, module, { expiresAt: sessionExpiresAt }).catch(() => []);
        return 'linked';
      }
      if (outcome.status === 'unavailable') return 'none';
      await credentials.outcome(claims.sub, 'neptun', outcome.status, now, outcome.status === 'refused');
      return outcome.status;
    } catch {
      // Neptun down, an error page or a timeout: recorded like a refusal without forgetting the
      // credentials, so that the next attempt waits five minutes instead of every request trying again
      await credentials.outcome(claims.sub, 'neptun', 'failed', now, false).catch(() => undefined);
      return 'failed';
    } finally {
      keptAttempts.delete(claims.sid);
    }
  })();
  keptAttempts.set(claims.sid, attempt);
  return attempt;
}

// POST /api/profile/modules/neptun/link: the Neptun code and password (and the one-time code after
// a 202) for one login request; 200 linked, 202 two-factor required, 409 captcha, 401 refused
export async function postNeptunLink(request: NextRequest, deps: ProfileRouteDependencies): Promise<NextResponse> {
  const guarded = await guard(request, deps, true);
  if ('refused' in guarded) return guarded.refused;
  const { sub, sid } = guarded.claims;

  const parsed = NeptunLinkSchema.safeParse(await body(request));
  if (!parsed.success) return problem(400, 'Bad request', 'Send the Neptun code and the password; the one-time code, when asked for, has six digits.');
  const module = neptunModule(deps);
  if (!module) return problem(503, 'Neptun not available', 'No Neptun module is registered.');
  if (parsed.data.scopes && grantedScopes(module, parsed.data.scopes).length === 0) {
    return problem(400, 'Bad request', `Neptun provides none of the requested scopes; choose from ${module.scopes.join(', ')}.`);
  }
  // A kept link signs in again by itself, which a one-time code cannot do (Section 8.2)
  if (parsed.data.keep && parsed.data.oneTimeCode) return problem(400, 'Kept link not possible', 'A kept link needs a Neptun account that logs in without a one-time code.');
  if (parsed.data.keep && (!deps.credentials || !deps.credentialKey)) return problem(503, 'Kept link not available', 'The server keeps no credentials in this configuration.');
  // Every attempt that would reach Neptun with a password counts, before the password is sent
  const limited = deps.linkAttempt?.({ userId: sub, neptunCode: parsed.data.neptunCode });
  if (limited) return limited;

  const sessionExpiresAt = await deps.sessionExpiresAt(sid);
  if (!sessionExpiresAt) return unauthorised();

  const outcome = await module.link({
    sid,
    credentials: { method: 'password', username: parsed.data.neptunCode, password: parsed.data.password, oneTimeCode: parsed.data.oneTimeCode },
    scopes: parsed.data.scopes,
    sessionExpiresAt,
    userId: sub
  });
  switch (outcome.status) {
    case 'two_factor_required':
      return json({ status: 'two_factor_required' } satisfies LinkResultView, 202);
    case 'captcha_required':
      return problem(409, 'Captcha required', 'Neptun asks for a captcha. Log in once on the Neptun website in your browser, then link the account here again.');
    case 'refused':
      return problem(401, 'Neptun refused the login', 'The Neptun code, the password or the one-time code was not accepted.');
    case 'unavailable':
      return problem(503, 'Neptun not available', 'The Neptun adapter is not available in this configuration.');
    case 'linked':
      break;
  }

  const now = (deps.now ?? (() => new Date()))();
  await deps.moduleLinks.upsert(sub, {
    module: 'neptun',
    status: 'active',
    scopes: [...outcome.scopes],
    linkedAt: now,
    lastRefreshedAt: now,
    expiresAt: outcome.expiresAt
  });
  // The credentials that linked are kept sealed under the account, with the scopes granted now
  if (parsed.data.keep && deps.credentials && deps.credentialKey) {
    await deps.credentials.put(sub, 'neptun', sealCredentials(deps.credentialKey, { neptunCode: parsed.data.neptunCode, password: parsed.data.password, scopes: [...outcome.scopes] }), now);
  }
  const facts = await deps.context.fill(sid, module, { expiresAt: sessionExpiresAt }).catch(() => []);
  const view: LinkResultView = {
    status: 'linked',
    scopes: [...outcome.scopes],
    linkedAt: now.toISOString(),
    expiresAt: outcome.expiresAt.toISOString(),
    facts: facts.map(fact => factView(fact, now)),
    kept: parsed.data.keep === true
  };
  return json(view);
}

// POST /api/profile/modules/neptun/refresh: reads the facts of the granted scopes again
export async function postNeptunRefresh(request: NextRequest, deps: ProfileRouteDependencies): Promise<NextResponse> {
  const guarded = await guard(request, deps, true);
  if ('refused' in guarded) return guarded.refused;
  const { sub, sid } = guarded.claims;
  const module = neptunModule(deps);
  if (!module) return notLinked();
  if (!module.linked(sid)) {
    // No live link in this session: a token that died idle, a restart, or no link at all
    await linkEnded(deps, sub, sid);
    return notLinked();
  }

  const now = (deps.now ?? (() => new Date()))();
  try {
    await deps.context.fill(sid, module);
  } catch (error) {
    if (!(error instanceof NeptunLinkExpiredError)) throw error;
    await linkEnded(deps, sub, sid);
    return problem(409, 'Neptun link expired', 'The Neptun link has expired. Link the account again on the profile page.');
  }
  await deps.moduleLinks.update(sub, 'neptun', { lastRefreshedAt: now });
  return json(contextView(deps, sid));
}

// The facts end with the link, and a row that still says active becomes expired
async function linkEnded(deps: ProfileRouteDependencies, sub: string, sid: string): Promise<void> {
  deps.context.clear(sid);
  await expireEndedLinks(deps, sub);
}

type LinkRowDependencies = Pick<ProfileRouteDependencies, 'modules' | 'moduleLinks'>;

// The ModuleLink rows of an account (Sections 4.2 and 8.2): a row that says active while no session
// of the account holds the module's link in this process is written as expired. The link ended
// with its token (a renewal Neptun refused), with the assistant session, or with a restart of the
// application, which loses every link. The rows are returned as they are now.
export async function expireEndedLinks(deps: LinkRowDependencies, userId: string): Promise<ModuleLinkRecord[]> {
  const rows = await deps.moduleLinks.list(userId);
  for (const row of rows) {
    if (row.status !== 'active' || deps.modules.get(row.module)?.linkedFor(userId)) continue;
    if (await deps.moduleLinks.expire(userId, row.module, row.linkedAt)) row.status = 'expired';
  }
  return rows;
}

// The sweep of every account's rows, run by the process at start and then at an interval, so that
// a link that ended while nobody looked (the session ran out, the token was not renewed, the
// application restarted) is not left active. Returns the number of rows marked expired.
export async function sweepModuleLinks(deps: LinkRowDependencies): Promise<number> {
  let expired = 0;
  for (const row of await deps.moduleLinks.listActive()) {
    if (deps.modules.get(row.module)?.linkedFor(row.userId)) continue;
    if (await deps.moduleLinks.expire(row.userId, row.module, row.linkedAt)) expired += 1;
  }
  return expired;
}

// DELETE /api/profile/modules/neptun/link: logout through the port, the link and the facts gone.
// The facts and the ModuleLink row are cleared whatever the port does; a failed Neptun logout is
// then reported as a problem detail, since the session there may live on until it times out.
export async function deleteNeptunLink(request: NextRequest, deps: ProfileRouteDependencies): Promise<NextResponse> {
  const guarded = await guard(request, deps, true);
  if ('refused' in guarded) return guarded.refused;
  const { sub, sid } = guarded.claims;
  const module = neptunModule(deps);
  // Unlinking ends the kept link as well: the sealed credentials are forgotten first, so that no
  // request links the session again from them
  await deps.credentials?.delete(sub, 'neptun').catch(() => undefined);
  let portFailed = false;
  try {
    if (module) await module.unlink(sid);
  } catch {
    portFailed = true;
  }
  deps.context.clear(sid);
  try {
    // A link that another session of the account still holds keeps its row active
    if (!module?.linkedFor(sub)) await deps.moduleLinks.update(sub, 'neptun', { status: 'unlinked' });
  } catch {
    return problem(
      503,
      'Link state not saved',
      'The link is removed here and its facts are forgotten, but its state could not be saved. Reload the profile page.'
    );
  }
  if (portFailed) {
    return problem(
      502,
      'Neptun logout failed',
      'The link is removed here and its facts are forgotten, but Neptun did not confirm the logout; its session ends when Neptun times it out.'
    );
  }
  return new NextResponse(null, { status: 204, headers: NO_STORE });
}

// At logout (Section 8.2, step 6): every link of the session ends, its facts are cleared and the
// ModuleLink row of each module the session held is marked unlinked, whatever the ports do. A row
// of a link that had already ended (its token was not renewed, or a restart lost it) is marked
// expired. A row whose link another session of the account still holds is left active.
export async function endSessionLinks(deps: Pick<ProfileRouteDependencies, 'modules' | 'context' | 'moduleLinks'>, sid: string, userId: string | null): Promise<void> {
  const held = deps.modules.linked(sid).map(module => module.id);
  try {
    await deps.modules.unlinkAll(sid);
  } catch {
    // The links are gone from the process either way; the remote sessions time out
  } finally {
    deps.context.clear(sid);
    if (userId) {
      for (const module of held) {
        if (deps.modules.get(module)?.linkedFor(userId)) continue;
        await deps.moduleLinks.update(userId, module, { status: 'unlinked' }).catch(() => undefined);
      }
      await expireEndedLinks(deps, userId).catch(() => undefined);
    }
  }
}
