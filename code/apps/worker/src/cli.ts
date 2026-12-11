// Command line of the ingestion worker (architecture.md, Sections 5, 10.2 and 10.3).
// Usage: pnpm --filter @rag/worker cli <command> [options]
//   register-snapshot                                  stage 1 over the frozen snapshot: registry rows, files, blocks, transcriptions
//   build --chunk <name> --embedding <name> [--limit N] one index build: chunk, embed, index and switch over every current version,
//                                                      recorded as IngestionJob rows; --limit N is the dry run (no switch)
//   embed --chunk <name> --embedding <name>            the vectors of another embedding configuration over the existing chunks of
//                                                      a build (stage 2 and 3 of Section 10.2); nothing re-chunked, re-indexed or switched
//   fetch [--source <id>]                              the fetcher on one enabled source, or on every due source of the schedule
//   retry --document <id>                              parse the newest version of a document again (a failed parse, an OCR or
//                                                      embedding outage), then chunk, embed, index and switch; never the frozen snapshot
//   cleanup [--apply] [--retention-days N]             the cleanup job of Section 5.7: shows what it would remove (a dry run)
//                                                      unless --apply is given; the default retention is 30 days
//   discover --run <id> | --topic <text> [--include-rejected] [--max-pages N]
//                                                      one discovery run of the admin page (Section 5.1): a queued run by its id,
//                                                      or a new run of the topic; it stores candidates only, never a source
//   guides [--frozen] [--limit N] [--apply] [--max-usd X] the source guides of the served current versions without one (Section 4.1):
//                                                      the estimate only, unless --apply is given; --frozen takes the frozen
//                                                      snapshot alone, which the worker never does; stops above --max-usd (0.50)
//   activate --configuration <id|name> [--embedding <id|name>] [--generation N] [--method bm25|dense|hybrid]
//                                                      switches the active configuration to a built chunk configuration (and
//                                                      embedding configuration and retrieval method): checked under the lock of
//                                                      the active row, every served version must have chunks, vectors and a BM25
//                                                      generation that holds them; the newest generation unless one is named
//                                                      (Sections 5.7 and 10.3)
//   run                                                the worker loop (same as `pnpm --filter @rag/worker worker`)
// FILES_DIR must be set (code/.env on the laptop, /data/files in the container); DATABASE_URL names the database.

import { pathToFileURL } from 'node:url';
import { createDb, type Db } from '@rag/db';
import { activateConfiguration, assertDiscoveryMayRun, cleanupSummaryLine, cliRunner, createDiscoveryRun, discoveryEmbedder, createRunningJob, MAX_PAGES_PER_RUN, parseAllowedHosts, RETRIEVAL_METHODS, runDiscovery, finishJob, readSnapshot, runCleanup, registerSnapshot, runCorpusBuild, runJob, runVectorBuild, type BuildSummary, type IngestionStageName, type PipelineDeps, type RetrievalMethodName, type VectorBuildSummary } from '@rag/ingestion';
import { readProjectEnv } from '@rag/shared';
import { createPipelineDeps, guideDeps, ocrRecord } from './deps.ts';
import { GUIDE_MAX_USD_CEILING, runGuides } from './guides.ts';
import { isDue, jobLine, jsonLog, runLoop } from './loop.ts';

export interface Options {
  command: string;
  chunk?: string;
  embedding?: string;
  limit?: number;
  source?: string;
  document?: string;
  apply?: boolean;
  retentionDays?: number;
  run?: string;
  topic?: string;
  frozen?: boolean;
  maxUsd?: number;
  includeRejected?: boolean;
  maxPages?: number;
  configuration?: string;
  generation?: number;
  method?: RetrievalMethodName;
}

export function parseArgs(argv: readonly string[]): Options {
  const [command, ...rest] = argv;
  if (!command) throw new Error('usage: cli <register-snapshot | build --chunk <name> --embedding <name> [--limit N] | embed --chunk <name> --embedding <name> | fetch [--source <id>] | retry --document <id> | cleanup [--apply] [--retention-days N] | activate --configuration <id|name> [--embedding <id|name>] [--generation N] | run>');
  const options: Options = { command };
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i]!;
    const value = rest[i + 1];
    switch (arg) {
      case '--chunk':
      case '--embedding':
      case '--source':
      case '--document':
        if (!value || value.startsWith('--')) throw new Error(`${arg} takes a value`);
        options[arg.slice(2) as 'chunk' | 'embedding' | 'source' | 'document'] = value;
        i++;
        break;
      case '--apply':
        options.apply = true;
        break;
      case '--configuration':
        if (!value || value.startsWith('--')) throw new Error(`${arg} takes a value`);
        options.configuration = value;
        i++;
        break;
      case '--generation': {
        const generation = Number(value);
        if (!Number.isInteger(generation) || generation < 1) throw new Error('--generation takes a positive integer');
        options.generation = generation;
        i++;
        break;
      }
      case '--method':
        if (!value || value.startsWith('--')) throw new Error(`${arg} takes a value`);
        if (!(RETRIEVAL_METHODS as readonly string[]).includes(value)) throw new Error(`--method takes one of ${RETRIEVAL_METHODS.join(', ')}`);
        options.method = value as RetrievalMethodName;
        i++;
        break;
      case '--run':
      case '--topic':
        if (!value || value.startsWith('--')) throw new Error(`${arg} takes a value`);
        options[arg.slice(2) as 'run' | 'topic'] = value;
        i++;
        break;
      case '--frozen':
        options.frozen = true;
        break;
      case '--max-usd': {
        const usd = Number(value);
        if (!Number.isFinite(usd) || usd <= 0 || usd > GUIDE_MAX_USD_CEILING) throw new Error(`--max-usd takes an amount above 0 and at most ${GUIDE_MAX_USD_CEILING}`);
        options.maxUsd = usd;
        i++;
        break;
      }
      case '--include-rejected':
        options.includeRejected = true;
        break;
      case '--max-pages': {
        const pages = Number(value);
        if (!Number.isInteger(pages) || pages < 1 || pages > MAX_PAGES_PER_RUN) throw new Error(`--max-pages takes an integer from 1 to ${MAX_PAGES_PER_RUN}`);
        options.maxPages = pages;
        i++;
        break;
      }
      case '--retention-days': {
        const days = Number(value);
        if (!Number.isInteger(days) || days < 1) throw new Error('--retention-days takes a positive integer');
        options.retentionDays = days;
        i++;
        break;
      }
      case '--limit': {
        const limit = Number(value);
        if (!Number.isInteger(limit) || limit < 1) throw new Error('--limit takes a positive integer');
        options.limit = limit;
        i++;
        break;
      }
      default:
        throw new Error(`unknown option ${arg}`);
    }
  }
  if ((command === 'build' || command === 'embed') && (!options.chunk || !options.embedding)) throw new Error(`${command} needs --chunk <name> and --embedding <name>`);
  if (command === 'embed' && options.limit !== undefined) throw new Error('embed takes no --limit: it covers every existing chunk of the configuration');
  if (!['register-snapshot', 'build', 'embed', 'fetch', 'retry', 'cleanup', 'discover', 'guides', 'activate', 'run'].includes(command)) throw new Error(`unknown command ${command}`);
  if (command === 'activate' && !options.configuration) throw new Error('activate needs --configuration <id|name> (the chunk configuration)');
  if (command !== 'activate' && (options.configuration || options.generation !== undefined || options.method)) throw new Error('--configuration, --generation and --method belong to the activate command');
  if (command === 'activate' && (options.chunk || options.limit !== undefined)) throw new Error('activate takes --configuration for the chunk configuration, and no --chunk or --limit');
  if (command === 'discover' && Boolean(options.run) === Boolean(options.topic)) throw new Error('discover needs either --run <id> or --topic <text>');
  if (command === 'discover' && options.topic && options.topic.trim().length > 200) throw new Error('a discovery topic has at most 200 characters');
  if (command !== 'discover' && (options.run || options.topic || options.includeRejected || options.maxPages !== undefined)) throw new Error('--run, --topic, --include-rejected and --max-pages belong to the discover command');
  if (command === 'retry' && !options.document) throw new Error('retry needs --document <id>');
  if (command !== 'cleanup' && options.retentionDays !== undefined) throw new Error('--retention-days belongs to the cleanup command');
  if (command !== 'cleanup' && command !== 'guides' && options.apply) throw new Error('--apply belongs to the cleanup and guides commands');
  if (command !== 'guides' && (options.frozen || options.maxUsd !== undefined)) throw new Error('--frozen and --max-usd belong to the guides command');
  return options;
}

export function buildSummaryLine(summary: BuildSummary): string {
  const cost = summary.costUsd === null ? 'unknown price' : `USD ${summary.costUsd.toFixed(4)}`;
  const vectors = `${summary.vectors.inserted} vectors (${summary.vectors.embedded} embedded, ${summary.vectors.cached} from the cache)`;
  const generation = summary.generation === null ? 'no generation' : `generation ${summary.generation}${summary.switched ? ` (active: ${summary.activeGeneration ?? 'other configuration'})` : ' (not switched)'}`;
  return `build ${summary.chunkConfiguration} with ${summary.embeddingConfiguration}: ${summary.documents} documents, ${summary.chunks} chunks, ${vectors}, ${summary.tokens} tokens reported, ${cost}, ${summary.truncated} truncated, served by ${summary.servedBy.join(', ') || 'nobody'}, ${summary.seconds} s, ${generation}`;
}

export function vectorSummaryLine(summary: VectorBuildSummary): string {
  const cost = summary.costUsd === null ? 'unknown price' : `USD ${summary.costUsd.toFixed(4)}`;
  const vectors = `${summary.vectors.inserted} vectors (${summary.vectors.embedded} embedded, ${summary.vectors.cached} from the cache)`;
  return `embed ${summary.chunkConfiguration} with ${summary.embeddingConfiguration}: ${summary.chunks} chunks, ${vectors}, ${summary.tokens} tokens reported, ${cost}, ${summary.truncated} truncated, served by ${summary.servedBy.join(', ') || 'nobody'}, ${summary.seconds} s, chunks and index unchanged`;
}

// Runs one job of the command line, recorded under its runner (cli:<host>:<pid>), so the worker's
// start-up recovery leaves it alone while it runs (D14); the row is written as running, so the
// worker's claim never takes it as well
async function runRecorded(db: Db, deps: PipelineDeps, input: { stage: IngestionStageName; sourceId?: string; documentId?: string }): Promise<void> {
  const job = await createRunningJob(db, { trigger: 'administrator', ...input }, cliRunner());
  const started = performance.now();
  const { outcome, summary } = await runJob(db, { ...job, status: 'running' }, deps);
  await finishJob(db, job.id, outcome);
  jsonLog({ ...jobLine(job, outcome, performance.now() - started, new Date()), fetch: summary.fetch ?? null });
}

// Runs the fetcher on one enabled source as a recorded job; a disabled source is refused
export async function fetchOne(db: Db, deps: PipelineDeps, sourceId: string): Promise<void> {
  const source = await db.source.findUnique({ where: { id: sourceId }, select: { enabled: true, name: true } });
  if (!source) throw new Error(`no source has the id ${sourceId}`);
  if (!source.enabled) throw new Error(`the source "${source.name}" is disabled, so it is not fetched; enable it on the admin page first`);
  await runRecorded(db, deps, { stage: 'fetch', sourceId });
}

// Parses the newest version of a document again and builds on to the switch (D7)
export async function retryOne(db: Db, deps: PipelineDeps, documentId: string): Promise<void> {
  const document = await db.document.findUnique({ where: { id: documentId }, select: { sourceId: true } });
  if (!document) throw new Error(`no document has the id ${documentId}`);
  await runRecorded(db, deps, { stage: 'parse', sourceId: document.sourceId, documentId });
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  const env = readProjectEnv();
  const deps = createPipelineDeps(env);
  const db = createDb();
  try {
    switch (options.command) {
      case 'register-snapshot': {
        const snapshot = readSnapshot();
        console.error(`snapshot frozen ${snapshot.frozen} (${snapshot.entries.length} documents) checked against ${snapshot.manifestPath}`);
        const result = await registerSnapshot(db, snapshot, { filesDir: deps.filesDir, ocr: ocrRecord(env) });
        console.error(
          `source ${result.sourceId}${result.sourceCreated ? ' created' : ''}: ${result.documentsCreated} documents and ${result.versionsCreated} versions created, ${result.unchanged} unchanged, ${result.transcriptionsStored} OCR transcriptions stored, ${result.languageLinks} language links set`
        );
        break;
      }
      case 'build': {
        const summary = await runCorpusBuild(db, { chunk: options.chunk!, embedding: options.embedding!, limit: options.limit }, deps);
        console.error(buildSummaryLine(summary));
        break;
      }
      case 'embed': {
        const summary = await runVectorBuild(db, { chunk: options.chunk!, embedding: options.embedding! }, deps);
        console.error(vectorSummaryLine(summary));
        break;
      }
      case 'fetch': {
        if (options.source) {
          await fetchOne(db, deps, options.source);
          break;
        }
        const now = new Date();
        const sources = await db.source.findMany({ where: { enabled: true, checkInterval: { not: null } }, select: { id: true, enabled: true, checkInterval: true, lastCheckedAt: true } });
        const due = sources.filter(source => isDue(source, now));
        console.error(`${due.length} of ${sources.length} scheduled sources are due`);
        for (const source of due) await fetchOne(db, deps, source.id);
        break;
      }
      case 'retry':
        await retryOne(db, deps, options.document!);
        break;
      case 'cleanup': {
        const result = await runCleanup(db, { filesDir: deps.filesDir, retentionDays: options.retentionDays, apply: options.apply === true });
        for (const version of result.versions) console.error(`${result.applied ? 'removed' : 'would remove'} version ${version.id} (document ${version.documentId}, v${version.version}, ${version.supersededAt ? `superseded ${version.supersededAt.toISOString()}` : 'never current'})`);
        for (const name of result.indexFiles) console.error(`${result.applied ? 'removed' : 'would remove'} index file ${name}`);
        for (const name of result.orphanDirectories) console.error(`${result.applied ? 'removed' : 'would remove'} orphan directory documents/${name}`);
        console.error(cleanupSummaryLine(result));
        break;
      }
      case 'guides': {
        const guides = guideDeps(env, deps.filesDir);
        if (!guides) throw new Error('no generator is configured (GENERATOR_MODEL), so no guide can be written');
        await runGuides(db, guides, { frozen: options.frozen === true, apply: options.apply === true, ...(options.limit !== undefined && { limit: options.limit }), ...(options.maxUsd !== undefined && { maxUsd: options.maxUsd }) }, line => console.error(line));
        break;
      }
      case 'discover': {
        if (!deps.fetcher) throw new Error('no fetcher is configured');
        // The limits of the admin page hold here too: one run at a time, at most twenty a day
        if (options.run) await assertDiscoveryMayRun(db, options.run);
        const runId = options.run ?? (await createDiscoveryRun(db, options.topic!, { ...(options.includeRejected && { includeRejected: true }), ...(options.maxPages !== undefined && { maxPages: options.maxPages }) }));
        const outcome = await runDiscovery(db, runId, { fetcher: deps.fetcher, allowedHosts: parseAllowedHosts(env.FETCH_ALLOWED_HOSTS), embedder: await discoveryEmbedder(db, deps.embedderFor), runner: cliRunner(), log: jsonLog });
        const stats = outcome.stats;
        console.error(
          outcome.status === 'succeeded' && stats
            ? `discovery run ${runId}: ${stats.hosts} hosts, ${stats.sitemaps} sitemaps, ${stats.pagesFetched} requests (${stats.failures} failed), ${stats.found} addresses found, ${outcome.candidates} candidates (${outcome.duplicates} already sources, ${stats.skippedRejected} rejected earlier left out), ${stats.embedded} embedded, ${stats.tokens} tokens, USD ${stats.costUsd.toFixed(6)}`
            : `discovery run ${runId} failed: ${outcome.error ?? 'unknown error'}`
        );
        break;
      }
      case 'activate': {
        const result = await activateConfiguration(db, { configuration: options.configuration!, embedding: options.embedding, generation: options.generation, method: options.method, filesDir: deps.filesDir });
        const gen = result.generation !== null ? `, BM25 generation ${result.generation}` : '';
        console.error(
          `active: ${result.chunkConfiguration} with ${result.embeddingConfiguration}, ${result.method} retrieval${gen} (${result.versions} served versions, ${result.chunks} chunks, ${result.vectors} vectors); before: ${result.previous.chunkConfiguration} with ${result.previous.embeddingConfiguration}, ${result.previous.method}, generation ${result.previous.generation}`
        );
        break;
      }
      case 'run': {
        const controller = new AbortController();
        for (const signal of ['SIGTERM', 'SIGINT'] as const) process.once(signal, () => controller.abort());
        await runLoop(db, deps, { signal: controller.signal, discovery: { allowedHosts: parseAllowedHosts(env.FETCH_ALLOWED_HOSTS) } });
        break;
      }
    }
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
