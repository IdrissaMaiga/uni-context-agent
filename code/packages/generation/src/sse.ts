import type { ChatEvent } from './events.ts';

// The answer stream as server-sent events (architecture.md, Section 7.6): one event per message,
// named by its type, with the JSON of the event as its data. Nothing is buffered beyond one event.

export function encodeEvent(event: ChatEvent): string {
  return `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
}

export function toEventStream(events: AsyncIterable<ChatEvent>): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  const iterator = events[Symbol.asyncIterator]();
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { value, done } = await iterator.next();
        if (done) controller.close();
        else controller.enqueue(encoder.encode(encodeEvent(value)));
      } catch {
        controller.enqueue(encoder.encode(encodeEvent({ type: 'error', code: 'internal', message: 'Something went wrong while the answer was prepared.' })));
        controller.close();
      }
    },
    // The browser went away: stop the generator, and with it the model call
    async cancel() {
      await iterator.return?.(undefined);
    }
  });
}

// Reads the events of a server-sent event stream; the chat client and the tests use it
export async function* readEventStream(stream: ReadableStream<Uint8Array>): AsyncGenerator<ChatEvent> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    // A multi-byte character split across chunks is held back until its last byte arrives
    buffer += value ? decoder.decode(value, { stream: true }) : decoder.decode();
    let end: number;
    while ((end = buffer.indexOf('\n\n')) !== -1) {
      const block = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      const data = block
        .split('\n')
        .filter(line => line.startsWith('data:'))
        .map(line => line.slice(5).trimStart())
        .join('\n');
      if (data) yield JSON.parse(data) as ChatEvent;
    }
    if (done) return;
  }
}
