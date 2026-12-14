// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { validateMathsContentIntegrity } from '../functions/_shared/maths-content-integrity';

const vectorContext = String.raw`The positions of two particles at time \(t\) are \(\mathbf{p}=\begin{pmatrix}10\\5\end{pmatrix}+t\begin{pmatrix}-3\\-5\end{pmatrix}\) and \(\mathbf{q}=\begin{pmatrix}0\\0\end{pmatrix}\).`;
const vectors = (claim: string, context = vectorContext) => [
  { question_number: '10', question_text: context },
  { question_number: '10(a)', question_text: `Show that the squared distance between the particles is ${claim}.` },
];

describe('deterministic checks on displayed mathematics', () => {
  it.each([
    String.raw`\(d^2=34t^2-90t+125\)`,
    String.raw`\(d=\sqrt{34t^2-90t+125}\)`,
    String.raw`\(34t^2-90t+125\)`,
  ])('rejects a vector distance whose squared linear term should be −110t (%s)', claim => {
    const [issue] = validateMathsContentIntegrity(vectors(claim));
    expect(issue).toMatchObject({ questionNumber: '10(a)', code: 'incorrect_vector_distance' });
    expect(issue.detail).toContain('-110');
  });

  it.each([
    String.raw`\(d^2=125-110t+34t^2\)`,
    String.raw`\(d=\sqrt{34t^2-110t+125}\)`,
    'd² = 34t² − 110t + 125',
  ])('accepts an equivalent correct vector distance expression %s', claim => {
    expect(validateMathsContentIntegrity(vectors(claim))).toEqual([]);
  });

  it('compares affine coordinates in unit-vector form', () => {
    const context = String.raw`The positions are \(\mathbf p=(10-3t)\mathbf i+(5-5t)\mathbf j\) and \(\mathbf q=0\mathbf i+0\mathbf j\).`;
    const issues = validateMathsContentIntegrity(vectors('d² = 34t² − 90t + 125', context));
    expect(issues).toContainEqual(expect.objectContaining({ code: 'incorrect_vector_distance' }));
  });

  it('leaves incomplete vector contexts and unrelated equations undecided', () => {
    expect(validateMathsContentIntegrity(vectors(String.raw`\(d^2=34t^2-90t+125\)`, 'Only the position p=(10-3t,5-5t) is known.'))).toEqual([]);
    expect(validateMathsContentIntegrity([{ question_number: '10(a)', context: vectorContext,
      task: 'Use these positions to find the distance. Show that the speed squared satisfies v^2 = 34t - 5.' }])).toEqual([]);
  });

  it('does not treat affine velocities as position vectors', () => {
    expect(validateMathsContentIntegrity(vectors('d² = 34t² − 90t + 125',
      'The velocities are p=(10-3t,5-5t) and q=(0,0).'))).toEqual([]);
  });

  const model = String.raw`The concentration model is \(C=80e^{-0.25t}\).`;
  it.each([
    String.raw`Show that \(\ln C = 80 - 0.25t\).`,
    String.raw`Show that \(\ln C = \ln(80) + 0.25t\).`,
  ])('rejects an incorrect logarithmic linearisation %s', question => {
    expect(validateMathsContentIntegrity([{
      question_number: '6(a)', context: model, task: question,
    }])).toContainEqual(expect.objectContaining({ questionNumber: '6(a)', code: 'incorrect_log_transform' }));
  });

  it('preserves correct natural-log working and checks the persisted answer', () => {
    const task = String.raw`Show that \(\ln C = \ln(80) - 0.25t\).`;
    expect(validateMathsContentIntegrity([{ question_number: 6, context: model, task }])).toEqual([]);
    expect(validateMathsContentIntegrity([{ question_number: 6, context: model, task,
      correct_answer: 'ln C = ln(80) + 0.25t' }])).toContainEqual(expect.objectContaining({ questionNumber: '6', code: 'incorrect_log_transform' }));
  });

  it('does not block an explicit claim the student is asked to challenge', () => {
    expect(validateMathsContentIntegrity([{ question_number: '6', context: model,
      task: 'A student claims ln C = 80 - 0.25t. Explain why the claim is incorrect.' }])).toEqual([]);
  });
});
