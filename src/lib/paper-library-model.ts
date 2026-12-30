/** What the Practice Library shows and in which folder. Pure functions over data the pages already load. */
import { nextWheelPoint, wheelHex, wheelPointFor } from './setup-colours';
import { statsSubjectKey, type SubjectProfileStatsData } from './subject-profile-stats';

export type LibraryTab = 'all' | 'todo' | 'marked' | 'starred' | 'archive';
export const LIBRARY_TABS: { value: LibraryTab; label: string }[] = [
  { value: 'all', label: 'All' }, { value: 'todo', label: 'To do' }, { value: 'marked', label: 'Marked' },
  { value: 'starred', label: 'Starred' }, { value: 'archive', label: 'Archive' },
];

/** `waiting` is finished with no released mark. `draft` is still being created. */
export type PaperStage = 'todo' | 'waiting' | 'marked' | 'draft';
export interface PaperScore { percent: number; earned: number; total: number; date: string }
export interface LibraryPaper { id: string; subject: string; title: string; stage: PaperStage }

export function paperStage({ published, finished, waiting }: { published: boolean; finished: boolean; waiting: boolean }): PaperStage {
  if (!published) return 'draft';
  return waiting ? 'waiting' : finished ? 'marked' : 'todo';
}

export function inLibraryTab(tab: LibraryTab, { stage, archived, starred }: { stage: PaperStage; archived: boolean; starred: boolean }): boolean {
  if (tab === 'archive' || archived) return tab === 'archive' && archived;
  if (tab === 'starred') return starred;
  return tab === 'all' || tab === stage;
}

/** Released scores and unmarked work, from the statistics the dashboard already uses. */
export function libraryScores(stats: Pick<SubjectProfileStatsData, 'attempts' | 'pending'>, kind: 'exam' | 'quiz') {
  const scores = new Map<string, PaperScore>();
  stats.attempts.forEach(row => { if (row.source === kind && !scores.has(row.id)) scores.set(row.id, { percent: Math.round(row.score), earned: row.earnedMarks, total: row.totalMarks, date: row.date }); });
  return { scores, waiting: new Set(stats.pending.filter(row => row.source === kind).map(row => row.id)) };
}

export interface FolderSubject { id?: string; subject_id?: string | null; subject_name: string; subject_color: string; subject_icon?: string | null; previous_names?: string[] }
export interface PaperFolder<T extends LibraryPaper = LibraryPaper> { key: string; name: string; colour: string; art: string | null; papers: T[] }

const RANK: Record<PaperStage, number> = { todo: 0, waiting: 1, marked: 2, draft: 3 };

/** One folder per subject, in the student's order. Work in a subject they have not added gets a free colour. */
export function paperFolders<T extends LibraryPaper>(papers: T[], subjects: FolderSubject[], todoFirst: boolean): PaperFolder<T>[] {
  const folders = subjects.map(subject => ({ key: statsSubjectKey(subject.subject_name), name: subject.subject_name, colour: subject.subject_color, art: subject.subject_icon ?? null,
    names: [subject.subject_name, subject.id, subject.subject_id, ...subject.previous_names ?? []].filter((v): v is string => !!v).map(statsSubjectKey), papers: [] as T[] }));
  papers.forEach(paper => {
    const name = paper.subject?.trim() || 'Other', wanted = statsSubjectKey(name);
    let folder = folders.find(item => item.names.includes(wanted));
    if (!folder) {
      folder = { key: wanted, name, colour: wheelHex(nextWheelPoint(folders.map(item => wheelPointFor(item.colour)))), art: null, names: [wanted], papers: [] };
      folders.push(folder);
    }
    folder.papers.push(paper);
  });
  return folders.map(({ names: _names, ...folder }) => ({ ...folder, papers: todoFirst ? [...folder.papers].sort((a, b) => RANK[a.stage] - RANK[b.stage]) : folder.papers }));
}

const count = (papers: LibraryPaper[], stage: PaperStage) => papers.filter(paper => paper.stage === stage).length;
const TAB_WORDS: Record<Exclude<LibraryTab, 'all'>, [some: string, none: string]> = {
  todo: ['to do', 'Nothing to do'], marked: ['marked', 'None marked'], starred: ['starred', 'None starred'], archive: ['in the archive', 'None in the archive'],
};

/** The line under an open folder's name. It only counts what the chosen tab shows. */
export function folderSummary(papers: LibraryPaper[], tab: LibraryTab, searching: boolean): string {
  if (searching) return `${papers.length} found`;
  if (tab !== 'all') return papers.length ? `${papers.length} ${TAB_WORDS[tab][0]}` : TAB_WORDS[tab][1];
  const parts = ([['todo', 'to do'], ['waiting', 'being marked'], ['marked', 'marked'], ['draft', 'not ready']] as const)
    .flatMap(([stage, words]) => count(papers, stage) ? [`${count(papers, stage)} ${words}`] : []);
  return parts.join(', ') || 'Empty';
}

/** The shorter line on a closed folder. */
export function folderNote(papers: LibraryPaper[], tab: LibraryTab, searching: boolean): string {
  if (searching || tab !== 'all') return folderSummary(papers, tab, searching);
  const todo = count(papers, 'todo'), waiting = count(papers, 'waiting');
  return todo ? `${todo} to do` : waiting ? `${waiting} waiting` : `${papers.length} ${papers.length === 1 ? 'paper' : 'papers'}`;
}

/** Why a folder, or the whole library when there is no subject, has nothing in it. */
export function emptyReason(tab: LibraryTab, { subject, search, filtered }: { subject?: string; search: string; filtered: boolean }): string {
  if (search) return `No ${subject ? `${subject} papers` : 'papers'} match “${search}”.`;
  if (filtered) return 'No papers match these filters.';
  if (tab === 'todo') return `You have no ${subject ? `${subject} papers` : 'papers'} to do.`;
  if (tab === 'marked') return 'Papers go here once they are marked.';
  if (tab === 'starred') return 'Star a paper to find it quickly.';
  if (tab === 'archive') return 'Papers you put away go here.';
  return `Papers you make${subject ? ` for ${subject}` : ''} go in here.`;
}

/** "Today", "3 days ago", then a date. Also reads the dd/mm/yyyy dates from older snapshots. */
function libraryDate(value?: string | null) {
  const uk = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value ?? '');
  const date = uk ? new Date(Number(uk[3]), Number(uk[2]) - 1, Number(uk[1])) : value ? new Date(value) : null;
  return date && Number.isFinite(date.getTime()) ? date : null;
}

export function compareLastAccessed(a?: string, b?: string) {
  const left = libraryDate(a), right = libraryDate(b);
  if (!left || !right) return Number(!!right) - Number(!!left);
  return right.getTime() - left.getTime();
}

/** Native date inputs are inclusive calendar days in the viewer's time zone. */
export function inPaperDateRange(value: string | undefined, range: { start: string; end: string }) {
  const date = libraryDate(value);
  if (!date) return false;
  const day = [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(n => String(n).padStart(2, '0')).join('-');
  return (!range.start || range.start <= day) && (!range.end || day <= range.end);
}

export function paperDate(value: string | null | undefined, now = new Date()): string {
  const date = libraryDate(value);
  if (!date) return '';
  const day = (at: Date) => new Date(at.getFullYear(), at.getMonth(), at.getDate()).getTime();
  const days = Math.round((day(now) - day(date)) / 86_400_000);
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days > 1 && days < 7) return `${days} days ago`;
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(date.getFullYear() !== now.getFullYear() && { year: 'numeric' }) });
}

/** Slanted progress blocks. Long papers share twelve, and one saved answer always shows. */
export function progressBlocks(done: number, total: number): boolean[] {
  const size = Math.min(12, Math.max(0, total));
  const filled = done > 0 && total > 0 ? Math.min(size, Math.max(1, Math.floor((done / total) * size))) : 0;
  return Array.from({ length: size }, (_, index) => index < filled);
}
