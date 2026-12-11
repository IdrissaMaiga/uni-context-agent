import { createHash } from 'node:crypto';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { decodeHtml, detectFormat, parseDocument, UnsupportedFormatError } from './index.ts';
import { markdownToBlocks } from './markdown.ts';
import { makePdf } from './__fixtures__/make-pdf.ts';
import { dumpBlocks } from '../dump.ts';

const zipWith = async (name: string) => {
  const zip = new JSZip();
  zip.file(name, '<x/>');
  return new Uint8Array(await zip.generateAsync({ type: 'nodebuffer' }));
};

describe('detectFormat', () => {
  it('decides by content signature, not by the claimed MIME type', async () => {
    expect(detectFormat(makePdf([[{ text: 'x', y: 700 }]]), 'text/html')).toBe('pdf');
    expect(detectFormat(await zipWith('word/document.xml'))).toBe('docx');
    expect(detectFormat(await zipWith('xl/workbook.xml'))).toBe('xlsx');
    expect(detectFormat(await zipWith('other.txt'), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')).toBeNull();
  });

  it('recognises HTML by MIME type or markup and rejects other content', () => {
    expect(detectFormat(Buffer.from('plain words'), 'text/html; charset=utf-8')).toBe('html');
    expect(detectFormat(Buffer.from('\n  <!DOCTYPE html><html></html>'))).toBe('html');
    expect(detectFormat(Buffer.from('<?xml version="1.0"?>\n<!-- generated --><html xmlns="http://www.w3.org/1999/xhtml"></html>'))).toBe('html');
    expect(detectFormat(Buffer.from('\uFEFF<html></html>'))).toBe('html');
    expect(detectFormat(Buffer.from('plain words'))).toBeNull();
    expect(detectFormat(Buffer.from([0x89, 0x50, 0x4e, 0x47]), 'image/png')).toBeNull();
  });

  it('accepts text only when it is declared as text and is clean UTF-8', () => {
    expect(detectFormat(Buffer.from('plain words'), 'text/plain')).toBe('text');
    expect(detectFormat(Buffer.from('# Cím\n\nszöveg'), 'text/markdown; charset=utf-8')).toBe('text');
    expect(detectFormat(Buffer.from([0x61, 0x00, 0x62]), 'text/plain')).toBeNull();
    expect(detectFormat(Buffer.from([0x68, 0xe9, 0x74]), 'text/plain')).toBeNull();
    expect(detectFormat(new Uint8Array(0), 'text/plain')).toBeNull();
    expect(detectFormat(Buffer.from('%PDF-1.7 rest'), 'text/plain')).toBe('pdf');
  });
});

describe('text sources', () => {
  it('parses plain text into one paragraph per run of lines', async () => {
    const parsed = await parseDocument(Buffer.from('Első bekezdés\nfolytatása.\r\n\r\nMásodik   bekezdés.\n\n\n'), { mimeType: 'text/plain; charset=utf-8' });
    expect(parsed).toEqual({
      blocks: [
        { type: 'paragraph', text: 'Első bekezdés folytatása.', page: null },
        { type: 'paragraph', text: 'Második bekezdés.', page: null }
      ],
      pageCount: null,
      ocrPages: [],
      warnings: []
    });
  });

  it('parses Markdown with the block rules of the OCR path', async () => {
    const parsed = await parseDocument(Buffer.from('\uFEFF# Vizsgák\n\n- jelentkezés\n- lejelentkezés\n\n| A | B |\n|---|---|\n| 1 | 2 |'), { mimeType: 'text/markdown' });
    expect(parsed.blocks.map(block => block.type)).toEqual(['heading', 'list_item', 'list_item', 'table_header', 'table_row']);
    expect(parsed.blocks[0]).toEqual({ type: 'heading', level: 1, text: 'Vizsgák', page: null });
  });
});

describe('decodeHtml', () => {
  it('uses the charset of the MIME type or meta tag for older Hungarian pages', () => {
    // "Tanulmányi hétfő" in windows-1250, where ő is 0xF5
    const bytes = Buffer.from([0x54, 0x61, 0x6e, 0x75, 0x6c, 0x6d, 0xe1, 0x6e, 0x79, 0x69, 0x20, 0x68, 0xe9, 0x74, 0x66, 0xf5]);
    expect(decodeHtml(bytes, 'text/html; charset=windows-1250')).toBe('Tanulmányi hétfő');
    const withMeta = Buffer.concat([Buffer.from('<meta charset="iso-8859-2">'), Buffer.from([0x68, 0xe9, 0x74, 0x66, 0xf5])]);
    expect(decodeHtml(withMeta)).toBe('<meta charset="iso-8859-2">hétfő');
    expect(decodeHtml(Buffer.from('\uFEFFhétfő'))).toBe('hétfő');
  });
});

describe('parseDocument', () => {
  it('dispatches to the right parser', async () => {
    const pdf = await parseDocument(makePdf([[{ text: 'Typed text of a PDF page here.', y: 700 }]]));
    expect(pdf.blocks[0]).toEqual({ type: 'paragraph', text: 'Typed text of a PDF page here.', page: 1 });

    const html = await parseDocument(Buffer.from('<h2>Title</h2>'), { mimeType: 'text/html' });
    expect(html.blocks[0]).toEqual({ type: 'heading', level: 2, text: 'Title', page: null });
  });

  it('refuses content that is not PDF, HTML, DOCX, XLSX or declared text', async () => {
    await expect(parseDocument(Buffer.from('just text'), { mimeType: 'application/octet-stream' })).rejects.toThrow(UnsupportedFormatError);
    await expect(parseDocument(Buffer.from([0x00, 0x01, 0x02]), { mimeType: 'text/plain' })).rejects.toThrow(UnsupportedFormatError);
    await expect(parseDocument(await zipWith('other.txt'))).rejects.toThrow(/Unsupported content/);
  });
});

describe('markdownToBlocks', () => {
  it('turns OCR Markdown into blocks of its page', () => {
    expect(markdownToBlocks('## **Notice**\n1. first\ncontinued\n2) second\n\nPlain `text`', 4)).toEqual([
      { type: 'heading', level: 2, text: 'Notice', page: 4 },
      { type: 'list_item', text: 'first continued', page: 4 },
      { type: 'list_item', text: 'second', page: 4 },
      { type: 'paragraph', text: 'Plain text', page: 4 }
    ]);
    expect(markdownToBlocks('', 1)).toEqual([]);
    expect(markdownToBlocks('# Tartalomjegyzék\n- Bevezetés ............ 3\n1.1 Célok . . . . . . 4\n\nSzöveg.', 2)).toEqual([
      { type: 'heading', level: 1, text: 'Tartalomjegyzék', page: 2 },
      { type: 'paragraph', text: 'Szöveg.', page: 2 }
    ]);
  });
});

describe('dumpBlocks', () => {
  it('numbers blocks from 1 and records hash, page and OCR origin', () => {
    const bytes = Buffer.from('doc');
    const records = dumpBlocks('a.pdf', bytes, {
      pageCount: 2,
      ocrPages: [2],
      warnings: [],
      blocks: [
        { type: 'heading', level: 1, text: 'Title', page: 1 },
        { type: 'table_row', cells: ['Mon', '9-12'], page: 2 }
      ]
    });
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    expect(records).toEqual([
      { document: 'a.pdf', sha256, block: 1, type: 'heading', level: 1, page: 1, ocr: false, text: 'Title' },
      { document: 'a.pdf', sha256, block: 2, type: 'table_row', page: 2, ocr: true, text: 'Mon | 9-12' }
    ]);
  });
});
