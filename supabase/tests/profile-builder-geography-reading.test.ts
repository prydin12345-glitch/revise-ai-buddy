// @vitest-environment node
import { expect, it, vi } from "vitest";
import { advanceSourceJob, answerSourceJob, confirmSourceJob, prepareSourceJob, type SourceJobDeps } from "../functions/_shared/profile-builder-jobs";
import { prepareProfileSave } from "../functions/_shared/profile-builder-service";
import { verifiedOptionalLayout, validateSourceChoiceLayout } from "../functions/_shared/profile-evidence";
import { snapshotTemplate, templateSnapshotPlan } from "../functions/_shared/profile-template-context";
import { ownerEvidence } from "./profile-builder-fixtures";
import { memoryJobStore, ownerKey } from "./profile-builder-jobs-fixtures";

const owner = "95100000-0000-4000-8000-000000000001";
const identity = { country: "GB", educationSystem: "UK", stage: "Secondary", qualification: "A-level", subject: "Geography",
  organisation: "AQA", course: "A-level Geography", component: "Not verified", specificationVersion: "Not verified", tier: null };
const headings = ["Water and carbon cycles", "Hot desert systems and landscapes", "Coastal systems and landscapes",
  "Glacial systems and landscapes", "Hazards", "Ecosystems under stress"];
const sectionB = "Section B: answer either question 2 or question 3 or question 4 (36 marks)";
const sectionC = "Section C: answer either question 5 or question 6 (48 marks)";
const layout = {
  compulsory: [{ section: "Section A", marks: 36, allQuestions: true as const }], extracts: [],
  choices: [{ section: "Section B", groupCount: 3, answerCount: 1, marksPerGroup: 36 },
    { section: "Section C", groupCount: 2, answerCount: 1, marksPerGroup: 48 }],
};

it.each([true, false])("reads a split cover and recovers all three sections from a single choice citation (MCQ listed: %s)", async mcq => {
  const version = mcq ? "Version 1.1 21 January 2019" : "Version 1.2 2 September 2019";
  const formats = mcq ? ["mcq_single", "short_answer", "long_form"] as const : ["short_answer", "long_form"] as const;
  const clause = `Question types: ${mcq ? "multiple-choice, " : ""}short answer, levels of response and extended prose`;
  const pages = [`A-LEVEL\nGEOGRAPHY\n(7037)\nSpecification\nFor teaching from September 2016 onwards\n${version}`,
    ["2.2 Assessments", "Component 1: Physical geography", "What's assessed", "Section A: Water and carbon cycles",
      "Section B: either Hot desert systems and landscapes or Coastal systems and landscapes or Glacial systems and landscapes",
      "Section C: either Hazards or Ecosystems under stress", "How it's assessed", "• Written exam: 2 hours 30 minutes",
      "• 120 marks", "• 40% of A-level", "Questions", "• Section A: answer all questions (36 marks)", "• " + sectionB,
      "• " + sectionC, "• " + clause, "Component 2: Human geography", "Section B: answer all questions (36 marks)",
      "Section C: answer either question 3 or question 4 or question 5 (48 marks)"].join("\n")];
  const memory = memoryJobStore(), requestId = crypto.randomUUID();
  const model = vi.fn<SourceJobDeps["model"]>(async (_system, payload: any, _budget, stage) => {
    if (stage === "draft") {
      const topics = payload.evidence.facts.topics;
      const groups = headings.map((_, index) => ({
        id: `q${index + 1}`,
        parts: (index < 4 ? [16, 20] : [8, 20, 20]).map((marks, part) => ({
          id: `q${index + 1}-p${part + 1}`, topic: topics[index], marks,
          response: part ? "long_form" : "short_answer", demand: "AO1", resource: "none",
        })),
      }));
      return { value: { schemaVersion: 1, identity: payload.identity, mode: "full_mock", marks: 120, durationMinutes: 150,
        calculator: "unknown", topics, warnings: [], designDecisions: [], sections: [
          { id: "a", title: "Section A", groups: groups.slice(0, 1) },
          { id: "b", title: "Section B", answerCount: 1, groups: groups.slice(1, 4) },
          { id: "c", title: "Section C", answerCount: 1, groups: groups.slice(4) },
        ] }, promptTokens: 1, completionTokens: 1 };
    }
    const doc = payload.documents[0];
    const span = doc.pages.find((p: { text: string }) => p.text.includes(sectionB));
    const evidence = await ownerEvidence();
    // Replay the reader's descriptive course label and its B-only selection claim.
    evidence.identity = { ...payload.identity, course: identity.course };
    const refs = [["selection", sectionB], ["marks", "120 marks"], ["durationMinutes", "2 hours 30 minutes"],
      ["formats", clause], ...headings.map(topic => ["topics", topic])];
    evidence.documents[0] = { ...evidence.documents[0], id: doc.id, checksum: doc.checksum, kind: "specification",
      version: payload.identity.specificationVersion, locations: refs.map(([, text], index) => ({
        id: `loc-${index}`, page: span.page, section: "Component 1", text,
      })) };
    evidence.facts = { ...evidence.facts, marks: 120, durationMinutes: 150, tier: null, calculator: "unknown",
      topics: headings, selection: "optional", formats: [...formats] };
    evidence.claims = refs.map(([field, quote], index) => ({
      field, quote, documentId: doc.id, locationId: `loc-${index}`, rule: "mandatory",
    }));
    return { value: { evidence, identityClaims: [] }, promptTokens: 1, completionTokens: 1 };
  });
  const deps: SourceJobDeps = { model, store: memory.store, parsePdf: async () => pages };
  const input = { action: "prepare_source", requestId, identity, mode: "full_mock", specificationVersionIntent: "source",
    uploads: [{ contentType: "application/pdf", base64: Buffer.from("%PDF-1.7").toString("base64") }] };
  const prepared = await prepareSourceJob(owner, { ...input, reviewAssessment: true }, deps);
  const option = prepared.assessmentChoices?.find(choice => choice.label.includes("Physical geography"));
  expect(option, JSON.stringify(prepared.assessmentChoices)).toMatchObject({ courseCode: "7037" });
  const direct = await prepareSourceJob(owner, { ...input, requestId: crypto.randomUUID(),
    identity: { ...identity, component: "Component 1" }, selectedAssessmentId: option!.id }, deps);
  expect(direct.identity.course).toBe("7037");
  await answerSourceJob(owner, requestId, { revision: prepared.revision!, answers: { assessment: option!.id } }, deps);
  const ready = await advanceSourceJob(owner, requestId, deps);
  const record = memory.records.get(ownerKey(owner, requestId))!;
  expect(ready.stage, JSON.stringify([ready.needs, ready.validationIssues, record.data.extractionError])).toBe("ready");
  const evidence = record.data.evidence!;
  expect(ready.identity).toMatchObject({ course: "7037", tier: "not_tiered" });
  expect(evidence.facts.formats).toEqual(formats);
  expect(verifiedOptionalLayout(evidence)).toEqual(layout);
  expect(evidence.claims).toContainEqual(expect.objectContaining({ field: "selection", quote: expect.stringContaining(sectionC) }));
  await confirmSourceJob(owner, requestId, { identity: ready.identity, mode: "full_mock" }, deps);
  const review = await advanceSourceJob(owner, requestId, deps);
  expect(review.stage, JSON.stringify([review.needs, review.validationIssues])).toBe("complete");
  expect(model).toHaveBeenCalledTimes(2);
  expect(model.mock.calls[1][1]).toMatchObject({ verifiedOptionalLayout: layout });
  const saved = prepareProfileSave(review.proposal!, review.proposal!.template);
  const snapshot = snapshotTemplate({ ...saved.settings, profile_template: saved.context });
  const plan = templateSnapshotPlan(snapshot)!;
  expect(plan).toMatchObject({ totalMarks: 120, durationMinutes: 150, parentCount: 6,
    choiceSections: [{ parentIds: ["2", "3", "4"], answerCount: 1 }, { parentIds: ["5", "6"], answerCount: 1 }] });
  expect(plan.parts.reduce((sum, part) => sum + part.marks, 0)).toBe(240);

  const edited = structuredClone(saved.context.template);
  const compulsory = edited.sections[0];
  compulsory.groups.push({ id: "second", parts: compulsory.groups[0].parts.splice(1) });
  validateSourceChoiceLayout(edited, layout.choices, [], layout.compulsory);
  compulsory.groups[0].parts[0].marks--;
  edited.sections.push({ id: "extra", title: "Other", groups: [{ id: "other", parts: [
    { ...compulsory.groups[0].parts[0], id: "extra-part", marks: 1 },
  ] }] });
  expect(() => prepareProfileSave(review.proposal!, edited)).toThrow(/compulsory/i);
});

it("scopes existing page-wide citations to one component and blocks incomplete choice totals", async () => {
  const evidence = await ownerEvidence();
  evidence.identity = { ...identity, course: "7037", component: "Component 1" };
  evidence.facts.selection = "optional";
  evidence.facts.marks = 120;
  const location = evidence.documents[0].locations[0];
  location.text = ["Component 1: Physical geography", "Section A: answer all questions (36 marks)", sectionB, sectionC,
    "Component 2: Human geography", "Section B: answer all questions (36 marks)",
    "Section C: answer either question 3 or question 4 or question 5 (48 marks)"].join("\n");
  evidence.claims = [{ field: "selection", documentId: evidence.documents[0].id,
    locationId: location.id, quote: sectionB, rule: "mandatory" }];
  expect(verifiedOptionalLayout(evidence)).toEqual(layout);
  location.text = location.text.replace(sectionC, sectionC + " unless exempt");
  expect(verifiedOptionalLayout(evidence)).toBeNull();
});
