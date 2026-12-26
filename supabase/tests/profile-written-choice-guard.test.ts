// @vitest-environment node
import { expect, it } from "vitest";
import { structureGaps } from "../functions/_shared/profile-builder-jobs";
import { validateEvidence, validateEvidenceTemplate, verifiedOptionalLayout } from "../functions/_shared/profile-evidence";
import { checksum } from "../functions/_shared/profile-template";
import { practiceSelection, writtenDraftConstraints, writtenResponseDefaults } from "../functions/_shared/profile-written-assessment";
import { recoverWrittenQuestionLayout } from "../functions/_shared/profile-written-recovery";
import { ownerEvidence, templateFixture } from "./profile-builder-fixtures";

// A synthetic institution brief. The reader cites just the individual fact
// lines, so the server must inspect the surrounding instructions itself.
const overview = "Paper 1\nAssessment overview\n6 marks. 30 minutes. Cells and Enzymes. This assessment is untiered. No calculator allowed.\n";
const written = "Written examination with a range of question types.";
const oneOfTwo = "Section A: Answer either question 1 or question 2 (6 marks)";
async function brief(instructions: string, selection?: string) {
  const evidence = await ownerEvidence();
  evidence.identity.component = "Paper 1";
  evidence.facts.formats = [];
  evidence.facts.selection = selection === "Answer all questions" ? "all_compulsory" : selection ? "optional" : "unknown";
  const doc = evidence.documents[0];
  evidence.claims = evidence.claims.filter(c => !["selection", "formats"].includes(c.field));
  if (selection) evidence.claims.push({ ...evidence.claims[0], field: "selection", quote: selection });
  doc.locations = evidence.claims.map((claim, index) => {
    claim.locationId = "line-" + index;
    return { id: claim.locationId, page: 1, section: "Assessment overview", text: claim.quote };
  });
  const text = overview + instructions;
  doc.checksum = await checksum(text);
  const pages = [{ page: 1, text }];
  return { evidence: validateEvidence(evidence), sources: [{ documentId: doc.id, pages }] };
}

it.each([written, "Épreuve écrite.", "Prueba escrita.", "Written examination (calculators not permitted).",
  "Written exam May/June. Students enter either the Foundation tier or Higher tier."])("treats %s as a written medium only", async instructions => {
  const { evidence, sources } = await brief(instructions);
  const result = recoverWrittenQuestionLayout(evidence, sources);
  expect(result.facts).toEqual(evidence.facts);
  expect(result.facts).toMatchObject({ formats: [], selection: "unknown" });
  expect(practiceSelection(result)).toBe("all_compulsory");
  expect(writtenResponseDefaults(result)).toEqual(["short_answer", "long_form"]);
});

it.each([
  "A range of question types.",
  "This is not a written examination.",
  "Teachers may use a written examination for revision.",
  written + " Answers must be entered in a grid.",
  written + " This paper does not include essay questions.",
])("does not authorise general written responses from %s", async instructions => {
  const { evidence, sources } = await brief(instructions);
  const result = recoverWrittenQuestionLayout(evidence, sources);
  expect(result.facts.formats).toEqual([]);
  expect(structureGaps(result).map(gap => gap.warning)).toContain("question types");
});

it.each([
  "Section A: Answer either question 1 or question 2.",
  "Choose one question.",
  "Some questions are optional.",
  "Do not answer all questions.",
  "Answer all questions in Section A.",
  "Section A: Answer all questions.\nSection B: Answer two of the three questions.",
  "Répondez à deux des trois questions.",
  "Responda a dos de las tres preguntas.",
])("keeps partial or conflicting instructions unresolved: %s", async instruction => {
  const { evidence, sources } = await brief(written + "\n" + instruction);
  const result = recoverWrittenQuestionLayout(evidence, sources);
  expect(practiceSelection(result)).toBeUndefined();
  expect(result.facts.selection).not.toBe("all_compulsory");
  expect(verifiedOptionalLayout(result)).toBeNull();
});

it("checks the complete block for choice clues before keeping a bounded written citation", async () => {
  const { evidence, sources } = await brief(written + "\n" + "Module content. ".repeat(80) + "\nAnswer any two questions.");
  expect(practiceSelection(recoverWrittenQuestionLayout(evidence, sources))).toBeUndefined();
});

it("retains a literal answer-all instruction separately from a distant written exam heading", async () => {
  const { evidence, sources } = await brief(written + "\n" + "Module content ".repeat(80) + "\nAnswer all questions.");
  const result = recoverWrittenQuestionLayout(evidence, sources);
  expect(result.facts).toMatchObject({ formats: [], selection: "all_compulsory" });
  expect(practiceSelection(result)).toBeUndefined();
  expect(writtenResponseDefaults(result)).toEqual(["short_answer", "long_form"]);
  expect(result.claims).toContainEqual(expect.objectContaining({ field: "selection", quote: "Answer all questions" }));
});

it("checks instructions on a separate supplied page even without a repeated time or total", async () => {
  const { evidence, sources } = await brief(written);
  sources[0].pages.push({ page: 2, text: "Instructions\nSection B: Answer any two questions." });
  expect(practiceSelection(recoverWrittenQuestionLayout(evidence, sources))).toBeUndefined();
});

it("keeps Paper 2's written assessment and format list out of Paper 1", async () => {
  const { evidence, sources } = await brief("Assessment conditions to follow.\nPaper 2\n" + written + "\nShort-answer questions.");
  const result = recoverWrittenQuestionLayout(evidence, sources);
  expect(result.facts.formats).toEqual([]);
  expect(practiceSelection(result)).toBeUndefined();
  expect(writtenResponseDefaults(result)).toEqual([]);
});

it.each(["document", "page", "duration", "capacity", "conflict"])("does not assume a layout with a failed %s check", async scenario => {
  const { evidence, sources } = await brief(written);
  const locations = evidence.documents[0].locations;
  if (scenario === "document") sources[0].documentId = "other";
  if (scenario === "page") sources[0].pages[0].page = 2;
  if (scenario === "duration") sources[0].pages[0].text = sources[0].pages[0].text.replace("30 minutes", "45 minutes");
  if (scenario === "capacity") {
    while (locations.length < 40) locations.push({ ...locations[0], id: "other-" + locations.length });
  }
  if (scenario === "conflict") evidence.conflicts.push("Conflicting assessment instructions.");
  const result = recoverWrittenQuestionLayout(evidence, sources);
  expect(practiceSelection(result)).toBeUndefined();
  expect(writtenResponseDefaults(result)).toEqual([]);
});

it("allows a written format default alongside verified choices without changing the selection limit", async () => {
  const { evidence, sources } = await brief(written + "\n" + oneOfTwo, oneOfTwo);
  const result = recoverWrittenQuestionLayout(evidence, sources);
  expect(result.facts).toMatchObject({ formats: [], selection: "optional" });
  expect(practiceSelection(result)).toBeUndefined();
  expect(writtenResponseDefaults(result)).toEqual(["short_answer", "long_form"]);
  expect(verifiedOptionalLayout(result)?.choices).toEqual([
    { section: "Section A", groupCount: 2, answerCount: 1, marksPerGroup: 6 },
  ]);
  const template = templateFixture();
  template.identity = evidence.identity;
  template.mode = "full_mock";
  const section = template.sections[0];
  section.title = "Section A";
  section.answerCount = 1;
  section.groups.push({ id: "alternative", parts: [{ ...section.groups[0].parts[0], id: "other", marks: 6 }] });
  expect(() => validateEvidenceTemplate(template, result)).not.toThrow();
  section.answerCount = 2;
  expect(() => validateEvidenceTemplate(template, result)).toThrow(/choice/i);
});

it("checks for restricted formats on other supplied assessment pages", async () => {
  const { evidence, sources } = await brief(written);
  sources[0].pages.push({ page: 2, text: "Question types: Multiple-choice questions." });
  const result = recoverWrittenQuestionLayout(evidence, sources);
  expect(writtenResponseDefaults(result)).toEqual([]);
  expect(structureGaps(result).map(gap => gap.warning)).toContain("question types");
});

it("does not apply practice formats over a contrary optional question instruction", async () => {
  const { evidence, sources } = await brief(written + " Answer all questions.", "Answer all questions");
  sources[0].pages.push({ page: 2, text: "Section B: choose one of the following questions." });
  const result = recoverWrittenQuestionLayout(evidence, sources);
  expect(writtenResponseDefaults(result)).toEqual([]);
});

it("enforces an explicit mix at draft and save without inferring an official selection", async () => {
  const { evidence, sources } = await brief(written + " The assessment must include both multiple-choice questions and short answers. Select one answer for each multiple-choice question.");
  const result = recoverWrittenQuestionLayout(evidence, sources);
  expect(result.facts).toMatchObject({ formats: ["mcq_single", "short_answer"], selection: "unknown" });
  expect(writtenResponseDefaults(result)).toEqual([]);
  expect(writtenDraftConstraints(result)).toMatchObject({
    requiredResponseFormats: ["mcq_single", "short_answer"], practiceSelection: "all_compulsory",
  });
  const template = templateFixture();
  template.identity = result.identity;
  template.mode = "full_mock";
  expect(() => validateEvidenceTemplate(template, result)).toThrow(/every question format/i);
  const [first, second] = template.sections[0].groups[0].parts;
  Object.assign(first, { marks: 1, response: "mcq_single" });
  second.marks = 5;
  expect(() => validateEvidenceTemplate(template, result)).not.toThrow();
  second.response = "long_form";
  expect(() => validateEvidenceTemplate(template, result)).toThrow(/unsupported source format/i);
});

it("does not treat a permitted list as a compulsory mix", async () => {
  const { evidence, sources } = await brief(written + " The paper may include multiple-choice questions or short answers.");
  const result = recoverWrittenQuestionLayout(evidence, sources);
  expect(result.facts.formats).toEqual(["mcq_single", "short_answer"]);
  expect(writtenDraftConstraints(result)).not.toHaveProperty("requiredResponseFormats");
  expect(writtenResponseDefaults(result)).toEqual([]);
});
