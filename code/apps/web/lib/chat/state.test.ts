import { describe, expect, it } from 'vitest';
import type { ChatEvent, SourceEntry } from '@rag/generation/events';
import type { ConversationMessage } from './shapes.ts';
import { applyEvent, failTurn, newTurn, NO_STORED_ANSWER, rateTurn, turnsFromStored, type ChatTurn } from './state.ts';

const source = (citation: number): SourceEntry => ({
  citation,
  chunkId: `c${citation}`,
  documentId: `d${citation}`,
  documentVersionId: `v${citation}`,
  title: `Document ${citation}`,
  headingPath: [],
  sectionNumber: null,
  page: null,
  url: null,
  validFrom: null,
  validTo: null,
  text: 'text'
});

const run = (events: ChatEvent[], turn: ChatTurn = newTurn('t1', 'q')) => events.reduce(applyEvent, turn);

const message = (id: string, role: 'user' | 'assistant', text: string, extra: Partial<ConversationMessage> = {}): ConversationMessage => ({
  id,
  role,
  text,
  language: 'hu',
  branch: role === 'assistant' ? 'document' : null,
  citedSources: null,
  createdAt: '2026-10-14T10:00:00.000Z',
  rating: null,
  comment: null,
  stub: false,
  notice: false,
  ...extra
});

describe('chat state', () => {
  it('fills the sources first, appends text, and narrows the sources to the cited ones when done, naming the stored message', () => {
    const turn = run([
      { type: 'sources', sources: [source(1), source(2), source(3)] },
      { type: 'text-delta', text: 'A díj 4000 Ft [3]. ' },
      { type: 'text-delta', text: 'Részletek [1].' },
      { type: 'done', messageId: 'm', provider: 'p', model: 'm', branch: 'document', outcome: 'answer', citations: [3, 1], neptun: false }
    ]);
    expect(turn).toMatchObject({ status: 'done', answer: 'A díj 4000 Ft [3]. Részletek [1].', citations: [3, 1], replaced: null, messageId: 'm', rating: null, stub: false });
    expect(turn.sources.map(s => s.citation)).toEqual([1, 3]);
    expect(newTurn('t', 'q').messageId).toBeNull();
  });

  it('displays an answer that failed the post-check as the not-found answer', () => {
    const turn = run([
      { type: 'sources', sources: [source(1)] },
      { type: 'text-delta', text: 'A vizsgadíj 12 000 Ft.' },
      {
        type: 'done',
        messageId: 'm',
        provider: 'p',
        model: 'm',
        branch: 'document',
        outcome: 'not_found',
        citations: [],
        neptun: false,
        replace: { text: 'A rendelkezésemre álló dokumentumok nem tartalmazzák a választ erre a kérdésre.', reason: 'ungrounded' }
      }
    ]);
    expect(turn.answer).toBe('A rendelkezésemre álló dokumentumok nem tartalmazzák a választ erre a kérdésre.');
    expect(turn.replaced).toBe('ungrounded');
    expect(turn.sources).toEqual([]);
  });

  it('tracks each tool call from running to its result, and the Neptun provenance', () => {
    const turn = run([
      { type: 'sources', sources: [] },
      { type: 'tool-status', tool: 'get_grades', status: 'running' },
      { type: 'tool-status', tool: 'get_grades', status: 'done', rows: 15 },
      { type: 'tool-status', tool: 'get_exams', status: 'running' },
      { type: 'tool-status', tool: 'get_exams', status: 'failed' },
      { type: 'text-delta', text: '42 kredited van [Neptun].' },
      { type: 'done', messageId: 'm', provider: 'p', model: 'm', branch: 'personal', outcome: 'answer', citations: [], neptun: true }
    ]);
    expect(turn.tools).toEqual([
      { tool: 'get_grades', status: 'done', rows: 15 },
      { tool: 'get_exams', status: 'failed' }
    ]);
    expect(turn.neptun).toBe(true);
  });

  it('replaces partial text with the notice on an error, and a refused request ends the exchange', () => {
    const failed = run([
      { type: 'text-delta', text: 'Half an ans' },
      { type: 'error', code: 'generator_unavailable', message: 'The answering model is not available at the moment.' }
    ]);
    expect(failed).toMatchObject({ status: 'error', answer: '', error: 'The answering model is not available at the moment.', messageId: null });
    expect(failTurn(newTurn('t3', 'q3'), 'Generator not configured')).toMatchObject({ status: 'error', error: 'Generator not configured' });
  });

  it('records the rating the server accepted', () => {
    const done = run([{ type: 'text-delta', text: 'a' }, { type: 'done', messageId: 'm', provider: 'p', model: 'm', branch: 'document', outcome: 'answer', citations: [], neptun: false }]);
    expect(rateTurn(done, 4)).toMatchObject({ messageId: 'm', rating: 4 });
    expect(rateTurn(rateTurn(done, 4), 2).rating).toBe(2);
    expect(rateTurn(rateTurn(done, 4, 'Clear.'), 2)).toMatchObject({ rating: 2, comment: 'Clear.' });
    expect(rateTurn(rateTurn(done, 4, 'Clear.'), 4, null).comment).toBeNull();
  });

  it('shows the closest sources of a not-found answer in the panel', () => {
    const closest = [source(1)];
    const done = run([
      { type: 'sources', sources: [] },
      { type: 'text-delta', text: 'The documents available to me do not contain the answer.' },
      { type: 'done', messageId: 'm', provider: null, model: null, branch: 'document', outcome: 'not_found', citations: [], neptun: false, closest }
    ]);
    expect(done.sources).toEqual(closest);
  });

  it('brings back a stored error notice as a failed exchange, and the stored comment of an answer', () => {
    const turns = turnsFromStored([
      message('u1', 'user', 'q1'),
      message('a1', 'assistant', 'Hiba történt.', { notice: true }),
      message('u2', 'user', 'q2'),
      message('a2', 'assistant', 'a2 [1]', { citedSources: [source(1)], rating: 2, comment: 'Too short.' })
    ]);
    expect(turns[0]).toMatchObject({ status: 'error', error: 'Hiba történt.', messageId: 'a1', sources: [] });
    expect(turns[1]).toMatchObject({ status: 'done', rating: 2, comment: 'Too short.' });
  });

  it('turns stored messages into exchanges with their sources, ratings and placeholders', () => {
    const turns = turnsFromStored([
      message('u1', 'user', 'q1'),
      message('a1', 'assistant', 'a1 [2]', { citedSources: [source(2)], rating: 5 }),
      message('u2', 'user', 'q2'),
      message('a2', 'assistant', 'Ez a válasz a saját Neptun-adataidból készült.', { branch: 'personal', stub: true }),
      message('u3', 'user', 'q3 (no answer stored)'),
      message('u4', 'user', 'q4'),
      message('a4', 'assistant', 'a4'),
      message('u5', 'user', 'q5 (still open)')
    ]);
    expect(turns.map(turn => [turn.id, turn.status, turn.question, turn.answer, turn.messageId, turn.rating, turn.stub, turn.neptun])).toEqual([
      ['u1', 'done', 'q1', 'a1 [2]', 'a1', 5, false, false],
      ['u2', 'done', 'q2', 'Ez a válasz a saját Neptun-adataidból készült.', 'a2', null, true, true],
      ['u3', 'error', 'q3 (no answer stored)', '', null, null, false, false],
      ['u4', 'done', 'q4', 'a4', 'a4', null, false, false],
      ['u5', 'error', 'q5 (still open)', '', null, null, false, false]
    ]);
    expect(turns[0]!.sources).toEqual([source(2)]);
    expect(turns[0]!.citations).toEqual([2]);
    expect(turns[2]!.error).toBe(NO_STORED_ANSWER);
    expect(turnsFromStored([])).toEqual([]);
  });
});
