import type { SubjectGradeGoal } from "./subject-grade-goals";

export interface SubjectStudyHints {
  /** Level id understood by the profile builder, when the subject states one. */
  level?: "level2_gcse" | "level3_a_level";
  tier?: "foundation" | "higher";
}

/**
 * What a subject itself says about its level and tier: first its own name
 * ("Maths GCSE"), then the grade scale and tier chosen for its goal. These are
 * starting values for a new exam profile, ahead of the account-wide default;
 * a saved profile and anything the student picks in the builder still win.
 */
export function subjectStudyHints(
  name: string | null | undefined,
  goal?: SubjectGradeGoal | null,
): SubjectStudyHints {
  const text = name ?? "";
  const named: SubjectStudyHints["level"] =
    /\bGCSE\b/i.test(text) && !/\bIGCSE\b/i.test(text)
      ? "level2_gcse"
      : /\bA[\s\u2010-\u2015-]?levels?\b/i.test(text)
        ? "level3_a_level"
        : undefined;
  const scaled: SubjectStudyHints["level"] =
    goal?.scaleId === "gcse_9_1"
      ? "level2_gcse"
      : goal?.scaleId === "alevel_a_e"
        ? "level3_a_level"
        : undefined;
  const level = named ?? scaled;
  // Foundation and Higher belong to the GCSE scale; never carry one elsewhere.
  const tier =
    level === "level2_gcse"
      ? /\bhigher\b/i.test(text)
        ? "higher"
        : /\bfoundation\b/i.test(text)
          ? "foundation"
          : goal?.scaleId === "gcse_9_1" && (goal.tierId === "higher" || goal.tierId === "foundation")
            ? goal.tierId
            : undefined
      : undefined;
  return { ...(level ? { level } : {}), ...(tier ? { tier } : {}) };
}
