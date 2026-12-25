/**
 * A subject a student named themselves often carries its qualification, board
 * or tier ("Maths GCSE", "AQA Physics (Higher)"). Those words describe the
 * course, not the subject, so catalogue lookups also try the name without
 * them. The saved subject name itself is never rewritten.
 */
const DECORATION = /\b(aqa|pearson|edexcel|cambridge|ocr|wjec|eduqas|wales|gcse|igcse|a[-\s]?level|7402|9bi0|9bn0|h420|h422|ks4|j247|j257|1bi0|3400qs|unit\s*\d+|paper\s*\d+|higher|foundation|tier|hl|sl)\b/g;

export const subjectNameForms = (value?: string | null): string[] => {
  const base = (value ?? "").trim().toLowerCase();
  if (!base) return [];
  const stripped = base
    .replace(DECORATION, " ")
    .replace(/\(\s*(?:9\s*[–—-]\s*1)?\s*\)|\[\s*\]/g, " ")
    .replace(/[–—-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return stripped && stripped !== base ? [base, stripped] : [base];
};
