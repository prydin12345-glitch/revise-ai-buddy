import { supabase } from '@/integrations/supabase/client';
import { examItems, latestExamSubmissions, readStatsPages, type SubmissionRow } from './dashboard-stats-data';
import {
  type ExamAnswerRow,
  examEvidence,
  type ExamQuestionRow,
  type FrozenSubmission,
  latestExamAnswers,
} from './exam-topic-evidence';
import { type StatsTopicAnswer, summariseStatsTopics } from './subject-profile-stats';

type TutorSubmission = SubmissionRow & FrozenSubmission & { student_id: string };
type TutorAnswer = ExamAnswerRow & { student_id: string };
type TutorTopicRow = StatsTopicAnswer & { questionNumber: string };

/** The student metadata view is owner-only. Keep tutor reads subject to the
 * existing RLS policies on all three tables and the requested class roster. */
export async function loadTutorTopicRows(
  studentIds: string[],
  signal = new AbortController().signal,
  examId?: string,
) {
  const rows: TutorTopicRow[] = [];
  const students = [...new Set(studentIds)];
  for (let i = 0; i < students.length; i += 80) {
    const roster = students.slice(i, i + 80);
    const submissions = await readStatsPages<TutorSubmission>((from, to) => {
      const query = supabase.from('exam_submissions')
        .select(
          'id, student_id, exam_id, status, submitted_at, total_marks, total_score, exam_choice_marking, exams(title, subject_id, grade_released, profile_id, qualification_level, exam_board, parts:generation_context->profile_template->plan->parts, choices:generation_context->profile_template->plan->choiceSections, identity:generation_context->profile_template->context->template->identity, tier:generation_context->assessment_tier)',
        )
        .in('student_id', roster);
      if (examId) query.eq('exam_id', examId);
      return query.order('id').range(from, to).abortSignal(signal);
    }, signal);
    const ids = [...new Set(submissions.map((s) => s.exam_id))];
    for (let j = 0; j < ids.length; j += 80) {
      const exams = ids.slice(j, j + 80);
      const [questions, answers] = await Promise.all([
        readStatsPages<ExamQuestionRow>((from, to) =>
          supabase.from('exam_questions')
            .select('id, exam_id, marks, topic_tag, question_number, root_question_number')
            .in('exam_id', exams).order('id').range(from, to).abortSignal(signal), signal),
        readStatsPages<TutorAnswer>(
          (from, to) =>
            supabase.from('student_answers')
              .select('id, exam_id, question_id, student_id, submitted_at, score')
              .in('student_id', roster).in('exam_id', exams).order('id').range(from, to).abortSignal(signal),
          signal,
        ),
      ]);
      for (const student of roster) {
        const own = submissions.filter((s) => s.student_id === student && exams.includes(s.exam_id));
        const latest = latestExamSubmissions(own);
        const grades = latestExamAnswers(answers.filter((a) => a.student_id === student));
        for (const exam of examItems(latest)) {
          if (!exam.isReleased) continue;
          const frozen = own.find((s) => s.id === latest.find((r) => r.exam_id === exam.id)?.id);
          if (!frozen) continue;
          const evidence = examEvidence(
            exam,
            questions.filter((q) => q.exam_id === exam.id),
            grades,
            frozen,
            frozen.exams || {},
            undefined,
            (topic) => topic.trim(),
          );
          for (const { row, questionNumber } of evidence || []) {
            if (row.score !== null) rows.push({ ...row, parentId: frozen.id, questionNumber });
          }
        }
      }
    }
  }
  return rows;
}

export function tutorTopicSummary(rows: TutorTopicRow[]) {
  return summariseStatsTopics(rows).map((topic) => {
    const matching = rows.filter((row) =>
      row.topic.trim().toLowerCase() === topic.topic.trim().toLowerCase() &&
      row.profileId === topic.profileId && row.subject === topic.subjectId &&
      row.curriculumKey === topic.curriculumKey
    );
    return {
      topic: topic.scopeLabel ? [topic.topic, topic.scopeLabel].join(' · ') : topic.topic,
      avgScore: topic.unifiedScore,
      totalQuestions: topic.examQuestionCount,
      totalAttempts: topic.examQuestionCount,
      incorrectCount: matching.filter((row) => row.score! < row.marks).length,
      questionNumbers: [...new Set(matching.map((row) => row.questionNumber))],
    };
  });
}
