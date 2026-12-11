'use client';

import type { ReactNode } from 'react';
import type { SourceEntry } from '@rag/generation/events';
import { useI18n } from '../lib/i18n/context.tsx';

// The Markdown of an answer as the chat shows it (architecture.md, Section 3.1): paragraphs with
// line breaks, headings (as h3 and h4 inside the answer), bulleted and numbered lists, bold,
// italics, inline code, fenced code, and links to http and https addresses only, which open in a
// new tab. The citation chips ([2], [1, 3] and [Neptun]) are recognised everywhere inside it, in
// bold text and list items too. A minimal renderer instead of a library: the model's text is only
// ever turned into React elements and text nodes, so HTML in an answer is shown as text and never
// interpreted. While the answer streams, a marker or a link still open at the end is held back
// rather than shown as raw syntax, so the half-written text does not flicker into broken markup.

type Cite = (citation: number) => void;

interface InlineContext {
  sources: readonly SourceEntry[];
  onCite: Cite;
  neptunTitle: string;
  sourceLabel: (citation: number, title: string) => string;
  streaming: boolean;
}

// A citation as the answer writes it: "[2]", "[1, 3]", or the Neptun marker
const CITATION = /^\[(\s*\d+\s*(?:[,;]\s*\d+\s*)*)\]|^\[\s*Neptun\s*\]/iu;
const LINK = /^\[([^\]\n]+)\]\(([^)\s]+)\)/u;
const SAFE_URL = /^https?:\/\/[^\s<>"']+$/iu;

export function safeHref(url: string): string | null {
  return SAFE_URL.test(url) ? url : null;
}

function citationNodes(match: RegExpExecArray, key: string, context: InlineContext): ReactNode {
  if (match[1] === undefined) {
    return (
      <span key={key} className="cite cite-neptun" title={context.neptunTitle}>
        Neptun
      </span>
    );
  }
  const numbers = match[1].split(/[,;]/u).map(part => Number(part.trim()));
  return (
    <span key={key} className="cites">
      {numbers.map((citation, i) => {
        const source = context.sources.find(entry => entry.citation === citation);
        return source ? (
          <button
            key={`${citation}-${i}`}
            type="button"
            className="cite"
            aria-label={context.sourceLabel(citation, source.title)}
            title={source.title}
            aria-controls="sources-panel"
            onClick={event => {
              event.stopPropagation();
              context.onCite(citation);
            }}
          >
            {citation}
          </button>
        ) : (
          <span key={`${citation}-${i}`} className="cite cite-missing">
            {citation}
          </span>
        );
      })}
    </span>
  );
}

// The closing position of an emphasis that opens at `from` with `marker`, or -1
function closing(text: string, from: number, marker: string): number {
  let index = text.indexOf(marker, from);
  while (index !== -1) {
    // A closing marker follows a non-space; for a single "*" or "_" it is not part of a double one
    const before = text[index - 1];
    const doubled = marker.length === 1 && (text[index + 1] === marker || before === marker);
    if (before !== undefined && before !== ' ' && !doubled) return index;
    index = text.indexOf(marker, index + marker.length);
  }
  return -1;
}

export function renderInline(text: string, context: InlineContext, keyPrefix = 'i'): ReactNode[] {
  const out: ReactNode[] = [];
  let plain = '';
  let index = 0;
  let key = 0;
  const flush = () => {
    if (plain) out.push(plain);
    plain = '';
  };
  const next = () => `${keyPrefix}-${key++}`;

  while (index < text.length) {
    const rest = text.slice(index);
    const char = text[index]!;

    if (char === '[') {
      const cite = CITATION.exec(rest);
      if (cite && !rest.slice(cite[0].length).startsWith('(')) {
        flush();
        out.push(citationNodes(cite, next(), context));
        index += cite[0].length;
        continue;
      }
      const link = LINK.exec(rest);
      if (link) {
        flush();
        const href = safeHref(link[2]!);
        const label = renderInline(link[1]!, context, next());
        out.push(
          href ? (
            <a key={next()} href={href} target="_blank" rel="noopener noreferrer">
              {label}
            </a>
          ) : (
            <span key={next()}>{label}</span>
          )
        );
        index += link[0].length;
        continue;
      }
      // A link still being written at the end of a streaming answer shows its text only for now,
      // and a citation still being written is held back until it closes
      if (context.streaming) {
        const pending = /^\[([^\]\n]*)(\](?:\([^)\s]*)?)?$/u.exec(rest);
        if (pending) {
          flush();
          const citationSoFar = pending[2] === undefined && /^\s*(?:\d[\d\s,;]*|n|ne|nep|nept|neptu|neptun)?$/iu.test(pending[1]!);
          if (!citationSoFar) out.push(...renderInline(pending[1]!, context, next()));
          break;
        }
      }
    }

    if (char === '`') {
      const end = text.indexOf('`', index + 1);
      if (end > index + 1) {
        flush();
        out.push(<code key={next()}>{text.slice(index + 1, end)}</code>);
        index = end + 1;
        continue;
      }
      if (end === -1 && context.streaming) {
        flush();
        out.push(<code key={next()}>{text.slice(index + 1)}</code>);
        break;
      }
    }

    if ((char === '*' || char === '_') && text[index + 1] === char) {
      const marker = char + char;
      const end = text[index + 2] && text[index + 2] !== ' ' ? closing(text, index + 2, marker) : -1;
      if (end !== -1) {
        flush();
        out.push(<strong key={next()}>{renderInline(text.slice(index + 2, end), context, next())}</strong>);
        index = end + 2;
        continue;
      }
      if (context.streaming && text.indexOf(marker, index + 2) === -1) {
        // Bold still open at the end of the stream: shown bold already, without the marker
        flush();
        out.push(<strong key={next()}>{renderInline(text.slice(index + 2), context, next())}</strong>);
        break;
      }
    } else if (char === '*' || char === '_') {
      const before = text[index - 1];
      const opens = text[index + 1] !== undefined && text[index + 1] !== ' ' && (before === undefined || !/[\p{L}\p{N}]/u.test(before));
      const end = opens ? closing(text, index + 1, char) : -1;
      if (end !== -1) {
        flush();
        out.push(<em key={next()}>{renderInline(text.slice(index + 1, end), context, next())}</em>);
        index = end + 1;
        continue;
      }
    }

    plain += char;
    index += 1;
  }
  flush();
  return out;
}

type Block =
  | { kind: 'paragraph'; lines: string[] }
  | { kind: 'heading'; level: number; text: string }
  | { kind: 'list'; ordered: boolean; start: number; items: string[] }
  | { kind: 'code'; text: string }
  | { kind: 'rule' }
  | { kind: 'table'; header: string[]; rows: string[][] }
  // Rows of pipes whose separator line has not arrived (yet): text once the answer is complete
  | { kind: 'pipes'; lines: string[] };

const PIPE_ROW = /^\s*\|.*\|\s*$/u;
const SEPARATOR = /^\s*\|(?:\s*:?-{3,}:?\s*\|)+\s*$/u;

const cells = (line: string) =>
  line
    .trim()
    .replace(/^\||\|$/gu, '')
    .split('|')
    .map(cell => cell.trim());

const HEADING = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/u;
const BULLET = /^\s*[-*•+]\s+(.*)$/u;
const NUMBERED = /^\s*(\d{1,4})[.)]\s+(.*)$/u;
const RULE = /^\s{0,3}(?:-{3,}|\*{3,}|_{3,})\s*$/u;
const FENCE = /^\s{0,3}```/u;

export function parseBlocks(text: string): Block[] {
  const blocks: Block[] = [];
  const lines = text.replace(/\r\n?/gu, '\n').split('\n');
  let current: Block | null = null;
  const close = () => {
    if (current) blocks.push(current);
    current = null;
  };
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!;
    if (FENCE.test(line)) {
      close();
      const body: string[] = [];
      for (i += 1; i < lines.length && !FENCE.test(lines[i]!); i += 1) body.push(lines[i]!);
      blocks.push({ kind: 'code', text: body.join('\n') });
      continue;
    }
    if (line.trim() === '') {
      close();
      continue;
    }
    if (PIPE_ROW.test(line)) {
      close();
      const group: string[] = [];
      // The last line of the text may be a row still being written, without its closing pipe
      for (; i < lines.length && (PIPE_ROW.test(lines[i]!) || (i === lines.length - 1 && /^\s*\|/u.test(lines[i]!))); i += 1) group.push(lines[i]!);
      i -= 1;
      if (group.length >= 2 && SEPARATOR.test(group[1]!)) blocks.push({ kind: 'table', header: cells(group[0]!), rows: group.slice(2).map(cells) });
      else blocks.push({ kind: 'pipes', lines: group });
      continue;
    }
    if (RULE.test(line)) {
      close();
      blocks.push({ kind: 'rule' });
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      close();
      blocks.push({ kind: 'heading', level: heading[1]!.length, text: heading[2]! });
      continue;
    }
    const bullet = BULLET.exec(line);
    const numbered = bullet ? null : NUMBERED.exec(line);
    if (bullet || numbered) {
      const ordered = numbered !== null;
      const item = (bullet ? bullet[1] : numbered![2])!;
      const open = current as Block | null;
      if (open?.kind === 'list' && open.ordered === ordered) open.items.push(item);
      else {
        close();
        current = { kind: 'list', ordered, start: numbered ? Number(numbered[1]) : 1, items: [item] };
      }
      continue;
    }
    const open = current as Block | null;
    // A line under a list item without a marker continues that item
    if (open?.kind === 'list' && /^\s+/u.test(line)) {
      open.items[open.items.length - 1] += ` ${line.trim()}`;
      continue;
    }
    if (open?.kind === 'paragraph') open.lines.push(line);
    else {
      close();
      current = { kind: 'paragraph', lines: [line] };
    }
  }
  close();
  return blocks;
}

export function AnswerMarkdown({
  text,
  sources,
  onCite,
  streaming = false,
  tail
}: {
  text: string;
  sources: readonly SourceEntry[];
  onCite: Cite;
  streaming?: boolean;
  // Shown at the end of the last block, such as the caret of a streaming answer
  tail?: ReactNode;
}) {
  const { t } = useI18n();
  const context: InlineContext = { sources, onCite, neptunTitle: t.chat.neptunCite, sourceLabel: t.chat.sourceCite, streaming };
  const blocks = parseBlocks(text);
  return (
    <>
      {blocks.map((block, index) => {
        const last = index === blocks.length - 1;
        const end = last ? tail : null;
        const key = `b${index}`;
        switch (block.kind) {
          case 'paragraph':
            return (
              <p key={key}>
                {block.lines.map((line, i) => (
                  <span key={i}>
                    {i > 0 && <br />}
                    {renderInline(line, { ...context, streaming: streaming && last && i === block.lines.length - 1 }, `${key}-${i}`)}
                  </span>
                ))}
                {end}
              </p>
            );
          case 'heading': {
            const content = (
              <>
                {renderInline(block.text, { ...context, streaming: streaming && last }, key)}
                {end}
              </>
            );
            return block.level <= 2 ? (
              <h3 key={key} className="answer-heading">
                {content}
              </h3>
            ) : (
              <h4 key={key} className="answer-heading">
                {content}
              </h4>
            );
          }
          case 'list': {
            const items = block.items.map((item, i) => (
              <li key={i}>
                {renderInline(item, { ...context, streaming: streaming && last && i === block.items.length - 1 }, `${key}-${i}`)}
                {i === block.items.length - 1 && end}
              </li>
            ));
            return block.ordered ? (
              <ol key={key} start={block.start === 1 ? undefined : block.start}>
                {items}
              </ol>
            ) : (
              <ul key={key}>{items}</ul>
            );
          }
          case 'code':
            return (
              <pre key={key}>
                <code>{block.text}</code>
                {end}
              </pre>
            );
          case 'table':
            return (
              <div key={key} className="answer-table">
                <table>
                  <thead>
                    <tr>
                      {block.header.map((cell, i) => (
                        <th key={i} scope="col">
                          {renderInline(cell, context, `${key}-h${i}`)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {block.rows.map((row, r) => (
                      <tr key={r}>
                        {row.map((cell, i) => (
                          <td key={i}>{renderInline(cell, { ...context, streaming: streaming && last && r === block.rows.length - 1 }, `${key}-${r}-${i}`)}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
                {end}
              </div>
            );
          case 'pipes':
            // A table whose separator line is still on its way is held back while streaming
            return streaming && last ? (
              <p key={key}>{end}</p>
            ) : (
              <p key={key}>
                {block.lines.map((line, i) => (
                  <span key={i}>
                    {i > 0 && <br />}
                    {renderInline(line, context, `${key}-${i}`)}
                  </span>
                ))}
                {end}
              </p>
            );
          case 'rule':
            return <hr key={key} />;
        }
      })}
      {blocks.length === 0 && tail}
    </>
  );
}
