// @vitest-environment node
import { expect, it, vi } from "vitest";
import { advanceSourceJob, answerSourceJob, confirmSourceJob, getSourceJob, prepareSourceJob, type SourceJobDeps } from "../functions/_shared/profile-builder-jobs";
import { prepareProfileSave } from "../functions/_shared/profile-builder-service";
import { writtenResponseDefaults, WRITTEN_FORMAT_WARNING, WRITTEN_PAPER_FIELD } from "../functions/_shared/profile-written-assessment";
import { ownerEvidence } from "./profile-builder-fixtures";
import { memoryJobStore, ownerKey } from "./profile-builder-jobs-fixtures";

const owner = "95200000-0000-4000-8000-000000000001";
const identity = { country: "GB", educationSystem: "UK", stage: "Secondary", qualification: "A-level", subject: "Mathematics",
  organisation: "Pearson Edexcel", course: "9MA0", component: "Not verified", specificationVersion: "Not verified", tier: null };
const questionStyles = "The paper has a mix of question styles, from short, single-mark questions to multi-step problems.";

async function readWrittenPaper({ format = "", written = true } = {}) {
  const source = [
    "Pearson Edexcel Level 3 Advanced GCE in Mathematics (9MA0)",
    "Qualification at a glance",
    "Paper 1: Pure Mathematics 1 (*Paper code: 9MA0/01)",
    "Paper 2: Pure Mathematics 2 (*Paper code: 9MA0/02)",
    "Each paper is:",
    written ? "2-hour written examination" : "2-hour examination",
    "100 marks",
    "Content overview",
    "• Topic 1 – Proof",
    "• Topic 2 – Algebra and functions",
    "Assessment overview",
    "• Students must answer all questions.",
    format ? `• ${format}` : "",
    "• Calculators can be used in the assessment.",
    "Paper 3: Statistics and Mechanics (*Paper code: 9MA0/03)",
    "Questions must be answered in a grid.",
  ].join("\n");
  const memory = memoryJobStore(), requestId = crypto.randomUUID();
  const model = vi.fn<SourceJobDeps["model"]>(async (_system, payload: any, _budget, stage) => {
    if (stage === "draft") {
      const topics: string[] = payload.evidence.facts.topics;
      const parts = Array.from({ length: 5 }, (_, index) => ({ id: `part-${index}`,
        topic: topics[index % topics.length], marks: 20, response: index < 2 ? "short_answer" : "long_form", demand: "AO1", resource: "none" }));
      return { value: { schemaVersion: 1, identity: { ...payload.identity, institution: null, module: null },
        mode: "full_mock", marks: 100, durationMinutes: 120, calculator: "allowed", topics,
        sections: [{ id: "paper", title: "Pure Mathematics", groups: parts.map((part, index) => ({ id: `group-${index}`, parts: [part] })) }],
        warnings: [], designDecisions: [] }, promptTokens: 1, completionTokens: 1 };
    }
    const document = payload.documents[0];
    const span = document.pages.find((page: any) => page.text.includes("100 marks"));
    expect(span.text).not.toContain("answered in a grid");
    const references = [["marks", "100 marks"], ["durationMinutes", written ? "2-hour written examination" : "2-hour examination"],
      ["selection", "Students must answer all questions."], ["calculator", "Calculators can be used in the assessment."],
      ["topics", "Topic 1 – Proof"], ["topics", "Topic 2 – Algebra and functions"]];
    const evidence = await ownerEvidence();
    evidence.identity = { ...payload.identity, institution: null, module: null };
    evidence.documents[0] = { ...evidence.documents[0], id: document.id, checksum: document.checksum, kind: "specification",
      version: payload.identity.specificationVersion, locations: references.map(([, quote], index) => ({
        id: `loc-${index}`, page: span.page, section: "Assessment", text: quote,
      })) };
    evidence.facts = { ...evidence.facts, marks: 100, durationMinutes: 120, tier: null, calculator: "allowed",
      formats: [], topics: ["Topic 1 – Proof", "Topic 2 – Algebra and functions"] };
    evidence.claims = references.map(([field, quote], index) => ({
      field, documentId: document.id, locationId: `loc-${index}`, quote, rule: "mandatory",
    }));
    return { value: { evidence, identityClaims: [] }, promptTokens: 1, completionTokens: 1 };
  });
  const deps: SourceJobDeps = { model, store: memory.store };
  const prepared = await prepareSourceJob(owner, { action: "prepare_source", requestId, identity,
    mode: "full_mock", reviewAssessment: true, specificationVersionIntent: "source",
    uploads: [{ contentType: "text/plain", base64: Buffer.from(source).toString("base64") }] }, deps);
  const option = prepared.assessmentChoices?.find(choice => choice.componentCode === "9MA0/02");
  expect(option).toBeDefined();
  await answerSourceJob(owner, requestId, { revision: prepared.revision!, answers: { assessment: option!.id } }, deps);
  const job = await advanceSourceJob(owner, requestId, deps);
  const record = memory.records.get(ownerKey(owner, requestId))!;
  return { job, deps, requestId, record, model };
}

it("recovers both source-declared formats from the selected assessment overview", async () => {
  const { job, record, model } = await readWrittenPaper({ format: questionStyles });
  expect(job.stage).toBe("ready");
  expect(record.data.evidence!.facts.formats).toEqual(["short_answer", "long_form"]);
  expect(record.data.evidence!.claims).toContainEqual(expect.objectContaining({ field: "formats", quote: questionStyles }));
  expect(model).toHaveBeenCalledOnce();
});

it("reviews and saves a verified written paper with disclosed format defaults", async () => {
  const { job, record, model, requestId, deps } = await readWrittenPaper();
  expect(job.stage).toBe("ready");
  expect(record.data.evidence!.facts.formats).toEqual([]);
  expect(writtenResponseDefaults(record.data.evidence!)).toEqual(["short_answer", "long_form"]);
  // An old checkpoint retains the same scoped text and can recover locally.
  record.data.evidence!.claims = record.data.evidence!.claims.filter(claim => claim.field !== WRITTEN_PAPER_FIELD);
  record.data.needs = ["Add the assessment page showing the question formats."];
  record.data.missingItems = [{ field: "source", question: record.data.needs[0] }];
  const resumed = await getSourceJob(owner, requestId, deps);
  expect(resumed.stage).toBe("ready");
  expect(model).toHaveBeenCalledOnce();
  await confirmSourceJob(owner, requestId, { identity: resumed.identity, mode: "full_mock" }, deps);
  const review = await advanceSourceJob(owner, requestId, deps);
  expect(review.stage, JSON.stringify(review)).toBe("complete");
  expect(review.proposal!.template.warnings).toContain(WRITTEN_FORMAT_WARNING);
  const saved = prepareProfileSave(review.proposal!, { ...review.proposal!.template, warnings: [] });
  expect(saved.context.template).toMatchObject({ marks: 100, warnings: [WRITTEN_FORMAT_WARNING] });
  const unsupported = structuredClone(review.proposal!.template);
  unsupported.sections[0].groups[0].parts[0].response = "mcq_single";
  unsupported.sections[0].groups[0].parts[0].marks = 1;
  unsupported.sections[0].groups[1].parts[0].marks = 29;
  unsupported.sections[0].groups[2].parts[0].marks = 30;
  expect(() => prepareProfileSave(review.proposal!, unsupported)).toThrow(/unsupported source format/);
  expect(model).toHaveBeenCalledTimes(2);
});

it.each([{ written: false }, { format: "Candidates must put each response in a grid." }])(
  "keeps the format requirement when a standard written layout is unverified (%j)", async options => {
    const { job, record } = await readWrittenPaper(options);
    expect(job.stage).toBe("needs_details");
    expect(job.needs).toContain("Add the assessment page showing the question formats.");
    expect(writtenResponseDefaults(record.data.evidence!)).toEqual([]);
  },
);
