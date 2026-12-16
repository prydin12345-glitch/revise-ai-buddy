// @vitest-environment node
import { expect, it } from "vitest";
import { recoverChoiceEvidence, type SourceJobData } from "../functions/_shared/profile-builder-jobs";
import { validateEvidence, verifiedAssessmentRules, verifiedOptionalLayout, type ProfileEvidence } from "../functions/_shared/profile-evidence";
import { ownerEvidence } from "./profile-builder-fixtures";

// Literal clauses from the reported reading. Short quotes deliberately stop
// before the year minimum, just as in existing saved source receipts.
const sectionA = "There will be a compulsory question in Section A testing students’ ability to analyse and evaluate the views of historians (AO3). Three extracts will be provided, containing historical interpretations linked to a broad issue or development. Students will be required to identify the arguments and evaluate them. In doing so, they must apply knowledge and understanding of the historical context to these arguments and interpretations. This question carries 30 marks.";
const sectionB = "Section B will contain three essay questions of which students are required to answer two. Each essay tests AO1 and assesses historical understanding of developments and issues within a broad and coherent chronology, covering a minimum of 20 years. The focus of these questions will be, as appropriate, on understanding causation, change, continuity, similarity, difference and significance over time. Thus, questions with a narrow focus, such as those focused on specific events, will not be set. Each question in this section carries 25 marks.";
const depth = "Section A: Students must assess the value of the three sources to an historian.";
const interpretation = { section: "Section A", taskFamily: "interpretation_evaluation" };
const breadth = { section: "Section B", minimumYears: 20, excludeSingleEvent: true };

function cite(evidence: ProfileEvidence, text: string, field = "assessment_layout") {
  const doc = evidence.documents[0];
  const id = "rule-" + doc.locations.length;
  doc.locations.push({ id, page: 76, section: "Assessment", text });
  doc.kind = "specification";
  evidence.claims.push({ field, documentId: doc.id, locationId: id, quote: text.slice(0, 200).trim(), rule: "mandatory" });
}

function receipt(evidence: ProfileEvidence, text: string): SourceJobData {
  const { id, checksum } = evidence.documents[0];
  const pages = [{ page: 76, text }];
  return { version: 1, identity: evidence.identity, requestedIdentity: evidence.identity, mode: "full_mock",
    documents: [{ id, checksum, pages }], chunks: [{ id: "read", sources: [{ documentId: id, pages }], characterCount: text.length }],
    cursor: 1, partials: [], evidence, needs: [] };
}

it("uses cited full locations from an existing profile without changing its evidence or choice rules", async () => {
  const evidence = await ownerEvidence();
  evidence.identity = { ...evidence.identity, qualification: "A-level", subject: "History", course: "7042", component: "1A" };
  evidence.facts.selection = "optional";
  evidence.facts.marks = 80;
  evidence.documents[0].locations[0].text += " 80 marks.";
  evidence.claims = evidence.claims.filter(c => c.field !== "selection");
  cite(evidence, sectionA);
  cite(evidence, sectionB, "selection");
  const original = structuredClone(evidence);
  expect(verifiedAssessmentRules(validateEvidence(evidence))).toEqual([interpretation, breadth]);
  expect(verifiedOptionalLayout(evidence)).toMatchObject({
    choices: [{ section: "Section B", answerCount: 2, groupCount: 3, marksPerGroup: 25 }],
    compulsory: [{ section: "Section A", marks: 30 }], extracts: [{ section: "Section A", passageCount: 3 }],
  });
  expect(evidence).toEqual(original);
});

it("separates governing components and qualifications sharing one physical page", async () => {
  const evidence = await ownerEvidence();
  const text = ["2.2 AS", "Component 1", "Section B: Each essay must cover at least 10 years.",
    "2.3 A-level", "Component 1: Breadth study", sectionA, "Component 2: Depth study", depth].join("\n");
  cite(evidence, text);
  evidence.identity = { ...evidence.identity, qualification: "A-level", course: "7042", component: "7042/1A" };
  expect(verifiedAssessmentRules(evidence)).toEqual([interpretation]);
  evidence.identity.component = "2B";
  expect(verifiedAssessmentRules(evidence)).toEqual([{ section: "Section A", taskFamily: "source_utility" }]);
  evidence.identity = { ...evidence.identity, qualification: "AS", course: "7041", component: "1A" };
  expect(verifiedAssessmentRules(evidence)).toEqual([{ section: "Section B", minimumYears: 10 }]);
});

it("keeps tasks separate when literal document matching has folded a line break to a space", async () => {
  const evidence = await ownerEvidence();
  cite(evidence, "Section A: Assess the value of these extracts. Section B: Every essay must cover a minimum period of 30 years.");
  expect(verifiedAssessmentRules(evidence)).toEqual([
    { section: "Section A", taskFamily: "source_utility" }, { section: "Section B", minimumYears: 30 },
  ]);
});

it("recovers a missed compulsory assessment clause once from the owned reading", async () => {
  const evidence = await ownerEvidence();
  const text = "Part 2: Each essay question must span at least 35 years. Questions must not focus on a single event.";
  const job = receipt(evidence, text);
  const recovered = recoverChoiceEvidence(evidence, job, "task");
  expect(verifiedAssessmentRules(recovered)).toEqual([{ section: "Part 2", minimumYears: 35, excludeSingleEvent: true }]);
  expect(recovered.claims).toHaveLength(evidence.claims.length + 1);
  expect(recoverChoiceEvidence(recovered, job, "task")).toEqual(recovered);
  job.documents[0].checksum = "b".repeat(64);
  expect(recoverChoiceEvidence(evidence, job, "task")).toEqual(evidence);
});

it("retains the existing layout when there is no room for all additional task evidence", async () => {
  const evidence = await ownerEvidence();
  const text = "Section B: Each question must cover at least 20 years.\nSection B: Each question must span at least 50 years.";
  const job = receipt(evidence, text);
  while (evidence.claims.length < 59) evidence.claims.push({ ...evidence.claims[0] });
  expect(recoverChoiceEvidence(evidence, job, "task")).toEqual(evidence);
  expect(verifiedAssessmentRules(evidence)).toEqual([]);
});

it("keeps sibling clauses out of recovered choice evidence before removing component headings", async () => {
  const evidence = await ownerEvidence();
  evidence.identity = { ...evidence.identity, qualification: "A-level", course: "7042", component: "1A" };
  evidence.facts.selection = "optional";
  cite(evidence, "Section B – answer two of the three essays (2 x 25 marks).", "selection");
  const text = ["Component 1", sectionB, "Component 2", sectionB.replace("20 years", "50 years")].join("\n");
  const job = receipt(evidence, text);
  const layout = recoverChoiceEvidence(evidence, job);
  expect(verifiedAssessmentRules(recoverChoiceEvidence(layout, job, "task"))).toEqual([breadth]);
});

it("does not promote descriptive, negated, conditional or unsupported text to requirements", async () => {
  const evidence = await ownerEvidence();
  cite(evidence, "Section A: AO3, three historical interpretations. Students need not evaluate the views of historians.");
  cite(evidence, "Section B: Essays may cover a minimum of 20 years. Each question must span at least 25 years unless specified otherwise.");
  cite(evidence, "Section C: One of the essays must span at least 40 years. One essay question must cover at least 25 years.");
  cite(evidence, "Part 1: 1071–1149. The course covers a minimum of 20 years. Questions with a narrow focus may be set.");
  cite(evidence, sectionB, "topics");
  cite(evidence, depth);
  evidence.claims.at(-1)!.rule = "unknown";
  expect(verifiedAssessmentRules(evidence)).toEqual([]);
  cite(evidence, sectionB);
  evidence.documents[0].kind = "past_paper";
  expect(verifiedAssessmentRules(evidence)).toEqual([]);
});

it("withholds contradictory requirements without losing unrelated verified clauses", async () => {
  const evidence = await ownerEvidence();
  cite(evidence, sectionA);
  cite(evidence, depth);
  cite(evidence, sectionB);
  cite(evidence, "Section B: Each essay must cover at least 40 years.");
  expect(verifiedAssessmentRules(evidence)).toEqual([{ section: "Section B", excludeSingleEvent: true }]);
});
