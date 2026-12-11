import type { Db } from '@rag/db';
import { cliRunner, estimateGuides, finishJob, guideInput, startGuideJob, versionsWithoutGuide, writeGuide, type GuideDeps, type GuideEstimate } from '@rag/ingestion';

// The `guides` command (architecture.md, Section 4.1): the source guides of the served current
// versions without one. Without --apply it prints the estimate only. With --apply it refuses to
// start when the estimate is above the cap or the price is unknown, stops starting new guides once
// the spend reported by the provider reaches the cap, and records the run as one guide job row,
// written as running and never queued. --frozen takes the frozen snapshot alone: its guides live in
// SourceGuide and its chunk rows are only read.

export const DEFAULT_GUIDE_MAX_USD = 0.5;
// No run of the command line may be allowed more than this
export const GUIDE_MAX_USD_CEILING = 5;
// Two at a time: four drew the upstream rate limit of the pinned provider on 19 Oct 2026
export const GUIDE_CONCURRENCY = 2;

export interface GuidesOptions {
  frozen: boolean;
  apply: boolean;
  limit?: number;
  maxUsd?: number;
}

export function estimateLine(estimate: GuideEstimate, frozen: boolean): string {
  const price = estimate.price ? `USD ${estimate.price.input} input and ${estimate.price.output} output per million tokens` : 'an unknown price';
  const cost = estimate.costUsd === null ? 'unknown' : `USD ${estimate.costUsd.toFixed(4)}`;
  return `${estimate.versions} ${frozen ? 'frozen snapshot' : 'served'} versions without a guide: about ${estimate.inputTokens} input and ${estimate.outputTokens} output tokens at ${price}, estimated ${cost}`;
}

export async function runGuides(db: Db, deps: GuideDeps, options: GuidesOptions, print: (line: string) => void): Promise<{ written: number; failed: number; costUsd: number; estimate: GuideEstimate }> {
  const maxUsd = options.maxUsd ?? DEFAULT_GUIDE_MAX_USD;
  const targets = await versionsWithoutGuide(db, { frozen: options.frozen, ...(options.limit !== undefined && { limit: options.limit }) });
  const inputs = [];
  for (const target of targets) inputs.push(await guideInput(db, target.versionId, { filesDir: deps.filesDir, ...(deps.maxChars !== undefined && { maxChars: deps.maxChars }) }));
  const estimate = estimateGuides(inputs, deps.price);
  print(`${deps.model} on ${deps.provider}: ${estimateLine(estimate, options.frozen)}; ${inputs.filter(input => input.truncated).length} texts cut to the budget`);
  if (!options.apply || targets.length === 0) return { written: 0, failed: 0, costUsd: 0, estimate };
  if (estimate.costUsd === null) throw new Error('the price of the generator is unknown, so the cost cannot be capped; add it to GENERATOR_PRICES first');
  if (estimate.costUsd > maxUsd) throw new Error(`the estimate of USD ${estimate.costUsd.toFixed(4)} is above the cap of USD ${maxUsd}; nothing was generated`);

  const sourceIds = [...new Set(targets.map(target => target.sourceId))];
  const jobId = await startGuideJob(db, { sourceId: sourceIds.length === 1 ? sourceIds[0]! : null, documentId: null }, cliRunner(), 'administrator');
  let spent = 0;
  let written = 0;
  let failed = 0;
  let stopped = false;
  const errors: string[] = [];
  const queue = [...targets];
  async function worker(): Promise<void> {
    for (let target = queue.shift(); target; target = queue.shift()) {
      if (spent >= maxUsd) {
        stopped = true;
        return;
      }
      try {
        const result = await writeGuide(db, target.versionId, deps);
        if (result) {
          written++;
          spent += result.costUsd ?? 0;
        }
      } catch (error) {
        failed++;
        errors.push(`${target.versionId}: ${(error as Error).message}`);
        print(`guide of version ${target.versionId} failed: ${(error as Error).message}`);
      }
    }
  }
  try {
    await Promise.all(Array.from({ length: GUIDE_CONCURRENCY }, () => worker()));
  } finally {
    const note = `${written} guides written, ${failed} failed, USD ${spent.toFixed(6)}${stopped ? `; stopped at the cap of USD ${maxUsd}` : ''}`;
    await finishJob(db, jobId, failed > 0 && written === 0 ? { status: 'failed', error: `${note}: ${errors.join(' | ')}`, documentsCount: written } : { status: 'succeeded', documentsCount: written, note: errors.length > 0 ? `${note}: ${errors.join(' | ')}` : note });
    print(note);
  }
  return { written, failed, costUsd: spent, estimate };
}
