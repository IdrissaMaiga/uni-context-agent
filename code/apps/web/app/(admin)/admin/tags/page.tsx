import { AdminTagForm, AdminTagTable } from '../../../../components/admin-tags.tsx';
import { AdminHead, AdminOutcome } from '../../../../components/admin-ui.tsx';
import type { TagSummary } from '../../../../lib/admin/store.ts';
import { serverI18n } from '../../../../lib/i18n/server.ts';
import { adminContext, first, type Search } from '../data.ts';

// The tag library (architecture.md, Sections 3.1 and 4.1): every tag with its labels, its group and
// what carries it, the jobs by tag, and the form that adds one

export const dynamic = 'force-dynamic';

export default async function AdminTagsPage({ searchParams }: { searchParams: Search }) {
  const params = await searchParams;
  const { store, csrf } = await adminContext();
  const { t } = await serverI18n();
  const ta = t.admin;
  let tags: TagSummary[] | null = null;
  try {
    tags = await store.listTags();
  } catch {
    tags = null;
  }
  return (
    <>
      <AdminHead
        title={ta.tags.title}
        lead={ta.tags.lead}
      />
      <AdminOutcome notice={first(params.notice)} error={first(params.error)} notices={ta.notices} errors={ta.errors} />
      {!tags ? (
        <p className="alert alert-error">{ta.common.dbError}</p>
      ) : (
        <div className="admin-split">
          <section className="card admin-card">
            <header className="admin-card-head">
              <h2>{ta.tags.library}</h2>
            </header>
            <AdminTagTable tags={tags} csrf={csrf} ta={ta} />
          </section>
          <section className="card admin-card admin-form-card">
            <header className="admin-card-head">
              <h2>{ta.tags.addTag}</h2>
            </header>
            <AdminTagForm csrf={csrf} ta={ta} />
          </section>
        </div>
      )}
    </>
  );
}
