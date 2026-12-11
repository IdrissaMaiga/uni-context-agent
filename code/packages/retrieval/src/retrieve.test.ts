import { matchesFilters, type ChunkFilterRecord, type Language, type RetrievalFilters } from '@rag/shared';
import { describe, expect, it } from 'vitest';
import { buildBm25Index, type IndexableChunk } from './bm25/index.ts';
import { searchDensePerLanguage, type DenseSearcher } from './dense.ts';
import { MVP_RETRIEVAL, retrieve, type RetrievalConfiguration, type RetrievalDependencies } from './retrieve.ts';
import { retrieveContext } from './retrieve-context.ts';
import { evidenceGate } from './gate.ts';
import type { ContextChunk } from './context.ts';

// A small bilingual corpus with filter records, searched by BM25 from an index and by a fake dense
// searcher that applies the same shared filter function, as the SQL of the db package does
const record = (overrides: Partial<ChunkFilterRecord>): ChunkFilterRecord => ({
  programmes: [],
  documentType: 'regulation',
  validFrom: null,
  validTo: null,
  language: 'hu',
  tags: [],
  documentVersionId: 'v-hu',
  ...overrides
});

const corpus: Array<IndexableChunk & { vector: number[] }> = [
  { chunkId: 'hu-exam', language: 'hu', text: 'A vizsgaidőszak 2026. december 14-én kezdődik.', filters: record({}), vector: [1, 0, 0] },
  { chunkId: 'hu-fee', language: 'hu', text: 'A késedelmes szakdolgozat díja 4000 Ft.', filters: record({}), vector: [0, 1, 0] },
  { chunkId: 'en-exam', language: 'en', text: 'The exam period begins on 14 December 2026.', filters: record({ language: 'en', documentVersionId: 'v-en' }), vector: [0.9, 0.1, 0] },
  {
    chunkId: 'hu-exam-old',
    language: 'hu',
    text: 'A vizsgaidőszak 2025. december 15-én kezdődik.',
    filters: record({ validFrom: '2025-09-01', validTo: '2026-08-31', documentVersionId: 'v-old' }),
    vector: [0.95, 0, 0.05]
  }
];

const cosine = (a: readonly number[], b: readonly number[]) => {
  const dot = a.reduce((sum, x, i) => sum + x * b[i]!, 0);
  return dot / (Math.hypot(...a) * Math.hypot(...b));
};

function fakeDense(): DenseSearcher & { calls: RetrievalFilters[] } {
  const calls: RetrievalFilters[] = [];
  return {
    calls,
    async search(vector, { n, filters }) {
      calls.push(filters);
      return corpus
        .filter(chunk => matchesFilters(chunk.filters, filters))
        .map(chunk => ({ chunkId: chunk.chunkId, similarity: cosine(vector, chunk.vector) }))
        .sort((x, y) => y.similarity - x.similarity)
        .slice(0, n);
    }
  };
}

function deps(overrides: Partial<RetrievalDependencies> = {}): RetrievalDependencies & { dense: ReturnType<typeof fakeDense> } {
  return {
    bm25: buildBm25Index(corpus, { chunkConfiguration: 'test', generation: 1 }),
    embedQuery: async () => [1, 0, 0],
    dense: fakeDense(),
    ...overrides
  } as RetrievalDependencies & { dense: ReturnType<typeof fakeDense> };
}

describe('retrieve', () => {
  it('fuses BM25 and dense rankings in the MVP configuration and records the trace', async () => {
    const d = deps();
    const { ranked, trace } = await retrieve({ query: 'Mikor kezdődik a vizsgaidőszak?', language: 'hu' }, MVP_RETRIEVAL, d);
    expect(ranked[0]!.chunkId).toBe('hu-exam');
    expect(ranked[0]).toMatchObject({ bm25Rank: expect.any(Number), denseRank: 1, rerankScore: null });
    expect(trace).toMatchObject({ method: 'hybrid', rrfK: 10, candidates: 30, reranked: false });
    expect(trace.bestSimilarity).toBeCloseTo(1, 12);
    expect(trace.densePerLanguage).toEqual({ hu: 3, en: 1 });
  });

  it('runs the dense query once per corpus language, so the other-language version competes on similarity', async () => {
    // The query vector lies nearest the English version: one search over the Hungarian chunks would
    // never return it, the per-language search does
    const d = deps({ embedQuery: async () => [0.9, 0.1, 0] });
    const { trace } = await retrieve({ query: 'vizsgaidőszak', language: 'hu' }, { ...MVP_RETRIEVAL, method: 'dense', candidates: 1 }, d);
    expect(d.dense.calls.map(filters => filters.language)).toEqual(['hu', 'en']);
    expect(trace.dense.map(hit => hit.chunkId)).toEqual(['en-exam']);
  });

  it('cuts the merged dense list to N, so both branches pass N candidates to the fusion', async () => {
    const { ranked, trace } = await retrieve({ query: 'vizsgaidőszak', language: 'hu' }, { ...MVP_RETRIEVAL, method: 'dense', candidates: 2 }, deps());
    expect(trace.densePerLanguage).toEqual({ hu: 2, en: 1 });
    expect(trace.denseMerged).toBe(3);
    expect(trace.dense.map(hit => hit.chunkId)).toEqual(['hu-exam', 'hu-exam-old']);
    expect(ranked.map(candidate => candidate.chunkId)).toEqual(['hu-exam', 'hu-exam-old']);
  });

  it('applies the same filters in both branches: validity date and programme', async () => {
    const filters: RetrievalFilters = { date: '2026-10-13', programme: 'MI-BSc' };
    const { ranked, trace } = await retrieve({ query: 'vizsgaidőszak kezdődik', language: 'hu', filters }, MVP_RETRIEVAL, deps());
    expect(ranked.map(candidate => candidate.chunkId)).not.toContain('hu-exam-old');
    expect(trace.bm25.map(hit => hit.chunkId)).not.toContain('hu-exam-old');
    expect(trace.filters).toEqual(filters);
    const all = await retrieve({ query: 'vizsgaidőszak kezdődik', language: 'hu' }, MVP_RETRIEVAL, deps());
    expect(all.ranked.map(candidate => candidate.chunkId)).toContain('hu-exam-old');
  });

  it('computes the dense branch for the gate even with BM25 only, without ranking it', async () => {
    const { ranked, trace } = await retrieve({ query: 'díja', language: 'hu' }, { ...MVP_RETRIEVAL, method: 'bm25' }, deps());
    expect(ranked.map(candidate => candidate.chunkId)).toEqual(['hu-fee']);
    expect(ranked[0]!.denseRank).toBeNull();
    expect(trace.dense.length).toBeGreaterThan(0);
    expect(trace.bestSimilarity).toBeCloseTo(1, 12);
  });

  it('ranks the dense list alone for dense only, and needs its dependencies', async () => {
    const { ranked } = await retrieve({ query: 'x', language: 'en' }, { ...MVP_RETRIEVAL, method: 'dense' }, deps({ bm25: undefined as never }));
    expect(ranked.map(candidate => candidate.chunkId)).toEqual(['hu-exam', 'hu-exam-old', 'en-exam', 'hu-fee']);
    await expect(retrieve({ query: 'x', language: 'en' }, MVP_RETRIEVAL, { bm25: deps().bm25! })).rejects.toThrow(/query embedder/);
    await expect(retrieve({ query: 'x', language: 'en' }, { ...MVP_RETRIEVAL, method: 'bm25' }, {})).rejects.toThrow(/BM25 index/);
  });

  it('reranks the top candidates through the reranker hook when the configuration enables it', async () => {
    const texts = new Map(corpus.map(chunk => [chunk.chunkId, chunk.text]));
    const config: RetrievalConfiguration = { ...MVP_RETRIEVAL, reranking: { depth: 2, maxDocumentTokens: 256 } };
    const sent: string[][] = [];
    const { ranked, trace } = await retrieve({ query: 'vizsgaidőszak', language: 'hu' }, config, deps({
      chunkTexts: async idList => new Map(idList.map(id => [id, texts.get(id)!])),
      reranker: {
        async rerank(_query, documents) {
          sent.push([...documents]);
          return { scores: documents.map(text => (text.includes('2025') ? 0.8 : 0.3)), servedBy: 'Fireworks' };
        }
      }
    }));
    expect(sent[0]).toHaveLength(2);
    expect(ranked[0]!.rerankScore).not.toBeNull();
    expect(ranked.slice(2).every(candidate => candidate.rerankScore === null)).toBe(true);
    expect(trace).toMatchObject({ reranked: true, rerankServedBy: 'Fireworks' });
    expect(trace.bestRerankScore).toBe(Math.max(...ranked.slice(0, 2).map(candidate => candidate.rerankScore!)));
    await expect(retrieve({ query: 'x', language: 'hu' }, config, deps())).rejects.toThrow(/reranker/);
  });

  it('falls back to the fused order with the cosine gate when the reranker fails, and records why', async () => {
    const config: RetrievalConfiguration = { ...MVP_RETRIEVAL, reranking: { depth: 2, maxDocumentTokens: 256 } };
    const plain = await retrieve({ query: 'vizsgaidőszak', language: 'hu' }, MVP_RETRIEVAL, deps());
    const { ranked, trace } = await retrieve({ query: 'vizsgaidőszak', language: 'hu' }, config, deps({
      chunkTexts: async idList => new Map(idList.map(id => [id, id])),
      reranker: { rerank: async () => Promise.reject(new Error('rerank endpoint returned 503')) }
    }));
    expect(ranked.map(c => c.chunkId)).toEqual(plain.ranked.map(c => c.chunkId));
    expect(ranked.every(c => c.rerankScore === null)).toBe(true);
    expect(trace).toMatchObject({ reranked: true, bestRerankScore: null, rerankServedBy: null, rerankFallback: 'rerank endpoint returned 503' });
    expect(evidenceGate(trace, { cosine: 0.8, rerank: 0.5 })).toMatchObject({ scale: 'cosine', passed: true });
    expect(plain.trace.rerankFallback).toBeUndefined();
  });

  it('stops at a cancelled request instead of falling back, and passes the signal to the reranker', async () => {
    const config: RetrievalConfiguration = { ...MVP_RETRIEVAL, reranking: { depth: 2, maxDocumentTokens: 256 } };
    const signals: Array<AbortSignal | undefined> = [];
    const controller = new AbortController();
    const reranker = {
      rerank: async (_query: string, documents: readonly string[], options?: { signal?: AbortSignal }) => {
        signals.push(options?.signal);
        controller.abort(Object.assign(new Error('the student left'), { name: 'AbortError' }));
        throw options!.signal!.reason;
      }
    };
    const chunkTexts = async (idList: readonly string[]) => new Map(idList.map(id => [id, id]));
    await expect(retrieve({ query: 'vizsgaidőszak', language: 'hu', signal: controller.signal }, config, deps({ chunkTexts, reranker }))).rejects.toThrow(/the student left/u);
    expect(signals).toEqual([controller.signal]);
    // Cancelled before the reranking: the reranker is not called at all
    const calls = signals.length;
    await expect(retrieve({ query: 'vizsgaidőszak', language: 'hu', signal: controller.signal }, config, deps({ chunkTexts, reranker }))).rejects.toThrow();
    expect(signals).toHaveLength(calls);
  });
});

describe('dense search per language', () => {
  it('searches only the language a request filter names, and keeps the best score of a repeated chunk', async () => {
    const calls: Language[] = [];
    const searcher: DenseSearcher = {
      async search(_vector, { filters }) {
        calls.push(filters.language!);
        return [{ chunkId: 'shared', similarity: filters.language === 'hu' ? 0.5 : 0.7 }];
      }
    };
    const both = await searchDensePerLanguage(searcher, [1], { n: 5, filters: {} });
    expect(both.hits).toEqual([{ chunkId: 'shared', similarity: 0.7 }]);
    expect(both.merged).toBe(1);
    const one = await searchDensePerLanguage(searcher, [1], { n: 5, filters: { language: 'en' } });
    expect(one.perLanguage).toEqual({ en: 1 });
    expect(calls).toEqual(['hu', 'en', 'en']);
  });
});

describe('retrieval with context assembly', () => {
  // The provenance the db package would read for each chunk; the two exam chunks are the language
  // versions of one regulation and share a translation group
  const provenance = (chunkId: string): ContextChunk => {
    const chunk = corpus.find(candidate => candidate.chunkId === chunkId)!;
    return {
      chunkId,
      documentId: chunk.filters.documentVersionId,
      documentVersionId: chunk.filters.documentVersionId,
      title: chunk.language === 'hu' ? 'Tanulmányi és vizsgaszabályzat' : 'Study and examination regulations',
      url: null,
      language: chunk.language,
      headingPath: [],
      sectionNumber: null,
      page: null,
      validFrom: chunk.filters.validFrom,
      validTo: chunk.filters.validTo,
      text: chunk.text,
      tokenCount: 20,
      bodyStart: 0,
      bodyEnd: chunk.text.length,
      translationGroup: chunk.chunkId.endsWith('exam') ? 'tvsz' : null
    };
  };

  it('admits a document whose window has not begun under the upcoming rule of the chat, never an expired one', async () => {
    // hu-exam-old is valid 2025-09-01 to 2026-08-31: upcoming on 2025-06-01, expired on 2026-10-14
    const ask = (date: string, validity?: 'covering' | 'current_or_upcoming') =>
      retrieveContext({ query: 'vizsgaidőszak kezdődik', language: 'hu', filters: { date } }, MVP_RETRIEVAL, deps(), {
        loadChunks: async ids => ids.map(provenance),
        budget: 3000,
        ...(validity && { validity })
      });
    const ids = async (result: ReturnType<typeof ask>) => (await result).context.blocks.map(block => block.chunkId);
    expect(await ids(ask('2025-06-01'))).not.toContain('hu-exam-old');
    expect(await ids(ask('2025-06-01', 'current_or_upcoming'))).toEqual(expect.arrayContaining(['hu-exam', 'hu-exam-old']));
    expect(await ids(ask('2026-10-14', 'current_or_upcoming'))).not.toContain('hu-exam-old');
    const upcoming = await ask('2025-06-01', 'current_or_upcoming');
    expect(upcoming.trace).toMatchObject({ filters: { date: '2025-06-01' }, validity: 'current_or_upcoming' });
    expect((await ask('2025-06-01')).trace.validity).toBeUndefined();
  });

  it('assembles the ranked chunks in the language of the question and keeps the trace for the gate', async () => {
    const loaded: string[][] = [];
    const result = await retrieveContext(
      { query: 'When does the exam period begin?', language: 'en', filters: { date: '2026-10-14' } },
      MVP_RETRIEVAL,
      deps(),
      { loadChunks: async ids => (loaded.push([...ids]), ids.map(provenance)), budget: 3000 }
    );

    expect(loaded[0]).toEqual(result.ranked.map(candidate => candidate.chunkId));
    const ids = result.context.blocks.map(block => block.chunkId);
    expect(ids).toContain('en-exam');
    expect(ids).not.toContain('hu-exam');
    expect(result.context.dropped).toContainEqual(expect.objectContaining({ chunkId: 'hu-exam', reason: 'other_language_version' }));
    expect(result.trace.bestSimilarity).toBeCloseTo(1);
  });
});
