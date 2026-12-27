// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { runMarker } from './marking-runtime-fixture';
import { equation, joinAnswer, MIXED_FORMAT } from '../functions/_shared/math-response';

describe.each(['submit-exam', 'grade-practice-question'] as const)('%s original math content', (entry) => {
  const practice = entry === 'grade-practice-question';
  const question = {
    marks: 3,
    question_text: 'Find half of 1 m in metres. Show your working.',
    correct_answer: '0.5 m',
    answer_format: MIXED_FORMAT,
  };
  const body = { answerFormat: MIXED_FORMAT };
  const working = 'Divide by two. ' + equation('\\frac{1}{2}');
  it.each(
    [
      [working, equation('0.5') + ' m', 3],
      [working, '', 2],
      ['', equation('2') + ' m', 0],
      [equation('\\frac{1}{\\placeholder{}}'), '', 1],
    ] as const,
  )('delivers the fields once and preserves a simulated %s / %s grade', async (w, a, score) => {
    const answer = joinAnswer(w, a);
    const { response, grades, requests } = await runMarker(entry, {
      body,
      rows: [{ ...question, answer, answer_latex: 'stale representation' }],
      grade: () => ({
        score,
        feedback: 'Simulated marking.',
        [practice ? 'is_correct' : 'isCorrect']: score === 3,
      }),
    });
    expect(response.status).toBe(200);
    expect(requests).toHaveLength(1);
    expect(requests[0].messages[0].content).toContain('never infer missing operands');
    expect(JSON.parse(requests[0].messages[1].content).studentWork).toEqual({ working: w, answer: a });
    expect(grades[0].score).toBe(score);
    if (practice) expect(grades[0].answer_text).toBe(answer);
  });
  it('never requests a grade for an untouched template', async () => {
    const { requests, grades, response } = await runMarker(entry, {
      body,
      rows: [{ ...question, answer: joinAnswer(equation('\\frac{\\placeholder{}}{\\placeholder{}}'), '') }],
    });
    expect(requests).toHaveLength(0);
    if (practice) expect(response.status).toBe(422);
    else expect(grades[0].score).toBe(0);
  });
});
