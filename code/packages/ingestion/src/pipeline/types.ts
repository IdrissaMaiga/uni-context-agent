import type { Prisma } from '@rag/db';

// Shared types of the pipeline stages (architecture.md, Section 5). A stage takes the Prisma
// client; helpers that may run inside a transaction take the transaction client, to which the
// full client is assignable.

export type Client = Prisma.TransactionClient;

export const FETCHER_ACTOR = 'fetcher';

export interface ChunkConfigurationRow {
  id: string;
  name: string;
  strategy: 'structure' | 'fixed' | 'semantic';
  size: number;
  overlap: number;
  tokeniser: string;
}

export interface EmbeddingConfigurationRow {
  id: string;
  name: string;
  model: string;
  endpoint: string;
  provider: string;
  dimensions: number;
  passagePrefix: string;
  queryPrefix: string;
  maxInputTokens: number;
}

// Calendar date columns (@db.Date) as ISO dates and back
export const isoDate = (date: Date | null | undefined): string | null => (date ? date.toISOString().slice(0, 10) : null);
export const dateOf = (iso: string | null | undefined): Date | null => (iso ? new Date(`${iso}T00:00:00Z`) : null);

export const byString = (x: string, y: string) => (x < y ? -1 : x > y ? 1 : 0);

// The frozen snapshot of the evaluation (Sections 5.1 and 10.1) is the upload source that stage 1
// registered, whose location names the snapshot ("snapshot:<date>:sha256:<checksum>"); an address an
// administrator types is always http or https, so no other source can carry this prefix. Neither
// the admin area nor the worker changes its documents, their chunk rows or their vectors.
export const SNAPSHOT_LOCATION_PREFIX = 'snapshot:';

export function isFrozenSnapshot(source: { kind: string; location: string }): boolean {
  return source.kind === 'upload' && source.location.startsWith(SNAPSHOT_LOCATION_PREFIX);
}
