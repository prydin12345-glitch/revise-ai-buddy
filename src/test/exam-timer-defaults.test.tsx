import "./qa-launch";
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import CreateExam from '@/pages/CreateExam';
import CreateTutorExam from '@/pages/tutor/CreateTutorExam';
import ExamSettings from '@/pages/ExamSettings';
import TimerSetup from '@/pages/TimerSetup';
import { startingTimer } from '@/lib/exam-timer-defaults';

const db = vi.hoisted(() => ({
  timer: null as { enabled: boolean; duration_minutes: number | null } | null,
  timerError: null as Error | null,
  invoke: vi.fn(),
}));
const profile = (id: string, profile_name: string, time_limit_minutes: number | null) => ({
  id, profile_name, time_limit_minutes, question_count: 10, topics: ['Rivers', 'Coasts'], educational_tier: 'a_level',
});
const profiles = [profile('p90', 'Ninety minutes', 90), profile('p45', 'Forty five', 45), profile('none', 'No limit', null)];

vi.mock('@/integrations/supabase/client', () => ({ supabase: {
  auth: { getUser: async () => ({ data: { user: { id: 'student' } }, error: null }) },
  from(table: string) {
    const query: Record<string, unknown> = {};
    for (const key of ['select', 'eq', 'or', 'ilike', 'order', 'limit']) query[key] = () => query;
    query.maybeSingle = async () => table === 'exam_timer'
      ? { data: db.timerError ? null : db.timer, error: db.timerError } : { data: null, error: null };
    query.then = (resolve: (value: unknown) => void) => Promise.resolve({ data: [], error: null }).then(resolve);
    return query;
  },
  functions: { invoke: db.invoke },
} }));
vi.mock('@/components/dashboard/DashboardLayout', () => ({ DashboardLayout: ({ children }: { children: ReactNode }) => <>{children}</> }));
vi.mock('@/components/dashboard/SubjectSelector', () => ({ SubjectSelector: ({ value, onValueChange }: { value: string; onValueChange: (value: string) => void }) => (
  <select aria-label="Subject" value={value} onChange={event => onValueChange(event.target.value)}>
    <option value="">Choose subject</option><option>Geography</option><option>History</option>
  </select>
) }));
// Positioning a floating panel is very slow in jsdom, so show it in place.
vi.mock('@/components/ui/popover', () => ({
  Popover: ({ children }: { children: ReactNode }) => <>{children}</>,
  PopoverTrigger: ({ children }: { children: ReactNode }) => <>{children}</>,
  PopoverContent: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
vi.mock('@/hooks/useSubjectProfiles', () => ({ useSubjectProfiles: () => ({
  getProfilesForSubject: (subject: string) => subject === 'Geography' ? profiles : [],
  getTopicsForSubject: (subject: string) => subject === 'Geography' ? [{ topic: 'Rivers' }, { topic: 'Coasts' }] : [],
}) }));
vi.mock('@/hooks/useUserSubjects', () => ({ useUserSubjects: () => ({
  getSubjectColor: () => '#3388cc', getSubjectExamBoard: () => null, saveOrUpdateSubject: vi.fn(),
}) }));
vi.mock('@/hooks/useUserPreferences', () => ({ useUserPreferences: () => ({ preferences: {}, loading: false }) }));
vi.mock('@/hooks/useExamNameValidator', () => ({ useExamNameValidator: () => ({ isDuplicate: false, suggestions: [], checkName: vi.fn() }) }));
vi.mock('@/hooks/use-setup-draft', () => ({ useSetupDraft: () => ({ status: 'idle', restored: false, clear: vi.fn() }) }));

// These pages are large: checking every ancestor's visibility for each role
// lookup takes minutes in jsdom.
configure({ defaultHidden: true });

const note = 'Your profile has no time limit. Turn this on to add one for this exam.';
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const subject = (value: string) => fireEvent.change(screen.getByRole('combobox', { name: 'Subject' }), { target: { value } });
const timerSwitch = () => screen.findByRole('switch', { name: 'Enable Timer' });
const minutes = () => screen.queryByPlaceholderText(/minutes|e\.g\., 60/i) as HTMLInputElement | null;

async function choose(name: string | RegExp) {
  subject('Geography');
  const dialog = within(await screen.findByRole('dialog'));
  const row = dialog.queryByRole('button', { name });
  if (row) fireEvent.click(row);
  else {
    fireEvent.click(dialog.getByRole('button', { name: /exam profile|custom profile|saved profile/i }));
    fireEvent.click(await dialog.findByRole('button', { name }));
  }
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
}

async function expectTimer(length: number | null) {
  const control = await timerSwitch();
  if (length === null) {
    expect(control).not.toBeChecked();
    expect(minutes()).toBeNull();
  } else {
    expect(control).toBeChecked();
    expect(minutes()).toHaveValue(length);
  }
}

beforeEach(() => {
  db.timer = null;
  db.timerError = null;
  db.invoke.mockReset();
  db.invoke.mockResolvedValue({ data: {}, error: null });
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() });
  vi.stubGlobal('scrollTo', vi.fn());
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it('starts from the profile, or 60 minutes without one', () => {
  expect(startingTimer(null)).toEqual({ enabled: true, duration: 60 });
  expect(startingTimer({ time_limit_minutes: 90 })).toEqual({ enabled: true, duration: 90 });
  expect(startingTimer({ time_limit_minutes: null })).toMatchObject({ enabled: false });
  expect(startingTimer({ time_limit_minutes: 0 })).toMatchObject({ enabled: false });
});

describe('Create exam', () => {
  it('preselects a library folder without requiring a profile', async () => {
    render(<MemoryRouter initialEntries={['/upload?subject=History']}><CreateExam /></MemoryRouter>);
    await waitFor(() => expect(screen.getByRole('combobox', {name:'Subject'})).toHaveValue('History'));
  });
  const start = () => {
    render(<MemoryRouter><CreateExam /></MemoryRouter>);
    fireEvent.change(screen.getAllByRole('textbox')[0], { target: { value: 'Mock one' } });
  };
  const toSettings = async () => {
    while (!screen.queryByRole('button', { name: /^Step \d: Settings/, current: 'step' })) {
      const step = Number(screen.getByRole('button', { name: /^Step \d:/, current: 'step' }).getAttribute('aria-label')!.match(/\d/)![0]);
      click(/^Next/);
      await screen.findByRole('button', { name: new RegExp(`^Step ${step + 1}:`), current: 'step' });
    }
    await timerSwitch();
  };
  const toBasics = async () => {
    click(/^Step 1:/);
    await screen.findByRole('combobox', { name: 'Subject' });
    await waitFor(() => expect(screen.queryByRole('switch', { name: 'Enable Timer' })).toBeNull());
  };
  const badgeTime = () => screen.findByLabelText('Time limit (minutes)');
  const setBadge = async (value: string) => fireEvent.change(await badgeTime(), { target: { value } });

  it('is on at 60 minutes with no profile, and can be switched off', async () => {
    start(); subject('History'); await toSettings();
    await expectTimer(60);
    expect(screen.queryByText(note)).toBeNull();
    fireEvent.click(await timerSwitch());
    await expectTimer(null);
    expect(screen.queryByText(note)).toBeNull();
  });

  it('is off with a note for a profile with no limit, and a time set by hand wins', async () => {
    start(); await choose(/No limit/); await toSettings();
    await expectTimer(null);
    await waitFor(() => expect(screen.getByText(note)).toBeVisible()); // once the step has slid in
    fireEvent.click(await timerSwitch());
    fireEvent.change(minutes()!, { target: { value: '25' } });
    expect(screen.queryByText(note)).toBeNull();
    await toBasics();
    expect(await badgeTime()).toHaveValue(25);
  });

  it('uses the profile limit, and never carries it to the next profile or to none', async () => {
    start(); await choose(/Ninety/); await toSettings(); await expectTimer(90);
    await toBasics(); await choose(/Forty five/); expect(await badgeTime()).toHaveValue(45);
    await setBadge('70');
    await choose(/No limit/); expect(await badgeTime()).toHaveValue(null);
    await toSettings(); await expectTimer(null);
    await toBasics(); await choose(/Ninety/); click('Remove');
    await toSettings(); await expectTimer(60);
  });

  it('keeps the badge and the Settings step on the same timer, and an emptied box goes back to the profile', async () => {
    start(); await choose(/Ninety/);
    await setBadge('30'); await toSettings(); await expectTimer(30);
    await toBasics(); expect(await badgeTime()).toHaveValue(30);
    await setBadge(''); fireEvent.blur(await badgeTime());
    expect(await badgeTime()).toHaveValue(90);
    await toSettings(); await expectTimer(90);
    fireEvent.click(await timerSwitch());
    await toBasics(); expect(await badgeTime()).toHaveValue(null);
  });

  it('turns the timer off again when the box is emptied for a profile with no limit', async () => {
    start(); await choose(/No limit/); await setBadge('30'); await setBadge('');
    await toSettings(); await expectTimer(null);
  });
}, 30000);

it('uses the profile limit on the tutor page too', async () => {
  render(<MemoryRouter><CreateTutorExam /></MemoryRouter>);
  await expectTimer(60);
  await choose(/Ninety/); await expectTimer(90);
  await choose(/No limit/); await expectTimer(null);
  expect(screen.getByText(note)).toBeVisible();
  subject('History'); await expectTimer(60);
}, 30000);

describe.each([
  ['Exam settings', ExamSettings, /Continue to Review/],
  ['Timer set up', TimerSetup, /Continue to Preview/],
] as const)('%s', (_, Page, save) => {
  const open = () => render(<MemoryRouter initialEntries={['/upload/exam1']}><Routes>
    <Route path="/upload/:draftId" element={<Page />} /><Route path="*" element={<p>Saved</p>} />
  </Routes></MemoryRouter>);
  const saved = () => db.invoke.mock.calls.filter(([name]) => name === 'save-exam-timer').map(([, options]) => options.body);

  it('shows the saved timer first, so saving keeps it', async () => {
    db.timer = { enabled: true, duration_minutes: 90 };
    open();
    await waitFor(async () => expect(await timerSwitch()).toBeChecked());
    expect(minutes()).toHaveValue(90);
    click(save);
    await screen.findByText('Saved');
    expect(saved()).toEqual([{ draftId: 'exam1', enabled: true, duration: 90 }]);
  });

  it('stays off when the saved timer is off', async () => {
    db.timer = { enabled: false, duration_minutes: null };
    open();
    await waitFor(async () => expect(await timerSwitch()).toBeEnabled());
    await expectTimer(null);
  });
});

it('leaves the saved timer alone when Exam settings cannot read it', async () => {
  db.timerError = new Error('offline');
  render(<MemoryRouter initialEntries={['/upload/exam1']}><Routes>
    <Route path="/upload/:draftId" element={<ExamSettings />} /><Route path="*" element={<p>Saved</p>} />
  </Routes></MemoryRouter>);
  expect(await screen.findByText(/couldn't load this exam's timer/)).toBeVisible();
  click(/Continue to Review/);
  await screen.findByText('Saved');
  expect(db.invoke.mock.calls.map(([name]) => name)).toEqual(['save-exam-format']);
});
