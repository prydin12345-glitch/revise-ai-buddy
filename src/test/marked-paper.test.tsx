import "./qa-launch";
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ReviewAnswer } from '@/components/review/ReviewAnswer';
import { TableGridQuestion, parseMarkdownToTableGrid } from '@/components/exam/TableGridQuestion';
import { ReportButton } from '@/components/review/ReviewBoxes';
import { lostTopics, questionLabel, reviewItems, type Answer, type Question } from '@/lib/exam-review-model';
import { markPoints, splitMarkScheme } from '@/lib/mark-scheme-points';
import ExamReview from '@/pages/ExamReview';

const state = vi.hoisted(() => ({ rpc:vi.fn(), data: {} as any, narrow: false, asked: [] as any[] }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: {
  rpc:state.rpc,
  functions: { invoke: async (name: string, { body }: any) => {
    if (name === 'get-exam-questions') return { data: state.data, error: null };
    state.asked.push([name, body]);
    return { data: { explanation: 'Because of the cell wall.' }, error: null };
  } },
  from: () => ({ select() { return this; }, eq() { return this; }, single: async () => ({ data: { title: 'Paper 2', subject_id: 'Biology' } }) }),
} }));
vi.mock('@/hooks/use-workspace-session',()=>({useWorkspaceSession:()=>({ownerId:'pupil'})}));
vi.mock('@/hooks/useUserSubjects', () => ({ useUserSubjects: () => ({ subjects: [], isLoading: false }) }));
vi.mock('@/hooks/useCreditSummary', () => ({ useCreditActionId: () => ({ start: async () => 'action-1', complete: async () => {} }) }));
vi.mock('@/components/CreditQuote', () => ({ CreditQuote: () => <p>Credits</p> }));
vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn() }));
vi.mock('@/hooks/use-media-query', () => ({ useMediaQuery: () => state.narrow }));

const question = (number: string, marks: number, extra: Partial<Question> = {}): Question => ({ id: `id-${number}`, question_number: number, question_type: 'written', question_text: `Question text ${number}.`, marks, ...extra });
const answer = (number: string, score: number, extra: Partial<Answer> = {}): Answer => ({ question_id: `id-${number}`, answer_text: `My answer to ${number}`, score, is_correct: false, feedback: '', ...extra });
const Where = () => <output data-testid="where">{useLocation().pathname + useLocation().search}</output>;
const open = (query = '') => render(<MemoryRouter initialEntries={['/exam/paper/review' + query]}><Where /><Routes>
  <Route path="/exam/:examId/review" element={<ExamReview />} /><Route path="*" element={null} />
</Routes></MemoryRouter>);
const cards = () => screen.queryAllByRole('article').map(card => card.getAttribute('aria-label'));

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  state.narrow = false;
  state.data = {
    questions: [
      question('1a', 2, { correct_answer: 'Water enters by osmosis (1). The cell becomes turgid (1).', topic_tag: 'Osmosis' }),
      question('1b', 3, { correct_answer: 'No cell wall (1). Water enters (1). It bursts (1).', topic_tag: 'Osmosis' }),
      question('2', 1, { question_type: 'mcq', options: ['Lipase', 'Amylase', 'Protease'], correct_answer: 'B', topic_tag: 'Enzymes' }),
      question('3', 1, { correct_answer: 'Respiration', topic_tag: 'Energy' }),
    ],
    existingAnswers: [answer('1a', 2, { is_flagged: true, feedback: 'Both points are clear.' }), answer('1b', 1), answer('2', 0, { answer_text: 'A', feedback: 'Incorrect. Correct answer: B) Amylase' })],
    submission: { status: 'graded', marking_method: 'ai', total_score: 3, total_marks: 7, time_taken_seconds: 2595 },
  };
});
afterEach(cleanup);

describe('mark scheme points', () => {
  it('splits a scheme only when its points add up to the question', () => {
    expect(splitMarkScheme('Water enters (1). It swells (1).', 2)).toEqual([{ text: 'Water enters', worth: 1 }, { text: 'It swells', worth: 1 }]);
    expect(splitMarkScheme('M1: 24 ÷ 8\nA1: 3 g/cm³', 2)?.map(point => point.worth)).toEqual([1, 1]);
    expect(splitMarkScheme('Water enters (1). It swells (1).', 3)).toBeNull();
    expect(splitMarkScheme('Water enters (1). It swells (1). Allow turgid.', 2)).toBeNull();
    expect(splitMarkScheme('Level 1 (1-2 marks): some description.', 2)).toBeNull();
    expect(splitMarkScheme('f(1) = 4 (1). $g (1) = 2$ (1)', 2)).toBeNull();
    expect(splitMarkScheme('{"correctAnswers":{}}', 1)).toBeNull();
  });

  it('never guesses which points earned a partial mark', () => {
    const scheme = 'Water enters (1). It swells (1).';
    expect(markPoints(scheme, 2, 2)?.map(point => point.earned)).toEqual([1, 1]);
    expect(markPoints(scheme, 2, 0)?.map(point => point.earned)).toEqual([0, 0]);
    expect(markPoints(scheme, 2, 1)?.map(point => point.earned)).toEqual([null, null]);
    expect(markPoints(scheme, 2, null)?.map(point => point.earned)).toEqual([null, null]);
  });

  it('uses saved points only when they agree with the score', () => {
    const saved = [{ text: 'Water enters', earned: 1, worth: 1 }, { text: 'It swells', earned: 0, worth: 1 }];
    expect(markPoints('Anything', 2, 1, saved)?.map(point => point.earned)).toEqual([1, 0]);
    expect(markPoints('Anything', 2, 2, saved)).toBeNull();
  });
});

it('names parts and adds up lost marks without counting questions that were not chosen', () => {
  expect(['1', '2b', '2bii', '3(a)', 'A4'].map(questionLabel)).toEqual(['1', '2(b)', '2(b)(ii)', '3(a)', 'A4']);
  const items = reviewItems([question('1', 4, { topic_tag: 'Cells' }), question('2', 5, { topic_tag: 'Cells', countsTowardsResult: false }), question('3', 2, { topic_tag: 'Cells' })], { 'id-1': answer('1', 1.5) }, false);
  expect(lostTopics(items)).toEqual([{ topic: 'Cells', lost: 4.5, first: 'id-1' }]);
});

describe('the marked paper', () => {
  it('shows every question on a laptop, with marks, feedback and mark scheme', async () => {
    open();
    expect(await screen.findByRole('heading', { name: 'Paper 2' })).toBeInTheDocument();
    expect(cards()).toEqual(['Question 1(a)', 'Question 1(b)', 'Question 2', 'Question 3']);
    expect(screen.getByText('43%')).toBeInTheDocument();
    expect(screen.getByText('3/7')).toBeInTheDocument();
    expect(screen.getByText('43 minutes')).toBeInTheDocument();
    const [first, second, choice, blank] = screen.getAllByRole('article');
    expect(within(first).getByText('Both points are clear.')).toBeInTheDocument();
    expect(within(first).getAllByLabelText('1 of 1 mark')).toHaveLength(2);
    expect(within(first).getByRole('img', { name: 'You flagged this in the exam' })).toBeInTheDocument();
    expect(within(second).getAllByText('1 mark')).toHaveLength(3);
    expect(within(choice).getByText('Your answer').closest('li')).toHaveTextContent('Lipase');
    expect(within(choice).getByText('Correct answer').closest('li')).toHaveTextContent('Amylase');
    expect(within(blank).getByText('No answer provided')).toBeInTheDocument();
    expect(within(blank).getByLabelText('0 of 1 mark', { selector: 'p' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Marked wrong?' })).toBeNull();
  });

  it('shows one question at a time on a phone', async () => {
    state.narrow = true;
    open();
    await screen.findByRole('heading', { name: 'Paper 2' });
    expect(cards()).toEqual(['Question 1(a)', 'Question 1(b)']);
    fireEvent.click(screen.getByRole('button', { name: 'Question 2: 0 of 1 mark' }));
    expect(cards()).toEqual(['Question 2']);
    fireEvent.click(screen.getByRole('button', { name: /Open the summary/ }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Question 1(b): 1 of 3 marks' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(cards()).toEqual(['Question 1(a)', 'Question 1(b)']);
  });

  it('opens a linked question on a phone and keeps filters to matching parts', async () => {
    state.narrow = true;
    open('?q=3');
    await screen.findByRole('heading', { name: 'Paper 2' });
    await waitFor(() => expect(cards()).toEqual(['Question 3']));
    fireEvent.click(screen.getByRole('button', { name: /Open the summary/ }));
    fireEvent.click(screen.getByRole('button', { name: /All questions/ }));
    fireEvent.click(screen.getByRole('button', { name: /Flagged\s*1/ }));
    expect(document.querySelectorAll('article')).toHaveLength(1);
    expect(document.querySelector('article')).toHaveAttribute('aria-label', 'Question 1(a)');
  });

  it('gives nothing away while scores are hidden', async () => {
    state.data.scoresHidden = true;
    state.data.isAssigned = true;
    open();
    expect(await screen.findByText('Scores Hidden')).toBeInTheDocument();
    expect(screen.queryByText(/Mark scheme|Correct answer|Both points|Marks lost|osmosis/)).toBeNull();
    expect(screen.getByText('Lipase').closest('li')).not.toHaveAttribute('data-is');
    expect(screen.getAllByRole('button', { name: 'Ask for help' })).toHaveLength(4);
    expect(screen.queryByRole('button', { name: 'Explain this to me' })).toBeNull();
  });

  it('sends the same request for an explanation, and only when asked', async () => {
    open();
    fireEvent.click((await screen.findAllByRole('button', { name: 'Explain this to me' }))[1]);
    expect(state.asked).toEqual([]);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: ' Why does it burst? ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ask' }));
    expect(await screen.findByText('Because of the cell wall.')).toBeInTheDocument();
    expect(state.asked).toEqual([['explain-answer', { actionId: 'action-1', questionText: 'Question text 1b.', correctAnswer: 'No cell wall (1). Water enters (1). It bursts (1).', studentAnswer: 'My answer to 1b', studentQuery: 'Why does it burst?', options: undefined }]]);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('goes back to the subject folder', async () => {
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Back to your Biology folder' }));
    expect(screen.getByTestId('where')).toHaveTextContent('/my-exams?subject=Biology');
  });
});

it('reports a mark, then changes or undoes it', () => {
  const save = vi.fn(), undo = vi.fn();
  const { rerender } = render(<ReportButton questionId="q" reports={{ notes: {}, save, undo }} />);
  fireEvent.click(screen.getByRole('button', { name: 'Marked wrong?' }));
  fireEvent.change(screen.getByRole('textbox'), { target: { value: ' My method is right ' } });
  fireEvent.click(screen.getByRole('button', { name: 'Report' }));
  expect(save).toHaveBeenCalledWith('q', 'My method is right');
  rerender(<ReportButton questionId="q" reports={{ notes: { q: 'My method is right' }, save, undo }} />);
  fireEvent.click(screen.getByRole('button', { name: 'Reported. Change or undo' }));
  expect(screen.getByRole('textbox')).toHaveValue('My method is right');
  fireEvent.click(screen.getByRole('button', { name: 'Undo report' }));
  expect(undo).toHaveBeenCalledWith('q');
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('colours the same exam tick as the server and preserves zero-based practice keys',()=>{
  const text='Tick once.\n| Item | True | False |\n| row | | |';
  const q=question('1',1,{question_text:text,question_type:'table_grid',correct_answer:JSON.stringify({correctAnswers:{row:[1]}})});
  const a=answer('1',1,{answer_text:JSON.stringify({_type:'table_grid',answers:{row:[1]}})});
  const {container,rerender}=render(<ReviewAnswer question={q} answer={a} showKey/>);
  const cells=()=>Array.from(container.querySelectorAll('tbody td')).slice(-2);
  expect(cells()[0].querySelector('.bg-green-100')).toBeTruthy();
  expect(container.querySelector('tbody .bg-red-100,tbody .bg-amber-100')).toBeNull();
  rerender(<ReviewAnswer question={q} showKey answer={{...a,answer_text:JSON.stringify({_type:'table_grid',version:2,cells:{row:{2:true}}})}}/>);
  expect(cells()[0].querySelector('.bg-amber-100')).toBeTruthy();
  expect(cells()[1].querySelector('.bg-red-100')).toBeTruthy();
  rerender(<TableGridQuestion questionId="practice" tableData={parseMarkdownToTableGrid(text)!}
    answers={{row:[1]}} correctAnswers={{row:[0]}} onAnswerChange={()=>{}} readOnly showCorrectAnswers/>);
  expect(cells()[0].querySelector('.bg-green-100')).toBeTruthy();
});

it('saves only explicit reports, keeps warnings independent, and dispatches once on leaving',async()=>{
  state.data.markReviewVersion='grade';
  state.data.existingAnswers[0].feedback='Review advised. The mark scheme may be inconsistent.';
  const writes: any[]=[];
  state.rpc.mockImplementation(async (_name,body)=>{
    if(body.p_action==='list') return {data:{
      'id-1a':{revision:0,note:null,opened:false},'id-1b':{revision:0,note:null,opened:false},
      'id-2':{revision:1,note:'Already checked',opened:true},
    }};
    writes.push(body);
    return {data:{}};
  });
  const view=open();
  await screen.findByRole('button',{name:'Report opened'});
  expect(screen.getByRole('button',{name:'Report opened'})).toBeDisabled();
  expect(screen.getAllByRole('button',{name:'Marked wrong?'})).toHaveLength(2);
  expect(writes).toEqual([]);
  for(const q of ['id-1a','id-1b']) {
    fireEvent.click(screen.getAllByRole('button',{name:'Marked wrong?'})[0]);
    fireEvent.click(screen.getByRole('button',{name:'Report'}));
    await waitFor(()=>expect(writes.at(-1)).toMatchObject({p_action:'save',p_question:q,p_note:''}));
  }
  fireEvent.click(screen.getAllByRole('button',{name:'Reported. Change or undo'})[0]);
  fireEvent.click(screen.getByRole('button',{name:'Undo report'}));
  view.unmount();
  await waitFor(()=>expect(writes.map(w=>w.p_action)).toEqual(['save','save','undo','leave']));
  expect(new Set(writes.map(w=>w.p_session)).size).toBe(1);
  expect(writes[2].p_revision).toBe(1);
});
