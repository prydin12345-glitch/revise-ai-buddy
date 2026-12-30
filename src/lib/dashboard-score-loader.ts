import { endOfYear, startOfYear } from 'date-fns';
import { supabase } from '@/integrations/supabase/client';
import { parseDay } from './dashboard-stats';
import { latestExamSubmissions, examItems, readStatsPages, SUBMITTED_STATUSES, type SubmissionRow } from './dashboard-stats-data';
import { buildScoreData, type QuizAnswerRow, type QuizProgressRow, type QuizQuestionRow, type ScoreProfileRow } from './dashboard-scores';

/** Fetch one year for fast day/month switching; no solutions or answer text are selected. */
export async function loadDashboardScores(userId: string, year: string, signal: AbortSignal, now = new Date()) {
  const date = parseDay(`${year}-01-01`);
  if (date > now) throw new Error('Choose today or an earlier date.');
  const start = startOfYear(date).toISOString();
  const end = new Date(Math.min(endOfYear(date).getTime(), now.getTime())).toISOString();
  const [submissions, progress, profiles, subjects] = await Promise.all([
    readStatsPages<SubmissionRow>((from, to) => supabase.from('exam_submission_metadata')
      .select('id, exam_id, total_score, total_marks, submitted_at, status, marking_method, exams!inner(title, subject_id, grade_released, profile_id)')
      .eq('student_id', userId).in('status', SUBMITTED_STATUSES).gte('submitted_at', start).lte('submitted_at', end)
      .order('submitted_at', { ascending: false }).order('id').range(from, to).abortSignal(signal), signal),
    readStatsPages<QuizProgressRow>((from, to) => supabase.from('practice_set_progress')
      .select('id, set_id, completed_at, practice_question_sets!inner(id, set_name, subject_id, profile_id, total_questions_generated)')
      .eq('user_id', userId).eq('practice_question_sets.user_id', userId).not('completed_at', 'is', null)
      .gte('completed_at', start).lte('completed_at', end).order('id').range(from, to).abortSignal(signal), signal),
    readStatsPages<ScoreProfileRow>((from, to) => supabase.from('subject_exam_profiles')
      .select('id, profile_name, subject_name').eq('user_id', userId).order('id').range(from, to).abortSignal(signal), signal),
    readStatsPages<{ id: string; subject_name: string }>((from, to) => supabase.from('user_subjects')
      .select('id, subject_name, subject_id, previous_names').eq('user_id', userId).order('id').range(from, to).abortSignal(signal), signal),
  ]);
  await resolveStatsSubjects(submissions, progress, subjects, profiles, signal);
  if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
  const setIds = [...new Set(progress.filter(row => row.set_id && row.practice_question_sets?.id === row.set_id).map(row => row.set_id))];
  const questions: QuizQuestionRow[] = [];
  const answers: QuizAnswerRow[] = [];
  // Bound PostgREST URL length. Parent IDs come only from the owner's completed sets.
  for (let offset = 0; offset < setIds.length; offset += 100) {
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
    const ids = setIds.slice(offset, offset + 100);
    const [parts, marks] = await Promise.all([
      readStatsPages<QuizQuestionRow>((from, to) => supabase.from('practice_questions')
        .select('id, set_id, marks').in('set_id', ids).order('id').range(from, to).abortSignal(signal), signal),
      readStatsPages<QuizAnswerRow>((from, to) => supabase.from('practice_question_answers')
        .select('id, set_id, question_id, score, submitted_at, updated_at').eq('user_id', userId)
        .in('set_id', ids).order('id').range(from, to).abortSignal(signal), signal),
    ]);
    questions.push(...parts); answers.push(...marks);
    if (questions.length > 20_000 || answers.length > 20_000) throw new Error('There’s too much quiz history in this year to load at once.');
  }
  const exams = examItems(latestExamSubmissions(submissions));
  return { exams, scores: buildScoreData(exams, progress, questions, answers, profiles, subjects.map(subject => subject.subject_name), now) };
}

// Older papers and sets store a subject name, others a saved or catalogue ID.
// Resolve IDs in one bounded read, never by parsing a title or account defaults.
export async function resolveStatsSubjects(submissions: SubmissionRow[], progress: QuizProgressRow[],
  subjects: {id: string; subject_name: string; subject_id?:string|null; previous_names?:string[]}[], profiles: ScoreProfileRow[], signal: AbortSignal) {
  const names = new Map(subjects.map(subject => [subject.id, subject.subject_name]));
  for (const subject of subjects) {
    if (subject.subject_id) names.set(subject.subject_id,subject.subject_name);
    for (const previous of subject.previous_names ?? []) names.set(previous,subject.subject_name);
  }
  const profileNames = new Map(profiles.map(profile => [profile.id, profile.subject_name]));
  const parents = [...submissions.map(s => s.exams), ...progress.map(p => p.practice_question_sets)];
  const isId = (value: string) => /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
  const missing = [...new Set(parents.map(p => p?.subject_id).filter((id): id is string => !!id && isId(id) && !names.has(id)))];
  for (let i = 0; i < missing.length; i += 100) {
    const { data, error } = await supabase.from('subjects').select('id, name').in('id', missing.slice(i, i + 100)).abortSignal(signal);
    if (error) throw new Error('Couldn’t resolve subject names. Please try again.');
    for (const row of data || []) names.set(row.id, row.name);
  }
  for (const parent of parents) {
    if (!parent) continue;
    const id = parent.subject_id;
    parent.subject_id = names.get(id) || (isId(id) && profileNames.get(parent.profile_id || '')) || id;
  }
}
