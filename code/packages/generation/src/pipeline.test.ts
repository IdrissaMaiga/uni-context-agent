import { describe, expect, it } from 'vitest';
import { createNeptunSimulator, createNeptunTools, linkSecrets, SIMULATOR_ACCOUNTS, SIMULATOR_PASSWORD, type NeptunLink } from '@rag/neptun';
import type { Generator } from '@rag/models';
import { block, contextOf, scriptedModel, trace, type ModelCall, type Reply } from './__fixtures__/models.ts';
import type { ChatEvent } from './events.ts';
import { REFUSAL_SENTENCE } from './not-found.ts';
import { answer, withheldTranslation, type AnswerDependencies, type AnswerRecord, type RetrievedContext } from './pipeline.ts';
import { TOOL_MISS_RULE } from './prompt.ts';

// The answer pipeline with a scripted model and the Neptun simulator: no request leaves the
// machine. The script stands in for the model's own choice of tools, so these tests check the
// routing the pipeline does around that choice, not the quality of a model.

const TODAY = '2026-10-14';
const WEDNESDAY = new Date('2026-10-14T08:00:00Z');

const regulation = block(1, { title: 'Tanulmányi és vizsgaszabályzat', text: 'A szakdolgozat késedelmes leadásának díja 4000 Ft.' });
const calendar = block(2, { title: 'A tanév rendje', text: 'A vizsgaidőszak 2026. december 14-én kezdődik.' });

function retrieval(result: Partial<RetrievedContext> = {}, seen: Array<{ query: string; language: string; filters: object }> = []) {
  return async (request: { query: string; language: 'hu' | 'en'; filters: object }) => {
    seen.push(request);
    return { context: contextOf([regulation, calendar]), trace: trace({ bestSimilarity: 0.91 }), ...result };
  };
}

function generatorOf(script: (call: ModelCall, step: number) => Reply, options: { servedBy?: string } = {}) {
  const { model, calls } = scriptedModel(script, options);
  const generator: Generator = { model, description: { backend: 'openrouter', model: 'fake/generator', provider: 'fake-provider' } };
  return { generator, calls };
}

async function collect(stream: AsyncIterable<ChatEvent>): Promise<ChatEvent[]> {
  const events: ChatEvent[] = [];
  for await (const event of stream) events.push(event);
  return events;
}

const textOf = (events: ChatEvent[]) => events.flatMap(event => (event.type === 'text-delta' ? [event.text] : [])).join('');
const doneOf = (events: ChatEvent[]) => events.find((event): event is Extract<ChatEvent, { type: 'done' }> => event.type === 'done');

async function linkedSimulator() {
  const port = createNeptunSimulator({ now: () => WEDNESDAY });
  const outcome = await port.authenticate({ neptunCode: SIMULATOR_ACCOUNTS.plain, password: SIMULATOR_PASSWORD });
  if (outcome.status !== 'linked') throw new Error('not linked');
  return { port, link: outcome.link as NeptunLink };
}

function deps(overrides: Partial<AnswerDependencies> & Pick<AnswerDependencies, 'generator'>): AnswerDependencies {
  return { retrieve: retrieval(), thresholds: { cosine: 0.8, rerank: null }, messageId: () => 'msg-1', ...overrides };
}

// A model that calls the tool a personal question needs, once, and otherwise answers from the
// latest tool result or from the first context block; it never calls a tool for a document question
function routingModel() {
  const personal: Array<[RegExp, string, object]> = [
    [/jegy|grade|kredit|credit/iu, 'get_grades', {}],
    [/órám|terem|class|room/iu, 'get_timetable', {}],
    [/vizsgá(i|m)|my exams/iu, 'get_exams', {}]
  ];
  return generatorOf(call => {
    const question = /"role":"user","content":\[\{"type":"text","text":"([^"]*)"/u.exec(call.prompt)?.[1] ?? '';
    const hasToolResult = call.prompt.includes('"role":"tool"');
    const route = personal.find(([pattern]) => pattern.test(question));
    if (route && call.toolNames.includes(route[1]) && !hasToolResult) return { toolCall: { name: route[1], input: route[2] } };
    if (hasToolResult) {
      const rows = JSON.parse(/"value":\{"rows":(\[.*?\])[,}]/u.exec(call.prompt)?.[1] ?? '[]') as Array<Record<string, unknown>>;
      if (rows.length === 0) return { text: [REFUSAL_SENTENCE.hu] };
      const row = rows.find(r => r.subjectCode === 'NSXHSFHBNF') ?? rows[0]!;
      return { text: [`A Neptun szerint: ${Object.values(row).join(', ')} `, '[Neptun].'] };
    }
    if (call.system.includes('<block number="1">')) return { text: ['A késedelmes leadás díja ', '4000 Ft [1]. ', 'A vizsgaidőszak december 14-én kezdődik [2].'] };
    return { text: [REFUSAL_SENTENCE.hu] };
  });
}

describe('answer pipeline: document questions', () => {
  it('retrieves in the language of the question, streams sources first, then sentences, then done', async () => {
    const seen: Array<{ query: string; language: string; filters: object }> = [];
    const { generator, calls } = routingModel();
    const records: AnswerRecord[] = [];
    const events = await collect(
      answer(
        { question: 'Mennyi a szakdolgozat késedelmes leadásának díja?', date: TODAY, filters: { programme: 'MI-BSc' } },
        deps({ generator, retrieve: retrieval({}, seen), onComplete: record => records.push(record) })
      )
    );

    expect(seen).toEqual([{ query: 'Mennyi a szakdolgozat késedelmes leadásának díja?', language: 'hu', filters: { programme: 'MI-BSc', date: TODAY } }]);
    expect(events.map(event => event.type)).toEqual(['sources', 'text-delta', 'text-delta', 'done']);
    const sources = events[0] as Extract<ChatEvent, { type: 'sources' }>;
    expect(sources.sources.map(source => [source.citation, source.title])).toEqual([[1, 'Tanulmányi és vizsgaszabályzat'], [2, 'A tanév rendje']]);
    expect(textOf(events)).toBe('A késedelmes leadás díja 4000 Ft [1]. A vizsgaidőszak december 14-én kezdődik [2].');
    expect(doneOf(events)).toEqual({
      type: 'done', messageId: 'msg-1', provider: 'fake-provider', model: 'fake/generator', branch: 'document', outcome: 'answer', citations: [1, 2], neptun: false
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.temperature).toBe(0);
    expect(calls[0]!.toolNames).toEqual([]);
    expect(records[0]).toMatchObject({ branch: 'document', outcome: 'answer', review: false, toolsCalled: [], gate: { passed: true, scale: 'cosine' } });
    expect(records[0]!.cited.map(entry => entry.chunkId)).toEqual(['chunk-1', 'chunk-2']);
    expect(records[0]!.retrievalTrace).not.toBeNull();
  });

  it('gives the not-found answer without a model call when the gate fails and no tools are attached', async () => {
    const { generator, calls } = routingModel();
    const events = await collect(
      answer({ question: 'What does the canteen serve today?', date: TODAY }, deps({ generator, retrieve: retrieval({ trace: trace({ bestSimilarity: 0.41 }) }) }))
    );

    expect(calls).toHaveLength(0);
    expect(events[0]).toEqual({ type: 'sources', sources: [] });
    const text = textOf(events);
    expect(text.startsWith(REFUSAL_SENTENCE.en)).toBe(true);
    expect(text).toContain('The closest sources I found are: Tanulmányi és vizsgaszabályzat; A tanév rendje.');
    expect(text).toMatch(/link your Neptun account on the profile page and ask again\.$/u);
    expect(doneOf(events)).toMatchObject({ provider: null, model: null, outcome: 'not_found', citations: [] });
    // The closest sources travel as entries for the sources panel, numbered apart from the text
    expect(doneOf(events)!.closest!.map(entry => [entry.citation, entry.title, entry.url])).toEqual([
      [1, 'Tanulmányi és vizsgaszabályzat', 'https://uni-obuda.hu/doc-1.pdf'],
      [2, 'A tanév rendje', 'https://uni-obuda.hu/doc-2.pdf']
    ]);
    expect(text).not.toMatch(/\[\d+\]/u);
  });

  it('replaces a streamed answer that cites nothing with the not-found answer on the done event', async () => {
    const { generator } = generatorOf(() => ({ text: ['A vizsgadíj 12 000 Ft, ', 'és online kell befizetni.'] }));
    const records: AnswerRecord[] = [];
    const events = await collect(answer({ question: 'Mennyi a vizsgadíj?', date: TODAY }, deps({ generator, onComplete: record => records.push(record) })));

    expect(textOf(events)).toBe('A vizsgadíj 12 000 Ft, és online kell befizetni.');
    const done = doneOf(events)!;
    expect(done.outcome).toBe('not_found');
    expect(done.replace?.reason).toBe('ungrounded');
    expect(done.replace?.text.startsWith(REFUSAL_SENTENCE.hu)).toBe(true);
    expect(records[0]).toMatchObject({ outcome: 'not_found', replaced: 'ungrounded', review: true, closest: [] });
    // The gate passed, so there are no closest sources to show
    expect(done.closest).toBeUndefined();
  });

  it('reports an unavailable generator with a notice in the language of the question', async () => {
    const { generator } = generatorOf(() => ({ error: 'No endpoints found matching your data policy' }));
    const records: AnswerRecord[] = [];
    const events = await collect(answer({ question: 'When does the exam period start?', date: TODAY }, deps({ generator, onComplete: record => records.push(record) })));

    expect(events.at(-1)).toEqual({ type: 'error', code: 'generator_unavailable', message: 'The answering model is not available at the moment. Please try again later.' });
    expect(doneOf(events)).toBeUndefined();
    expect(records[0]).toMatchObject({ outcome: 'error', errorCode: 'generator_unavailable', text: null });
  });

  it('reports unavailable retrieval and never answers from BM25 alone', async () => {
    const { generator, calls } = routingModel();
    const failing = async () => Promise.reject(new Error('embedding endpoint unreachable'));
    const events = await collect(answer({ question: 'Mikor kezdődik a vizsgaidőszak?', date: TODAY }, deps({ generator, retrieve: failing })));
    expect(events).toEqual([{ type: 'error', code: 'retrieval_unavailable', message: 'A dokumentumkeresés most nem érhető el. Kérlek, próbáld újra később.' }]);
    expect(calls).toHaveLength(0);
  });

  it('refuses to answer on an uncalibrated threshold instead of disabling the gate', async () => {
    const { generator, calls } = routingModel();
    const events = await collect(answer({ question: 'Mikor kezdődik a vizsgaidőszak?', date: TODAY }, deps({ generator, thresholds: { cosine: null, rerank: null } })));
    expect(events).toEqual([expect.objectContaining({ type: 'error', code: 'retrieval_unavailable' })]);
    expect(calls).toHaveLength(0);
  });
});

describe('answer pipeline: the tool loop with the simulator', () => {
  async function personalDeps(overrides: Partial<AnswerDependencies> = {}) {
    const { port, link } = await linkedSimulator();
    const { generator, calls } = routingModel();
    const tools = createNeptunTools(port, () => link);
    return { link, calls, deps: deps({ generator, tools, secrets: () => linkSecrets(link), ...overrides }) };
  }

  it('routes a personal question to its tool and grounds the answer on the rows with the marker', async () => {
    const { calls, deps: d } = await personalDeps({ retrieve: retrieval({ trace: trace({ bestSimilarity: 0.35 }) }) });
    const records: AnswerRecord[] = [];
    const events = await collect(answer({ question: 'Hány kreditem van eddig?', date: TODAY }, { ...d, onComplete: record => records.push(record) }));

    // The gate failed, so no block reaches the prompt, but with tools the model is still called
    expect(events[0]).toEqual({ type: 'sources', sources: [] });
    expect(calls[0]!.system).toContain('Document evidence insufficient');
    expect(calls[0]!.toolNames.sort()).toEqual(['get_exams', 'get_grades', 'get_messages', 'get_profile', 'get_registered_subjects', 'get_timetable']);
    expect(events.filter(event => event.type === 'tool-status')).toEqual([
      { type: 'tool-status', tool: 'get_grades', status: 'running' },
      { type: 'tool-status', tool: 'get_grades', status: 'done', rows: 15 }
    ]);
    expect(textOf(events)).toContain('[Neptun]');
    expect(doneOf(events)).toMatchObject({ branch: 'personal', outcome: 'answer', neptun: true, citations: [] });
    expect(doneOf(events)!.replace).toBeUndefined();
    // A personal answer keeps no retrieval trace
    expect(records[0]).toMatchObject({ branch: 'personal', toolsCalled: ['get_grades'], retrievalTrace: null });
  });

  it('answers a document question from the context without calling a tool, even with tools attached', async () => {
    const { calls, deps: d } = await personalDeps();
    const events = await collect(answer({ question: 'Mennyi a szakdolgozat késedelmes leadásának díja?', date: TODAY }, d));
    expect(calls).toHaveLength(1);
    expect(events.some(event => event.type === 'tool-status')).toBe(false);
    expect(doneOf(events)).toMatchObject({ branch: 'document', outcome: 'answer', citations: [1, 2], neptun: false });
  });

  it('answers the room of a class from Neptun over a stale timetable chunk', async () => {
    // A deliberately stale corpus chunk that names another room for the same laboratory
    const stale = block(1, { title: 'Órarend 2026/27/1 (export)', text: 'Haladó szoftverfejlesztés labor, L3 csoport: szerda 12:00, BA.0.10.' });
    const { calls, deps: d } = await personalDeps({ retrieve: retrieval({ context: contextOf([stale]), trace: trace({ bestSimilarity: 0.88 }) }) });
    const events = await collect(answer({ question: 'Melyik teremben lesz ma a Haladó szoftverfejlesztés órám?', date: TODAY }, d));

    expect(calls[0]!.system).toContain('takes precedence');
    expect(calls[0]!.system).toContain('BA.0.10');
    // The tool result reaches the model after the stale block, and the answer gives the Neptun room
    expect(calls[1]!.prompt).toContain('BC.1.14');
    const text = textOf(events);
    expect(text).toContain('BC.1.14');
    expect(text).not.toContain('BA.0.10');
    expect(doneOf(events)).toMatchObject({ branch: 'personal', neptun: true });
  });

  it('stops after three tool steps and makes the model answer', async () => {
    const { port, link } = await linkedSimulator();
    // A model that would call a tool for ever unless the tools are switched off
    const { generator, calls } = generatorOf(call =>
      JSON.stringify(call.toolChoice).includes('none') ? { text: ['A harmadik félévben vagy [Neptun].'] } : { toolCall: { name: 'get_profile', input: {} } }
    );
    const events = await collect(answer({ question: 'Hányadik félévben vagyok?', date: TODAY }, deps({ generator, tools: createNeptunTools(port, () => link) })));

    expect(events.filter(event => event.type === 'tool-status' && event.status === 'running')).toHaveLength(3);
    expect(calls).toHaveLength(4);
    expect(JSON.stringify(calls[3]!.toolChoice)).toContain('none');
    expect(doneOf(events)).toMatchObject({ branch: 'personal', outcome: 'answer' });
  });

  it('grounds a [Neptun] answer on a tool that answered with no rows', async () => {
    const { port, link } = await linkedSimulator();
    const { generator } = generatorOf((call, step) => (step === 1 ? { toolCall: { name: 'get_timetable', input: { from: '2026-12-14', to: '2026-12-20' } } } : { text: ['Azon a héten nincs órád [Neptun].'] }));
    const events = await collect(
      answer({ question: 'Milyen óráim lesznek december 14. és 20. között?', date: TODAY }, deps({ generator, tools: createNeptunTools(port, () => link), retrieve: retrieval({ trace: trace({ bestSimilarity: 0.3 }) }) }))
    );
    expect(events).toContainEqual({ type: 'tool-status', tool: 'get_timetable', status: 'done', rows: 0 });
    // The empty week is a fact read from Neptun, not a gap in the documents
    expect(doneOf(events)).toMatchObject({ branch: 'personal', outcome: 'answer' });
    expect(doneOf(events)!.replace).toBeUndefined();
  });

  it('keeps the statement that the messages read hold no such announcement, with what they do hold', async () => {
    const { port, link } = await linkedSimulator();
    const text = [
      'A Neptunból beolvasott 3, dátumot vagy határidőt tartalmazó üzenet (a legutóbbi legfeljebb 50 közül) egyike sem jelzi a tavaszi tárgyfelvétel kezdetét [Neptun]. ',
      'A legközelebbi dátumot említő üzenet: Tutorálás: jelentkezés, a jelentkezési határidő 2026.10.30. [Neptun].'
    ];
    const { generator, calls } = generatorOf((call, step) => (step === 1 ? { toolCall: { name: 'get_messages', input: {} } } : { text }));
    const events = await collect(
      answer(
        { question: 'A Neptun-üzeneteim szerint mikor kezdődik a tavaszi tárgyfelvétel?', date: TODAY },
        deps({ generator, tools: createNeptunTools(port, () => link), secrets: () => linkSecrets(link), retrieve: retrieval({ trace: trace({ bestSimilarity: 0.3 }) }) })
      )
    );
    // The rule reaches the model, with the flag of the failed gate and its exception
    expect(calls[0]!.system).toContain(TOOL_MISS_RULE);
    expect(calls[0]!.system).toContain('except where the rule on a tool result without the item asked for applies');
    // The result the model reads carries the sentences of each message and what the tool read
    expect(calls[1]!.prompt).toContain('"read":{"latestMessages":50,"withDateOrDeadline":3}');
    expect(calls[1]!.prompt).toContain('"sentences":["Exam registration for the winter exam period opens on December 1, 2026."]');
    expect(events).toContainEqual({ type: 'tool-status', tool: 'get_messages', status: 'done', rows: 3 });
    // Not a refusal: the answer stays, as a personal answer, and no closest source is named
    expect(textOf(events)).toBe(text.join(''));
    const done = doneOf(events)!;
    expect(done).toMatchObject({ branch: 'personal', outcome: 'answer', neptun: true, citations: [] });
    expect(done.replace).toBeUndefined();
    expect('closest' in done).toBe(false);
  });

  it('reports a failed tool call by name only and answers without it', async () => {
    const { port, link } = await linkedSimulator();
    await port.logout(link);
    const { generator } = generatorOf((call, step) => (step === 1 ? { toolCall: { name: 'get_exams', input: {} } } : { text: [REFUSAL_SENTENCE.hu] }));
    const events = await collect(answer({ question: 'Mikor vannak a vizsgáim?', date: TODAY }, deps({ generator, tools: createNeptunTools(port, () => link) })));
    expect(events).toContainEqual({ type: 'tool-status', tool: 'get_exams', status: 'failed' });
    expect(doneOf(events)).toMatchObject({ outcome: 'not_found', branch: 'document' });
  });

  it('refuses a request that carries the Neptun code of the linked student, before the model sees it', async () => {
    const { link, calls, deps: d } = await personalDeps();
    const events = await collect(answer({ question: `A Neptun-kódom ${link.neptunCode}. Mik a jegyeim?`, date: TODAY }, d));
    expect(calls).toHaveLength(0);
    expect(events.at(-1)).toMatchObject({ type: 'error', code: 'payload_refused' });
  });
});

describe('answer pipeline: follow-ups, identifiers and the payload refusal before retrieval', () => {
  // The scripted streaming model of the answer, with a generate call for the rewrite beside it
  function withRewrite(rewrite: string | Error, rewrites: any[] = []) {
    const { generator, calls } = routingModel();
    const streaming = generator.model as any;
    const model = {
      specificationVersion: streaming.specificationVersion,
      provider: 'fake',
      modelId: 'fake-generator',
      supportedUrls: {},
      doStream: (options: any) => streaming.doStream(options),
      doGenerate: async (options: any) => {
        rewrites.push(options);
        if (rewrite instanceof Error) throw rewrite;
        return {
          content: [{ type: 'text', text: rewrite }],
          finishReason: { unified: 'stop', raw: 'stop' },
          usage: { inputTokens: { total: 5, noCache: 5, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 5, text: 5, reasoning: 0 } },
          warnings: []
        };
      }
    } as unknown as Generator['model'];
    return { generator: { ...generator, model }, calls, rewrites };
  }

  const history = [{ question: 'Mi az Operációs rendszerek (NKXOR1HBNF) előfeltétele?', answer: 'A Számítógép hálózatok [1].' }];

  it('rewrites a follow-up for retrieval, answers the question as asked and records the rewrite', async () => {
    const seen: Array<{ query: string; exactTerms?: readonly string[] }> = [];
    const rewrites: any[] = [];
    const { generator, calls } = withRewrite('Hány kreditet ér az Operációs rendszerek (NKXOR1HBNF) tárgy?', rewrites);
    const records: AnswerRecord[] = [];
    await collect(answer({ question: 'És hány kreditet ér?', history, date: TODAY }, deps({ generator, retrieve: retrieval({}, seen as never), onComplete: r => records.push(r) })));

    expect(rewrites).toHaveLength(1);
    expect(rewrites[0].providerOptions).toEqual({ openrouter: { reasoning: { effort: 'minimal' } } });
    expect(JSON.stringify(rewrites[0].prompt)).toContain('Follow-up question: És hány kreditet ér?');
    expect(JSON.stringify(rewrites[0].prompt)).toContain('NKXOR1HBNF');
    expect(seen[0]).toMatchObject({ query: 'Hány kreditet ér az Operációs rendszerek (NKXOR1HBNF) tárgy?', exactTerms: ['nkxor1hbnf'] });
    // The answer replies to the question the student asked, after the window
    expect(calls[0]!.prompt).toContain('"text":"És hány kreditet ér?"');
    expect(calls[0]!.prompt).not.toContain('Hány kreditet ér az Operációs');
    expect(records[0]!.retrievalTrace!.rewrite).toEqual({ query: 'Hány kreditet ér az Operációs rendszerek (NKXOR1HBNF) tárgy?', withheld: false, error: null });
  });

  it('lets a follow-up pass a failed gate when its context holds a chunk the answer before it cited', async () => {
    const low = retrieval({ trace: trace({ bestSimilarity: 0.41 }) });
    const cited = [{ ...history[0]!, citedChunkIds: ['chunk-2'] }];
    const { generator, calls } = withRewrite('Hány kreditet ér az Operációs rendszerek (NKXOR1HBNF) tárgy?');
    const records: AnswerRecord[] = [];
    const events = await collect(answer({ question: 'És hány kreditet ér?', history: cited, date: TODAY }, deps({ generator, retrieve: low, onComplete: r => records.push(r) })));

    // The model is called with the context blocks, as after a gate that passed by score
    expect(calls).toHaveLength(1);
    expect(calls[0]!.prompt).toContain('<block number=\\"1\\">');
    expect(events[0]).toMatchObject({ type: 'sources' });
    expect((events[0] as Extract<ChatEvent, { type: 'sources' }>).sources).toHaveLength(2);
    expect(records[0]!.gate).toEqual({ passed: true, scale: 'cosine', score: 0.41, threshold: 0.8, continuity: true });
  });

  it('keeps the gate closed for a follow-up without a cited chunk in its context, and for a first question', async () => {
    const low = retrieval({ trace: trace({ bestSimilarity: 0.41 }) });
    const records: AnswerRecord[] = [];
    // The answer before cited a chunk that the follow-up does not retrieve
    const elsewhere = [{ ...history[0]!, citedChunkIds: ['chunk-9'] }];
    const first = withRewrite('Hány kreditet ér az Operációs rendszerek (NKXOR1HBNF) tárgy?');
    await collect(answer({ question: 'És hány kreditet ér?', history: elsewhere, date: TODAY }, deps({ generator: first.generator, retrieve: low, onComplete: r => records.push(r) })));
    // Only the turn directly before the question counts
    const older = [{ ...history[0]!, citedChunkIds: ['chunk-1'] }, { question: 'És a menza?', answer: 'Nem találtam.' }];
    const second = withRewrite('Hány kreditet ér az Operációs rendszerek (NKXOR1HBNF) tárgy?');
    await collect(answer({ question: 'És hány kreditet ér?', history: older, date: TODAY }, deps({ generator: second.generator, retrieve: low, onComplete: r => records.push(r) })));
    // A question without history has nothing to continue
    const third = withRewrite('unused');
    await collect(answer({ question: 'Hány kreditet ér az Operációs rendszerek?', date: TODAY }, deps({ generator: third.generator, retrieve: low, onComplete: r => records.push(r) })));

    expect(first.calls).toHaveLength(0);
    expect(second.calls).toHaveLength(0);
    expect(third.calls).toHaveLength(0);
    expect(records.map(record => [record.outcome, record.gate?.passed, record.gate?.continuity])).toEqual([
      ['not_found', false, undefined],
      ['not_found', false, undefined],
      ['not_found', false, undefined]
    ]);
  });

  it('makes no rewrite call for a first question, and passes no identifiers where there are none', async () => {
    const seen: Array<{ query: string; exactTerms?: readonly string[] }> = [];
    const rewrites: any[] = [];
    const { generator } = withRewrite('unused', rewrites);
    const records: AnswerRecord[] = [];
    await collect(answer({ question: 'Mikor kezdődik a vizsgaidőszak?', date: TODAY }, deps({ generator, retrieve: retrieval({}, seen as never), onComplete: r => records.push(r) })));
    expect(rewrites).toHaveLength(0);
    expect(seen[0]).toEqual({ query: 'Mikor kezdődik a vizsgaidőszak?', language: 'hu', filters: { date: TODAY } });
    expect(records[0]!.retrievalTrace!.rewrite).toBeUndefined();
  });

  it('keeps a rewrite over a personal turn out of the trace, and searches the question when the rewrite fails', async () => {
    const records: AnswerRecord[] = [];
    const personal = [{ question: 'Mik a jegyeim?', answer: 'Analízis I: 4 [Neptun].', personal: true }];
    await collect(answer({ question: 'És mikor van a vizsgaidőszak?', history: personal, date: TODAY }, deps({ generator: withRewrite('Mikor van a vizsgaidőszak?').generator, onComplete: r => records.push(r) })));
    expect(records[0]!.retrievalTrace!.rewrite).toEqual({ query: null, withheld: true, error: null });

    const seen: Array<{ query: string }> = [];
    await collect(answer({ question: 'És hány kreditet ér?', history, date: TODAY }, deps({ generator: withRewrite(new Error('rate limited')).generator, retrieve: retrieval({}, seen as never), onComplete: r => records.push(r) })));
    expect(seen[0]!.query).toBe('És hány kreditet ér?');
    expect(records[1]!.retrievalTrace!.rewrite).toMatchObject({ query: null, error: 'rate limited' });
  });

  it('refuses a question with the Neptun code before retrieval, so it reaches no embedding endpoint either', async () => {
    const { link } = await linkedSimulator();
    const seen: unknown[] = [];
    const { generator, calls, rewrites } = withRewrite('x');
    // A link without granted tools: the secrets are still checked
    const events = await collect(
      answer({ question: `Mi a ${link.neptunCode} kódú hallgató vizsgaidőszaka?`, date: TODAY }, deps({ generator, secrets: () => linkSecrets(link), retrieve: retrieval({}, seen as never) }))
    );
    expect(seen).toHaveLength(0);
    expect(calls).toHaveLength(0);
    expect(rewrites).toHaveLength(0);
    expect(events.at(-1)).toMatchObject({ type: 'error', code: 'payload_refused' });
    // The same holds for a code inside the conversation window
    const again = await collect(
      answer({ question: 'És mikor?', history: [{ question: `A kódom ${link.neptunCode}`, answer: 'Rendben.' }], date: TODAY }, deps({ generator, secrets: () => linkSecrets(link), retrieve: retrieval({}, seen as never) }))
    );
    expect(seen).toHaveLength(0);
    expect(again.at(-1)).toMatchObject({ type: 'error', code: 'payload_refused' });
  });
});

describe('answer pipeline: what a conversation with a personal turn may store', () => {
  const personalWindow = [{ question: 'Mik a jegyeim?', answer: 'Analízis I: 4 [Neptun].', personal: true }];

  it('withholds the translation of a withheld rewrite from the trace', async () => {
    const records: AnswerRecord[] = [];
    const crossLingual = { query: 'When is my Analysis exam period?', language: 'en' as const, bestSimilarity: 0.9, error: null, translateMs: 3 };
    const { generator } = routingModel();
    await collect(
      answer(
        { question: 'És mikor van a vizsgaidőszak?', history: personalWindow, date: TODAY },
        deps({ generator, retrieve: retrieval({ trace: { ...trace({ bestSimilarity: 0.91 }), crossLingual } }), onComplete: r => records.push(r) })
      )
    );
    expect(records[0]!.retrievalTrace!.rewrite).toMatchObject({ query: null, withheld: true });
    expect(records[0]!.retrievalTrace!.crossLingual).toMatchObject({ query: null, withheld: true, bestSimilarity: 0.9 });
    expect(withheldTranslation({ ...trace(), crossLingual })).toEqual({ ...trace(), crossLingual });
  });

  it('keeps an answer over a window with a personal turn for the session only', async () => {
    const records: AnswerRecord[] = [];
    const { generator } = routingModel();
    await collect(answer({ question: 'És mikor van a vizsgaidőszak?', history: personalWindow, date: TODAY }, deps({ generator, onComplete: r => records.push(r) })));
    await collect(answer({ question: 'Mikor van a vizsgaidőszak?', date: TODAY }, deps({ generator: routingModel().generator, onComplete: r => records.push(r) })));
    expect(records.map(r => [r.branch, r.sessionOnly])).toEqual([
      ['document', true],
      ['document', false]
    ]);
  });

  it('does not offer the Neptun link to a student who has one, even without granted scopes', async () => {
    const { link } = await linkedSimulator();
    const { generator } = routingModel();
    const low = retrieval({ trace: trace({ bestSimilarity: 0.3 }) });
    const linked = await collect(answer({ question: 'Mennyi a parkolási díj?', date: TODAY }, deps({ generator, retrieve: low, secrets: () => linkSecrets(link) })));
    const unlinked = await collect(answer({ question: 'Mennyi a parkolási díj?', date: TODAY }, deps({ generator, retrieve: low })));
    expect(textOf(linked)).toContain(REFUSAL_SENTENCE.hu);
    expect(textOf(linked)).not.toContain('profil oldalon');
    expect(textOf(unlinked)).toContain('profil oldalon');
  });
});

describe('answer pipeline: the endpoint that served the answer', () => {
  it('records the endpoint the response names instead of the configured list, and the configuration when none is named', async () => {
    const named = generatorOf(() => ({ text: ['Válasz [1].'] }), { servedBy: 'near-ai/fp8' });
    named.generator.description.provider = 'inceptron/fp8,near-ai/fp8';
    const records: AnswerRecord[] = [];
    const events = await collect(answer({ question: 'Mikor van a vizsgaidőszak?', date: TODAY }, deps({ generator: named.generator, onComplete: r => records.push(r) })));
    expect(doneOf(events)).toMatchObject({ outcome: 'answer', provider: 'near-ai/fp8' });
    expect(records[0]).toMatchObject({ provider: 'near-ai/fp8' });
    // The answer asks for minimal reasoning like every other call
    expect(named.calls[0]!.providerOptions).toEqual({ openrouter: { reasoning: { effort: 'minimal' } } });

    const unnamed = generatorOf(() => ({ text: ['Válasz [1].'] }));
    const plain = await collect(answer({ question: 'Mikor van a vizsgaidőszak?', date: TODAY }, deps({ generator: unnamed.generator })));
    expect(doneOf(plain)).toMatchObject({ provider: 'fake-provider' });
  });
});
