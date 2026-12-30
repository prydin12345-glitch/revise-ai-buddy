import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { MemoryRouter, useNavigate, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PaperLibrary } from '@/components/library/PaperLibrary';
import { WorkspaceContext, WorkspaceStore } from '@/hooks/use-workspace-session';
import { inPaperDateRange, compareLastAccessed, emptyReason, folderNote, folderSummary, inLibraryTab, libraryScores, paperDate, paperFolders, paperStage, progressBlocks, type LibraryPaper, type LibraryTab } from '@/lib/paper-library-model';
import { TOO_CLOSE, wheelDistance, wheelPointFor } from '@/lib/setup-colours';

const paper = (id: string, subject: string, stage: LibraryPaper['stage'] = 'todo'): LibraryPaper => ({ id, subject, title: `Paper ${id}`, stage });
const subjects = [{ subject_name: 'Biology', subject_color: '#2563EB' }, { subject_name: 'Composition', previous_names: ['Music'], subject_color: '#A855F7' }];

describe('library folders', () => {
  it('files papers by subject in the student’s order, with unfinished work on top', () => {
    const folders = paperFolders([paper('a', 'Music'), paper('b', 'biology', 'marked'), paper('c', 'Biology')], subjects, true);
    expect(folders.map(folder => [folder.name, folder.papers.map(item => item.id)])).toEqual([['Biology', ['c', 'b']], ['Composition', ['a']]]);
    expect(paperFolders([paper('b', 'Biology', 'marked'), paper('c', 'Biology')], subjects, false)[0].papers.map(item => item.id)).toEqual(['b', 'c']);
  });
  it('gives set work in a subject they have not added its own colour', () => {
    const added = paperFolders([paper('a', 'Plumbing')], subjects, true)[2];
    expect(added.name).toBe('Plumbing');
    for (const own of subjects) expect(wheelDistance(wheelPointFor(added.colour), wheelPointFor(own.subject_color))).toBeGreaterThanOrEqual(TOO_CLOSE);
  });
  it('only counts what the chosen tab shows', () => {
    const papers = [paper('a', 'Biology'), paper('b', 'Biology', 'waiting'), paper('c', 'Biology', 'marked')];
    expect(folderSummary(papers, 'all', false)).toBe('1 to do, 1 being marked, 1 marked');
    expect(folderSummary([], 'todo', false)).toBe('Nothing to do');
    expect(folderSummary([papers[2]], 'marked', false)).toBe('1 marked');
    expect(folderSummary(papers, 'all', true)).toBe('3 found');
    expect(folderNote([papers[2]], 'all', false)).toBe('1 paper');
    expect(folderNote([papers[1]], 'all', false)).toBe('1 waiting');
    expect(emptyReason('todo', { subject: 'Business', search: '', filtered: false })).toBe('You have no Business papers to do.');
  });
  it('sorts papers into tabs and keeps archived ones in the archive', () => {
    expect(paperStage({ published: true, finished: true, waiting: true })).toBe('waiting');
    expect(paperStage({ published: false, finished: false, waiting: false })).toBe('draft');
    const shown = (tab: LibraryTab, item: object) => inLibraryTab(tab, { stage: 'todo', archived: false, starred: false, ...item });
    expect(shown('todo', {})).toBe(true);
    expect(shown('marked', { stage: 'waiting' })).toBe(false);
    expect(shown('starred', { starred: true })).toBe(true);
    expect((['all', 'todo', 'starred', 'archive'] as const).map(tab => shown(tab, { archived: true, starred: true }))).toEqual([false, false, false, true]);
  });
  it('keeps live AI marking out of To do and Marked', () => {
    const stage = paperStage({ published: true, finished: false, waiting: true });
    expect(stage).toBe('waiting');
    const item = {stage, archived:false, starred:false};
    expect(inLibraryTab('all',item)).toBe(true);
    expect(inLibraryTab('todo',item)).toBe(false);
    expect(inLibraryTab('marked',item)).toBe(false);
  });
  it('sorts instants newest first, including same-day visits, legacy dates and missing values', () => {
    const times = ['2026-02-01T05:00:00Z', '2026-02-01T04:00:00Z', '31/01/2026', '05/01/2026', 'Never'];
    expect([...times].reverse().sort(compareLastAccessed)).toEqual(times);
  });
  it('includes the entire final local day and excludes unvisited papers', () => {
    const range = {start:'2026-01-31',end:'2026-01-31'};
    expect(inPaperDateRange(new Date(2026,0,31,23,59,59).toISOString(),range)).toBe(true);
    expect(inPaperDateRange(new Date(2026,1,1).toISOString(),range)).toBe(false);
    expect(inPaperDateRange('Never',range)).toBe(false);
  });
  it('takes scores for the right kind of paper only', () => {
    const row = { subject: 'Biology', title: '', date: '2026-12-01', profileId: null, profileName: '', score: 71.6, earnedMarks: 43, totalMarks: 60 };
    const { scores, waiting } = libraryScores({ attempts: [{ ...row, id: 'a', source: 'exam' }, { ...row, id: 'b', source: 'quiz' }], pending: [{ id: 'c', source: 'exam', subject: 'Biology', profileId: null, date: '' }] }, 'exam');
    expect([...scores]).toEqual([['a', { percent: 72, earned: 43, total: 60, date: '2026-12-01' }]]);
    expect([...waiting]).toEqual(['c']);
  });
  it('reads both date styles and shares progress across at most twelve blocks', () => {
    const now = new Date(2026, 11, 30, 9);
    expect(['30/12/2026', '29/12/2026', '26/12/2026', '01/12/2026', '01/12/2025', 'Never', null].map(value => paperDate(value, now))).toEqual(['Today', 'Yesterday', '4 days ago', '1 Dec', '1 Dec 2025', '', '']);
    expect(progressBlocks(1, 60).filter(Boolean)).toHaveLength(1);
    expect(progressBlocks(30, 60).filter(Boolean)).toHaveLength(6);
    expect(progressBlocks(4, 10)).toHaveLength(10);
  });
});

describe('opening a folder', () => {
  const onCreate = vi.fn();
  function Library() {
    const [tab, setTab] = useState<LibraryTab>('all');
    const [search, setSearch] = useState('');
    const all = [paper('a', 'Biology', 'marked'), paper('b', 'Composition')];
    const papers = all.filter(item => inLibraryTab(tab, { stage: item.stage, archived: false, starred: false }) && item.title.includes(search));
    return <PaperLibrary kind="exam" papers={papers} subjects={subjects} tab={tab} onTab={setTab} search={search} onSearch={setSearch} searched={search} filtered={false} onClearFilters={vi.fn()} todoFirst tools={null} notice={null} loading={false} ready renderPaper={item => <article aria-label={item.title} />} onCreate={onCreate} />;
  }
  function HistoryControls() {
    const navigate = useNavigate();
    const location = useLocation();
    return <><span data-testid="address">{location.pathname + location.search}</span>
      <button onClick={() => navigate(-1)}>Back</button><button onClick={() => navigate(1)}>Forward</button></>;
  }
  beforeEach(() => {
    vi.useFakeTimers(); vi.stubGlobal('scrollTo', vi.fn());
    render(<WorkspaceContext.Provider value={{ ownerId: 'alice', ready: true, store: new WorkspaceStore('alice', 1) }}><MemoryRouter initialEntries={['/my-exams']}><Library /><HistoryControls /></MemoryRouter></WorkspaceContext.Provider>);
  });
  afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.clearAllMocks(); });
  const openFolder = (name: string) => { fireEvent.click(screen.getByRole('button', { name })); act(() => { vi.advanceTimersByTime(400); }); };

  it('restores folder and shelf on Back and Forward and carries the subject across tabs', () => {
    openFolder('Biology, 1 paper');
    expect(screen.getByTestId('address')).toHaveTextContent('/my-exams?subject=Biology');
    fireEvent.click(screen.getByText('Back'));
    expect(screen.getByRole('button', {name: 'Biology, 1 paper'})).toHaveFocus();
    fireEvent.click(screen.getByText('Forward'));
    expect(screen.getByRole('region', {name:'Biology'})).toBeVisible();
    fireEvent.click(screen.getByText('Quizzes'));
    expect(screen.getByTestId('address')).toHaveTextContent('/quizzes?subject=Biology');
    fireEvent.click(screen.getByText('All folders'));
    expect(screen.getByTestId('address').textContent).toBe('/quizzes');
  });
  it('opens one subject at a time and returns focus to its folder', () => {
    openFolder('Biology, 1 paper');
    const folder = screen.getByRole('region', { name: 'Biology' });
    expect(within(folder).getByRole('article', { name: 'Paper a' })).toBeInTheDocument();
    expect(screen.queryByRole('article', { name: 'Paper b' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'All folders' })).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: 'All folders' }));
    expect(screen.getByRole('button', { name: 'Biology, 1 paper' })).toHaveFocus();
  });
  it('hides subjects with nothing to do, and explains an open folder that is empty', () => {
    openFolder('Biology, 1 paper');
    fireEvent.click(screen.getByRole('button', { name: 'To do' }));
    expect(screen.getByRole('status')).toHaveTextContent('Nothing to do');
    expect(screen.getByRole('heading', { name: 'Nothing here yet' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Create exam' }));
    expect(onCreate).toHaveBeenCalledWith('Biology');
    fireEvent.click(screen.getByRole('button', { name: 'All folders' }));
    expect(screen.queryByRole('button', { name: /^Biology/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Composition, 1 to do' })).toBeInTheDocument();
  });
  it('says when a search finds nothing and clears it', () => {
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search exams' }), { target: { value: 'zzz' } });
    expect(screen.getByRole('heading', { name: 'Nothing found' })).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: 'Clear search' })[1]);
    expect(screen.getByRole('button', { name: 'Biology, 1 paper' })).toBeInTheDocument();
  });
});
