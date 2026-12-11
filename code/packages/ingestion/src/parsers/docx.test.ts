import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { parseDocx } from './docx.ts';

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';

async function makeDocx(body: string): Promise<Uint8Array> {
  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>');
  zip.file('_rels/.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  zip.file('word/_rels/document.xml.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>');
  zip.file('word/styles.xml', `<?xml version="1.0"?><w:styles ${W}><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/></w:style><w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/></w:style></w:styles>`);
  zip.file('word/document.xml', `<?xml version="1.0"?><w:document ${W}><w:body>${body}</w:body></w:document>`);
  return new Uint8Array(await zip.generateAsync({ type: 'nodebuffer' }));
}

const para = (text: string, style?: string) =>
  `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ''}<w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;

describe('parseDocx', () => {
  it('maps Word heading styles, paragraphs and tables to blocks through the HTML path', async () => {
    const cell = (text: string) => `<w:tc><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:tc>`;
    const docx = await makeDocx([
      para('Tanulmányi és vizsgaszabályzat', 'Heading1'),
      para('Általános rendelkezések', 'Heading2'),
      para('A szabályzat hatálya kiterjed minden hallgatóra.'),
      `<w:tbl><w:tr>${cell('Tárgy')}${cell('Kredit')}</w:tr><w:tr>${cell('Matematika I')}${cell('6')}</w:tr></w:tbl>`
    ].join(''));

    const parsed = await parseDocx(docx);

    expect(parsed.pageCount).toBeNull();
    expect(parsed.blocks).toEqual([
      { type: 'heading', level: 1, text: 'Tanulmányi és vizsgaszabályzat', page: null },
      { type: 'heading', level: 2, text: 'Általános rendelkezések', page: null },
      { type: 'paragraph', text: 'A szabályzat hatálya kiterjed minden hallgatóra.', page: null },
      { type: 'table_row', cells: ['Tárgy', 'Kredit'], page: null },
      { type: 'table_row', cells: ['Matematika I', '6'], page: null }
    ]);
  });
});
