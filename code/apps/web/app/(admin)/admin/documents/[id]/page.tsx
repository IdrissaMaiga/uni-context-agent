import { redirect } from 'next/navigation';

// A former document page: the same item is a source on its own page (architecture.md, Section 3.1)
export const dynamic = 'force-dynamic';

export default async function AdminDocumentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/admin/sources/${encodeURIComponent(id)}`);
}
