import { describe, expect, it } from 'vitest';
import { detectFormat } from '@rag/ingestion';
import { signatureFormat } from '../../web/lib/admin/signature.ts';

// The admin pages check an upload's content signature without loading the parsers
// (apps/web/lib/admin/upload.ts); this test holds that check to the parsers' own rule
// (packages/ingestion/src/parsers, detectFormat) over the same bytes (audit round 2, item 8)

const bytes = (text: string) => new Uint8Array(Buffer.from(text, 'latin1'));
const zip = (entry: string) => new Uint8Array([0x50, 0x4b, 0x03, 0x04, ...Buffer.from(`\0\0${entry}\0rest of the archive`, 'latin1')]);

const SAMPLES: Array<[string, Uint8Array, string]> = [
  ['pdf', bytes('%PDF-1.7\n1 0 obj'), 'application/pdf'],
  ['pdf after a preamble', bytes('garbage before the header %PDF-1.4'), ''],
  ['docx', zip('word/document.xml'), ''],
  ['xlsx', zip('xl/workbook.xml'), ''],
  ['other zip', zip('content.xml'), 'application/zip'],
  ['html by markup', bytes('<!DOCTYPE html><html><body>x</body></html>'), ''],
  ['html with a byte-order mark and a comment', bytes('\xEF\xBB\xBF<!-- c --><html>'), ''],
  ['html by type', bytes('<p>fragment</p>'), 'text/html; charset=iso-8859-2'],
  ['xhtml by type', bytes('<p>x</p>'), 'application/xhtml+xml'],
  ['plain text', bytes('just text'), 'text/plain'],
  ['markdown', new Uint8Array(Buffer.from('# Cím', 'utf8')), 'text/markdown; charset=utf-8'],
  ['text without a declared type', bytes('just text'), ''],
  ['binary declared as text', bytes('a\x00b'), 'text/plain'],
  ['latin-1 declared as text', bytes('h\xe9t'), 'text/plain'],
  ['executable', bytes('MZ\x90\x00'), 'application/pdf'],
  ['empty', new Uint8Array(0), '']
];

describe('upload signature check of the admin pages', () => {
  it.each(SAMPLES)('agrees with the parsers on %s', (_name, data, mimeType) => {
    expect(signatureFormat(data, mimeType)).toBe(detectFormat(data, mimeType));
  });
});
