// @vitest-environment node
import { expect, it, vi } from "vitest";
import {
  designDraftInputs, designSignals, disclosePaperDesign, retainDesignEvidence,
} from "../functions/_shared/profile-design-evidence";
import { builderRequestSchema, prepareProfileSave, proposeProfile, type BuilderDeps } from "../functions/_shared/profile-builder-service";
import { modelEvidenceSchema, validateEvidence } from "../functions/_shared/profile-evidence";
import { checksum } from "../functions/_shared/profile-template";
import { snapshotTemplate, templateSnapshotPlan } from "../functions/_shared/profile-template-context";
import { ownerEvidence, syllabus, templateFixture } from "./profile-builder-fixtures";

async function read(text: string, kind: "specification" | "sample" | "past_paper" = "specification") {
  const evidence = await ownerEvidence();
  evidence.identity.component = "Paper 2";
  const doc = evidence.documents[0];
  doc.checksum = await checksum(text);
  doc.kind = kind;
  return retainDesignEvidence(evidence, [{ id: doc.id, checksum: doc.checksum, pages: [{ page: 1, text }] }]);
}

it("keeps literal assessed-paper instructions and different AO scopes separate from sibling papers", async () => {
  const item = await read([
    "Paper 1", "Questions are of mixed difficulty.", "Each question carries 6 marks.",
    "Paper 2", syllabus, "Questions increase in difficulty within each section.", "Each question carries 2 marks.",
    "Assessment objectives for the qualification", "AO1 Recall and apply knowledge 40%",
    "Weightings for this paper", "AO1 Recall 25%", "AO2 Evaluate data 75%",
  ].join("\n"));
  expect(designSignals(validateEvidence(item))).toEqual({
    progression: { mode: "section_ascending", basis: "required" },
    tariffs: { min: 2, max: 2, basis: "required" },
    objectives: [
      { id: "AO1", scope: "qualification", weight: 40, skills: ["recall", "apply", "knowledge"] },
      { id: "AO1", scope: "paper", weight: 25, skills: ["recall"] },
      { id: "AO2", scope: "paper", weight: 75, skills: ["evaluate", "data"] },
    ],
  });
  expect(modelEvidenceSchema.safeParse(item).success).toBe(false);
  expect(() => validateEvidence({ ...item, documents: item.documents.map(d => ({ ...d, role: "curriculum" })) })).toThrow();
});

it.each(["sample", "past_paper", "specification"] as const)(
  "only passes observed tariffs and explicit sample patterns to drafting (%s)", async kind => {
    const secret = "A protected scenario with a private figure";
    const item = await read(["Sample assessment materials", "Paper 2", syllabus,
      "Questions increase in difficulty.", secret + " [1]", "Item [2 marks]", "Item (3 marks)",
      "Paper 3", "Item [9]", "Questions have uniform demand."].join("\n"), kind);
    const doc = item.documents[0];
    doc.locations.push({ id: "sample", page: 1, section: "figure", text: secret });
    expect(designSignals(item)).toEqual({
      progression: { mode: "ascending", basis: "observed" },
      tariffs: { min: 1, max: 3, median: 2, first: 1, last: 3, basis: "observed", unit: "annotation" },
    });
    expect(JSON.stringify(item.designEvidence)).not.toContain(secret);
    expect(JSON.stringify(designDraftInputs(item))).not.toContain(secret);
  },
);

it("uses labelled parent totals once when the sample also annotates each part", async () => {
  const item = await read([
    "Paper 2", syllabus, "A [1]", "(Total for Question 1 is 1 mark)",
    "B [1]", "C [1]", "(Total for Question 2 = 2 marks)",
    "D (1 mark)", "E (2 marks)", "(Total for Question 3 is 3 marks)",
  ].join("\n"), "past_paper");
  expect(designSignals(item)).toEqual({
    tariffs: { min: 1, max: 3, median: 2, first: 1, last: 3, basis: "observed", unit: "question" },
  });
});

it("does not infer difficulty from mark values or claim a partial sample establishes opening or closing marks", async () => {
  const item = await read("Paper 2\n" + syllabus + "\n[1]\n[2]\n[4]", "sample");
  expect(designSignals(item)).toEqual({ tariffs: { min: 1, max: 4, median: 2, basis: "observed", unit: "annotation" } });
});

it.each([
  "Paper 2\nQuestions may increase in difficulty. Questions are not of mixed demand.",
  "Paper 2\nQuestions increase in difficulty. Questions have uniform difficulty.",
  "Paper 2\nSection B\nQuestions increase in difficulty. Each question is worth 5 marks.",
  "Paper 1\nQuestions increase in difficulty.\nPaper 2\nNo fixed pattern.",
  "Paper 2\nFoundation tier\nQuestions increase in difficulty.",
  "Paper 2\nAO1 20%\nAO1 80%",
  "Paper 2\nAO1 70%\nAO2 50%",
  "Paper 2\nAO1 and AO2 together 50%",
])("ignores ambiguous, conflicting or out-of-scope evidence in %s", async text => {
  expect(designSignals(await read(text + "\n" + syllabus))).toBeUndefined();
});

it("older profiles recover only cited active assessment text without mutating their checksum-bound evidence", async () => {
  const e = await ownerEvidence(), d = e.documents[0];
  d.locations[0].text += "\nQuestions have mixed difficulty.";
  d.locations.push({ id: "ignored", page: 2, section: "Another paper", text: "Questions increase in difficulty." });
  const before = structuredClone(e);
  expect(designSignals(e)?.progression).toEqual({ mode: "mixed", basis: "required" });
  expect(e).toEqual(before);
  d.state = "superseded";
  expect(designSignals(e)).toBeUndefined();
});

it("uses the same extraction and draft calls, saves the scoped progression and freezes no owner text", async () => {
  const text = syllabus + "\nQuestions decrease in difficulty.\nAO1 Recall 25%";
  const evidence = await ownerEvidence(), template = templateFixture();
  evidence.documents[0].checksum = await checksum(text);
  template.mode = "full_mock";
  template.sections[0].groups[0].parts[0].skillFocus = "identify cellular structures";
  const model = vi.fn<BuilderDeps["model"]>(async (system, payload) => {
    const reading = model.mock.calls.length === 1;
    if (!reading) {
      expect(system).toContain("skillFocus");
      expect(system).toContain("1–2 marks");
      expect(payload).toMatchObject({ designSignals: {
        progression: { mode: "descending", basis: "required" },
        objectives: [{ id: "AO1", weight: 25, scope: "unspecified" }],
      } });
    }
    return { value: reading ? evidence : template, promptTokens: 1, completionTokens: 1 };
  });
  const deps: BuilderDeps = {
    claim: async () => ({ state: "claimed" }), reserve: async () => {}, beginCall: async () => {},
    usage: async () => {}, finish: async () => {}, parsePdf: async () => [], model,
  };
  const input = builderRequestSchema.parse({ action: "propose", mode: "full_mock",
    requestId: crypto.randomUUID(), identity: template.identity, unverified: false,
    upload: { contentType: "text/plain", base64: Buffer.from(text).toString("base64") } });
  const proposal = await proposeProfile("owner", input, deps);
  expect(model).toHaveBeenCalledTimes(2);
  expect(proposal.template.designDecisions.join(" ")).toContain("assessment instructions");
  const { context, settings } = prepareProfileSave(proposal, proposal.template);
  expect(settings.difficulty_progression).toBe("descending");
  const frozen = snapshotTemplate({ ...settings, profile_template: context })!;
  expect(frozen.context.evidence?.designSignals?.progression?.mode).toBe("descending");
  expect(templateSnapshotPlan(frozen)?.parts[0].skillFocus).toEqual("identify cellular structures");
  expect(JSON.stringify(frozen)).not.toContain("Questions decrease in difficulty.");
});

it("flags an inverted mark pattern or repeated focus as advice without rewriting marks or flagging linked parts", () => {
  const t = templateFixture();
  t.mode = "full_mock";
  t.marks = 40;
  const first = t.sections[0].groups[0].parts[0];
  t.sections[0].groups = Array.from({ length: 8 }, (_, index) => ({
    id: "g" + index, parts: [{ ...first, id: "p" + index, skillFocus: "identify a structure", marks: index < 4 ? 7 : 3 }],
  }));
  const before = structuredClone(t.sections);
  disclosePaperDesign(t);
  disclosePaperDesign(t);
  expect(t.sections).toEqual(before);
  expect(t.designDecisions.join(" ")).toContain("Examly practice choice");
  expect(t.warnings).toHaveLength(2);
  t.sections[0].groups = [{ id: "g", parts: before[0].groups.flatMap(g => g.parts) }];
  disclosePaperDesign(t);
  expect(t.warnings).toEqual([]);
});
