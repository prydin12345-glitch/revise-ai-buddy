// Scoring increments and category limits come from the saved task, never the
// student's response, the model's proposed score or its proposed maxima.
export const categories = ["methodMarks", "accuracyMarks", "independentMarks", "otherMarks"] as const;
export type MarkCategory = typeof categories[number];
export type Allocation = Record<MarkCategory, number>;

// Both ordinary grade stores have two decimal places. Compare in hundredths to
// avoid rounding a model response into a permitted score on write.
export function hundredths(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 999.99 ||
      Math.round(value * 100) / 100 !== value) throw Error("Invalid marking response");
  return Math.round(value * 100);
}

/** A fractional maximum in a structured rubric permits its own subdivision,
 * e.g. half marks for a 1.5-mark unit. Integer tasks default to whole marks. */
export function markingIncrement(scheme?: unknown, marks = 1): number {
  const max = hundredths(marks);
  if (!max) throw Error("Invalid marking maximum");
  if (typeof scheme === "string") {
    const text = scheme.toLowerCase().replace(/½/g, "0.5").replace(/¼/g, "0.25").replace(/0,(\d)/g, "0.$1")
      .replace(/\bhalf a mark\b/g, "0.5 mark");
    const steps = new Set<number>();
    if (/\b(?:whole marks only|only whole marks|no half[ -]marks?|half[ -]marks? (?:are )?not (?:permitted|allowed))\b/.test(text)) return 1;
    for (const line of text.split(/[\n;]/)) {
      if (/\b(?:never|not|no|only whole|whole marks only|do not)\b/.test(line)) continue;
      const step = line.match(/\b(?:increments?|steps?) of (0\.\d{1,2}|1) (?:marks?|points?)\b/) ??
        line.match(/\b(0\.\d{1,2}|1)[ -](?:marks?|points?)[ -](?:increments?|steps?|each|per|par)\b/) ??
        line.match(/\b(?:award|allow|credit|accorder|attribuer|otorgar) (0\.\d{1,2}) (?:marks?|points?|puntos?)\b/);
      if (step) steps.add(hundredths(Number(step[1])));
      if (/\b(?:half[ -]marks? (?:are )?(?:allowed|permitted|available|each|per)|(?:award|allow|accept|in) half[ -]marks?|demi[ -]points? autorisés?|se permiten medios puntos)\b/u.test(line))
        steps.add(50);
    }
    if (steps.size === 1) {
      const [step] = steps;
      if (step > 0 && max % step === 0) return step / 100;
    }
  }
  let a = max, b = 100;
  while (b) [a, b] = [b, a % b];
  return a / 100;
}

const allocationTag = /\b([A-Z])([1-9]\d?)\b/g;
const alternative = /\b(?:or|either|otherwise|alternative(?:ly)?|instead|method\s*\d+|route\s*\d+|option\s*\d+|up to|any (?:one|two|three|\d+)|maximum of|capped|cap at|ou|soit|alternativa|m[ée]thode\s*\d+)\b/i;
const summary = /^(?:(?:[A-Z][1-9]\d?|\[[A-Z][1-9]\d?\]|\([A-Z][1-9]\d?\))[\s,+]*)+$/;

/** Only a complete, unambiguous allocation is a denominator. In prose require
 * a mark label in a rubric position (e.g. "M1: ...", "[A1]"), not a random
 * cell reference or a named quantity in a worked solution. Never pool routes. */
export function rubricAllocation(scheme: unknown, marks: number): Allocation | undefined {
  if (typeof scheme !== "string" || !scheme.trim() || alternative.test(scheme)) return;
  const result: Allocation = { methodMarks: 0, accuracyMarks: 0, independentMarks: 0, otherMarks: 0 };
  let total = 0, tags = 0;
  for (const line of scheme.split(/[\n;]/)) {
    const allocation = summary.test(line.trim().replace(/^(?:mark(?:ing)? scheme|mark breakdown|allocation|marks?)\s*:\s*/i, ""));
    for (const match of line.matchAll(allocationTag)) {
      const before = line.slice(0, match.index).trimEnd();
      const after = line.slice(match.index! + match[0].length);
      const bracketed = (before.endsWith("[") && after.startsWith("]")) ||
        (before.endsWith("(") && after.startsWith(")"));
      const labelled = /^(?:\s*[-•*])?\s*$/.test(before) && /^\s*(?:[:–—-]|for\b)/i.test(after);
      if (!allocation && !bracketed && !labelled) return;
      tags++;
      const category = match[1] === "M" ? "methodMarks" : match[1] === "A" ? "accuracyMarks"
        : match[1] === "B" ? "independentMarks" : "otherMarks";
      const value = Number(match[2]);
      result[category] += value;
      total += value;
      if (total > marks) return;
    }
  }
  // A lone answer like "A1" could simply identify a spreadsheet cell.
  if (tags === 1 && /^[A-Z][1-9]\d?$/.test(scheme.trim())) return;
  if (total !== marks || !(result.methodMarks || result.accuracyMarks || result.independentMarks)) return;
  return result;
}
