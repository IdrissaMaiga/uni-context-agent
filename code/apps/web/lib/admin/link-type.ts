import { assertFetchable, RefusedUrlError, type Resolver, userAgentFor } from '@rag/shared/url-guard';
import { signatureFormat } from './signature.ts';

// The type of a pasted link (architecture.md, Sections 3.1 and 5.1): the administrator only pastes
// the address, and the system finds out what it is. A HEAD request, or a ranged GET of the first
// kilobytes when the server refuses HEAD or names no useful type, goes out under the fetcher's
// rules: the URL guard on the address and on every redirect, a deadline and the fetcher's user
// agent. The Content-Type decides first, then the extension of the address, then the content
// signature of the first bytes (the rule of the uploads). HTML is a web page; PDF, DOCX, XLSX, TXT
// and MD are a file of that type. A link is always one source: following its links is a setting of
// an existing source, never a question of this form.

export type LinkType = 'web_page' | 'pdf' | 'word' | 'spreadsheet' | 'text';

export type LinkDetection =
  | { ok: true; type: LinkType; kind: 'page' | 'file'; mimeType: string; url: string }
  | { ok: false; reason: 'refused' | 'unreachable' | 'unsupported'; detail: string };

export interface LinkDetectionDeps {
  allowedHosts: readonly string[];
  resolve: Resolver;
  fetch?: typeof fetch;
  contact?: string | undefined;
  timeoutMs?: number;
}

export const LINK_TIMEOUT_MS = 10_000;
const MAX_REDIRECTS = 5;
const PROBE_BYTES = 4096;

const MIME_TYPES: ReadonlyArray<[RegExp, LinkType]> = [
  [/^text\/html$|^application\/xhtml\+xml$/u, 'web_page'],
  [/^application\/pdf$/u, 'pdf'],
  [/^application\/vnd\.openxmlformats-officedocument\.wordprocessingml\.document$/u, 'word'],
  [/^application\/vnd\.openxmlformats-officedocument\.spreadsheetml\.sheet$/u, 'spreadsheet'],
  [/^text\/plain$|^text\/markdown$|^text\/x-markdown$/u, 'text']
];

const EXTENSIONS: Readonly<Record<string, LinkType>> = {
  html: 'web_page',
  htm: 'web_page',
  php: 'web_page',
  aspx: 'web_page',
  pdf: 'pdf',
  docx: 'word',
  xlsx: 'spreadsheet',
  txt: 'text',
  md: 'text'
};

const SIGNATURES: Readonly<Record<string, LinkType>> = { html: 'web_page', pdf: 'pdf', docx: 'word', xlsx: 'spreadsheet', text: 'text' };

// Types the server names that say nothing about the content
const VAGUE = /^$|^application\/octet-stream$|^binary\/octet-stream$|^application\/download$|^application\/force-download$/u;

export const typeOfMime = (mime: string): LinkType | null => MIME_TYPES.find(([pattern]) => pattern.test(mime))?.[1] ?? null;

export function typeOfExtension(url: string): LinkType | null {
  const extension = /\.([a-z0-9]{2,5})$/iu.exec(new URL(url).pathname)?.[1]?.toLowerCase();
  return extension ? (EXTENSIONS[extension] ?? null) : null;
}

const kindOf = (type: LinkType): 'page' | 'file' => (type === 'web_page' ? 'page' : 'file');
const baseMime = (value: string | null) => (value ?? '').split(';')[0]!.trim().toLowerCase();

const LABELS: Readonly<Record<LinkType, string>> = { web_page: 'a web page', pdf: 'a PDF', word: 'a Word file', spreadsheet: 'a spreadsheet', text: 'a text file' };
export const linkTypeLabel = (type: LinkType) => LABELS[type];

// One request with the redirects followed by hand, each address checked by the guard
async function request(url: string, method: 'HEAD' | 'GET', deps: LinkDetectionDeps, signal: AbortSignal): Promise<{ response: Response; url: string }> {
  const fetchFn = deps.fetch ?? fetch;
  let current = url;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    await assertFetchable(new URL(current), { allowedHosts: deps.allowedHosts, resolve: deps.resolve });
    const response = await fetchFn(current, {
      method,
      redirect: 'manual',
      signal,
      headers: { 'user-agent': userAgentFor(deps.contact), accept: '*/*', ...(method === 'GET' && { range: `bytes=0-${PROBE_BYTES - 1}` }) }
    });
    const location = response.headers.get('location');
    if (response.status >= 300 && response.status < 400 && location) {
      await response.body?.cancel().catch(() => undefined);
      current = new URL(location, current).href;
      continue;
    }
    return { response, url: current };
  }
  throw new Error(`more than ${MAX_REDIRECTS} redirects`);
}

async function firstBytes(response: Response): Promise<Uint8Array> {
  if (!response.body) return new Uint8Array();
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  while (length < PROBE_BYTES) {
    const { done, value } = await reader.read();
    if (done || !value) break;
    chunks.push(value);
    length += value.byteLength;
  }
  await reader.cancel().catch(() => undefined);
  const bytes = new Uint8Array(Math.min(length, PROBE_BYTES));
  let offset = 0;
  for (const chunk of chunks) {
    const part = chunk.subarray(0, bytes.byteLength - offset);
    bytes.set(part, offset);
    offset += part.byteLength;
    if (offset >= bytes.byteLength) break;
  }
  return bytes;
}

export async function detectLinkType(address: string, deps: LinkDetectionDeps): Promise<LinkDetection> {
  const signal = AbortSignal.timeout(deps.timeoutMs ?? LINK_TIMEOUT_MS);
  let finalUrl = address;
  let mime = '';
  try {
    let head: { response: Response; url: string } | null = null;
    try {
      head = await request(address, 'HEAD', deps, signal);
    } catch (error) {
      if (error instanceof RefusedUrlError) throw error;
      head = null;
    }
    if (head && head.response.ok) {
      finalUrl = head.url;
      mime = baseMime(head.response.headers.get('content-type'));
      const byMime = typeOfMime(mime);
      if (byMime) return { ok: true, type: byMime, kind: kindOf(byMime), mimeType: mime, url: finalUrl };
      if (!VAGUE.test(mime)) return { ok: false, reason: 'unsupported', detail: `The address answers with ${mime}, which is not a web page, PDF, Word, spreadsheet or text file.` };
    }
    // HEAD refused or vague: the first kilobytes tell
    const get = await request(address, 'GET', deps, signal);
    finalUrl = get.url;
    if (!get.response.ok && get.response.status !== 206) {
      await get.response.body?.cancel().catch(() => undefined);
      return { ok: false, reason: 'unreachable', detail: `The address could not be read: the server answered ${get.response.status}.` };
    }
    mime = baseMime(get.response.headers.get('content-type'));
    const byMime = typeOfMime(mime);
    const bytes = await firstBytes(get.response);
    if (byMime) return { ok: true, type: byMime, kind: kindOf(byMime), mimeType: mime, url: finalUrl };
    const byExtension = typeOfExtension(finalUrl);
    const signature = signatureFormat(bytes, mime);
    const bySignature = signature ? (SIGNATURES[signature] ?? null) : null;
    const type = bySignature ?? (VAGUE.test(mime) ? byExtension : null);
    if (type) return { ok: true, type, kind: kindOf(type), mimeType: mime || 'application/octet-stream', url: finalUrl };
    return { ok: false, reason: 'unsupported', detail: `The address answers with ${mime || 'no type'}, which is not a web page, PDF, Word, spreadsheet or text file.` };
  } catch (error) {
    const message = (error as Error).message;
    if (error instanceof RefusedUrlError) return { ok: false, reason: 'refused', detail: `The address was refused by the fetcher's rules: ${message}` };
    if ((error as Error).name === 'TimeoutError' || (error as Error).name === 'AbortError') return { ok: false, reason: 'unreachable', detail: 'The address did not answer within 10 seconds.' };
    return { ok: false, reason: 'unreachable', detail: 'The address could not be reached. Check it in a browser and try again.' };
  }
}
