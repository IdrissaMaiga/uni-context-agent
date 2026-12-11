import type { ReactNode } from 'react';
import { pathWith } from '../lib/admin/format.ts';
import { errorMessage, noticeMessage, type ErrorTable, type NoticeTable } from '../lib/admin/notices.ts';
import { CSRF_FIELD } from '../lib/auth/csrf.ts';
import type { Messages } from '../lib/i18n/messages.ts';
import { AlertIcon, CheckIcon } from './icons.tsx';

// The parts every admin page shares (architecture.md, Section 3.1): the page head with its
// actions, the outcome of the last form post, the empty state that says what to do next, the
// pager, and a form that posts one action to an administrator route.

export function AdminHead({ title, lead, actions }: { title: string; lead?: string; actions?: ReactNode }) {
  return (
    <header className="admin-head">
      <div>
        <h1>{title}</h1>
        {lead && <p className="page-lead">{lead}</p>}
      </div>
      {actions && <div className="admin-actions">{actions}</div>}
    </header>
  );
}

// The notice or error code the redirect of a form post carried; only known codes are shown
export function AdminOutcome({ notice, error, notices, errors }: { notice?: string | undefined; error?: string | undefined; notices: NoticeTable; errors: ErrorTable }) {
  const success = noticeMessage(notice, notices);
  const failure = errorMessage(error, errors);
  return (
    <>
      {success && (
        <p className="alert alert-success" role="status">
          <CheckIcon />
          <span>{success}</span>
        </p>
      )}
      {failure && (
        <p className="alert alert-error" role="alert">
          <AlertIcon />
          <span>{failure}</span>
        </p>
      )}
    </>
  );
}

export function AdminEmpty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="admin-empty">
      <p className="admin-empty-title">{title}</p>
      {children && <div className="admin-empty-text">{children}</div>}
    </div>
  );
}

export function AdminPager({ path, query, page, pageSize, total, tc }: { path: string; query: Record<string, string | undefined>; page: number; pageSize: number; total: number; tc: Messages['admin']['components'] }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (total === 0) return null;
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  return (
    <nav className="admin-pager" aria-label={tc.pagerLabel}>
      <span className="admin-pager-count">
        {tc.pagerRange(from, to, total)}
      </span>
      <span className="admin-pager-links">
        {page > 1 ? (
          <a className="button button-small" href={pathWith(path, { ...query, page: page - 1 })} rel="prev">
            {tc.previous}
          </a>
        ) : (
          <span className="button button-small" aria-disabled="true">
            {tc.previous}
          </span>
        )}
        <span className="admin-pager-page">
          {tc.pageOf(Math.min(page, pages), pages)}
        </span>
        {page < pages ? (
          <a className="button button-small" href={pathWith(path, { ...query, page: page + 1 })} rel="next">
            {tc.next}
          </a>
        ) : (
          <span className="button button-small" aria-disabled="true">
            {tc.next}
          </span>
        )}
      </span>
    </nav>
  );
}

// One button that posts to an administrator route, with the CSRF field, the page to come back to,
// any further fields, and the question asked first when the action is destructive or heavy
export function ActionForm({
  action,
  csrf,
  next,
  label,
  fields = {},
  confirm,
  tone
}: {
  action: string;
  csrf: string;
  next: string;
  label: string;
  fields?: Record<string, string>;
  confirm?: string;
  tone?: 'primary' | 'danger';
}) {
  return (
    <form method="post" action={action} className="inline" {...(confirm && { 'data-confirm': confirm })}>
      <input type="hidden" name={CSRF_FIELD} value={csrf} />
      <input type="hidden" name="next" value={next} />
      {Object.entries(fields).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <button type="submit" className={`button button-small${tone ? ` button-${tone}` : ''}`}>
        {label}
      </button>
    </form>
  );
}

// A long identifier shortened, with the whole value in its title
export function ShortId({ id }: { id: string }) {
  return (
    <code className="admin-id" title={id}>
      {id.slice(0, 8)}
    </code>
  );
}
