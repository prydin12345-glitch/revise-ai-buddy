import {canCreateRevision, allowedExam} from "../_shared/launch-checks.ts";
import {launchAccess,unavailable} from "../_shared/launch-policy.ts";
import { responseValidationCandidate, generatedResponse, validateGeneratedResponses, commitGeneratedResponses, loadGeneratedExamDrafts, responseSourceSnapshot, responseWritePayload } from '../_shared/response-generation.ts';
import { responseFormatsEnabled } from '../_shared/response-format-policy.ts';
import { paperPlanForAttempt } from '../_shared/course-selection.ts';
import { biologyScopeFromContext } from '../_shared/gcse-biology-scope.ts';
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { reconstructTransformationWrapper } from "../_shared/question-postprocessor.ts";
import { normalisePlainNotation, dropRepeatedQuestionStem } from "../_shared/plain-notation.ts";
import { isMcqType } from "../_shared/model-question-normalization.ts";

// Table cells are shown as plain text, so leaked maths code must become Unicode.
const tidyTableNotation = (dc: any) => {
  if (!dc || typeof dc !== 'object' || !Array.isArray(dc.rows)) return dc;
  const fix = (v: unknown) => (typeof v === 'string' ? normalisePlainNotation(v) : v);
  return {
    ...dc,
    headers: Array.isArray(dc.headers) ? dc.headers.map(fix) : dc.headers,
    rows: dc.rows.map((r: unknown) => (Array.isArray(r) ? r.map(fix) : r)),
  };
};
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  validateQuestionCandidates,
  describeDefects,
  type QuestionDefect,
} from "../_shared/question-contract-validator.ts";
import {usesPhysicsGenerationContract} from '../_shared/physics-generation-policy.ts';
import {buildPhysicsPaperPlan} from '../_shared/physics-paper-plan.ts';
import { resolveQuestionResources } from '../_shared/question-resources.ts';
import { isGenericPlan } from '../_shared/profile-template.ts';
import { guidedStimulusPaperIssues, readSavedGuidedStimulus } from '../_shared/guided-stimulus.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const lovableApiKey = Deno.env.get('LOVABLE_API_KEY')!;
    const supabase = createClient(supabaseUrl, supabaseKey);

    const authHeader = req.headers.get('Authorization')!;
    const token = authHeader.replace('Bearer ', '');
    const { data: { user }, error: authError } = await supabase.auth.getUser(token);
    
    if (authError || !user) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const { draftId } = await req.json();

    if (!draftId) {
      return new Response(JSON.stringify({ error: 'Draft ID required' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    console.log('Publishing exam:', draftId);

    // Verify exam ownership and fetch data
    const { data: exam, error: examError } = await supabase
      .from('exams')
      .select('*')
      .eq('id', draftId)
      .eq('user_id', user.id)
      .single();

    if (examError || !exam) {
      return new Response(JSON.stringify({ error: 'Exam not found' }), {
        status: 404,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (!await canCreateRevision(supabase,user.id,launchAccess(user))) return unavailable(corsHeaders);
    if (exam.status === "draft" && !allowedExam(exam,launchAccess(user))) return unavailable(corsHeaders);
    const plan = paperPlanForAttempt(exam.generation_context);
    const hasChoices = Boolean(plan?.choiceSections?.length);
    if (hasChoices && exam.status === 'archived') {
      return new Response(JSON.stringify({ error: 'Restore this archived exam before starting it.' }), {
        status: 409, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    if (hasChoices && exam.extraction_status !== 'completed') {
      return new Response(JSON.stringify({ error: 'Finish generating all the question alternatives before starting this paper.' }), {
        status: 409, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Fetch verified question drafts
    const { data: storedDrafts, error: draftError } = await supabase
      .from('exam_question_drafts')
      .select('*')
      .eq('exam_id', draftId)
      .order('question_number');

    if (draftError) {
      console.error('Fetch drafts error:', draftError);
      return new Response(JSON.stringify({ error: 'Failed to fetch question drafts' }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (!storedDrafts || storedDrafts.length === 0) {
      return new Response(JSON.stringify({ error: 'No questions found. Please extract questions first.' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if(responseFormatsEnabled(exam.generation_context) && exam.extraction_status!=='completed')throw new Error('Interactive extraction must finish successfully before publication');
    const sourceDrafts=storedDrafts.map(responseSourceSnapshot);
    const drafts=await loadGeneratedExamDrafts(supabase,storedDrafts,exam.generation_context);
    console.log(`Publishing ${drafts.length} extracted questions`);

    // Valid question types for exam_questions table
    // (Enforced by DB check constraint: exam_questions_question_type_check)
    const validQuestionTypes = ['mcq', 'short_answer', 'long_form', 'graph_plotting', 'graph_interpretation', 'graph_transformation', 'bearings', 'table_grid'];
    
    // Map invalid types to valid ones
    const mapQuestionType = (type: string, marks?: number): string => {
      if (!type) return (marks && marks >= 6) ? 'long_form' : 'short_answer';
      const normalized = String(type).trim().toLowerCase();

      // Normalise AI variants of the plotting type so they remain interactive
      // graph questions instead of being demoted to text-only short_answer.
      if (
        normalized === 'graph_sketch' ||
        normalized === 'graph-sketch' ||
        normalized === 'sketch_graph' ||
        normalized === 'graph_drawing' ||
        normalized === 'curve_sketch'
      ) {
        return 'graph_plotting';
      }

      if (
        normalized === 'transformation_sketch' ||
        normalized === 'multi_graph' ||
        normalized === 'graph-transformation'
      ) {
        return 'graph_transformation';
      }

      if (validQuestionTypes.includes(normalized)) return normalized;

      // Map common alternative types to DB-accepted values
      if (
        normalized === 'essay' ||
        normalized === 'extended_response' ||
        normalized === 'extended-response' ||
        normalized === 'long_answer' ||
        normalized === 'long-answer' ||
        normalized === 'long' ||
        normalized === 'free_response' ||
        normalized === 'free-response'
      ) {
        return 'long_form';
      }

      if (isMcqType(normalized)) return 'mcq';
      if (normalized === 'short' || normalized === 'brief') return 'short_answer';

      // Heuristic fallback: higher-mark questions are usually long-form
      const fallback = (marks && marks >= 6) ? 'long_form' : 'short_answer';
      console.warn(`Unknown question type "${type}" - mapping to ${fallback}`);
      return fallback;
    };

    // ── FINAL ANSWERABILITY GATE (draft -> exam boundary) ──────────────────
    // Identical rule to generation: a scored part must contain an assessed
    // task, a usable answer key and any resource it references. There is no
    // "default the MCQ answer to A" fallback any more — a missing or ambiguous
    // key blocks completion instead of inventing a grade.
    validateGeneratedResponses(drafts,exam.generation_context);
    const candidates = drafts.map(responseValidationCandidate);
    const sharedResources: unknown[] = [exam.insert_figures];
    if (exam.resource_pack_id) {
      const { data: items, error } = await supabase.from('resource_items')
        .select('source_label,resource_type,content_url,content_text,content_html,content_json,resource_packs!inner(user_id)')
        .eq('pack_id', exam.resource_pack_id).eq('resource_packs.user_id', user.id);
      if (error) throw new Error('The saved resource pack could not be checked.');
      sharedResources.push(...(items ?? []));
    }
    const gate = validateQuestionCandidates(candidates, {
      sharedResources,
      physicsGeneration:usesPhysicsGenerationContract(exam.generation_context),
      physicsPlan:usesPhysicsGenerationContract(exam.generation_context) && plan
        ? exam.generation_context.physics_paper_plan ?? buildPhysicsPaperPlan(plan, {subject:exam.subject_id}) : null,
      plan, ...(plan ? {expectedTotalMarks: plan.totalMarks, expectedPartCount: plan.partCount} : {}),
      scope: biologyScopeFromContext(exam.generation_context, {subject: exam.subject_id, educationalLevel: exam.qualification_level, examBoard: exam.exam_board}),
    });
    let stimulusDefects: QuestionDefect[] = [];
    if (plan && isGenericPlan(plan)) {
      let hasSharedStimulus = false;
      try {
        const template = exam.generation_context?.profile_template?.context?.template;
        const stimulus = readSavedGuidedStimulus(exam.insert_figures, plan, template);
        hasSharedStimulus = stimulus.length > 0;
        stimulusDefects = guidedStimulusPaperIssues(stimulus, plan, candidates);
      } catch {
        stimulusDefects = [{
          code: 'invalid_resource',
          partId: 'paper',
          parentId: null,
          detail: 'The saved shared stimulus could not be verified.',
        }];
      }
      const extracting = exam.extraction_status === 'extracting';
      if ((hasSharedStimulus || stimulusDefects.length) && (extracting || exam.extraction_status === 'failed')) {
        const error = extracting
          ? 'Wait for the shared stimulus and questions to finish generating before starting this paper.'
          : 'This paper did not finish generating. Generate it again before starting it.';
        return new Response(JSON.stringify({ error }), {
          status: 409,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
    }
    const defects = [...gate.defects, ...stimulusDefects];
    if (defects.length) {
      const detail = describeDefects(defects);
      console.error('Publish blocked by answerability gate:', detail);
      if (!hasChoices || exam.status !== 'published') {
        const failed = supabase.from('exams').update({
          extraction_status: 'failed',
          extraction_error: `Blocked at final check: ${detail}`.slice(0, 1000),
        }).eq('id', draftId);
        await (hasChoices ? failed.eq('extraction_status', 'completed').neq('status', 'published').neq('status', 'archived') : failed);
      }
      return new Response(JSON.stringify({
        error: 'This paper has blocking defects and cannot be started.',
        defects,
      }), {
        status: 422,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if(drafts.some(d=>generatedResponse(d)) && !responseFormatsEnabled(exam.generation_context))throw new Error('Response contract does not match the saved profile policy');
    for (const draft of drafts) {
      const resources = resolveQuestionResources(draft);
      draft.question_text = resources.text;
      if (resources.table && draft.diagram_config?.type === 'data_table') draft.table_data = null;
    }

    // Build a canonical graph wrapper { graphType, graphConfig, plottingAnswer }
    // from whatever the AI emitted. Reads correct_answer JSON first, then falls
    // back to diagram_config (current AI output), so the frontend always sees
    // a JSON wrapper in correct_answer for graph questions.
    const buildGraphWrapper = (draft: any, mappedType: string): any | null => {
      const isInterp = mappedType === 'graph_interpretation';
      // 1) correct_answer already in canonical JSON form?
      if (draft.correct_answer && typeof draft.correct_answer === 'string') {
        try {
          const parsed = JSON.parse(draft.correct_answer);
          if (parsed?.graphType && (parsed.graphConfig || parsed.plottingAnswer || parsed.interpretationFields)) {
            return parsed;
          }
        } catch { /* fall through */ }
      }
      // 2) derive from diagram_config
      let dc: any = draft.diagram_config;
      if (typeof dc === 'string') { try { dc = JSON.parse(dc); } catch { dc = null; } }
      if (dc && typeof dc === 'object' && (dc.plottingAnswer || dc.graphConfig || dc.interpretationFields || dc.graphType)) {
        if (dc.graphType) return dc; // already wrapped
        const pa = dc.plottingAnswer ?? null;
        const derivedConfig = dc.graphConfig ?? {
          chartType: 'line',
          xLabel: pa?.xLabel ?? 'x',
          yLabel: pa?.yLabel ?? 'y',
          domainX: pa?.domainX ?? [-5, 5],
          domainY: pa?.domainY ?? [-10, 10],
          grid: { show: true, stepX: pa?.stepX ?? 1, stepY: pa?.stepY ?? 1 },
          series: pa?.series ?? [],
        };
        if (isInterp || dc.interpretationFields) {
          return {
            graphType: 'interpretation',
            graphConfig: derivedConfig,
            interpretationFields: dc.interpretationFields ?? [],
          };
        }
        return {
          graphType: 'plotting',
          graphConfig: derivedConfig,
          plottingAnswer: pa ?? {},
        };
      }
      return null;
    };

    // Insert questions from drafts into exam_questions table
    const questionInserts = drafts.map((draft: any) => {
      let mappedType = mapQuestionType(draft.question_type, draft.marks);
      // No guessed answers: the gate above already rejected missing keys.
      let correctAnswer = draft.correct_answer;

      // For graph questions, ensure correct_answer is the canonical JSON wrapper
      // so the frontend's parser can render the canvas. Also mirror to options.
      let options = draft.options;
      let diagramConfigOut = draft.diagram_config;
      if (mappedType === 'graph_plotting' || mappedType === 'graph_interpretation' || mappedType === 'graph_transformation') {
        // For transformation, prefer existing JSON in correct_answer / diagram_config (already has parts[]).
        if (mappedType === 'graph_transformation') {
          let wrapper: any = null;
          if (draft.correct_answer && typeof draft.correct_answer === 'string') {
            try {
              const parsed = JSON.parse(draft.correct_answer);
              if (parsed && (parsed.graphType === 'transformation' || Array.isArray(parsed.parts) || parsed.transformationConfig)) {
                wrapper = parsed.graphType ? parsed : { graphType: 'transformation', transformationConfig: parsed, ...parsed };
              }
            } catch { /* fall through */ }
          }
          if (!wrapper) {
            let dc: any = draft.diagram_config;
            if (typeof dc === 'string') { try { dc = JSON.parse(dc); } catch { dc = null; } }
            if (dc && typeof dc === 'object' && (dc.parts || dc.transformationConfig || dc.graphType === 'transformation')) {
              wrapper = dc.graphType === 'transformation' ? dc : { graphType: 'transformation', transformationConfig: dc, ...dc };
            }
          }
          if (wrapper) {
            options = wrapper;
            diagramConfigOut = wrapper;
            correctAnswer = JSON.stringify(wrapper);
            console.log(`Question ${draft.question_number}: Built canonical graph_transformation wrapper`);
          } else {
            // First: try to rebuild the reference curve from the prose
            // description ("minimum point at (2, -1)..." has the coordinates).
            const rebuilt = reconstructTransformationWrapper(draft.question_text || '', Number(draft.marks) || undefined);
            if (rebuilt) {
              console.log(`Question ${draft.question_number}: reconstructed transformation curve from question text`);
              options = rebuilt;
              diagramConfigOut = rebuilt;
              correctAnswer = JSON.stringify({ ...rebuilt, modelAnswer: draft.correct_answer || '' });
            } else {
              console.warn(`Question ${draft.question_number}: graph_transformation has no parts[] - falling back to plotting`);
              // Actually perform the fallback (previously this only logged, and the
              // invalid row aborted the entire exam insert batch).
              mappedType = 'graph_plotting';
              const plottingWrapper = buildGraphWrapper(draft, 'graph_plotting');
              if (plottingWrapper) {
                options = plottingWrapper;
                diagramConfigOut = plottingWrapper;
                correctAnswer = JSON.stringify(plottingWrapper);
              }
            }
          }
        } else {
          const wrapper = buildGraphWrapper(draft, mappedType);
          if (wrapper) {
            options = wrapper;
            diagramConfigOut = wrapper;
            correctAnswer = JSON.stringify(wrapper);
            console.log(`Question ${draft.question_number}: Built canonical graph wrapper for ${mappedType}`);
          } else {
            console.warn(`Question ${draft.question_number}: ${mappedType} has no graphConfig/plottingAnswer — frontend will render blank canvas`);
          }
        }
      }

      return {
        exam_id: draft.exam_id,
        question_number: draft.question_number,
        question_type: mappedType,
        question_text: typeof draft.question_text === 'string'
          ? dropRepeatedQuestionStem(normalisePlainNotation(draft.question_text))
          : draft.question_text,
        marks: draft.marks,
        // Options and key are tidied with the same function so they still match.
        options: Array.isArray(options) && options.every((o: unknown) => typeof o === 'string')
          ? options.map((o: string) => normalisePlainNotation(o))
          : options,
        correct_answer: typeof correctAnswer === 'object'
          ? JSON.stringify(correctAnswer)
          : (typeof correctAnswer === 'string' && !correctAnswer.trimStart().startsWith('{')
            ? normalisePlainNotation(correctAnswer)
            : correctAnswer),
        original_page_number: draft.original_page_number,
        has_figures: draft.has_figures,
        has_tables: draft.has_tables,
        figure_urls: draft.figure_urls,
        topic_tag: draft.topic_tag,
        difficulty_level: draft.difficulty_level,
        extraction_confidence: draft.extraction_confidence,
        diagram_config: tidyTableNotation(diagramConfigOut),
        data_type: draft.data_type,
        graph_description: draft.graph_description,
        table_data: draft.table_data,
        circuit_type: draft.circuit_type,
        circuit_description: draft.circuit_description,
        needs_diagram: draft.needs_diagram,
        diagram_type: draft.diagram_type,
        scenario_context: draft.scenario_context,
        command_verb: draft.command_verb,
        numerical_answer: draft.numerical_answer,
        generated_diagram_url: draft.generated_diagram_url,
        question_latex: draft.question_latex,
        has_math: draft.has_math,
        equation_complexity: draft.equation_complexity,
        parent_question_number: draft.parent_question_number,
        root_question_number: draft.root_question_number,
        is_verified: true,
        // Denormalise the parent exam's profile onto every question row so
        // profile-scoped topic analytics can query without a join.
        profile_id: (exam as any).profile_id ?? null,
      };
    });

    if (hasChoices) {
      const commitRows = questionInserts.map((row, index) => responseWritePayload({ ...row, source_draft: sourceDrafts[index] }));
      const { data: committed, error } = await supabase.rpc('publish_exam_question_choices', {
        p_exam_id: draftId,
        p_user_id: user.id,
        p_context: exam.generation_context,
        p_insert_figures: exam.insert_figures ?? null,
        p_rows: commitRows,
      });
      if (error || committed?.count !== plan!.partCount) {
        console.error('Exam choice publication failed:', error?.message ?? 'printed count mismatch');
        throw new Error('The saved question alternatives could not be published. Check the paper and try again.');
      }
      return new Response(JSON.stringify({ examId: draftId, questionsPublished: committed.count }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if(responseFormatsEnabled(exam.generation_context)) {
      const commitRows=questionInserts.map((row:any,index:number)=>({...row,source_draft:sourceDrafts[index]}));
      const committed=await commitGeneratedResponses(supabase,'exam',draftId,user.id,exam.generation_context,commitRows);
      return new Response(JSON.stringify({examId:draftId,questionsPublished:committed.count}),{headers:{...corsHeaders,'Content-Type':'application/json'}});
    }

    // Idempotent publish: a double invocation (double-tap, client retry,
    // network replay) previously inserted every question TWICE — the paper
    // rendered Q1, Q1, Q2, Q2... Clear this exam's questions first so
    // publishing is safe to run any number of times.
    const { error: clearError } = await supabase
      .from('exam_questions')
      .delete()
      .eq('exam_id', draftId);
    if (clearError) console.warn('[publish] pre-insert clear failed (continuing):', clearError.message);

    const { error: insertError } = await supabase
      .from('exam_questions')
      .insert(questionInserts);

    if (insertError) {
      console.error('Insert questions error:', insertError);
      return new Response(JSON.stringify({ error: 'Failed to publish questions' }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    console.log(`Published ${drafts.length} questions`);

    // Update status to published
    const { error: updateError } = await supabase
      .from('exams')
      .update({ status: 'published' })
      .eq('id', draftId);

    if (updateError) {
      console.error('Publish error:', updateError);
      return new Response(JSON.stringify({ error: 'Failed to publish exam' }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    return new Response(JSON.stringify({ 
      examId: draftId,
      questionsPublished: drafts.length 
    }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (error) {
    console.error('Error in publish-exam:', error);
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    return new Response(JSON.stringify({ error: errorMessage }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
