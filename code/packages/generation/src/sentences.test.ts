import { describe, expect, it } from 'vitest';
import type { ChatEvent } from './events.ts';
import { createSentenceBuffer } from './sentences.ts';
import { encodeEvent, readEventStream, toEventStream } from './sse.ts';

describe('sentence buffer', () => {
  it('releases text one complete sentence at a time and the rest at the end', () => {
    const buffer = createSentenceBuffer();
    expect(buffer.push('A vizsga')).toEqual([]);
    expect(buffer.push('időszak december 14-én kezdődik [1]. A pót')).toEqual(['A vizsgaidőszak december 14-én kezdődik [1]. ']);
    expect(buffer.push('vizsga díjköteles [2]')).toEqual([]);
    expect(buffer.flush()).toBe('A pótvizsga díjköteles [2]');
    expect(buffer.flush()).toBe('');
  });

  it('waits at a full stop that may still be part of a number, and splits at line breaks', () => {
    const buffer = createSentenceBuffer();
    expect(buffer.push('The fee is 4.')).toEqual([]);
    expect(buffer.push('5 thousand forints. Next')).toEqual(['The fee is 4.5 thousand forints. ']);
    expect(buffer.push(' line\n- item')).toEqual(['Next line\n']);
    expect(buffer.flush()).toBe('- item');
  });

  it('loses no character, whatever the delta boundaries', () => {
    const text = 'Első mondat. Második mondat?\nHarmadik! Negyedik [3].';
    for (const size of [1, 2, 3, 7]) {
      const buffer = createSentenceBuffer();
      let out = '';
      for (let i = 0; i < text.length; i += size) out += buffer.push(text.slice(i, i + size)).join('');
      out += buffer.flush();
      expect(out).toBe(text);
    }
  });
});

describe('server-sent events', () => {
  async function* events(): AsyncGenerator<ChatEvent> {
    yield { type: 'sources', sources: [] };
    yield { type: 'text-delta', text: 'Szia!\n\nÜres sor után.' };
    yield { type: 'done', messageId: 'm1', provider: 'p', model: 'm', branch: 'document', outcome: 'answer', citations: [1], neptun: false };
  }

  it('names each event by its type and carries its JSON', () => {
    expect(encodeEvent({ type: 'text-delta', text: 'a' })).toBe('event: text-delta\ndata: {"type":"text-delta","text":"a"}\n\n');
  });

  it('round-trips the events through a byte stream, even a blank line inside a text', async () => {
    const received: ChatEvent[] = [];
    for await (const event of readEventStream(toEventStream(events()))) received.push(event);
    const expected: ChatEvent[] = [];
    for await (const event of events()) expected.push(event);
    expect(received).toEqual(expected);
  });

  it('reads an event split across chunks, even inside a multi-byte character', async () => {
    const bytes = new TextEncoder().encode(encodeEvent({ type: 'text-delta', text: 'félév' }));
    // Between the two bytes of the first "é"
    const cut = bytes.indexOf(0xc3) + 1;
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes.slice(0, cut));
        controller.enqueue(bytes.slice(cut));
        controller.close();
      }
    });
    const received: ChatEvent[] = [];
    for await (const event of readEventStream(stream)) received.push(event);
    expect(received).toEqual([{ type: 'text-delta', text: 'félév' }]);
  });

  it('ends the stream with an error event when the generator throws', async () => {
    async function* broken(): AsyncGenerator<ChatEvent> {
      yield { type: 'sources', sources: [] };
      throw new Error('boom');
    }
    const received: ChatEvent[] = [];
    for await (const event of readEventStream(toEventStream(broken()))) received.push(event);
    expect(received.at(-1)).toMatchObject({ type: 'error', code: 'internal' });
  });
});
