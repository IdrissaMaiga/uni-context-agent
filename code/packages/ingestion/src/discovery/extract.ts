import * as cheerio from 'cheerio';
import { sourceTypeOf, type SourceType } from '@rag/shared';
import { hostAllowed } from '../pipeline/url-guard.ts';

// What discovery reads from the pages and the sitemaps it fetches (architecture.md, Section 5.1,
// "Discovery"): the URLs a sitemap lists, the sitemaps a robots.txt declares, and from a page its
// title, its first text and its links on the allowed hosts. Nothing here fetches.

// The longest snippet stored with a candidate, and the text a candidate is ranked by
export const SNIPPET_CHARACTERS = 300;
// The file types discovery proposes besides pages; other files (images, archives) are skipped
const FILE_EXTENSIONS = new Set(['pdf', 'docx', 'xlsx', 'doc', 'xls', 'txt', 'md']);
const PAGE_EXTENSIONS = new Set(['', 'html', 'htm', 'php', 'asp', 'aspx']);

export function urlExtension(url: string): string {
  try {
    const segment = new URL(url).pathname.split('/').pop() ?? '';
    const dot = segment.lastIndexOf('.');
    return dot > 0 ? segment.slice(dot + 1).toLowerCase() : '';
  } catch {
    return '';
  }
}

// Whether a URL names a page or a file discovery may propose
export const isPageUrl = (url: string): boolean => PAGE_EXTENSIONS.has(urlExtension(url));
export const isFileUrl = (url: string): boolean => FILE_EXTENSIONS.has(urlExtension(url));
export const isCandidateUrl = (url: string): boolean => isPageUrl(url) || isFileUrl(url);

// The type of a candidate from its MIME type or its extension, as the sources show it
export const candidateType = (url: string, mimeType?: string | null): SourceType => sourceTypeOf({ url, mimeType: mimeType ?? null });

// A URL in the form discovery compares and stores: http or https, without fragment, credentials or
// a trailing slash on a path other than the root; null for anything else
export function normaliseUrl(href: string, base?: string): string | null {
  let url: URL;
  try {
    url = base ? new URL(href, base) : new URL(href);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  if (url.username || url.password) return null;
  url.hash = '';
  if (url.pathname.length > 1 && url.pathname.endsWith('/')) url.pathname = url.pathname.replace(/\/+$/u, '');
  return url.href;
}

// The sitemaps a robots.txt declares (the Sitemap lines, RFC 9309 section 2.3.5 leaves them to the sitemaps protocol)
export function robotsSitemaps(text: string, origin: string): string[] {
  const found: string[] = [];
  for (const raw of text.split(/\r?\n/u)) {
    const match = /^\s*sitemap\s*:\s*(\S+)/iu.exec(raw);
    const url = match?.[1] ? normaliseUrl(match[1], origin) : null;
    if (url && !found.includes(url)) found.push(url);
  }
  return found;
}

const decodeEntities = (text: string) =>
  text
    .replace(/&amp;/gu, '&')
    .replace(/&lt;/gu, '<')
    .replace(/&gt;/gu, '>')
    .replace(/&quot;/gu, '"')
    .replace(/&apos;/gu, "'");

// A sitemap or a sitemap index (sitemaps.org protocol): the <loc> values of its <url> or <sitemap> entries
export function parseSitemap(xml: string): { kind: 'urlset' | 'index' | 'unknown'; locations: string[] } {
  const kind = /<sitemapindex[\s>]/iu.test(xml) ? 'index' : /<urlset[\s>]/iu.test(xml) ? 'urlset' : 'unknown';
  const locations: string[] = [];
  for (const match of xml.matchAll(/<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]]+?)\s*(?:\]\]>)?\s*<\/loc>/giu)) {
    const location = normaliseUrl(decodeEntities(match[1] ?? ''));
    if (location) locations.push(location);
  }
  return { kind, locations };
}

const tidy = (text: string) => text.replace(/\s+/gu, ' ').trim();

export interface PageLink {
  url: string;
  text: string;
}

export interface PageInfo {
  title: string;
  // The first text of the page body: the main content when the page marks it, else the body
  text: string;
  links: PageLink[];
}

// The title, the first text and the links of a page on the allowed hosts
export function readPage(html: string, pageUrl: string, allowedHosts: readonly string[]): PageInfo {
  const $ = cheerio.load(html);
  $('script, style, noscript, nav, header, footer, form, svg, iframe').remove();
  const heading = tidy($('h1').first().text());
  const title = tidy($('title').first().text()) || heading || pageUrl;
  const main = $('main, article, [role="main"], #content, .content').first();
  const text = tidy((main.length > 0 ? main : $('body')).text()).slice(0, 2000);
  const links: PageLink[] = [];
  const seen = new Set<string>();
  $('a[href]').each((_index, element) => {
    const url = normaliseUrl($(element).attr('href')?.trim() ?? '', pageUrl);
    if (!url || seen.has(url) || url === normaliseUrl(pageUrl)) return;
    let host: string;
    try {
      host = new URL(url).hostname;
    } catch {
      return;
    }
    if (!hostAllowed(host, allowedHosts) || !isCandidateUrl(url)) return;
    seen.add(url);
    links.push({ url, text: tidy($(element).text()).slice(0, 200) });
  });
  return { title: title.slice(0, 300), text, links };
}

// The title of a file from the text of a link to it, else its file name without the extension
export function fileTitle(url: string, linkText?: string): string {
  if (linkText && linkText.length >= 3) return linkText.slice(0, 300);
  try {
    const name = decodeURIComponent(new URL(url).pathname.split('/').pop() ?? '');
    return (name.replace(/\.[a-z0-9]{2,5}$/iu, '').replace(/[-_]+/gu, ' ').trim() || url).slice(0, 300);
  } catch {
    return url;
  }
}
