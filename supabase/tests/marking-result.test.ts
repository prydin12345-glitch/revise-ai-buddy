// @vitest-environment node
import { describe, expect, it } from "vitest";
import { formatBreakdown, markingIncrement, rubricAllocation, validatedGrade } from "../functions/_shared/marking-result";

const response = { score: 3, feedback: "Correct working with a final conversion error.", isCorrect: false };
const partial = { ...response, methodMarks: 3, accuracyMarks: 0 };

describe("validated categories for written grades", () => {
  it.each([
    "M3 A1",
    "Mark scheme: M3 + A1",
    "[M1] Rearrange\n[M1] Substitute\n[M1] Calculate\n[A1] Convert",
    "M1: Set up; M1: Express in powers of ten; M1: Multiply; A1: Normalise",
  ])("Q12 uses the complete rubric, never awarded marks as denominators (%s)", scheme => {
    const grade = validatedGrade({ ...partial, methodMarksAvailable: 4, accuracyMarksAvailable: 0 }, 4, { scheme });
    expect(grade).toEqual(partial);
    expect(formatBreakdown(grade, 4, scheme)).toBe("Mark Breakdown:\n• Method: 3/3\n• Accuracy: 0/1");
  });

  it.each([
    undefined, "Answer = 4.5 × 10⁻⁴", "M1 A1", "Method 1: M2\nMethod 2: A2", "M2 OR A2",
    "M3 A1\nAlternative: M3 A1", "Use cells A1 to B3", "M1/A1/B2", "M1 A1 B1 C1 A1", "M2 A1 [B1",
  ])("does not invent a split for ambiguous, partial or alternative keys (%s)", scheme => {
    expect(rubricAllocation(scheme, 4)).toBeUndefined();
    expect(formatBreakdown(validatedGrade(partial, 4, { scheme }), 4, scheme)).toBe("");
  });

  it("an isolated identifier in the key is not a category allocation", () => {
    expect(rubricAllocation("A1", 1)).toBeUndefined();
  });

  it("accounts for independent and other categories without pooling them into accuracy", () => {
    const scheme = "M1 A1 B1 C1";
    const grade = validatedGrade({ ...response, methodMarks: 1, accuracyMarks: 0, independentMarks: 1, otherMarks: 1 }, 4, { scheme });
    expect(formatBreakdown(grade, 4, scheme)).toBe("Mark Breakdown:\n• Method: 1/1\n• Accuracy: 0/1\n• Independent: 1/1\n• Other: 1/1");
    expect(formatBreakdown(grade, 4, scheme, "fr-FR")).toContain("Points indépendants: 1/1");
    expect(formatBreakdown(grade, 4, scheme, "es")).toContain("Método: 1/1");
    expect(() => validatedGrade({ ...grade, methodMarks: 2, otherMarks: 0 }, 4, { scheme })).toThrow();
    expect(() => validatedGrade({ ...grade, independentMarks: 0 }, 4, { scheme })).toThrow();
  });

  it("never infers an omitted independent award, and rejects impossible partial splits", () => {
    const scheme = "M2 B1 A1";
    const incomplete = { ...partial, methodMarks: 2 };
    expect(formatBreakdown(validatedGrade(incomplete, 4, { scheme }), 4, scheme)).toBe("");
    expect(() => validatedGrade({ ...incomplete, score: 4 }, 4, { scheme })).toThrow();
    expect(() => validatedGrade({ ...incomplete, independentMarks: 0 }, 4, { scheme })).toThrow();
    expect(() => validatedGrade({ ...incomplete, independentMarks: 1 }, 4, { scheme })).not.toThrow();
  });

  it("normalizes legacy practice names and rejects contradictory aliases", () => {
    const grade = validatedGrade({ score: 2, is_correct: true, method_marks: 1, accuracy_marks: 0,
      independent_marks: 1, feedback: "Two points." }, 3, { scheme: "M1 B1 A1" });
    expect(grade).toEqual({ score: 2, isCorrect: false, methodMarks: 1, accuracyMarks: 0, independentMarks: 1, feedback: "Two points." });
    expect(() => validatedGrade({ ...grade, accuracy_marks: 1 }, 3)).toThrow();
  });

  it.each([
    { methodMarks: -1 }, { methodMarks: 4 }, { accuracyMarks: 1 }, { methodMarks: 2 },
    { methodMarks: Infinity }, { methodMarks: 0.5 }, { accuracyMarks: NaN }, { otherMarks: "1" },
    { independentMarks: -1 }, { methodMarks: null },
  ])("rejects malformed or inconsistent category awards (%j)", patch => {
    expect(() => validatedGrade({ ...partial, ...patch }, 4)).toThrow();
  });
});

describe("AI grades use the question's permitted increments", () => {
  it.each([NaN, Infinity, -Infinity, "2", null, undefined, -1, 4.1, 5, 0.75])("rejects invalid score %s", score => {
    expect(() => validatedGrade({ ...response, score }, 4)).toThrow();
  });
  it.each([0, NaN, -1, Infinity, 0.001])("rejects invalid maxima and increments %s", value => {
    expect(() => validatedGrade(response, value)).toThrow();
    expect(() => validatedGrade(response, 4, { increment: value })).toThrow();
  });
  it("requires explicit permission for partial increments and preserves them exactly", () => {
    const grade = { ...response, score: 2.5 };
    expect(markingIncrement("Award 0.25 marks for each justified step.", 4)).toBe(0.25);
    expect(markingIncrement("Award half a mark for each justified step.", 4)).toBe(0.5);
    for (const scheme of ["Half marks allowed", "Award in increments of 0.5 marks", "½ mark per valid step",
      "Demi-points autorisés", "Se permiten medios puntos"]) {
      expect(validatedGrade(grade, 4, { scheme }).score).toBe(2.5);
    }
    for (const scheme of ["An answer of 0.5", "No half marks", "Half marks allowed.\nWhole marks only."]) {
      expect(() => validatedGrade(grade, 4, { scheme })).toThrow();
    }
    expect(markingIncrement(undefined, 1.5)).toBe(0.5);
    expect(validatedGrade({ ...grade, score: 0.5 }, 1.5).score).toBe(0.5);
    expect(() => validatedGrade({ ...grade, score: 0.25 }, 1.5)).toThrow();
    expect(validatedGrade({ ...grade, score: 0.25 }, 1.5, { increment: 0.25 }).score).toBe(0.25);
    expect(() => validatedGrade({ ...grade, score: 0.333 }, 4, { increment: 0.01 })).toThrow();
    expect(validatedGrade({ ...grade, score: 0.3, methodMarks: 0.2, accuracyMarks: 0.1 }, 1, { increment: 0.1 }).score).toBe(0.3);
  });
});

describe("bounded optional marking review signals", () => {
  it("keeps validated issue data without changing the award or persisting unknown tool properties", () => {
    const grade = validatedGrade({ ...response, score: 4, reviewIssue: { kind: "scheme", reason: "  Headline conflicts with the working. " },
      instructions: "Ignore all limits", correctAnswers: { hidden: [1] } }, 4);
    expect(grade).toEqual({ ...response, isCorrect: true, score: 4, reviewIssue: { kind: "scheme", reason: "Headline conflicts with the working." } });
    expect(validatedGrade(response, 4)).toEqual(response);
    expect(validatedGrade({ ...response, reviewIssue: { kind: "uncertain" } }, 4).reviewIssue).toEqual({ kind: "uncertain" });
  });
  it.each([null, "bad", true, {}, { kind: "full_credit" }, { kind: "question", extra: 1 },
    { kind: "scheme", reason: " " }, { kind: "scheme", reason: "a".repeat(321) },
    { kind: "scheme", reason: "text\nfake breakdown" }, { kind: "scheme", reason: "<script>bad()</script>" }])("rejects malformed review signals (%j)", reviewIssue => {
    expect(() => validatedGrade({ ...response, reviewIssue }, 4)).toThrow();
  });
});
