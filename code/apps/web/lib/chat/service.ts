import type { NextRequest } from 'next/server';
import { answer, type AnswerRecord } from '@rag/generation';
import { createGenerator, type Generator } from '@rag/models';
import { linkSecrets } from '@rag/neptun';
import { generatorConfigProblem, isGeneratorConfigured, loadGeneratorConfig, readProjectEnv } from '@rag/shared';
import { authConfig } from '../config.ts';
import { db } from '../db.ts';
import { log, type Logger } from '../log.ts';
import { neptun } from '../neptun.ts';
import { ensureKeptSessionLink, logToolCall, sessionProfileBlock, sessionTools } from '../profile/server.ts';
import { ACCESS_COOKIE, CSRF_COOKIE } from '../auth/cookies.ts';
import { checkCsrf, CSRF_HEADER, requestHost } from '../auth/csrf.ts';
import { verifyAccessToken, type AccessClaims } from '../auth/tokens.ts';
import { todayInBudapest } from './date.ts';
import type { ConversationRouteDependencies } from './conversation-handlers.ts';
import { prismaConversationStore } from './conversations.ts';
import type { ChatRouteDependencies, PreparedAnswer } from './handler.ts';
import { chatRetrievalOptions, retrievalService } from './retrieval.ts';
import { sessionTexts } from './session-texts.ts';

// The production wiring of POST /api/chat and of the conversation and feedback routes: the session
// from the access cookie, the generator from configuration, retrieval from the active
// configuration, the student's settings, the Neptun tools while the session has a live link, the
// conversation store on the database and the session store of personal answer texts.
// Configuration is read at request time, never at build time.

let generatorCache: { key: string; generator: Generator } | undefined;

// Null while GENERATOR_MODEL is empty; a configuration that names a model but cannot build it throws
// with the name of the variable to fix, which the chat route writes to the server log only
export function configuredGenerator(env = readProjectEnv()): Generator | null {
  if (!isGeneratorConfigured(env)) return null;
  const problem = generatorConfigProblem(env);
  if (problem) throw new Error(problem);
  const config = loadGeneratorConfig(env);
  const key = JSON.stringify(config);
  if (generatorCache?.key !== key) generatorCache = { key, generator: createGenerator(config) };
  return generatorCache.generator;
}

// The date of the question in the university's time zone
export { todayInBudapest } from './date.ts';

// A structured log line without personal data: no question, no answer text, no tool values; it
// carries the request id when the route's logger is given
export function logRecord(record: AnswerRecord, logger: Logger = log): void {
  logger.info('answer', {
    messageId: record.messageId,
    branch: record.branch,
    outcome: record.outcome,
    replaced: record.replaced,
    review: record.review,
    tools: record.toolsCalled,
    gate: record.gate && { passed: record.gate.passed, scale: record.gate.scale, score: record.gate.score },
    cited: record.cited.length,
    invalidCitations: record.invalidCitations.length,
    provider: record.provider,
    model: record.model,
    error: record.errorCode,
    firstTokenMs: record.timings?.firstTokenMs ?? null,
    totalMs: record.timings?.totalMs ?? null
  });
}

// The current versions of the selected sources that are served (Section 6.1): an optional
// restriction becomes the document-version filter that the BM25 and the dense branch both apply
export async function selectedVersionIds(sourceIds: readonly string[]): Promise<string[]> {
  const documents = await db().document.findMany({
    where: { id: { in: [...sourceIds] }, status: { in: ['active', 'missing'] }, currentVersionId: { not: null } },
    select: { currentVersionId: true }
  });
  return documents.flatMap(document => (document.currentVersionId ? [document.currentVersionId] : []));
}

// The generator for the cross-lingual query; none when it is not configured or cannot be built (the
// route has already refused the request then)
function translationGenerator(env: ReturnType<typeof readProjectEnv>): Generator | null {
  try {
    return configuredGenerator(env);
  } catch {
    return null;
  }
}

async function prepare(claims: AccessClaims, selection?: { sourceIds?: readonly string[] | undefined }, context: { log?: Logger } = {}): Promise<PreparedAnswer> {
  const env = readProjectEnv();
  const logger = context.log ?? log;
  // The chat's own retrieval addition, the cross-lingual query, uses the generator (Section 6.1)
  const retrieval = await retrievalService(db(), env, { ...chatRetrievalOptions(), generator: translationGenerator(env) });
  if (!retrieval.ready) return retrieval;

  const profile = await db().studentProfile.findUnique({ where: { userId: claims.sub } });
  const { port, links } = neptun();
  // A session without a link is linked from the account's kept credentials (Section 8.2)
  await ensureKeptSessionLink({ sub: claims.sub, sid: claims.sid });
  // The link is renewed here when it is close to expiry, so the tools of this answer find it live
  const link = port ? await links.fresh(claims.sid, port) : null;
  const settings = { programme: profile?.programme ?? null, specialisation: profile?.specialisation ?? null, semester: profile?.semester ?? null };
  // The tools of the session's linked modules, limited to the scopes the student granted (Section 8.5);
  // each call is logged with the request id
  const tools = link ? sessionTools(claims.sid, call => logToolCall(call, logger)) : {};
  // With personalisation off nothing of the profile shapes the answer, the programme filter included
  const personalised = profile?.personalisation === true;

  return {
    ready: true,
    request: {
      date: todayInBudapest(),
      filters: {
        ...(personalised && profile?.programme && { programme: profile.programme }),
        // An empty list when none of the given sources is served: nothing qualifies, never everything
        ...(selection?.sourceIds && { documentVersionIds: await selectedVersionIds(selection.sourceIds) })
      },
      fallbackLanguage: profile?.answerLanguage ?? 'hu',
      // With personalisation on, the settings and the session's current term form the profile block
      profile: personalised ? await sessionProfileBlock(claims.sid, settings) : null
    },
    deps: {
      retrieve: retrieval.retrieve,
      thresholds: retrieval.thresholds,
      ...(Object.keys(tools).length > 0 && { tools }),
      // The payload refusal applies while a link exists, whatever scopes were granted (Sections 7.7 and 9)
      ...(link && { secrets: () => linkSecrets(links.get(claims.sid)) }),
      onComplete: record => logRecord(record, logger)
    }
  };
}

// The end of the session row of the `sid`; null once it is revoked or unknown (Section 4.2)
async function sessionExpiresAt(sid: string): Promise<Date | null> {
  const row = await db().session.findUnique({ where: { id: sid }, select: { expiresAt: true, revokedAt: true } });
  return row && !row.revokedAt ? row.expiresAt : null;
}

const claims = (request: NextRequest) => verifyAccessToken(request.cookies.get(ACCESS_COOKIE)?.value, authConfig().secret);

const csrfValid = (request: NextRequest) =>
  checkCsrf({
    cookie: request.cookies.get(CSRF_COOKIE)?.value,
    submitted: request.headers.get(CSRF_HEADER),
    origin: request.headers.get('origin'),
    host: requestHost(request.headers)
  });

// A deleted conversation takes the personal answer texts of its messages out of the session store
const conversations = prismaConversationStore(db, { onDeleted: messageIds => sessionTexts().forget(messageIds) });

export const chatRouteDependencies: ChatRouteDependencies = {
  claims,
  csrfValid,
  generator: () => configuredGenerator(),
  prepare,
  answer,
  conversations,
  sessionTexts: sessionTexts(),
  sessionExpiresAt
};

export const conversationRouteDependencies: ConversationRouteDependencies = {
  claims,
  csrfValid,
  conversations,
  sessionTexts: sessionTexts()
};
