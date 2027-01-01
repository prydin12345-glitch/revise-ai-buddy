import { launchPapers, papersFor } from "../../supabase/functions/_shared/launch-assessments";
import { EXAM_BOARD_OPTIONS } from "./board-scrubber";

export const launchLevels = [{ id: "level2_gcse", label: "GCSE" }, { id: "level3_a_level", label: "A-level" }];
export function launchBoards(subject?: string, level?: string) {
  const papers = subject === undefined ? launchPapers : papersFor(subject);
  return EXAM_BOARD_OPTIONS.filter((board) =>
    papers.some(({ identity: i }) =>
      (!level ||
        (launchLevels.find((l) => l.id === level)?.label ?? level).toLowerCase() ===
          i.qualification.toLowerCase()) &&
      i.organisation.replace(/ Wales$/, "") === board.name
    )
  );
}

type Settings = { educational_tier?: string | null; exam_board?: string | null };
export function ukQuizDefaults(
  subjects: readonly (Settings & { subject_name: string })[],
  subject: string,
  preferences: { preferred_educational_level?: string | null } | null | undefined,
  profile: Settings | null | undefined,
  manual: string,
) {
  const saved = subjects?.find((s) => s.subject_name === subject);
  const requested = profile?.educational_tier || manual || saved?.educational_tier ||
    preferences?.preferred_educational_level;
  const level = profile?.educational_tier === "level2"
    ? "level2_gcse"
    : profile?.educational_tier === "level3"
    ? "level3_a_level"
    : launchLevels.find((l) => l.id === requested || l.label.toLowerCase() === requested?.toLowerCase())?.id;
  return { level: level ?? "", board: profile?.exam_board ?? "", levels: launchLevels };
}
