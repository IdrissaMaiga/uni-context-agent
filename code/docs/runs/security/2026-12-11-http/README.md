# HTTP security checks of the deployed application, 11 December 2026

Scripted with curl from the development laptop against https://uni-context-agent.iditechs.com, on the
deployed build. No account was signed in; no other user's data was read. The login limit was checked
with an address that does not exist (`rate-limit-check@invalid.example`).

| # | Check | Expected | Observed |
|---|---|---|---|
| 1 | Plain HTTP request | Redirect to HTTPS | 308 to https:// |
| 2 | Response headers of the home page and of a page (/login) | HSTS, no sniffing, no framing; a Content-Security-Policy with a nonce on every page | `Strict-Transport-Security: max-age=31536000`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: same-origin` on both. The home page answers a signed-out visitor with a 307 redirect and no body, so it carries no policy; /login (200) and the not-found page (404) carry `Content-Security-Policy` with `script-src 'self' 'nonce-…' 'strict-dynamic'`, `frame-ancestors 'none'`, `object-src 'none'`, and a fresh nonce per request, together with `Permissions-Policy` |
| 3 | Without a session: GET /api/conversations, /api/conversations/export, /api/profile, /api/account, /api/admin/users, /api/admin/configuration, /api/admin/ratings; POST /api/chat | 401 | 401 on all eight |
| 4 | Forged access cookie: HS256 token with a made-up signature and the admin role; token with `alg: none` | 401 | 401 on /api/admin/users (both) and /api/conversations |
| 5 | Public read-only API: POST, PUT, DELETE, PATCH on /api/v1/documents; GET /api/v1/sources | 405 for writes, 200 for the read | 405 on all four writes, 200 on the read |
| 6 | Login without a CSRF token; with a valid token from a foreign Origin | 403 | 403, 403 |
| 7 | 2 MB body to /api/auth/login | 413 | 413 |
| 8 | Path traversal on the archive route (`..%2F..%2Fetc%2Fpasswd`, `../../.env`) | 404 | 404, 404 |
| 9 | Failed logins with a valid CSRF token, one address | 429 after 10 in a minute | 429 once the minute's count passed 10; a first burst of 12 spread over a minute boundary was all answered 303, because the windows are aligned to the clock minute, so a burst can reach about twice the limit across a boundary |

Open point: the clock-aligned login window lets about 20 attempts through across a minute boundary
(the per-account limit of 20 failed logins an hour still applies).

Correction, 11 December 2026: a first reading of check 2 looked only at the redirect of the home page
and recorded the policy as missing. Read again on a page that renders (`/login`, `/en/login`), the
policy is present; the redirect has no body to protect.
