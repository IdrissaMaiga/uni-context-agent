import { AdminUsersTable } from '../../../../components/admin-users.tsx';
import { AdminEmpty, AdminHead, AdminOutcome, AdminPager } from '../../../../components/admin-ui.tsx';
import { pathWith } from '../../../../lib/admin/format.ts';
import type { Page } from '../../../../lib/admin/store.ts';
import { prismaUserStore, ROLES, UsersQuery, type UserSummary } from '../../../../lib/admin/users.ts';
import { requireRole } from '../../../../lib/auth/current.ts';
import { db } from '../../../../lib/db.ts';
import { serverI18n } from '../../../../lib/i18n/server.ts';
import { adminContext, first, queryOf, type Search } from '../data.ts';

// The accounts (architecture.md, Sections 3.1 and 9): searchable by e-mail and filtered by role,
// 25 to a page, with a new password, a role change and the removal of each account but one's own

export const dynamic = 'force-dynamic';

export default async function AdminUsersPage({ searchParams }: { searchParams: Search }) {
  const params = await searchParams;
  const claims = await requireRole('administrator', '/admin/users');
  const { csrf } = await adminContext();
  const { t } = await serverI18n();
  const ta = t.admin;
  const tu = ta.users;
  const parsed = UsersQuery.safeParse(queryOf(params, ['q', 'role', 'page']));
  const query = parsed.success ? parsed.data : { q: undefined, role: undefined, page: 1, pageSize: 25 };
  const store = prismaUserStore(db());
  let users: Page<UserSummary> | null = null;
  let administrators = 0;
  try {
    const [page, admins] = await Promise.all([store.listUsers({ q: query.q, role: query.role }, { page: query.page, pageSize: query.pageSize }), store.listUsers({ role: 'administrator' }, { page: 1, pageSize: 1 })]);
    users = page;
    administrators = admins.total;
  } catch {
    users = null;
  }
  const filtered = query.q !== undefined || query.role !== undefined;
  const next = pathWith('/admin/users', { q: query.q, role: query.role, page: query.page > 1 ? query.page : undefined });
  return (
    <>
      <AdminHead title={tu.title} lead={tu.lead} />
      <AdminOutcome notice={first(params.notice)} error={first(params.error)} notices={ta.notices} errors={ta.errors} />
      <form method="get" action="/admin/users" className="admin-filter" role="search">
        <label className="field admin-filter-wide">
          <span className="field-label">{tu.search}</span>
          <input type="search" name="q" defaultValue={query.q ?? ''} placeholder={tu.searchPlaceholder} maxLength={254} />
        </label>
        <label className="field">
          <span className="field-label">{tu.role}</span>
          <select name="role" defaultValue={query.role ?? ''}>
            <option value="">{ta.common.any}</option>
            {ROLES.map(role => (
              <option key={role} value={role}>
                {tu.roleLabels[role] ?? role}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="button">
          {ta.common.apply}
        </button>
        {filtered && (
          <a className="button button-quiet" href="/admin/users">
            {ta.common.clear}
          </a>
        )}
      </form>
      {!users ? (
        <p className="alert alert-error">{ta.common.dbError}</p>
      ) : users.items.length === 0 ? (
        <AdminEmpty title={filtered ? tu.noMatch : tu.noAccount}>{filtered && <a href="/admin/users">{tu.showAll}</a>}</AdminEmpty>
      ) : (
        <section className="card admin-card">
          <p className="note admin-card-note">{tu.count(users.total)}</p>
          <AdminUsersTable users={users.items} selfId={claims.sub} administrators={administrators} csrf={csrf} next={next} ta={ta} />
          <AdminPager path="/admin/users" query={{ q: query.q, role: query.role }} page={users.page} pageSize={users.pageSize} total={users.total} tc={ta.components} />
        </section>
      )}
    </>
  );
}
