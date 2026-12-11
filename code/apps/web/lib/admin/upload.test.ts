import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkUpload, storeText } from './upload.ts';

// TXT and MD uploads and pasted texts (architecture.md, Sections 4.1 and 9): text has no content
// signature, so it is accepted only as UTF-8 without NUL bytes, under its own extension

const utf8 = (text: string) => new TextEncoder().encode(text);

describe('text uploads', () => {
  it('accepts TXT and MD files as UTF-8 text, whatever type the browser declared', () => {
    expect(checkUpload(utf8('Vizsgaidőszak'), 'jegyzet.txt', '')).toEqual({ ok: true, format: 'txt', mimeType: 'text/plain; charset=utf-8' });
    expect(checkUpload(utf8('# Cím'), 'jegyzet.md', 'application/octet-stream')).toEqual({ ok: true, format: 'md', mimeType: 'text/markdown; charset=utf-8' });
    expect(checkUpload(utf8('# Cím'), 'jegyzet.markdown', 'text/markdown')).toMatchObject({ ok: true, format: 'md' });
    expect(checkUpload(utf8('szöveg'), null, 'text/plain')).toMatchObject({ ok: true, format: 'txt' });
  });

  it('refuses binary or non-UTF-8 content declared as text, and a PDF named as text', () => {
    expect(checkUpload(new Uint8Array([0x61, 0x00, 0x62]), 'a.txt', 'text/plain')).toMatchObject({ ok: false, reason: 'signature' });
    expect(checkUpload(new Uint8Array([0x68, 0xe9, 0x74]), 'a.txt', 'text/plain')).toMatchObject({ ok: false, reason: 'signature' });
    expect(checkUpload(utf8('%PDF-1.7 rest'), 'a.txt', 'text/plain')).toMatchObject({ ok: false, reason: 'mismatch' });
    expect(checkUpload(utf8('text'), 'a.exe', '')).toMatchObject({ ok: false, reason: 'type', detail: 'Only PDF, DOCX, XLSX, HTML, TXT and MD files are accepted.' });
  });

  it('keeps the four document formats as before', () => {
    expect(checkUpload(utf8('%PDF-1.7 x'), 'a.pdf', 'application/pdf')).toEqual({ ok: true, format: 'pdf', mimeType: 'application/pdf' });
    expect(checkUpload(utf8('<html></html>'), 'a.html', 'text/html; charset=windows-1250')).toEqual({ ok: true, format: 'html', mimeType: 'text/html; charset=windows-1250' });
    expect(checkUpload(utf8('plain'), 'a.pdf', 'application/pdf')).toMatchObject({ ok: false, reason: 'signature' });
  });

  it('stores a pasted text as a TXT or MD original with normalised line ends', () => {
    const filesDir = mkdtempSync(join(tmpdir(), 'pasted-'));
    const stored = storeText(filesDir, 'Első sor\r\nmásodik sor', 'md');
    expect(stored).toMatchObject({ mimeType: 'text/markdown; charset=utf-8', format: 'md', fileName: null });
    expect(stored.filePath).toBe(`documents/${stored.versionId}/original.md`);
    expect(readFileSync(join(filesDir, stored.filePath), 'utf8')).toBe('Első sor\nmásodik sor');
  });
});
