'use client';

import './globals.css';

// Shown when the root layout itself fails, so it carries its own document. The language context
// is not available here, so the text stands in both languages.
export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="hu">
      <body>
        <div className="auth-page">
          <main className="auth-card" id="main" tabIndex={-1}>
            <div className="auth-form">
              <h1>Hiba történt</h1>
              <p className="auth-lead">Az oldalt nem sikerült megjeleníteni. Próbáld újra, vagy töltsd be újra az oldalt.</p>
              <p className="auth-lead" lang="en">
                The page could not be shown. Try again, or reload the page.
              </p>
              <p>
                <button type="button" className="button button-primary button-block" onClick={reset}>
                  Újra <span lang="en">/ Try again</span>
                </button>
              </p>
            </div>
          </main>
        </div>
      </body>
    </html>
  );
}
