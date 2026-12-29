import { providerFetch } from "../_shared/provider-usage.ts";
import { StudentCredits } from "../_shared/student-credits.ts";
import { richGraphMatch } from '../_shared/graph-answer-text.ts';
import { MIXED_FORMAT, assessedWork, mathResponseInstructions, singleLatex } from '../_shared/math-response.ts';
import { markingLabels, profileLanguage, profileMarkingFetch } from '../_shared/profile-language.ts';
import {paperPlanForAttempt} from '../_shared/course-selection.ts';
import {loadResponseContracts,gradePracticeResponse} from '../_shared/response-service.ts';
import {responseResources} from '../_shared/response-resources.ts';
import {responseRubricMarker} from '../_shared/response-rubric.ts';
import {logAIUsage} from '../_shared/usage-logger.ts';
import {ExamRequestError} from '../_shared/exam-access.ts';
import {OCR_ALEVEL_BIOLOGY_ID,EDEXCEL_ALEVEL_BIOLOGY_B_ID} from '../_shared/assessment-tier.ts';
import { markedFeedback, markingFields, markingGuidance, readMarkingCall } from '../_shared/marking-guidance.ts';
import {validatedGrade} from '../_shared/marking-result.ts';
import {assertBiologyPractice} from '../_shared/biology-practice.ts';
import {markSingleChoice} from '../_shared/single-choice-marking.ts';
import {usesPhysicsGenerationContract} from '../_shared/physics-generation-policy.ts';
import { biologyMarkingInstructions, biologyQuestionResourceContext } from '../_shared/biology-marking.ts';
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { markSketch, type GraphPoint, type KeyFeatures, evaluateFormulaAtX } from "../_shared/math-engine.ts";
import { FEEDBACK_FORMATTING_RULE, MARKING_QUALITY_RULES } from "../_shared/sanitise-feedback.ts";
import { enforceRateLimit, rateLimitResponse } from "../_shared/rate-limiter.ts";

/** Saved table answers are exact entries or explicit aliases. Reject partial
 * words and numeric prefixes rather than guessing an unrecorded tolerance. */
function matchesSavedCell(actual: unknown, expected: unknown, numeric: boolean): boolean {
  const normalize = (v: unknown) => typeof v === 'string' || typeof v === 'number'
    ? String(v).trim().replace(/\s+/g, ' ').toLowerCase() : '';
  const a = normalize(actual), b = normalize(expected);
  if (!a || !b) return false;
  if (!numeric) return a === b;
  const number = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/;
  return number.test(a) && number.test(b) && Number.isFinite(Number(a)) && Number(a) === Number(b);
}

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version',
};

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  let credits: StudentCredits | undefined;
  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      throw new Error('No authorization header');
    }

    const supabase = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_ANON_KEY') ?? '',
      { global: { headers: { Authorization: authHeader } } }
    );

    const { data: { user }, error: userError } = await supabase.auth.getUser();
    if (userError || !user) {
      throw new Error('Unauthorized');
    }

    // ── RATE LIMITING ──────────────────────────────────────────────────
    // Generous limits: a full exam grades one question per call, so allow
    // 60 per 10 min and 300 per day. Uses service role to bypass RLS.
    const rateLimitClient = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
    );
    const rateCheck = await enforceRateLimit(rateLimitClient, user.id, 'grade-practice-question', {
      dailyLimit: 300,
      burstLimit: 60,
      burstWindowMinutes: 10,
    });
    if (!rateCheck.allowed) {
      return rateLimitResponse(rateCheck, corsHeaders);
    }
    // ───────────────────────────────────────────────────────────────────

    const { questionId, setId, answerText, answerFormat, workingOut, responseRevision } = await req.json();

    // Subject-aware marking: fetch the set's subject so English isn't graded
    // by a "mathematics tutor" persona (the root of pedantic retrieval
    // marking and level-band drift on essay subjects).
    const {data: gradeSet, error: gradeSetError} = await supabase.from('practice_question_sets')
      .select('subject_id, generation_context').eq('id', setId).eq('user_id', user.id).maybeSingle();
    if (gradeSetError || !gradeSet) throw new Error('Practice set not found');
    const isNewPhysics = usesPhysicsGenerationContract(gradeSet.generation_context);
    const isProfileTemplate = !!gradeSet.generation_context?.profile_template?.plan;
    const plan = isProfileTemplate ? paperPlanForAttempt(gradeSet.generation_context) : null;
    const gradeSubject = String(plan?.profileIdentity?.subject ?? gradeSet.subject_id ?? '');
    const language = profileLanguage(plan?.profileIdentity, gradeSet.generation_context?.output_language);
    const labels = markingLabels(language);
    if (isProfileTemplate) {
      if (!plan) throw new Error('Profile MCQ marking requires the protected saved template.');
      biologyMarkingInstructions(gradeSet.generation_context);
    }
    const isPearsonBiologyB = gradeSet.generation_context?.course_id === EDEXCEL_ALEVEL_BIOLOGY_B_ID;
    const isOcrAlevelBiology = gradeSet.generation_context?.course_id === OCR_ALEVEL_BIOLOGY_ID;

    // Fetch question details
    const { data: question, error: questionError } = await supabase
      .from('practice_questions')
      .select('*')
      .eq('id', questionId)
      .eq('set_id', setId)
      .single();

    if (questionError || !question) {
      throw new Error('Question not found');
    }
    const isOcrUnifiedBiology=isOcrAlevelBiology&&gradeSet.generation_context?.paper_id==='paper_3';
    if(isOcrUnifiedBiology||isPearsonBiologyB)biologyMarkingInstructions(gradeSet.generation_context);

    const requestAI = providerFetch(rateLimitClient, user.id, 'grade-practice-question', questionId);
    const contracts = await loadResponseContracts(rateLimitClient, 'practice', [question]);
    const responseContract = contracts.get(questionId);
    // Converted responses deliberately have no legacy answer key. Their
    // separately stored private contract is checked by loadResponseContracts.
    if((isOcrUnifiedBiology||isPearsonBiologyB)&&!responseContract)assertBiologyPractice([question],gradeSet.generation_context);
    credits = new StudentCredits(rateLimitClient, user.id, 'practice_marking', question.id);
    if (responseContract) {
      const paidFetch: typeof fetch = async (url, init) => {
        const quota = await enforceRateLimit(rateLimitClient,user.id,'grade-practice-response-model',{dailyLimit:300,burstLimit:60});
        if (!quota.allowed) throw new ExamRequestError(quota.status ?? 429, quota.message);
        await credits!.reserve();
        const response = await requestAI(url,{...init,signal:AbortSignal.timeout(45_000)});
        if (response.ok) {
          const usage = await response.clone().json();
          await logAIUsage(rateLimitClient,{userId:user.id,feature:'practice_marking',model:'google/gemini-2.5-flash',inputTokens:usage.usage?.prompt_tokens ?? 0,outputTokens:usage.usage?.completion_tokens ?? 0,cacheHit:false});
        }
        return response;
      };
      const result = await gradePracticeResponse(rateLimitClient,user.id,responseContract,question,responseRevision,
        responseRubricMarker(question,responseResources(question,responseContract.definition),Deno.env.get('LOVABLE_API_KEY'),profileMarkingFetch(paidFetch, plan, gradeSet.generation_context?.output_language), language), language);
      await credits.finish(true);
      return new Response(JSON.stringify({...result,responseResult:result}),{headers:{...corsHeaders,'Content-Type':'application/json'}});
    }


    // New quizzes validate one A–D answer before saving. Retain legacy
    // course-specific routes for sets predating that server contract.
    const fourChoices = gradeSet.generation_context?.resolved_by === 'server' &&
      gradeSet.generation_context?.practice_mcq_version === 1;
    if((fourChoices||isNewPhysics||isProfileTemplate||isOcrAlevelBiology||isPearsonBiologyB)&&question.question_type==='mcq'){
      if (isNewPhysics||isProfileTemplate||isOcrAlevelBiology||isPearsonBiologyB) biologyMarkingInstructions(gradeSet.generation_context);
      if(Number(question.marks)!==1)throw new Error('Single-select MCQ mark allocation is invalid.');
      const part = plan?.parts.find(p => p.questionNumber === question.question_number);
      const binary = !fourChoices && part?.responseType === 'mcq_single' && part.mcqStyle === 'true_false';
      const result=markSingleChoice(question,answerText,language,binary);
      const {error:saveError}=await supabase.from('practice_question_answers').upsert({
        user_id:user.id,set_id:setId,question_id:questionId,answer_text:answerText||'',working_out:workingOut,
        score:result.score,is_correct:result.isCorrect,feedback:result.feedback,
        submitted_at:new Date().toISOString(),updated_at:new Date().toISOString(),
      },{onConflict:'user_id,question_id'});
      if(saveError)throw new Error('The multiple-choice result could not be saved. Please retry.');
      const {data:allAnswers,error:answersError}=await supabase.from('practice_question_answers').select('is_correct').eq('user_id',user.id).eq('set_id',setId);
      if(answersError)throw new Error('The result was saved but practice progress could not be read. Please retry.');
      const {error:progressError}=await supabase.from('practice_set_progress').upsert({user_id:user.id,set_id:setId,
        questions_attempted:allAnswers?.length||0,questions_correct:allAnswers?.filter((a: any) =>a.is_correct).length||0,
        last_accessed_at:new Date().toISOString(),updated_at:new Date().toISOString(),
      },{onConflict:'user_id,set_id'});
      if(progressError)throw new Error('The result was saved but practice progress could not be updated. Please retry.');
      return new Response(JSON.stringify(result),{headers:{...corsHeaders,'Content-Type':'application/json'}});
    }

    const LOVABLE_API_KEY = Deno.env.get('LOVABLE_API_KEY');
    if (!LOVABLE_API_KEY) {
      throw new Error('LOVABLE_API_KEY not configured');
    }

    // Check if this is a table_grid or graph question with deterministic grading
    const isTableGrid = question.question_type === 'table_grid';
    const isGraphInterpretation = question.question_type === 'graph_interpretation';
    const isGraphPlotting = question.question_type === 'graph_plotting';
    const isGraphTransformation = question.question_type === 'graph_transformation';
    const isBearings = question.question_type === 'bearings';
    let tableGridResult: any = null;
    let graphResult: any = null;
    let bearingsResult: any = null;

    // ========================
    // GRAPH ANSWER NORMALIZATION UTILITIES
    // (Matches table question logic exactly)
    // ========================
    
    // Extract numeric value from various formats: "2", "2.0", "y=2x", "m=2", "gradient = 2", "(0,0)" -> 0
    function extractNumericValue(input: string | number | boolean): number | null {
      if (typeof input === 'number') return input;
      if (typeof input === 'boolean') return null;
      
      const str = String(input).trim().toLowerCase();
      
      // Direct number
      const directNum = parseFloat(str);
      if (!isNaN(directNum) && str === String(directNum)) {
        return directNum;
      }
      
      // Handle coordinate format: (0,0) or (x,y) - extract first number for y-intercept context
      const coordMatch = str.match(/^\s*\(\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*\)\s*$/);
      if (coordMatch) {
        // For y-intercept, we want the y value when x=0, so return first coordinate if it's the origin
        const x = parseFloat(coordMatch[1]);
        const y = parseFloat(coordMatch[2]);
        if (x === 0) return y; // (0, y) means y-intercept is y
        return y; // Default to y value
      }
      
      // Handle expressions like "y = 2x", "m = 2", "gradient = 2", "intercept at 0"
      // Extract the numeric coefficient or value
      const patterns = [
        /(?:y\s*=\s*)?(-?[\d.]+)\s*x/i,           // "y = 2x" or "2x" -> 2
        /m\s*=\s*(-?[\d.]+)/i,                     // "m = 2" -> 2
        /gradient\s*=?\s*(-?[\d.]+)/i,            // "gradient = 2" or "gradient 2" -> 2
        /slope\s*=?\s*(-?[\d.]+)/i,               // "slope = 2" -> 2
        /intercept\s*(?:at|=|:)?\s*(-?[\d.]+)/i,  // "intercept at 0" -> 0
        /c\s*=\s*(-?[\d.]+)/i,                     // "c = 0" -> 0
        /=\s*(-?[\d.]+)\s*$/,                      // "y = 0" -> 0
        /^(-?[\d.]+)$/                             // Plain number
      ];
      
      for (const pattern of patterns) {
        const match = str.match(pattern);
        if (match && match[1]) {
          return parseFloat(match[1]);
        }
      }
      
      // Final attempt: just extract any number from the string
      const anyNumber = str.match(/(-?[\d.]+)/);
      if (anyNumber) {
        return parseFloat(anyNumber[1]);
      }
      
      return null;
    }
    
    // Normalize boolean inputs: "true", "yes", "increasing" -> true
    function normalizeBoolean(input: string | number | boolean): boolean | null {
      if (typeof input === 'boolean') return input;
      
      const str = String(input).trim().toLowerCase();
      
      const trueValues = ['true', 'yes', 'y', '1', 'increasing', 'positive', 'correct', 'right'];
      const falseValues = ['false', 'no', 'n', '0', 'decreasing', 'negative', 'incorrect', 'wrong'];
      
      if (trueValues.includes(str)) return true;
      if (falseValues.includes(str)) return false;
      
      return null;
    }
    
    // Normalize text inputs for comparison
    function normalizeText(input: string): string {
      return String(input).trim().toLowerCase().replace(/\s+/g, ' ');
    }
    
    // Check if two numeric values match within tolerance
    function numericMatch(studentVal: number, correctVal: number, tolerance: number = 0.01): boolean {
      // Use both relative (1%) and absolute (0.001) tolerance like table questions
      const relativeTolerance = Math.abs(correctVal * tolerance);
      const absoluteTolerance = 0.001;
      return Math.abs(studentVal - correctVal) <= relativeTolerance || 
             Math.abs(studentVal - correctVal) <= absoluteTolerance;
    }
    
    // Handle graph_interpretation deterministic grading with robust normalization
    if (isGraphInterpretation && answerText) {
      try {
        const parsed = JSON.parse(answerText);
        if (parsed._type === 'graph_interpretation') {
          const questionData = JSON.parse(question.correct_answer || '{}');
          const fields = questionData.interpretationFields || [];
          const studentAnswers = parsed.answers || {};
          
          let totalScore = 0;
          const totalMarks = fields.reduce((sum: number, f: any) => sum + (f.marks || 1), 0);
          const perFieldResults: Record<string, any> = {};
          
          console.log('[graph-grading] Starting interpretation grading with normalization');
          
          for (const field of fields) {
            const studentVal = studentAnswers[field.id];
            const correctVal = field.correctAnswer;
            const marks = field.marks || 1;
            let isCorrect = false;
            const hasAnswer = studentVal !== undefined && studentVal !== '' && studentVal !== null;
            
            console.log(`[graph-grading] Field ${field.id}: type=${field.type}, studentVal="${studentVal}", correctVal="${correctVal}"`);
            
            if (hasAnswer) {
              if (field.type === 'numeric') {
                // ROBUST NUMERIC MATCHING with tolerance support
                // Use estimateTolerance for "read-off" / "estimate" questions (absolute value tolerance)
                // Use tolerance for relative tolerance (default 1%)
                const isEstimateQuestion = field.estimateTolerance !== undefined || 
                  field.question?.toLowerCase().includes('estimate') ||
                  field.question?.toLowerCase().includes('read') ||
                  field.question?.toLowerCase().includes('approximately');
                
                // For estimate questions: use absolute tolerance (default ±1 unit)
                // For exact questions: use relative tolerance (default 1%)
                const absoluteTolerance = field.estimateTolerance ?? (isEstimateQuestion ? 1 : 0.001);
                const relativeTolerance = field.tolerance ?? 0.01;
                
                // Try to extract numeric value from student answer (handles "y=2x", "(0,0)", etc.)
                const numStudent = extractNumericValue(studentVal);
                const numCorrect = typeof correctVal === 'number' ? correctVal : parseFloat(String(correctVal));
                
                console.log(`[graph-grading] Numeric: extracted student=${numStudent}, correct=${numCorrect}, isEstimate=${isEstimateQuestion}, absTol=${absoluteTolerance}`);
                
                if (numStudent !== null && !isNaN(numCorrect)) {
                  // For estimate questions, use absolute tolerance
                  // For exact questions, use relative tolerance OR tiny absolute
                  const relTol = Math.abs(numCorrect * relativeTolerance);
                  const diff = Math.abs(numStudent - numCorrect);
                  isCorrect = diff <= absoluteTolerance || diff <= relTol;
                }
                
                // Also check against acceptable answer formats if provided
                if (!isCorrect && field.acceptedFormats) {
                  for (const fmt of field.acceptedFormats) {
                    const fmtNum = extractNumericValue(fmt);
                    if (fmtNum !== null && numStudent !== null) {
                      const diff = Math.abs(numStudent - fmtNum);
                      if (diff <= absoluteTolerance) {
                        isCorrect = true;
                        break;
                      }
                    }
                  }
                }
              } else if (field.type === 'text' && typeof studentVal === 'string' && studentVal.includes('\\(')) {
                // A matching number inside a different equation is not an exact match.
                isCorrect = richGraphMatch(studentVal, [correctVal, ...field.synonyms ?? [], ...field.acceptedFormats ?? []]) === true;
              } else if (field.type === 'text') {
                // TEXT MATCHING with synonyms (like table questions)
                const normalized = normalizeText(studentVal);
                const correctNorm = normalizeText(correctVal);
                const synonyms = field.synonyms || [];
                
                // Check exact match
                if (normalized === correctNorm) {
                  isCorrect = true;
                } else {
                  // Check synonyms
                  isCorrect = synonyms.some((s: string) => {
                    const synNorm = normalizeText(s);
                    return normalized === synNorm || 
                           normalized.includes(synNorm) ||
                           synNorm.includes(normalized);
                  });
                }
                
                // Also try numeric extraction for text fields that might contain numbers
                if (!isCorrect) {
                  const numStudent = extractNumericValue(studentVal);
                  const numCorrect = extractNumericValue(correctVal);
                  if (numStudent !== null && numCorrect !== null) {
                    isCorrect = numericMatch(numStudent, numCorrect);
                  }
                }
              } else if (field.type === 'boolean') {
                // BOOLEAN MATCHING with normalization
                const normalizedStudent = normalizeBoolean(studentVal);
                const normalizedCorrect = typeof correctVal === 'boolean' ? correctVal : normalizeBoolean(correctVal);
                
                console.log(`[graph-grading] Boolean: normalized student=${normalizedStudent}, correct=${normalizedCorrect}`);
                
                if (normalizedStudent !== null && normalizedCorrect !== null) {
                  isCorrect = normalizedStudent === normalizedCorrect;
                } else {
                  // Fallback to string comparison
                  isCorrect = String(studentVal).toLowerCase() === String(correctVal).toLowerCase();
                }
              } else {
                // MCQ or other types - direct comparison
                isCorrect = studentVal === correctVal || String(studentVal) === String(correctVal);
              }
            }
            
            const earned = isCorrect ? marks : 0;
            totalScore += earned;
            perFieldResults[field.id] = {
              correct: isCorrect,
              earned,
              max: marks,
              studentAnswer: studentVal,
              correctAnswer: correctVal,
              status: !hasAnswer ? 'missed' : isCorrect ? 'correct' : 'incorrect'
            };
            
            console.log(`[graph-grading] Field ${field.id} result: ${perFieldResults[field.id].status}`);
          }
          
          graphResult = {
            score: totalScore,
            feedback: `${Object.values(perFieldResults).filter((r: any) => r.correct).length}/${fields.length} answers correct.`,
            isCorrect: totalScore >= totalMarks,
            markingData: { perFieldResults, totalScore, totalMarks }
          };
          
          console.log('[graph-grading] Final result:', { totalScore, totalMarks, isCorrect: graphResult.isCorrect });
        }
      } catch (e) {
        console.log('[graph-grading] Parse error:', e);
      }
    }

    // Handle graph_transformation deterministic per-part marking
    if (isGraphTransformation && answerText) {
      try {
        const parsed = JSON.parse(answerText);
        if (parsed && (parsed._type === 'graph_transformation' || parsed.partAnswers)) {
          const questionData = JSON.parse(question.correct_answer || '{}');
          const config = questionData.transformationConfig ?? questionData;
          const parts: any[] = Array.isArray(config?.parts) ? config.parts : [];
          const partAnswers: Record<string, any> = parsed.partAnswers || {};

          if (parts.length > 0) {
            const perPartResults: any[] = [];
            let totalScore = 0;
            let totalMarks = 0;
            const domainY: [number, number] = config?.domainY || config?.graphConfig?.domainY || [-10, 10];
            const yRange = Math.abs(domainY[1] - domainY[0]) || 10;

            for (const part of parts) {
              const partId = part.id;
              const partMarks = part.marks ?? 1;
              totalMarks += partMarks;
              const ans = partAnswers[partId] || {};
              const correct = part.correctAnswer || {};
              let earned = 0;
              let feedback = '';

              if (part.questionType === 'sketch') {
                const studentPoints: GraphPoint[] = ans.sketchPoints || [];
                const expected: Array<{ x: number; y: number }> = correct.transformedPoints || [];
                const tolerance = part.tolerance ?? Math.max(yRange * 0.08, 0.4);
                if (studentPoints.length === 0) {
                  feedback = `Part (${partId}): no sketch submitted`;
                } else {
                  const used = new Set<number>();
                  let matched = 0;
                  for (const ep of expected) {
                    let bestIdx = -1;
                    let bestDist = Infinity;
                    for (let i = 0; i < studentPoints.length; i++) {
                      if (used.has(i)) continue;
                      const dx = studentPoints[i].x - ep.x;
                      const dy = studentPoints[i].y - ep.y;
                      const d = Math.sqrt(dx * dx + dy * dy);
                      if (d < bestDist) { bestDist = d; bestIdx = i; }
                    }
                    if (bestIdx >= 0 && bestDist <= tolerance) { used.add(bestIdx); matched++; }
                  }

                  let formulaScore = 0;
                  const markingFormula = correct.markingFormula;
                  if (markingFormula && studentPoints.length > 0) {
                    let ok = 0;
                    const fTol = yRange * 0.08;
                    for (const sp of studentPoints) {
                      try {
                        const ey = evaluateFormulaAtX(markingFormula, sp.x);
                        if (ey !== null && Math.abs(sp.y - ey) <= fTol) ok++;
                      } catch { /* ignore */ }
                    }
                    formulaScore = studentPoints.length > 0 ? ok / studentPoints.length : 0;
                  }

                  const keyPointScore = expected.length > 0 ? matched / expected.length : 0;
                  const combined = markingFormula ? (keyPointScore * 0.4 + formulaScore * 0.6) : keyPointScore;
                  earned = Math.round(combined * partMarks);
                  feedback = `Part (${partId}): ${matched}/${expected.length} key points`;
                }
              } else if (part.questionType === 'coordinates') {
                const sa = ans.coordinateAnswer || {};
                const ca = correct.coordinateAnswer || {};
                const tol = part.tolerance ?? 0.1;
                const ok = Number.isFinite(sa.x) && Number.isFinite(sa.y) &&
                  Math.abs(sa.x - ca.x) <= tol && Math.abs(sa.y - ca.y) <= tol;
                earned = ok ? partMarks : 0;
                feedback = `Part (${partId}): ${ok ? 'correct' : `expected (${ca.x}, ${ca.y})`}`;
              } else if (part.questionType === 'value') {
                const sv = Number(ans.numericAnswer);
                const cv = Number(correct.numericAnswer);
                const tol = part.tolerance ?? 0.1;
                const ok = Number.isFinite(sv) && Number.isFinite(cv) && Math.abs(sv - cv) <= tol;
                earned = ok ? partMarks : 0;
                feedback = `Part (${partId}): ${ok ? 'correct' : `expected ${cv}`}`;
              } else {
                const st = String(ans.textAnswer ?? '').toLowerCase().trim();
                const ct = String(correct.textAnswer ?? correct.setAnswer ?? '').toLowerCase().trim();
                const alts: string[] = (correct.alternatives || []).map((a: string) => String(a).toLowerCase().trim());
                const ok = richGraphMatch(ans.textAnswer, [correct.textAnswer ?? correct.setAnswer, ...correct.alternatives ?? []])
                  ?? (!!st && (st === ct || alts.includes(st)));
                earned = ok ? partMarks : 0;
                feedback = `Part (${partId}): ${ok ? 'correct' : `expected ${ct}`}`;
              }

              totalScore += earned;
              perPartResults.push({
                partId,
                earned,
                max: partMarks,
                correct: earned >= partMarks * 0.7,
                status: earned === partMarks ? 'correct' : (earned > 0 ? 'partial' : 'incorrect'),
                feedback,
              });
            }

            graphResult = {
              score: totalScore,
              feedback: `${totalScore}/${totalMarks} marks across ${parts.length} parts`,
              isCorrect: totalScore >= totalMarks,
              markingData: { perPartResults, totalScore, totalMarks },
            };
          }
        }
      } catch (e) {
        console.log('[graph-grading] transformation parse error:', e);
      }
    }

    // Handle graph_plotting deterministic grading with feature-based sketch marking
    if (isGraphPlotting && answerText) {
      try {
        const parsed = JSON.parse(answerText);
        if (parsed._type === 'graph_plotting') {
          const questionData = JSON.parse(question.correct_answer || '{}');
          const plottingAnswer = questionData.plottingAnswer || {};
          
          // ============================================================
          // LINE OF BEST FIT MARKING
          // Runs first when the question allows best-fit AND the student drew one.
          // ============================================================
          const bestFitExpected = plottingAnswer.bestFitAnswer;
          const allowBestFit = plottingAnswer.allowBestFit === true || !!bestFitExpected;
          const studentBestFit = parsed.bestFitLine;
          if (allowBestFit && studentBestFit && bestFitExpected &&
              Number.isFinite(bestFitExpected.gradient) && Number.isFinite(bestFitExpected.yIntercept)) {
            console.log('[graph-grading] Using BEST-FIT marking');
            const dx = studentBestFit.x2 - studentBestFit.x1;
            const studentGradient = Math.abs(dx) > 1e-9 ? (studentBestFit.y2 - studentBestFit.y1) / dx : Infinity;
            const studentIntercept = Number.isFinite(studentGradient)
              ? studentBestFit.y1 - studentGradient * studentBestFit.x1
              : NaN;

            const domainY = questionData.graphConfig?.domainY || [-10, 10];
            const yRange = Math.abs(domainY[1] - domainY[0]) || 10;
            const tolGradient = bestFitExpected.toleranceGradient ?? Math.max(Math.abs(bestFitExpected.gradient) * 0.2, 0.2);
            const tolIntercept = bestFitExpected.toleranceIntercept ?? Math.max(yRange * 0.1, 0.5);

            const gradientDiff = Math.abs(studentGradient - bestFitExpected.gradient);
            const interceptDiff = Math.abs(studentIntercept - bestFitExpected.yIntercept);
            const gradientOk = Number.isFinite(studentGradient) && gradientDiff <= tolGradient;
            const interceptOk = Number.isFinite(studentIntercept) && interceptDiff <= tolIntercept;

            const totalMarks = question.marks;
            let earned = 0;
            if (gradientOk) earned += Math.ceil(totalMarks / 2);
            if (interceptOk) earned += Math.floor(totalMarks / 2);
            earned = Math.min(earned, totalMarks);

            graphResult = {
              score: earned,
              feedback: gradientOk && interceptOk
                ? 'Line of best fit matches expected gradient and intercept.'
                : `Gradient ${gradientOk ? '✓' : `off by ${gradientDiff.toFixed(2)} (tol ${tolGradient})`}, intercept ${interceptOk ? '✓' : `off by ${interceptDiff.toFixed(2)} (tol ${tolIntercept})`}.`,
              isCorrect: gradientOk && interceptOk,
              markingData: {
                markingType: 'best-fit',
                studentGradient: Number.isFinite(studentGradient) ? Math.round(studentGradient * 1000) / 1000 : null,
                studentIntercept: Number.isFinite(studentIntercept) ? Math.round(studentIntercept * 1000) / 1000 : null,
                expectedGradient: bestFitExpected.gradient,
                expectedIntercept: bestFitExpected.yIntercept,
                gradientTolerance: tolGradient,
                interceptTolerance: tolIntercept,
                gradientCorrect: gradientOk,
                interceptCorrect: interceptOk,
                totalScore: earned,
                totalMarks,
              }
            };
          } else {
          // ============================================================
          // V2 KEY-POINT + CURVE SHAPE MARKING
          // If plottingAnswer has keyPoints array, use new marking system
          // ============================================================
          const hasKeyPoints = Array.isArray(plottingAnswer.keyPoints) && plottingAnswer.keyPoints.length > 0;
          
          if (hasKeyPoints) {
            console.log('[graph-grading] Using V2 KEY-POINT + CURVE SHAPE marking');
            const studentPoints: GraphPoint[] = parsed.points || [];
            
            // Collect drawn curve points from segments and spline
            const drawnCurvePoints: Array<{ x: number; y: number }> = [];
            // From explicit drawn curves (if stored)
            if (Array.isArray(parsed.drawnCurves)) {
              for (const curve of parsed.drawnCurves) {
                if (Array.isArray(curve.graphPoints)) {
                  drawnCurvePoints.push(...curve.graphPoints);
                }
              }
            }
            // From drawn paths (freeform)
            if (Array.isArray(parsed.drawnPaths)) {
              for (const path of parsed.drawnPaths) {
                if (Array.isArray(path.dataPoints)) {
                  drawnCurvePoints.push(...path.dataPoints);
                }
              }
            }
            
            const domainX = questionData.graphConfig?.domainX || plottingAnswer.domainX || [-10, 10];
            const domainY = questionData.graphConfig?.domainY || plottingAnswer.domainY || [-10, 10];
            const xRange = Math.abs(domainX[1] - domainX[0]);
            const yRange = Math.abs(domainY[1] - domainY[0]);
            const toleranceRadius = Math.sqrt(Math.pow(xRange * 0.08, 2) + Math.pow(yRange * 0.08, 2));
            
            // Check key points
            const allPoints = [...studentPoints, ...drawnCurvePoints];
            const keyPointResults = plottingAnswer.keyPoints.map((kp: any) => {
              let achieved = false;
              let nearestPoint: { x: number; y: number } | null = null;
              let minDistance = Infinity;
              const effectiveTolerance = kp.toleranceOverride ?? toleranceRadius;
              
              for (const sp of allPoints) {
                const dist = Math.sqrt(Math.pow(sp.x - kp.x, 2) + Math.pow(sp.y - kp.y, 2));
                if (dist < minDistance) {
                  minDistance = dist;
                  nearestPoint = { x: sp.x, y: sp.y };
                }
                if (dist <= effectiveTolerance) {
                  achieved = true;
                  break;
                }
              }
              
              return {
                keyPoint: kp,
                label: kp.label,
                type: kp.type,
                achieved,
                nearestStudentPoint: nearestPoint,
                distanceFromExpected: Math.round(minDistance * 100) / 100,
                marks: kp.marks || 1,
              };
            });
            
            // Check curve shape rules
            const curveShapeRules = plottingAnswer.curveShapeRules || [];
            let curveShapeResult = { achieved: true, marks: 0, feedback: '' };
            if (curveShapeRules.length > 0) {
              const rule = curveShapeRules[0];
              const sortedPoints = [...allPoints].sort((a, b) => a.x - b.x);
              
              if (sortedPoints.length >= 2) {
                const leftY = sortedPoints[0].y;
                const rightY = sortedPoints[sortedPoints.length - 1].y;
                const midY = sortedPoints[Math.floor(sortedPoints.length / 2)].y;
                let shapeCorrect = false;
                let feedback = '';
                
                switch (rule.type) {
                  case 'positive_cubic': shapeCorrect = rightY > leftY; feedback = shapeCorrect ? 'Correct cubic shape' : 'Curve direction incorrect'; break;
                  case 'negative_cubic': shapeCorrect = rightY < leftY; feedback = shapeCorrect ? 'Correct cubic shape' : 'Curve direction incorrect'; break;
                  case 'positive_quadratic': shapeCorrect = midY < leftY && midY < rightY; feedback = shapeCorrect ? 'Correct U-shape' : 'Curve should open upward'; break;
                  case 'negative_quadratic': shapeCorrect = midY > leftY && midY > rightY; feedback = shapeCorrect ? 'Correct n-shape' : 'Curve should open downward'; break;
                  case 'exponential_growth': shapeCorrect = rightY > leftY && rightY > midY; feedback = shapeCorrect ? 'Correct exponential' : 'Should increase steeply right'; break;
                  case 'exponential_decay': shapeCorrect = rightY < leftY; feedback = shapeCorrect ? 'Correct decay' : 'Should decrease right'; break;
                  default: shapeCorrect = true; feedback = '';
                }
                
                // Check crossing count
                if (rule.crossingsCount !== undefined && shapeCorrect) {
                  let crossings = 0;
                  for (let i = 1; i < sortedPoints.length; i++) {
                    if ((sortedPoints[i-1].y >= 0 && sortedPoints[i].y < 0) || (sortedPoints[i-1].y < 0 && sortedPoints[i].y >= 0)) {
                      crossings++;
                    }
                  }
                  if (Math.abs(crossings - rule.crossingsCount) > 1) {
                    shapeCorrect = false;
                    feedback = `Expected ${rule.crossingsCount} x-axis crossing(s), found ~${crossings}`;
                  }
                }
                
                curveShapeResult = {
                  achieved: shapeCorrect,
                  marks: shapeCorrect ? (rule.marks || 1) : 0,
                  feedback,
                };
              } else {
                curveShapeResult = { achieved: false, marks: 0, feedback: 'Not enough points for shape check' };
              }
            }
            
            const keyPointScore = keyPointResults.filter((r: any) => r.achieved).reduce((s: number, r: any) => s + (r.marks || 1), 0);
            const totalScore = keyPointScore + curveShapeResult.marks;
            const totalMarks = plottingAnswer.totalMarks || question.marks;
            
            const missedLabels = keyPointResults.filter((r: any) => !r.achieved && r.keyPoint?.required !== false).map((r: any) => r.label);
            let feedbackText = '';
            if (totalScore === totalMarks) {
              feedbackText = 'Excellent — all key points and curve shape correct.';
            } else {
              if (missedLabels.length > 0) feedbackText += `Missing: ${missedLabels.join(', ')}. `;
              if (!curveShapeResult.achieved && curveShapeResult.feedback) feedbackText += curveShapeResult.feedback;
            }
            
            graphResult = {
              score: totalScore,
              feedback: feedbackText,
              isCorrect: totalScore >= totalMarks * 0.8,
              markingData: {
                markingType: 'key-point-v2',
                keyPointResults,
                curveShapeResult,
                markingFormula: plottingAnswer.markingFormula,
                totalScore,
                totalMarks,
              }
            };
          } else {
          // ============================================================
          // LEGACY MARKING (V1) — kept as fallback
          // ============================================================
          const expected = plottingAnswer.expectedPoints || [];
          const toleranceUnits = plottingAnswer.toleranceUnits || 0.5;
          const toleranceX = questionData.graphConfig?.toleranceX ?? toleranceUnits;
          const toleranceY = questionData.graphConfig?.toleranceY ?? toleranceUnits;
          const studentPoints: GraphPoint[] = parsed.points || [];
          const studentJoinMode = parsed.joinMode;
          const joinPointsMode = questionData.graphConfig?.joinPointsMode;
          const markingFormula = plottingAnswer.markingFormula || questionData.plottingAnswer?.markingFormula || null;
          
          // Detect if this is a sketch question (requires feature-based marking)
          const isSketchMode = questionData.graphConfig?.isSketchMode === true ||
            (question.question_text || '').toLowerCase().includes('sketch');
          
          // Get key features and marking tolerances from plottingAnswer
          const keyFeatures: KeyFeatures | null = questionData.graphConfig?.keyFeatures || null;
          const markingTolerance = questionData.plottingAnswer?.markingTolerance || {
            intercepts: 1.0,
            turningPoints: 1.5,
            asymptoteAvoidance: 0.3
          };
          const asymptotes = questionData.plottingAnswer?.asymptotes || [];
          
          console.log('[graph-grading] markingFormula:', markingFormula ? 'PRESENT' : 'ABSENT');
          console.log('[graph-grading] Mode:', isSketchMode ? 'SKETCH' : 'POINT-MATCHING', 'keyFeatures:', !!keyFeatures);
          
          // ======================================================
          // EXPECTED PATH: Segment-proximity marking for piecewise paths
          // When expectedPath exists and markingFormula is absent,
          // use perpendicular distance to nearest segment.
          // ======================================================
          const expectedPath = questionData.plottingAnswer?.expectedPath;
          if (!markingFormula && Array.isArray(expectedPath) && expectedPath.length >= 2 && studentPoints.length > 0) {
            console.log('[graph-grading] Using SEGMENT-PROXIMITY marking (expectedPath mode)');
            
            // Helper: perpendicular distance from point to line segment
            const pointToSegmentDist = (px: number, py: number, ax: number, ay: number, bx: number, by: number): number => {
              const dx = bx - ax, dy = by - ay;
              const lenSq = dx * dx + dy * dy;
              if (lenSq === 0) return Math.sqrt((px - ax) ** 2 + (py - ay) ** 2);
              let t = ((px - ax) * dx + (py - ay) * dy) / lenSq;
              t = Math.max(0, Math.min(1, t));
              const cx = ax + t * dx, cy = ay + t * dy;
              return Math.sqrt((px - cx) ** 2 + (py - cy) ** 2);
            };

            const pathTolerance = questionData.plottingAnswer?.toleranceUnits ?? toleranceUnits;
            let correctPoints = 0;
            const perPointResults: any[] = [];

            for (const sp of studentPoints) {
              let minDist = Infinity;
              for (let i = 0; i < expectedPath.length - 1; i++) {
                const d = pointToSegmentDist(sp.x, sp.y, expectedPath[i].x, expectedPath[i].y, expectedPath[i + 1].x, expectedPath[i + 1].y);
                if (d < minDist) minDist = d;
              }
              const isCorrect = minDist <= pathTolerance;
              if (isCorrect) correctPoints++;
              perPointResults.push({
                studentPoint: sp,
                nearestSegmentDistance: Math.round(minDist * 100) / 100,
                matched: isCorrect,
                status: isCorrect ? 'correct' : 'incorrect'
              });
            }

            // Also check vertex coverage: did student hit all key vertices?
            let vertexHits = 0;
            for (const v of expectedPath) {
              const hit = studentPoints.some(sp => Math.sqrt((sp.x - v.x) ** 2 + (sp.y - v.y) ** 2) <= pathTolerance * 1.5);
              if (hit) vertexHits++;
            }

            const segmentScore = studentPoints.length > 0 ? correctPoints / studentPoints.length : 0;
            const vertexScore = expectedPath.length > 0 ? vertexHits / expectedPath.length : 0;
            const combinedRatio = segmentScore * 0.6 + vertexScore * 0.4;
            const totalScore = Math.round(question.marks * combinedRatio * 100) / 100;

            graphResult = {
              score: totalScore,
              feedback: `${correctPoints}/${studentPoints.length} points on path, ${vertexHits}/${expectedPath.length} key vertices captured.`,
              isCorrect: combinedRatio >= 0.7,
              markingData: {
                markingType: 'segment-proximity',
                tolerance: pathTolerance,
                perPointResults,
                correctPoints,
                totalPoints: studentPoints.length,
                vertexHits,
                totalVertices: expectedPath.length,
                totalScore,
                totalMarks: question.marks
              }
            };
          }
          // ======================================================
          // FORMULA-BASED COORDINATE SAMPLING (PRIMARY METHOD)
          // When markingFormula exists, it is the source of truth.
          // We evaluate the formula at student's X values and compare Y values.
          // ======================================================
          else if (markingFormula && studentPoints.length > 0 && !isSketchMode) {
            console.log('[graph-grading] Using FORMULA-BASED marking (primary method)');
            
            // Dynamic tolerance based on axis range (8% of Y range, with fallback)
            const graphConfig = questionData.graphConfig || {};
            const domainY = graphConfig.domainY || [-10, 10];
            const domainX = graphConfig.domainX || [-10, 10];
            const yRange = Math.abs(domainY[1] - domainY[0]);
            const xRange = Math.abs(domainX[1] - domainX[0]);
            
            // Use 8% of axis range as primary tolerance, minimum 0.5
            const dynamicTolerance = Math.max(yRange * 0.08, 0.5);
            const xTolerance = Math.max(xRange * 0.08, 0.5);
            const radiusTolerance = Math.max(Math.max(yRange, xRange) * 0.10, 0.8);
            const formulaTolerance = questionData.plottingAnswer?.formulaTolerance ?? dynamicTolerance;
            
            console.log('[graph-grading] Tolerance:', { formulaTolerance, xTolerance, radiusTolerance, yRange, xRange });
            
            let correctPoints = 0;
            const perPointResults: any[] = [];
            
            for (const sp of studentPoints) {
              // Evaluate the formula at the student's x coordinate
              const expectedY = evaluateFormulaAtX(markingFormula, sp.x);
              
              if (expectedY !== null && Number.isFinite(expectedY)) {
                const yDiff = Math.abs(sp.y - expectedY);
                
                // Primary check: Y value at student's X
                let isCorrect = yDiff <= formulaTolerance;
                
                // Secondary proximity check: scan nearby X values for closest point on curve
                if (!isCorrect) {
                  const step = xTolerance / 10;
                  for (let dx = -xTolerance; dx <= xTolerance; dx += step) {
                    const nearbyY = evaluateFormulaAtX(markingFormula, sp.x + dx);
                    if (nearbyY !== null && Number.isFinite(nearbyY)) {
                      const dist = Math.sqrt(dx * dx + Math.pow(sp.y - nearbyY, 2));
                      if (dist <= radiusTolerance) {
                        isCorrect = true;
                        break;
                      }
                    }
                  }
                }
                
                if (isCorrect) correctPoints++;
                
                perPointResults.push({
                  studentPoint: sp,
                  expectedY: Math.round(expectedY * 100) / 100,
                  yDifference: Math.round(yDiff * 100) / 100,
                  matched: isCorrect,
                  status: isCorrect ? 'correct' : 'incorrect'
                });
              } else {
                // Point is at a discontinuity or undefined region
                perPointResults.push({
                  studentPoint: sp,
                  expectedY: null,
                  matched: false,
                  status: 'undefined_region'
                });
              }
            }
            
            // Calculate score based on proportion of correct points
            const scoreRatio = studentPoints.length > 0 ? correctPoints / studentPoints.length : 0;
            const totalScore = Math.round(question.marks * scoreRatio * 100) / 100;
            
            graphResult = {
              score: totalScore,
              feedback: `${correctPoints}/${studentPoints.length} points lie on the curve (y = f(x) evaluated at your x values).`,
              isCorrect: scoreRatio >= 0.8, // 80% threshold for "correct"
              markingData: {
                markingType: 'formula-sampling',
                markingFormula: markingFormula,
                tolerance: formulaTolerance,
                perPointResults,
                correctPoints,
                totalPoints: studentPoints.length,
                totalScore,
                totalMarks: question.marks
              }
            };
            
          } else if (isSketchMode && keyFeatures && studentPoints.length >= 3) {
            // FEATURE-BASED SKETCH MARKING
            console.log('[graph-grading] Using feature-based sketch marking');
            
            // Build expected features from stored data or derive from expectedCurve
            const expectedFeatures: KeyFeatures = {
              intercepts: keyFeatures.intercepts || { x: [], y: null },
              turningPoints: keyFeatures.turningPoints || [],
              asymptotes: { 
                vertical: keyFeatures.asymptotes?.vertical || asymptotes || [],
                horizontal: keyFeatures.asymptotes?.horizontal || []
              }
            };
            
            // Use math engine's sketch marking function
            const sketchResult = markSketch(
              studentPoints,
              expectedFeatures,
              question.marks,
              markingTolerance
            );
            
            graphResult = {
              score: sketchResult.totalScore,
              feedback: sketchResult.feedback,
              isCorrect: sketchResult.totalScore >= question.marks * 0.7, // 70% threshold for "correct"
              markingData: {
                markingType: 'sketch',
                shapeCorrect: sketchResult.shapeCorrect,
                shapeMarks: sketchResult.shapeMarks,
                interceptsCorrect: sketchResult.interceptsCorrect,
                interceptMarks: sketchResult.interceptMarks,
                asymptoteRespected: sketchResult.asymptoteRespected,
                asymptoteMarks: sketchResult.asymptoteMarks,
                orientationCorrect: sketchResult.orientationCorrect,
                orientationMarks: sketchResult.orientationMarks,
                totalScore: sketchResult.totalScore,
                totalMarks: question.marks
              }
            };
            
          } else {
            // POINT-MATCHING MARKING (original logic)
            // Calculate marks: points + optional join mode
            const joinModeMarks = joinPointsMode?.graded ? 1 : 0;
            const pointMarks = question.marks - joinModeMarks;
            const marksPerPoint = pointMarks / Math.max(expected.length, 1);
            
            let totalScore = 0;
            const perPointResults: any[] = [];
            const matchedExpected = new Set<number>();
            
            // Match each student point to closest expected point using separate x/y tolerance
            for (const sp of studentPoints) {
              let bestMatch = -1;
              let bestDist = Infinity;
              expected.forEach((ep: any, idx: number) => {
                if (matchedExpected.has(idx)) return;
                // Check if within tolerance box (separate x and y)
                const withinX = Math.abs(sp.x - ep.x) <= toleranceX;
                const withinY = Math.abs(sp.y - ep.y) <= toleranceY;
                if (withinX && withinY) {
                  const dist = Math.sqrt(Math.pow(sp.x - ep.x, 2) + Math.pow(sp.y - ep.y, 2));
                  if (dist < bestDist) { bestDist = dist; bestMatch = idx; }
                }
              });
              
              if (bestMatch >= 0) {
                matchedExpected.add(bestMatch);
                totalScore += marksPerPoint;
                perPointResults.push({ studentPoint: sp, expectedPoint: expected[bestMatch], matched: true, distance: bestDist, status: 'correct' });
              } else {
                perPointResults.push({ studentPoint: sp, expectedPoint: null, matched: false, status: 'incorrect' });
              }
            }
            
            // Add missed expected points
            expected.forEach((ep: any, idx: number) => {
              if (!matchedExpected.has(idx)) {
                perPointResults.push({ studentPoint: null, expectedPoint: ep, matched: false, status: 'missed' });
              }
            });
            
            // Grade join mode if enabled
            let joinModeResult = null;
            if (joinPointsMode?.graded && joinPointsMode.correctMode) {
              const isJoinModeCorrect = studentJoinMode === joinPointsMode.correctMode;
              if (isJoinModeCorrect) {
                totalScore += joinModeMarks;
              }
              joinModeResult = {
                studentMode: studentJoinMode || 'none',
                correctMode: joinPointsMode.correctMode,
                correct: isJoinModeCorrect,
                earned: isJoinModeCorrect ? joinModeMarks : 0,
                max: joinModeMarks,
                status: !studentJoinMode ? 'missed' : isJoinModeCorrect ? 'correct' : 'incorrect'
              };
            }
            
            graphResult = {
              score: Math.round(totalScore * 100) / 100,
              feedback: `${matchedExpected.size}/${expected.length} points correct.${joinModeResult ? ` Line type: ${joinModeResult.correct ? 'correct' : 'incorrect'}.` : ''}`,
              isCorrect: matchedExpected.size === expected.length && (!joinModeResult || joinModeResult.correct),
              markingData: { 
                markingType: 'point-matching',
                perPointResults, 
                totalScore: Math.round(totalScore * 100) / 100, 
                totalMarks: question.marks, 
                joinModeResult 
              }
            };
          }
          } // close V2 else block
          } // close best-fit else block
        }
      } catch (e) {
        console.log('[graph-grading] Parse error:', e);
      }
    }

    // Handle bearings deterministic grading
    if (isBearings && answerText) {
      try {
        const parsed = JSON.parse(answerText);
        if (parsed._type === 'bearings') {
          const questionData = JSON.parse(question.correct_answer || '{}');
          const config = questionData.bearingsConfig || {};
          const correctBearing = config.correctBearing ?? 0;
          // Increased default tolerance to ±3° for bearings/angles (more forgiving for estimates)
          const tolerance = config.tolerance ?? 3;
          const marks = config.marks ?? question.marks ?? 1;
          
          // Normalize student bearing
          const studentInput = parsed.bearing;
          let studentBearing: number | null = null;
          
          if (studentInput !== undefined && studentInput !== '' && studentInput !== null) {
            if (typeof studentInput === 'number') {
              studentBearing = ((studentInput % 360) + 360) % 360;
            } else {
              const str = String(studentInput).trim().toUpperCase();
              
              // Try direct number: "045", "45°", "45"
              const numMatch = str.match(/^(\d+(?:\.\d+)?)\s*°?$/);
              if (numMatch) {
                studentBearing = ((parseFloat(numMatch[1]) % 360) + 360) % 360;
              }
              
              // Try compass notation: N45E, S30W, etc.
              if (studentBearing === null) {
                const compassMatch = str.match(/^([NSEW])(\d+(?:\.\d+)?)([NSEW])?$/);
                if (compassMatch) {
                  const [, start, angle, end] = compassMatch;
                  const deg = parseFloat(angle);
                  
                  if (start === 'N' && end === 'E') studentBearing = deg;
                  else if (start === 'N' && end === 'W') studentBearing = 360 - deg;
                  else if (start === 'S' && end === 'E') studentBearing = 180 - deg;
                  else if (start === 'S' && end === 'W') studentBearing = 180 + deg;
                  else if (start === 'N' && !end) studentBearing = deg <= 90 ? deg : 360 - deg;
                  else if (start === 'E' && !end) studentBearing = 90;
                  else if (start === 'S' && !end) studentBearing = 180;
                  else if (start === 'W' && !end) studentBearing = 270;
                }
              }
            }
          }
          
          // Calculate difference (accounting for wrap-around at 0/360)
          let difference: number | null = null;
          let isCorrect = false;
          
          if (studentBearing !== null) {
            const diff1 = Math.abs(studentBearing - correctBearing);
            const diff2 = 360 - diff1;
            difference = Math.min(diff1, diff2);
            isCorrect = difference <= tolerance;
          }
          
          const hasAnswer = studentBearing !== null;
          bearingsResult = {
            score: isCorrect ? marks : 0,
            feedback: isCorrect 
              ? `✓ Correct! Bearing: ${correctBearing}°` 
              : hasAnswer 
                ? `✗ Incorrect. Your answer: ${studentBearing?.toFixed(1)}°, Correct: ${correctBearing}° (tolerance: ±${tolerance}°)`
                : `○ No answer provided. Correct: ${correctBearing}°`,
            isCorrect,
            markingData: {
              correct: isCorrect,
              studentBearing,
              correctBearing,
              tolerance,
              difference,
              status: !hasAnswer ? 'missed' : isCorrect ? 'correct' : 'incorrect',
              earned: isCorrect ? marks : 0,
              max: marks
            }
          };
        }
      } catch (e) {
        console.log('[bearings-grading] Parse error:', e);
      }
    }

    // Keep each deterministic interaction's own partial-credit rules.
    const interactive = bearingsResult ?? graphResult;
    if (interactive) {
      if (!Number.isFinite(interactive.score) || interactive.score < 0 || interactive.score > question.marks)
        throw Error('Invalid interactive score');
      const { error: saveError } = await supabase.from('practice_question_answers').upsert({
        user_id: user.id, set_id: setId, question_id: questionId,
        answer_text: answerText || '', working_out: workingOut,
        score: interactive.score, is_correct: interactive.isCorrect,
        feedback: interactive.feedback, submitted_at: new Date().toISOString(), updated_at: new Date().toISOString()
      }, { onConflict: 'user_id,question_id' });
      
      if (saveError) throw saveError;
      const { data: allAnswers } = await supabase.from('practice_question_answers').select('is_correct').eq('user_id', user.id).eq('set_id', setId);
      await supabase.from('practice_set_progress').upsert({
        user_id: user.id, set_id: setId,
        questions_attempted: allAnswers?.length || 0,
        questions_correct: allAnswers?.filter((a: any) => a.is_correct).length || 0,
        last_accessed_at: new Date().toISOString(), updated_at: new Date().toISOString()
      }, { onConflict: 'user_id,set_id' });
      
      return new Response(JSON.stringify({
        score: interactive.score, feedback: interactive.feedback,
        isCorrect: interactive.isCorrect, markingData: interactive.markingData
      }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }

    if (isTableGrid && answerText) {
      try {
        const parsed = JSON.parse(answerText);
        if (parsed._type === 'table_grid') {
          console.log('[table-grading] Parsed table answer:', { 
            version: parsed.version, 
            hasCells: !!parsed.cells, 
            hasInputs: !!parsed.inputs,
            cellKeys: Object.keys(parsed.cells || {}),
            inputKeys: Object.keys(parsed.inputs || {})
          });
          
          // Parse student answers (toggle selections)
          let studentAnswers: Record<string, number[]> = {};
          // Parse student inputs (text/numeric entries)
          let studentInputs: Record<string, Record<number, string | number>> = {};
          
          if (parsed.version === 2) {
            // Extract toggle cells - NOTE: UI uses 1-indexed cols, correct_answer uses 0-indexed
            // We convert student answers to 0-indexed to match correct_answer format
            if (parsed.cells) {
              for (const [rowId, colMap] of Object.entries(parsed.cells as Record<string, Record<number, boolean>>)) {
                studentAnswers[rowId] = Object.entries(colMap)
                  .filter(([_, selected]) => selected)
                  .map(([colIdx]) => parseInt(colIdx, 10) - 1); // Convert 1-indexed to 0-indexed
              }
            }
            // Extract input cells (text/numeric) - also convert to 0-indexed
            if (parsed.inputs) {
              for (const [rowId, colMap] of Object.entries(parsed.inputs as Record<string, Record<number, string>>)) {
                studentInputs[rowId] = {};
                for (const [colIdx, value] of Object.entries(colMap)) {
                  // Convert 1-indexed to 0-indexed
                  studentInputs[rowId][parseInt(colIdx, 10) - 1] = value;
                }
              }
            }
          } else if (parsed.answers) {
            studentAnswers = parsed.answers;
          }
          
          // Parse correct answers and table metadata from question
          // Toggle tables: correctAnswers = { rowId: [colIndex, ...] }
          let correctToggleAnswers: Record<string, number[]> | null = null;
          // Text/numeric tables: correctInputs = { rowId: { colIndex: "value" } }
          let correctInputs: Record<string, Record<number, string | string[]>> | null = null;
          let tableType: 'tf_single' | 'grid_single' | 'grid_multi' | 'text_entry' | 'numeric_entry' = 'grid_multi';
          let columnKinds: string[] = [];
          
          if (question.correct_answer) {
            try {
              const ca = JSON.parse(question.correct_answer);
              
              if (ca.table_data?.tableType) {
                const tt = ca.table_data.tableType;
                if (tt === 'tf_single' || tt === 'tick_cross' || tt === 'tf') {
                  const headers = ca.table_data.headers || [];
                  const hasTrue = headers.some((h: string) => h.toLowerCase() === 'true');
                  const hasFalse = headers.some((h: string) => h.toLowerCase() === 'false');
                  tableType = hasTrue && hasFalse ? 'tf_single' : 'grid_multi';
                } else if (tt === 'grid_single' || tt === 'single_select') {
                  tableType = 'grid_single';
                } else if (tt === 'text_entry') {
                  tableType = 'text_entry';
                } else if (tt === 'numeric_entry' || tt === 'number_entry') {
                  tableType = 'numeric_entry';
                }
              }
              
              // Extract column kinds for input tables
              if (ca.table_data?.columns) {
                columnKinds = ca.table_data.columns.map((c: any) => c.kind || c.type || 'toggle');
              }
              
              // Detect text mode from selectionMode
              if (ca.table_data?.selectionMode === 'text') {
                tableType = 'text_entry';
              } else if (ca.table_data?.selectionMode === 'single') {
                tableType = tableType === 'tf_single' ? 'tf_single' : 'grid_single';
              }
              
              // Check column types to detect text/number entry tables
              if (ca.table_data?.columns?.some((c: any) => c.type === 'text' || c.kind === 'text')) {
                tableType = 'text_entry';
              }
              if (ca.table_data?.columns?.some((c: any) => c.type === 'number' || c.kind === 'number')) {
                tableType = 'numeric_entry';
              }
              
              // Parse correctAnswers based on table type
              if (ca.correctAnswers) {
                if (tableType === 'text_entry' || tableType === 'numeric_entry') {
                  // Text/number tables: correctAnswers is { rowId: ["value1", "value2", ...] }
                  // Convert to correctInputs format: { rowId: { 0: "value1", 1: "value2" } }
                  // Note: We use 0-indexed now since we convert student answers to 0-indexed
                  correctInputs = {};
                  for (const [rowId, values] of Object.entries(ca.correctAnswers)) {
                    if (Array.isArray(values) && values.length > 0) {
                      correctInputs[rowId] = {};
                      for (let i = 0; i < values.length; i++) {
                        // Column index is 0-indexed for input columns
                        correctInputs[rowId][i] = values[i] as string;
                      }
                    }
                  }
                  console.log('[table-grading] Converted correctAnswers to correctInputs:', correctInputs);
                } else {
                  // Toggle tables: correctAnswers is { rowId: [colIndex, ...] }
                  correctToggleAnswers = ca.correctAnswers as Record<string, number[]>;
                }
              }
              
              // Use correctInputs directly if provided
              if (ca.correctInputs) {
                correctInputs = ca.correctInputs;
              }
            } catch {
              // Failed to parse correct answer
            }
          }
          
          console.log('[table-grading] Detected tableType:', tableType, 'columnKinds:', columnKinds);
          
          // Handle TEXT_ENTRY and NUMERIC_ENTRY tables
          if (correctInputs && Object.keys(correctInputs).length) {
            const rowIds = Object.keys(correctInputs);
            const marksPerRow = question.marks / rowIds.length;
            let totalScore = 0;
            const rowResults: Record<string, { correct: boolean; earned: number; max: number; details: string; status: 'correct' | 'incorrect' | 'missed' | 'partial' }> = {};
            const feedbackLines: string[] = [];
            const allRowIds = new Set(rowIds);
            
            for (const rowId of allRowIds) {
              const studentRowInputs = studentInputs[rowId] || {};
              const correctRowInputs = correctInputs?.[rowId] || {};
              const colIndices = Object.keys(correctRowInputs);
              
              let cellsCorrect = 0;
              let cellsTotal = Object.keys(correctRowInputs).length || 1;
              let hasAnyAnswer = false;
              
              for (const colIdx of colIndices) {
                const studentVal = studentRowInputs[parseInt(colIdx)];
                const correctVal = correctRowInputs[parseInt(colIdx)];
                
                // Check if student answered
                if (studentVal !== undefined && studentVal !== '' && studentVal !== null) {
                  hasAnyAnswer = true;
                  
                  const accepted = Array.isArray(correctVal) ? correctVal : [correctVal];
                  if (accepted.some(value => matchesSavedCell(studentVal, value, tableType === 'numeric_entry'))) cellsCorrect++;
                }
              }
              
              const rowScore = cellsTotal > 0 ? (cellsCorrect / cellsTotal) * marksPerRow : 0;
              totalScore += rowScore;
              
              const isFullyCorrect = cellsCorrect === cellsTotal && cellsTotal > 0;
              const isPartial = cellsCorrect > 0 && cellsCorrect < cellsTotal;
              const status = !hasAnyAnswer ? 'missed' : isFullyCorrect ? 'correct' : isPartial ? 'partial' : 'incorrect';
              
              rowResults[rowId] = {
                correct: isFullyCorrect,
                earned: Math.round(rowScore * 100) / 100,
                max: marksPerRow,
                details: !hasAnyAnswer ? 'No answer provided' : isFullyCorrect ? 'Correct' : `${cellsCorrect}/${cellsTotal} cells correct`,
                status
              };
              
              if (!hasAnyAnswer) {
                feedbackLines.push(`• ${labels.row} "${rowId}": ${labels.unanswered}`);
              } else if (isFullyCorrect) {
                feedbackLines.push(`• ${labels.row} "${rowId}": ✓ ${labels.correct}`);
              } else if (isPartial) {
                feedbackLines.push(`• ${labels.row} "${rowId}": ${labels.partial} (${cellsCorrect}/${cellsTotal})`);
              } else {
                feedbackLines.push(`• ${labels.row} "${rowId}": ✗ ${labels.incorrect}`);
              }
            }
            
            totalScore = Math.round(totalScore * 100) / 100;
            const correctRows = Object.values(rowResults).filter(r => r.correct).length;
            
            const markingDataJson = JSON.stringify({ perRowResults: rowResults, correctInputs });
            const feedback = `${correctRows}/${allRowIds.size} ${labels.rowsCorrect}.\n\n${feedbackLines.join('\n')}\n\n<!--MARKING_DATA:${markingDataJson}-->`;
            
            tableGridResult = {
              score: totalScore,
              feedback,
              isCorrect: totalScore >= question.marks,
              perRowResults: rowResults,
              correctInputs // Include for direct response
            };
          }
          // Handle TOGGLE tables (TF, grid_single, grid_multi)
          else if (correctToggleAnswers && Object.keys(correctToggleAnswers).length > 0) {
            // DETERMINISTIC GRADING based on table type
            const nonExampleRows = Object.keys(correctToggleAnswers);
            const marksPerRow = question.marks / nonExampleRows.length;
            let totalScore = 0;
            const rowResults: Record<string, { correct: boolean; earned: number; max: number; details: string; status: 'correct' | 'incorrect' | 'missed' | 'partial' }> = {};
            const feedbackLines: string[] = [];
            
            // Validate and sanitize answers for single-select tables
            const sanitizedAnswers: Record<string, number[]> = {};
            for (const [rowId, selections] of Object.entries(studentAnswers)) {
              if (tableType === 'tf_single' || tableType === 'grid_single') {
                sanitizedAnswers[rowId] = selections.length === 1 ? selections : [];
              } else {
                sanitizedAnswers[rowId] = [...new Set(selections)];
              }
            }
            
            for (const rowId of nonExampleRows) {
              const expected = correctToggleAnswers[rowId] || [];
              const actual = sanitizedAnswers[rowId] || [];
              
              if (tableType === 'tf_single' || tableType === 'grid_single') {
                // Single selection: exact match or nothing
                if (actual.length === 0) {
                  rowResults[rowId] = { correct: false, earned: 0, max: marksPerRow, details: 'No selection made', status: 'missed' };
                  feedbackLines.push(`• ${labels.row} "${rowId}": ${labels.unanswered}`);
                } else if (expected.length === 1 && actual[0] === expected[0]) {
                  totalScore += marksPerRow;
                  rowResults[rowId] = { correct: true, earned: marksPerRow, max: marksPerRow, details: 'Correct', status: 'correct' };
                  feedbackLines.push(`• ${labels.row} "${rowId}": ✓ ${labels.correct}`);
                } else {
                  rowResults[rowId] = { correct: false, earned: 0, max: marksPerRow, details: 'Incorrect selection', status: 'incorrect' };
                  feedbackLines.push(`• ${labels.row} "${rowId}": ✗ ${labels.incorrect}`);
                }
              } else {
                // Multi-select with F1-like scoring
                const expectedSet = new Set(expected);
                let correctCount = 0;
                let incorrectCount = 0;
                
                for (const col of actual) {
                  if (expectedSet.has(col)) correctCount++;
                  else incorrectCount++;
                }
                
                const rawScore = Math.max(0, correctCount - incorrectCount);
                const rowScore = expected.length > 0 
                  ? Math.min((rawScore / expected.length) * marksPerRow, marksPerRow) 
                  : 0;
                
                totalScore += rowScore;
                const isFullyCorrect = correctCount === expected.length && incorrectCount === 0;
                const isPartial = correctCount > 0 && !isFullyCorrect;
                
                rowResults[rowId] = {
                  correct: isFullyCorrect,
                  earned: Math.round(rowScore * 100) / 100,
                  max: marksPerRow,
                  details: isFullyCorrect ? 'Correct' : isPartial ? `Partial (${correctCount}/${expected.length})` : actual.length === 0 ? 'Unanswered' : 'Incorrect',
                  status: isFullyCorrect ? 'correct' : isPartial ? 'partial' : actual.length === 0 ? 'missed' : 'incorrect'
                };
                
                if (isFullyCorrect) {
                  feedbackLines.push(`• ${labels.row} "${rowId}": ✓ ${labels.correct}`);
                } else if (isPartial) {
                  feedbackLines.push(`• ${labels.row} "${rowId}": ${labels.partial} (${correctCount}/${expected.length})`);
                } else if (actual.length === 0) {
                  feedbackLines.push(`• ${labels.row} "${rowId}": ${labels.unanswered}`);
                } else {
                  feedbackLines.push(`• ${labels.row} "${rowId}": ✗ ${labels.incorrect}`);
                }
              }
            }
            
            totalScore = Math.round(totalScore * 100) / 100;
            const correctRows = Object.values(rowResults).filter(r => r.correct).length;
            
            // Build feedback with embedded marking data for UI hydration
            const markingDataJson = JSON.stringify({ perRowResults: rowResults, correctAnswers: correctToggleAnswers });
            const feedback = `${correctRows}/${nonExampleRows.length} ${labels.rowsCorrect}.\n\n${feedbackLines.join('\n')}\n\n<!--MARKING_DATA:${markingDataJson}-->`;
            
            tableGridResult = {
              score: totalScore,
              feedback,
              isCorrect: totalScore >= question.marks,
              perRowResults: rowResults,
              correctAnswers: correctToggleAnswers // Include for direct response
            };
          }
        }
      } catch (e) {
        console.log('[table-grading] Not a table_grid answer or parse error:', e);
      }
    }
    
    // If we have a deterministic table grid result, use it directly
    if (tableGridResult) {
      if (!Number.isFinite(tableGridResult.score) || tableGridResult.score < 0 || tableGridResult.score > question.marks)
        throw Error('Invalid table score');
      // Save answer to database
      const { error: saveError } = await supabase
        .from('practice_question_answers')
        .upsert({
          user_id: user.id,
          set_id: setId,
          question_id: questionId,
          answer_text: answerText || '',
          working_out: workingOut,
          score: tableGridResult.score,
          is_correct: tableGridResult.isCorrect,
          feedback: tableGridResult.feedback,
          submitted_at: new Date().toISOString(),
          updated_at: new Date().toISOString()
        }, {
          onConflict: 'user_id,question_id'
        });

      if (saveError) {
        console.error('Error saving answer:', saveError);
        throw saveError;
      }

      // Update progress
      const { data: allAnswers } = await supabase
        .from('practice_question_answers')
        .select('score, is_correct')
        .eq('user_id', user.id)
        .eq('set_id', setId);

      const questionsAttempted = allAnswers?.length || 0;
      const questionsCorrect = allAnswers?.filter((a: any) => a.is_correct).length || 0;

      await supabase
        .from('practice_set_progress')
        .upsert({
          user_id: user.id,
          set_id: setId,
          questions_attempted: questionsAttempted,
          questions_correct: questionsCorrect,
          last_accessed_at: new Date().toISOString(),
          updated_at: new Date().toISOString()
        }, {
          onConflict: 'user_id,set_id'
        });

      return new Response(
        JSON.stringify({
          score: tableGridResult.score,
          feedback: tableGridResult.feedback.replace(/<!--MARKING_DATA:.*?-->/g, ''),
          isCorrect: tableGridResult.isCorrect,
          markingData: { 
            perRowResults: tableGridResult.perRowResults,
            correctAnswers: tableGridResult.correctAnswers,
            correctInputs: tableGridResult.correctInputs
          }
        }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const mixed = answerFormat===MIXED_FORMAT;
    const work = mixed ? assessedWork(typeof answerText==='string'?answerText:'') : {answer:answerText??'',working:workingOut??''};
    if(mixed && !work.answer && !work.working) {
      return new Response(JSON.stringify({error:'Enter an answer or partial working.'}),{
        status:422,headers:{...corsHeaders,'Content-Type':'application/json'}
      });
    }
    // Grade the original saved response. A client-supplied normalization must
    // never replace the work the student actually submitted.
    // Practice may store the headline and the mark allocation separately.
    const scheme = [...new Set([question.correct_answer, question.worked_solution]
      .map(value => value?.trim()).filter(Boolean))].join('\n');
    const policy = markingGuidance({ ...question, correct_answer: scheme });
    const systemPrompt = [
      'Grade this practice response. Interpret Unicode and LaTeX literally. Accept meaning-preserving paraphrases where exact wording is not assessed.',
      FEEDBACK_FORMATTING_RULE, MARKING_QUALITY_RULES,
      mixed ? mathResponseInstructions : '', biologyMarkingInstructions(gradeSet.generation_context), policy.instructions,
    ].join('\n');
    const userPrompt = JSON.stringify({
      subject: gradeSubject, question: question.question_text, latex: question.question_latex,
      referenceKey: scheme, options: question.options, marks: question.marks,
      studentWork: work,
    });

    // Call Lovable AI with function calling
    await credits.reserve();
    const markingFetch = profileMarkingFetch(requestAI, plan, gradeSet.generation_context?.output_language);
    const aiResponse = await markingFetch('https://ai.gateway.lovable.dev/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${LOVABLE_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'google/gemini-2.5-flash',
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt + biologyQuestionResourceContext(gradeSet.generation_context, question, {guided:!isOcrAlevelBiology&&!isPearsonBiologyB}) }
        ],
        tools: [{
          type: 'function',
          function: {
            name: 'grade_practice_answer',
            description: 'Grade a student practice answer with partial marking',
            parameters: {
              type: 'object',
              properties: markingFields(question.marks, policy.increment, true),
              required: ['score', 'feedback', 'is_correct'],
              additionalProperties: false
            }
          }
        }],
        tool_choice: { type: 'function', function: { name: 'grade_practice_answer' } }
      })
    });

    if (!aiResponse.ok) {
      if (aiResponse.status === 429) {
        throw new Error('Rate limit exceeded. Please try again in a moment.');
      }
      if (aiResponse.status === 402) {
        throw new Error('AI service quota exceeded. Please contact support.');
      }
      throw new Error(`AI grading failed: ${aiResponse.status}`);
    }

    const raw = readMarkingCall(await aiResponse.json(), 'grade_practice_answer');
    const gradingResult = validatedGrade(raw, question.marks, { scheme, increment: policy.increment });
    const feedback = markedFeedback(gradingResult, question.marks, scheme, language, policy.audit);

    // Save answer to database (with both latex and text)
    const { error: saveError } = await supabase
      .from('practice_question_answers')
      .upsert({
        user_id: user.id,
        set_id: setId,
        question_id: questionId,
        answer_text: answerText || '',
        working_out: mixed ? '' : workingOut,
        answer_latex: mixed && !work.working ? singleLatex(work.answer) : null,
        score: gradingResult.score,
        method_marks: gradingResult.methodMarks ?? null,
        accuracy_marks: gradingResult.accuracyMarks ?? null,
        is_correct: gradingResult.isCorrect,
        feedback,
        submitted_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      }, {
        onConflict: 'user_id,question_id'
      });

    if (saveError) {
      console.error('Error saving answer:', saveError);
      throw saveError;
    }

    await credits.finish(true);
    // Update progress
    const { data: progress } = await supabase
      .from('practice_set_progress')
      .select('*')
      .eq('user_id', user.id)
      .eq('set_id', setId)
      .single();

    const { data: allAnswers } = await supabase
      .from('practice_question_answers')
      .select('score, is_correct')
      .eq('user_id', user.id)
      .eq('set_id', setId);

    const questionsAttempted = allAnswers?.length || 0;
    const questionsCorrect = allAnswers?.filter((a: any) => a.is_correct).length || 0;

    await supabase
      .from('practice_set_progress')
      .upsert({
        id: progress?.id || undefined,
        user_id: user.id,
        set_id: setId,
        questions_attempted: questionsAttempted,
        questions_correct: questionsCorrect,
        last_accessed_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      });

    return new Response(
      JSON.stringify({
        score: gradingResult.score,
        methodMarks: gradingResult.methodMarks,
        accuracyMarks: gradingResult.accuracyMarks,
        feedback,
        isCorrect: gradingResult.isCorrect
      }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );

  } catch (error) {
    await credits?.finish(false);
    console.error('Error in grade-practice-question:', error);
    const errorMessage = error instanceof Error ? error.message : 'Internal server error';
    return new Response(
      JSON.stringify({ error: errorMessage }),
      { 
        status: error instanceof ExamRequestError ? error.status : 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      }
    );
  }
});
