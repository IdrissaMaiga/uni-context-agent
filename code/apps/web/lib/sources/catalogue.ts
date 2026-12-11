import type { Db, DocumentStatus, DocumentType, Language, Prisma, SourceKind } from '@rag/db';
import { sourceTypeOf, type SourceGuide, type SourceType } from '@rag/shared';

// Sources as a person sees them (architecture.md, Section 4.1, "Sources as the user sees them").
// One concept on every page: a source. Each `Document` is a source whose type comes from the MIME
// type of its current version (or its address and kind); a registry `Source` of kind listing is a
// website source whose discovered documents are its children; a registry entry of kind page, file,
// upload or text is the same thing as its single document and appears once, as that document. A
// registry entry that has not brought in its document yet (a page waiting for its first fetch)
// appears as a source of its own, waiting. Every source is one row of a flat list: a website and the
// pages it discovered are separate sources, each page noting the website it was found on. The
// documents of the frozen snapshot are ordinary sources, read-only (`frozen`), because the evaluation
// uses them. Nothing here writes.

const FROZEN_LOCATION_PREFIX = 'snapshot:';
const isFrozenRegistry = (source: { kind: string; location: string }): boolean => source.kind === 'upload' && source.location.startsWith(FROZEN_LOCATION_PREFIX);
const isPastedText = (source: { kind: string }): boolean => source.kind === 'text';

export interface TagLabel {
  id: string;
  slug: string;
  labelHu: string;
  labelEn: string;
  colour: string | null;
}

export type SourceEntity = 'document' | 'website' | 'waiting';
// The status a person reads: a document's review status, a website's or a waiting entry's state
export type SourceState = DocumentStatus | 'website' | 'waiting' | 'disabled';

export interface SourceEntry {
  // The id the pages and the chat use: the document id, or the registry id of a website or a waiting entry
  id: string;
  entity: SourceEntity;
  registryId: string;
  registryKind: SourceKind;
  documentId: string | null;
  type: SourceType;
  title: string;
  // Null for an internal address (an old pasted text at text:, the snapshot files)
  url: string | null;
  state: SourceState;
  // Served to the chat and the API (active or missing, with a current version)
  served: boolean;
  // The last change: the fetch of the current version, a website's last change, or its creation
  updatedAt: Date | null;
  language: Language | null;
  documentType: DocumentType | null;
  programmes: string[];
  // Own and inherited tags together, by slug
  tags: TagLabel[];
  // The website a discovered page was found on, and its name
  parentId: string | null;
  parentTitle: string | null;
  // Read-only: a source of the frozen snapshot, which the evaluation uses
  frozen: boolean;
  isPublic: boolean;
  enabled: boolean;
  consecutiveFailures: number;
  // A website: its child sources
  childCount: number;
  // A document: the parse of its newest version failed and it is not the current one
  parseFailed: boolean;
  versionNumber: number | null;
  guide: SourceGuide | null;
  // The edit version of what the id names (the document's metadata, or the registry entry), which a
  // deletion sends back in If-Match
  version: number;
}

const TAG_SELECT = { select: { tag: { select: { id: true, slug: true, labelHu: true, labelEn: true, colour: true } } } } as const;

const REGISTRY_SELECT = {
  id: true,
  name: true,
  kind: true,
  location: true,
  enabled: true,
  consecutiveFailures: true,
  lastChangeAt: true,
  createdAt: true,
  version: true,
  tags: TAG_SELECT,
  _count: { select: { documents: true } }
} as const;

const GUIDE_SELECT = { select: { language: true, summary: true, topics: true, summaryEn: true, topicsEn: true } } as const;

const DOCUMENT_SELECT = {
  id: true,
  sourceId: true,
  title: true,
  canonicalUrl: true,
  status: true,
  language: true,
  documentType: true,
  programmes: true,
  isPublic: true,
  firstSeenAt: true,
  currentVersionId: true,
  version: true,
  tags: TAG_SELECT,
  currentVersion: { select: { version: true, mimeType: true, fetchedAt: true, guide: GUIDE_SELECT } },
  versions: { orderBy: { version: 'desc' as const }, take: 1, select: { id: true, parseStatus: true } }
} as const;

type RegistryRow = Prisma.SourceGetPayload<{ select: typeof REGISTRY_SELECT }>;
type DocumentRow = Prisma.DocumentGetPayload<{ select: typeof DOCUMENT_SELECT }>;

const bySlug = (x: TagLabel, y: TagLabel) => (x.slug < y.slug ? -1 : x.slug > y.slug ? 1 : 0);
function mergeTags(...lists: ReadonlyArray<ReadonlyArray<{ tag: TagLabel }>>): TagLabel[] {
  const seen = new Map<string, TagLabel>();
  for (const list of lists) for (const { tag } of list) seen.set(tag.id, tag);
  return [...seen.values()].sort(bySlug);
}

// An address a browser can open; an internal address (`text:`, `snapshot:`) is none
export const webAddress = (value: string): string | null => (/^https?:\/\//iu.test(value) ? value : null);

export const isServed = (document: { status: DocumentStatus; currentVersionId: string | null }): boolean =>
  (document.status === 'active' || document.status === 'missing') && document.currentVersionId !== null;

function documentEntry(document: DocumentRow, registry: RegistryRow): SourceEntry {
  const frozen = isFrozenRegistry(registry);
  const pasted = isPastedText(registry);
  const newest = document.versions[0];
  return {
    id: document.id,
    entity: 'document',
    registryId: registry.id,
    registryKind: registry.kind,
    documentId: document.id,
    type: sourceTypeOf({ mimeType: document.currentVersion?.mimeType ?? null, url: document.canonicalUrl, kind: pasted ? 'text' : null }),
    title: document.title,
    url: webAddress(document.canonicalUrl),
    state: !registry.enabled && registry.kind !== 'listing' && !frozen ? 'disabled' : document.status,
    served: isServed(document),
    updatedAt: document.currentVersion?.fetchedAt ?? document.firstSeenAt,
    language: document.language,
    documentType: document.documentType,
    programmes: document.programmes,
    tags: mergeTags(document.tags, registry.tags),
    parentId: registry.kind === 'listing' ? registry.id : null,
    parentTitle: registry.kind === 'listing' ? registry.name : null,
    frozen,
    isPublic: document.isPublic,
    enabled: registry.enabled,
    consecutiveFailures: registry.consecutiveFailures,
    childCount: 0,
    parseFailed: newest !== undefined && newest.id !== document.currentVersionId && newest.parseStatus === 'failed',
    versionNumber: document.currentVersion?.version ?? null,
    guide: document.currentVersion?.guide ?? null,
    version: document.version
  };
}

function registryEntry(registry: RegistryRow, children: number): SourceEntry {
  const website = registry.kind === 'listing';
  return {
    id: registry.id,
    entity: website ? 'website' : 'waiting',
    registryId: registry.id,
    registryKind: registry.kind,
    documentId: null,
    type: sourceTypeOf({ url: registry.location, kind: registry.kind }),
    title: registry.name,
    url: webAddress(registry.location),
    state: !registry.enabled ? 'disabled' : website ? 'website' : 'waiting',
    served: false,
    updatedAt: registry.lastChangeAt ?? registry.createdAt,
    language: null,
    documentType: null,
    programmes: [],
    tags: mergeTags(registry.tags),
    parentId: null,
    parentTitle: null,
    frozen: false,
    isPublic: true,
    enabled: registry.enabled,
    consecutiveFailures: registry.consecutiveFailures,
    childCount: children,
    parseFailed: false,
    versionNumber: null,
    guide: null,
    version: registry.version
  };
}

// Every source: websites and waiting entries first, then the documents (children carry their
// parentId), in two queries; the registry holds a few hundred documents. With `servedOnly`, only
// the sources the chat may use: served documents, and the websites that have one.
export async function loadSourceCatalogue(db: Db, options: { servedOnly?: boolean } = {}): Promise<SourceEntry[]> {
  const [registries, documents] = await Promise.all([
    db.source.findMany({ select: REGISTRY_SELECT, orderBy: { name: 'asc' } }),
    db.document.findMany({
      ...(options.servedOnly && { where: { status: { in: ['active', 'missing'] }, currentVersionId: { not: null } } }),
      select: DOCUMENT_SELECT,
      orderBy: [{ title: 'asc' }, { id: 'asc' }]
    })
  ]);
  const byId = new Map(registries.map(registry => [registry.id, registry]));
  const entries: SourceEntry[] = [];
  const childCounts = new Map<string, number>();
  for (const document of documents) {
    const registry = byId.get(document.sourceId);
    if (!registry) continue;
    entries.push(documentEntry(document, registry));
    if (registry.kind === 'listing') childCounts.set(registry.id, (childCounts.get(registry.id) ?? 0) + 1);
  }
  const heads: SourceEntry[] = [];
  for (const registry of registries) {
    if (registry.kind === 'listing') {
      if (!options.servedOnly || (childCounts.get(registry.id) ?? 0) > 0) heads.push(registryEntry(registry, childCounts.get(registry.id) ?? 0));
    } else if (registry._count.documents === 0 && !options.servedOnly) heads.push(registryEntry(registry, 0));
  }
  return [...heads, ...entries];
}

// One source by the id the pages use: a document, a website, or a registry entry, which resolves
// to its single document when it has one
export async function loadSourceEntry(db: Db, id: string): Promise<SourceEntry | null> {
  const document = await db.document.findUnique({ where: { id }, select: DOCUMENT_SELECT });
  if (document) {
    const registry = await db.source.findUniqueOrThrow({ where: { id: document.sourceId }, select: REGISTRY_SELECT });
    return documentEntry(document, registry);
  }
  const registry = await db.source.findUnique({ where: { id }, select: REGISTRY_SELECT });
  if (!registry) return null;
  if (registry.kind !== 'listing' && registry._count.documents > 0) {
    const single = await db.document.findFirst({ where: { sourceId: id }, select: DOCUMENT_SELECT, orderBy: { firstSeenAt: 'asc' } });
    if (single) return documentEntry(single, registry);
  }
  return registryEntry(registry, registry.kind === 'listing' ? registry._count.documents : 0);
}

// The children of a website, for its detail page
export async function loadWebsiteChildren(db: Db, registryId: string): Promise<SourceEntry[]> {
  const registry = await db.source.findUnique({ where: { id: registryId }, select: REGISTRY_SELECT });
  if (!registry) return [];
  const documents = await db.document.findMany({ where: { sourceId: registryId }, select: DOCUMENT_SELECT, orderBy: [{ title: 'asc' }, { id: 'asc' }] });
  return documents.map(document => documentEntry(document, registry));
}

// The filters of the admin list
export const SOURCE_STATES = ['active', 'pending_review', 'excluded', 'missing', 'waiting', 'disabled', 'failing', 'parse_failed'] as const;
export type SourceStateFilter = (typeof SOURCE_STATES)[number];

export interface SourceQuery {
  q?: string | undefined;
  type?: SourceType | undefined;
  state?: SourceStateFilter | undefined;
  tag?: string | undefined;
}

// A source that failed this many checks in a row is marked on the admin pages (Section 5.1)
export const FAILING_AFTER = 3;

export function matchesQuery(entry: SourceEntry, query: SourceQuery): boolean {
  if (query.q) {
    const needle = query.q.toLocaleLowerCase('hu');
    if (!entry.title.toLocaleLowerCase('hu').includes(needle) && !(entry.url ?? '').toLowerCase().includes(needle)) return false;
  }
  if (query.type && entry.type !== query.type) return false;
  if (query.state === 'failing') {
    if (entry.consecutiveFailures < FAILING_AFTER) return false;
  } else if (query.state === 'parse_failed') {
    if (!entry.parseFailed) return false;
  } else if (query.state && entry.state !== query.state) return false;
  if (query.tag && !entry.tags.some(tag => tag.slug === query.tag)) return false;
  return true;
}

const byTitle = (x: SourceEntry, y: SourceEntry) => x.title.localeCompare(y.title, 'hu') || x.id.localeCompare(y.id);

// The flat list the pages show: every source that matches, websites and their pages alike, by title
export function listSources(entries: readonly SourceEntry[], query: SourceQuery = {}): SourceEntry[] {
  return entries.filter(entry => matchesQuery(entry, query)).sort(byTitle);
}
