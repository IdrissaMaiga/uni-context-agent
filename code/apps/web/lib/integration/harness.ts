import { NextRequest } from 'next/server';
import { answer, REFUSAL_SENTENCE, type AnswerRecord, type ChatEvent, type RetrievedContext } from '@rag/generation';
import { readEventStream } from '@rag/generation/sse';
import type { Generator } from '@rag/models';
import { createLinkStore, createNeptunSimulator, linkSecrets, type LinkStore, type NeptunPort } from '@rag/neptun';
import {
  createContextStore,
  createModuleRegistry,
  createNeptunModule,
  createProfileContext,
  plannedModules,
  promptProfileBlock,
  type ContextStore,
  type ModuleRegistry,
  type ProfileContext
} from '@rag/profile';
import { buildBm25Index, MVP_RETRIEVAL, retrieveContext, type Bm25Index, type ContextChunk, type DenseSearcher, type EvidenceThresholds } from '@rag/retrieval';
import { chunkEmbeddingText, matchesFilters, type ChunkFilterRecord, type DocumentType, type Language, type RetrievalFilters } from '@rag/shared';
import { scriptedModel, type ModelCall, type Reply } from '../../../../packages/generation/src/__fixtures__/models.ts';
import { ACCESS_COOKIE, CSRF_COOKIE, REFRESH_COOKIE } from '../auth/cookies.ts';
import { checkCsrf, CSRF_HEADER, newCsrfToken, requestHost } from '../auth/csrf.ts';
import { memorySessionStore } from '../auth/memory-store.ts';
import { sessionCookies } from '../auth/server.ts';
import { SessionService, type SessionUser } from '../auth/session.ts';
import { verifyAccessToken, type AccessClaims } from '../auth/tokens.ts';
import type { ConversationRouteDependencies } from '../chat/conversation-handlers.ts';
import { CONVERSATION_ID_HEADER, handleChat, type ChatRouteDependencies, type PreparedAnswer } from '../chat/handler.ts';
import { memoryConversationStore } from '../chat/memory-conversations.ts';
import { todayInBudapest } from '../chat/service.ts';
import { createSessionTextStore, type SessionTextStore } from '../chat/session-texts.ts';
import { loadAuthConfig, type AuthConfig } from '../config.ts';
import type { ProfileRouteDependencies } from '../profile/handlers.ts';
import { memoryModuleLinkStore, memorySettingsStore } from '../profile/memory-stores.ts';
import { DEFAULT_SETTINGS } from '../profile/settings.ts';

// The harness of the integration tests (architecture.md, Section 10.5): the route handlers called
// with real requests, the real session service over the in-memory session store, the real
// generation pipeline over a scripted model, the real retrieval module over a small corpus with an
// in-memory BM25 index and a dense searcher with injected vectors, the real Neptun tools over the
// simulator, and the real profile modules. Only the model provider, the network and the database
// are replaced. The wiring mirrors apps/web/lib/chat/service.ts, apps/web/lib/profile/server.ts
// and the logout route, with the stores injected and one clock for every part.

// Wed 14 October 2026, 10:00 in Budapest
export const WEDNESDAY = new Date('2026-10-14T08:00:00Z');
export const TODAY = '2026-10-14';
export const ORIGIN = 'http://localhost:3000';
export const STUDENT: SessionUser = { id: 'u1', email: 'student@example.org', role: 'student' };
export const PROGRAMME = 'MI-BSc';
const SECRET = 'integration-test-secret-of-at-least-32-characters';

export interface Clock {
  now(): Date;
  advance(ms: number): void;
}

export function createClock(start: Date = WEDNESDAY): Clock {
  let time = start.getTime();
  return { now: () => new Date(time), advance: ms => void (time += ms) };
}

export const MINUTE = 60_000;

// ---------------------------------------------------------------------------------------------
// The corpus: a few chunks with their filter records and a topic vector each (Sections 6.1, 6.2)

export interface CorpusChunk extends ContextChunk {
  documentType: DocumentType;
  programmes: string[];
  tags: string[];
  // The injected embedding of the chunk, over four topics
  vector: number[];
}

export const TOPICS = {
  examPeriod: [1, 0, 0, 0],
  classRoom: [0, 1, 0, 0],
  fees: [0, 0, 1, 0],
  none: [0, 0, 0, 0]
} as const;

type Required = Pick<CorpusChunk, 'chunkId' | 'documentId' | 'documentVersionId' | 'title' | 'text' | 'vector'>;

function chunk(fields: Required & Partial<CorpusChunk>): CorpusChunk {
  return {
    url: `https://nik.uni-obuda.hu/${fields.documentId}.pdf`,
    language: 'hu',
    headingPath: [],
    sectionNumber: null,
    page: null,
    validFrom: '2026-09-01',
    validTo: null,
    tokenCount: 60,
    bodyStart: 0,
    bodyEnd: 100,
    translationGroup: null,
    documentType: 'regulation',
    programmes: [],
    tags: [],
    ...fields
  };
}

export const STALE_ROOM = 'BA.0.10';
// The room of the same laboratory in the simulator's timetable (packages/neptun/src/simulator/seed.ts)
export const NEPTUN_ROOM = 'BC.1.14';

export const CORPUS: readonly CorpusChunk[] = [
  chunk({
    chunkId: 'chunk-tvsz-hu',
    documentId: 'doc-tvsz-hu',
    documentVersionId: 'ver-tvsz-hu-2',
    title: 'Tanulmányi és vizsgaszabályzat',
    headingPath: ['Vizsgaidőszak'],
    sectionNumber: '12',
    page: 3,
    text: 'A vizsgaidőszak 2026. december 14-én kezdődik, és öt hétig tart.',
    translationGroup: 'tvsz',
    vector: [...TOPICS.examPeriod]
  }),
  chunk({
    chunkId: 'chunk-tvsz-en',
    documentId: 'doc-tvsz-en',
    documentVersionId: 'ver-tvsz-en-2',
    title: 'Study and Examination Regulations',
    language: 'en',
    headingPath: ['Examination period'],
    sectionNumber: '12',
    page: 3,
    text: 'The examination period starts on 14 December 2026 and lasts five weeks.',
    translationGroup: 'tvsz',
    vector: [...TOPICS.examPeriod]
  }),
  // Last year's academic calendar: still served, but its validity window ended before the question
  chunk({
    chunkId: 'chunk-calendar-old',
    documentId: 'doc-calendar-old',
    documentVersionId: 'ver-calendar-old-1',
    title: 'A tanév rendje 2025/2026',
    documentType: 'calendar',
    headingPath: ['Vizsgaidőszak'],
    validFrom: '2025-09-01',
    validTo: '2026-08-31',
    text: 'A vizsgaidőszak 2025. december 15-én kezdődik, és öt hétig tart.',
    vector: [...TOPICS.examPeriod]
  }),
  // A deliberately stale corpus timetable: the laboratory moved rooms in Neptun (Section 7.2)
  chunk({
    chunkId: 'chunk-timetable',
    documentId: 'doc-timetable',
    documentVersionId: 'ver-timetable-1',
    title: 'Órarend 2026/27/1 (export)',
    documentType: 'timetable',
    text: `Haladó szoftverfejlesztés labor, L3 csoport: szerda 12:00, ${STALE_ROOM}.`,
    vector: [...TOPICS.classRoom]
  }),
  chunk({
    chunkId: 'chunk-fees',
    documentId: 'doc-fees',
    documentVersionId: 'ver-fees-1',
    title: 'Hallgatói térítési és juttatási szabályzat',
    text: 'A szakdolgozat késedelmes leadásának díja 4000 Ft.',
    vector: [...TOPICS.fees]
  }),
  // A chunk of another programme's curriculum, excluded by the programme filter
  chunk({
    chunkId: 'chunk-vi-curriculum',
    documentId: 'doc-vi',
    documentVersionId: 'ver-vi-1',
    title: 'Villamosmérnöki BSc mintatanterv',
    documentType: 'curriculum',
    programmes: ['VI-BSc'],
    text: 'A vizsgaidőszak előtt a villamosmérnöki laborok zárthelyivel zárulnak.',
    vector: [...TOPICS.examPeriod]
  })
];

export function filterRecord(entry: CorpusChunk): ChunkFilterRecord {
  return {
    programmes: entry.programmes,
    documentType: entry.documentType,
    validFrom: entry.validFrom,
    validTo: entry.validTo,
    language: entry.language,
    tags: entry.tags,
    documentVersionId: entry.documentVersionId
  };
}

export function contextChunk(entry: CorpusChunk): ContextChunk {
  const { documentType: _type, programmes: _programmes, tags: _tags, vector: _vector, ...rest } = entry;
  return rest;
}

// The query embedding of the tests: the topic the question is about, or nothing
export function topicVector(text: string): number[] {
  const lower = text.toLowerCase();
  if (/vizsgaid[őo]szak|examination period|exam period/u.test(lower)) return [...TOPICS.examPeriod];
  if (/terem|[óo]r[áa]m|room|class/u.test(lower)) return [...TOPICS.classRoom];
  if (/d[íi]j|fee/u.test(lower)) return [...TOPICS.fees];
  return [...TOPICS.none];
}

export function cosine(x: readonly number[], y: readonly number[]): number {
  let dot = 0;
  let nx = 0;
  let ny = 0;
  for (let i = 0; i < x.length; i++) {
    dot += x[i]! * y[i]!;
    nx += x[i]! ** 2;
    ny += y[i]! ** 2;
  }
  return nx === 0 || ny === 0 ? 0 : dot / Math.sqrt(nx * ny);
}

// A dense searcher over the injected vectors that applies the filters as the SQL of the db
// package does (packages/db/src/dense.ts) and returns the N nearest, as pgvector would
export function denseSearcherOver(corpus: readonly CorpusChunk[]): DenseSearcher {
  return {
    async search(vector, options) {
      return corpus
        .filter(entry => matchesFilters(filterRecord(entry), options.filters))
        .map(entry => ({ chunkId: entry.chunkId, similarity: cosine(vector, entry.vector) }))
        .sort((x, y) => y.similarity - x.similarity || (x.chunkId < y.chunkId ? -1 : x.chunkId > y.chunkId ? 1 : 0))
        .slice(0, options.n);
    }
  };
}

export function bm25IndexOver(corpus: readonly CorpusChunk[], generation = 1): Bm25Index {
  return buildBm25Index(
    corpus.map(entry => ({ chunkId: entry.chunkId, language: entry.language, text: chunkEmbeddingText(entry.headingPath, entry.text), filters: filterRecord(entry) })),
    { chunkConfiguration: 'structure-512-64', generation }
  );
}

export interface ChatRetrieveRequest {
  query: string;
  language: Language;
  filters: RetrievalFilters;
}

export type ChatRetrieve = (request: ChatRetrieveRequest) => Promise<RetrievedContext>;

// The retrieval of the chat over the corpus: the real retrieveContext with the MVP configuration
export function retrievalOver(corpus: readonly CorpusChunk[]) {
  const bm25 = bm25IndexOver(corpus);
  const dense = denseSearcherOver(corpus);
  const byId = new Map(corpus.map(entry => [entry.chunkId, entry]));
  const seen: ChatRetrieveRequest[] = [];
  const results: RetrievedContext[] = [];
  const retrieve: ChatRetrieve = async request => {
    seen.push(request);
    const { context, trace } = await retrieveContext(
      request,
      MVP_RETRIEVAL,
      { bm25, embedQuery: async query => topicVector(query), dense },
      { loadChunks: async ids => ids.flatMap(id => (byId.has(id) ? [contextChunk(byId.get(id)!)] : [])), budget: 3000 }
    );
    results.push({ context, trace });
    return { context, trace };
  };
  return { retrieve, seen, results, bm25, dense };
}

export const THRESHOLDS: EvidenceThresholds = { cosine: 0.8, rerank: null };

// ---------------------------------------------------------------------------------------------
// The scripted model: it stands in for the model's own choice of tools and wording, so the tests
// check the routing, the grounding and the persistence around that choice, not a model

const PERSONAL_ROUTES: ReadonlyArray<[RegExp, 'get_grades' | 'get_timetable' | 'get_exams']> = [
  [/kredit|jegy|grade|credit/iu, 'get_grades'],
  [/terem|órám|room|class/iu, 'get_timetable'],
  [/vizsgáim|my exams/iu, 'get_exams']
];

export function lastUserText(prompt: string): string {
  const matches = [...prompt.matchAll(/"role":"user","content":\[\{"type":"text","text":"((?:[^"\\]|\\.)*)"/gu)];
  const raw = matches.at(-1)?.[1] ?? '';
  return JSON.parse(`"${raw}"`) as string;
}

export function lastToolRows(prompt: string): Array<Record<string, unknown>> {
  const at = prompt.lastIndexOf('"value":{"rows":[');
  if (at < 0) return [];
  const start = at + '"value":'.length;
  // The result ends where its braces balance; a result may carry more than its rows
  let depth = 0;
  let quoted = false;
  for (let i = start; i < prompt.length; i += 1) {
    const char = prompt[i];
    if (quoted) {
      if (char === '\\') i += 1;
      else if (char === '"') quoted = false;
    } else if (char === '"') quoted = true;
    else if (char === '{') depth += 1;
    else if (char === '}') {
      depth -= 1;
      if (depth === 0) return (JSON.parse(prompt.slice(start, i + 1)) as { rows: Array<Record<string, unknown>> }).rows;
    }
  }
  return [];
}

// The number of the first context block whose text holds the needle; null without one
export function blockNumber(system: string, needle: string): number | null {
  for (const match of system.matchAll(/<block number="(\d+)">\n([\s\S]*?)\n<\/block>/gu)) {
    if (match[2]!.includes(needle)) return Number(match[1]);
  }
  return null;
}

export function routingScript(call: ModelCall): Reply {
  const english = call.system.includes('answer in English');
  const refusal = REFUSAL_SENTENCE[english ? 'en' : 'hu'];
  const question = lastUserText(call.prompt);
  const hasToolResult = call.prompt.includes('"role":"tool"');
  const route = PERSONAL_ROUTES.find(([pattern]) => pattern.test(question));
  if (route && call.toolNames.includes(route[1]) && !hasToolResult) return { toolCall: { name: route[1], input: {} } };
  if (hasToolResult) {
    const rows = lastToolRows(call.prompt);
    if (rows.length === 0) return { text: [refusal] };
    if (route?.[1] === 'get_timetable') {
      const lesson = rows.find(row => row.subjectCode === 'NSXHSFHBNF') ?? rows[0]!;
      return { text: [`A Neptun szerint a ${String(lesson.subjectName)} órád ${String(lesson.start)}-kor a ${String(lesson.room)} teremben lesz [Neptun].`] };
    }
    if (route?.[1] === 'get_grades') {
      const credits = rows.filter(row => row.passed === true).reduce((sum, row) => sum + Number(row.credits), 0);
      return { text: [`Eddig ${credits} kreditet teljesítettél [Neptun].`] };
    }
    return { text: [`A Neptun szerint: ${Object.values(rows[0]!).join(', ')} [Neptun].`] };
  }
  const exam = blockNumber(call.system, english ? 'examination period' : 'vizsgaidőszak');
  if (exam !== null) {
    return { text: [english ? `The examination period starts on 14 December 2026 [${exam}].` : `A vizsgaidőszak 2026. december 14-én kezdődik [${exam}].`] };
  }
  const fee = blockNumber(call.system, '4000 Ft');
  if (fee !== null) return { text: ['A késedelmes leadás díja ', `4000 Ft [${fee}].`] };
  return { text: [refusal] };
}

// ---------------------------------------------------------------------------------------------
// The process: the stores, the Neptun module, the profile and the route dependencies

export interface HarnessOptions {
  script?: (call: ModelCall, step: number) => Reply;
  // Wraps the simulator, for a Neptun that fails
  port?: (simulator: NeptunPort) => NeptunPort;
  retrieve?: ChatRetrieve;
  personalisation?: boolean;
}

export interface Harness {
  clock: Clock;
  config: AuthConfig;
  port: NeptunPort;
  links: LinkStore;
  registry: ModuleRegistry;
  contextStore: ContextStore;
  profileContext: ProfileContext;
  sessions: SessionService;
  sessionTexts: SessionTextStore;
  conversations: ReturnType<typeof memoryConversationStore>;
  settings: ReturnType<typeof memorySettingsStore>;
  moduleLinks: ReturnType<typeof memoryModuleLinkStore>;
  calls: ModelCall[];
  records: AnswerRecord[];
  retrieval: { seen: ChatRetrieveRequest[]; results: RetrievedContext[] };
  chatDeps: ChatRouteDependencies;
  profileDeps: ProfileRouteDependencies;
  conversationDeps: ConversationRouteDependencies;
  login(user?: SessionUser): Promise<Browser>;
}

export interface RequestOptions {
  body?: unknown;
  raw?: string;
  ifMatch?: string;
  // False to leave the CSRF header out
  csrf?: boolean;
}

export interface Browser {
  user: SessionUser;
  sid: string;
  request(method: 'GET' | 'POST' | 'PATCH' | 'DELETE', path: string, options?: RequestOptions): NextRequest;
  // Rotates the session, as GET /api/auth/refresh does when the access token has expired
  refresh(): Promise<void>;
  // The sequence of POST /api/auth/logout: the session revoked, the links, the facts and the
  // personal texts of the session dropped
  logout(): Promise<string | null>;
}

export function createHarness(options: HarnessOptions = {}): Harness {
  const clock = createClock();
  const now = clock.now;
  const config = loadAuthConfig({ JWT_SECRET: SECRET }, 'test');

  const simulator = createNeptunSimulator({ now });
  const port = options.port ? options.port(simulator) : simulator;
  const links = createLinkStore({ now });
  const registry = createModuleRegistry([createNeptunModule({ port, links, now }), ...plannedModules()]);
  const contextStore = createContextStore({ now });
  const profileContext = createProfileContext(contextStore, registry);

  const sessionStore = memorySessionStore([STUDENT]);
  const sessions = new SessionService(sessionStore.store, config, now);
  const sessionTexts = createSessionTextStore(now);
  // Stored rows need distinct times for their order; the clock of the store ticks per call
  let tick = 0;
  const conversations = memoryConversationStore(() => new Date(now().getTime() + tick++));
  const settings = memorySettingsStore(now);
  settings.rows.set(STUDENT.id, { userId: STUDENT.id, ...DEFAULT_SETTINGS, programme: PROGRAMME, personalisation: options.personalisation ?? true, updatedAt: now() });
  const moduleLinks = memoryModuleLinkStore();

  const { model, calls } = scriptedModel(options.script ?? routingScript);
  const generator: Generator = { model, description: { backend: 'openrouter', model: 'fake/generator', provider: 'fake-provider' } };
  const retrieval = retrievalOver(CORPUS);
  const retrieve = options.retrieve ?? retrieval.retrieve;
  const records: AnswerRecord[] = [];

  const claims = (request: NextRequest) => verifyAccessToken(request.cookies.get(ACCESS_COOKIE)?.value, config.secret, now());
  const csrfValid = (request: NextRequest) =>
    checkCsrf({
      cookie: request.cookies.get(CSRF_COOKIE)?.value,
      submitted: request.headers.get(CSRF_HEADER),
      origin: request.headers.get('origin'),
      host: requestHost(request.headers)
    });
  const sessionExpiresAt = async (sid: string): Promise<Date | null> => {
    const row = sessionStore.rows.get(sid);
    return row && !row.revokedAt ? row.expiresAt : null;
  };

  // As apps/web/lib/chat/service.ts prepares an answer: the settings, the renewed link, the tools
  // of the session's linked modules over the profile context with the background refresh of its
  // stale facts (sessionTools of lib/profile/server.ts), and the profile block with the session's
  // current term, a stale one served marked without waiting (sessionProfileBlock)
  const prepare = async (access: AccessClaims): Promise<PreparedAnswer> => {
    const row = await settings.store.getOrCreate(access.sub);
    const link = await links.fresh(access.sid, port);
    if (link) void profileContext.refreshStale(access.sid);
    const tools = link ? profileContext.tools(access.sid) : {};
    const values = { programme: row.programme, specialisation: row.specialisation, semester: row.semester };
    return {
      ready: true,
      request: {
        date: todayInBudapest(now()),
        filters: row.programme ? { programme: row.programme } : {},
        fallbackLanguage: row.answerLanguage,
        profile: row.personalisation ? promptProfileBlock(profileContext, access.sid, values, now()).block : null
      },
      deps: {
        retrieve,
        thresholds: THRESHOLDS,
        ...(Object.keys(tools).length > 0 && { tools, secrets: () => linkSecrets(links.get(access.sid)) }),
        onComplete: record => void records.push(record)
      }
    };
  };

  const chatDeps: ChatRouteDependencies = {
    claims,
    csrfValid,
    generator: () => generator,
    prepare,
    answer,
    conversations: conversations.store,
    sessionTexts,
    sessionExpiresAt
  };
  const profileDeps: ProfileRouteDependencies = {
    claims,
    csrfValid,
    settings: settings.store,
    moduleLinks: moduleLinks.store,
    sessionExpiresAt,
    modules: registry,
    context: profileContext,
    now
  };
  const conversationDeps: ConversationRouteDependencies = { claims, csrfValid, conversations: conversations.store, sessionTexts };

  const login = async (user: SessionUser = STUDENT): Promise<Browser> => {
    const session = await sessions.start(user);
    const csrf = newCsrfToken();
    let refreshToken = session.refreshToken;
    const jar = new Map<string, string>([[CSRF_COOKIE, csrf]]);
    const setSession = async (active: { sid: string; user: SessionUser; refreshToken: string; expiresAt: Date }) => {
      for (const spec of await sessionCookies(active, config, now())) jar.set(spec.name, spec.value);
      refreshToken = active.refreshToken;
    };
    await setSession(session);

    const browser: Browser = {
      user,
      sid: session.sid,
      request(method, path, requestOptions = {}) {
        const headers: Record<string, string> = {
          origin: ORIGIN,
          'x-forwarded-host': new URL(ORIGIN).host,
          cookie: [...jar].map(([name, value]) => `${name}=${value}`).join('; ')
        };
        if (requestOptions.csrf !== false) headers[CSRF_HEADER] = csrf;
        if (requestOptions.ifMatch !== undefined) headers['if-match'] = requestOptions.ifMatch;
        const body = requestOptions.raw ?? (requestOptions.body === undefined ? undefined : JSON.stringify(requestOptions.body));
        if (body !== undefined) headers['content-type'] = 'application/json';
        return new NextRequest(`${ORIGIN}${path}`, { method, headers, ...(body !== undefined && { body }) });
      },
      async refresh() {
        const outcome = await sessions.refresh(refreshToken);
        if (outcome.kind !== 'rotated') throw new Error(`the session could not be rotated: ${outcome.kind}`);
        await setSession(outcome.session);
      },
      async logout() {
        const sid = await sessions.end(refreshToken);
        if (sid) {
          await registry.unlinkAll(sid);
          profileContext.clear(sid);
          const link = links.remove(sid);
          if (link) await port.logout(link).catch(() => undefined);
          sessionTexts.clear(sid);
        }
        jar.delete(ACCESS_COOKIE);
        jar.delete(REFRESH_COOKIE);
        return sid;
      }
    };
    return browser;
  };

  return {
    clock,
    config,
    port,
    links,
    registry,
    contextStore,
    profileContext,
    sessions,
    sessionTexts,
    conversations,
    settings,
    moduleLinks,
    calls,
    records,
    retrieval,
    chatDeps,
    profileDeps,
    conversationDeps,
    login
  };
}

// ---------------------------------------------------------------------------------------------
// One exchange over POST /api/chat

export type DoneEvent = Extract<ChatEvent, { type: 'done' }>;

export interface Exchange {
  response: Response;
  conversationId: string;
  events: ChatEvent[];
  done: DoneEvent | undefined;
  // The streamed text, before any replacement
  text: string;
  record: AnswerRecord | undefined;
}

export const textOf = (events: readonly ChatEvent[]): string => events.flatMap(event => (event.type === 'text-delta' ? [event.text] : [])).join('');

export async function collectEvents(response: Response): Promise<ChatEvent[]> {
  const events: ChatEvent[] = [];
  for await (const event of readEventStream(response.body!)) events.push(event);
  return events;
}

export async function ask(harness: Harness, browser: Browser, question: string, conversationId?: string): Promise<Exchange> {
  const before = harness.records.length;
  const response = await handleChat(browser.request('POST', '/api/chat', { body: { question, ...(conversationId && { conversationId }) } }), harness.chatDeps);
  if (response.status !== 200) throw new Error(`POST /api/chat answered ${response.status}: ${await response.text()}`);
  const events = await collectEvents(response);
  return {
    response,
    conversationId: response.headers.get(CONVERSATION_ID_HEADER)!,
    events,
    done: events.find((event): event is DoneEvent => event.type === 'done'),
    text: textOf(events),
    record: harness.records[before]
  };
}
