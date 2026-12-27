import { calculationIssue, type KeyIssue } from "./maths-key-integrity.ts";
import { markSchemeConsistencyIssues } from "./mark-scheme-consistency.ts";

// Generation blocks a defective draft. Marking an already published question
// surfaces the same evidence as an advisory without modifying marks or keys.
export function auditMarkingKey(questionText: string, scheme: unknown): KeyIssue | undefined {
  const issue = calculationIssue(questionText, scheme);
  if (issue) return issue;
  if (typeof scheme !== "string" || !scheme.trim() || scheme.length > 16000) return;
  const conflict = markSchemeConsistencyIssues(scheme)[0];
  if (conflict) return { kind: "scheme", reason: conflict.exact
    ? "The headline answer and the worked exact result disagree."
    : "A stated numerical result conflicts with the working or accepted range." };
}
