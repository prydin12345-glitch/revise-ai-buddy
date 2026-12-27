import { assembleQuestionText, coerceMcqOptions, hasAssessedTask, normalizeRepairPart, validateQuestionCandidates, referencesResource, startsWithCommand } from './question-contract-validator.ts';
import { protectProgrammingContent, proseOnly, programmingBlocks } from './programming-content.ts';
import { resolveQuestionResources, isResourceChart } from './question-resources.ts';
import type { BiologyScope } from './gcse-biology-scope.ts';
import { canonicalMcqAnswer, isMcqType, readQuestionTask } from './model-question-normalization.ts';
import { expandComprehensionReferences } from './biology-comprehension.ts';
import { needsCircuitTopology } from './physics-resource-validation.ts';
import {physicsResourceForStorage, physicsPrivateKeyForStorage} from './physics-generation-contract.ts';
import {physicsCalculationPrivateKey, readPhysicsCalculationKey} from './physics-calculation-integrity.ts';

export type RepairMode = 'task_only' | 'full_group';
export interface RepairDiagnostic { code: string; partNumber?: string; detail: string; }
export interface RepairResult {
  ok: boolean;
  replacements: Record<string, any>;
  diagnostics: RepairDiagnostic[];
}
export interface GroupRepairOutcome {
  accepted: Record<string, any>;
  rejections: Record<string, string>;
  unresolved: string[];
}

/** Compare common numbering variants without changing stored identities. */
export const repairNumberKey = (value: unknown): string => String(value ?? '').trim()
  .replace(/^(?:question\s*|q(?=\s*\d))/i, '').replace(/\s+/g, '')
  .replace(/^0+(?=\d)/, '').replace(/[()]/g, '').replace(/\.(?=[a-z])/gi, '').toLowerCase();

const stable = (value: any): string => JSON.stringify(value === undefined ? null : value, (_key, item) =>
  item && typeof item === 'object' && !Array.isArray(item)
    ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b))) : item);

// Only a clearly separate final instruction can be replaced independently.
// Questions mixing givens with commands need the existing atomic group path.
export function taskOnlyContext(original: string): string | null {
  const text = original.trim();
  const lastLine = text.slice(text.lastIndexOf('\n') + 1).trim();
  const sentence = lastLine.split(/(?<=[.?!])\s+(?=\p{Lu})/u).at(-1) ?? '';
  const tail = startsWithCommand(sentence.toLowerCase()) ? sentence : lastLine;
  const leading = text.slice(0, text.length - tail.length).trimEnd();
  const visible = proseOnly(text).trim();
  if (!visible) return text;
  const direct = startsWithCommand(tail.toLowerCase()) ||
    /^by (?:drawing|plotting|sketching|using|considering)\b[^\n]+,\s*\w+/i.test(tail);
  if (direct && !programmingBlocks(tail).length && hasAssessedTask(tail)) {
    if (hasAssessedTask(leading) || /[.?!;]\s+\p{Lu}/u.test(tail) ||
        /\b(?:if|given|assuming|when|suppose|where)\b/i.test(tail)) return null;
    return leading;
  }
  // A failed command detector is not proof of context-only prose. Look
  // for instructions hidden behind a long preamble or incomplete question.
  if (hasAssessedTask(visible) || /[?¿]|(?:^|[.!\n]\s*)by (?:drawing|using|plotting|sketching)\b/i.test(visible) ||
      visible.toLowerCase().split(/[,;:]\s+/).slice(1).some(startsWithCommand)) return null;
  return text;
}

/** Models label the instruction inconsistently; accept the usual aliases. */
const readRepairTask = (part: any, originalText = '', mode: RepairMode = 'task_only'): string => {
  const explicit = readQuestionTask(part);
  if (explicit) return explicit;
  const text = typeof part?.question_text === 'string' ? part.question_text.trim() : '';
  if (text && originalText && text.startsWith(originalText.trim())) {
    const suffix = text.slice(originalText.trim().length).trim();
    if (suffix) return suffix;
  }
  // A complete group rewrite often returns the whole stem in question_text with
  // no separate task field. Take the final paragraph that is itself a genuine
  // assessed instruction; background-only text still fails the gate.
  if (mode === 'full_group' && text) {
    const paragraphs = proseOnly(text).split(/\n\s*\n|\n/).map((p: string) => p.trim()).filter(Boolean);
    for (let i = paragraphs.length - 1; i >= 0; i--) {
      if (hasAssessedTask(paragraphs[i])) return paragraphs[i];
    }
  }
  return '';
};


/**
 * Missing commands can be repaired independently only while their original
 * context, figures and options remain intact. Changing shared source material
 * requires a complete group repair and rewritten keys for every scored part.
 * Every rejection reports a code; no model response is silently discarded.
 */
export function analyseGroupRepair(
  group: any[], parts: unknown, scope: BiologyScope,
  requiredParts: Set<string> = new Set(), targetNumbers: Set<string> = new Set(),
  mode: RepairMode = targetNumbers.size ? 'task_only' : 'full_group',
  /** Server-only allowlist: trusted generic-plan resource=none parts with an invalid decorative circuit. */
  optionalResourceRemovals: Set<string> = new Set(),
  policy: {physicsGeneration?:boolean; binaryQuestions?: Set<string>; sharedResources?: unknown} = {},
): RepairResult {
  const diagnostics: RepairDiagnostic[] = [];
  const replacements: Record<string, any> = {};
  const fail = (code: string, detail: string, partNumber?: string) => diagnostics.push({ code, partNumber, detail });
  const result = (): RepairResult => {
    // Safe independent task fixes may make partial progress. Group rewrites
    // remain atomic at acceptance because sibling keys can share source data.
    const allowPartial = mode === 'task_only' && diagnostics.every(d => !!d.partNumber);
    const accepted = diagnostics.length && !allowPartial ? {} : replacements;
    return { ok: Object.keys(accepted).length > 0, replacements: accepted, diagnostics };
  };
  if (!Array.isArray(parts) || !parts.length) {
    fail('invalid_response_shape', 'Expected a non-empty parts array.');
    return result();
  }
  if (mode === 'full_group') parts = expandComprehensionReferences(parts as any[]);
  const byKey = new Map(group.map(row => [repairNumberKey(row.question_number), row]));
  if (byKey.size !== group.length) {
    fail('ambiguous_original_number', 'Original part numbers are not unique.');
    return result();
  }
  const targets = mode === 'full_group' ? new Set(byKey.keys())
    : new Set([...targetNumbers].map(repairNumberKey));
  if (!targets.size || [...targets].some(key => !byKey.has(key))) {
    fail('invalid_target', 'Repair targets must identify existing group members.');
    return result();
  }
  const received = new Map<string, any>();
  for (const part of parts as any[]) {
    const key = repairNumberKey(part?.question_number);
    if (!key || !byKey.has(key)) { fail('unknown_part', 'Response contains an unrecognised part number.'); continue; }
    // Healthy siblings are never rewritten by a task-only repair.
    if (!targets.has(key)) continue;
    if (received.has(key)) { fail('duplicate_part', 'Response repeats the same part.', String(byKey.get(key).question_number)); continue; }
    received.set(key, part);
  }
  for (const key of targets) {
    const row = byKey.get(key);
    const number = String(row.question_number);
    if (diagnostics.some(d => d.partNumber === number)) continue;
    const part = received.get(key);
    if (!part) { fail('missing_part', 'Required repaired part was not returned.', number); continue; }
    const scored = Number(row.marks ?? 0) > 0;
    const rowText = assembleQuestionText(row);
    const task = readRepairTask(part, rowText, mode);
    if (scored && !hasAssessedTask(task)) {
      fail('missing_task', `Return a separately stated task with an assessed instruction. Received: "${task.slice(0, 120)}"`, number); continue;
    }

    const normalized = scored ? normalizeRepairPart({...part, task}) : null;
    if (scored && !normalized) {
      fail('missing_answer', 'Scored repair requires a rewritten non-empty answer key.', number); continue;
    }
    let candidate: any;
    if (mode === 'task_only') {
      const originalText = taskOnlyContext(rowText);
      if (originalText === null) {
        fail('ambiguous_task', 'The task and givens cannot safely be separated. Rewrite the complete group.', number); continue;
      }
      const oldTask = rowText.slice(originalText.length).trim();
      // A replacement must not silently change the numbers or linked parts
      // in a standalone task. Full-group repair can rederive dependent keys.
      const givens = (value: string) => value.match(/-?\d+(?:\.\d+)?|\bpart\s*\([a-z]\)/gi) ?? [];
      const revised = [originalText, task].filter(Boolean).join('\n\n');
      if (oldTask && stable(givens(oldTask)) !== stable(givens(task))) {
        fail('source_changed', 'A change to task givens or links requires a full group repair.', number); continue;
      }
      const flat = (value: string) => protectProgrammingContent(value, s => s.replace(/\s+/g, ' ').trim());
      const contextChanged = typeof part.context === 'string' && part.context.trim() && flat(part.context) !== flat(originalText);
      const textChanged = typeof part.question_text === 'string' && part.question_text.trim()
        && ![flat(rowText), flat(originalText), flat(revised), flat(task)].includes(flat(part.question_text));
      const resourceChanged = ['diagram_config', 'chart_data', 'diagramConfig', 'table_data'].some(field =>
        part[field] !== undefined && part[field] !== null && stable(part[field]) !== stable(row[field]));
      const emitsChoices = ['options', 'choices', 'answer_options', 'mcq_options', 'answers'].some(field => part[field] != null);
      const choicesChanged = emitsChoices && (isMcqType(row.question_type)
        ? !coerceMcqOptions(part) || stable(coerceMcqOptions(part)) !== stable(coerceMcqOptions(row))
        : stable(part.options) !== stable(row.options));
      if (contextChanged || textChanged || resourceChanged || choicesChanged) {
        fail('source_changed', 'Task-only repair must preserve the original context, resources and choices.', number); continue;
      }

      const privateKey = readPhysicsCalculationKey({...part, correct_answer:normalized!.correctAnswer});
      const correctedKey = privateKey.checks !== undefined
        ? physicsCalculationPrivateKey({...part, correct_answer:normalized!.correctAnswer}, isMcqType(row.question_type) ? canonicalMcqAnswer(privateKey.answer, coerceMcqOptions(row)) : privateKey.answer)
        : isMcqType(row.question_type) ? canonicalMcqAnswer(normalized!.correctAnswer, coerceMcqOptions(row)) : normalized!.correctAnswer;
      candidate = { ...row, question_text: revised, correct_answer:correctedKey,
        context: null, task: null, question_latex: null };
    } else {
      const text = normalized?.questionText ?? assembleQuestionText(part);
      if (!text) { fail('empty_context', 'An unmarked parent still needs context.', number); continue; }
      const resources = resolveQuestionResources({ ...part, question_text: text });
      if (resources.issues.length) {
        for (const issue of resources.issues) fail(issue.code, issue.detail, number);
        continue;
      }
      const previousConfigs = [row.diagram_config, row.diagramConfig, row.chart_data].filter(value => value != null);
      const onlyDecorativeCircuit = /physics/i.test(scope.subject ?? '') && previousConfigs.length > 0
        && previousConfigs.every(value => value && typeof value === 'object' && !Array.isArray(value) && ['circuit','circuit_diagram'].includes(value.type))
        && !needsCircuitTopology(rowText) && !row.table_data && !isResourceChart(row.options);
      const mayRemove = !requiredParts.has(number) && onlyDecorativeCircuit
        && [...optionalResourceRemovals].some(value => repairNumberKey(value) === key);
      const needsResource = requiredParts.has(number) || (!mayRemove && (previousConfigs.length > 0 || !!row.table_data || isResourceChart(row.options)));
      // Use the validated, losslessly normalised chart, regardless of which
      // supported model alias carried it. Do not validate one copy then save
      // a different/raw copy, or drop a table_data/diagramConfig-only repair.
      const diagram = resources.essay ?? resources.passage ?? resources.chart ?? part.diagram_config ?? part.diagramConfig ?? part.chart_data ?? null;
      const removedDecoration = mayRemove && !diagram;
      const stillReadsResource = referencesResource(resources.text) || /\b(?:use|using|from|refer\s+to|read|interpret)\s+(?:the|this|given|following)\s+(?:graph|table|diagram|circuit|figure|chart)\b/i.test(resources.text);
      if (removedDecoration && stillReadsResource) {
        fail('missing_required_resource', 'Removing an optional circuit requires a complete self-contained task and matching rewritten key; figure references must not remain.', number); continue;
      }
      if (needsResource && (!diagram || typeof diagram !== 'object' || Array.isArray(diagram))) {
        fail('missing_required_resource', 'Complete group repairs must return every required resource.', number); continue;
      }
      // MCQ choices are kept when the rewrite omits them: dropping them turned
      // a valid repair into an "invalid_options" failure.
      const emittedOptions = ['options', 'choices', 'answer_options', 'mcq_options', 'answers'].some(field => part[field] != null);
      if (isMcqType(row.question_type) && emittedOptions && !coerceMcqOptions(part)) {
        fail('invalid_options', 'Rewritten choices have conflicting or invalid labels; do not fall back to older choices.', number); continue;
      }
      const keptOptions = isMcqType(row.question_type)
        ? (coerceMcqOptions(part) ?? coerceMcqOptions(row) ?? row.options)
        : (isResourceChart(row.options) ? null : row.options);
      candidate = { ...row, question_text: resources.text, correct_answer: policy.physicsGeneration
        ? physicsPrivateKeyForStorage({...part, correct_answer:normalized?.correctAnswer ?? row.correct_answer}, physicsResourceForStorage(part, diagram))
        : normalized?.correctAnswer ?? row.correct_answer,
        options: normalized?.options ?? keptOptions,
        diagram_config: policy.physicsGeneration ? physicsResourceForStorage(part, diagram) : diagram, table_data: null, question_latex: null, context: null, task: null,
        diagramConfig: null, chart_data: null, ...(removedDecoration ? {requires_resource:false} : {}) };

    }
    const validation = validateQuestionCandidates([candidate], { scope, sharedResources:policy.sharedResources, physicsGeneration:policy.physicsGeneration, binaryRepair:policy.binaryQuestions?.has(number) });
    if (!validation.ok) {
      for (const defect of validation.defects) fail(defect.code, defect.detail, number);
      continue;
    }
    candidate.question_text = resolveQuestionResources(candidate).text;
    replacements[number] = candidate;
  }
  return result();
}

/** Compatibility wrapper for callers that only need the accepted replacements. */
export function prepareGroupRepair(
  group: any[], parts: unknown, scope: BiologyScope,
  requiredParts: Set<string> = new Set(), targetNumbers: Set<string> = new Set(),
): Record<string, any> | null {
  const result = analyseGroupRepair(group, parts, scope, requiredParts, targetNumbers);
  return result.ok && !result.diagnostics.length ? result.replacements : null;
}

/** Preserve the detailed interface introduced by the latest Lovable change. */
export function prepareGroupRepairDetailed(
  group: any[], parts: unknown, scope: BiologyScope,
  requiredParts: Set<string> = new Set(), targetNumbers: Set<string> = new Set(),
): GroupRepairOutcome {
  const result = analyseGroupRepair(group, parts, scope, requiredParts, targetNumbers);
  const targets = targetNumbers.size ? [...targetNumbers] : group.map(row => String(row.question_number));
  return {
    accepted: result.replacements,
    rejections: Object.fromEntries(result.diagnostics.map(d => [d.partNumber ?? 'response', `${d.code}: ${d.detail}`])),
    unresolved: targets.filter(number => !result.replacements[number]),
  };
}
