import * as Dialog from '@radix-ui/react-dialog';
import { ChevronDown, ChevronLeft, ChevronRight, Search, X } from 'lucide-react';
import { format, isValid, parseISO } from 'date-fns';
import { useMemo, useRef, useState, type CSSProperties } from 'react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Skeleton } from '@/components/ui/skeleton';
import type { useStatsDrilldown } from '@/hooks/useStatsDrilldown';
import { initialScorePeriod, scoreCalendarItems, shiftScorePeriod, summariseScores, type ScoreData, type ScorePeriod, type ScoreView } from '@/lib/dashboard-scores';
import { STATS_SECTIONS, dateKey, parseDay, type ExamItem, type StatsSection, type StudySession } from '@/lib/dashboard-stats';
import type { HomeSubject } from '@/lib/student-home-model';
import type { SubjectLook } from '@/lib/subject-look';
import { statsSubjectKey, type SubjectProfileStatsData } from '@/lib/subject-profile-stats';
import { StreakPanel } from '../stats/StreakPanel';
import { StudyHoursPanel } from '../stats/StudyHoursPanel';
import '@/styles/dashboard-stats.css';

const ALL = 'all';
const TABS: Record<StatsSection, [string, string]> = { exams: ['Exams completed', 'Exams'], scores: ['Average score', 'Score'], 'study-hours': ['Study time', 'Time'], streak: ['Day streak', 'Streak'] };

function WordPicker({ label, value, options, onChange, colour }: { label: string; value: string; options: { id: string; name: string; colour?: string }[]; onChange(id: string): void; colour?: string }) {
  const current = options.find(option => option.id === value)?.name ?? '';
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="sh-word" style={{ color: colour }} aria-label={`${label}, ${current}`}><span>{current}</span><ChevronDown aria-hidden="true" strokeWidth={3} /></DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="sh-word-menu">
        <DropdownMenuRadioGroup value={value} onValueChange={onChange}>
          {options.map(option => <DropdownMenuRadioItem key={option.id} value={option.id} className="sh-word-option">
            {option.colour !== undefined && <i aria-hidden="true" style={{ background: option.colour || 'hsl(var(--border-strong))' }} />}{option.name}
          </DropdownMenuRadioItem>)}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

type Show = 'all' | 'done' | 'progress' | 'marking';
type Sort = 'recent' | 'oldest' | 'high' | 'low' | 'subject';
interface Line { id: string; title: string; subject: string; at: number; score: number | null; state: string; show: Show }

function ExamLines({ lines, loading, onOpen }: { lines: Line[]; loading: boolean; onOpen(id: string): void }) {
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<Sort>('recent');
  const [show, setShow] = useState<Show>('all');
  const wanted = search.trim().toLowerCase();
  const list = lines.filter(line => (show === 'all' || line.show === show) && (!wanted || `${line.title} ${line.subject}`.toLowerCase().includes(wanted)))
    .sort((a, b) => sort === 'oldest' ? a.at - b.at : sort === 'high' ? (b.score ?? -1) - (a.score ?? -1) : sort === 'low' ? (a.score ?? 101) - (b.score ?? 101)
      : sort === 'subject' ? a.subject.localeCompare(b.subject) || b.at - a.at : b.at - a.at);
  return <>
    <div className="sh-find">
      <label className="sh-search"><Search aria-hidden="true" /><input type="search" aria-label="Search exams" placeholder="Search exams" value={search} onChange={event => setSearch(event.target.value)} /></label>
      <select aria-label="Sort exams" value={sort} onChange={event => setSort(event.target.value as Sort)}>
        <option value="recent">Most recent</option><option value="oldest">Oldest</option><option value="high">Highest score</option><option value="low">Lowest score</option><option value="subject">Subject, A to Z</option>
      </select>
    </div>
    <div className="sh-chips" role="group" aria-label="Show">{([['all', 'All'], ['done', 'Completed'], ['progress', 'In progress'], ['marking', 'Being marked']] as [Show, string][]).map(([id, name]) =>
      <button key={id} type="button" className="sh-chip" aria-pressed={show === id} onClick={() => setShow(id)}>{name}</button>)}</div>
    {loading ? <div className="space-y-3" aria-label="Loading exams">{[0, 1, 2].map(row => <Skeleton key={row} className="h-16 w-full" />)}</div>
      : list.length ? <ul className="sh-lines">{list.map(line => <li key={line.id}><button type="button" className="sh-row" onClick={() => onOpen(line.id)}>
        <span><b>{line.title}</b><small>{line.subject}{line.at ? `, ${format(line.at, 'd MMM yyyy')}` : ''}</small></span>
        <span>{line.score === null ? <em data-quiet>{line.state}</em> : <><b className="is-big">{line.score}%</b><em>See results</em></>}</span>
      </button></li>)}</ul>
      : <p className="sh-empty is-boxed">{wanted ? 'No exams match your search.' : show !== 'all' ? 'No exams here.' : 'No exams yet. Your first one will show here.'}</p>}
  </>;
}

const whole = (value: number | null) => value === null ? 'None' : `${Math.round(value)}%`;
const GROUPS = 4;

function Scores({ data, period, onPeriod, byName, loading }: { data: ScoreData; period: ScorePeriod; onPeriod(period: ScorePeriod): void; byName: string; loading: boolean }) {
  const [page, setPage] = useState(0);
  const now = new Date(), summary = useMemo(() => summariseScores(data, ALL, period), [data, period]);
  const anchor = parseDay(period.anchor), later = shiftScorePeriod(period, 1, now);
  const dates = scoreCalendarItems(period, now).filter(item => period.view === 'day' || !item.disabled);
  const pages = Math.max(1, Math.ceil(summary.profiles.length / GROUPS)), at = Math.min(page, pages - 1);
  const groups = summary.profiles.slice(at * GROUPS, at * GROUPS + GROUPS);
  const left = summary.pending.length;
  return <>
    <div className="sh-bar">
      <div className="sh-chips" role="group" aria-label="Show scores by">{(['day', 'month', 'year'] as ScoreView[]).map(view =>
        <button key={view} type="button" className="sh-chip" aria-pressed={period.view === view} onClick={() => onPeriod(view === 'day' ? initialScorePeriod(now) : { ...period, view })}>{{ day: 'Day', month: 'Month', year: 'Year' }[view]}</button>)}</div>
      <div className="sh-stepper">
        <button type="button" aria-label="Earlier dates" onClick={() => { const next = shiftScorePeriod(period, -1, now); if (next) onPeriod(next); }}><ChevronLeft aria-hidden="true" /></button>
        <b aria-live="polite">{format(anchor, period.view === 'day' ? 'MMMM yyyy' : 'yyyy')}</b>
        <button type="button" aria-label="Later dates" aria-disabled={!later} onClick={() => { if (later) onPeriod(later); }}><ChevronRight aria-hidden="true" /></button>
      </div>
    </div>
    <div className="sh-dates" role="group" aria-label="Dates" style={{ gridTemplateColumns: `repeat(${dates.length}, minmax(0, 1fr))` }}>{dates.map(item =>
      <button key={item.key} type="button" className="sh-chip" aria-label={item.label} aria-pressed={item.selected} disabled={item.disabled} onClick={() => onPeriod({ ...period, anchor: item.key })}>
        {period.view === 'day' && <small>{item.top[0]}</small>}{item.value}</button>)}</div>
    {loading ? <div className="sh-duo" aria-label="Loading scores"><Skeleton className="h-72 rounded-xl" /><Skeleton className="h-72 rounded-xl" /></div> : <div className="sh-duo">
      <section className="sh-box" aria-label="Average score">
        <h3>Average score</h3>
        <div className="sh-ring" role="img" aria-label={summary.average === null ? 'No marked work for these dates' : `Average ${whole(summary.average)}`}>
          <svg viewBox="0 0 138 138" aria-hidden="true"><circle cx="69" cy="69" r="60" /><circle cx="69" cy="69" r="60" className="is-value" strokeDasharray={`${((summary.average ?? 0) / 100) * 377} 400`} /></svg>
          <span aria-hidden="true">{whole(summary.average)}</span>
        </div>
        <p>From {summary.attempts.length} marked {summary.attempts.length === 1 ? 'piece' : 'pieces'} of work</p>
        <dl><div><dt>Exams</dt><dd>{whole(summary.exams)}</dd></div><div><dt>Quizzes</dt><dd>{whole(summary.quizzes)}</dd></div></dl>
      </section>
      <section className="sh-box sh-by" aria-label={byName}>
        <div className="sh-bar"><h3>{byName}</h3><span className="sh-key"><span><i />Exams</span><span><i data-quiz />Quizzes</span></span></div>
        {!groups.length ? <p className="sh-empty">No marked work for these dates.</p> : <div className="sh-bars">{groups.map(group => (
          <div key={group.id} role="img" aria-label={`${group.name}: exams ${whole(group.exams)}, quizzes ${whole(group.quizzes)}`}>
            <div>{([['exams', group.exams], ['quizzes', group.quizzes]] as const).map(([kind, value]) => <span key={kind}>{value === null ? '' : Math.round(value)}<i data-quiz={kind === 'quizzes' || undefined} style={{ height: value === null ? 0 : `max(3px, ${value * 1.5}px)` }} /></span>)}</div>
            <small title={group.name}>{group.name}</small>
          </div>))}</div>}
        {pages > 1 && <div className="sh-arrows"><button type="button" aria-label="Earlier exams" aria-disabled={at === 0} onClick={() => setPage(Math.max(0, at - 1))}><ChevronLeft aria-hidden="true" /></button>
          <button type="button" aria-label="More exams" aria-disabled={at === pages - 1} onClick={() => setPage(Math.min(pages - 1, at + 1))}><ChevronRight aria-hidden="true" /></button></div>}
      </section>
    </div>}
    {!loading && left > 0 && <p className="sh-left-out">Not counted: {left} {left === 1 ? 'piece' : 'pieces'} of work not marked yet.</p>}
  </>;
}

interface Props {
  drilldown: ReturnType<typeof useStatsDrilldown>; subjects: HomeSubject[]; looks: Map<string, SubjectLook>; stats: SubjectProfileStatsData; statsLoading: boolean;
  subject: string; paper: string; onScope(subject: string, paper: string): void; onOpenExam(id: string): void;
}

/** The four numbers in full, over a dimmed dashboard. A subject always shows only its own exams. */
export function NumbersDialog({ drilldown, subjects, looks, stats, statsLoading, subject, paper, onScope, onOpenExam }: Props) {
  const content = useRef<HTMLDivElement>(null);
  const section = drilldown.activeDrawer;
  const current = subjects.find(item => item.key === subject) ?? null;
  const exams = current?.papers.filter(item => item.profileId) ?? [];
  const chosen = exams.some(item => item.id === paper) ? paper : ALL;
  const look = current ? looks.get(current.key) : undefined;

  const owner = useMemo(() => new Map(subjects.flatMap(item => item.exams.map(exam => [exam.id, { subject: item, exam }] as const))), [subjects]);
  const belongs = (name: string) => !current || statsSubjectKey(name) === statsSubjectKey(current.name);

  const lines = useMemo<Line[]>(() => {
    const inScope = (id: string, name: string) => {
      const found = owner.get(id);
      if (!current) return true;
      if (found ? found.subject.key !== current.key : statsSubjectKey(name) !== statsSubjectKey(current.name)) return false;
      return chosen === ALL || found?.exam.profileId === chosen;
    };
    const finished = drilldown.completedExams.map((exam: ExamItem): Line => ({
      id: exam.id, title: exam.title, subject: owner.get(exam.id)?.subject.name ?? exam.subject, at: isValid(parseISO(exam.dateTaken)) ? Date.parse(exam.dateTaken) : 0,
      score: exam.isReleased ? Math.round(exam.score) : null, state: exam.status === 'marking_failed' ? 'Marking stopped' : 'Being marked', show: exam.isReleased ? 'done' : 'marking',
    }));
    const listed = new Set(finished.map(line => line.id));
    const started = [...owner.values()].filter(({ exam }) => exam.state === 'progress' && !listed.has(exam.id))
      .map(({ subject: item, exam }): Line => ({ id: exam.id, title: exam.title, subject: item.name, at: exam.usedAt, score: null, state: 'In progress', show: 'progress' }));
    return [...started, ...finished].filter(line => inScope(line.id, line.subject));
  }, [drilldown.completedExams, owner, current, chosen]);

  const scores = useMemo<ScoreData>(() => ({
    subjects: [ALL],
    attempts: drilldown.scores.attempts.filter(row => belongs(row.subject) && (chosen === ALL || row.profileId === chosen))
      .map(row => ({ ...row, subject: ALL, ...(current ? {} : { profileId: row.subject, profileName: row.subject }) })),
    pending: drilldown.scores.pending.filter(row => belongs(row.subject) && (chosen === ALL || owner.get(row.id)?.exam.profileId === chosen)).map(row => ({ ...row, subject: ALL })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [drilldown.scores, current, chosen, owner]);

  const sessions = useMemo<StudySession[]>(() => !current ? drilldown.studySessions
    : stats.study.filter(row => belongs(row.subject) && (chosen === ALL || row.profileId === chosen))
      .map((row, index) => ({ id: String(index), date: row.date, duration: row.hours * 60, source: row.source === 'quiz' ? 'practice' : row.source })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [drilldown.studySessions, stats.study, current, chosen]);

  const style = look ? { '--sh-ink': look.ink, '--sh-ink-hsl': look.inkHsl } as CSSProperties : undefined;
  return (
    <Dialog.Root open={section !== null} onOpenChange={open => { if (!open) drilldown.closeDrawer(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="student-home sh-veil" />
        <Dialog.Content ref={content} className="student-home sh-dialog" style={style} aria-describedby={undefined}
          onEscapeKeyDown={event => { /* The first Esc closes an open list, the next closes the pop-up. */ if (document.querySelector('.sh-word-menu')) event.preventDefault(); }}
          onOpenAutoFocus={event => { event.preventDefault(); content.current?.focus(); }}>
          {section && <>
            <Dialog.Title className="sr-only">{TABS[section][0]}</Dialog.Title>
            <div className="sh-dialog-head">
              <div>
                {section === 'streak' ? <span className="sh-word is-fixed">All subjects</span> : <>
                  <WordPicker label="Subject" value={current?.key ?? ALL} colour={look?.ink} onChange={key => onScope(key, ALL)}
                    options={[...subjects.map(item => ({ id: item.key, name: item.name, colour: item.colour })), { id: ALL, name: 'All subjects', colour: '' }]} />
                  {!current ? <span className="sh-word is-fixed">All exams</span>
                    : <WordPicker label="Exam" value={chosen} onChange={id => onScope(current.key, id)} options={[...exams.map(item => ({ id: item.id, name: item.name })), { id: ALL, name: `All ${current.name} exams` }]} />}
                </>}
              </div>
              <Dialog.Close className="sh-close" aria-label="Close"><X aria-hidden="true" /></Dialog.Close>
            </div>
            <div className="sh-tabs" role="tablist" aria-label="Your numbers">{STATS_SECTIONS.map(id => <button key={id} type="button" role="tab" aria-selected={section === id} aria-label={TABS[id][0]} onClick={() => drilldown.openDrawer(id)}>
              <span>{TABS[id][0]}</span><span>{TABS[id][1]}</span></button>)}</div>
            <div className="sh-dialog-body" role="tabpanel" aria-label={TABS[section][0]} key={`${section}:${subject}:${chosen}`}>
              {drilldown.error ? <p role="alert" className="sh-empty is-boxed">{drilldown.error}<button type="button" className="sh-link" onClick={drilldown.retry}>Try again</button></p>
                : section === 'exams' ? <ExamLines lines={lines} loading={drilldown.loading} onOpen={onOpenExam} />
                : section === 'scores' ? <Scores data={scores} period={drilldown.scorePeriod} onPeriod={drilldown.setScorePeriod} byName={current ? 'By exam' : 'By subject'} loading={drilldown.loading} />
                : section === 'study-hours' ? <StudyHoursPanel sessions={sessions} period={drilldown.studyPeriod} onChange={drilldown.setStudyPeriod} loading={drilldown.loading || (!!current && statsLoading)} />
                : <StreakPanel data={drilldown.streakData} month={drilldown.streakMonth} onMonthChange={drilldown.setStreakMonth} loading={drilldown.loading} />}
            </div>
          </>}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
