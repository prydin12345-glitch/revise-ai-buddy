import { questionPresentation } from "./question-presentation.ts";
import {readLimitedBody} from './profile-document-io.ts';
import {usageTokens,type AiCallRecord} from './ai-call-budget.ts';
import { isGenericPlan } from './profile-template.ts';
import {physicsGenerationInstructions} from './physics-generation-contract.ts';
import { validateBiologyPlan } from './biology-plan-validator.ts';
import { biologyRepairInstructions, packForBiologyPlan } from './biology-course-packs.ts';
import { analyseGroupRepair, repairNumberKey, type RepairDiagnostic, type RepairMode, type RepairResult } from './prepare-group-repair.ts';
import { biologyScopeInstructions, type BiologyScope } from './gcse-biology-scope.ts';
import type { PaperPlan } from './biology-paper-contract.ts';
import { isMcqType } from './model-question-normalization.ts';
import { assembleQuestionText, referencesResource, questionLabel } from './question-contract-validator.ts';
import { questionResourceInstructions } from './question-resource-instructions.ts';
import { plannedResourceTypeNotes } from './planned-resource-types.ts';
import { CHI_SQUARED_5_PERCENT, readChiSquaredTable } from './chi-squared-givens.ts';
import { resolveQuestionResources } from './question-resources.ts';
import type { UnifiedPart } from './ocr-alevel-biology-paper3-contract.ts';
import {chiSquaredTableShapeExample,ocrPaper3StatisticsInstructions} from './ocr-paper3-statistics-instructions.ts';
import {expandPaper3SharedTables,paper3SharedDataInstructions,paper3SharedRepairExamples} from './ocr-paper3-shared-data.ts';
import { mathsIntegrityInstructions } from './prompt-templates.ts';
import { validateMathsContentIntegrity } from './maths-content-integrity.ts';

export interface RepairRequest {
  physicsGeneration?: boolean;
  group: any[];
  subject: string;
  scope: BiologyScope;
  defects: string;
  plan?: PaperPlan | null;
  mode: RepairMode;
  targetNumbers: Set<string>;
  previousDiagnostics?: RepairDiagnostic[];
  /** Public tasks/data already assessed elsewhere; no private answer keys. */
  coveredTasks?: string;
  designInstructions?: string;
  /** Approved public booklet material for this repair's planned parts. */
  sharedStimulus?: string;
  /** Actual public assets for validating the candidate before merging. */
  sharedResources?: unknown;
  /** Remaining shared request time, capped again by the transport. */
  timeoutMs?: number;
}
export interface RepairOutcome extends RepairResult { phase: 'transport' | 'parse' | 'validation' | 'partial' | 'accepted'; transportRecord?: AiCallRecord; }

export const describeRepairDiagnostics = (items: RepairDiagnostic[]): string => items.map(item =>
  `${item.partNumber ? `${questionLabel(item.partNumber)}: ` : ''}${item.code} (${item.detail})`).join('; ');

/** Match the same explicit identity formats accepted by the repair validator.
 * Existing draft labels/IDs stay intact; no missing part is assigned a number. */
const plannedRepairParts = (input: RepairRequest) => {
  const numbers = new Set(input.group.map(row => repairNumberKey(row.question_number)));
  return (input.plan?.parts ?? []).filter(part => numbers.has(repairNumberKey(part.questionNumber)));
};

export function buildQuestionRepairPrompt(input: RepairRequest): string {
  const taskOnly = input.mode === 'task_only';
  const targets = new Set([...input.targetNumbers].map(repairNumberKey));
  const sample = input.group.find(row => Number(row.marks) > 0 && (!taskOnly || targets.has(repairNumberKey(row.question_number))));
  const plannedParts = plannedRepairParts(input);
  const generic = isGenericPlan(input.plan);
  const essay = plannedParts.some(p => p.resource === 'essay_choice');
  const comprehension = plannedParts.some(p => p.resource === 'passage');
  const hasLocalResources = !generic || plannedParts.some(p => p.resource !== 'none' && p.resource !== 'passage')
    || input.group.some(row => row.diagram_config || row.table_data);
  const sharedNotes = taskOnly ? '' : paper3SharedDataInstructions(input.plan,plannedParts,'diagram_config');
  const statisticalParts = !taskOnly && input.plan?.courseId === 'ocr_alevel_biology_a_h420' && input.plan.paperId === 'paper_3'
    && /missing_required_resource|invalid_resource|answer_mismatch|conflicting_resource_data/.test(input.defects)
    ? plannedParts.filter(p => (p as UnifiedPart).unifiedSkill === 'statistical_analysis') : [];
  const statisticalNotes = statisticalParts.map(part => {
    const row = input.group.find(q => repairNumberKey(q.question_number) === repairNumberKey(part.questionNumber));
    const table = resolveQuestionResources(row ?? {}).table;
    const read = table ? readChiSquaredTable(table) : undefined;
    const categories = read && !read.issues.length ? read.observed.length : undefined;
    const degrees = categories === undefined ? undefined : categories - 1;
    const critical = degrees === undefined ? undefined : CHI_SQUARED_5_PERCENT[degrees];
    return `CHI-SQUARED REPAIR ${questionLabel(part.questionNumber)}: Put every required given in this scored part's context or its rendered table caption, not hidden metadata or another sibling. Example format: "Null hypothesis: [state the fixed-model prediction]. Use χ² = Σ((O − E)²/E), where O = observed count and E = expected count. Significance level = 5%. Degrees of freedom = k − 1 = ${critical ? degrees : '[numeric df]'}. Critical value = ${critical ?? '[matching numeric 5% critical value]'}." k is the number of categories. Equivalent clear wording is valid. TABLE FORMAT: when rebuilding an invalid or missing table, the data_table needs one category-label column, exactly one column headed "Observed count (O)" and exactly one headed "Expected count (E)". Every cell in those two columns is a plain number with no units or text. Observed counts are whole numbers, and every expected count is at least 5; merge or redesign categories rather than keeping a small expected count. Do not put a ratio, proportion or percentage in a column headed observed/expected. If you show the model ratio, give it a separate column headed "Model ratio". Keep equal totals and use no fitted model parameters. Leave out a Total row, or put one as the final row only if it equals the column sums. Check the actual table, rather than copying a number from this example after changing its categories. The PRIVATE correct_answer must include "Final statistic: [calculated numeric value]", complete working, comparison with the critical value and an evidence-based conclusion. Never put calculated answers or completed working in public context/resources.`;
  });
  const levelScheme = input.plan && !isGenericPlan(input.plan) ? packForBiologyPlan(input.plan).validation.levelSchemeAtMarks : 6;
  const resourceChecklist = input.group.map(row => {
    const planned = plannedParts.find(part => repairNumberKey(part.questionNumber) === repairNumberKey(row.question_number));
    if (generic && planned?.resource === 'passage')
      return `${questionLabel(row.question_number)}: use the assigned booklet passages unchanged. Cite their exact labels. Leave diagram_config null.`;
    const reference = referencesResource(assembleQuestionText(row));
    return `${questionLabel(row.question_number)}: planned resource=${planned?.resource ?? 'not specified'}; current reference=${reference ? 'yes' : 'no'}; saved payload=${row.diagram_config || row.table_data ? 'present (validate it)' : 'absent'}.`;
  });
  const example = {question_number: sample?.question_number ?? '1(a)',
    ...(taskOnly ? {} : {context: '...'}), task: '...', correct_answer: '...',
    ...(!taskOnly && isMcqType(sample?.question_type) ? {options: ['Choice A', 'Choice B', 'Choice C', 'Choice D']} : {}),
    ...(taskOnly ? {} : {diagram_config: null})};
  // Required count resources must not be illustrated as null. Show every
  // sibling; preserve a recoverable count dataset in the example, otherwise
  // use a clearly illustrative shape. Actual repairs still pass every gate.
  const examples=statisticalParts.length?input.group.map(row=>{
    const statistical=statisticalParts.find(p=>repairNumberKey(p.questionNumber)===repairNumberKey(row.question_number));
    let resource=row.diagram_config??null;
    if(statistical){
      const resolved=resolveQuestionResources(row),table=resolved.table;
      const counts=table?readChiSquaredTable(table):undefined;
      const total=(values:number[])=>values.reduce((sum,value)=>sum+value,0);
      const recoverable=table&&counts&&!resolved.issues.length&&!counts.issues.length&&
        Number.isFinite(total(counts.observed))&&Number.isFinite(total(counts.expected))&&
        Math.abs(total(counts.observed)-total(counts.expected))<=1e-6;
      resource=recoverable?{type:'data_table',id:statistical.resourceId,headers:table.headers,rows:table.rows,
        ...(table.units?{units:table.units}:{}),...(table.caption?{caption:table.caption}:{})}:chiSquaredTableShapeExample(statistical.resourceId);
    }
    return {question_number:row.question_number,context:'...',task:'...',correct_answer:'...',
      diagram_config:resource};
  }):(!taskOnly?paper3SharedRepairExamples(input.plan,input.group):null)??[example];
  return [
    taskOnly ? 'Repair the missing assessed tasks for the named parts only. Original context, data and other siblings must remain unchanged.'
      : 'Repair the COMPLETE parent group, including every sibling, resource and private mark scheme.',
    'OUTPUT ENVELOPE: Return one JSON object with a non-empty "parts" array, even for one target. Each entry is one explicitly numbered repair. Do not return a bare part, a numbered dictionary or an empty array.',
    `Subject: ${input.subject}. Board: ${input.scope.examBoard ?? 'unchanged'}. Qualification: ${input.scope.educationalLevel ?? 'unchanged'}.`,
    biologyScopeInstructions(input.scope),
    mathsIntegrityInstructions(input.scope.subject ?? input.subject),
    questionPresentation,
    'Blocking defects: ' + input.defects,
    'Replace the defective instruction. Do not append it, put an old task in context or combine incompatible commands. Keep the facts, topic, linked parts, marks, response format and assessment rules. For graphical readings supply the required curves and ask for a single coherent estimate. Recompute all affected answers.',
    'Resolve broken references using the matching visible resource and exact label. Only omit a false reference if the remaining givens fully determine the answer and the plan permits it. Never invent or substitute an unrelated visual. Do not delete a required resource, observation or constraint.',
    input.designInstructions ?? '',
    input.coveredTasks ?? '',
    input.sharedStimulus ?? '',
    ...statisticalNotes,
    statisticalParts.length?ocrPaper3StatisticsInstructions(input.plan,statisticalParts,'diagram_config'):'',
    sharedNotes,
    sharedNotes ? 'SHARED-TABLE EXAMPLE SAFETY: Preserve all supplied observations when the original dependent tables agree. If they disagree, do not pick one as truth or splice cells. Rewrite the COMPLETE group as one coherent new synthetic investigation and recalculate every dependent private key. Any illustrative table in the final JSON example shows transport shape only; it is not recovered measurements or a ready question. Replace illustrative values, units and caption with suitable complete original data. All scored siblings and required resources must be returned; one source table plus explicit references supplies each dependent table.' : '',
    !taskOnly && /invalid_statements/.test(input.defects) ? 'STATEMENT REPAIR: If numbered propositions are missing, their original truth values and original answer cannot be recovered from combination-only options. Rewrite the complete MCQ as original synthetic material: put each full numbered statement in context, keep the same number/type/marks/topic, return all four distinct combination choices, evaluate every proposition privately and return the one matching correct_answer. Do not expose truth flags, explanations or the answer in context.' : '',
    'Targets: ' + [...input.targetNumbers].join(', '),
    input.previousDiagnostics?.length ? 'Previous response was rejected: ' + describeRepairDiagnostics(input.previousDiagnostics) : '',
    'Keep each stored question number, topic, question type and mark allocation. Return an explicit task field for every scored part.',
    'The task must contain a complete instruction such as Calculate, Describe, Explain, Distinguish, State, Name or Which. Background information alone is not a task.',
    essay ? 'The essay correct_answer must be a private biology_essay_key JSON object with both exact titles and 4–10 detailed indicative areas per title.' : 'Every scored repair needs a freshly checked correct_answer string derived from the supplied context and data.',
    taskOnly ? 'Never invent missing measurements; preserve all original source data.'
      : 'Use exact supplied measurements when recoverable. Never patch an unknown cell with a guessed value. If the source is irrecoverable, rewrite the COMPLETE group as a coherent new synthetic question with a complete dataset and new tasks/keys for EVERY sibling; never present invented values as recovered originals.',
    essay ? 'Keep the 25-mark essay holistic; do not replace its private structured scheme with point counts or GCSE bands.' : levelScheme === 6
      ? 'correct_answer must be a plain string. For any 6-mark extended-response part the string must contain "Level 1 (1-2 marks):", "Level 2 (3-4 marks):" and "Level 3 (5-6 marks):" descriptors plus indicative content.'
      : 'correct_answer must contain the task-specific marking points, numerical working where relevant, acceptable alternatives and caps for the saved mark allocation. Do not add a GCSE three-level scheme.',
    taskOnly ? 'Each entry in "parts" must contain only question_number, task and correct_answer for a target. Do not emit a new context, table, graph, options or unrelated siblings.'
      : 'Return every sibling. For context-only unmarked parents, retain context and zero marks. For scored parts return context, task and correct_answer.',
    taskOnly ? '' : generic
      ? 'Keep the assigned booklet material unchanged and separate. Only return question-local resources in diagram_config. Keep the task and key consistent with all assigned material.'
      : essay ? 'Return the two public titles as biology_essay_choice in diagram_config, with no answer content. Rebuild both matching private schemes in correct_answer. Do not substitute a table or create two scored rows.' : comprehension
      ? 'Keep ONE coherent original comprehension passage for this group. Return its full biology_comprehension payload on (a) and matching biology_comprehension_ref payloads on siblings, using diagram_config. All tasks and rewritten keys must agree with that source. Do not substitute a table or lose its paragraph numbering.'
      : 'Keep all required resources. Store one coherent results table in diagram_config with type data_table, headers and rows; no Markdown/HTML copy. Rewrite keys to agree with the repaired data.',
    hasLocalResources ? 'Continuous observations need type line_chart with numeric datasets [{label,data:[{x,y}]}]. Never silently discard conflicting observations or invent point timestamps for interval summaries.' : '',
    hasLocalResources ? 'Captions must be neutral. Avoid [Graph showing ...] placeholders or answer-revealing descriptions.' : '',
    taskOnly ? 'For an MCQ, use the ORIGINAL choices when checking correct_answer; do not emit or change the choices.'
      : 'For every MCQ row return an options array (plain text, no A./B. prefixes) with two opposing labels in the saved language for mcqStyle=true_false and exactly four distinct non-empty choices otherwise, plus a correct_answer that matches one of them exactly. Never omit or null the options.',
    input.physicsGeneration ? 'Use plain Unicode physics notation and units consistently; do not duplicate a stem in LaTeX.' : 'Put mathematics inside $...$.',
    biologyRepairInstructions(input.plan, new Set(plannedParts.map(part => part.questionNumber)), !taskOnly),
    taskOnly ? 'TASK-ONLY OUTPUT: the plan above is context, not an instruction to replace resources. Return {"parts":[...]} with question_number, task and correct_answer in each target entry.'
      : 'FULL-GROUP OUTPUT: use diagram_config for the repaired canonical resource, even where generation instructions above say chart_data. Return every sibling and every planned question-local resource. A resource=none part may instead be rewritten to remove a dependency, but its task must remain answerable and its key must be rewritten too.',
    taskOnly ? '' : 'RESOURCE CHECKLIST:\n' + resourceChecklist.join('\n'),
    taskOnly ? '' : plannedResourceTypeNotes(plannedParts, 'diagram_config'),
    taskOnly ? '' : 'Every scored part MUST have a non-empty "task" field holding its assessed instruction (for example "Calculate ...", "Explain ..."), separate from "context". Do not leave task empty or put the instruction only inside question_text.',
    taskOnly || !hasLocalResources ? '' : questionResourceInstructions('diagram_config'),
    input.physicsGeneration ? physicsGenerationInstructions() : '',
    'Planned parts: ' + JSON.stringify(plannedParts),
    'Current group: ' + JSON.stringify(input.group.map(row => ({ question_number: row.question_number,
      question_type: row.question_type, marks: row.marks, topic_tag: row.topic_tag, question_text: row.question_text,
      correct_answer: row.correct_answer, options: row.options, diagram_config: row.diagram_config, table_data: row.table_data }))),
    'Return JSON only: ' + JSON.stringify({parts: examples}),
  ].filter(Boolean).join('\n');
}

/** Transport success is not repair acceptance. Each failure phase is explicit. */
export async function requestQuestionRepair(input: RepairRequest, apiKey: string, request: typeof fetch = fetch): Promise<RepairOutcome> {
  if (input.timeoutMs === undefined) return performQuestionRepair(input, apiKey, request);
  const started = Date.now(), timeout = Math.max(1, Math.min(45_000,input.timeoutMs));
  const record:AiCallRecord = {purpose:'question repair',model:'google/gemini-2.5-flash',ok:false,promptTokens:0,completionTokens:0,ms:0};
  const bounded:typeof fetch = async (url, init) => {
    const response = await request(url,{...init,signal:AbortSignal.timeout(timeout)});
    record.status=response.status; record.ok=response.ok;
    const bytes=await readLimitedBody(response.body,250_000,Math.max(1,timeout-(Date.now()-started)));
    try { const data=JSON.parse(new TextDecoder().decode(bytes)); Object.assign(record,usageTokens(data.usage)); record.finishReason=data.choices?.[0]?.finish_reason; } catch { /* malformed content remains a parse rejection */ }
    return new Response(bytes,{status:response.status,headers:response.headers});
  };
  const result=await performQuestionRepair(input,apiKey,bounded);
  record.ms=Date.now()-started;
  if(result.phase === 'transport') record.ok=false;
  return {...result,transportRecord:record};
}
async function performQuestionRepair(input: RepairRequest, apiKey: string, request: typeof fetch): Promise<RepairOutcome> {
  const failure = (phase: RepairOutcome['phase'], code: string, detail: string): RepairOutcome =>
    ({ ok: false, replacements: {}, phase, diagnostics: [{ code, detail }] });
  let response: Response;
  try {
    response = await request('https://ai.gateway.lovable.dev/v1/chat/completions', {
      method: 'POST', headers: { Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'google/gemini-2.5-flash', messages: [{ role: 'user', content: buildQuestionRepairPrompt(input) }],
        temperature: 0.3, response_format: { type: 'json_object' }, ...(input.timeoutMs !== undefined ? {max_tokens:12000} : {}) }),
    });
  } catch {
    return failure('transport', 'request_failed', 'The repair request did not return a response.');
  }
  if (!response.ok) return failure('transport', 'http_error', 'Repair service returned HTTP ' + response.status + '.');
  let data: any;
  try { data = await response.json(); }
  catch { return failure('parse', 'invalid_envelope', 'Repair service returned an unreadable response.'); }
  const choice = data?.choices?.[0];
  if (choice?.finish_reason && choice.finish_reason !== 'stop') return failure('parse', 'incomplete_response', 'Repair response did not finish normally.');
  const content = String(choice?.message?.content ?? '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  let parsed: any;
  try { parsed = JSON.parse(content); }
  catch { return failure('parse', 'invalid_json', 'Repair content is not complete JSON.'); }
  const object = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  const containers = ['parts', 'questions'].filter(field => object?.[field] != null);
  if (containers.length > 1 || (containers.length && object?.question_number != null)) {
    return failure('parse', 'ambiguous_response_shape', 'Return one parts array, not competing repair containers or both an envelope and a numbered part.');
  }
  const candidate = containers.length ? object[containers[0]] : parsed;
  // A provider sometimes returns the requested entry without its array wrapper.
  // Wrap only an explicitly numbered object, losslessly; never infer a number
  // from the target, dictionary keys, array position or an unrelated wrapper.
  const numbered = candidate && typeof candidate === 'object' && !Array.isArray(candidate)
    && ((typeof candidate.question_number === 'string' && candidate.question_number.trim())
      || (typeof candidate.question_number === 'number' && Number.isFinite(candidate.question_number)));
  const parts = Array.isArray(candidate) ? candidate : numbered ? [candidate] : null;
  if (!parts?.length) {
    const shape = candidate === null ? 'null' : Array.isArray(candidate) ? 'empty array' : typeof candidate;
    return failure('parse', 'invalid_response_shape', `Expected a non-empty parts array of explicitly numbered repairs, even for one target. Received ${containers.length ? containers[0] + ': ' : ''}${shape}; no numbered repairs found.`);
  }
  // Generic passages are supplied by the immutable booklet. The caller checks
  // every citation against that booklet on the merged paper before saving.
  const hasBooklet = isGenericPlan(input.plan) && !!input.sharedStimulus;
  const requiredParts = new Set((input.plan?.parts ?? [])
    .filter(p => p.resource !== 'none' && !(hasBooklet && p.resource === 'passage'))
    .map(p => p.questionNumber));
  const expanded = input.mode === 'full_group' ? expandPaper3SharedTables(parts,input.plan) : {rows:parts,diagnostics:[]};
  if(expanded.diagnostics.length)return {ok:false,replacements:{},phase:'validation',diagnostics:expanded.diagnostics};
  const optionalResourceRemovals = new Set(input.plan && isGenericPlan(input.plan)
    ? plannedRepairParts(input).filter(part => part.resource === 'none').map(part => part.questionNumber) : []);
  const result = analyseGroupRepair(input.group, expanded.rows, input.scope, requiredParts, input.targetNumbers, input.mode, optionalResourceRemovals, {
    physicsGeneration: input.physicsGeneration, sharedResources: input.sharedResources,
    binaryQuestions: new Set(plannedRepairParts(input).filter(p => p.mcqStyle === "true_false").map(p => p.questionNumber)),
  });
  if (result.ok) {
    const proposed = input.group.map(row => ({...row, ...result.replacements[String(row.question_number)]}));
    const mathsIssues = validateMathsContentIntegrity(proposed);
    if (mathsIssues.length) return {ok: false, replacements: {}, phase: 'validation',
      diagnostics: mathsIssues.map(issue => ({code: 'invalid_calculation', detail: issue.detail, partNumber: issue.questionNumber}))};
    // Choice totals are a whole-paper invariant. A repair contains one parent
    // group only, so validate its parts here and the full pool after merging.
    const groupPlan = input.plan && {...input.plan, choiceSections: undefined, parts: plannedRepairParts(input)};
    const defects = groupPlan ? validateBiologyPlan(proposed, groupPlan, {physicsFigures:input.physicsGeneration}) : [];
    if (defects.length) return {ok: false, replacements: {}, phase: 'validation',
      diagnostics: defects.map(d => ({code: d.code, detail: d.detail,
        partNumber: proposed.find(row => String(row.id ?? row.question_number) === d.partId)?.question_number}))};
  }
  return { ...result, phase: result.ok ? (result.diagnostics.length ? 'partial' : 'accepted') : 'validation' };
}

/** Confirm that each accepted repair actually updated its owned draft row. */
export async function saveQuestionRepairs(supabase: any, examId: string, group: any[], replacements: Record<string, any>): Promise<number> {
  let saved = 0;
  for (const row of group) {
    const fix = replacements[String(row.question_number)];
    if (!fix) continue;
    const payload: any = {
      original_question_text: row.original_question_text ?? row.question_text, question_text: fix.question_text, correct_answer: fix.correct_answer,
      diagram_config: fix.diagram_config, table_data: fix.table_data, question_latex: null, generation_status: 'ai_generated',
    };
    if (fix.options !== undefined) payload.options = fix.options;
    const { data, error } = await supabase.from('exam_question_drafts').update(payload)
      .eq('id', row.id).eq('exam_id', examId).select('id').maybeSingle();
    if (error || !data?.id) throw new Error(`Repair save failed for ${questionLabel(row.question_number)}: ${error ? 'database write rejected' : 'no matching draft row'}.`);
    saved += 1;
  }
  if (!saved) throw new Error('Repair save failed: no matching replacements.');
  return saved;
}
