import type { Db } from '@rag/db';
import { sourceTypeOf, type DocumentDetail, type DocumentSummary, type SourceDetail, type SourceSummary, type TagOut } from '@rag/shared';
import type { CorpusOverview, DocumentFilters, PublicCatalogue, SourceFilters, VersionMeta } from './types.ts';

// The catalogue of the public API over the database (architecture.md, Sections 4.1 and 6.6). Only
// served public sources are visible: status active or missing, and not internal (Document.isPublic;
// a pasted text is internal until an administrator marks it public). The tags of a source are those
// of its registry entry together with its own. Nothing personal is read: no uploader, no
// administrator, no file path on the data volume. A source is one `Document` row; its type comes
// from the MIME type of its current version, its address and the kind of its registry entry.

const SERVED = { in: ['active' as const, 'missing' as const] };
const SERVED_PUBLIC = { status: SERVED, isPublic: true };
const slugs = { select: { tag: { select: { slug: true } } } } as const;
// An address a browser can open; an internal address (an old pasted text at `text:`) is none
const webAddress = (value: string): string | null => (/^https?:\/\//iu.test(value) ? value : null);

const isoDate = (date: Date | null) => (date ? date.toISOString().slice(0, 10) : null);
const isoTime = (date: Date) => date.toISOString().replace(/\.\d{3}Z$/u, 'Z');

function tagsOf(own: ReadonlyArray<{ tag: { slug: string } }>, fromSource: ReadonlyArray<{ tag: { slug: string } }>): string[] {
  return [...new Set([...fromSource, ...own].map(link => link.tag.slug))].sort();
}

const anyTag = (wanted: readonly string[]) => ({
  OR: [{ tags: { some: { tag: { slug: { in: [...wanted] } } } } }, { source: { tags: { some: { tag: { slug: { in: [...wanted] } } } } } }]
});

// Every field is selected by name, so the API reads only what it serves
const summarySelect = {
  id: true,
  title: true,
  documentType: true,
  language: true,
  programmes: true,
  validFrom: true,
  validTo: true,
  status: true,
  canonicalUrl: true,
  languageVersionId: true,
  currentVersionId: true,
  tags: slugs,
  source: { select: { id: true, name: true, kind: true, location: true, tags: slugs } },
  currentVersion: { select: { version: true, fetchedAt: true, pageCount: true, mimeType: true } },
  languageVersionOf: { select: { id: true } }
} as const;

const versionsSelect = { select: { id: true, version: true, fetchedAt: true, pageCount: true, mimeType: true, supersededAt: true }, orderBy: { version: 'desc' as const } };

type SummaryRow = {
  id: string;
  title: string;
  documentType: DocumentSummary['type'];
  language: DocumentSummary['language'];
  programmes: string[];
  validFrom: Date | null;
  validTo: Date | null;
  status: string;
  canonicalUrl: string;
  languageVersionId: string | null;
  currentVersionId: string | null;
  tags: Array<{ tag: { slug: string } }>;
  source: { id: string; name: string; kind: string; location: string; tags: Array<{ tag: { slug: string } }> };
  currentVersion: { version: number; fetchedAt: Date; pageCount: number | null; mimeType: string } | null;
  languageVersionOf: { id: string } | null;
};

type VersionRow = { id: string; version: number; fetchedAt: Date; pageCount: number | null; mimeType: string; supersededAt: Date | null };

const currentVersionOf = (row: SummaryRow) =>
  row.currentVersion && {
    version: row.currentVersion.version,
    fetched_at: isoTime(row.currentVersion.fetchedAt),
    page_count: row.currentVersion.pageCount,
    mime_type: row.currentVersion.mimeType
  };

const versionsOf = (rows: readonly VersionRow[], currentVersionId: string | null) =>
  rows.map(version => ({
    version: version.version,
    fetched_at: isoTime(version.fetchedAt),
    page_count: version.pageCount,
    mime_type: version.mimeType,
    superseded_at: version.supersededAt ? isoTime(version.supersededAt) : null,
    current: version.id === currentVersionId
  }));

// The source type of a document; a website only groups sources, so a single source is never one
function typeOf(row: { canonicalUrl: string; source: { kind: string }; currentVersion: { mimeType: string } | null }): SourceSummary['type'] {
  const type = sourceTypeOf({ mimeType: row.currentVersion?.mimeType ?? null, url: row.canonicalUrl, kind: row.source.kind === 'text' ? 'text' : null });
  return type === 'website' ? 'web_page' : type;
}

// The first shape of the contract, served by the deprecated /api/v1/documents
function toSummary(row: SummaryRow): DocumentSummary {
  return {
    id: row.id,
    title: row.title,
    type: row.documentType,
    language: row.language,
    programmes: row.programmes,
    tags: tagsOf(row.tags, row.source.tags),
    valid_from: isoDate(row.validFrom),
    valid_to: isoDate(row.validTo),
    status: row.status === 'missing' ? 'missing' : 'active',
    url: row.canonicalUrl,
    current_version: currentVersionOf(row),
    language_version_id: row.languageVersionId ?? row.languageVersionOf?.id ?? null
  };
}

// The shape of /api/v1/sources
function toSource(row: SummaryRow): SourceSummary {
  const listing = row.source.kind === 'listing';
  return {
    source_id: row.id,
    title: row.title,
    type: typeOf(row),
    category: row.documentType,
    language: row.language,
    programmes: row.programmes,
    tags: tagsOf(row.tags, row.source.tags),
    valid_from: isoDate(row.validFrom),
    valid_to: isoDate(row.validTo),
    status: row.status === 'missing' ? 'missing' : 'active',
    url: webAddress(row.canonicalUrl),
    website: listing ? { source_id: row.source.id, title: row.source.name, url: row.source.location } : null,
    current_version: currentVersionOf(row),
    language_version_id: row.languageVersionId ?? row.languageVersionOf?.id ?? null
  };
}

// The registry kinds of the first contract; a pasted text marked public reads as an upload there
const firstContractKind = (kind: string): DocumentDetail['source']['kind'] => (kind === 'page' || kind === 'file' || kind === 'listing' ? kind : 'upload');

function documentWhere(filters: { categories?: DocumentSummary['type'][] | undefined; language?: string | undefined; programme?: string | undefined; tags?: string[] | undefined }, after: string | undefined) {
  const and: object[] = [];
  if (filters.programme) and.push({ OR: [{ programmes: { isEmpty: true } }, { programmes: { has: filters.programme } }] });
  if (filters.tags) and.push(anyTag(filters.tags));
  return {
    ...SERVED_PUBLIC,
    ...(filters.categories && { documentType: { in: filters.categories } }),
    ...(filters.language && { language: filters.language as DocumentSummary['language'] }),
    ...(after && { id: { gt: after } }),
    ...(and.length > 0 && { AND: and })
  };
}

export function prismaCatalogue(db: () => Db): PublicCatalogue {
  return {
    async versionMeta(ids) {
      if (ids.length === 0) return new Map();
      const rows = await db().documentVersion.findMany({
        where: { id: { in: [...ids] } },
        select: {
          id: true,
          version: true,
          fetchedAt: true,
          mimeType: true,
          document: { select: { documentType: true, canonicalUrl: true, tags: slugs, source: { select: { kind: true, tags: slugs } } } }
        }
      });
      return new Map(
        rows.map(row => [
          row.id,
          {
            documentVersionId: row.id,
            version: row.version,
            fetchedAt: row.fetchedAt,
            mimeType: row.mimeType,
            documentType: row.document.documentType,
            sourceType: typeOf({ canonicalUrl: row.document.canonicalUrl, source: row.document.source, currentVersion: { mimeType: row.mimeType } }),
            tags: tagsOf(row.document.tags, row.document.source.tags)
          } satisfies VersionMeta
        ])
      );
    },

    async versionIdsWithTags(wanted) {
      const rows = await db().documentVersion.findMany({ where: { document: { ...SERVED_PUBLIC, ...anyTag(wanted) } }, select: { id: true } });
      return rows.map(row => row.id);
    },

    async publicVersionIds() {
      // Every internal document counts, whatever its status: an internal document that is excluded or
      // under review may still have chunks in the BM25 file of the active generation, so the filter
      // is dropped only when no internal document exists at all
      const internal = await db().document.count({ where: { isPublic: false } });
      if (internal === 0) return null;
      const rows = await db().documentVersion.findMany({ where: { document: SERVED_PUBLIC }, select: { id: true } });
      return rows.map(row => row.id);
    },

    async listDocuments(filters: DocumentFilters, page) {
      const rows = await db().document.findMany({
        where: documentWhere({ categories: filters.types, language: filters.language, programme: filters.programme, tags: filters.tags }, page.after),
        select: summarySelect,
        orderBy: { id: 'asc' },
        take: page.limit
      });
      return rows.map(row => toSummary(row as SummaryRow));
    },

    async getDocument(id) {
      const row = await db().document.findFirst({ where: { id, ...SERVED_PUBLIC }, select: { ...summarySelect, versions: versionsSelect } });
      if (!row) return null;
      return {
        ...toSummary(row as SummaryRow),
        source: { name: row.source.name, kind: firstContractKind(row.source.kind), url: row.source.location },
        versions: versionsOf(row.versions, row.currentVersionId)
      };
    },

    async listSources(filters: SourceFilters, page) {
      // The source type is derived, not stored, so a type filter reads the matching rows and pages
      // in memory; the catalogue holds a few hundred sources
      const byType = filters.sourceTypes !== undefined;
      const rows = await db().document.findMany({
        where: documentWhere(filters, page.after),
        select: summarySelect,
        orderBy: { id: 'asc' },
        ...(!byType && { take: page.limit })
      });
      const sources = rows.map(row => toSource(row as SummaryRow));
      return byType ? sources.filter(source => filters.sourceTypes!.includes(source.type)).slice(0, page.limit) : sources;
    },

    async getSource(id): Promise<SourceDetail | null> {
      const row = await db().document.findFirst({ where: { id, ...SERVED_PUBLIC }, select: { ...summarySelect, versions: versionsSelect } });
      if (!row) return null;
      return { ...toSource(row as SummaryRow), versions: versionsOf(row.versions, row.currentVersionId) };
    },

    async listTags() {
      const rows = await db().tag.findMany({
        select: {
          slug: true,
          labelHu: true,
          labelEn: true,
          group: true,
          description: true,
          documents: { select: { documentId: true }, where: { document: SERVED_PUBLIC } },
          sources: { select: { source: { select: { documents: { select: { id: true }, where: SERVED_PUBLIC } } } } }
        },
        orderBy: [{ group: 'asc' }, { slug: 'asc' }]
      });
      return rows.map(
        (row): TagOut => ({
          slug: row.slug,
          label_hu: row.labelHu,
          label_en: row.labelEn,
          group: row.group,
          description: row.description,
          documents: new Set([...row.documents.map(link => link.documentId), ...row.sources.flatMap(link => link.source.documents.map(document => document.id))]).size
        })
      );
    },

    async overview(): Promise<CorpusOverview> {
      const [byType, byLanguage, latest] = await Promise.all([
        db().document.groupBy({ by: ['documentType'], where: SERVED_PUBLIC, _count: { _all: true } }),
        db().document.groupBy({ by: ['language'], where: SERVED_PUBLIC, _count: { _all: true } }),
        db().documentVersion.aggregate({ where: { document: SERVED_PUBLIC }, _max: { fetchedAt: true } })
      ]);
      return {
        documents: byType.reduce((sum, row) => sum + row._count._all, 0),
        byType: Object.fromEntries(byType.map(row => [row.documentType, row._count._all])),
        byLanguage: Object.fromEntries(byLanguage.map(row => [row.language, row._count._all])),
        lastUpdated: latest._max.fetchedAt
      };
    }
  };
}
