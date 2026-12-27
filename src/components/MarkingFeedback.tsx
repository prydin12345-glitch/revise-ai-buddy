import { reviewLine } from "../../supabase/functions/_shared/marking-warning";
export { hasMarkingWarning } from "../../supabase/functions/_shared/marking-warning";
import { AlertTriangle } from "lucide-react";
import { TextWithCode } from "@/components/CodeBlock";
import { MathRenderer } from "@/components/MathRenderer";

// Older exams derived category maxima from the points awarded. Recognise the
// exact generated suffix only. Preserve awards, verified new splits and prose.
const legacySplit = /(📊 (?:Mark Breakdown|Répartition des points|Desglose de puntos):\r?\n• (?:Method|Méthode|Método): \d+(?:\.\d+)?)\/\d+(?:\.\d+)?(\r?\n• (?:Accuracy|Exactitude|Precisión): \d+(?:\.\d+)?)\/\d+(?:\.\d+)?\s*$/u;

export function MarkingFeedback({ text, maths }: { text: string; maths?: boolean }) {
  const warning = reviewLine.exec(text);
  const body = text.slice(warning?.[0].length ?? 0)
    .replace(/<!--MARKING_DATA:.*?-->/g, "")
    .replace(legacySplit, "$1$2");
  return (
    <div className="min-w-0 flex-1 space-y-2 break-words">
      {warning && (
        <div role="note" className="flex items-start gap-2 rounded-md border border-warning/40 bg-warning/10 p-3 font-medium text-foreground">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
          <span>{warning[1]}</span>
        </div>
      )}
      {body && (maths ? <MathRenderer content={body} /> : <div className="whitespace-pre-wrap"><TextWithCode text={body} /></div>)}
    </div>
  );
}
