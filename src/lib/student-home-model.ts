/**
 * Display model for the student dashboard. Pure functions over data the page already loads:
 * nothing here reads, writes or changes a mark, and unreleased marks stay hidden by `visibleGrade`.
 */
import type { ExamWithSubmission } from '@/components/dashboard/ExamRowItem';
import type { ExamProfile } from '@/hooks/useSubjectProfiles';
import { format } from 'date-fns';
import { getBoardDisplayName } from './board-scrubber';
import { visibleGrade } from './dashboard-stats-data';
import { formatEducationalTier } from './level-display';
import { getExamState, getMarkingStep, markingStepLabel } from './exam-navigation';
import { nextWheelPoint, wheelHex, wheelPointFor } from './setup-colours';
import type { PracticeSetWithProgress } from './student-dashboard-query';
import { selectSubjectProfileStats, statsSubjectKey, UNPROFILED_STATS_ID, type SubjectProfileStatsData } from './subject-profile-stats';

export type HomeExamState = 'progress' | 'new' | 'marking' | 'done';
export interface HomeExam {
  id: string; title: string; profileId: string | null; state: HomeExamState; action: string;
  /** Percentage, only once marks are released. */ score: number | null; marks: string | null;
  questions: number | null; answered: number | null; minutesLeft: number | null; usedAt: number;
}
export interface HomeQuiz { id: string; title: string; questions: number; attempted: number; correct: number; done: boolean }
/** One line of the exam menu: a saved exam profile, or an exam that has no profile. */
export interface HomePaper { id: string; name: string; profileId: string | null; exam: HomeExam | null }
export interface HomeSubject {
  key: string; name: string; level: string | null; colour: string; board: string | null; art: string | null;
  fromTeacher: boolean; papers: HomePaper[]; exams: HomeExam[]; quizzes: HomeQuiz[];
  completed: number; average: number | null; usedAt: number;
}

interface SavedSubject {
  previous_names?: string[]; id: string; subject_name: string; subject_color: string; subject_id?: string | null; subject_icon?: string | null;
  exam_board?: string | null; educational_tier?: string | null;
}
/** Optional counts the dashboard query does not return yet. The progress bar appears once it does. */
type ExamExtras = { profile_id?: string | null; total_questions_extracted?: number | null; answered_count?: number | null; assigned_by?: string | null };
type SubmissionExtras = { last_accessed_at?: string | null; time_remaining_seconds?: number | null };

const RANK: Record<HomeExamState, number> = { progress: 0, new: 1, marking: 2, done: 3 };
const time = (value?: string | null) => { const at = value ? Date.parse(value) : NaN; return Number.isFinite(at) ? at : 0; };
const mean = (values: number[]) => values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;

export function homeExam(exam: ExamWithSubmission): HomeExam {
  const extra = exam as ExamWithSubmission & ExamExtras;
  const submission = exam.submission as (ExamWithSubmission['submission'] & SubmissionExtras) | undefined;
  const step = getMarkingStep(submission), released = visibleGrade(submission);
  const saved = getExamState(submission);
  const state: HomeExamState = saved === 'not-started' ? 'new' : saved === 'completed' || saved === 'graded' ? (released ? 'done' : 'marking')
    : submission?.status === 'marking' ? 'marking' : 'progress';
  const questions = extra.total_questions_extracted && extra.total_questions_extracted > 0 ? extra.total_questions_extracted : null;
  const left = submission?.time_remaining_seconds;
  return {
    id: exam.id, title: (exam as { title?: string }).title || 'Exam', profileId: extra.profile_id ?? null, state,
    action: step ? markingStepLabel(step) : { progress: 'Carry on', new: 'Start', marking: 'Waiting', done: 'See results' }[state],
    score: released ? Math.round((submission!.total_score / submission!.total_marks) * 100) : null,
    marks: released ? `${submission!.total_score} of ${submission!.total_marks} marks` : null,
    questions, answered: questions === null ? null : state === 'new' ? 0 : state === 'progress' ? extra.answered_count ?? null : questions,
    minutesLeft: state === 'progress' && typeof left === 'number' && left > 0 ? Math.ceil(left / 60) : null,
    usedAt: Math.max(time(submission?.last_accessed_at), time(exam.created_at)),
  };
}

/** Unfinished first, then not started, then being marked, then the last marked. The most recent wins. */
export function nextExam(exams: HomeExam[]): HomeExam | null {
  return [...exams].sort((a, b) => RANK[a.state] - RANK[b.state] || b.usedAt - a.usedAt)[0] ?? null;
}
export function nextPaper(papers: HomePaper[]): HomePaper | null {
  const exam = nextExam(papers.flatMap(paper => paper.exam ? [paper.exam] : []));
  return papers.find(paper => exam && paper.exam === exam) ?? papers[0] ?? null;
}

export function buildHomeSubjects({ subjects, profiles, exams, practiceSets, classSubjects }: {
  subjects: SavedSubject[]; profiles: Pick<ExamProfile, 'id' | 'profile_name' | 'subject_name'>[]; exams: ExamWithSubmission[];
  practiceSets: PracticeSetWithProgress[]; /** Subject names covered by classes the student has joined. */ classSubjects: string[];
}): HomeSubject[] {
  const groups = subjects.map(subject => ({
    key: subject.id, name: subject.subject_name, colour: subject.subject_color, board: subject.exam_board ?? null, art: subject.subject_icon ?? null,
    level: subject.educational_tier ? formatEducationalTier(subject.educational_tier) || null : null,
    names: [subject.subject_name, subject.id, subject.subject_id, ...subject.previous_names ?? []].filter((name): name is string => !!name).map(statsSubjectKey),
    exams: [] as ExamWithSubmission[], sets: [] as PracticeSetWithProgress[],
  }));
  // Work set by a teacher can belong to a subject the student has not added. It still needs a place here,
  // in a colour that is easy to tell apart from the student's own.
  const groupFor = (name: string) => {
    const wanted = statsSubjectKey(name);
    const found = groups.find(group => group.names.includes(wanted));
    if (found) return found;
    const added = { key: `work:${wanted}`, name, colour: wheelHex(nextWheelPoint(groups.map(group => wheelPointFor(group.colour)))),
      board: null, art: null, level: null, names: [wanted], exams: [], sets: [] } as (typeof groups)[number];
    groups.push(added);
    return added;
  };
  exams.forEach(exam => { if (exam.subject_id) groupFor(exam.subject_id).exams.push(exam); });
  practiceSets.forEach(set => { if (set.subject_id) groupFor(set.subject_id).sets.push(set); });
  const taught = new Set(classSubjects.map(statsSubjectKey));

  return groups.map(group => {
    const list = group.exams.map(homeExam).sort((a, b) => b.usedAt - a.usedAt);
    const saved = profiles.filter(profile => statsSubjectKey(profile.subject_name) === statsSubjectKey(group.name));
    const known = new Set(saved.map(profile => profile.id));
    const papers: HomePaper[] = [
      ...saved.map(profile => ({ id: profile.id, name: profile.profile_name, profileId: profile.id, exam: nextExam(list.filter(exam => exam.profileId === profile.id)) })),
      ...list.filter(exam => !exam.profileId || !known.has(exam.profileId)).slice(0, 6)
        .map(exam => ({ id: exam.id, name: exam.title, profileId: null, exam })),
    ];
    return {
      key: group.key, name: group.name, level: group.level, colour: group.colour, art: group.art,
      board: group.board ? getBoardDisplayName(group.board) : null,
      fromTeacher: group.names.some(name => taught.has(name)) || group.exams.some(exam => (exam as ExamExtras).assigned_by === 'teacher'),
      papers, exams: list,
      quizzes: group.sets.map(set => ({ id: set.id, title: set.set_name, questions: set.question_count, attempted: set.progress?.questions_attempted ?? 0,
        correct: set.progress?.questions_correct ?? 0, done: !!set.progress?.completed_at })),
      completed: group.exams.filter(exam => getExamState(exam.submission) === 'completed').length,
      average: mean(list.flatMap(exam => exam.score === null ? [] : [exam.score])),
      usedAt: list[0]?.usedAt ?? 0,
    };
  });
}

const dayKey = (value: string) => { const at = new Date(value); return Number.isNaN(at.getTime()) ? '' : format(at, 'yyyy-MM-dd'); };

export interface HomeTopic { key: string; name: string; earned: number; available: number }
export interface HomeScope { topics: HomeTopic[]; days: { key: string; name: string; minutes: number }[]; weekMinutes: number; lastScore: number | null; studyHours: number }

/** Marks, topics and study time for one subject, or for one exam in it. */
export function homeScope(stats: SubjectProfileStatsData, subject: string, paper: HomePaper | null, now = new Date()): HomeScope {
  const saved = stats.subjects.find(row => statsSubjectKey(row.name) === statsSubjectKey(subject));
  if (!saved) return { topics: [], days: [], weekMinutes: 0, lastScore: null, studyHours: 0 };
  const scoped = selectSubjectProfileStats(stats, { subjectId: saved.id, ...(paper ? { profileId: paper.profileId ?? UNPROFILED_STATS_ID } : {}) }, now);
  const last = scoped.attempts.filter(row => row.source === 'exam' && (!paper || paper.profileId || row.id === paper.exam?.id))
    .sort((a, b) => Date.parse(b.date) - Date.parse(a.date))[0];
  // Linked revision is already counted in the profile study days.
  const revision = paper ? [] : stats.study.filter(row => row.source === 'revision' && !row.profileId && statsSubjectKey(row.subject) === statsSubjectKey(subject) && Number.isFinite(row.hours) && row.hours > 0);
  const days = scoped.studyDays.map(day => ({ key: day.key, name: day.day, minutes: Math.round((day.total +
    revision.filter(row => dayKey(row.date) === day.key).reduce((sum, row) => sum + row.hours, 0)) * 60) }));
  return {
    topics: scoped.topics.filter(topic => (topic.availableMarks ?? 0) > 0)
      .map(topic => ({ key: topic.topicKey ?? `${topic.profileId}:${topic.topic}`, name: topic.topic, earned: topic.earnedMarks ?? 0, available: topic.availableMarks ?? 0 }))
      .sort((a, b) => b.earned / b.available - a.earned / a.available || a.name.localeCompare(b.name)),
    days, weekMinutes: days.reduce((sum, day) => sum + day.minutes, 0),
    lastScore: last ? Math.round(last.score) : null,
    studyHours: stats.study.filter(row => (row.source !== 'revision' || !paper || !!row.profileId) && statsSubjectKey(row.subject) === statsSubjectKey(subject)
      && (!paper || (row.profileId ?? null) === paper.profileId)).reduce((sum, row) => sum + (Number.isFinite(row.hours) ? row.hours : 0), 0),
  };
}

export type SubjectSort = 'mine' | 'az' | 'recent' | 'low';
export interface SubjectFilters { from: string[]; board: string[]; level: string[] }
export const NO_FILTERS: SubjectFilters = { from: [], board: [], level: [] };
export const FROM_ME = 'Me', FROM_TEACHER = 'A teacher';
const facets = (subject: HomeSubject) => ({ from: subject.fromTeacher ? FROM_TEACHER : FROM_ME, board: subject.board, level: subject.level });
const passes = (subject: HomeSubject, filters: SubjectFilters, skip?: keyof SubjectFilters) => {
  const own = facets(subject);
  return (['from', 'board', 'level'] as const).every(key => key === skip || !filters[key].length || (own[key] !== null && filters[key].includes(own[key]!)));
};

/** Saved order first. Subjects added since then go on the end. */
export function orderedSubjects(subjects: HomeSubject[], order: string[]): HomeSubject[] {
  const place = new Map(order.map((key, index) => [key, index]));
  return [...subjects].sort((a, b) => (place.get(a.key) ?? order.length) - (place.get(b.key) ?? order.length));
}
export function visibleSubjects(subjects: HomeSubject[], { order, sort, filters, search }: { order: string[]; sort: SubjectSort; filters: SubjectFilters; search: string }): HomeSubject[] {
  const list = orderedSubjects(subjects, order);
  if (sort === 'az') list.sort((a, b) => a.name.localeCompare(b.name));
  if (sort === 'recent') list.sort((a, b) => b.usedAt - a.usedAt);
  if (sort === 'low') list.sort((a, b) => (a.average ?? 101) - (b.average ?? 101));
  const wanted = search.trim().toLowerCase();
  return list.filter(subject => passes(subject, filters) && (!wanted ||
    [subject.name, subject.level, subject.board, ...subject.papers.map(paper => paper.name)].join(' ').toLowerCase().includes(wanted)));
}
/** Each choice with how many subjects it would show, given the other filters. */
export function filterChoices(subjects: HomeSubject[], filters: SubjectFilters) {
  const group = (key: keyof SubjectFilters, name: string, values: string[]) => ({ key, name, options: values.map(value => ({
    value, count: subjects.filter(subject => passes(subject, filters, key) && facets(subject)[key] === value).length })) });
  const present = (key: 'board' | 'level') => [...new Set(subjects.map(subject => facets(subject)[key]).filter((value): value is string => !!value))];
  return [group('from', 'Added by', [FROM_ME, FROM_TEACHER]), group('board', 'Exam board', present('board')), group('level', 'Level', present('level'))]
    .filter(entry => entry.options.length);
}
/** Puts one subject in another's place, keeping any that are hidden by a filter. */
export function moveSubject(keys: string[], moved: string, target: string): string[] {
  if (moved === target) return keys;
  const rest = keys.filter(key => key !== moved);
  rest.splice(keys.indexOf(target), 0, moved);
  return rest;
}

export const studyLabel = (hours: number) => {
  const whole = Math.round(hours);
  return hours > 0 && hours < 1 ? `${Math.max(1, Math.round(hours * 60))} min` : `${whole} ${whole === 1 ? 'hour' : 'hours'}`;
};
export const minutesLabel = (minutes: number) => minutes >= 60 ? `${Math.floor(minutes / 60)}h ${minutes % 60}m` : `${minutes}m`;
