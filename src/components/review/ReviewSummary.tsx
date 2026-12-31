import { Check, ChevronDown, EyeOff, Flag, List, X, type LucideIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { PaperLanguageResult } from '@/components/exams/PaperLanguageResult';
import { filterItems, lostTopics, REVIEW_FILTERS, scoreOutOf, scorePercent, tidyMarks, type ReviewFilter, type ReviewItem, type Submission } from '@/lib/exam-review-model';
import { spokenMinutes } from '@/lib/paper-page-model';

const ICONS: Record<ReviewFilter, LucideIcon> = { all: List, lost: X, full: Check, flagged: Flag };
const said = ({ label, status, selected, answer, question }: ReviewItem) => `Question ${label}${!selected ? ': not selected' : status ? `: ${tidyMarks(answer?.score ?? 0)} of ${question.marks} ${question.marks === 1 ? 'mark' : 'marks'}` : ''}`;
const hover = ({ status, answer, question }: ReviewItem) => status ? answer ? `Score: ${answer.score}/${question.marks}` : 'Not answered' : undefined;

interface Props {
  items: ReviewItem[];
  current?: string;
  filter: ReviewFilter;
  onFilter: (filter: ReviewFilter) => void;
  onGo: (questionId: string) => void;
}

/** The score, a way to narrow the paper down, every question, and the topics that cost marks. */
export function ReviewSummary({ items, current, filter, onFilter, onGo, submission, scoresHidden }: Props & { submission: Submission | null; scoresHidden: boolean }) {
  const topics = lostTopics(items), language = !scoresHidden && submission?.language_result;
  const time = submission?.time_taken_seconds ? spokenMinutes(Math.max(1, Math.round(submission.time_taken_seconds / 60))) : '';
  return (
    <div className="rv-sum">
      {scoresHidden ? (
        <div className="rv-hidden"><p><EyeOff aria-hidden="true" /><b>Scores Hidden</b></p><p>Your tutor has not released scores yet. Check back later.</p></div>
      ) : (
        <div className="rv-tally"><strong>{scorePercent(submission)}</strong><p><b>{scoreOutOf(submission)}</b>{time && <span>{time}</span>}</p></div>
      )}
      {language && submission && <PaperLanguageResult result={language} total={submission.total_marks} />}
      {!scoresHidden && <FilterPick items={items} filter={filter} onFilter={onFilter} />}
      <QuestionGrid items={items} current={current} onGo={onGo} />
      {topics.length > 0 && (
        <div className="rv-topics">
          <div><span>Topic</span><span>Marks lost</span></div>
          {topics.map(topic => <button key={topic.topic} type="button" onClick={() => onGo(topic.first)}><span>{topic.topic}</span><b>{tidyMarks(topic.lost)}</b></button>)}
        </div>
      )}
      {!scoresHidden && submission?.marking_method === 'ai' && <p className="rv-method">AI marking · automatic checks where applicable</p>}
    </div>
  );
}

export function QuestionGrid({ items, current, onGo, rail }: Pick<Props, 'items' | 'current' | 'onGo'> & { rail?: boolean }) {
  return (
    <div className={rail ? 'rv-rail' : 'rv-grid'} role="group" aria-label="Questions">
      {items.map(item => (
        <button key={item.question.id} type="button" onClick={() => onGo(item.question.id)} aria-current={item.question.id === current || undefined} title={hover(item)} aria-label={said(item) + (item.flagged ? ', flagged' : '')}>
          <b>{item.label}</b><i data-status={item.status ?? undefined} />{item.flagged && <Flag aria-hidden="true" />}
        </button>
      ))}
    </div>
  );
}

function FilterPick({ items, filter, onFilter }: Pick<Props, 'items' | 'filter' | 'onFilter'>) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null), button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);
  return (
    <div ref={root} className="rv-pick" onKeyDown={event => { if (event.key === 'Escape' && open) { event.preventDefault(); event.stopPropagation(); setOpen(false); button.current?.focus(); } }}>
      <button ref={button} type="button" aria-expanded={open} onClick={() => setOpen(!open)}><span>{REVIEW_FILTERS[filter]}</span><b>{filterItems(items, filter).length}</b><ChevronDown aria-hidden="true" /></button>
      {open && <div role="group" aria-label="Show">
        {(Object.keys(REVIEW_FILTERS) as ReviewFilter[]).map(key => {
          const Icon = ICONS[key];
          return <button key={key} type="button" aria-pressed={key === filter} onClick={() => { onFilter(key); setOpen(false); button.current?.focus(); }}><Icon aria-hidden="true" /><span>{REVIEW_FILTERS[key]}</span><b>{filterItems(items, key).length}</b></button>;
        })}
      </div>}
    </div>
  );
}

/** Phones and upright iPads: the score and every question number, always at the top. One question shows at a time. */
export function QuestionStrip({ items, group, onGroup, onSummary, submission, scoresHidden }: { items: ReviewItem[]; group?: string; onGroup: (questionId: string) => void; onSummary: () => void; submission: Submission | null; scoresHidden: boolean }) {
  const nav = useRef<HTMLElement>(null);
  const groups = [...new Set(items.map(item => item.group))].map(name => ({ name, parts: items.filter(item => item.group === name) }));
  useEffect(() => {
    const row = nav.current, on = row?.querySelector<HTMLElement>('[aria-current]');
    if (row && on) row.scrollLeft = on.offsetLeft - (row.clientWidth - on.offsetWidth) / 2;
  }, [group]);
  return (
    <div className="rv-strip">
      <button type="button" className="rv-chip" aria-haspopup="dialog" aria-label={scoresHidden ? 'Open the summary' : `${scorePercent(submission)}, ${scoreOutOf(submission)}. Open the summary`} onClick={onSummary}>
        {scoresHidden ? <span>Summary <ChevronDown aria-hidden="true" /></span> : <><b>{scorePercent(submission)}</b><span>{scoreOutOf(submission)} <ChevronDown aria-hidden="true" /></span></>}
      </button>
      <nav ref={nav} aria-label="Questions">
        {groups.map(({ name, parts }) => {
          const scored = parts.filter(part => part.status), all = scored.reduce((sum, part) => sum + part.question.marks, 0);
          return (
            <button key={name} type="button" aria-current={name === group || undefined} onClick={() => onGroup(parts[0].question.id)}
              aria-label={parts.every(part => !part.selected) ? `Question ${name}: not selected` : `Question ${name}${scored.length ? `: ${tidyMarks(scored.reduce((sum, part) => sum + (part.answer?.score ?? 0), 0))} of ${all} ${all === 1 ? 'mark' : 'marks'}` : ''}`}>
              <b>{name}</b><span>{parts.map(part => <i key={part.question.id} data-status={part.status ?? undefined} />)}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
