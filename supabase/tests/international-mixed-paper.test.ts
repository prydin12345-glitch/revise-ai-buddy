// @vitest-environment node
import source from "./fixtures/international/written-maths.json";
import { ownerKey } from "./profile-builder-jobs-fixtures";
import { validateEvidenceTemplate } from "../functions/_shared/profile-evidence";
import { permittedChoiceStyles } from "../functions/_shared/profile-written-assessment";
import { it, expect } from "vitest";
import { boundaryHandler, extract } from "./aqa-alevel-runtime";
import { buildProfile, frenchPaper, identity, mixedFrenchPaper, prepareFrenchRequest } from "./international-french-fixture";
import { validateQuestionCandidates } from "../functions/_shared/question-contract-validator";
import { advanceSourceJob, confirmSourceJob } from "../functions/_shared/profile-builder-jobs";
import { prepareProfileSave } from "../functions/_shared/profile-builder-service";
import { type ProfileTemplate } from "../functions/_shared/profile-template";
import { releasedMcqKeyIndex } from "../../src/lib/mcq-review-key";

it("saves, generates and publishes a mixed paper with a single inclusive language allocation", async () => {
  const { snapshot, rows, model, plan } = await mixedFrenchPaper();
  expect(model.mock.calls.map(call => call[3])).toEqual(["extraction", "draft"]);
  expect(plan.parts.map(part => part.marks)).toEqual([1,1,2,5,5,6]);
  expect(plan.parts[1].mcqStyle).toBe("true_false");
  expect(new Set(plan.parts.map(part => part.topic)).size).toBe(5);
  expect(plan).toMatchObject({parentCount:4, totalMarks:20, durationMinutes:240, exercises:{languageMarks:2}});
  const result = await extract({}, "full_mock", "paper_1", {subject: identity.subject, rows, snapshot});
  expect(String(result.error ?? "")).toBe("");
  expect(result.generationCalls).toHaveLength(1);
  expect(result.repairCalls).toHaveLength(0);
  const prompt = JSON.stringify(result.generationCalls[0].messages);
  expect(prompt).toContain("mcqStyle=true_false");
  expect(prompt).toContain("Each exercise stands alone");
  expect(result.exam.generation_context.paper_design.mode).toBe("flat");
  expect(new Set(result.drafts.map(row => row.difficulty_level))).toEqual(new Set(["medium"]));
  expect(prompt).not.toContain("MCQ options must be four");
  const handler = await boundaryHandler("publish-exam", result.drafts, "full_mock", "paper_1", snapshot, [], false, {
    status: "draft", subject_id: identity.subject,
  });
  const response = await handler.run({ draftId: "exam" });
  expect(response.status, await response.clone().text()).toBe(200);
  const published = handler.writes.find(w => w.table === "exam_questions")!.value;
  expect(published).toHaveLength(6);
  expect(published.slice(0,2).map((row: any) => [row.question_type, row.options.length])).toEqual([["mcq",4],["mcq",2]]);
  expect(releasedMcqKeyIndex("Faux", published[1].options)).toBe(1);
  expect(releasedMcqKeyIndex("A", ["Paris", "London"])).toBeNull();
});

it("rejects malformed or unplanned two-option questions and mismatched keys", async () => {
  const { rows, plan } = await mixedFrenchPaper();
  const check = (index:number, options:string[], correct_answer:string) => validateQuestionCandidates(
    rows.map((r,i) => i === index ? {...r, options, correct_answer} : r), {plan});
  expect(check(0, ["Vrai","Faux"], "A").ok).toBe(false);
  expect(check(1, ["Vrai","Vrai"], "A").ok).toBe(false);
  expect(check(1, ["Vrai","False"], "A").ok).toBe(false);
  expect(check(1, ["Vrai","Faux","Autre","Aucune"], "A").ok).toBe(false);
  expect(check(1, ["Vrai","Faux"], "C").ok).toBe(false);
  expect(check(1, ["Faux","Vrai"], "B").ok).toBe(true);
});

type Mutation = (template:ProfileTemplate) => void;
const invalid: [string, string, Mutation][] = [
  ["exerciseCount", "exactly 4", t => {
    t.sections[0].groups.push({ id:"g5",parts:[{ ...t.sections[0].groups[0].parts[0], id:"p5" }] });
  }],
  ["exerciseMarks", "Exercise 1 has 3", t => {
    t.sections[0].groups[0].parts[0].marks--;
    t.sections[0].groups[1].parts[0].marks++;
  }],
  ["marks", "current sum is 18", t => {t.sections[0].groups[3].parts[0].marks = 4;}],
  ["selection", "compulsory", t => {t.sections[0].answerCount = 3;}],
  ["durationMinutes", "240 minutes", t => {t.durationMinutes=90;}],
  ["formats", "single-select", t => {t.sections[0].groups[0].parts[0].response="mcq_single";}],
  ["languageMarks", "separate language", t => {
    const group = t.sections[0].groups[3];
    group.parts[0].marks -= 2;
    group.parts.push({...group.parts[0],id:"maîtrise-de-la-langue",marks:2});
  }],
];

it.each(invalid)("names the broken %s rule on both bounded attempts", async (field, message, mutate) => {
  const job = await prepareFrenchRequest();
  const respond = job.model.getMockImplementation()!;
  job.model.mockImplementation(async (...args) => {
    const reply = await respond(...args);
    if (args[3] === "draft") mutate(reply.value as ProfileTemplate);
    return reply;
  });
  await job.select();
  const advance = () => advanceSourceJob(job.owner, job.requestId, job.deps);
  const ready = await advance();
  await confirmSourceJob(job.owner, job.requestId, { identity:ready.identity!, mode:"full_mock" }, job.deps);
  expect((await advance()).stage).toBe("drafting");
  const failed = await advance();
  expect(failed.stage).toBe("failed");
  expect(failed.validationIssues).toHaveLength(2);
  for (const issue of failed.validationIssues!) {
    expect(issue.field,issue.message).toBe(field);
    expect(issue.message).toContain(message);
  }
  expect(job.model.mock.calls.map(c=>c[3])).toEqual(["extraction","draft","draft"]);
});

it("checks edited profiles and keeps ordinary two-point subject work", async () => {
  const { review } = await buildProfile();
  const original = review.proposal!;
  const template = structuredClone(original.template);
  const group = template.sections[0].groups[3];
  group.parts[0].marks -= 2;
  group.parts.push({...group.parts[0],id:"q4-language-quality",marks:2});
  expect(() => prepareProfileSave(original,template)).toThrow(/language/i);
  group.parts[1].id="q4-b";
  expect(() => prepareProfileSave(original,template)).not.toThrow();
});

it.each([
  ["question_text", "Évaluer la maîtrise de la langue sur 2 points."],
  ["correct_answer", "Résultat correct. 2 points pour l’orthographe et la syntaxe."],
  ["correct_answer", "Award two marks for language quality."],
  ["correct_answer", "Dos puntos por la calidad lingüística."],
])("blocks a repeated language allocation in %s at publication", async (key, text) => {
  const { rows, snapshot } = await frenchPaper();
  const drafts = rows.map((row,i) => i ? row : {...row,[key]:text});
  const handler = await boundaryHandler("publish-exam", drafts, "full_mock", "paper_1", snapshot, [], false, {
    status:"draft",subject_id:identity.subject,
  });
  const response = await handler.run({draftId:"exam"});
  expect(response.status).toBe(422);
  expect(handler.writes.some(w=>w.table==="exam_questions")).toBe(false);
});

it.each([
  ["QCM, réponses courtes et réponses développées.", ["multiple_choice"]],
  ["Vrai ou faux, réponses courtes et réponses développées.", ["true_false"]],
  ["True/false, multiple choice, short answers and essays.", ["true_false", "multiple_choice"]],
  ["Verdadero o falso, respuestas cortas y preguntas de desarrollo.", ["true_false"]],
  ["Sans QCM.", []],
  ["Réponses courtes et réponses développées.", []],
])("respects the actual formats in the selected instructions: %s", async (clause, allowed) => {
  const notice = source.notice.replace("Notation\n", clause+"\nNotation\n");
  const job = await prepareFrenchRequest(notice);
  await job.select();
  const ready = await advanceSourceJob(job.owner, job.requestId, job.deps);
  expect(ready.stage, JSON.stringify(ready.validationIssues)).toBe("ready");
  const evidence = job.memory.records.get(ownerKey(job.owner,job.requestId))!.data.evidence!;
  expect(permittedChoiceStyles(evidence).sort()).toEqual([...allowed].sort());
  const {review} = await buildProfile();
  const template = structuredClone(review.proposal!.template);
  const group = template.sections[0].groups[0];
  const original = group.parts[0];
  original.marks--;
  const item = {...original, id:"test-mcq",marks:1,response:"mcq_single" as const};
  group.parts.push(item);
  const validate = () => validateEvidenceTemplate(template, evidence);
  if (allowed.includes("multiple_choice")) expect(validate).not.toThrow();
  else expect(validate).toThrow(/format/);
  Object.assign(item, {mcqStyle:"true_false"});
  if (allowed.includes("true_false")) expect(validate).not.toThrow();
  else expect(validate).toThrow(/format/);
});

it("repairs a duplicate criterion with subject-only work while preserving the mixed parent and its keys", async () => {
  const {snapshot,rows} = await mixedFrenchPaper();
  const replacement = structuredClone(rows.slice(0,3));
  const result = await extract({
    mutate(questions) { questions[2].correct_answer = "Maîtrise de la langue : 2 points."; },
    repair: () => ({parts:replacement}),
  }, "full_mock", "paper_1", {subject:identity.subject,rows,snapshot});
  expect(String(result.error ?? "")).toBe("");
  expect(result.generationCalls).toHaveLength(1);
  expect(result.repairCalls).toHaveLength(1);
  expect(result.drafts[1].options).toEqual(["Vrai","Faux"]);
  expect(result.drafts[2].correct_answer).toContain("élément commun");
});
