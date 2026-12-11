import { redirect } from 'next/navigation';

// Adding a source is the "Add source" dialog of the sources page (architecture.md, Section 3.1)
export const dynamic = 'force-dynamic';

export default function AdminNewSourcePage() {
  redirect('/admin/sources?add=link');
}
