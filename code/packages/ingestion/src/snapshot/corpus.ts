import { BlockSchema, type Block, type DocumentType, type Language, type ParsedDocument } from '@rag/shared';

// The documents of the frozen snapshot (architecture.md, Sections 5.1 and 10.1): the metadata of
// S01 to S14 of docs/sources.md and of the subject pages, keyed by the file name the block dump
// records, and the reader that rebuilds the parsed blocks of every document from its dump lines.
// Block n of the dump is index n minus 1 of the rebuilt blocks, the address the annotation uses.

export const SNAPSHOT_PROGRAMME = 'Mérnökinformatikus BSc (nappali, F tanterv)';

export interface SnapshotDocumentMeta {
  // Inventory id (S01 to S14) or the subject code of a subject page
  id: string;
  title: string;
  url: string;
  language: Language;
  documentType: DocumentType;
  programmes: string[];
  validFrom: string | null;
  validTo: string | null;
  // The file of the version in the other corpus language (Document.languageVersionId)
  languageVersionOf?: string;
}

const programme = [SNAPSHOT_PROGRAMME];

// S01 to S14 of docs/sources.md, keyed by the file name the dump records
export const SNAPSHOT_DOCUMENTS: Readonly<Record<string, SnapshotDocumentMeta>> = {
  'hkr-hu.pdf': { id: 'S01', title: 'Az Óbudai Egyetem Hallgatói Követelményrendszere', url: 'https://uni-obuda.hu/wp-content/uploads/2023/01/OE_Hallgatoi_kovetelmenyrendszer_alairt.pdf', language: 'hu', documentType: 'regulation', programmes: [], validFrom: '2026-05-21', validTo: null },
  'hkr-en.pdf': { id: 'S02', title: 'The Student Requirement System of Óbuda University', url: 'https://uni-obuda.hu/wp-content/uploads/2023/01/Student_Requirements_System_version5.pdf', language: 'en', documentType: 'regulation', programmes: [], validFrom: null, validTo: null, languageVersionOf: 'hkr-hu.pdf' },
  'tanev-rendje-2026-2027-1.pdf': { id: 'S03', title: 'Óbudai Egyetem 2026/2027. tanév időbeosztása, I. félév', url: 'https://uni-obuda.hu/wp-content/uploads/2026/07/Tanev_rendje_2026_2027.pdf', language: 'hu', documentType: 'calendar', programmes: [], validFrom: '2026-08-31', validTo: '2027-02-07' },
  'tanev-rendje-2026-2027-2.pdf': { id: 'S04', title: 'Óbudai Egyetem 2026/2027. tanév időbeosztása, II. félév', url: 'https://uni-obuda.hu/wp-content/uploads/2026/10/Tanev_rendje_2026_2027._tanev_II._felev.pdf', language: 'hu', documentType: 'calendar', programmes: [], validFrom: '2027-02-08', validTo: '2027-08-31' },
  'tanterv-minf-bsc-nappali-f.pdf': { id: 'S05', title: 'Mérnökinformatikus BSc mintatanterv, nappali, F', url: 'https://nik.uni-obuda.hu/wp-content/uploads/2026/03/Mernokinformatikus-BSc-Tanterv-nappali-F.pdf', language: 'hu', documentType: 'curriculum', programmes: programme, validFrom: null, validTo: null },
  'tanterv-minf-bsc-nappali-f.xlsx': { id: 'S06', title: 'Mérnökinformatikus BSc tanterv, nappali, F', url: 'https://nik.uni-obuda.hu/wp-content/uploads/2023/01/Mernokinformatikus-BSc-Tanterv-nappali-F.xlsx', language: 'hu', documentType: 'curriculum', programmes: programme, validFrom: null, validTo: null },
  'ekvivalencia-e-f.pdf': { id: 'S07', title: 'Mérnökinformatikus BSc ekvivalencia tábla, E és F tanterv', url: 'https://nik.uni-obuda.hu/wp-content/uploads/2025/02/Mernokinformatikus-BSc-Ekvivalencia_E_F.pdf', language: 'hu', documentType: 'curriculum', programmes: programme, validFrom: null, validTo: null },
  'szakdolgozat-tajekoztato-hu.pdf': { id: 'S08', title: 'Szakdolgozat / Diplomamunka készítési tájékoztató, 2025/2026/1-től', url: 'https://nik.uni-obuda.hu/wp-content/uploads/2025/12/NIK_SZD_DM_TAJ_20252601_2025.pdf', language: 'hu', documentType: 'procedure', programmes: [], validFrom: '2025-09-01', validTo: null },
  'thesis-guide-en.pdf': { id: 'S09', title: 'Thesis / thesis work guide, 2025/2026/1', url: 'https://nik.uni-obuda.hu/wp-content/uploads/2025/10/NIK_SZD_DM_TAJ_2025_2026_01_ENG.pdf', language: 'en', documentType: 'procedure', programmes: [], validFrom: '2025-09-01', validTo: null, languageVersionOf: 'szakdolgozat-tajekoztato-hu.pdf' },
  'golyaknak-2026-osz.html': { id: 'S10', title: 'Gólyáknak, 2026 ősz', url: 'https://nik.uni-obuda.hu/golyaknak-2026-osz/', language: 'hu', documentType: 'procedure', programmes: [], validFrom: '2026-08-01', validTo: '2027-01-31' },
  'for-newly-admitted-2026.html': { id: 'S11', title: 'For newly admitted, 2026', url: 'https://nik.uni-obuda.hu/en/for-newly-admitted-2026/', language: 'en', documentType: 'procedure', programmes: [], validFrom: '2026-08-01', validTo: '2027-01-31', languageVersionOf: 'golyaknak-2026-osz.html' },
  'tanulmanyi-ugyek.html': { id: 'S12', title: 'Tanulmányi ügyek', url: 'https://nik.uni-obuda.hu/tanulmanyi-ugyek/', language: 'hu', documentType: 'procedure', programmes: [], validFrom: null, validTo: null },
  'study-administration.html': { id: 'S13', title: 'Study Administration', url: 'https://nik.uni-obuda.hu/en/study-administration/', language: 'en', documentType: 'procedure', programmes: [], validFrom: null, validTo: null },
  'szakmai-gyakorlat.html': { id: 'S14', title: 'Szakmai gyakorlat', url: 'https://nik.uni-obuda.hu/szakmai-gyakorlat/', language: 'hu', documentType: 'procedure', programmes: [], validFrom: null, validTo: null }
};

// The file of the other language version of a snapshot document, when the pair is recorded on
// either side (S01 and S02, S08 and S09, S10 and S11)
export function languageVersionOf(file: string): string | null {
  const own = SNAPSHOT_DOCUMENTS[file]?.languageVersionOf;
  if (own) return own;
  const partner = Object.entries(SNAPSHOT_DOCUMENTS).find(([, meta]) => meta.languageVersionOf === file);
  return partner ? partner[0] : null;
}

// One entry of corpus/subjects/_snapshot.json ("kept")
export interface SubjectPageEntry {
  code: string;
  title: string;
  language: string;
  url: string;
  file: string;
}

export function subjectPageMeta(entry: SubjectPageEntry): SnapshotDocumentMeta {
  if (entry.language !== 'hu' && entry.language !== 'en') throw new Error(`subject page ${entry.file} has language "${entry.language}"`);
  return { id: entry.code, title: entry.title, url: entry.url, language: entry.language, documentType: 'subject_sheet', programmes: programme, validFrom: null, validTo: null };
}

// One line of the block dump (packages/ingestion/src/dump.ts)
export interface DumpLine {
  document: string;
  sha256: string;
  block: number;
  type: string;
  level?: number;
  page: number | null;
  ocr: boolean;
  text: string;
}

export interface DumpDocument {
  file: string;
  sha256: string;
  parsed: ParsedDocument;
  // The text of every page transcribed by OCR: its block texts joined by newlines
  ocrTranscriptions: Array<{ page: number; text: string }>;
}

// The dump joins table cells with " | " (blockText), so splitting the line gives back the cells,
// and blockText of the rebuilt block gives back the line's text
const CELL_SEPARATOR = ' | ';

export function blockOfDumpLine(line: DumpLine): Block {
  const base = { page: line.page };
  switch (line.type) {
    case 'heading':
      return BlockSchema.parse({ type: 'heading', level: line.level, text: line.text, ...base });
    case 'table_header':
    case 'table_row':
      return BlockSchema.parse({ type: line.type, cells: line.text.split(CELL_SEPARATOR), ...base });
    default:
      return BlockSchema.parse({ type: line.type, text: line.text, ...base });
  }
}

// The documents of a dump in the order of their first line. The blocks of every document must be
// numbered 1, 2, 3 and so on, as the dump writes them.
export function documentsFromDump(content: string): DumpDocument[] {
  const documents = new Map<string, { file: string; sha256: string; lines: DumpLine[] }>();
  for (const raw of content.split('\n')) {
    if (!raw.trim()) continue;
    const line = JSON.parse(raw) as DumpLine;
    const key = `${line.document} ${line.sha256}`;
    let doc = documents.get(key);
    if (!doc) documents.set(key, (doc = { file: line.document, sha256: line.sha256, lines: [] }));
    doc.lines.push(line);
  }
  return [...documents.values()].map(doc => {
    doc.lines.forEach((line, i) => {
      if (line.block !== i + 1) throw new Error(`the dump of ${doc.file} lacks block ${i + 1}`);
    });
    const pages = doc.lines.flatMap(line => (line.page === null ? [] : [line.page]));
    const ocrPages = [...new Set(doc.lines.flatMap(line => (line.ocr && line.page !== null ? [line.page] : [])))].sort((x, y) => x - y);
    const ocrTranscriptions = ocrPages.map(page => ({ page, text: doc.lines.filter(line => line.ocr && line.page === page).map(line => line.text).join('\n') }));
    return {
      file: doc.file,
      sha256: doc.sha256,
      parsed: { blocks: doc.lines.map(blockOfDumpLine), pageCount: pages.length > 0 ? Math.max(...pages) : null, ocrPages, warnings: [] },
      ocrTranscriptions
    };
  });
}

export function mimeTypeOf(file: string): string {
  const extension = file.slice(file.lastIndexOf('.') + 1).toLowerCase();
  const types: Record<string, string> = {
    pdf: 'application/pdf',
    html: 'text/html',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  };
  const type = types[extension];
  if (!type) throw new Error(`no MIME type for ${file}`);
  return type;
}
