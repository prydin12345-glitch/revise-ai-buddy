import { afterEach, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup, within } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import ExamInProgress from '@/pages/ExamInProgress';
import { sanitiseQuestionText } from '../../supabase/functions/_shared/plain-notation';
const fixture = vi.hoisted(() => ({
    pending:false, self:false, canSelfMark:true, existing: [] as any[], writes: [] as any[], calls: [] as string[], fail: false, owner: false,
    text: 'The sugar is [ BLANK ].', choicePaper: false as false | 'History' | 'Geography', failChoice: false, failSubmit: false, freezeOnFailure: false, frozen: false,
    selectedParentIds: [] as string[], choiceRevision: 0, choiceDelay: null as Promise<void> | null,
    choiceWrites: [] as { selectedParentIds: string[]; expectedRevision: number }[],
    submissions: [] as { method:string; examId: string; expectedChoiceRevision?: number }[],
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

const geographyQuestions = [
    { id: 'q1', question_number: '1', marks: 36, topic_tag: 'Water and carbon cycles', question_text: 'Describe the water cycle.' },
    { id: 'q2', question_number: '2', marks: 36, topic_tag: 'Hot desert landscapes', question_text: 'Explain desert formation.' },
    { id: 'q3a', question_number: '3(a)', marks: 4, topic_tag: 'Coastal landscapes', question_text: 'Describe coastal processes.', figure_urls: ['/fixtures/coast.png'] },
    { id: 'q3b', question_number: '3(b)', marks: 32, topic_tag: 'Coastal landscapes', question_text: 'Assess coastal management.' },
    { id: 'q4', question_number: '4', marks: 36, topic_tag: 'Glacial landscapes', question_text: 'Explain glacial erosion.' },
    { id: 'q5', question_number: '5', marks: 48, topic_tag: 'Hazards', question_text: 'Assess volcanic hazards.\n| Site | Eruptions |\n|---|---|\n| Island A | 17 |' },
    { id: 'q6', question_number: '6', marks: 48, topic_tag: 'Ecosystems under stress', question_text: 'Explain ecosystem change.' },
].map(question => ({ ...question, root_question_number: question.question_number[0], question_type: 'written',
    correct_answer: 'Private solution', mark_scheme: 'Private marking guide', hint: 'Private hint' }));
const geographySections = [
    { ...choiceSections[0], answerCount: 1 },
    { id: 'c', title: 'Section C', answerCount: 1, parentIds: ['5', '6'] },
];

vi.mock('@/integrations/supabase/client', () => ({ supabase: {
        rpc: async (name:string) => {
            fixture.calls.push(name);
            return {data:null,error:null};
        },
        auth: { getUser: async () => ({ data: { user: { id: 'student' } }, error: null }), getSession: async () => ({ data: { session: null } }) },
        from(table: string) { const q: any = {}; for (const k of ['select', 'eq', 'ilike', 'single', 'maybeSingle', 'order'])
            q[k] = () => q; q.then = (resolve: any) => Promise.resolve({ data: table === 'exams' ? { subject_id: fixture.choicePaper || 'Biology', title: 'Response test' } : null, error: null }).then(resolve); return q; },
        functions: { invoke: async (name: string, args: any) => {
                fixture.calls.push(name);
                if (name === 'get-exam-questions') {
                    return { data: {
                        questions: fixture.choicePaper === 'Geography' ? [...geographyQuestions] : fixture.choicePaper ? [...choiceQuestions] : [{ id: 'q1', question_number: '1', question_type: 'written', question_text: fixture.text, marks: 1 }],
                        canSelfMark: fixture.canSelfMark, existingAnswers: fixture.existing, submission: {
                            status: fixture.pending || fixture.self ? 'submitted' : fixture.frozen ? 'marking_failed' : 'in_progress',
                            marking_method: fixture.self ? 'self' : fixture.pending ? 'pending' : null, exam_started_at: '2026-03-10T12:00:00Z' }, isTeacher: fixture.owner,
                        timer: fixture.timer,
                        ...(fixture.choicePaper ? {
                            choiceSections: fixture.choicePaper === 'Geography' ? geographySections : choiceSections,
                            choiceTotalMarks: fixture.choicePaper === 'Geography' ? 120 : 80,
                            selectedParentIds: fixture.selectedParentIds,
                            choiceRevision: fixture.choiceRevision,
                        } : {}),
                    }, error: null };
                }
                if (name === 'question-response' && args.body.action === 'save_exam_choices') {
                    const { selectedParentIds, expectedRevision } = args.body;
                    fixture.choiceWrites.push({ selectedParentIds, expectedRevision });
                    if (fixture.choiceDelay) await fixture.choiceDelay;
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
                if (name === 'save-exam-progress' && fixture.timer && typeof args.body.timeRemainingSeconds === 'number') {
                    fixture.timer.time_remaining_seconds = args.body.timeRemainingSeconds;
                }
                if (name === 'submit-exam') {
                    fixture.submissions.push(args.body);
                    if (args.body.method === 'freeze' && !fixture.failSubmit) {
                        fixture.pending = true;
                        return {data:{success:true,method:'pending',frozen:true},error:null};
                    }
                    if (args.body.method === 'self' && (!fixture.failSubmit || fixture.freezeOnFailure)) {
                        fixture.pending = false;
                        fixture.self = true;
                        if (!fixture.failSubmit) return {data:{success:true,method:'self',frozen:true},error:null};
                    }
                    if (fixture.failSubmit) {
                        fixture.frozen = fixture.freezeOnFailure;
                        return { data: null, error: new Error('network') };
                    }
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
const open = (path = '/exam/exam1') => render(<MemoryRouter initialEntries={[path]}><Routes><Route path="/exam/:examId" element={<ExamInProgress />}/><Route path="/exam/:examId/review" element={<div>Exam review</div>}/><Route path="/exam/:examId/self-mark" element={<div>Self marking page</div>}/><Route path="/my-exams" element={<div>My exams</div>}/></Routes></MemoryRouter>);
const chooseAI = async () => {
    fireEvent.click(await screen.findByRole('button', { name: 'Ready to submit' }));
    expect(fixture.submissions).toEqual([]);
    fireEvent.click(await screen.findByRole('button', { name: 'Choose AI marking' }));
};
afterEach(() => {
    cleanup();
    fixture.pending = false;
    fixture.self = false;
    fixture.canSelfMark = true;
    fixture.existing = [];
    fixture.writes = [];
    fixture.fail = false;
    fixture.owner = false;
    fixture.calls = [];
    fixture.text = 'The sugar is [ BLANK ].';
    fixture.choicePaper = false;
    fixture.failChoice = false;
    fixture.frozen = false;
    fixture.freezeOnFailure = false;
    fixture.choiceDelay = null;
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
it('preserves an unfenced function with nested indentation in the sitting', async () => {
    const source = ['def somme(n):', '    s = 0', '    for i in range(n):', '        s += i ** 2', '    return s'].join('\n');
    fixture.text = sanitiseQuestionText(['Voici une fonction.', source, 'Calculer le résultat pour $n=4$.'].join('\n'));
    const { container } = open();
    await waitFor(() => expect(container.querySelector('pre code')?.textContent).toBe(source));
    expect(container.querySelector('annotation')?.textContent).toBe('n=4');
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
    expect(screen.queryByRole('button', { name: 'View or change choices' })).toBeNull();
    expect(screen.queryByRole('navigation', { name: 'Current exam route' })).toBeNull();
    fireEvent.click(screen.getAllByRole('button', { name: /Submit exam/i })[0]);
    await chooseAI();
    await waitFor(() => expect(fixture.writes.some(x => x.answerText === '{"blank_0":"glucose"}')).toBe(true));
});
it('hands in the final flags independently of any answer or report', async () => {
    open();
    const flag = await screen.findByRole('button',{name:/Flag .* for review/i});
    fireEvent.click(flag);
    fireEvent.click(flag);
    fireEvent.click(flag);
    await waitFor(()=>expect(fixture.calls.filter(c=>c==='save_exam_flag')).toHaveLength(3));
    expect(fixture.writes).toHaveLength(0);
    fireEvent.change(screen.getByPlaceholderText('answer'),{target:{value:'glucose'}});
    fireEvent.click(screen.getAllByRole('button',{name:/Submit exam/i})[0]);
    await chooseAI();
    await waitFor(()=>expect(fixture.submissions[0]).toMatchObject({flaggedQuestionIds:['q1']}));
    expect(fixture.calls).not.toContain('student_mark_reports');
});
it('submits a just-edited blank even before its debounce fires', async () => {
    open();
    fireEvent.change(await screen.findByPlaceholderText('answer'), { target: { value: 'glucose' } });
    const buttons = screen.getAllByRole('button', { name: /Submit exam/i });
    fireEvent.click(buttons[0]);
    await chooseAI();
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
    await chooseAI();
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

const button = (name: string | RegExp) => screen.getByRole('button', { name });
const click = (name: string | RegExp) => fireEvent.click(button(name));
const routeNav = () => screen.getByRole('navigation', { name: 'Current exam route' });
function expectRoute(...ids: number[]) {
    expect(within(routeNav()).getAllByRole('button').map(b => b.textContent)).toEqual(ids.map(id => `Q${id}`));
}
function preview(id: number) {
    const view = button(new RegExp(`^View Question ${id}\\b`));
    fireEvent.click(view);
    expect(view).toHaveAttribute('aria-current', 'true');
    return within(screen.getByRole('region', { name: 'Read-only question preview' }));
}
async function choose(id: number) {
    preview(id);
    click(`Choose Question ${id}`);
    await waitFor(() => expect(button(`Answer Q${id}`)).toBeEnabled());
}
async function showChoices() {
    click('View or change choices');
    await screen.findByRole('navigation', { name: 'Current exam route' });
}

it('counts whole question groups for a History-style paper and submits its saved selection revision', async () => {
    fixture.choicePaper = 'History';
    sessionStorage.setItem('exam:exam1:user:student:draft:q4', JSON.stringify({
        version: 1, examId: 'exam1', ownerId: 'student', draft: { version: 1, text: { finalAnswer: 'Old draft' } },
    }));
    open();
    expect(await screen.findByText(/Choose two · 0 of 2 selected/)).toBeInTheDocument();
    await choose(2);
    await choose(3);
    preview(4);
    expect(screen.queryByRole('button', { name: 'Choose Question 4' })).toBeNull();
    expect(button('Replace Q2 with Q4')).toBeEnabled();
    expect(button('Replace Q3 with Q4')).toBeEnabled();
    expectRoute(1, 2, 3);
    click('Answer Question 1');
    const strip = within(await screen.findByRole('navigation', { name: 'Exam questions' }));
    const progress = () => strip.getAllByRole('button').map(item => item.getAttribute('aria-label')?.replace('Go to question ', ''));
    expect(progress()).toEqual(['1, not answered', '2, 0 of 2 parts answered', '3, not answered']);
    expect(fixture.choiceWrites).toEqual([
        { selectedParentIds: ['2'], expectedRevision: 0 },
        { selectedParentIds: ['2', '3'], expectedRevision: 1 },
    ]);

    fireEvent.change(screen.getByPlaceholderText('Type your answer here…'), { target: { value: 'Interpretations answer' } });
    expect(progress()[0]).toBe('1, answered');
    click('Next question');
    await screen.findByText('Assess their long-term significance.');
    const [partA, partB] = screen.getAllByPlaceholderText('Type your answer here…');
    fireEvent.change(partA, { target: { value: 'Impact answer' } });
    expect(progress()[1]).toBe('2, 1 of 2 parts answered');
    fireEvent.change(partB, { target: { value: 'Significance answer' } });
    expect(progress()[1]).toBe('2, 2 of 2 parts answered');
    click('Next question');
    await screen.findByText('Assess the role of political opposition.');
    fireEvent.change(screen.getByPlaceholderText('Type your answer here…'), { target: { value: 'Opposition answer' } });
    expect(progress()).toEqual(['1, answered', '2, 2 of 2 parts answered', '3, answered']);
    fireEvent.click(screen.getAllByRole('button', { name: 'Submit exam' })[0]);
    const dialog = await screen.findByRole('main', {name: 'Review your answers'});
    expect(within(dialog).getByText("You've answered the required questions.")).toBeInTheDocument();
    await chooseAI();
    expect(await screen.findByText('Exam review')).toBeInTheDocument();
    expect(fixture.submissions).toMatchObject([{ examId: 'exam1', expectedChoiceRevision: 2 }]);
    expect(fixture.writes.map(write => write.questionId)).not.toContain('q4');
});

it('restores a failed selection after reload and lets a student switch one saved alternative', async () => {
    fixture.choicePaper = 'History';
    fixture.failChoice = true;
    fixture.selectedParentIds = ['2'];
    fixture.choiceRevision = 3;
    const view = open();
    await screen.findByRole('navigation', { name: 'Current exam route' });
    preview(3);
    click('Choose Question 3');
    expect(await screen.findByRole('button', { name: 'Retry saving choices' })).toBeInTheDocument();
    expectRoute(1, 2);
    view.unmount();
    fixture.failChoice = false;
    open();
    await waitFor(() => expectRoute(1, 2, 3));
    preview(4);
    click('Replace Q2 with Q4');
    await waitFor(() => expect(button('Answer Q4')).toBeEnabled());
    expectRoute(1, 3, 4);
    expect(fixture.choiceWrites).toEqual([
        { selectedParentIds: ['2', '3'], expectedRevision: 3 },
        { selectedParentIds: ['2', '3'], expectedRevision: 3 },
        { selectedParentIds: ['3', '4'], expectedRevision: 4 },
    ]);
});

it('submits the current saved choice revision when the timer expires with a slot unused', async () => {
    fixture.choicePaper = 'History';
    fixture.selectedParentIds = ['2'];
    fixture.choiceRevision = 4;
    fixture.timer = { enabled: true, duration_minutes: 150, time_remaining_seconds: 1 };
    open();
    expect(await screen.findByText('Choose how to mark your exam', {}, { timeout: 3500 })).toBeInTheDocument();
    expect(fixture.submissions.every(s => s.method === 'freeze')).toBe(true);
    expect(screen.queryByRole('button', {name: 'Back to review'})).toBeNull();
    expect(fixture.submissions).toMatchObject([{ examId: 'exam1', expectedChoiceRevision: 4, timeTakenSeconds: expect.any(Number) }]);
    expect(fixture.choiceWrites).toEqual([]);
});

it('keeps an expired choice paper locked after a failed auto-submission and reload', async () => {
    fixture.choicePaper = 'History';
    fixture.failSubmit = true;
    fixture.selectedParentIds = ['2'];
    fixture.choiceRevision = 4;
    fixture.timer = { enabled: true, duration_minutes: 150, time_remaining_seconds: 1 };
    const view = open();
    await waitFor(() => expect(fixture.submissions).toHaveLength(1), { timeout: 3500 });
    expect(await screen.findByText(/Time is up/i)).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Read-only question preview' })).toBeNull();
    expect(sessionStorage.getItem('exam:exam1:user:student:choice-time-expired')).toBe('true');
    view.unmount();
    fixture.failSubmit = false;
    fixture.timer.time_remaining_seconds = 30;
    open();
    expect(await screen.findByText(/Time is up/i)).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Read-only question preview' })).toBeNull();
    expect(await screen.findByText('Choose how to mark your exam', {}, { timeout: 3500 })).toBeInTheDocument();
    expect(fixture.submissions.every(s => s.method === 'freeze')).toBe(true);
    expect(screen.queryByRole('button', {name: 'Back to review'})).toBeNull();
    expect(fixture.submissions).toMatchObject([
        { examId: 'exam1', expectedChoiceRevision: 4 },
        { examId: 'exam1', expectedChoiceRevision: 4 },
    ]);
    expect(sessionStorage.getItem('exam:exam1:user:student:choice-time-expired')).toBeNull();
});

it('previews every Geography alternative before choosing, while the clock runs, then submits the unchanged route', async () => {
    fixture.choicePaper = 'Geography';
    fixture.timer = { enabled: true, duration_minutes: 150, time_remaining_seconds: 8950 };
    open();
    expect(await screen.findByText('Read the options before you choose')).toBeInTheDocument();
    expect(screen.getByText('2:29:10')).toBeInTheDocument();
    for (const id of [2, 3, 4, 5, 6]) {
        const panel = preview(id);
        const parts = geographyQuestions.filter(question => question.root_question_number === String(id));
        expect(panel.getByRole('heading')).toHaveTextContent(parts[0].topic_tag);
        expect(panel.getByText(/Not selected/)).toHaveTextContent(id < 5 ? '36 marks' : '48 marks');
        parts.forEach((question, index) => {
            if (index > 0) click('Next part');
            expect(panel.getByText(question.question_text.split('\n')[0])).toBeInTheDocument();
            if (question.id === 'q3a') expect(panel.getByRole('img', { name: 'Figure 1' })).toHaveAttribute('src', '/fixtures/coast.png');
            if (question.id === 'q5') expect(panel.getByRole('table')).toHaveTextContent(/Site.*Eruptions.*Island A.*17/);
            expect(panel.queryByRole('textbox')).toBeNull();
            expect(panel.queryByText(/Private/)).toBeNull();
        });
        expectRoute(1);
    }
    expect(fixture.choiceWrites).toEqual([]);
    expect(fixture.writes).toEqual([]);
    expect(await screen.findByText(/^2:29:0\d$/, {}, { timeout: 2500 })).toBeInTheDocument();

    click('Go to Q1');
    await screen.findByText('Describe the water cycle.');
    expect(screen.queryByRole('button', { name: 'Next question' })).toBeNull();
    await showChoices();
    await choose(3);
    await choose(6);
    expectRoute(1, 3, 6);
    click('Answer Question 1');
    await screen.findByText('Describe the water cycle.');
    click('Next question');
    await screen.findByText('Describe coastal processes.');
    fireEvent.change(screen.getAllByPlaceholderText('Type your answer here…')[0], { target: { value: 'Waves break on the shore.' } });
    click('Next question');
    await screen.findByText('Explain ecosystem change.');
    click('Previous question');
    expect(await screen.findByDisplayValue('Waves break on the shore.')).toBeInTheDocument();
    click('Submit exam');
    const dialog = await screen.findByRole('main', {name: 'Review your answers'});
    expect(dialog).toHaveTextContent(/Q1.*Q3.*Q6/);
    expect(dialog).toHaveTextContent(/120 marks/);
    expect(dialog).toHaveTextContent('Waves break on the shore.');
    expect(dialog).not.toHaveTextContent(/Private solution|Private hint|Private marking guide/);
    expect(dialog).not.toHaveTextContent('Explain glacial erosion.');
    await chooseAI();
    await screen.findByText('Exam review');
    expect(fixture.selectedParentIds).toEqual(['3', '6']);
    expect(fixture.submissions).toMatchObject([{ examId: 'exam1', expectedChoiceRevision: 2 }]);
    expect(fixture.writes.some(write => write.questionId === 'q3a' && write.answerText === 'Waves break on the shore.')).toBe(true);
});

it('switches optional Geography questions without dropping drafts, and waits for a final switch before submission', async () => {
    fixture.choicePaper = 'Geography';
    fixture.timer = { enabled: true, duration_minutes: 150, time_remaining_seconds: 4200 };
    const view = open();
    await screen.findByRole('navigation', { name: 'Current exam route' });
    await choose(3);
    await choose(6);
    click('Answer Question 3');
    await screen.findByText('Describe coastal processes.');
    fireEvent.change(screen.getAllByPlaceholderText('Type your answer here…')[0], { target: { value: 'Coastal draft' } });
    await showChoices();
    const panel = preview(4);
    expect(panel.getByText(/Not selected/)).toBeInTheDocument();
    expect(button(/View Question 3/)).toHaveTextContent(/Selected.*Draft saved/);
    expectRoute(1, 3, 6);
    expect(fixture.choiceWrites).toHaveLength(2);
    click('Switch to Question 4');
    expect(await screen.findByText(/Q3 draft is saved/)).toHaveTextContent(/won’t be marked unless you switch back/);
    expectRoute(1, 4, 6);
    expect(fixture.existing).toContainEqual({ question_id: 'q3a', answer_text: 'Coastal draft' });

    // The timer on the server may lag the just-saved choice when a tab refreshes.
    const remaining = (await screen.findByText(/^1:09:\d\d$/, {}, { timeout: 2500 })).textContent!;
    fireEvent(window, new Event('beforeunload'));
    view.unmount();
    fixture.timer.time_remaining_seconds = 4200;
    open();
    await screen.findByRole('navigation', { name: 'Current exam route' });
    expect(screen.getByText(remaining)).toBeInTheDocument();
    expectRoute(1, 4, 6);
    preview(3);
    expect(screen.queryByDisplayValue('Coastal draft')).toBeNull();
    click('Switch to Question 3');
    await waitFor(() => expect(button('Answer Q3')).toBeEnabled());
    click('Answer Q3');
    expect(await screen.findByDisplayValue('Coastal draft')).toBeInTheDocument();

    await showChoices();
    preview(4);
    let resolve!: () => void;
    fixture.choiceDelay = new Promise(done => { resolve = done; });
    fixture.writes = [];
    click('Switch to Question 4');
    click('Submit exam');
    const dialog = await screen.findByRole('main', {name: 'Review your answers'});
    expect(dialog).toHaveTextContent(/Q1.*Q4.*Q6/);
    expect(dialog).toHaveTextContent(/120 marks/);
    expect(dialog).not.toHaveTextContent('Coastal draft');
    await chooseAI();
    await waitFor(() => expect(fixture.choiceWrites).toHaveLength(5));
    expect(fixture.submissions).toEqual([]);
    resolve();
    await screen.findByText('Exam review');
    expect(fixture.selectedParentIds).toEqual(['4', '6']);
    expect(fixture.submissions).toMatchObject([{ examId: 'exam1', expectedChoiceRevision: 5 }]);
    expect(fixture.writes.map(write => write.questionId)).not.toContain('q3a');
});

it('shows a failed switch instead of submitting the old Geography option, even with Submit already confirmed', async () => {
    fixture.choicePaper = 'Geography';
    fixture.selectedParentIds = ['3', '6'];
    fixture.choiceRevision = 2;
    fixture.failChoice = true;
    let resolve!: () => void;
    fixture.choiceDelay = new Promise(done => { resolve = done; });
    open();
    await screen.findByRole('navigation', { name: 'Current exam route' });
    preview(4);
    click('Switch to Question 4');
    click('Submit exam');
    await chooseAI();
    resolve();
    expect(await screen.findByRole('button', { name: 'Retry saving choices' })).toBeEnabled();
    expectRoute(1, 3, 6);
    expect(fixture.choiceWrites).toHaveLength(1);
    expect(fixture.submissions).toEqual([]);
    fixture.failChoice = false;
    click('Retry saving choices');
    await waitFor(() => expectRoute(1, 4, 6));
    expect(fixture.submissions).toEqual([]);
});

it('flags missing Geography choices and allows incomplete submission without filling gaps', async () => {
    fixture.choicePaper = 'Geography';
    open();
    await screen.findByRole('navigation', { name: 'Current exam route' });
    await choose(6);
    preview(2);
    click('Submit exam');
    const dialog = await screen.findByRole('main', {name: 'Review your answers'});
    expect(dialog).toHaveTextContent('Q1 → Q6');
    expect(dialog).toHaveTextContent('120 marks');
    expect(dialog).toHaveTextContent(/Section B.*None selected.*1 required choice missing/);
    expect(dialog).toHaveTextContent(/Section C.*Q6/);
    await chooseAI();
    await screen.findByText('Exam review');
    expect(fixture.selectedParentIds).toEqual(['6']);
    expect(fixture.choiceWrites).toHaveLength(1);
    expect(fixture.submissions).toMatchObject([{ examId: 'exam1', expectedChoiceRevision: 1 }]);
});

it('keeps an explicit teacher preview read-only and lets the teacher read compulsory questions', async () => {
    fixture.choicePaper = 'History';
    fixture.owner = true;
    open('/exam/exam1?mode=preview');
    await screen.findByRole('navigation', { name: 'Current exam route' });
    preview(4);
    expect(screen.queryByRole('button', { name: 'Choose Question 4' })).toBeNull();
    click('Go to Q1');
    expect(await screen.findByText('Evaluate the three interpretations.')).toBeVisible();
    expect(screen.getByPlaceholderText('Type your answer here…')).toBeDisabled();
    await showChoices();
    expect(fixture.choiceWrites).toEqual([]);
    expect(fixture.writes).toEqual([]);
});

it('carries the provisional timer across the first refresh and rejects a different choice revision before saving responses', async () => {
    fixture.choicePaper = 'History';
    fixture.timer = { enabled: true, duration_minutes: 150, time_remaining_seconds: 9000 };
    sessionStorage.setItem('exam:exam1:user:student:timer:start', '8400');
    open();
    expect(await screen.findByText('2:20:00')).toBeVisible();
    expect(sessionStorage.getItem('exam:exam1:user:student:timer:start')).toBeNull();
    await choose(2);
    fixture.choiceRevision++;
    fixture.selectedParentIds = ['3'];
    click('Submit exam');
    await chooseAI();
    fireEvent.click(await screen.findByRole('button', { name: 'Reload choices' }));
    await waitFor(() => expectRoute(1, 3));
    expect(fixture.submissions).toEqual([]);
    expect(fixture.writes).toEqual([]);
});

it('keeps the submitted route locked if the marking response fails after the server froze it', async () => {
    fixture.choicePaper = 'Geography';
    fixture.selectedParentIds = ['4', '6'];
    fixture.choiceRevision = 5;
    fixture.failSubmit = true;
    fixture.freezeOnFailure = true;
    open();
    await screen.findByRole('navigation', { name: 'Current exam route' });
    click('Submit exam');
    await chooseAI();
    expect(await screen.findByText('Marking interrupted')).toBeVisible();
    expect(screen.queryByRole('button', { name: /Switch to/ })).toBeNull();
    fixture.failSubmit = false;
    click('Retry submission');
    await screen.findByText('Exam review');
    expect(fixture.submissions.map(s => s.expectedChoiceRevision)).toEqual([5, 5]);
    expect(fixture.choiceWrites).toEqual([]);
});

it('reviews, edits and self-submits the latest work with an unchanged optional route', async () => {
    fixture.choicePaper = 'Geography';
    fixture.selectedParentIds = ['3','6'];
    fixture.choiceRevision = 8;
    fixture.existing = [
        {question_id:'q3a',answer_text:'Previous coast answer'},
        {question_id:'q4',answer_text:'Unselected draft'},
    ];
    fixture.timer = { enabled:true, duration_minutes:150, time_remaining_seconds:122 };
    open();
    await screen.findByRole('navigation', {name:'Current exam route'});
    click('Submit exam');
    const review = await screen.findByRole('main',{name:'Review your answers'});
    expect(review).toHaveTextContent('Previous coast answer');
    expect(review).not.toHaveTextContent('Unselected draft');
    expect(within(review).getAllByText('Unanswered')).toHaveLength(3);
    expect(within(review).getAllByText('Answered')).toHaveLength(1);
    expect(screen.getByRole('timer')).toHaveTextContent('2:02');
    click('Edit question 3(a)');
    fireEvent.change(await screen.findByDisplayValue('Previous coast answer'), {target:{value:'Edited response'}});
    click('Submit exam');
    expect(await screen.findByText('Edited response')).toBeVisible();
    click('Ready to submit');
    expect(screen.getByText('0 credits')).toBeVisible();
    click('Back to review');
    expect(screen.getByText('Edited response')).toBeVisible();
    expect(fixture.submissions).toEqual([]);
    click('Ready to submit');
    click('Choose self-marking');
    expect(await screen.findByText('Self marking page')).toBeVisible();
    expect(fixture.submissions).toMatchObject([{method:'self',expectedChoiceRevision:8}]);
    expect(fixture.writes.some(a=>a.answerText==='Edited response')).toBe(true);
    expect(fixture.writes.some(a=>a.questionId==='q4')).toBe(false);
    expect(fixture.choiceWrites).toEqual([]);
});

it('locks an expired compulsory exam during review, resumes the method step, and submits only once on repeated clicks', async () => {
    fixture.timer = {enabled:true, duration_minutes:90, time_remaining_seconds:1};
    const view = open();
    fireEvent.change(await screen.findByPlaceholderText('answer'), {target:{value:'sucrose'}});
    fireEvent.click(screen.getAllByRole('button',{name:/submit exam/i})[0]);
    expect(await screen.findByText('sucrose')).toBeVisible();
    expect(await screen.findByText('Choose how to mark your exam',{}, {timeout:3500})).toBeVisible();
    expect(fixture.submissions.map(s=>s.method)).toEqual(['freeze']);
    expect(screen.queryByRole('button',{name:'Back to review'})).toBeNull();
    view.unmount();
    const count = fixture.writes.length;
    open();
    const mark = await screen.findByRole('button',{name:'Choose AI marking'});
    expect(screen.queryByRole('timer')).toBeNull();
    fireEvent.click(mark);
    fireEvent.click(mark);
    expect(await screen.findByText('Exam review')).toBeVisible();
    expect(fixture.submissions.map(s=>s.method)).toEqual(['freeze','ai']);
    expect(fixture.writes).toHaveLength(count);
});

it('recovers a lost self-submission receipt without exposing answers for editing', async () => {
    fixture.failSubmit = true;
    fixture.freezeOnFailure = true;
    const view = open();
    await screen.findByPlaceholderText('answer');
    fireEvent.click(screen.getAllByRole('button',{name:/submit exam/i})[0]);
    click('Ready to submit');
    click('Choose self-marking');
    expect(await screen.findByText('Self marking page')).toBeVisible();
    view.unmount();
    open();
    expect(await screen.findByText('Self marking page')).toBeVisible();
    expect(fixture.submissions.map(s=>s.method)).toEqual(['self']);
});

it('keeps self-marking unavailable while tutor criteria are withheld', async () => {
    fixture.canSelfMark = false;
    open();
    await screen.findByPlaceholderText('answer');
    fireEvent.click(screen.getAllByRole('button',{name:/submit exam/i})[0]);
    click('Ready to submit');
    expect(button('Choose self-marking')).toBeDisabled();
    expect(button('Choose AI marking')).toBeEnabled();
    expect(fixture.submissions).toEqual([]);
});

it('counts down, switches to time spent on a click, and counts up when there is no limit', async () => {
    fixture.text = 'State the function of a ribosome.';
    fixture.timer = { enabled: true, duration_minutes: 90, time_remaining_seconds: 5400 };
    const timed = open();
    const left = await screen.findByRole('button', { name: /^Time left 1:29:5\d\. Show time spent$/ }, { timeout: 4500 });
    fireEvent.click(left);
    fireEvent.click(await screen.findByRole('button', { name: /^Time spent 0:0\d\. Show time left$/ }));
    expect(screen.getByRole('button', { name: /^Time left 1:29:5\d\. Show time spent$/ })).toBeInTheDocument();
    timed.unmount();
    fixture.timer = null;
    open();
    await waitFor(() => expect(screen.getByRole('group', { name: 'Time spent' })).toHaveTextContent(/^0:0[2-9]$/), { timeout: 4500 });
    expect(screen.queryByRole('button', { name: /Show time/ })).toBeNull();
    expect(fixture.calls).not.toContain('submit-exam');
});

it('carries on from the time already spent when an exam with no limit is reopened, and forgets it once submitted', async () => {
    fixture.text = 'State the function of a ribosome.';
    const key = 'exam:exam1:user:student:time-spent';
    const clock = () => screen.findByRole('group', { name: 'Time spent' });
    localStorage.setItem(key, JSON.stringify({ attempt: '2026-03-10T12:00:00Z', seconds: 30 }));
    const first = open();
    expect(await clock()).toHaveTextContent(/^0:3[01]$/);
    await waitFor(() => expect(JSON.parse(localStorage.getItem(key)!).seconds).toBeGreaterThanOrEqual(32), { timeout: 4500 });
    first.unmount();
    const second = open();
    expect(await clock()).toHaveTextContent(/^0:3[2-9]$/);
    fireEvent.change(screen.getByPlaceholderText('Type your answer here…'), { target: { value: 'Makes proteins' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Submit exam' })[0]);
    await screen.findByRole('main', { name: 'Review your answers' });
    await chooseAI();
    await screen.findByText('Exam review');
    expect(localStorage.getItem(key)).toBeNull();
    second.unmount();
});

it.each([
    ['an earlier sitting', 'exam:exam1:user:student:time-spent', '2025-01-01T09:00:00Z'],
    ['another student on this device', 'exam:exam1:user:someone-else:time-spent', '2026-03-10T12:00:00Z'],
])('does not pick up the time from %s', async (_, key, attempt) => {
    fixture.text = 'State the function of a ribosome.';
    localStorage.setItem(key, JSON.stringify({ attempt, seconds: 900 }));
    open();
    expect(await screen.findByRole('group', { name: 'Time spent' })).toHaveTextContent(/^0:0\d$/);
});

it('never uses the time spent on this device for a timed exam', async () => {
    fixture.text = 'State the function of a ribosome.';
    fixture.timer = { enabled: true, duration_minutes: 90, time_remaining_seconds: 3600 };
    const key = 'exam:exam1:user:student:time-spent';
    localStorage.setItem(key, JSON.stringify({ attempt: '2026-03-10T12:00:00Z', seconds: 30 }));
    open();
    fireEvent.click(await screen.findByRole('button', { name: /^Time left (1:00:00|59:5\d)\. Show time spent$/ }));
    expect(screen.getByRole('button', { name: /^Time spent 30:0\d\. Show time left$/ })).toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem(key)!).seconds).toBe(30);
});
