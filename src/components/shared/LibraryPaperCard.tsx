import { Archive, ArchiveRestore, MoreHorizontal, Star, Trash2 } from 'lucide-react';
import type { CSSProperties } from 'react';
import { ScoreRing } from './ScoreRing';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { useDarkMode } from '@/hooks/use-dark-mode';
import { progressBlocks, type PaperScore } from '@/lib/paper-library-model';
import { liftPaper } from '@/lib/paper-lift';
import { subjectLook } from '@/lib/subject-look';

export interface FavouriteProps { selected: boolean; pending: boolean; failed: boolean; onToggle: () => void; }
export interface LibraryCardActions { pending: boolean; canArchive?: boolean; onDelete: () => void; onArchive: () => void; }

interface LibraryPaperCardProps {
  subject: string;
  title: string;
  /** Topics, or the exam board and level when there are none. */ summary: string;
  /** Up to two short facts, such as marks and time. */ facts: string[];
  state: string;
  date: string;
  score?: PaperScore;
  /** Shows the slanted blocks while the paper is under way. */ progress?: { done: number; total: number };
  subjectColor: string;
  archived?: boolean;
  favourite?: FavouriteProps;
  actions?: LibraryCardActions;
  onOpen: () => void;
}

const mark = (value: number) => Number(value.toFixed(1));

/** The front of a paper. The detailed cover and the printed covers are separate. */
export function LibraryPaperCard({ subject, title, summary, facts, state, date, score, progress, subjectColor, archived, favourite, actions, onOpen }: LibraryPaperCardProps) {
  const busy = !!favourite?.pending || !!actions?.pending;
  const dark = useDarkMode();
  const style = { '--paper-ink': subjectLook(subjectColor, dark).ink } as CSSProperties;
  const longest = Math.max(0, ...title.split(/[\s-]+/).map(word => word.length));
  return (
    <article className="pl-paper" style={style} data-archived={archived || undefined} aria-label={title} aria-busy={busy || undefined}>
      <button type="button" className="pl-paper-open" onClick={event => { liftPaper(event.currentTarget, { title, subject, colour: subjectColor }); onOpen(); }} aria-label={`Open ${title}`} aria-disabled={archived || undefined}>
        <span className="pl-paper-subject">{subject}</span>
        <h3 title={title} data-long={longest > 9 || title.length > 34 || undefined}>{title}</h3>
        {summary && <span className="pl-paper-summary">{summary}</span>}
        {facts.length > 0 && <span className="pl-paper-facts">{facts.map(fact => <span key={fact}>{fact}</span>)}</span>}
        <span className="pl-paper-foot">
          <span>
            {progress && progress.total > 0 && <span className="pl-blocks" role="progressbar" aria-label={`${title} progress`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.round((progress.done / progress.total) * 100))}>
              {progressBlocks(progress.done, progress.total).map((on, index) => <i key={index} data-on={on || undefined} />)}
            </span>}
            <b>{score ? `${mark(score.earned)} of ${mark(score.total)}` : state}</b>
            {date && !progress && <small>{date}</small>}
          </span>
          {score && <ScoreRing percent={score.percent} className="pl-ring" />}
        </span>
      </button>
      {favourite?.selected && <Star className="pl-paper-star" role="img" aria-label="Starred" />}
      {(favourite || actions) && <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <button type="button" className="pl-paper-more" disabled={busy} aria-label={`More for ${title}`}><MoreHorizontal aria-hidden="true" /></button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48 p-1.5 [&_[role=menuitem]]:min-h-11 [&_[role=menuitem]]:cursor-pointer [&_[role=menuitem]]:gap-3 [&_[role=menuitem]]:text-[15px]">
          {favourite && <DropdownMenuItem onSelect={favourite.onToggle}><Star aria-hidden="true" className="h-4 w-4" />{favourite.selected ? 'Remove star' : 'Add star'}</DropdownMenuItem>}
          {actions && <>
            <DropdownMenuItem disabled={actions.canArchive === false} onSelect={actions.onArchive}>{archived ? <ArchiveRestore aria-hidden="true" className="h-4 w-4" /> : <Archive aria-hidden="true" className="h-4 w-4" />}{archived ? 'Restore' : 'Archive'}</DropdownMenuItem>
            <DropdownMenuItem onSelect={actions.onDelete} className="text-destructive focus:text-destructive"><Trash2 aria-hidden="true" className="h-4 w-4" />Delete</DropdownMenuItem>
          </>}
        </DropdownMenuContent>
      </DropdownMenu>}
      {favourite?.failed && <p role="alert" className="pl-paper-alert">Couldn’t save your star.<button type="button" onClick={favourite.onToggle}>Try again</button></p>}
    </article>
  );
}
