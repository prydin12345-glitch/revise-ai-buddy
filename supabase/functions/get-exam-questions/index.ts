import { savedPoints } from '../_shared/mark-scheme-points.ts';
import { languageAssessment } from '../_shared/paper-language-assessment.ts';
import { markingText, MIXED_FORMAT } from '../_shared/math-response.ts';
import { canSelfMark, selfPolicy, selfCriteria } from '../_shared/self-marking.ts';
import { detectDrawQuestion } from '../_shared/draw-question-detector.ts';
import {projectResponseQuestions} from '../_shared/response-service.ts';
import {paperPlanForAttempt} from '../_shared/course-selection.ts';
import { choiceParentIds, choiceQuestionParents, eligibleChoiceQuestions, validChoiceRevision } from '../_shared/exam-question-choices.ts';
import { requireExamAccess, mayReadSolutions, studentQuestion, stripSolutionData, ExamRequestError } from '../_shared/exam-access.ts';
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

interface ExamSubmissionRow {
  id?: string;
  review_version?: string;
  submitted_at: string | null;
  is_late: boolean | null;
  total_score: number | null;
  total_marks: number | null;
  status: string | null;
  time_taken_seconds: number | null;
  time_remaining_seconds: number | null;
  exam_started_at: string | null;
  marking_started_at: string | null;
  marking_error: string | null;
  marking_method?: string | null;
  self_marks?: Record<string,number>;
  self_mark_revision?: number;
  exam_choice_selection?: unknown;
  exam_choice_revision?: unknown;
  exam_choice_marking?: { markCaps?: Record<string, number>; totalMarks?: number } | null;
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const supabase = createClient(supabaseUrl, supabaseKey);

    const authHeader = req.headers.get('Authorization') ?? '';
    const token = authHeader.replace('Bearer ', '');
    const { data: { user }, error: authError } = await supabase.auth.getUser(token);
    
    if (authError || !user) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const { examId, isPreview, studentId, selfMarking, drawingCriteria } = await req.json();

    if (!examId) {
      return new Response(JSON.stringify({ error: 'Exam ID required' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const access = await requireExamAccess(supabase, examId, user.id);
    const answerUserId = studentId ?? user.id;
    if (answerUserId !== user.id) {
      if (!access.isManager) throw new ExamRequestError(403, 'Only an exam manager may review another student');
      // The target must belong to this exam, not merely be a known account.
      await requireExamAccess(supabase, examId, answerUserId);
    }

    // Check if user is exam creator
    const { data: exam, error: examError } = await supabase
      .from('exams')
      .select('user_id, paper_blueprint, generation_context, subject_id, insert_figures')
      .eq('id', examId)
      .single();
    if (examError) throw new ExamRequestError(503, 'The exam layout could not be loaded. Please retry.');
    const storedChoices = exam?.generation_context?.profile_template?.plan?.choiceSections;
    const languageMarks = exam?.generation_context?.profile_template?.plan?.exercises?.languageMarks;
    const plan = storedChoices !== undefined || languageMarks !== undefined
      ? paperPlanForAttempt(exam.generation_context)
      : null;
    if (languageMarks !== undefined && !plan?.exercises?.languageMarks) throw new ExamRequestError(503, "The language assessment could not be verified.");
    const choiceSections = plan?.choiceSections ?? [];
    const hasChoices = choiceSections.length > 0;
    if (storedChoices !== undefined && !hasChoices) throw new ExamRequestError(503, 'The exam choice layout could not be verified.');

    const isTeacher = access.isManager;

    // Fetch questions (without SQL ordering)
    const { data: questions, error: questionsError } = await supabase
      .from('exam_questions')
      .select('*')
      .eq('exam_id', examId);


    if (questionsError) {
      console.error('Fetch questions error:', questionsError);
      return new Response(JSON.stringify({ error: 'Failed to fetch questions' }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Fetch timer settings
    const { data: timerData } = await supabase
      .from('exam_timer')
      .select('enabled, duration_minutes')
      .eq('exam_id', examId)
      .maybeSingle();

    // Check if student has already submitted
    const { data: submission, error: submissionError } = await supabase
      .from('exam_submissions')
      .select('submitted_at, total_score, total_marks, status, is_late, time_taken_seconds, time_remaining_seconds, exam_started_at, marking_started_at, marking_error, marking_method' +
        (selfMarking === true ? ', self_marks, self_mark_revision' : '') +
        ', id, review_version' +
        (hasChoices ? ', exam_choice_selection, exam_choice_revision, exam_choice_marking' : ''))
      .eq('exam_id', examId)
      .eq('student_id', answerUserId)
      .maybeSingle<ExamSubmissionRow>();
    if (submissionError) throw new ExamRequestError(503, 'Saved question choices could not be loaded. Please retry.');
    const choicesFrozen = hasChoices && !isPreview && ['submitted','marking', 'marking_failed', 'graded'].includes(submission?.status ?? '');
    const snapshot = choicesFrozen ? submission?.exam_choice_marking : null;
    if (choicesFrozen && submission?.marking_method && !snapshot)
      throw new ExamRequestError(503, 'The submitted question choices could not be verified.');
    let selectedParentIds = hasChoices ? submission?.exam_choice_selection ?? [] : [];
    const choiceRevision = submission?.exam_choice_revision ?? 0;
    const optionalParents = new Set(choiceSections.flatMap(section => section.parentIds));
    // The marking claim freezes question IDs, including every subpart. Derive
    // review and retry choices from that claim, never from the drafts.
    let sortedQuestions = questions ?? [];
    let countedIds: Set<string> | undefined;
    if (plan && hasChoices) {
      if (snapshot != null) {
        const caps = snapshot.markCaps;
        if (!caps || typeof caps !== 'object' || Array.isArray(caps))
          throw new ExamRequestError(503, 'The submitted question choices could not be verified.');
        countedIds = eligibleChoiceQuestions(plan, sortedQuestions, Object.keys(caps), snapshot.totalMarks);
        const chosen = new Set<string>();
        for (const question of sortedQuestions) {
          if (!countedIds.has(question.id)) continue;
          if (caps[question.id] !== question.marks)
            throw new ExamRequestError(503, 'The submitted question marks could not be verified.');
          chosen.add(String(question.root_question_number));
        }
        selectedParentIds = [...optionalParents].filter(parent => chosen.has(parent));
      } else {
        // In-progress and legacy attempts have only the saved parent list.
        const parents = choiceQuestionParents(plan, sortedQuestions);
        if (choicesFrozen && choiceParentIds(selectedParentIds)) {
          const chosen = new Set(selectedParentIds);
          countedIds = new Set([...parents].filter(([, parent]) => !optionalParents.has(parent) || chosen.has(parent)).map(([id]) => id));
        }
      }
      const byNumber = new Map(sortedQuestions.map(q => [q.question_number, q]));
      sortedQuestions = plan.parts.map(part => {
        const question = byNumber.get(part.questionNumber);
        return {...question, topic_tag: question.topic_tag?.trim() || part.topic};
      });
    }
    if (!choiceParentIds(selectedParentIds) || (hasChoices && (!validChoiceRevision(choiceRevision) ||
        selectedParentIds.some((id: string) => !optionalParents.has(id)) ||
        choiceSections.some(section => section.parentIds.filter(id => selectedParentIds.includes(id)).length > section.answerCount))))
      throw new ExamRequestError(503, 'Saved question choices could not be loaded. Please retry.');

    // Calculate remaining time for timer
    let timeRemaining = timerData?.duration_minutes ? timerData.duration_minutes * 60 : 0;

    if (submission?.status === 'in_progress' && timerData?.enabled) {
      if (submission.time_remaining_seconds !== null && submission.time_remaining_seconds !== undefined) {
        // Resume from saved time
        timeRemaining = submission.time_remaining_seconds;
        console.log('Resuming timer from saved state:', timeRemaining);
      } else if (submission.exam_started_at) {
        // Fallback: Calculate based on start time
        const elapsedSeconds = Math.floor(
          (Date.now() - new Date(submission.exam_started_at).getTime()) / 1000
        );
        timeRemaining = Math.max(0, (timerData.duration_minutes * 60) - elapsedSeconds);
        console.log('Calculating timer from start time:', timeRemaining);
      }
    }

    // Fetch student's existing answers (including table_answers and answer_latex for math input)
    const { data: existingAnswers, error: answerError } = await supabase
      .from('student_answers')
      .select('question_id, answer_text, answer_latex, answer_format, score, feedback, is_correct, table_answers, is_flagged, mark_points')
      .eq('exam_id', examId)
      .eq('student_id', answerUserId);

    if (answerError) throw new ExamRequestError(503, 'Your saved answers could not be loaded. Retry shortly.');

    // Robust question number parser
    const parseQuestionNumber = (numStr: string) => {
      // Extract main number (e.g., 17 from "17 (a) (ii)")
      const mainMatch = numStr.match(/^(\d+)/);
      const main = mainMatch ? parseInt(mainMatch[1], 10) : 0;
      
      // Extract sub-dot number (e.g., 2 from "1.2" or "17.3")
      const dotMatch = numStr.match(/^(\d+)\.(\d+)/);
      const subDot = dotMatch ? parseInt(dotMatch[2], 10) : 0;
      
      // Extract letter in parentheses or after number (e.g., 'a' from "17 (a)" or "17a")
      const letterMatch = numStr.match(/\(([a-z])\)/i) || numStr.match(/^[0-9]+\s*([a-z])/i);
      const letter = letterMatch ? letterMatch[1].toLowerCase().charCodeAt(0) - 96 : 0;
      
      // Extract Roman numerals (i, ii, iii, iv, v, vi, vii, viii, ix, x)
      const romanMatch = numStr.match(/\((i|ii|iii|iv|v|vi|vii|viii|ix|x)\)/i);
      const romanMap: Record<string, number> = {
        'i': 1, 'ii': 2, 'iii': 3, 'iv': 4, 'v': 5,
        'vi': 6, 'vii': 7, 'viii': 8, 'ix': 9, 'x': 10
      };
      const roman = romanMatch ? romanMap[romanMatch[1].toLowerCase()] : 0;
      
      return [main, subDot, letter, roman];
    };

    // Sort questions using robust parser
    const sortQuestions = (questions: any[]) => {
      return questions.sort((a, b) => {
        const aParts = parseQuestionNumber(a.question_number);
        const bParts = parseQuestionNumber(b.question_number);
        
        // Compare each part in order: main -> subDot -> letter -> roman
        for (let i = 0; i < aParts.length; i++) {
          if (aParts[i] !== bParts[i]) {
            return aParts[i] - bParts[i];
          }
        }
        return 0;
      });
    };

    if (!hasChoices) sortQuestions(sortedQuestions);
    const counts = (questionId: string) => countedIds?.has(questionId) ?? true;

    // Preview is a presentation mode, never a permission grant.
    const ownAttempt = answerUserId === user.id;
    const permitted = ownAttempt && !isPreview && canSelfMark(access);
    const self = selfMarking === true;
    const drawing = drawingCriteria === true;
    if (self && ownAttempt && !isPreview && ['graded','marking'].includes(submission?.status ?? '')) {
      return new Response(JSON.stringify({submission:{status:submission?.status}}),
        {headers:{...corsHeaders,'Content-Type':'application/json'}});
    }
    if (self && (!permitted || submission?.marking_method !== 'self' ||
        !['submitted', 'graded'].includes(submission.status ?? '')))
      throw new ExamRequestError(403, 'Submit this paper for self-marking before viewing the criteria.');
    const retryDrawing = submission?.marking_method === 'ai' && (submission.status === 'marking_failed' ||
      (submission.status === 'marking' && Date.now() - Date.parse(submission.marking_started_at ?? '') >= 300_000));
    if (drawing && (!permitted || (!retryDrawing && !(submission?.status === 'submitted' && submission.marking_method === 'pending'))))
      throw new ExamRequestError(403, 'Drawing guidance requires a locked submission.');
    // Never serve the owner's key as part of their active student sitting.
    const sitting = !isPreview && ownAttempt && submission?.status !== 'graded';
    const canRead = self || (!sitting && mayReadSolutions(access, submission?.status));
    const eligible = (self || drawing) ? sortedQuestions.filter(q => counts(q.id)) : sortedQuestions;
    const decorated = await projectResponseQuestions(supabase, 'exam', eligible, answerUserId, q => canRead && counts(q.id));
    const savedById = new Map<string,any>((existingAnswers ?? []).map(a => [a.question_id, a]));
    const writtenLanguageEvidence = self && languageMarks ? languageAssessment(plan, eligible,
      new Map((existingAnswers ?? []).map(a => [a.question_id, a.answer_format === MIXED_FORMAT ? markingText(a.answer_text ?? '') : a.answer_text])),
      new Map((existingAnswers ?? []).map(a => [a.question_id, a.answer_format === MIXED_FORMAT ? null : a.answer_latex])))?.pending : undefined;
    const responseQuestions = decorated.map(q => {
      const answer = savedById.get(q.id);
      const policy = self ? selfPolicy(q, answer, q.response_definition
        ? {definition:q.response_definition, key:q.response_key} : undefined) : null;
      const showDrawing = drawing && answer?.answer_text?.startsWith('drawing:') &&
        detectDrawQuestion(q.question_text, exam?.subject_id, q.question_type).needsDrawingCanvas;
      return {
        ...(canRead && counts(q.id) ? q : studentQuestion(q)),
        ...(policy && {scoreIncrement:policy.scoreIncrement, answerPresent:policy.answerPresent, selfCriteria:selfCriteria(q)}),
        ...(showDrawing && {correct_answer:q.correct_answer, scoreIncrement:selfPolicy(q,answer).scoreIncrement}),
        ...(choicesFrozen ? {countsTowardsResult:counts(q.id)} : {}),
        ...(q.response_definition ? {response_definition:q.response_definition,response_resources:q.response_resources,
          ...(isPreview || (!ownAttempt && !counts(q.id)) ? {} : {response_snapshot:q.response_snapshot}),
          ...(canRead && q.response_key ? {response_key:q.response_key,response_result:q.response_result} : {})} : {}),
      };
    });
    const availableMarks = new Map(sortedQuestions.map(q => [q.id, q.marks] as const));
    const safeAnswers = (existingAnswers || [])
      .filter(answer => (ownAttempt && !self && !drawing) || counts(answer.question_id))
      .map(({mark_points, ...answer}) => {
        if (!canRead || !counts(answer.question_id)) return {...answer, score:null, feedback:null, is_correct:null};
        const points = submission?.status === 'graded' && !isPreview &&
          savedPoints(mark_points, Number(availableMarks.get(answer.question_id)), answer.score);
        return points ? {...answer, mark_points:points} : answer;
      });
    let languageResult;
    if (languageMarks && canRead && !isPreview && submission?.status === 'graded') {
      const {data, error} = await supabase.from('exam_language_results')
        .select('raw_score, weighted_score, language_score, language_marks, feedback')
        .eq('submission_id', submission.id).maybeSingle();
      if (error || data?.language_marks !== languageMarks) throw new ExamRequestError(503, 'The language result could not be loaded. Please retry.');
      languageResult = {...data, language: plan?.profileIdentity?.outputLanguage || plan?.profileIdentity?.sourceLanguage};
    }
    const safeSubmission = submission ? {...submission,
      ...(languageResult && {language_result: languageResult}),
      total_score: canRead ? submission.total_score : null,
      total_marks: canRead ? snapshot?.totalMarks ?? submission.total_marks : null,
    } : null;
    if (safeSubmission) {
      delete safeSubmission.id;
      delete safeSubmission.review_version;
      if (!self) {
        delete safeSubmission.self_marks;
        delete safeSubmission.self_mark_revision;
      }
    }
    if (safeSubmission && hasChoices) {
      delete safeSubmission.exam_choice_selection;
      delete safeSubmission.exam_choice_revision;
      delete safeSubmission.exam_choice_marking;
    }

    return new Response(JSON.stringify({ 
      paperBlueprint: canRead ? (exam as any)?.paper_blueprint ?? null : stripSolutionData((exam as any)?.paper_blueprint ?? null),
      ...(hasChoices ? { choiceSections, choiceTotalMarks: plan!.totalMarks,
        selectedParentIds: isPreview ? [] : selectedParentIds, choiceRevision: isPreview ? 0 : choiceRevision } : {}),
      canSelfMark: permitted,
      ...(self && {insertFigures:Array.isArray(exam?.insert_figures) ? exam.insert_figures : [],
        selfTotalMarks: snapshot?.totalMarks ?? eligible.reduce((sum,q) => sum + q.marks, 0),
        ...(languageMarks && {languageMarks, writtenLanguageEvidence})}),
      ...(ownAttempt && !isPreview && canRead && submission?.status === 'graded' && submission.marking_method !== 'self'
        ? {markReviewVersion: submission.review_version ?? submission.id} : {}),
      scoresHidden: !canRead,
      isAssigned: access.isAssigned,
      questions: responseQuestions,
      isTeacher,
      timer: timerData?.enabled ? {
        enabled: true,
        duration_minutes: timerData.duration_minutes,
        time_remaining_seconds: timeRemaining
      } : null,
      submission: isPreview ? null : safeSubmission,
      existingAnswers: isPreview ? [] : safeAnswers
    }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (error) {
    console.error('Error in get-exam-questions:', error);
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    return new Response(JSON.stringify({ error: errorMessage }), {
      status: error instanceof ExamRequestError ? error.status : 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
