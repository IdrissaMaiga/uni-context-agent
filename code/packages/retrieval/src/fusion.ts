// Reciprocal rank fusion (architecture.md, Section 6.3): score = sum over lists of 1 / (k + rank),
// ranks counted from 1. The constant is k = 10, not the k = 60 of the original work, because the
// lists here are thirty deep; ActiveConfiguration holds k and the development set sweeps it.

export const DEFAULT_RRF_K = 10;

export interface RankedId {
  chunkId: string;
}

export interface FusedHit {
  chunkId: string;
  score: number;
  // 1-based rank of the chunk in each input list, null where the list does not hold it
  ranks: Array<number | null>;
}

export function reciprocalRankFusion(lists: ReadonlyArray<readonly RankedId[]>, k: number = DEFAULT_RRF_K): FusedHit[] {
  if (!(k >= 0)) throw new Error(`the fusion constant k must be non-negative, got ${k}`);
  const fused = new Map<string, FusedHit>();
  lists.forEach((list, listIndex) => {
    const seen = new Set<string>();
    list.forEach((hit, position) => {
      // A list names a chunk once; a repeat would count the same evidence twice
      if (seen.has(hit.chunkId)) return;
      seen.add(hit.chunkId);
      let entry = fused.get(hit.chunkId);
      if (!entry) fused.set(hit.chunkId, (entry = { chunkId: hit.chunkId, score: 0, ranks: lists.map(() => null) }));
      entry.ranks[listIndex] = position + 1;
      entry.score += 1 / (k + position + 1);
    });
  });
  // Ties are broken by the best single rank, then by chunk id, so a run is reproducible
  return [...fused.values()].sort(
    (x, y) => y.score - x.score || bestRank(x) - bestRank(y) || (x.chunkId < y.chunkId ? -1 : x.chunkId > y.chunkId ? 1 : 0)
  );
}

function bestRank(hit: FusedHit): number {
  return Math.min(...hit.ranks.map(rank => rank ?? Number.POSITIVE_INFINITY));
}
