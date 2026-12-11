import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Tokenizer } from '@huggingface/tokenizers';
import { XLM_R_TOKENISER } from '@rag/shared';

// The one pinned tokeniser of every chunk configuration (architecture.md, Section 5.4): the
// SentencePiece model of XLM-R, which multilingual-e5-large and BGE-M3 use themselves. It runs in
// pure JavaScript (@huggingface/tokenizers, the engine behind transformers.js) from the
// tokenizer.json of the pinned Hub revision, which is kept under code/.cache (git-ignored) and
// fetched once when missing. The library returns no character offsets, so the pieces are aligned
// with the text here (alignPieces); the chunkers cut text at those positions.

export interface TokenSpan {
  // Character offsets in the tokenised text; a piece that only marks a word start is zero-width
  start: number;
  end: number;
}

export interface Tokenised {
  pieces: string[];
  spans: TokenSpan[];
}

export interface Tokeniser {
  readonly id: string;
  countTokens(text: string): number;
  tokenise(text: string): Tokenised;
  // True when the piece at `index` begins a word (the chunkers cut only there)
  isWordStart(pieces: readonly string[], index: number): boolean;
}

// code/packages/ingestion/src/chunking -> code/.cache/tokenisers, unless TOKENISER_CACHE_DIR names
// another directory. The containers set it to the data volume (/data/files/.cache/tokenisers,
// deploy/compose.yaml): in the web application's standalone build the path of this file is not the
// workspace's, and the volume keeps the file across redeploys. Built from the path of this file
// rather than with new URL(..., import.meta.url), which bundlers (Next.js) turn into an asset reference.
export function tokeniserCacheDir(env: Record<string, string | undefined> = process.env): string {
  const override = env.TOKENISER_CACHE_DIR?.trim();
  return override ? resolve(override) + sep : resolve(dirname(fileURLToPath(import.meta.url)), '../../../../.cache/tokenisers') + sep;
}

export const TOKENISER_CACHE_DIR = tokeniserCacheDir();

// tokenizer.json of the pinned revision, checked on every load
const KNOWN_FILES: Record<string, { sha256: string; config: Record<string, unknown> }> = {
  [XLM_R_TOKENISER]: {
    sha256: 'a898ea75433890f6610f4e470b8ebeb0c21dce5c8dd61f892eb09eb5919d2e2c',
    // The tokenizer_config.json of the revision holds only this field
    config: { model_max_length: 512 }
  }
};

const WORD_START = '▁';
const UNKNOWN = '<unk>';
const WHITESPACE = /\s/u;
// How far ahead a piece is searched when the per-character normalisation differs from the
// tokeniser's own, which is rare (a few compatibility characters)
const RESYNC_WINDOW = 32;

export function parseTokeniserId(id: string): { repository: string; revision: string } {
  const match = /^([\w.-]+\/[\w.-]+)@([0-9a-f]{40})$/.exec(id);
  if (!match) throw new Error(`Tokeniser id "${id}" is not <owner>/<repository>@<commit>`);
  return { repository: match[1]!, revision: match[2]! };
}

export interface LoadTokeniserOptions {
  cacheDir?: string;
  // Injected in tests; defaults to the global fetch
  fetch?: typeof fetch;
  // How long the download of a missing file may take, body included; 20 s by default, so that a
  // request of the web application that finds the file missing never waits on the Hub without end
  timeoutMs?: number;
}

export const TOKENISER_DOWNLOAD_TIMEOUT_MS = 20_000;

export async function loadTokeniser(id: string = XLM_R_TOKENISER, options: LoadTokeniserOptions = {}): Promise<Tokeniser> {
  const { repository, revision } = parseTokeniserId(id);
  const known = KNOWN_FILES[id];
  if (!known) throw new Error(`Tokeniser "${id}" is not pinned: add its tokenizer.json hash to KNOWN_FILES`);

  const dir = join(options.cacheDir ?? tokeniserCacheDir(), `${repository.split('/').pop()}-${revision}`);
  const file = join(dir, 'tokenizer.json');
  let bytes: Uint8Array;
  if (existsSync(file)) {
    bytes = readFileSync(file);
  } else {
    const url = `https://huggingface.co/${repository}/resolve/${revision}/tokenizer.json`;
    const timeoutMs = options.timeoutMs ?? TOKENISER_DOWNLOAD_TIMEOUT_MS;
    try {
      const response = await (options.fetch ?? fetch)(url, { signal: AbortSignal.timeout(timeoutMs) });
      if (!response.ok) throw new Error(`Fetching ${url} failed: ${response.status} ${response.statusText}`);
      bytes = new Uint8Array(await response.arrayBuffer());
    } catch (error) {
      if ((error as Error).name === 'TimeoutError') throw new Error(`Fetching ${url} took longer than ${timeoutMs / 1000} s`, { cause: error });
      throw error;
    }
    mkdirSync(dir, { recursive: true });
    writeFileSync(file, bytes);
  }
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  if (sha256 !== known.sha256) throw new Error(`${file} does not match the pinned revision (sha256 ${sha256})`);

  const tokenizer = new Tokenizer(JSON.parse(Buffer.from(bytes).toString('utf8')), known.config);
  return createTokeniser(id, tokenizer);
}

export function createTokeniser(id: string, tokenizer: Tokenizer): Tokeniser {
  const normaliser = tokenizer.normalizer;
  const cache = new Map<string, string>();
  const normaliseChar = (codePoint: string): string => {
    const cached = cache.get(codePoint);
    if (cached !== undefined) return cached;
    const normalised: string = (normaliser ? normaliser.normalize(codePoint) : codePoint) ?? codePoint;
    cache.set(codePoint, normalised);
    return normalised;
  };
  return {
    id,
    countTokens: text => tokenizer.tokenize(text).length,
    tokenise(text) {
      const pieces = tokenizer.tokenize(text);
      return { pieces, spans: alignPieces(text, pieces, normaliseChar) };
    },
    isWordStart: (pieces, index) => (pieces[index] ?? '').startsWith(WORD_START)
  };
}

// Gives every piece its span in `text`. The tokeniser normalises the text (NFKC-like character
// map), splits it on whitespace and marks word starts with a prefix, so the pieces are substrings
// of the normalised text. The text is normalised here character by character, which keeps the
// original position of every normalised character, and the pieces are matched in order.
export function alignPieces(text: string, pieces: readonly string[], normaliseChar: (codePoint: string) => string): TokenSpan[] {
  const starts: number[] = [];
  const ends: number[] = [];
  let normalised = '';
  for (let i = 0; i < text.length; ) {
    const codePoint = String.fromCodePoint(text.codePointAt(i)!);
    const mapped = normaliseChar(codePoint);
    for (let k = 0; k < mapped.length; k++) {
      starts.push(i);
      ends.push(i + codePoint.length);
    }
    normalised += mapped;
    i += codePoint.length;
  }

  const spans: TokenSpan[] = [];
  let pos = 0;
  const positionAt = (p: number) => starts[p] ?? text.length;
  const stripped = (piece: string | undefined) => (piece?.startsWith(WORD_START) ? piece.slice(1) : piece ?? '');

  for (let i = 0; i < pieces.length; i++) {
    const piece = stripped(pieces[i]);
    while (pos < normalised.length && WHITESPACE.test(normalised[pos]!)) pos++;

    if (piece.length === 0) {
      const at = positionAt(pos);
      spans.push({ start: at, end: at });
      continue;
    }
    if (normalised.startsWith(piece, pos)) {
      spans.push({ start: starts[pos]!, end: ends[pos + piece.length - 1]! });
      pos += piece.length;
      continue;
    }
    if (pieces[i] === UNKNOWN) {
      // One or more characters outside the vocabulary: consumed until the next piece matches
      const start = positionAt(pos);
      const next = stripped(pieces[i + 1]);
      do {
        pos += normalised.codePointAt(pos)! > 0xffff ? 2 : 1;
      } while (pos < normalised.length && !WHITESPACE.test(normalised[pos]!) && !(next && normalised.startsWith(next, pos)));
      spans.push({ start, end: ends[pos - 1] ?? text.length });
      continue;
    }
    const found = normalised.indexOf(piece, pos);
    if (found !== -1 && found - pos <= RESYNC_WINDOW) {
      pos = found;
      spans.push({ start: starts[pos]!, end: ends[pos + piece.length - 1]! });
      pos += piece.length;
      continue;
    }
    const at = positionAt(pos);
    spans.push({ start: at, end: at });
  }
  return spans;
}
