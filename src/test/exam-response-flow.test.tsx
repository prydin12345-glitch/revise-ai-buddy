import { afterEach, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup, within } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import ExamInProgress from '@/pages/ExamInProgress';
import { sanitiseQuestionText } from '../../supabase/functions/_shared/plain-notation';
const fixture = vi.hoisted(() => ({
    existing: [] as any[], writes: [] as any[], calls: [] as string[], fail: false, owner: false,
    text: 'The sugar is [ BLANK ].', choicePaper: false, failChoice: false, failSubmit: false,
    selectedParentIds: [] as string[], choiceRevision: 0,
    choiceWrites: [] as { selectedParentIds: string[]; expectedRevision: number }[],
    submissions: [] as { examId: string; expectedChoiceRevision?: number }[],
    timer: null as { enabled: boolean; duration_minutes: number; time_remaining_seconds: number } | null,
}));

const choiceQuestions = [
    { id: 'q1', question_number: '1', root_question_number: '1', marks: 30, question_text: 'Evaluate the three interpretations.' },
    { id: 'q2a', question_number: '2(a)', root_question_number: '2', marks: 10, question_text: 'Explain the impact of the reforms.' },
    { id: 'q2b', question_number: '2(b)', root_question_number: '2', marks: 15, question_text: 'Assess their long-term significance.' },
    { id: 'q3', question_number: '3', root_question_number: '3', marks: 25, question_text: 'Assess the role of political opposition.' },
    { id: 'q4', question_number: '4', root_question_number: '4', marks: 25, question_text: 'Assess the extent of economic change.' },
].map(question => ({ ...question, question_type: 'written' }));
const choiceSections = [{ id: 'b', title: 'Section B', answerCount: 2, parentIds: ['2', '3', '4'] }];

vi.mock('@/integrations/supabase/client', () => ({ supabase: {
        auth: { getUser: async () => ({ data: { user: { id: 'student' } }, error: null }), getSession: async () => ({ data: { session: null } }) },
        from(table: string) { const q: any = {}; for (const k of ['select', 'eq', 'ilike', 'single', 'maybeSingle', 'order'])
            q[k] = () => q; q.then = (resolve: any) => Promise.resolve({ data: table === 'exams' ? { subject_id: fixture.choicePaper ? 'History' : 'Biology', title: 'Response test' } : null, error: null }).then(resolve); return q; },
        functions: { invoke: async (name: string, args: any) => {
                fixture.calls.push(name);
                if (name === 'get-exam-questions') {
                    return { data: {
                        questions: fixture.choicePaper ? [...choiceQuestions] : [{ id: 'q1', question_number: '1', question_type: 'written', question_text: fixture.text, marks: 1 }],
                        existingAnswers: fixture.existing, submission: { status: 'in_progress' }, isTeacher: fixture.owner,
                        timer: fixture.timer,
                        ...(fixture.choicePaper ? {
                            choiceSections, choiceTotalMarks: 80, selectedParentIds: fixture.selectedParentIds,
                            choiceRevision: fixture.choiceRevision,
                        } : {}),
                    }, error: null };
                }
                if (name === 'question-response' && args.body.action === 'save_exam_choices') {
                    const { selectedParentIds, expectedRevision } = args.body;
                    fixture.choiceWrites.push({ selectedParentIds, expectedRevision });
                    if (fixture.failChoice) return { data: null, error: new Error('network') };
                    const conflict = expectedRevision !== fixture.choiceRevision;
                    if (!conflict) {
                        fixture.selectedParentIds = selectedParentIds;
                        fixture.choiceRevision++;
                    }
                    return { data: {
                        selectedParentIds: fixture.selectedParentIds, revision: fixture.choiceRevision, conflict,
                    }, error: null };
                }
                if (name === 'submit-student-answer') {
                    fixture.writes.push(args.body);
                    if (fixture.fail)
                        return { data: null, error: new Error('network') };
                    fixture.existing = fixture.existing.filter(answer => answer.question_id !== args.body.questionId);
                    fixture.existing.push({ question_id: args.body.questionId, answer_text: args.body.answerText });
                }
                if (name === 'submit-exam') {
                    fixture.submissions.push(args.body);
                    if (fixture.failSubmit) return { data: null, error: new Error('network') };
                }
                return { data: { success: true }, error: null };
            } }
    } }));
vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn() }));
vi.stubGlobal('ResizeObserver', class {
    observe() { }
    unobserve() { }
    disconnect() { }
});
Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() });
Object.defineProperty(HTMLElement.prototype, 'scrollTo', { configurable: true, value: vi.fn() });
const open = () => render(<MemoryRouter initialEntries={['/exam/exam1']}><Routes><Route path="/exam/:examId" element={<ExamInProgress />}/><Route path="/exam/:examId/review" element={<div>Exam review</div>}/><Route path="/my-exams" element={<div>My exams</div>}/></Routes></MemoryRouter>);
afterEach(() => {
    cleanup();
    fixture.existing = [];
    fixture.writes = [];
    fixture.fail = false;
    fixture.owner = false;
    fixture.calls = [];
    fixture.text = 'The sugar is [ BLANK ].';
    fixture.choicePaper = false;
    fixture.failChoice = false;
    fixture.failSubmit = false;
    fixture.choiceWrites = [];
    fixture.selectedParentIds = [];
    fixture.choiceRevision = 0;
    fixture.submissions = [];
    fixture.timer = null;
    sessionStorage.clear();
    localStorage.clear();
});
it('renders stored trigonometric and logarithmic function names in the exam player', async () => {
    const trig = String.raw`\sin 5\theta - \cos 12\theta`;
    const logs = String.raw`\log_{2} C + \log_{3} C`;
    fixture.text = sanitiseQuestionText(`Compare $${trig}$ with $${logs}$.`);
    const { container } = open();
    await waitFor(() => {
        const annotations = Array.from(container.querySelectorAll('annotation'), node => node.textContent);
        expect(annotations).toEqual([trig, logs]);
    });
    expect(container.querySelector('.katex-error')).toBeNull();
    expect(container.querySelector('.katex-html')?.textContent).toMatch(/sin.*cos/);
});
it('hydrates an existing inline blank into its input and saves the newest typed value', async () => {
    fixture.existing = [{ question_id: 'q1', answer_text: '{"blank_0":"starch"}' }];
    open();
    const input = await screen.findByDisplayValue('starch');
    fireEvent.change(input, { target: { value: 'glucose' } });
    await waitFor(() => expect(fixture.writes.at(-1)?.answerText).toBe('{"blank_0":"glucose"}'), { timeout: 2500 });
    expect(sessionStorage.getItem('exam:exam1:user:student:draft:q1')).toBeNull();
});
it('keeps a full scoped blank draft on save failure and restores it after reload', async () => {
    fixture.fail = true;
    const view = open();
    const input = await screen.findByPlaceholderText('answer');
    fireEvent.change(input, { target: { value: 'glucose' } });
    const cached = sessionStorage.getItem('exam:exam1:user:student:draft:q1');
    expect(JSON.parse(cached!).draft.blanks).toEqual({ blank_0: 'glucose' });
    await waitFor(() => expect(fixture.writes.length).toBeGreaterThan(0), { timeout: 2500 });
    view.unmount();
    fixture.fail = false;
    open();
    expect(await screen.findByDisplayValue('glucose')).toBeTruthy();
});
it('opens a paper straight into sitting mode for the person who made it', async () => {
    fixture.owner = true;
    open();
    fireEvent.change(await screen.findByPlaceholderText('answer'), { target: { value: 'glucose' } });
    expect(screen.queryByText('Student Mode')).toBeNull();
    fireEvent.click(screen.getAllByRole('button', { name: /Submit exam/i })[0]);
    fireEvent.click(await screen.findByRole('button', { name: /Yes, submit|Submit now|Submit exam/i }));
    await waitFor(() => expect(fixture.writes.some(x => x.answerText === '{"blank_0":"glucose"}')).toBe(true));
});
it('submits a just-edited blank even before its debounce fires', async () => {
    open();
    fireEvent.change(await screen.findByPlaceholderText('answer'), { target: { value: 'glucose' } });
    const buttons = screen.getAllByRole('button', { name: /Submit exam/i });
    fireEvent.click(buttons[0]);
    fireEvent.click(await screen.findByRole('button', { name: /Yes, submit|Submit now|Submit exam/i }));
    await waitFor(() => expect(fixture.writes.some(x => x.answerText === '{"blank_0":"glucose"}')).toBe(true));
});
it('saves a clicked grid cell from the current state and retains clearing it', async () => {
    fixture.text = 'Tick every correct cell.\n| Property | Glycogen | Sucrose | DNA |\n|---|---|---|---|\n| Contains glucose | | | |';
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Contains glucose - Glycogen: not selected' }));
    await waitFor(() => expect(fixture.writes.at(-1)?.answerText).toBe('{"_type":"table_grid","answers":{"contains_glucose":[1]}}'), { timeout: 2500 });
    fireEvent.click(screen.getByRole('button', { name: 'Contains glucose - Glycogen: selected' }));
    await waitFor(() => expect(fixture.writes.at(-1)?.answerText).toBe('{"_type":"table_grid","answers":{"contains_glucose":[]}}'), { timeout: 2500 });
});
it('does not begin marking when a just-edited response fails to save', async () => {
    fixture.fail = true;
    open();
    fireEvent.change(await screen.findByPlaceholderText('answer'), { target: { value: 'glucose' } });
    fireEvent.click(screen.getAllByRole('button', { name: /Submit exam/i })[0]);
    fireEvent.click(await screen.findByRole('button', { name: /Submit exam/i }));
    await waitFor(() => expect(fixture.writes.length).toBeGreaterThan(0));
    expect(fixture.calls).not.toContain('submit-exam');
    expect(JSON.parse(sessionStorage.getItem('exam:exam1:user:student:draft:q1')!).draft.blanks.blank_0).toBe('glucose');
});
it('does not restore a different user local draft', async () => {
    sessionStorage.setItem('exam:exam1:user:student:draft:q1', JSON.stringify({ version: 1, examId: 'exam1', ownerId: 'another-user', draft: { version: 1, blanks: { blank_0: 'private' } } }));
    open();
    expect(await screen.findByPlaceholderText('answer')).toHaveValue('');
});
it('retains a text answer when a blur save fails without an unhandled rejection', async () => {
    fixture.fail = true;
    fixture.text = 'State the function of a ribosome.';
    open();
    const input = await screen.findByPlaceholderText('Type your answer here…');
    fireEvent.change(input, { target: { value: 'Protein synthesis' } });
    fireEvent.blur(input);
    await waitFor(() => expect(fixture.writes.length).toBeGreaterThan(0));
    expect(input).toHaveValue('Protein synthesis');
    expect(JSON.parse(sessionStorage.getItem('exam:exam1:user:student:draft:q1')!).draft.text.finalAnswer).toBe('Protein synthesis');
    expect(fixture.calls).not.toContain('submit-exam');
});

it('counts whole question groups for a History-style paper and submits its saved selection revision', async () => {
    fixture.choicePaper = true;
    sessionStorage.setItem('exam:exam1:user:student:draft:q4', JSON.stringify({
        version: 1, examId: 'exam1', ownerId: 'student', draft: { version: 1, text: { finalAnswer: 'Old draft' } },
    }));
    open();
    expect(await screen.findByText(/Choose 2 of 3 questions to answer/)).toBeInTheDocument();
    expect(screen.getByText('3 required')).toBeInTheDocument();
    expect(screen.getByText('0 answered')).toBeInTheDocument();
    expect(screen.getByText(/80 marks/)).toBeInTheDocument();
    for (const number of [2, 3]) {
        const choice = screen.getByRole('button', { name: `Choose question ${number}` });
        fireEvent.click(choice);
        await waitFor(() => expect(choice).toHaveAttribute('aria-pressed', 'true'));
    }
    expect(screen.getByRole('button', { name: 'Choose question 4' })).toBeDisabled();
    expect(fixture.choiceWrites).toEqual([
        { selectedParentIds: ['2'], expectedRevision: 0 },
        { selectedParentIds: ['2', '3'], expectedRevision: 1 },
    ]);

    fireEvent.change(screen.getByPlaceholderText('Type your answer here…'), { target: { value: 'Interpretations answer' } });
    expect(screen.getByText('1 answered')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Next section/ }));
    await screen.findByText('Assess their long-term significance.');
    const [partA, partB] = screen.getAllByPlaceholderText('Type your answer here…');
    fireEvent.change(partA, { target: { value: 'Impact answer' } });
    expect(screen.getByText('1 answered')).toBeInTheDocument();
    fireEvent.change(partB, { target: { value: 'Significance answer' } });
    expect(screen.getByText('2 answered')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Next section/ }));
    await screen.findByText('Assess the role of political opposition.');
    fireEvent.change(screen.getByPlaceholderText('Type your answer here…'), { target: { value: 'Opposition answer' } });
    expect(screen.getByText('3 answered')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'End Exam Early' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText("You've answered the required questions.")).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: /Submit Exam/ }));
    expect(await screen.findByText('Exam review')).toBeInTheDocument();
    expect(fixture.submissions).toMatchObject([{ examId: 'exam1', expectedChoiceRevision: 2 }]);
    expect(fixture.writes.map(write => write.questionId)).not.toContain('q4');
});

it('restores a failed selection after reload and lets a student switch one saved alternative', async () => {
    fixture.choicePaper = true;
    fixture.failChoice = true;
    fixture.selectedParentIds = ['2'];
    fixture.choiceRevision = 3;
    const view = open();
    fireEvent.click(await screen.findByRole('button', { name: 'Choose question 3' }));
    expect(await screen.findByRole('button', { name: 'Retry saving choices' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Choose question 3' })).toHaveAttribute('aria-pressed', 'false');
    view.unmount();
    fixture.failChoice = false;
    open();
    const question3 = await screen.findByRole('button', { name: 'Choose question 3' });
    await waitFor(() => expect(question3).toHaveAttribute('aria-pressed', 'true'));
    expect(screen.getByRole('button', { name: 'Choose question 4' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Choose question 2' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Choose question 4' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Choose question 4' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Choose question 4' })).toHaveAttribute('aria-pressed', 'true'));
    expect(fixture.choiceWrites).toEqual([
        { selectedParentIds: ['2', '3'], expectedRevision: 3 },
        { selectedParentIds: ['2', '3'], expectedRevision: 3 },
        { selectedParentIds: ['3'], expectedRevision: 4 },
        { selectedParentIds: ['3', '4'], expectedRevision: 5 },
    ]);
});

it('submits the current saved choice revision when the timer expires with a slot unused', async () => {
    fixture.choicePaper = true;
    fixture.selectedParentIds = ['2'];
    fixture.choiceRevision = 4;
    fixture.timer = { enabled: true, duration_minutes: 150, time_remaining_seconds: 1 };
    open();
    expect(await screen.findByText('Exam review', {}, { timeout: 3500 })).toBeInTheDocument();
    expect(fixture.submissions).toMatchObject([{ examId: 'exam1', expectedChoiceRevision: 4, timeTakenSeconds: expect.any(Number) }]);
    expect(fixture.choiceWrites).toEqual([]);
});

it('keeps an expired choice paper locked after a failed auto-submission and reload', async () => {
    fixture.choicePaper = true;
    fixture.failSubmit = true;
    fixture.selectedParentIds = ['2'];
    fixture.choiceRevision = 4;
    fixture.timer = { enabled: true, duration_minutes: 150, time_remaining_seconds: 1 };
    const view = open();
    await waitFor(() => expect(fixture.submissions).toHaveLength(1), { timeout: 3500 });
    expect(await screen.findByRole('button', { name: 'Choose question 3' })).toBeDisabled();
    expect(sessionStorage.getItem('exam:exam1:user:student:choice-time-expired')).toBe('true');
    view.unmount();
    fixture.failSubmit = false;
    fixture.timer.time_remaining_seconds = 30;
    open();
    expect(await screen.findByRole('button', { name: 'Choose question 3' })).toBeDisabled();
    expect(await screen.findByText('Exam review', {}, { timeout: 3500 })).toBeInTheDocument();
    expect(fixture.submissions).toMatchObject([
        { examId: 'exam1', expectedChoiceRevision: 4 },
        { examId: 'exam1', expectedChoiceRevision: 4 },
    ]);
    expect(sessionStorage.getItem('exam:exam1:user:student:choice-time-expired')).toBeNull();
});
