// @vitest-environment node
import { expect, it, vi } from "vitest";
import { advanceSourceJob, confirmSourceJob, prepareSourceJob, type SourceJobDeps } from "../functions/_shared/profile-builder-jobs";
import { validateEvidence, verifiedOptionalLayout } from "../functions/_shared/profile-evidence";
import { ownerEvidence, templateFixture } from "./profile-builder-fixtures";
import { memoryJobStore, ownerKey } from "./profile-builder-jobs-fixtures";

const owner = "96000000-0000-4000-8000-000000000001";
const rules = "Section A – one compulsory question linked to historical interpretations (30 marks). Three extracts will be provided.\nSection B – answer two of the three essays (2 x 25 marks).";
const stimulusNote = "Section A is a mandatory stimulus section requiring three written extracts.";
const reportedStimulusNote = "Mandatory stimulus section: Section A contains one compulsory question linked to historical interpretations where three extracts will be provided (30 marks).";

async function historyReading({ invented = false, conflict = stimulusNote, additionalRule = "", essayRule = "" } = {}) {
  const assessmentRules = additionalRule ? rules.replace("\nSection B", ` ${additionalRule}\nSection B`) : rules;
  const source = ["AQA A-level History (7042)", "1A The Age of the Crusades", "80 marks", "Written exam: 2 hours 30 minutes",
    "Crusader government", "Supporting context. ".repeat(80), assessmentRules + essayRule].join("\n");
  const memory = memoryJobStore(), requestId = crypto.randomUUID();
  const model = vi.fn<SourceJobDeps["model"]>(async (_system, raw: any) => {
    const document = raw.documents[0];
    const page = document.pages.find((page: any) => page.text.includes("80 marks"));
    const evidence = await ownerEvidence();
    evidence.identity = raw.identity;
    evidence.documents = [{ ...evidence.documents[0], id: document.id, checksum: document.checksum,
      version: raw.identity.specificationVersion, kind: "specification",
      locations: [{ id: "long", page: page.page, section: "Assessment", text: source + (invented ? "\nInvented requirement." : "") }] }];
    evidence.facts = { ...evidence.facts, marks: 80, durationMinutes: 150, topics: ["Crusader government"],
      tier: null, calculator: "unknown", formats: ["long_form"], selection: "optional" };
    evidence.claims = [["marks", "80 marks"], ["durationMinutes", "Written exam: 2 hours 30 minutes"],
      ["topics", "Crusader government"], ["selection", "answer two of the three essays"], ["formats", "three essays"]]
      .map(([field, quote]) => ({ field, quote, documentId: document.id, locationId: "long", rule: "mandatory" as const }));
    evidence.conflicts = [conflict];
    return { value: { evidence, identityClaims: [{ field: "course", documentId: document.id, locationId: "long", quote: "7042" }] },
      promptTokens: 1, completionTokens: 1 };
  });
  const deps: SourceJobDeps = { store: memory.store, model, parsePdf: vi.fn(async () => []) };
  await prepareSourceJob(owner, { action: "prepare_source", requestId, mode: "full_mock", specificationVersionIntent: "source",
    identity: { country: "GB", educationSystem: "UK", stage: "Secondary", qualification: "A-level", subject: "History",
      organisation: "AQA", course: "7042", component: "1A", specificationVersion: "Not verified", tier: null },
    uploads: [{ contentType: "text/plain", base64: Buffer.from(source).toString("base64") }] }, deps);
  return { deps, memory, model, requestId, source };
}

it.each([stimulusNote, reportedStimulusNote])("reads an oversized History passage and recovers a verified note: %s", async conflict => {
  const r = await historyReading({ conflict });
  const result = await advanceSourceJob(owner, r.requestId, r.deps);
  expect(result, JSON.stringify(result)).toMatchObject({ stage: "ready" });
  const evidence = r.memory.records.get(ownerKey(owner, r.requestId))!.data.evidence!;
  expect(evidence.facts).toMatchObject({ marks: 80, durationMinutes: 150, topics: ["Crusader government"] });
  expect(() => validateEvidence(evidence)).not.toThrow();
  expect(evidence.documents[0].locations.every(location => location.text.length <= 1000)).toBe(true);
  expect(evidence.claims.some(claim => claim.quote === "7042")).toBe(false); // identity claims are not assessment facts
  expect(verifiedOptionalLayout(evidence)).toEqual({ choices: [{ section: "Section B", answerCount: 2, groupCount: 3, marksPerGroup: 25 }],
    extracts: [{ section: "Section A", passageCount: 3 }], compulsory: [{ section: "Section A", marks: 30 }] });
  expect(evidence.conflicts).toEqual([]);
  expect(r.model).toHaveBeenCalledOnce();
});

it("does not hide invented text at the end of an oversized location", async () => {
  const r = await historyReading({ invented: true });
  const result = await advanceSourceJob(owner, r.requestId, r.deps);
  expect(result.stage).not.toBe("ready");
  expect(result.validationIssues).toEqual([expect.objectContaining({ code: "unmatched_quote" })]);
  expect(r.memory.records.get(ownerKey(owner, r.requestId))!.data.evidence).toBeNull();
});

it.each([
  { conflict: "Section A is a mandatory stimulus section with photographs." },
  { conflict: "Section A is a mandatory stimulus section with conflicting extract counts." },
  { conflict: "Section B is a mandatory stimulus section requiring three extracts." },
  { conflict: "Section A is a mandatory stimulus section requiring four written extracts." },
  { conflict: "Mandatory stimulus section requiring three written extracts." },
  { conflict: reportedStimulusNote.replace("30 marks", "50 marks") },
  { conflict: "Section A is a mandatory stimulus section requiring three extracts, and Section B has an alternate route." },
  { conflict: "Section A is a mandatory stimulus section requiring three written extracts and a map.",
    additionalRule: "Students must also use the supplied map." },
])("retains a real or unverified stimulus conflict: $conflict", async ({ conflict, additionalRule }) => {
  const r = await historyReading({ conflict, additionalRule });
  await advanceSourceJob(owner, r.requestId, r.deps);
  const data = r.memory.records.get(ownerKey(owner, r.requestId))!.data;
  expect(data.evidence?.conflicts).toEqual([conflict]);
  expect(data.needs).toContain("The source contains conflicting or unsupported assessment requirements. Review its assessment structure.");
});

it("uses the same read and proposal calls to carry verified task rules into drafting", async () => {
  const r = await historyReading({ additionalRule: "Students must evaluate the views of historians.",
    essayRule: " Each essay must cover at least 20 years." });
  const ready = await advanceSourceJob(owner, r.requestId, r.deps);
  expect(ready.stage).toBe("ready");
  await confirmSourceJob(owner, r.requestId, { identity: ready.identity!, mode: ready.mode }, r.deps);
  const template = templateFixture();
  template.mode = ready.mode;
  template.identity = ready.identity!;
  template.topics = ["Crusader government"];
  template.marks = 80;
  template.durationMinutes = 150;
  template.calculator = "unknown";
  template.sections = [
    { id: "a", title: "Section A", groups: [{ id: "first", parts: [
      { id: "interpretations", resource: "passage", passageCount: 3, response: "long_form",
        demand: "AO3", topic: template.topics[0], marks: 30 },
    ] }] },
    { id: "b", title: "Section B", answerCount: 2, groups: [2, 3, 4].map(i => ({ id: "g" + i, parts: [
      { id: "essay" + i, resource: "none", response: "long_form", demand: "AO1", topic: template.topics[0], marks: 25 },
    ] })) },
  ];
  r.model.mockResolvedValueOnce({ value: template, promptTokens: 1, completionTokens: 1 });
  const result = await advanceSourceJob(owner, r.requestId, r.deps);
  expect(r.model).toHaveBeenCalledTimes(2);
  expect(r.model.mock.calls[1][1]).toMatchObject({ verifiedAssessmentRules: [
    { section: "Section A", taskFamily: "interpretation_evaluation" },
    { section: "Section B", minimumYears: 20 },
  ] });
  expect(result.stage, JSON.stringify(result.validationIssues)).toBe("complete");
});
