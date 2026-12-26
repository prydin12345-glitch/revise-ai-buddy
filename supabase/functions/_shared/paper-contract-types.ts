// Shared paper shapes for frontend previews and backend generation.
import type { AssessmentTier } from './assessment-tier.ts';

export type PaperMode = "full_mock" | "short_practice" | "custom";
export type ResponseType = "mcq_single" | "short_answer" | "long_form";
export type ResourceKind = "data_table" | "graph" | "diagram" | "passage" | "essay_choice" | "none";

// Resolved from verified assessment instructions, never authored by a draft model.
export interface AssessmentRule {
  taskFamily?: 'interpretation_evaluation' | 'source_utility';
  period?: { start: number; end: number; group: "first" | "second" | "both"; boundary: number };
  minimumYears?: number;
  excludeSingleEvent?: boolean;
}

export interface PlannedPart {
  assessmentRule?: AssessmentRule;
  partId: string;
  parentId: string;
  questionNumber: string;
  topic: string;
  /** Optional draft intent. No change to existing frozen parts. */
  skillFocus?: string;
  responseType: ResponseType;
  marks: number;
  /** AO target — cognitive demand, tracked separately from response type. */
  demand: "AO1" | "AO2" | "AO3";
  resource: ResourceKind;
  resourceId?: string;
  /** Number of passages for the planned response when specified by its source. */
  passageCount?: number;
  section?: 'A' | 'B';
  /** Authored single-select style, independent of AO and mathematical demand. */
  mcqStyle?: 'recall' | 'calculation' | 'data' | 'graph' | 'statements' | 'practical' | 'true_false';
  specRefs?: string[];
  mathsMarks?: number;
  practicalMarks?: number;
  /** Authored common-tier demand target, not a claim that independent papers share questions. */
  commonTierTarget?: boolean;
  /** Separate official response-mark allocations from template group choices. */
  assessmentRole?: 'structured' | 'extended_response' | 'comprehension' | 'critical_analysis' | 'synoptic_essay';
  aoMarks?: Partial<Record<PlannedPart['demand'], number>>;
}

/** Student choice is over entire printed parent questions, including all their parts. */
export interface PlanChoiceSection {
  id: string;
  title: string;
  answerCount: number;
  parentIds: string[];
}

/** Frozen curriculum information for downstream generators and repairs.
 * This intentionally contains no owner data, file references or source text. */
export interface ProfileIdentity {
  country: string;
  educationSystem: string;
  qualification: string;
  organisation: string;
  subject: string;
  tierApplicability?: "not_applicable";
  sourceLanguage?: string;
  outputLanguage?: string;
}

export interface ExerciseRules {
  count: number;
  minMarks: number;
  maxMarks: number;
  languageMarks?: number;
}
export interface PaperPlan {
  exercises?: ExerciseRules;
  profileIdentity?: ProfileIdentity;
  courseId: string;
  paperId: string;
  mode: PaperMode;
  contractVersion: number;
  tier: AssessmentTier | null;
  parts: PlannedPart[];
  /** Distinct parent groups printed in the paper, including all alternatives. */
  parentCount: number;
  /** Scored parts printed in the paper, including all alternatives. */
  partCount: number;
  /** Maximum achievable marks after applying choice limits. */
  totalMarks: number;
  /** Omits compulsory sections; their groups are implicit. */
  choiceSections?: PlanChoiceSection[];
  durationMinutes: number;
  label: string;
  componentCode?: string;
  /** Reviewed awarding-body edition, separate from the Examly layout version. */
  specificationVersion?: string;
}

export function printedPlanMarks(plan: Pick<PaperPlan, 'parts'>): number {
  return plan.parts.reduce((sum, part) => sum + part.marks, 0);
}

/** Validate the choice partition even when a plan has crossed a JSON boundary. */
export function achievablePlanMarks(plan: Pick<PaperPlan, 'parts' | 'choiceSections'>): number {
  if (plan.choiceSections === undefined) return printedPlanMarks(plan);
  if (!Array.isArray(plan.choiceSections) || !plan.choiceSections.length)
    throw Error('Invalid planned choice sections.');
  const groupMarks = new Map<string, number>();
  const questionNumbers = new Set<string>();
  let printed = 0;
  for (const part of plan.parts) {
    if (typeof part.parentId !== 'string' || typeof part.questionNumber !== 'string' ||
      part.questionNumber.match(/^([1-9]\d{0,2})(?:\([a-z]\))?$/)?.[1] !== part.parentId ||
      questionNumbers.has(part.questionNumber) || !Number.isInteger(part.marks) || part.marks < 1)
      throw Error('Invalid printed question in the planned choice paper.');
    questionNumbers.add(part.questionNumber);
    groupMarks.set(part.parentId, (groupMarks.get(part.parentId) ?? 0) + part.marks);
    printed += part.marks;
  }
  const sectionIds = new Set<string>(), choiceParents = new Set<string>();
  let omittedMarks = 0;
  for (const section of plan.choiceSections) {
    if (typeof section?.id !== 'string' || !section.id.trim() || typeof section.title !== 'string' || !section.title.trim() ||
      sectionIds.has(section.id) || !Array.isArray(section.parentIds) ||
      !Number.isInteger(section.answerCount) || section.answerCount < 1 || section.answerCount >= section.parentIds.length)
      throw Error('Invalid planned choice section.');
    sectionIds.add(section.id);
    const totals = section.parentIds.map(parent => {
      const marks = groupMarks.get(parent);
      if (marks === undefined || choiceParents.has(parent))
        throw Error('A planned choice group is missing or belongs to more than one choice section.');
      choiceParents.add(parent);
      return marks;
    });
    if (new Set(totals).size !== 1) throw Error('Planned choice groups must have equal marks.');
    omittedMarks += (totals.length - section.answerCount) * totals[0];
  }
  return printed - omittedMarks;
}

/** Human-readable summary used by the conversion preview in the UI. */
export const describePlan = (plan: PaperPlan): string =>
  `${plan.label}${plan.componentCode ? ` (${plan.componentCode})` : ''} — ${plan.partCount} parts across ${plan.parentCount} questions, ` +
  `${plan.totalMarks} marks, ${plan.durationMinutes} minutes` +
  (plan.tier && plan.tier !== 'not_tiered' ? ` (${plan.tier})` : "");
