# Browser end-to-end tests

Tests that drive a real browser against a running installation of the assistant, from the address in `E2E_BASE_URL`. They use `playwright-core` with the Chrome that is installed on the machine (no browser is downloaded) and Node's own test runner. They are not part of `pnpm test`.

```
E2E_BASE_URL=https://uni-context-agent.iditechs.com pnpm --filter @rag/web e2e
```

In PowerShell: `$env:E2E_BASE_URL = 'https://uni-context-agent.iditechs.com'; pnpm --filter '@rag/web' e2e`.

| Variable | Meaning |
|---|---|
| `E2E_BASE_URL` | Base address of the installation under test (required) |
| `E2E_EMAIL`, `E2E_PASSWORD` | An account of that installation. Without both, the signed-in tests are skipped |
| `E2E_MANUAL_SIGN_IN` | `1` opens the browser window at the sign-in form and waits up to ten minutes for the account holder to sign in by hand; the tests then run in that session and never receive the password |
| `E2E_CHANNEL` | Browser channel of playwright-core, `chrome` by default (`msedge` works as well) |
| `E2E_HEADED` | `1` shows the browser window |

## `public.e2e.ts`: what a visitor without an account reaches (11 tests)

1. The start page and the protected pages (`/chat`, `/profile`, `/admin`) lead to the sign-in form.
2. The interface is served in Hungarian and in English, and the language switch changes it in place and keeps the choice.
3. The sign-in form refuses an empty form, a malformed address, and a wrong password with its notice (an address that cannot exist and a made-up password).
4. The registration form names its required fields and the password length, and sends nothing while they are missing. No account is created.
5. The public context endpoint answers a question with numbered passages and their sources.
6. The public context endpoint refuses a request without a question as a problem document.
7. The documentation of the public interface is published as a page, as `llms.txt` and as an OpenAPI description.
8. An unknown address answers 404 with a page that leads back.
9. The sign-in page is operable by keyboard alone, in reading order, with the focus shown at every stop; the skip link reaches the main region.
10. No signed-out page scrolls sideways on a 360-pixel phone, in either language.
11. axe-core finds no WCAG 2.1 A or AA violation on a signed-out page, at 360 and at 1,440 pixels.

Each run sends one question to the public context endpoint (one query embedding and one reranking call) and one refused sign-in attempt. The sign-in attempts are limited per address, so many runs within a minute make test 3 fail with the notice of the limiter.

## `signed-in.e2e.ts`: the flows of a student (9 tests, skipped without an account or a manual sign-in)

1. Signing in opens the chat with an empty conversation and the question box.
2. A document question is answered with numbered citations, and a citation marks its source in the panel.
3. A source shows the passage the answer used and links to its document.
4. A question outside the sources gets the not-found answer, without a citation.
5. The conversation is kept in the history, the title search finds it, and it opens again after a reload.
6. By keyboard alone: the skip link reaches the main region, and Enter sends a question.
7. On a 360-pixel phone the menu and the sources open as dialogs that Escape closes, and nothing scrolls sideways.
8. axe-core finds no WCAG 2.1 A or AA violation on the chat with its sources or on the profile page.
9. The conversation is deleted after the confirmation and leaves the history.

A run asks three questions (three answers of the generator) in one conversation and deletes that conversation at the end. The password is read from the environment only; no file of the repository holds one.

## `rule-check.ts`: the accessibility report

`pnpm --filter @rag/web e2e:rules <report.json>` writes the axe-core results, the sideways overflow and the keyboard walk of every page state in both languages at 360, 768, 1,024, 1,440 and 1,920 pixels. Without an account it covers the signed-out pages; with one it adds the chat and the profile page, reading only. The records are in `docs/runs/accessibility/`.
