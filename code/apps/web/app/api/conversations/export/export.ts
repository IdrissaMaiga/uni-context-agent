import type { NextRequest } from 'next/server';
import { z } from 'zod';
import type { Db } from '@rag/db';
import type { SourceEntry } from '@rag/generation/events';
import type { AccessClaims } from '../../../../lib/auth/tokens.ts';
import { DATABASE_UNAVAILABLE, problem, SESSION_REQUIRED } from '../../../../lib/http.ts';
import type { Locale } from '../../../../lib/i18n/locale.ts';

// GET /api/conversations/export (architecture.md, Sections 3.1, 3.2 and 4.4): the student's own
// conversations as a file, one (`id`) or all of them, as Markdown (`format=md`, the default) or
// JSON (`format=json`), with every question and answer, the sources each answer cited (title,
// section, page, validity, URL and the passage the answer used, from the copy stored with the
// message), the rating and its comment. A personal answer exports the text the page shows: the
// full text while this session holds it, the stored placeholder afterwards (Section 7.5). An error
// notice is marked as one. Another student's conversation is answered as not found. The Markdown
// headings follow the page language. Reads the database through Prisma; the store is injected so
// that the handler and the formats are tested without one.

export const ExportQuerySchema = z.strictObject({
  format: z.enum(['md', 'json']).default('md'),
  id: z.uuid().optional()
});

export type ExportKind = 'question' | 'answer' | 'personal' | 'notice';

export interface ExportSource {
  citation: number;
  title: string;
  headingPath: string[];
  sectionNumber: string | null;
  page: number | null;
  url: string | null;
  validFrom: string | null;
  validTo: string | null;
  documentId: string;
  documentVersionId: string;
  chunkId: string;
  passage: string;
}

export interface ExportMessage {
  id: string;
  role: 'user' | 'assistant';
  kind: ExportKind;
  language: string | null;
  createdAt: string;
  text: string;
  rating: number | null;
  comment: string | null;
  sources: ExportSource[];
}

export interface ExportConversation {
  id: string;
  title: string | null;
  createdAt: string;
  updatedAt: string;
  messages: ExportMessage[];
}

export interface ExportDocument {
  format: 'uni-context-agent/conversations';
  version: 1;
  exportedAt: string;
  conversations: ExportConversation[];
}

// A stored row as the store reads it, before the session texts are applied
export interface StoredExportMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  language: string | null;
  branch: 'document' | 'personal' | null;
  traceKind: string | null;
  createdAt: Date;
  citedSources: SourceEntry[] | null;
  rating: number | null;
  comment: string | null;
}

export interface StoredExportConversation {
  id: string;
  title: string | null;
  createdAt: Date;
  updatedAt: Date;
  messages: StoredExportMessage[];
}

export interface ExportStore {
  // The student's own conversations, newest first; one when id is given (empty when not theirs)
  load(userId: string, id?: string | undefined): Promise<StoredExportConversation[]>;
}

export interface ExportDependencies {
  claims(request: NextRequest): Promise<AccessClaims | null>;
  store: ExportStore;
  // The text of a personal answer while the session holds it
  personalText(sid: string, messageId: string): string | null;
  locale(request: NextRequest): Locale;
  now?: () => Date;
}

const kindOf = (message: StoredExportMessage): ExportKind => {
  if (message.role === 'user') return 'question';
  if (message.traceKind === 'error') return 'notice';
  return message.branch === 'personal' ? 'personal' : 'answer';
};

const sourceOf = (source: SourceEntry): ExportSource => ({
  citation: source.citation,
  title: source.title,
  headingPath: source.headingPath,
  sectionNumber: source.sectionNumber,
  page: source.page,
  url: source.url,
  validFrom: source.validFrom,
  validTo: source.validTo,
  documentId: source.documentId,
  documentVersionId: source.documentVersionId,
  chunkId: source.chunkId,
  passage: source.text
});

export function exportDocument(conversations: readonly StoredExportConversation[], personalText: (messageId: string) => string | null, exportedAt: Date): ExportDocument {
  return {
    format: 'uni-context-agent/conversations',
    version: 1,
    exportedAt: exportedAt.toISOString(),
    conversations: conversations.map(conversation => ({
      id: conversation.id,
      title: conversation.title,
      createdAt: conversation.createdAt.toISOString(),
      updatedAt: conversation.updatedAt.toISOString(),
      messages: conversation.messages.map(message => {
        const kind = kindOf(message);
        return {
          id: message.id,
          role: message.role,
          kind,
          language: message.language,
          createdAt: message.createdAt.toISOString(),
          text: (kind === 'personal' ? personalText(message.id) : null) ?? message.text,
          rating: message.role === 'assistant' ? message.rating : null,
          comment: message.role === 'assistant' ? message.comment : null,
          sources: (message.citedSources ?? []).map(sourceOf)
        };
      })
    }))
  };
}

const EN_LABELS = {
  heading: 'Conversations',
  exported: 'Exported',
  untitled: 'Untitled',
  started: 'Started',
  updated: 'Last message',
  question: 'Question',
  answer: 'Answer',
  personal: 'Answer from your Neptun record',
  notice: 'Error notice',
  sources: 'Sources',
  rating: 'Rating',
  comment: 'Comment',
  page: 'page',
  valid: 'valid',
  to: 'to',
  open: 'open',
  none: 'No conversations.'
};

const LABELS: Record<Locale, typeof EN_LABELS> = {
  en: EN_LABELS,
  hu: {
    heading: 'Beszélgetések',
    exported: 'Exportálva',
    untitled: 'Cím nélkül',
    started: 'Kezdete',
    updated: 'Utolsó üzenet',
    question: 'Kérdés',
    answer: 'Válasz',
    personal: 'Válasz a Neptun-adataidból',
    notice: 'Hibaüzenet',
    sources: 'Források',
    rating: 'Értékelés',
    comment: 'Megjegyzés',
    page: 'oldal',
    valid: 'érvényes ettől:',
    to: ', eddig:',
    open: 'nyitott',
    none: 'Nincs beszélgetés.'
  }
};

// Every message is quoted, so that an answer's own Markdown headings and lists stay inside its
// block and below the export's headings
const quote = (text: string) =>
  text
    .split('\n')
    .map(line => `> ${line}`)
    .join('\n');

const time = (iso: string) => iso.replace('T', ' ').slice(0, 16) + ' UTC';

export function toMarkdown(document: ExportDocument, locale: Locale): string {
  const l = LABELS[locale];
  const out: string[] = [`# ${l.heading}`, '', `${l.exported}: ${time(document.exportedAt)}`, ''];
  if (document.conversations.length === 0) out.push(l.none, '');
  for (const conversation of document.conversations) {
    out.push(`## ${conversation.title ?? l.untitled}`, '', `${l.started}: ${time(conversation.createdAt)}  `, `${l.updated}: ${time(conversation.updatedAt)}`, '');
    for (const message of conversation.messages) {
      const label = message.kind === 'question' ? l.question : message.kind === 'personal' ? l.personal : message.kind === 'notice' ? l.notice : l.answer;
      out.push(`### ${label} (${time(message.createdAt)})`, '', quote(message.text), '');
      if (message.rating !== null) out.push(`${l.rating}: ${message.rating}/5`, '');
      if (message.comment) out.push(`${l.comment}:`, '', quote(message.comment), '');
      if (message.sources.length > 0) {
        out.push(`#### ${l.sources}`, '');
        for (const source of message.sources) {
          const where = [source.headingPath.join(' › '), source.sectionNumber && `§ ${source.sectionNumber}`, source.page !== null && `${l.page} ${source.page}`]
            .filter(Boolean)
            .join(', ');
          const validity = source.validFrom || source.validTo ? `${l.valid} ${source.validFrom ?? l.open}${l.to.startsWith(',') ? '' : ' '}${l.to} ${source.validTo ?? l.open}` : null;
          const title = source.url ? `[${source.title}](${source.page !== null ? `${source.url}#page=${source.page}` : source.url})` : source.title;
          out.push(`${source.citation}. ${title}${where ? `, ${where}` : ''}${validity ? ` (${validity})` : ''}`, '', quote(source.passage).replace(/^/gmu, '   '), '');
        }
      }
    }
  }
  return `${out.join('\n').trimEnd()}\n`;
}

// An ASCII file name with a readable part of the title, and the date of the export
export function fileName(document: ExportDocument, one: boolean, format: 'md' | 'json'): string {
  const date = document.exportedAt.slice(0, 10);
  if (!one) return `conversations-${date}.${format}`;
  const slug = (document.conversations[0]?.title ?? 'conversation')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, '-')
    .replace(/^-+|-+$/gu, '')
    .slice(0, 48)
    .replace(/-+$/u, '');
  return `conversation-${date}${slug ? `-${slug}` : ''}.${format}`;
}

export async function handleExport(request: NextRequest, deps: ExportDependencies): Promise<Response> {
  const claims = await deps.claims(request);
  if (!claims) return problem(401, 'Unauthorised', SESSION_REQUIRED);
  const query = ExportQuerySchema.safeParse(Object.fromEntries(request.nextUrl.searchParams));
  if (!query.success) return problem(400, 'Bad request', 'format is md or json, and id, when given, the UUID of a conversation; nothing else is accepted.');
  const { format, id } = query.data;

  let conversations: StoredExportConversation[];
  try {
    conversations = await deps.store.load(claims.sub, id);
  } catch {
    return problem(503, 'Service unavailable', DATABASE_UNAVAILABLE);
  }
  if (id && conversations.length === 0) return problem(404, 'Not found', 'No such conversation.');

  const document = exportDocument(conversations, messageId => deps.personalText(claims.sid, messageId), (deps.now ?? (() => new Date()))());
  const name = fileName(document, Boolean(id), format);
  const body = format === 'json' ? `${JSON.stringify(document, null, 2)}\n` : toMarkdown(document, deps.locale(request));
  return new Response(body, {
    status: 200,
    headers: {
      'content-type': format === 'json' ? 'application/json; charset=utf-8' : 'text/markdown; charset=utf-8',
      'content-disposition': `attachment; filename="${name}"; filename*=UTF-8''${encodeURIComponent(name)}`,
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff'
    }
  });
}

const asSources = (value: unknown): SourceEntry[] | null => (Array.isArray(value) ? (value as SourceEntry[]) : null);
const traceKind = (trace: unknown): string | null => {
  const kind = typeof trace === 'object' && trace !== null && !Array.isArray(trace) ? (trace as { kind?: unknown }).kind : undefined;
  return typeof kind === 'string' ? kind : null;
};

export function prismaExportStore(db: () => Db): ExportStore {
  return {
    async load(userId, id) {
      const rows = await db().conversation.findMany({
        where: { userId, ...(id && { id }) },
        orderBy: { updatedAt: 'desc' },
        select: {
          id: true,
          title: true,
          createdAt: true,
          updatedAt: true,
          messages: {
            where: { role: { in: ['user', 'assistant'] } },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            select: {
              id: true,
              role: true,
              text: true,
              language: true,
              branch: true,
              trace: true,
              createdAt: true,
              citedSources: true,
              feedback: { orderBy: { createdAt: 'desc' }, take: 1, select: { rating: true, comment: true } }
            }
          }
        }
      });
      return rows.map(row => ({
        id: row.id,
        title: row.title,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
        messages: row.messages.map(message => ({
          id: message.id,
          role: message.role as 'user' | 'assistant',
          text: message.text,
          language: message.language,
          branch: message.branch,
          traceKind: traceKind(message.trace),
          createdAt: message.createdAt,
          citedSources: asSources(message.citedSources),
          rating: message.feedback[0]?.rating ?? null,
          comment: message.feedback[0]?.comment ?? null
        }))
      }));
    }
  };
}
