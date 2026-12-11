import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';
import type { AccessClaims } from '../auth/tokens.ts';
import { citedTitles, listRatings, type RatingFilter, type RatingStore } from './ratings.ts';

// The ratings of the admin area: administrators only, the filters reach the store, and the answer
// carries nothing that names the student

const admin: AccessClaims = { sub: 'a1', sid: 's1', role: 'administrator' };

function fakeStore() {
  const seen: RatingFilter[] = [];
  const store: RatingStore = {
    async listRatings(filter, paging) {
      seen.push(filter);
      return {
        items: [
          {
            id: 'f1',
            rating: 4,
            comment: 'Clear, but the deadline was missing.',
            ratedAt: new Date('2026-10-26T10:00:00Z'),
            question: 'Mikor van a vizsgajelentkezés?',
            personal: false,
            answer: 'A vizsgajelentkezés december 7-én kezdődik [1].',
            answeredAt: new Date('2026-10-26T09:59:00Z'),
            outcome: 'answer',
            sources: ['Tanulmányi és vizsgaszabályzat']
          }
        ],
        total: 1,
        average: 4,
        ...paging
      };
    }
  };
  return { store, seen };
}

const get = (query: string) => new NextRequest(`http://localhost:3000/api/admin/ratings${query}`);

describe('GET /api/admin/ratings', () => {
  it('lists the ratings with the filters given, and no field that names the student', async () => {
    const { store, seen } = fakeStore();
    const response = await listRatings(get('?rating=4&comment=with&page=2'), { claims: async () => admin, ratings: store });
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(seen).toEqual([{ rating: 4, comment: 'with' }]);
    expect(body).toMatchObject({ total: 1, average: 4, page: 2, pageSize: 25 });
    expect(Object.keys(body.ratings[0]).sort()).toEqual(['answer', 'answeredAt', 'comment', 'id', 'outcome', 'personal', 'question', 'ratedAt', 'rating', 'sources']);
  });

  it('refuses a rating outside 1 to 5, an unknown comment filter, and anyone but an administrator', async () => {
    const { store } = fakeStore();
    expect((await listRatings(get('?rating=6'), { claims: async () => admin, ratings: store })).status).toBe(400);
    expect((await listRatings(get('?comment=maybe'), { claims: async () => admin, ratings: store })).status).toBe(400);
    expect((await listRatings(get(''), { claims: async () => ({ ...admin, role: 'student' }), ratings: store })).status).toBe(403);
    expect((await listRatings(get(''), { claims: async () => null, ratings: store })).status).toBe(401);
  });
});

describe('cited source titles', () => {
  it('reads the titles of the stored copy in citation order, each once', () => {
    expect(citedTitles([{ title: 'A' }, { title: 'B' }, { title: 'A' }, { title: '' }, { nope: 1 }, null])).toEqual(['A', 'B']);
    expect(citedTitles(null)).toEqual([]);
  });
});
