import { blockOffsets, normalisedBlockTexts, type ParsedDocument } from '@rag/shared';
import { curriculumRecords } from '../parsers/curriculum.ts';

// The chunk input of a records configuration (seed-data.ts, RECORDS_CHUNK_CONFIGURATIONS): the
// stored blocks with the subject rows of the curriculum tables rewritten as records. The rewriting
// keeps the number and the order of the blocks, so a body offset in the rewritten text is mapped
// back onto the normalised text of the stored blocks, block by block: unchanged by the offset of
// its block, and proportionally inside a rewritten row, so that a chunk holding a whole record
// covers exactly the original row. The hit rule of the evaluation and the links to the passage
// therefore keep addressing the parsed document.

export interface RecordsView {
  parsed: ParsedDocument;
  // Maps a body start and a body end of the rewritten text onto the stored text
  mapStart(offset: number): number;
  mapEnd(offset: number): number;
  rewritten: number;
}

export function recordsView(parsed: ParsedDocument): RecordsView | null {
  const blocks = curriculumRecords(parsed.blocks);
  if (blocks.length !== parsed.blocks.length) throw new Error('the curriculum records changed the number of blocks');
  const original = normalisedBlockTexts(parsed.blocks);
  const records = normalisedBlockTexts(blocks);
  const rewritten = records.filter((text, i) => text !== original[i]).length;
  if (rewritten === 0) return null;
  const from = blockOffsets(records);
  const to = blockOffsets(original);

  const map = (offset: number, end: boolean) => {
    // The block that holds the offset; an end offset belongs to the block it closes
    let i = 0;
    for (let k = 0; k < from.length; k++) if (end ? from[k]! < offset : from[k]! <= offset) i = k;
    const within = Math.max(0, offset - from[i]!);
    const recordLength = records[i]!.length;
    const originalLength = original[i]!.length;
    if (records[i] === original[i]) return to[i]! + Math.min(within, originalLength);
    if (within >= recordLength) return to[i]! + originalLength;
    return to[i]! + Math.round((within * originalLength) / recordLength);
  };

  return { parsed: { ...parsed, blocks }, mapStart: offset => map(offset, false), mapEnd: offset => map(offset, true), rewritten };
}
