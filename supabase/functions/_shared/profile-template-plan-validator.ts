import { validTopicBalance } from "./profile-topic-balance.ts";
import { assessmentRuleIssue } from "./assessment-rules.ts";
import { achievablePlanMarks, type PaperPlan } from "./paper-contract-types.ts";
import type {
  CandidatePart,
  QuestionDefect,
} from "./question-contract-validator.ts";
import { resolveQuestionResources } from "./question-resources.ts";
import { singleChoiceKey } from "./single-choice-marking.ts";
import { duplicatesLanguageCriterion } from "./paper-criterion.ts";
import { flattenAnswerKey, isMcqType } from "./model-question-normalization.ts";
import {readPhysicsFigureContract} from './physics-diagram-contract.ts';
export function unsupportedTemplateResource(row: CandidatePart, allowPhysicsFigures = false): boolean {
  const resources = resolveQuestionResources(row);
  return (
    !!resources.passage ||
    !!resources.essay ||
    [row.diagram_config, row.diagramConfig, row.chart_data].some(
      (config) =>
        config &&
        typeof config === "object" &&
        !(allowPhysicsFigures && readPhysicsFigureContract(config)) &&
        ![
          "data_table",
          "line_chart",
          "bar_chart",
          "scatter_plot",
          "histogram",
          "pie_chart",
          "box_plot",
        ].includes((config as any).type),
    )
  );
}
export function validateGenericPlan(
  rows: CandidatePart[],
  plan: PaperPlan,
  options: {physicsFigures?:boolean} = {},
): QuestionDefect[] {
  const defects: QuestionDefect[] = [],
    seen = new Set<string>();
  const hasChoicePlan = plan.choiceSections !== undefined;
  if (hasChoicePlan) {
    try {
      if (!validTopicBalance(plan)) throw Error("The offered essays do not balance the compulsory question across both parts.");
      if (achievablePlanMarks(plan) !== plan.totalMarks)
        throw Error("Achievable marks differ from the choice plan total.");
    } catch (error) {
      return [{ partId: "paper", parentId: null, code: "plan_mismatch", detail: (error as Error).message }];
    }
  }
  for (const r of rows) {
    const number = String(r.question_number),
      p = plan.parts.find((p) => p.questionNumber === number);
    const fail = (
      detail: string,
      code: QuestionDefect["code"] = "plan_mismatch",
    ) =>
      defects.push({
        partId: String(r.id ?? number),
        parentId: r.parent_question_number ?? null,
        code,
        detail,
      });
    if (!p || seen.has(number)) {
      fail("Unexpected or duplicate template part.");
      continue;
    }
    seen.add(number);
    const resource = resolveQuestionResources(r);
    if (p.assessmentRule) {
      const detail = assessmentRuleIssue(p.assessmentRule, resource.text);
      if (detail) defects.push({
        partId: String(r.id ?? number), parentId: p.parentId, code: "assessment_rule_mismatch",
        detail, repairable: true,
      });
    }
    if (plan.exercises?.languageMarks &&
        [resource.text, r.question_latex, flattenAnswerKey(r.correct_answer)].some(value =>
          typeof value === "string" && duplicatesLanguageCriterion(value))) {
      defects.push({ partId: String(r.id ?? number), parentId: p.parentId, code: "assessment_rule_mismatch",
        detail: "Language quality is already assessed across the paper. Replace the language allocation with subject work and its subject-only key.", repairable: true });
    }
    if (plan.exercises) {
      // Within-exercise references remain valid. A different numbered
      // exercise, or the previous exercise, is an explicit dependency.
      const mentions = resource.text.normalize("NFC").toLowerCase();
      const others = [...mentions.matchAll(/\b(?:exercice|ejercicio|exercise)\s+(?:n[°º]\s*)?(\d+)\b/gu)]
        .some(m => Number(m[1]) !== Number(p.parentId));
      if (others || /(?:exercice (?:précédent|suivant)|ejercicio (?:anterior|siguiente)|(?:previous|next) exercise)\b/iu.test(mentions)) {
        defects.push({ partId: String(r.id ?? number), parentId: p.parentId, code: "assessment_rule_mismatch",
          detail: "Each exercise must be independent. Supply its own givens and remove references to other exercises.", repairable: true });
      }
    }
    if ((hasChoicePlan || plan.exercises) && [r.root_question_number, r.parent_question_number]
      .some(value => value != null && value !== "" && String(value) !== p.parentId))
      fail(plan.exercises ? "Exercise group differs from the saved paper." : "Question group differs from the saved choice plan.");
    if (
      Number(r.marks) !== p.marks ||
      r.topic_tag !== p.topic
    )
      fail("Marks/topic differ from the saved template.");
    if (isMcqType(r.question_type) !== (p.responseType === "mcq_single") ||
        (plan.exercises && p.responseType !== "mcq_single" && r.question_type !== p.responseType))
      fail("Response format differs from template.");
    if (p.responseType === "mcq_single") {
      try { singleChoiceKey(r, p.mcqStyle === "true_false"); }
      catch (error) { fail((error as Error).message, "invalid_options"); }
    }
    if (unsupportedTemplateResource(r, options.physicsFigures))
      fail(
        "A reviewed course/asset adapter is required for this resource.",
        "invalid_resource",
      );
    if (p.resource === "data_table" && !resource.table)
      fail("Planned table is missing.", "missing_required_resource");
    if (
      p.resource === "graph" &&
      (!resource.chart || resource.chart.type === "data_table")
    )
      fail("Planned graph is missing.", "missing_required_resource");
  }
  for (const p of plan.parts)
    if (!seen.has(p.questionNumber))
      defects.push({
        partId: p.partId,
        parentId: p.parentId,
        code: "plan_mismatch",
        detail: "Missing planned part " + p.questionNumber,
      });
  return defects;
}
