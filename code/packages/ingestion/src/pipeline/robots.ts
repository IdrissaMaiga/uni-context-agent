// robots.txt (architecture.md, Section 5.1): the fetcher honours the rules of the group that
// names its product token, or of the "*" group otherwise. Among the matching rules the longest
// pattern wins, and an allow rule wins a tie, as the Robots Exclusion Protocol (RFC 9309) says.
// Patterns support "*" and a final "$".

export interface RobotsGroup {
  agents: string[];
  allow: string[];
  disallow: string[];
}

export interface RobotsRules {
  groups: RobotsGroup[];
}

export function parseRobots(text: string): RobotsRules {
  const groups: RobotsGroup[] = [];
  let current: RobotsGroup | null = null;
  let lastWasAgent = false;
  for (const raw of text.split(/\r?\n/u)) {
    const line = raw.replace(/#.*$/u, '').trim();
    if (!line) continue;
    const colon = line.indexOf(':');
    if (colon < 0) continue;
    const field = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    if (field === 'user-agent') {
      if (!current || !lastWasAgent) {
        current = { agents: [], allow: [], disallow: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (!current) continue;
    if (field === 'allow') current.allow.push(value);
    else if (field === 'disallow') current.disallow.push(value);
  }
  return { groups };
}

function patternToRegExp(pattern: string): RegExp {
  const anchored = pattern.endsWith('$');
  const body = (anchored ? pattern.slice(0, -1) : pattern)
    .split('*')
    .map(part => part.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&'))
    .join('.*');
  return new RegExp(`^${body}${anchored ? '$' : ''}`, 'u');
}

// The group whose agent token is a prefix of the product token, else the "*" group, else none
export function groupFor(rules: RobotsRules, productToken: string): RobotsGroup | null {
  const token = productToken.toLowerCase();
  return (
    rules.groups.find(group => group.agents.some(agent => agent !== '*' && token.startsWith(agent))) ??
    rules.groups.find(group => group.agents.includes('*')) ??
    null
  );
}

export function robotsAllows(rules: RobotsRules, productToken: string, path: string): boolean {
  const group = groupFor(rules, productToken);
  if (!group) return true;
  let best: { allow: boolean; length: number } | null = null;
  const consider = (patterns: readonly string[], allow: boolean) => {
    for (const pattern of patterns) {
      if (pattern === '') continue;
      if (!patternToRegExp(pattern).test(path)) continue;
      if (!best || pattern.length > best.length || (pattern.length === best.length && allow && !best.allow)) best = { allow, length: pattern.length };
    }
  };
  consider(group.allow, true);
  consider(group.disallow, false);
  return best === null ? true : (best as { allow: boolean }).allow;
}
