import { describe, expect, it } from "vitest";
import {
  hasAssessedTask,
  normalizeRepairPart,
  validateQuestionCandidates,
} from "../functions/_shared/question-contract-validator.ts";

describe("hasAssessedTask — real generated stems", () => {
  it("accepts a command that follows a bracketed aside", () => {
    expect(
      hasAssessedTask(
        "An experiment investigated the effect of temperature on a digestive enzyme. " +
          "(Assume a graph is present showing an optimum at 40°C and a sharp decrease afterwards.) " +
          "Explain the effect of temperature on the enzyme's activity as shown in the graph.",
      ),
    ).toBe(true);
  });

  it("accepts a command that follows a markdown table", () => {
    expect(
      hasAssessedTask(
        "The results are shown below:\n\n| Condition | Rate (g/hr) |\n|---|---|\n| 20°C | 5.2 |\n\n" +
          "Analyse the provided data to describe how temperature affects transpiration.",
      ),
    ).toBe(true);
  });

  it("accepts an assessed command followed by a comma", () => {
    const question = "Consider the equation $x^2 - y^2 = 102$, where $x$ and $y$ are integers.\n\n" +
      "Explain, using proof by contradiction, why there are no integers $x$ and $y$ such that $x^2 - y^2 = 102$.";
    expect(hasAssessedTask(question)).toBe(true);
    expect(validateQuestionCandidates([{
      question_number: "1", question_text: question, marks: 6, correct_answer: "A complete contradiction proof.",
    }]).defects.some(defect => defect.code === "missing_task")).toBe(false);
  });

  it.each([
    "Solve the inequality |2x - 5| > 3x - 1.",
    "Prove by contradiction that the square root of 2 is irrational.",
  ])("accepts an explicit mathematics instruction: %s", question => {
    expect(hasAssessedTask(question)).toBe(true);
    expect(validateQuestionCandidates([{
      question_number: "2(b)", question_text: question, marks: 4, correct_answer: "A complete mathematical answer.",
    }]).defects.some(defect => defect.code === "missing_task")).toBe(false);
  });

  it("does not turn past-tense mathematics context into an instruction", () => {
    expect(hasAssessedTask("The student solved the inequality and proved the result.")).toBe(false);
  });

  it("still rejects context-only stems", () => {
    expect(
      hasAssessedTask(
        "A new antibiotic was tested against three bacterial strains. The table shows the diameter " +
          "of the zone of inhibition produced by the antibiotic on agar plates.",
      ),
    ).toBe(false);
    expect(
      hasAssessedTask(
        "They measured the diameter of the zone of inhibition after 24 hours of incubation.",
      ),
    ).toBe(false);
  });
});

describe("commands after source references", () => {
  // Reported Q1(d) opening with an original ending and synthetic answer.
  const lead = "With reference to Booklet Extract B and Booklet Extract C";
  const command = "evaluate the extent to which ecological succession can restore biodiversity.";
  const task = `${lead}, and your own knowledge, ${command}`;
  const part = { question_number: "1(d)", marks: 20, correct_answer: "Weigh recovery against limits on recolonisation." };

  it("accepts the Geography essay in both draft formats and as a repair", () => {
    for (const row of [{ ...part, question_text: task }, { ...part, task }]) {
      expect(validateQuestionCandidates([row]).defects).toEqual([]);
      expect(normalizeRepairPart(row)?.questionText).toBe(task);
    }
    expect(validateQuestionCandidates([{ ...part, task, correct_answer: "" }]).defects.map(d => d.code))
      .toEqual(["missing_answer"]);
  });

  it.each([
    `${lead} and your own knowledge, ${command}`,
    "Based on the graph, and your knowledge of enzymes, briefly explain the change in rate.",
    "Referring to Figure 1, Figure 2, and your own understanding, compare the two trends.",
    "Referring to Booklet Extract B, Booklet Extract C and your own knowledge, assess the evidence.",
    "With reference to Extracts A, B and C, assess the strength of the arguments.",
    "Based on the results in Table 1,\u00a0and your own knowledge,\tcalculate the percentage yield.",
    "From the table, together with your own knowledge, at which temperature is growth fastest?",
  ])("recognises a task after the references in %s", text => {
    expect(hasAssessedTask(text)).toBe(true);
  });

  it.each([
    `${lead}, and your own knowledge, the report evaluates ecological recovery.`,
    `${lead}, and your own knowledge,`,
    "Based on the graph, the researchers recorded temperatures, which increased over time.",
    "With reference to Figure 1, researchers observe, measure and record the flow.",
    "The authors consider several explanations, and your own knowledge, evaluate the evidence.",
  ])("does not skip narrative text or accept references alone in %s", text => {
    expect(validateQuestionCandidates([{ ...part, task: text }]).defects.map(d => d.code)).toContain("missing_task");
    expect(normalizeRepairPart({ ...part, task: text })).toBeNull();
  });
});

describe("normalizeRepairPart", () => {
  it("accepts Gemini's expected_answer alias without losing the repaired task", () => {
    expect(normalizeRepairPart({
      question_number: "4(d)",
      context: "The graph gives oxygen production at six light intensities.",
      task: "Describe the effect of increasing light intensity on oxygen production.",
      expected_answer: "The rate rises and then levels off.",
    })).toEqual({
      questionNumber: "4(d)",
      questionText: "The graph gives oxygen production at six light intensities.\n\nDescribe the effect of increasing light intensity on oxygen production.",
      correctAnswer: "The rate rises and then levels off.",
      options: undefined,
    });
  });

  it("rejects a repair that still has no assessed task", () => {
    expect(normalizeRepairPart({
      question_number: "4(d)",
      context: "The graph shows the results.",
      expected_answer: "The rate rises.",
    })).toBeNull();
  });
});

import { hasAssessedTask as conditionalTask } from '../functions/_shared/question-contract-validator';
import { it as cit, expect as cexpect } from 'vitest';
cit('accepts a conditional calculation stem with givens before the command', () => {
  cexpect(conditionalTask("If 20 eyepiece units measured 150 micrometres (µm) with a ×10 objective lens, and the cell's diameter was 8 eyepiece units, calculate the actual diameter of the cell.")).toBe(true);
  cexpect(conditionalTask('Given that the mean was 12, the median was 10, and the range was 4, explain what this shows.')).toBe(true);
  cexpect(conditionalTask("If 20 eyepiece units measured 150 micrometres, the cell's diameter was 8 eyepiece units.")).toBe(false);
});
