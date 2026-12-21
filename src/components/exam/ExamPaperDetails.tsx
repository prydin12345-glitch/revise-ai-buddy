import type { ReactNode } from "react";
import type { CoverChoices } from "@/lib/exam-cover-choices";

interface ExamPaperDetailsProps {
  totalQuestions: number;
  choices?: CoverChoices;
  timerEnabled: boolean;
  durationMinutes: number;
  includeMCQ: boolean;
  structureSentence?: string;
  editTiming?: ReactNode;
  editStructure?: ReactNode;
}

export function ExamPaperDetails({
  totalQuestions, choices, timerEnabled, durationMinutes, includeMCQ, structureSentence, editTiming, editStructure,
}: ExamPaperDetailsProps) {
  const layout = choices === "unverified" ? null : choices;
  const timeSentence = timerEnabled
    ? `You should spend about ${durationMinutes} minute${durationMinutes === 1 ? "" : "s"} on this paper.`
    : "There is no time limit on this paper — work at your own pace.";

  return (
    <>
      <div className="group relative mt-3 flex items-stretch rounded-md border border-border overflow-hidden text-sm divide-x divide-border">
        <div className="flex-1 px-3 sm:px-4 py-3">
          <p className="text-muted-foreground text-xs">{layout ? "Questions to answer" : "Questions"}</p>
          <p className="font-semibold mt-0.5">{layout ? `${layout.required} of ${layout.offered}` : choices ? "—" : totalQuestions || "—"}</p>
        </div>
        {layout && (
          <div className="flex-1 px-3 sm:px-4 py-3">
            <p className="text-muted-foreground text-xs">Total marks</p>
            <p className="font-semibold mt-0.5">{layout.marks}</p>
          </div>
        )}
        <div className="flex-1 px-3 sm:px-4 py-3">
          <p className="text-muted-foreground text-xs">Time allowed</p>
          <p className="font-semibold mt-0.5">{timerEnabled ? `${durationMinutes} min` : "None"}</p>
        </div>
        {editTiming}
      </div>
      <div className="group relative mt-5 sm:mt-6">
        <p className="text-[11px] font-bold uppercase tracking-wider text-foreground mb-2">Information for candidates</p>
        <ul className="space-y-1.5 text-sm text-foreground/90 leading-relaxed list-disc pl-5">
          {layout ? layout.sections.map(section => (
            <li key={section.id}>
              <strong>{section.title}</strong> — {section.instruction} ({section.marks} {section.marks === 1 ? "mark" : "marks"}).
            </li>
          )) : choices ? (
            <li>Check the question choices in the paper before you start.</li>
          ) : (
            <>
              <li>
                There {totalQuestions === 1 ? "is" : "are"} {totalQuestions || "—"} question{totalQuestions === 1 ? "" : "s"} in this paper{includeMCQ ? ", including a multiple-choice section" : ""}.
              </li>
              {structureSentence && <li>{structureSentence}</li>}
              <li>Answer all questions in the spaces provided.</li>
            </>
          )}
          <li>Show your working — answers without working may not gain full marks.</li>
          <li>{timeSentence}</li>
        </ul>
        {editStructure}
      </div>
    </>
  );
}
