import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useState, type ComponentType, type CSSProperties } from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import type { StatsSection } from '@/lib/dashboard-stats';
import { minutesLabel, type HomeExam, type HomeQuiz, type HomeScope, type HomeTopic } from '@/lib/student-home-model';
import { cn } from '@/lib/utils';
import { ClockIcon, FlameIcon, PaperIcon, TrophyIcon } from './PlayfulIcons';

const TOPICS = 4;

export function Slanted({ filled, half = false, total, label }: { filled: number; half?: boolean; total: number; label?: string }) {
  return (
    <span className="sh-slanted" role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      {Array.from({ length: total }, (_, index) => <i key={index} className={cn(index < filled && 'is-full', half && index === filled && 'is-half')} />)}
    </span>
  );
}

export function ScoreCard({ score, loading }: { score: number | null; loading: boolean }) {
  return (
    <section className="sh-card sh-score" aria-label="Last score">
      <div className="sh-card-head"><h3>Last score</h3></div>
      <div className="sh-ring" role="img" aria-label={loading ? 'Loading your last score' : score === null ? 'No score yet' : `Last score ${score}%`}>
        <svg viewBox="0 0 138 138" aria-hidden="true"><circle cx="69" cy="69" r="60" /><circle cx="69" cy="69" r="60" className="is-value" strokeDasharray={`${((score ?? 0) / 100) * 377} 400`} /></svg>
        <span aria-hidden="true">{loading ? '' : score === null ? 'None' : `${score}%`}</span>
      </div>
    </section>
  );
}

/** Give this a `key` for each subject and exam, so it goes back to the first topics when they change. */
export function TopicsCard({ subject, topics, loading, error, onRetry }: { subject: string; topics: HomeTopic[]; loading: boolean; error: boolean; onRetry(): void }) {
  const [page, setPage] = useState(0);
  const pages = Array.from({ length: Math.max(1, Math.ceil(topics.length / TOPICS)) }, (_, index) => topics.slice(index * TOPICS, index * TOPICS + TOPICS));
  const at = Math.min(page, pages.length - 1);
  return (
    <section className="sh-card sh-topics" aria-label={`${subject} topics`}>
      <div className="sh-card-head"><h3>{subject} topics</h3>{topics.length > 0 && <small>Marks</small>}</div>
      {loading ? <div className="sh-topic-page" aria-label="Loading topics">{[0, 1, 2, 3].map(row => <Skeleton key={row} className="h-4 w-full self-center" />)}</div>
        : error ? <p className="sh-empty">Your topics did not load.<button type="button" className="sh-link" onClick={onRetry}>Try again</button></p>
        : !topics.length ? <p className="sh-empty">Your marks for each topic will show here.</p>
        : <div className="sh-window is-topics"><div className="sh-pages" style={{ transform: `translateX(calc((100% + 28px) * ${-at}))` }}>{pages.map((rows, index) => (
          <ul key={index} className="sh-topic-page" aria-hidden={index !== at || undefined}>{rows.map(topic => (
            <li key={topic.key}><span title={topic.name}>{topic.name}</span><Slanted total={10} filled={Math.round((topic.earned / topic.available) * 10)} /><b><span className="sr-only">{topic.earned} out of {topic.available} marks</span><span aria-hidden="true">{topic.earned}/{topic.available}</span></b></li>
          ))}</ul>
        ))}</div></div>}
      {!loading && !error && pages.length > 1 && <div className="sh-arrows">
        <button type="button" aria-label="Earlier topics" aria-disabled={at === 0} onClick={() => setPage(Math.max(0, at - 1))}><ChevronLeft aria-hidden="true" /></button>
        <button type="button" aria-label="More topics" aria-disabled={at === pages.length - 1} onClick={() => setPage(Math.min(pages.length - 1, at + 1))}><ChevronRight aria-hidden="true" /></button>
      </div>}
    </section>
  );
}

export function WeekCard({ scope, loading }: { scope: HomeScope; loading: boolean }) {
  const [over, setOver] = useState<string | null>(null);
  const [kept, setKept] = useState<string | null>(null);
  const today = new Date(), todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const most = Math.max(30, ...scope.days.map(day => day.minutes));
  const height = (minutes: number) => minutes ? Math.max(6, Math.round((minutes / most) * 106)) : 5;
  const long = (key: string) => new Date(`${key}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'long' });
  return (
    <section className="sh-card sh-week" aria-label="This week">
      <div className="sh-card-head"><h3>This week</h3><b>{loading ? '' : minutesLabel(scope.weekMinutes)}</b></div>
      <div className="sh-days" onMouseLeave={() => setOver(null)}>
        {loading ? [40, 65, 30, 50, 20, 45, 35].map((height, index) => <Skeleton key={index} className="mx-auto w-5 self-end" style={{ height: `${height}%` }} />) : scope.days.map((day, index) => {
          const shown = (over ?? kept) === day.key;
          return (
            <button key={day.key} type="button" className={cn(day.key === todayKey && 'is-today', shown && 'is-shown')} aria-pressed={kept === day.key} aria-label={`${long(day.key)}, ${minutesLabel(day.minutes)}`}
              onMouseEnter={() => setOver(day.key)} onFocus={() => setOver(day.key)} onBlur={() => setOver(null)} onClick={() => setKept(kept === day.key ? null : day.key)}>
              {shown && <span className="sh-day-tip" data-edge={index < 2 ? 'left' : index > 4 ? 'right' : undefined} style={{ bottom: height(day.minutes) + 38 }}>{long(day.key)}<b>{day.minutes === 1 ? '1 minute' : day.minutes < 60 ? `${day.minutes} minutes` : minutesLabel(day.minutes)}</b></span>}
              <i style={{ height: height(day.minutes) }} data-empty={!day.minutes || undefined} />
              <span aria-hidden="true">{day.name[0]}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

export interface HomeNumber { section: StatsSection; name: string; value: string; short: string }
const ICONS: Record<StatsSection, ComponentType> = { exams: PaperIcon, scores: TrophyIcon, 'study-hours': ClockIcon, streak: FlameIcon };

export function HomeNumbers({ numbers, playful, label, onOpen }: { numbers: HomeNumber[]; playful: boolean; label: string; onOpen(section: StatsSection): void }) {
  // Big numbers in every place would not fit a phone at the usual size.
  const snug = playful && numbers.map(number => number.short).join('').length > 10;
  return (
    <section className={cn(playful ? 'sh-playful' : 'sh-card sh-numbers', snug && 'is-snug')} aria-label={label}>
      {numbers.map(({ section, name, value, short }) => {
        const Icon = ICONS[section];
        return playful
          ? <button key={section} type="button" aria-haspopup="dialog" aria-label={`${name}: ${value}`} title={name} onClick={() => onOpen(section)}><Icon /><b>{short}</b></button>
          : <button key={section} type="button" aria-haspopup="dialog" aria-label={`${name}: ${value}`} onClick={() => onOpen(section)}><b>{value}</b><span>{name}</span></button>;
      })}
    </section>
  );
}

const WAITING = ['Waiting'];
function WorkRow({ title, note, tag, action, onClick }: { title: string; note: string; tag?: string | null; action: string; onClick(): void }) {
  return (
    <button type="button" className="sh-row" onClick={onClick}>
      <span><b>{title}</b><small>{note}</small></span>
      <span>{tag && <b>{tag}</b>}<em data-quiet={WAITING.includes(action) || undefined}>{action}</em></span>
    </button>
  );
}

const examNote = (exam: HomeExam) => ['Exam', ...(exam.state === 'done' ? [exam.marks ?? 'marked']
  : exam.state === 'marking' ? ['being marked']
  : exam.state === 'new' ? ['not started']
  : [exam.answered !== null && exam.questions ? `${exam.answered} of ${exam.questions} done` : 'part done', ...(exam.minutesLeft ? [`${exam.minutesLeft} ${exam.minutesLeft === 1 ? 'minute' : 'minutes'} left`] : [])])].join(', ');
const quizNote = (quiz: HomeQuiz) => `Quiz, ${quiz.done ? `${quiz.correct} of ${quiz.attempted || quiz.questions} right` : quiz.attempted ? `${quiz.attempted} of ${quiz.questions} done` : 'not started'}`;
const ROWS = 4;

export function WorkCard({ subject, exams, quizzes, empty, onOpenExam, onOpenQuiz, onViewAll }: {
  subject: string; exams: HomeExam[]; quizzes: HomeQuiz[]; /** Exam profiles with no exam yet. */ empty: { id: string; name: string; onSetUp(): void }[];
  onOpenExam(id: string): void; onOpenQuiz(id: string): void; onViewAll(): void;
}) {
  const [marked, setMarked] = useState(false);
  const [page,setPage] = useState(0);
  const order = { progress: 0, marking: 1, new: 2, done: 3 };
  const todo = [
    ...exams.filter(exam => exam.state !== 'done').map(exam => ({ rank: order[exam.state], row: <WorkRow key={exam.id} title={exam.title} note={examNote(exam)} action={exam.action} onClick={() => onOpenExam(exam.id)} /> })),
    ...quizzes.filter(quiz => !quiz.done).map(quiz => ({ rank: quiz.attempted ? 0 : 2, row: <WorkRow key={quiz.id} title={quiz.title} note={quizNote(quiz)} action={quiz.attempted ? 'Carry on' : 'Start'} onClick={() => onOpenQuiz(quiz.id)} /> })),
    ...empty.map(paper => ({ rank: 4, row: <WorkRow key={paper.id} title={paper.name} note="Exam, not set up yet" action="Set up" onClick={paper.onSetUp} /> })),
  ].sort((a, b) => a.rank - b.rank).map(item => item.row);
  const done = [
    ...exams.filter(exam => exam.state === 'done').map(exam => <WorkRow key={exam.id} title={exam.title} note={examNote(exam)} tag={`${exam.score}%`} action="See results" onClick={() => onOpenExam(exam.id)} />),
    ...quizzes.filter(quiz => quiz.done).map(quiz => <WorkRow key={quiz.id} title={quiz.title} note={quizNote(quiz)} action="See answers" onClick={() => onOpenQuiz(quiz.id)} />),
  ];
  const all = marked ? done : todo;
  const pages = Math.ceil(all.length/ROWS);
  const at = Math.max(0, Math.min(page, pages-1));
  const rows = all.slice(at*ROWS, (at+1)*ROWS);
  return (
    <section className="sh-card sh-list" aria-label={`${subject} exams and quizzes`}>
      <div className="sh-list-head">
        <h2>{subject} exams and quizzes</h2>
        <span role="group" aria-label="Show">{[false, true].map(value => <button key={String(value)} type="button" aria-pressed={marked === value} onClick={() => {setMarked(value); setPage(0);}}>{value ? 'Marked' : 'To do'}</button>)}</span>
      </div>
      {rows.length ? rows : <p className="sh-empty is-row">{marked ? 'Your marked work will show here.' : 'Nothing to do here right now.'}</p>}
      <div className="sh-list-foot flex items-center justify-between"><button type="button" className="sh-link" onClick={onViewAll}>See all in Practice Library</button>
        {pages > 1 && <div className="sh-stepper flex">
          <button type="button" aria-label="Previous work" disabled={!at} onClick={()=>setPage(at-1)}><ChevronLeft aria-hidden="true"/></button>
          <button type="button" aria-label="More work" disabled={at+1>=pages} onClick={()=>setPage(at+1)}><ChevronRight aria-hidden="true"/></button>
        </div>}
      </div>
    </section>
  );
}

export function PractiseCard({ subject, topics, onPractise }: { subject: string; topics: HomeTopic[]; onPractise(topic: string): void }) {
  // Weakest first. A topic with full marks does not need more practice.
  const weakest = [...topics].reverse().filter(topic => topic.earned < topic.available).slice(0, ROWS);
  return (
    <section className="sh-card sh-list" aria-label={`${subject} topics to practise`}>
      <div className="sh-list-head"><h2>{subject} topics to practise</h2></div>
      {weakest.length ? weakest.map(topic => <WorkRow key={topic.key} title={topic.name} note={`${topic.earned} of ${topic.available} marks`} action="Practise" onClick={() => onPractise(topic.name)} />)
        : <p className="sh-empty is-row">Topics to practise will show here after your first marked exam.</p>}
    </section>
  );
}

export function SideCard({ title, note, action, onClick }: { title: string; note: string; action: string; onClick(): void }) {
  return <section className="sh-card sh-side-card" aria-label={title}><h2>{title}</h2><p>{note}</p><button type="button" className="sh-quiet" onClick={onClick}>{action}</button></section>;
}

export function FirstSteps({ exam }: { exam: string }) {
  const steps: [string, string][] = [[`Set up ${exam}`, 'Choose the topics and how long you want.'], ['Do the exam', 'Examly writes the questions and marks your answers.'], ['See your marks', 'Your score and your marks for each topic show here.']];
  return <ol className="sh-card sh-steps" aria-label="What happens next">{steps.map(([name, note], index) => <li key={name} style={{ '--at': index } as CSSProperties}><b aria-hidden="true">{index + 1}</b><span><strong>{name}</strong><small>{note}</small></span></li>)}</ol>;
}
