import { incompatibleBoard, getLevelsForBoard } from "./board-level-mapping";
import type {UserPreferences} from "@/hooks/useUserPreferences";

type StudyFields = { exam_board?: string | null; educational_tier?: string | null };
type Subject = StudyFields & {subject_name:string; subject_id?:string|null; id?:string};

/** Resolve on render, including after async subject loads and subject switches.
 * An explicit level override belongs to this form only. */
export function generationDefaults(
  subjects: readonly Subject[] = [], subject: string, preferences?: Partial<UserPreferences> | null,
  profile?: StudyFields | null, manualBoard?: string, manualLevel?: string,
) {
  const selected = subjects.find(s => subject && (s.subject_id===subject || s.id===subject ||
    s.subject_name.toLowerCase()===subject.toLowerCase()));
  const region = preferences?.curriculum_region;
  const compatible = (board?:string|null) => preferences && incompatibleBoard(board,region) ? null : board;
  const board = profile?.exam_board || compatible(selected?.exam_board) || compatible(manualBoard)
    || compatible(preferences?.preferred_exam_board) || "";
  const level = profile?.educational_tier || manualLevel || selected?.educational_tier
    || preferences?.preferred_educational_level || "";
  const levels = getLevelsForBoard(board);
  if (level && level !== "other" && !levels.some(option=>option.id===level)) {
    const known = getLevelsForBoard(null).find(option=>option.id===level);
    levels.push(known || {id:level,label:level});
  }
  return { board, level, levels };
}
