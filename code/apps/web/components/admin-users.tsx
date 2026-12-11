import { formatTime } from '../lib/admin/format.ts';
import type { UserSummary } from '../lib/admin/users.ts';
import { CSRF_FIELD } from '../lib/auth/csrf.ts';
import type { Messages } from '../lib/i18n/messages.ts';
import { ActionForm } from './admin-ui.tsx';
import { Badge } from './badge.tsx';

// The accounts of the admin area (architecture.md, Sections 3.1 and 9): e-mail, role, creation,
// last sign-in and a yes or no for a kept Neptun link, with the actions: a new password typed twice,
// the role, and the removal, each asking first. The administrator's own account has no action here,
// and nothing of an account's conversations, ratings or Neptun data is shown.

type AdminT = Messages['admin'];

function PasswordReset({ user, csrf, next, ta }: { user: UserSummary; csrf: string; next: string; ta: AdminT }) {
  const tu = ta.users;
  return (
    <details className="admin-details user-reset">
      <summary>{tu.resetPassword}</summary>
      <form method="post" action={`/api/admin/users/${user.id}/password`} className="form user-reset-form" data-confirm={tu.resetConfirm(user.email)}>
        <input type="hidden" name={CSRF_FIELD} value={csrf} />
        <input type="hidden" name="next" value={next} />
        <label className="field">
          <span className="field-label">{tu.newPassword}</span>
          <input type="password" name="password" autoComplete="new-password" minLength={12} maxLength={256} required />
        </label>
        <label className="field">
          <span className="field-label">{tu.newPasswordAgain}</span>
          <input type="password" name="confirmPassword" autoComplete="new-password" minLength={12} maxLength={256} required />
        </label>
        <p className="field-hint">{tu.passwordHint}</p>
        <button type="submit" className="button button-small button-primary">
          {tu.setPassword}
        </button>
      </form>
    </details>
  );
}

export function AdminUsersTable({ users, selfId, administrators, csrf, next, ta }: { users: readonly UserSummary[]; selfId: string; administrators: number; csrf: string; next: string; ta: AdminT }) {
  const tu = ta.users;
  const cols = tu.columns;
  return (
    <div className="admin-table-wrap">
      <table className="admin-table admin-table-cards users-table">
        <caption className="admin-visually-hidden">{tu.title}</caption>
        <thead>
          <tr>
            <th>{cols.email}</th>
            <th>{cols.role}</th>
            <th>{cols.created}</th>
            <th>{cols.lastSignIn}</th>
            <th>{cols.neptun}</th>
            <th>{cols.actions}</th>
          </tr>
        </thead>
        <tbody>
          {users.map(user => {
            const self = user.id === selfId;
            const lastAdministrator = user.role === 'administrator' && administrators <= 1;
            return (
              <tr key={user.id}>
                <td data-label={cols.email} className="cell-wrap cell-title">
                  <span className="cell-strong">{user.email}</span>
                  {self && <span className="cell-sub">{tu.you}</span>}
                </td>
                <td data-label={cols.role}>
                  <Badge tone={user.role === 'administrator' ? 'accent' : 'info'}>{tu.roleLabels[user.role] ?? user.role}</Badge>
                  {lastAdministrator && <span className="cell-sub">{tu.lastAdministrator}</span>}
                </td>
                <td data-label={cols.created} className="cell-when">
                  {formatTime(user.createdAt).slice(0, 16)}
                </td>
                <td data-label={cols.lastSignIn} className="cell-when">
                  {user.lastSignInAt ? formatTime(user.lastSignInAt).slice(0, 16) : <span className="note">{ta.common.never}</span>}
                </td>
                <td data-label={cols.neptun}>{user.neptunKept ? tu.yes : tu.no}</td>
                <td data-label={cols.actions} className="cell-wrap">
                  {self ? (
                    <span className="note">{tu.ownAccountHint}</span>
                  ) : (
                    <div className="user-actions">
                      <PasswordReset user={user} csrf={csrf} next={next} ta={ta} />
                      <span className="admin-row-actions">
                        {user.role === 'student' ? (
                          <ActionForm action={`/api/admin/users/${user.id}`} csrf={csrf} next={next} label={tu.makeAdministrator} fields={{ role: 'administrator' }} confirm={tu.makeAdministratorConfirm(user.email)} />
                        ) : (
                          !lastAdministrator && <ActionForm action={`/api/admin/users/${user.id}`} csrf={csrf} next={next} label={tu.makeStudent} fields={{ role: 'student' }} confirm={tu.makeStudentConfirm(user.email)} />
                        )}
                        {!lastAdministrator && <ActionForm action={`/api/admin/users/${user.id}/delete`} csrf={csrf} next={next} label={tu.remove} tone="danger" confirm={tu.removeConfirm(user.email)} />}
                      </span>
                    </div>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
