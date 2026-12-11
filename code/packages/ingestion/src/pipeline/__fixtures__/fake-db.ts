import { randomUUID } from 'node:crypto';
import type { Db } from '@rag/db';

// An in-memory stand-in for the Prisma calls the pipeline stages make, for the tests that run
// without a database: the model methods over plain rows (where, select, orderBy, take), one
// transaction that runs on the same store, and the few raw statements of the embed, switch and
// claim steps, recognised by their text. Vector tables are maps per embedding configuration, and
// deleting chunks removes their vectors as the ON DELETE CASCADE of the real tables does.

type Row = Record<string, unknown>;
type Where = Record<string, unknown>;

const MODELS = [
  'source',
  'document',
  'documentVersion',
  'ocrTranscription',
  'tag',
  'sourceTag',
  'documentTag',
  'chunk',
  'chunkConfiguration',
  'embeddingConfiguration',
  'ingestionJob',
  'registryEvent',
  'activeConfiguration',
  'message',
  'evaluationRun',
  'indexGeneration',
  'discoveryRun'
] as const;
type Model = (typeof MODELS)[number];

const DEFAULTS: Partial<Record<Model, (now: Date) => Row>> = {
  source: now => ({ includeTypes: [], checkInterval: null, reviewPolicy: 'review', defaultDocumentType: null, defaultProgrammes: [], defaultLanguage: null, defaultValidity: null, enabled: true, createdAt: now, updatedAt: now, lastCheckedAt: null, lastChangeAt: null, lastStatus: null, etag: null, lastModified: null, consecutiveFailures: 0, version: 1 }),
  document: now => ({ programmes: [], validFrom: null, validTo: null, status: 'pending_review', lockedFields: [], firstSeenAt: now, currentVersionId: null, languageVersionId: null, version: 1, etag: null, lastModified: null }),
  documentVersion: now => ({ pageCount: null, ocrPages: [], parseWarnings: [], fetchedAt: now, uploadedById: null, parseStatus: 'pending', supersededAt: null }),
  ocrTranscription: now => ({ createdAt: now }),
  ingestionJob: now => ({ claimedBy: null, sourceId: null, documentId: null, status: 'queued', requestedById: null, startedAt: null, finishedAt: null, error: null, documentsCount: 0, chunksCount: 0, chunkConfigurationId: null, embeddingConfigurationId: null, createdAt: now }),
  registryEvent: now => ({ sourceId: null, detail: null, at: now }),
  activeConfiguration: now => ({ id: 1, rerankingEnabled: false, rerankerConfigurationId: null, activatedAt: now }),
  message: now => ({ citedChunkIds: [], citedSources: null, createdAt: now }),
  evaluationRun: now => ({ summary: null, startedAt: now }),
  indexGeneration: now => ({ createdAt: now }),
  discoveryRun: now => ({ webSearch: false, jobId: null, status: 'queued', requestedById: null, createdAt: now, finishedAt: null, error: null, stats: null })
};

// The unique keys the fake enforces, as the database would, with Prisma's error code
const UNIQUE: Partial<Record<Model, string[][]>> = {
  indexGeneration: [['chunkConfigurationId', 'generation']],
  source: [['location']]
};

const same = (x: unknown, y: unknown): boolean => (x instanceof Date && y instanceof Date ? x.getTime() === y.getTime() : x === y);

function matchesCondition(value: unknown, condition: unknown): boolean {
  if (condition === null || condition === undefined || typeof condition !== 'object' || condition instanceof Date || Array.isArray(condition)) return same(value, condition);
  const ops = condition as Record<string, unknown>;
  for (const [op, operand] of Object.entries(ops)) {
    switch (op) {
      case 'equals':
        if (!same(value, operand)) return false;
        break;
      case 'in':
        if (!(operand as unknown[]).some(item => same(value, item))) return false;
        break;
      case 'notIn':
        if ((operand as unknown[]).some(item => same(value, item))) return false;
        break;
      case 'not':
        if (matchesCondition(value, operand)) return false;
        break;
      case 'lt':
        if (!((value as number) < (operand as number))) return false;
        break;
      case 'lte':
        if (!((value as number) <= (operand as number))) return false;
        break;
      case 'gt':
        if (!((value as number) > (operand as number))) return false;
        break;
      case 'gte':
        if (!((value as number) >= (operand as number))) return false;
        break;
      default:
        throw new Error(`fake db: operator "${op}" is not supported`);
    }
  }
  return true;
}

function matches(row: Row, where: Where | undefined): boolean {
  if (!where) return true;
  return Object.entries(where).every(([key, condition]) => {
    if (key === 'OR') return (condition as Where[]).some(part => matches(row, part));
    if (key === 'AND') return (condition as Where[]).every(part => matches(row, part));
    if (key === 'NOT') return !matches(row, condition as Where);
    if (!(key in row) && typeof condition === 'object' && condition !== null && !Array.isArray(condition) && !(condition instanceof Date) && !Object.keys(condition).some(op => ['equals', 'in', 'notIn', 'not', 'lt', 'lte', 'gt', 'gte'].includes(op))) {
      throw new Error(`fake db: relation filter "${key}" is not supported`);
    }
    return matchesCondition(row[key], condition);
  });
}

function compare(x: unknown, y: unknown): number {
  if (x instanceof Date && y instanceof Date) return x.getTime() - y.getTime();
  if (typeof x === 'number' && typeof y === 'number') return x - y;
  const a = String(x);
  const b = String(y);
  return a < b ? -1 : a > b ? 1 : 0;
}

function ordered(rows: Row[], orderBy: unknown): Row[] {
  if (!orderBy) return rows;
  const keys = (Array.isArray(orderBy) ? orderBy : [orderBy]) as Array<Record<string, 'asc' | 'desc'>>;
  return [...rows].sort((x, y) => {
    for (const entry of keys) {
      const [field, direction] = Object.entries(entry)[0]!;
      const c = compare(x[field], y[field]);
      if (c !== 0) return direction === 'desc' ? -c : c;
    }
    return 0;
  });
}

// The data of an update with Prisma's atomic number operations ({ increment: 1 }) applied to the row
function applyData(row: Row, data: Row): void {
  for (const [key, value] of Object.entries(data)) {
    if (value && typeof value === 'object' && !Array.isArray(value) && !(value instanceof Date)) {
      const ops = value as Record<string, number>;
      if ('increment' in ops) row[key] = (row[key] as number) + ops.increment!;
      else if ('decrement' in ops) row[key] = (row[key] as number) - ops.decrement!;
      else if ('set' in ops) row[key] = ops.set;
      else row[key] = value;
    } else row[key] = value;
  }
}

function selected(row: Row, select: Record<string, boolean> | undefined): Row {
  if (!select) return { ...row };
  return Object.fromEntries(Object.keys(select).filter(key => select[key]).map(key => [key, row[key]]));
}

export interface FakeDb {
  db: Db;
  tables: Record<Model, Row[]>;
  vectors: Map<string, Map<string, { configurationId: string; vector: string }>>;
  statements: string[];
  now: () => Date;
  insert(model: Model, row: Row): Row;
}

interface Args {
  where?: Where;
  select?: Record<string, boolean>;
  orderBy?: unknown;
  take?: number;
  data?: Row | Row[];
}

export function createFakeDb(options: { now?: () => Date } = {}): FakeDb {
  const now = options.now ?? (() => new Date());
  const tables = Object.fromEntries(MODELS.map(model => [model, [] as Row[]])) as Record<Model, Row[]>;
  const vectors = new Map<string, Map<string, { configurationId: string; vector: string }>>();
  const statements: string[] = [];

  const insert = (model: Model, data: Row): Row => {
    const row: Row = { ...(DEFAULTS[model]?.(now()) ?? {}), ...data };
    for (const key of UNIQUE[model] ?? []) {
      if (tables[model].some(other => key.every(field => same(other[field], row[field])))) {
        throw Object.assign(new Error(`Unique constraint failed on the fields: (${key.join(', ')})`), { code: 'P2002' });
      }
    }
    if (!('id' in row) && model !== 'sourceTag' && model !== 'documentTag') row.id = randomUUID();
    tables[model].push(row);
    return row;
  };

  const vectorTable = (sql: string) => {
    const name = /"(chunk_embedding_[a-z0-9_]+)"/u.exec(sql)?.[1];
    if (!name) throw new Error(`fake db: no vector table in ${sql}`);
    let table = vectors.get(name);
    if (!table) vectors.set(name, (table = new Map()));
    return table;
  };

  const modelApi = (model: Model) => {
    const rows = () => tables[model];
    const find = (args: Args = {}) => ordered(rows().filter(row => matches(row, args.where)), args.orderBy);
    return {
      findMany: async (args: Args = {}) => find(args).slice(0, args.take ?? undefined).map(row => selected(row, args.select)),
      findFirst: async (args: Args = {}) => {
        const row = find(args)[0];
        return row ? selected(row, args.select) : null;
      },
      findFirstOrThrow: async (args: Args = {}) => {
        const row = find(args)[0];
        if (!row) throw new Error(`fake db: no ${model} row matches`);
        return selected(row, args.select);
      },
      findUnique: async (args: Args) => {
        const row = find(args)[0];
        return row ? selected(row, args.select) : null;
      },
      findUniqueOrThrow: async (args: Args) => {
        const row = find(args)[0];
        if (!row) throw new Error(`fake db: no ${model} row matches ${JSON.stringify(args.where)}`);
        return selected(row, args.select);
      },
      count: async (args: Args = {}) => find(args).length,
      create: async (args: Args) => selected(insert(model, args.data as Row), args.select),
      createMany: async (args: Args) => {
        for (const data of args.data as Row[]) insert(model, data);
        return { count: (args.data as Row[]).length };
      },
      update: async (args: Args) => {
        const row = find(args)[0];
        if (!row) throw new Error(`fake db: no ${model} row to update for ${JSON.stringify(args.where)}`);
        applyData(row, args.data as Row);
        if ('updatedAt' in row) row.updatedAt = now();
        return selected(row, args.select);
      },
      updateMany: async (args: Args) => {
        const found = find(args);
        for (const row of found) applyData(row, args.data as Row);
        return { count: found.length };
      },
      deleteMany: async (args: Args = {}) => {
        const found = find(args);
        const ids = new Set(found.map(row => row.id));
        tables[model] = rows().filter(row => !ids.has(row.id));
        if (model === 'chunk') for (const table of vectors.values()) for (const id of ids) table.delete(id as string);
        return { count: found.length };
      },
      delete: async (args: Args) => {
        const row = find(args)[0];
        if (!row) throw new Error(`fake db: no ${model} row to delete for ${JSON.stringify(args.where)}`);
        tables[model] = rows().filter(other => other !== row);
        return selected(row, args.select);
      },
      upsert: async (args: Args & { create: Row; update: Row }) => {
        const row = find(args)[0];
        if (row) {
          Object.assign(row, args.update);
          return selected(row, args.select);
        }
        return selected(insert(model, args.create), args.select);
      }
    };
  };

  const client: Record<string, unknown> = {};
  for (const model of MODELS) client[model] = modelApi(model);

  client.$transaction = async (fn: (tx: unknown) => Promise<unknown>) => fn(client);
  client.$disconnect = async () => undefined;

  client.$queryRawUnsafe = async (sql: string, ...params: unknown[]) => {
    statements.push(sql);
    if (sql.startsWith('SELECT c."id"::text AS "id" FROM "Chunk" c LEFT JOIN')) {
      const table = vectorTable(sql);
      return tables.chunk
        .filter(row => row.chunkConfigurationId === params[0] && !table.has(row.id as string))
        .map(row => ({ id: row.id }))
        .sort((x, y) => compare(x.id, y.id));
    }
    if (sql.startsWith('SELECT count(*)::int AS "n" FROM "Chunk" c WHERE')) {
      const versions = new Set(params[1] as string[]);
      return [{ n: tables.chunk.filter(row => row.chunkConfigurationId === params[0] && versions.has(row.documentVersionId as string)).length }];
    }
    if (sql.startsWith('SELECT count(*)::int AS "n" FROM "chunk_embedding_')) {
      const table = vectorTable(sql);
      const versions = new Set(params[1] as string[]);
      const byId = new Map(tables.chunk.map(row => [row.id as string, row]));
      let n = 0;
      for (const [id, entry] of table) {
        const chunk = byId.get(id);
        if (entry.configurationId === params[0] && chunk && versions.has(chunk.documentVersionId as string)) n++;
      }
      return [{ n }];
    }
    if (sql.startsWith(`SELECT DISTINCT s->>'documentVersionId'`)) {
      const ids = new Set<string>();
      const chunkVersion = new Map(tables.chunk.map(row => [row.id as string, row.documentVersionId as string]));
      for (const message of tables.message) {
        if (Array.isArray(message.citedSources)) for (const source of message.citedSources as Row[]) ids.add(source.documentVersionId as string);
        for (const chunkId of message.citedChunkIds as string[]) if (chunkVersion.has(chunkId)) ids.add(chunkVersion.get(chunkId)!);
      }
      return [...ids].map(id => ({ id }));
    }
    if (sql.startsWith('SELECT "id" FROM "ActiveConfiguration" WHERE "id" = 1 FOR UPDATE')) return tables.activeConfiguration.map(row => ({ id: row.id }));
    if (sql.startsWith('UPDATE "IngestionJob" SET "status" = \'running\'')) {
      const queued = ordered(tables.ingestionJob.filter(row => row.status === 'queued'), [{ createdAt: 'asc' }, { id: 'asc' }])[0];
      if (!queued) return [];
      queued.status = 'running';
      queued.startedAt = now();
      queued.claimedBy = params[0] ?? null;
      return [{ ...queued }];
    }
    throw new Error(`fake db: unknown query ${sql}`);
  };

  client.$executeRawUnsafe = async (sql: string, ...params: unknown[]) => {
    statements.push(sql);
    if (sql.startsWith('INSERT INTO "chunk_embedding_')) {
      const table = vectorTable(sql);
      const [ids, configurationId, texts] = params as [string[], string, string[]];
      ids.forEach((id, i) => {
        if (table.has(id)) throw new Error(`duplicate key value violates unique constraint: ${id}`);
        table.set(id, { configurationId, vector: texts[i]! });
      });
      return ids.length;
    }
    if (sql.startsWith('UPDATE "chunk_embedding_')) {
      const table = vectorTable(sql);
      const [to, from] = params as [string, string];
      let n = 0;
      for (const entry of table.values()) {
        if (entry.configurationId !== from) continue;
        entry.configurationId = to;
        n++;
      }
      return n;
    }
    throw new Error(`fake db: unknown statement ${sql}`);
  };

  return { db: client as unknown as Db, tables, vectors, statements, now, insert };
}
