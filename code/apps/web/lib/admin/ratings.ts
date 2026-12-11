import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import type { Db, Prisma } from '@rag/db';
import { problem } from '../http.ts';
import { administrator, attempt, json, type AdminRouteDependencies } from './handlers.ts';
import { firstIssue, MAX_LIST_LIMIT, PAGE_SIZE, queryObject } from './request.ts';
import type { Page, Paging } from './store.ts';

// The ratings of the admin area (architecture.md, Sections 3.1 and 4.2): every stored rating with
// its optional comment, the question and the answer it rates, its date, the outcome of the answer
// (answered, or not found in the sources) and the titles of the sources the answer cited, newest
// first, filtered by the rating and by whether a comment was given. Nothing names the student: no
// account, e-mail address or conversation is read or shown. A personal answer is stored as a stub
// (Section 4.2), and the question that led to it, which is about the student's own record, is not
// shown either. A Feedback row cascades from its message and the message from its conversation, so
// a rating goes when its conversation or the account is deleted.

export const COMMENT_FILTERS = ['with', 'without'] as const;

export const RatingsQuery = z.object({
  rating: z.coerce.number().int().min(1).max(5).optional(),
  comment: z.enum(COMMENT_FILTERS).optional(),
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(MAX_LIST_LIMIT).default(PAGE_SIZE)
});

export interface RatingFilter {
  rating?: number | undefined;
  comment?: (typeof COMMENT_FILTERS)[number] | undefined;
}

export type RatingOutcome = 'answer' | 'not_found';

export interface RatingSummary {
  id: string;
  rating: number;
  comment: string | null;
  ratedAt: Date;
  // The question the answer followed; null for a personal answer (not shown) or when none was stored
  question: string | null;
  personal: boolean;
  // The stored answer text; the placeholder for a personal answer
  answer: string;
  answeredAt: Date;
  outcome: RatingOutcome | null;
  // The titles of the cited sources, in citation order, each once
  sources: string[];
}

export interface RatingsPage extends Page<RatingSummary> {
  // The mean rating of the filtered set, null when it is empty
  average: number | null;
}

export interface RatingStore {
  listRatings(filter: RatingFilter, paging: Paging): Promise<RatingsPage>;
}

export interface RatingRouteDependencies extends Pick<AdminRouteDependencies, 'claims'> {
  ratings: RatingStore;
}

const traceOutcome = (trace: unknown): RatingOutcome | null => {
  const outcome = trace && typeof trace === 'object' && !Array.isArray(trace) ? (trace as { outcome?: unknown }).outcome : undefined;
  return outcome === 'answer' || outcome === 'not_found' ? outcome : null;
};

// The titles of the cited sources of a stored answer (Section 4.2: the denormalised copy)
export function citedTitles(cited: unknown): string[] {
  if (!Array.isArray(cited)) return [];
  const titles: string[] = [];
  for (const entry of cited) {
    const title = entry && typeof entry === 'object' ? (entry as { title?: unknown }).title : undefined;
    if (typeof title === 'string' && title.trim() !== '' && !titles.includes(title)) titles.push(title);
  }
  return titles;
}

// GET /api/admin/ratings?rating=&comment=with|without&page=&pageSize=
export async function listRatings(request: NextRequest, deps: RatingRouteDependencies): Promise<NextResponse> {
  const claims = await administrator(request, deps);
  if (claims instanceof NextResponse) return claims;
  const query = RatingsQuery.safeParse(queryObject(request.nextUrl.searchParams));
  if (!query.success) return problem(400, 'Bad request', firstIssue(query.error));
  const { page, pageSize, ...filter } = query.data;
  return attempt(null, async () => {
    const result = await deps.ratings.listRatings(filter, { page, pageSize });
    return json({ ratings: result.items, total: result.total, average: result.average, page, pageSize });
  });
}

export function prismaRatingStore(db: Db): RatingStore {
  return {
    async listRatings(filter, paging) {
      const where: Prisma.FeedbackWhereInput = {
        ...(filter.rating !== undefined && { rating: filter.rating }),
        ...(filter.comment === 'with' && { comment: { not: null } }),
        ...(filter.comment === 'without' && { comment: null }),
        // Only ratings of answers: an error notice cannot be rated, a rating stored before that rule is left out
        message: { role: 'assistant' }
      };
      const [total, aggregate, rows] = await Promise.all([
        db.feedback.count({ where }),
        db.feedback.aggregate({ where, _avg: { rating: true } }),
        db.feedback.findMany({
          where,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          skip: (paging.page - 1) * paging.pageSize,
          take: paging.pageSize,
          select: {
            id: true,
            rating: true,
            comment: true,
            createdAt: true,
            message: { select: { conversationId: true, text: true, branch: true, trace: true, citedSources: true, createdAt: true } }
          }
        })
      ]);
      // The question of each answer: the newest question of its conversation stored before it
      const items = await Promise.all(
        rows.map(async (row): Promise<RatingSummary> => {
          const personal = row.message.branch === 'personal';
          const question = personal
            ? null
            : await db.message.findFirst({
                where: { conversationId: row.message.conversationId, role: 'user', createdAt: { lte: row.message.createdAt } },
                orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
                select: { text: true }
              });
          return {
            id: row.id,
            rating: row.rating,
            comment: row.comment,
            ratedAt: row.createdAt,
            question: question?.text ?? null,
            personal,
            answer: row.message.text,
            answeredAt: row.message.createdAt,
            outcome: traceOutcome(row.message.trace),
            sources: citedTitles(row.message.citedSources)
          };
        })
      );
      return { items, total, ...paging, average: aggregate._avg.rating ?? null };
    }
  };
}
