import type { Db } from '@rag/db';
import type { OcrAdapter } from '@rag/models';
import { parseDocument } from '../parsers/index.ts';
import { readOriginal, writeBlocks } from './files.ts';
import type { Client } from './types.ts';

// The parse stage for a fetched or uploaded version (architecture.md, Section 5.2): the original
// is read from the data volume and parsed with the OCR adapter of the configuration when OCR is
// on. A page transcribed earlier for the same version is served from its stored OcrTranscription
// row, and a new transcription is stored, so a hosted model is never asked twice for one page.
// The blocks go to the data volume and the version records its parse status and warnings.

export interface ParseStageOptions {
  filesDir: string;
  // The configured OCR adapter; absent when OCR is off
  ocr?: OcrAdapter | undefined;
  // Recorded on every transcription the adapter produces
  ocrModel?: { model: string; provider: string } | undefined;
  // Subject rows of curriculum tables as records with their column names (parsers/curriculum.ts)
  curriculumRecords?: boolean | undefined;
}

export interface ParseResult {
  versionId: string;
  parseStatus: 'parsed' | 'failed';
  blocks: number;
  pageCount: number | null;
  ocrPages: number[];
  warnings: string[];
  transcriptionsReused: number;
  transcriptionsStored: number;
}

// Wraps the configured adapter with the stored transcriptions of the version
export function storedOcrAdapter(db: Client, versionId: string, stored: ReadonlyMap<number, string>, options: ParseStageOptions): { adapter: OcrAdapter; counts: { reused: number; stored: number } } {
  const counts = { reused: 0, stored: 0 };
  const adapter: OcrAdapter = {
    async transcribePage(image, context) {
      const known = stored.get(context.pageNumber);
      if (known !== undefined) {
        counts.reused++;
        return known;
      }
      if (!options.ocr) throw new Error(`page ${context.pageNumber} has no text layer and no stored transcription, and OCR is off (OCR_MODEL)`);
      const text = await options.ocr.transcribePage(image, context);
      await db.ocrTranscription.create({
        data: { documentVersionId: versionId, page: context.pageNumber, model: options.ocrModel?.model ?? 'unknown', provider: options.ocrModel?.provider ?? 'unknown', text }
      });
      counts.stored++;
      return text;
    }
  };
  return { adapter, counts };
}

export async function parseVersion(db: Db, versionId: string, options: ParseStageOptions): Promise<ParseResult> {
  const version = await db.documentVersion.findUniqueOrThrow({ where: { id: versionId }, select: { id: true, filePath: true, mimeType: true } });
  const rows = await db.ocrTranscription.findMany({ where: { documentVersionId: versionId }, select: { page: true, text: true } });
  const stored = new Map(rows.map(row => [row.page, row.text]));
  const { adapter, counts } = storedOcrAdapter(db, versionId, stored, options);
  const useOcr = options.ocr !== undefined || stored.size > 0;
  try {
    const bytes = readOriginal(options.filesDir, version.filePath);
    const parsed = await parseDocument(bytes, { mimeType: version.mimeType, ...(useOcr && { ocr: adapter }), ...(options.curriculumRecords && { curriculumRecords: true }) });
    writeBlocks(options.filesDir, versionId, parsed);
    await db.documentVersion.update({
      where: { id: versionId },
      data: { parseStatus: 'parsed', pageCount: parsed.pageCount, ocrPages: parsed.ocrPages, parseWarnings: parsed.warnings }
    });
    return {
      versionId,
      parseStatus: 'parsed',
      blocks: parsed.blocks.length,
      pageCount: parsed.pageCount,
      ocrPages: parsed.ocrPages,
      warnings: parsed.warnings,
      transcriptionsReused: counts.reused,
      transcriptionsStored: counts.stored
    };
  } catch (error) {
    const message = (error as Error).message;
    await db.documentVersion.update({ where: { id: versionId }, data: { parseStatus: 'failed', parseWarnings: [message] } });
    return { versionId, parseStatus: 'failed', blocks: 0, pageCount: null, ocrPages: [], warnings: [message], transcriptionsReused: counts.reused, transcriptionsStored: counts.stored };
  }
}
