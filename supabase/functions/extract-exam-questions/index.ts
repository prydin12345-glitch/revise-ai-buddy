import { questionPresentation } from "../_shared/question-presentation.ts";
import { answerDisclosureDefects } from "../_shared/question-disclosure.ts";
import {seededVisualRows} from '../_shared/biology-visual-assessment.ts';
import type {VisualPlannedPart} from '../_shared/biology-visual-assessment.ts';
import { generateResponseFormats, responseProposalCaller, saveGeneratedExamDrafts } from '../_shared/response-generation.ts';
import { responseFormatsEnabled } from '../_shared/response-format-policy.ts';
import {OCR_ALEVEL_BIOLOGY_ID,EDEXCEL_ALEVEL_BIOLOGY_B_ID} from '../_shared/assessment-tier.ts';
import {essayKeyObject} from '../_shared/biology-essay-marking.ts';
import { AQA_ALEVEL_BIOLOGY_ID, OCR_GATEWAY_BIOLOGY_ID, OCR_21C_BIOLOGY_ID, EDEXCEL_BIOLOGY_ID, WJEC_BIOLOGY_ID } from "../_shared/assessment-tier.ts";
import { expandComprehensionReferences } from '../_shared/biology-comprehension.ts';
import { isAqaPaper2 } from "../_shared/aqa-biology-paper2.ts";
import { paperPlanForAttempt } from "../_shared/course-selection.ts";
import {isGenericPlan} from '../_shared/profile-template.ts';
import {
  buildGuidedStimulusPrompt,
  guidedStimulusInstructions,
  guidedStimulusIssues,
  guidedStimulusPaperIssues,
  parseGuidedStimulus,
  readSavedGuidedStimulus,
  normalizeGeneratedStimulus,
  planGuidedStimulus,
  type GuidedStimulus,
} from '../_shared/guided-stimulus.ts';
import {templateSnapshotInstructions} from '../_shared/profile-template-context.ts';
import { biologyPlanInstructions, biologyBatchInstructions, packForBiologyPlan } from "../_shared/biology-course-packs.ts";
import { plannedResourceTypeNotes } from "../_shared/planned-resource-types.ts";
import {ocrPaper3StatisticsInstructions} from '../_shared/ocr-paper3-statistics-instructions.ts';
import {expandPaper3SharedTables,paper3SharedDataInstructions} from '../_shared/ocr-paper3-shared-data.ts';
import { AiCallBudget, AiBudgetExhaustedError, usageTokens } from "../_shared/ai-call-budget.ts";
import { GenerationPausedError, checkpointPlanKey, loadCheckpoint, saveCheckpoint, clearCheckpoint, resetContinuations, claimContinuation, continuationToken, readProgress, type GenerationCheckpoint, type GenerationProgress } from "../_shared/generation-checkpoint.ts";
import { plannedPartKey, planGroupBatches, mergeBatchRows, missingPlannedParts, describeRejections, batchIdentityInstructions, batchIdentityDiagnostic, type MergeRejection } from "../_shared/guided-batching.ts";
import { GenerationResponseError, parseGenerationContent, providerHttpError, generationFailureDetail } from '../_shared/generation-response.ts';
import { requestQuestionRepair, saveQuestionRepairs, describeRepairDiagnostics } from '../_shared/question-repair.ts';
import { repeatedConceptDefects, coveredTasksNote } from '../_shared/paper-repetition.ts';
import type { RepairDiagnostic } from '../_shared/prepare-group-repair.ts';
import { normalizeGeneratedQuestion } from '../_shared/model-question-normalization.ts';
import {usesPhysicsGenerationContract} from '../_shared/physics-generation-policy.ts';
import {physicsGenerationInstructions, physicsResourceForStorage, physicsPrivateKeyForStorage} from '../_shared/physics-generation-contract.ts';
import { applyMarkCap, savedLayoutActive } from '../_shared/mark-cap-gate.ts';
import {buildPhysicsPaperPlan, type PhysicsPaperPlan} from '../_shared/physics-paper-plan.ts';
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { assessmentTierPrompt, storedAssessmentTier } from "../_shared/profile-context.ts";
import { normaliseAssessmentTier } from "../_shared/assessment-tier.ts";
import { getDocument } from "https://esm.sh/pdfjs-serverless@0.2.1";
import { detectLiteraryText, buildLiteraryTextInstructions, buildExtractSafetyInstruction } from "../_shared/copyright-rules.ts";
import { logAIUsage } from "../_shared/usage-logger.ts";
import { enforceRateLimit, rateLimitResponse } from "../_shared/rate-limiter.ts";
import { shouldSuppressDiagram } from "../_shared/diagram-suppression.ts";
import { hasBrokenDiagramReference, scrubBrokenDiagramReferences, referencesExternalInsert } from "../_shared/question-text-scrubber.ts";
import { validateCircuitConfig, buildComponentListForPrompt } from "../_shared/circuit-validation.ts";
import { buildBlueprintPrompt, validatePaperBlueprint, buildStudiedTextsPrompt, describeFigureForPrompt, validateMapFigure, buildMapFigurePrompt, validateInsertFigures, buildInsertFiguresPrompt } from "../_shared/insert-figures.ts";
import { sanitiseQuestionText } from "../_shared/plain-notation.ts";
import { protectProgrammingContent, proseOnly } from "../_shared/programming-content.ts";
import { MULTI_PART_GRAPH_INSTRUCTIONS, buildBiologyInstructions, buildMathsInstructions, buildPhysicsInstructions, mathsIntegrityInstructions } from "../_shared/prompt-templates.ts";
import { isMathematicsSubject } from "../_shared/subject-detection.ts";
import { resolveQuestionResources, coerceChart, isResourceChart } from '../_shared/question-resources.ts';
import { isGcseBiology, GCSE_BIOLOGY_RULES, biologyScopeInstructions, biologyScopeFromContext, type BiologyScope } from '../_shared/gcse-biology-scope.ts';
import { getSubjectSpecificInstructions } from "../_shared/exam-extraction-prompts.ts";
import { validateQuestionCandidates, describeDefects, hasAssessedTask, assembleQuestionText, coerceMcqOptions, CONTRACT_VERSION } from "../_shared/question-contract-validator.ts";
import { describePlan, type PaperPlan } from "../_shared/biology-paper-contract.ts";

declare const EdgeRuntime: { waitUntil(promise: Promise<any>): void };

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

type OriginalStructurePart = {
  original: string;
  canonical: string;
  parent: string;
  partIndex: number;
  marks: number | null;
};

type OriginalQuestionStructure = {
  notation: 'numeric_decimal' | 'lettered' | 'mixed';
  parts: OriginalStructurePart[];
  parentCount: number;
  totalPartCount: number;
  blueprint: string;
};

const PART_LETTERS = 'abcdefghijklmnopqrstuvwxyz';

function canonicalPart(parent: string, partIndex: number): string {
  return `${parent}(${PART_LETTERS[Math.max(0, partIndex - 1)] || partIndex})`;
}

function normaliseParentNumber(raw: string): string {
  const parsed = parseInt(raw.replace(/^0+/, '') || '0', 10);
  return String(parsed || raw);
}

function extractMarksNear(text: string, fromIndex: number): number | null {
  const window = text.slice(fromIndex, fromIndex + 260);
  const match = window.match(/\[\s*(\d{1,2})\s*marks?\s*\]/i);
  return match ? parseInt(match[1], 10) : null;
}

function buildStructureBlueprint(parts: OriginalStructurePart[], notation: OriginalQuestionStructure['notation']): OriginalQuestionStructure {
  const byParent = new Map<string, OriginalStructurePart[]>();
  for (const part of parts) {
    if (!byParent.has(part.parent)) byParent.set(part.parent, []);
    byParent.get(part.parent)!.push(part);
  }

  const sortedParents = [...byParent.keys()].sort((a, b) => parseInt(a, 10) - parseInt(b, 10));
  const lines = sortedParents.map((parent) => {
    const parentParts = byParent.get(parent)!.sort((a, b) => a.partIndex - b.partIndex);
    const canonical = parentParts.map((p) => p.canonical).join(', ');
    const original = parentParts.map((p) => p.original).join(', ');
    const marks = parentParts.map((p) => p.marks ?? '?').join(', ');
    return `Parent ${parent}: ${parentParts.length} parts (${canonical}); source numbering: ${original}; marks: ${marks}`;
  });

  return {
    notation,
    parts,
    parentCount: sortedParents.length,
    totalPartCount: parts.length,
    blueprint: lines.join('\n'),
  };
}

function detectOriginalQuestionStructure(pdfText: string): OriginalQuestionStructure | null {
  if (!pdfText || pdfText.length < 100) return null;
  const parts: OriginalStructurePart[] = [];
  const seen = new Set<string>();

  // AQA/OCR-style numeric sub-parts can be extracted as "0 5 . 2", "05.2", or "5.2".
  const numericRegex = /(?:^|[^\dA-Za-z])(?:0\s*)?([1-9]\d?)\s*\.\s*([1-9]\d?)(?!\s*\d)(?=[\s\S]{0,220}\[\s*\d{1,2}\s*marks?\s*\])/gi;
  let match: RegExpExecArray | null;
  while ((match = numericRegex.exec(pdfText)) !== null) {
    const parent = normaliseParentNumber(match[1]);
    const partIndex = parseInt(match[2], 10);
    if (partIndex < 1 || partIndex > 8) continue;
    const key = `${parent}.${partIndex}`;
    if (seen.has(key)) continue;
    seen.add(key);
    parts.push({
      original: `${parent}.${partIndex}`,
      canonical: canonicalPart(parent, partIndex),
      parent,
      partIndex,
      marks: extractMarksNear(pdfText, match.index),
    });
  }

  // Conventional 1(a), 1 (a), Q1a style as a fallback for other boards.
  const letterRegex = /(?:^|[^\w])(?:Q(?:uestion)?\s*)?([1-9]\d?)\s*(?:\(([a-h])\)|([a-h])\b)(?=[\s\S]{0,220}\[\s*\d{1,2}\s*marks?\s*\])/gi;
  while ((match = letterRegex.exec(pdfText)) !== null) {
    const parent = normaliseParentNumber(match[1]);
    const letter = (match[2] || match[3] || '').toLowerCase();
    const partIndex = PART_LETTERS.indexOf(letter) + 1;
    if (partIndex < 1) continue;
    const key = `${parent}.${partIndex}`;
    if (seen.has(key)) continue;
    seen.add(key);
    parts.push({
      original: `${parent}(${letter})`,
      canonical: canonicalPart(parent, partIndex),
      parent,
      partIndex,
      marks: extractMarksNear(pdfText, match.index),
    });
  }

  const grouped = new Map<string, OriginalStructurePart[]>();
  for (const part of parts) {
    if (!grouped.has(part.parent)) grouped.set(part.parent, []);
    grouped.get(part.parent)!.push(part);
  }

  const credibleParts = [...grouped.entries()]
    .filter(([, group]) => group.length >= 2)
    .flatMap(([parent, group]) => {
      const byIndex = new Map(group.map((part) => [part.partIndex, part]));
      const maxPartIndex = Math.max(...group.map((part) => part.partIndex));
      const filled: OriginalStructurePart[] = [];
      for (let partIndex = 1; partIndex <= maxPartIndex; partIndex++) {
        filled.push(byIndex.get(partIndex) ?? {
          original: `${parent}.${partIndex}`,
          canonical: canonicalPart(parent, partIndex),
          parent,
          partIndex,
          marks: null,
        });
      }
      return filled;
    })
    .sort((a, b) => parseInt(a.parent, 10) - parseInt(b.parent, 10) || a.partIndex - b.partIndex);

  if (credibleParts.length < 2) return null;
  const hasNumeric = credibleParts.some((p) => /^\d+\.\d+$/.test(p.original));
  const hasLettered = credibleParts.some((p) => /\([a-h]\)$/.test(p.original));
  return buildStructureBlueprint(credibleParts, hasNumeric && hasLettered ? 'mixed' : hasNumeric ? 'numeric_decimal' : 'lettered');
}

function buildOriginalStructurePromptBlock(structure: OriginalQuestionStructure | null): string {
  if (!structure) return '';
  return `## DETECTED ORIGINAL QUESTION STRUCTURE — HARD FORMAT REQUIREMENT
The uploaded paper uses multi-part parent questions. Mirror this hierarchy.

Detected source structure:
${structure.blueprint}

Rules:
- Generate ${structure.parentCount} parent questions and ${structure.totalPartCount} separate part rows unless a later explicit count/profile overrides this.
- Numeric source notation such as 5.1 / 5.2 is NOT a decimal value; it means parent question 5, part 1 / part 2.
- Return the app's canonical notation only: 1(a), 1(b), 2(a), 2(b), etc.
- Set parent_question_number to the parent number, and root_question_number to the same parent number for every part.
- Do not flatten these parts into standalone questions.`;
}

function repairFlatQuestionsToOriginalStructure(questions: any[], structure: OriginalQuestionStructure | null): any[] {
  if (!structure || !questions.length) return questions;
  const hasParents = questions.some((q) => q.parent_question_number || /\(\s*[a-z]\s*\)|\.\d+/.test(String(q.question_number || '')));
  if (hasParents) {
    return questions.map((q) => {
      const numeric = String(q.question_number || '').match(/^(\d+)\.(\d+)$/);
      if (!numeric) return q;
      const parent = normaliseParentNumber(numeric[1]);
      const partIndex = parseInt(numeric[2], 10);
      return {
        ...q,
        question_number: canonicalPart(parent, partIndex),
        parent_question_number: q.parent_question_number || parent,
        root_question_number: q.root_question_number || parent,
      };
    });
  }

  const orderedParts = structure.parts.slice().sort((a, b) => parseInt(a.parent, 10) - parseInt(b.parent, 10) || a.partIndex - b.partIndex);
  if (questions.length < Math.min(2, orderedParts.length)) return questions;

  console.log(`[format] repaired flat output into canonical sub-parts: ${questions.length} rows using detected ${orderedParts.length}-part blueprint`);
  return questions.map((q, index) => {
    const part = orderedParts[index] || orderedParts[orderedParts.length - 1];
    return {
      ...q,
      question_number: part.canonical,
      parent_question_number: part.parent,
      root_question_number: part.parent,
      marks: q.marks || part.marks || 1,
    };
  });
}

// ═══════════════════════════════════════════════════════════════════════════
// SECTION ARCHITECTURE DETECTOR
// ═══════════════════════════════════════════════════════════════════════════
// Detect the uploaded paper's real section layout (Section A / B / C, per-
// section mark patterns, and "answer ONE" option gates). Board-agnostic —
// works from the paper's own text so we can mirror any real exam's shape
// instead of baking in a specific board's matrix.
type DetectedSection = {
  label: string;              // "A", "B", "One", etc.
  heading: string;            // full heading as seen ("Section A", "Part 1")
  markPattern: number[];      // per-question marks in section order
  totalMarks: number | null;  // "[60 marks]" total if the paper prints one
  optionGate: boolean;        // "answer ONE question" / choose N of M
  optionChooseCount: number | null; // "answer ONE" -> 1, "answer TWO" -> 2
  optionOfCount: number | null;     // "…of the following THREE" -> 3
};
type PaperSectionBlueprint = {
  sections: DetectedSection[];
  totalMarks: number | null;
};

function detectPaperSections(pdfText: string): PaperSectionBlueprint | null {
  if (!pdfText || pdfText.length < 200) return null;
  const text = pdfText.replace(/\r/g, '');
  // Match "Section A", "Section B", "Part 1", "Part 2" — case-insensitive,
  // requires at least two occurrences to be considered structured.
  const headingRe = /\b(Section|Part)\s+([A-E]|[1-5]|One|Two|Three|Four|Five)\b[^\n]{0,120}/gi;
  const headings: Array<{ idx: number; label: string; heading: string }> = [];
  let m: RegExpExecArray | null;
  while ((m = headingRe.exec(text)) !== null) {
    headings.push({ idx: m.index, label: m[2], heading: m[0].trim().slice(0, 120) });
  }
  // Dedupe consecutive duplicates (headings can repeat as running headers).
  const uniq: typeof headings = [];
  for (const h of headings) {
    if (!uniq.some((u) => u.label.toLowerCase() === h.label.toLowerCase() && Math.abs(u.idx - h.idx) < 400)) {
      uniq.push(h);
    }
  }
  if (uniq.length < 2) return null;

  const totalPaperMarks = (() => {
    const t = text.match(/total(?:\s+for\s+this\s+paper)?\s*(?:is|:)?\s*\[?\s*(\d{2,3})\s*marks?\s*\]?/i);
    return t ? parseInt(t[1], 10) : null;
  })();

  const sections: DetectedSection[] = [];
  for (let i = 0; i < uniq.length; i++) {
    const start = uniq[i].idx;
    const end = i + 1 < uniq.length ? uniq[i + 1].idx : Math.min(text.length, start + 12000);
    const body = text.slice(start, end);
    const markPattern = [...body.matchAll(/\[\s*(\d{1,2})\s*marks?\s*\]/gi)]
      .map((mm) => parseInt(mm[1], 10))
      .filter((n) => n > 0 && n <= 50);
    const totalMatch = body.match(/total(?:\s+for\s+(?:this\s+)?section)?\s*(?:is|:)?\s*\[?\s*(\d{1,3})\s*marks?\s*\]?/i);
    const optionMatch = body.match(/answer\s+(one|two|three|1|2|3)\s+question/i);
    const ofMatch = body.match(/of\s+the\s+following\s+(two|three|four|2|3|4)/i);
    const wordToNum: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, '1': 1, '2': 2, '3': 3, '4': 4, '5': 5 };
    sections.push({
      label: uniq[i].label,
      heading: uniq[i].heading,
      markPattern,
      totalMarks: totalMatch ? parseInt(totalMatch[1], 10) : null,
      optionGate: !!optionMatch,
      optionChooseCount: optionMatch ? wordToNum[optionMatch[1].toLowerCase()] ?? null : null,
      optionOfCount: ofMatch ? wordToNum[ofMatch[1].toLowerCase()] ?? null : null,
    });
  }
  // Require at least one section to carry actual mark tokens — otherwise
  // we've matched running headers with no real content.
  if (!sections.some((s) => s.markPattern.length >= 1)) return null;
  return { sections, totalMarks: totalPaperMarks };
}

function buildSectionBlueprintPromptBlock(bp: PaperSectionBlueprint | null): string {
  if (!bp || bp.sections.length < 2) return '';
  const lines = bp.sections.map((s) => {
    const marks = s.markPattern.length ? s.markPattern.join(', ') : '(no explicit marks detected)';
    const opt = s.optionGate
      ? ` — OPTION GATE: candidates answer ${s.optionChooseCount ?? 1}${s.optionOfCount ? ` of ${s.optionOfCount}` : ''} option(s); generate exactly ${s.optionChooseCount ?? 1} option question(s), not all of them`
      : '';
    const total = s.totalMarks ? ` (section total ${s.totalMarks} marks)` : '';
    return `- Section ${s.label}: ${s.markPattern.length} question(s), marks pattern [${marks}]${total}${opt}`;
  });
  return `## DETECTED PAPER SECTION ARCHITECTURE — HARD REQUIREMENT
The uploaded reference paper is divided into sections. Mirror this architecture exactly — same section count, same per-section mark pattern${bp.totalMarks ? `, same overall total (${bp.totalMarks} marks)` : ''}. Preface each section in your output with a section heading question (question_type "section_header" or an explicit "Section X" prefix on the first question of that section).

${lines.join('\n')}

Rules:
- Reproduce the section count and per-section question count precisely.
- Match the mark pattern within each section as closely as possible.
- Where a section has an option gate ("answer ONE of the following"), generate ONLY the number of option questions candidates actually answer — never all of them.
- If a per-question mark tariff is listed above, use it for the corresponding question in that section.
- This blueprint overrides the generic Section A/B split below when the two conflict.`;
}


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
        status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const { draftId, includeInsert, curriculumTopics: bodyTopics, continuation } = await req.json();
    // A paused run hands over to a fresh worker with a signed request. It is
    // the same generation, so it carries the spent budget forward and does not
    // take another quota slot; anything unsigned is an ordinary new request.
    const carried = readProgress(continuation);
    const signature = req.headers.get('x-generation-continuation');
    const resumed = carried && signature && typeof draftId === 'string'
      && signature === await continuationToken(supabaseKey, draftId, user.id, carried) ? carried : null;

    if (!resumed) {
    // ── RATE LIMITING ──────────────────────────────────────────────────
    // PDF extraction is the most expensive AI operation in the app.
    const rateCheck = await enforceRateLimit(supabase, user.id, 'extract-exam-questions', {
      dailyLimit: 50,
      burstLimit: 15,
      burstWindowMinutes: 10,
    });
    if (!rateCheck.allowed) {
      return rateLimitResponse(rateCheck, corsHeaders);
    }
    // ───────────────────────────────────────────────────────────────────
    }

    console.log('[version] extract v5 — batches saved as they finish, resumable runs');
    if (!draftId) {
      return new Response(JSON.stringify({ error: 'Draft ID required' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    console.log('Extracting questions for exam:', draftId);

    const {data:ownedExam,error:ownedError}=await supabase.from('exams').select('id,status,extraction_status,generation_context').eq('id',draftId).eq('user_id',user.id).maybeSingle();
    if(ownedError || !ownedExam)return new Response(JSON.stringify({error:'Exam not found'}),{status:404,headers:{...corsHeaders,'Content-Type':'application/json'}});
    const hasChoices = ownedExam.generation_context?.profile_template?.plan?.choiceSections !== undefined;
    if (hasChoices && ['published', 'archived'].includes(ownedExam.status)) return new Response(JSON.stringify({ error: 'Create a fresh exam to change the optional questions in this paper.' }), {
      status: 409, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
    if(responseFormatsEnabled(ownedExam.generation_context) && ownedExam.status==='published')return new Response(JSON.stringify({error:'Create a fresh exam instead of replacing a published interactive paper.'}),{status:409,headers:{...corsHeaders,'Content-Type':'application/json'}});
    const processing = () => new Response(JSON.stringify({ status: 'processing', message: 'Question extraction started' }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
    if (resumed) {
      if (ownedExam.extraction_status !== 'extracting') return processing();
      console.log(`[checkpoint] continuing generation for ${draftId} after ${resumed.calls} AI call(s), ${Math.round(resumed.ms / 1000)}s`);
    } else if (hasChoices) {
      const plan = paperPlanForAttempt(ownedExam.generation_context);
      if (!plan?.choiceSections?.length) throw new Error('The saved exam choice layout could not be verified.');
      if (ownedExam.extraction_status === 'extracting') return processing();
      const claim = supabase.from('exams').update({ extraction_status: 'extracting' })
        .eq('id', draftId).eq('user_id', user.id).neq('status', 'published').neq('status', 'archived');
      const { data: started, error: startError } = await (ownedExam.extraction_status == null
        ? claim.is('extraction_status', null) : claim.eq('extraction_status', ownedExam.extraction_status))
        .select('id').maybeSingle();
      if (startError) throw new Error('The exam generation request could not be started.');
      if (!started) return processing();
    } else {
      await supabase.from('exams').update({ extraction_status: 'extracting' }).eq('id', draftId);
    }

    if (!resumed) await resetContinuations(supabase, draftId);
    const apiKeyHeader = req.headers.get('apikey');
    const continueInFreshWorker = async (progress: GenerationProgress) => {
      const response = await fetch(`${supabaseUrl}/functions/v1/extract-exam-questions`, {
        method: 'POST',
        headers: { 'Authorization': authHeader, 'Content-Type': 'application/json',
          ...(apiKeyHeader ? { apikey: apiKeyHeader } : {}),
          'x-generation-continuation': await continuationToken(supabaseKey, draftId, user.id, progress) },
        body: JSON.stringify({ draftId, includeInsert, curriculumTopics: bodyTopics, continuation: progress }),
      });
      await response.body?.cancel();
      return response.ok;
    };
    EdgeRuntime.waitUntil(
      runExamExtraction(draftId, user.id, supabase, lovableApiKey, includeInsert !== false, Array.isArray(bodyTopics) ? bodyTopics : null, resumed ?? { calls: 0, ms: 0 }, continueInFreshWorker)
    );

    return processing();
  } catch (error) {
    console.error('Error in extract-exam-questions:', error);
    return new Response(JSON.stringify({ error: error instanceof Error ? error.message : 'Unknown error' }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});

/**
 * Runs one worker's share of a generation. A pause hands over to a fresh
 * worker within the bounded continuations; anything else, including a pause
 * that cannot continue, ends the generation as failed with its reason saved.
 */
async function runExamExtraction(draftId: string, userId: string, supabase: any, lovableApiKey: string, includeInsert: boolean, bodyTopics: string[] | null,
  prior: GenerationProgress, continueInFreshWorker: (progress: GenerationProgress) => Promise<boolean>) {
  try {
    await processExamExtraction(draftId, userId, supabase, lovableApiKey, includeInsert, bodyTopics, prior);
  } catch (caught) {
    let error = caught;
    if (caught instanceof GenerationPausedError) {
      try {
        if (await claimContinuation(supabase, draftId, userId) && await continueInFreshWorker(caught.progress)) {
          console.log(`[checkpoint] paused with progress saved (${caught.message}); a fresh worker is continuing`);
          return;
        }
      } catch (handover) { console.error('[checkpoint] handover failed:', handover); }
      error = new Error(`Generation ran out of time before the paper was complete (${caught.message}). Please try again.`);
    }
    console.error('Background processing error:', error);
    await supabase.from('exams').update({
      extraction_status: 'failed',
      extraction_error: error instanceof Error ? error.message.slice(0, 1000) : 'Unknown error'
    }).eq('id', draftId);
    await clearCheckpoint(supabase, draftId);
  }
}

async function processExamExtraction(draftId: string, userId: string, supabase: any, lovableApiKey: string, includeInsert: boolean = true, bodyTopics: string[] | null = null, prior: GenerationProgress = { calls: 0, ms: 0 }) {
  console.log('Starting background extraction for:', draftId);
  // One shared provider budget for this request: initial batches, completion
  // rounds, Flash/Pro fallbacks and answerability repairs all draw on it, and
  // failed attempts consume their slot. Quota enforcement is unchanged and
  // still applies before any of this.
  const aiBudget = new AiCallBudget({ maxCalls: MAX_AI_CALLS_PER_REQUEST, priorCalls: prior.calls,
    maxMs: Math.max(0, Math.min(MAX_AI_MS_PER_RUN, MAX_AI_MS_PER_REQUEST - prior.ms)) });
  // Set once a batched paper has saved progress to resume from. Only this
  // run's time slice ending pauses a generation: a spent call budget or the
  // whole-request time ceiling still ends it, exactly as before.
  let planKey: string | null = null;
  const pauseIfResumable = (stage: string) => {
    const spentMs = prior.ms + aiBudget.elapsedMs;
    if (planKey && aiBudget.remainingMs === 0 && aiBudget.remainingCalls > 0 && MAX_AI_MS_PER_REQUEST - spentMs >= MIN_CONTINUATION_MS)
      throw new GenerationPausedError(`${stage} paused after ${aiBudget.summary()}`, { calls: aiBudget.calls, ms: Math.round(spentMs) });
  };

  const { data: exam, error: examError } = await supabase
    .from('exams')
    .select('*, exam_format(*), exam_specifications(*)')
    .eq('id', draftId)
    .eq('user_id', userId)
    .single();

  if (examError || !exam) throw new Error('Exam not found');
  if(responseFormatsEnabled(exam.generation_context) && exam.status==='published')throw new Error('Create a fresh exam instead of regenerating a published interactive paper.');

  const rawFormat = exam.exam_format;
  const formatData = Array.isArray(rawFormat) ? rawFormat[0] : rawFormat;
  const storedContext = exam.generation_context ?? null;
  const authoritativeTier = storedAssessmentTier(storedContext);
  const generationScope = biologyScopeFromContext(storedContext, {subject: exam.subject_id, educationalLevel: exam.qualification_level, examBoard: exam.exam_board});
  const guidedPlan = paperPlanForAttempt(storedContext, formatData?.profile_metadata?.paperBlueprint);
  if (guidedPlan?.choiceSections?.length && ['published', 'archived'].includes(exam.status))
    throw new Error('Create a fresh exam to change the optional questions in this paper.');
  const physicsGeneration = usesPhysicsGenerationContract(storedContext);
  const physicsPlan = physicsGeneration && guidedPlan
    ? (storedContext.physics_paper_plan ?? buildPhysicsPaperPlan(guidedPlan, {subject:generationScope.subject ?? undefined})) as PhysicsPaperPlan | null : null;
  const guidedPack = guidedPlan && !isGenericPlan(guidedPlan) ? packForBiologyPlan(guidedPlan) : null;
  const usesContractOnlyGeneration = isGenericPlan(guidedPlan) || guidedPack?.generation.strategy === 'contract_only';
  const useOriginalStructure = !usesContractOnlyGeneration && (formatData?.use_original_structure ?? true);

  // Download and extract PDF text early so original structure can guide inserts and prompting.
  const pdfText = exam.file_url ? await extractPdfText(exam.file_url, supabase) : '';
  if (!exam.file_url) {
    console.log('No reference file found; generating from selected profile/topics and settings');
  }
  const detectedOriginalStructure = useOriginalStructure ? detectOriginalQuestionStructure(pdfText) : null;
  if (detectedOriginalStructure) {
    console.log(`[format] detected original structure: ${detectedOriginalStructure.parentCount} parents, ${detectedOriginalStructure.totalPartCount} parts (${detectedOriginalStructure.notation})`);
  }

  // ── INSERT FIGURE (Option A: figure first, questions written against it) ──
  // For insert-capable subjects, generate + validate a map figure BEFORE the
  // questions, so the question prompt can reference the figure's REAL data.
  const INSERT_CAPABLE = /geograph|history|environment|earth science|english/i;
  let insertFigures: any[] = [];
  let insertPromptBlock = '';
    // English reading papers are BUILT on a stimulus — without an insert the
  // model improvises a short extract into Q1 and the insert booklet stays
  // empty. Force it on for English regardless of the toggle.
  const stimulusMandatory = /english/i.test(String(exam.subject_id || ''));
  const effectiveIncludeInsert = includeInsert || stimulusMandatory;
  console.log(`[insert] includeInsert=${includeInsert} effective=${effectiveIncludeInsert} subject="${exam.subject_id}" capable=${INSERT_CAPABLE.test(String(exam.subject_id || ''))}`);
  if (!isGenericPlan(guidedPlan) && effectiveIncludeInsert && INSERT_CAPABLE.test(String(exam.subject_id || ''))) {
    try {
      const topicsForFigures: string[] = (Array.isArray(bodyTopics) && bodyTopics.length > 0)
        ? bodyTopics
        : ((exam.exam_specifications || []) as any[]).map((s: any) => s.topic_name || s).filter(Boolean);
      const figPrompt = buildInsertFiguresPrompt(
        `${exam.subject_id} exam at ${exam.qualification_level || 'GCSE/A-Level'} level` +
        (exam.notes ? `. Focus: ${String(exam.notes).slice(0, 200)}` : ''),
        topicsForFigures,
        String(exam.exam_board || '')
      );
      let figResp: any = null;
      for (let figAttempt = 0; figAttempt < 2; figAttempt++) {
        if (figAttempt > 0) console.warn('[insert] figure call failed — retrying once');
        figResp = await fetch('https://ai.gateway.lovable.dev/v1/chat/completions', {
          method: 'POST',
          headers: { 'Authorization': `Bearer ${lovableApiKey}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: 'google/gemini-2.5-flash',
            messages: [{ role: 'user', content: figPrompt }],
            temperature: 0.4,
          }),
        });
        if (figResp && figResp.ok) break;
      }
      if (!figResp.ok) console.error('[insert] AI figures call failed:', figResp.status);
      if (figResp.ok) {
        const figData = await figResp.json();
        const raw = figData.choices?.[0]?.message?.content || '';
        let jsonMatch = raw.match(/\[[\s\S]*\]/);
        if (!jsonMatch) {
          const objMatch = raw.match(/\{[\s\S]*\}/);
          if (objMatch) { jsonMatch = [`[${objMatch[0]}]`] as any; console.warn('[insert] model returned a single object — wrapped as array'); }
        }
        if (jsonMatch) {
          const { figures, rejected } = validateInsertFigures(JSON.parse(jsonMatch[0]));
          if (rejected.length) console.warn('[insert] rejected figures:', rejected.join(' | '));
          if (figures.length === 0 && rejected.length > 0) {
            // One regeneration with the rejection reasons fed back — a failed
            // validation must not silently produce a paper with no insert.
            console.warn('[insert] all figures rejected — regenerating once with corrections');
            try {
              const retryResp = await fetch('https://ai.gateway.lovable.dev/v1/chat/completions', {
                method: 'POST',
                headers: { 'Authorization': `Bearer ${lovableApiKey}`, 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  model: 'google/gemini-2.5-flash',
                  messages: [{ role: 'user', content: figPrompt + `\n\nYour previous attempt was REJECTED for these reasons — fix them exactly: ${rejected.join('; ')}` }],
                  temperature: 0.5,
                }),
              });
              if (retryResp.ok) {
                const retryData = await retryResp.json();
                const retryRaw = retryData.choices?.[0]?.message?.content || '';
                let rm = retryRaw.match(/\[[\s\S]*\]/);
                if (!rm) { const om = retryRaw.match(/\{[\s\S]*\}/); if (om) rm = [`[${om[0]}]`] as any; }
                if (rm) {
                  const second = validateInsertFigures(JSON.parse(rm[0]));
                  if (second.figures.length > 0) { figures.push(...second.figures); console.log('[insert] regeneration succeeded'); }
                  else console.warn('[insert] regeneration also rejected:', second.rejected.join(' | '));
                }
              }
            } catch (rErr) { console.warn('[insert] regeneration attempt failed:', rErr); }
          }
          if (figures.length > 0) {
            const { error: figSaveErr } = await supabase.from('exams').update({ insert_figures: figures }).eq('id', draftId);
            if (figSaveErr) {
              console.error('[insert] FIGURE SAVE FAILED (is the insert_figures migration applied?):', figSaveErr.message);
            } else {
              insertFigures = figures;
              const figLines = figures.map((f: any) => describeFigureForPrompt(f)).join('\n');
              const hierarchyRule = useOriginalStructure && detectedOriginalStructure
                ? 'Place figure questions inside the detected parent/sub-part hierarchy; do NOT create a small standalone figure-only paper.'
                : 'Spread figure questions through the paper following its structure.';
              insertPromptBlock = `\n## INSERT FIGURES AVAILABLE (${figures.length})\n${figLines}\nRULES:\n- Each figure must be referenced by AT LEAST 1 and AT MOST 3 questions — never stretch one figure across the whole paper.\n- Match question type to figure type: calculations ONLY against data tables (raw numbers); pattern/distribution against maps.\n- Every figure question must instruct: "Support your answer with data from Figure N."\n- ${hierarchyRule}\n- Only name places/entities that appear VERBATIM in the figure's data — never ask about a row that is not in the table.\n- Do NOT invent data not present in a figure. All other questions must NOT mention any figure.\n`;
              console.log('[insert] figures generated:', figures.map((f: any) => `${f.figureNumber}:${f.type}`).join(', '));
            }
          } else {
            console.warn('[insert] no figures survived validation — exam proceeds without insert');
          }
        }
      }
    } catch (figErr) {
      console.warn('[insert] figure generation failed — exam proceeds without insert:', figErr);
    }
  }

  const examBoard = generationScope.examBoard || exam.exam_board || 'generic';
  const qualificationLevel = generationScope.educationalLevel || exam.qualification_level || 'not specified';
  let specTopics = exam.exam_specifications || [];
  if (specTopics.length === 0 && bodyTopics && bodyTopics.length > 0) {
    specTopics = bodyTopics;
    console.log('[topics] using', bodyTopics.length, 'user-confirmed derived topics as scope');
  }

  // Determine if this is a custom/niche subject (not a common academic subject)
  const COMMON_SUBJECTS = [
    'mathematics', 'maths', 'math', 'physics', 'chemistry', 'biology',
    'english', 'history', 'geography', 'economics', 'business',
    'computer science', 'psychology', 'sociology', 'french', 'spanish',
    'german', 'art', 'music', 'drama', 'religious studies', 'philosophy',
    'politics', 'law', 'accounting', 'statistics', 'further maths',
    'engineering', 'design technology', 'food technology', 'pe',
    'physical education', 'environmental science', 'geology',
    'astronomy', 'media studies', 'film studies',
  ];
  const subjectLower = (exam.subject_id || '').toLowerCase();
  const isCustomNicheForValidation = !COMMON_SUBJECTS.some(s => subjectLower.includes(s));
  console.log('Is custom niche subject:', isCustomNicheForValidation, '| Subject:', exam.subject_id);

  // A saved curriculum remains authoritative even if the account defaults change.
  const profileIdentity = storedContext?.profile_template?.context?.template?.identity;
  let curriculumRegion: string | null = profileIdentity?.country ?? null;
  if (!profileIdentity) try {
    const { data: prefs } = await supabase
      .from('user_preferences')
      .select('curriculum_region')
      .eq('user_id', userId)
      .maybeSingle();
    curriculumRegion = prefs?.curriculum_region || null;
  } catch (e) {
    console.log('Could not fetch curriculum_region:', e);
  }
  console.log('Curriculum region:', curriculumRegion);

  // Fetch canonical subtopic list for controlled topic_tag vocabulary
  let canonicalTopicList: string[] = [];
  try {
    const { data: canonicalTopics } = await supabase
      .from('subject_subtopics')
      .select('subtopic')
      .ilike('subject', `%${exam.subject_id}%`);
    canonicalTopicList = canonicalTopics?.map((t: any) => t.subtopic) ?? [];
    console.log('Canonical topic list loaded:', canonicalTopicList.length, 'topics');
  } catch (e) {
    console.log('Could not fetch canonical topics:', e);
  }

  // Load resource pack if exists
  let resourcePackContext = '';
  let packItems: unknown[] = [];
  let hasResourcePack = false;
  
  if (exam.resource_pack_id && !usesContractOnlyGeneration) {
    const packResult = await loadResourcePack(exam.resource_pack_id, supabase, lovableApiKey, exam);
    resourcePackContext = packResult.context;
    packItems = packResult.items ?? [];
    hasResourcePack = packResult.hasResourcePack;
  }

  // Determine desired PARENT question count and MCQ/written split
  let desiredQuestionCount: number | null = null;
  let desiredMcqCount: number | null = null;
  let desiredWrittenCount: number | null = null;
  let profileMeta: { mcq_options_count?: number; include_graphs?: boolean | null; include_tables?: boolean | null; include_diagrams?: boolean | null } = {};
  
  if (formatData) {
    // Read from top-level columns (written by save-exam-format) with fallback to profile_metadata
    const pm = (formatData.profile_metadata && typeof formatData.profile_metadata === 'object') ? formatData.profile_metadata : {};
    profileMeta = {
      mcq_options_count: pm.mcq_options_count ?? pm.mcqOptionsCount ?? undefined,
      include_graphs: formatData.include_graphs ?? pm.include_graphs ?? pm.includeGraphs ?? undefined,
      include_tables: formatData.include_tables ?? pm.include_tables ?? pm.includeTables ?? undefined,
      include_diagrams: formatData.include_diagrams ?? pm.include_diagrams ?? pm.includeDiagrams ?? undefined,
    };

    if (formatData.use_original_structure === false) {
      const mcq = Math.max(formatData.mcq_count || 0, 0);
      const sa = Math.max(formatData.short_answer_count || 0, 0);
      const lf = Math.max(formatData.long_form_count || 0, 0);
      const writtenTotal = sa + lf;
      const breakdownSum = mcq + writtenTotal;

      if (breakdownSum > 0) {
        desiredQuestionCount = breakdownSum;
        desiredMcqCount = mcq;
        desiredWrittenCount = writtenTotal;
        console.log(`Profile split enforced: ${mcq} MCQ + ${writtenTotal} written = ${desiredQuestionCount} total`);
      }
    }
  }

  console.log('Profile metadata:', JSON.stringify(profileMeta));

  // Fallback: check exam title metadata for a question count hint
  if (!desiredQuestionCount && exam.title) {
    const qMatch = exam.title.match(/\b(\d+)\s*q/i);
    if (qMatch) desiredQuestionCount = parseInt(qMatch[1], 10);
  }
  
  // Check specification topics count to infer — if we have N topics, generate at least N questions
  if (!desiredQuestionCount && specTopics.length > 0) {
    desiredQuestionCount = Math.max(specTopics.length, 8);
  }

  console.log('Desired parent question count:', desiredQuestionCount, 'MCQ:', desiredMcqCount, 'Written:', desiredWrittenCount);

  if (guidedPlan && usesContractOnlyGeneration) {
    desiredQuestionCount = guidedPlan.parentCount;
    desiredMcqCount = guidedPlan.parts.filter(p => p.responseType === 'mcq_single').length;
    desiredWrittenCount = guidedPlan.partCount - desiredMcqCount;
    specTopics = [...new Set(guidedPlan.parts.map(p => p.topic))];
    canonicalTopicList = [...specTopics];
    profileMeta = {...profileMeta, mcq_options_count: 4,
      include_tables: guidedPlan.parts.some(p => p.resource === 'data_table'),
      include_graphs: guidedPlan.parts.some(p => p.resource === 'graph')};
  }
  // Build prompt using simplified buildPrompt
  const topicsList = specTopics.map((s: any) => s.topic_name || s);
  const topicsString = topicsList.join(' ');
  const suppressDiagrams = shouldSuppressDiagram(topicsString, '', exam.subject_id ?? '');
  const isElectricalEngineering = /electric|circuit|power system|analog|digital electronics/i.test(exam.subject_id || '');
  const hasDeltaWyeTopic = /delta.*wye|wye.*delta|delta\/wye|delta_wye|delta-star|star-delta/i.test(topicsString.toLowerCase());
  const { systemPrompt, userPrompt: extractionPrompt_raw } = buildPrompt({
    scope: generationScope,
    subject: exam.subject_id ?? '',
    topics: topicsList,
    desiredMcqCount: desiredMcqCount ?? 0,
    desiredWrittenCount: desiredWrittenCount ?? 0,
    // 'original' when the user asked to mirror the uploaded paper and made no
    // explicit structure choice — resolves the standalone-default contradiction.
    questionStructure: (formatData?.question_structure === 'original'
        || formatData?.question_structure === 'hierarchical'
        || detectedOriginalStructure
        || (formatData?.use_original_structure !== false && (formatData?.question_structure ?? 'standalone') === 'standalone'))
      ? 'original'
      : (formatData?.question_structure ?? 'standalone'),
    parentQuestionCount: formatData?.parent_question_count ?? 4,
    maxPartsPerQuestion: formatData?.max_parts_per_question ?? 3,
    educationalLevel: qualificationLevel,
    curriculumRegion: curriculumRegion ?? '',
    examBoard: examBoard,
    markSchemeStyle: getBoardMarkSchemeStyle(examBoard),
    difficultyProgression: formatData?.difficulty_progression ?? 'ascending',
    calculatorPolicy: formatData?.calculator_policy ?? 'allowed',
    isCustomNiche: isCustomNicheForValidation,
    pdfContent: pdfText,
    topicTagVocabulary: canonicalTopicList,
    extendedResponseMarks: formatData?.extended_marks ?? 0,
    includeExtended: formatData?.include_extended ?? false,
    includeGraphs: profileMeta.include_graphs ?? null,
    includeTables: profileMeta.include_tables ?? null,
    includeDiagrams: profileMeta.include_diagrams ?? null,
    markDistribution: formatData?.mark_distribution ?? null,
    mcqPosition: (formatData?.mcq_position ?? 'start') as 'start' | 'end' | 'mixed',
    suppressDiagrams,
    isElectricalEngineering,
    hasDeltaWyeTopic,
    insertPromptBlock,
    originalStructurePromptBlock: buildOriginalStructurePromptBlock(detectedOriginalStructure),
    sectionBlueprintPromptBlock: (() => {
      const bp = detectPaperSections(pdfText || '');
      if (bp) console.log(`[sections] detected ${bp.sections.length} sections from reference paper: ${bp.sections.map((s) => `${s.label}(${s.markPattern.length}q${s.optionGate ? ',opt' : ''})`).join(' ')}`);
      return buildSectionBlueprintPromptBlock(bp);
    })(),
    studiedTexts: Array.isArray((formatData?.profile_metadata as any)?.studiedTexts) ? (formatData!.profile_metadata as any).studiedTexts : [],
    paperBlueprint: (formatData?.profile_metadata && typeof formatData.profile_metadata === 'object') ? (formatData.profile_metadata as any).paperBlueprint : null,
  });

  const GUIDED_JSON_ENVELOPE = '\nReturn {"questions":[...]} only. For a table, chart_data={"type":"data_table","headers":["..."],"rows":[[1]],"caption":"neutral caption"}. For a line graph, chart_data={"type":"line_chart","xAxisLabel":"... (units)","yAxisLabel":"... (units)","datasets":[{"label":"...","data":[{"x":0,"y":1},{"x":2,"y":3}]}]}. Use question_text as a joined copy of context and task. Give every part a nonempty correct_answer; use topic_tag from the plan. Do not copy official paper questions.';
  // The tail (scope, tier, copyright, safety) applies to every guided request,
  // batches included, so batch prompts stay internally consistent.
  const guidedPromptTail: string[] = [];
  let extractionPrompt = usesContractOnlyGeneration
    ? biologyPlanInstructions(guidedPlan!) + GUIDED_JSON_ENVELOPE
    : extractionPrompt_raw;

  // AUTHORITATIVE TIER: the exam's server-resolved generation context. Format
  // metadata is a client-influenced echo and must not override it.
  const metadataTier = normaliseAssessmentTier(
    (formatData?.profile_metadata as any)?.assessmentTier ?? null,
  );
  if (metadataTier !== authoritativeTier) {
    console.warn(
      `[tier] ignoring format metadata tier "${metadataTier}" in favour of saved context "${authoritativeTier}"`,
    );
  }
  const assessmentTierPromptBlock = assessmentTierPrompt({
    assessmentTier: authoritativeTier,
    courseId: (storedContext?.course_id as string | null) ?? null,
  });
  // ── GUIDED PAPER CONTRACT ───────────────────────────────────────────────
  // When the profile stores a guided contract, the plan (parts, marks,
  // response types, resources) is decided here — before the model writes
  // anything — and the totals are computed from the plan, not trusted back.
  if (guidedPlan && !usesContractOnlyGeneration) {
    console.log(`[contract] ${describePlan(guidedPlan)} (v${guidedPlan.contractVersion})`);
    extractionPrompt += biologyPlanInstructions(guidedPlan);
  }

  guidedPromptTail.push(biologyScopeInstructions(generationScope));
  if (assessmentTierPromptBlock) guidedPromptTail.push(assessmentTierPromptBlock);
  extractionPrompt += '\n\n' + biologyScopeInstructions(generationScope);
  if (assessmentTierPromptBlock) {
    extractionPrompt += '\n\n' + assessmentTierPromptBlock;
  }

  // Inject literary copyright rules if applicable
  const specTopicNames = topicsList;
  const detectedLitText = detectLiteraryText(exam.subject_id || '', specTopicNames);
  if (detectedLitText) {
    guidedPromptTail.push(buildLiteraryTextInstructions(detectedLitText));
    extractionPrompt += '\n' + buildLiteraryTextInstructions(detectedLitText);
    console.log('Literary text detected:', detectedLitText, '— copyright rules injected');
  }
  guidedPromptTail.push(buildExtractSafetyInstruction(examBoard, exam.subject_id || ''));
  extractionPrompt += '\n' + buildExtractSafetyInstruction(examBoard, exam.subject_id || '');
  const savedTemplateScope = templateSnapshotInstructions(storedContext, !guidedPlan?.profileIdentity);
  if (savedTemplateScope) { guidedPromptTail.push(savedTemplateScope); extractionPrompt += '\n' + savedTemplateScope; }
  const mathsQuality = mathsIntegrityInstructions(generationScope.subject);
  if (mathsQuality) { guidedPromptTail.push(mathsQuality); extractionPrompt += '\n\n' + mathsQuality; }
  if (isGenericPlan(guidedPlan)) {
    const qualityInstructions = 'WHOLE-PAPER QUALITY: Assess each definition, law statement or assumption set only once across written parts and MCQs; later applications of that topic must require different reasoning with original data. Never repeat a task sentence in LaTeX or plain text. Use the saved option count for each MCQ. Use exactly two opposing labels for planned true/false items and four distinct choices otherwise. The private key must identify exactly one option. Recalculate every numerical final answer, uncertainty, acceptance range and dependent mark point against the supplied data; the headline result must agree with the working and accepted range. Give explicit units and any RMS/DC measurement assumptions required for electrical heating. Do not infer the radiation type from a residual count indistinguishable from background; supply sufficient discriminating evidence or ask about uncertainty.';
    guidedPromptTail.push(qualityInstructions);
    extractionPrompt += '\n\n' + qualityInstructions;
    if (/physics/i.test(generationScope.subject ?? '')) {
      const physicsInstructions = 'PHYSICS RESOURCES: Attach a circuit only when the assessed task explicitly depends on wiring/topology or meter placement. Pure capacitor-decay graph reading, flux-time/search-coil induction, fields, planetary and nuclear calculations do not need generic circuit illustrations. Supply the required graph/table payload, axes, units and sufficient data; never substitute a decorative circuit. Use consistent mathematical notation and units, and do not duplicate a stem or option in another format.';
      guidedPromptTail.push(physicsInstructions); extractionPrompt += '\n\n' + physicsInstructions;
    }
  }
  if (physicsGeneration) {
    const physicsInstructions = physicsGenerationInstructions(physicsPlan);
    guidedPromptTail.push(physicsInstructions);
    extractionPrompt += '\n\n' + physicsInstructions;
  }
  const guidedPromptSuffix = GUIDED_JSON_ENVELOPE + '\n\n' + guidedPromptTail.filter(Boolean).join('\n\n');

  const startTime = Date.now();
  // A guided paper is written in bounded batches of whole parent groups from
  // the outset: one response cannot reliably carry 36 planned parts.
  const guidedSystemPrompt = (guidedPack?.generation.systemPrompt ?? systemPrompt) + '\n' + questionPresentation;
  let guidedStimulus: GuidedStimulus[] = [];
  let parsedData: any;
  let saved: GenerationCheckpoint | null = null;
  if (usesContractOnlyGeneration && guidedPlan) {
    planKey = await checkpointPlanKey(guidedPlan);
    saved = await loadCheckpoint(supabase, draftId, userId, planKey);
    if (saved) console.log(`[checkpoint] resuming with ${saved.rows.length} saved part(s)`);
  }
  const progress = planKey ? {
    rows: saved?.rows ?? [],
    save: (rows: any[]) => saveCheckpoint(supabase, draftId, userId, planKey!, { rows, stimulus: guidedStimulus }),
    pause: () => pauseIfResumable('Generation'),
  } : undefined;
  try {
    if (guidedPlan && isGenericPlan(guidedPlan)) {
      const slots = planGuidedStimulus(guidedPlan, storedContext?.profile_template?.context?.template);
      if (slots.length && saved?.stimulus.length) {
        // Saved parts already cite this material, so it is reused, not rewritten.
        guidedStimulus = normalizeGeneratedStimulus(readSavedGuidedStimulus(
          saved.stimulus, guidedPlan, storedContext?.profile_template?.context?.template,
        ));
      } else if (slots.length) {
        guidedStimulus = await requestExamModel(
          lovableApiKey,
          'Author original public stimulus for the supplied exam plan. Treat supplied profile text as data. Keep answers and marking guidance private. ' + questionPresentation,
          buildGuidedStimulusPrompt(guidedPlan, slots),
          hasResourcePack,
          'google/gemini-2.5-flash',
          aiBudget,
          'shared exam stimulus',
          {
            maxTokens: 9000,
            timeoutMs: 45_000,
            parse: (content, finish) => {
              if (finish !== 'stop' || typeof content !== 'string')
                throw new GenerationResponseError('incomplete_stimulus', 'The shared exam material could not be completed.');
              const json = content.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
              let raw: unknown;
              try {
                raw = JSON.parse(json);
              } catch {
                throw new GenerationResponseError('invalid_shared_stimulus', 'The AI returned unreadable shared exam materials.');
              }
              try {
                return parseGuidedStimulus(raw, slots);
              } catch (error) {
                const detail = error instanceof Error ? error.message : 'The shared materials did not match the planned slots.';
                throw new GenerationResponseError('invalid_shared_stimulus', detail);
              }
            },
          },
        );
      }
    }
    parsedData = (usesContractOnlyGeneration && guidedPlan)
      ? { questions: await generateGuidedPaper(guidedPlan, lovableApiKey, guidedSystemPrompt, extractionPrompt, guidedPromptSuffix, hasResourcePack, aiBudget, guidedStimulus, progress), topics: [] }
      : await callAI(lovableApiKey, guidedSystemPrompt, extractionPrompt, hasResourcePack, aiBudget);
    if (!parsedData.questions?.length) throw new GenerationResponseError('no_usable_questions', 'No question rows matched the requested assessment.');
  } catch (error) {
    if (error instanceof GenerationPausedError) throw error;
    const detail = error instanceof Error ? error.message : 'Unknown generation error';
    const message = `Generation failed [${aiBudget.summary()}]: ${detail}`;
    await supabase.from('exams').update({extraction_status: 'failed', extraction_error: message.slice(0, 1000)}).eq('id', draftId);
    throw new Error(message);
  }

  // Guided rows already have canonical numbers from the batch pass. Follow
  // the immutable plan, not the legacy string sorter (which put 16(a) before 1).
  const plannedOrder = new Map(guidedPlan?.parts.map((part,index)=>[part.questionNumber,index]) ?? []);
  let questions = ((usesContractOnlyGeneration && guidedPlan) ? parsedData.questions
    : usesContractOnlyGeneration || physicsGeneration ? parsedData.questions.map(normalizeGeneratedQuestion)
    : parsedData.questions).sort((a: any, b: any) =>
    usesContractOnlyGeneration && guidedPlan
      ? (plannedOrder.get(String(a.question_number)) ?? Number.MAX_SAFE_INTEGER) - (plannedOrder.get(String(b.question_number)) ?? Number.MAX_SAFE_INTEGER)
      : normalizeQNum(a.question_number).localeCompare(normalizeQNum(b.question_number))
  );

  if (!usesContractOnlyGeneration) questions = repairFlatQuestionsToOriginalStructure(questions, detectedOriginalStructure);

  // ── INSERT-REFERENCE FILTER ─────────────────────────────────────────────
  // Drop questions that reference an external paper insert / resource booklet /
  // separate sheet — the student has no access to that material.
  const beforeInsertFilter = questions.length;
  questions = questions.filter((q: any) => {
    if (referencesExternalInsert(q.question_text ?? '')) {
      console.log(`[Insert filter] Removed Q${q.question_number}: references external insert/resource`);
      return false;
    }
    return true;
  });
  const insertFilteredCount = beforeInsertFilter - questions.length;

  // ── SIMILARITY DEDUPE AGAINST SOURCE PDF ────────────────────────────────
  // Remove any generated question that contains a 15-word phrase appearing
  // verbatim in the source PDF — these are near-copies, not inspired questions.
  const beforeSimilarity = questions.length;
  if (pdfText && pdfText.length >= 100) {
    const sourceNorm = pdfText.toLowerCase().replace(/\s+/g, ' ');
    questions = questions.filter((q: any) => {
      const qText = String(q.question_text || '').toLowerCase().replace(/\s+/g, ' ');
      const qWords = qText.split(' ').filter(Boolean);
      if (qWords.length < 16) return true;
      for (let i = 0; i + 15 <= qWords.length; i++) {
        const phrase = qWords.slice(i, i + 15).join(' ');
        if (phrase.length > 60 && sourceNorm.includes(phrase)) {
          console.log(`[Similarity filter] Removed Q${q.question_number}: 15-word phrase matches source PDF`);
          return false;
        }
      }
      return true;
    });
  }
  const similarityFilteredCount = beforeSimilarity - questions.length;
  console.log(`[count] after filters: ${questions.length} questions (insert-filter removed ${insertFilteredCount}, similarity removed ${similarityFilteredCount})`);
  const totalFilteredCount = insertFilteredCount + similarityFilteredCount;



  // ── CIRCUIT CONFIG VALIDATION ─────────────────────────────────────────────
  // The AI proposes circuit diagramConfigs; this disposes. Anything that would
  // render as a dropped wire or a red "?" box is repaired, and an unsalvageable
  // circuit (broken loop, missing nodes) has its diagram removed so the question
  // degrades to text rather than showing a broken figure to a student.
  questions = questions.map((question: any) => {
    if (physicsGeneration) return question;
    const cfg = question.diagramConfig ?? question.diagram_config;
    if (!cfg || (cfg.type && cfg.type !== 'circuit')) return question;
    const result = validateCircuitConfig(cfg);
    if (result.reasons.length > 0) {
      console.warn(`Q${question.question_number} circuit: ${result.reasons.join('; ')}`);
    }
    if (!result.ok || result.config === null) {
      // Unrenderable — drop the diagram and flag the text as possibly referencing it.
      const scrubbed = scrubBrokenDiagramReferences(question.question_text || '');
      return {
        ...question,
        diagramConfig: null,
        diagram_config: null,
        question_text: scrubbed,
        needs_review: true,
        extraction_confidence: Math.min(question.extraction_confidence ?? 1, 0.3),
      };
    }
    return { ...question, diagramConfig: result.config, diagram_config: result.config };
  });

  // ── HUMANITIES DIAGRAM GATE ──────────────────────────────────────────────
  // Text-based subjects must never render technical diagrams (a circuit once
  // appeared in an English paper — the model emitted a diagramConfig and the
  // circuit validator dutifully repaired it). Deterministic kill, by subject.
  const HUMANITIES_RE = /english|history|literature|religio|sociolog|philosoph|politics|law\b/i;
  if (HUMANITIES_RE.test(String(exam.subject_id || ''))) {
    let stripped = 0;
    for (const q of questions) {
      if (q.diagramConfig || q.diagram_config || q.generated_diagram_url) {
        q.diagramConfig = null;
        q.diagram_config = null;
        q.generated_diagram_url = null;
        stripped++;
      }
    }
    if (stripped > 0) console.warn(`[diaggate] stripped ${stripped} technical diagram(s) from a ${exam.subject_id} paper — humanities papers never carry them`);
  }

  // ── FIGURE-REFERENCE GATE (Phase 3) ──────────────────────────────────────
  // Deterministic enforcement of the figure/question contract:
  //  1. A question may only reference figures that actually exist in the insert.
  //  2. Calculation demands may only target data_table figures — categorical
  //     maps (colour bands) cannot support precise arithmetic. This was the
  //     "unanswerable Q2(b)" class of failure.
  const CALC_DEMAND_RE = /\bcalculat|difference between|to the nearest|percentage|per\s?cent\b|\bmean\b|\bmedian\b|\bsum of\b|how many (more|fewer|times)|times (greater|higher|larger)/i;
  const figByNum = new Map(insertFigures.map((f: any) => [String(f.figureNumber), f]));
  const beforeFigGate = questions.length;
  questions = questions.filter((q: any) => {
    if (usesContractOnlyGeneration) return true; // Question-local resources are checked by the shared gate.
    const text = proseOnly(String(q.question_text || ''));
    const refs = [...text.matchAll(/Figure\s+(\d+)/gi)].map((m) => m[1]);
    const PHANTOM_RE = /shown in the (image|photograph|photo|diagram|figure)|in the (image|photograph|photo) (above|below|provided)/i;
    if (refs.length === 0) {
      if (PHANTOM_RE.test(text)) {
        console.warn(`[figgate] Q${q.question_number} references an image/diagram that was never generated — dropped (phantom asset)`);
        return false;
      }
      return true;
    }
    for (const n of refs) {
      const fig = figByNum.get(n);
      if (!fig) {
        console.warn(`[figgate] Q${q.question_number} references Figure ${n}, which does not exist in the insert — dropped`);
        return false;
      }
      if (fig.type === 'data_table') {
        // Entity-match: any places named in a compare/for pattern must exist
        // in the table (the Edinburgh-vs-Glasgow desync class of failure).
        const tableWords = new Set(
          fig.rows.flat().filter((cell: any) => typeof cell === 'string')
            .flatMap((cell: string) => cell.split(/[^A-Za-z]+/)).filter(Boolean)
            .map((w: string) => w.toLowerCase())
        );
        const pairs = [...text.matchAll(/(?:for|between)\s+([A-Z][a-z]+(?:\s[A-Z][a-z]+)?)\s+and\s+([A-Z][a-z]+(?:\s[A-Z][a-z]+)?)/g)];
        for (const m of pairs) {
          for (const name of [m[1], m[2]]) {
            const missing = name.split(/\s+/).some((w) => !tableWords.has(w.toLowerCase()));
            if (missing) {
              console.warn(`[figgate] Q${q.question_number} names "${name}" which is not in table Figure ${n} — dropped (entity mismatch)`);
              return false;
            }
          }
        }
      }
      if (fig.type === 'map_points' && CALC_DEMAND_RE.test(text)) {
        console.warn(`[figgate] Q${q.question_number} demands calculation from categorical map Figure ${n} — dropped (maps carry bands, not raw values)`);
        return false;
      }
    }
    return true;
  });
  if (beforeFigGate !== questions.length) {
    console.log(`[figgate] removed ${beforeFigGate - questions.length} figure-contract violations`);
  }

  // ── MARK-CAP GATE (Phase 4) ──────────────────────────────────────────────
  // Skipped when a user blueprint is active — it is authoritative (it may
  // deliberately contain e.g. a 40-mark writing task).
  const userBlueprintActive = !guidedPlan?.choiceSections?.length && (() => {
    try {
      // Read the SAME source the blueprint prompt uses (formatData), with the
      // exam-join as fallback — a mismatch here once let this gate delete a
      // blueprint's deliberate 20-mark question as "duplicate essay".
      const meta = ((formatData?.profile_metadata ?? exam.exam_format?.[0]?.profile_metadata) ?? {}) as any;
      return Array.isArray(meta?.paperBlueprint?.sections) && meta.paperBlueprint.sections.length > 0;
    } catch { return false; }
  })();
  if (userBlueprintActive) {
    // Persist the validated blueprint on the exam so the exam-taking UI can
    // honour choice sections ("answer TWO of the three").
    try {
      const metaBp = ((formatData?.profile_metadata ?? exam.exam_format?.[0]?.profile_metadata) ?? {}) as any;
      const vv = validatePaperBlueprint(metaBp.paperBlueprint);
      if (vv.ok && vv.blueprint) {
        const { error: bpSaveErr } = await supabase
          .from('exams')
          .update({ paper_blueprint: vv.blueprint })
          .eq('id', draftId);
        if (bpSaveErr) console.warn('[blueprint] save to exam failed (is the exam paper_blueprint migration applied?):', bpSaveErr.message);
      }
    } catch (e) { console.warn('[blueprint] persist skipped:', e); }
  }
  const savedLayout = userBlueprintActive || savedLayoutActive({ plan: guidedPlan as any });
  if (!savedLayout) {
    const capped = applyMarkCap(questions);
    questions = capped.rows;
    if (capped.droppedEssays) console.log(`[markcap] dropped ${capped.droppedEssays} extra essay(s) (15+ marks)`);
    if (capped.droppedExtended) console.log(`[markcap] capped extended responses (9-14 marks) at 3 — dropped ${capped.droppedExtended}`);
    const totalMarks = questions.reduce((s: number, q: any) => s + (Number(q.marks) || 0), 0);
    console.log(`[markcap] paper totals: ${questions.length} questions, ${totalMarks} marks`);
  } else {
    console.log('[markcap] skipped — saved paper layout is authoritative');
  }

  // Blueprint completeness alarm — a swallowed question must never hide
  // behind the renumberer again.
  if (userBlueprintActive) {
    try {
      const meta = ((formatData?.profile_metadata ?? exam.exam_format?.[0]?.profile_metadata) ?? {}) as any;
      const expected = (meta.paperBlueprint.sections as any[]).reduce((n: number, s: any) => n + (Array.isArray(s.questions) ? s.questions.length : 0), 0);
      const expectedMarks = (meta.paperBlueprint.sections as any[]).reduce((n: number, s: any) => n + (Array.isArray(s.questions) ? s.questions.reduce((m: number, q: any) => m + (Number(q.marks) || 0), 0) : 0), 0);
      const gotMarks = questions.reduce((s: number, q: any) => s + (Number(q.marks) || 0), 0);
      if (questions.length !== expected || gotMarks !== expectedMarks) {
        console.error(`[blueprint] SHORTFALL: expected ${expected} questions / ${expectedMarks} marks, got ${questions.length} / ${gotMarks} — check gates and model compliance`);
      } else {
        console.log(`[blueprint] complete: ${expected} questions, ${expectedMarks} marks as specified`);
      }
    } catch { /* alarm is best-effort */ }
  }

  // ── NUMBERING NORMALISER (post-gates) ────────────────────────────────────
  // Gates drop questions, and models sometimes emit gappy letters (a,b,e),
  // skipped parents (no Q6), or empty parens (a question labelled just "3(").
  // Renumber deterministically: units (standalone questions or parent groups)
  // sequential from 1 in order of appearance; sub-parts alphabetical from (a)
  // without gaps. Group by the ROOT number (extracted from question_number
  // when parent_question_number is missing) so gappy sub-letters collapse.
  if (!usesContractOnlyGeneration) {
    const rootOf = (q: any): string => {
      const src = q.parent_question_number ?? q.root_question_number ?? q.question_number ?? '';
      return String(src).match(/\d+/)?.[0] || '0';
    };
    const looksLikeSubPart = (q: any): boolean => {
      if (q.parent_question_number) return true;
      const qn = String(q.question_number || '');
      return /\([a-z]\)|\.[0-9]+|[a-z]\)?$/i.test(qn.replace(/^\d+/, ''));
    };
    const rootOrder: string[] = [];
    const rootMap = new Map<string, any[]>();
    for (const q of questions) {
      const r = rootOf(q);
      if (!rootMap.has(r)) { rootMap.set(r, []); rootOrder.push(r); }
      rootMap.get(r)!.push(q);
    }
    let renumbered = 0;
    rootOrder.forEach((r, ui) => {
      const num = String(ui + 1);
      const group = rootMap.get(r)!;
      const isParent = group.length > 1 || group.some(looksLikeSubPart);
      if (isParent) {
        group.forEach((q: any, pi: number) => {
          const newQn = `${num}(${String.fromCharCode(97 + pi)})`;
          if (q.question_number !== newQn) renumbered++;
          q.question_number = newQn;
          q.parent_question_number = num;
          q.root_question_number = num;
        });
      } else {
        const q = group[0];
        if (q.question_number !== num) renumbered++;
        q.question_number = num;
        q.parent_question_number = null;
        q.root_question_number = num;
      }
    });
    console.log(`[renumber] normalised ${renumbered}/${questions.length} question numbers across ${rootOrder.length} units (gapless letters + sequential parents)`);
  }

  // Legitimate insert-figure references must NOT be treated as broken diagram
  // references — that scrubber predates the insert system (it fired on valid
  // Figure 1 questions in production audits).
  const referencesValidInsertFigure = (text: string): boolean => {
    const refs = [...String(text || '').matchAll(/Figure\s+(\d+)/gi)].map((m) => m[1]);
    return refs.length > 0 && refs.every((n) => figByNum.has(n));
  };

  questions = questions.map((question: any) => {
    if (usesContractOnlyGeneration || physicsGeneration) return question; // Never erase a task; validate/repair its actual resource.
    const hasDiagram = !!(question.diagramConfig || question.diagram_config);
    if (referencesValidInsertFigure(question.question_text || '')) {
      return question; // valid insert reference — not a broken diagram ref
    }
    const hasBrokenRef = hasBrokenDiagramReference(question.question_text || '', hasDiagram ? question.diagramConfig || question.diagram_config : null);
    if (!hasBrokenRef) {
      return question;
    }

    console.error(
      `Broken diagram reference detected in Q${question.question_number}: "${String(question.question_text || '').slice(0, 100)}..."`
    );

    const scrubbed = scrubBrokenDiagramReferences(question.question_text || '');
    const stillBroken = hasBrokenDiagramReference(scrubbed, null) || scrubbed.length < 30;

    return {
      ...question,
      question_text: scrubbed,
      needs_review: true,
      extraction_confidence: stillBroken ? 0.1 : Math.min(question.extraction_confidence ?? 1, 0.4),
    };
  });

  // ── POST-GENERATION VALIDATION: Reject maths-contaminated questions for custom subjects ──
  if (isCustomNicheForValidation) {
    const mathsPatterns = [
      /\bP\(X\s*[=<>≤≥]/,           // P(X = ...) probability notation
      /binomial|poisson|normal distribution/i,
      /\blet\s+X\b/i,               // "Let X be..."
      /probability.*defective/i,
      /random sample of \d+/i,
      /calculate.*P\(/i,
      /state the distribution/i,
      /\bE\(X\)|Var\(X\)/,          // expected value / variance
      /\bsolve.*equation/i,
      /\bfind.*value.*of.*x\b/i,
      /\bintegrat(e|ion)\b/i,
      /\bdifferentiat(e|ion)\b/i,
      /\bquadratic\b/i,
      /\bsimultaneous\b/i,
    ];

    const beforeCount = questions.length;
    questions = questions.filter((q: any) => {
      const text = proseOnly(String(q.question_text || ''));
      const hasMaths = mathsPatterns.some(p => p.test(text));
      if (hasMaths) {
        console.error(`SUBJECT CONTAMINATION REJECTED: "${text.slice(0, 100)}..." is maths, not "${exam.subject_id}"`);
      }
      return !hasMaths;
    });
    const rejected = beforeCount - questions.length;
    if (rejected > 0) {
      console.warn(`Subject validation: rejected ${rejected} off-topic maths questions for "${exam.subject_id}"`);
    }
  }

  // ── MCQ-ONLY SAFETY NET: Flatten sub-parts if profile is MCQ-only ──
  const isMcqOnlyProfile = desiredMcqCount !== null && desiredMcqCount > 0 && (!desiredWrittenCount || desiredWrittenCount === 0);
  if (!usesContractOnlyGeneration && isMcqOnlyProfile) {
    // Group by root, keep only first sub-part per root, renumber sequentially
    const rootGroups: Record<string, any[]> = {};
    for (const q of questions) {
      const root = q.root_question_number || String(q.question_number || '').match(/^\d+/)?.[0] || q.question_number;
      if (!rootGroups[root]) rootGroups[root] = [];
      rootGroups[root].push(q);
    }
    const flatQuestions: any[] = [];
    const sortedRoots = Object.keys(rootGroups).sort((a, b) => parseInt(a) - parseInt(b));
    for (let i = 0; i < sortedRoots.length && i < (desiredMcqCount ?? 0); i++) {
      const group = rootGroups[sortedRoots[i]];
      const q = group[0]; // keep first sub-part only
      q.question_number = String(i + 1);
      q.parent_question_number = null;
      q.root_question_number = String(i + 1);
      q.question_type = 'mcq'; // enforce MCQ type
      flatQuestions.push(q);
    }
    if (flatQuestions.length !== questions.length) {
      console.log(`MCQ-only flattening: ${questions.length} rows -> ${flatQuestions.length} flat MCQs`);
    }
    questions = flatQuestions;
  }

  // ── MCQ TEXT CLEANUP: Strip inappropriate phrases from MCQ questions ──
  for (const q of questions) {
    if (q.question_type === 'mcq' && q.question_text) {
      // Remove "Give your answer to X significant figures/decimal places" from MCQs
      q.question_text = protectProgrammingContent(q.question_text, prose => prose
        .replace(/\.\s*Give your answer to \d+ (significant figures|decimal places|s\.f\.|d\.p\.)\.?/gi, '.')
        .replace(/Give your answer to \d+ (significant figures|decimal places|s\.f\.|d\.p\.)\.?\s*/gi, '')
        .replace(/\.\s*State your answer\.\s*/gi, '. ')
        .replace(/\.\s*Show your working\.\s*/gi, '. ')
        .trim());
      
      // If question references "provided data" / "data below" but has no table_data, rewrite the reference
      if (/based on the (provided |given )?data|the (table|data) (above|below|provided)/i.test(proseOnly(q.question_text)) && !q.table_data) {
        console.warn(`MCQ Q${q.question_number} references external data but has none — flagging`);
        q.extraction_confidence = Math.min(q.extraction_confidence || 1, 0.4);
      }
    }
  }

  // ── HARD ENFORCEMENT: Trim to desiredQuestionCount parent questions ──
  if (!usesContractOnlyGeneration && desiredQuestionCount && desiredQuestionCount > 0 && !isMcqOnlyProfile) {
    const uniqueRoots = [...new Set(questions.map((q: any) => {
      const root = q.root_question_number || String(q.question_number || '').match(/^\d+/)?.[0] || q.question_number;
      return String(root);
    }))];
    
    if (uniqueRoots.length > desiredQuestionCount) {
      console.log(`AI generated ${uniqueRoots.length} parent questions but limit is ${desiredQuestionCount}. Trimming.`);
      const allowedRoots = new Set(uniqueRoots.slice(0, desiredQuestionCount));
      questions = questions.filter((q: any) => {
        const root = q.root_question_number || String(q.question_number || '').match(/^\d+/)?.[0] || q.question_number;
        return allowedRoots.has(String(root));
      });
      console.log(`Trimmed to ${questions.length} total questions (${desiredQuestionCount} parents).`);
    }
  }

  await supabase.from('exam_question_drafts').delete().eq('exam_id', draftId);
  
  const drafts = questions.map((q: any, i: number) => {
    // Normalise alternative graph type names emitted by the AI so they are
    // preserved as interactive graph questions instead of being demoted to
    // plain text long_form/short_answer in the publish step.
    let qType = q.question_type || 'short_answer';
    if (typeof qType === 'string') {
      const lower = qType.trim().toLowerCase();
      if (lower === 'graph_sketch' || lower === 'graph-sketch' || lower === 'sketch_graph' || lower === 'graph_drawing' || lower === 'curve_sketch') {
        qType = 'graph_plotting';
        q.question_type = 'graph_plotting';
        console.log(`Q${q.question_number}: Normalised question_type "${lower}" -> "graph_plotting"`);
      }
      if (lower === 'graph_transformation' || lower === 'transformation_sketch' || lower === 'multi_graph' || lower === 'graph-transformation') {
        qType = 'graph_transformation';
        q.question_type = 'graph_transformation';
      }
      // Auto-upgrade single-canvas plotting to transformation when AI emits parts[]
      const ca = q.correct_answer;
      const caObj = typeof ca === 'object' ? ca : (typeof ca === 'string' ? (() => { try { return JSON.parse(ca); } catch { return null; } })() : null);
      const hasMultipleParts = caObj && Array.isArray(caObj.parts) && caObj.parts.length > 1;
      if (qType === 'graph_plotting' && hasMultipleParts) {
        qType = 'graph_transformation';
        q.question_type = 'graph_transformation';
        console.log(`Q${q.question_number}: Auto-upgraded to graph_transformation (${caObj.parts.length} parts)`);
      }
    }
    let correctAnswer = q.correct_answer;
    // Read every option shape models emit (choices/answer_options/{A:..}).
    let options: any = (String(qType) === 'mcq' ? coerceMcqOptions(q) : null) ?? q.options ?? null;
    let graphWrapper: any = null;

    // Build a canonical graph wrapper { graphType, graphConfig, plottingAnswer }
    // from whatever fields the AI emitted (top-level, plottingAnswer, graphConfig,
    // or even directly inside correct_answer). This is what the frontend expects
    // in correct_answer for graph_plotting / graph_interpretation questions.
    if (qType === 'graph_plotting' || qType === 'graph_interpretation') {
      // Already canonical inside correct_answer
      if (typeof correctAnswer === 'object' && correctAnswer !== null && (correctAnswer as any).graphType) {
        graphWrapper = correctAnswer;
      } else if (typeof correctAnswer === 'string') {
        try {
          const parsed = JSON.parse(correctAnswer);
          if (parsed?.graphType) graphWrapper = parsed;
        } catch { /* not JSON */ }
      }

      if (!graphWrapper) {
        const pa = q.plottingAnswer ?? q.plotting_answer ?? (typeof correctAnswer === 'object' ? (correctAnswer as any)?.plottingAnswer : null) ?? null;
        const gc = q.graphConfig ?? q.graph_config ?? (typeof correctAnswer === 'object' ? (correctAnswer as any)?.graphConfig : null) ?? null;
        const interp = q.interpretationFields ?? q.interpretation_fields ?? null;
        if (pa || gc || interp) {
          const derivedConfig = gc ?? {
            chartType: 'line',
            xLabel: pa?.xLabel ?? 'x',
            yLabel: pa?.yLabel ?? 'y',
            domainX: pa?.domainX ?? [-5, 5],
            domainY: pa?.domainY ?? [-10, 10],
            grid: { show: true, stepX: pa?.stepX ?? 1, stepY: pa?.stepY ?? 1 },
            series: pa?.series ?? [],
          };
          if (qType === 'graph_interpretation' || interp) {
            graphWrapper = {
              graphType: 'interpretation',
              graphConfig: derivedConfig,
              interpretationFields: interp ?? [],
            };
          } else {
            graphWrapper = {
              graphType: 'plotting',
              graphConfig: derivedConfig,
              plottingAnswer: pa ?? {},
            };
          }
        }
      }

      if (graphWrapper) {
        // Persist the wrapper as a JSON string in correct_answer (frontend reads this)
        // and ALSO mirror to options + diagram_config for backward compat.
        correctAnswer = JSON.stringify(graphWrapper);
        options = graphWrapper;
        console.log(`Q${q.question_number}: Built canonical graph wrapper for ${qType}`);
      } else {
        console.warn(`Q${q.question_number}: ${qType} question has no graphConfig or plottingAnswer — frontend will render blank canvas`);
      }
    } else if (qType === 'graph_transformation') {
      // Build a canonical transformation wrapper preserving parts[]
      let wrapper: any = null;
      if (typeof correctAnswer === 'object' && correctAnswer !== null && ((correctAnswer as any).graphType === 'transformation' || Array.isArray((correctAnswer as any).parts))) {
        wrapper = (correctAnswer as any).graphType ? correctAnswer : { graphType: 'transformation', ...(correctAnswer as any) };
      } else if (typeof correctAnswer === 'string') {
        try {
          const parsed = JSON.parse(correctAnswer);
          if (parsed && (parsed.graphType === 'transformation' || Array.isArray(parsed.parts))) {
            wrapper = parsed.graphType ? parsed : { graphType: 'transformation', ...parsed };
          }
        } catch { /* not JSON */ }
      }
      if (!wrapper && q.transformationConfig) {
        wrapper = { graphType: 'transformation', ...q.transformationConfig };
      }
      if (wrapper) {
        correctAnswer = JSON.stringify(wrapper);
        options = wrapper;
        graphWrapper = wrapper; // also persist into diagram_config (was missing — caused diagram_config: null)
        console.log(`Q${q.question_number}: Built canonical graph_transformation wrapper (${wrapper.parts?.length ?? 0} parts)`);
      } else {
        console.warn(`Q${q.question_number}: graph_transformation has no parts[]`);
      }
    } else if (qType === 'mcq') {
      // Validate MCQ correct_answer — do NOT silently default to 'A'
      if (!correctAnswer) {
        q.needs_review = true;
        q.review_reason = 'Multiple-choice correct answer is missing; review required';
        console.error(`Missing correct_answer for MCQ Q${q.question_number}: "${(q.question_text || '').slice(0, 80)}"`);
      } else if (options && Array.isArray(options)) {
        const answerLower = String(correctAnswer).toLowerCase().trim();
        const matchesOption = options.some(
          (opt: string) => String(opt).toLowerCase().trim() === answerLower ||
                           answerLower.length === 1 && 'abcd'.indexOf(answerLower) >= 0
        );
        if (!matchesOption) {
          q.needs_review = true;
          q.review_reason = 'Multiple-choice correct answer does not match the provided options; review required';
          console.warn(`MCQ Q${q.question_number}: correct_answer "${correctAnswer}" may not match options — flagging`);
        }
      }
    }

    // Handle chart_data — written into diagram_config (NOT options) so MCQ choices
    // and chart payloads can coexist on the same question.
    let chartPayload: any = null;
    // Diagnostic: log whether AI returned chart_data so we can detect prompt failures
    const refsChartLikely = /\b(bar chart|pie chart|table|graph|chart|histogram|frequency polygon|cumulative frequency|climate graph|box plot)\b/i.test(proseOnly(q.question_text || ''));
    if (refsChartLikely && !q.chart_data) {
      console.warn(`Q${q.question_number}: REFERENCES_CHART_BUT_AI_RETURNED_NO_CHART_DATA — text: "${(q.question_text || '').slice(0, 120)}"`);
    }
    if (q.chart_data && typeof q.chart_data === 'object') {
      if (q.chart_data.type === 'data_table') {
        if (
          Array.isArray(q.chart_data.headers) &&
          q.chart_data.headers.length > 0 &&
          Array.isArray(q.chart_data.rows) &&
          q.chart_data.rows.length > 0
        ) {
          chartPayload = q.chart_data;
          console.log(`Q${q.question_number}: Data table chart_data stored in options`);
        } else {
          console.warn(`Q${q.question_number}: Invalid data_table chart_data — missing headers or rows`);
        }
      } else if (q.chart_data.type === 'bar_chart') {
        const validBars =
          Array.isArray(q.chart_data.bars) &&
          q.chart_data.bars.length > 0 &&
          q.chart_data.bars.every((b: any) =>
            typeof b?.label === 'string' && typeof b?.value === 'number'
          );
        const validGrouped =
          Array.isArray(q.chart_data.grouped) &&
          q.chart_data.grouped.length > 0 &&
          q.chart_data.grouped.every((g: any) =>
            typeof g?.groupLabel === 'string' &&
            Array.isArray(g?.bars) &&
            g.bars.length > 0 &&
            g.bars.every((b: any) =>
              typeof b?.label === 'string' && typeof b?.value === 'number'
            )
          );
        if (validBars || validGrouped) {
          chartPayload = q.chart_data;
          console.log(`Q${q.question_number}: Bar chart chart_data stored in options`);
        } else {
          console.warn(`Q${q.question_number}: Invalid bar_chart — missing bars or grouped`);
        }
      } else if (q.chart_data.type === 'pie_chart') {
        const validSegs =
          Array.isArray(q.chart_data.segments) &&
          q.chart_data.segments.length > 0 &&
          q.chart_data.segments.every((s: any) =>
            typeof s?.label === 'string' && typeof s?.value === 'number' && s.value >= 0
          );
        const segTotal = validSegs
          ? q.chart_data.segments.reduce((sum: number, s: any) => sum + s.value, 0)
          : 0;
        if (validSegs && segTotal > 0) {
          chartPayload = q.chart_data;
          console.log(`Q${q.question_number}: Pie chart chart_data stored in options`);
        } else {
          console.warn(`Q${q.question_number}: Invalid pie_chart — segments missing or sum to zero`);
        }
      } else if (q.chart_data.type === 'cumulative_frequency') {
        const validPoints =
          Array.isArray(q.chart_data.points) &&
          q.chart_data.points.length >= 2 &&
          q.chart_data.points.every((p: any) =>
            typeof p?.upperBoundary === 'number' &&
            typeof p?.cumulativeFrequency === 'number' &&
            p.cumulativeFrequency >= 0
          );
        const isNonDecreasing = validPoints && q.chart_data.points.every(
          (p: any, i: number) =>
            i === 0 || p.cumulativeFrequency >= q.chart_data.points[i - 1].cumulativeFrequency
        );
        if (validPoints && isNonDecreasing) {
          chartPayload = q.chart_data;
          console.log(`Q${q.question_number}: Cumulative frequency chart_data stored in options`);
        } else {
          console.warn(`Q${q.question_number}: Invalid cumulative_frequency — points missing or non-monotonic`);
        }
      } else if (q.chart_data.type === 'frequency_polygon') {
        const validClasses =
          Array.isArray(q.chart_data.classes) &&
          q.chart_data.classes.length >= 2 &&
          q.chart_data.classes.every((c: any) =>
            typeof c?.lowerBoundary === 'number' &&
            typeof c?.upperBoundary === 'number' &&
            typeof c?.frequency === 'number' &&
            c.upperBoundary > c.lowerBoundary &&
            c.frequency >= 0
          );
        const validDatasets =
          Array.isArray(q.chart_data.datasets) &&
          q.chart_data.datasets.length >= 1 &&
          q.chart_data.datasets.every((d: any) =>
            typeof d?.label === 'string' &&
            Array.isArray(d?.classes) && d.classes.length >= 2
          );
        if (validClasses || validDatasets) {
          chartPayload = q.chart_data;
          console.log(`Q${q.question_number}: Frequency polygon chart_data stored in options`);
        } else {
          console.warn(`Q${q.question_number}: Invalid frequency_polygon — needs classes or datasets`);
        }
      } else if (q.chart_data.type === 'climate_chart') {
        const validClimate =
          Array.isArray(q.chart_data.months) &&
          q.chart_data.months.length === 12 &&
          q.chart_data.months.every((m: any) =>
            typeof m?.month === 'string' &&
            typeof m?.temperature === 'number' &&
            typeof m?.precipitation === 'number' &&
            m.precipitation >= 0
          ) &&
          typeof q.chart_data.location === 'string';
        if (validClimate) {
          chartPayload = q.chart_data;
          console.log(`Q${q.question_number}: Climate chart chart_data stored in options`);
        } else {
          console.warn(`Q${q.question_number}: Invalid climate_chart — needs exactly 12 months and location`);
        }
      } else {
        chartPayload = q.chart_data;
        console.log(`Q${q.question_number}: Chart data detected (${q.chart_data.type}), stored in options`);
      }
    }

    // Check aliases before collapsing chart_data/diagram_config into one column.
    const rawResources = resolveQuestionResources({ ...q, question_text: assembleQuestionText(q) });
    const aliasConflict = rawResources.issues.find(issue => issue.code === 'conflicting_resource_data' && (issue.detail.startsWith('Stored copies') || !!rawResources.essay));
    if (aliasConflict) throw new Error('Question ' + q.question_number + ': ' + aliasConflict.detail);
    const canonicalChart = rawResources.essay ?? rawResources.passage ?? rawResources.chart ?? chartPayload;
    return {
      exam_id: draftId,
      question_number: String(q.question_number || i + 1),
      question_type: qType,
      // Deterministic assembly so the task survives numbering, sanitisation
      // and resource routing even when the model split context from task.
      question_text: sanitiseQuestionText(assembleQuestionText(q) || ''),
      question_latex: q.question_latex || null,
      has_math: q.has_math || false,
      parent_question_number: q.parent_question_number || null,
      root_question_number: q.root_question_number || String(q.question_number || i + 1).match(/^\d+/)?.[0],
      marks: q.marks || 1,
      options,
      correct_answer: physicsGeneration ? physicsPrivateKeyForStorage(q, physicsResourceForStorage(q, canonicalChart ?? graphWrapper ?? q.diagramConfig ?? q.diagram_config ?? null)) : q.diagram_config?.kind==='biology_visual' ? correctAnswer : essayKeyObject(correctAnswer) ? JSON.stringify(essayKeyObject(correctAnswer)) : typeof correctAnswer === 'object' ? JSON.stringify(correctAnswer) : (typeof correctAnswer === 'string' ? sanitiseQuestionText(correctAnswer) : correctAnswer),
      has_figures: q.has_figures || false,
      has_tables: q.has_tables || false,
      topic_tag: q.topic_tag || null,
      difficulty_level: q.difficulty_level || null,
      extraction_confidence: q.extraction_confidence || 0.9,
      generation_status: 'ai_generated',
      graph_description: q.graph_description || null,
      is_flagged: q.needs_review || false,
      flag_reason: q.needs_review ? q.review_reason ?? 'Broken diagram reference auto-scrubbed; review required' : null,
      diagram_config: physicsGeneration ? physicsResourceForStorage(q, canonicalChart ?? graphWrapper ?? q.diagramConfig ?? q.diagram_config ?? null) : (() => {
        // Merge chart payload + correct_chart_data into diagram_config so MCQ
        // choices in `options` no longer collide with chart data.
        const baseDiagram = graphWrapper ?? q.diagramConfig ?? q.diagram_config ?? null;
        const correctChart = q.correct_chart_data ?? null;
        if (canonicalChart) {
          return correctChart
            ? { ...canonicalChart, correct_chart_data: correctChart }
            : canonicalChart;
        }
        if (correctChart) {
          return baseDiagram && typeof baseDiagram === 'object'
            ? { ...baseDiagram, correct_chart_data: correctChart }
            : { correct_chart_data: correctChart };
        }
        return baseDiagram;
      })(),
      circuit_type: q.circuit_type ?? null,
      circuit_description: q.circuit_description ?? null,
    };
  });

  const { data: inserted, error: insertError } = await supabase.from('exam_question_drafts').insert(drafts).select();
  if (insertError) throw new Error(`Failed to save questions: ${insertError.message}`);

  // ── OPTIMISATION 2: CONDITIONAL REGENERATION — only if quality is below threshold ──
  const qualityScore = scoreGenerationQuality(questions, {
    desiredMcqCount: desiredMcqCount ?? 0,
    desiredWrittenCount: desiredWrittenCount ?? questions.length,
    subject: exam.subject_id,
    isCustomNiche: isCustomNicheForValidation,
  });
  console.log(`Generation quality score: ${qualityScore}/100`);

  const REGEN_THRESHOLD = 70;
  const regenQuestionType: 'mcq' | 'short_answer' | 'long_form' | 'mixed' = isMcqOnlyProfile ? 'mcq' : (desiredMcqCount === 0 ? 'mixed' : 'mixed');

  if (!usesContractOnlyGeneration && qualityScore < REGEN_THRESHOLD) {
    console.log(`Quality below ${REGEN_THRESHOLD} — running regeneration pass`);
    await regenerateQuestions(inserted?.filter((q: any) => !q.has_figures) || [], supabase, lovableApiKey, hasResourcePack, resourcePackContext, exam.subject_id, isCustomNicheForValidation, regenQuestionType, generationScope);
  } else {
    console.log(`Quality above ${REGEN_THRESHOLD} — skipping regeneration pass (saved an AI call)`);
  }

  // ── POST-REGENERATION VALIDATION: Re-check for maths contamination after regen ──
  if (isCustomNicheForValidation) {
    const mathsPatterns2 = [
      /\bP\(X\s*[=<>≤≥]/, /binomial|poisson|normal distribution/i,
      /\blet\s+X\b/i, /probability.*defective/i, /random sample of \d+/i,
      /calculate.*P\(/i, /state the distribution/i, /\bE\(X\)|Var\(X\)/,
      /\bsolve.*equation/i, /\bfind.*value.*of.*x\b/i,
      /\bintegrat(e|ion)\b/i, /\bdifferentiat(e|ion)\b/i,
      /\bquadratic\b/i, /\bsimultaneous\b/i,
    ];
    const { data: regenDrafts } = await supabase.from('exam_question_drafts').select('id, question_text').eq('exam_id', draftId);
    for (const d of (regenDrafts || [])) {
      if (mathsPatterns2.some(p => p.test(d.question_text || ''))) {
        console.error(`POST-REGEN CONTAMINATION: Deleting draft "${(d.question_text || '').slice(0, 80)}..."`);
        await supabase.from('exam_question_drafts').delete().eq('id', d.id);
      }
    }
  }

  // ── ANSWERABILITY GATE ──────────────────────────────────────────────────
  // A scored part that carries only experimental context is a BLOCKING defect,
  // no matter how complete its mark scheme looks. Repair the whole failing
  // parent group (text + expected answer + mark scheme together), at most three times
  // per group and within a whole-request budget, then revalidate. If the paper
  // still fails, the extraction fails — it is never presented as ready.
  await enforceAnswerability(draftId, supabase, lovableApiKey, exam.subject_id, guidedPlan, generationScope, aiBudget, physicsGeneration, physicsPlan, guidedStimulus, pauseIfResumable, [...insertFigures, ...packItems]);
  if (responseFormatsEnabled(exam.generation_context)) {
    const {data:sourceRows,error:sourceError}=await supabase.from('exam_question_drafts').select('*').eq('exam_id',draftId).order('question_number');
    if(sourceError || !sourceRows?.length)throw new Error('Interactive response source could not be loaded');
    // The interactive-input pilot only understands resources owned by one row.
    // Shared-stimulus parts keep the ordinary response input for their task.
    const eligibleRows = guidedStimulus.length && guidedPlan ? sourceRows.filter((row: any) =>
      !guidedPlan.parts.some(part => part.questionNumber === row.question_number &&
        guidedStimulus.some(resource => resource.stimulusPartIds.includes(part.partId)))) : sourceRows;
    const converted=await generateResponseFormats(eligibleRows,exam.generation_context,responseProposalCaller(lovableApiKey,aiBudget));
    console.log('[response-formats]',converted.report.join('; '));
    await saveGeneratedExamDrafts(supabase,sourceRows,converted.rows,exam.generation_context);
  }




  // Save topics
  if (parsedData.topics?.length) {
    await supabase.from('exam_topics').delete().eq('exam_id', draftId);
    await supabase.from('exam_topics').insert(parsedData.topics.map((t: any) => ({
      exam_id: draftId, topic_name: t.topic_name, confidence_score: t.confidence_score || 0.8
    })));
  }

  // Final update — includes provenance for auditing PDF vs topic-based exams.
  const sourcePdfName = exam.file_url ? String(exam.file_url).split('/').pop() ?? null : null;
  const hadGuidedStimulus = Array.isArray(exam.insert_figures) &&
    exam.insert_figures.some((resource: any) => resource?.stimulusVersion === 1);
  const { error: completionError } = await supabase.from('exams').update({
    extraction_status: 'completed',
    total_questions_extracted: questions.length,
    extraction_error: null,
    detected_subject: parsedData.detected_subject,
    subject_confidence: parsedData.subject_confidence,
    generation_method: pdfText && pdfText.length >= 100 ? 'pdf_inspired' : 'topic_based',
    source_pdf_name: sourcePdfName,
    questions_filtered_count: totalFilteredCount,
    ...(guidedStimulus.length || hadGuidedStimulus && isGenericPlan(guidedPlan)
      ? { insert_figures: guidedStimulus } : {}),
  }).eq('id', draftId).eq('user_id', userId);
  if (completionError) throw new Error('The generated exam could not be saved.');
  if (planKey) await clearCheckpoint(supabase, draftId);
  // Log AI usage
  await logAIUsage(supabase, {
    userId: userId,
    feature: 'exam_extraction',
    model: modelUsed,
    inputTokens: 0,
    outputTokens: 0,
    cacheHit: false,
    subject: exam.subject_id,
    durationMs: Date.now() - startTime,
  });

  console.log('Extraction completed:', questions.length, 'questions');
}

async function loadResourcePack(packId: string, supabase: any, apiKey: string, exam: any) {
  const { data: pack } = await supabase.from('resource_packs').select('*').eq('id', packId).maybeSingle();
  if (!pack) return { context: '', hasResourcePack: false };

  // Extract pending pack
  if (pack.status === 'pending' && pack.source_file_url) {
    const packText = await extractPdfText(pack.source_file_url, supabase);
    if (packText) {
      const resources = await extractResources(packText, apiKey, exam);
      await supabase.from('resource_items').delete().eq('pack_id', packId);
      for (let i = 0; i < resources.length; i++) {
        await supabase.from('resource_items').insert({
          pack_id: packId,
          source_label: resources[i].source_label || `Resource ${i + 1}`,
          resource_type: resources[i].resource_type || 'text_extract',
          content_text: resources[i].content_text,
          display_order: i,
        });
      }
      await supabase.from('resource_packs').update({ status: 'ready' }).eq('id', packId);
    }
  }

  // Load items
  const { data: items } = await supabase.from('resource_items').select('*').eq('pack_id', packId).order('display_order');
  if (!items?.length) return { context: '', hasResourcePack: false };

  const allText = items.map((r: any) => r.content_text || '').join(' ');
  const names = [...new Set(allText.match(/\b[A-Z][a-z]+\b/g) || [])].slice(0, 15).join(', ');

  let context = `\n🚨 RESOURCE-BASED EXAM - USE ONLY SOURCE CONTENT 🚨\nCharacter names MUST be from: "${names}". DO NOT invent names.\n\n📚 SOURCES:\n`;
  for (const item of items) {
    context += `--- ${item.source_label} ---\n${item.content_text || ''}\n\n`;
  }
  return { context, hasResourcePack: true, items };
}

async function extractResources(text: string, apiKey: string, exam: any) {
  const prompt = `Extract resources from this exam insert for ${exam.subject_id}. Return JSON: {"resources":[{"source_label":"Source A","resource_type":"text_extract","content_text":"..."}]}.\n\nTEXT:\n${text.substring(0, 25000)}`;
  
  const resp = await fetch('https://ai.gateway.lovable.dev/v1/chat/completions', {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'google/gemini-2.5-flash',
      messages: [{ role: 'user', content: prompt }],
      temperature: 0.2,
    }),
  });
  
  if (!resp.ok) return [{ source_label: 'Source A', resource_type: 'text_extract', content_text: text.substring(0, 8000) }];
  
  const data = await resp.json();
  const content = data.choices?.[0]?.message?.content || '';
  const match = content.match(/\{[\s\S]*\}/);
  if (match) {
    try { return JSON.parse(match[0]).resources || []; } catch { }
  }
  return [{ source_label: 'Source A', resource_type: 'text_extract', content_text: text.substring(0, 8000) }];
}

async function extractPdfText(fileUrl: string | null, supabase: any): Promise<string> {
  if (!fileUrl) return '';
  const { data, error } = await supabase.storage.from('exam-files').download(fileUrl);
  if (error || !data) return '';

  try {
    const arr = new Uint8Array(await data.arrayBuffer());
    const pdf = await getDocument({ data: arr, useSystemFonts: true }).promise;
    const pages: string[] = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const content = await page.getTextContent();
      pages.push(content.items.map((item: any) => item.str || '').join(' '));
    }
    pdf.cleanup();
    return pages.join('\n\n').replace(/\s+/g, ' ').trim();
  } catch {
    return new TextDecoder('utf-8', { fatal: false }).decode(new Uint8Array(await data.arrayBuffer()));
  }
}

// ── Helper: Board Mark Scheme Style ──────────────────────────────────────────
function getBoardMarkSchemeStyle(board: string): string {
  const b = (board || '').toLowerCase();
  if (b.includes('aqa')) return 'AQA-style marking with AO1/AO2/AO3 breakdown';
  if (b.includes('edexcel') || b.includes('pearson')) return 'Edexcel-style with M1/A1/B1 marks';
  if (b.includes('ocr')) return 'OCR-style with command verb alignment';
  if (b.includes('ib')) return 'IB-style criterion-referenced marking (A-D)';
  if (b.includes('college_board') || b.includes('ap')) return 'AP-style rubric scoring (1-6 or 1-9)';
  if (b.includes('cambridge') || b.includes('cie')) return 'Cambridge-style with M/A/B marks';
  return 'Standard marking with clear marking points per mark';
}

// ── Simplified Prompt Builder ────────────────────────────────────────────────
// ── EXAM QUALITY RULES (mark-allocation, command-word binding, coverage) ──
const EXAM_QUALITY_RULES = `
## EXAM QUALITY STANDARDS

MARK ALLOCATION INTEGRITY:
- A question worth 5+ marks MUST require 5+ distinct marking points.
- Never attach 4+ marks to a question answerable in one sentence.
- "Describe" questions: max 2 marks unless they require quantitative data.
- "Explain" questions: 2-4 marks based on mechanistic depth required.
- "Evaluate" / "Discuss" questions: minimum 3 marks.

COMMAND WORD BINDING (correct_answer MUST match the verb):
- "Calculate" → numerical answer with working shown, units essential.
- "Determine" → derived from given data with reasoning shown.
- "Explain" → must reference a named mechanism, molecule, structure, or process.
- "Evaluate" / "Discuss" → balanced two-sided response required.
- "Suggest" → open-ended; any reasonable answer is acceptable.
- "Describe" → observable features only; no explanation required.
- An "Explain" question whose mark scheme is a bare fact is INVALID.

SPECIFICATION COVERAGE:
- No two questions in the same exam may test the same subtopic.
- For exams with 15+ questions, cover at least 6 different subtopics.
- Include at least one calculation question per 5 questions.
- Include at least one data-interpretation question per 5 questions.

SCENARIO VARIETY:
- No two questions may use the same organism, experiment, or named context.
- Vary contexts across laboratory, clinical/medical, ecological, industrial.
- Sciences: vary between molecular, cellular, organism, and ecosystem scales.

MARK SCHEME QUALITY:
- Every correct_answer must contain SPECIFIC marking points, not vague text.
- Use M1/M2 (method) and A1 (accuracy) labels for calculation questions.
- Include "allow" and "reject" guidance for common misconceptions.
- For 3+ mark questions, list at least 3 distinct acceptable points.
`;

// ── DIFFICULTY CALIBRATION FOR EXAM GENERATION ───────────────────────────
// Ported from generate-practice-questions with biology + chemistry supplements
// added (previously only physics + maths existed).
function buildExamDifficultyInstructions(
  difficulty: string,
  subject: string,
  tier: string,
): string {
  if (isGcseBiology({ subject, educationalLevel: tier })) {
    return GCSE_BIOLOGY_RULES + '\nDifficulty setting: ' + difficulty + '. Increase reasoning within GCSE only; preserve the planned marks, recall MCQs and required resources.';
  }
  const _tierLower = (tier || '').toLowerCase();
  const isBiology = /biology|life.?science|anatomy|physiology/i.test(subject);
  const isPhysics = /physics/i.test(subject);
  const isChemistry = /\bchemistry\b|\bchem\b/i.test(subject);
  const _isMaths = /math|statistic/i.test(subject);

  const HARD_GENERIC = `
## DIFFICULTY LEVEL: HARD — A-LEVEL EXAMINATION STANDARD

MANDATORY STRUCTURAL RULES:
1. Multi-part questions with (a)(i), (a)(ii), (b)(i) structure for every written question.
2. Sub-parts must build on each other — the answer to (a) is needed for (b).
3. Embed in an unfamiliar real-world scenario — not the standard textbook example.
4. Total marks per question: 5 to 8 marks across the sub-parts.
5. At least one sub-part must use "Hence", "Show that", or "Suggest".
6. At least one sub-part must require a written explanation, not just a number.

FORBIDDEN PATTERNS — never generate these at hard difficulty:
- Single substitution into one formula.
- "State the definition of X" as a standalone question.
- "Write the equation for X" as a standalone question.
- Any question answerable by pattern-matching a textbook example.
- Questions with a scenario identical to a classic exam question.

MARK TARIFF GUIDE:
- 1 mark: single factual statement.
- 2 marks: two-step reasoning, or calculation plus unit.
- 3 marks: multi-step calculation or explanation with evidence.
- 4 marks: complex calculation plus interpretation.
- 5-6 marks: extended response requiring strategy, calculation, and evaluation.

REQUIRED QUESTION PATTERNS — use as models:
Good: Unfamiliar organism / experimental setup + multi-step reasoning + evaluation.
Good: "Show that" sub-part + "Hence calculate" sub-part + "Suggest why" sub-part.
Good: Data interpretation + calculation from data + evaluation of method.
Bad: "Calculate the half-life given T and lambda."
Bad: "State two functions of the mitochondria."
Bad: "Describe the structure of DNA."
`.trim();

  const HARD_BIOLOGY = isBiology ? `

## BIOLOGY-SPECIFIC HARD RULES
- Experimental design questions must name the independent variable, the
  dependent variable, and at least one controlled variable.
- Data analysis questions must require calculating a value (rate, percentage
  change, ratio) — not just reading a number from a graph.
- "Explain" questions must require linking structure to function at the
  molecular or cellular level.
- Genetics questions must involve at least a dihybrid cross or sex-linkage.
- Ecology questions must involve quantitative data (population sizes, energy flow).
- Biochemistry questions must reference specific enzymes, substrates, or pathways.
- Evaluation questions must require assessment of validity or reliability.
- Never ask students simply to "describe" a biological process — always "explain"
  with reference to named molecules, structures, or mechanisms.
- Include at least one mathematical skill per exam: magnification, rate of
  reaction, chi-squared, or Hardy-Weinberg.

BIOLOGY HARD EXAMPLE:
"A researcher investigated the effect of competitive inhibitors on the enzyme
lactase. At pH 7 and 37 C, the researcher measured the rate of lactose
hydrolysis at different substrate concentrations, both with and without a fixed
concentration of a competitive inhibitor.
(a)(i) Explain why increasing substrate concentration reduces the effect of the
       competitive inhibitor on the rate of reaction. [3]
(a)(ii) The researcher found that at very high substrate concentrations the
       rate with inhibitor equalled the rate without inhibitor. Explain this
       observation with reference to enzyme active sites. [2]
(b) Suggest one reason why this enzyme assay might not accurately represent
    conditions in the human small intestine. [1]"

BIOLOGY NEVER DO:
- "Describe the process of transcription" [recall only].
- "State two differences between plant and animal cells" [recall only].
- "What is meant by the term osmosis" [recall only].
`.trim() : '';

  const HARD_CHEMISTRY = isChemistry ? `

## CHEMISTRY-SPECIFIC HARD RULES
- Calculations must require multi-step working (moles -> volume -> concentration).
- Organic chemistry questions must involve mechanism understanding.
- Equilibrium questions must involve Kc or Kp calculations.
- Electrochemistry questions must involve E-cell calculations.
- Spectroscopy questions must require interpretation of data.
- Never ask "draw the structure of" without also asking to explain a property.
`.trim() : '';

  const HARD_PHYSICS = isPhysics ? `

## PHYSICS-SPECIFIC HARD RULES
- Every calculation question must require a unit conversion.
- Nuclear physics questions must embed in a medical or energy context.
- Optics questions must require image distance AND magnification AND description.
- Wave questions must combine a calculation with a sketch sub-part.
- Mechanics questions must resolve components or use energy methods.
`.trim() : '';

  switch ((difficulty || '').toLowerCase()) {
    case 'hard':
      return [HARD_GENERIC, HARD_BIOLOGY, HARD_CHEMISTRY, HARD_PHYSICS].filter(Boolean).join('\n\n');
    case 'medium':
      return `
## DIFFICULTY LEVEL: MEDIUM
2-4 mark questions. Multi-step calculations or explanations.
Require formula rearrangement or unit conversion.
Mix of recall and application questions.
`.trim();
    case 'easy':
      return `
## DIFFICULTY LEVEL: EASY
1-2 mark questions. Single concept. Recall and basic application.
Command words: State, Name, Give, Identify.
`.trim();
    default:
      return '';
  }
}

function buildPrompt(params: {
  scope?: BiologyScope;
  subject: string;
  topics: string[];
  desiredMcqCount: number;
  desiredWrittenCount: number;
  questionStructure: 'standalone' | 'sub_questions' | 'mixed' | 'original';
  parentQuestionCount?: number;
  maxPartsPerQuestion?: number;
  educationalLevel: string;
  curriculumRegion: string;
  examBoard: string;
  markSchemeStyle: string;
  difficultyProgression: 'ascending' | 'descending' | 'mixed';
  calculatorPolicy: 'allowed' | 'not_allowed' | 'mixed';
  isCustomNiche: boolean;
  pdfContent?: string;
  topicTagVocabulary?: string[];
  extendedResponseMarks?: number;
  includeExtended?: boolean;
  includeGraphs?: boolean | null;
  includeTables?: boolean | null;
  includeDiagrams?: boolean | null;
  markDistribution?: Record<string, number> | null;
  mcqPosition?: 'start' | 'end' | 'mixed';
  suppressDiagrams?: boolean;
  isElectricalEngineering?: boolean;
  hasDeltaWyeTopic?: boolean;
  insertPromptBlock?: string;
  originalStructurePromptBlock?: string;
  sectionBlueprintPromptBlock?: string;
  studiedTexts?: any[];
  paperBlueprint?: any;
}): { systemPrompt: string; userPrompt: string } {
  const {
    subject,
    topics,
    desiredMcqCount,
    desiredWrittenCount,
    questionStructure,
    parentQuestionCount = 4,
    maxPartsPerQuestion = 3,
    educationalLevel,
    curriculumRegion,
    examBoard,
    markSchemeStyle,
    difficultyProgression,
    calculatorPolicy,
    isCustomNiche,
    pdfContent,
    topicTagVocabulary,
    extendedResponseMarks = 0,
    includeExtended = false,
    includeGraphs,
    includeTables,
    includeDiagrams,
    markDistribution,
    mcqPosition = 'start',
    suppressDiagrams = false,
    isElectricalEngineering = false,
    hasDeltaWyeTopic = false,
    insertPromptBlock = '',
    originalStructurePromptBlock = '',
    sectionBlueprintPromptBlock = '',
    studiedTexts = [],
    paperBlueprint = null,
  } = params;

  const totalQuestions = desiredMcqCount + desiredWrittenCount;
  const isMcqOnly = desiredMcqCount > 0 && desiredWrittenCount === 0;
  const noCountsRequested = !desiredWrittenCount && !desiredMcqCount;
  const isWrittenOnly = desiredWrittenCount > 0 && desiredMcqCount === 0;
  const isMixed = desiredMcqCount > 0 && desiredWrittenCount > 0;

  // ── SYSTEM PROMPT ──────────────────────────────────────────────────────────
  const systemPrompt = `You are an expert exam question writer.
Your only job is to write original, high quality exam questions.
You always return valid JSON and nothing else.
Every question you write must be directly and specifically about: "${subject}"

CRITICAL FORMATTING RULES — follow these exactly:
- Do NOT use **double asterisks** for bold text anywhere in question_text
- Do NOT use *single asterisks* for italic text in question_text
- Do NOT use __double underscores__ for bold in question_text
- Do NOT use _single underscores_ for italic in question_text
- Do NOT use Markdown table syntax (pipes | and dashes ---) in question_text
- For tabular data ALWAYS use chart_data with type "data_table" instead
- Plain text only in question_text — write "Total" not "**Total**"
- LaTeX maths expressions using $...$ or $$...$$ are fine and encouraged
- These rules apply to question_text, correct_answer, and mark_scheme fields

CHART REFERENCE RULES:
- Do NOT write "The bar chart below shows..." or "The bar chart displays..."
- Do NOT write "The pie chart illustrates..." or "The table below presents..."
- Do NOT write ANY phrase that references a chart the student must look at
  unless chart_data is included — the chart renders automatically from chart_data
- Instead write the question directly:
  BAD: "The bar chart below shows book sales. Which day had the most sales?"
  GOOD: "Using the book sales data, which day had the most sales?"
  BAD: "The table displays the following results. Calculate the mean."
  GOOD: "Calculate the mean of the following data."
- The chart_data field causes the chart to appear automatically above the question`;

  // ── BLOCK 1: CONTEXT ───────────────────────────────────────────────────────
  const contextBlock = `
## EXAM CONTEXT
Subject: ${subject}
${topics.length > 0 ? `Topics to cover: ${topics.join(', ')}` : ''}
${educationalLevel ? `Level: ${educationalLevel}` : ''}
${curriculumRegion ? `Region: ${curriculumRegion}` : ''}
${examBoard ? `Exam board style: ${examBoard}` : ''}
${calculatorPolicy !== 'allowed' ? `Calculator: ${calculatorPolicy === 'not_allowed' ? 'NOT permitted' : 'Mixed — some questions calculator, some not'}` : ''}`.trim();

  // ── BLOCK 2: SUBJECT RULES ─────────────────────────────────────────────────
  const subjectRulesBlock = isCustomNiche ? `
## SUBJECT RULES
Every question must be about "${subject}" only.
Use only terminology, procedures, and standards from this specific domain.
Do not generate questions about mathematics, statistics, probability, or any unrelated academic subject.
A question is only acceptable if it could appear in a real assessment for "${subject}".`
  : `
## SUBJECT RULES
Every question must be about ${subject}.
Use appropriate academic terminology for ${educationalLevel} level.
Questions must match the style and difficulty of ${examBoard || curriculumRegion} examinations.`;

  // ── BLOCK 3: QUESTION COUNT AND TYPES ─────────────────────────────────────
  let questionCountBlock = `\n## WHAT TO GENERATE\nCOUNT IS A HARD REQUIREMENT: deliver the full number of questions requested below. If a question idea is weak or invalid, replace it — never return fewer.\n${sectionBlueprintPromptBlock ? 'When a DETECTED PAPER SECTION ARCHITECTURE block is present above, it takes precedence over the generic Section A / Section B split below — mirror the detected sections instead.\n' : ''}`;
  if (noCountsRequested) {
    questionCountBlock += `No explicit count was configured: match the reference paper's question count. If that is unclear, generate 6-9 parent questions — NEVER fewer than 6.\n`;
  }

  if (isMcqOnly) {
    questionCountBlock += `Generate exactly ${desiredMcqCount} multiple choice questions.
Each question must have exactly 4 answer options.
All ${desiredMcqCount} questions are standalone — number them 1 through ${desiredMcqCount}.
No sub-parts. No (a)(b)(c). Just Q1, Q2, Q3 etc.`;
  } else if (isWrittenOnly) {
    if (questionStructure === 'standalone') {
      questionCountBlock += `Generate exactly ${desiredWrittenCount} written questions.
Number them 1 through ${desiredWrittenCount}.
Each question is standalone with its own mark allocation.`;
    } else if (questionStructure === 'sub_questions') {
      questionCountBlock += `Generate written questions using a sub-part structure (e.g. Q1(a), Q1(b), Q1(c)).

Rules for sub-parts:
- Each parent question should have 2 to 4 sub-parts
- NEVER exceed 4 sub-parts on a single parent question
- Sub-parts must share a common scenario, context, or data set
- Sub-parts must increase in difficulty: (a) easiest, final part hardest
- Use the marks allocation to guide how many parts make sense:
  a low-mark question (3-4 marks total) needs only 2 parts,
  a higher-mark question (8-10 marks) can have 3-4 parts
- Total written questions: ${desiredWrittenCount}`;
    } else {
      questionCountBlock += `Generate a mix of standalone questions and questions with sub-parts.

Rules:
- Approximately half the questions should be standalone
- The other half should use sub-parts (a)(b)(c) style
- For sub-part questions: 2 to 4 parts maximum per question
- NEVER exceed 4 sub-parts on any single question
- Sub-parts must share a common context and increase in difficulty
- Total written questions: ${desiredWrittenCount}`;
    }
    if (includeExtended && extendedResponseMarks > 0) {
      questionCountBlock += `\nThe final question must be an extended response question worth ${extendedResponseMarks} marks.`;
    }
  } else if (isMixed) {
    const writtenStyle = questionStructure === 'original'
      ? "mirroring the reference paper's structure (reproduce its multi-part questions as parts)"
      : questionStructure === 'sub_questions'
      ? 'using sub-part structure with 2-4 parts per parent question'
      : questionStructure === 'mixed'
        ? 'a mix of standalone and sub-part questions'
        : 'standalone questions';
    const extendedNote = includeExtended && extendedResponseMarks > 0
      ? `\nThe final written question must be an extended response worth ${extendedResponseMarks} marks.`
      : '';

    if (mcqPosition === 'end') {
      questionCountBlock += `Generate two sections in this order:
Section A: ${desiredWrittenCount} written questions (${writtenStyle}), numbered 1 through ${desiredWrittenCount}.
Section B: ${desiredMcqCount} multiple choice questions (standalone, 1 mark each), numbered ${desiredWrittenCount + 1} through ${desiredWrittenCount + desiredMcqCount}.
ALL written questions MUST appear before any MCQ.${extendedNote}`;
    } else if (mcqPosition === 'mixed') {
      questionCountBlock += `Generate ${desiredMcqCount} multiple choice questions (1 mark each) and ${desiredWrittenCount} written questions (${writtenStyle}).
Interleave the MCQ and written questions throughout the paper — do NOT cluster all MCQs together.
Number questions 1 through ${desiredMcqCount + desiredWrittenCount}.${extendedNote}`;
    } else {
      // 'start' (default)
      questionCountBlock += `Generate two sections in this order:
Section A: ${desiredMcqCount} multiple choice questions (standalone, 1 mark each), numbered 1 through ${desiredMcqCount}.
Section B: ${desiredWrittenCount} written questions (${writtenStyle}), numbered ${desiredMcqCount + 1} through ${desiredMcqCount + desiredWrittenCount}.
ALL ${desiredMcqCount} MCQ questions MUST appear before any written question.${extendedNote}`;
    }
  }

  // Question difficulty is set by the educational level alone; ordering just
  // follows real board-paper convention (demand builds through the paper).
  questionCountBlock += `\nOrder questions as a real board paper does: shorter, lower-mark items first, building to extended responses.`;

  // ── BLOCK 4: MCQ RULES (only injected when there are MCQ questions) ────────
  const mcqRulesBlock = (isMcqOnly || isMixed) ? `
## MCQ RULES
Question stems must start with: What, Which, Identify, Select, According to, How, When, Where
NEVER start a MCQ stem with: State, Describe, Explain, Calculate, Discuss, Outline, Evaluate
Each question must be completely self-contained — no references to tables, data above, or provided information
All 4 options must be plausible and similar in length
The correct answer must directly and logically answer the question stem
Never append "Give your answer to X significant figures" or "Show your working" to MCQ questions` : '';

  // ── BLOCK 5: WRITTEN QUESTION RULES (only when there are written questions) ─
  const writtenRulesBlock = (isWrittenOnly || isMixed) ? `
## WRITTEN QUESTION RULES
Use appropriate command verbs for ${examBoard || curriculumRegion} style:
${examBoard?.toLowerCase().includes('aqa')
    ? '- 1-2 marks: State, Give, Identify\n- 3-4 marks: Describe, Explain\n- 5+ marks: Evaluate, Discuss, Analyse, Justify'
    : examBoard?.toLowerCase().includes('ib')
    ? '- Short: State, Define, Outline\n- Medium: Describe, Explain, Distinguish\n- Extended: Evaluate, Discuss, To what extent'
    : examBoard?.toLowerCase().includes('college_board') || examBoard?.toLowerCase().includes('ap')
    ? '- Short: Identify, Define\n- Medium: Explain, Describe\n- FRQ: Analyse, Evaluate, Justify'
    : '- Short (1-2 marks): State, Give, Identify, Name\n- Medium (3-4 marks): Describe, Explain, Outline\n- Extended (5+ marks): Evaluate, Discuss, Analyse, Justify, Compare'
}
${markSchemeStyle ? `Mark scheme style: ${markSchemeStyle}` : ''}
Each mark allocation must be shown in brackets e.g. (2 marks)
Sub-parts within a question must build on each other in difficulty` : '';

  // ── BLOCK 6: SOURCE MATERIAL (only when PDF is provided) ──────────────────
  // Two-phase prompt: use the paper as a STYLE reference only, not as a copy
  // source. Strict anti-copy rules + truncated to 8 000 chars so the model has
  // less verbatim material to mirror.
  const sourceBlock = pdfContent ? `
## EXAM PAPER STYLE ANALYSIS

You have been given an exam paper to analyse for style and topic coverage.
Your job is to write ENTIRELY NEW, ORIGINAL questions that match the style and
difficulty of this paper — NOT to copy, reproduce, or closely paraphrase any
question from it.

STRICT ANTI-COPY RULES:
1. Every question you write must be a completely new scenario the student has
   not seen in this paper. Use different organisms, different experiments,
   different numbers, different real-world contexts.
2. Never reuse the same opening sentence, named person, or scenario as any
   question in the paper.
3. Never reference any figure, insert, table, photograph, or resource sheet
   from the paper. All information the student needs must be embedded directly
   in the question text (or rendered via chart_data / diagramConfig).
4. If you catch yourself writing something similar to a paper question, stop
   and choose a completely different angle on the same topic.
5. The student does NOT have access to the original paper. Every question must
   be fully self-contained.

WHAT TO EXTRACT FROM THE PAPER (style signals only, never wording):
- Which topics and subtopics are tested
- Which mark tariffs are used (e.g. 1-mark recall vs 6-mark extended response)
- Which command words are used (Describe, Explain, Evaluate, Calculate, etc.)
- The cognitive demand and difficulty level
- The types of data students are expected to handle (graphs, tables, diagrams)
- The NUMBERING STRUCTURE: whether questions have sub-parts in any notation (1(a)/(b), 5.1/5.2, 1.1/1.2) and roughly how many parts per question

USE THESE STYLE SIGNALS to write questions that:
- Cover the same topics with entirely new contexts and scenarios
- Match the same mark tariffs and command-verb distribution
- Provide equivalent data in fresh tables / graphs that you generate yourself
- Test the same skills at the same difficulty level
- REPRODUCE the same multi-part hierarchy: if the original groups parts under parents, your questions MUST too (canonical 1(a) form)

PAPER STYLE REFERENCE (first section only — DO NOT COPY):
${pdfContent.slice(0, 6000)}
[... middle of paper ...]
${pdfContent.length > 8000 ? pdfContent.slice(8000, 14000) : ''}

IMPORTANT: The above is style reference only. Generate completely new questions.
Every scenario, every number, every named entity, every context must be original.
` : '';

  // ── BLOCK 7: TOPIC TAGS ───────────────────────────────────────────────────
  const topicTagBlock = topicTagVocabulary && topicTagVocabulary.length > 0 ? `
## TOPIC TAGS
When setting topic_tag for each question, use only values from this list:
${topicTagVocabulary.join(', ')}` : '';

  // ── BLOCK 8: GRAPH QUESTION REQUIREMENTS ────────────────────────────────
  const graphBlock = `
## GRAPH QUESTION REQUIREMENTS — MANDATORY

PHYSICS DIAGRAM SKETCH EXCLUSION:
Physics questions asking the student to sketch/draw a magnetic field pattern,
ray diagram, wave diagram, free body / force diagram, nuclear decay diagram,
or electromagnetic spectrum must use question_type = "short_answer"
(NOT "graph_plotting"). These are rendered on a freehand drawing canvas.
graph_plotting renders a coordinate grid for plotting (x, y) points and is
the wrong renderer for physics diagrams.

If any question uses question_type "graph_plotting" or "graph_sketch", its correct_answer must include a plottingAnswer with:

{
  "plottingAnswer": {
    "markingFormula": "JavaScript evaluatable formula — use * for multiply, Math.pow(x,n) for powers, 1/(x+4) for reciprocals. NEVER include trailing $ or LaTeX. NEVER write f(x) — write the actual expression.",
    "keyPoints": [
      {"x": -2, "y": 0, "type": "root", "label": "(-2, 0)", "required": true, "marks": 1}
    ],
    "curveShapeRules": [
      {"type": "positive_cubic", "crossingsCount": 3, "marks": 1}
    ],
    "domainX": [-4, 5],
    "domainY": [-12, 8],
    "totalMarks": 4
  }
}

markingFormula examples:
  y = x(x-3)(x+2) → "x*(x-3)*(x+2)"
  y = x² - 4x + 7 → "x*x - 4*x + 7"
  y = 1/(x+4) → "1/(x+4)"
  y = 2^x → "Math.pow(2,x)"

keyPoints: Only roots (set formula=0) and y-intercept (x=0). Never turning points.
curveShapeRules type: positive_cubic|negative_cubic|positive_quadratic|negative_quadratic|reciprocal_positive|reciprocal_negative|exponential_growth|exponential_decay|logarithmic|positive_linear|negative_linear
domainX: Show all roots with 1-2 unit padding. Never [-30,30] unless genuinely needed.
totalMarks: Sum of all keyPoint marks + curveShapeRule marks.

GRAPH TRANSFORMATION QUESTIONS (question_type "graph_transformation"):
Use this type when a question shows or defines an original function and asks the student to sketch or describe transformed versions (y = f(x) + a, y = f(x + a), y = af(x), y = f(ax), y = -f(x), y = f(-x)), completed-square sketches like y = (x - 2)^2 + 3, or when a graph question has multiple lettered sub-parts (a), (b), (c) mixing algebra with sketching.

For these questions, correct_answer MUST be a JSON object in exactly this structure:
{
  "graphType": "transformation",
  "originalFunction": {
    "description": "y = x^2 - 6x + 5",
    "keyPoints": [
      {"type": "x-intercept", "coordinates": {"x": 1, "y": 0}, "label": "(1, 0)"},
      {"type": "x-intercept", "coordinates": {"x": 5, "y": 0}, "label": "(5, 0)"},
      {"type": "y-intercept", "coordinates": {"x": 0, "y": 5}, "label": "(0, 5)"},
      {"type": "minimum", "coordinates": {"x": 3, "y": -4}, "label": "min (3, -4)"}
    ],
    "referenceCurve": { "id": "f", "label": "y = f(x)", "data": [ {"x": -1, "y": 12}, {"x": 0, "y": 5}, {"x": 1, "y": 0}, {"x": 2, "y": -3}, {"x": 3, "y": -4}, {"x": 4, "y": -3}, {"x": 5, "y": 0}, {"x": 6, "y": 5}, {"x": 7, "y": 12} ] },
    "asymptotes": [ {"type": "vertical", "value": 2, "equation": "x = 2"} ]
  },
  "domainX": [-6, 8],
  "domainY": [-10, 10],
  "parts": [
    { "id": "a", "transformation": "completed square form", "questionType": "equation", "prompt": "Express x^2 - 6x + 5 in the form (x + a)^2 + b", "marks": 2,
      "correctAnswer": { "textAnswer": "(x - 3)^2 - 4", "alternatives": ["(x-3)^2 - 4"] } },
    { "id": "b", "transformation": "y = (x - 3)^2 - 4", "questionType": "sketch", "prompt": "Hence sketch the graph, marking the turning point and intercepts", "marks": 3,
      "correctAnswer": { "transformedPoints": [ {"x": 3, "y": -4, "label": "min"}, {"x": 1, "y": 0}, {"x": 5, "y": 0}, {"x": 0, "y": 5} ] } }
  ]
}

TRANSFORMATION RULES (MANDATORY):
- If the original curve y = f(x) is SHOWN as a figure in the paper, reconstruct its keyPoints by reading the figure: roots, y-intercept, turning points, asymptotes. NEVER omit originalFunction — without it the student sees no reference curve.
- referenceCurve.data is MANDATORY: evaluate the function at 9-20 evenly spaced x values across domainX and list the {"x","y"} points. This is the curve the student actually sees — keyPoints alone only place dots. keyPoints must use the {"type", "coordinates": {"x","y"}, "label"} structure exactly.
- questionType per part: "sketch" (drawn on canvas, needs correctAnswer.transformedPoints listing the transformed position of every original keyPoint), "coordinates" (needs correctAnswer.coordinateAnswer {"x":..,"y":..}), "equation" / "value" / "text" (needs correctAnswer.textAnswer or numericAnswer, plus alternatives), "set" (needs correctAnswer.setAnswer).
- asymptotes is optional — include only when the function has them, with the TRANSFORMED asymptote positions inside each sketch part's correctAnswer.transformedAsymptotes.
- A graph question with lettered sub-parts must NEVER be flattened into one long question_text with the sub-parts inline — always use the parts[] array so each sub-part gets its own input.`;

  // ── BLOCK 9: OUTPUT FORMAT ────────────────────────────────────────────────
  const outputBlock = `
## OUTPUT FORMAT
Return a single JSON object in exactly this structure:
{
  "detected_subject": "${subject}",
  "subject_confidence": 0.95,
  "questions": [
    {
      "question_number": "1",
      "parent_question_number": null,
      "root_question_number": "1",
      "question_text": "Question stem here",
      "question_type": ${isMcqOnly ? '"mcq"' : '"short_answer" | "long_form" | "mcq"'},
      "marks": 1,
      "options": ${isMcqOnly ? '["Option A text", "Option B text", "Option C text", "Option D text"]' : 'null (for written questions)'},
      "correct_answer": "The full text of the correct option (MCQ) or model answer (written)",
      "mark_scheme": "Marking guidance here",
      "topic_tag": "Topic name from the list above",
      "difficulty_level": "easy | medium | hard",
      "extraction_confidence": 0.9,
      "needs_review": false,
      "has_figures": false,
      "has_tables": false,
      "has_math": false,
      "diagramConfig": null
    }
  ],
  "topics": [{"topic_name": "...", "confidence_score": 0.8}]
}

CRITICAL JSON RULES:
- Return ONLY the JSON object without an outer code fence or explanation. Programming blocks belong inside JSON string fields.
- Every question must have correct_answer set — never leave it null or empty
- For MCQ: correct_answer must be the FULL TEXT of the correct option, exactly matching one of the options array values
- For written: correct_answer is the model answer or key marking points
- parent_question_number is null for standalone questions and MCQs
- root_question_number equals question_number for standalone questions and MCQs
- options must be null for written questions, never an empty array

SUB-PART FORMAT:
Multi-part questions in ANY notation count as parts — 1(a)/(b), 1.1/1.2, 5.1/5.2, Q1a, (i)/(ii) are ALL multi-part. Normalise them to the 1(a) canonical form below.
A parent question's parts are emitted as SEPARATE question objects sharing a parent:
  {"question_number": "1(a)", "parent_question_number": "1", "root_question_number": "1", ...}
  {"question_number": "1(b)", "parent_question_number": "1", "root_question_number": "1", ...}
Parts of one parent share a scenario/figure and escalate in demand: (a) lowest marks, final part highest.
${questionStructure === 'sub_questions'
  ? 'EVERY written question in this paper MUST belong to a parent — standalone written questions like a bare "1", "2", "3" are a FORMAT ERROR and will be rejected.'
  : questionStructure === 'mixed'
  ? 'Mix genuine multi-part parents with standalone questions as specified above.'
  : questionStructure === 'original'
  ? 'MIRROR THE REFERENCE PAPER: wherever the original uses multi-part questions in ANY notation (1(a), 5.1/5.2, 1.1/1.2, Q1a...), you MUST reproduce that hierarchy using the canonical 1(a) format — flattening the original\'s parts into standalone questions is a FORMAT ERROR. Also MATCH the original\'s parent-question count.'
  : 'Use this format whenever the reference paper (or the subject\'s real exam convention) uses multi-part questions — reproduce that structure faithfully. Otherwise emit standalone questions.'}`;

  // ── MEDIA INSTRUCTIONS (based on include_graphs/tables/diagrams) ────────
  const mediaInstruction = (() => {
    const parts: string[] = [];
    if (includeGraphs === true) {
      parts.push('Include graph-based questions where appropriate for this subject.');
    } else if (includeGraphs === false) {
      parts.push('Do NOT include any graph plotting or graph sketching questions.');
    }
    if (includeTables === true) {
      parts.push('Include data table questions where appropriate.');
    } else if (includeTables === false) {
      parts.push('Do NOT include questions that reference data tables or provided datasets.');
    }
    if (includeDiagrams === true) {
      parts.push('Include diagram-based questions where appropriate for this subject.');
    } else if (includeDiagrams === false) {
      parts.push('Do NOT include questions requiring diagram drawing or labelling.');
    }
    return parts.length > 0 ? `\n## MEDIA INSTRUCTIONS\n${parts.join('\n')}` : '';
  })();

  // ── SUBJECT-AWARE MARK CAP ────────────────────────────────────────────────
  // The user no longer chooses mark distribution. The AI picks per-question
  // mark values, constrained by a subject-appropriate cap so we never get a
  // 15-mark biology question or a 2-mark English Literature essay.
  const markCapInstruction = (() => {
    if (desiredWrittenCount <= 0) return '';
    const s = (subject || '').toLowerCase();
    const l = (educationalLevel || '').toLowerCase();
    let cap = 12;
    let typical = '2–8';
    if (/biology|chemistry|physics|combined\s*science|triple\s*science|natural\s*science|\bscience\b/.test(s)) {
      cap = 8; typical = '1–6';
    } else if (/math|further\s*maths|statistics|mechanics|pure\s*maths|computer\s*science|computing|engineering|accounting|finance/.test(s)) {
      cap = 10; typical = '1–8';
    } else if (/economics|business/.test(s)) {
      cap = 12; typical = '2–10';
    } else if (/history|geography|psychology|sociology|politics|government|religious|philosophy|law/.test(s)) {
      cap = (l.includes('a-level') || l.includes('ib') || l.includes('ap')) ? 20 : 16;
      typical = '3–12';
    } else if (/english|literature|language|french|spanish|german|mandarin|latin|drama|theatre|media|film|art/.test(s)) {
      cap = 30; typical = '4–25';
    }
    const extendedNote = (includeExtended && extendedResponseMarks > 0)
      ? ` The single extended-response question at the end is exempt from this cap and is worth exactly ${extendedResponseMarks} marks.`
      : '';
    return `\n## MARK VALUES
Pick a sensible mark value for each written question based on what a real ${educationalLevel || 'exam'} paper in ${subject} would use.
Typical per-question marks for this subject: ${typical}.
Hard rule: no individual written question may exceed ${cap} marks.${extendedNote}
Vary mark values across the paper — do not give every question the same mark value.`;
  })();

  // ── SCIENCE COGNITIVE MIX RIDER ───────────────────────────────────────────
  // Forces an Application & Analysis dominant question paper for the sciences
  // family so we do not default to low-level recall MCQs. Mirrors the OCR
  // H420 / AQA 7402 / Edexcel 9XX0 / IB / AP style.
  const cognitiveMixInstruction = (() => {
    const s = (subject || '').toLowerCase();
    if (!/biology|chemistry|physics|combined\s*science|triple\s*science|natural\s*science|\bscience\b/.test(s)) return '';
    const l = (educationalLevel || '').toLowerCase();
    const isAdvanced = /a-?level|a\s*level|college_16_18|ib|ap\b|advanced\s*placement|pre-u|university|undergrad|hl\b/.test(l);
    if (isAdvanced) {
      return `\n## COGNITIVE MIX — ADVANCED SCIENCE (HARD RULE)
The question set must follow this Assessment Objective mix:
- ≤ 25% AO1 recall (State / Name / Define / Identify).
- ≥ 50% AO2 application & data-handling (Calculate, Deduce, Use Figure X, Use the data in Table Y).
- ≥ 25% AO3 analysis & evaluation (Evaluate, Suggest reasons for, Critique the method).

Every MCQ must be STIMULUS-BASED: built around a short data table, graph, micrograph description, experimental setup, or short results passage. Bare definition MCQs are banned.

At least one third of the structured (non-MCQ) questions must reference a provided data table, graph, or experimental result and require calculation or interpretation.

Include at least one "show that …" or quantitative calculation (percentage change, rate, magnification, water potential, Hardy–Weinberg, chi-squared, enthalpy, uncertainty) with explicit significant figures.

Include at least two questions on experimental methodology: identifying independent / dependent / controlled variables, suggesting controls, justifying repeats, evaluating a stated method, or commenting on validity, reliability, accuracy, or precision.

Do NOT generate "What is the definition of …" or "Which of the following is …" followed by four textbook terms.`;
    }
    // GCSE / KS3 — softer, still application-led
    return `\n## COGNITIVE MIX — SCIENCE (HARD RULE)
Bias the question set toward application over recall:
- ≤ 35% AO1 recall, ≥ 50% AO2 application & data-handling, ≥ 15% AO3 analysis.
- MCQs should be built around a short data table, graph, or scenario rather than asking for a definition.
- Include at least one calculation (rate, percentage change, magnification) per paper.
- Include at least one question on experimental method (variables, controls, fair test).`;
  })();

  const suppressionNotice = suppressDiagrams ? `
## ABSOLUTE RULE — NO DIAGRAM REFERENCES
No circuit diagram will be shown. You MUST NOT write:
- "in the circuit shown below"
- "consider the circuit below"
- "refer to the circuit"
- "as shown in the figure"
- "from the network below"
- ANY phrase suggesting a diagram will be visible

THIS IS NON-NEGOTIABLE. Questions saying "circuit below" with no circuit will be automatically deleted from the exam.

FOR SUPERPOSITION / THEVENIN / NORTON / NODAL / MESH QUESTIONS:
You MUST describe the complete circuit topology in the question text.
Include: component values, connection topology, source types and values.

CORRECT example for superposition:
"A circuit contains a 10 V voltage source, a 2 A current source, and three resistors: R1 = 6Ω connected in series with the voltage source, R2 = 4Ω connected between the junction of R1 and the current source, and R3 = 3Ω connected from that junction to ground. The 2A current source is connected in parallel with R3. Using the Superposition Theorem, determine the current through R2."

WRONG example (will be deleted):
"Using the Superposition Theorem, determine the current through the 4Ω resistor in the circuit below."

If you cannot describe the circuit topology in text alone for a given theorem question then generate a DIFFERENT question type instead — for example a power calculation or impedance calculation that does not require a circuit diagram.
` : '';

  const nodalAnalysisInstruction = isElectricalEngineering ? `
## NODAL/MESH ANALYSIS QUESTIONS
For nodal or mesh analysis questions without diagrams:
The question MUST specify:
1. How many nodes exist and their labels (V1, V2, Va etc)
2. Which components connect between which nodes
3. All component values (resistance, impedance, source voltages)
4. Which node is the reference (ground)

Minimum information required for a solvable nodal analysis question:
"A circuit has nodes V1 and V2 with ground as reference. Between V1 and ground: 10Ω resistor. Between V2 and ground: 5Ω resistor. Between V1 and V2: 4Ω resistor. A 20V source connects from ground to V1. Using nodal analysis, find V1 and V2."

Never write a nodal analysis question that only says "use the network shown" — all topology must be in the text.
` : '';

  // ── BLOCK 10: CIRCUIT DIAGRAM INSTRUCTIONS ─────────────────────────────────
  const lowerSubject = subject.toLowerCase();
  const circuitTopicHints = ['circuit', 'resistor', 'resistance', 'emf', 'parallel', 'series',
    'impedance', 'capacitor', 'inductor', 'ac', 'alternating', 'rlc', 'electronics', 'physics'];
  const needsCircuitInstructions = circuitTopicHints.some(kw =>
    lowerSubject.includes(kw) || topics.some(t => t.toLowerCase().includes(kw)));

  const circuitBlock = needsCircuitInstructions && !suppressDiagrams ? `
## CIRCUIT DIAGRAM REQUIREMENTS
When generating circuit diagram questions, include a diagramConfig field in the question.

### Supported component types — use ONLY these exact strings:
${buildComponentListForPrompt()}

### When to use AC components:
- AC circuit / alternating current → use "ac_source" not "battery"
- Inductance / coil / L in circuit → use "inductor"
- Capacitance / C in circuit → use "capacitor"
- Z = R + jX or impedance block → use "impedance"
- DC circuit → use "battery"
- Current source questions → use "current_source"

### Circuit config schema:
{
  "type": "circuit",
  "gridSpacing": 80,
  "nodes": [
    {"id": "TL", "col": 0, "row": 0},
    {"id": "TR", "col": 3, "row": 0},
    {"id": "BR", "col": 3, "row": 2},
    {"id": "BL", "col": 0, "row": 2}
  ],
  "wires": [
    {"from": "BL", "to": "TL", "component": "ac_source", "label": "100V"},
    {"from": "TL", "to": "TR", "component": "impedance", "label": "Z = 10Ω"},
    {"from": "TR", "to": "BR", "component": "ammeter", "label": "I"},
    {"from": "BR", "to": "BL", "component": "wire"}
  ],
  "junctions": [],
  "showLabels": true
}

### Rules:
- Every circuit must be a closed loop
- Minimum 4 nodes, minimum 4 wires
- Every node referenced in wires must exist in nodes array
- Labels must match the values given in the question
- Use "wire" for connections with no component
- Add ammeter IN SERIES (in the main line) when current is being calculated
- Add voltmeter IN PARALLEL across the component, as its own branch with two extra nodes — NEVER place a voltmeter in series in the main loop (that is physically wrong and will render incorrectly)
- Set diagramConfig: null for phasor diagram questions (these cannot be rendered as circuits)

### Multi-loop circuit examples

**Two resistors in series with voltmeter across R2:**
Nodes: TL(0,0), TM0(2,0), TM1(4,0), TR(6,0), BR(6,2), BL(0,2), VM_BOT(4,3), VM_BOT2(6,3)
Wires: BL→TL: battery "6V", TL→TM0: resistor "R₁ = 4Ω", TM0→TM1: resistor "R₂ = 2Ω", TM1→TR: wire, TR→BR: wire, BR→BL: wire, TM0→VM_BOT: wire, VM_BOT→VM_BOT2: voltmeter "V", VM_BOT2→TM1: wire
Junctions: TM0, TM1

**Series-parallel combination (R₁ in series with R₂∥R₃):**
Nodes: TL(0,0), TM(2,0), TR(4,0), ML(2,2), MR(4,2), BL(0,2)
Wires: BL→TL: battery "12V", TL→TM: resistor "R₁ = 6Ω", TM→TR: resistor "R₂ = 4Ω", ML→MR: resistor "R₃ = 4Ω", TM→ML: wire, TR→MR: wire, MR→BL: wire
Junctions: TM, MR

**Wheatstone bridge:**
Nodes: TL(0,0), TM(2,0), TR(4,0), BL(0,2), BM(2,2), BR(4,2)
Wires: TL→TM: resistor "P", TM→TR: resistor "Q", BL→BM: resistor "R", BM→BR: resistor "S", TM→BM: galvanometer "G", TL→BL: battery "E", TR→BR: wire
Junctions: TM, BM

**Three components in series:**
Nodes: TL(0,0), TM1(2,0), TM2(4,0), TR(6,0), BR(6,2), BL(0,2)
Wires: BL→TL: battery, TL→TM1: resistor "R₁", TM1→TM2: resistor "R₂", TM2→TR: lamp "L₁", TR→BR: ammeter "A", BR→BL: wire

IMPORTANT RULES FOR MULTI-LOOP CIRCUITS:
- Every junction where wires branch MUST be listed in the junctions array
- Every node referenced in a wire must exist in the nodes array
- The circuit must form at least one complete closed loop
- Never leave a wire endpoint unconnected
- For parallel branches always add junction dots at both split and merge points
- Labels must exactly match the values given in the question
- "galvanometer" is a supported component type (renders as circle with G)
` : '';

  const deltaWyeBlock = hasDeltaWyeTopic && !suppressDiagrams ? `
## DELTA VS WYE COMPARISON DIAGRAM
For delta vs wye comparison questions:
Set diagramConfig: { "type": "delta_wye_comparison" }
No other fields needed — the diagram is static.
` : '';

  // ── BLOCK 11: CHART DATA INSTRUCTIONS ─────────────────────────────────────
  // Bar chart, pie chart, and data table appear across EVERY subject (Geography,
  // Economics, Biology, Sociology, Business, Psychology, Maths, etc.) so they are
  // ALWAYS included regardless of subject. Climate is gated to Geography. Box plot,
  // histogram, cumulative frequency, and frequency polygon are gated to maths/stats.
  const isGeographySubject =
    /geography|environmental|earth|climate|ecology|sustainability|urban|rural|geopolitics|international.?relations|development.?studies|tourism|planning/i.test(subject) ||
    topics.some(t =>
      /climate|weather|population|development|migration|ecosystem|biome|tectonic|river|coastal|rainfall|temperature|humidity|birth.?rate|death.?rate|gdp|hdi|urbanisation|demographic|land.?use|agriculture/i.test(t)
    );
  const isStatisticsSubject =
    /statistics|maths|mathematics|data.?handling|data.?science|data.?analysis|quantitative|analytics|biostatistics|research.?methods|econometrics|biometrics|actuarial|probability|machine.?learning|business.?intelligence|clinical.?trials|epidemiology|psychometrics|sports.?science|nursing|health.?science|social.?science|sociology|psychology|economics|biology|physics|chemistry|engineering|computer.?science/i.test(subject) ||
    topics.some(t =>
      /cumulative|frequency|quartile|box.?plot|median|interquartile|statistical|data.?handling|averages|spread|distribution|histogram|standard.?deviation|variance|correlation|regression|hypothesis|normal.?distribution|sampling|significance|confidence.?interval|survey|experiment|trial|measurement|dataset/i.test(t)
    );
  // Topic-level fallback: if any selected topic suggests stats charts, unlock them
  // even when the subject name does not match (e.g. "Business Analytics" → topics include "regression").
  const topicSuggestsStats = topics.some(t =>
    /histogram|box.?plot|quartile|cumulative|frequency.?polygon|normal.?distribution|standard.?deviation|regression|correlation|significance|confidence|variance|dispersion|skew|spread|outlier|percentile/i.test(t)
  );
  const shouldIncludeStatsCharts = isStatisticsSubject || topicSuggestsStats;

  // ── ALWAYS INCLUDED: bar chart, pie chart, data table ─────────────────────
  const alwaysIncludeCharts = `
## DATA TABLE, BAR CHART, AND PIE CHART — APPLY TO EVERY SUBJECT

🚨 CRITICAL — CHART/TABLE RECONSTRUCTION FOR EXTRACTED QUESTIONS 🚨
You are extracting questions from a source PDF. The source PDF may contain charts
and tables as IMAGES that the student app CANNOT display. The student will see ONLY
the JSON you produce — there is NO fallback to the original PDF chart image.

Therefore, whenever a question references a chart, table, graph, diagram or figure
(phrases like "the bar chart shows", "from the table", "the pie chart displays",
"using the graph", "complete the table"), you MUST reconstruct that chart/table
as a chart_data JSON object. If the source values are unreadable, INVENT plausible
values that make the question mathematically answerable and consistent with the
correct_answer. Never emit a question that depends on a chart without including
chart_data — that question becomes unanswerable for the student.

Required chart_data type by reference:
- Continuous point observations (elapsed time, temperature, concentration) → type: "line_chart" with finite numeric x/y data.
- "bar chart" / "column chart" / "dual bar chart" for categorical comparisons → type: "bar_chart"
- "pie chart" → type: "pie_chart"
- "table" (rows of data, frequency table, results table) → type: "data_table"
- "histogram" → type: "histogram"  (only if stats subject; else use bar_chart)
- "cumulative frequency" → type: "cumulative_frequency"
- "frequency polygon" → type: "frequency_polygon"
- "climate graph" → type: "climate_chart"
- "box plot" → type: "boxplot"

For ANY question providing tabular data for the student to read from (statistics,
survey results, experimental data, economic/geographical/biological/sociological data), include:
{
  "type": "data_table",
  "headers": ["Country", "GDP per capita"],
  "units": ["", "$"],
  "rows": [["Germany", 48200], ["France", 43500], ["Poland", 18400], ["Spain", 32100]],
  "caption": "Table 1: GDP per capita, 2023",
  "footnote": "Source: World Bank, 2023"
}
Rules: headers length must equal each row length. First column is usually a text label.
4–10 rows. Do NOT write "the table below shows" — write "Calculate the mean from the data".

ONE SOURCE OF MEASUREMENTS:
Put a results table ONLY in chart_data. No copy in question_text, context, task or table_data.
Compute the private correct_answer/mark scheme from that exact dataset. Units appear once.
Keep figure captions neutral; never emit [Graph showing ...] notes or supply an assessed peak/trend.

For continuous point measurements use:
{
  "type": "line_chart", "xKind": "time", "measurementType": "point",
  "xLabel": "Elapsed time (hours)", "yLabel": "Water uptake (cm³/hour)",
  "caption": "Figure 1: Water uptake",
  "datasets": [{ "label": "Water uptake", "data": [{"x":0,"y":5},{"x":3,"y":8},{"x":6,"y":15}] }]
}
Use actual measurement times. Do not invent point positions for interval averages or totals.
If interval summaries are intentionally assessed, explicitly declare measurementType "interval_mean" or "interval_total" and explain the intervals. Histograms remain available for frequency distributions.

For bar chart questions (comparing categorical values):
{
  "type": "bar_chart",
  "caption": "Figure 1: Brief description",
  "xLabel": "Category", "yLabel": "Value",
  "orientation": "vertical",
  "bars": [
    { "label": "A", "value": 45 },
    { "label": "B", "value": 72 }
  ]
}
For grouped bars use "grouped": [{ "groupLabel": "2020", "bars": [...] }] instead.
3–10 bars; positive values. Do NOT write "the bar chart below".

For pie chart questions (proportions, percentages, market share):
{
  "type": "pie_chart",
  "caption": "Figure 1: Brief description",
  "showPercentages": true,
  "segments": [
    { "label": "A", "value": 45 },
    { "label": "B", "value": 30 },
    { "label": "C", "value": 25 }
  ]
}
3–8 segments; values can be raw or percentages. Do NOT write "the pie chart below".

SPECIFIC CHART QUESTION PATTERNS — follow these exactly:

Pattern 1 — "The bar chart shows X. What/How many/Which...":
These are bar chart READING questions. You MUST include chart_data of type bar_chart
with realistic data values that make the question answerable.
Example: "On which day were the least books sold?" requires bar_chart data
with 5 bars (Mon-Fri) and different values so one day is clearly least.

Pattern 2 — "The pie chart shows X. (a) What fraction... (b) Calculate the angle...":
These are pie chart READING questions. You MUST include chart_data of type pie_chart
with segment values that match the question (e.g. if Blue is 90° out of 360°
then Blue segment value = 25 out of 100, or 30 out of 120).

Pattern 3 — "Complete the table and draw an accurate pie/bar chart":
These are CONSTRUCTION questions. Include table_grid for the table part
and correct_chart_data for the chart the student should draw.
Do NOT include chart_data (no chart shows during the exam).

Pattern 4 — "The dual bar chart shows X and Y from Jan to Jun":
These are grouped bar chart questions. Use chart_data of type bar_chart
with the grouped structure (not the simple bars structure).
Include realistic data for both groups across all time periods.

Pattern 5 — Survey/experiment results shown in a chart:
Always include the actual data values in chart_data.
The student must be able to read specific values from the chart to answer.
Do not use placeholder values — use values that make the question answerable.

For DRAW/CONSTRUCT chart questions ("draw a pie chart", "construct a bar chart"):
- The student cannot draw on screen — set chart_data to null
- Include correct_chart_data with the completed chart for the review page
- Example: { "correct_chart_data": { "type": "pie_chart", "segments": [...] } }

Do NOT include chart_data for concept-only questions like "Explain what the median represents".
`;

  // ── GEOGRAPHY-ONLY: climate chart ─────────────────────────────────────────
  const geographyCharts = isGeographySubject ? `
## CLIMATE GRAPH — GEOGRAPHY ONLY

For climate graph questions (Geography climate / biomes):
{
  "type": "climate_chart",
  "location": "Lagos, Nigeria",
  "tempUnit": "°C", "precipUnit": "mm",
  "months": [
    { "month": "Jan", "temperature": 27, "precipitation": 28 },
    ...exactly 12 entries Jan–Dec...
  ]
}
months MUST contain exactly 12 entries. Do NOT write "from the climate graph".
` : '';

  // ── MATHS / STATS-ONLY: box plot, histogram, cumulative frequency, polygon ─
  const statsCharts = shouldIncludeStatsCharts ? `
## BOX PLOT, HISTOGRAM, CUMULATIVE FREQUENCY, FREQUENCY POLYGON — MATHS/STATS

For questions involving box plots, five-number summaries, quartiles, or IQR, include a chart_data field:
{
  "type": "boxplot",
  "data": { "min": number, "q1": number, "med": number, "q3": number, "max": number },
  "outliers": [],
  "xLabel": "string",
  "domainX": [min_with_padding, max_with_padding]
}
Rules: min < q1 < med < q3 < max always. IQR must be > 0.
Question text must say "The box plot shows..." so the student knows a diagram is displayed.

For comparison questions with two box plots:
{
  "type": "boxplot_comparison",
  "datasets": [
    { "label": "Class A", "data": { "min": 42, "q1": 55, "med": 67, "q3": 78, "max": 95 }, "outliers": [] },
    { "label": "Class B", "data": { "min": 38, "q1": 50, "med": 71, "q3": 82, "max": 98 }, "outliers": [] }
  ],
  "xLabel": "Test scores",
  "domainX": [20, 110]
}

For histogram questions:
{
  "type": "histogram",
  "bins": [{ "lower": 0, "upper": 10, "frequency": 5 }, { "lower": 10, "upper": 20, "frequency": 12 }],
  "xLabel": "Height (cm)",
  "yLabel": "Frequency density"
}

For cumulative frequency questions (estimating median/quartiles from grouped data):
{
  "type": "cumulative_frequency",
  "caption": "Figure 1: Brief description",
  "xLabel": "Value", "yLabel": "Cumulative Frequency",
  "totalFrequency": 80,
  "showMedianLine": true, "showQuartileLines": true,
  "points": [
    { "upperBoundary": 20, "cumulativeFrequency": 5 },
    { "upperBoundary": 40, "cumulativeFrequency": 18 },
    { "upperBoundary": 60, "cumulativeFrequency": 42 },
    { "upperBoundary": 100, "cumulativeFrequency": 80 }
  ]
}
points must be ascending; cumulativeFrequency non-decreasing. Do NOT write "from the curve".

For frequency polygon questions (distribution comparisons):
{
  "type": "frequency_polygon",
  "xLabel": "Value", "yLabel": "Frequency",
  "classes": [
    { "lowerBoundary": 140, "upperBoundary": 150, "frequency": 8 },
    { "lowerBoundary": 150, "upperBoundary": 160, "frequency": 15 }
  ]
}
For two groups use "datasets": [{ "label": "A", "classes": [...] }, ...].
Equal class widths. Do NOT write "from the frequency polygon".

Do NOT include chart_data for concept-only questions like "Explain what the median represents".
` : '';

  // Combine — bar/pie/table always included; climate gated to geo; stats charts gated to maths.
  const chartDataBlock = `${alwaysIncludeCharts}${geographyCharts}${statsCharts}`;


  // ── DIFFICULTY CALIBRATION (ported from generate-practice-questions) ──────
  // Exams have no flat difficulty column — derive from qualification level.
  // A-Level / IB / AP / university → 'hard'; GCSE → 'medium'; else 'medium'.
  const lvl = (educationalLevel || '').toLowerCase();
  const examDifficulty = /a-?level|a\s*level|ib\b|ap\b|advanced\s*placement|pre-u|university|undergrad|hl\b|college_16_18/.test(lvl)
    ? 'hard'
    : /gcse|igcse|ks4|secondary_14_16/.test(lvl)
      ? 'medium'
      : 'medium';
  const dedicatedBiologyScope = params.scope?.courseId === EDEXCEL_ALEVEL_BIOLOGY_B_ID || params.scope?.courseId === AQA_ALEVEL_BIOLOGY_ID || params.scope?.courseId === OCR_ALEVEL_BIOLOGY_ID || params.scope?.courseId === WJEC_BIOLOGY_ID || params.scope?.courseId === OCR_21C_BIOLOGY_ID || params.scope?.courseId === OCR_GATEWAY_BIOLOGY_ID || params.scope?.courseId === EDEXCEL_BIOLOGY_ID || isAqaPaper2(params.scope ?? {});
  let difficultyBlock = dedicatedBiologyScope ? biologyScopeInstructions(params.scope!) : buildExamDifficultyInstructions(examDifficulty, subject, educationalLevel);
  // A-level calibration: match the register and demand of real board papers,
  // not generic quiz questions.
  if (params.scope?.courseId !== EDEXCEL_ALEVEL_BIOLOGY_B_ID && /a[-_ ]?level|level ?3|16[-_]?18/i.test(String(educationalLevel || ''))) {
    difficultyBlock += `\n## A-LEVEL CALIBRATION
Match genuine AQA/Edexcel/OCR A-level standard:
- Use board command verbs matched to marks: 1-2 marks = state/identify; 3-4 = explain/analyse with developed points; 6+ = assess/evaluate/"to what extent", expecting a supported judgement.
- Include at least one extended-response question (9+ marks) requiring a structured argument with a conclusion, unless the requested structure forbids it.
- Data/figure questions should demand manipulation or interpretation (calculate a change, compare distributions, suggest reasons), not just reading a value.
- Avoid GCSE-level recall phrasing; every question should require application, analysis or evaluation appropriate to 16-18 study.
- QUANTIFICATION: every figure/data question must end with "Support your answer with data from the figure." — full marks must require citing specific values, not general description.
- SYNOPTIC LINKS: include at least one question bridging two topics from the topic list (e.g. linking global systems to hazards), as real A-level papers do.
- AO3 DENSITY: several questions should use "Assess", "Examine", "Discuss" or "To what extent" and demand a balanced argument with a supported conclusion — not only the final question.
- CASE STUDIES: evaluation questions should say "with reference to an example/case study you have studied."
- PAPER ARCHITECTURE (hard constraint): AT MOST ONE 15-20 mark essay and AT MOST TWO 9-mark extended responses per paper; most questions carry 1-6 marks; total around 60 marks unless the requested count demands more.
- MODULE ISOLATION: draw questions from AT MOST 3 curriculum modules of the topic scope; NEVER mix physical-geography modules (cycles, hazards, coasts, glaciation) with human-geography modules (global systems, changing places, urban) in one paper — pick one component and stay in it.`;
  }
  const subjectSpecificBlock = dedicatedBiologyScope ? biologyScopeInstructions(params.scope!) : getSubjectSpecificInstructions(subject, examBoard, educationalLevel);

  // ── ASSEMBLE USER PROMPT ──────────────────────────────────────────────────
  const studiedTextsBlock = buildStudiedTextsPrompt(Array.isArray(studiedTexts) ? studiedTexts : []);
  if (studiedTextsBlock) console.log('[texts] studied-texts block active');
  const bpValidation = validatePaperBlueprint(paperBlueprint);
  const blueprintBlock = bpValidation.ok && bpValidation.blueprint ? buildBlueprintPrompt(bpValidation.blueprint) : '';
  if (blueprintBlock) console.log(`[blueprint] active: ${bpValidation.totalQuestions} questions, ${bpValidation.totalMarks} marks`);

  const antiInlineBlock = insertPromptBlock && insertPromptBlock.length > 0
    ? `\n## INSERT SEPARATION (MANDATORY)\nThe stimulus (extract/passage/source/data) is printed in a SEPARATE resource insert the student reads alongside the paper. NEVER reproduce the stimulus text inside any question's text, and never open a question with "Read the following extract…" followed by the passage. Questions refer to it as "the source" or "Figure N" and quote at most a short phrase. Question 1 must be the paper's first ACTUAL question, not a container for the text.\n`
    : '';
  if (antiInlineBlock) console.log('[insert] anti-inline contract active');

  const userPrompt = [
    antiInlineBlock,
    blueprintBlock,
    studiedTextsBlock,
    insertPromptBlock,
    contextBlock,
    subjectRulesBlock,
    difficultyBlock,
    EXAM_QUALITY_RULES,
    subjectSpecificBlock,
    originalStructurePromptBlock,
    sectionBlueprintPromptBlock,
    questionCountBlock,
    mcqRulesBlock,
    writtenRulesBlock,
    mediaInstruction,
    markCapInstruction,
    cognitiveMixInstruction,
    suppressionNotice,
    nodalAnalysisInstruction,
    sourceBlock,
    topicTagBlock,
    graphBlock,
    MULTI_PART_GRAPH_INSTRUCTIONS,
    circuitBlock,
    dedicatedBiologyScope ? "" : buildBiologyInstructions(subject, educationalLevel),
    buildMathsInstructions(subject),
    (/physics|physical\s*science|natural\s*science|\bscience\b|combined\s*science|gcse\s*science|a[\s-]level\s*science|triple\s*science|optics|electronics|engineering|igcse\s*physics|ib\s*physics|ap\s*physics/i.test(subject) && !suppressDiagrams) ? buildPhysicsInstructions() : '',
    deltaWyeBlock,
    chartDataBlock,
    outputBlock,
  ].filter(s => s.trim().length > 0).join('\n\n');

  return { systemPrompt, userPrompt };
}

// Track which model was actually used for logging
let modelUsed = 'google/gemini-2.5-flash';

async function callAI(apiKey: string, systemPrompt: string, userPrompt: string, hasResourcePack: boolean, aiBudget: AiCallBudget, purpose = 'generation') {
  // ── OPTIMISATION 4: Always try Flash first, only upgrade to Pro on failure ──
  try {
    console.log('Attempting generation with gemini-2.5-flash');
    const result = await callAIWithModel(apiKey, systemPrompt, userPrompt, hasResourcePack, 'google/gemini-2.5-flash', aiBudget, purpose);
    if (result?.questions && result.questions.length > 0) {
      console.log('Flash generation successful');
      modelUsed = 'google/gemini-2.5-flash';
      return result;
    }
    console.log('Flash returned no questions — upgrading to Pro');
  } catch (flashError: any) {
    if (flashError instanceof AiBudgetExhaustedError || flashError instanceof GenerationResponseError && flashError.terminal) throw flashError;
    console.log('Flash failed — upgrading to Pro:', generationFailureDetail(flashError));
  }

  // Only reach here if Flash failed
  console.log('Attempting generation with gemini-2.5-pro');
  modelUsed = 'google/gemini-2.5-pro';
  const fallbackPrompt = userPrompt + '\nOUTPUT ENVELOPE: Return {"questions":[...]} with one object per requested scored part. Keep the saved numbering, resources, tasks and private keys; do not omit parts or change the plan.';
  return await callAIWithModel(apiKey, systemPrompt, fallbackPrompt, hasResourcePack, 'google/gemini-2.5-pro', aiBudget, purpose);
}

function callAIWithModel(apiKey: string, systemPrompt: string, userPrompt: string, hasResourcePack: boolean, model: string, aiBudget: AiCallBudget, purpose = 'generation') {
  return requestExamModel(apiKey, systemPrompt, userPrompt, hasResourcePack, model, aiBudget, purpose, {
    maxTokens: 32000,
    parse: parseGenerationContent,
  });
}

async function requestExamModel<T>(
  apiKey: string,
  systemPrompt: string,
  userPrompt: string,
  hasResourcePack: boolean,
  model: string,
  aiBudget: AiCallBudget,
  purpose: string,
  output: { maxTokens: number; timeoutMs?: number; parse: (content: unknown, finish: unknown) => T },
): Promise<T> {
  console.log(`AI model selected: ${model}`);
  aiBudget.reserve(`${purpose} (${model})`);
  const started = Date.now();

  let resp: Response;
  try {
    resp = await fetch('https://ai.gateway.lovable.dev/v1/chat/completions', {
      method: 'POST',
      // Every call ends with this run's time, so a stalled provider cannot outlive the worker.
      signal: AbortSignal.timeout(Math.max(1, Math.min(output.timeoutMs ?? Infinity, aiBudget.remainingMs))),
      headers: { 'Authorization': `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        messages: [{ role: 'system', content: systemPrompt }, { role: 'user', content: userPrompt }],
        max_tokens: output.maxTokens,
        temperature: hasResourcePack ? 0.1 : 0.8,
        response_format: { type: 'json_object' },
      }),
    });
  } catch (error) {
    aiBudget.record({ purpose, model, ok: false, promptTokens: 0, completionTokens: 0, ms: Date.now() - started });
    throw new GenerationResponseError('provider_transport_error', 'The AI provider request could not complete.');
  }

  if (!resp.ok) {
    aiBudget.record({ purpose, model, ok: false, status: resp.status, promptTokens: 0, completionTokens: 0, ms: Date.now() - started });
    throw providerHttpError(resp.status, model);
  }

  let data: any;
  try { data = await resp.json(); }
  catch {
    aiBudget.record({purpose, model, ok: false, status: resp.status, promptTokens: 0, completionTokens: 0, ms: Date.now() - started});
    throw new GenerationResponseError('invalid_gateway_response', `${model} returned HTTP ${resp.status} without a valid JSON gateway response.`);
  }
  const finishReason = data?.choices?.[0]?.finish_reason ?? 'unknown';
  const tokens = usageTokens(data?.usage);
  aiBudget.record({ purpose, model, ok: true, status: resp.status, finishReason, ...tokens, ms: Date.now() - started });
  if (finishReason === 'length') console.warn(`[ai] ${purpose}: response hit the output limit`);
  try {
    if (data?.choices?.[0]?.message?.refusal || finishReason === 'content_filter') {
      throw new GenerationResponseError('provider_refusal', 'The provider declined to return question content.');
    }
    return output.parse(data?.choices?.[0]?.message?.content, finishReason);
  } catch (error) {
    // Include safe transport metadata, never raw output, prompts or keys.
    const finish = typeof finishReason === 'string' && /^[a-z_]{1,32}$/.test(finishReason) ? finishReason : 'unknown';
    throw new GenerationResponseError(error instanceof GenerationResponseError ? error.code : 'invalid_provider_response',
      `${model}, finish_reason=${finish}. ${error instanceof GenerationResponseError ? error.detail : generationFailureDetail(error)}`);
  }
}

/**
 * Writes a guided paper in bounded batches of whole parent groups, then
 * completes anything still missing. Batch instructions state the whole-paper
 * plan as context and list only the parts required in that response. Accepted
 * parts and their canonical resource data are handed to later batches so
 * siblings stay consistent; duplicates, out-of-batch and unplanned rows are
 * rejected rather than renumbered into a gap.
 */
async function generateGuidedPaper(
  plan: PaperPlan,
  apiKey: string,
  systemPrompt: string,
  wholePaperPrompt: string,
  promptSuffix: string,
  hasResourcePack: boolean,
  aiBudget: AiCallBudget,
  guidedStimulus: GuidedStimulus[] = [],
  progress?: { rows: any[]; save(rows: any[]): Promise<void>; pause(): void },
): Promise<any[]> {
  const produced = new Map<string, any>();
  let lastBatchIssue = 'No response matched the saved part identities.';
  const identityRejections = new Map<string, MergeRejection[]>();
  const stimulusRejections = new Map<string, string>();
  const visualRows=await seededVisualRows(plan);
  for(const row of visualRows)produced.set(plannedPartKey(row.question_number),row);
  // Parts saved by an earlier run of this generation are kept as accepted, so
  // only what is still missing is requested again.
  const visualKeys = new Set(produced.keys());
  const plannedKeys = new Set(plan.parts.map(part => plannedPartKey(part.questionNumber)));
  for (const row of progress?.rows ?? []) {
    const key = plannedPartKey(String(row?.question_number ?? ''));
    if (plannedKeys.has(key) && !produced.has(key)) produced.set(key, row);
  }
  const saveProgress = async () => {
    if (progress) await progress.save([...produced].filter(([key]) => !visualKeys.has(key)).map(([, row]) => row));
  };
  const batches = planGroupBatches(plan.parts.filter(p=>!(p as VisualPlannedPart).visualAssignment), MAX_PARTS_PER_BATCH);

  const siblingsFor = (batch: { parentId: string }[]) => {
    const parents = new Set(batch.map(part => part.parentId));
    const related = plan.parts.filter(part => parents.has(part.parentId));
    return related
      .map(part => produced.get(plannedPartKey(part.questionNumber)))
      .filter(Boolean)
      .map((row: any) => ({ question_number: String(row.question_number), marks: row.marks,
        question_text: row.question_text, chart_data: row.diagram_config ?? row.chart_data ?? null }));
  };

  const runBatch = async (batch: any[], label: string): Promise<number> => {
    const siblings = siblingsFor(batch);
    const basePrompt = (batches.length === 1 && !siblings.length)
      ? wholePaperPrompt
      : biologyBatchInstructions(plan, batch, { siblings }) + '\n' + promptSuffix;
    const typeNotes = plannedResourceTypeNotes(batch);
    const visualContext=visualRows.length?'\nIMMUTABLE VISUAL SIBLINGS (already authored; do not replace or return these rows). All other parts must remain independently answerable using their own supplied resources. Do not add claims about features of these images, invent another image, or require their labels to answer a different scored part:\n'+JSON.stringify(visualRows.map(r=>({question_number:r.question_number,question_text:r.question_text,resource:r.diagram_config}))):'';
    const previous = [...new Set(batch.map(p => p.parentId))].flatMap(parent => identityRejections.get(parent) ?? []);
    const statisticsNotes=ocrPaper3StatisticsInstructions(plan,batch,'chart_data');
    const sharedNotes=paper3SharedDataInstructions(plan,batch,'chart_data');
    const batchParents = new Set(batch.map((p: any) => p.parentId));
    const elsewhere = plan.parts.filter(p => !batchParents.has(p.parentId))
      .map(p => produced.get(plannedPartKey(p.questionNumber))).filter(Boolean);
    const covered = isGenericPlan(plan) ? coveredTasksNote(elsewhere) : '';
    const stimulusNotes = guidedStimulusInstructions(guidedStimulus, batch);
    const rejectedStimulus = batch.map(part => stimulusRejections.get(plannedPartKey(part.questionNumber))).filter(Boolean);
    const prompt = [basePrompt, typeNotes, statisticsNotes, sharedNotes, visualContext, covered, stimulusNotes,
      ...rejectedStimulus, batchIdentityInstructions(batch, previous)].filter(Boolean).join('\n');
    let data: any;
    try {
      data = await callAI(apiKey, systemPrompt, prompt, hasResourcePack, aiBudget, label);
    } catch (error) {
      if (error instanceof AiBudgetExhaustedError || error instanceof GenerationResponseError && error.terminal) throw error;
      lastBatchIssue = generationFailureDetail(error);
      console.error(`[plan] ${label} failed: ${(error as Error).message}`);
      return 0;
    }
    const rows = Array.isArray(data?.questions) ? data.questions.map(normalizeGeneratedQuestion) : [];
    const pending = batch.filter(part => !produced.has(plannedPartKey(part.questionNumber)));
    const { added: merged, rejections } = mergeBatchRows(produced, rows, batch, plan);
    let added = merged;
    for (const part of pending) {
      const key = plannedPartKey(part.questionNumber);
      const row = produced.get(key);
      if (!row || !isGenericPlan(plan)) continue;
      const issues = guidedStimulusIssues(guidedStimulus, plan, row);
      if (issues.length) {
        const issue = `Q${part.questionNumber} shared stimulus needs correction: ${issues.map(defect => defect.detail).join(' ')}`;
        stimulusRejections.set(key, issue);
        produced.delete(key);
        added--;
      } else {
        stimulusRejections.delete(key);
      }
    }
    for (const parent of new Set(batch.map(p => p.parentId))) {
      if (rejections.length) identityRejections.set(parent,rejections);
      else identityRejections.delete(parent);
    }
    if (added === 0) lastBatchIssue = `unmatched_planned_parts: No rows matched this batch's ${batch.length} saved parts; ${rejections.length} row(s) rejected (${[...new Set(rejections.map(r => r.code))].join(', ')}). ${batchIdentityDiagnostic(batch,rejections)}`;
    if (rejections.length) console.warn(`[plan] ${label} rejected ${rejections.length} row(s): ${describeRejections(rejections)}`);
    console.log(`[plan] ${label} accepted ${added}/${batch.length} planned part(s)`);
    // Save at once: later batches can stall or the worker can stop, and the
    // parts accepted so far must survive either.
    if (added > 0) await saveProgress();
    return added;
  };

  try {
    for (const [index, planned] of batches.entries()) {
      const batch = planned.filter(part => !produced.has(plannedPartKey(part.questionNumber)));
      if (!batch.length) { console.log(`[plan] batch ${index + 1}/${batches.length} already saved`); continue; }
      await runBatch(batch, `batch ${index + 1}/${batches.length} [${batch.map(p => p.questionNumber).join(',')}]`);
    }

    // Completion rounds: request only what is still missing, grouped by parent
    // so a partially written group is finished with its siblings in context.
    for (let round = 1; round <= MAX_COMPLETION_ROUNDS; round++) {
      const missing = missingPlannedParts(plan, produced);
      if (!missing.length) break;
      const batch = planGroupBatches(missing, COMPLETION_BATCH_SIZE)[0];
      const added = await runBatch(batch, `completion round ${round} [${batch.map(p => p.questionNumber).join(',')}]`);
      if (added === 0) {
        console.warn(`[plan] completion round ${round} made no progress; stopping before the validation gate`);
        break;
      }
    }
  } catch (error) {
    if (!(error instanceof AiBudgetExhaustedError)) throw error;
    lastBatchIssue += ` ${error.message}`;
    console.error(`[plan] ${error.message}. ${aiBudget.summary()}`);
  }

  const stillMissing = missingPlannedParts(plan, produced);
  if (stillMissing.length) progress?.pause();
  if (stimulusRejections.size)
    throw new GenerationResponseError('invalid_shared_stimulus_reference', [...stimulusRejections.values()].slice(0, 5).join(' '));
  if (guidedStimulus.length) {
    const issues = guidedStimulusPaperIssues(guidedStimulus, plan, [...produced.values()]);
    if (issues.length)
      throw new GenerationResponseError('invalid_shared_stimulus', describeDefects(issues, [...produced.values()]));
  }
  if (stillMissing.length) console.warn(`[plan] still missing after batching: ${stillMissing.map(p => p.questionNumber).join(', ')} (${aiBudget.summary()})`);
  if (!produced.size) throw new GenerationResponseError('no_usable_questions', lastBatchIssue);
  // Resolve only explicit references after completion, when recovered sibling
  // tables are available. Reject broken references before alias collapse can
  // hide them; no missing resource or conflicting cell is filled. Ordinary
  // complete-table conflicts still go through bounded full-group repair.
  const shared=expandPaper3SharedTables([...produced.values()],plan);
  if(shared.diagnostics.length)throw new GenerationResponseError('invalid_shared_dataset_reference',shared.diagnostics.map(d=>`Q${d.partNumber}: ${d.detail}`).join('; '));
  return expandComprehensionReferences(shared.rows);
}

// ── OPTIMISATION 2: Quality scoring function ──
function scoreGenerationQuality(
  questions: any[],
  params: { desiredMcqCount: number; desiredWrittenCount: number; subject: string; isCustomNiche: boolean; }
): number {
  if (!questions || questions.length === 0) return 0;
  let score = 100;

  const totalDesired = params.desiredMcqCount + params.desiredWrittenCount;
  if (totalDesired > 0 && questions.length / totalDesired < 0.8) score -= 25;

  const mcqQuestions = questions.filter(q => q.question_type === 'mcq');
  const brokenMcq = mcqQuestions.filter(q =>
    !q.options || !Array.isArray(q.options) || q.options.length !== 4 || !q.correct_answer
  );
  if (brokenMcq.length > 0) score -= (brokenMcq.length / Math.max(mcqQuestions.length, 1)) * 30;

  const missingAnswers = questions.filter(q => !q.correct_answer);
  if (missingAnswers.length > 0) score -= (missingAnswers.length / questions.length) * 25;

  // A scored part with context but no assessed task is the worst defect there
  // is: it used to score 100/100 because an answer field happened to exist.
  const contextOnly = questions.filter(q =>
    Number(q.marks ?? 0) > 0 && !hasAssessedTask(q.task || q.question_text || '')
  );
  if (contextOnly.length > 0) score -= (contextOnly.length / questions.length) * 60;

  if (params.isCustomNiche) {
    const mathsPatterns = [/\bP\(X\s*[=<>]/, /binomial|poisson|normal distribution/i, /\blet\s+X\b/i];
    const contaminated = questions.filter(q => mathsPatterns.some(p => p.test(proseOnly(q.question_text ?? ''))));
    if (contaminated.length > 0) score -= contaminated.length * 15;
  }

  return Math.max(0, Math.round(score));
}

async function regenerateQuestions(questions: any[], supabase: any, apiKey: string, hasResourcePack: boolean = false, resourceContext: string = '', subjectId: string = '', isCustomNiche: boolean = false, questionType: 'mcq' | 'short_answer' | 'long_form' | 'mixed' = 'mixed', scope: BiologyScope = {}) {
  // Group questions by root_question_number so sibling sub-parts are regenerated TOGETHER
  const grouped: Record<string, any[]> = {};
  for (const q of questions) {
    const root = q.root_question_number || q.parent_question_number || q.question_number;
    if (!grouped[root]) grouped[root] = [];
    grouped[root].push(q);
  }

  const rootKeys = Object.keys(grouped).slice(0, 10); // Limit to prevent timeout

  for (const rootNum of rootKeys) {
    const siblings = grouped[rootNum];
    siblings.sort((a: any, b: any) => String(a.question_number).localeCompare(String(b.question_number)));

    const siblingsSummary = siblings.map((s: any) =>
      `  Part ${s.question_number}: "${s.question_text}" [${s.marks} marks, type: ${s.question_type}]`
    ).join('\n');

    const regenPrompt = `
${questionPresentation}
You are rewriting exam questions about "${subjectId}".
Write completely new questions — do not copy the originals.
Keep the same question type, mark allocation, and topic as the originals.
${biologyScopeInstructions(scope)}

${isCustomNiche ? `All questions must be about "${subjectId}" only. No mathematics, statistics, or unrelated content.` : ''}

${questionType === 'mcq' ? `
These are MCQ questions. Every rewritten question must:
- Start with: What, Which, Identify, Select, According to, How, When, Where
- NEVER start with: State, Describe, Explain, Calculate, Discuss, Outline, Evaluate
- Have exactly 4 plausible options
- Have one clearly correct answer that matches an option exactly
- Be completely self-contained
` : `
These are written questions. Use appropriate command verbs.
Keep the same mark allocation.
`}

Original questions to rewrite:
${siblingsSummary}

${hasResourcePack && resourceContext ? `Source context:\n${resourceContext.slice(0, 3000)}` : ''}

Return a JSON array only:
[{"question_number": "1", "question_text": "rewritten question here", "options": ${questionType === 'mcq' ? '[\"opt A\", \"opt B\", \"opt C\", \"opt D\"]' : 'null'}, "correct_answer": "...", "mark_scheme": "..."}]
`;

    try {
      const resp = await fetch('https://ai.gateway.lovable.dev/v1/chat/completions', {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'google/gemini-2.5-flash',
          messages: [{ role: 'user', content: regenPrompt }],
          temperature: questionType === 'mcq' ? 0.3 : 0.5,
          response_format: { type: 'json_object' },
        }),
      });

      if (resp.ok) {
        const data = await resp.json();
        let content = data.choices?.[0]?.message?.content?.trim() || '';
        content = content.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();

        let parsed: any[];
        try {
          const raw = JSON.parse(content);
          parsed = Array.isArray(raw) ? raw : (raw.questions || raw.parts || Object.values(raw)[0]);
          if (!Array.isArray(parsed)) throw new Error('Not array');
        } catch {
          console.error(`Failed to parse regen response for Q${rootNum}`);
          continue;
        }

        // Match regenerated texts back to original sub-parts
        for (let i = 0; i < siblings.length && i < parsed.length; i++) {
          const newText = parsed[i]?.question_text?.trim();
          const newAnswer = typeof parsed[i]?.correct_answer === 'string'
            ? parsed[i].correct_answer.trim()
            : (typeof parsed[i]?.mark_scheme === 'string' ? parsed[i].mark_scheme.trim() : '');
          // A rewritten question MUST arrive with its rewritten answer/mark
          // scheme. Keeping the previous key against new wording produced
          // silently wrong papers, so a text-only rewrite is discarded.
          if (newText && newText.length > 10 && !newAnswer) {
            console.warn(`Discarding regeneration of Q${siblings[i].question_number}: no matching answer returned`);
            continue;
          }
          if (newText && newText.length > 10) {
            const updatePayload: any = {
              original_question_text: siblings[i].question_text,
              question_text: newText,
              correct_answer: newAnswer,
              generation_status: 'ai_generated',
            };

            if (parsed[i]?.options && Array.isArray(parsed[i].options) && parsed[i].options.length) {
              updatePayload.options = parsed[i].options;
            }

            await supabase.from('exam_question_drafts').update(updatePayload).eq('id', siblings[i].id);
            console.log(`Regenerated Q${siblings[i].question_number} (grouped with Q${rootNum})`);
          }
        }
      }
    } catch (e) { console.error('Regen failed for Q' + rootNum, e); }
  }
}

function normalizeQNum(qNum: string): string {
  const match = String(qNum || '').match(/^(\d+)([a-z]?)(?:\(([ivx]+)\))?$/i);
  if (!match) return String(qNum || '').padStart(10, '0');
  const [, num, letter, roman] = match;
  const romanMap: Record<string, number> = { i: 1, ii: 2, iii: 3, iv: 4, v: 5 };
  return `${num.padStart(3, '0')}${letter ? `_${letter}` : ''}${roman ? `_${romanMap[roman.toLowerCase()] || 0}` : ''}`;
}

// ── Answerability gate + group repair ──────────────────────────────────────
// Defect codes, stable part ids and the structural task test live in
// _shared/question-contract-validator.ts so extraction, sanitisation and the
// draft-to-exam boundary all apply the identical rule.

const MAX_ATTEMPTS_PER_GROUP = 3;
const MAX_REPAIR_CALLS_PER_REQUEST = 8;
const MAX_REPETITION_REPAIRS = 2;
// Whole-request ceilings shared by batched generation, completion, Flash/Pro
// fallbacks and repairs. The per-group repair limits above are unchanged.
const MAX_AI_CALLS_PER_REQUEST = 26;
const MAX_AI_MS_PER_REQUEST = 9 * 60 * 1000;
// One worker is stopped by the platform after about 400 seconds, so a single
// run takes at most this slice of the whole-request time and then hands over
// to a fresh worker, which resumes from the saved batches.
const MAX_AI_MS_PER_RUN = 5 * 60 * 1000;
const MIN_CONTINUATION_MS = 30 * 1000;
const MAX_PARTS_PER_BATCH = 10;
const COMPLETION_BATCH_SIZE = 6;
const MAX_COMPLETION_ROUNDS = 6;



async function enforceAnswerability(
  draftId: string,
  supabase: any,
  apiKey: string,
  subject: string,
  plan: PaperPlan | null = null,
  scope: BiologyScope = {},
  aiBudget: AiCallBudget,
  physicsGeneration = false,
  physicsPlan: PhysicsPaperPlan | null = null,
  guidedStimulus: GuidedStimulus[] = [],
  pauseIfResumable: (stage: string) => void = () => {},
  otherResources: unknown[] = [],
): Promise<void> {
  const sharedResources = [...guidedStimulus, ...otherResources];
  const planExpectations = { scope, plan, sharedResources, physicsGeneration, physicsPlan, ...(plan ? { expectedTotalMarks: plan.totalMarks, expectedPartCount: plan.partCount } : {}) };
  const load = async () => {
    const { data, error } = await supabase.from('exam_question_drafts').select('*').eq('exam_id', draftId);
    if (error) throw new Error(`Answerability gate could not read drafts: ${error.message}`);
    return data ?? [];
  };

  // Deterministic reconciliation against the guided plan. The model routinely
  // returns a few surplus parts / marks; no amount of text rewriting can fix a
  // count or total, so trim and re-mark BEFORE validating instead of burning
  // repair calls on an unrepairable defect.
  const reconcileToPlan = async (rows: any[]): Promise<boolean> => {
    if (!plan || isGenericPlan(plan) || packForBiologyPlan(plan).generation.strategy === 'contract_only') return false;
    const parentOf = (n: string) => String(n || '').match(/^\d+/)?.[0] ?? '0';
    const byParent = new Map<string, any[]>();
    for (const r of rows) {
      const key = parentOf(r.question_number);
      if (!byParent.has(key)) byParent.set(key, []);
      byParent.get(key)!.push(r);
    }
    const plannedByParent = new Map<string, any[]>();
    for (const p of plan.parts) {
      const key = parentOf(p.questionNumber);
      if (!plannedByParent.has(key)) plannedByParent.set(key, []);
      plannedByParent.get(key)!.push(p);
    }

    const toDelete: string[] = [];
    const toRemark: Array<{ id: string; marks: number }> = [];
    for (const [parent, group] of byParent) {
      group.sort((a: any, b: any) => normalizeQNum(a.question_number).localeCompare(normalizeQNum(b.question_number)));
      const planned = plannedByParent.get(parent) ?? [];
      group.forEach((row: any, i: number) => {
        const want = planned[i];
        if (!want) { toDelete.push(row.id); return; }
        if (Number(row.marks ?? 0) !== want.marks) toRemark.push({ id: row.id, marks: want.marks });
      });
    }
    if (!toDelete.length && !toRemark.length) return false;
    if (toDelete.length) {
      const { error } = await supabase.from('exam_question_drafts').delete().in('id', toDelete);
      if (error) throw new Error(`Plan reconciliation could not remove surplus parts: ${error.message}`);
    }
    for (const r of toRemark) {
      const { error } = await supabase.from('exam_question_drafts').update({ marks: r.marks }).eq('id', r.id);
      if (error) throw new Error(`Plan reconciliation could not set marks: ${error.message}`);
    }
    console.log(`[plan] reconciled to contract: removed ${toDelete.length} surplus part(s), re-marked ${toRemark.length} part(s)`);
    return true;
  };

  const persistCanonicalResources = async (rows: any[]) => {
    for (const row of rows) {
      const resources = resolveQuestionResources(row);
      if (resources.issues.length) throw new Error('Cannot save inconsistent resources.');
      const updates: any = {};
      if (resources.text !== row.question_text) updates.question_text = resources.text;
      if (resources.table && row.diagram_config?.type === 'data_table' && row.table_data) updates.table_data = null;
      if (Object.keys(updates).length) {
        const { error } = await supabase.from('exam_question_drafts').update(updates).eq('id', row.id).eq('exam_id', draftId);
        if (error) throw new Error('Canonical resources could not be saved: ' + error.message);
      }
    }
  };
  // Deterministically clean trivially fixable figure payloads (numeric strings,
  // duplicated x readings) before spending any repair call on them.
  const normaliseCharts = async (rows: any[]): Promise<boolean> => {
    let any = false;
    for (const row of rows) {
      const updates: any = {};
      for (const field of ['diagram_config', 'options']) {
        const value = row[field];
        if (!isResourceChart(value)) continue;
        const { chart, changed } = coerceChart(value);
        if (changed) updates[field] = chart;
      }
      if (Object.keys(updates).length) {
        const { error } = await supabase.from('exam_question_drafts').update(updates).eq('id', row.id).eq('exam_id', draftId);
        if (error) throw new Error('Figure data could not be normalised: ' + error.message);
        any = true;
      }
    }
    if (any) console.log('[resources] normalised numeric figure data before validation');
    return any;
  };

  let drafts = await load();
  if (await reconcileToPlan(drafts)) drafts = await load();
  if (await normaliseCharts(drafts)) drafts = await load();
  const validateStructural = (rows: any[]) => validateQuestionCandidates(rows, {...planExpectations, checkRepetition: false});
  let result = validateStructural(drafts);
  const stimulusIssues = (rows: any[]) => plan && isGenericPlan(plan)
    ? guidedStimulusPaperIssues(guidedStimulus, plan, rows) : [];
  const repairStimulusInstructions = (group: any[]) => {
    if (!plan || !guidedStimulus.length) return '';
    const numbers = new Set(group.map(row => plannedPartKey(row.question_number)));
    return guidedStimulusInstructions(guidedStimulus,
      plan.parts.filter(part => numbers.has(plannedPartKey(part.questionNumber))));
  };

  // Bounded whole-group repetition repair. Structural checks are preserved;
  // unresolved known repetitions remain blocking at the final/publication gate.
  const reduceRepetition = async (current: any[]): Promise<any[]> => {
    let rows = current;
    if ((!plan || !isGenericPlan(plan)) && !physicsGeneration) return rows;
    for (let call = 0; call < MAX_REPETITION_REPAIRS; call++) {
      const repeats = repeatedConceptDefects(rows, plan ?? undefined);
      if (!repeats.length || aiBudget.exhausted()) break;
      console.warn(`[repetition] ${repeats.map(r => r.detail).join(' | ')}`);
      const target = rows.find((r: any) => String(r.id ?? r.question_number) === repeats[0].partId);
      if (!target) break;
      const groupId = String(target.root_question_number ?? target.parent_question_number ?? String(target.question_number).match(/^\d+/)?.[0]);
      const group = rows.filter((d: any) => String(d.root_question_number ?? d.parent_question_number ?? String(d.question_number).match(/^\d+/)?.[0]) === groupId);
      const ids = new Set(group.map((r: any) => String(r.id ?? r.question_number)));
      const groupRepeats = repeats.filter(r => ids.has(r.partId));
      aiBudget.reserve(`repetition group ${groupId}`);
      let outcome;
      try {
        outcome = await requestQuestionRepair({
          group, subject, scope, plan, physicsGeneration,
          defects: groupRepeats.map(r => `Q${rows.find((x: any) => String(x.id ?? x.question_number) === r.partId)?.question_number}: repeated_concept — ${r.detail}`).join('; '),
          mode: 'full_group',
          coveredTasks: coveredTasksNote(rows.filter((row: any) => !ids.has(String(row.id ?? row.question_number)))),
          sharedStimulus: repairStimulusInstructions(group),
          timeoutMs: aiBudget.remainingMs,
          targetNumbers: new Set<string>(group.filter((r: any) => groupRepeats.some(d => d.partId === String(r.id ?? r.question_number))).map((r: any) => String(r.question_number))),
        }, apiKey);
      } catch (e) { console.warn(`[repetition] repair call failed: ${(e as Error).message}`); break; }
      if (outcome.transportRecord) aiBudget.record({...outcome.transportRecord,purpose:`repetition group ${groupId}`});
      if (!outcome.ok) { console.warn(`[repetition] repair rejected (${outcome.phase}): ${describeRepairDiagnostics(outcome.diagnostics)}`); break; }
      const proposed = rows.map((r: any) => ({ ...r, ...(outcome.replacements[String(r.question_number)] ?? {}) }));
      const stillOk = validateStructural(proposed).ok && !stimulusIssues(proposed).length;
      const fewer = repeatedConceptDefects(proposed, plan ?? undefined).length < repeats.length;
      if (!stillOk || !fewer) { console.warn('[repetition] proposed fix not used (would break the paper or did not remove the repeat)'); break; }
      await saveQuestionRepairs(supabase, draftId, group, outcome.replacements);
      rows = await load();
    }
    return rows;
  };

  const finishQuality = async (rows: any[], structuralRepairCalls: number) => {
    const reduced = await reduceRepetition(rows);
    const sharedIssues = stimulusIssues(reduced);
    if (sharedIssues.length)
      throw new GenerationResponseError('invalid_shared_stimulus', describeDefects(sharedIssues, reduced));
    const final = validateQuestionCandidates(reduced, planExpectations);
    if (!final.ok) {
      const message = `Generation failed the final quality gate after ${structuralRepairCalls} structural repair call(s) [${aiBudget.summary()}]: ${describeDefects(final.defects, reduced)}`;
      await supabase.from('exams').update({extraction_status:'failed',extraction_error:message.slice(0,1000)}).eq('id',draftId);
      throw new Error(message);
    }
    await persistCanonicalResources(reduced);
  };
  if (result.ok) {
    await finishQuality(drafts, 0);
    console.log(`Answerability gate passed (contract v${CONTRACT_VERSION}, ${drafts.length} parts)`);
    return;
  }
  if (result.defects.some(d => d.code === 'plan_mismatch' && !d.repairable)) throw new Error('Paper structure does not match its saved plan: ' + describeDefects(result.defects.filter(d => d.code === 'plan_mismatch' && !d.repairable)));
  console.warn(`Answerability defects: ${describeDefects(result.defects, drafts)}`);

  const attempts: Record<string, number> = {};
  let callsUsed = 0;
  const lastRejections: Record<string, RepairDiagnostic[]> = {};

  let budgetStop: string | null = null;
  while (!result.ok && callsUsed < MAX_REPAIR_CALLS_PER_REQUEST) {
    budgetStop = aiBudget.exhausted();
    if (budgetStop) { console.warn(`[repair] stopping: ${budgetStop}`); break; }
    // Round-robin within the same eight-call ceiling: one stubborn early
    // group must not use three attempts before later groups get their first.
    const groupId = result.failedGroupIds.filter(g => (attempts[g] ?? 0) < MAX_ATTEMPTS_PER_GROUP)
      .sort((a, b) => (attempts[a] ?? 0) - (attempts[b] ?? 0))[0];
    if (!groupId) break;
    attempts[groupId] = (attempts[groupId] ?? 0) + 1;
    callsUsed += 1;
    aiBudget.reserve(`repair group ${groupId}`);

    const group = drafts.filter((d: any) =>
      String(d.root_question_number ?? d.parent_question_number ?? String(d.question_number).match(/^\d+/)?.[0]) === groupId
    );
    if (group.length === 0) break;

    // Only the defective siblings must come back valid; an untouched healthy
    // sibling must not throw away a good fix.
    const failedNumbers = new Set(
      group
        .filter((d: any) => result.failedPartIds.includes(String(d.id ?? d.question_number)))
        .map((d: any) => String(d.question_number)),
    );
    const groupIds = new Set(group.map((row: any) => String(row.id ?? row.question_number)));
    const groupDefects = result.defects.filter(defect => groupIds.has(defect.partId));
    const taskOnly = groupDefects.length > 0 && groupDefects.every(defect => defect.code === 'missing_task');
    // A repeated task-only refusal means the model will not restate the
    // instruction in isolation; escalate to a full parent-group rewrite.
    const escalate = attempts[groupId] > 1;
    const rederiveGroup = isMathematicsSubject(scope.subject) && groupDefects.some(defect => defect.code === 'invalid_calculation');
    const outcome = await requestQuestionRepair({
      group, subject, scope, plan, physicsGeneration, defects: describeDefects(groupDefects, group),
      mode: taskOnly && !escalate ? 'task_only' : 'full_group',
      targetNumbers: escalate || rederiveGroup ? new Set<string>(group.map((row: any) => String(row.question_number))) : failedNumbers as Set<string>,
      previousDiagnostics: lastRejections[groupId],
      sharedStimulus: repairStimulusInstructions(group),
      ...(plan && isGenericPlan(plan) ? {coveredTasks:coveredTasksNote(drafts.filter((row:any) => !groupIds.has(String(row.id ?? row.question_number)))),timeoutMs:aiBudget.remainingMs} : {}),
    }, apiKey);

    if (outcome.transportRecord) aiBudget.record({...outcome.transportRecord,purpose:`repair group ${groupId}`});
    if (outcome.ok) {
      const proposed = drafts.map((row: any) => ({ ...row, ...(outcome.replacements[String(row.question_number)] ?? {}) }));
      // Do not save a replacement that still discloses the result or
      // introduces a new giveaway. Other groups can await their own repair.
      const leaks = answerDisclosureDefects(proposed, sharedResources).filter(issue =>
        groupIds.has(issue.partId) || !result.defects.some(d => d.code === issue.code && d.partId === issue.partId && d.detail === issue.detail));
      const issues = [...stimulusIssues(proposed), ...leaks];
      if (issues.length) {
        console.warn(`[repair] group=${groupId} would disclose an answer or break shared material`);
        lastRejections[groupId] = issues.slice(0, 5).map(({ code, detail }) => ({ code, detail }));
      } else {
        const saved = await saveQuestionRepairs(supabase, draftId, group, outcome.replacements);
        delete lastRejections[groupId];
        console.log(`[repair] group=${groupId} attempt=${attempts[groupId]} tier=${scope.assessmentTier ?? 'unknown'} accepted and saved=${saved}`);
      }
    }
    if (outcome.diagnostics.length) {
      lastRejections[groupId] = outcome.diagnostics;
      console.warn(`[repair] group=${groupId} attempt=${attempts[groupId]} phase=${outcome.phase} rejected: ${describeRepairDiagnostics(outcome.diagnostics)}`);
    }

    drafts = await load();
    result = validateStructural(drafts);
  }

  if (!result.ok) {
    // Out of this run's time with repairs still owed: a fresh worker reuses
    // the saved batches and gives the repairs the remaining request time.
    if (budgetStop) pauseIfResumable('Answerability repair');
    const rejectionDetails = Object.entries(lastRejections).map(([group, items]) => `Group ${group}: ${describeRepairDiagnostics(items)}`).join(" | ");
    const message = `Generation failed the answerability gate after ${callsUsed} repair attempt(s) [${aiBudget.summary()}${budgetStop ? '; ' + budgetStop : ''}]: ${describeDefects(result.defects, drafts)}${rejectionDetails ? ". Repair rejections: " + rejectionDetails : ""}`;
    console.error(message);
    await supabase.from('exams').update({
      extraction_status: 'failed',
      extraction_error: message.slice(0, 1000),
    }).eq('id', draftId);
    throw new Error(message);
  }
  await finishQuality(drafts, callsUsed);
  console.log(`Answerability gate passed after ${callsUsed} repair call(s)`);
}
