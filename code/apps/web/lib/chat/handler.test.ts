import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it } from 'vitest';
import { errorNotice, type AnswerDependencies, type AnswerRecord, type AnswerRequest, type ChatEvent, type SourceEntry } from '@rag/generation';
import { readEventStream } from '@rag/generation/sse';
import type { Generator } from '@rag/models';
import type { RetrievalTrace } from '@rag/retrieval';
import { generatingModel } from '../../../../packages/generation/src/__fixtures__/models.ts';
import type { AccessClaims } from '../auth/tokens.ts';
import { setLogSink } from '../log.ts';
import type { ConversationStore } from './conversations.ts';
import { CONVERSATION_ID_HEADER, EVENT_STREAM_HEADERS, GENERATOR_NOT_CONFIGURED, handleChat, KNOWLEDGE_BASE_NOT_READY, type ChatRouteDependencies, type PreparedAnswer } from './handler.ts';
import { memoryConversationStore } from './memory-conversations.ts';
import { PERSONAL_PLACEHOLDER } from './persistence.ts';
import { createSessionTextStore } from './session-texts.ts';

// POST /api/chat with the pipeline mocked and the conversations in memory: no database, no model
// and no Neptun call

const student: AccessClaims = { sub: 'u1', sid: 's1', role: 'student' };
const generator = { model: 'fake', description: { backend: 'openrouter', model: 'fake/generator', provider: 'fake-provider' } } as unknown as Generator;
const ready: PreparedAnswer = {
  ready: true,
  request: { date: '2026-10-14', filters: { programme: 'MI-BSc' }, fallbackLanguage: 'hu', profile: null },
  deps: { retrieve: async () => Promise.reject(new Error('not used')), thresholds: { cosine: 0.8, rerank: null } }
};
const SESSION_END = new Date('2026-10-14T22:00:00Z');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;

const source: SourceEntry = {
  citation: 1,
  chunkId: '0199d000-0000-7000-8000-000000000c01',
  documentId: 'd1',
  documentVersionId: 'v1',
  title: 'Tanulmányi és vizsgaszabályzat',
  headingPath: ['Vizsgaidőszak'],
  sectionNumber: '12',
  page: 3,
  url: 'https://example.invalid/tvsz.pdf',
  validFrom: null,
  validTo: null,
  text: 'A vizsgaidőszak december 14-én kezdődik.'
};
const trace: RetrievalTrace = {
  method: 'hybrid',
  rrfK: 10,
  candidates: 30,
  filters: { programme: 'MI-BSc', date: '2026-10-14' },
  bm25: [],
  dense: [],
  densePerLanguage: { hu: 30 },
  bestSimilarity: 0.91,
  reranked: false,
  rerankServedBy: null,
  bestRerankScore: null,
  timings: { bm25Ms: 2, denseMs: 40, rerankMs: 0, totalMs: 42 }
};
const DOCUMENT_TEXT = 'A vizsgaidőszak december 14-én kezdődik [1].';
const PERSONAL_TEXT = '42 kredited van [Neptun], és a vizsgaidőszak december 14-én kezdődik [1].';

const record = (messageId: string, overrides: Partial<AnswerRecord> = {}): AnswerRecord => ({
  sessionOnly: false,
  messageId,
  language: 'hu',
  branch: 'document',
  outcome: 'answer',
  text: DOCUMENT_TEXT,
  cited: [source],
  invalidCitations: [],
  replaced: null,
  review: false,
  toolsCalled: [],
  gate: { passed: true, scale: 'cosine', score: 0.91, threshold: 0.8 },
  provider: 'fake-provider',
  model: 'fake/generator',
  errorCode: null,
  retrievalTrace: trace,
  ...overrides
});

// A scripted pipeline: the events of one kind of answer, then the record of onComplete
type Kind = 'document' | 'personal' | 'error';
function scripted(kind: Kind) {
  const answered: Array<{ request: AnswerRequest; deps: AnswerDependencies }> = [];
  const answer = (request: AnswerRequest, deps: AnswerDependencies) => {
    answered.push({ request, deps });
    return (async function* (): AsyncGenerator<ChatEvent> {
      const messageId = deps.messageId!();
      if (kind === 'error') {
        yield { type: 'text-delta', text: 'Half an ans' };
        yield { type: 'error', code: 'generator_unavailable', message: errorNotice('generator_unavailable', 'hu') };
        deps.onComplete?.(record(messageId, { outcome: 'error', text: null, cited: [], errorCode: 'generator_unavailable', retrievalTrace: null }));
        return;
      }
      yield { type: 'sources', sources: [source] };
      if (kind === 'personal') yield { type: 'tool-status', tool: 'get_grades', status: 'done', rows: 15 };
      yield { type: 'text-delta', text: kind === 'personal' ? PERSONAL_TEXT : DOCUMENT_TEXT };
      yield { type: 'done', messageId, provider: 'fake-provider', model: 'fake/generator', branch: kind, outcome: 'answer', citations: [1], neptun: kind === 'personal' };
      deps.onComplete?.(
        kind === 'personal' ? record(messageId, { branch: 'personal', text: PERSONAL_TEXT, toolsCalled: ['get_grades'], retrievalTrace: null }) : record(messageId)
      );
    })();
  };
  return { answer, answered };
}

function routeDeps(kind: Kind = 'document', overrides: Partial<ChatRouteDependencies> = {}) {
  let tick = 0;
  const memory = memoryConversationStore(() => new Date(1_700_000_000_000 + tick++ * 1000));
  const sessionTexts = createSessionTextStore(() => new Date('2026-10-14T10:00:00Z'));
  const { answer, answered } = scripted(kind);
  const deps: ChatRouteDependencies = {
    claims: async () => student,
    csrfValid: () => true,
    generator: () => generator,
    prepare: async () => ready,
    answer,
    conversations: memory.store,
    sessionTexts,
    sessionExpiresAt: async () => SESSION_END,
    ...overrides
  };
  return { deps, answered, store: memory.store, sessionTexts };
}

const post = (body: unknown, headers: Record<string, string> = {}) =>
  new NextRequest('http://localhost:3000/api/chat', { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });

const REQUEST_ID = '0199e000-0000-7000-8000-00000000a001';

// The log lines of a test, parsed
function captureLog(): Array<Record<string, unknown>> {
  const lines: Array<Record<string, unknown>> = [];
  setLogSink((_level, line) => lines.push(JSON.parse(line) as Record<string, unknown>));
  return lines;
}

afterEach(() => setLogSink(null));

async function events(response: Response): Promise<ChatEvent[]> {
  const received: ChatEvent[] = [];
  for await (const event of readEventStream(response.body!)) received.push(event);
  return received;
}

const QUESTION = 'Mikor kezdődik a vizsgaidőszak?';

// A stored conversation with completed turns of the given kinds, through the store
async function seed(store: ConversationStore, sessionTexts: ReturnType<typeof createSessionTextStore>, userId: string, turns: Array<'document' | 'personal-kept' | 'personal-lost' | 'error' | 'unanswered'>) {
  const { id } = await store.create(userId, 'Korábbi beszélgetés');
  let n = 0;
  for (const turn of turns) {
    n += 1;
    await store.addMessage({ conversationId: id, role: 'user', text: `q${n}`, language: 'hu', branch: null, toolNames: [], trace: null, citedChunkIds: [], citedSources: null });
    if (turn === 'unanswered') continue;
    const personal = turn.startsWith('personal');
    const { id: messageId } = await store.addMessage({
      conversationId: id,
      role: 'assistant',
      text: turn === 'error' ? errorNotice('generator_unavailable', 'hu') : personal ? PERSONAL_PLACEHOLDER.hu : `a${n}`,
      language: 'hu',
      branch: personal ? 'personal' : 'document',
      toolNames: personal ? ['get_grades'] : [],
      trace: { kind: turn === 'error' ? 'error' : personal ? 'personal' : 'document' },
      citedChunkIds: [],
      citedSources: null
    });
    if (turn === 'personal-kept') sessionTexts.put('s1', messageId, `personal a${n}`, SESSION_END);
  }
  return id;
}

describe('POST /api/chat', () => {
  it('streams the answer, starts a conversation titled by the question and stores both messages', async () => {
    const { deps, answered, store } = routeDeps();
    const response = await handleChat(post({ question: `  ${QUESTION}  ` }), deps);

    expect(response.status).toBe(200);
    for (const [name, value] of Object.entries(EVENT_STREAM_HEADERS)) expect(response.headers.get(name)).toBe(value);
    const conversationId = response.headers.get(CONVERSATION_ID_HEADER)!;
    expect(conversationId).toMatch(UUID);
    const received = await events(response);
    expect(received.map(event => event.type)).toEqual(['sources', 'text-delta', 'done']);
    const done = received.at(-1) as Extract<ChatEvent, { type: 'done' }>;

    expect(answered).toHaveLength(1);
    expect(answered[0]!.request).toMatchObject({ question: QUESTION, history: [], date: '2026-10-14', filters: { programme: 'MI-BSc' } });
    expect(answered[0]!.request.abortSignal).toBeInstanceOf(AbortSignal);
    expect(answered[0]!.deps.generator).toBe(generator);

    // The stream has ended, so the answer is stored: the done event names the stored row
    expect(await store.list('u1')).toEqual([{ id: conversationId, title: QUESTION, updatedAt: expect.any(Date), messageCount: 2 }]);
    const [question, answer] = await store.messages(conversationId);
    expect(question).toMatchObject({ role: 'user', text: QUESTION, language: 'hu', branch: null, trace: null });
    expect(answer).toMatchObject({
      id: done.messageId,
      role: 'assistant',
      text: DOCUMENT_TEXT,
      language: 'hu',
      branch: 'document',
      toolNames: [],
      citedChunkIds: [source.chunkId],
      citedSources: [source],
      rating: null
    });
    expect(answer!.trace).toMatchObject({ kind: 'document', model: 'fake/generator', provider: 'fake-provider', outcome: 'answer', retrieval: trace, gate: { passed: true, score: 0.91 } });
  });

  it('cuts a long first question to the 80-character title', async () => {
    const { deps, store } = routeDeps();
    const long = 'Mi a teendő, ha a vizsgaidőszak végéig nem sikerül minden tárgyból aláírást szerezni, és a félév ismétlése szükséges?';
    await events(await handleChat(post({ question: long }), deps));
    const [conversation] = await store.list('u1');
    expect(conversation!.title).toHaveLength(80);
    expect(long.startsWith(conversation!.title!)).toBe(true);
  });

  it('builds the window from the last six completed turns, with a lost personal text as the placeholder', async () => {
    const { deps, answered, store, sessionTexts } = routeDeps();
    const conversationId = await seed(store, sessionTexts, 'u1', ['document', 'document', 'error', 'personal-kept', 'document', 'unanswered', 'document', 'personal-lost', 'document', 'document']);

    const response = await handleChat(post({ question: QUESTION, conversationId }), deps);
    expect(response.status).toBe(200);
    expect(response.headers.get(CONVERSATION_ID_HEADER)).toBe(conversationId);
    await events(response);

    // Turn 3 failed and turn 6 has no answer: neither is a completed turn; the last six of the rest
    expect(answered[0]!.request.history).toEqual([
      { question: 'q2', answer: 'a2' },
      { question: 'q4', answer: 'personal a4', personal: true },
      { question: 'q5', answer: 'a5' },
      { question: 'q7', answer: 'a7' },
      { question: 'q8', answer: PERSONAL_PLACEHOLDER.hu, personal: true },
      { question: 'q9', answer: 'a9' },
      { question: 'q10', answer: 'a10' }
    ].slice(-6));
    expect((await store.messages(conversationId)).filter(message => message.role === 'user').at(-1)!.text).toBe(QUESTION);
    expect((await store.list('u1'))[0]!.messageCount).toBe(21);
  });

  it('answers 404 for a conversation of another student and stores nothing', async () => {
    const { deps, answered, store, sessionTexts } = routeDeps();
    const foreign = await seed(store, sessionTexts, 'u2', ['document']);
    const response = await handleChat(post({ question: QUESTION, conversationId: foreign }), deps);
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ title: 'Not found', status: 404 });
    expect(answered).toHaveLength(0);
    expect(await store.list('u1')).toEqual([]);
    expect(await store.messages(foreign)).toHaveLength(2);
  });

  it('persists a personal answer as a stub and keeps its text in the session store until the session ends', async () => {
    const { deps, store, sessionTexts } = routeDeps('personal');
    const response = await handleChat(post({ question: 'Hány kreditem van?' }), deps);
    const received = await events(response);
    const done = received.find(event => event.type === 'done') as Extract<ChatEvent, { type: 'done' }>;
    expect(done.branch).toBe('personal');

    const conversationId = response.headers.get(CONVERSATION_ID_HEADER)!;
    const [, answer] = await store.messages(conversationId);
    expect(answer).toMatchObject({ id: done.messageId, role: 'assistant', text: PERSONAL_PLACEHOLDER.hu, branch: 'personal', toolNames: ['get_grades'], citedChunkIds: [source.chunkId] });
    // Identifiers and codes only: no retrieval trace, no text, no tool value
    expect(answer!.trace).toEqual({ kind: 'personal', model: 'fake/generator', provider: 'fake-provider', toolNames: ['get_grades'], outcome: 'answer', gate: { passed: true, scale: 'cosine' }, errorCode: null });
    expect(JSON.stringify(answer)).not.toContain('42 kredited');
    expect(sessionTexts.get('s1', done.messageId)).toBe(PERSONAL_TEXT);
    expect(sessionTexts.get('s2', done.messageId)).toBeNull();
  });

  it('keeps the personal text nowhere when the session row is gone', async () => {
    const { deps, sessionTexts } = routeDeps('personal', { sessionExpiresAt: async () => null });
    const response = await handleChat(post({ question: 'Hány kreditem van?' }), deps);
    const done = (await events(response)).find(event => event.type === 'done') as Extract<ChatEvent, { type: 'done' }>;
    expect(sessionTexts.get('s1', done.messageId)).toBeNull();
    expect(sessionTexts.size()).toBe(0);
  });

  it('stores an error outcome with the notice the student saw and the error code', async () => {
    const { deps, store } = routeDeps('error');
    const response = await handleChat(post({ question: QUESTION }), deps);
    const received = await events(response);
    expect(received.at(-1)).toMatchObject({ type: 'error', code: 'generator_unavailable' });
    const [, answer] = await store.messages(response.headers.get(CONVERSATION_ID_HEADER)!);
    expect(answer).toMatchObject({ role: 'assistant', text: errorNotice('generator_unavailable', 'hu'), citedChunkIds: [], citedSources: null });
    expect(answer!.trace).toMatchObject({ kind: 'error', errorCode: 'generator_unavailable', model: 'fake/generator' });
    expect(answer!.trace).not.toHaveProperty('retrieval');
  });

  it('answers "generator not configured" at once, without a conversation, when no generator model is configured', async () => {
    let prepared = false;
    const { deps, answered, store } = routeDeps('document', { generator: () => null, prepare: async () => ((prepared = true), ready) });
    const response = await handleChat(post({ question: QUESTION }), deps);

    expect(response.status).toBe(503);
    expect(response.headers.get('content-type')).toBe('application/problem+json');
    expect(await response.json()).toEqual({ type: 'about:blank', title: 'Generator not configured', status: 503, detail: GENERATOR_NOT_CONFIGURED });
    expect(prepared).toBe(false);
    expect(answered).toHaveLength(0);
    expect(await store.list('u1')).toEqual([]);
  });

  it('tells the student the knowledge base is not ready, and the operator why, in the log with the request id', async () => {
    const lines = captureLog();
    const { deps, answered } = routeDeps('document', { prepare: async () => ({ ready: false, reason: 'OPENROUTER_API_KEY is not set, and the query must be embedded on every request.' }) });
    const response = await handleChat(post({ question: 'Mikor?' }, { 'x-request-id': REQUEST_ID }), deps);
    expect(response.status).toBe(503);
    const body = await response.json();
    expect(body).toMatchObject({ title: 'Knowledge base not ready', detail: KNOWLEDGE_BASE_NOT_READY });
    expect(JSON.stringify(body)).not.toMatch(/[A-Z]+_[A-Z_]+/u);
    expect(lines.find(line => line.event === 'knowledge_base_not_ready')).toMatchObject({ requestId: REQUEST_ID, reason: expect.stringContaining('OPENROUTER_API_KEY') });
    expect(answered).toHaveLength(0);
  });

  it('answers 503, not 500, when the generator names a model but cannot be built, naming the variable in the log only', async () => {
    const lines = captureLog();
    const { deps, answered } = routeDeps('document', {
      generator: () => {
        throw new Error('GENERATOR_PROVIDER is empty while GENERATOR_MODEL is set');
      }
    });
    const response = await handleChat(post({ question: QUESTION }, { 'x-request-id': REQUEST_ID }), deps);
    expect(response.status).toBe(503);
    const body = await response.json();
    expect(body).toEqual({ type: 'about:blank', title: 'Generator not configured', status: 503, detail: GENERATOR_NOT_CONFIGURED });
    expect(JSON.stringify(body)).not.toContain('GENERATOR_');
    expect(lines.find(line => line.event === 'generator_misconfigured')).toMatchObject({ requestId: REQUEST_ID, error: expect.stringContaining('GENERATOR_PROVIDER') });
    expect(answered).toHaveLength(0);
  });

  it('refuses a body above the chat cap with 413, without reading it whole', async () => {
    const { deps, answered } = routeDeps();
    const response = await handleChat(post({ question: 'q', padding: 'x'.repeat(40 * 1024) }), deps);
    expect(response.status).toBe(413);
    expect(answered).toHaveLength(0);
  });

  it('answers 503 without the error text when the database cannot be reached', async () => {
    const { deps } = routeDeps('document', { prepare: async () => Promise.reject(new Error('connect ECONNREFUSED postgresql://rag:secret@127.0.0.1:5433')) });
    const response = await handleChat(post({ question: 'Mikor?' }), deps);
    expect(response.status).toBe(503);
    expect(JSON.stringify(await response.json())).not.toContain('secret');

    const failing = routeDeps();
    failing.deps.conversations = { ...failing.store, create: async () => Promise.reject(new Error('connect ECONNREFUSED postgresql://rag:secret@127.0.0.1:5433')) };
    const stored = await handleChat(post({ question: 'Mikor?' }), failing.deps);
    expect(stored.status).toBe(503);
    expect(JSON.stringify(await stored.json())).not.toContain('secret');
    expect(failing.answered).toHaveLength(0);
  });

  it('passes a source restriction to the preparation, and nothing when every source is used', async () => {
    const selections: unknown[] = [];
    const { deps } = routeDeps('document', { prepare: async (_claims, selection) => (selections.push(selection), ready) });
    const ids = ['0199a1b2-0000-7000-8000-000000000001', '0199a1b2-0000-7000-8000-000000000002'];
    await events(await handleChat(post({ question: QUESTION, sourceIds: ids }), deps));
    await events(await handleChat(post({ question: QUESTION }), deps));
    expect(selections).toEqual([{ sourceIds: ids }, undefined]);
  });

  it('refuses a request without a session, with a failed CSRF check or with an invalid body', async () => {
    expect((await handleChat(post({ question: 'q' }), routeDeps('document', { claims: async () => null }).deps)).status).toBe(401);
    expect((await handleChat(post({ question: 'q' }), routeDeps('document', { csrfValid: () => false }).deps)).status).toBe(403);
    const { deps, answered, store } = routeDeps();
    for (const body of [
      {},
      { question: '   ' },
      { question: 'x'.repeat(2001) },
      { question: 'q', conversationId: 'not-a-uuid' },
      { question: 'q', conversationId: 7 },
      // An empty selection would leave nothing to answer from; a selection holds source ids only
      { question: 'q', sourceIds: [] },
      { question: 'q', sourceIds: ['not-a-uuid'] }
    ]) {
      const response = await handleChat(post(body), deps);
      expect(response.status).toBe(400);
      expect(response.headers.get('content-type')).toBe('application/problem+json');
    }
    const malformed = new NextRequest('http://localhost:3000/api/chat', { method: 'POST', body: '{not json' });
    expect((await handleChat(malformed, deps)).status).toBe(400);
    expect(answered).toHaveLength(0);
    expect(await store.list('u1')).toEqual([]);
  });

  it('ends the stream once the answer is stored and writes a due synopsis afterwards, through the payload guard', async () => {
    let release!: () => void;
    const gate = new Promise<void>(resolve => (release = resolve));
    const synopsisModel = generatingModel('A beszélgetés a vizsgaidőszakról szólt.', { gate });
    const tasks: Array<Promise<void>> = [];
    const secrets = () => ({ tokens: ['neptun-token'], identifiers: ['ABC123'] });
    const { deps, store, sessionTexts } = routeDeps('document', {
      generator: () => ({ ...generator, model: synopsisModel.model }) as Generator,
      prepare: async () => ({ ...ready, deps: { ...ready.deps, secrets } }) as PreparedAnswer,
      background: task => tasks.push(task)
    });
    // Eleven completed turns: the twelfth reaches the synopsis interval (Section 7.5)
    const conversationId = await seed(store, sessionTexts, 'u1', Array.from({ length: 11 }, () => 'document' as const));
    const received = await events(await handleChat(post({ question: QUESTION, conversationId }), deps));
    expect(received.at(-1)).toMatchObject({ type: 'done' });
    // The stream has ended and the answer is stored, while the synopsis call still waits
    expect(await store.messages(conversationId)).toHaveLength(24);
    expect(tasks).toHaveLength(1);
    expect((await store.find(conversationId, 'u1'))!.synopsis).toBeNull();
    release();
    await tasks[0];
    expect((await store.find(conversationId, 'u1'))!.synopsis).toBe('A beszélgetés a vizsgaidőszakról szólt.');
    expect(synopsisModel.prompts).toHaveLength(1);
  });

  it('sends no synopsis request whose turns hold a secret of the Neptun link', async () => {
    const synopsisModel = generatingModel('never stored');
    const tasks: Array<Promise<void>> = [];
    const secrets = () => ({ tokens: ['neptun-token'], identifiers: ['ABC123'] });
    const { deps, store, sessionTexts } = routeDeps('document', {
      generator: () => ({ ...generator, model: synopsisModel.model }) as Generator,
      prepare: async () => ({ ...ready, deps: { ...ready.deps, secrets } }) as PreparedAnswer,
      background: task => tasks.push(task)
    });
    const conversationId = await seed(store, sessionTexts, 'u1', Array.from({ length: 11 }, () => 'document' as const));
    // An earlier question named the student's Neptun code
    await store.addMessage({ conversationId, role: 'user', text: 'Mi az ABC123 kódom?', language: 'hu', branch: null, toolNames: [], trace: null, citedChunkIds: [], citedSources: null });
    await store.addMessage({ conversationId, role: 'assistant', text: 'a12', language: 'hu', branch: 'document', toolNames: [], trace: { kind: 'document' }, citedChunkIds: [], citedSources: null });
    for (let n = 0; n < 5; n++) {
      await store.addMessage({ conversationId, role: 'user', text: `q${13 + n}`, language: 'hu', branch: null, toolNames: [], trace: null, citedChunkIds: [], citedSources: null });
      await store.addMessage({ conversationId, role: 'assistant', text: `a${13 + n}`, language: 'hu', branch: 'document', toolNames: [], trace: { kind: 'document' }, citedChunkIds: [], citedSources: null });
    }
    await events(await handleChat(post({ question: QUESTION, conversationId }), deps));
    await Promise.all(tasks);
    expect(tasks).toHaveLength(1);
    expect(synopsisModel.prompts).toHaveLength(0);
    expect((await store.find(conversationId, 'u1'))!.synopsis).toBeNull();
  });
});
