// The answer probe (its runs in docs/probes/): every probe goes through the production chat path in
// process, exactly as POST /api/chat answers a student without a Neptun link: the retrieval service
// the chat builds from the active configuration (apps/web/lib/chat/retrieval.ts), the generator of
// the configuration, and the answer pipeline of the generation package with the evidence gate, the
// grounded prompt and the post-check. The answer is then graded against the expected answer by a
// judge model, and each failure is assigned to the stage that caused it.
//
// Usage: pnpm --filter @rag/eval answer-probe --label <label> [--probes <file>] [--only <id,id>]
//        [--no-judge] [--date <yyyy-mm-dd>]
// Writes docs/probes/<date>-<label>/results.jsonl and summary.md and prints a one-line summary.
// DATABASE_URL (the tunnel on the laptop), FILES_DIR, OPENROUTER_API_KEY and GENERATOR_* come
// from code/.env. Nothing is written to the database.

import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { createDb, loadContextChunks, type Db } from '@rag/db';
import { answer, type AnswerRecord, type RetrievedContext } from '@rag/generation';
import { createGenerator, ROUTING_POLICY } from '@rag/models';
import { detectLanguage } from '@rag/retrieval';
import { isGeneratorConfigured, loadGeneratorConfig, OPENROUTER_URL, readProjectEnv, type Language } from '@rag/shared';
import { todayInBudapest } from '../../../../apps/web/lib/chat/date.ts';
import { chatRetrievalOptions, retrievalService } from '../../../../apps/web/lib/chat/retrieval.ts';
import {
  bestExpectedRank,
  classifyStage,
  contextCoverage,
  crossLingualOnly,
  gradeWithoutJudge,
  JUDGE_SYSTEM,
  judgeUserMessage,
  loadProbes,
  parseJudgeVerdict,
  probeOutcome,
  probeSpanGroups,
  probeSummaryLine,
  probeSummaryMarkdown,
  type Probe,
  type ProbeChunk,
  type ProbeResult
} from '../answer-probe.ts';
import { gapIsBlankIn } from '../harness.ts';
import { loadSnapshotTexts } from '../snapshot-texts.ts';

const CODE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const DEFAULT_PROBES = 'docs/probes/answer-probes-2026-10-19.jsonl';
// The pinned endpoints of the generator and the judge are rate-limited upstream at times (HTTP 429
// from a shared pool), so a question or a verdict is tried again after a pause
const MAX_ATTEMPTS = 5;
const RETRY_PAUSE_MS = 45_000;
export const JUDGE_MODEL = { model: 'google/gemma-4-31b-it', provider: 'parasail/fp8' } as const;
const log = (message: string) => console.error(`[answer-probe] ${message}`);
const posix = (path: string) => relative(CODE_ROOT, path).split('\\').join('/');

// The cost and serving provider of the requests one question makes, read from OpenRouter's usage
// accounting, which the metered fetch asks for on every request of the generator
interface Usage {
  usd: number;
  promptTokens: number;
  completionTokens: number;
  calls: number;
  servedBy: string | null;
  pending: Array<Promise<void>>;
}

const newUsage = (): Usage => ({ usd: 0, promptTokens: 0, completionTokens: 0, calls: 0, servedBy: null, pending: [] });

function addUsage(usage: Usage, payload: { provider?: unknown; usage?: { cost?: unknown; prompt_tokens?: unknown; completion_tokens?: unknown } }): void {
  if (typeof payload.provider === 'string') usage.servedBy = payload.provider;
  if (payload.usage) {
    usage.usd += typeof payload.usage.cost === 'number' ? payload.usage.cost : 0;
    usage.promptTokens += typeof payload.usage.prompt_tokens === 'number' ? payload.usage.prompt_tokens : 0;
    usage.completionTokens += typeof payload.usage.completion_tokens === 'number' ? payload.usage.completion_tokens : 0;
  }
}

async function readUsage(stream: ReadableStream<Uint8Array>, usage: Usage): Promise<void> {
  const text = await new Response(stream).text();
  const payloads = text.trimStart().startsWith('{') ? [text] : text.split('\n').flatMap(line => (line.startsWith('data:') ? [line.slice(5).trim()] : []));
  for (const payload of payloads) {
    if (!payload || payload === '[DONE]') continue;
    try {
      addUsage(usage, JSON.parse(payload));
    } catch {
      // a keepalive or a partial line carries no usage
    }
  }
}

// A fetch that asks OpenRouter for usage accounting and reads it from a copy of the response
function meteredFetch(current: () => Usage): typeof fetch {
  return async (input, init) => {
    let body = init?.body;
    if (typeof body === 'string') {
      try {
        body = JSON.stringify({ ...JSON.parse(body), usage: { include: true } });
      } catch {
        // not a JSON body: sent unchanged
      }
    }
    const response = await fetch(input, { ...init, ...(body !== undefined && { body }) });
    const usage = current();
    usage.calls++;
    if (!response.body) return response;
    const [forCaller, forMeter] = response.body.tee();
    usage.pending.push(readUsage(forMeter, usage).catch(() => undefined));
    return new Response(forCaller, { status: response.status, statusText: response.statusText, headers: response.headers });
  };
}

interface JudgeOutcome {
  text: string;
  usd: number;
  servedBy: string | null;
}

async function callJudge(apiKey: string, baseURL: string, system: string, user: string): Promise<JudgeOutcome> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const response = await fetch(`${baseURL}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model: JUDGE_MODEL.model,
        provider: { ...ROUTING_POLICY, order: [JUDGE_MODEL.provider], allow_fallbacks: false },
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user }
        ],
        temperature: 0,
        seed: 0,
        max_tokens: 200,
        usage: { include: true }
      }),
      signal: AbortSignal.timeout(90_000)
    });
    if (response.ok) {
      const json = (await response.json()) as { choices?: Array<{ message?: { content?: string } }>; usage?: { cost?: number }; provider?: string };
      return { text: json.choices?.[0]?.message?.content ?? '', usd: json.usage?.cost ?? 0, servedBy: json.provider ?? null };
    }
    lastError = new Error(`judge HTTP ${response.status}`);
    // A rate limit of the pinned endpoint is retried after a pause
    if (response.status !== 429 && response.status < 500) break;
    if (attempt < MAX_ATTEMPTS) await new Promise(done => setTimeout(done, RETRY_PAUSE_MS));
  }
  throw lastError;
}

interface Args {
  label: string;
  probes: string;
  only: string[] | null;
  judge: boolean;
  // Judges the answers of an existing run whose verdict failed, and writes its files again
  rejudge: boolean;
  // Continues a run whose process stopped, from the results it wrote so far
  resume: boolean;
  date: string;
}

function parseCliArgs(argv: string[]): Args {
  const { values } = parseArgs({
    args: argv,
    options: {
      label: { type: 'string' },
      probes: { type: 'string', default: DEFAULT_PROBES },
      only: { type: 'string' },
      'no-judge': { type: 'boolean', default: false },
      rejudge: { type: 'boolean', default: false },
      resume: { type: 'boolean', default: false },
      date: { type: 'string' }
    }
  });
  if (!values.label || !/^[a-z0-9-]+$/u.test(values.label)) throw new Error('give --label <label> (lower-case letters, digits and hyphens)');
  return {
    label: values.label,
    probes: values.probes!,
    only: values.only ? values.only.split(',').map(id => id.trim()) : null,
    judge: !values['no-judge'],
    rejudge: values.rejudge!,
    resume: values.resume!,
    date: values.date ?? todayInBudapest()
  };
}

async function documentLanguages(db: Db, hashes: readonly string[]): Promise<Map<string, Language>> {
  const rows = await db.documentVersion.findMany({ where: { contentHash: { in: [...hashes] } }, select: { contentHash: true, document: { select: { language: true } } } });
  return new Map(rows.map(row => [row.contentHash, row.document.language]));
}

const EOL = String.fromCharCode(10);
const LINE_BREAK = /\r?\n/u;

const stageOf = (r: ProbeResult) => classifyStage({ answerable: r.answerable, grade: r.judge.grade, outcome: r.outcome, inContext: r.expected.inContext, crossLingualOnly: r.expected.crossLingualOnly });

// Grades an answer that needs the judge; a declined answer was graded without it
async function judgeResult(result: ProbeResult, apiKey: string): Promise<void> {
  if (result.judge.grade !== 'unparsed' || result.outcome !== 'answer') return;
  try {
    const verdict = await callJudge(apiKey, OPENROUTER_URL, JUDGE_SYSTEM, judgeUserMessage(result, result.answer));
    const parsed = parseJudgeVerdict(verdict.text);
    result.judge = { grade: parsed.grade, reason: parsed.reason, usd: result.judge.usd + verdict.usd, servedBy: verdict.servedBy, judged: true };
  } catch (error) {
    result.judge.reason = `judge failed: ${(error as Error).message}`;
  }
}

async function rejudge(out: string, apiKey: string): Promise<void> {
  const file = join(out, 'results.jsonl');
  if (!existsSync(file)) throw new Error(`${posix(out)} holds no probe run`);
  const results = readFileSync(file, 'utf8').split(LINE_BREAK).filter(line => line.trim()).map(line => JSON.parse(line) as ProbeResult);
  for (const result of results) {
    if (result.judge.grade !== 'unparsed' || result.outcome !== 'answer') continue;
    await judgeResult(result, apiKey);
    result.stage = stageOf(result);
    log(`${result.id} rejudged: ${result.judge.grade} ${result.stage}`);
  }
  writeFileSync(file, results.map(r => JSON.stringify(r)).join(EOL) + EOL);
  const summary = join(out, 'summary.md');
  const header = existsSync(summary) ? readFileSync(summary, 'utf8').split(LINE_BREAK).slice(2, 4) : [];
  const label = basename(out);
  const body = probeSummaryMarkdown({ label, date: '', probeFile: '', configuration: '', generator: '', judge: '', crossLingual: false }, results).split(EOL);
  // The rejudged summary keeps the run description of its first writing
  writeFileSync(summary, [body[0], '', ...header, ...body.slice(4)].join(EOL));
  console.log(`${probeSummaryLine(label, results)}; files in ${posix(out)}`);
}

async function main(): Promise<void> {
  const args = parseCliArgs(process.argv.slice(2));
  const env = readProjectEnv();
  if (!isGeneratorConfigured(env)) throw new Error('GENERATOR_MODEL is not set in code/.env');
  if (!env.OPENROUTER_API_KEY) throw new Error('OPENROUTER_API_KEY is not set in code/.env');
  const out = resolve(CODE_ROOT, 'docs/probes', `${args.date}-${args.label}`);
  if (args.rejudge) {
    await rejudge(out, env.OPENROUTER_API_KEY);
    return;
  }
  if (existsSync(join(out, 'results.jsonl'))) throw new Error(`${posix(out)} already holds a probe run; a run directory is never written over`);

  const all = loadProbes(resolve(CODE_ROOT, args.probes));
  const probes = args.only ? all.filter(p => args.only!.includes(p.id)) : all;
  if (probes.length === 0) throw new Error('no probe selected');
  const snapshot = loadSnapshotTexts(CODE_ROOT);
  const gapIsBlank = gapIsBlankIn(snapshot.texts);

  const db = createDb();
  let usage = newUsage();
  try {
    const generatorConfig = loadGeneratorConfig(env);
    const generator = createGenerator(generatorConfig, { fetch: meteredFetch(() => usage) });
    // The chat's retrieval service, with the chat's options (the cross-lingual query among them),
    // and the generator as the chat passes it
    const options = chatRetrievalOptions(env);
    const retrieval = await retrievalService(db, env, { ...options, generator });
    if (!retrieval.ready) throw new Error(`the chat's retrieval service is not ready: ${retrieval.reason}`);
    const active = await db.activeConfiguration.findUniqueOrThrow({ where: { id: 1 }, include: { chunkConfiguration: true, embeddingConfiguration: true } });
    const configuration = `${active.chunkConfiguration.name} with ${active.embeddingConfiguration.name}, ${active.retrievalMethod}, N = ${active.candidates}, k = ${active.rrfK}, budget ${active.contextTokenBudget} tokens, reranking ${active.rerankingEnabled ? 'on' : 'off'}, evidence threshold ${active.embeddingConfiguration.threshold}; chat additions: upcoming documents ${options.upcomingDocuments ? 'on' : 'off'}, language preference ${options.languagePreference}`;
    const languages = await documentLanguages(db, [...new Set(probes.flatMap(p => p.groups.flatMap(g => g.units.map(u => u.document))))]);
    log(`${probes.length} probes, ${configuration}, cross-lingual query ${options.crossLingual ? 'on' : 'off'}, generator ${generatorConfig.model}, date ${args.date}`);

    // Each result is appended as it is made, so that a lost tunnel or an upstream outage does not
    // lose the questions already answered; --resume continues from them
    mkdirSync(out, { recursive: true });
    const partial = join(out, 'results.partial.jsonl');
    if (existsSync(partial) && !args.resume) throw new Error(`${posix(partial)} exists: continue it with --resume or remove it`);
    const results: ProbeResult[] = existsSync(partial) ? readFileSync(partial, 'utf8').split(LINE_BREAK).filter(line => line.trim()).map(line => JSON.parse(line) as ProbeResult) : [];
    if (results.length > 0) log(`resuming after ${results.length} answered probes`);
    for (const probe of probes) {
      if (results.some(r => r.id === probe.id)) continue;
      // An unavailable generator (an upstream rate limit of the pinned endpoint) says nothing about
      // the answer, so the probe is repeated after a pause, up to three attempts, and the attempts are kept
      let result: ProbeResult;
      let attempts = 0;
      let costOfFailures = 0;
      for (;;) {
        attempts++;
        usage = newUsage();
        result = await runProbe(probe, { db, retrieval, generator, date: args.date, gapIsBlank, snapshotTexts: snapshot.texts, languages, usage: () => usage });
        if (result.outcome !== 'error' || attempts >= MAX_ATTEMPTS) break;
        costOfFailures += result.generation.usd;
        log(`${probe.id}: the generator was unavailable (attempt ${attempts}); retrying in ${RETRY_PAUSE_MS / 1000} s`);
        await new Promise(done => setTimeout(done, RETRY_PAUSE_MS));
      }
      result.attempts = attempts;
      result.generation.usd += costOfFailures;
      if (args.judge) await judgeResult(result, env.OPENROUTER_API_KEY);
      result.stage = stageOf(result);
      results.push(result);
      appendFileSync(partial, JSON.stringify(result) + EOL);
      log(`${probe.id} ${result.outcome} ${result.judge.grade} ${result.stage} (${Math.round(result.latencyMs)} ms)`);
    }

    const order = new Map(probes.map((probe, i) => [probe.id, i]));
    results.sort((x, y) => order.get(x.id)! - order.get(y.id)!);
    writeFileSync(join(out, 'results.jsonl'), results.map(r => JSON.stringify(r)).join(EOL) + EOL, { flag: 'wx' });
    rmSync(partial);
    writeFileSync(
      join(out, 'summary.md'),
      probeSummaryMarkdown(
        {
          label: args.label,
          date: args.date,
          probeFile: args.probes,
          configuration,
          generator: `${generatorConfig.model}${generatorConfig.backend === 'openrouter' ? ` on ${generatorConfig.provider} in order` : ' (local)'}`,
          judge: `${JUDGE_MODEL.model} pinned to ${JUDGE_MODEL.provider}`,
          crossLingual: options.crossLingual
        },
        results
      ),
      { flag: 'wx' }
    );
    console.log(`${probeSummaryLine(args.label, results)}; files in ${posix(out)}`);
  } finally {
    await db.$disconnect();
  }
}

interface ProbeContext {
  db: Db;
  retrieval: Extract<Awaited<ReturnType<typeof retrievalService>>, { ready: true }>;
  generator: ReturnType<typeof createGenerator>;
  date: string;
  gapIsBlank: ReturnType<typeof gapIsBlankIn>;
  snapshotTexts: ReturnType<typeof loadSnapshotTexts>['texts'];
  languages: Map<string, Language>;
  usage: () => Usage;
}

async function runProbe(probe: Probe, ctx: ProbeContext): Promise<ProbeResult> {
  let retrieved: RetrievedContext | null = null;
  let record: AnswerRecord | null = null;
  let streamed = '';
  let replacement: string | null = null;
  const started = performance.now();
  // The request as the chat's prepare() builds it for a student without a profile or Neptun link
  for await (const event of answer(
    { question: probe.question, ...(probe.history && { history: probe.history }), date: ctx.date, filters: {}, fallbackLanguage: 'hu', profile: null },
    {
      retrieve: async request => (retrieved = await ctx.retrieval.retrieve(request)),
      thresholds: ctx.retrieval.thresholds,
      generator: ctx.generator,
      onComplete: done => (record = done)
    }
  )) {
    if (event.type === 'text-delta') streamed += event.text;
    else if (event.type === 'done' && event.replace) replacement = event.replace.text;
    else if (event.type === 'error') replacement = event.message;
  }
  const latencyMs = performance.now() - started;
  const usage = ctx.usage();
  // The usage accounting is secondary: a stream copy that does not end within 5 s is not waited for
  await Promise.race([Promise.all(usage.pending), new Promise(done => setTimeout(done, 5_000))]);
  const final = (replacement ?? streamed).trim();
  const done = record as AnswerRecord | null;
  if (!done) throw new Error(`${probe.id}: the pipeline completed without a record`);
  const got = retrieved as RetrievedContext | null;

  const blocks = got?.context.blocks ?? [];
  const asChunk = (chunk: { contentHash?: string; chunkId: string; bodyStart: number; bodyEnd: number; text: string }): ProbeChunk => ({
    chunkId: chunk.chunkId,
    document: chunk.contentHash ?? '',
    bodyStart: chunk.bodyStart,
    bodyEnd: chunk.bodyEnd,
    text: chunk.text
  });
  const { spanGroups, unlocated } = probeSpanGroups(probe, ctx.snapshotTexts);
  const coverage = contextCoverage(probe, spanGroups, blocks.map(asChunk), ctx.gapIsBlank);

  // Where the expected source ranked, kept or dropped (diagnosis of the budget and the language preference)
  const dropped = got?.context.dropped ?? [];
  const droppedChunks = probe.answerable && dropped.length > 0 ? await loadContextChunks(ctx.db, dropped.map(d => d.chunkId)).catch(() => []) : [];
  const droppedById = new Map(dropped.map(d => [d.chunkId, d]));
  const ranked = [
    ...blocks.map(block => ({ ...asChunk(block), rank: block.rank })),
    ...droppedChunks.map(chunk => ({ ...asChunk(chunk), rank: droppedById.get(chunk.chunkId)!.rank }))
  ];
  const bestRank = probe.answerable ? bestExpectedRank(spanGroups, ranked) : null;
  const bestRankDropReason = bestRank === null ? null : (dropped.find(d => d.rank === bestRank)?.reason ?? null);

  const outcome = probeOutcome(done);
  const preset = gradeWithoutJudge(probe, outcome);
  return {
    id: probe.id,
    group: probe.group,
    language: probe.language,
    docType: probe.docType,
    traits: probe.traits,
    answerable: probe.answerable,
    question: probe.question,
    expectedAnswer: probe.expectedAnswer,
    outcome,
    replaced: done.replaced,
    answer: final,
    answerLanguage: final ? detectLanguage(final.replace(/\[[^\]]*\]/gu, ' '), probe.language) : null,
    citations: done.cited.map(c => c.citation),
    invalidCitations: done.invalidCitations,
    cited: done.cited.map(c => ({ citation: c.citation, title: c.title })),
    gate: done.gate ? { passed: done.gate.passed, score: done.gate.score, threshold: done.gate.threshold } : null,
    context: blocks.map(block => ({
      citation: block.citation,
      rank: block.rank,
      title: block.title,
      language: block.language,
      section: block.headingPath.join(' > '),
      page: block.page,
      // In full, so that each statement of the answer can be checked against the passage it cites
      text: block.text
    })),
    expected: { ...coverage, bestRank, bestRankDropReason, crossLingualOnly: crossLingualOnly(probe, ctx.languages), unlocated },
    latencyMs,
    retrievalMs: got?.trace.timings.totalMs ?? null,
    provider: done.provider,
    model: done.model,
    servedBy: usage.servedBy,
    generation: { usd: usage.usd, promptTokens: usage.promptTokens, completionTokens: usage.completionTokens, calls: usage.calls },
    judge: { grade: preset ?? 'unparsed', reason: preset ? 'declined answer, graded without the judge' : '', usd: 0, servedBy: null, judged: false },
    stage: 'ungraded',
    attempts: 1,
    translation: got?.trace.crossLingual?.query ?? null,
    rewrite: got?.trace.rewrite?.query ?? null
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => {
    console.error((error as Error).message);
    process.exitCode = 1;
  });
}
