import { ChevronDown } from 'lucide-react';
import { useEffect, useId, useMemo, useState, type CSSProperties } from 'react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import type { useStatsDrilldown } from '@/hooks/useStatsDrilldown';
import { useRetainedState } from '@/hooks/use-workspace-session';
import { useTheme } from '@/hooks/useTheme';
import type { StatsSection } from '@/lib/dashboard-stats';
import { homeScope, nextExam, nextPaper, orderedSubjects, studyLabel, type HomeExamState, type HomeSubject, type SubjectSort } from '@/lib/student-home-model';
import { subjectLook } from '@/lib/subject-look';
import { statsSubjectKey, type SubjectProfileStatsData } from '@/lib/subject-profile-stats';
import type { Announcement, ClassItem } from '../types';
import { FirstSteps, HomeNumbers, PractiseCard, ScoreCard, SideCard, Slanted, TopicsCard, WeekCard, WorkCard, type HomeNumber } from './HomeCards';
import { NumbersDialog } from './NumbersDialog';
import { SubjectPicture, SubjectTint } from './SubjectPicture';
import { SubjectStrip } from './SubjectStrip';
import { SwipeRow } from './SwipeRow';
import { useHomeLayout } from './use-home-layout';
import '@/styles/student-home.css';

const ALL = 'all';
const STATE: Record<HomeExamState, string> = { progress: 'Part done', new: 'Not started', marking: 'Being marked', done: '' };

export interface StudentHomeProps {
  firstName: string; ownerId: string | null; subjects: HomeSubject[]; streak: number;
  stats: SubjectProfileStatsData; statsLoading: boolean; statsError: boolean; onRetryStats(): void;
  classes: ClassItem[]; announcements: Announcement[]; drilldown: ReturnType<typeof useStatsDrilldown>;
  onOpenExam(id: string): void; onReviewExam(id: string): void; onOpenQuiz(id: string): void;
  onCreateExam(subject?: string, profileId?: string | null): void; onCreateQuiz(subject?: string, topic?: string, profileId?: string | null): void;
  onViewLibrary(): void; onAddSubject(): void; onOpenSubject(name: string): void; onOpenClass(id: string): void; onJoinClass(): void;
}

/** The order is kept on this device for each account until it can be saved with the account. */
const orderKey = (ownerId: string | null) => `examly:home-subject-order:${ownerId ?? 'guest'}`;
interface SavedOrder { keys: string[]; sort: SubjectSort }
function readOrder(ownerId: string | null): SavedOrder {
  try {
    const saved = JSON.parse(localStorage.getItem(orderKey(ownerId)) ?? 'null') as Partial<SavedOrder> | null;
    return { keys: Array.isArray(saved?.keys) ? saved.keys.filter(key => typeof key === 'string') : [], sort: (['mine', 'az', 'recent', 'low'] as const).find(sort => sort === saved?.sort) ?? 'mine' };
  } catch { return { keys: [], sort: 'mine' }; }
}

export function StudentHome(props: StudentHomeProps) {
  const { subjects, stats, statsLoading, statsError, streak, classes, announcements, drilldown, ownerId } = props;
  const { theme } = useTheme();
  const { stacked, perRow } = useHomeLayout();
  const uid = useId().replace(/[^a-z0-9]/gi, '');
  const [arrangement, setArrangement] = useState(() => readOrder(ownerId));
  useEffect(() => { setArrangement(readOrder(ownerId)); }, [ownerId]);
  const arrange = (next: SavedOrder) => {
    setArrangement(next);
    try { localStorage.setItem(orderKey(ownerId), JSON.stringify(next)); } catch { /* The order still holds for this visit. */ }
  };

  const ordered = useMemo(() => orderedSubjects(subjects, arrangement.keys), [subjects, arrangement.keys]);
  // Start on the subject with work under way, or the first in the student's own order.
  const [picked, setPicked] = useRetainedState<string | null>('dashboard:home-subject', null);
  const [exams, setExams] = useRetainedState<Record<string, string>>('dashboard:home-exam', {});
  const underWay = nextExam(ordered.flatMap(item => item.exams.filter(exam => exam.state === 'progress')));
  const subject = ordered.find(item => item.key === picked) ?? ordered.find(item => underWay && item.exams.includes(underWay)) ?? ordered[0] ?? null;

  const looks = useMemo(() => new Map(subjects.map(item => [item.key, subjectLook(item.colour, theme === 'dark')])), [subjects, theme]);
  const tints = useMemo(() => new Map(subjects.map((item, index) => [item.key, `sh-tint-${uid}-${index}`])), [subjects, uid]);

  const wanted = subject ? exams[subject.key] : undefined;
  const all = wanted === ALL && !!subject?.papers.length;
  const paper = all ? null : subject?.papers.find(item => item.id === wanted) ?? (subject ? nextPaper(subject.papers) : null);
  const exam = all ? nextExam(subject!.exams) : paper?.exam ?? null;
  const scope = useMemo(() => subject ? homeScope(stats, subject.name, paper) : null, [stats, subject, paper]);
  const whole = useMemo(() => subject ? homeScope(stats, subject.name, null) : null, [stats, subject]);

  const [panel, setPanel] = useState<'' | 'filter' | 'sort'>('');
  const [menu, setMenu] = useState(false);
  const [numbersFor, setNumbersFor] = useState({ subject: ALL, paper: ALL });

  if (!subject || !scope || !whole) {
    return (
      <div className="student-home is-empty"><section className="sh-card sh-start">
        <h1>Welcome to Examly{props.firstName ? `, ${props.firstName}` : ''}.</h1><p>Add your first subject and your dashboard will build itself around it.</p>
        <button type="button" className="sh-go" onClick={props.onAddSubject}>Add a subject</button>
      </section></div>
    );
  }

  const look = looks.get(subject.key)!;
  // Nothing finished or started in any subject yet.
  const fresh = subjects.every(item => item.exams.every(row => row.state === 'new') && item.quizzes.every(quiz => !quiz.attempted && !quiz.done)) && streak === 0;
  const openNumbers = (section: StatsSection) => {
    setNumbersFor({ subject: subject.key, paper: ALL });
    if (section === 'scores' && drilldown.scorePeriod.view === 'day') drilldown.setScorePeriod(period => ({ ...period, view: 'year' }));
    drilldown.openDrawer(section);
  };
  const average = subject.average === null ? null : Math.round(subject.average);
  const hours = studyLabel(whole.studyHours);
  const numbers: HomeNumber[] = [
    { section: 'exams', name: 'Exams completed', value: String(subject.completed), short: String(subject.completed) },
    { section: 'scores', name: 'Average score', value: average === null ? 'None' : `${average}%`, short: `${average ?? 0}%` },
    { section: 'study-hours', name: 'Total study time', value: hours, short: hours.replace(/ hours?/, 'h').replace(' min', 'm') },
    { section: 'streak', name: 'Day streak', value: `${streak} ${streak === 1 ? 'day' : 'days'}`, short: String(streak) },
  ];

  const title = all ? `All ${subject.name}` : paper?.name ?? subject.name;
  const words = title.split(' '), last = words.pop()!;
  const longest = Math.max(...words.map(word => word.length), last.length + 1.7);
  const empty = !exam;
  const step = !exam ? null : exam.state === 'done' ? 'See my results' : exam.state === 'marking' ? null : exam.action;
  const progress = !exam ? null : exam.state === 'marking' ? 'Being marked' : exam.questions && exam.answered !== null ? `${exam.answered} of ${exam.questions}` : STATE[exam.state];
  const under = progress && all && subject.papers.length > 1 ? `${exam!.title}, ${progress[0].toLowerCase()}${progress.slice(1)}` : progress;

  const strip = <SubjectStrip subjects={ordered} looks={looks} tints={tints} current={subject.key} onPick={setPicked}
    order={ordered.map(item => item.key)} onOrder={keys => arrange({ ...arrangement, keys, sort: 'mine' })} sort={arrangement.sort} onSort={sort => arrange({ keys: ordered.map(item => item.key), sort })}
    stacked={stacked} perRow={perRow} open={panel} onOpen={setPanel} />;
  const scopeKey = `${subject.key}:${all ? ALL : paper?.id ?? ''}`;
  const score = <ScoreCard key="score" score={scope.lastScore ?? exam?.score ?? null} loading={statsLoading} />;
  const topics = <TopicsCard key={`topics:${scopeKey}`} subject={subject.name} topics={scope.topics} loading={statsLoading} error={statsError} onRetry={props.onRetryStats} />;
  const week = <WeekCard key={`week:${subject.key}`} scope={whole} loading={statsLoading} />;
  const steps = <FirstSteps exam={paper?.name ?? 'an exam'} />;
  const work = <WorkCard key={subject.key} subject={subject.name} exams={subject.exams} quizzes={subject.quizzes}
    empty={subject.papers.filter(item => !item.exam).map(item => ({ id: item.id, name: item.name, onSetUp: () => props.onCreateExam(subject.name, item.profileId) }))}
    onOpenExam={props.onOpenExam} onOpenQuiz={props.onOpenQuiz} onViewAll={props.onViewLibrary} />;
  const mine = classes.filter(item => statsSubjectKey(item.subjectTag) === statsSubjectKey(subject.name));
  const notice = (item: ClassItem) => announcements.find(entry => entry.from === item.title);
  const side = <div className="sh-side">
    {fresh ? <SideCard title="Quick quiz" note={`Answer a few ${subject.name} questions and see what you already know.`} action="Start a quiz" onClick={() => props.onCreateQuiz(subject.name)} />
      : <PractiseCard subject={subject.name} topics={scope.topics} onPractise={topic => props.onCreateQuiz(subject.name, topic, paper?.profileId)} />}
    {mine.map(item => <SideCard key={item.id} title={item.title} note={notice(item)?.title ?? `${item.teacher}, ${item.students} ${item.students === 1 ? 'student' : 'students'}`} action="Open class" onClick={() => props.onOpenClass(item.id)} />)}
    {fresh && !classes.length && <SideCard title="My classes" note="If your teacher gave you a code, use it here." action="Join a class" onClick={props.onJoinClass} />}
  </div>;

  return (
    <div className="student-home" data-layout={stacked ? 'stacked' : 'wide'} style={{ '--sh-ink': look.ink, '--sh-glow': look.glow, '--sh-base': look.base, '--sh-title': `min(46px, ${(113 / longest).toFixed(2)}vw)` } as CSSProperties}>
      {subjects.map(item => <SubjectTint key={item.key} id={tints.get(item.key)!} look={looks.get(item.key)!} />)}
      <section className="sh-hero" aria-label="Your next exam" data-raised={!!panel || menu || undefined}>
        <div className="sh-art" aria-hidden="true"><SubjectPicture key={subject.key} name={subject.name} saved={subject.art} tint={tints.get(subject.key)!} size="large" /></div>
        <div className="sh-hero-in">
          {fresh && <p className="sh-kicker">Welcome to Examly{props.firstName ? `, ${props.firstName}` : ''}.</p>}
          <p className="sh-kicker"><b>{subject.name}</b>{subject.level ? `, ${subject.level}` : ''}</p>
          <h1 className="sh-title" data-long={title.length > 9 || undefined}>
            {subject.papers.length ? <DropdownMenu open={menu} onOpenChange={setMenu} modal={false}>
              <DropdownMenuTrigger aria-label={`${title}, change exam`}>{words.length > 0 && `${words.join(' ')} `}<span>{last}
                <svg viewBox="0 0 56 38" fill="none" stroke="currentColor" strokeWidth="16" aria-hidden="true"><path d="M6 6.500l22 19.500 22-19.500" /></svg></span></DropdownMenuTrigger>
              <DropdownMenuContent align="start" sideOffset={10} className="sh-exam-menu">
                <DropdownMenuRadioGroup value={all ? ALL : paper?.id} onValueChange={id => setExams(now => ({ ...now, [subject.key]: id }))}>
                  {subject.papers.map(item => <DropdownMenuRadioItem key={item.id} value={item.id}><b>{item.name}</b><small>{!item.exam ? 'Not set up yet' : item.exam.score !== null ? `${item.exam.score}%` : STATE[item.exam.state]}</small></DropdownMenuRadioItem>)}
                  <DropdownMenuSeparator />
                  <DropdownMenuRadioItem value={ALL}><b>All {subject.name} exams</b></DropdownMenuRadioItem>
                </DropdownMenuRadioGroup>
                <DropdownMenuItem className="sh-menu-link" onSelect={() => props.onOpenSubject(subject.name)}>Add another exam</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu> : title}
          </h1>
          {exam?.questions && exam.answered !== null ? <Slanted total={Math.min(30, exam.questions)} filled={Math.round((exam.answered / exam.questions) * Math.min(30, exam.questions))} half={exam.state === 'progress' && exam.answered < exam.questions} label={`${exam.answered} of ${exam.questions} questions done`} /> : null}
          {under && <p className="sh-under">{under}</p>}
          <div className="sh-actions">
            {step && exam && <button type="button" className="sh-go" onClick={() => props.onOpenExam(exam.id)}>{step}</button>}
            {empty && <button type="button" className="sh-go" onClick={() => props.onCreateExam(subject.name, paper?.profileId)}>{paper ? `Set up ${paper.name}` : 'Create an exam'}</button>}
            {exam?.state === 'marking' && <button type="button" className="sh-go" onClick={() => props.onCreateQuiz(subject.name, undefined, exam.profileId)}>Do a quick quiz</button>}
            {exam?.state === 'done' && <button type="button" className="sh-quiet" onClick={() => props.onCreateExam(subject.name, exam.profileId)}>Do another</button>}
            {empty && <button type="button" className="sh-quiet" onClick={() => props.onCreateQuiz(subject.name)}>Try a quick quiz</button>}
          </div>
          {!stacked && strip}
        </div>
      </section>

      {stacked ? <div className="sh-panel">
        <HomeNumbers numbers={numbers} playful label={`${subject.name} so far`} onOpen={openNumbers} />
        {strip}
        {fresh ? steps : <SwipeRow label="Last score, topics and this week" align="centre" start={1}>{score}{topics}{week}</SwipeRow>}
        <SwipeRow label="Exams, quizzes and topics to practise" align="start">{work}{side}</SwipeRow>
      </div> : <div className="sh-page">
        {fresh ? steps : <div className="sh-trio">{score}{topics}{week}</div>}
        <HomeNumbers numbers={numbers} playful={false} label={`${subject.name} so far`} onOpen={openNumbers} />
        <div className="sh-pair">{work}{side}</div>
      </div>}

      <NumbersDialog drilldown={drilldown} subjects={ordered} looks={looks} stats={stats} statsLoading={statsLoading} subject={numbersFor.subject} paper={numbersFor.paper}
        onScope={(key, id) => setNumbersFor({ subject: key, paper: id })} onOpenExam={props.onReviewExam} />
    </div>
  );
}
