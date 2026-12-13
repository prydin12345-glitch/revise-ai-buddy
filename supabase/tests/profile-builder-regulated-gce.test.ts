// @vitest-environment node
import { expect, it, vi } from "vitest";
import {
  advanceSourceJob,
  answerSourceJob,
  prepareSourceJob,
  type SourceJobDeps,
} from "../functions/_shared/profile-builder-jobs";
import { resolveCatalogueTier } from "../functions/_shared/profile-catalogue-evidence";
import type { TemplateIdentity } from "../functions/_shared/profile-template";
import { ownerEvidence } from "./profile-builder-fixtures";
import { memoryJobStore, ownerKey } from "./profile-builder-jobs-fixtures";

const identity: TemplateIdentity = {
  country: "GB",
  educationSystem: "UK",
  stage: "Secondary",
  qualification: "A-level",
  subject: "Mathematics",
  organisation: "Pearson Edexcel",
  course: "9MA0",
  component: "Paper 1",
  specificationVersion: "Not verified",
  tier: null,
};

it.each([
  [identity, "ofqual_gce_pearson_edexcel_alevel_9ma0"],
  [{ ...identity, organisation: "Edexcel", qualification: "AS Level", course: "8MA0" }, "ofqual_gce_pearson_edexcel_as_8ma0"],
  [{ ...identity, organisation: "AQA", subject: "History", course: "7042" }, "ofqual_gce_aqa_alevel_7042"],
  [{ ...identity, organisation: "AQA", subject: "History", qualification: "AS", course: "7041" }, "ofqual_gce_aqa_as_7041"],
  [{ ...identity, organisation: "OCR", subject: "Computer Science", course: "H446" }, "ofqual_gce_ocr_alevel_h446"],
] as const)("resolves a domestic regulated GCE tier for %j", (selection, courseId) => {
  expect(resolveCatalogueTier(selection)).toEqual({
    version: 1, field: "tier", source: "assessment_catalogue", courseId, value: "not_tiered",
  });
});

it.each([
  { country: "AU" },
  { educationSystem: "Wales" },
  { educationSystem: "International" },
  { organisation: "Example School" },
  { organisation: "Pearson Edexcel International" },
  { qualification: "International A-level" },
  { qualification: "AS" },
  { qualification: "GCSE", course: "1MA1" },
  { course: "XMA01" },
  { course: "YMA01" },
  { course: "A-level Mathematics" },
  { course: "9BS0" },
])("keeps the tier unknown outside the evidenced English qualification scope %j", selection => {
  expect(resolveCatalogueTier({ ...identity, ...selection })).toBeNull();
});

it.each(["names", "numbered names and duplicates", "short quotes", "short names and duplicates", "separate numbered aliases", "long numbered listing"])(
  "keeps the documented Maths full mock through tier and duplicate-topic checks (%s)", async citations => {
  const shortNames = citations === "long numbered listing" ? [
    "Proof", "Algebra and functions", "Coordinate geometry in the (x, y) plane", "Sequences and series", "Trigonometry",
    "Exponentials and logarithms", "Differentiation", "Integration", "Numerical methods", "Vectors",
  ] : ["Proof", "Algebra and functions"];
  const bareAliases = shortNames.map((_, index) => `Topic ${index + 1}`);
  const fullNames = shortNames.map((topic, index) => `${bareAliases[index]} – ${topic}`);
  const longListing = fullNames.map(name => `• ${name}`).join("\n");
  const source = [
    "Pearson Edexcel Level 3 Advanced GCE in Mathematics (9MA0)",
    "Qualification at a glance",
    "Paper 1: Pure Mathematics 1 (*Paper code: 9MA0/01)",
    "Paper 2: Pure Mathematics 2 (*Paper code: 9MA0/02)",
    "Each paper is:",
    "2-hour written examination",
    "100 marks",
    "Short structured answers.",
    "Students must answer all questions.",
    "Calculators can be used in the assessment.",
    ...fullNames.map(name => `• ${name}`),
    "• Paper 1 and Paper 2 may contain questions on any topics from the Pure Mathematics",
    "content.",
    "• Paper 2 only: 60 minutes are reserved for the investigation.",
    "Paper 3: Statistics and Mechanics (*Paper code: 9MA0/03)",
    "75 marks",
  ].join("\n");
  const owner = "95000000-0000-4000-8000-000000000001";
  const requestId = crypto.randomUUID(), memory = memoryJobStore();
  const model = vi.fn<SourceJobDeps["model"]>(async (_system, payload: any) => {
    const document = payload.documents[0];
    const shared = document.pages.find((passage: { text: string }) => passage.text.includes("Each paper is:"));
    expect(shared.text).not.toContain("75 marks");
    expect(shared.text).not.toContain("9MA0/02");
    expect(document.pages.every((passage: { text: string }) => !passage.text.includes("60 minutes"))).toBe(true);
    expect(payload.identity).toMatchObject({ course: "9MA0", component: "9MA0/01", tier: null });
    const references = [
      ["marks", "100 marks"], ["durationMinutes", "2-hour written examination"],
      ["formats", "Short structured answers."],
      ["selection", "Students must answer all questions."], ["calculator", "Calculators can be used in the assessment."],
      ...(citations === "long numbered listing" ? [longListing] : citations === "names" || citations.startsWith("short") ? shortNames : fullNames)
        .map(quote => ["topics", quote]),
      ...(citations === "names" ? [] : bareAliases.map(quote => ["topics", quote])),
    ];
    const e = await ownerEvidence();
    e.identity = payload.identity;
    e.documents[0] = {
      ...e.documents[0], id: document.id, checksum: document.checksum, kind: "specification",
      version: payload.identity.specificationVersion,
      locations: references.map(([field, quote], index) => ({
        id: `section-${index}`, page: shared.page, section: "Assessment",
        text: field !== "topics" || (citations === "separate numbered aliases" && bareAliases.includes(quote))
          ? quote : shared.text,
      })),
    };
    const namedTopics = citations === "names" || citations === "short names and duplicates" ? shortNames : fullNames;
    e.facts = {
      ...e.facts, marks: 100, durationMinutes: 120, tier: null, calculator: "allowed",
      topics: citations === "names" ? shortNames : [...namedTopics, ...bareAliases],
    };
    e.claims = references.map(([field, quote], index) => ({
      field, quote, documentId: document.id, locationId: `section-${index}`, rule: "mandatory",
    }));
    return { value: { evidence: e, identityClaims: [] }, promptTokens: 1, completionTokens: 1 };
  });
  const deps: SourceJobDeps = { store: memory.store, model };
  const pending = await prepareSourceJob(owner, {
    action: "prepare_source", requestId, identity: { ...identity, course: "A-level Mathematics" },
    reviewAssessment: true, specificationVersionIntent: "source", mode: "full_mock",
    uploads: [{ contentType: "text/plain", base64: Buffer.from(source).toString("base64") }],
  }, deps);
  expect(pending.assessmentChoices?.map(choice => [choice.componentCode, choice.courseCode]))
    .toEqual([["9MA0/01", "9MA0"], ["9MA0/02", "9MA0"], ["9MA0/03", "9MA0"]]);
  const selected = await answerSourceJob(owner, requestId, {
    revision: pending.revision!, answers: { assessment: pending.assessmentChoices![0].id },
  }, deps);
  expect(selected.stage).toBe("identifying");
  expect(model).not.toHaveBeenCalled();
  const ready = await advanceSourceJob(owner, requestId, deps);
  expect(ready, JSON.stringify(ready)).toMatchObject({
    stage: "ready", mode: "full_mock", identity: { tier: "not_tiered" },
    assessmentFacts: { marks: 100, durationMinutes: 120, topicCount: shortNames.length },
    reviewedFacts: { tier: { value: "not_tiered", courseId: "ofqual_gce_pearson_edexcel_alevel_9ma0" } },
  });
  expect(ready.missingItems).toBeUndefined();
  expect(model).toHaveBeenCalledOnce();
  const evidence = memory.records.get(ownerKey(owner, requestId))!.data.evidence!;
  expect(evidence.claims.some(claim => claim.field === "tier")).toBe(false);
  expect(evidence.facts.topics).toEqual(citations === "names" || citations === "short names and duplicates" ? shortNames : fullNames);
});
