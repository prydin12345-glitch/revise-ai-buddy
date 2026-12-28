import katex from 'katex';
import { expect, it } from 'vitest';
import { alphabet, insertion, keyFace, layout } from '@/components/answer/mathKeys';
import { emptyTemplate, incompleteAnswer, unfinished } from '@/components/answer/expressionStatus';
import { supportsMathsInput } from '@/lib/subjectKind';

it('provides named, typeset keys with operands and complete Latin alphabets', () => {
  for (const keys of Object.values(layout)) {
    expect(new Set(keys.map(([label]) => label)).size).toBe(keys.length);
    for (const [label, value, text] of keys) {
      expect(label && value).toBeTruthy();
      if (!text) {
        const latex = keyFace(value);
        expect(latex).not.toContain('#?');
        expect(() => katex.renderToString(latex, { throwOnError: true, trust: false })).not.toThrow();
      }
    }
  }
  for (const upper of [false, true]) {
    expect(alphabet(upper).map(([, value]) => value).join('')).toBe(
      upper ? 'ABCDEFGHIJKLMNOPQRSTUVWXYZ' : 'abcdefghijklmnopqrstuvwxyz',
    );
  }
  expect(layout.Functions.map(([name]) => name)).toEqual(
    expect.arrayContaining(['sec', 'cosec', 'csc', 'cot']),
  );
});

it('inserts a base at empty, operator and placeholder positions and groups selected expressions', () => {
  for (const key of ['^{#?}', '_{#?}', '^{2}', '^{\\circ}', '!', '^{\\prime}', '\\%']) {
    for (const left of ['', '+', '=', '\\times', '\\placeholder{}']) {
      expect(insertion(key, '', left)).toBe('#?' + key);
    }
    expect(insertion(key, '\\placeholder{}', 'x')).toBe('#?' + key);
    expect(insertion(key, '', 'x')).toBe(key);
    expect(insertion(key, 'x+1', '1')).toBe('\\left(#0\\right)' + key);
  }
  expect(insertion('\\sqrt[#?]{#?}', 'x+1', '1')).toBe('\\sqrt[#?]{#0}');
});

it('distinguishes an untouched scaffold from partial work and complete expressions', () => {
  const hole = '\\placeholder{}';
  for (
    const latex of [
      hole,
      hole + '^2',
      hole + '!',
      hole + '^{\\prime}',
      '\\frac{' + hole + '}{' + hole + '}',
      'e^{' + hole + '}',
    ]
  ) {
    expect(emptyTemplate(latex)).toBe(true);
    expect(unfinished(latex)).toBe(false);
  }
  for (const latex of ['x+', 'x\\times', '^{3}', '\\frac{1}{' + hole + '}', '2^{' + hole + '}']) {
    expect(incompleteAnswer('prose', 'Working \\(' + latex + '\\) cm')).toBe(true);
  }
  for (const latex of ['', 'x^3', '\\sqrt[3]{8}', '\\frac12', '\\int_1^2x\\,\\mathrm{d}x']) {
    expect(unfinished(latex)).toBe(false);
  }
});

it('keeps prose simple and a mathematical question editable in any subject', () => {
  expect(supportsMathsInput('History', { question_type: 'written' })).toBe(false);
  expect(supportsMathsInput('Mathematics', {})).toBe(true);
  expect(supportsMathsInput('Geography', { has_math: true })).toBe(true);
  expect(supportsMathsInput(undefined, { question_type: 'calculation' })).toBe(true);
});
