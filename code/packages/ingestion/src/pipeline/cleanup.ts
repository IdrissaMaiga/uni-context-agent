import { existsSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { Db } from '@rag/db';
import { bm25Directory, DOCUMENTS_DIR } from './files.ts';
import { byString, FETCHER_ACTOR, isFrozenSnapshot } from './types.ts';

// The cleanup job (architecture.md, Sections 4.2, 5.7 and 11). It removes three things, and only
// these: document versions superseded longer ago than the retention period (rows, chunks, vectors
// through the cascade, transcriptions and their files), versions that never became current and
// never will (a failed parse, or one a newer version of its document replaced before it was
// served) once they are older than the retention period, BM25 index files that index jobs of the
// worker wrote beyond the two newest generations of each chunk configuration, and directories on
// the volume that no version row names (the leftover of a crash between writing a file and
// committing its row). It never removes a current version, a version that a stored message cites,
// a version of the frozen snapshot, the newest version of a document under review, the generation
// ActiveConfiguration names, a generation an evaluation run recorded, a file of an unknown
// configuration, or a file that no index job made: the generations of the command line's builds
// (the evaluation's stage 1 builds among them) and every file older than the IndexGeneration table
// stay. The plan is computed first and applied only on request, so the command line shows it as a
// dry run.

export const DEFAULT_RETENTION_DAYS = 30;
export const KEPT_GENERATIONS = 2;
// A directory without a row is left alone for a day: a fetch writes the file before the row
export const ORPHAN_MIN_AGE_MS = 24 * 60 * 60 * 1000;

const INDEX_FILE = /^bm25-([\w.-]+)-(\d+)\.idx$/u;

// The document versions that stored messages cite: through the copy of the sources panel, and
// through a cited chunk that still exists
export const CITED_VERSIONS_SQL = [
  `SELECT DISTINCT s->>'documentVersionId' AS "id" FROM "Message" m`,
  `CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(m."citedSources") = 'array' THEN m."citedSources" ELSE '[]'::jsonb END) s`,
  `UNION SELECT DISTINCT c."documentVersionId"::text AS "id" FROM "Message" m JOIN "Chunk" c ON c."id" = ANY(m."citedChunkIds")`
].join(' ');

export interface CleanupOptions {
  filesDir: string;
  retentionDays?: number | undefined;
  now?: () => Date;
}

export interface CleanupPlan {
  cutoff: Date;
  versions: Array<{ id: string; documentId: string; version: number; supersededAt: Date | null; reason: 'superseded' | 'never_current' }>;
  // Superseded long enough, but cited by a stored message
  citedKept: number;
  indexFiles: string[];
  // The generations kept per configuration
  keptGenerations: Record<string, number[]>;
  orphanDirectories: string[];
}

export interface CleanupResult extends CleanupPlan {
  applied: boolean;
}

async function citedVersionIds(db: Db): Promise<Set<string>> {
  const rows = await db.$queryRawUnsafe<Array<{ id: string | null }>>(CITED_VERSIONS_SQL);
  return new Set(rows.flatMap(row => (row.id ? [row.id] : [])));
}

// The generation an evaluation run recorded in its summary (packages/eval, runs.ts)
function recordedGeneration(summary: unknown): number | null {
  const generation = (summary as { chunk?: { bm25Generation?: unknown } } | null)?.chunk?.bm25Generation;
  return typeof generation === 'number' && Number.isInteger(generation) ? generation : null;
}

export async function planCleanup(db: Db, options: CleanupOptions): Promise<CleanupPlan> {
  const now = options.now ?? (() => new Date());
  const retentionDays = options.retentionDays ?? DEFAULT_RETENTION_DAYS;
  const cutoff = new Date(now().getTime() - retentionDays * 24 * 60 * 60 * 1000);

  // Versions
  const [superseded, documents, cited] = await Promise.all([
    db.documentVersion.findMany({ where: { supersededAt: { lt: cutoff, not: null } }, select: { id: true, documentId: true, version: true, supersededAt: true } }),
    db.document.findMany({ select: { id: true, status: true, currentVersionId: true } }),
    citedVersionIds(db)
  ]);
  const current = new Set(documents.flatMap(document => (document.currentVersionId ? [document.currentVersionId] : [])));
  const underReview = new Set(documents.filter(document => document.status === 'pending_review').map(document => document.id));
  // Versions that never became current: a failed parse, or a version a newer one replaced before it was served
  const neverCurrent = await db.documentVersion.findMany({
    where: { supersededAt: null, fetchedAt: { lt: cutoff } },
    select: { id: true, documentId: true, version: true, parseStatus: true }
  });
  const newest = new Map<string, number>();
  for (const row of await db.documentVersion.findMany({ select: { documentId: true, version: true } })) newest.set(row.documentId, Math.max(newest.get(row.documentId) ?? 0, row.version));
  const frozenDocuments = new Set<string>();
  const sources = await db.source.findMany({ select: { id: true, kind: true, location: true } });
  const frozenSources = new Set(sources.filter(isFrozenSnapshot).map(source => source.id));
  if (frozenSources.size > 0) {
    for (const document of await db.document.findMany({ where: { sourceId: { in: [...frozenSources] } }, select: { id: true } })) frozenDocuments.add(document.id);
  }
  // The newest version of a document under review is what the administrator reviews, failed parse or
  // not, so it stays until the review decides
  const reviewed = (version: { documentId: string; version: number }) => underReview.has(version.documentId) && version.version === newest.get(version.documentId);
  const stray = neverCurrent.filter(
    version => !current.has(version.id) && !frozenDocuments.has(version.documentId) && !reviewed(version) && (version.parseStatus === 'failed' || version.version < (newest.get(version.documentId) ?? 0))
  );
  const candidates = [
    ...superseded.filter(version => !current.has(version.id) && !frozenDocuments.has(version.documentId)).map(version => ({ ...version, reason: 'superseded' as const })),
    ...stray.map(version => ({ id: version.id, documentId: version.documentId, version: version.version, supersededAt: null, reason: 'never_current' as const }))
  ];
  const versions = candidates
    .filter(version => !cited.has(version.id))
    .map(version => ({ id: version.id, documentId: version.documentId, version: version.version, supersededAt: version.supersededAt, reason: version.reason }))
    .sort((x, y) => byString(x.id, y.id));

  // BM25 index files
  const [configurations, active, runs, made] = await Promise.all([
    db.chunkConfiguration.findMany({ select: { id: true, name: true } }),
    db.activeConfiguration.findUnique({ where: { id: 1 }, select: { chunkConfigurationId: true, bm25Generation: true } }),
    db.evaluationRun.findMany({ select: { chunkConfigurationId: true, summary: true } }),
    db.indexGeneration.findMany({ where: { origin: 'job' }, select: { chunkConfigurationId: true, generation: true } })
  ]);
  const nameOf = new Map(configurations.map(configuration => [configuration.id, configuration.name]));
  const protectedGenerations = new Map<string, Set<number>>();
  const protect = (name: string | undefined, generation: number | null) => {
    if (!name || generation === null) return;
    if (!protectedGenerations.has(name)) protectedGenerations.set(name, new Set());
    protectedGenerations.get(name)!.add(generation);
  };
  if (active) protect(nameOf.get(active.chunkConfigurationId), active.bm25Generation);
  // The generations index jobs of the worker made; only these may be removed
  const removable = new Set(made.map(row => `${nameOf.get(row.chunkConfigurationId)}:${row.generation}`));
  for (const run of runs) protect(nameOf.get(run.chunkConfigurationId), recordedGeneration(run.summary));

  const directory = bm25Directory(options.filesDir);
  const byConfiguration = new Map<string, number[]>();
  if (existsSync(directory)) {
    for (const name of readdirSync(directory)) {
      const match = INDEX_FILE.exec(name);
      if (!match) continue;
      const list = byConfiguration.get(match[1]!) ?? [];
      list.push(Number(match[2]));
      byConfiguration.set(match[1]!, list);
    }
  }
  const known = new Set(nameOf.values());
  const indexFiles: string[] = [];
  const keptGenerations: Record<string, number[]> = {};
  for (const [name, generations] of [...byConfiguration].sort(([x], [y]) => byString(x, y))) {
    const sorted = [...generations].sort((x, y) => y - x);
    // A file of a configuration the database does not know is not this job's to judge
    if (!known.has(name)) {
      keptGenerations[name] = sorted.sort((x, y) => x - y);
      continue;
    }
    const keep = new Set([...sorted.slice(0, KEPT_GENERATIONS), ...(protectedGenerations.get(name) ?? [])]);
    keptGenerations[name] = sorted.filter(generation => keep.has(generation) || !removable.has(`${name}:${generation}`)).sort((x, y) => x - y);
    for (const generation of sorted) if (!keep.has(generation) && removable.has(`${name}:${generation}`)) indexFiles.push(`bm25-${name}-${generation}.idx`);
  }
  indexFiles.sort(byString);

  // Directories without a version row
  const documentsDir = join(options.filesDir, DOCUMENTS_DIR);
  const orphanDirectories: string[] = [];
  if (existsSync(documentsDir)) {
    const all = new Set((await db.documentVersion.findMany({ select: { id: true } })).map(version => version.id));
    for (const name of readdirSync(documentsDir)) {
      if (all.has(name)) continue;
      const path = join(documentsDir, name);
      const stat = statSync(path);
      if (!stat.isDirectory() || now().getTime() - stat.mtimeMs < ORPHAN_MIN_AGE_MS) continue;
      orphanDirectories.push(name);
    }
  }
  orphanDirectories.sort(byString);

  return { cutoff, versions, citedKept: candidates.length - versions.length, indexFiles, keptGenerations, orphanDirectories };
}

// Applies a plan: the version rows go with a `deleted` event on their document each, then the files
export async function applyCleanup(db: Db, plan: CleanupPlan, filesDir: string): Promise<void> {
  for (const version of plan.versions) {
    const document = await db.document.findUnique({ where: { id: version.documentId }, select: { sourceId: true, currentVersionId: true } });
    // Checked again: the version may have become current since the plan was made
    if (!document || document.currentVersionId === version.id) continue;
    await db.$transaction(async tx => {
      await tx.documentVersion.deleteMany({ where: { id: version.id } });
      await tx.registryEvent.create({
        data: { subject: 'document', subjectId: version.documentId, sourceId: document.sourceId, actor: FETCHER_ACTOR, action: 'deleted', detail: { cleanup: true, versionId: version.id, version: version.version, reason: version.reason } }
      });
    });
    rmSync(join(filesDir, DOCUMENTS_DIR, version.id), { recursive: true, force: true });
  }
  for (const name of plan.indexFiles) rmSync(join(bm25Directory(filesDir), name), { force: true });
  for (const name of plan.orphanDirectories) rmSync(join(filesDir, DOCUMENTS_DIR, name), { recursive: true, force: true });
}

export async function runCleanup(db: Db, options: CleanupOptions & { apply: boolean }): Promise<CleanupResult> {
  const plan = await planCleanup(db, options);
  if (options.apply) await applyCleanup(db, plan, options.filesDir);
  return { ...plan, applied: options.apply };
}

export function cleanupSummaryLine(result: CleanupResult): string {
  const verb = result.applied ? 'removed' : 'would remove';
  const generations = Object.entries(result.keptGenerations)
    .map(([name, kept]) => `${name}: ${kept.join(', ') || 'none'}`)
    .join('; ');
  return `cleanup ${result.applied ? '' : '(dry run) '}${verb} ${result.versions.length} versions superseded before ${result.cutoff.toISOString().slice(0, 10)} (${result.citedKept} cited kept), ${result.indexFiles.length} index files, ${result.orphanDirectories.length} orphan directories; generations kept: ${generations || 'none'}`;
}
