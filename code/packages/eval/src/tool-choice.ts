import type { Question } from './questions.ts';

// The tool-choice score of the personal-form check (architecture.md, Section 10.3; docs/evaluation-method.md,
// section 1): each of the ten personal-form questions, asked of the author's own Neptun record
// through the live adapter, is put through the chat, and the tools the answer called (the
// toolsCalled list of its answer record) are compared with the tools the question file names for it
// (expectedTools). A question is correct when the answer called every expected tool and no other;
// the check passes with at least 8 of the 10 correct. Missed and unnecessary tool calls are counted
// across the questions. Nothing here calls a model, Neptun or the database.

export const TOOL_CHOICE_REQUIRED = 8;

export interface ToolTrace {
  questionId: string;
  toolsCalled: string[];
}

// One answer record per line: the question id as "questionId" or "id", the tools as "toolsCalled"
// (the chat's answer record) or "tools"
export function parseToolTraces(content: string): ToolTrace[] {
  const traces = content.split(/\r?\n/u).flatMap((line, index) => {
    if (!line.trim()) return [];
    const record = JSON.parse(line) as Record<string, unknown>;
    const questionId = record['questionId'] ?? record['id'];
    const tools = record['toolsCalled'] ?? record['tools'];
    if (typeof questionId !== 'string' || !Array.isArray(tools) || tools.some(tool => typeof tool !== 'string')) {
      throw new Error(`trace line ${index + 1} needs a question id ("questionId" or "id") and a list of tool names ("toolsCalled" or "tools")`);
    }
    return [{ questionId, toolsCalled: tools as string[] }];
  });
  const ids = new Set<string>();
  for (const trace of traces) {
    if (ids.has(trace.questionId)) throw new Error(`question ${trace.questionId} has two traces`);
    ids.add(trace.questionId);
  }
  return traces;
}

export interface ToolChoiceResult {
  questionId: string;
  expected: string[];
  called: string[];
  missed: string[];
  unnecessary: string[];
  correct: boolean;
}

export interface ToolChoiceScore {
  results: ToolChoiceResult[];
  correct: number;
  total: number;
  required: number;
  passed: boolean;
  // Expected tools the answers did not call, and calls of tools the questions did not need
  missed: number;
  unnecessary: number;
  // Traces of questions that are not personal-form questions of the file
  unknownTraces: string[];
}

export function scoreToolChoice(questions: readonly Question[], traces: readonly ToolTrace[], required: number = TOOL_CHOICE_REQUIRED): ToolChoiceScore {
  const personal = questions.filter(q => q.set === 'personal');
  if (personal.length === 0) throw new Error('the question file holds no personal-form question');
  const byId = new Map(traces.map(trace => [trace.questionId, trace]));
  const results = personal.map(q => {
    if (q.expectedTools === undefined) throw new Error(`personal-form question ${q.id} names no expected tools`);
    const trace = byId.get(q.id);
    if (!trace) throw new Error(`no trace of personal-form question ${q.id}`);
    // A tool called twice counts once: the score asks which tools, not how often
    const called = [...new Set(trace.toolsCalled)].sort();
    const expected = [...new Set(q.expectedTools)].sort();
    const missed = expected.filter(tool => !called.includes(tool));
    const unnecessary = called.filter(tool => !expected.includes(tool));
    return { questionId: q.id, expected, called, missed, unnecessary, correct: missed.length === 0 && unnecessary.length === 0 };
  });
  const personalIds = new Set(personal.map(q => q.id));
  const correct = results.filter(r => r.correct).length;
  return {
    results,
    correct,
    total: results.length,
    required,
    passed: correct >= required,
    missed: results.reduce((sum, r) => sum + r.missed.length, 0),
    unnecessary: results.reduce((sum, r) => sum + r.unnecessary.length, 0),
    unknownTraces: traces.filter(trace => !personalIds.has(trace.questionId)).map(trace => trace.questionId)
  };
}

export function toolChoiceMarkdown(score: ToolChoiceScore): string {
  return [
    '# Tool choice of the personal-form check',
    '',
    `${score.correct} of ${score.total} questions called exactly the expected tools (required: at least ${score.required}); the check ${score.passed ? 'passes' : 'fails'}. Missed tool calls: ${score.missed}; unnecessary tool calls: ${score.unnecessary}.`,
    '',
    '| Question | Expected | Called | Missed | Unnecessary | Correct |',
    '|---|---|---|---|---|---|',
    ...score.results.map(r => `| ${r.questionId} | ${r.expected.join(', ') || 'none'} | ${r.called.join(', ') || 'none'} | ${r.missed.join(', ')} | ${r.unnecessary.join(', ')} | ${r.correct ? 'yes' : 'no'} |`),
    ''
  ].join('\n');
}
