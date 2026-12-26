// @vitest-environment node
import { describe, expect, it } from "vitest";
import { coveredTasksNote, paperVarietyWarnings, repeatedConceptDefects } from "../functions/_shared/paper-repetition";
import type { PlannedPart } from "../functions/_shared/paper-contract-types";

const part = (number: string, text: string) => ({
  id: 'row-' + number, question_number: number, marks: 4, question_text: text,
});
const first = part("6", "There are n counters in a bag. 7 of the counters are green. Two counters are drawn without replacement.\nCalculate the probability that both are green.");
const other = part("13", "There are only red counters and blue counters in a bag. 7 of the counters are red. A counter is drawn and not replaced, then another is drawn.\nFind the probability of two blue counters.");
const fluids = [
  part("1", "A tank initially contains 50 litres. A pump adds 9 litres every minute. Find the volume after 5 minutes."),
  part("2", "A tank initially contains 82 litres. A pump adds 3 litres every minute. Find the volume after 7 minutes."),
];

describe("advisory variety checks", () => {
  it("raises one advisory for a recurring setup with reworded restrictions across batches", () => {
    const rows = [first, ...Array.from({ length: 6 }, (_, i) => part(String(7 + i), "Another independent task.")), other];
    expect(paperVarietyWarnings(rows)).toEqual([{
      partId: "row-13", parentId: "13", code: "similar_application",
      detail: expect.stringMatching(/Q13.*Q6/),
    }]);
    expect(repeatedConceptDefects(rows)).toEqual([]);
  });
  it.each([
    fluids,
    [part("1", "Solve 3x + 5 = 17."), part("2", "Solve 4x + 7 = 31.")],
    [part("1", "Calculer le débit moyen pour 48 litres en 6 minutes."), part("2", "Calculer le débit moyen pour 36 litres en 9 minutes.")],
    [part("1", "An engine transfers 900 J of useful energy in 30 s. Calculate the useful power output."),
      part("2", "An engine transfers 450 J of useful energy over 12 s. Determine the useful power output.")],
  ])("spots a reused template under changed values", (a, b) => {
    expect(paperVarietyWarnings([a, b])).toHaveLength(1);
    expect(repeatedConceptDefects([a, b])).toEqual([]);
  });

  it("preserves changes in conditions, requests, linked work and deliberate progression", () => {
    expect(paperVarietyWarnings([first, { ...other, question_text: other.question_text.replace("not replaced", "replaced") }])).toEqual([]);
    expect(paperVarietyWarnings([first, { ...other, question_text: other.question_text.replace("Find", "Explain how to estimate") }])).toEqual([]);
    expect(paperVarietyWarnings([fluids[0], part("2", "A tank initially contains 82 litres. A pump adds 3 litres every minute. Calculate the time needed to fill a 100 litre tank.")])).toEqual([]);
    expect(paperVarietyWarnings([part("1", "Solve 3x + 5 = 17."), part("2", "Solve 4x² + 7 = 31.")])).toEqual([]);
    expect(paperVarietyWarnings([part("1(a)", first.question_text), part("1(b)", other.question_text)])).toEqual([]);
    expect(paperVarietyWarnings([first, { ...other, question_text: other.question_text + " Use your answer to question 6." }])).toEqual([]);
  });

  it("keeps shared contexts and equivalent alternatives, while still blocking exact copies", () => {
    const options = { parts: [], choiceSections: [{ id: "essays", title: "Essays", parentIds: ["6", "13"], answerCount: 1 }] };
    expect(paperVarietyWarnings([first, other], options)).toEqual([]);
    const shared = { parts: ["6", "13"].map(questionNumber => ({ questionNumber, resourceId: "shared" } as PlannedPart)) };
    expect(paperVarietyWarnings([first, other], shared)).toEqual([]);
    expect(repeatedConceptDefects([first, { ...other, question_text: first.question_text }], options)).toHaveLength(1);
  });

  it("does not infer repeats from matching skill labels or common short prompts", () => {
    const rows = ["Find the value of 2 × 4.", "Find the value of 3 × 7."].map((text, i) => ({
      ...part(String(i + 1), text), marks: 1, skillFocus: "multiplication", topic_tag: "Number", question_type: "mcq",
    }));
    expect(paperVarietyWarnings(rows)).toEqual([]);
    expect(paperVarietyWarnings([first, { ...other, marks: 0 }])).toEqual([]);
  });

  it("carries the assessed task and setup to new batches and repairs, including after reload", () => {
    const [context, task] = first.question_text.split("\n");
    const row = { ...first, context, task, correct_answer: "PRIVATE-KEY", options: ["PRIVATE-OPTION"], concept_ids: ["FORGED"] };
    const note = coveredTasksNote([row]);
    expect(note).toContain(context);
    expect(note).toContain(task);
    expect(note).toContain("solution method and scenario");
    expect(note).not.toMatch(/PRIVATE|FORGED/);
    expect(coveredTasksNote([first])).toEqual(note);
    expect(paperVarietyWarnings([{ ...row, question_text: "" }, other])).toHaveLength(1);
  });

  it("retains all 50 scored identities within the existing prompt budget", () => {
    const rows = Array.from({ length: 50 }, (_, i) => ({
      ...part(String(i + 1), ""), context: "A setting. ".repeat(100), task: "Explain " + "the outcome ".repeat(300),
    }));
    const note = coveredTasksNote(rows);
    expect(note.length).toBeLessThanOrEqual(20_000);
    for (let i = 1; i <= 50; i++) expect(note).toContain("Q" + i + ":");
    expect(note).toContain("setup:");
  });
});
