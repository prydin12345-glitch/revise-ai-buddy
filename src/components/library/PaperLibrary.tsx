import { Search, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { MyWorkTabBar } from '@/components/shared/MyWorkTabBar';
import { useRetainedState } from '@/hooks/use-workspace-session';
import { emptyReason, folderNote, folderSummary, LIBRARY_TABS, paperFolders, type FolderSubject, type LibraryPaper, type LibraryTab, type PaperFolder } from '@/lib/paper-library-model';
import { ClosedFolder, EmptyFolder, OpenFolder } from './PaperFolder';

interface Props<T extends LibraryPaper> {
  kind: 'exam' | 'quiz';
  /** Papers for the chosen tab, search and filters, in the chosen order. */ papers: T[];
  subjects: FolderSubject[];
  tab: LibraryTab; onTab(tab: LibraryTab): void;
  search: string; onSearch(value: string): void;
  /** The search that `papers` already reflects. It trails `search` while the student types. */ searched: string;
  filtered: boolean; onClearFilters(): void;
  todoFirst: boolean;
  /** Sort and filter buttons. */ tools: ReactNode;
  notice: ReactNode; loading: boolean; ready: boolean;
  /** The folder gives the paper its subject name and colour. */ renderPaper(paper: T, folder: PaperFolder<T>): ReactNode;
  onCreate(subject?: string): void;
}

/** Papers filed in subject folders. Shared by exams and quizzes; the pages own the data and every action. */
export function PaperLibrary<T extends LibraryPaper>({ kind, papers, subjects, tab, onTab, search, onSearch, searched, filtered, onClearFilters, todoFirst, tools, notice, loading, ready, renderPaper, onCreate }: Props<T>) {
  const [openKey, setOpenKey] = useRetainedState<string | null>('library:folder', null);
  const [opening, setOpening] = useState<string | null>(null);
  const timer = useRef<number>();
  const back = useRef<HTMLButtonElement>(null);
  const shelf = useRef<HTMLDivElement>(null);
  const focusNext = useRef<string | null>(null);

  const query = searched.trim(), searching = !!query;
  const folders = useMemo(() => paperFolders(papers, subjects, todoFirst), [papers, subjects, todoFirst]);
  const open = folders.find(folder => folder.key === openKey);
  const shown = folders.filter(folder => folder.papers.length);

  useEffect(() => () => window.clearTimeout(timer.current), []);
  // Keep the keyboard where the student is: on the back button, or on the folder they just left.
  useEffect(() => {
    const target = focusNext.current;
    focusNext.current = null;
    if (target === 'back') back.current?.focus({ preventScroll: true });
    else if (target) [...shelf.current?.querySelectorAll<HTMLElement>('[data-folder]') ?? []].find(item => item.dataset.folder === target)?.focus();
  }, [openKey]);

  const show = (key: string) => {
    if (opening) return;
    const finish = () => { focusNext.current = 'back'; setOpening(null); setOpenKey(key); window.scrollTo({ top: 0 }); };
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return finish();
    setOpening(key);
    timer.current = window.setTimeout(finish, 300);
  };
  const close = () => { focusNext.current = openKey; setOpenKey(null); };

  const createLabel = kind === 'quiz' ? 'Create quiz' : 'Create exam';
  const nothing = (subject?: typeof open) => (
    <EmptyFolder folder={subject} title={query || filtered ? 'Nothing found' : 'Nothing here yet'} reason={emptyReason(tab, { subject: subject?.name, search: query, filtered })}
      action={query ? <button type="button" className="pl-go" onClick={() => onSearch('')}>Clear search</button>
        : filtered ? <button type="button" className="pl-go" onClick={onClearFilters}>Clear filters</button>
        : (tab === 'all' || tab === 'todo') && <button type="button" className="pl-go" onClick={() => onCreate(subject?.name)}>{createLabel}</button>} />
  );

  return (
    <div className="paper-library">
      <div className="pl-top">
        <h1>Practice library</h1>
        <div className="pl-find">
          <label className="pl-search">
            <Search aria-hidden="true" />
            <input type="search" aria-label={kind === 'quiz' ? 'Search quizzes' : 'Search exams'} placeholder="Search your papers" value={search} onChange={event => onSearch(event.target.value)} />
            {search && <button type="button" aria-label="Clear search" onClick={() => onSearch('')}><X aria-hidden="true" /></button>}
          </label>
          {tools}
        </div>
      </div>
      <div className="pl-bar">
        <div className="pl-words" role="group" aria-label="Show">
          {LIBRARY_TABS.map(item => <button key={item.value} type="button" aria-pressed={tab === item.value} onClick={() => onTab(item.value)}>{item.label}</button>)}
        </div>
        <MyWorkTabBar plain />
      </div>

      {notice}
      {loading ? <LibraryLoading /> : !ready ? null
        : open ? (
          <OpenFolder key={open.key} folder={open} summary={folderSummary(open.papers, tab, searching)} onClose={close} closeRef={back} empty={nothing(open)}>
            {open.papers.map(paper => <div key={paper.id}>{renderPaper(paper, open)}</div>)}
          </OpenFolder>
        ) : shown.length ? (
          <div ref={shelf} className="pl-folders">
            {shown.map(folder => <ClosedFolder key={folder.key} folder={folder} note={folderNote(folder.papers, tab, searching)} opening={opening === folder.key} onOpen={() => show(folder.key)} />)}
          </div>
        ) : nothing()}
    </div>
  );
}

function LibraryLoading() {
  return (
    <div role="status" aria-label="Loading your work" className="pl-folders is-loading">
      {Array.from({ length: 4 }, (_, index) => <span key={index} className="pl-folder" aria-hidden="true"><span className="pl-folder-back" /><span className="pl-folder-front" /></span>)}
      <span className="sr-only">Loading your library…</span>
    </div>
  );
}
