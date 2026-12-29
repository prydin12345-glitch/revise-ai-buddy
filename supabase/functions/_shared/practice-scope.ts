import { foldSourceText } from "./source-text-match.ts";
import { unsupportedTemplateResource } from "./profile-template-plan-validator.ts";
import { singleChoiceKey } from "./single-choice-marking.ts";
import { isMcqType } from "./model-question-normalization.ts";

// The saved pool includes topics omitted from a sampled paper layout. Free
// text refines the request but cannot authorise new curriculum labels.
export function practiceScope(saved: readonly string[], requested: readonly string[]) {
  const canonical = new Map(saved.map((t) => [foldSourceText(t), t]));
  const chosen = new Set(requested.map(foldSourceText).filter((t) => canonical.has(t)));
  const labels = chosen.size ? saved.filter((t) => chosen.has(foldSourceText(t))) : [...saved];
  const focus = requested.filter((t) => !canonical.has(foldSourceText(t)));
  return {
    labels,
    focus,
    check(row: any) {
      if (unsupportedTemplateResource(row)) {
        throw Error("A reviewed course/asset adapter is required for this practice resource.");
      }
      const key = foldSourceText(String(row.subtopic ?? row.topic_tag ?? ""));
      const topic = canonical.get(key);
      if (!topic) throw Error("Practice part is outside the saved topic scope.");
      if (chosen.size && !chosen.has(key)) throw Error("Practice part is outside the selected quiz topics.");
      if (isMcqType(row.question_type)) {
        singleChoiceKey(row);
        if (Number(row.marks) !== 1) throw Error("Template MCQs need one mark and four choices.");
      }
      return topic;
    },
  };
}
