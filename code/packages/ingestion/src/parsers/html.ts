import * as cheerio from 'cheerio';
import type { AnyNode, Element } from 'domhandler';
import { tidyText, type Block, type ParsedDocument } from '@rag/shared';

// HTML parser (architecture.md, Section 5.2): main content with boilerplate removed,
// headings h1 to h4, paragraphs, list items and table rows. HTML has no pages.

export interface HtmlParseOptions {
  // DOCX goes through this parser as a fragment: no main-content selection or boilerplate removal
  fragment?: boolean;
}

// Form controls go, but not <form> itself: some sites wrap the whole page in one form
const ALWAYS_REMOVED = 'script, style, noscript, template, iframe, object, embed, svg, canvas, button, select, input, textarea, img, picture, video, audio, map';
const BOILERPLATE = 'nav, aside, [role=navigation], [role=banner], [role=contentinfo], [role=search], [aria-hidden=true], [hidden], dialog';
const COOKIE_BANNER = /(^|[\s_-])(cookie|consent|gdpr|cc-banner|cookiebar)/i;
const MAIN_CANDIDATES = ['main', '[role=main]', 'article', '#content', '#main', '.content', '.main-content'];
const MIN_MAIN_TEXT = 200;

const INLINE = new Set(['a', 'abbr', 'b', 'bdi', 'bdo', 'cite', 'code', 'data', 'dfn', 'em', 'font', 'i', 'kbd', 'label', 'mark', 'q', 's', 'samp', 'small', 'span', 'strong', 'sub', 'sup', 'time', 'u', 'var', 'wbr', 'del', 'ins']);
const PARAGRAPH = new Set(['p', 'blockquote', 'pre', 'figcaption', 'caption', 'dd', 'dt', 'address', 'summary', 'legend']);
const BLOCK_BOUNDARY = 'p, div, li, dt, dd, h1, h2, h3, h4, h5, h6, tr, td, th, blockquote, pre, section, article, figcaption';

export function parseHtml(html: string, options: HtmlParseOptions = {}): ParsedDocument {
  const $ = cheerio.load(html);
  $(ALWAYS_REMOVED).remove();

  let root: cheerio.Cheerio<AnyNode> = $('body').length ? $('body') : $.root();

  if (!options.fragment) {
    $(BOILERPLATE).remove();
    $('[id], [class]').each((_, el) => {
      const marker = `${$(el).attr('id') ?? ''} ${$(el).attr('class') ?? ''}`;
      if (COOKIE_BANNER.test(marker)) $(el).remove();
    });
    // Site header and footer go, but a header that carries the page's own heading stays
    $('header, footer').each((_, el) => {
      if ($(el).find('h1, h2, h3, h4').length === 0) $(el).remove();
    });

    for (const selector of MAIN_CANDIDATES) {
      const candidate = $(selector).first();
      if (candidate.length && tidyText(candidate.text()).length >= MIN_MAIN_TEXT) {
        root = candidate;
        break;
      }
    }
  }

  const blocks: Block[] = [];
  let inline = '';

  const flush = () => {
    const text = tidyText(inline);
    inline = '';
    if (text) blocks.push({ type: 'paragraph', text, page: null });
  };

  // The text of an element with a space at every line break and block boundary, so that
  // "<p>NEUMANN JÁNOS</p><p>INFORMATIKAI KAR</p>" in one table cell does not read "JÁNOSINFORMATIKAI"
  const textOf = (el: Element, options: { withoutLists?: boolean } = {}) => {
    const clone = $(el).clone();
    if (options.withoutLists) clone.find('ul, ol').remove();
    clone.find('br').replaceWith(' ');
    clone.find(BLOCK_BOUNDARY).before(' ').after(' ');
    return tidyText(clone.text());
  };

  const textWithoutLists = (el: Element) => textOf(el, { withoutLists: true });

  const walkList = (list: Element) => {
    $(list).children('li').each((_, li) => {
      const text = textWithoutLists(li);
      if (text) blocks.push({ type: 'list_item', text, page: null });
      $(li).children('ul, ol').each((__, nested) => walkList(nested));
    });
  };

  const walkTable = (table: Element) => {
    const rows = $(table).find('tr').filter((_, tr) => $(tr).closest('table')[0] === table);
    const columnCount = Math.max(0, ...rows.toArray().map(tr => $(tr).children('th, td').length));

    // A one-column table is page layout, not data: read its cells as ordinary content
    if (columnCount <= 1) {
      rows.children('th, td').each((_, cell) => {
        walkChildren(cell);
        flush();
      });
      return;
    }

    rows.each((_, tr) => {
      const cellNodes = $(tr).children('th, td');
      const cells = cellNodes.toArray().map(cell => textOf(cell));
      if (cells.every(cell => cell === '')) return;
      const isHeader = $(tr).parent().is('thead') || cellNodes.toArray().every(cell => cell.tagName === 'th');
      blocks.push({ type: isHeader ? 'table_header' : 'table_row', cells, page: null });
    });
  };

  const walk = (node: AnyNode) => {
    if (node.type === 'text') {
      inline += node.data;
      return;
    }
    if (node.type !== 'tag') return;

    const tag = node.tagName.toLowerCase();

    if (INLINE.has(tag)) {
      walkChildren(node);
      return;
    }
    if (tag === 'br') {
      inline += ' ';
      return;
    }

    flush();

    const heading = /^h([1-6])$/.exec(tag);
    if (heading) {
      const text = textOf(node);
      if (text) blocks.push({ type: 'heading', level: Math.min(Number(heading[1]), 4), text, page: null });
    } else if (PARAGRAPH.has(tag)) {
      const text = textOf(node);
      if (text) blocks.push({ type: 'paragraph', text, page: null });
    } else if (tag === 'ul' || tag === 'ol') {
      walkList(node);
    } else if (tag === 'li') {
      const text = textWithoutLists(node);
      if (text) blocks.push({ type: 'list_item', text, page: null });
    } else if (tag === 'table') {
      walkTable(node);
    } else {
      walkChildren(node);
      flush();
    }
  };

  const walkChildren = (node: AnyNode) => {
    if ('children' in node) {
      for (const child of node.children) walk(child);
    }
  };

  for (const node of root.toArray()) walkChildren(node);
  flush();

  return { blocks, pageCount: null, ocrPages: [], warnings: [] };
}
