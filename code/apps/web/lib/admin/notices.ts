// The outcomes a form post of the admin pages comes back with, as `?notice=` or `?error=` codes in
// the redirect (architecture.md, Section 3.1). A page shows the message of a known code only, so
// nothing from the query string is ever reflected. The notice and error tables come from the i18n
// messages at `t.admin.notices` and `t.admin.errors`.

export type NoticeTable = Record<string, string>;
export type ErrorTable = Record<string, string>;

// The notice and error codes: the handler routes use the types for the codes they return, the page
// shows the message of a known code by looking it up in the i18n table
export type NoticeCode = string;
export type ErrorCode = string;

export function noticeMessage(code: string | undefined, notices: NoticeTable): string | null {
  return code !== undefined && Object.hasOwn(notices, code) ? notices[code] ?? null : null;
}

export function errorMessage(code: string | undefined, errors: ErrorTable): string | null {
  return code !== undefined && Object.hasOwn(errors, code) ? errors[code] ?? null : null;
}
