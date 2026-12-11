import { redirect } from 'next/navigation';
import { first, type Search } from '../data.ts';

// The former documents list: sources and documents are one list since the sources page of
// architecture.md, Section 3.1 ("Sources as the user sees them"), so an old link lands there with
// its search, status and tag
export const dynamic = 'force-dynamic';

const STATES: Readonly<Record<string, string>> = { active: 'active', pending_review: 'pending_review', excluded: 'excluded', missing: 'missing' };

export default async function AdminDocumentsPage({ searchParams }: { searchParams: Search }) {
  const params = await searchParams;
  const query = new URLSearchParams();
  const q = first(params.q);
  const status = first(params.status);
  const tag = first(params.tag);
  if (q) query.set('q', q);
  if (status && STATES[status]) query.set('state', STATES[status]);
  if (tag) query.set('tag', tag);
  const search = query.toString();
  redirect(`/admin/sources${search ? `?${search}` : ''}`);
}
