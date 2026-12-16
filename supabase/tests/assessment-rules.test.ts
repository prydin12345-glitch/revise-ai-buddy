// @vitest-environment node
import { expect, it } from "vitest";
import { validateQuestionCandidates } from "../functions/_shared/question-contract-validator";
import { compileTemplate, templateInstructions } from "../functions/_shared/profile-template";
import { templateFixture } from "./profile-builder-fixtures";
import type { AssessmentRule } from "../functions/_shared/paper-contract-types";
import { checkpointPlanKey } from "../functions/_shared/generation-checkpoint";

const interpretation: AssessmentRule = { taskFamily: "interpretation_evaluation" };
const utility: AssessmentRule = { taskFamily: "source_utility" };
const breadth: AssessmentRule = { minimumYears: 20, excludeSingleEvent: true };
const refs = "Using Booklet Extract A, Booklet Extract B and Booklet Extract C and your understanding of the historical context, ";
const sourceTask = refs + "assess the value of these three extracts to an historian studying the Crusader states from 1099 to 1149.";
const argumentTask = refs + "assess how convincing the arguments are about the survival of the Crusader states.";

function fixture(rule?: AssessmentRule) {
  const template = templateFixture();
  template.marks = 25;
  template.sections = [{ id: "sec", title: "Section A", groups: [{ id: "group", parts: [{
    id: "essay", topic: template.topics[0], resource: "none", response: "long_form", demand: "AO3", marks: 25,
  }] }] }];
  const plan = compileTemplate(template);
  if (rule) plan.parts[0].assessmentRule = rule;
  return plan;
}

function validate(question_text: string, rule?: AssessmentRule) {
  const plan = fixture(rule);
  return validateQuestionCandidates([{
    id: "essay", question_number: "1", marks: 25, question_text, question_type: "long_form",
    topic_tag: plan.parts[0].topic, correct_answer: "Evaluate the arguments with evidence for the years 1071–1204.",
  }], { plan });
}

it("distinguishes historical arguments and source utility even with identical marks, AO and references", () => {
  for (const [rule, good, bad] of [[interpretation, argumentTask, sourceTask], [utility, sourceTask, argumentTask]] as const) {
    expect(validate(good, rule).defects).toEqual([]);
    expect(validate(bad, rule).defects).toContainEqual(expect.objectContaining({
      code: "assessment_rule_mismatch", partId: "essay", repairable: true,
    }));
    expect(validate(bad).defects).toEqual([]);
  }
  expect(validate("Evaluate the interpretations of the three historians in their historical context.", interpretation).defects).toEqual([]);
  expect(validate("Explain why the historians' arguments differ.", interpretation).ok).toBe(false);
  expect(validate(refs + "assess the validity of this view.", interpretation).ok).toBe(false);
  expect(validate("Assess how useful the sources are for investigating reform.", utility).defects).toEqual([]);
});

it.each([
  "Religious devotion was the primary reason for the success of the First Crusade between 1095 and 1099. Assess the validity of this view.",
  "The failure of the Second Crusade was primarily due to the poor strategic decisions of the crusader monarchs. Assess the validity of this view.",
  "Internal factionalism was the decisive reason for Saladin's triumph at the Battle of Hattin in 1187. Assess the validity of this view.",
  "Assess the reasons for the outcome of the Battle of Hattin in 1187 (1149–1187).",
  "Assess the extent of political change in the years 1100–1119.",
  "Evaluate the changes from 1149 to 1100.",
  "Assess developments in 1099 and 1149.",
])("rejects narrow or unverifiable essay scope only with source evidence: %s", (text) => {
  expect(validate(text, breadth).defects.map(d => d.code)).toEqual(["assessment_rule_mismatch"]);
  expect(validate(text).defects).toEqual([]);
});

it.each(["1099–1119", "c. 1071–c. 1099", "between 1099 and 1149", "from 1099 to 1149", "1900–20", "450–430 BC"])(
  "accepts a broad essay over %s", window => {
    expect(validate("Assess the significance of religious change across the period " + window + ".", breadth).defects).toEqual([]);
  },
);

it("binds the resume key and the batch instructions to the applicable rules", async () => {
  const plan = fixture(breadth);
  expect(await checkpointPlanKey(plan)).not.toBe(await checkpointPlanKey(fixture()));
  expect(await checkpointPlanKey(plan)).toBe(await checkpointPlanKey(fixture({ excludeSingleEvent: true, minimumYears: 20 })));
  expect(templateInstructions(plan)).toContain("at least 20 years");
  expect(templateInstructions(plan, [])).not.toContain("at least 20 years");
});

it("distinguishes the outcome of an event from later developments", () => {
  // The event is supporting evidence in a question about a period, not the outcome being assessed.
  expect(validate("Assess why royal authority declined after the Battle of Hastings between 1066 and 1087.", breadth).defects).toEqual([]);
  expect(validate("Assess why the Battle of Hastings was won in 1066 (1066–1087).", breadth).ok).toBe(false);
});
