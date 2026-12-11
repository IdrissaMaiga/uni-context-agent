// Text deltas leave the server at sentence granularity rather than token granularity (architecture.md,
// Section 7.6), so that the window in which a wrong sentence is visible before the post-check
// replaces it is one sentence. A sentence ends at a full stop, question or exclamation mark that is
// followed by white space, or at a line break. A Hungarian date such as "2026. október 26." also ends
// a segment early; that only shortens the segment and never joins two sentences.

export interface SentenceBuffer {
  // Adds a delta and returns the complete segments it closes, in order
  push(delta: string): string[];
  // The rest, at the end of the answer
  flush(): string;
}

const BOUNDARY = /[.!?…](?=\s)\s*|\n+/gu;

export function createSentenceBuffer(): SentenceBuffer {
  let pending = '';
  return {
    push(delta) {
      pending += delta;
      let end = 0;
      // A full stop at the very end may still be part of a number ("1." then "0"); the boundary
      // needs the white space after it, so such a stop waits for the next delta
      for (const match of pending.matchAll(BOUNDARY)) end = match.index + match[0].length;
      if (end === 0) return [];
      const segment = pending.slice(0, end);
      pending = pending.slice(end);
      return [segment];
    },
    flush() {
      const rest = pending;
      pending = '';
      return rest;
    }
  };
}
