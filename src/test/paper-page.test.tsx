import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PaperPage, type PaperPageProps } from '@/components/exam/PaperPage';
import { liftedPaper, liftPaper } from '@/lib/paper-lift';
import { examPageWords, paperWhen, quizPageWords, spokenMinutes, timeLeft, type ExamPageInput, type QuizPageInput } from '@/lib/paper-page-model';

const now = new Date();
const daysAgo = (days: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - days, 12).toISOString();
const exam: ExamPageInput = { owned: true, status: 'published', createdAt: daysAgo(1), state: 'not-started', questions: 12, answered: 0, timed: true, minutes: 90, timeLabel: '1hr 30min', lastOpened: 'Never', choices: null, waiting: false };
const quiz: QuizPageInput = { owned: true, createdAt: daysAgo(0), state: 'not-started', questions: 10, answered: 0, difficulty: 'medium', completedAt: null, secondsSpent: 0, lastOpened: 'Never' };
const score = { percent: 70, earned: 56, total: 80, date: daysAgo(6) };
const choices = { sections: [{ id: 'a', title: 'Section A', instruction: 'Answer one question from Q1–Q2', required: 1, marks: 40 }], offered: 2, marks: 40, required: 1 };
const says = ({ headline, note, action }: ReturnType<typeof examPageWords>) => [headline, note, action];

describe('exam page words', () => {
  it('says what to do with each paper', () => {
    expect(says(examPageWords(exam))).toEqual(['Not started', 'Made yesterday', 'Start exam']);
    expect(says(examPageWords({ ...exam, state: 'in-progress', answered: 4, timeLabel: '38min' }))).toEqual(['4 of 12 questions', '38 minutes left', 'Carry on']);
    expect(says(examPageWords({ ...exam, state: 'completed', score }))).toEqual(['56 of 80 marks', 'Finished 6 days ago', 'See results']);
    expect(says(examPageWords({ ...exam, state: 'completed' }))).toEqual(['Finished', '', 'See your answers']);
    expect(says(examPageWords({ ...exam, state: 'completed', waiting: true }))).toEqual(['Being marked', 'Your answers are saved.', 'See your answers']);
    expect(says(examPageWords({ ...exam, state: 'in-progress', waiting: true }))).toEqual(['Being marked', 'Your answers are saved.', 'Check marking']);
  });
  it.each([['pending', 'Choose marking method'], ['self', 'Resume self-marking'], ['upgrading', 'Check AI marking']] as const)('keeps the %s marking step', (markingStep, action) => {
    const words = examPageWords({ ...exam, state: 'in-progress', answered: 12, waiting: true, markingStep });
    expect(says(words)).toEqual(['Handed in', 'Your answers are locked.', action]);
    expect(words.rules).toEqual([]);
    expect(words.blocks).toBeUndefined();
  });
  it('offers no main button on a paper that is not ready or is put away', () => {
    expect(says(examPageWords({ ...exam, status: 'draft' }))).toEqual(['Not ready yet', 'This exam is still being made.', null]);
    expect(examPageWords({ ...exam, status: 'archived' }).action).toBeNull();
  });
  it('never counts saved answers on a choice paper out of every printed question', () => {
    const words = examPageWords({ ...exam, state: 'in-progress', answered: 7, choices, timed: false, minutes: 0, timeLabel: 'No timer', lastOpened: '' });
    expect(words.headline).toBe('7 answers saved');
    expect(words.blocks).toBeUndefined();
    expect(words.facts.map(fact => fact.value)).toEqual(['1 of 2', '40', 'No']);
  });
  it('shows marks only when they are known, and no instructions once finished', () => {
    expect(examPageWords(exam).facts.map(fact => fact.label)).toEqual(['questions', 'minutes']);
    const marked = examPageWords({ ...exam, state: 'completed', score });
    expect(marked.facts.map(fact => `${fact.value} ${fact.label}`)).toEqual(['12 questions', '80 marks', '90 minutes']);
    expect(marked.rules).toEqual([]);
  });
  it('reads dates and times aloud', () => {
    expect(paperWhen('Made', '03/12/2020')).toBe('Made on 3 Dec 2020');
    expect([null, 'Never', '1970-01-01T00:00:00Z'].map(value => paperWhen('Made', value))).toEqual(['', '', '']);
    expect([1, 45, 60, 75, 150].map(spokenMinutes)).toEqual(['1 minute', '45 minutes', '1 hour', '1 hour 15 minutes', '2 hours 30 minutes']);
    expect(['1hr 0min', '0min', 'No timer', 'Locked', 'Completed'].map(timeLeft)).toEqual(['1 hour left', '', '', '', '']);
  });
});

it('says what to do with each quiz', () => {
  expect(says(quizPageWords(quiz))).toEqual(['Not started', 'Made today', 'Start quiz']);
  expect(quizPageWords(quiz).facts.map(fact => `${fact.value} ${fact.label}`)).toEqual(['10 questions', 'About 20 minutes', 'Medium difficulty']);
  expect(says(quizPageWords({ ...quiz, state: 'in-progress', answered: 6, secondsSpent: 1500 }))).toEqual(['6 of 10 questions', '25 minutes so far', 'Carry on']);
  expect(says(quizPageWords({ ...quiz, state: 'completed', completedAt: daysAgo(3) }))).toEqual(['Finished', '3 days ago', 'See your answers']);
  expect(says(quizPageWords({ ...quiz, state: 'completed', completedAt: daysAgo(3), score: { percent: 80, earned: 8, total: 10, date: daysAgo(3) } }))).toEqual(['8 of 10 marks', 'Finished 3 days ago', 'See your answers']);
});

describe('paper page', () => {
  const actions = { onBack: vi.fn(), onStart: vi.fn(), onStar: vi.fn(), onPdf: vi.fn(), onEdit: vi.fn(), onDelete: vi.fn() };
  const paper: NonNullable<PaperPageProps['paper']> = { owned: true, title: 'Biological diversity', subject: 'Biology', colour: '#246746', art: null, level: ['A-Level', 'OCR style'], topics: ['Biodiversity'], starred: false, words: examPageWords(exam) };
  const show = (change: Partial<typeof paper> | null = {}) => render(<PaperPage backLabel="Practice library" {...actions} paper={change && { ...paper, ...change }} />);
  beforeEach(() => vi.useRealTimers());
  afterEach(() => { cleanup(); vi.clearAllMocks(); });

  it('names every button and passes each one on once', () => {
    show();
    for (const [name, action] of [['Back to Biology', 'onBack'], ['Start exam', 'onStart'], ['Star', 'onStar'], ['PDF', 'onPdf'], ['Edit', 'onEdit'], ['Delete', 'onDelete']] as const) {
      fireEvent.click(screen.getByRole('button', { name }));
      expect(actions[action]).toHaveBeenCalledOnce();
    }
    expect(screen.getByRole('heading', { level: 1, name: 'Biological diversity' })).toBeVisible();
    expect(screen.getByText('A-Level, OCR style')).toBeVisible();
    expect(screen.queryByText(/Not set|Generic|%/)).not.toBeInTheDocument();
  });
  it('shows the star as pressed', () => {
    show({ starred: true });
    expect(screen.getByRole('button', { name: 'Star' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Starred')).toBeVisible();
  });
  it('circles a released score and leaves out the main button on a draft', () => {
    const view = show({ words: examPageWords({ ...exam, state: 'completed', score }) });
    expect(screen.getByText('70%')).toBeVisible();
    view.unmount();
    show({ words: examPageWords({ ...exam, status: 'draft' }) });
    expect(within(screen.getByRole('article')).queryByText(/%/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Start/ })).not.toBeInTheDocument();
  });
  it('keeps long topic lists short', () => {
    show({ topics: Array.from({ length: 9 }, (_, index) => `Topic ${index + 1}`) });
    expect(screen.getByText('Topic 6')).toBeVisible();
    expect(screen.queryByText('Topic 7')).not.toBeInTheDocument();
    expect(screen.getByText('3 more')).toBeVisible();
  });
  it('shows a way back, and the picked paper’s name, while it loads', () => {
    const plain = show(null);
    expect(screen.getByRole('button', { name: 'Back to Practice library' })).toBeVisible();
    expect(screen.getByText('Opening your paper…')).toBeInTheDocument();
    plain.unmount();
    liftPaper(document.createElement('button'), { title: 'Picked paper', subject: 'History', colour: '#a33' });
    show(null);
    expect(screen.getByRole('heading', { name: 'Picked paper' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Back to History' })).toBeVisible();
  });
  it('forgets a picked paper after a moment', () => {
    vi.useFakeTimers();
    liftPaper(document.createElement('button'), { title: 'Old', subject: 'History', colour: '#a33' });
    expect(liftedPaper()?.title).toBe('Old');
    vi.advanceTimersByTime(3000);
    expect(liftedPaper()).toBeNull();
  });
});
