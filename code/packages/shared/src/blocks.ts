import { z } from 'zod';

// The block model every parser emits (architecture.md, Section 5.2).
// `page` is the 1-based page number for formats with pages and null for the others.

const page = z.number().int().positive().nullable();
const text = z.string().min(1);

export const HeadingBlockSchema = z.object({
  type: z.literal('heading'),
  level: z.number().int().min(1).max(4),
  text,
  page
});

export const ParagraphBlockSchema = z.object({
  type: z.literal('paragraph'),
  text,
  page
});

export const ListItemBlockSchema = z.object({
  type: z.literal('list_item'),
  text,
  page
});

export const TableHeaderBlockSchema = z.object({
  type: z.literal('table_header'),
  cells: z.array(z.string()).min(1),
  page
});

export const TableRowBlockSchema = z.object({
  type: z.literal('table_row'),
  cells: z.array(z.string()).min(1),
  page
});

export const BlockSchema = z.discriminatedUnion('type', [
  HeadingBlockSchema,
  ParagraphBlockSchema,
  ListItemBlockSchema,
  TableHeaderBlockSchema,
  TableRowBlockSchema
]);

export type Block = z.infer<typeof BlockSchema>;
export type BlockType = Block['type'];

export const ParsedDocumentSchema = z.object({
  blocks: z.array(BlockSchema),
  // Number of pages for paged formats, null otherwise
  pageCount: z.number().int().nonnegative().nullable(),
  // Pages whose text came from the OCR adapter instead of the text layer
  ocrPages: z.array(z.number().int().positive()),
  warnings: z.array(z.string())
});

export type ParsedDocument = z.infer<typeof ParsedDocumentSchema>;

// The plain text of a block, as used by the block dump and by normalisation
export function blockText(block: Block): string {
  return 'cells' in block ? block.cells.join(' | ') : block.text;
}
