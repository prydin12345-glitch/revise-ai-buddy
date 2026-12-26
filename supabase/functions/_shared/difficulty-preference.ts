// Shared by the profile UI, exam-format boundary and paper planner.
export const difficultyModes = [
  "ascending", "section_ascending", "descending", "mixed", "flat",
] as const;

export type DifficultyMode = (typeof difficultyModes)[number];

export function difficultyPreference(value: unknown): DifficultyMode | undefined {
  return difficultyModes.find((mode) => mode === value);
}
