import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import ExamReview from '@/pages/ExamReview';
import StudentExamReview from '@/pages/tutor/StudentExamReview';

const review = vi.hoisted(() => {
  const questions = [36, 36, 36, 36, 48, 48].map((marks, index) => {
    const number = String(index + 1);
    return {
      id: 'q' + number, question_number: number, marks, question_type: 'written',
      question_text: 'Discuss the topic for question ' + number + '.',
      countsTowardsResult: ['1', '4', '6'].includes(number),
    };
  });
  return {
    questions, selectedParentIds: ['4', '6'], scoresHidden: false,
    submission: { status: 'graded', total_score: 84, total_marks: 120, time_taken_seconds: 225 },
    existingAnswers: [
      { question_id: 'q1', answer_text: 'Question one answer', score: 36, is_correct: true },
      { question_id: 'q3', answer_text: 'Retained coastal draft', score: null, is_correct: null },
      { question_id: 'q4', answer_text: 'Question four answer', score: 0, is_correct: false },
      { question_id: 'q6', answer_text: 'Question six answer', score: 48, is_correct: true },
    ],
  };
});

vi.mock('@/integrations/supabase/client', () => ({ supabase: {
  functions: { invoke: async () => ({ data: review, error: null }) },
  from(table: string) {
    return {
      select() { return this; }, eq() { return this; },
      async single() { return { data: table === 'exams' ? { title: 'Mock' } : { display_name: 'Student' } }; },
    };
  },
} }));
vi.mock('@/hooks/use-mobile', () => ({ useIsMobile: () => false }));
vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  review.scoresHidden = false;
});

it('labels the abandoned Q3 draft and excludes it from all marking indicators and mistakes', async () => {
  render(<MemoryRouter initialEntries={['/exam/paper/review']}><Routes>
    <Route path="/exam/:examId/review" element={<ExamReview />} />
  </Routes></MemoryRouter>);
  expect(await screen.findByText('84/120')).toBeInTheDocument();
  expect(screen.getAllByText('Not selected')).toHaveLength(3);
  expect(screen.getByRole('button', { name: /Question 3: not selected/i })).toBeInTheDocument();
  expect(screen.getByText('Saved draft')).toBeInTheDocument();
  expect(screen.getByText('Retained coastal draft')).toBeInTheDocument();
  expect(screen.queryByText('No answer provided')).not.toBeInTheDocument();
  expect(screen.getAllByText('Mark scheme')).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: /All questions/ }));
  fireEvent.click(screen.getByRole('button', { name: /Lost marks\s*1/ }));
  expect(screen.getByText('Question four answer')).toBeInTheDocument();
  expect(screen.queryByText('Retained coastal draft')).not.toBeInTheDocument();
});

it('shows the exact multiline program when reviewing a marked question', async () => {
  const first = review.questions[0];
  const original = first.question_text;
  const source = ['fn square(x: i32) -> i32 {', '    x * x', '}'].join('\n');
  try {
    first.question_text = ['Trace the function.', '```rust', source, '```'].join('\n');
    const { container } = render(<MemoryRouter initialEntries={['/exam/paper/review']}><Routes>
      <Route path="/exam/:examId/review" element={<ExamReview />} />
    </Routes></MemoryRouter>);
    await screen.findByText('Trace the function.');
    expect(container.querySelector('pre code')?.textContent).toBe(source);
  } finally {
    first.question_text = original;
  }
});

it('still labels unselected options when grades are hidden', async () => {
  review.scoresHidden = true;
  render(<MemoryRouter initialEntries={['/exam/paper/review']}><Routes>
    <Route path="/exam/:examId/review" element={<ExamReview />} />
  </Routes></MemoryRouter>);
  expect(await screen.findByText('Scores Hidden')).toBeInTheDocument();
  expect(screen.getAllByText('Not selected')).toHaveLength(3);
  expect(screen.queryByText('84/120')).not.toBeInTheDocument();
  expect(screen.queryByText('Mark scheme')).not.toBeInTheDocument();
});

it('uses the same result and neutral labels for tutor review without showing unsubmitted drafts', async () => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  render(<MemoryRouter initialEntries={['/exam/paper/student/learner']}><Routes>
    <Route path="/exam/:examId/student/:studentId" element={<StudentExamReview />} />
  </Routes></MemoryRouter>);
  expect(await screen.findByText('84/120')).toBeInTheDocument();
  expect(screen.getAllByText('Not selected')).toHaveLength(3);
  expect(screen.queryByText('Retained coastal draft')).not.toBeInTheDocument();
  expect(screen.queryByText('No answer provided')).not.toBeInTheDocument();
  expect(screen.getByText('Question four answer')).toBeInTheDocument();
});

it.each(["student", "tutor", "hidden"])("shows the awarded total and language weighting only after release for %s", async viewer => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  const original = review.submission;
  const submission = {
    ...original, total_score: 16.4, total_marks: 20,
    language_result: { language: "fr", raw_score: 16, weighted_score: 14.4, language_score: 2,
      language_marks: 2, feedback: "Rédaction précise." },
  };
  review.submission = submission;
  review.scoresHidden = viewer === "hidden";
  try {
    const tutor = viewer === "tutor";
    render(<MemoryRouter initialEntries={["/exam/paper/learner"]}><Routes>
      <Route path="/exam/:examId/:studentId" element={tutor ? <StudentExamReview /> : <ExamReview />} />
    </Routes></MemoryRouter>);
    if (review.scoresHidden) {
      expect(await screen.findByText("Scores Hidden")).toBeInTheDocument();
      expect(screen.queryByText("Rédaction précise.")).not.toBeInTheDocument();
      expect(screen.queryByText("16.4/20")).not.toBeInTheDocument();
    } else {
      expect(await screen.findByText("16.4/20")).toBeInTheDocument();
      expect(screen.getByText(/16\/20 → 14.4\/18/)).toBeInTheDocument();
      expect(screen.getByText("Maîtrise de la langue 2/2")).toBeInTheDocument();
      expect(screen.getByText("Rédaction précise.")).toBeInTheDocument();
    }
  } finally {
    review.submission = original;
  }
});

it.each(["student", "tutor", "hidden"])("retains fractional awards and releases scheme warnings only with marks for %s", async viewer => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  const { submission, existingAnswers, questions } = review;
  const warning = "Review advised. The mark scheme may be inconsistent.";
  try {
    review.scoresHidden = viewer === "hidden";
    review.submission = { ...submission, total_score: 87.25 };
    review.questions = questions.map(q => q.id === "q4" ? { ...q, correct_answer: "Old, suspect key" } : q);
    review.existingAnswers = existingAnswers.map(a => a.question_id === "q4"
      ? { ...a, score: 3.25, feedback: "⚠ [Examly] " + warning + "\n\nA valid alternative method." }
      : a.question_id === "q3" ? { ...a, feedback: "⚠ [Examly] Unselected issue\n\nDo not release." } : a);
    render(<MemoryRouter initialEntries={["/exam/paper/learner"]}><Routes>
      <Route path="/exam/:examId/:studentId" element={viewer === "tutor" ? <StudentExamReview /> : <ExamReview />} />
    </Routes></MemoryRouter>);
    if (review.scoresHidden) {
      expect(await screen.findByText("Scores Hidden")).toBeVisible();
      expect(screen.queryByText("87.25/120")).toBeNull();
      expect(screen.queryByText("3.25/36")).toBeNull();
      expect(screen.queryByLabelText("3.25 of 36 marks")).toBeNull();
      expect(screen.queryByText(warning)).toBeNull();
      expect(screen.queryByText("A valid alternative method.")).toBeNull();
    } else {
      expect(await screen.findByText("87.25/120")).toBeInTheDocument();
      expect(viewer === "tutor" ? screen.getByText("3.25/36 marks") : screen.getByLabelText("3.25 of 36 marks")).toBeVisible();
      expect(screen.getByText(warning)).toBeVisible();
      expect(screen.getByText("A valid alternative method.")).toBeVisible();
      if (viewer === "student") expect(screen.getByTitle("Score: 3.25/36")).toBeInTheDocument();
    }
    expect(screen.queryByText(/Unselected issue|Old, suspect key/)).toBeNull();
  } finally {
    Object.assign(review, { submission, existingAnswers, questions });
  }
});
