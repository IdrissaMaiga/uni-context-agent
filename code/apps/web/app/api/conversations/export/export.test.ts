import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';
import type { SourceEntry } from '@rag/generation/events';
import type { AccessClaims } from '../../../../lib/auth/tokens.ts';
import { fileName, handleExport, type ExportDocument, type ExportStore, type StoredExportConversation } from './export.ts';

// GET /api/conversations/export (architecture.md, Sections 3.1 and 4.4): one or all conversations,
// Markdown or JSON, with the sources of each answer

const CLAIMS = { sub: 'user-1', sid: 'sid-1', role: 'student' } as AccessClaims;
const C1 = '0192a7c4-0000-7000-8000-0000000000c1';
const C2 = '0192a7c4-0000-7000-8000-0000000000c2';
const AT = new Date('2026-10-19T10:00:00.000Z');

const source: SourceEntry = {
  citation: 1,
  chunkId: 'chunk-1',
  documentId: 'doc-1',
  documentVersionId: 'ver-1',
  title: 'Tanulmányi és vizsgaszabályzat',
  headingPath: ['II. fejezet'],
  sectionNumber: '48',
  page: 12,
  url: 'https://uni.test/tvsz.pdf',
  validFrom: '2026-09-01',
  validTo: null,
  text: 'A vizsgára a vizsganap előtt legalább 24 órával lehet jelentkezni.'
};

const conversations: StoredExportConversation[] = [
  {
    id: C1,
    title: 'Vizsgajelentkezés',
    createdAt: AT,
    updatedAt: AT,
    messages: [
      { id: 'q1', role: 'user', text: 'Meddig lehet vizsgára jelentkezni?', language: 'hu', branch: null, traceKind: null, createdAt: AT, citedSources: null, rating: null, comment: null },
      { id: 'a1', role: 'assistant', text: 'Legalább 24 órával előtte [1].', language: 'hu', branch: 'document', traceKind: 'document', createdAt: AT, citedSources: [source], rating: 4, comment: 'Helpful.' },
      { id: 'q2', role: 'user', text: 'Which exams am I registered for?', language: 'en', branch: null, traceKind: null, createdAt: AT, citedSources: null, rating: null, comment: null },
      { id: 'a2', role: 'assistant', text: 'Placeholder of a personal answer.', language: 'en', branch: 'personal', traceKind: 'personal', createdAt: AT, citedSources: [], rating: null, comment: null },
      { id: 'q3', role: 'user', text: 'And now?', language: 'en', branch: null, traceKind: null, createdAt: AT, citedSources: null, rating: null, comment: null },
      { id: 'a3', role: 'assistant', text: 'The generator is not available.', language: 'en', branch: 'document', traceKind: 'error', createdAt: AT, citedSources: null, rating: null, comment: null }
    ]
  },
  { id: C2, title: null, createdAt: AT, updatedAt: AT, messages: [] }
];

const store: ExportStore = {
  async load(userId, id) {
    if (userId !== CLAIMS.sub) return [];
    return id ? conversations.filter(conversation => conversation.id === id) : conversations;
  }
};

const get = (query: string) => new NextRequest(`http://localhost/api/conversations/export${query}`);

const deps = (locale: 'hu' | 'en' = 'en', claims: AccessClaims | null = CLAIMS) => ({
  claims: async () => claims,
  store,
  personalText: (sid: string, messageId: string) => (sid === 'sid-1' && messageId === 'a2' ? 'You are registered for Analysis I on 12 December.' : null),
  locale: () => locale,
  now: () => AT
});

describe('conversation export', () => {
  it('exports one conversation as JSON with kinds, ratings, comments and the passages of the sources', async () => {
    const response = await handleExport(get(`?format=json&id=${C1}`), deps());
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('application/json');
    expect(response.headers.get('content-disposition')).toBe(
      `attachment; filename="conversation-2026-10-19-vizsgajelentkezes.json"; filename*=UTF-8''conversation-2026-10-19-vizsgajelentkezes.json`
    );
    const body = (await response.json()) as ExportDocument;
    expect(body.format).toBe('uni-context-agent/conversations');
    expect(body.conversations).toHaveLength(1);
    const messages = body.conversations[0]!.messages;
    expect(messages.map(message => message.kind)).toEqual(['question', 'answer', 'question', 'personal', 'question', 'notice']);
    expect(messages[1]).toMatchObject({ rating: 4, comment: 'Helpful.', language: 'hu' });
    expect(messages[1]!.sources[0]).toMatchObject({ citation: 1, page: 12, sectionNumber: '48', passage: source.text, chunkId: 'chunk-1' });
    // The personal answer as the page shows it while the session holds it
    expect(messages[3]!.text).toBe('You are registered for Analysis I on 12 December.');
  });

  it('exports every conversation as Markdown with headings in the page language', async () => {
    const response = await handleExport(get('?format=md'), deps('hu'));
    expect(response.headers.get('content-type')).toContain('text/markdown');
    expect(response.headers.get('content-disposition')).toContain('conversations-2026-10-19.md');
    const text = await response.text();
    expect(text).toContain('# Beszélgetések');
    expect(text).toContain('## Vizsgajelentkezés');
    expect(text).toContain('## Cím nélkül');
    expect(text).toContain('> Meddig lehet vizsgára jelentkezni?');
    expect(text).toContain('Értékelés: 4/5');
    expect(text).toContain('1. [Tanulmányi és vizsgaszabályzat](https://uni.test/tvsz.pdf#page=12), II. fejezet, § 48, oldal 12');
    expect(text).toContain('   > A vizsgára a vizsganap előtt legalább 24 órával lehet jelentkezni.');
    expect(text).toContain('### Hibaüzenet');
  });

  it('defaults to Markdown, answers another conversation as not found and refuses unknown parameters', async () => {
    expect((await handleExport(get(''), deps())).headers.get('content-type')).toContain('text/markdown');
    expect((await handleExport(get('?id=0192a7c4-0000-7000-8000-0000000000ff'), deps())).status).toBe(404);
    expect((await handleExport(get('?format=pdf'), deps())).status).toBe(400);
    expect((await handleExport(get('?id=nope'), deps())).status).toBe(400);
    expect((await handleExport(get('?format=md&extra=1'), deps())).status).toBe(400);
    expect((await handleExport(get(''), deps('en', null))).status).toBe(401);
  });

  it('names files with an ASCII slug of the title', () => {
    const document = { exportedAt: '2026-10-19T10:00:00.000Z', conversations: [{ title: 'Mikor kezdődik a vizsgaidőszak?' }] } as ExportDocument;
    expect(fileName(document, true, 'md')).toBe('conversation-2026-10-19-mikor-kezdodik-a-vizsgaidoszak.md');
    expect(fileName(document, false, 'json')).toBe('conversations-2026-10-19.json');
  });
});
