// Builds small PDFs for tests: each line is placed with an exact font size and position,
// so heading detection and paragraph assembly can be checked line by line.
// Text is WinAnsi (Latin-1 range), which covers á, é, í, ó, ö, ú, ü but not ő, ű.

export interface PdfLine {
  text: string;
  size?: number;
  x?: number;
  y: number;
  // Set upwards along the left margin, like an arXiv stamp
  rotated?: boolean;
}

// WinAnsi codes for the few characters outside Latin-1 that tests use
const WIN_ANSI: Record<string, string> = { '•': '\x95', '–': '\x96', '—': '\x97' };

const escape = (text: string) =>
  text.replace(/[\\()]/g, char => `\\${char}`).replace(/[•–—]/g, char => WIN_ANSI[char] ?? char);

export interface PdfBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

// boxes: filled rectangles drawn under the text of each page, as timetables draw their lessons
export function makePdf(pages: PdfLine[][], boxes: PdfBox[][] = []): Uint8Array {
  const objects: string[] = [];
  const add = (body: string) => {
    objects.push(body);
    return objects.length;
  };

  const catalog = add('');
  const pagesObj = add('');
  const font = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');

  const pageIds: number[] = [];
  pages.forEach((lines, index) => {
    const drawn = (boxes[index] ?? []).map(b => `0.9 g ${b.x0} ${b.y0} ${b.x1 - b.x0} ${b.y1 - b.y0} re f 0 g`).join('\n');
    const text = lines.map(line => line.rotated
      ? `BT /F1 ${line.size ?? 11} Tf 0 1 -1 0 ${line.x ?? 72} ${line.y} Tm (${escape(line.text)}) Tj ET`
      : `BT /F1 ${line.size ?? 11} Tf ${line.x ?? 72} ${line.y} Td (${escape(line.text)}) Tj ET`).join('\n');
    // A page without lines gets a filled rectangle, like a scanned page with no text layer
    const stream = lines.length ? [drawn, text].filter(Boolean).join('\n') : '0.5 g 72 72 451 698 re f';
    const content = add(`<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}\nendstream`);
    pageIds.push(add(`<< /Type /Page /Parent ${pagesObj} 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 ${font} 0 R >> >> /Contents ${content} 0 R >>`));
  });

  objects[catalog - 1] = `<< /Type /Catalog /Pages ${pagesObj} 0 R >>`;
  objects[pagesObj - 1] = `<< /Type /Pages /Kids [${pageIds.map(id => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(Buffer.byteLength(pdf, 'latin1'));
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = Buffer.byteLength(pdf, 'latin1');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  pdf += offsets.map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`).join('');
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(pdf, 'latin1'));
}
