import { describe, expect, it } from 'vitest';
import { groupFor, parseRobots, robotsAllows } from './robots.ts';

const ROBOTS = `
# faculty site
User-agent: *
Disallow: /wp-admin/
Allow: /wp-admin/admin-ajax.php
Disallow: /private*
Disallow: /*.json$

User-agent: RagAssistantBot
User-agent: OtherBot
Disallow: /drafts/
Allow: /

User-agent: Blocked
Disallow: /
`;

describe('robots.txt', () => {
  it('parses groups with several agents, allow and disallow rules, ignoring comments', () => {
    const rules = parseRobots(ROBOTS);
    expect(rules.groups).toHaveLength(3);
    expect(rules.groups[0]).toEqual({ agents: ['*'], allow: ['/wp-admin/admin-ajax.php'], disallow: ['/wp-admin/', '/private*', '/*.json$'] });
    expect(rules.groups[1]!.agents).toEqual(['ragassistantbot', 'otherbot']);
  });

  it('chooses the group of the product token before the "*" group', () => {
    const rules = parseRobots(ROBOTS);
    expect(groupFor(rules, 'RagAssistantBot')!.disallow).toEqual(['/drafts/']);
    expect(groupFor(rules, 'Googlebot')!.agents).toEqual(['*']);
    expect(groupFor(parseRobots('User-agent: Blocked\nDisallow: /'), 'RagAssistantBot')).toBeNull();
  });

  it('applies the longest matching rule, allow winning a tie, with * and $ patterns', () => {
    const rules = parseRobots(ROBOTS);
    expect(robotsAllows(rules, 'RagAssistantBot', '/drafts/x')).toBe(false);
    expect(robotsAllows(rules, 'RagAssistantBot', '/tanulmanyi-ugyek/')).toBe(true);
    expect(robotsAllows(rules, 'Googlebot', '/wp-admin/')).toBe(false);
    expect(robotsAllows(rules, 'Googlebot', '/wp-admin/admin-ajax.php')).toBe(true);
    expect(robotsAllows(rules, 'Googlebot', '/private-page')).toBe(false);
    expect(robotsAllows(rules, 'Googlebot', '/data/file.json')).toBe(false);
    expect(robotsAllows(rules, 'Googlebot', '/data/file.json5')).toBe(true);
    expect(robotsAllows(rules, 'Blocked', '/anything')).toBe(false);
    expect(robotsAllows(parseRobots(''), 'RagAssistantBot', '/anything')).toBe(true);
  });
});
