// The typed events of the answer stream (architecture.md, Section 7.6), sent to the browser as
// server-sent events. This file has no runtime imports, so the client imports its types without
// pulling the generation module into the browser bundle.

// The denormalised copy of a cited block that the sources panel shows (Section 4.2)
export interface SourceEntry {
  citation: number;
  chunkId: string;
  documentId: string;
  documentVersionId: string;
  title: string;
  headingPath: string[];
  sectionNumber: string | null;
  page: number | null;
  url: string | null;
  validFrom: string | null;
  validTo: string | null;
  text: string;
}

export type ToolStatus = 'running' | 'done' | 'failed';

export type ReplaceReason =
  // The answer rests on neither a valid context block nor a tool that returned rows (Section 7.3)
  | 'ungrounded'
  // The model refused; the canonical not-found answer, with the closest sources, takes its place
  | 'not_found'
  // The model produced no text
  | 'empty';

export type ErrorCode = 'generator_unavailable' | 'retrieval_unavailable' | 'payload_refused' | 'internal';

export type ChatEvent =
  // Sent before the first text delta, so that citations resolve as the text arrives; empty when the
  // evidence gate failed
  | { type: 'sources'; sources: SourceEntry[] }
  // Text at sentence granularity
  | { type: 'text-delta'; text: string }
  // A Neptun tool call, by name and status only; no value of the record
  | { type: 'tool-status'; tool: string; status: ToolStatus; rows?: number }
  | {
      type: 'done';
      messageId: string;
      // The pinned upstream provider and the model id; null when no model was called
      provider: string | null;
      model: string | null;
      // Known after the answer: personal when a Neptun tool returned rows (Section 6.1)
      branch: 'document' | 'personal';
      outcome: 'answer' | 'not_found';
      // The block numbers the final answer cites, and whether it carries the [Neptun] marker
      citations: number[];
      neptun: boolean;
      // The text that replaces the streamed answer, with the reason (Section 7.6)
      replace?: { text: string; reason: ReplaceReason };
      // The closest sources a not-found answer names, for the sources panel; the text cites none
      closest?: SourceEntry[];
    }
  | { type: 'error'; code: ErrorCode; message: string };
