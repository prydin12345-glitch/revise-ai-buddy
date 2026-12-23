// @vitest-environment node
import { resolveProfileContext as client } from "../../src/lib/profile-context";
import { resolveProfileContext as server, toStoredGenerationContext } from "../functions/_shared/profile-context";
import { validateGenericPlan } from "../functions/_shared/profile-template-plan-validator";
import { expect, it } from "vitest";
import { prepareProfileSave } from "../functions/_shared/profile-builder-service";
import { templateSnapshotPlan } from "../functions/_shared/profile-template-context";
import { boundaryHandler, extract } from "./aqa-alevel-runtime";
import source from "./fixtures/international/written-maths.json";
import { prepareFrenchRequest, buildProfile, exercises, frenchPaper, identity, written } from "./international-french-fixture";

it("builds and freezes the written Terminale assessment with topics from its separate programme", async () => {
  const { review, snapshot, plan, model } = await buildProfile();
  expect(model.mock.calls.map(call => call[3])).toEqual(["extraction", "draft"]);
  expect(snapshot.context.evidence?.documents).toHaveLength(2);
  expect(snapshot.context.template.identity).toMatchObject({ ...identity, component: written });
  expect(snapshot.context.template.warnings.join(" ")).toContain("2 of 20");
  expect(plan).toMatchObject({ exercises, parentCount: 4, totalMarks: 20, durationMinutes: 240,
    profileIdentity: { outputLanguage: "fr", sourceLanguage: "fr", qualification: identity.qualification } });
  expect(plan.choiceSections).toBeUndefined();

  const edited = structuredClone(review.proposal!.template);
  edited.sections[0].groups[0].parts[0].marks--;
  edited.sections[0].groups[1].parts[0].marks++;
  expect(() => prepareProfileSave(review.proposal!, edited)).toThrow(/exercise/i);
  snapshot.context.evidence!.exercises!.languageMarks = 1;
  expect(() => templateSnapshotPlan(snapshot)).toThrow(/binding/);
});

it("generates and publishes four French exercises from the frozen assessment without a translation pass", async () => {
  const { snapshot, rows } = await frenchPaper();
  const result = await extract({}, "full_mock", "paper_1", { subject: identity.subject, rows, snapshot });
  expect(String(result.error ?? "")).toBe("");
  expect(result.generationCalls).toHaveLength(1);
  expect(result.repairCalls).toHaveLength(0);
  const prompt = JSON.stringify(result.generationCalls[0].messages);
  expect(prompt).toContain("Saved assessment language: French (fr)");
  expect(prompt).toContain("4 independent exercises");
  expect(prompt).toContain("Language quality is assessed once across the script");
  expect(result.drafts.map(q => q.question_text)).toEqual(rows.map(q => q.task));
  const handler = await boundaryHandler("publish-exam", result.drafts, "full_mock", "paper_1", snapshot, [], false, {
    status: "draft", subject_id: identity.subject,
  });
  const response = await handler.run({ draftId: "exam" });
  expect(response.status, await response.clone().text()).toBe(200);
  expect(handler.writes.find(w => w.table === "exam_questions")?.value).toHaveLength(4);
});


it("refuses a programme for another level before reading it with the model", async () => {
  const { select, model } = await prepareFrenchRequest(source.notice.replaceAll("terminale", "première"));
  await expect(select()).rejects.toThrow(/matching subject and course scope/);
  expect(model).not.toHaveBeenCalled();
});

it("reuses the French exercise rules to repair a statement without an assessed task", async () => {
  const { snapshot, rows } = await frenchPaper();
  const context = "Les points A et B sont dans le plan.";
  const result = await extract({
    mutate(questions) { Object.assign(questions[0], { task: context, question_text: context }); },
    repair: () => ({ parts: [{ question_number: rows[0].question_number, task: rows[0].task, correct_answer: rows[0].correct_answer }] }),
  }, "full_mock", "paper_1", { subject: identity.subject, rows, snapshot });
  expect(String(result.error ?? "")).toBe("");
  expect(result.generationCalls).toHaveLength(1);
  expect(result.repairCalls).toHaveLength(1);
  const prompt = JSON.stringify(result.repairCalls[0].messages);
  expect(prompt).toContain("Saved assessment language: French (fr)");
  expect(prompt).toContain("4 independent exercises");
  expect(result.drafts[0].question_text).toContain(rows[0].task);
});

it("retains the uncoded assessment title in both resolvers despite competing account defaults", async () => {
  const {review} = await buildProfile();
  const saved = prepareProfileSave(review.proposal!, review.proposal!.template);
  const profile = { id:"profile", ...saved.settings, profile_template:saved.context };
  const expected = {subjectName:identity.subject, examBoard:identity.organisation, educationalTier:identity.qualification,
    assessmentTier:null, paperId:written, componentCode:null};
  expect(client({subjectName:"Maths",profile, preferredExamBoard:"AQA",preferredEducationalLevel:"GCSE"})).toMatchObject(expected);
  const db = {from(){return this;},select(){return this;},eq(){return this;},maybeSingle(){return {data:profile};}};
  const resolved = await server(db,{userId:"owner",profileId:profile.id,subjectName:"Maths",examBoard:"AQA",educationalTier:"GCSE"});
  expect(resolved).toMatchObject(expected);
  expect(toStoredGenerationContext(resolved)).toMatchObject({component_code:null,paper_id:written,
    profile_template:{plan:{profileIdentity:{outputLanguage:"fr"},exercises}}});
});

it("rejects explicit dependencies between independent exercises",async () => {
  const {rows,plan} = await frenchPaper();
  const task = "Utiliser le résultat de l’exercice 1 pour calculer la dérivée de f.";
  Object.assign(rows[1],{task,question_text:task});
  expect(validateGenericPlan(rows,plan)).toContainEqual(expect.objectContaining({
    code:"assessment_rule_mismatch",repairable:true,parentId:"2",
  }));
});
