import type { NextRequest } from 'next/server';
import { listRatings } from '../../../../lib/admin/ratings.ts';
import { ratingRouteDependencies } from '../../../../lib/admin/server.ts';

// GET /api/admin/ratings?rating=&comment=with|without&page=&pageSize=: the stored ratings with their
// comments, questions, answers, outcomes and cited source titles, newest first, without anything
// that names the student (architecture.md, Sections 3.1 and 3.2)
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  return listRatings(request, ratingRouteDependencies());
}
