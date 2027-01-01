import "./qa-launch";
import { OnboardingGuard, clearOnboardingStatus } from '@/components/OnboardingGuard';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Auth from '@/pages/Auth';
import Onboarding from '@/pages/Onboarding';

const mocks = vi.hoisted(() => ({
  complete:false, finish:vi.fn(), signUp: vi.fn(), signIn: vi.fn(), saveUserSubjects: vi.fn(), saveStudyDefaults: vi.fn(), upsert: vi.fn(), insert: vi.fn(), role: 'student',
}));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    rpc:mocks.finish,
    auth: {
      onAuthStateChange:vi.fn(),
      getSession: async () => ({ data: { session: null } }),
      getUser: async () => ({ data: { user: { id: 'u1', email: 'sam@example.com', user_metadata: { first_name: 'Sam', last_name: 'Lee' } } } }),
      signUp: mocks.signUp, signInWithPassword: mocks.signIn,
    },
    from: (table: string) => ({
      select: () => ({ eq: async () => ({data:mocks.complete ? [{
        subjects_completed:true, goals_completed:mocks.role!=='tutor', tutor_profile_completed:mocks.role==='tutor',
        last_step:mocks.role==='tutor'?'tutor_profile':'goals',
      }] : []}) }),
      upsert: async (row: unknown) => { mocks.upsert(table, row); return { error: null }; },
      insert: async (row: unknown) => { mocks.insert(table, row); return { error: null }; },
    }),
  },
}));
vi.mock('@/integrations/lovable', () => ({ lovable: { auth: { signInWithOAuth: vi.fn() } } }));
vi.mock('@/components/onboarding/TutorOnboarding',()=>({default:({onComplete}:{onComplete:()=>void})=>
  <button onClick={()=>{mocks.complete=true;onComplete();}}>Finish tutor setup</button>}));
vi.mock('@/hooks/useUserRole', () => ({ useUserRole: () => ({ primaryRole: mocks.role, loading: false }) }));
vi.mock('@/hooks/useSubjects', () => ({
  useSubjects: () => ({
    subjects: [['bio', 'Biology', 'sciences'], ['mus', 'Music', 'other'], ['mat', 'Mathematics', 'maths'], ['cs', 'Computer Science', 'sciences']]
      .map(([id, name, category]) => ({ id, name, category, slug: id, is_active: true })),
    loading: false, saveUserSubjects: mocks.saveUserSubjects,
  }),
}));
vi.mock('@/lib/save-study-defaults', () => ({ saveStudyDefaults: mocks.saveStudyDefaults }));

const open = (entry: string) => render(
  <MemoryRouter initialEntries={[entry]}>
    <Routes>
      <Route path="/" element={<p>Home page</p>} /><Route path="/auth" element={<Auth />} />
      <Route path="/onboarding" element={<Onboarding />} /><Route path="/dashboard" element={<p>Dashboard page</p>} />
    </Routes>
  </MemoryRouter>,
);
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.role = 'student';
  mocks.complete=false; clearOnboardingStatus();
  mocks.signUp.mockResolvedValue({ data: { user: { id: 'u1' }, session: null }, error: null });
  mocks.saveUserSubjects.mockResolvedValue(true);
  mocks.finish.mockResolvedValue({error:null});
  mocks.saveStudyDefaults.mockResolvedValue('u1');
  window.scrollTo = vi.fn() as never;
});
afterEach(cleanup);

describe('creating an account', () => {
  const fill = (password: string) => {
    type('First name', 'Sam'); type('Last name', 'Lee'); type('Email', 'sam@example.com'); type('Password', password);
  };

  it('uses one password box that can be shown and hidden', () => {
    open('/auth?mode=signup');
    expect(screen.queryByLabelText(/confirm/i)).not.toBeInTheDocument();
    expect(screen.getByLabelText('Password')).toHaveAttribute('type', 'password');
    press('Show password');
    expect(screen.getByLabelText('Password')).toHaveAttribute('type', 'text');
    press('Hide password');
    expect(screen.getByLabelText('Password')).toHaveAttribute('type', 'password');
  });

  it('does not create an account with a short password', async () => {
    open('/auth?mode=signup');
    fill('short');
    press('Create account');
    expect(await screen.findByRole('alert')).toHaveTextContent('Your password needs at least 8 characters.');
    expect(mocks.signUp).not.toHaveBeenCalled();
  });

  it('sends only the student role and asks for the email to be confirmed', async () => {
    open('/auth?mode=signup');
    expect(screen.queryByRole('radio')).toBeNull();
    fill('longenough');
    press('Create account');
    expect(await screen.findByRole('heading', { name: 'Check your email' })).toBeInTheDocument();
    expect(mocks.signUp).toHaveBeenCalledWith(expect.objectContaining({
      email: 'sam@example.com', password: 'longenough', options: expect.objectContaining({ data: { first_name: 'Sam', last_name: 'Lee', signup_role: 'student' } }),
    }));
  });

  it('keeps someone with a wrong password on the log in page', async () => {
    mocks.signIn.mockResolvedValue({ error: new Error('Invalid login credentials') });
    open('/auth?mode=login');
    type('Email', 'sam@example.com'); type('Password', 'wrongpass');
    press('Log in');
    await waitFor(() => expect(mocks.signIn).toHaveBeenCalledOnce());
    expect(screen.getByRole('heading', { name: 'Welcome back' })).toBeInTheDocument();
  });

  it('goes back to the home page', () => {
    open('/auth?mode=login');
    press('Back to the home page');
    expect(screen.getByText('Home page')).toBeInTheDocument();
  });
});

describe('setting up', () => {
  const choose = (name: string) => fireEvent.click(screen.getByRole('checkbox', { name }));

  it('finds subjects by everyday words and adds one that is not listed', async () => {
    open('/onboarding');
    const box = await screen.findByRole('searchbox');
    fireEvent.change(box, { target: { value: 'coding' } });
    expect(screen.getAllByRole('checkbox').map(item => item.getAttribute('aria-label'))).toEqual(['Computer Science']);
    fireEvent.change(box, { target: { value: 'biology' } });
    expect(screen.queryByRole('button', { name: /as my own/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled();
    fireEvent.change(box, { target: { value: 'plumbing' } });
    press(/Add “plumbing” as my own/);
    expect(screen.getByRole('checkbox', { name: 'Plumbing' })).toBeChecked();
  });

  it('goes from subjects to exams to a summary, then finishes without saving a goal', async () => {
    open('/onboarding');
    await screen.findByRole('searchbox');
    choose('Biology'); choose('Mathematics');
    press('Continue');
    const board = await screen.findByLabelText('Exam board');
    expect(mocks.saveUserSubjects).toHaveBeenCalledOnce();
    expect(within(board).queryByRole('option', { name: 'AQA' })).not.toBeInTheDocument();

    type('Curriculum you follow', 'GB'); type('Exam board', 'aqa'); type('Level', 'level3_a_level');
    press('Add exam');
    type('Name of your next Biology exam', 'Practical'); press('Add exam');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('I am preparing for 2 exams.');
    type('Curriculum you follow', 'FR');
    expect(within(screen.getByLabelText('Exam board')).queryByRole('option', { name: 'AQA' })).not.toBeInTheDocument();
    expect(screen.getByText(/^AQA is not used with the France curriculum/)).toBeInTheDocument();

    press('Next: Mathematics');
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Mathematics');
    press('Continue');
    await screen.findByRole('heading', { name: 'You are ready to start.' });
    expect(mocks.saveStudyDefaults).toHaveBeenCalledWith(expect.objectContaining({ region: 'FR', board: '', level: '' }), false);
    expect(within(screen.getByRole('region', { name: 'Biology' })).getByText('Practical')).toBeInTheDocument();
    expect(screen.getByText('sam@example.com')).toBeInTheDocument();

    const before = mocks.saveUserSubjects.mock.calls[0][0][0].subject_color;
    type('Colour', '20');
    press('Go to Examly');
    expect(await screen.findByText('Dashboard page')).toBeInTheDocument();
    expect(mocks.finish).toHaveBeenCalledWith('save_setup_subjects',expect.objectContaining({
      p_role:'student',p_finish:true,p_subjects:[expect.objectContaining({subject_name:'Biology',exams:expect.arrayContaining(['Practical'])}),expect.anything()],
    }));
    expect(mocks.finish.mock.calls[0][1].p_subjects[0].subject_color).not.toBe(before);
    expect(mocks.insert).not.toHaveBeenCalled();
    expect(mocks.upsert).toHaveBeenLastCalledWith('user_onboarding_status', expect.objectContaining({role:'student',profile_completed:true}));
  });

  it('saves subjects once when nothing changes, and stays put when saving fails', async () => {
    mocks.saveUserSubjects.mockResolvedValueOnce(false);
    open('/onboarding');
    await screen.findByRole('searchbox');
    choose('Music');
    press('Continue');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Continue' })).toBeEnabled());
    expect(screen.getByRole('searchbox')).toBeInTheDocument();
    press('Continue');
    await screen.findByLabelText('Exam board');
    press('Skip for now');
    expect(mocks.saveStudyDefaults).not.toHaveBeenCalled();
    press('Go to Examly');
    await screen.findByText('Dashboard page');
    expect(mocks.saveUserSubjects).toHaveBeenCalledTimes(2);
  });

  it('warns when two subjects have almost the same colour', async () => {
    open('/onboarding');
    await screen.findByRole('searchbox');
    choose('Biology'); choose('Music');
    press('Continue');
    await screen.findByLabelText('Exam board');
    press('Skip for now');
    type('Colour', '148');
    expect(screen.getByText(/^Very close to Music\./)).toBeInTheDocument();
  });
});

it.each(['teacher','student','tutor'])('rechecks the guarded dashboard immediately after %s setup',async role=>{
  mocks.role=role;
  mocks.finish.mockImplementationOnce(async()=>{mocks.complete=true;return {error:null}});
  render(<MemoryRouter initialEntries={['/dashboard']}><Routes>
    <Route path="/dashboard" element={<OnboardingGuard><p>Dashboard ready</p></OnboardingGuard>}/>
    <Route path="/onboarding" element={<Onboarding/>}/>
  </Routes></MemoryRouter>);
  if(role==='tutor'){
    fireEvent.click(await screen.findByText('Finish tutor setup'));
  } else {
    fireEvent.click(await screen.findByRole('checkbox',{name:'Biology'}));
    press('Continue');
    await screen.findByLabelText('Exam board');
    press('Skip for now');
    press('Go to Examly');
    await waitFor(()=>expect(mocks.finish).toHaveBeenCalledWith('save_setup_subjects',expect.objectContaining({p_role:role})));
  }
  expect(await screen.findByText('Dashboard ready')).toBeInTheDocument();
});
