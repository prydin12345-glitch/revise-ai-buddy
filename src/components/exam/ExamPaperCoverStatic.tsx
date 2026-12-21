// Static, read-only "front cover" of an Examly practice paper.
// Used by the new ExamCover page (no editing affordances).

import type { CoverChoices } from "@/lib/exam-cover-choices";
import { ExamPaperDetails } from "@/components/exam/ExamPaperDetails";

interface ExamPaperCoverStaticProps {
  examName: string;
  subjectId: string;
  subjectColor: string;
  boardLabel: string;
  levelLabel: string;
  totalQuestions: number;
  choices?: CoverChoices;
  timerEnabled: boolean;
  durationMinutes: number;
  topics: string[];
  includeMCQ?: boolean;
  notes?: string;
}

export function ExamPaperCoverStatic({
  examName,
  subjectId,
  subjectColor,
  boardLabel,
  levelLabel,
  totalQuestions, choices,
  timerEnabled,
  durationMinutes,
  topics,
  includeMCQ = false,
  notes = "",
}: ExamPaperCoverStaticProps) {
  const hasBoard = boardLabel && boardLabel !== "Generic style";

  return (
    <div
      className="relative rounded-sm border border-border bg-card shadow-[0_18px_50px_-20px_rgba(0,0,0,0.35)] flex flex-col w-full"
      style={{ aspectRatio: "1 / 1.414" }}
    >
      <div
        className="absolute left-0 top-0 bottom-0 w-1.5 rounded-l-sm"
        style={{ backgroundColor: subjectColor }}
      />

      <div className="px-6 sm:px-9 py-7 sm:py-8 flex-1 flex flex-col overflow-y-auto">
        {/* Masthead */}
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <span
              className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[13px] font-bold text-white"
              style={{ backgroundColor: subjectColor }}
            >
              E
            </span>
            <span className="text-sm font-bold tracking-tight">Examly</span>
          </div>
          <p className="text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
            Practice paper
          </p>
        </div>

        {/* Title block */}
        <div className="mt-5 rounded-md border-2 border-foreground/80 p-4 sm:p-5">
          <p className="text-xs font-semibold text-muted-foreground">
            {hasBoard ? `Modelled on the ${boardLabel} style` : "Generic exam style"}
            {levelLabel && levelLabel !== "Not set" ? ` · ${levelLabel}` : ""}
          </p>
          <h2 className="font-serif text-2xl sm:text-4xl font-bold tracking-tight leading-none mt-2">
            {examName || "Untitled exam"}
          </h2>
          <p className="font-serif text-base sm:text-lg text-foreground/80 mt-1.5">
            {subjectId || "Subject"}
          </p>

        </div>

        <ExamPaperDetails
          totalQuestions={totalQuestions} choices={choices} includeMCQ={includeMCQ}
          timerEnabled={timerEnabled} durationMinutes={durationMinutes}
        />

        {/* Topics — up to 5, stacked vertically */}
        {topics.length > 0 && (() => {
          const MAX_TOPICS = 5;
          const visible = topics.slice(0, MAX_TOPICS);
          const hidden = Math.max(0, topics.length - MAX_TOPICS);
          return (
            <div className="mt-5">
              <p className="text-[11px] font-bold uppercase tracking-wider text-foreground mb-2">
                Topics covered
              </p>
              <ul className="space-y-1 text-sm text-foreground/90 leading-relaxed list-disc pl-5">
                {visible.map((t, i) => {
                  const isLast = i === visible.length - 1;
                  return (
                    <li key={`${t}-${i}`}>
                      {t}{isLast && hidden > 0 ? ` +${hidden} more` : ""}
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })()}


        {/* Notes */}
        {notes.trim() && (
          <div
            className="border-l-2 pl-4 py-1 mt-5"
            style={{ borderColor: subjectColor + "66" }}
          >
            <p className="text-[11px] font-bold uppercase tracking-wider text-foreground mb-1">
              Your instructions
            </p>
            <p className="font-serif text-sm text-foreground/80 italic leading-relaxed">
              "{notes.trim()}"
            </p>
          </div>
        )}

        <p className="mt-auto text-center text-[10px] uppercase tracking-[0.2em] text-muted-foreground pt-8">
          Do not begin until you are ready
        </p>
      </div>
    </div>
  );
}
