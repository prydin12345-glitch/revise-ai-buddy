import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { awaitsFinalAnswer, contrast, describeProgress, examColours } from '@/lib/exam-presentation';
import { ExamQuestionStrip } from '@/components/exam/ExamQuestionStrip';
import { QuestionCardShell } from '@/components/quiz/QuestionCardShell';
import { QuestionOptionsMenu } from '@/components/quiz/QuestionOptionsMenu';
import { MathRenderer } from '@/components/MathRenderer';
import { PRESET_COLORS, SUBJECT_COLOR_MAP } from '@/utils/subjectColors';

const written = { marks: 4, question_type: 'written', question_text: 'Solve the equation.' };
const text = (workingOut: string, finalAnswer = '') => ({ version: 1 as const, text: { workingOut, finalAnswer } });

describe('subject colour', () => {
  it('keeps white text readable on every subject colour, and on a missing or broken one', () => {
    for (const colour of [...PRESET_COLORS, ...Object.values(SUBJECT_COLOR_MAP), '#fff', '', null, 'not a colour']) {
      const { bar, accentDark } = examColours(colour);
      expect(contrast(bar, [255, 255, 255])).toBeGreaterThanOrEqual(4.5);
      expect(contrast(accentDark, [23, 25, 28])).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe('orange: working without a final answer', () => {
  it('shows only while the final answer box is empty', () => {
    expect(awaitsFinalAnswer(written, 'Mathematics', text('x = 2'))).toBe(true);
    expect(awaitsFinalAnswer(written, 'Mathematics', text('x = 2', '2'))).toBe(false);
    expect(awaitsFinalAnswer(written, 'Mathematics', text('', '2'))).toBe(false);
    expect(awaitsFinalAnswer(written, 'Mathematics', text('  '))).toBe(false);
    expect(awaitsFinalAnswer(written, 'Mathematics', undefined)).toBe(false);
  });
  it('never shows where there is no final answer box', () => {
    for (const subject of ['English Language', 'English Literature', 'History', 'Biology', 'Geography', '', null])
      expect(awaitsFinalAnswer(written, subject, text('My essay'))).toBe(false);
    expect(awaitsFinalAnswer({ ...written, marks: 2 }, 'Physics', text('8 / 4'))).toBe(false);
    expect(awaitsFinalAnswer({ ...written, question_type: 'mcq' }, 'Physics', text('B'))).toBe(false);
    expect(awaitsFinalAnswer({ ...written, response_definition: {} }, 'Physics', text('x'))).toBe(false);
    expect(awaitsFinalAnswer(written, 'Physics', { ...text('x'), graph: { graphPlottedPoints: [1] } })).toBe(false);
    expect(awaitsFinalAnswer(written, 'Physics', text('drawing:data:image/png;base64,AAAA'))).toBe(false);
  });
  it('stays off for Economics, whose essays also have the box', () => {
    expect(awaitsFinalAnswer({ ...written, marks: 25 }, 'Economics', text('My essay'))).toBe(false);
  });
});

it('describes progress in words, not only in colour', () => {
  expect(describeProgress(['done', 'working', 'empty'])).toBe('1 of 3 parts answered, 1 with working but no final answer');
  expect(describeProgress(['done'])).toBe('answered');
  expect(describeProgress(['empty'])).toBe('not answered');
});

it('draws one segment per part and only reports a different question', () => {
  const onSelect = vi.fn();
  render(<ExamQuestionStrip current={0} onSelect={onSelect} questions={[
    { id: 'a', number: '1', parts: ['done'], flagged: false },
    { id: 'b', number: '2', parts: ['done', 'working', 'empty'], flagged: true },
  ]} />);
  const second = screen.getByRole('button', { name: 'Go to question 2, 1 of 3 parts answered, 1 with working but no final answer, flagged' });
  expect([...second.querySelectorAll('[data-state]')].map(s => s.getAttribute('data-state'))).toEqual(['done', 'working', 'empty']);
  fireEvent.click(screen.getByRole('button', { name: 'Go to question 1, answered' }));
  expect(onSelect).not.toHaveBeenCalled();
  fireEvent.click(second);
  expect(onSelect).toHaveBeenCalledWith(1);
});

it('leaves the practice card layout as it was unless the paper layout is asked for', () => {
  const { container, rerender } = render(<QuestionCardShell parent="2" part="a" marks={3}>Body</QuestionCardShell>);
  expect(container.querySelector('.exam-part')).toBeNull();
  expect(container.querySelector('article')).toHaveAttribute('data-active', 'true');
  expect(screen.getByText('Q2')).toBeInTheDocument();
  rerender(<QuestionCardShell variant="paper" parent="2" part="a" marks={3}>Body</QuestionCardShell>);
  expect(screen.getByRole('heading', { name: 'Part (a)' })).toBeInTheDocument();
  expect(screen.getByText('3 marks')).toBeInTheDocument();
});

it('keeps the full stop on the same line as a short equation without losing any text', () => {
  const { container } = render(<MathRenderer content={'Where $x>0$, find $y$. Cost is $5$, then $z$'} hasMath />);
  const kept = [...container.querySelectorAll('.whitespace-nowrap')].map(e => e.textContent?.slice(-1));
  expect(kept).toEqual([',', '.']);
  expect(container.textContent).toContain(' find ');
  expect(container.textContent).toContain(' Cost is $5$, then ');
});

it('drops Quit from the exam menu only when the top bar has it, and leaves practice alone', async () => {
  const props = { hideNavigation: false, onToggleNavigation: vi.fn(), isFlagged: false, onToggleFlag: vi.fn(), onQuitAndSave: vi.fn(), onSubmitAll: vi.fn() };
  const names = async (extra: object) => {
    const view = render(<QuestionOptionsMenu mode="exam" {...props} {...extra} />);
    fireEvent.keyDown(screen.getByRole('button', { name: 'Question options' }), { key: 'Enter' });
    const items = (await screen.findAllByRole('menuitem')).map(i => [i.textContent, i.className.includes('sm:hidden')]);
    view.unmount();
    return items;
  };
  expect(await names({ exitInTopBar: true })).toEqual([['Hide Navigation', false], ['Flag Question', false], ['Submit Exam', true]]);
  expect(await names({ mode: 'practice' })).toEqual([['Hide Navigation', false], ['Flag Question', false], ['Quit & Save', false], ['Submit All', false]]);
});
