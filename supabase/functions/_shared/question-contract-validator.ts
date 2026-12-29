import { referenceIssues } from "./resource-references.ts";
export { referencesResource } from "./resource-references.ts";
import { answerDisclosureDefects } from "./question-disclosure.ts";
import { proseOnly, damagedProgram } from "./programming-content.ts";
import {hasContextualBinaryTask, hasDelimitedInstruction, hasTranslatedInstruction} from "./assessed-instruction.ts";
import {isGenericPlan} from './profile-template.ts';
import {repeatedConceptDefects} from './paper-repetition.ts';
import {physicsResourceIssues} from './physics-resource-validation.ts';
import {physicsFigureIssues} from './physics-diagram-contract.ts';
import {physicsCalculationIssues} from './physics-calculation-integrity.ts';
import {physicsCalculationPrivateKey, readPhysicsCalculationKey} from './physics-calculation-integrity.ts';
import {physicsPaperPlanIssues, type PhysicsPaperPlan} from './physics-paper-plan.ts';
import {markSchemeConsistencyIssues} from './mark-scheme-consistency.ts';
import {validateMathsContentIntegrity} from './maths-content-integrity.ts';
import { graphIntegrityIssues } from './graph-integrity.ts';
import {isEdexcelAlevelBiologyB,pearsonAdditionalAssessedTask} from './edexcel-alevel-biology-b-scope.ts';
// Shared answerability gate for generated exam questions.
//
// A scored part must contain an ASSESSED TASK, not just experimental context.
// The two fixtures that motivated this file (a diffusion stem and an antibiotic
// stem) both carried a full mark scheme while asking the student nothing.
//
// Detection is STRUCTURAL, never punctuation-based:
//  - a command clause anywhere in the part (not only the final sentence),
//  - or a completion / tick-box / table-entry instruction,
//  - or an explicit `task` field supplied by the generation contract.
// A valid instruction may end with a full stop, may appear before a table, and
// never needs a question mark.

import { resolveQuestionResources, type ResourceQuestion } from './question-resources.ts';
import { isTrueFalsePair } from "./single-choice-marking.ts";
import { statementCombinationIssue, statementTableText } from './numbered-statements.ts';
import { biologyContentIssue, isGcseBiology, type BiologyScope } from './gcse-biology-scope.ts';
import { assembledModelText, canonicalMcqAnswer, mcqComparable, coerceMcqOptions, flattenAnswerKey, isMcqType, readAnswerKey, readQuestionTask } from './model-question-normalization.ts';
export { coerceMcqOptions, flattenAnswerKey } from './model-question-normalization.ts';

import type { PaperPlan } from './biology-paper-contract.ts';
import { printedPlanMarks } from './paper-contract-types.ts';
import { validateBiologyPlan } from './biology-plan-validator.ts';
import { biologyQuestionIssues, statedFoodChain } from './biology-assessment-resources.ts';

export const CONTRACT_VERSION = 2;

export type DefectCode =
  | "answer_disclosure"
  | "damaged_code"
  | "assessment_rule_mismatch"
  | "invalid_calculation"
  | "unverified_calculation"
  | "contradictory_mark_scheme"
  | "repeated_concept"
  | "plan_mismatch"
  | "conflicting_task"
  | "missing_task"
  | "invalid_statements"
  | "missing_required_resource"
  | "missing_answer"
  | "answer_mismatch"
  | "invalid_options"
  | "incorrect_mark_total"
  | "conflicting_resource_data"
  | "invalid_resource"
  | "inappropriate_graph"
  | "out_of_level";

export interface QuestionDefect {
  /** Content demand can be repaired without changing the immutable layout. */
  repairable?: boolean;
  /** Stable identity of the offending part. */
  partId: string;
  parentId: string | null;
  code: DefectCode;
  detail: string;
}

export interface CandidatePart extends ResourceQuestion {
  /** Stable id: draft row id when known, otherwise the question number. */
  id?: string | null;
  question_number?: string | null;
  parent_question_number?: string | null;
  root_question_number?: string | null;
  question_type?: string | null;
  topic_tag?: string | null;
  /** Extra visible labels on an interactive form. */
  responsePublicText?: string;
  /** Public practice response grid (different from a static data table). */
  responseGrid?: unknown;
  /** Unmarked stimulus/context. Never assessed on its own. */
  context?: string | null;
  /** The explicit instruction for this scored part. */
  task?: string | null;
  question_text?: string | null;
  question_latex?: string | null;
  marks?: number | null;
  options?: unknown;
  correct_answer?: unknown;
  has_figures?: boolean | null;
  figure_urls?: unknown;
  diagram_config?: unknown;
  requires_resource?: boolean | null;
}

export interface ValidationResult {
  defects: QuestionDefect[];
  /** Part ids that carry at least one blocking defect. */
  failedPartIds: string[];
  /** Parent/root groups that must be repaired together. */
  failedGroupIds: string[];
  ok: boolean;
}

export interface NormalizedRepairPart {
  questionNumber: string;
  questionText: string;
  correctAnswer: string;
  options?: string[];
}

/** Command verbs that constitute an assessed instruction. */
const COMMAND_VERBS = [
  "calculate", "work out", "determine", "evaluate", "explain", "describe",
  "state", "name", "identify", "give", "suggest", "compare", "contrast", "distinguish",
  "discuss", "justify", "outline", "define", "list", "predict", "estimate",
  "measure", "draw", "sketch", "plot", "label", "complete", "compute",
  "show that", "write", "select", "choose", "tick", "circle", "match",
  "deduce", "analyse", "analyze", "interpret", "comment on", "find",
  "solve", "prove", "factorise", "factorize", "factor",
  "use", "use the", "using the", "using", "add to", "annotate", "convert", "balance",
  // Essay and extended-response command words (Business, Economics, humanities).
  "assess", "examine", "recommend", "advise", "to what extent", "argue", "appraise",
  "summarise", "summarize", "propose", "classify", "rank", "prioritise", "prioritize",
  "critically", "consider whether", "weigh up",
];

/** Interrogative openers ("Which of these…", "What is the…"). */
const INTERROGATIVES = ["which", "what", "why", "how", "when", "where", "who"];

// Direct questions can front a preposition: "At which pH is…" / "During
// which period did…". Require an interrogative noun phrase followed by an
// auxiliary, not merely a question mark or a mention of "which" in context.
// Determiners/pronouns cannot introduce a reported subject inside that phrase
// ("during which period the orchids were counted"); noun complements such as
// "stage of the cell cycle" remain valid.
const QUESTION_AUXILIARIES = "is|are|was|were|do|does|did|can|could|will|would|should|has|have|had|must|may|might";
const QUESTION_NOUN_WORD = `(?!(?:a|an|the|this|that|these|those|i|you|he|she|it|we|they|${QUESTION_AUXILIARIES})\\b)[a-z0-9µ°'’/-]+`;
const PREPOSITIONAL_INTERROGATIVE = new RegExp(
  `^(?:at|during|in|on|over|under|for|from|to|by|with)\\s+(?:which|what)\\s+` +
  `(?:${QUESTION_NOUN_WORD}\\s+){1,6}(?:(?:of|in|for)\\s+(?:(?:the|a|an)\\s+)?(?:${QUESTION_NOUN_WORD}\\s+){1,6})?` +
  `(?:${QUESTION_AUXILIARIES})\\s+\\S`,
);

const words = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

/**
 * Split into clauses on real boundaries. Newlines are preserved (a task very
 * often sits on its own line after a table), and a clause may also start after
 * a closing bracket/quote that follows a full stop — "…afterwards.) Explain …"
 * — or after a markdown table row ends with "|".
 */
const clauses = (s: string): string[] =>
  s
    .split(/(?<=[.?!][)"'\]]?)\s+|[\r\n]+|(?<=\|)\s+|;\s+|:\s+/)
    .map((c) => c.trim())
    .filter(Boolean);

/** Leading adverbs never stop a clause being an instruction ("Briefly outline…"). */
const LEAD_ADVERB = /^(briefly|now|then|next|carefully|clearly|fully|concisely|also|finally|hence(?:,?\s+or\s+otherwise)?,?|in your answer,?|for this question,?)\s+/;

const REFERENCE_LEAD = /^(?:with reference to|referring to|based on|drawing on|from) \S/;

function isReferenceItem(piece: string): boolean {
  const item = piece.replace(/^(?:and|as well as|along with|together with) /, "");
  const sources = item.replace(/(?:^| and )(?:using )?your (?:own )?(?:knowledge|understanding)(?: (?:of|about|and|from) .+)?$/, "");
  // Lists can repeat the label ("Figure 2") or just give its suffix ("B and C").
  return !sources || sources.split(" and ").every(label =>
    /^(?:(?:booklet )?(?:extracts?|figures?|sources?|tables?|graphs?|maps?) )?(?:[a-z]|\d+[a-z]?)$/.test(label));
}

export const startsWithCommand = (raw: string): boolean => {
  let c = raw;
  // More than one modifier is common: "Now briefly outline ...".
  for (let i = 0; i < 4; i++) {
    const next = c.replace(LEAD_ADVERB, "").trim();
    if (next === c) break;
    c = next;
  }
  return hasTranslatedInstruction(c) || COMMAND_VERBS.some((v) => c.startsWith(v + " ") || c.startsWith(v + ",") || c === v) ||
    INTERROGATIVES.some((w) => c.startsWith(w + " ")) ||
    PREPOSITIONAL_INTERROGATIVE.test(c);
};


/**
 * Does this text ask the student to DO something?
 * Only imperative/interrogative clauses count — a narrative sentence such as
 * "They measured the diameter of the zone of inhibition" must not.
 */
export function hasAssessedTask(raw: string | null | undefined): boolean {
  if (!raw) return false;
  const text = proseOnly(String(raw)).toLowerCase().replace(/[^\S\r\n]+/g, " ").trim();
  if (!text) return false;
  if (hasDelimitedInstruction(text)) return true;

  for (const clause of clauses(text)) {
    const c = clause.replace(/^[\s"'(\[|*\-–—]+/, "").trim();
    // Imperative or interrogative opener (question mark optional).
    if (startsWithCommand(c)) return true;
    // A command clause can also follow a bracketed aside or a table cell
    // inside the same "sentence": "…(assume a graph.) explain the effect…".
    for (const seg of c.split(/(?<=[).\]])\s+|\s\|\s/)) {
      const s = seg.replace(/^[\s"'(\[|*\-–—]+/, "").trim();
      if (s !== c && startsWithCommand(s)) return true;
    }
    // A short introduction can precede the command. A recognised source
    // list can be longer and include ", and your own knowledge,". Stop at
    // the first non-reference so "researchers observe, measure and record"
    // cannot supply a stray command.
    const comma = c.indexOf(", ");
    if (comma > 0) {
      const lead = c.slice(0, comma).trim();
      const reference = REFERENCE_LEAD.test(lead);
      if (reference || /^by (?:drawing|plotting|sketching|using|considering)\b/.test(lead) || (comma < 80 && lead.split(" ").length <= 10)) {
        let start = comma + 2;
        while (reference) {
          const next = c.indexOf(", ", start);
          if (next < 0 || !isReferenceItem(c.slice(start, next))) break;
          start = next + 2;
        }
        const rest = c.slice(start).replace(/^[\s"'(\[|*\-–—]+/, "").trim();
        if (startsWithCommand(rest)) return true;
      }
    }
    // Conditional calculation stems put the givens first: "If 20 units
    // measured 150 µm, and the cell was 8 units, calculate its diameter."
    // Accept a command after ANY comma when the clause opens with a condition.
    if (/^(if|given( that)?|assuming( that)?|suppose|supposing|when|where|since)\b/.test(c)) {
      const pieces = c.split(", ");
      for (let i = 1; i < pieces.length; i++) {
        const rest = pieces.slice(i).join(", ").replace(/^(and|then)\s+/, "").replace(/^[\s"'(\[|*\-–—]+/, "").trim();
        if (startsWithCommand(rest)) return true;
      }
    }



    // Explicit completion / selection instructions.
    if (/\b(complete the (table|diagram|sentence|graph)|fill in|tick (one|two|the) box|choose one answer|select one)\b/.test(c)) {
      return true;
    }
    // "Your answer should include…" style directed responses.
    if (/\byour answer should\b/.test(c)) return true;
  }
  return false;
}


// Deliberate multi-step tasks are common. Only block a repeated instruction
// or competing methods for the very same displayed target.
export function hasCompetingInstructions(text: string): boolean {
  const instructions = proseOnly(text).split(/\n+|(?<=[.?!])\s+/)
    .filter(line => line.length >= 12 && hasAssessedTask(line)).map(line => words(line).replace(/[.?!]+$/, ""));
  if (new Set(instructions).size < instructions.length) return true;
  const methods = instructions.filter(line => /\b(?:or|alternatively)\b.*\balgebraic(?:ally)?\b/.test(line));
  return methods.some(method => instructions.some(other => {
    if (other === method || !/\b(?:graph(?:ically)?|plot|drawing)\b/.test(other) || !/\bestimat/.test(other)) return false;
    const target = other.match(/(?:equation|solutions? (?:to|of)|roots? of)\s+(.+)$/)?.[1];
    return !!target && target.includes('=') && method.endsWith(target);
  }));
}

/** Deterministically assemble displayed text so the task survives every transform. */
export function assembleQuestionText(part: CandidatePart): string {
  return assembledModelText(part);
}

/**
 * Normalise the two answer-key field names used by supported model outputs.
 * Generation asks for `correct_answer`, but Gemini may return the semantically
 * equivalent `expected_answer`. A repair is usable only when its number, task,
 * and rewritten key are all present.
 */
export function normalizeRepairPart(raw: unknown): NormalizedRepairPart | null {
  if (!raw || typeof raw !== "object") return null;
  const part = raw as Record<string, unknown>;
  const questionNumber = String(part.question_number ?? "").trim();
  const correctAnswer = readAnswerKey(part);
  const questionText = assembledModelText(part);
  if (!questionNumber || !questionText || !correctAnswer || !hasAssessedTask(questionText)) {
    return null;
  }
  const options = coerceMcqOptions(part) ?? undefined;
  const calculation = readPhysicsCalculationKey(part);
  const answer = calculation.checks !== undefined ? calculation.answer : correctAnswer;

  return {
    questionNumber,
    questionText,
    correctAnswer: String(physicsCalculationPrivateKey(part, options ? canonicalMcqAnswer(answer, options) : answer)),
    options: options?.length ? options : undefined,
  };
}

const partIdOf = (p: CandidatePart, index: number) =>
  String(p.id ?? p.question_number ?? `part_${index + 1}`);

const groupIdOf = (p: CandidatePart, index: number) =>
  String(
    p.root_question_number ??
      p.parent_question_number ??
      String(p.question_number ?? `part_${index + 1}`).match(/^\d+/)?.[0] ??
      partIdOf(p, index),
  );

export interface ValidateOptions {
  /** Public inserts visible to the whole sitting. Never pass private keys here. */
  sharedResources?: unknown;
  /** Single-part repair validates options before the whole plan can be checked. */
  binaryRepair?: boolean;
  /** Server-owned new-attempt policy, never inferred from a model's fields. */
  physicsGeneration?: boolean;
  physicsPlan?: PhysicsPaperPlan | null;
  /** Only the bounded repetition-repair pass may defer this whole-paper check. */
  checkRepetition?: boolean;
  /** Practice can explicitly identify an unrelated discipline. Other
   * callers retain the existing checks for biology resource contracts. */
  biologyResources?: boolean;
  plan?: PaperPlan | null;
  /** Server-resolved qualification, distinct from difficulty. */
  scope?: BiologyScope;
  /** Expected achievable marks from the plan; omitted when there is no plan. */
  expectedTotalMarks?: number | null;
  /** Expected number of scored parts from the plan. */
  expectedPartCount?: number | null;
  /** Resource ids/labels that are resolvable (question-local or shared). */
  availableResources?: Set<string> | string[];
}

export function validateQuestionCandidates(
  parts: CandidatePart[],
  options: ValidateOptions = {},
): ValidationResult {
  const defects: QuestionDefect[] = [];
  const available = new Set(
    Array.isArray(options.availableResources)
      ? options.availableResources
      : [...(options.availableResources ?? [])],
  );

  let totalMarks = 0;
  const groupChains = new Map<string, string[][]>();
  parts.forEach((part, index) => {
    const chain = statedFoodChain(assembleQuestionText(part));
    if (chain) {
      const group = groupIdOf(part, index);
      groupChains.set(group, [...(groupChains.get(group) ?? []), chain]);
    }
  });

  parts.forEach((part, index) => {
    const partId = partIdOf(part, index);
    const parentId = part.parent_question_number ?? part.root_question_number ?? null;
    const marks = Number(part.marks ?? 0);
    const scored = marks > 0;
    const displayed = assembleQuestionText(part);
    const type = isMcqType(part.question_type) ? 'mcq' : String(part.question_type ?? "").toLowerCase();
    const push = (code: DefectCode, detail: string) =>
      defects.push({ partId, parentId, code, detail });

    totalMarks += Number.isFinite(marks) ? marks : 0;

    const resources = resolveQuestionResources({ ...part, question_text: displayed });
    resources.issues.forEach(issue => push(issue.code, issue.detail));
    if ((isGenericPlan(options.plan) || options.physicsGeneration) && /physics/i.test(options.scope?.subject ?? ''))
      physicsResourceIssues({...part, question_text:displayed}).forEach(issue => push(issue.code,issue.detail));
    if (options.physicsGeneration && /\bphysics\b/i.test(options.scope?.subject ?? '')) {
      physicsFigureIssues({...part, question_text:displayed}, {requireContract:scored})
        .forEach(issue => push(issue.code as DefectCode, issue.detail));
      if (scored) physicsCalculationIssues({...part, question_text:displayed})
        .forEach(issue => push(issue.code as DefectCode, issue.detail));
    }
    const chains = groupChains.get(groupIdOf(part, index)) ?? [];
    const unambiguousChain = chains.length && chains.every(chain => JSON.stringify(chain).toLowerCase() === JSON.stringify(chains[0]).toLowerCase()) ? chains[0] : undefined;
    if (options.biologyResources !== false) biologyQuestionIssues({ ...part, question_text: displayed }, resources.chart ?? part.diagram_config ?? part.diagramConfig, unambiguousChain,
      scored && !!options.scope && isGcseBiology(options.scope))
      .forEach(issue => push(issue.code, issue.detail));
    const levelIssue = options.scope ? biologyContentIssue({ ...part, question_text: displayed }, options.scope) : null;
    if (levelIssue) push('out_of_level', levelIssue);

    if ([displayed, part.question_latex, ...(coerceMcqOptions(part) ?? [])].some(s => s && damagedProgram(s)))
      push("damaged_code", "Supply a complete fenced program with the original line breaks and indentation. Preserve all statements.");
    if (resources.chart && !resources.issues.length) {
      graphIntegrityIssues(proseOnly(displayed), resources.chart, { scheme: part.correct_answer })
        .forEach(detail => push('invalid_resource', detail));
    }
    if (!scored) return; // unmarked context parents are legitimate
    if (hasCompetingInstructions(displayed))
      push('conflicting_task', 'Replace the conflicting or repeated instruction with one coherent task. Preserve the givens, links and marks and recompute the answer.');

    // 1. Assessed task
    const taskText = readQuestionTask(part);
    const taskPresent = taskText
      ? hasAssessedTask(taskText) ||
        (type === "mcq" && isTrueFalsePair(coerceMcqOptions(part) ?? []) && hasContextualBinaryTask(taskText, part.context))
      : hasAssessedTask(displayed);
    const pearsonTask=options.scope&&isEdexcelAlevelBiologyB(options.scope)&&pearsonAdditionalAssessedTask(taskText||displayed);
    if (!taskPresent && !pearsonTask) {
      push("missing_task", "Scored part contains context but no assessed instruction.");
    }

    // 2. Options
    const mcqOptions = type === "mcq" ? coerceMcqOptions(part) : null;
    if (type === 'mcq') {
      const statementIssue = statementCombinationIssue(`${displayed}\n${statementTableText(resources.table)}`, mcqOptions);
      if (statementIssue) push('invalid_statements', statementIssue);
    }
    const binary = options.plan
      ? options.plan.parts.some(p => p.questionNumber === String(part.question_number) && p.mcqStyle === "true_false")
      : options.binaryRepair;
    if (type === "mcq" && binary) {
      if (!mcqOptions || !isTrueFalsePair(mcqOptions))
        push("invalid_options", "Supply one true and one false label in the same language.");
    } else if (type === "mcq" && (!mcqOptions || mcqOptions.length < 3 || mcqOptions.some(o => !o.trim()) || new Set(mcqOptions.map(mcqComparable)).size !== mcqOptions.length)) {
      push("invalid_options", "Single-select MCQ needs at least 3 distinct non-empty options with unambiguous labels.");
    }

    // 3. Answer key
    const answer = flattenAnswerKey(part.correct_answer);
    if (answer === undefined || answer === null || answer === "") {
      push("missing_answer", "Scored part has no expected answer / mark scheme.");
    } else if (type === "mcq" && mcqOptions) {
      const answerText = canonicalMcqAnswer(String(answer), mcqOptions).trim();
      const letter = /^[A-Za-z]$/.test(answerText)
        ? answerText.toUpperCase().charCodeAt(0) - 65
        : -1;
      const matchesOption = mcqOptions.some(
        (o) => mcqComparable(String(o ?? "")) === mcqComparable(answerText),
      );
      const validLetter = letter >= 0 && letter < mcqOptions.length;
      if (!matchesOption && !validLetter) {

        push("answer_mismatch", "MCQ answer matches no option.");
      }
    }

    // The same narrow algebra checks apply wherever an expression occurs.
    markSchemeConsistencyIssues(part).forEach(issue => {
      if (!defects.some(d => d.partId === partId && d.code === issue.code && d.detail === issue.detail))
        push(issue.code, issue.detail);
    });

    // 4. Verify the kind and identity of every referenced resource.
    const plannedId = options.plan?.parts.find(p => p.questionNumber === String(part.question_number))?.partId;
    referenceIssues(part, resources, available, options.sharedResources, plannedId)
      .forEach(issue => push(issue.code, issue.detail));
  });

  // 5. Mark / count totals against the plan
  const choicePlan = options.plan && options.plan.choiceSections !== undefined ? options.plan : null;
  if (choicePlan && options.expectedTotalMarks != null && options.expectedTotalMarks !== choicePlan.totalMarks) {
    defects.push({
      partId: "paper",
      parentId: null,
      code: "incorrect_mark_total",
      detail: `Expected achievable marks ${options.expectedTotalMarks} differ from the saved choice plan ${choicePlan.totalMarks}.`,
    });
  }
  const expectedPrintedMarks = choicePlan ? printedPlanMarks(choicePlan) : options.expectedTotalMarks;
  if (expectedPrintedMarks != null && totalMarks !== expectedPrintedMarks) {
    defects.push({
      partId: "paper",
      parentId: null,
      code: "incorrect_mark_total",
      detail: `Total marks ${totalMarks} does not match planned ${expectedPrintedMarks}.`,
    });
  }
  if (options.expectedPartCount != null) {
    const scoredParts = parts.filter((p) => Number(p.marks ?? 0) > 0).length;
    if (scoredParts !== options.expectedPartCount) {
      defects.push({
        partId: "paper",
        parentId: null,
        code: "incorrect_mark_total",
        detail: `Scored part count ${scoredParts} does not match planned ${options.expectedPartCount}.`,
      });
    }
  }

  defects.push(...validateBiologyPlan(parts, options.plan, {physicsFigures:options.physicsGeneration}));
  for (const issue of validateMathsContentIntegrity(parts)) {
      const index = parts.findIndex((part, i) => String(part.question_number ?? i + 1) === issue.questionNumber);
      if (index < 0) continue;
      const part = parts[index];
      defects.push({ partId: partIdOf(part, index), parentId: groupIdOf(part, index),
        code: 'invalid_calculation', detail: issue.detail });
  }
  if (options.physicsGeneration && options.plan)
    defects.push(...physicsPaperPlanIssues(parts, options.plan, options.physicsPlan, {checkRepetition:false}));
  if ((isGenericPlan(options.plan) || options.physicsGeneration) && options.checkRepetition !== false)
    defects.push(...repeatedConceptDefects(parts, options.plan ?? undefined));

  defects.push(...answerDisclosureDefects(parts, options.sharedResources));
  const failedPartIds = [...new Set(defects.map((d) => d.partId))].filter((id) => id !== "paper");
  const failedGroupIds = [
    ...new Set(
      parts
        .map((p, i) => ({ group: groupIdOf(p, i), id: partIdOf(p, i) }))
        .filter((p) => failedPartIds.includes(p.id))
        .map((p) => p.group),
    ),
  ];

  return { defects, failedPartIds, failedGroupIds, ok: defects.length === 0 };
}

/** Model numbering may already include Q; diagnostics add it exactly once. */
export const questionLabel = (value: unknown): string =>
  `Q${String(value ?? '').trim().replace(/^Q\s*(?=\d)/i, '')}`;

export const describeDefects = (defects: QuestionDefect[], parts: CandidatePart[] = []): string => {
  const numbers = new Map(parts.map((part, index) => [partIdOf(part, index), part.question_number]));
  return defects.map((d) => `${numbers.get(d.partId) ? `${questionLabel(numbers.get(d.partId))} [${d.partId}]` : d.partId}: ${d.code} — ${d.detail}`).join("; ");
};
