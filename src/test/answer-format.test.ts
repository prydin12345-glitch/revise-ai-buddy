import { expect, it, vi } from 'vitest';
import { isQuantitativeSubject, resolvePracticeSubjectName } from '@/lib/subjectKind';
import {
  equation,
  equationIsIncomplete,
  fieldHasContent,
  joinAnswer,
  readRuns,
  restoreField,
  singleLatex,
  splitAnswer,
  writeRuns,
} from '../../supabase/functions/_shared/math-response';
import { clipboardEquation } from '@/components/answer/mathClipboard';
import {
  hasPracticeAnswer,
  practiceDraft,
  practiceSubmission,
  restorePracticeDraft,
} from '@/lib/practice-answer';
import { legacyDraftHasAnswer } from '@/lib/legacy-response-state';
const clipboard = (data: Record<string, string>) =>
  clipboardEquation({ getData: (k: string) => data[k] ?? '' });
const nested = '\\frac{1}{\\sqrt[3]{x^{n+1}}}';
it('round trips newlines, reserved labels, units and matrices', () => {
  const working = 'Line 1\n\nFinal answer:\n' + equation(nested) + ' metres\n\\Final answer:';
  const answer = equation('\\begin{pmatrix}1&2\\\\3&4\\end{pmatrix}');
  expect(splitAnswer(joinAnswer(working, answer))).toEqual({ working, answer });
  for (const s of [working, answer]) expect(writeRuns(readRuns(s))).toBe(s);
  expect(singleLatex(working)).toBeNull();
  expect(singleLatex(equation(nested))).toBe(nested);
  expect(restoreField('old text', 'stale')).toBe('old text');
  expect(restoreField('', nested)).toBe(equation(nested));
});
it('reads text drafts and retains independent plain and math final answers', () => {
  expect(restorePracticeDraft('legacy')).toEqual({ answer: 'legacy', finalAnswer: '' });
  expect(restorePracticeDraft({ text: '', latex: nested })?.answer).toBe(equation(nested));
  for (const finalAnswer of ['0 m', equation(nested)]) {
    const a = { answer: '', finalAnswer };
    expect(restorePracticeDraft(practiceDraft(a))).toEqual(a);
    expect(hasPracticeAnswer(a)).toBe(true);
    expect(splitAnswer(practiceSubmission(a).answerText)).toEqual({ working: '', answer: finalAnswer });
  }
});
it('does not count scaffolds as answers and keeps partial steps', () => {
  const hole = '\\placeholder{}';
  for (
    const latex of [
      '',
      '\\frac{\\placeholder{}}{\\placeholder{}}',
      '\\sqrt[' + hole + ']{' + hole + '}',
      '\\int_{' + hole + '}^{' + hole + '}' + hole + '\\,\\mathrm{d}' + hole,
      '\\begin{pmatrix}' + hole + ' & ' + hole + '\\\\ ' + hole + ' & ' + hole + '\\end{pmatrix}',
    ]
  ) {
    expect(fieldHasContent(equation(latex))).toBe(false);
    expect(hasPracticeAnswer({ answer: '', finalAnswer: equation(latex) })).toBe(false);
    expect(legacyDraftHasAnswer({ version: 1, text: { workingOut: equation(latex), finalAnswer: '' } })).toBe(
      false,
    );
  }
  expect(equationIsIncomplete('\\sqrt{' + hole + '}+2')).toBe(true);
  expect(fieldHasContent(equation('\\sqrt{' + hole + '}+2'))).toBe(true);
});
it('imports nested external mathematics, latex annotations and unicode', () => {
  expect(clipboard({ 'text/plain': equation(nested) })).toBe(nested);
  expect(
    clipboard({
      'text/html': '<math><semantics><mi>x</mi><annotation encoding="application/x-tex">' + nested +
        '</annotation></semantics></math>',
    }),
  ).toBe(nested);
  expect(
    clipboard({
      'application/mathml+xml':
        '<math><mfrac><mn>1</mn><mroot><msup><mi>x</mi><mn>2</mn></msup><mn>3</mn></mroot></mfrac></math>',
    }),
  ).toBe('\\frac{1}{\\sqrt[3]{{x}^{2}}}');
  expect(clipboard({ 'text/plain': '√(x²+π)' })).toBe('\\sqrt{x^{2}+\\pi }');
});
it('leaves ambiguous content as text and ignores untrusted commands or images', () => {
  for (
    const s of [
      'a/b+c',
      'Hello there',
      '\\(\\href{javascript:alert()}{x}\\)',
      '\\(\\htmlClass{abc}{x}\\)',
      '\\(\\def\\a{1}\\a\\)',
      '√xabc',
    ]
  ) {
    expect(clipboard({ 'text/plain': s })).toBeNull();
  }
  for (
    const s of [
      '<script>throw true</script>',
      '<img src=x onerror=alert(1)>',
      '<math><mi>x</mi><unknown/></math>',
    ]
  ) {
    expect(clipboard({ 'text/html': s })).toBeNull();
  }
});
it('preserves working-only steps, a single equation and explicit legacy LaTeX', () => {
  const text = equation('\\frac12');
  expect(practiceSubmission({ answer: text }).answerText).toBe(text);
  expect(splitAnswer(practiceSubmission({ answer: text }, true).answerText)).toEqual({
    working: text,
    answer: '',
  });
  expect(restoreField('flattened', nested, 'latex')).toBe(equation(nested));
  const unsupported = equation('\\href{javascript:alert(1)}{y}');
  expect(readRuns(unsupported)).toEqual([{ kind: 'text', value: unsupported }]);
  expect(clipboard({ 'text/html': '<p>Let <math><mi>x</mi></math> be positive</p>' })).toBeNull();
});

it('distinguishes fixed template tokens from an identical student numerator', () => {
  const h = '\\placeholder{}';
  expect(fieldHasContent(equation(h + '\\times 10^{' + h + '}'))).toBe(false);
  expect(fieldHasContent(equation('\\frac{\\mathrm{d}' + h + '}{\\mathrm{d}' + h + '}'))).toBe(false);
  for (const n of ['10', 'd', '0']) {
    expect(fieldHasContent(equation('\\frac{' + n + '}{' + h + '}'))).toBe(true);
  }
});

const subjectId = 'fe379f06-0222-4e61-8777-4bc935a5a88f';

it('uses the saved practice subject name before a catalogue lookup', async () => {
  const lookup = vi.fn(async () => 'Chemistry');
  for (const set of [
    { subject_id: 'History' },
    { subject_id: subjectId, subject_name: 'History' },
    { subject_id: subjectId, subject: 'History' },
    { subject_id: subjectId, generation_context: { subject_name: 'History' } },
  ]) {
    expect(await resolvePracticeSubjectName(set, lookup)).toBe('History');
  }
  expect(lookup).not.toHaveBeenCalled();
});

it('looks up a subject by its UUID when the saved context contains the same identifier', async () => {
  const lookup = vi.fn(async () => 'Mathematics');
  const name = await resolvePracticeSubjectName({
    subject_id: subjectId,
    generation_context: { subject_name: subjectId },
  }, lookup);
  expect(lookup).toHaveBeenCalledTimes(1);
  expect(lookup).toHaveBeenCalledWith(subjectId);
  expect(isQuantitativeSubject(name)).toBe(true);
});

it('keeps an unresolved subject usable as prose when the catalogue is offline', async () => {
  const offline = async () => { throw new Error('Offline'); };
  expect(await resolvePracticeSubjectName({ subject_id: subjectId }, offline)).toBe('');
});

it('keeps graph expressions in the original JSON contract and ignores emptied parts', () => {
  const graph = (textAnswer: string) => ({ transformationAnswers: { c: { textAnswer } } });
  const practice = (text: string) => ({
    answer: JSON.stringify({ _type: 'graph_transformation', version: 1, partAnswers: graph(text).transformationAnswers }),
  });
  expect(legacyDraftHasAnswer({ version: 1, graph: graph('') })).toBe(false);
  expect(hasPracticeAnswer(practice(''))).toBe(false);
  expect(legacyDraftHasAnswer({ version: 1, graph: { transformationAnswers: { a: { numericAnswer: 0 } } } })).toBe(true);
  expect(legacyDraftHasAnswer({ version: 1, graph: { transformationAnswers: { b: { sketchPoints: [{ x: 0, y: 0 }] } } } })).toBe(true);
  expect(legacyDraftHasAnswer({ version: 1, graph: { graphInterpretationAnswers: { a: false } } })).toBe(true);
  const response = practice(equation('x^{2}'));
  expect(hasPracticeAnswer(response)).toBe(true);
  expect(practiceSubmission(response)).toEqual({ answerText: response.answer, workingOut: '' });
});
