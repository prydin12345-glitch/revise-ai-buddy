import { auditMarkingKey } from "./marking-key-audit.ts";
import {
  formatBreakdown, markingIncrement, reviewIssueSchema, rubricAllocation,
  type ReviewIssue, type ValidatedGrade,
} from "./marking-result.ts";
import { sanitiseFeedback } from "./sanitise-feedback.ts";

/** Require one complete tool result. Some older gateway envelopes omit the
 * tool name or finish reason, but a conflicting value cannot be ignored. */
export function readMarkingCall(data: any, name: string): Record<string, any> {
  const choice = data?.choices?.[0];
  const calls = choice?.message?.tool_calls;
  const tool = calls?.[0]?.function;
  if (!Array.isArray(data?.choices) || data.choices.length !== 1 || choice?.message?.refusal ||
      (choice?.finish_reason !== undefined && !["stop", "tool_calls"].includes(choice.finish_reason)) ||
      !Array.isArray(calls) || calls.length !== 1 || typeof tool?.arguments !== "string" ||
      (tool.name !== undefined && tool.name !== name))
    throw Error("Incomplete marking response");
  let grade;
  try { grade = JSON.parse(tool.arguments); } catch { throw Error("Malformed marking response"); }
  if (!grade || typeof grade !== "object" || Array.isArray(grade)) throw Error("Invalid marking response");
  return grade;
}

export function markingGuidance(question: { question_text: string; question_latex?: string; correct_answer?: unknown; marks: number }) {
  const { marks, correct_answer: scheme } = question;
  const audit = auditMarkingKey([question.question_text, question.question_latex].filter(Boolean).join("\n"), scheme);
  const increment = markingIncrement(scheme, marks);
  const rubric = rubricAllocation(scheme, marks);
  return {
    audit, increment,
    instructions: [
      "Maximum " + marks + ". Award scores only in increments of " + increment + ".",
      audit && "Local consistency check, verify independently: " + audit.reason,
      rubric ? "Available marks by category (zero means unavailable): " + JSON.stringify(rubric) +
        ". If reporting category awards, include every applicable category, including zero awards. Their sum must equal the score."
        : "Omit category awards unless the rubric clearly supports the complete split. Never infer method and accuracy from the score.",
    ].filter(Boolean).join("\n"),
  };
}

export function markingFields(maximum: number, increment: number, practice = false) {
  const award = (description: string) => ({
    type: increment === 1 ? "integer" : "number", minimum: 0, maximum, multipleOf: increment, description,
  });
  return {
    score: award("Total marks earned"),
    feedback: { type: "string", description: "Brief explanation of the awarded marks" },
    [practice ? "is_correct" : "isCorrect"]: { type: "boolean", description: "True for full credit" },
    [practice ? "method_marks" : "methodMarks"]: award("Method marks earned, if applicable"),
    [practice ? "accuracy_marks" : "accuracyMarks"]: award("Accuracy marks earned, if applicable"),
    [practice ? "independent_marks" : "independentMarks"]: award("Independent B marks earned, if applicable"),
    [practice ? "other_marks" : "otherMarks"]: award("Remaining distinct rubric awards, if applicable"),
    reviewIssue: reviewIssueSchema,
  };
}

// The existing grade transaction stores feedback and applies the same release
// policy to it as to the score. Only validated server output can add a banner.
const warnings = {
  en: { question: "Review advised. The question may be defective.", scheme: "Review advised. The mark scheme may be inconsistent.", uncertain: "Review advised. The assessment is uncertain." },
  fr: { question: "À vérifier. La question semble incorrecte.", scheme: "À vérifier. Le corrigé semble incohérent.", uncertain: "À vérifier. La note est incertaine." },
  es: { question: "Revisar. Puede haber un error en la pregunta.", scheme: "Revisar. El solucionario puede contener un error.", uncertain: "Revisar. La evaluación es incierta." },
};

export function markedFeedback(grade: ValidatedGrade, marks: number, scheme?: unknown, language?: string, audit?: ReviewIssue): string {
  const text = sanitiseFeedback(grade.feedback).trim();
  if (!text || /⚠\s*\[Examly\]|<!--MARKING_DATA:/i.test(text)) throw Error("Invalid marking feedback");
  const issue = grade.reviewIssue ?? audit;
  const locale = language?.split("-")[0];
  const lang = locale === "fr" || locale === "es" ? locale : "en";
  const reason = grade.reviewIssue?.reason || (lang === "en" ? audit?.reason : "");
  const detail = sanitiseFeedback(reason).replace(/\s+/g, " ").trim();
  if (/⚠\s*\[Examly\]|<!--MARKING_DATA:/i.test(detail)) throw Error("Invalid review reason");
  const warning = issue ? ["⚠ [Examly]", warnings[lang][issue.kind], detail].filter(Boolean).join(" ") : "";
  return [warning, text, formatBreakdown(grade, marks, scheme, language)].filter(Boolean).join("\n\n");
}
