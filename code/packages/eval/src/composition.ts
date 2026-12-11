import type { Question } from './questions.ts';

// The composition of the frozen question set (docs/evaluation-method.md, section 1; docs/question-set.md,
// rule 6): 30 cross-lingual pairs with the primary kinds at 7, 7, 8 and 8, 10 Hungarian and 10
// English refusal questions with their near-miss documents, 10 personal-form questions with the
// tools they need, and the source cap (at most four pairs per document, its two language versions
// counting as one, a pair counting for every document it marks, alternative groups included). The
// check lists every departure; an empty list means the set has the composition the evaluation method sets.

export const COMPOSITION = {
  pairs: 30,
  // The pair counts of the four primary kinds, in ascending order; which kinds get eight is free
  kindCounts: [7, 7, 8, 8],
  refusalPerLanguage: 10,
  personal: 10,
  sourceCap: 4
} as const;

// The read-only Neptun tools a personal-form question may expect, as NEPTUN_TOOL_NAMES of
// @rag/neptun (packages/neptun/src/tools.ts) names them; the evaluation package does not depend on
// the Neptun package, so the list is kept here, and a test compares it with the one of @rag/neptun
export const NEPTUN_TOOLS = ['get_profile', 'get_registered_subjects', 'get_grades', 'get_exams', 'get_timetable', 'get_messages'] as const;

export interface CompositionOptions {
  // The language-version family of a document version, undefined when it is not in the snapshot
  family: (document: string) => string | undefined;
  sourceCap?: number;
}

export interface CompositionReport {
  problems: string[];
  // Pairs per family, largest first, for the record of chapter 8.3.1
  pairsPerFamily: Array<{ family: string; pairs: string[] }>;
}

export function checkComposition(questions: readonly Question[], options: CompositionOptions): CompositionReport {
  const problems: string[] = [];
  const cap = options.sourceCap ?? COMPOSITION.sourceCap;

  const pairs = new Map<string, Question[]>();
  for (const q of questions) if (q.set === 'answerable' && q.pairId) pairs.set(q.pairId, [...(pairs.get(q.pairId) ?? []), q]);
  if (pairs.size !== COMPOSITION.pairs) problems.push(`${pairs.size} cross-lingual pairs, not ${COMPOSITION.pairs}`);

  const kinds = new Map<string, number>();
  for (const members of pairs.values()) kinds.set(members[0]!.kind ?? 'none', (kinds.get(members[0]!.kind ?? 'none') ?? 0) + 1);
  const counts = [...kinds.values()].sort((x, y) => x - y);
  if (counts.join(',') !== COMPOSITION.kindCounts.join(',')) {
    problems.push(`the primary kinds hold ${[...kinds].sort().map(([kind, n]) => `${kind} ${n}`).join(', ')} pairs, not ${COMPOSITION.kindCounts.join(', ')} over four kinds`);
  }

  const refusal = questions.filter(q => q.set === 'refusal');
  for (const language of ['hu', 'en'] as const) {
    const n = refusal.filter(q => q.language === language).length;
    if (n !== COMPOSITION.refusalPerLanguage) problems.push(`${n} ${language === 'hu' ? 'Hungarian' : 'English'} refusal questions, not ${COMPOSITION.refusalPerLanguage}`);
  }
  for (const q of refusal) {
    if (!q.nearMissDocuments || q.nearMissDocuments.length === 0) {
      problems.push(`refusal question ${q.id} records no near-miss document hashes (resolve them from the snapshot before the freeze)`);
      continue;
    }
    for (const document of q.nearMissDocuments) if (options.family(document) === undefined) problems.push(`near-miss document ${document.slice(0, 12)} of ${q.id} is not in the snapshot`);
  }

  const personal = questions.filter(q => q.set === 'personal');
  if (personal.length !== COMPOSITION.personal) problems.push(`${personal.length} personal-form questions, not ${COMPOSITION.personal}`);
  for (const q of personal) {
    if (q.expectedTools === undefined) problems.push(`personal-form question ${q.id} names no expected tools, so its tool choice cannot be scored`);
    for (const tool of q.expectedTools ?? []) if (!(NEPTUN_TOOLS as readonly string[]).includes(tool)) problems.push(`personal-form question ${q.id} expects ${tool}, which is not a Neptun tool (${NEPTUN_TOOLS.join(', ')})`);
  }

  const byFamily = new Map<string, Set<string>>();
  for (const [pairId, members] of pairs) {
    for (const document of new Set(members.flatMap(q => q.groups.flatMap(g => g.units.map(u => u.document))))) {
      const family = options.family(document);
      if (family === undefined) {
        problems.push(`document version ${document.slice(0, 12)} of pair ${pairId} is not in the snapshot`);
        continue;
      }
      byFamily.set(family, (byFamily.get(family) ?? new Set()).add(pairId));
    }
  }
  const pairsPerFamily = [...byFamily].map(([family, ids]) => ({ family, pairs: [...ids].sort() })).sort((x, y) => y.pairs.length - x.pairs.length || (x.family < y.family ? -1 : 1));
  for (const { family, pairs: ids } of pairsPerFamily) if (ids.length > cap) problems.push(`${family} supplies ${ids.length} pairs (${ids.join(', ')}), above the source cap of ${cap}`);

  return { problems, pairsPerFamily };
}
