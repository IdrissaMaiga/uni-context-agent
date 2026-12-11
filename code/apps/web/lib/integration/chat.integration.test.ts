import { describe, expect, it } from 'vitest';
import { errorNotice, REFUSAL_SENTENCE, type ChatEvent } from '@rag/generation';
import { SIMULATOR_ACCOUNTS, SIMULATOR_PASSWORD, type NeptunPort } from '@rag/neptun';
import { handleGetConversation } from '../chat/conversation-handlers.ts';
import { EVENT_STREAM_HEADERS, handleChat } from '../chat/handler.ts';
import { PERSONAL_PLACEHOLDER } from '../chat/persistence.ts';
import type { ConversationResponse } from '../chat/shapes.ts';
import { postNeptunLink } from '../profile/handlers.ts';
import { ask, createHarness, NEPTUN_ROOM, PROGRAMME, STALE_ROOM, textOf, TODAY, type Browser, type Harness } from './harness.ts';

// The chat endpoint end to end (architecture.md, Section 10.5): POST /api/chat called with a real
// request over the real session service, the real generation pipeline with a scripted model, the
// real retrieval module over the test corpus, the real Neptun tools over the simulator and the
// stored conversation read back through GET /api/conversations/:id. No model, no network, no
// database.

const EXAM_QUESTION = 'Mikor kezdődik a vizsgaidőszak?';
const CREDIT_QUESTION = 'Hány kreditem van eddig?';
const ROOM_QUESTION = 'Melyik teremben lesz ma a Haladó szoftverfejlesztés órám?';

async function link(harness: Harness, browser: Browser): Promise<void> {
  const response = await postNeptunLink(
    browser.request('POST', '/api/profile/modules/neptun/link', { body: { neptunCode: SIMULATOR_ACCOUNTS.plain, password: SIMULATOR_PASSWORD } }),
    harness.profileDeps
  );
  if (response.status !== 200) throw new Error(`link answered ${response.status}`);
}

async function conversation(harness: Harness, browser: Browser, id: string): Promise<ConversationResponse> {
  const response = await handleGetConversation(browser.request('GET', `/api/conversations/${id}`), id, harness.conversationDeps);
  expect(response.status).toBe(200);
  return (await response.json()) as ConversationResponse;
}

const toolStatuses = (events: readonly ChatEvent[]) => events.filter((event): event is Extract<ChatEvent, { type: 'tool-status' }> => event.type === 'tool-status');

// The event types in order, with a run of text deltas counted once
const shape = (events: readonly ChatEvent[]) => events.map(event => event.type).filter((type, i, types) => i === 0 || type !== 'text-delta' || types[i - 1] !== 'text-delta');

describe('POST /api/chat: document questions (Sections 6, 7.2, 7.3 and 4.2)', () => {
  it('answers a document question with a citation of the retrieved block and stores the turn with its sources', async () => {
    const harness = createHarness();
    const browser = await harness.login();
    const exchange = await ask(harness, browser, EXAM_QUESTION);

    // Retrieval ran in the language of the question with the programme and validity filters (Section 6.1)
    // The request's signal travels with it, so that a cancelled request stops the reranking
    expect(harness.retrieval.seen).toEqual([{ query: EXAM_QUESTION, language: 'hu', filters: { programme: PROGRAMME, date: TODAY }, signal: expect.any(AbortSignal) }]);
    const { context, trace } = harness.retrieval.results[0]!;
    // The superseded version (validity ended) and the other programme's curriculum reach neither branch (Section 6.2)
    const candidates = [...trace.bm25.map(hit => hit.chunkId), ...trace.dense.map(hit => hit.chunkId)];
    expect(candidates).toContain('chunk-tvsz-hu');
    expect(candidates).not.toContain('chunk-calendar-old');
    expect(candidates).not.toContain('chunk-vi-curriculum');
    expect(trace.densePerLanguage).toEqual({ hu: expect.any(Number), en: expect.any(Number) });
    // The English version of the regulation competed and was dropped for the Hungarian one at assembly (Section 6.5)
    expect(context.dropped).toContainEqual({ chunkId: 'chunk-tvsz-en', rank: expect.any(Number), reason: 'other_language_version' });
    expect(context.blocks[0]).toMatchObject({ citation: 1, chunkId: 'chunk-tvsz-hu', rank: 1 });

    // The gate passed on the cosine scale, the prompt carried the block and the profile block, no tool was attached
    expect(exchange.record?.gate).toEqual({ passed: true, scale: 'cosine', score: 1, threshold: 0.8 });
    expect(harness.calls).toHaveLength(1);
    expect(harness.calls[0]!.system).toContain('<block number="1">');
    expect(harness.calls[0]!.system).toContain(`programme: ${PROGRAMME}`);
    expect(harness.calls[0]!.toolNames).toEqual([]);

    // The sources come first, then the text at sentence granularity (the date "2026." closes a segment early), then done
    expect(shape(exchange.events)).toEqual(['sources', 'text-delta', 'done']);
    expect(exchange.text).toBe('A vizsgaidőszak 2026. december 14-én kezdődik [1].');
    expect(exchange.done).toMatchObject({ branch: 'document', outcome: 'answer', citations: [1], neptun: false, provider: 'fake-provider', model: 'fake/generator' });
    expect(exchange.done?.replace).toBeUndefined();

    // The stored turn, read back through the conversation route, carries the denormalised sources (Section 4.2)
    const stored = await conversation(harness, browser, exchange.conversationId);
    expect(stored.title).toBe(EXAM_QUESTION);
    expect(stored.messages.map(message => message.role)).toEqual(['user', 'assistant']);
    expect(stored.messages[1]).toMatchObject({ id: exchange.done!.messageId, text: exchange.text, language: 'hu', branch: 'document', stub: false });
    expect(stored.messages[1]!.citedSources).toEqual([
      expect.objectContaining({ citation: 1, chunkId: 'chunk-tvsz-hu', title: 'Tanulmányi és vizsgaszabályzat', sectionNumber: '12', page: 3, url: 'https://nik.uni-obuda.hu/doc-tvsz-hu.pdf' })
    ]);
  });

  it('answers an English question from the English version of the regulation, in English', async () => {
    const harness = createHarness();
    const browser = await harness.login();
    const exchange = await ask(harness, browser, 'When does the examination period start?');
    expect(harness.retrieval.seen[0]?.language).toBe('en');
    expect(harness.retrieval.results[0]!.context.blocks[0]).toMatchObject({ chunkId: 'chunk-tvsz-en', citation: 1 });
    expect(harness.retrieval.results[0]!.context.dropped).toContainEqual(expect.objectContaining({ chunkId: 'chunk-tvsz-hu', reason: 'other_language_version' }));
    expect(exchange.text).toBe('The examination period starts on 14 December 2026 [1].');
    expect((await conversation(harness, browser, exchange.conversationId)).messages[1]).toMatchObject({ language: 'en', branch: 'document' });
  });

  it('replaces an answer that cites nothing with the not-found answer on the done event and stores the replacement (Sections 7.3 and 7.6)', async () => {
    const harness = createHarness({ script: () => ({ text: ['A vizsgadíj 12 000 Ft, ', 'és online kell befizetni.'] }) });
    const browser = await harness.login();
    const exchange = await ask(harness, browser, 'Mennyi a vizsgadíj?');

    // The gate passed (the fees chunk is close), the model answered without a citation, and the text was streamed
    expect(exchange.record?.gate?.passed).toBe(true);
    expect(exchange.text).toBe('A vizsgadíj 12 000 Ft, és online kell befizetni.');
    expect(exchange.done).toMatchObject({ outcome: 'not_found', citations: [], replace: { reason: 'ungrounded' } });
    expect(exchange.done!.replace!.text.startsWith(REFUSAL_SENTENCE.hu)).toBe(true);
    expect(exchange.record).toMatchObject({ outcome: 'not_found', replaced: 'ungrounded', review: true, cited: [] });

    // A conversation opened later shows the not-found answer, never the replaced text
    const stored = await conversation(harness, browser, exchange.conversationId);
    expect(stored.messages[1]!.text).toBe(exchange.done!.replace!.text);
    expect(stored.messages[1]!.citedSources).toEqual([]);
    expect(JSON.stringify(stored)).not.toContain('12 000 Ft');
  });

  it('gives the not-found answer without a model call when the evidence gate fails and no link exists (Section 6.4)', async () => {
    const harness = createHarness();
    const browser = await harness.login();
    const exchange = await ask(harness, browser, 'What does the canteen serve today?');

    expect(harness.calls).toHaveLength(0);
    expect(exchange.record?.gate).toMatchObject({ passed: false, scale: 'cosine', score: 0 });
    expect(exchange.events[0]).toEqual({ type: 'sources', sources: [] });
    expect(exchange.text.startsWith(REFUSAL_SENTENCE.en)).toBe(true);
    // The candidates below the threshold are named, and the last sentence offers the Neptun link
    expect(exchange.text).toContain('The closest sources I found are:');
    expect(exchange.text).toMatch(/link your Neptun account on the profile page and ask again\.$/u);
    expect(exchange.done).toMatchObject({ provider: null, model: null, branch: 'document', outcome: 'not_found', citations: [], neptun: false });
    // The closest sources travel as entries, for the sources panel, and are kept with the answer
    expect(exchange.done!.closest!.length).toBeGreaterThan(0);
    expect((await conversation(harness, browser, exchange.conversationId)).messages[1]).toMatchObject({ text: exchange.text, branch: 'document', citedSources: exchange.done!.closest });
  });
});

describe('POST /api/chat: the personal branch over the simulator (Sections 7.2, 7.4, 7.5 and 8.5)', () => {
  it('answers the room of a class from Neptun over a stale corpus timetable chunk (Section 7.2)', async () => {
    const harness = createHarness();
    const browser = await harness.login();
    await link(harness, browser);
    const exchange = await ask(harness, browser, ROOM_QUESTION);

    // The stale chunk passed the gate and reached the prompt as block 1, with the precedence rule
    expect(exchange.record?.gate?.passed).toBe(true);
    const sources = exchange.events[0] as Extract<ChatEvent, { type: 'sources' }>;
    expect(sources.sources[0]).toMatchObject({ citation: 1, chunkId: 'chunk-timetable' });
    expect(harness.calls[0]!.system).toContain('takes precedence');
    expect(harness.calls[0]!.system).toContain(STALE_ROOM);
    expect(harness.calls[0]!.toolNames.sort()).toEqual(['get_exams', 'get_grades', 'get_messages', 'get_profile', 'get_registered_subjects', 'get_timetable']);

    // The model called the timetable tool; the result reached it as a tool message with the current room
    expect(toolStatuses(exchange.events)).toEqual([
      { type: 'tool-status', tool: 'get_timetable', status: 'running' },
      { type: 'tool-status', tool: 'get_timetable', status: 'done', rows: expect.any(Number) }
    ]);
    expect(harness.calls).toHaveLength(2);
    expect(harness.calls[1]!.prompt).toContain(NEPTUN_ROOM);

    // The answered value is the one from Neptun, marked as such, and the stale room is not given
    expect(exchange.text).toContain(NEPTUN_ROOM);
    expect(exchange.text).not.toContain(STALE_ROOM);
    expect(exchange.text).toContain('[Neptun]');
    expect(exchange.done).toMatchObject({ branch: 'personal', outcome: 'answer', neptun: true, citations: [] });
    expect(exchange.done?.replace).toBeUndefined();

    // Persisted as a stub without the value; the text lives in the session store only (Sections 4.4 and 7.5)
    const stored = await conversation(harness, browser, exchange.conversationId);
    expect(stored.messages[1]).toMatchObject({ branch: 'personal', text: exchange.text, stub: false });
    expect(JSON.stringify(await harness.conversations.store.messages(exchange.conversationId))).not.toContain(NEPTUN_ROOM);
    expect(harness.sessionTexts.get(browser.sid, exchange.done!.messageId)).toBe(exchange.text);
    expect(exchange.record?.retrievalTrace).toBeNull();
  });

  it('answers a personal question without a link with the not-found answer that asks for the link, and stores nothing personal (Sections 6.4 and 7.4)', async () => {
    const harness = createHarness();
    const browser = await harness.login();
    const exchange = await ask(harness, browser, CREDIT_QUESTION);

    expect(harness.calls).toHaveLength(0);
    expect(exchange.record?.gate?.passed).toBe(false);
    expect(exchange.text.startsWith(REFUSAL_SENTENCE.hu)).toBe(true);
    expect(exchange.text).toMatch(/kapcsold össze a Neptun-fiókodat a profil oldalon, és kérdezz újra\.$/u);
    expect(exchange.done).toMatchObject({ branch: 'document', outcome: 'not_found', neptun: false, provider: null });
    expect(harness.sessionTexts.size()).toBe(0);
    expect(harness.links.size()).toBe(0);
    const stored = await conversation(harness, browser, exchange.conversationId);
    expect(stored.messages[1]).toMatchObject({ branch: 'document', text: exchange.text, stub: false });
  });

  it('routes a personal question to its tool with the evidence flag, and keeps the answer text in the session only', async () => {
    const harness = createHarness();
    const browser = await harness.login();
    await link(harness, browser);
    const exchange = await ask(harness, browser, CREDIT_QUESTION);

    expect(exchange.events[0]).toEqual({ type: 'sources', sources: [] });
    expect(harness.calls[0]!.system).toContain('Document evidence insufficient');
    expect(toolStatuses(exchange.events)).toEqual([
      { type: 'tool-status', tool: 'get_grades', status: 'running' },
      { type: 'tool-status', tool: 'get_grades', status: 'done', rows: 15 }
    ]);
    expect(exchange.text).toBe('Eddig 42 kreditet teljesítettél [Neptun].');
    expect(exchange.done).toMatchObject({ branch: 'personal', outcome: 'answer', neptun: true });

    const rows = await harness.conversations.store.messages(exchange.conversationId);
    expect(rows[1]).toMatchObject({ text: PERSONAL_PLACEHOLDER.hu, branch: 'personal', toolNames: ['get_grades'] });
    expect(rows[1]!.trace).toEqual({
      kind: 'personal',
      model: 'fake/generator',
      provider: 'fake-provider',
      toolNames: ['get_grades'],
      outcome: 'answer',
      gate: { passed: false, scale: 'cosine' },
      errorCode: null,
      // The timings of the user acceptance test are kept for a personal answer too: counts, no value
      timings: { firstTokenMs: expect.any(Number), totalMs: expect.any(Number) }
    });
    expect(JSON.stringify(rows)).not.toContain('42 kredit');
    expect(harness.sessionTexts.get(browser.sid, exchange.done!.messageId)).toBe(exchange.text);
  });

  it('carries a personal turn into the window of a follow-up from the session store, and the placeholder once the text is gone (Section 7.5)', async () => {
    const harness = createHarness();
    const browser = await harness.login();
    await link(harness, browser);
    const first = await ask(harness, browser, CREDIT_QUESTION);
    expect(first.done?.branch).toBe('personal');

    const second = await ask(harness, browser, 'És hány kredit van még hátra a diplomához?', first.conversationId);
    expect(second.conversationId).toBe(first.conversationId);
    // The first call of the follow-up carries the earlier question and the personal answer text
    const windowCall = harness.calls[2]!;
    expect(windowCall.prompt).toContain(CREDIT_QUESTION);
    expect(windowCall.prompt).toContain('Eddig 42 kreditet teljesítettél [Neptun].');
    expect(second.done?.branch).toBe('personal');

    // The session ends: the texts go with it, and the window shows the placeholder
    harness.sessionTexts.clear(browser.sid);
    const third = await ask(harness, browser, 'Mennyi kredit kell a diplomához?', first.conversationId);
    const afterCall = harness.calls.at(-2)!;
    expect(afterCall.prompt).toContain(PERSONAL_PLACEHOLDER.hu);
    expect(afterCall.prompt).not.toContain('42 kreditet');
    expect(third.done).toBeDefined();

    // The two answers whose texts were cleared show the placeholder; the third was answered after the clearing
    const stored = await conversation(harness, browser, first.conversationId);
    expect(stored.messages.filter(message => message.role === 'assistant').map(message => message.stub)).toEqual([true, true, false]);
    expect(stored.messages[1]!.text).toBe(PERSONAL_PLACEHOLDER.hu);
  });
});

describe('POST /api/chat: unavailable services (Sections 6.1 and 7.6)', () => {
  it('reports a Neptun that fails by the tool name only and ends with the not-found answer without the link offer', async () => {
    const failing = (simulator: NeptunPort): NeptunPort => ({
      ...simulator,
      getGrades: async () => Promise.reject(new Error('connect ECONNREFUSED neptun.uni-obuda.hu:443'))
    });
    const harness = createHarness({ port: failing });
    const browser = await harness.login();
    await link(harness, browser);
    const exchange = await ask(harness, browser, CREDIT_QUESTION);

    expect(toolStatuses(exchange.events)).toEqual([
      { type: 'tool-status', tool: 'get_grades', status: 'running' },
      { type: 'tool-status', tool: 'get_grades', status: 'failed' }
    ]);
    expect(JSON.stringify(exchange.events)).not.toContain('ECONNREFUSED');
    expect(exchange.done).toMatchObject({ branch: 'document', outcome: 'not_found', neptun: false });
    const final = exchange.done?.replace?.text ?? exchange.text;
    expect(final.startsWith(REFUSAL_SENTENCE.hu)).toBe(true);
    // The student already has a link: the answer does not offer it
    expect(final).not.toContain('profil oldalon');
    expect(exchange.record).toMatchObject({ toolsCalled: ['get_grades'], outcome: 'not_found' });
    expect((await conversation(harness, browser, exchange.conversationId)).messages[1]!.text).toBe(final);
  });

  // Found on Mon 19 Oct and fixed the same day: the agent of the AI SDK appends a thrown tool error's
  // message as the tool result of the next step, so the tools (packages/neptun/src/tools.ts, run) now
  // replace the port's error with a fixed failure; Sections 7.4 and 7.7 allow only the minimised
  // result to leave the server.
  it('sends a failed tool to the model as a fixed failure, never the server\'s error text', async () => {
    const failing = (simulator: NeptunPort): NeptunPort => ({
      ...simulator,
      getGrades: async () => Promise.reject(new Error('connect ECONNREFUSED neptun.uni-obuda.hu:443'))
    });
    const harness = createHarness({ port: failing });
    const browser = await harness.login();
    await link(harness, browser);
    await ask(harness, browser, CREDIT_QUESTION);
    expect(harness.calls).toHaveLength(2);
    expect(harness.calls[1]!.prompt).not.toContain('ECONNREFUSED');
    expect(harness.calls[1]!.prompt).not.toContain('neptun.uni-obuda.hu');
  });

  it('ends the stream with the unavailability notice in the language of the question when the provider fails, and stores the error turn', async () => {
    const harness = createHarness({ script: () => ({ error: 'No endpoints found matching your data policy' }) });
    const browser = await harness.login();
    const exchange = await ask(harness, browser, EXAM_QUESTION);

    expect(exchange.events.map(event => event.type)).toEqual(['sources', 'error']);
    expect(exchange.events.at(-1)).toEqual({ type: 'error', code: 'generator_unavailable', message: errorNotice('generator_unavailable', 'hu') });
    expect(exchange.done).toBeUndefined();
    const rows = await harness.conversations.store.messages(exchange.conversationId);
    expect(rows[1]).toMatchObject({ text: errorNotice('generator_unavailable', 'hu'), citedSources: null });
    expect(rows[1]!.trace).toMatchObject({ kind: 'error', errorCode: 'generator_unavailable', model: 'fake/generator' });
    // A failed exchange is not a completed turn: the next question in the conversation starts with an empty window
    await ask(harness, browser, EXAM_QUESTION, exchange.conversationId);
    expect(harness.calls.at(-1)!.prompt).not.toContain(errorNotice('generator_unavailable', 'hu'));
  });

  it('reports unavailable retrieval before any model call', async () => {
    const harness = createHarness({ retrieve: async () => Promise.reject(new Error('embedding endpoint unreachable')) });
    const browser = await harness.login();
    const exchange = await ask(harness, browser, EXAM_QUESTION);
    expect(exchange.events).toEqual([{ type: 'error', code: 'retrieval_unavailable', message: errorNotice('retrieval_unavailable', 'hu') }]);
    expect(harness.calls).toHaveLength(0);
  });
});

describe('POST /api/chat: the stream and the session (Sections 7.6, 9 and 4.2)', () => {
  it('streams typed server-sent events, the sources before the first text, and names the stored message in done', async () => {
    const harness = createHarness();
    const browser = await harness.login();
    const response = await handleChat(browser.request('POST', '/api/chat', { body: { question: EXAM_QUESTION } }), harness.chatDeps);
    expect(response.status).toBe(200);
    for (const [name, value] of Object.entries(EVENT_STREAM_HEADERS)) expect(response.headers.get(name)).toBe(value);
    const conversationId = response.headers.get('x-conversation-id')!;

    const raw = await response.text();
    const blocks = raw.split('\n\n').filter(Boolean);
    const names = blocks.map(block => block.split('\n')[0]!);
    expect(names[0]).toBe('event: sources');
    expect(names.at(-1)).toBe('event: done');
    expect(names.slice(1, -1).every(name => name === 'event: text-delta')).toBe(true);
    expect(names.length).toBeGreaterThanOrEqual(3);
    for (const block of blocks) {
      const [eventLine, dataLine, ...rest] = block.split('\n');
      expect(rest).toEqual([]);
      expect(dataLine!.startsWith('data: ')).toBe(true);
      const event = JSON.parse(dataLine!.slice(6)) as ChatEvent;
      expect(`event: ${event.type}`).toBe(eventLine);
    }
    const events = blocks.map(block => JSON.parse(block.split('\n')[1]!.slice(6)) as ChatEvent);
    const sources = events[0] as Extract<ChatEvent, { type: 'sources' }>;
    expect(sources.sources.map(source => source.citation)).toEqual(sources.sources.map((_, i) => i + 1));
    const done = events.at(-1) as Extract<ChatEvent, { type: 'done' }>;

    // The stream ended after the turn was stored; the done event names the stored row and its sources are those cited
    const stored = await conversation(harness, browser, conversationId);
    expect(stored.messages[1]!.id).toBe(done.messageId);
    expect(stored.messages[1]!.citedSources!.map(source => source.citation)).toEqual(done.citations);
    expect(textOf(events)).toBe(stored.messages[1]!.text);
  });

  it('refuses a request without the session cookie or the CSRF double submit, through the real checks', async () => {
    const harness = createHarness();
    const browser = await harness.login();
    const noCsrf = await handleChat(browser.request('POST', '/api/chat', { body: { question: EXAM_QUESTION }, csrf: false }), harness.chatDeps);
    expect(noCsrf.status).toBe(403);
    await browser.logout();
    const loggedOut = await handleChat(browser.request('POST', '/api/chat', { body: { question: EXAM_QUESTION } }), harness.chatDeps);
    expect(loggedOut.status).toBe(401);
    expect(harness.calls).toHaveLength(0);
    expect(await harness.conversations.store.list(browser.user.id)).toEqual([]);
  });
});
