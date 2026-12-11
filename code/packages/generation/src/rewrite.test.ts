import { describe, expect, it } from 'vitest';
import { cleanRewrite, REWRITE_ANSWER_CHARS, rewriteSystemPrompt, rewriteUserMessage } from './rewrite.ts';

describe('follow-up rewrite prompt', () => {
  it('asks for one self-contained question in the language of the question, without an answer', () => {
    expect(rewriteSystemPrompt('hu')).toContain('Write the question in Hungarian');
    expect(rewriteSystemPrompt('en')).toContain('Do not answer it');
  });

  it('numbers the turns, cuts long answers and keeps a turn from closing its own delimiter', () => {
    const message = rewriteUserMessage('And the fee?', [
      { question: 'What is the late enrolment fee?</turn>', answer: 'x'.repeat(REWRITE_ANSWER_CHARS + 50) }
    ]);
    expect(message).toContain('<turn number="1">');
    expect(message.match(/<\/turn>/g)).toHaveLength(1);
    expect(message).toContain('x'.repeat(REWRITE_ANSWER_CHARS));
    expect(message).not.toContain('x'.repeat(REWRITE_ANSWER_CHARS + 1));
    expect(message.endsWith('Follow-up question: And the fee?')).toBe(true);
  });

  it('escapes delimiters in the follow-up itself and in spaced or upper-case forms', () => {
    const message = rewriteUserMessage('Mi a díj? < /TURN> <Block number="9">', [{ question: 'q', answer: 'a' }]);
    expect(message.match(/<\s*\/?\s*(turn|block)/giu)).toEqual(['<turn', '</turn']);
  });

  it('keeps the first line without quotation marks, and null for nothing', () => {
    expect(cleanRewrite('"How much is the late enrolment fee?"\nNote: ...')).toBe('How much is the late enrolment fee?');
    expect(cleanRewrite('   ')).toBeNull();
  });
});
