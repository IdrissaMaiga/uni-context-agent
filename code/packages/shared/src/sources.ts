import { z } from 'zod';

// Sources as a person or an API client sees them (architecture.md, Section 4.1, "Sources as the
// user sees them"). Everything is a source: a web page, a PDF, a Word file, a spreadsheet, a pasted
// text, or a website (a listing whose discovered pages are its child sources). Internally a source
// of type page or file is one `Document` with its versions, and a website is a registry `Source` of
// kind listing with the documents it discovered; the tables keep their names, because the
// evaluation addresses its ground truth by document version.

export const SOURCE_TYPES = ['web_page', 'pdf', 'word', 'spreadsheet', 'text', 'website'] as const;
export const SourceTypeSchema = z.enum(SOURCE_TYPES);
export type SourceType = z.infer<typeof SourceTypeSchema>;

// The types a single source (one document) can have; a website only groups them
export const DOCUMENT_SOURCE_TYPES = ['web_page', 'pdf', 'word', 'spreadsheet', 'text'] as const satisfies readonly SourceType[];

const MIME_TYPES: ReadonlyArray<[RegExp, SourceType]> = [
  [/^application\/pdf$/u, 'pdf'],
  [/wordprocessingml|^application\/msword$/u, 'word'],
  [/spreadsheetml|^application\/vnd\.ms-excel$/u, 'spreadsheet'],
  [/^text\/html$|^application\/xhtml\+xml$/u, 'web_page'],
  [/^text\/plain$|^text\/markdown$/u, 'text']
];

const EXTENSIONS: Readonly<Record<string, SourceType>> = {
  pdf: 'pdf',
  docx: 'word',
  doc: 'word',
  xlsx: 'spreadsheet',
  xls: 'spreadsheet',
  html: 'web_page',
  htm: 'web_page',
  txt: 'text',
  md: 'text'
};

// The type of a source from the MIME type of its current version, else from the extension of its
// address, else from the kind of its registry entry
export function sourceTypeOf(input: { mimeType?: string | null; url?: string | null; kind?: string | null }): SourceType {
  if (input.kind === 'listing') return 'website';
  if (input.kind === 'text') return 'text';
  const mime = input.mimeType?.split(';')[0]?.trim().toLowerCase();
  if (mime) for (const [pattern, type] of MIME_TYPES) if (pattern.test(mime)) return type;
  if (input.url && /^https?:/iu.test(input.url)) {
    let path = input.url;
    try {
      path = new URL(input.url).pathname;
    } catch {
      // the address as written
    }
    const extension = /\.([a-z0-9]{2,5})$/iu.exec(path)?.[1]?.toLowerCase();
    if (extension && EXTENSIONS[extension]) return EXTENSIONS[extension];
  }
  return 'web_page';
}

// The source guide of a version (Section 4.1), as the admin page, the chat and the API show it
export const SourceGuideSchema = z.object({
  language: z.enum(['hu', 'en']),
  summary: z.string(),
  topics: z.array(z.string()),
  // Null for an English source, whose summary is already English
  summaryEn: z.string().nullable(),
  topicsEn: z.array(z.string())
});
export type SourceGuide = z.infer<typeof SourceGuideSchema>;

// The largest selection the chat accepts with one question (Section 6.1)
export const MAX_SELECTED_SOURCES = 1000;
