import { isValid, parseISO } from 'date-fns';
import { activityDescriptions, dateKey, type ActivityDay, type ExamItem, type StudySession } from './dashboard-stats';

export const SUBMITTED_STATUSES = ['submitted', 'completed', 'graded', 'marking', 'marking_failed'];
export interface SubmissionRow {
  id: string | null;
  exam_id?: string | null;
  submitted_at: string | null;
  time_taken_seconds?: number | null;
  total_score?: number | null;
  total_marks?: number | null;
  status?: string | null;
  marking_method?: string | null;
  exams?: { title: string; subject_id: string; grade_released: boolean | null; profile_id?: string | null; exam_board?: string | null; qualification_level?: string | null } | null;
}
export interface StudyLink { subject_id: string; profile_id?: string | null }
export interface PracticeRow { practice_question_sets?: StudyLink | null; id: string; completed_at: string | null; time_spent_seconds?: number | null }
export interface TaskRow { subject?: string; exams?: StudyLink | null; practice_question_sets?: StudyLink | null; id: string; date: string; duration?: number | null; updated_at?: string; is_completed?: boolean }
const validTimestamp = (value?: string | null): value is string => !!value && isValid(parseISO(value));

// A retry/self-to-AI upgrade supersedes an older grade. Select the latest
// submission before checking status so a pending retry cannot revive it.
export function latestExamSubmissions(rows: SubmissionRow[]) {
  const latest = new Map<string, SubmissionRow>();
  for (const row of rows) {
    if (!row.exam_id || !validTimestamp(row.submitted_at) || !SUBMITTED_STATUSES.includes(row.status ?? '')) continue;
    const previous = latest.get(row.exam_id);
    if (!previous || Date.parse(row.submitted_at) > Date.parse(previous.submitted_at!)) latest.set(row.exam_id, row);
  }
  return [...latest.values()];
}

/** Only consume the caller's security-barrier metadata. Non-null totals already
 * require can_read_exam_solutions, including assignment-specific release. */
export function visibleGrade(row: Pick<SubmissionRow, 'status' | 'total_marks' | 'total_score'> | null | undefined) {
  const marks = row?.total_marks, score = row?.total_score;
  return row?.status === 'graded' && typeof marks === 'number' && Number.isFinite(marks) && marks > 0 &&
    typeof score === 'number' && Number.isFinite(score) && score >= 0 && score <= marks;
}

export function examItems(rows: SubmissionRow[]): ExamItem[] {
  return rows.filter(row => row.exam_id && row.exams && validTimestamp(row.submitted_at) && SUBMITTED_STATUSES.includes(row.status ?? '')).map(row => {
    const marks = row.total_marks;
    const score = row.total_score;
    const released = visibleGrade(row);
    return {
      id: row.exam_id!, title: row.exams!.title, subject: row.exams!.subject_id,
      dateTaken: row.submitted_at!, status: row.status ?? undefined,
      profileId: row.exams!.profile_id ?? null,
      markingMethod: row.marking_method === 'self' || row.marking_method === 'ai' ? row.marking_method : null,
      // Unmarked, failed and unreleased work never becomes a zero in the average.
      isReleased: released, score: released ? (score! / marks!) * 100 : 0,
      totalMarks: released ? marks! : 0, earnedMarks: released ? score! : 0,
    };
  });
}

export function studySessionsFromRows(exams: SubmissionRow[], practice: PracticeRow[], tasks: TaskRow[]): StudySession[] {
  const sessions: StudySession[] = [];
  const seen = new Set<string>();
  const add = (id: string | null, date: string | null, duration: number | null | undefined, source: StudySession['source'], link?: StudyLink | null, subject = link?.subject_id) => {
    const key = `${source}:${id}`;
    if (!id || seen.has(key) || !validTimestamp(date) || typeof duration !== 'number' || !Number.isFinite(duration) || duration <= 0) return;
    seen.add(key);
    sessions.push({ id, date, duration, source, ...(subject ? { subject, profileId:link?.profile_id ?? null } : {}) });
  };
  exams.forEach(row => add(row.id, row.submitted_at, (row.time_taken_seconds ?? 0) / 60, 'exam', row.exams));
  practice.forEach(row => add(row.id, row.completed_at, (row.time_spent_seconds ?? 0) / 60, 'practice', row.practice_question_sets));
  tasks.filter(row => row.is_completed !== false).forEach(row => add(row.id, row.date, row.duration, 'revision', row.exams ?? row.practice_question_sets, row.subject));
  // A tutor's responded_at is neither a student review event nor a measured duration.
  // Keep the feedback category in the UI, but do not fabricate review minutes.
  return sessions;
}

export function streakActivity(exams: SubmissionRow[], practice: PracticeRow[], tasks: TaskRow[], now = new Date()) {
  const activity = new Map<string, ActivityDay>();
  const seen = new Set<string>();
  const add = (id: string | null, timestamp: string | null | undefined, source: 'exams' | 'quizzes' | 'revision') => {
    if (!id || !validTimestamp(timestamp) || parseISO(timestamp) > now || seen.has(`${source}:${id}`)) return;
    seen.add(`${source}:${id}`);
    const date = dateKey(parseISO(timestamp));
    const day = activity.get(date) ?? { date, exams: 0, quizzes: 0, revision: 0 };
    day[source]++;
    activity.set(date, day);
  };
  exams.forEach(row => add(row.id, row.submitted_at, 'exams'));
  practice.forEach(row => add(row.id, row.completed_at, 'quizzes'));
  tasks.filter(row => row.is_completed !== false).forEach(row => add(row.id, row.updated_at, 'revision'));
  return { activity: [...activity.values()].sort((a, b) => a.date.localeCompare(b.date)), todayActivity: activityDescriptions(activity.get(dateKey(now))) };
}

/** PostgREST caps a response; page explicitly rather than silently losing a busy month. */
export async function readStatsPages<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>, signal: AbortSignal): Promise<T[]> {
  const rows: T[] = [];
  const size = 500;
  for (let from = 0; from < 20_000; from += size) {
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
    const result = await page(from, from + size - 1);
    if (result.error) throw new Error('Couldn’t load your activity. Please try again.');
    rows.push(...(result.data ?? []));
    if (!result.data || result.data.length < size) return rows;
  }
  throw new Error('There’s too much activity to load at once. Choose a shorter date range.');
}
