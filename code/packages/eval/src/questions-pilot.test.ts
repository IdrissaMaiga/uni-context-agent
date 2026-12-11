import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { loadQuestionSet, resolveQuestion } from './questions.ts';
import { loadSnapshotTexts, snapshotAvailable } from './snapshot-texts.ts';

// The pilot question file against the frozen snapshot (docs/questions/README.md): every marked
// unit must be located. The dumps are local only, so the test is skipped where they are absent.
const CODE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const PILOT = resolve(CODE_ROOT, 'docs/questions/pilot-2026-10-15.jsonl');
const available = existsSync(PILOT) && snapshotAvailable(CODE_ROOT);

describe.skipIf(!available)('pilot question file', () => {
  it('holds the five pairs and four refusal candidates, all in the development split, with every unit located', () => {
    const set = loadQuestionSet(PILOT);
    expect(set.questions).toHaveLength(14);
    expect(set.questions.filter(q => q.set === 'answerable')).toHaveLength(10);
    expect(new Set(set.questions.flatMap(q => (q.pairId ? [q.pairId] : [])))).toEqual(new Set(['SQ1', 'SQ2', 'SQ3', 'SQ4', 'SQ5']));
    expect(set.questions.map(q => q.id).filter(id => id.startsWith('RC'))).toEqual(['RC1', 'RC2', 'RC3', 'RC4']);
    expect(set.questions.every(q => q.split === 'development')).toBe(true);
    const snapshot = loadSnapshotTexts(CODE_ROOT);
    for (const question of set.questions) {
      const resolved = resolveQuestion(question, snapshot.texts);
      expect(resolved.unlocated, question.id).toEqual([]);
      expect(resolved.spanGroups).toHaveLength(question.groups.length);
    }
  });
});
