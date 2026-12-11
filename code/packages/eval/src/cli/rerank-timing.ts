// The reranker timing (architecture.md, Section 10.3: the reranker is timed once on twenty queries
// before any write-up). Usage: pnpm --filter @rag/eval rerank-timing [--queries 20] [--repeats 5]
// [--depth 10] [--out docs/runs/rerank-timing/<date>]
//
// Queries: the questions of the pilot file (answerable and refusal) and, after them, the first
// answerable question texts of docs/question-drafts.md, which are unchecked drafts and serve here
// as latency probes only (text and language, no ground truth). For each query the production
// hybrid retrieval of the active configuration runs without reranking, built as the evaluation
// command builds it, and its top `depth` fused candidates with their texts (loadChunkTexts) are
// the reranker's input. The rerank call alone is then timed `repeats` times per query, the rounds
// interleaved across the queries (round 1 of every query, then round 2, and so on), and the
// complete retrieval with reranking on and off is timed once per query. Per query the median of
// its repeats, then over the queries the median, the interquartile range and p95. The record goes
// to summary.json, calls.csv (one row per call) and README.md in the out directory.
//
// The adapter is used as production uses it: the routing policy, the pinned provider and the
// adapter's own retry on a rate limit or a server error stay as they are, and a retried call is
// measured as one call (the attempts column shows where that happened). The command only passes an
// observing fetch to the adapter, which counts the attempts, reads the provider, the generation id
// and the usage of the response, and bounds one attempt to ATTEMPT_TIMEOUT_MS. The calls are priced
// afterwards from OpenRouter's generation records. This is the laptop through the tunnel, not the
// dedicated session of Section 10.3, and no result of the thesis comes from the record.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createDb, createDenseSearcher, loadChunkTexts, RERANKER_CONFIGURATION, vectorTableName } from '@rag/db';
import { bm25Directory, embeddingCostUsd, loadTokeniser } from '@rag/ingestion';
import { backendOfEndpoint, createEmbedderFromSettings, createRerankAdapter, type RerankAdapter } from '@rag/models';
import { readIndexFile, retrieve, truncateToTokens, type RetrievalConfiguration, type RetrievalDependencies, type RetrievalRequest } from '@rag/retrieval';
import { readProjectEnv } from '@rag/shared';
import { codeState, machineInfo } from '../manifest.ts';
import {
  aggregate,
  callsCsv,
  coldStartNote,
  DISTRIBUTION_HEADER,
  distribution,
  distributionRow,
  interleavedOrder,
  ms,
  parseRerankTimingArgs,
  perQueryMarkdown,
  perQueryMedians,
  roundMedians,
  roundsMarkdown,
  selectTimingQueries,
  type CallRecord,
  type PerQueryRow,
  type TimingQuery
} from '../rerank-timing.ts';
import { loadSnapshotTexts } from '../snapshot-texts.ts';

const CODE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const PILOT_FILE = 'docs/questions/pilot-2026-10-15.jsonl';
const DRAFTS_FILE = 'docs/question-drafts.md';
const STAGE = 'rerank-timing';
// Wall time allowed to one HTTP attempt of a rerank call; a longer attempt is recorded as timed out
const ATTEMPT_TIMEOUT_MS = 30_000;
// Consecutive failed rerank calls after which the session stops
const MAX_CONSECUTIVE_FAILURES = 3;
// The cost of one rerank call of ten documents as the model check of 2 October recorded it
// (docs/model-check.md); the estimate for a call the generation endpoint does not price
const MODEL_CHECK_CALL_USD = 0.0004024;
const LATENCY_BUDGET_MS = 2000;

const log = (message: string) => console.error(`[rerank-timing] ${message}`);
const posix = (path: string) => relative(CODE_ROOT, path).split('\\').join('/');
const sleep = (delay: number) => new Promise<void>(done => setTimeout(done, delay));
const localDate = (date: Date) => new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
const localTime = (date: Date) => date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const utcTime = (date: Date) => date.toISOString().slice(11, 16);
const longDate = (date: Date) => date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

// Runs the tasks with at most `limit` in flight
async function pool<T, R>(items: readonly T[], limit: number, task: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array<R>(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        results[i] = await task(items[i]!);
      }
    })
  );
  return results;
}

// What the observing fetch sees of one rerank call: the HTTP attempts the adapter made and, from
// the successful response, the provider, the generation id and the usage field when present
interface Observation {
  attempts: number;
  statuses: number[];
  servedBy: string | null;
  generationId: string | null;
  usage: unknown;
  // The cost the usage field of the response states, when it states one
  usageCost: number | null;
}

const newObservation = (): Observation => ({ attempts: 0, statuses: [], servedBy: null, generationId: null, usage: null, usageCost: null });

function observingFetch(observed: { current: Observation | null }, timeoutMs: number): typeof fetch {
  return async (input, init) => {
    const observation = observed.current;
    if (observation) observation.attempts++;
    const timeout = AbortSignal.timeout(timeoutMs);
    const response = await fetch(input, { ...init, signal: init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout });
    if (observation) {
      observation.statuses.push(response.status);
      if (response.ok) {
        try {
          const body = (await response.clone().json()) as { id?: unknown; provider?: unknown; usage?: unknown };
          observation.servedBy = typeof body.provider === 'string' && body.provider ? body.provider : null;
          observation.generationId = typeof body.id === 'string' && body.id ? body.id : null;
          observation.usage = body.usage ?? null;
          const cost = (body.usage as { cost?: unknown } | null | undefined)?.cost;
          observation.usageCost = typeof cost === 'number' ? cost : null;
        } catch {
          // A malformed body is reported by the adapter itself
        }
      }
    }
    return response;
  };
}

const isTimeout = (error: unknown): boolean => {
  const e = error as { name?: unknown; message?: unknown; cause?: unknown };
  if (e.name === 'TimeoutError' || e.name === 'AbortError') return true;
  const cause = e.cause as { name?: unknown } | undefined;
  return cause?.name === 'TimeoutError' || cause?.name === 'AbortError';
};
const describeError = (error: unknown): string => {
  const e = error as { name?: unknown; message?: unknown; cause?: unknown };
  const cause = e.cause as { message?: unknown } | undefined;
  return `${String(e.name ?? 'Error')}: ${String(e.message ?? error)}${cause?.message ? ` (${String(cause.message)})` : ''}`.slice(0, 300);
};

interface Measured {
  ms: number;
  ok: boolean;
  timedOut: boolean;
  error: string | null;
  servedBy: string | null;
  observation: Observation;
  timings: { bm25Ms: number; denseMs: number; rerankMs: number } | null;
}

// Times one call with the observation attached: the rerank call alone or a complete retrieval
async function measure(observed: { current: Observation | null }, run: () => Promise<{ servedBy: string | null; timings: Measured['timings'] }>): Promise<Measured> {
  const observation = newObservation();
  observed.current = observation;
  const started = performance.now();
  try {
    const result = await run();
    return { ms: performance.now() - started, ok: true, timedOut: false, error: null, servedBy: result.servedBy ?? observation.servedBy, observation, timings: result.timings };
  } catch (error) {
    return { ms: performance.now() - started, ok: false, timedOut: isTimeout(error), error: describeError(error), servedBy: observation.servedBy, observation, timings: null };
  } finally {
    observed.current = null;
  }
}

interface GenerationRecord {
  usd: number | null;
  provider: string | null;
  promptTokens: number | null;
  status: number | null;
}

// The cost of one request from OpenRouter's generation record, when it exists; never throws
async function generationRecord(endpoint: string, apiKey: string, id: string): Promise<GenerationRecord> {
  const url = `${endpoint.replace(/\/+$/u, '')}/generation?id=${encodeURIComponent(id)}`;
  const none: GenerationRecord = { usd: null, provider: null, promptTokens: null, status: null };
  try {
    for (let attempt = 0; attempt < 3; attempt++) {
      const response = await fetch(url, { headers: { authorization: `Bearer ${apiKey}` }, signal: AbortSignal.timeout(ATTEMPT_TIMEOUT_MS) });
      if (response.ok) {
        const body = (await response.json()) as { data?: { total_cost?: unknown; provider_name?: unknown; native_tokens_prompt?: unknown } };
        const data = body.data ?? {};
        return {
          usd: typeof data.total_cost === 'number' ? data.total_cost : null,
          provider: typeof data.provider_name === 'string' ? data.provider_name : null,
          promptTokens: typeof data.native_tokens_prompt === 'number' ? data.native_tokens_prompt : null,
          status: response.status
        };
      }
      await response.text();
      if (response.status !== 404 || attempt === 2) return { ...none, status: response.status };
      await sleep(1500);
    }
  } catch {
    // The record stays unpriced
  }
  return none;
}

interface QueryInput {
  query: TimingQuery;
  chunkIds: string[];
  documents: string[];
  documentChars: number;
  documentTokens: number;
}

async function main(): Promise<void> {
  const options = parseRerankTimingArgs(process.argv.slice(2));
  const env = readProjectEnv();
  if (!env.FILES_DIR) throw new Error('FILES_DIR is not set, so the BM25 index files cannot be found');
  const startedAt = new Date();
  const date = localDate(startedAt);
  const out = resolve(CODE_ROOT, options.out ?? `docs/runs/${STAGE}/${date}`);
  if (existsSync(join(out, 'README.md'))) throw new Error(`${posix(out)} already holds a timing record; a record is never written over`);

  const queries = selectTimingQueries({
    pilot: readFileSync(resolve(CODE_ROOT, PILOT_FILE), 'utf8'),
    drafts: readFileSync(resolve(CODE_ROOT, DRAFTS_FILE), 'utf8'),
    count: options.queries
  });
  const snapshot = loadSnapshotTexts(CODE_ROOT);
  const machine = machineInfo();
  const code = codeState(CODE_ROOT);
  if (code.dirty) log('the working tree has uncommitted changes; the record carries the commit with the dirty flag');

  const db = createDb();
  const calls: CallRecord[] = [];
  let aborted: string | null = null;
  try {
    const active = await db.activeConfiguration.findUnique({ where: { id: 1 }, include: { chunkConfiguration: true, embeddingConfiguration: true, rerankerConfiguration: true } });
    if (!active) throw new Error('no active configuration: run the seed of the database package');
    const chunk = active.chunkConfiguration;
    const embedding = active.embeddingConfiguration;
    const reranker = active.rerankerConfiguration ?? (await db.rerankerConfiguration.findUnique({ where: { name: RERANKER_CONFIGURATION.name } }));
    if (!reranker) throw new Error(`no reranker configuration is active and none is named ${RERANKER_CONFIGURATION.name}`);
    const needsKey = backendOfEndpoint(embedding.endpoint) === 'openrouter' || backendOfEndpoint(reranker.endpoint) === 'openrouter';
    if (needsKey && !env.OPENROUTER_API_KEY) throw new Error('OPENROUTER_API_KEY is not set, and every query is embedded and reranked through OpenRouter');
    const rerankThroughOpenRouter = backendOfEndpoint(reranker.endpoint) === 'openrouter';

    // The index build of the active configuration, as the chat and the evaluation command read it
    const table = vectorTableName(embedding.name);
    const vectors = (await db.$queryRawUnsafe<Array<{ n: number }>>(`SELECT count(*)::int AS n FROM "${table}" WHERE "chunk_configuration_id" = $1::uuid`, chunk.id))[0]?.n ?? 0;
    if (vectors === 0) throw new Error(`no index build of ${chunk.name} with ${embedding.name}: the table ${table} holds no vector of the configuration`);
    if (active.bm25Generation < 1) throw new Error(`the active configuration names no BM25 generation of ${chunk.name}`);
    const bm25 = readIndexFile(bm25Directory(env.FILES_DIR), chunk.name, active.bm25Generation);
    const versions = await db.$queryRawUnsafe<Array<{ postgres: string; pgvector: string | null }>>(`SELECT version() AS postgres, (SELECT extversion FROM pg_extension WHERE extname = 'vector') AS pgvector`);
    const database = { postgres: versions[0]?.postgres ?? 'unknown', pgvector: versions[0]?.pgvector ?? 'unknown', location: 'the rag-assistant Compose project on the KVM8, through the SSH tunnel on localhost:5433' };

    const embedder = createEmbedderFromSettings(
      {
        name: embedding.name,
        model: embedding.model,
        endpoint: embedding.endpoint,
        provider: embedding.provider,
        dimensions: embedding.dimensions,
        passagePrefix: embedding.passagePrefix,
        queryPrefix: embedding.queryPrefix,
        maxInputTokens: embedding.maxInputTokens
      },
      { apiKey: env.OPENROUTER_API_KEY }
    );
    const embeddingUsage = { requests: 0, tokens: 0, servedBy: new Set<string>() };
    const embedQuery = async (text: string) => {
      const result = await embedder.embed([text], 'query');
      embeddingUsage.requests++;
      embeddingUsage.tokens += result.tokens;
      for (const provider of result.servedBy) embeddingUsage.servedBy.add(provider);
      return result.vectors[0]!;
    };

    const observed: { current: Observation | null } = { current: null };
    const adapter: RerankAdapter = createRerankAdapter(
      { name: reranker.name, model: reranker.model, endpoint: reranker.endpoint, provider: reranker.provider },
      { apiKey: env.OPENROUTER_API_KEY, fetch: observingFetch(observed, ATTEMPT_TIMEOUT_MS) }
    );
    const chunkTexts = (ids: readonly string[]) => loadChunkTexts(db, ids);
    // The pinned XLM-R tokeniser cuts every document to the reranker's limit, as the chat and the
    // evaluation command do (decision of Tue 27 Oct 2026); it also counts the tokens of the record
    const tokeniser = await loadTokeniser();
    const deps: RetrievalDependencies = {
      bm25,
      embedQuery,
      dense: createDenseSearcher(db, { embeddingConfiguration: embedding.name, chunkConfigurationId: chunk.id, dimensions: embedding.dimensions }),
      reranker: adapter,
      rerankTokeniser: tokeniser,
      chunkTexts
    };
    const withoutReranking: RetrievalConfiguration = { method: active.retrievalMethod, candidates: active.candidates, rrfK: active.rrfK, reranking: false };
    const withReranking: RetrievalConfiguration = { ...withoutReranking, reranking: { depth: options.depth, maxDocumentTokens: reranker.maxDocumentTokens } };
    const request = (query: TimingQuery): RetrievalRequest => ({ query: query.text, language: query.language, filters: { date: snapshot.date } });
    const rerankServedBy = new Set<string>();
    const generationIds: string[] = [];

    log(`${queries.length} queries, ${options.repeats} repeats, depth ${options.depth}; ${chunk.name} (${vectors} vectors, BM25 generation ${active.bm25Generation}) with ${embedding.name}, ${active.retrievalMethod}, N = ${active.candidates}, k = ${active.rrfK}; reranker ${reranker.name} (${reranker.model}, pinned to ${reranker.provider})`);

    const record = (entry: Omit<CallRecord, 'order'>) => {
      calls.push({ order: calls.length + 1, ...entry });
    };
    const empty = { attempts: null, statuses: null, servedBy: null, generationId: null, usage: null, usd: null, documents: null, documentChars: null, documentTokens: null, bm25Ms: null, denseMs: null, rerankMs: null };
    const observedFields = (m: Measured) => ({
      attempts: m.observation.attempts || null,
      statuses: m.observation.statuses.length > 0 ? m.observation.statuses.join(' ') : null,
      servedBy: m.servedBy,
      generationId: m.observation.generationId,
      usage: m.observation.usage === null || m.observation.usage === undefined ? null : JSON.stringify(m.observation.usage),
      usd: m.observation.usageCost
    });
    const noteRerank = (m: Measured) => {
      if (m.servedBy) rerankServedBy.add(m.servedBy);
      if (m.observation.generationId) generationIds.push(m.observation.generationId);
    };

    // Warm-up: one retrieval without reranking, unrecorded, so that the database connection and
    // the embedding path are warm before the candidate pass
    await retrieve(request(queries[0]!), withoutReranking, deps);

    // Candidates: the production retrieval without reranking; the top `depth` fused candidates with
    // their texts, each cut to the reranker's document limit, are the reranker's input, as the chat sends them
    const inputs: QueryInput[] = [];
    for (const query of queries) {
      const at = new Date();
      let ranked: Awaited<ReturnType<typeof retrieve>>['ranked'] = [];
      const m = await measure(observed, async () => {
        const result = await retrieve(request(query), withoutReranking, deps);
        ranked = result.ranked;
        return { servedBy: null, timings: result.trace.timings };
      });
      record({ phase: 'candidates', kind: 'retrieval-without', round: null, query: query.id, language: query.language, startedAt: at.toISOString(), ms: m.ms, ok: m.ok, timedOut: m.timedOut, error: m.error, ...empty, ...(m.timings ?? {}) });
      if (!m.ok) throw new Error(`the candidate retrieval of ${query.id} failed: ${m.error}`);
      const chunkIds = ranked.slice(0, options.depth).map(candidate => candidate.chunkId);
      const texts = await chunkTexts(chunkIds);
      const documents = chunkIds.map(id => {
        const text = texts.get(id);
        if (text === undefined) throw new Error(`no text for chunk ${id}`);
        return truncateToTokens(tokeniser, text, reranker.maxDocumentTokens);
      });
      inputs.push({ query, chunkIds, documents, documentChars: documents.reduce((sum, text) => sum + text.length, 0), documentTokens: documents.reduce((sum, text) => sum + tokeniser.countTokens(text), 0) });
    }
    log(`candidates ready: ${inputs.map(input => input.documents.length).join(' ')} documents per query`);

    // The rerank call alone, in interleaved rounds
    let consecutiveFailures = 0;
    let firstCallMs: number | null = null;
    for (const slot of interleavedOrder(inputs.length, options.repeats)) {
      const input = inputs[slot.query]!;
      const at = new Date();
      const m = await measure(observed, async () => {
        const result = await adapter.rerank(input.query.text, input.documents);
        return { servedBy: result.servedBy, timings: null };
      });
      noteRerank(m);
      if (firstCallMs === null) firstCallMs = m.ms;
      record({
        phase: 'rerank',
        kind: 'rerank',
        round: slot.round,
        query: input.query.id,
        language: input.query.language,
        startedAt: at.toISOString(),
        ms: m.ms,
        ok: m.ok,
        timedOut: m.timedOut,
        error: m.error,
        ...empty,
        ...observedFields(m),
        documents: input.documents.length,
        documentChars: input.documentChars,
        documentTokens: input.documentTokens
      });
      if (m.ok) {
        consecutiveFailures = 0;
      } else {
        consecutiveFailures++;
        log(`rerank call of ${input.query.id} in round ${slot.round} failed after ${m.observation.attempts} attempt(s): ${m.error}`);
        if (consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) {
          aborted = `stopped after ${MAX_CONSECUTIVE_FAILURES} consecutive failed calls (round ${slot.round}, ${input.query.id})`;
          break;
        }
      }
      if (slot.query === inputs.length - 1) log(`round ${slot.round} done`);
    }

    // The complete retrieval with and without reranking, once per query, the order alternated
    if (!aborted) {
      for (const [i, input] of inputs.entries()) {
        const arms: Array<'retrieval-without' | 'retrieval-with'> = i % 2 === 0 ? ['retrieval-without', 'retrieval-with'] : ['retrieval-with', 'retrieval-without'];
        for (const arm of arms) {
          const at = new Date();
          const m = await measure(observed, async () => {
            const result = await retrieve(request(input.query), arm === 'retrieval-with' ? withReranking : withoutReranking, deps);
            return { servedBy: result.trace.rerankServedBy, timings: result.trace.timings };
          });
          if (arm === 'retrieval-with') noteRerank(m);
          record({
            phase: 'retrieval',
            kind: arm,
            round: null,
            query: input.query.id,
            language: input.query.language,
            startedAt: at.toISOString(),
            ms: m.ms,
            ok: m.ok,
            timedOut: m.timedOut,
            error: m.error,
            ...empty,
            ...(arm === 'retrieval-with' ? { ...observedFields(m), documents: input.documents.length, documentChars: input.documentChars, documentTokens: input.documentTokens } : {}),
            ...(m.timings ?? {})
          });
          if (arm === 'retrieval-with') {
            if (m.ok) {
              consecutiveFailures = 0;
            } else {
              consecutiveFailures++;
              log(`retrieval with reranking of ${input.query.id} failed: ${m.error}`);
              if (consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) aborted = `stopped after ${MAX_CONSECUTIVE_FAILURES} consecutive failed calls (complete retrieval, ${input.query.id})`;
            }
          } else if (!m.ok) {
            log(`retrieval without reranking of ${input.query.id} failed: ${m.error}`);
          }
          if (aborted) break;
        }
        if (aborted) break;
      }
    }
    const timingFinishedAt = new Date();

    // Pricing, after the timing so that it does not disturb it: the generation record of each
    // call where it exists, otherwise the cost the usage field of the response stated
    const pricedBy = new Map<string, GenerationRecord>();
    let pricedByRecord = 0;
    if (rerankThroughOpenRouter && env.OPENROUTER_API_KEY && generationIds.length > 0) {
      log(`pricing ${generationIds.length} rerank calls from the generation records`);
      const key = env.OPENROUTER_API_KEY;
      const records = await pool(generationIds, 4, id => generationRecord(reranker.endpoint, key, id));
      generationIds.forEach((id, i) => pricedBy.set(id, records[i]!));
      for (const call of calls) {
        const priced = call.generationId ? pricedBy.get(call.generationId) : undefined;
        if (priced?.usd !== null && priced?.usd !== undefined) {
          call.usd = priced.usd;
          pricedByRecord++;
        }
      }
    }

    // Aggregation (Section 10.3)
    const rerankCalls = calls.filter(call => call.phase === 'rerank');
    const rerankMedians = perQueryMedians(rerankCalls);
    const rerankAggregate = aggregate(rerankMedians);
    const rounds = roundMedians(rerankCalls);
    const cold = coldStartNote(rounds);
    const retrievalCalls = calls.filter(call => call.phase === 'retrieval');
    const retrievalWithout = aggregate(perQueryMedians(retrievalCalls.filter(call => call.kind === 'retrieval-without')));
    const retrievalWith = aggregate(perQueryMedians(retrievalCalls.filter(call => call.kind === 'retrieval-with')));
    const rerankStep = distribution(retrievalCalls.filter(call => call.kind === 'retrieval-with' && call.ok && call.rerankMs !== null).map(call => call.rerankMs!));
    const embeddingStep = distribution(retrievalCalls.filter(call => call.ok && call.denseMs !== null).map(call => call.denseMs!));
    const candidatePass = aggregate(perQueryMedians(calls.filter(call => call.phase === 'candidates')));
    // A rerank call was made when the observing fetch counted an attempt; a complete retrieval that
    // failed earlier (at the query embedding) never reached the reranker
    const allRerank = calls.filter(call => (call.kind === 'rerank' || call.kind === 'retrieval-with') && (call.ok || (call.attempts ?? 0) > 0));
    const failedCalls = calls.filter(call => !call.ok);
    const failures = failedCalls.filter(call => call.kind === 'rerank' || (call.attempts ?? 0) > 0);
    const otherFailures = failedCalls.filter(call => !failures.includes(call));
    const errorTexts = [...new Set(failedCalls.map(call => (call.error ?? '').replace(/\s+/gu, ' ').slice(0, 160)))];
    const retried = allRerank.filter(call => (call.attempts ?? 0) > 1);
    const priced = allRerank.filter(call => call.usd !== null);
    const unpriced = allRerank.filter(call => call.ok && call.usd === null);
    const rerankUsd = priced.reduce((sum, call) => sum + call.usd!, 0);
    const estimatedUsd = unpriced.length * MODEL_CHECK_CALL_USD;
    const embeddingUsd = embeddingCostUsd(embeddingUsage.tokens, embedding.name);
    const totalUsd = rerankUsd + estimatedUsd + (embeddingUsd ?? 0);
    const generationProviders = [...new Set([...pricedBy.values()].flatMap(r => (r.provider ? [r.provider] : [])))].sort();
    const inputTokens = inputs.map(input => input.documentTokens);
    const perQueryRows: PerQueryRow[] = rerankMedians.map(m => {
      const input = inputs.find(i => i.query.id === m.query)!;
      return { ...m, language: input.query.language, source: input.query.source, documents: input.documents.length, documentTokens: input.documentTokens };
    });
    const drafts = queries.filter(q => q.source === 'draft');

    const fits = (value: number) => (Number.isFinite(value) ? (value <= LATENCY_BUDGET_MS ? 'stays within' : 'exceeds') : 'cannot be read against');
    const budget = `${LATENCY_BUDGET_MS / 1000} s`;
    const spread = Number.isFinite(rerankAggregate.p95) && rerankAggregate.median > 0 ? Math.round((rerankAggregate.p95 / rerankAggregate.median) * 100) / 100 : Number.NaN;
    const reading = [
      `On this path a rerank call of ${options.depth} documents takes a median of ${ms(rerankAggregate.median)} ms, with a p95 of ${ms(rerankAggregate.p95)} ms, and the rerank step inside the retrieval (the chunk texts from the database and the call) a median of ${ms(rerankStep.median)} ms.`,
      `The complete retrieval takes a median of ${ms(retrievalWith.median)} ms with reranking against ${ms(retrievalWithout.median)} ms without, with a p95 of ${ms(retrievalWith.p95)} against ${ms(retrievalWithout.p95)} ms; the query embedding call and the dense search through the tunnel take a median of ${ms(embeddingStep.median)} ms of either.`,
      `On this path the reranked retrieval therefore ${fits(retrievalWith.median)} the ${budget} budget at the median and ${fits(retrievalWith.p95)} it at p95, while the unreranked retrieval ${fits(retrievalWithout.median)} it at the median and ${fits(retrievalWithout.p95)} it at p95.`,
      `The p95 of the rerank call lies ${ms(rerankAggregate.p95 - rerankAggregate.median)} ms above its median (${Number.isFinite(spread) ? `${spread} times the median` : 'no ratio'}), ${spread > 2 ? 'so single slow calls rather than the typical call decide whether a reranked arm fits a p95 budget' : 'so the call stays close to its typical time at p95 on this path'}.`,
      'The dedicated session of week 11 measures the production configuration on the deployment target, with the database beside the application and no tunnel; the figures here are laptop figures through the tunnel, and no result of the thesis comes from this record.'
    ];

    const summary = {
      stage: STAGE,
      date,
      startedAt: { local: `${date} ${localTime(startedAt)}`, utc: startedAt.toISOString(), timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone },
      timingFinishedAt: timingFinishedAt.toISOString(),
      finishedAt: new Date().toISOString(),
      notResult: 'A first timing of the reranker on the development laptop through the SSH tunnel, with other processes running; not the dedicated latency session of Section 10.3. No result of the thesis comes from this record.',
      aborted,
      options: { queries: options.queries, repeats: options.repeats, depth: options.depth, attemptTimeoutMs: ATTEMPT_TIMEOUT_MS, maxConsecutiveFailures: MAX_CONSECUTIVE_FAILURES },
      machine,
      database,
      code,
      reranker: {
        name: reranker.name,
        model: reranker.model,
        endpoint: reranker.endpoint,
        provider: reranker.provider,
        servedBy: [...rerankServedBy].sort(),
        generationProviders,
        depth: options.depth,
        configuredDepth: reranker.depth,
        maxDocumentTokens: reranker.maxDocumentTokens,
        documentsSentWhole: false,
        routingPolicy: { data_collection: 'deny', zdr: true, order: [reranker.provider], allow_fallbacks: false },
        adapterRetry: 'up to five retries with exponential backoff on HTTP 429 or a server error, inside the measured call'
      },
      embedding: {
        name: embedding.name,
        model: embedding.model,
        endpoint: embedding.endpoint,
        provider: embedding.provider,
        servedBy: [...embeddingUsage.servedBy].sort(),
        dimensions: embedding.dimensions,
        queryPrefix: embedding.queryPrefix,
        requests: embeddingUsage.requests,
        tokens: embeddingUsage.tokens,
        usd: embeddingUsd
      },
      retrieval: { chunk: chunk.name, vectors, bm25Generation: active.bm25Generation, method: active.retrievalMethod, candidates: active.candidates, rrfK: active.rrfK, tokeniser: chunk.tokeniser },
      snapshot: { date: snapshot.date, checksum: snapshot.checksum },
      queries: {
        file: PILOT_FILE,
        drafts: DRAFTS_FILE,
        draftIds: drafts.map(q => q.id),
        draftNote: 'The draft questions are unchecked drafts; only their text and language were taken, as latency probes, and no ground truth.',
        list: inputs.map(input => ({ id: input.query.id, language: input.query.language, source: input.query.source, set: input.query.set, text: input.query.text, chunkIds: input.chunkIds, documents: input.documents.length, documentChars: input.documentChars, documentTokens: input.documentTokens }))
      },
      calls: {
        total: calls.length,
        rerankAlone: rerankCalls.length,
        rerankInsideRetrieval: allRerank.length - rerankCalls.length,
        retrievals: calls.filter(call => call.kind !== 'rerank').length,
        rerankFailures: failures.length,
        timedOut: failures.filter(call => call.timedOut).length,
        // Complete retrievals that failed before the reranker was reached (at the query embedding)
        retrievalFailuresBeforeRerank: otherFailures.length,
        retried: retried.length,
        errors: failedCalls.map(call => ({ order: call.order, query: call.query, kind: call.kind, reachedReranker: call.kind === 'rerank' || (call.attempts ?? 0) > 0, error: call.error }))
      },
      cost: {
        rerankCallsPriced: priced.length,
        pricedByGenerationRecord: pricedByRecord,
        pricedByResponseUsage: priced.length - pricedByRecord,
        rerankUsd: Math.round(rerankUsd * 1e7) / 1e7,
        rerankCallsUnpriced: unpriced.length,
        estimatedUsdForUnpriced: Math.round(estimatedUsd * 1e7) / 1e7,
        unitUsdOfModelCheck: MODEL_CHECK_CALL_USD,
        embeddingUsd,
        totalUsd: Math.round(totalUsd * 1e7) / 1e7
      },
      rerankCall: { perQuery: perQueryRows, aggregate: rerankAggregate, rounds, coldStart: cold, firstCallMs: firstCallMs === null ? null : Math.round(firstCallMs * 100) / 100, documentTokensPerQuery: inputs.length > 0 ? { min: Math.min(...inputTokens), max: Math.max(...inputTokens) } : null },
      retrievalWithoutReranking: { perQuery: perQueryMedians(retrievalCalls.filter(call => call.kind === 'retrieval-without')), aggregate: retrievalWithout, candidatePass },
      retrievalWithReranking: { perQuery: perQueryMedians(retrievalCalls.filter(call => call.kind === 'retrieval-with')), aggregate: retrievalWith, rerankStep, embeddingAndDenseStep: embeddingStep },
      reading
    };

    const readme = [
      `# Reranker timing, ${longDate(startedAt)}`,
      '',
      `The first timing of the reranker (architecture.md, Section 10.3: the reranker is timed once on twenty queries before any write-up). It ran on the development laptop with the database on the KVM8 through the SSH tunnel and other processes running, so it is not the dedicated latency session of Section 10.3; that session measures the production configuration on the deployment target in week 11. No result of the thesis comes from this record.${aborted ? ` The session was ${aborted}, so the tables are partial.` : ''}`,
      '',
      '## What ran',
      '',
      `- Date: ${longDate(startedAt)}, ${localTime(startedAt)} to ${localTime(timingFinishedAt)} local time (${utcTime(startedAt)} to ${utcTime(timingFinishedAt)} UTC), ${queries.length} queries, ${options.repeats} repeats, depth ${options.depth}. Command: \`pnpm --filter @rag/eval rerank-timing --queries ${options.queries} --repeats ${options.repeats} --depth ${options.depth}\`.`,
      `- Machine: the development laptop (${machine.cpu}, ${machine.cpus} logical CPUs, ${machine.memoryGb} GB, ${machine.platform}, Node.js ${machine.node}). Database: ${database.postgres.split(' on ')[0]}, pgvector ${database.pgvector}, ${database.location}.`,
      `- Code: commit \`${code.commit}\`${code.dirty ? ', recorded with the dirty flag because the working tree held uncommitted changes' : ''}.`,
      `- Reranker: \`${reranker.model}\` through \`${reranker.endpoint}\`, pinned to ${reranker.provider} with fallbacks off and the routing policy (\`data_collection: "deny"\`, \`zdr: true\`); configuration \`${reranker.name}\`, depth ${options.depth} (configured ${reranker.depth}), max document tokens ${reranker.maxDocumentTokens}. Every document was cut to the first ${reranker.maxDocumentTokens} tokens of the pinned XLM-R tokeniser before it was sent, as the chat and the evaluation command send it. Served by: ${[...rerankServedBy].sort().join(', ') || 'none reported'}${generationProviders.length > 0 ? ` (generation records: ${generationProviders.join(', ')})` : ''}. One HTTP attempt was allowed ${ATTEMPT_TIMEOUT_MS / 1000} s; the adapter retries a rate limit or a server error up to five times with backoff inside the measured call, and the attempts column of calls.csv shows where that happened (${retried.length} of ${allRerank.length} calls).`,
      `- Candidates: the active configuration \`${chunk.name}\` (${vectors} vectors, BM25 generation ${active.bm25Generation}) with \`${embedding.name}\` (\`${embedding.model}\`, pinned to ${embedding.provider}, served by ${[...embeddingUsage.servedBy].sort().join(', ') || 'none reported'}), ${active.retrievalMethod}, N = ${active.candidates}, k = ${active.rrfK}, the snapshot date ${snapshot.date} as the date of every query. The top ${options.depth} fused candidates of each query, with their texts from \`loadChunkTexts\`, are the reranker's input (${inputs.length > 0 ? `${Math.min(...inputTokens)} to ${Math.max(...inputTokens)}` : 'no'} XLM-R tokens per set).`,
      `- Queries: the ${queries.filter(q => q.source === 'pilot').length} questions of \`${PILOT_FILE}\` (${queries.filter(q => q.source === 'pilot' && q.set === 'answerable').length} answerable, ${queries.filter(q => q.source === 'pilot' && q.set === 'refusal').length} refusal) and the first ${drafts.length} answerable question texts of \`${DRAFTS_FILE}\` (${drafts.map(q => q.id).join(', ') || 'none'}), which are unchecked drafts and serve here as latency probes only: their text and language were taken, no ground truth. ${queries.filter(q => q.language === 'hu').length} Hungarian, ${queries.filter(q => q.language === 'en').length} English.`,
      `- Calls: ${allRerank.length} rerank calls (${rerankCalls.length} alone in the interleaved rounds, ${allRerank.length - rerankCalls.length} inside the complete retrievals), ${failures.length} failed (${failures.filter(call => call.timedOut).length} timed out); ${calls.filter(call => call.kind !== 'rerank').length} retrievals${otherFailures.length > 0 ? `, of which ${otherFailures.length} failed before the reranker was reached` : ''}. Query embeddings: ${embeddingUsage.requests} calls, ${embeddingUsage.tokens} tokens${embeddingUsd === null ? '' : `, USD ${embeddingUsd.toFixed(6)}`}.`,
      ...(failedCalls.length > 0 ? [`- Failures: ${failedCalls.map(call => `${call.order} (${call.query}, ${call.kind})`).join(', ')}; error text${errorTexts.length > 1 ? 's' : ''}: ${errorTexts.map(text => `"${text}"`).join('; ')}.`] : []),
      `- Cost: USD ${rerankUsd.toFixed(4)} for the ${priced.length} rerank calls priced by OpenRouter (${pricedByRecord === priced.length ? 'all from the generation records' : `the generation record for ${pricedByRecord} of them, the usage field of the response for the rest`})${unpriced.length > 0 ? `, and USD ${estimatedUsd.toFixed(4)} estimated for ${unpriced.length} unpriced calls at the USD ${MODEL_CHECK_CALL_USD} per call of the model check of 2 October` : ''}; USD ${totalUsd.toFixed(4)} in all with the embeddings. The model check of 2 October sent ten short public passages; here every document is cut to ${reranker.maxDocumentTokens} tokens.`,
      '',
      '## Rerank call alone',
      '',
      `Per query the median of its ${options.repeats} calls; over the ${rerankAggregate.n} queries with a median, the median, the interquartile range (first to third quartile, with the width) and p95 of those medians. A failed call counts in the failures and carries no latency.`,
      '',
      ...DISTRIBUTION_HEADER,
      distributionRow('Rerank call (per-query medians)', rerankAggregate),
      '',
      perQueryMarkdown(perQueryRows),
      'Rounds (median over the queries of each round; round 1 holds the first calls of the session):',
      '',
      roundsMarkdown(rounds),
      `${cold ? cold.note : 'No cold-start comparison: fewer than two rounds have a median.'} The first rerank call of the session took ${firstCallMs === null ? 'n/a' : ms(firstCallMs)} ms.`,
      '',
      '## Complete retrieval with and without reranking',
      '',
      `Once per query, the production \`retrieve\` of the active configuration with reranking off and on (the order of the two alternated by query), from the call to the ranked list. Both include the query embedding call to OpenRouter and the dense search through the tunnel; with reranking the chunk texts are read from the database and the rerank call is made. The candidate pass is the earlier retrieval without reranking that produced the reranker's input.`,
      '',
      ...DISTRIBUTION_HEADER,
      distributionRow('Retrieval without reranking', retrievalWithout),
      distributionRow('Retrieval with reranking', retrievalWith),
      distributionRow('Rerank step inside the retrieval (texts and call)', rerankStep),
      distributionRow('Query embedding and dense search inside the retrieval', embeddingStep),
      distributionRow('Candidate pass (retrieval without reranking, earlier)', candidatePass),
      '',
      '## Reading',
      '',
      ...reading,
      '',
      'Files: `summary.json` (everything above in machine-readable form, with the per-query rows and the chunk ids of every input), `calls.csv` (one row per call in the order made: phase, kind, round, query, wall time, outcome, HTTP attempts and statuses, serving provider, generation id, usage, cost, document sizes and the retrieval timings).',
      ''
    ].join('\n');

    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, 'summary.json'), JSON.stringify(summary, null, 2) + '\n', { flag: 'wx' });
    writeFileSync(join(out, 'calls.csv'), callsCsv(calls), { flag: 'wx' });
    writeFileSync(join(out, 'README.md'), readme, { flag: 'wx' });
    console.log(
      `rerank call: median ${ms(rerankAggregate.median)} ms, IQR ${ms(rerankAggregate.q1)} to ${ms(rerankAggregate.q3)} ms, p95 ${ms(rerankAggregate.p95)} ms over ${rerankAggregate.n} queries (${rerankCalls.length} calls, ${failures.length} failures); retrieval without ${ms(retrievalWithout.median)} / p95 ${ms(retrievalWithout.p95)} ms, with ${ms(retrievalWith.median)} / p95 ${ms(retrievalWith.p95)} ms; served by ${[...rerankServedBy].sort().join(', ') || 'none reported'}; USD ${totalUsd.toFixed(4)}; files in ${posix(out)}${aborted ? `; ${aborted}` : ''}`
    );
    if (aborted) process.exitCode = 1;
  } finally {
    await db.$disconnect();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => {
    console.error((error as Error).message);
    process.exitCode = 1;
  });
}
