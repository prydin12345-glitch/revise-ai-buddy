// @vitest-environment node
import { expect, it, vi } from "vitest";
import { advanceSourceJob, answerSourceJob, confirmSourceJob, prepareSourceJob, type SourceJobDeps } from "../functions/_shared/profile-builder-jobs";
import { prepareProfileSave } from "../functions/_shared/profile-builder-service";
import { verifiedOptionalLayout, validateSourceChoiceLayout } from "../functions/_shared/profile-evidence";
import { snapshotTemplate, templateSnapshotPlan } from "../functions/_shared/profile-template-context";
import { ownerEvidence } from "./profile-builder-fixtures";
import { memoryJobStore, ownerKey } from "./profile-builder-jobs-fixtures";
import { boundaryHandler, extract } from "./aqa-alevel-runtime";
import { planGuidedStimulus } from "../functions/_shared/guided-stimulus";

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

async function savedGeographyProfile(mcq: boolean) {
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
        parts: (index === 0 ? [4, 6, 6, 20] : index < 4 ? [16, 20] : [8, 20, 20]).map((marks, part) => ({
          id: `q${index + 1}-p${part + 1}`, topic: topics[index], marks,
          response: marks === 20 ? "long_form" : "short_answer", demand: index === 0 ? "AO2" : "AO1", resource: "none",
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
  return { saved, review, snapshot, plan };
}

it.each([true, false])("reads a split cover and recovers all three sections from a single choice citation (MCQ listed: %s)", async mcq => {
  const { saved, review, plan } = await savedGeographyProfile(mcq);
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

it.each([
  { mode: "original", format: "keyed" },
  { mode: "repair", format: "matrix" },
])("publishes 20-mark Geography 1(d) with two introductory clauses and $format booklet rows ($mode)", async ({ mode, format }) => {
  const { saved, snapshot: profile, plan } = await savedGeographyProfile(true);
  const snapshot = {
    context_version: 2, resolved_by: "server", profile_id: "profile", subject_name: identity.subject,
    exam_board: identity.organisation, educational_tier: identity.qualification, assessment_tier: "not_tiered",
    course_id: plan.courseId, paper_id: plan.paperId, component_code: plan.componentCode, paper_contract: null, profile_template: profile,
  };
  const slots = planGuidedStimulus(plan, saved.context.template);
  const columns = ["Year", "Monitoring Sub-catchment", "Land cover", "Peak discharge (m³/s)", "Carbon balance (t/ha)", "Rainfall (mm)"];
  const measurements = [
    [2020, "Site A", "Pasture", 90, 0.12, 57],
    [2021, "Site A", "Pasture", 83, 0, 56],
    [2022, "Site A", "Wet meadow", 75, -0.05, 53],
    [2023, "Site A", "Wet meadow", 72, -0.11, 56],
    [2024, "Site A", "Wet meadow", 68, -0.15, 55],
  ];
  const unitsNote = "Negative carbon balances indicate net uptake.";
  // Simulate the reported model shape with the keys in reverse column order.
  const keyedRows = measurements.map(row => Object.fromEntries(columns.map((name, i) => [name, row[i]]).reverse()));
  const materials = [
    { title: "Catchment survey", paragraphs: ["The upper catchment has compacted grazing land beside woodland. After heavy rain, small channels of water form along the tracks used by livestock. Soil samples were taken at the same depth at six locations in both areas."] },
    { title: "Floodplain restoration", paragraphs: ["A low embankment was removed in 2021 to reconnect the river with its floodplain. During winter storms water spreads across meadows upstream of the town. The weather station records rainfall near the centre of the catchment."] },
    { title: "Winter storms", columns, rows: format === "keyed" ? keyedRows : measurements, unitsNote },
  ];
  const stimuli = slots.map(({ slotId, type }, index) => ({ slotId, type, ...materials[index] }));
  // The opening is from the reported failure. The rest of the paper is synthetic.
  const essay = "With reference to Booklet Extract B and Booklet Extract C, and your own knowledge, evaluate the extent to which ecological restoration can reduce flood risk.";
  const compulsory = [
    ["Using Booklet Extract A, explain how infiltration affects surface runoff.", "Water entering the soil is less available for overland flow."],
    ["Using Booklet Extract C, analyse the change in peak discharge.", "Peak discharge fell from 90 to 68 cubic metres per second."],
    ["Using Booklet Extract B, explain how restoration changed water storage.", "Reconnecting the floodplain provides space to store storm water."],
    [essay, "Weigh greater floodplain storage against the effects of rainfall intensity and antecedent saturation."],
  ];
  const rows = plan.parts.map((part, index) => {
    const [task, answer] = compulsory[index] ?? [
      `${["Explain the main processes in", "Assess how human activity affects", "Evaluate approaches to managing"][index % 3]} ${part.topic.toLowerCase()}.`,
      `Use a named example of ${part.topic.toLowerCase()} and connect physical processes to their local impacts.`,
    ];
    return { id: part.partId, question_number: part.questionNumber, parent_question_number: part.parentId,
      task, question_text: task, correct_answer: answer, marks: part.marks, topic_tag: part.topic, question_type: part.responseType };
  });
  const context = "Booklet Extract B and Booklet Extract C describe a river catchment.";
  const result = await extract({
    stimulusResponse: () => Response.json({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify({ stimuli }) } }] }),
    mutate(questions) {
      if (mode === "repair") Object.assign(questions[3], { task: context, question_text: context });
    },
    repair: () => ({ parts: [{ question_number: "1(d)", task: essay, correct_answer: rows[3].correct_answer }] }),
  }, "full_mock", "paper_1", { subject: identity.subject, rows, snapshot });
  expect(String(result.error ?? "")).toBe("");
  expect(result.stimulusCalls).toHaveLength(1);
  expect(result.generationCalls).toHaveLength(2);
  expect(result.repairCalls).toHaveLength(mode === "repair" ? 1 : 0);
  expect(result.exam.insert_figures).toHaveLength(3);
  expect(result.exam.insert_figures[2]).toMatchObject({
    type: "data_table", displayLabel: "Booklet Extract C", columns, rows: measurements, unitsNote: unitsNote+" · Illustrative practice data",
  });
  const expected = { question_number: "1(d)", question_text: mode === "repair" ? context + "\n\n" + essay : essay, marks: 20 };
  expect(result.drafts[3]).toMatchObject(expected);
  const handler = await boundaryHandler("publish-exam", result.drafts, "full_mock", "paper_1", snapshot, [], false, {
    status: "draft", subject_id: identity.subject, insert_figures: result.exam.insert_figures,
  });
  const response = await handler.run({ draftId: "exam" });
  expect(response.status, await response.clone().text()).toBe(200);
  expect(handler.writes[0].table).toBe("publish_exam_question_choices");
  expect(handler.writes[0].value.p_insert_figures).toEqual(result.exam.insert_figures);
  expect(handler.writes[0].value.p_context.profile_template.plan.totalMarks).toBe(120);
  expect(handler.writes[0].value.p_rows[3].question).toMatchObject(expected);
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
