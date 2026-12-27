// @vitest-environment node
import { describe, expect, it } from "vitest";
import { validateQuestionCandidates } from "../functions/_shared/question-contract-validator";
import { auditMarkingKey } from "../functions/_shared/marking-key-audit";

function issues(question_text: string, correct_answer: string, worked_solution?: string) {
  const row = {
    question_number: "1", question_type: "short_answer", marks: 4, question_text, correct_answer, worked_solution,
  };
  return validateQuestionCandidates([row]).defects.map(d => d.code);
}

describe("source-independent checks on recognisable algebra", () => {
  const challenge = "Explain whether the claim that n(n−1) = 120 has a positive integer solution is correct.";
  const wrong = String.raw`M1 \(n^2-n-120=0\). A1 Factorise to obtain \((n-15)(n+8)=0\).`;

  it("blocks Q13's false expansion even when the question asks about a claim", () => {
    expect(issues(challenge, wrong)).toEqual(["invalid_calculation"]);
    expect(auditMarkingKey(challenge, wrong)).toMatchObject({ kind: "scheme" });
    expect(issues(challenge, "No. The discriminant of n²−n−120 = 0 is 481, between 21² and 22².")).toEqual([]);
  });

  it.each([
    ["Find the positive integer n such that n(n-1) = 120.", "n = 15"],
    ["Find the positive integer n such that 5/n × 4/(n-1) = 1/6.", "n = 15"],
    [String.raw`Find the integer n satisfying $\frac{5}{n}\cdot\frac{4}{n-1}=\frac{1}{6}$.`, "n = 15"],
    ["Find the real solution of x² + 2x + 2 = 0.", "x = −1"],
    ["Given n(n−1) = 120, determine the positive integer n.", "n = 15"],
    ["Find the positive integer x satisfying x² + 3x + 2 = 0.", "x = 2"],
    ["Show that x²−x−120 = (x−15)(x+8).", "By expansion."],
    ["Factorise x²−x−120.", "(x−15)(x+8)"],
    ["Solve n²−n−120 = 0.", "(n−15)(n+8)=0."],
    ["Solve n²−n−120 = 0.", "n(n-1)=120 ⇒ (n−15)(n+8)=0."],
  ])("detects an impossible asserted result in %s", (question, answer) => {
    expect(issues(question, answer)).toEqual(["invalid_calculation"]);
  });

  it.each([
    ["Prove that no integer satisfies n² − n − 120 = 0.", "Its discriminant is not a square."],
    ["Determine whether there is an integer n such that n(n−1)=120.", "None."],
    ["Solve x² + 2x + 2 = 0 over the reals.", "There is no real solution."],
    ["Solve x²−7x−120=0.", "x²−7x−120=0 hence (x+8)(x−15)=0."],
    ["Factorise x²−7x−120.", "(x−15)(x+8)"],
    ["Solve n²−n−120=0.", "n²−n−120=0. Reject (n−15)(n+8)=0."],
    ["Find the positive integer n satisfying 5/n × 4/(n-1) = 2/11.", "n = 11."],
    ["Find the integer n satisfying 2n²−n−120 = 0.", "Unsupported non-monic polynomial."],
    ["Find the real solution of t(t+1) = 120.", "The positive root is (−1+√481)/2."],
    ["Find the positive integer n satisfying n²−n−120 = 0 or n = 2.", "n = 2."],
    ["Find the integer n satisfying n²−n−120 = 0 + 12.", "Unsupported compound expression."],
    ["Find the integer n satisfying n²−n−120 = 0 (mod 11).", "Unsupported modular equation."],
    ["Solve both quadratics.", "x² − x − 120 = 0. (x−15)(x+8)=0."],
    ["Solve the equation.", "x = 1; x = 2.\nWorking:\nx = 1; x = 2."],
  ])("respects challenges, valid answers or ambiguous constraints in %s", (question, answer) => {
    expect(issues(question, answer)).toEqual([]);
  });

  const area = "Calculate the total surface area in exact form.";
  it("detects Q15's stale headline, including separate working, and accepts an equivalent expression", () => {
    const working = String.raw`A1 Total = \(90\pi + 24\pi\sqrt{73}\).`;
    expect(issues(area, "310 pi", working)).toEqual(["contradictory_mark_scheme"]);
    expect(issues(area, "310π\nWorking: " + working)).toEqual(["contradictory_mark_scheme"]);
    expect(issues(area, "(90+24√73)π", working)).toEqual([]);
  });

  const question = String.raw`Show that \(\frac{14}{3\sqrt{2}-1}-\frac{8}{\sqrt{2}}=p+q\sqrt{2}\), where p and q are integers to be found.`;
  const result = String.raw`A1 for final simplified form \(\frac{14}{17}-\frac{26}{17}\sqrt{2}\) (or correct values of p and q).`;
  it("derives Q17's impossible integer constraint from the actual givens, independently of the key", () => {
    expect(issues(question, "2 - 2*sqrt(2)\nWorking: " + result).sort()).toEqual([
      "contradictory_mark_scheme", "invalid_calculation",
    ]);
    expect(issues(question, "(14−26√2)/17", result)).toEqual(["invalid_calculation"]);
    expect(issues(question.replace("{8}", "8"), "(14−26√2)/17", result)).toEqual(["invalid_calculation"]);
    expect(issues(question.replace("integers", "rational numbers"), "(14−26√2)/17", result)).toEqual([]);
    expect(issues(question.replace("14", "17"), "1−√2")).toEqual([]);
    expect(issues(question.replace("Show that", "Explain why it is impossible to have"), "The coefficients have denominator 17.")).toEqual([]);
    expect(issues(question.replace("Show that", "Montrer que").replace("where p and q are integers to be found", "où p et q sont des entiers"), "p=2, q=-2"))
      .toEqual(["invalid_calculation"]);
  });

  it.each([
    ["3/4", "Final answer = 6/8"],
    ["310π", "Final answer = 309.6π rounded to three significant figures."],
    ["4π", "Final answer = 3π cm²."],
    ["4π", "Final answer = 2π + untrusted()"],
    ["5√3", "Final answer = √75"],
    ["4π", "Final answer = 5π/0"],
    ["4π", "Final answer = " + "(".repeat(80) + "5π" + ")".repeat(80)],
    ["π", "M1 total = 3π\nA1 for final answer π."],
    ["3π", "Alternative method: Total = 9π."],
    ["M = 3/7", "M = 9/21"],
  ])("abstains on equivalent results and unsupported expressions %s", (answer, working) => {
    expect(issues(area, answer, working)).toEqual([]);
  });

  it("compares only a supported exact numerical answer to the corresponding final result", () => {
    expect(issues("Calculate the probability.", "3/4", "Final answer = 5/8.")).toEqual(["contradictory_mark_scheme"]);
    expect(issues("Calculate the probability.", "3/4", "Total = 8.")).toEqual([]);
  });
});
