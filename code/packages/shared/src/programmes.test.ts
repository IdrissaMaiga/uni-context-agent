import { describe, expect, it } from 'vitest';
import { findProgramme, isKnownProgramme, matchKey, PROGRAMMES, matchProgramme, matchSpecialisation, specialisationAllowed } from './programmes.ts';

const CSE = 'Mérnökinformatikus BSc (nappali, F tanterv)';

describe('the programme list', () => {
  it('holds the programme of the corpus with its six specialisations', () => {
    expect(PROGRAMMES.map(programme => programme.value)).toContain(CSE);
    expect(findProgramme(CSE)?.specialisations).toHaveLength(6);
    expect(new Set(PROGRAMMES.map(programme => programme.value)).size).toBe(PROGRAMMES.length);
  });

  it('knows only exact values', () => {
    expect(isKnownProgramme(CSE)).toBe(true);
    expect(isKnownProgramme('Mérnökinformatikus BSc')).toBe(false);
    expect(isKnownProgramme(null)).toBe(false);
  });

  it('accepts a specialisation of the programme or none', () => {
    expect(specialisationAllowed(CSE, 'Mesterséges intelligencia')).toBe(true);
    expect(specialisationAllowed(CSE, null)).toBe(true);
    expect(specialisationAllowed(CSE, 'Underwater basket weaving')).toBe(false);
    expect(specialisationAllowed('Unknown BSc', 'Mesterséges intelligencia')).toBe(false);
  });
});

describe('free-text programme matching', () => {
  it('ignores case, accents, punctuation and spacing', () => {
    expect(matchKey('  Mérnökinformatikus  BSc (nappali, F tanterv) ')).toBe('mernokinformatikus bsc nappali f tanterv');
    expect(matchProgramme('mernokinformatikus bsc (NAPPALI, f tanterv)')?.value).toBe(CSE);
  });

  it('resolves the value, the English label and the aliases', () => {
    for (const typed of ['Computer Science Engineering BSc, full time, curriculum F', 'mérnökinformatikus', 'MÉRNÖKINFÓ', 'computer science engineering', 'CSE BSc', 'cse']) {
      expect(matchProgramme(typed)?.value).toBe(CSE);
    }
  });

  it('resolves nothing for an unknown programme or empty text', () => {
    expect(matchProgramme('Gépészmérnök BSc')).toBeNull();
    expect(matchProgramme('   ')).toBeNull();
    expect(matchProgramme(null)).toBeNull();
  });

  it('resolves a specialisation by its Hungarian name or its English label, within the programme or among all', () => {
    expect(matchSpecialisation('mesterseges intelligencia', findProgramme(CSE))?.value).toBe('Mesterséges intelligencia');
    expect(matchSpecialisation('Artificial Intelligence')?.value).toBe('Mesterséges intelligencia');
    expect(matchSpecialisation('Cloud service technologies and IT security (Felhő szolgáltatási technológiák és IT biztonság)')?.value).toBe(
      'Felhő szolgáltatási technológiák és IT biztonság'
    );
    expect(matchSpecialisation('Underwater basket weaving')).toBeNull();
  });
});
