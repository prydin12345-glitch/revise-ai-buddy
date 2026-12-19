// @vitest-environment node
import { expect, it } from "vitest";
import { hasQuestionChoiceCount, sourceChoicePassages, sourceCompulsoryPassages } from "../functions/_shared/profile-source-choice";

const physical = [
  "Questions",
  "•   Section A: answer all questions (36 marks)",
  "•   Section B: answer either question 2 or question 3 or question 4 (36 marks)",
  "•   Section C: answer either question 5 or question 6 (48 marks)",
  "•   Question types: short answer, levels of response and extended prose",
].join("\n");

it("reads each section of the 7037 physical geography question block, including compulsory marks", () => {
  expect(hasQuestionChoiceCount(physical)).toBe(true);
  expect(sourceCompulsoryPassages(physical)).toMatchObject([{ section: "Section A", allQuestions: true, marks: 36 }]);
  expect(sourceChoicePassages(physical).map(p => p.rule)).toEqual([
    { section: "Section B", answerCount: 1, groupCount: 3, marksPerGroup: 36 },
    { section: "Section C", answerCount: 1, groupCount: 2, marksPerGroup: 48 },
  ]);
});

it("accepts line wraps and requires the tariff on the instruction", () => {
  const instruction = "Answer either Question 07 or\nQuestion 12";
  expect(hasQuestionChoiceCount(instruction)).toBe(true);
  expect(sourceChoicePassages("Part D – " + instruction + " (20 marks).")[0]?.rule)
    .toEqual({ section: "Part D", answerCount: 1, groupCount: 2, marksPerGroup: 20 });
  expect(sourceChoicePassages("Part D – " + instruction)[0]?.rule).toBeNull();
  expect(sourceCompulsoryPassages("Section A: one compulsory question (25 marks).")[0]).not.toHaveProperty("allQuestions");
});

it.each([
  "either Hazards or Ecosystems under stress",
  "do not answer either question 2 or question 3 (36 marks)",
  "if eligible, answer either question 2 or question 3 (36 marks)",
  "answer either question 2 or question 3 (36 marks) unless exempt",
  "answer either question 2 or question 3 and question 4 (36 marks)",
  "answer either question 2 or question 3 (36 marks) and question 4 (10 marks)",
  "answer either question 2 or question 3 (36 marks). Answer either question 4 or question 5 (36 marks)",
  "answer either question 2 or question 02 (36 marks)",
  "answer either question 0 or question 1 (36 marks)",
  "answer either question 2 (18 marks) or question 3 (36 marks)",
  "answer either question 2 or question 3(a) (36 marks)",
  "answer all questions (36 marks) except question 1",
  "answer all questions (36 marks) or all questions in Section B",
])("does not infer a fixed section layout from %s", instruction => {
  const section = "Section B: " + instruction;
  expect(hasQuestionChoiceCount(section)).toBe(false);
  expect(sourceChoicePassages(section)).toEqual([]);
  expect(sourceCompulsoryPassages(section)).toEqual([]);
});
