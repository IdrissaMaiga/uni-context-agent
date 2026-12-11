import {
  buildOpenApiDocument,
  ContextRequestSchema,
  DOCUMENTS_ALIAS_DEPRECATED_AT,
  DOCUMENTS_ALIAS_SUNSET_AT,
  DocumentsRequestSchema,
  renderContextMarkdown,
  renderDocumentMarkdown,
  renderDocumentsMarkdown,
  renderSourceMarkdown,
  renderSourcesMarkdown,
  renderTagsMarkdown,
  SourcesRequestSchema,
  type ContextResponse
} from '@rag/shared';
import { createLogger } from '../log.ts';
import { clientIp, createRateLimiter, rateLimitHeaders, type RateLimiter, type RateWindow } from '../rate-limit.ts';
import { createGenerationCache, type GenerationCache } from './cache.ts';
import { deprecationHeaders, type Deprecation } from './config.ts';
import { createPublicCore, type Outcome, type PublicCore } from './core.ts';
import { chooseFormat, CORS_HEADERS, finish, jsonParts, markdownParts, problemParts, queryObject, type AnswerParts } from './http.ts';
import { renderLlmsTxt } from './llms.ts';
import { handleMcpPost } from './mcp.ts';
import type { PublicCatalogue, PublicRetriever } from './types.ts';

// The public API for AI models as request handlers (architecture.md, Section 6.6). Every request
// is first counted against the limits of its IP address; every answer carries X-Request-Id, the
// limit header fields and the CORS fields; every error is a problem detail. The route files of
// app/ only hand their request to these handlers, and the tests call them with the seams of
// types.ts filled by fakes.
//
// The catalogue is /api/v1/sources. The first catalogue path, /api/v1/documents, stays as an alias
// in its first shape and announces its end on every answer (Section 6.6): Deprecation (RFC 9745)
// since 19 October 2026, Sunset (RFC 8594) after 5 February 2027, and Link to its successor.

// The header fields of the deprecated alias; the Link names the successor and, when configured,
// the page that explains the change
export function documentsAliasHeaders(baseUrl: string, successorPath: string, link: string | null = null): Record<string, string> {
  const base = baseUrl.replace(/\/$/u, '');
  const links = [`<${base}${successorPath}>; rel="successor-version"`, ...(link ? [`<${link}>; rel="deprecation"; type="text/html"`] : [])];
  return {
    Deprecation: `@${Math.floor(DOCUMENTS_ALIAS_DEPRECATED_AT.getTime() / 1000)}`,
    Sunset: DOCUMENTS_ALIAS_SUNSET_AT.toUTCString(),
    Link: links.join(', ')
  };
}

// The announcement of the whole version and that of an alias together: the alias's own dates
// apply to it, and the Link values of both are kept
function mergeAnnouncements(version: Record<string, string>, alias: Record<string, string>): Record<string, string> {
  const merged = { ...version, ...alias };
  if (version.Link && alias.Link) merged.Link = `${alias.Link}, ${version.Link}`;
  return merged;
}

export interface PublicLogRecord {
  requestId: string;
  resource: string;
  status: number;
  latencyMs: number;
  cache?: 'hit' | 'miss' | undefined;
  // The context only: length and language of the question and the evidence decision, never its text
  length?: number | undefined;
  language?: string | undefined;
  evidence?: boolean | undefined;
}

export interface PublicApiDependencies {
  retriever: PublicRetriever;
  catalogue: PublicCatalogue;
  baseUrl: string;
  perIp: readonly RateWindow[];
  dailyModelCalls: number;
  // The announced end of this version, if any (PUBLIC_API_DEPRECATION and PUBLIC_API_SUNSET)
  deprecation?: Deprecation | null;
  now?: () => Date;
  requestId?: () => string;
  log?: (record: PublicLogRecord) => void;
}

export interface PublicApi {
  core: PublicCore;
  limiter: RateLimiter;
  modelCalls: RateLimiter;
  cache: GenerationCache<ContextResponse>;
  context(request: Request): Promise<Response>;
  sources(request: Request): Promise<Response>;
  source(request: Request, id: string): Promise<Response>;
  // The deprecated alias of sources and source in the first shape, with Deprecation, Sunset and Link
  documents(request: Request): Promise<Response>;
  document(request: Request, id: string): Promise<Response>;
  tags(request: Request): Promise<Response>;
  llms(request: Request): Promise<Response>;
  openapi(request: Request): Promise<Response>;
  mcp(request: Request): Promise<Response>;
  mcpNotAllowed(request: Request): Promise<Response>;
  // A path under /api/v1/ that names no resource: a not-found problem
  notFound(request: Request): Promise<Response>;
  // A method a resource does not take: a method-not-allowed problem with Allow
  methodNotAllowed(request: Request, allow: string): Promise<Response>;
}

// One line per request through the shared logger, with the request id of the answer
const defaultLog = ({ requestId, ...record }: PublicLogRecord) => createLogger({ requestId }).info('public_api', record);

// A failure of a resource: the error's name and message only, never its stack
function logError(requestId: string, resource: string, error: unknown) {
  createLogger({ requestId }).error('public_api_error', { resource, error });
}

export function createPublicApi(deps: PublicApiDependencies): PublicApi {
  const now = deps.now ?? (() => new Date());
  const nowMs = () => now().getTime();
  const requestId = deps.requestId ?? (() => crypto.randomUUID());
  const log = deps.log ?? defaultLog;
  const announced = deprecationHeaders(deps.deprecation ?? null);
  const limiter = createRateLimiter({ windows: deps.perIp, now: nowMs });
  const modelCalls = createRateLimiter({ windows: [{ name: 'day', limit: deps.dailyModelCalls, windowSeconds: 86_400 }], now: nowMs });
  const cache = createGenerationCache<ContextResponse>({ now: nowMs });
  const core = createPublicCore({ retriever: deps.retriever, catalogue: deps.catalogue, modelCalls, cache, now });

  type Handled = { parts: AnswerParts; record?: Partial<PublicLogRecord>; raw?: Response };

  async function run(resource: string, request: Request, handle: (id: string) => Promise<Handled>, alias: Record<string, string> | null = null): Promise<Response> {
    const started = performance.now();
    const id = requestId();
    const decision = limiter.check(clientIp(request.headers));
    const limitHeaders = { ...rateLimitHeaders(decision), ...(alias ? mergeAnnouncements(announced, alias) : announced) };
    let handled: Handled;
    if (!decision.allowed) {
      handled = {
        parts: problemParts(deps.baseUrl, id, 'rate-limited', 'The request limit of this IP address is reached.', { retryAfterSeconds: decision.retryAfterSeconds })
      };
    } else {
      try {
        handled = await handle(id);
      } catch (error) {
        logError(id, resource, error);
        handled = { parts: problemParts(deps.baseUrl, id, 'internal-error', 'The request failed. Retry later.') };
      }
    }
    const response = handled.raw ? withHeaders(handled.raw, id, limitHeaders) : finish(handled.parts, id, limitHeaders);
    log({ requestId: id, resource, status: response.status, latencyMs: Math.round(performance.now() - started), ...handled.record });
    return response;
  }

  // An outcome of the core as an answer in the chosen format
  function answer<T>(id: string, request: Request, outcome: Outcome<T>, markdown: (value: T) => string): Handled {
    if (!outcome.ok) {
      return {
        parts: problemParts(deps.baseUrl, id, outcome.type, outcome.detail, { ...(outcome.errors && { errors: outcome.errors }), retryAfterSeconds: outcome.retryAfterSeconds })
      };
    }
    const format = chooseFormat(request);
    if (!format.ok) return { parts: problemParts(deps.baseUrl, id, 'invalid-request', format.detail, { errors: [{ path: 'format', message: format.detail }] }) };
    const parts = format.format === 'markdown' ? markdownParts(markdown(outcome.value)) : jsonParts(outcome.value);
    if (outcome.cache) parts.headers = { 'X-Cache': outcome.cache };
    return { parts, record: { cache: outcome.cache, evidence: outcome.evidence, language: outcome.language } };
  }

  // The MCP transport builds its own answer; the common header fields are added to it
  function withHeaders(raw: Response, id: string, limitHeaders: Record<string, string>): Response {
    const headers = new Headers(raw.headers);
    for (const [name, value] of Object.entries({ ...CORS_HEADERS, ...limitHeaders, 'X-Request-Id': id, 'X-Robots-Tag': 'noindex' })) headers.set(name, value);
    if (!headers.has('Cache-Control')) headers.set('Cache-Control', 'no-store');
    return new Response(raw.body, { status: raw.status, statusText: raw.statusText, headers });
  }

  const params = (request: Request) => new URL(request.url).searchParams;

  return {
    core,
    limiter,
    modelCalls,
    cache,
    context: request =>
      run('context', request, async id => {
        const input = queryObject(params(request), Object.keys(ContextRequestSchema.shape));
        const handled = answer(id, request, await core.context(input), renderContextMarkdown);
        handled.record = { ...handled.record, length: typeof input.q === 'string' ? input.q.length : 0 };
        return handled;
      }),
    sources: request => run('sources', request, async id => answer(id, request, await core.sources(queryObject(params(request), Object.keys(SourcesRequestSchema.shape))), renderSourcesMarkdown)),
    source: (request, sourceId) => run('source', request, async id => answer(id, request, await core.source(sourceId), renderSourceMarkdown)),
    documents: request =>
      run(
        'documents',
        request,
        async id => answer(id, request, await core.documents(queryObject(params(request), Object.keys(DocumentsRequestSchema.shape))), renderDocumentsMarkdown),
        documentsAliasHeaders(deps.baseUrl, '/api/v1/sources')
      ),
    document: (request, documentId) =>
      run(
        'document',
        request,
        async id => answer(id, request, await core.document(documentId), renderDocumentMarkdown),
        documentsAliasHeaders(deps.baseUrl, `/api/v1/sources/${encodeURIComponent(documentId)}`)
      ),
    tags: request => run('tags', request, async id => answer(id, request, await core.tags(), renderTagsMarkdown)),
    llms: request =>
      run('llms.txt', request, async () => ({
        parts: {
          status: 200,
          body: renderLlmsTxt(deps.baseUrl, await deps.catalogue.overview(), { perIp: deps.perIp, dailyModelCalls: deps.dailyModelCalls }),
          contentType: 'text/plain; charset=utf-8',
          cacheable: true
        }
      })),
    openapi: request => run('openapi.json', request, async () => ({ parts: { ...jsonParts(buildOpenApiDocument(deps.baseUrl)), negotiated: false } })),
    mcp: request => run('mcp', request, async () => ({ parts: jsonParts(null, false), raw: await handleMcpPost(request, core) })),
    // Stateless: no server-sent event stream to open and no session to end (GET and DELETE)
    mcpNotAllowed: request =>
      run('mcp', request, async id => {
        const parts = problemParts(deps.baseUrl, id, 'method-not-allowed', 'The MCP endpoint is stateless and takes POST requests only.');
        parts.headers = { Allow: 'POST, OPTIONS' };
        return { parts };
      }),
    notFound: request =>
      run('unknown', request, async id => ({
        parts: problemParts(deps.baseUrl, id, 'not-found', `No resource of the public API has the path ${new URL(request.url).pathname}. The resources are listed at /openapi.json.`)
      })),
    methodNotAllowed: (request, allow) =>
      run('method', request, async id => {
        const parts = problemParts(deps.baseUrl, id, 'method-not-allowed', `This resource takes ${allow.replace(/, OPTIONS$/u, '')} requests only.`);
        parts.headers = { Allow: allow };
        return { parts };
      })
  };
}
