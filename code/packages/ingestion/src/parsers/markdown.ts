import { tidyText, type Block } from '@rag/shared';

// Turns the Markdown that the OCR adapter returns for one page into blocks of that page

const HEADING = /^(#{1,6})\s+(.*)$/;
const LIST_ITEM = /^(?:[-*+•]|\d{1,3}[.)])\s+(.*)$/;
const TABLE_ROW = /^\|.*\|$/;
const TABLE_SEPARATOR = /^\|?(\s*:?-{3,}:?\s*\|)+\s*:?-{0,}:?\s*$/;

// Table-of-contents entries: dot leaders followed by a page number. Shared with the PDF text path.
export const TOC_LINE = /(?:\.\s?){4,}\s*\d{1,4}$|…{2,}\s*\d{1,4}$/;

const stripEmphasis =(text: string) => tidyText(text.replace(/(\*\*|__|`)/g, ''));

const splitCells = (row: string) =>
  row.replace(/^\|/, '').replace(/\|$/, '').split('|').map(cell => stripEmphasis(cell));

export function markdownToBlocks(markdown: string, page: number | null): Block[] {
  const blocks: Block[] = [];
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n').map(line => line.trim());
  let paragraph: string[] = [];

  const flush = () => {
    const text = stripEmphasis(paragraph.join(' '));
    paragraph = [];
    if (text) blocks.push({ type: 'paragraph', text, page });
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? '';

    if (line === '') {
      flush();
      continue;
    }

    // A transcribed contents page repeats the headings with page numbers: dropped, as in the text path
    if (TOC_LINE.test(line)) {
      flush();
      continue;
    }

    const heading = HEADING.exec(line);
    if (heading) {
      flush();
      const text = stripEmphasis(heading[2] ?? '');
      if (text) blocks.push({ type: 'heading', level: Math.min((heading[1] ?? '#').length, 4), text, page });
      continue;
    }

    if (TABLE_ROW.test(line)) {
      flush();
      if (TABLE_SEPARATOR.test(line)) continue;
      const cells = splitCells(line);
      if (cells.every(cell => cell === '')) continue;
      const isHeader = TABLE_SEPARATOR.test(lines[i + 1] ?? '');
      blocks.push({ type: isHeader ? 'table_header' : 'table_row', cells, page });
      continue;
    }

    const item = LIST_ITEM.exec(line);
    if (item) {
      flush();
      const text = stripEmphasis(item[1] ?? '');
      if (text) blocks.push({ type: 'list_item', text, page });
      continue;
    }

    // A wrapped line directly under a list item continues that item
    const last = blocks[blocks.length - 1];
    if (paragraph.length === 0 && last?.type === 'list_item' && (lines[i - 1] ?? '') !== '') {
      last.text = stripEmphasis(`${last.text} ${line}`);
      continue;
    }

    paragraph.push(line);
  }
  flush();
  return blocks;
}
