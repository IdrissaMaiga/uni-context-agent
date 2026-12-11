import { describe, expect, it } from 'vitest';
import { question } from './__fixtures__/questions.ts';
import type { Question } from './questions.ts';
import { parseToolTraces, scoreToolChoice, toolChoiceMarkdown } from './tool-choice.ts';

const personal = (id: string, expectedTools: string[]): Question => ({ ...question({ id, set: 'personal', pairId: null, kind: null, groups: [], question: 'Hány kreditem van?' }), expectedTools });

const questions = [
  question(),
  ...Array.from({ length: 8 }, (_, i) => personal(`N${String(i + 1).padStart(2, '0')}`, ['get_grades'])),
  personal('N09', ['get_timetable', 'get_exams']),
  personal('N10', [])
];

describe('tool choice of the personal-form check', () => {
  it('reads answer records with the tools each answer called', () => {
    expect(parseToolTraces('{"questionId":"N01","toolsCalled":["get_grades"]}\n\n{"id":"N02","tools":[]}\n')).toEqual([
      { questionId: 'N01', toolsCalled: ['get_grades'] },
      { questionId: 'N02', toolsCalled: [] }
    ]);
    expect(() => parseToolTraces('{"questionId":"N01"}')).toThrow(/trace line 1 needs/);
    expect(() => parseToolTraces('{"id":"N01","tools":[]}\n{"id":"N01","tools":[]}')).toThrow(/two traces/);
  });

  it('counts a question correct when it called exactly the expected tools, and passes at 8 of 10', () => {
    const traces = [
      ...Array.from({ length: 7 }, (_, i) => ({ questionId: `N${String(i + 1).padStart(2, '0')}`, toolsCalled: ['get_grades', 'get_grades'] })),
      // A missed tool and an unnecessary one
      { questionId: 'N08', toolsCalled: ['get_courses'] },
      { questionId: 'N09', toolsCalled: ['get_exams', 'get_timetable'] },
      { questionId: 'N10', toolsCalled: [] },
      { questionId: 'SQ3-hu', toolsCalled: [] }
    ];
    const score = scoreToolChoice(questions, traces);
    expect(score).toMatchObject({ correct: 9, total: 10, required: 8, passed: true, missed: 1, unnecessary: 1, unknownTraces: ['SQ3-hu'] });
    expect(score.results.find(r => r.questionId === 'N08')).toEqual({ questionId: 'N08', expected: ['get_grades'], called: ['get_courses'], missed: ['get_grades'], unnecessary: ['get_courses'], correct: false });
    const failing = scoreToolChoice(questions, traces.map(t => (t.questionId === 'N09' || t.questionId === 'N10' ? { ...t, toolsCalled: ['get_grades'] } : t)));
    expect(failing).toMatchObject({ correct: 7, passed: false, unnecessary: 3, missed: 3 });
    expect(toolChoiceMarkdown(score)).toContain('9 of 10 questions called exactly the expected tools (required: at least 8); the check passes.');
  });

  it('needs a trace and the expected tools of every personal-form question', () => {
    expect(() => scoreToolChoice(questions, [])).toThrow(/no trace of personal-form question N01/);
    expect(() => scoreToolChoice([{ ...personal('N01', []), expectedTools: undefined }], [])).toThrow(/names no expected tools/);
    expect(() => scoreToolChoice([question()], [])).toThrow(/no personal-form question/);
  });
});
