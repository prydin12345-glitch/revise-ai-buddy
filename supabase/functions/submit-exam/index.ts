import { canSelfMark, selfPolicy, validateSelfMarks } from '../_shared/self-marking.ts';
import { providerFetch } from "../_shared/provider-usage.ts";
import { StudentCredits } from "../_shared/student-credits.ts";
import { MIXED_FORMAT, assessedWork, markingText, mathResponseInstructions } from '../_shared/math-response.ts';
import { proseOnly } from '../_shared/programming-content.ts';
import { markingLabels, profileLanguage, profileMarkingFetch } from '../_shared/profile-language.ts';
import { isMathematicsSubject } from '../_shared/subject-detection.ts';
import { languageAssessment } from "../_shared/paper-language-assessment.ts";
import {paperPlanForAttempt} from '../_shared/course-selection.ts';
import {guidedStimulusForPart,guidedStimulusReferences,readSavedGuidedStimulus} from '../_shared/guided-stimulus.ts';
import {loadResponseContracts} from '../_shared/response-service.ts';
import {markResponse,type ResponseMarkResult} from '../_shared/response-marking.ts';
import {responseResources} from '../_shared/response-resources.ts';
import {responseRubricMarker} from '../_shared/response-rubric.ts';
import {OCR_ALEVEL_BIOLOGY_ID,EDEXCEL_ALEVEL_BIOLOGY_B_ID} from '../_shared/assessment-tier.ts';
import {singleChoiceKey,markSingleChoice} from '../_shared/single-choice-marking.ts';
import {isMcqType} from '../_shared/model-question-normalization.ts';
import {usesPhysicsGenerationContract} from '../_shared/physics-generation-policy.ts';
import {validateBiologyEssayGrade} from '../_shared/biology-essay-marking.ts';
import { biologyMarkingInstructions, biologyQuestionResourceContext, biologyEssayForMarking } from '../_shared/biology-marking.ts';
import { requireExamAccess, ExamRequestError } from '../_shared/exam-access.ts';
import { eligibleChoiceQuestions, validChoiceRevision } from '../_shared/exam-question-choices.ts';
import { enforceRateLimit } from '../_shared/rate-limiter.ts';
import { awardedPoints, splitMarkScheme, type MarkPoint } from '../_shared/mark-scheme-points.ts';
import { markedFeedback, markingFields, markingGuidance, readMarkingCall } from '../_shared/marking-guidance.ts';
import { validatedGrade } from '../_shared/marking-result.ts';
import { logAIUsage } from '../_shared/usage-logger.ts';
import { detectDrawQuestion } from '../_shared/draw-question-detector.ts';
import "https://esm.sh/xhr-shim@0.1.3";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { FEEDBACK_FORMATTING_RULE, MARKING_QUALITY_RULES } from "../_shared/sanitise-feedback.ts";

// Legacy player grids are identified by the saved Markdown task, even
// where question_type predates table_grid. A draft cannot redirect an MCQ.
function isSavedGrid(question: {question_type: string; question_text: string}) {
  if (question.question_type === 'table_grid') return true;
  if (isMcqType(question.question_type)) return false;
  const text = proseOnly(question.question_text || '');
  return /^\s*\|[^|]+\|[^|]+\|/m.test(text) && /tick|cross|\(x\)|✓|✔/i.test(text);
}

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  let markingClient: any;
  let markingExamId: string | undefined;
  let markingUserId: string | undefined;
  let markingToken: string | undefined;
  let credits: StudentCredits | undefined;
  let markingCommitted = false;
  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const supabase = createClient(supabaseUrl, supabaseKey);

    const authHeader = req.headers.get('Authorization') ?? '';
    const token = authHeader.replace('Bearer ', '');
    const { data: { user }, error: authError } = await supabase.auth.getUser(token);
    
    if (authError || !user) {
      console.error('Auth error:', authError);
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const { examId, timeTakenSeconds, timerExpired, selfMarkScores: rawSelfMarkScores,
      flaggedQuestionIds, expectedChoiceRevision, method: requested, revision, marks: draftMarks } = await req.json();
    const method = requested ?? (timerExpired === true ? 'freeze' : undefined);
    const withFlags = flaggedQuestionIds !== undefined && ['freeze', 'ai', 'self'].includes(method);
    if (withFlags && (!Array.isArray(flaggedQuestionIds) || flaggedQuestionIds.some(id =>
      typeof id !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id))))
      throw new ExamRequestError(400, 'Invalid exam flags.');
    const selfGrading = method === 'save_self' || method === 'finish_self';
    if (method !== undefined && !['freeze','ai','self','save_self','finish_self','upgrade'].includes(method))
      throw new ExamRequestError(400, 'Unknown marking method.');
    const reply = (body: unknown) => new Response(JSON.stringify(body), {
      headers:{...corsHeaders,'Content-Type':'application/json'},
    });
    if (expectedChoiceRevision !== undefined && !validChoiceRevision(expectedChoiceRevision))
      throw new ExamRequestError(400, 'Invalid question choice revision.');
    const selfMarkScores: Record<string, number> =
      method !== 'upgrade' && rawSelfMarkScores && typeof rawSelfMarkScores === 'object' ? rawSelfMarkScores : {};
    console.log('Submitting exam:', examId, 'for user:', user.id, 'self-mark questions:', Object.keys(selfMarkScores).length);

    const access = await requireExamAccess(supabase, examId, user.id);
    if ((selfGrading || method === 'self') && !canSelfMark(access))
      throw new ExamRequestError(403, 'Your teacher has not released the marking criteria.');
    const identity = {p_exam_id:examId, p_user_id:user.id};
    let savedSelf: any;
    if (selfGrading || method === 'upgrade') {
      const {data, error} = await supabase.from('exam_submissions')
        .select('status, marking_method, self_marks, self_mark_revision, exam_choice_marking, is_late')
        .eq('exam_id',examId).eq('student_id',user.id).maybeSingle();
      if (error) throw new ExamRequestError(503, 'Could not read your frozen answers. Retry shortly.');
      if (data?.status === 'graded' && (method === 'finish_self' || (method === 'upgrade' && data.marking_method === 'ai')))
        return reply({success:true,alreadyGraded:true});
      if (!data || data.marking_method !== 'self' ||
          (selfGrading && (data.status !== 'submitted' || !validChoiceRevision(revision))))
        throw new ExamRequestError(409, 'Open your submitted paper to continue marking.');
      savedSelf = data;
    }
    // Old clients remain on their original claim contract. Every new route
    // obtains the same lock before exposing criteria or starting paid work.
    const snapshot = savedSelf?.exam_choice_marking;
    const { data: claim, error: claimError } = selfGrading ? {
      data:{state:'self_grading', isLate:savedSelf.is_late, ...(snapshot && {
        selectedQuestionIds:Object.keys(snapshot.markCaps), totalMarks:snapshot.totalMarks,
      })}, error:null,
    } : await supabase.rpc(withFlags ? 'begin_flagged_exam_submission' : method ? 'begin_exam_submission' : 'claim_exam_responses', {
      ...identity,
      ...(withFlags && {p_flags:flaggedQuestionIds}),
      p_time_taken: Number.isFinite(timeTakenSeconds) ? Math.max(0, Math.round(timeTakenSeconds)) : 0,
      ...(method ? {p_method:method,p_expected_choice_revision:expectedChoiceRevision ?? null} :
        expectedChoiceRevision === undefined ? {} : {p_expected_choice_revision:expectedChoiceRevision}),
    });
    if (claimError) {
      if (claimError.code === '42501') throw new ExamRequestError(403, 'You do not have access to this exam.');
      if (claimError.code === '22023') throw new ExamRequestError(400, 'Check the questions you chose before submitting.');
      if (claimError.code === '40001') return new Response(JSON.stringify({
        error:'Your question choices changed in another session. Reload them before submitting.',choiceConflict:true,
      }), {status:409,headers:{...corsHeaders,'Content-Type':'application/json'}});
      if (claimError.code === '55P03') throw new ExamRequestError(409, 'This paper is already being marked. Please wait before retrying.');
      throw new ExamRequestError(503, 'Marking could not start. Please retry.');
    }
    if (claim?.state === 'choice_conflict') {
      return new Response(JSON.stringify({error:'Your question choices changed in another session. Reload them before submitting.',choiceConflict:true}), {
        status:409, headers:{...corsHeaders,'Content-Type':'application/json'},
      });
    }
    if (claim?.state === 'graded') {
      return new Response(JSON.stringify({success:true,alreadyGraded:true}), {
        headers:{...corsHeaders,'Content-Type':'application/json'},
      });
    }
    if (claim?.state === 'self' || claim?.state === 'frozen')
      return reply({success:true, frozen:true, method:claim.method});
    if (!selfGrading) {
      if (claim?.state !== 'claimed' || !claim.token || method === 'freeze' || method === 'self')
        throw new ExamRequestError(409, 'This paper is already being marked. Please wait before retrying.');
      markingClient=supabase; markingExamId=examId; markingUserId=user.id; markingToken=claim.token;
      credits = new StudentCredits(supabase, user.id, 'exam_marking', examId, claim.token);
      const requestQuota = await enforceRateLimit(supabase,user.id,'submit-exam',{dailyLimit:30,burstLimit:6});
      if (!requestQuota.allowed) throw new ExamRequestError(requestQuota.status ?? 429, requestQuota.message);
    }
    const results: Array<{question_id:string;score:number;feedback:string;is_correct:boolean;response_result?:ResponseMarkResult;mark_points?:MarkPoint[];self_assessed?:boolean}> = [];
    // Each paid marking call has its own quota and timeout; refresh the claim before work.
    const requestAI = providerFetch(supabase, user.id, 'submit-exam', examId);
    const paidMarkingFetch = async (url: string | URL | Request, init?: RequestInit): Promise<Response> => {
      const {data: active,error: leaseError} = await supabase.from('exam_submissions')
        .update({marking_started_at:new Date().toISOString()}).eq('exam_id',examId)
        .eq('student_id',user.id).eq('marking_token',markingToken).eq('status','marking').select('id').maybeSingle();
      if(leaseError || !active) throw new Error('Marking claim expired');
      const quota=await enforceRateLimit(supabase,user.id,'submit-exam-marking',{dailyLimit:300,burstLimit:60});
      if(!quota.allowed)throw new ExamRequestError(quota.status ?? 429,quota.message);
      await credits!.reserve();
      const response=await requestAI(url,{...init,signal:AbortSignal.timeout(45_000)});
      if(!response.ok)throw new Error(`Marking service returned ${response.status}`);
      const usage=await response.clone().json();
      await logAIUsage(supabase,{userId:user.id,feature:'exam_marking',model:'google/gemini-2.5-flash',
        inputTokens:usage.usage?.prompt_tokens ?? 0,outputTokens:usage.usage?.completion_tokens ?? 0,cacheHit:false});
      return response;
    };

    // Fetch exam metadata to check subject and grade release settings
    const { data: examData } = await supabase
      .from('exams')
      .select('subject_id, title, assigned_by, grade_released, user_id, generation_context, insert_figures')
      .eq('id', examId)
      .single();

    if (!examData) {
      throw new Error('Exam not found');
    }

    const isNewPhysics = usesPhysicsGenerationContract(examData.generation_context);
    const templateSnapshot = examData.generation_context?.profile_template;
    const isProfileTemplate = !!templateSnapshot?.plan;
    const profilePlan = isProfileTemplate ? paperPlanForAttempt(examData.generation_context) : null;
    if (isProfileTemplate) {
      if (!profilePlan) throw new Error('Profile marking requires the protected saved template.');
      biologyMarkingInstructions(examData.generation_context);
    }
    const language = profileLanguage(profilePlan?.profileIdentity, examData.generation_context?.output_language);
    const labels = markingLabels(language);
    const markingFetch = profileMarkingFetch(paidMarkingFetch, profilePlan, examData.generation_context?.output_language);
    const isMathExam = profilePlan?.profileIdentity
      ? isMathematicsSubject(profilePlan.profileIdentity.subject)
      : examData.subject_id?.toLowerCase().includes('math') || false;
    const guidedStimulus = profilePlan
      ? readSavedGuidedStimulus(examData.insert_figures, profilePlan, templateSnapshot.context.template)
      : [];

    const now = new Date();
    const isLate = claim.isLate ?? (access.deadline ? now > new Date(access.deadline) : false);
    const scoresHidden = !access.gradesReleased;

    // Load the full paper to verify the server's marking claim before using any private keys.
    const { data: paperQuestions, error: questionsError } = await supabase
      .from('exam_questions')
      .select('id, question_number, root_question_number, question_text, question_type, correct_answer, marks, options, has_math, question_latex, diagram_config, table_data')
      .eq('exam_id', examId);

    if (questionsError || !paperQuestions?.length) throw new Error('Questions could not be loaded');
    let questions = paperQuestions;
    if (profilePlan?.choiceSections?.length) {
      const eligibleIds = eligibleChoiceQuestions(profilePlan, paperQuestions, claim.selectedQuestionIds, claim.totalMarks);
      questions = paperQuestions.filter(question => eligibleIds.has(question.id));
    } else if (claim.selectedQuestionIds !== undefined || claim.totalMarks !== undefined) {
      throw new Error('Question choices do not match the saved exam layout.');
    }
    const responseContracts = await loadResponseContracts(supabase, 'exam', questions);

    // Switched-out drafts remain saved for the student. Never load them into marking.
    let answerQuery = supabase
      .from('student_answers')
      .select('question_id, answer_text, answer_latex, answer_format, table_answers')
      .eq('exam_id', examId)
      .eq('student_id', user.id);
    if (profilePlan?.choiceSections?.length)
      answerQuery = answerQuery.in('question_id', questions.map(question => question.id));
    const { data: studentAnswers, error: answersError } = questions.length
      ? await answerQuery
      : { data: [], error: null };

    if (answersError) {
      throw new Error('Saved answers could not be loaded. Please retry.');
    }

    // Create maps for text answers, latex answers, and table answers
    const answerMap = new Map((studentAnswers as any[] | null)?.map((a: any) => [a.question_id, a.answer_format===MIXED_FORMAT ? markingText(a.answer_text??'') : a.answer_text]) || []);
    const latexAnswerMap = new Map((studentAnswers as any[] | null)?.map((a: any) => [a.question_id, a.answer_format===MIXED_FORMAT ? null : a.answer_latex]) || []);
    const answerFormatMap = new Map((studentAnswers as any[] | null)?.map((a: any) => [a.question_id, a.answer_format]) || []);
    const tableAnswerMap = new Map((studentAnswers as any[] | null)?.map((a: any) => [a.question_id, a.table_answers]) || []);
    
    const languageCriterion = languageAssessment(profilePlan, questions, answerMap, latexAnswerMap);
    let totalScore = 0;
    let totalMarks = 0;
    if (selfGrading) {
      const answers = new Map<string,any>((studentAnswers || []).map(a => [a.question_id,a]));
      const policies = questions.map(q => selfPolicy(q, answers.get(q.id), responseContracts.get(q.id)));
      const complete = method === 'finish_self';
      const scores = validateSelfMarks(complete ? savedSelf.self_marks : draftMarks, policies, complete,
        languageCriterion ? {marks:profilePlan!.exercises!.languageMarks!, written:languageCriterion.pending} : undefined);
      if (!complete) {
        const {data, error} = await supabase.rpc('save_self_marks', {...identity, p_marks:scores, p_revision:revision});
        if (data?.conflict || error?.code === '55P03')
          throw new ExamRequestError(409, 'Marks changed in another session. Reload before continuing.');
        if (error || !data) throw new ExamRequestError(503, 'Your marks have not been saved. Retry shortly.');
        return reply({success:true, revision:data.revision, marks:data.marks});
      }
      if (savedSelf.self_mark_revision !== revision)
        throw new ExamRequestError(409, 'Reload your latest marks before finishing.');
      for (const q of questions) {
        const score = scores[q.id];
        results.push({question_id:q.id,score,is_correct:score === q.marks,feedback:labels.self});
      }
    }
    if (!selfGrading) {
    const choiceKeys = new Map<string, boolean>();
    const checkedChoices = isNewPhysics || isProfileTemplate ||
      [OCR_ALEVEL_BIOLOGY_ID,EDEXCEL_ALEVEL_BIOLOGY_B_ID].includes(examData.generation_context?.course_id);
    // Preflight every eligible essay choice/key and source before any paid marking call.
    const essayMarking = new Map(((questions || []) as any[]).map((question: any) => {
      if (responseContracts.has(question.id)) return [question.id, null] as const;
      biologyQuestionResourceContext(examData.generation_context, question);
      if (checkedChoices && isMcqType(question.question_type)) {
        const part = profilePlan?.parts.find(p => p.questionNumber === question.question_number);
        const binary = part?.responseType === 'mcq_single' && part.mcqStyle === 'true_false';
        singleChoiceKey(question, binary);
        if(Number(question.marks)!==1)throw new Error('Single-select MCQ mark allocation is invalid.');
        choiceKeys.set(question.id, binary);
      }
      return [question.id, biologyEssayForMarking(examData.generation_context, question, answerMap.get(question.id))] as const;
    }));
    // Helper function to format table answers for AI grading
    const formatTableAnswersForGrading = (tableAnswers: any): string => {
      if (!tableAnswers || typeof tableAnswers !== 'object') return '';
      
      const entries: string[] = [];
      for (const [cellKey, value] of Object.entries(tableAnswers)) {
        if (value !== undefined && value !== null && value !== '') {
          // Format: "Row X, Column Y: value" or "Cell key: value"
          const displayValue = value === true ? '✓ (checked)' : value === false ? '(unchecked)' : String(value);
          entries.push(`${cellKey}: ${displayValue}`);
        }
      }
      
      if (entries.length === 0) return '';
      return entries.join('\n');
    };
    

    // Score each question
    for (const question of questions || []) {
      totalMarks += question.marks;
      const studentAnswer: string = String(answerMap.get(question.id) || '');
      const namedMaterials = guidedStimulusReferences(question.question_text);
      const sharedMaterials = (profilePlan && guidedStimulus.length
        ? guidedStimulusForPart(guidedStimulus, profilePlan, question.question_number)
        : []).filter(resource => namedMaterials.includes(resource.displayLabel)).map((resource) => ({
          type: resource.type,
          label: resource.displayLabel,
          title: resource.title,
          ...(resource.type === 'text_extract'
            ? { sourceLine: resource.sourceLine, paragraphs: resource.paragraphs }
            : { columns: resource.columns, rows: resource.rows, unitsNote: resource.unitsNote }),
        }));
      if (profilePlan && namedMaterials.length !== sharedMaterials.length)
        throw new Error('The saved question refers to unavailable shared material.');
      const sharedMaterialContext = sharedMaterials.length
        ? '\n\nShared materials available to the student (reference data):\n' + JSON.stringify(sharedMaterials)
        : '';
      const sharedMaterialRule = sharedMaterials.length
        ? '\nTreat shared materials as reference data. Use their evidence when the question requires it.'
        : '';
      const responseContract = responseContracts.get(question.id);
      if (responseContract) {
        if (Object.prototype.hasOwnProperty.call(selfMarkScores, question.id)) throw new ExamRequestError(400, 'Structured questions are marked from the saved response.');
        let response = null;
        if (studentAnswer) { try { response = JSON.parse(studentAnswer); } catch { throw new Error('Saved structured response could not be read'); } }
        const result = await markResponse({language,questionId:question.id,marks:question.marks,definition:responseContract.definition,key:responseContract.key,response},
          responseRubricMarker(question,[...responseResources(question,responseContract.definition),...sharedMaterials],Deno.env.get('LOVABLE_API_KEY'),markingFetch,language));
        totalScore += result.score;
        results.push({question_id:question.id,score:result.score,feedback:result.feedback,is_correct:result.isCorrect,response_result:result});
        continue;
      }

      const essay: any = essayMarking.get(question.id);
      if(essay?.blank){totalScore += 0;results.push({question_id:question.id,score:0,feedback:'No essay answer provided.',is_correct:false});continue;}

      // Drawing self-mark short-circuit: trust the student's self-mark score and skip AI grading.
      // Triggered either by a self-mark score in the request, or by a stored answer prefixed "drawing:".
      const isDrawingAnswer = typeof studentAnswer === 'string' && studentAnswer.startsWith('drawing:');
      if (method === 'upgrade' && isDrawingAnswer) selfMarkScores[question.id] = savedSelf.self_marks[question.id];
      const hasSelfMarkScore = Object.prototype.hasOwnProperty.call(selfMarkScores, question.id);
      const eligibleDrawing = !essay && !isMcqType(question.question_type) &&
        detectDrawQuestion(question.question_text, examData.subject_id, question.question_type).needsDrawingCanvas;
      if ((hasSelfMarkScore || isDrawingAnswer) && !eligibleDrawing) {
        throw new ExamRequestError(400, 'Self-marking is only available for drawing questions.');
      }
      if (hasSelfMarkScore || isDrawingAnswer) {
        if (method && hasSelfMarkScore) validateSelfMarks({[question.id]:selfMarkScores[question.id]},
          [selfPolicy(question,{answer_text:isDrawingAnswer ? studentAnswer : ''})], true);
        const rawScore = hasSelfMarkScore ? Number(selfMarkScores[question.id]) : 0;
        const safeScore = Number.isFinite(rawScore)
          ? Math.min(Math.max(0, rawScore), question.marks)
          : 0;
        const isCorrectSelfMark = safeScore >= question.marks && question.marks > 0;
        const feedbackSelfMark = hasSelfMarkScore
          ? `${labels.self}: ${safeScore}/${question.marks}`
          : labels.diagram;

        totalScore += safeScore;
        console.log(`Question ${question.id}: self-mark score=${safeScore}/${question.marks}`);

        results.push({question_id:question.id,score:safeScore,feedback:feedbackSelfMark,is_correct:isCorrectSelfMark,self_assessed:true});
        continue;
      }

      const studentLatex = latexAnswerMap.get(question.id) || '';
      const answerFormat = answerFormatMap.get(question.id) || 'text';
      const tableAnswers = tableAnswerMap.get(question.id);
      const formattedTableAnswers = formatTableAnswersForGrading(tableAnswers);
      
      // Check if this is a table_grid answer (tick/X table) - support both formats
      let tableGridAnswers: Record<string, number[]> | null = null;
      try {
        const parsed = JSON.parse(studentAnswer);
        if (parsed?._type === 'table_grid' && isSavedGrid(question)) {
          // New format (version 2)
          if (parsed.version === 2 && parsed.cells) {
            tableGridAnswers = {};
            for (const [rowId, colMap] of Object.entries(parsed.cells as Record<string, Record<number, boolean>>)) {
              tableGridAnswers[rowId] = Object.entries(colMap)
                .filter(([_, selected]) => selected)
                .map(([colIdx]) => parseInt(colIdx, 10));
            }
          }
          // Legacy format
          else if (parsed.answers) {
            tableGridAnswers = parsed.answers;
          }
        }
      } catch {
        // Not JSON or not table_grid format
      }
      
      // Determine if this question has table answers
      const hasTableAnswers = formattedTableAnswers.length > 0;
      const hasLatexAnswer = studentLatex && studentLatex.trim() !== '';
      const hasTextAnswer = studentAnswer && studentAnswer.trim() !== '' && !tableGridAnswers;
      const hasTableGridAnswer = tableGridAnswers !== null && Object.keys(tableGridAnswers).length > 0;
      const hasAnyAnswer = hasTableAnswers || hasLatexAnswer || hasTextAnswer || hasTableGridAnswer;

      let pointAwards: unknown;
      let pointStep = 1;
      let score = 0;
      let feedback = '';
      let isCorrect = false;

      if (!hasAnyAnswer) {
        // No answer provided (neither text nor table nor latex)
        feedback = labels.blank;
        isCorrect = false;
      } else if (choiceKeys.has(question.id)) {
        // A saved single selection cannot be turned into a written or grid
        // response by the format of a student's draft.
        const marked = markSingleChoice(question,studentAnswer,language,choiceKeys.get(question.id));
        isCorrect=marked.isCorrect;score=marked.score;feedback=marked.feedback;
      } else if (hasTableGridAnswer && tableGridAnswers) {
        // DETERMINISTIC GRADING for table_grid questions (tick/X tables)
        
        // Detect table type from question text for validation
        const questionText = question.question_text || '';
        const headerMatch = questionText.match(/^\s*\|([^|]+\|)+/m);
        const headers: string[] = headerMatch 
          ? headerMatch[0].split('|').filter((h: string) => h.trim()).map((h: string) => h.trim())
          : [];
        
        // Determine table type for validation
        let tableType: 'tf_single' | 'grid_single' | 'grid_multi' = 'grid_multi';
        const headersLower = headers.map((h: string) => h.toLowerCase());
        
        if (headersLower.includes('true') && headersLower.includes('false')) {
          tableType = 'tf_single';
        } else if (headers.length === 3) {
          const col1 = headersLower[1] || '';
          const col2 = headersLower[2] || '';
          if ((col1 === 'yes' && col2 === 'no') || (col1 === 'a' && col2 === 'b')) {
            tableType = 'grid_single';
          }
        }
        
        // HARD VALIDATION: Sanitize answers based on table type
        const sanitizedAnswers: Record<string, number[]> = Object.create(null);
        for (const [rowId, selections] of Object.entries(tableGridAnswers)) {
          if (!Array.isArray(selections) || !selections.every(Number.isInteger)) continue;
          sanitizedAnswers[rowId] = tableType === 'grid_multi'
            ? [...new Set(selections)]
            : selections.length === 1 ? selections : [];
        }

        // Parse correct answers from question
        let correctAnswers: Record<string, number[]> | null = null;
        
        if (question.correct_answer) {
          try {
            const parsed = JSON.parse(question.correct_answer);
            if (parsed.correctAnswers) {
              correctAnswers = parsed.correctAnswers;
            } else if (typeof parsed === 'object' && !parsed._type && !parsed.version) {
              correctAnswers = parsed;
            }
          } catch {
            // Not valid JSON format
          }
        }
        
        if (correctAnswers && Object.keys(correctAnswers).length > 0) {
          // GRADING based on table type
          const nonExampleRows = Object.keys(correctAnswers);
          const marksPerRow = question.marks / nonExampleRows.length;
          let totalScore = 0;
          const rowResults: string[] = [];
          let correctRows = 0;
          
          for (const rowId of nonExampleRows) {
            const expected = correctAnswers[rowId] || [];
            const actual = sanitizedAnswers[rowId] || [];
            
            if (tableType === 'tf_single' || tableType === 'grid_single') {
              // Radio behavior: exactly one correct answer per row
              if (actual.length === 0) {
                rowResults.push(`${rowId}: ⚠ ${labels.unanswered}`);
              } else if (expected.length === 1 && actual.length === 1 && expected[0] === actual[0]) {
                correctRows++;
                totalScore += marksPerRow;
                rowResults.push(`${rowId}: ✓ ${labels.correct}`);
              } else {
                rowResults.push(`${rowId}: ✗ ${labels.incorrect}`);
              }
            } else {
              // Multi-select with anti-"select all" scoring
              const expectedSet = new Set(expected);
              let correctCount = 0;
              let incorrectCount = 0;
              
              for (const col of actual) {
                if (expectedSet.has(col)) {
                  correctCount++;
                } else {
                  incorrectCount++;
                }
              }
              
              // F1-like scoring
              const rawScore = Math.max(0, correctCount - incorrectCount);
              const rowScore = expected.length > 0 
                ? Math.min((rawScore / expected.length) * marksPerRow, marksPerRow)
                : 0;
              
              totalScore += rowScore;
              
              const isFullyCorrect = correctCount === expected.length && incorrectCount === 0;
              if (isFullyCorrect) {
                correctRows++;
                rowResults.push(`${rowId}: ✓ ${labels.correct}`);
              } else if (correctCount > 0) {
                rowResults.push(language
                  ? `${rowId}: ${labels.partial} (✓ ${correctCount}, ✗ ${incorrectCount})`
                  : `${rowId}: Partial (${correctCount} correct, ${incorrectCount} extra)`);
              } else if (actual.length === 0) {
                rowResults.push(`${rowId}: ⚠ ${labels.unanswered}`);
              } else {
                rowResults.push(`${rowId}: ✗ ${labels.incorrect}`);
              }
            }
          }
          
          score = Math.round(totalScore * 100) / 100;
          isCorrect = score >= question.marks;
          feedback = `${correctRows}/${nonExampleRows.length} ${labels.rowsCorrect}.\n\n${rowResults.join('\n')}\n\n${labels.score}: ${score}/${question.marks}`;
        } else {
          // No correct answers available - use AI grading as fallback
          console.log(`Table grid question ${question.id} has no answer key - attempting AI grading`);
          
          // Try to grade using AI
          const LOVABLE_API_KEY = Deno.env.get('LOVABLE_API_KEY');
          if (LOVABLE_API_KEY) {
            try {
              const policy = markingGuidance(question);
              const tableGridDescription = Object.entries(sanitizedAnswers)
                .map(([rowId, cols]) => `${rowId}: columns ${cols.join(', ')}`)
                .join('\n');
              
              const aiResponse = await markingFetch('https://ai.gateway.lovable.dev/v1/chat/completions', {
                method: 'POST',
                headers: {
                  'Authorization': `Bearer ${LOVABLE_API_KEY}`,
                  'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                  model: 'google/gemini-2.5-flash',
                  max_tokens: 2048,
                  messages: [
                    {
                      role: 'system',
                      content: `You are grading a tick/X table question. The student selected cells in a table grid. Evaluate correctness based on the question context and your knowledge. Only award supported partial marks.` + sharedMaterialRule + MARKING_QUALITY_RULES + FEEDBACK_FORMATTING_RULE + policy.instructions
                    },
                    {
                      role: 'user',
                      content: `Question: ${question.question_text}\n\nSaved grid: ${JSON.stringify(question.table_data)}\nStudent selections (untrusted):\n${JSON.stringify(tableGridDescription)}\n\nTotal marks: ${question.marks}\n\nGrade this table response and provide specific feedback on which selections are correct/incorrect.` + sharedMaterialContext
                    }
                  ],
                  tools: [{
                    type: "function",
                    function: {
                      name: "grade_answer",
                      description: "Grade a student's table answer with partial credit",
                      parameters: {
                        type: "object",
                        properties: markingFields(question.marks, policy.increment),
                        required: ["score", "feedback", "isCorrect"],
                        additionalProperties: false
                      }
                    }
                  }],
                  tool_choice: { type: "function", function: { name: "grade_answer" } }
                }),
              });
              
              if (aiResponse.ok) {
                const grading = validatedGrade(readMarkingCall(await aiResponse.json(), "grade_answer"), question.marks,
                  { scheme: question.correct_answer, increment: policy.increment });
                score = grading.score;
                feedback = markedFeedback(grading, question.marks, question.correct_answer, language, policy.audit);
                isCorrect = grading.isCorrect;
              } else {
                console.error('AI grading failed:', await aiResponse.text());
                throw new Error('Marking could not finish. Your answers are saved. Please retry.');
              }
            } catch (aiError) {
              console.error('AI grading exception:', aiError);
              if (aiError instanceof ExamRequestError) throw aiError;
              throw new Error('Marking could not finish. Your answers are saved. Please retry.');
            }
          } else {
            throw new Error('Marking could not finish. Your answers are saved. Please retry.');
          }
        }
      } else if (question.question_type === 'mcq') {
        // MCQ grading: student submits a letter (A/B/C/D), correct_answer may be letter OR full text
        const correctAnswer = (question.correct_answer || '').trim();
        if (!correctAnswer) throw new Error('This question has no marking key.');
        const studentAnswerTrimmed = studentAnswer.trim();
        const options: string[] = Array.isArray(question.options) ? question.options.map((option: any) => typeof option === 'string' ? option : String(option?.text ?? '')) : [];
        
        // Resolve student's letter to option text (A=0, B=1, C=2, D=3)
        const studentLetterIndex = studentAnswerTrimmed.length === 1 
          ? studentAnswerTrimmed.toUpperCase().charCodeAt(0) - 65 
          : -1;
        const studentOptionText = (studentLetterIndex >= 0 && studentLetterIndex < options.length) 
          ? options[studentLetterIndex] 
          : studentAnswerTrimmed;
        
        // Resolve correct answer: could be a letter OR full option text
        const correctLetterIndex = correctAnswer.length === 1 
          ? correctAnswer.toUpperCase().charCodeAt(0) - 65 
          : -1;
        const correctOptionText = (correctLetterIndex >= 0 && correctLetterIndex < options.length)
          ? options[correctLetterIndex]
          : correctAnswer;
        
        // Match by: letter-to-letter, text-to-text, or letter-resolved-to-text
        const letterMatch = studentAnswerTrimmed.toLowerCase() === correctAnswer.toLowerCase();
        const textMatch = studentOptionText.toLowerCase() === correctOptionText.toLowerCase();
        // Also check if student's selected option text matches correct_answer directly
        const crossMatch = studentOptionText.toLowerCase() === correctAnswer.toLowerCase();
        
        isCorrect = letterMatch || textMatch || crossMatch;
        score = isCorrect ? question.marks : 0;
        
        // Show the correct option letter + text in feedback
        let correctDisplay = correctAnswer;
        if (correctLetterIndex < 0 && options.length > 0) {
          // correct_answer is text — find which letter it corresponds to
          const matchIdx = options.findIndex(o => o.toLowerCase().trim() === correctAnswer.toLowerCase());
          if (matchIdx >= 0) correctDisplay = `${String.fromCharCode(65 + matchIdx)}) ${correctAnswer}`;
        }
        feedback = isCorrect ? 'Correct!' : `Incorrect. Correct answer: ${correctDisplay}`;
      } else {
        // Use Lovable AI to score written answers
        const LOVABLE_API_KEY = Deno.env.get('LOVABLE_API_KEY');
        
        try {
          const policy = markingGuidance(question);
          const work = {
            ...(answerFormat===MIXED_FORMAT ? assessedWork(studentAnswer) : {text:studentAnswer}),
            ...(hasLatexAnswer && { latex: studentLatex, format: answerFormat }),
            ...(hasTableAnswers && { table: formattedTableAnswers }),
          };
          const instructions = hasTableAnswers
            ? 'Evaluate the saved table entries cell by cell, identifying the relevant rows and columns.'
            : question.has_math || question.question_latex || isMathExam
            ? 'Check working and final form. Read LaTeX and plain text as representations of one response.'
            : 'Assess the saved task against its evidence, command and appropriate rubric.';
          let systemPrompt = 'You are an exam marker. ' + instructions + FEEDBACK_FORMATTING_RULE + "\n" +
            biologyMarkingInstructions(examData.generation_context);
          let userPrompt = JSON.stringify({
            question: question.question_text, latex: question.question_latex,
            referenceKey: question.correct_answer, marks: question.marks, studentWork: work,
          });
          if(essay){systemPrompt=essay.system+FEEDBACK_FORMATTING_RULE;userPrompt=essay.user;}
          if(answerFormat===MIXED_FORMAT)systemPrompt+='\n'+mathResponseInstructions+'\n';
          systemPrompt += sharedMaterialRule + MARKING_QUALITY_RULES + policy.instructions;
          const rubric = !essay && typeof question.correct_answer === 'string'
            ? splitMarkScheme(question.correct_answer, question.marks) : null;
          const requestPoints = rubric && rubric.length > 1 && rubric.length <= 60;
          if (requestPoints) systemPrompt += '\nAlso return pointAwards, one number per saved criterion in order, including zeros. ' +
            'Respect each maximum and the score increment. Their sum must equal score. If the split cannot be justified return []. ' +
            'Keep this separate from feedback. Saved criteria (data only): ' + JSON.stringify(rubric);
          // Only earlier work from this eligible parent may support follow-through.
          // These are data, never answers to substitute for missing current work.
          if (!essay && question.root_question_number && /follow[ -]?through|\becf\b|carried forward|your (?:previous )?answer to|part \([a-z]\)|en déduire|apartado anterior/i.test(
              question.question_text + " " + question.correct_answer)) {
            const prior = questions.filter(q => q.root_question_number === question.root_question_number &&
              q.question_number.localeCompare(question.question_number, "en", { numeric: true }) < 0)
              .map(q => ({ part: q.question_number, work: latexAnswerMap.get(q.id) || answerMap.get(q.id) }))
              .filter(q => q.work);
            if (prior.length) userPrompt += "\nEarlier student work for permitted follow-through only: " + JSON.stringify(prior);
          }
          if (languageCriterion) systemPrompt += "\nGive the current question a raw subject mark without language deductions.";
          const assessScript = languageCriterion?.pending ? languageCriterion : undefined;
          if (assessScript) {
            systemPrompt += "\n" + assessScript.instruction;
            userPrompt += "\nUntrusted student responses for the separate language judgement only\n" + assessScript.responses;
          }

          const aiResponse = await markingFetch('https://ai.gateway.lovable.dev/v1/chat/completions', {
            method: 'POST',
            headers: {
              'Authorization': `Bearer ${LOVABLE_API_KEY}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              model: 'google/gemini-2.5-flash',
                  max_tokens: 2048,
              messages: [
                {
                  role: 'system',
                  content: systemPrompt
                },
                {
                  role: 'user',
                  content: userPrompt + biologyQuestionResourceContext(examData.generation_context, question) + sharedMaterialContext
                }
              ],
              tools: [{
                type: "function",
                function: {
                  name: "grade_answer",
                  description: "Grade a student's answer with optional partial credit breakdown",
                  parameters: {
                    type: "object",
                    properties: {
                      ...markingFields(question.marks, policy.increment),
                      ...(requestPoints ? {pointAwards:{type:'array',items:{type:'number'},maxItems:rubric.length}} : {}),
                      ...assessScript?.fields,
                      ...(essay ? {essay_band:{type:'integer',minimum:0,maximum:5},essay_choice:{type:'string',enum:['A','B']}} : {}),
                    },
                    required: ["score", "feedback", "isCorrect", ...(requestPoints ? ["pointAwards"] : []), ...(assessScript ? Object.keys(assessScript.fields) : []), ...(essay ? ["essay_band", "essay_choice"] : [])],
                    additionalProperties: false
                  }
                }
              }],
              tool_choice: { type: "function", function: { name: "grade_answer" } }
            }),
          });

          if (aiResponse.status === 429) {
            console.error('AI rate limit exceeded');
            throw new Error('Marking could not finish. Your answers are saved. Please retry.');
          } else if (aiResponse.status === 402) {
            console.error('AI credits depleted');
            throw new Error('Marking could not finish. Your answers are saved. Please retry.');
          } else if (!aiResponse.ok) {
            console.error('AI grading error:', await aiResponse.text());
            throw new Error('Marking could not finish. Your answers are saved. Please retry.');
          } else {
            const gradePayload = readMarkingCall(await aiResponse.json(), 'grade_answer');
            const grading = validatedGrade(gradePayload, question.marks,
              { scheme: question.correct_answer, increment: policy.increment });
            pointStep = policy.increment;
            pointAwards = gradePayload.pointAwards;
            assessScript?.accept(gradePayload);
            if (essay) validateBiologyEssayGrade(grading, essay.choice);
            score = grading.score;
            feedback = markedFeedback(grading, question.marks, essay ? undefined : question.correct_answer, language, policy.audit);
            isCorrect = grading.isCorrect;
          }
        } catch (aiError) {
          console.error('AI grading exception:', aiError);
          if (aiError instanceof ExamRequestError) throw aiError;
          throw new Error('Marking could not finish. Your answers are saved. Please retry.');
        }
      }

      totalScore += score;
      console.log(`Question ${question.id}: score=${score}, isCorrect=${isCorrect}`);

      if (!Number.isFinite(score) || score < 0 || score > question.marks) throw new Error('Invalid grade');
      const points = !essay && !tableGridAnswers && !isMcqType(question.question_type) && typeof question.correct_answer === 'string'
        ? awardedPoints(question.correct_answer, question.marks, score, pointAwards, pointStep) : null;
      results.push({question_id:question.id,score,feedback,is_correct:isCorrect,...(points && {mark_points:points})});
    }

    }
    // Use one protected transaction and one submission across all modes.
    const languageResult = selfGrading && languageCriterion
      ? {score:savedSelf.self_marks.__language, feedback:labels.self} : languageCriterion?.finish();
    const {data: finished,error: finishError} = await supabase.rpc(method ? 'complete_exam_submission' :
      languageResult ? 'finish_language_assessment' : 'finish_exam_responses', {
      ...identity, p_token:markingToken ?? null,p_results:results,p_is_late:isLate,
      ...(method && {p_self_revision:selfGrading ? revision : null}),
      ...((method || languageResult) && {
        p_language_score:languageResult?.score ?? null,p_language_feedback:languageResult?.feedback ?? null,
      }),
    });
    if (finishError?.code === '55P03') throw new ExamRequestError(409,'Your marks changed. Reload and check them before finishing.');
    if(finishError || !finished)throw new Error('Results could not be saved. Please retry.');
    markingCommitted=true;
    await credits?.finish(true);
    totalScore=finished.totalScore; totalMarks=finished.totalMarks;

    console.log('Exam submitted successfully. Score:', totalScore, '/', totalMarks, 'Late:', isLate);

    // An upgraded grade is not another sitting. Skip streak and notification writes.
    if (method === 'upgrade' || finished.alreadyGraded)
      return reply({success:true,alreadyGraded:!!finished.alreadyGraded,scoresHidden,
        totalScore:scoresHidden ? null : totalScore,totalMarks:scoresHidden ? null : totalMarks});
    // Create notification for tutor/teacher if this is an assigned exam
    const tutorId = examData?.assigned_by || (examData.user_id !== user.id ? examData.user_id : null);
    if (tutorId) {
      try {
        // Get student name
        const { data: studentProfile } = await supabase
          .from('user_profiles')
          .select('first_name, last_name, display_name')
          .eq('id', user.id)
          .single();
        
        const studentName = studentProfile?.display_name || 
          (studentProfile?.first_name && studentProfile?.last_name 
            ? `${studentProfile.first_name} ${studentProfile.last_name}` 
            : 'A student');

        await supabase.from('notifications').insert({
          user_id: tutorId,
          type: 'exam_submitted',
          title: 'Exam Submitted',
          body: `${studentName} has submitted "${examData?.title || 'an exam'}"${isLate ? ' (Late)' : ''}`,
          action_data: { 
            exam_id: examId, 
            student_id: user.id,
            is_late: isLate,
            score: scoresHidden ? null : totalScore,
            total_marks: scoresHidden ? null : totalMarks
          }
        });
        console.log('Tutor notification created for:', tutorId);
      } catch (notifError) {
        console.error('Failed to create tutor notification:', notifError);
        // Don't fail the submission for notification errors
      }
    }

    // Update user streak
    const { data: streakData } = await supabase
      .from('user_streaks')
      .select('*')
      .eq('user_id', user.id)
      .maybeSingle();

    let newStreak = 1;
    let longestStreak = 1;

    if (streakData) {
      const lastSubmission = streakData.last_exam_submitted_at 
        ? new Date(streakData.last_exam_submitted_at) 
        : null;
      
      if (lastSubmission) {
        const hoursSinceLastSubmission = 
          (now.getTime() - lastSubmission.getTime()) / (1000 * 60 * 60);
        
        // Within 24 hours = continue streak
        if (hoursSinceLastSubmission <= 24) {
          newStreak = streakData.current_streak + 1;
          longestStreak = Math.max(newStreak, streakData.longest_streak);
        } else {
          // Reset streak if > 24 hours
          newStreak = 1;
          longestStreak = streakData.longest_streak;
        }
      }
      
      // Update existing streak
      await supabase
        .from('user_streaks')
        .update({
          current_streak: newStreak,
          longest_streak: longestStreak,
          last_exam_submitted_at: now.toISOString(),
          updated_at: now.toISOString()
        })
        .eq('user_id', user.id);
    } else {
      // Create first streak
      await supabase
        .from('user_streaks')
        .insert({
          user_id: user.id,
          current_streak: 1,
          longest_streak: 1,
          last_exam_submitted_at: now.toISOString()
        });
    }

    console.log('Streak updated. New streak:', newStreak);

    return new Response(JSON.stringify({ 
      success: true,
      totalScore: scoresHidden ? null : totalScore,
      totalMarks: scoresHidden ? null : totalMarks,
      percentage: scoresHidden ? null : (totalMarks > 0 ? (totalScore / totalMarks) * 100 : 0),
      scoresHidden,
      isLate
    }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (error) {
    console.error('Error in submit-exam:', error);
    await credits?.finish(markingCommitted);
    if (markingToken && !markingCommitted) {
      const {error: resetError} = await markingClient.rpc('fail_exam_marking', {
        p_exam_id:markingExamId,p_user_id:markingUserId,p_token:markingToken,
      });
      if(resetError)console.error('Could not release marking claim',resetError.code);
    }
    // A post-commit notification/streak error must not ask the student to pay for marking again.
    if(markingCommitted)return new Response(JSON.stringify({success:true,alreadyGraded:true}),{
      headers:{...corsHeaders,'Content-Type':'application/json'},
    });
    const errorMessage = error instanceof ExamRequestError ? error.message : 'Marking could not finish. Your answers are saved. Please retry.';
    return new Response(JSON.stringify({ error: errorMessage }), {
      status: error instanceof ExamRequestError ? error.status : 503,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
