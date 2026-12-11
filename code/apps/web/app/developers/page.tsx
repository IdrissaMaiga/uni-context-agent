import type { Metadata } from 'next';
import { DEFAULT_PROGRAMME_CODE, DEFAULT_PUBLIC_BUDGET, MAX_PUBLIC_BUDGET, MAX_QUESTION_LENGTH, PROBLEM_TYPES, readProjectEnv, type ProblemType } from '@rag/shared';
import { Brand, PRODUCT_NAME } from '../../components/brand.tsx';
import { LanguageSwitch } from '../../components/language-switch.tsx';
import { ThemeSwitch } from '../../components/theme-switch.tsx';
import { currentClaims } from '../../lib/auth/current.ts';
import { serverI18n } from '../../lib/i18n/server.ts';
import { loadPublicConfig } from '../../lib/public/config.ts';
import './developers.css';

// The public API page (architecture.md, Section 6.6): how an AI model or a developer calls the
// API, without a login. It names the base URL, shows the context request with curl, the MCP
// endpoint to add to a client, the discovery resources (the source catalogue among them), the
// limits and the problem types, whose
// stable type URIs point to the anchors of this page. The text follows the page language; the
// parameter names, values and header fields are the API's own and stay as they are.

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await serverI18n();
  return { title: `${t.developers.title}: ${PRODUCT_NAME}` };
}
export const dynamic = 'force-dynamic';

function Code({ children }: { children: string }) {
  return (
    <pre className="dev-code">
      <code>{children}</code>
    </pre>
  );
}

export default async function DevelopersPage() {
  const { t } = await serverI18n();
  const d = t.developers;
  // A signed-in visitor goes back to the chat from the logo and is not offered the login
  const signedIn = (await currentClaims()) !== null;
  const { baseUrl, perIp, dailyModelCalls } = loadPublicConfig(readProjectEnv());
  const question = encodeURIComponent('Meddig lehet vizsgára jelentkezni?');
  const limits = perIp.map(window => d.window(window.limit, d.windowNames[window.name] ?? window.name)).join(d.and2);
  const mcpConfig = JSON.stringify({ mcpServers: { 'uni-context-agent': { type: 'http', url: `${baseUrl}/api/mcp` } } }, null, 2);

  return (
    <div className="dev-page">
      <header className="dev-top">
        <a href={signedIn ? '/chat' : '/login'} className="dev-brand">
          <Brand size="small" />
        </a>
        <nav className="dev-top-links" aria-label={d.nav}>
          <a href="/llms.txt">llms.txt</a>
          <a href="/openapi.json">openapi.json</a>
          {!signedIn && <a href="/login">{d.logIn}</a>}
          <LanguageSwitch />
          <ThemeSwitch />
        </nav>
      </header>

      <main className="dev-main" id="main" tabIndex={-1}>
        <section className="dev-hero">
          <p className="dev-eyebrow">{d.eyebrow}</p>
          <h1>{d.heading}</h1>
          <p className="dev-lead">{d.lead}</p>
          <div className="dev-base">
            <span className="dev-base-label">{d.baseUrl}</span>
            <code>{baseUrl}</code>
          </div>
        </section>

        <section className="dev-card" aria-labelledby="dev-context">
          <h2 id="dev-context">{d.contextTitle}</h2>
          <p>
            <code>GET /api/v1/context?q=…</code> {d.contextText}
          </p>
          <Code>{`curl "${baseUrl}/api/v1/context?q=${question}"`}</Code>
          <p>{d.markdownIntro}</p>
          <Code>{`curl -H "Accept: text/markdown" "${baseUrl}/api/v1/context?q=${encodeURIComponent('When does the exam period start?')}&lang=en"`}</Code>
          <table className="dev-table">
            <thead>
              <tr>
                <th scope="col">{d.parameter}</th>
                <th scope="col">{d.meaning}</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td><code>q</code></td>
                <td>{d.params.q(MAX_QUESTION_LENGTH)}</td>
              </tr>
              <tr>
                <td><code>lang</code></td>
                <td>
                  <code>hu</code> {d.params.or} <code>en</code>, {d.params.lang}
                </td>
              </tr>
              <tr>
                <td><code>programme</code></td>
                <td>{d.params.programme(DEFAULT_PROGRAMME_CODE)}</td>
              </tr>
              <tr>
                <td><code>type</code></td>
                <td>{d.params.type}</td>
              </tr>
              <tr>
                <td><code>tags</code></td>
                <td>
                  {d.params.tags} <a href="/api/v1/tags">/api/v1/tags</a>).
                </td>
              </tr>
              <tr>
                <td><code>date</code></td>
                <td>{d.params.date}</td>
              </tr>
              <tr>
                <td><code>budget</code></td>
                <td>{d.params.budget(DEFAULT_PUBLIC_BUDGET, MAX_PUBLIC_BUDGET)}</td>
              </tr>
              <tr>
                <td><code>format</code></td>
                <td>
                  <code>json</code> {d.params.formatDefault} <code>markdown</code>.
                </td>
              </tr>
            </tbody>
          </table>
        </section>

        <section className="dev-card" aria-labelledby="dev-mcp">
          <h2 id="dev-mcp">{d.mcpTitle}</h2>
          <p>
            {d.mcpText} <code>search_university_documents</code> {d.and} <code>list_university_sources</code>, {d.mcpTools}
          </p>
          <div className="dev-base">
            <span className="dev-base-label">{d.mcpEndpoint}</span>
            <code>{`${baseUrl}/api/mcp`}</code>
          </div>
          <p>{d.mcpConfig}</p>
          <Code>{mcpConfig}</Code>
        </section>

        <section className="dev-card" aria-labelledby="dev-discover">
          <h2 id="dev-discover">{d.discoverTitle}</h2>
          <ul className="dev-links">
            <li>
              <a href="/llms.txt">/llms.txt</a>: {d.llms}
            </li>
            <li>
              <a href="/openapi.json">/openapi.json</a>: {d.openapi}
            </li>
            <li>
              <a href="/api/v1/sources">/api/v1/sources</a>: {d.documents}
            </li>
            <li>
              <a href="/api/v1/tags">/api/v1/tags</a>: {d.tags}
            </li>
          </ul>
          <p>
            <code>/api/v1/documents</code> {d.deprecated}
          </p>
        </section>

        <section className="dev-card" aria-labelledby="dev-limits">
          <h2 id="dev-limits">{d.limitsTitle}</h2>
          <p>
            {d.limits(limits, dailyModelCalls)}
          </p>
          <p>{d.errorsIntro}</p>
          <dl className="dev-problems">
            {(Object.keys(PROBLEM_TYPES) as ProblemType[]).map(type => (
              <div key={type} id={`problem-${type}`} className="dev-problem">
                <dt>
                  <code>{type}</code> <span className="dev-status">{PROBLEM_TYPES[type].status}</span>
                </dt>
                <dd>{d.problems[type]}</dd>
              </div>
            ))}
          </dl>
        </section>
      </main>

      <footer className="dev-footer">
        <span>{d.footer(PRODUCT_NAME)}</span>
        <a href={signedIn ? '/chat' : '/login'}>{d.back}</a>
      </footer>
    </div>
  );
}
