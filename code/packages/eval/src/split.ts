import type { Language } from '@rag/shared';
import type { Question, QuestionKind } from './questions.ts';
import { seededRandom } from './stats.ts';

// The split draw of the freeze (architecture.md, Section 10.1; docs/evaluation-method.md, section 1): 6
// complete cross-lingual pairs and 10 refusal questions go to the development split, the rest carry
// the results. The ten pilot questions were used in development work, so they are placed in the
// development split as far as the language quota allows (student's decision, 24 Oct 2026): the
// one-language pilot pairs SQ1 and SQ2 always, two of the three two-language pilot pairs SQ3 to
// SQ5 by the seed (the evaluation split needs at least 10 two-language pairs, and 12 exist), and the
// four refusal candidates RC1 to RC4. The draw then completes the development split by the seed:
// two more one-language pairs, so that every primary kind has a development pair, and six refusal
// questions, so that it holds five Hungarian and five English ones. The evaluation split holds the
// same number of pairs of every primary kind (6 of each of the four in the set of 7, 7, 8 and 8),
// so a per-kind breakdown compares equal groups; with the pilot kinds (SQ3 requirements, SQ4 and
// SQ5 administrative processes) this keeps SQ3 in the development split always, and the seed draws
// between SQ4 and SQ5. No marked unit (document version and block) of the answerable set may lie
// in both splits. The refusal questions are kept apart by their near-miss documents, the two
// language versions of a document counting as one; where no draw keeps them fully apart, the draw
// takes the least overlap and records which evaluation questions share a document with the
// development split.

export const DEVELOPMENT_PAIRS = 6;
export const DEVELOPMENT_REFUSALS = 10;
// At least this many pairs of each language stratum stay in the evaluation split
export const STRATUM_QUOTA = 10;
// Exactly this many pairs of every primary kind stay in the evaluation split
export const EVALUATION_PAIRS_PER_KIND = 6;
export const PILOT_ONE_LANGUAGE_PAIRS: readonly string[] = ['SQ1', 'SQ2'];
export const PILOT_TWO_LANGUAGE_PAIRS: readonly string[] = ['SQ3', 'SQ4', 'SQ5'];
export const PILOT_TWO_LANGUAGE_IN_DEVELOPMENT = 2;
// The refusal candidates of the pilot, under their pilot ids or their ids in the question set
export const PILOT_REFUSALS: ReadonlyArray<readonly string[]> = [
  ['RC1', 'R01'],
  ['RC2', 'R02'],
  ['RC3', 'R03'],
  ['RC4', 'R04']
];

export interface DocumentInfo {
  language: Language;
  // The same key for a document and its other-language version
  family: string;
}

type Stratum = 'both-language' | 'one-language';

interface Pair {
  id: string;
  kind: QuestionKind;
  stratum: Stratum;
  units: Set<string>;
}

interface Refusal {
  id: string;
  language: Language;
  families: Set<string>;
}

export interface SplitDraw {
  seed: number;
  development: { pairs: string[]; refusal: string[] };
  evaluation: { pairs: string[]; refusal: string[] };
  strata: Record<'development' | 'evaluation', Record<Stratum, number>>;
  kinds: Record<'development' | 'evaluation', Partial<Record<QuestionKind, number>>>;
  // The number of admissible development sets the seed chose among
  candidates: { answerable: number; refusal: number };
  refusalRule: {
    // disjoint: no near-miss document in both splits; least-overlap: no draw achieves that
    applied: 'disjoint' | 'least-overlap';
    // Evaluation refusal questions that share a near-miss document with the development split
    overlapping: string[];
  };
}

// Every k-subset of the items, in lexicographic order of positions
export function combinations<T>(items: readonly T[], k: number): T[][] {
  const out: T[][] = [];
  const pick = (start: number, chosen: T[]) => {
    if (chosen.length === k) {
      out.push([...chosen]);
      return;
    }
    for (let i = start; i <= items.length - (k - chosen.length); i++) pick(i + 1, [...chosen, items[i]!]);
  };
  pick(0, []);
  return out;
}

const byId = (x: { id: string }, y: { id: string }) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0);

function info(documents: ReadonlyMap<string, DocumentInfo>, document: string, owner: string): DocumentInfo {
  const found = documents.get(document);
  if (!found) throw new Error(`document version ${document} of ${owner} is not registered, so its language and family are unknown`);
  return found;
}

function pairsOf(questions: readonly Question[], documents: ReadonlyMap<string, DocumentInfo>): Pair[] {
  const members = new Map<string, Question[]>();
  for (const q of questions) if (q.set === 'answerable') members.set(q.pairId!, [...(members.get(q.pairId!) ?? []), q]);
  return [...members].map(([id, qs]) => {
    const kinds = new Set(qs.map(q => q.kind));
    if (kinds.size !== 1) throw new Error(`the two questions of pair ${id} have different primary kinds`);
    const units = new Set<string>();
    const languages = new Set<Language>();
    for (const q of qs)
      for (const group of q.groups)
        for (const unit of group.units) {
          units.add(`${unit.document}:${unit.block}`);
          languages.add(info(documents, unit.document, `pair ${id}`).language);
        }
    return { id, kind: qs[0]!.kind!, stratum: languages.size === 2 ? 'both-language' : 'one-language', units } satisfies Pair;
  }).sort(byId);
}

function refusalsOf(questions: readonly Question[], documents: ReadonlyMap<string, DocumentInfo>): Refusal[] {
  return questions
    .filter(q => q.set === 'refusal')
    .map(q => {
      if (!q.nearMissDocuments || q.nearMissDocuments.length === 0) throw new Error(`refusal question ${q.id} records no near-miss documents, so the split cannot keep it apart`);
      return { id: q.id, language: q.language, families: new Set(q.nearMissDocuments.map(d => info(documents, d, `refusal question ${q.id}`).family)) };
    })
    .sort(byId);
}

const count = <T extends string>(values: readonly T[]) => values.reduce<Partial<Record<T, number>>>((acc, v) => ({ ...acc, [v]: (acc[v] ?? 0) + 1 }), {});

export function drawSplit(questions: readonly Question[], documents: ReadonlyMap<string, DocumentInfo>, seed: number): SplitDraw {
  const random = seededRandom(seed);
  const pairs = pairsOf(questions, documents);
  const pair = (id: string) => {
    const found = pairs.find(p => p.id === id);
    if (!found) throw new Error(`pilot pair ${id} is not in the question set`);
    return found;
  };
  for (const id of PILOT_ONE_LANGUAGE_PAIRS) if (pair(id).stratum !== 'one-language') throw new Error(`pilot pair ${id} is expected to be answered in one language only`);
  for (const id of PILOT_TWO_LANGUAGE_PAIRS) if (pair(id).stratum !== 'both-language') throw new Error(`pilot pair ${id} is expected to be answered in both languages`);

  // Answerable: every admissible development set, then one by the seed
  const pilots = new Set([...PILOT_ONE_LANGUAGE_PAIRS, ...PILOT_TWO_LANGUAGE_PAIRS]);
  const extraCount = DEVELOPMENT_PAIRS - PILOT_ONE_LANGUAGE_PAIRS.length - PILOT_TWO_LANGUAGE_IN_DEVELOPMENT;
  const pool = pairs.filter(p => !pilots.has(p.id) && p.stratum === 'one-language');
  const kinds = new Set(pairs.map(p => p.kind));
  const admissible: Pair[][] = [];
  // How many candidate sets each rule turned away, in the order the rules are applied, so that an
  // empty draw says which rule could not be met
  const rejected = { kindCoverage: 0, kindBalance: 0, languageQuota: 0, unitSeparation: 0 };
  for (const twoLanguage of combinations(PILOT_TWO_LANGUAGE_PAIRS.map(pair), PILOT_TWO_LANGUAGE_IN_DEVELOPMENT))
    for (const extra of combinations(pool, extraCount)) {
      const development = [...PILOT_ONE_LANGUAGE_PAIRS.map(pair), ...twoLanguage, ...extra];
      if (new Set(development.map(p => p.kind)).size !== kinds.size) {
        rejected.kindCoverage++;
        continue;
      }
      const chosen = new Set(development.map(p => p.id));
      const evaluation = pairs.filter(p => !chosen.has(p.id));
      if ([...kinds].some(kind => evaluation.filter(p => p.kind === kind).length !== EVALUATION_PAIRS_PER_KIND)) {
        rejected.kindBalance++;
        continue;
      }
      if (evaluation.filter(p => p.stratum === 'both-language').length < STRATUM_QUOTA || evaluation.filter(p => p.stratum === 'one-language').length < STRATUM_QUOTA) {
        rejected.languageQuota++;
        continue;
      }
      const devUnits = new Set(development.flatMap(p => [...p.units]));
      if (evaluation.some(p => [...p.units].some(unit => devUnits.has(unit)))) {
        rejected.unitSeparation++;
        continue;
      }
      admissible.push(development.sort(byId));
    }
  if (admissible.length === 0) {
    const kindCounts = [...kinds].sort().map(kind => `${kind} ${pairs.filter(p => p.kind === kind).length}`).join(', ');
    throw new Error(
      `no development set meets the pilot placement, the kind coverage, the kind balance (${EVALUATION_PAIRS_PER_KIND} evaluation pairs of every kind; the set holds ${kindCounts}), the language quota and the unit separation ` +
        `(candidate sets turned away: ${rejected.kindCoverage} by the kind coverage, ${rejected.kindBalance} by the kind balance, ${rejected.languageQuota} by the language quota, ${rejected.unitSeparation} by the unit separation)`
    );
  }
  const developmentPairs = admissible[Math.floor(random() * admissible.length)]!;
  const devPairIds = new Set(developmentPairs.map(p => p.id));
  const evaluationPairs = pairs.filter(p => !devPairIds.has(p.id));

  // Refusal: the pilot candidates, then the completion with the least overlap of near-miss documents
  const refusals = refusalsOf(questions, documents);
  const pilotRefusals = PILOT_REFUSALS.map(aliases => {
    const found = refusals.filter(r => aliases.includes(r.id));
    if (found.length !== 1) throw new Error(`the question set holds ${found.length} of the pilot refusal candidates ${aliases.join(' / ')}`);
    return found[0]!;
  });
  const perLanguage = DEVELOPMENT_REFUSALS / 2;
  const rest = refusals.filter(r => !pilotRefusals.includes(r));
  const need = (language: Language) => perLanguage - pilotRefusals.filter(r => r.language === language).length;
  const hu = combinations(rest.filter(r => r.language === 'hu'), need('hu'));
  const en = combinations(rest.filter(r => r.language === 'en'), need('en'));
  if (hu.length === 0 || en.length === 0) throw new Error(`the refusal set cannot give ${perLanguage} Hungarian and ${perLanguage} English development questions`);
  let best: Array<{ development: Refusal[]; overlapping: string[] }> = [];
  let least = Number.POSITIVE_INFINITY;
  for (const h of hu)
    for (const e of en) {
      const development = [...pilotRefusals, ...h, ...e];
      const families = new Set(development.flatMap(r => [...r.families]));
      const overlapping = refusals.filter(r => !development.includes(r) && [...r.families].some(f => families.has(f))).map(r => r.id);
      if (overlapping.length < least) {
        least = overlapping.length;
        best = [];
      }
      if (overlapping.length === least) best.push({ development: development.sort(byId), overlapping });
    }
  const refusalChoice = best[Math.floor(random() * best.length)]!;
  const devRefusalIds = new Set(refusalChoice.development.map(r => r.id));
  const evaluationRefusals = refusals.filter(r => !devRefusalIds.has(r.id));

  const strata = (list: readonly Pair[]) => ({ 'both-language': list.filter(p => p.stratum === 'both-language').length, 'one-language': list.filter(p => p.stratum === 'one-language').length });
  return {
    seed,
    development: { pairs: developmentPairs.map(p => p.id), refusal: refusalChoice.development.map(r => r.id) },
    evaluation: { pairs: evaluationPairs.map(p => p.id), refusal: evaluationRefusals.map(r => r.id) },
    strata: { development: strata(developmentPairs), evaluation: strata(evaluationPairs) },
    kinds: { development: count(developmentPairs.map(p => p.kind)), evaluation: count(evaluationPairs.map(p => p.kind)) },
    candidates: { answerable: admissible.length, refusal: best.length },
    refusalRule: { applied: least === 0 ? 'disjoint' : 'least-overlap', overlapping: refusalChoice.overlapping }
  };
}

// The questions with the drawn split; the personal-form questions stay outside both splits
export function applySplit(questions: readonly Question[], draw: SplitDraw): Question[] {
  const development = new Set([...draw.development.pairs, ...draw.development.refusal]);
  const evaluation = new Set([...draw.evaluation.pairs, ...draw.evaluation.refusal]);
  return questions.map(q => {
    if (q.set === 'personal') return q;
    const key = q.set === 'answerable' ? q.pairId! : q.id;
    if (development.has(key)) return { ...q, split: 'development' as const };
    if (evaluation.has(key)) return { ...q, split: 'evaluation' as const };
    throw new Error(`question ${q.id} is in neither split`);
  });
}
