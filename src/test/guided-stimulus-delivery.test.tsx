import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { InsertPanel } from "@/components/insert/InsertPanel";
import { ProfilePaperPreview } from "@/components/stats/profile/ProfilePaperPreview";
import { generateExamPDF } from "@/lib/exam-pdf-generator";
import { templateFixture } from "../../supabase/tests/profile-builder-fixtures";
import type { GuidedStimulus } from "../../supabase/functions/_shared/guided-stimulus";
import { prepareProfileSave } from "../../supabase/functions/_shared/profile-builder-service";
import { snapshotTemplate } from "../../supabase/functions/_shared/profile-template-context";

const sectionA = { kind: "section", id: "a", title: "Section A" } as const;
const caseStudy = "Alder Looms rents specialist machinery for its fabric line. "
  + "Its finance director compared an expansion costing $48,000 with a smaller $27,000 investment. "
  + "Local retailers want reliable delivery, so the company needs to decide which investment can meet demand.";
const secondCase = "Cedar Boards makes reusable signs for markets and events. "
  + "It changed suppliers after delays and now pays more for material that lasts through several seasons. "
  + "The operations manager is comparing the cost of repairs with the benefit of keeping stock on hand.";

const figures: GuidedStimulus[] = [
  {
    stimulusVersion: 1,
    stimulusScope: sectionA,
    stimulusPartIds: ["q1-a", "q1-b"],
    figureNumber: "1",
    displayLabel: "Booklet Extract A",
    type: "text_extract",
    title: "Choosing an investment",
    paragraphs: [caseStudy],
    sourceLine: "Original practice material",
  },
  {
    stimulusVersion: 1,
    stimulusScope: sectionA,
    stimulusPartIds: ["q1-a", "q1-b"],
    figureNumber: "2",
    displayLabel: "Booklet Extract B",
    type: "data_table",
    title: "Monthly orders",
    columns: ["Month", "Orders"],
    rows: [["January", 23], ["February", 41], ["March", 59]],
    unitsNote: "Orders per month",
  },
  {
    stimulusVersion: 1,
    stimulusScope: { kind: "section", id: "b", title: "Section B" },
    stimulusPartIds: ["q2-a", "q2-b"],
    figureNumber: "3",
    displayLabel: "Booklet Extract C",
    type: "text_extract",
    title: "Changing suppliers",
    paragraphs: [secondCase],
    sourceLine: "Original practice material",
  },
];

const paper = {
  title: "Original Business practice",
  subject: "Business",
  insert_figures: figures,
  questions: [
    {
      id: "q1-a",
      question_number: "1(a)",
      question_type: "written",
      question_text: "Use Booklet Extract B to calculate the increase in orders.",
      correct_answer: "PRIVATE ANSWER KEY",
      marks: 2,
    },
    {
      id: "q1-b",
      question_number: "1(b)",
      question_type: "written",
      question_text: "Use Booklet Extract A and Booklet Extract B to assess the investment.",
      marks: 8,
    },
  ],
};

afterEach(cleanup);

it("prints every option but displays the achievable choice-paper marks and instructions", async () => {
  const template = templateFixture();
  template.mode = "custom";
  template.marks = 80;
  const seedPart = template.sections[0].groups[0].parts[0];
  const group = (id: string, marks: number) => ({ id, parts: [{ ...seedPart, id: `${id}-part`, marks }] });
  template.sections = [
    { id: "A", title: "Section A", groups: [group("compulsory", 30)] },
    { id: "B", title: "Section B", answerCount: 2, groups: [group("option-2", 25), group("option-3", 25), group("option-4", 25)] },
  ];
  const saved = prepareProfileSave({ proposalVersion: 1, promptVersion: 1, template, origin: "model_knowledge_ai",
    evidence: null, evidenceVersion: null, presetId: null, profileSettings: null }, template);
  const snapshot = snapshotTemplate({ ...saved.settings, profile_template: saved.context })!;
  const plan = snapshot.plan!;
  render(<ProfilePaperPreview plan={plan} subjectName="Biology" structure="standalone"
    writtenCount={4} mcqCount={0} parentCount={4} maxParts={1} />);
  expect(screen.getByText("Answer 2 of 3 questions")).toBeVisible();
  expect(screen.getByText("Q4")).toBeVisible();
  const doc = await generateExamPDF({
    title: "Original choice paper", subject: "Biology",
    generation_context: { resolved_by: "server", context_version: 2, subject_name: "Biology", profile_template: snapshot },
    questions: plan.parts.map(part => ({ id: part.partId, question_number: part.questionNumber,
      question_type: "written", marks: part.marks, question_text: `Example question ${part.questionNumber}.` })),
  }, { includeWorkingSpace: false });
  const pdf = doc.output();
  expect(pdf).toContain("The total mark for this paper is 80.");
  expect(pdf).toContain("Answer 2 of 3 questions in this section.");
  expect(pdf).toContain("Example question 4.");
  expect(pdf).not.toContain("Total Marks: 105");
});

it("displays each shared resource and section title once alongside legacy figures", () => {
  render(<InsertPanel figures={[
    ...figures,
    { type: "data_table", figureNumber: "4", title: "Legacy rates", columns: ["Year", "Rate"], rows: [["2024", 2]] },
  ]} />);

  expect(screen.getAllByRole("heading", { name: "Section A" })).toHaveLength(1);
  expect(screen.getByRole("heading", { name: "Section B" })).toBeInTheDocument();
  expect(screen.getAllByText(caseStudy)).toHaveLength(1);
  expect(screen.getByRole("heading", { name: "Booklet Extract C" })).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "Figure 4" })).toBeInTheDocument();

  const tableRegion = screen.getByRole("region", { name: "Booklet Extract B data table" });
  expect(tableRegion).toHaveAttribute("tabindex", "0");
  expect(tableRegion).toHaveClass("overflow-x-auto");
  expect(within(tableRegion).getByRole("columnheader", { name: "Orders" })).toHaveAttribute("scope", "col");
  expect(within(tableRegion).getByRole("cell", { name: "41" })).toBeInTheDocument();
});

it("prints the same booklet once, with currency and numeric data, even with diagrams disabled", async () => {
  const pdf = await generateExamPDF(paper, { includeDiagrams: false, includeWorkingSpace: false });
  const raw = pdf.output();

  expect(raw.split("Alder Looms rents specialist machinery")).toHaveLength(2);
  expect(raw.split("Cedar Boards makes reusable signs")).toHaveLength(2);
  expect(raw.split("(Section A)")).toHaveLength(2);
  expect(raw).toContain("$48,000");
  expect(raw).toContain("$27,000");
  expect(raw).toContain("(41)");
  expect(raw).toContain("Orders per month");
  expect(raw.indexOf("Monthly orders")).toBeLessThan(raw.indexOf("Question 1"));
  expect(raw).not.toContain("PRIVATE ANSWER KEY");
});

it("keeps every column printable in a wide booklet table with long headings", async () => {
  const source = figures[1];
  if (source.type !== "data_table") throw new Error("Expected a booklet table");
  const table: GuidedStimulus = {
    ...source,
    columns: ["Depot", ...Array.from({ length: 7 }, (_, index) =>
      `Week ${index + 1}: ${"Weekly warehouse distribution and deliveries ".repeat(4).slice(0, 152)}`)],
    rows: [
      ["Central depot including the temporary transfer depot used during the renovations", 42, 5, 8, 9, 1, 4, 7],
      ["West", 71, 10, 4, 6, 3, 8, 2],
      ["South", 95, 23, 5, 7, 2, 9, 6],
    ],
  };

  const pdf = await generateExamPDF({ ...paper, insert_figures: [figures[0], table, figures[2]] }, {
    includeDiagrams: false,
    includeWorkingSpace: false,
  });
  const raw = pdf.output();

  expect(raw).toContain("(Depot)");
  expect(raw).toContain("(42)");
  expect(raw).toContain("(95)");
});
