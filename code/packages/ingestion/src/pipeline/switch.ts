import { vectorTableName, type Db } from '@rag/db';
import { servedVersionIds, type PendingVersion } from './indexer.ts';
import type { Client } from './types.ts';

// The atomic switch (architecture.md, Section 5.7): one transaction marks the pending versions
// current and the versions they replace superseded, and writes the new BM25 generation into
// ActiveConfiguration when the chunk configuration is the active one. Inside it, under a lock on
// the active row, the switch checks that the documents served now are the ones the index file was
// built over (an approval or an exclusion committed meanwhile refuses the switch, and the index job
// that change queued builds the file again), that every pending version parsed and has chunks, and
// that the chunk count and the vector count over the served versions are equal, so the dense and
// the lexical branch cannot serve different chunk sets.
//
// A re-chunking build of a configuration that is not an evaluation build (run.ts) writes its chunk
// rows and vectors under a staging configuration while the old rows keep serving; the switch then
// replaces the old rows of those versions by the staged ones in the same transaction.

export interface SwitchOptions {
  chunkConfigurationId: string;
  // The embedding configuration whose vector table is verified against the chunk rows
  embeddingConfiguration: string;
  generation: number;
  // The versions the index file was built over
  versionIds: readonly string[];
  pending?: ReadonlyArray<PendingVersion>;
  // The staging configuration whose rows replace the configuration's rows of the versions
  stagingConfigurationId?: string;
  now?: () => Date;
}

export interface SwitchResult {
  chunks: number;
  vectors: number;
  switched: number;
  superseded: number;
  // The generation written into the active row, or null when the configuration is not the active one
  activeGeneration: number | null;
}

export const LOCK_ACTIVE_SQL = `SELECT "id" FROM "ActiveConfiguration" WHERE "id" = 1 FOR UPDATE`;

export function chunkCountSql(): string {
  return `SELECT count(*)::int AS "n" FROM "Chunk" c WHERE c."chunkConfigurationId" = $1::uuid AND c."documentVersionId" = ANY($2::uuid[])`;
}

export function vectorCountSql(table: string): string {
  return `SELECT count(*)::int AS "n" FROM "${table}" e JOIN "Chunk" c ON c."id" = e."chunk_id" WHERE e."chunk_configuration_id" = $1::uuid AND c."documentVersionId" = ANY($2::uuid[])`;
}

export function moveVectorsSql(table: string): string {
  return `UPDATE "${table}" SET "chunk_configuration_id" = $1::uuid WHERE "chunk_configuration_id" = $2::uuid`;
}

export async function verifyCounts(db: Client, options: Pick<SwitchOptions, 'chunkConfigurationId' | 'embeddingConfiguration' | 'versionIds'>): Promise<{ chunks: number; vectors: number }> {
  const versionIds = [...options.versionIds];
  const chunkRows = await db.$queryRawUnsafe<Array<{ n: number }>>(chunkCountSql(), options.chunkConfigurationId, versionIds);
  const vectorRows = await db.$queryRawUnsafe<Array<{ n: number }>>(vectorCountSql(vectorTableName(options.embeddingConfiguration)), options.chunkConfigurationId, versionIds);
  return { chunks: Number(chunkRows[0]?.n ?? 0), vectors: Number(vectorRows[0]?.n ?? 0) };
}

const sameSet = (x: readonly string[], y: readonly string[]) => x.length === y.length && [...x].sort().every((id, i) => id === [...y].sort()[i]);

export async function switchVersions(db: Db, options: SwitchOptions): Promise<SwitchResult> {
  const now = options.now ?? (() => new Date());
  return db.$transaction(async tx => {
    await tx.$queryRawUnsafe(LOCK_ACTIVE_SQL);
    const served = await servedVersionIds(tx, options.pending ?? []);
    if (!sameSet(served, options.versionIds)) {
      throw new Error('no switch: the served documents changed while the index was built (an approval, an exclusion or another switch); the index job that change queued builds it again');
    }
    // A version becomes current only when its parse succeeded and it has chunks of the configuration,
    // and only on a served document: a document under review gets its current version at approval
    const rowsConfiguration = options.stagingConfigurationId ?? options.chunkConfigurationId;
    for (const p of options.pending ?? []) {
      const version = await tx.documentVersion.findUniqueOrThrow({ where: { id: p.versionId }, select: { parseStatus: true } });
      if (version.parseStatus !== 'parsed') throw new Error(`no switch: version ${p.versionId} has the parse status ${version.parseStatus}`);
      const chunks = await tx.chunk.count({ where: { documentVersionId: p.versionId, chunkConfigurationId: rowsConfiguration } });
      if (chunks === 0) throw new Error(`no switch: version ${p.versionId} has no chunk of the configuration`);
    }
    const counts = await verifyCounts(tx, { ...options, chunkConfigurationId: rowsConfiguration });
    if (counts.chunks !== counts.vectors) {
      throw new Error(`no switch: ${counts.chunks} chunks but ${counts.vectors} vectors in ${vectorTableName(options.embeddingConfiguration)} over the served versions`);
    }
    if (options.stagingConfigurationId) {
      // The old rows of the versions go, their vectors with them (ON DELETE CASCADE); the staged rows and vectors take their place
      await tx.chunk.deleteMany({ where: { chunkConfigurationId: options.chunkConfigurationId, documentVersionId: { in: [...options.versionIds] } } });
      await tx.chunk.updateMany({ where: { chunkConfigurationId: options.stagingConfigurationId }, data: { chunkConfigurationId: options.chunkConfigurationId } });
      await tx.$executeRawUnsafe(moveVectorsSql(vectorTableName(options.embeddingConfiguration)), options.chunkConfigurationId, options.stagingConfigurationId);
      await tx.chunkConfiguration.delete({ where: { id: options.stagingConfigurationId } });
    }
    let switched = 0;
    let superseded = 0;
    const at = now();
    for (const p of options.pending ?? []) {
      const document = await tx.document.findUniqueOrThrow({ where: { id: p.documentId }, select: { currentVersionId: true, status: true } });
      if (document.currentVersionId === p.versionId) continue;
      if (document.status !== 'active' && document.status !== 'missing') continue;
      await tx.document.update({ where: { id: p.documentId }, data: { currentVersionId: p.versionId } });
      switched++;
      if (document.currentVersionId) {
        await tx.documentVersion.update({ where: { id: document.currentVersionId }, data: { supersededAt: at } });
        superseded++;
      }
    }
    const active = await tx.activeConfiguration.findUnique({ where: { id: 1 }, select: { chunkConfigurationId: true } });
    let activeGeneration: number | null = null;
    if (active && active.chunkConfigurationId === options.chunkConfigurationId) {
      await tx.activeConfiguration.update({ where: { id: 1 }, data: { bm25Generation: options.generation } });
      activeGeneration = options.generation;
    }
    return { ...counts, switched, superseded, activeGeneration };
  });
}
