import { resolveStatsSubjects } from './dashboard-score-loader';
import type { WorkspaceStore } from "@/hooks/use-workspace-session";
import { workspaceUser } from "./workspace-query-client";
import { startOfWeek } from 'date-fns';
import { supabase } from '@/integrations/supabase/client';
import { examEvidence, latestExamAnswers, topicScope, type Curriculum, type ExamQuestionRow, type ExamAnswerRow, type FrozenSubmission, type TopicProfile } from './exam-topic-evidence';
import { examItems, latestExamSubmissions, readStatsPages, SUBMITTED_STATUSES, type SubmissionRow } from './dashboard-stats-data';
import { latestQuizAnswers, buildScoreData, type QuizAnswerRow, type QuizProgressRow, type QuizQuestionRow, type ScoreProfileRow } from './dashboard-scores';
import { statsSubjectKey, validStatsDate, validStatsMark, type StatsStudyRecord, type StatsSubject, type StatsTopicAnswer, type StatsWrongQuestion, type SubjectProfileStatsData } from './subject-profile-stats';

interface SubjectRow { id: string; subject_name: string; subject_color: string; exam_board: string | null }
interface ProfileRow extends ScoreProfileRow { identity?: unknown; topics?: string[]; exam_board?: string | null; educational_tier?: string | null; assessment_tier?: string | null }
interface ProgressRow extends QuizProgressRow { time_spent_seconds?: number | null }
interface PracticeQuestionRow extends QuizQuestionRow { subtopic: string | null }
interface TaskRow { exams?: {profile_id:string|null}|null; practice_question_sets?: {profile_id:string|null}|null; id: string; subject: string; duration: number | null; date: string; is_completed?: boolean | null }
interface GoalRow { subject: string; target_percentage: number | null; deadline: string | null }
interface MasterRow { id: string; topic: string; subject_name: string }
interface AliasRow { alias: string; canonical_topic: string; subject: string | null }
interface StreakRow { current_streak: number | null; longest_streak: number | null; last_exam_submitted_at: string | null }

/** Owner-scoped, bounded metadata reads. Assessment text, private keys and answers are never selected. */
export async function loadSubjectProfileStats(userId: string, signal: AbortSignal, now = new Date()): Promise<SubjectProfileStatsData> {

  const [submissions, progress, savedProfiles, savedSubjects, tasks, goals, streakResult, masterTopics] = await Promise.all([
    readStatsPages<SubmissionRow>((from, to) => supabase.from('exam_submission_metadata')
      .select('id, exam_id, total_score, total_marks, submitted_at, status, marking_method, time_taken_seconds, exams(title, subject_id, grade_released, profile_id, qualification_level, exam_board)')
      .eq('student_id', userId).in('status', SUBMITTED_STATUSES).order('submitted_at', { ascending: false }).order('id').range(from, to).abortSignal(signal), signal),
    readStatsPages<ProgressRow>((from, to) => supabase.from('practice_set_progress')
      .select('id, set_id, completed_at, time_spent_seconds, practice_question_sets!inner(id, set_name, subject_id, profile_id, total_questions_generated, educational_tier, exam_board, tier:generation_context->assessment_tier, identity:generation_context->profile_template->context->template->identity)')
      .eq('user_id', userId).eq('practice_question_sets.user_id', userId).order('id').range(from, to).abortSignal(signal), signal),
    readStatsPages<ProfileRow>((from, to) => supabase.from('subject_exam_profiles')
      .select('id, profile_name, subject_name, exam_board, educational_tier, assessment_tier, topics, identity:profile_template->template->identity').eq('user_id', userId).order('id').range(from, to).abortSignal(signal), signal),
    readStatsPages<SubjectRow>((from, to) => supabase.from('user_subjects')
      .select('id, subject_name, subject_color, exam_board, subject_id, previous_names').eq('user_id', userId).order('id').range(from, to).abortSignal(signal), signal),
    readStatsPages<TaskRow>((from, to) => supabase.from('revision_tasks').select('id, subject, duration, date, is_completed, exams(profile_id), practice_question_sets(profile_id)').eq('user_id', userId)
      .eq('is_completed', true).lte('date', now.toISOString()).order('id').range(from, to).abortSignal(signal), signal),
    readStatsPages<GoalRow>((from, to) => supabase.from('revision_goals').select('subject, target_percentage, deadline')
      .eq('user_id', userId).order('id').range(from, to).abortSignal(signal), signal),
    supabase.from('user_streaks').select('current_streak, longest_streak, last_exam_submitted_at').eq('user_id', userId).abortSignal(signal).maybeSingle(),
    readStatsPages<MasterRow>((from, to) => supabase.from('subject_master_topics').select('id, subject_name, topic')
      .eq('user_id', userId).order('id').range(from, to).abortSignal(signal), signal),
  ]);
  if (streakResult.error) throw new Error('Couldn’t load your activity. Please try again.');
  if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
  await resolveStatsSubjects(submissions, progress, savedSubjects, savedProfiles, signal);
  const latestSubmissions = latestExamSubmissions(submissions);
  const submissionByExam = new Map(latestSubmissions.map(row => [row.exam_id, row]));
  const exams = examItems(latestSubmissions).filter(exam => validStatsDate(exam.dateTaken, now));
  const releasedIds = [...new Set(exams.filter(exam => exam.isReleased && validStatsDate(exam.dateTaken, now)).map(exam => exam.id))];
  const examQuestions: ExamQuestionRow[] = [], examAnswers: ExamAnswerRow[] = [];
  const frozenByExam = new Map<string, FrozenSubmission>();
  for (let offset = 0; offset < releasedIds.length; offset += 100) {
    const ids = releasedIds.slice(offset, offset + 100);
    const [parts, answers, routes] = await Promise.all([
      readStatsPages<ExamQuestionRow>((from, to) => supabase.from('exam_questions').select('id, exam_id, question_number, root_question_number, marks, topic_tag')
        .in('exam_id', ids).order('id').range(from, to).abortSignal(signal), signal),
      readStatsPages<ExamAnswerRow>((from, to) => supabase.from('student_answers').select('id, exam_id, question_id, score, submitted_at')
        .eq('student_id', userId).in('exam_id', ids).order('submitted_at', { ascending: false }).order('id').range(from, to).abortSignal(signal), signal),
      // Restrict even this metadata-only projection to already released exams.
      readStatsPages<FrozenSubmission>((from, to) => supabase.from('exam_submissions')
        .select('id, exam_id, exam_choice_marking, exams(parts:generation_context->profile_template->plan->parts, choices:generation_context->profile_template->plan->choiceSections, identity:generation_context->profile_template->context->template->identity, tier:generation_context->assessment_tier)')
        .eq('student_id', userId).eq('status', 'graded').in('exam_id', ids).order('id').range(from, to).abortSignal(signal), signal),
    ]);
    for (const route of routes) {
      if (submissionByExam.get(route.exam_id)?.id === route.id) frozenByExam.set(route.exam_id, route);
    }
    examQuestions.push(...parts); examAnswers.push(...answers);
    if (examQuestions.length > 20_000 || examAnswers.length > 20_000) throw new Error('There’s too much exam history to load at once.');
  }
  // Some historic assignment policies permit the metadata view but not raw
  // topic rows. Preserve question review from public IDs/marks and explicitly
  // mark topic results unavailable instead of inventing an empty/zero result.
  const missingTopicExams = exams.filter(exam => exam.isReleased && !examQuestions.some(question => question.exam_id === exam.id));
  for (let offset = 0; offset < missingTopicExams.length; offset += 100) {
    const ids = missingTopicExams.slice(offset, offset + 100).map(exam => exam.id);
    const metadata = await readStatsPages<Omit<ExamQuestionRow, 'topic_tag'>>((from, to) => supabase.from('exam_question_metadata')
      .select('id, exam_id, question_number, marks').in('exam_id', ids).order('id').range(from, to).abortSignal(signal), signal);
    examQuestions.push(...metadata.map(question => ({ ...question, topic_tag: null })));
    if (examQuestions.length > 20_000) throw new Error('There’s too much exam history to load at once.');
  }
  const setIds = [...new Set(progress.filter(row => row.practice_question_sets?.id === row.set_id).map(row => row.set_id))];
  const practiceQuestions: PracticeQuestionRow[] = [], practiceAnswers: QuizAnswerRow[] = [];
  for (let offset = 0; offset < setIds.length; offset += 100) {
    const ids = setIds.slice(offset, offset + 100);
    const [parts, answers] = await Promise.all([
      readStatsPages<PracticeQuestionRow>((from, to) => supabase.from('practice_questions').select('id, set_id, marks, subtopic')
        .in('set_id', ids).order('id').range(from, to).abortSignal(signal), signal),
      readStatsPages<QuizAnswerRow>((from, to) => supabase.from('practice_question_answers').select('id, set_id, question_id, score, submitted_at, updated_at')
        .eq('user_id', userId).in('set_id', ids).order('id').range(from, to).abortSignal(signal), signal),
    ]);
    practiceQuestions.push(...parts); practiceAnswers.push(...answers);
    if (practiceQuestions.length > 20_000 || practiceAnswers.length > 20_000) throw new Error('There’s too much practice history to load at once.');
  }
  const safePracticeAnswers = practiceAnswers.map(answer => answer.updated_at && !validStatsDate(answer.updated_at, now) ? { ...answer, score: null } : answer);
  const scoreData = buildScoreData(exams, progress, practiceQuestions, safePracticeAnswers, savedProfiles, savedSubjects.map(row => row.subject_name), now);
  const profiles: TopicProfile[] = savedProfiles.map(row => ({ id: row.id, topics: row.topics, identity: row.identity, name: row.profile_name, subject: row.subject_name, examBoard: row.exam_board, educationLevel: row.educational_tier, assessmentTier: row.assessment_tier }));
  const subjects: StatsSubject[] = savedSubjects.map(row => {
    const levels = [...new Set(profiles.filter(profile => statsSubjectKey(profile.subject) === statsSubjectKey(row.subject_name)).map(profile => profile.educationLevel).filter((level): level is string => !!level))];
    return { id: row.id, name: row.subject_name, color: row.subject_color, examBoard: row.exam_board, educationLevel: levels.length === 1 ? levels[0] : null };
  });
  const historySubjects = [...scoreData.subjects, ...progress.map(row => row.practice_question_sets?.subject_id).filter((name): name is string => !!name)];
  for (const name of historySubjects) if (!subjects.some(subject => statsSubjectKey(subject.name) === statsSubjectKey(name))) subjects.push({ id: `history:${statsSubjectKey(name)}`, name, color: '#3b82f6' });
  subjects.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  const setMap = new Map(progress.filter(row => row.practice_question_sets?.id === row.set_id).map(row => [row.set_id, row.practice_question_sets!]));
  const profileNames = new Map(profiles.map(profile => [profile.id, profile]));
  const profileName = (id: string | null, subject: string) => !id ? 'No profile' : statsSubjectKey(profileNames.get(id)?.subject || '') === statsSubjectKey(subject) ? profileNames.get(id)!.name : 'Saved profile';
  // The global alias catalogue contains topic names only; it is not an assessment key.
  let aliases: AliasRow[] = [];
  if (examQuestions.some(question => question.topic_tag) || practiceQuestions.some(question => question.subtopic)) {
    aliases = await readStatsPages<AliasRow>((from, to) => supabase.from('topic_aliases').select('alias, canonical_topic, subject').order('alias').order('subject', { nullsFirst: true }).range(from, to).abortSignal(signal), signal);
  }
  // Subject-level IDs are useful across display edits, but are never a
  // licence to combine profiles. Conflicting mappings are not evidence.
  const key = (subject: string | null, topic: string) => JSON.stringify([statsSubjectKey(subject || ''), statsSubjectKey(topic)]);
  const aliasMap = new Map<string, string | null>();
  for (const row of aliases) {
    const id = key(row.subject, row.alias);
    aliasMap.set(id, aliasMap.has(id) && aliasMap.get(id) !== row.canonical_topic ? null : row.canonical_topic);
  }
  const canonical = (topic: string, subject: string) => {
    const exact = key(subject, topic);
    return aliasMap.get(aliasMap.has(exact) ? exact : key(null, topic)) || topic.trim();
  };
  const masterIds = new Map<string, string | null>();
  for (const row of masterTopics) {
    const id = key(row.subject_name, row.topic);
    masterIds.set(id, masterIds.has(id) && masterIds.get(id) !== row.id ? null : row.id);
  }
  const byExam = new Map<string, ExamQuestionRow[]>();
  for (const q of new Map(examQuestions.map(q => [q.id, q])).values()) {
    const group = byExam.get(q.exam_id) ?? [];
    group.push(q);
    byExam.set(q.exam_id, group);
  }
  const answers = latestExamAnswers(examAnswers);
  const topicAnswers: StatsTopicAnswer[] = [], wrongQuestions: StatsWrongQuestion[] = [];
  const unavailable = new Set(missingTopicExams.map(exam => exam.id));
  for (const exam of exams) {
    if (!exam.isReleased) continue;
    const linked = profileNames.get(exam.profileId || '');
    const profile = linked && statsSubjectKey(linked.subject) === statsSubjectKey(exam.subject) ? linked : undefined;
    const evidence = examEvidence(exam, byExam.get(exam.id) ?? [], answers, frozenByExam.get(exam.id),
      submissionByExam.get(exam.id)?.exams ?? {}, profile, canonical);
    if (!evidence) { unavailable.add(exam.id); continue; }
    for (const { row, questionNumber } of evidence) {
      if (row.topic) topicAnswers.push(row);
      if (row.score !== null && row.score < row.marks) wrongQuestions.push({
        examId: exam.id, questionId: row.questionId, profileId: row.profileId, subject: row.subject,
        markingMethod: exam.markingMethod, topic: row.topic || `Question ${questionNumber}`, questionNumber,
        score: row.score, marks: row.marks, date: exam.dateTaken, examTitle: exam.title,
        profileName: profileName(row.profileId, row.subject),
      });
    }
  }
  const practiceQuestionMap = new Map(practiceQuestions.map(question => [question.id, question]));
  const latestPractice = latestQuizAnswers(safePracticeAnswers);
  for (const answer of latestPractice.values()) {
    const question = practiceQuestionMap.get(answer.question_id), set = setMap.get(answer.set_id);
    if (!question || !set || question.set_id !== set.id || !question.subtopic || !Number.isFinite(question.marks) || question.marks <= 0 || (answer.submitted_at && !validStatsDate(answer.submitted_at, now))) continue;
    const linked = profileNames.get(set.profile_id || '');
    const profile = linked && statsSubjectKey(linked.subject) === statsSubjectKey(set.subject_id) ? linked : undefined;
    const scope = topicScope(set.id, set.profile_id, set as Curriculum, profile);
    if (!scope.scopeLabel) scope.scopeLabel = set.set_name;
    const topic = profile?.topics?.includes(question.subtopic) ? question.subtopic : canonical(question.subtopic, set.subject_id);
    topicAnswers.push({ source: 'quiz', ...scope, subject: set.subject_id, profileId: set.profile_id, topic, questionId: question.id, parentId: set.id, date: answer.submitted_at, score: validStatsDate(answer.submitted_at, now) && validStatsMark(answer.score, question.marks) ? answer.score : null, marks: question.marks });
  }
  for (const row of topicAnswers) {
    const id = masterIds.get(key(row.subject, row.topic));
    if (id) row.topicId = id;
  }
  const examIdentity = new Map(exams.map(exam => [exam.id, exam]));
  const pending = scoreData.pending.map(row => ({ ...row, profileId: row.source === 'exam' ? examIdentity.get(row.id)?.profileId || null : setMap.get(row.id)?.profile_id || null }));
  const study: StatsStudyRecord[] = [];
  const seenStudy = new Set<string>();
  for (const row of latestSubmissions) {
    if (!row.exam_id || !row.exams || !validStatsDate(row.submitted_at, now) || seenStudy.has(`exam:${row.exam_id}`) || typeof row.time_taken_seconds !== 'number' || !Number.isFinite(row.time_taken_seconds) || row.time_taken_seconds <= 0) continue;
    seenStudy.add(`exam:${row.exam_id}`);
    study.push({ source: 'exam', subject: row.exams.subject_id, profileId: row.exams.profile_id || null, date: row.submitted_at, hours: row.time_taken_seconds / 3600 });
  }
  for (const row of progress) {
    const set = row.practice_question_sets;
    if (!set || set.id !== row.set_id || !validStatsDate(row.completed_at, now) || seenStudy.has(`quiz:${row.set_id}`) || typeof row.time_spent_seconds !== 'number' || !Number.isFinite(row.time_spent_seconds) || row.time_spent_seconds <= 0) continue;
    seenStudy.add(`quiz:${row.set_id}`);
    study.push({ source: 'quiz', subject: set.subject_id, profileId: set.profile_id, date: row.completed_at, hours: row.time_spent_seconds / 3600 });
  }
  for (const row of tasks) if (row.is_completed === true && validStatsDate(row.date, now) && typeof row.duration === 'number' && Number.isFinite(row.duration) && row.duration > 0) study.push({ source: 'revision', subject: row.subject, profileId: row.exams?.profile_id ?? row.practice_question_sets?.profile_id ?? null, date: row.date, hours: row.duration / 60 });
  const streak = streakResult.data as StreakRow | null;
  const currentStreak = streak?.last_exam_submitted_at && validStatsDate(streak.last_exam_submitted_at, now) && now.getTime() - Date.parse(streak.last_exam_submitted_at) <= 86_400_000 ? Math.max(0, streak.current_streak || 0) : 0;
  return { subjects, profiles, unavailableExamCount: latestSubmissions.filter(row => !row.exams).length, topicUnavailableExams: exams.filter(exam => unavailable.has(exam.id)).map(exam => ({ examId: exam.id, subject: exam.subject, profileId: exam.profileId })), attempts: scoreData.attempts, pending, topicAnswers, study, wrongQuestions, revisionGoals: goals.filter(row => typeof row.target_percentage === 'number' && Number.isFinite(row.target_percentage) && row.target_percentage >= 0 && row.target_percentage <= 100).map(row => ({ subject: row.subject, targetPercentage: row.target_percentage!, deadline: row.deadline })), currentStreak, longestStreak: Math.max(0, streak?.longest_streak || 0) };
}

/** Shared by route preparation and the page, so navigation warms the same safe cache. */
export function subjectProfileStatsQuery(store: WorkspaceStore) {
  return {
    queryKey: ['workspace-subject-profile-stats:v1', store.ownerId] as const,
    queryFn: async (context: { signal?: AbortSignal } = {}) => {
      const user = await workspaceUser(store);
      if (!user) throw new Error('Sign in to view your statistics.');
      const controller = new AbortController();
      const abort = () => controller.abort();
      context.signal?.addEventListener('abort', abort, { once: true });
      let timedOut = false;
      const timer = setTimeout(() => { timedOut = true; controller.abort(); }, 15_000);
      try {
        if (context.signal?.aborted) controller.abort();
        return await loadSubjectProfileStats(user.id, controller.signal);
      } catch (error) {
        if (timedOut) throw new Error('Your statistics took too long to load. Please retry.');
        throw error;
      } finally {
        clearTimeout(timer);
        context.signal?.removeEventListener('abort', abort);
      }
    },
  };
}
