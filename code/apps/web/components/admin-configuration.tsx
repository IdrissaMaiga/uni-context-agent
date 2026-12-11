import { formatTime } from '../lib/admin/format.ts';
import type { Messages } from '../lib/i18n/messages.ts';
import type { ConfigurationSummary } from '../lib/admin/store.ts';

// The active configuration block of the admin page (architecture.md, Sections 3.1 and 4.3), with
// the BM25 generation the retrieval service has loaded beside the one the database names

export function AdminConfiguration({ configuration, loadedGeneration, ta }: { configuration: ConfigurationSummary | null; loadedGeneration: number | null; ta: Messages['admin'] }) {
  const tc = ta.components;
  if (!configuration) return <p className="error">{tc.noConfig}</p>;
  const generation =
    configuration.bm25Generation < 1
      ? tc.bm25None
      : loadedGeneration === null
        ? tc.bm25NotLoaded(configuration.bm25Generation)
        : loadedGeneration === configuration.bm25Generation
          ? tc.bm25Loaded(configuration.bm25Generation)
          : tc.bm25Stale(configuration.bm25Generation, loadedGeneration);
  return (
    <dl className="admin-facts">
      <dt>{tc.chunkConfig}</dt>
      <dd>{configuration.chunkConfiguration}</dd>
      <dt>{tc.embeddingConfig}</dt>
      <dd>{configuration.embeddingConfiguration}</dd>
      <dt>{tc.reranking}</dt>
      <dd>{configuration.rerankingEnabled ? (configuration.rerankerConfiguration ?? tc.rerankingOnNoConfig) : tc.rerankingOff}</dd>
      <dt>{tc.retrievalMethod}</dt>
      <dd>{configuration.retrievalMethod}</dd>
      <dt>{tc.contextBudget}</dt>
      <dd>{configuration.contextTokenBudget}</dd>
      <dt>{tc.candidatesPerBranch}</dt>
      <dd>{configuration.candidates}</dd>
      <dt>{tc.rrfK}</dt>
      <dd>{configuration.rrfK}</dd>
      <dt>{tc.bm25Generation}</dt>
      <dd>{generation}</dd>
      <dt>{tc.activated}</dt>
      <dd>{formatTime(configuration.activatedAt)}</dd>
    </dl>
  );
}
