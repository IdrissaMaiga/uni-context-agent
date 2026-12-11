import type { NeptunLink } from '../port.ts';

// The last step of the live adapter (docs/neptun-port.md, Section 3, the pattern kept from the
// wrapper's MCP server): the result schemas have already dropped every field the tools do not
// return, and this pass redacts, in the string values that remain, anything that could still be a
// secret: a JSON Web Token, the token and the cookies of the link, and the Neptun code as a word.

const REDACTED = '[redacted]';
const JWT = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/gu;

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

export function createScrubber(link: NeptunLink): <T>(value: T) => T {
  const secrets = [link.token, ...link.cookies.map(cookie => cookie.split('=').slice(1).join('='))].filter(secret => secret.length >= 8);
  const code = link.neptunCode.trim();
  const codeWord = code ? new RegExp(`\\b${escape(code)}\\b`, 'giu') : null;

  const scrubText = (text: string): string => {
    let out = text.replace(JWT, REDACTED);
    for (const secret of secrets) out = out.split(secret).join(REDACTED);
    if (codeWord) out = out.replace(codeWord, REDACTED);
    return out;
  };

  const walk = (value: unknown): unknown => {
    if (typeof value === 'string') return scrubText(value);
    if (Array.isArray(value)) return value.map(walk);
    if (typeof value === 'object' && value !== null) {
      return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, inner]) => [key, walk(inner)]));
    }
    return value;
  };

  return <T>(value: T): T => walk(value) as T;
}
