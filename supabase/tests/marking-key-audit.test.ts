// @vitest-environment node
import { describe, expect, it } from "vitest";
import { auditMarkingKey } from "../functions/_shared/marking-key-audit";

// Synthetic replays of the reported contradictions. These checks receive no
// student input and cannot award marks or modify a stored answer.
describe("advisory marking audit", () => {
  it("checks the Q13 expansion and the impossibility of the asserted integer roots", () => {
    const issue = auditMarkingKey("Is the claim correct? Show your working.",
      "M1 n(n−1)=120.\nM1 n² − n − 120 = 0.\nA1 Factorise to get (n−15)(n+8)=0, giving n=15.");
    expect(issue).toMatchObject({ kind: "scheme", reason: expect.stringMatching(/discriminant.*integer roots/) });
  });

  it("also verifies consecutive products and LaTeX implication notation", () => {
    const issue = auditMarkingKey("", "x(x-1)=72\\Rightarrow (x - 12)(x + 6) = 0");
    expect(issue?.kind).toBe("scheme");
  });

  it("separates a wrong factorisation from whether integer roots exist", () => {
    const issue = auditMarkingKey("", "k^2 − 6k + 8 = 0 hence (k−1)(k−8)=0.");
    expect(issue?.kind).toBe("scheme");
    expect(issue?.reason).not.toContain("integer roots");
  });

  it.each([
    "310 pi\nWorking: Total = 90π + 24π√73.",
    "Answer: $310\\pi$\nA1 for final answer $90\\pi + 24\\pi\\sqrt{73}$",
    "2 - 2*sqrt(2)\nWorking: A1 for final simplified form 14/17 - (26/17)√2 (or correct values of p and q).",
    "310\\pi\\text{cm}^2\nTotal surface area = (90π + 24π√73) cm².",
    "Result: 4π\nTotal = 2π + 3π",
    "Answer: 7√3\nFinal answer: 4√3",
  ])("flags a contradictory exact total in Q15, Q17 and other schemes", scheme => {
    expect(auditMarkingKey("", scheme)?.kind).toBe("scheme");
  });

  it.each([
    "Express 14/(3√2−1) − 4√2 in the form p + q√2, where p and q are integers.",
    "Write $\\frac{14}{3\\sqrt{2}-1}-4\\sqrt{2}$ as $p+q\\sqrt{2}$ where p and q are integers.",
    "Rewrite (2+5√3)/3 in the form a−b√3 with a and b integers.",
  ])("checks an impossible integer requirement directly from the question", task => {
    expect(auditMarkingKey(task, "")).toMatchObject({ kind: "question" });
  });

  it("reuses named quantity consistency checks without echoing labels or answer values", () => {
    const issue = auditMarkingKey("", "PrivateTag = 1.72e27 kg.\nWorking:\nPrivateTag = 1.90e27 kg.");
    expect(issue?.kind).toBe("scheme");
    expect(issue?.reason).not.toMatch(/PrivateTag|1\.72|1\.90/);
  });

  it.each([
    "x(x−7) = 120, implying (x - 15)(x + 8) = 0.",
    "x² - 7x - 120 = 0, hence (x - 15)(x + 8) = 0.",
    "x² - 7x - 120 = 0, hence (x + 8)(x - 15) = 0.",
    "n² - n - 120 = 0. Reject the incorrect factors (n-15)(n+8)=0.",
    "n² - n - 120 = 0. Another example gives (n-15)(n+8)=0.",
    "2n² - n - 120 = 0 factors as (n-15)(n+8)=0.",
    "n² - n - 120 = 0. (x-15)(x+8)=0.",
    "π(90 + 24√73)\nTotal = 90π + 24π√73.",
    "(14 - 26√2)/17\nFinal answer = 14/17 - (26/17)*sqrt(2)",
    "2π\nAlternative example: Total = 8π.",
    "5π\nM1 for total = 10π\nA1 for final answer 5π.",
    "4π\nFinal answer = 16π/0",
    "4π\nFinal answer = 6π cm",
    "4π cm²\nTotal = 6π m²",
    "4π\nWorking: If total = 6π",
    "Length = 3 + 2\nWorking: Length = 5",
    "-n² - 7n - 120 = 0, hence (n + 8)(n - 15) = 0.",
    "2 n² - n - 120 = 0 factors as (n-15)(n+8)=0.",
    "4π\nFinal answer = 2π + process.exit()",
    "4π\nFinal answer = " + "9".repeat(500) + "π",
    "5√3\nTotal = √75",
    "Sustained evaluation of different views.",
    "Q(x) = 2x\nWorking: Substitute a value.",
    null, {}, 123,
  ])("does not flag equivalent, ambiguous or unsupported schemes", scheme => {
    expect(auditMarkingKey("", scheme)).toBeUndefined();
  });

  it.each([
    "Write 17/(3√2-1)-4√2 in the form p+q√2 where p and q are integers.",
    "Write 14/(3√2-1)-4√2 in the form p+q√2 where p and q are rational numbers.",
    "Decide whether it is possible to write 14/(3√2-1)-4√2 in the form p+q√2 where p and q are integers.",
    "Express 14/(3√2-1)-4√2 in the form p+q√3 where p and q are integers.",
    "Express 1/(√2-√2) in the form p+q√2 where p and q are integers.",
  ])("declines unsupported tasks, valid requirements and deliberate impossibility proofs", task => {
    expect(auditMarkingKey(task, null)).toBeUndefined();
  });
});
