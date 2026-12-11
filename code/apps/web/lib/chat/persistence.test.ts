import { describe, expect, it } from 'vitest';
import { errorNotice, type AnswerRecord, type SourceEntry } from '@rag/generation';
import type { RetrievalTrace } from '@rag/retrieval';
import type { StoredMessage } from './conversations.ts';
import { assistantMessage, historyWindow, isErrorNotice, isPersonal, PERSONAL_PLACEHOLDER, titleOf } from './persistence.ts';

const source: SourceEntry = {
  citation: 2,
  chunkId: '0199d000-0000-7000-8000-000000000c02',
  documentId: 'd1',
  documentVersionId: 'v1',
  title: 'Doc',
  headingPath: [],
  sectionNumber: null,
  page: null,
  url: null,
  validFrom: null,
  validTo: null,
  text: 'text'
};
const trace: RetrievalTrace = {
  method: 'hybrid',
  rrfK: 10,
  candidates: 30,
  filters: { date: '2026-10-14' },
  bm25: [],
  dense: [],
  densePerLanguage: {},
  bestSimilarity: 0.9,
  reranked: false,
  rerankServedBy: null,
  bestRerankScore: null,
  timings: { bm25Ms: 1, denseMs: 2, rerankMs: 0, totalMs: 3 }
};
const record = (overrides: Partial<AnswerRecord> = {}): AnswerRecord => ({
  sessionOnly: false,
  messageId: 'm1',
  language: 'en',
  branch: 'document',
  outcome: 'answer',
  text: 'The exam period starts on 14 December [2].',
  cited: [source],
  invalidCitations: [],
  replaced: null,
  review: false,
  toolsCalled: [],
  gate: { passed: true, scale: 'cosine', score: 0.9, threshold: 0.8 },
  provider: 'p',
  model: 'm',
  errorCode: null,
  retrievalTrace: trace,
  ...overrides
});

let order = 0;
const stored = (role: 'user' | 'assistant', text: string, extra: Partial<StoredMessage> = {}): StoredMessage => ({
  id: `msg-${++order}`,
  conversationId: 'c1',
  role,
  text,
  language: 'hu',
  branch: role === 'assistant' ? 'document' : null,
  toolNames: [],
  trace: role === 'assistant' ? { kind: 'document' } : null,
  citedChunkIds: [],
  citedSources: null,
  createdAt: new Date(order * 1000),
  rating: null,
  comment: null,
  ...extra
});
const personal = (text: string) => stored('assistant', text, { branch: 'personal', trace: { kind: 'personal' }, toolNames: ['get_grades'] });

describe('storage of a not-found answer', () => {
  it('keeps the closest sources it names for the sources panel, without citing them', () => {
    const closest = { ...source, citation: 1, title: 'Closest' };
    const message = assistantMessage(record({ outcome: 'not_found', text: 'The documents available to me do not contain the answer.', cited: [], closest: [closest] }), 'c1');
    expect(message.citedSources).toEqual([closest]);
    expect(message.citedChunkIds).toEqual([]);
  });
});

describe('storage of an answer over a window with a personal turn', () => {
  it('stores it as a stub, like a personal answer, so no Neptun value reaches the database', () => {
    const message = assistantMessage(record({ branch: 'document', sessionOnly: true, text: 'Az Analízis I vizsgád december 14-én van [1].' }), 'c1');
    expect(message.branch).toBe('personal');
    expect(message.text).toBe(PERSONAL_PLACEHOLDER.en);
    expect(JSON.stringify(message.trace)).not.toContain('Analízis');
    expect(assistantMessage(record({ branch: 'document', sessionOnly: false }), 'c1').branch).toBe('document');
  });
});

describe('titleOf', () => {
  it('takes the first question on one line, cut to 80 characters without splitting a character', () => {
    expect(titleOf('  Mikor   kezdődik\na vizsgaidőszak?  ')).toBe('Mikor kezdődik a vizsgaidőszak?');
    const long = 'é'.repeat(79) + '😀' + 'x'.repeat(10);
    expect(titleOf(long)).toBe('é'.repeat(79) + '😀');
    expect(titleOf('a'.repeat(79) + ' b')).toBe('a'.repeat(79));
  });
});

describe('assistantMessage', () => {
  it('keeps the text, the cited sources and the full retrieval trace of a document answer', () => {
    const message = assistantMessage(record(), 'c1');
    expect(message).toMatchObject({
      id: 'm1',
      conversationId: 'c1',
      role: 'assistant',
      text: 'The exam period starts on 14 December [2].',
      language: 'en',
      branch: 'document',
      toolNames: [],
      citedChunkIds: [source.chunkId],
      citedSources: [source]
    });
    expect(message.trace).toEqual({
      kind: 'document',
      model: 'm',
      provider: 'p',
      toolNames: [],
      outcome: 'answer',
      gate: { passed: true, scale: 'cosine', score: 0.9, threshold: 0.8 },
      errorCode: null,
      replaced: null,
      review: false,
      invalidCitations: [],
      retrieval: trace
    });
  });

  it('persists a personal answer as a stub in the language of the answer, with identifiers and codes only', () => {
    const personalRecord = record({ language: 'hu', branch: 'personal', text: '42 kredited van [Neptun].', toolsCalled: ['get_grades'], retrievalTrace: null });
    const message = assistantMessage(personalRecord, 'c1');
    expect(message.text).toBe(PERSONAL_PLACEHOLDER.hu);
    expect(message.branch).toBe('personal');
    expect(message.trace).toEqual({ kind: 'personal', model: 'm', provider: 'p', toolNames: ['get_grades'], outcome: 'answer', gate: { passed: true, scale: 'cosine' }, errorCode: null });
    expect(JSON.stringify(message)).not.toContain('42 kredited');
    expect(assistantMessage(record({ language: 'en', branch: 'personal', text: 'You have 42 credits [Neptun].' }), 'c1').text).toBe(PERSONAL_PLACEHOLDER.en);
  });

  it('stores an error with the notice the student saw and the error code, without sources', () => {
    const message = assistantMessage(record({ language: 'hu', outcome: 'error', text: null, cited: [], errorCode: 'payload_refused', gate: null, retrievalTrace: null }), 'c1');
    expect(message).toMatchObject({ text: errorNotice('payload_refused', 'hu'), branch: 'document', citedChunkIds: [], citedSources: null });
    expect(message.trace).toEqual({ kind: 'error', model: 'm', provider: 'p', toolNames: [], outcome: 'error', gate: null, errorCode: 'payload_refused' });
  });
});

describe('historyWindow', () => {
  it('pairs each question with the answer that followed it and takes the last six completed turns', () => {
    const messages: StoredMessage[] = [];
    for (let n = 1; n <= 8; n += 1) messages.push(stored('user', `q${n}`), stored('assistant', `a${n}`));
    expect(historyWindow(messages, () => null)).toEqual([3, 4, 5, 6, 7, 8].map(n => ({ question: `q${n}`, answer: `a${n}` })));
  });

  it('takes a personal answer from the session store, or the placeholder once it is gone, and leaves out failed and unanswered turns', () => {
    const kept = personal(PERSONAL_PLACEHOLDER.hu);
    const lost = personal(PERSONAL_PLACEHOLDER.hu);
    const messages: StoredMessage[] = [
      stored('user', 'q1'),
      kept,
      stored('user', 'q2'),
      stored('assistant', errorNotice('generator_unavailable', 'hu'), { trace: { kind: 'error', errorCode: 'generator_unavailable' } }),
      stored('user', 'q3'),
      stored('user', 'q4'),
      lost,
      stored('user', 'q5')
    ];
    expect(isPersonal(kept)).toBe(true);
    expect(isErrorNotice(messages[3]!)).toBe(true);
    expect(historyWindow(messages, id => (id === kept.id ? '42 kredited van [Neptun].' : null))).toEqual([
      { question: 'q1', answer: '42 kredited van [Neptun].', personal: true },
      { question: 'q4', answer: PERSONAL_PLACEHOLDER.hu, personal: true }
    ]);
    expect(historyWindow([], () => null)).toEqual([]);
  });

  it('carries the cited chunks of an answer with its turn, for the continuity rule of a follow-up', () => {
    const messages: StoredMessage[] = [stored('user', 'q1'), stored('assistant', 'a1 [1].', { citedChunkIds: ['chunk-7'] }), stored('user', 'q2'), stored('assistant', 'a2')];
    expect(historyWindow(messages, () => null)).toEqual([
      { question: 'q1', answer: 'a1 [1].', citedChunkIds: ['chunk-7'] },
      { question: 'q2', answer: 'a2' }
    ]);
  });
});
