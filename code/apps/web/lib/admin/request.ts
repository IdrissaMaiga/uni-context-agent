import { z } from 'zod';
import {
  DOCUMENT_STATUSES,
  DOCUMENT_TYPES,
  EDITABLE_SOURCE_KINDS,
  JOB_STAGES,
  JOB_STATUSES,
  LANGUAGES,
  LISTING_FILE_TYPES,
  METADATA_FIELDS,
  REGISTRY_ACTIONS,
  REGISTRY_SUBJECTS,
  REVIEW_POLICIES,
  type DocumentMetadataInput
} from './store.ts';

// The query strings and bodies of the administrator routes (architecture.md, Section 3.2),
// validated with Zod like every route (Section 9). Ids are the UUIDs the database issues. A form of
// the admin pages sends strings only, so its fields are first turned into the JSON shape: a list as
// one line per item, an empty select as "none", a checkbox as present or absent.

export const DEFAULT_LIST_LIMIT = 50;
export const MAX_LIST_LIMIT = 200;
export const MAX_JOB_SOURCES = 100;
export const PAGE_SIZE = 25;
// Minutes: a quarter of an hour at the shortest, a year at the longest
export const MIN_CHECK_INTERVAL = 15;
export const MAX_CHECK_INTERVAL = 525_600;

export const Id = z.uuid();
// A tag slug: lower case letters, digits and hyphens, the form the public API uses (Section 4.1)
export const Slug = z
  .string()
  .trim()
  .regex(/^[a-z0-9][a-z0-9-]{0,62}$/u, 'a slug holds lower case letters, digits and hyphens, and starts with a letter or digit');
export const MAX_TAGS = 50;

const PageNumber = z.coerce.number().int().min(1).max(100_000).default(1);
const Size = z.coerce.number().int().min(1).max(MAX_LIST_LIMIT);
const PageSize = Size.default(PAGE_SIZE);

export const DocumentsQuery = z.object({
  sourceId: Id.optional(),
  status: z.enum(DOCUMENT_STATUSES).optional(),
  documentType: z.enum(DOCUMENT_TYPES).optional(),
  programme: z.string().trim().min(1).max(200).optional(),
  tag: Slug.optional(),
  q: z.string().trim().min(1).max(200).optional(),
  page: PageNumber,
  pageSize: PageSize
});

export const SourcesQuery = z.object({ tag: Slug.optional() });

// `limit` is the page size under its earlier name
export const JobsQuery = z
  .object({ status: z.enum(JOB_STATUSES).optional(), page: PageNumber, pageSize: Size.optional(), limit: Size.optional() })
  .transform(({ limit, pageSize, ...rest }) => ({ ...rest, pageSize: pageSize ?? limit ?? PAGE_SIZE }));

export const EventsQuery = z
  .object({
    subject: z.enum(REGISTRY_SUBJECTS).optional(),
    subjectId: Id.optional(),
    sourceId: Id.optional(),
    action: z.enum(REGISTRY_ACTIONS).optional(),
    tagId: Id.optional(),
    page: PageNumber,
    pageSize: Size.optional(),
    limit: Size.optional()
  })
  .transform(({ limit, pageSize, ...rest }) => ({ ...rest, pageSize: pageSize ?? limit ?? PAGE_SIZE }));

// One job per source of a list or of a tag, or without either the whole-corpus index or a fetch of every enabled source
export const JobsBody = z
  .object({
    stage: z.enum(JOB_STAGES),
    sourceIds: z.array(Id).min(1).max(MAX_JOB_SOURCES).optional(),
    tag: Slug.optional()
  })
  .refine(body => !(body.sourceIds && body.tag), 'name either a list of sources or a tag, not both');

const Programmes = z.array(z.string().trim().min(1).max(200)).max(20);
const IsoDate = z.iso.date();
const ValidityRule = z
  .string()
  .trim()
  .regex(/^(\d{4}-\d{2}-\d{2})?\.\.(\d{4}-\d{2}-\d{2})?$/u, 'a validity rule reads YYYY-MM-DD..YYYY-MM-DD, either side may be empty')
  .refine(rule => rule !== '..', 'a validity rule names at least one date');
const IncludeTypes = z.array(z.enum(LISTING_FILE_TYPES)).max(LISTING_FILE_TYPES.length);
const Location = z
  .url({ protocol: /^https?$/u })
  .max(2000)
  .refine(url => !/\s/u.test(url), 'an address holds no space');

export const SourceBody = z
  .object({
    name: z.string().trim().min(1).max(200),
    kind: z.enum(EDITABLE_SOURCE_KINDS),
    location: Location,
    includePrefix: z.string().trim().min(1).max(500).nullable().default(null),
    includeTypes: IncludeTypes.default([]),
    // Absent: the default of the document type (weekly or daily); null: manual only
    checkInterval: z.number().int().min(MIN_CHECK_INTERVAL).max(MAX_CHECK_INTERVAL).nullable().optional(),
    reviewPolicy: z.enum(REVIEW_POLICIES).default('review'),
    defaultDocumentType: z.enum(DOCUMENT_TYPES).nullable().default(null),
    defaultProgrammes: Programmes.default([]),
    defaultLanguage: z.enum(LANGUAGES).nullable().default(null),
    defaultValidity: ValidityRule.nullable().default(null),
    enabled: z.boolean().default(true)
  })
  .strict();

export const SourcePatch = z
  .object({
    name: z.string().trim().min(1).max(200),
    kind: z.enum(EDITABLE_SOURCE_KINDS),
    location: Location,
    includePrefix: z.string().trim().min(1).max(500).nullable(),
    includeTypes: IncludeTypes,
    checkInterval: z.number().int().min(MIN_CHECK_INTERVAL).max(MAX_CHECK_INTERVAL).nullable(),
    reviewPolicy: z.enum(REVIEW_POLICIES),
    defaultDocumentType: z.enum(DOCUMENT_TYPES).nullable(),
    defaultProgrammes: Programmes,
    defaultLanguage: z.enum(LANGUAGES).nullable(),
    defaultValidity: ValidityRule.nullable(),
    enabled: z.boolean()
  })
  .partial()
  .strict()
  .refine(patch => Object.keys(patch).length > 0, 'the edit changes no field');

export const DocumentPatch = z
  .object({
    title: z.string().trim().min(1).max(300),
    documentType: z.enum(DOCUMENT_TYPES),
    programmes: Programmes,
    language: z.enum(LANGUAGES),
    validFrom: IsoDate.nullable(),
    validTo: IsoDate.nullable(),
    unlock: z.array(z.enum(METADATA_FIELDS)).max(METADATA_FIELDS.length)
  })
  .partial()
  .strict()
  .refine(patch => Object.keys(patch).length > 0, 'the edit changes no field')
  .refine(patch => !patch.validFrom || !patch.validTo || patch.validFrom <= patch.validTo, 'the validity window ends before it starts');

// An uploaded file (Section 5.1): the system gives it its address, <PUBLIC_BASE_URL>/sources/<id>/file,
// so none is asked; the name defaults to the file name
export const UploadSourceBody = z
  .object({
    name: z.string().trim().min(1).max(200).nullable().default(null),
    title: z.string().trim().min(1).max(300).nullable().default(null),
    documentType: z.enum(DOCUMENT_TYPES).nullable().default(null),
    programmes: Programmes.default([]),
    language: z.enum(LANGUAGES).nullable().default(null),
    validity: ValidityRule.nullable().default(null)
  })
  .strict();

// A pasted link (Sections 3.1 and 5.1): the address alone, with an optional title and tags; the
// type is detected, and a link is always one source (following its links is a setting of an
// existing source)
export const LinkSourceBody = z
  .object({
    location: Location,
    title: z.string().trim().min(1).max(200).nullable().default(null),
    tagIds: z.array(Id).max(MAX_TAGS).default([])
  })
  .strict();

export function linkFromForm(fields: Record<string, string>, tagIds: readonly string[]): Record<string, unknown> {
  return { location: fields.location?.trim(), title: optional(fields.title), tagIds: [...tagIds] };
}

// A pasted text (Section 4.1): a title and the text, at most 200,000 characters
export const MAX_PASTED_TEXT = 200_000;
export const TextSourceBody = z
  .object({
    kind: z.literal('text'),
    title: z.string().trim().min(1).max(300),
    text: z.string().trim().min(1).max(MAX_PASTED_TEXT),
    format: z.enum(['txt', 'md']).default('txt'),
    documentType: z.enum(DOCUMENT_TYPES).nullable().default(null),
    programmes: Programmes.default([]),
    language: z.enum(LANGUAGES).nullable().default(null),
    isPublic: z.boolean().default(false)
  })
  .strict();

export function textSourceFromForm(fields: Record<string, string>): Record<string, unknown> {
  return {
    kind: 'text',
    title: fields.title,
    text: fields.text,
    format: fields.format === 'md' ? 'md' : 'txt',
    documentType: optional(fields.documentType),
    programmes: listField(fields.programmes),
    language: optional(fields.language),
    isPublic: fields.isPublic === 'true'
  };
}

// Whether the public API may serve a source
export const VisibilityBody = z.object({ isPublic: z.boolean() }).strict();

const TagFields = {
  slug: Slug,
  labelHu: z.string().trim().min(1).max(100),
  labelEn: z.string().trim().min(1).max(100),
  group: z.string().trim().min(1).max(50).nullable(),
  description: z.string().trim().min(1).max(500).nullable(),
  colour: z
    .string()
    .trim()
    .regex(/^#[0-9a-f]{6}$/iu, 'a colour reads #rrggbb')
    .nullable()
};

export const TagBody = z
  .object({ ...TagFields, group: TagFields.group.default(null), description: TagFields.description.default(null), colour: TagFields.colour.default(null) })
  .strict();

export const TagPatch = z
  .object(TagFields)
  .partial()
  .strict()
  .refine(patch => Object.keys(patch).length > 0, 'the edit changes no field');

// The whole tag set of a source or a document
export const TagSetBody = z.object({ tagIds: z.array(Id).max(MAX_TAGS) }).strict();

export type DocumentsQuery = z.infer<typeof DocumentsQuery>;
export type JobsBody = z.infer<typeof JobsBody>;
export type DocumentPatchBody = z.infer<typeof DocumentPatch>;
export type DocumentMetadataPatch = Partial<DocumentMetadataInput>;

// The query string as an object; an empty value (status= from the filter form) counts as absent
export function queryObject(params: URLSearchParams): Record<string, string> {
  return Object.fromEntries([...params.entries()].filter(([, value]) => value !== ''));
}

// One item per line or comma of a list field, without empty items
export const listField = (value: string | undefined): string[] =>
  (value ?? '')
    .split(/[\n,]/u)
    .map(item => item.trim())
    .filter(Boolean);

const optional = (value: string | undefined): string | null => (value === undefined || value.trim() === '' ? null : value.trim());

// The source form of the admin pages as the JSON body; the fields a form does not carry stay out,
// so an edit form that names only `enabled` changes only that
export function sourceFromForm(fields: Record<string, string>, options: { checkboxes: boolean }, lists: { includeTypes: readonly string[] } = { includeTypes: [] }): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  const text = (name: string) => fields[name] !== undefined;
  if (text('name')) body.name = fields.name;
  if (text('kind')) body.kind = fields.kind;
  // The setting of an existing page or file source: follow its links, which makes it a website
  if (text('followShown')) body.kind = fields.follow === 'true' || fields.follow === 'on' ? 'listing' : fields.baseKind === 'file' ? 'file' : 'page';
  if (text('location')) body.location = fields.location?.trim();
  if (text('includePrefix')) body.includePrefix = optional(fields.includePrefix);
  if (lists.includeTypes.length > 0 || text('includeTypesShown')) body.includeTypes = [...lists.includeTypes];
  // "default" keeps the schedule of the document type on a new source; an empty value is manual only
  if (text('checkInterval') && fields.checkInterval !== 'default') {
    const value = optional(fields.checkInterval);
    body.checkInterval = value === null ? null : Number(value);
  }
  if (text('reviewPolicy')) body.reviewPolicy = fields.reviewPolicy;
  if (text('defaultDocumentType')) body.defaultDocumentType = optional(fields.defaultDocumentType);
  if (text('defaultProgrammes')) body.defaultProgrammes = listField(fields.defaultProgrammes);
  if (text('defaultLanguage')) body.defaultLanguage = optional(fields.defaultLanguage);
  if (text('defaultValidity')) body.defaultValidity = optional(fields.defaultValidity);
  // A form with the whole source sends the checkbox, which a browser leaves out when it is off
  if (text('enabled')) body.enabled = fields.enabled === 'true' || fields.enabled === 'on';
  else if (options.checkboxes) body.enabled = false;
  return body;
}

// The upload form of a source as the JSON body
export function uploadSourceFromForm(fields: Record<string, string>): Record<string, unknown> {
  return {
    name: optional(fields.name),
    title: optional(fields.title),
    documentType: optional(fields.documentType),
    programmes: listField(fields.programmes),
    language: optional(fields.language),
    validity: optional(fields.validity)
  };
}

// The tag form as the JSON body; the optional fields come back to null when emptied
export function tagFromForm(fields: Record<string, string>): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  for (const name of ['slug', 'labelHu', 'labelEn'] as const) if (fields[name] !== undefined) body[name] = fields[name];
  for (const name of ['group', 'description', 'colour'] as const) if (fields[name] !== undefined) body[name] = optional(fields[name]);
  return body;
}

// The metadata form of a document as the JSON body; `unlock` comes as one field per checked box
export function documentFromForm(fields: Record<string, string>, unlock: readonly string[]): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  if (fields.title !== undefined) body.title = fields.title;
  if (fields.documentType !== undefined) body.documentType = fields.documentType;
  if (fields.programmes !== undefined) body.programmes = listField(fields.programmes);
  if (fields.language !== undefined) body.language = fields.language;
  if (fields.validFrom !== undefined) body.validFrom = optional(fields.validFrom);
  if (fields.validTo !== undefined) body.validTo = optional(fields.validTo);
  if (unlock.length > 0) body.unlock = [...unlock];
  return body;
}

// The version an edit names: the ETag in If-Match ("3" or W/"3"), or the `version` field of a form
export function expectedVersion(ifMatch: string | null, formVersion: string | undefined): number | null {
  const raw = ifMatch ?? formVersion;
  if (raw === undefined || raw === null) return null;
  const match = /^\s*(?:W\/)?"?(\d{1,9})"?\s*$/u.exec(raw);
  return match ? Number(match[1]) : null;
}

export const etagOf = (version: number) => `"${version}"`;

// The first message of a failed parse, for the problem detail
export function firstIssue(error: z.ZodError): string {
  const issue = error.issues[0];
  if (!issue) return 'The request was not valid.';
  const path = issue.path.join('.');
  return path ? `${path}: ${issue.message}` : issue.message;
}
