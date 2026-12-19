// @vitest-environment node
import { expect, it } from "vitest";
import { validateQuestionCandidates } from "../functions/_shared/question-contract-validator";
import { compileTemplate, templateInstructions } from "../functions/_shared/profile-template";
import { templateFixture } from "./profile-builder-fixtures";
import type { AssessmentRule } from "../functions/_shared/paper-contract-types";
import { yearRanges } from "../functions/_shared/assessment-rules";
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

const later: AssessmentRule = { ...breadth, period: { start: 1149, end: 1204, group: "second", boundary: 1149 } };
const spanning: AssessmentRule = { ...interpretation, period: { start: 1071, end: 1204, group: "both", boundary: 1149 } };

it("checks the assessed period inside its allocated heading, even with the expected topic tag", () => {
  for (const text of [
    "Assess the development of trade in the years 1149–1169.",
    "'Trade drove political change between 1184 and 1204.' Assess the validity of this view.",
    "Evaluate changes to government between c. 1149 and c. 1187.",
  ]) expect(validate(text, later).defects).toEqual([]);
  for (const text of [
    "Assess developments from 1099 to 1149.",
    "Assess developments from 1148 to 1187.",
    "Assess developments between 1184 and 1205.",
    "Assess developments in 1187–1204.",
    "The later period spans 1149–1204. Assess developments from 1099 to 1149.",
    "The later period spans 1149–1204. Assess changes in 1187.",
    "Assess developments from 1187 to 1204 (1149–1204).",
  ]) expect(validate(text, later).defects).toContainEqual(expect.objectContaining({
    code: "assessment_rule_mismatch", partId: "essay", repairable: true, detail: expect.stringContaining("1149"),
  }));
});

it("checks the interpretation question independently of essay length, with strict crossing for both parts", () => {
  const first: AssessmentRule = { ...interpretation, period: { start: 1071, end: 1149, group: "first", boundary: 1149 } };
  const question = (range: string) => refs + "assess how convincing the arguments are about trade " + range + ".";
  expect(validate(question("1140–1149"), first).defects).toEqual([]);
  expect(validate(question("1140–1150"), spanning).defects).toEqual([]);
  expect(validate(question("1140–1150"), first).ok).toBe(false);
  expect(validate(argumentTask, first).ok).toBe(false);
  expect(validate(argumentTask, interpretation).ok).toBe(true);
  for (const text of [
    question("1099–1149"), question("1149–1204"), question("1066–1150"),
    question("1099–1149 and 1149–1204"), "Topic: 1071–1204. " + argumentTask,
  ]) expect(validate(text, spanning).ok).toBe(false);
});

it.each([
  ["the period c. 1900–c. 25", 1900, 1925],
  ["between 1918 and 39", 1918, 1939],
  ["1918‑39", 1918, 1939],
] as const)("reads the connected range %s", (text, start, end) => {
  expect(yearRanges(text)).toEqual([{ start, end }]);
});

it.each(["1890–10", "1204–1149", "12–44", "in 1071 and 1149"])(
  "does not guess a period for %s", text => { expect(yearRanges(text)).toEqual([]); },
);

it("describes assigned dates and binds each allocation field to the checkpoint", async () => {
  const plan = fixture(spanning);
  const prompt = templateInstructions(plan);
  expect(prompt).toMatch(/before 1149/i);
  expect(prompt).toMatch(/after 1149/i);
  expect(templateInstructions(plan, [])).not.toContain("1149");
  const key = await checkpointPlanKey(plan);
  for (const period of [
    { ...spanning.period!, start: 1099 }, { ...spanning.period!, end: 1187 },
    { ...spanning.period!, boundary: 1150 }, { ...spanning.period!, group: "first" as const },
  ]) expect(await checkpointPlanKey(fixture({ ...spanning, period }))).not.toBe(key);
  expect(await checkpointPlanKey(fixture({
    ...interpretation, period: { boundary: 1149, group: "both", end: 1204, start: 1071 },
  }))).toBe(key);
});
