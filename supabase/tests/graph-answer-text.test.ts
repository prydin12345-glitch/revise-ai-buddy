// @vitest-environment node
import { expect, it } from 'vitest';
import { asksForGraphExpression, richGraphMatch } from '../functions/_shared/graph-answer-text';
import { equation } from '../functions/_shared/math-response';
import { runMarker } from './marking-runtime-fixture';

it('only opts explicit expression prompts into the editor for generic text fields', () => {
  expect(asksForGraphExpression('Write down the equation of the line')).toBe(true);
  expect(asksForGraphExpression('Give the domain in set notation')).toBe(true);
  expect(asksForGraphExpression('Describe the effect of changing the equation.')).toBe(false);
});

it('keeps expression structure and falls back to the old comparator for plain answers', () => {
  expect(richGraphMatch('Y = X', ['y = x'])).toBeUndefined();
  expect(richGraphMatch('y = ' + equation('x^{2}'), ['y=x^2'])).toBe(true);
  expect(richGraphMatch(equation('y=x^{2+1}'), ['y=x^2+1'])).toBe(false);
  expect(richGraphMatch(equation('x\\ge 2'), ['x ≥ 2'])).toBe(true);
  expect(richGraphMatch(equation('y=\\frac12'), ['y = 1/2'])).toBe(true);
  expect(richGraphMatch(equation('y=2\\frac12'), ['y = 21/2'])).toBe(false);
  expect(richGraphMatch(equation('A'), ['a'])).toBe(false);
});

it.each([
  ['y = f(x + 1)', 2],
  [equation('y=f\\left(x+1\\right)'), 2],
  [equation('y=x^{2}'), 2],
  [equation('y=f\\left(x-1\\right)'), 0],
])(
  'matches graph transformations and listed alternatives without a model call (%s)',
  async (textAnswer, score) => {
    const answer = JSON.stringify({
      _type: 'graph_transformation',
      version: 1,
      partAnswers: { c: { textAnswer } },
    });
    const { response, requests, grades } = await runMarker('grade-practice-question', {
      rows: [{
        answer,
        marks: 2,
        question_text: 'Write the equation.',
        question_type: 'graph_transformation',
        correct_answer: JSON.stringify({
          parts: [{
            id: 'c',
            questionType: 'equation',
            marks: 2,
            correctAnswer: { textAnswer: 'y = f(x + 1)', alternatives: ['y=x^2'] },
          }],
        }),
      }],
    });
    expect(response.status).toBe(200);
    expect(requests).toHaveLength(0);
    expect(grades[0]).toMatchObject({ score, answer_text: answer });
  },
);

it('does not award an equation mark for just matching the first number', async () => {
  const answer = JSON.stringify({
    _type: 'graph_interpretation',
    version: 1,
    answers: { a: equation('y=2x+9'), b: equation('x^{2}') },
  });
  const { requests, grades } = await runMarker('grade-practice-question', {
    rows: [{
      answer,
      marks: 2,
      question_type: 'graph_interpretation',
      question_text: 'Write both equations.',
      correct_answer: JSON.stringify({
        interpretationFields: [
          { id: 'a', type: 'text', correctAnswer: 'y = 2x + 1' },
          { id: 'b', type: 'text', correctAnswer: 'x^2' },
        ],
      }),
    }],
  });
  expect(requests).toHaveLength(0);
  expect(grades[0]).toMatchObject({ score: 1, answer_text: answer });
});
