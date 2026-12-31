import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WorkspaceContext, WorkspaceStore } from '@/hooks/use-workspace-session';
import { paperOrigin } from '@/lib/paper-folder-navigation';
import ExamCover from '@/pages/ExamCover';
import QuizCover from '@/pages/QuizCover';

const fake = vi.hoisted(() => ({
  owner: 'alice', status: '', missingMarks: false, toast: vi.fn(), star: vi.fn(), filters: {} as Record<string, string>,
}));
vi.mock('@/components/dashboard/DashboardLayout', () => ({ DashboardLayout: ({children}) => children }));
vi.mock('@/hooks/use-toast', () => ({ toast: fake.toast }));
vi.mock('@/hooks/useStudentPDF', () => ({ useStudentPDF: () => ({}) }));
vi.mock('@/hooks/useSubjectProfileStats', () => ({
  useSubjectProfileStats: () => ({data: {attempts: [], pending: []}}),
}));
vi.mock('@/hooks/useUserSubjects', () => ({
  useUserSubjects: () => ({ subjects: [{id:'s1',subject_name: 'Maths & Physics', previous_names: ['Old'], subject_color: '#123456'}] }),
}));
vi.mock('@/integrations/supabase/client', () => ({ supabase: {
  auth: {getUser: async () => ({data: {user: {id: 'alice'}}})},
  functions: {invoke: vi.fn().mockResolvedValue({data: {pending: 0}})},
  from(table: string) {
    let action = 'read';
    const filters: Record<string,string> = {};
    const query = {
      eq(key: string, value: string) { filters[key] = value; return query; },
      select: () => query, maybeSingle: () => query, single: () => query, in: () => query,
      range: () => query, order: () => query,
      insert: () => fake.star(),
      update() { action = 'edit'; return query; },
      delete() { action = 'delete'; return query; },
      then(resolve: (result: unknown) => void) {
        if (action !== 'read') {
          fake.filters = filters;
          return resolve({data: {id: filters.id}});
        }
        const item = {id:'paper',user_id:fake.owner,created_at:'2026-01-02',subject_id:'Old',
          status:'published',title:'My paper',set_name:'My paper',question_count:2,exam_topics:[],subtopics:[]};
        const rows: Record<string,unknown> = {
          exams:item, practice_question_sets:item, student_answers:[],
          exam_submission_metadata:fake.status ? {status:fake.status,marking_method:'ai'} : null,
          exam_question_metadata:[{id:'a',exam_id:'paper',marks:4},{id:'b',exam_id:'paper',marks:fake.missingMarks ? null : 8}],
          practice_questions:[{id:'a',set_id:'paper',marks:4},{id:'b',set_id:'paper',marks:fake.missingMarks ? null : 8}],
        };
        resolve({data: rows[table] ?? null, error:null});
      },
    };
    return query;
  },
}}));

function Destination() {
  const {pathname, search} = useLocation();
  return <div data-testid="route">{pathname + search}</div>;
}
let store: WorkspaceStore;
let client: QueryClient;
beforeEach(() => {
  store = new WorkspaceStore('alice');
  client = new QueryClient();
  fake.star.mockReset();
  fake.toast.mockReset();
  fake.status = '';
  fake.missingMarks = false;
  fake.owner = 'alice';
  fake.filters = {};
});
afterEach(() => {cleanup(); client.clear();});

const button = (name: string | RegExp) => screen.getByRole('button', {name});
async function openCover(kind: 'exam' | 'quiz', previous = '/unrelated') {
  const pathname = kind === 'exam' ? '/exam/paper/cover' : '/quizzes/paper/cover';
  const state = paperOrigin(kind, new URL(previous, 'https://example.org'));
  render(<QueryClientProvider client={client}>
    <WorkspaceContext.Provider value={{ownerId:'alice',ready:true,store}}>
      <MemoryRouter initialEntries={[previous, {pathname, state}]}>
        <Routes>
          <Route path="/exam/:examId/cover" element={<ExamCover/>}/>
          <Route path="/quizzes/:setId/cover" element={<QuizCover/>}/>
          <Route path="*" element={<Destination/>}/>
        </Routes>
      </MemoryRouter>
    </WorkspaceContext.Provider>
  </QueryClientProvider>);
  await screen.findByRole('button', {name:'Star'});
}

describe.each(['exam','quiz'] as const)('%s cover', kind => {
  const shelf = kind === 'exam' ? '/my-exams' : '/quizzes';
  it('shows available marks before marking, hides teacher actions and resolves a renamed folder from a direct link', async () => {
    fake.owner = 'teacher';
    await openCover(kind);
    expect(screen.getByText('marks').parentElement).toHaveTextContent('12');
    expect(screen.getByText(/^Set /)).toBeInTheDocument();
    expect(screen.queryByRole('button',{name:/Edit|Delete/})).toBeNull();
    fireEvent.click(button(/Back to Maths/));
    expect(screen.getByTestId('route').textContent).toBe(shelf + '?subject=Maths%20%26%20Physics');
  });
  it('does not show a partial total when a question has unknown marks', async () => {
    fake.missingMarks = true;
    await openCover(kind);
    expect(screen.queryByText(/^marks?$/)).toBeNull();
    if (kind === 'quiz') expect(screen.getByText('About 4')).toBeInTheDocument();
  });
  it('returns to the original folder and retains its filters after a confirmed deletion', async () => {
    const previous = shelf + '?subject=Maths+%26+Physics&keep=yes';
    await openCover(kind, previous);
    fireEvent.click(button('Delete'));
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button',{name:/Yes, delete/}));
    expect((await screen.findByTestId('route')).textContent).toBe(previous);
    expect(fake.filters).toEqual({id:'paper',user_id:'alice'});
  });
  it('locks double clicks, rolls back a failed star and refreshes retained favourites on retry', async () => {
    let release!: () => void;
    fake.star.mockReturnValueOnce(new Promise(resolve => { release = () => resolve({error:{message:'Denied'}}); }))
      .mockResolvedValueOnce({error:null});
    await openCover(kind);
    const star = button('Star');
    fireEvent.click(star);
    expect(star).toBeDisabled();
    fireEvent.click(star);
    await waitFor(() => expect(fake.star).toHaveBeenCalledTimes(1));
    expect(star).toHaveAttribute('aria-pressed','true');
    await act(async () => release());
    expect(star).toHaveAttribute('aria-pressed','false');
    expect(fake.toast).toHaveBeenCalledWith(expect.objectContaining({variant:'destructive'}));
    fireEvent.click(star);
    await waitFor(() => expect(star).toBeEnabled());
    expect(star).toHaveAttribute('aria-pressed','true');
    const ids = kind === 'exam' ? store.get('exams:favouriteExamIds',[]) : store.get('quizzes:favourites',new Set());
    expect([...ids]).toEqual(['paper']);
  });
  it('restores focus after PDF and Edit and refreshes the retained library title', async () => {
    const key = kind === 'exam' ? 'exams:exams' : 'quizzes:practiceSets';
    const title = kind === 'exam' ? 'title' : 'set_name';
    store.set(key,[{id:'paper',[title]:'Old title'}],[]);
    store.set('navigation:' + kind + '-library', {stale:true}, null);
    await openCover(kind);
    const pdf = button('PDF');
    fireEvent.click(pdf);
    fireEvent.click(button('Cancel'));
    await waitFor(() => expect(pdf).toHaveFocus());
    const edit = button('Edit');
    fireEvent.click(edit);
    fireEvent.change(screen.getByRole('textbox'),{target:{value:'Changed'}});
    fireEvent.click(button('Save Changes'));
    await waitFor(() => expect(edit).toHaveFocus());
    expect(fake.filters).toEqual({id:'paper',user_id:'alice'});
    expect(store.get(key,[])).toEqual([expect.objectContaining({[title]:'Changed'})]);
    expect(store.get('navigation:' + kind + '-library',null)).toBeNull();
  });
});

it.each([['marking','Being marked','Check marking'],['marking_failed','Marking stopped','Try again']])(
  'uses the stored %s status independently of statistics', async (status,headline,action) => {
    fake.status = status;
    await openCover('exam');
    expect(screen.getByText(headline)).toBeInTheDocument();
    expect(screen.queryByText('Instructions')).toBeNull();
    fireEvent.click(button(action));
    expect(screen.getByTestId('route').textContent).toBe('/exam/paper/in-progress?mode=student');
  });
