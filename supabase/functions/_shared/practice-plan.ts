type Difficulty = "easy" | "medium" | "hard";
const levels: Difficulty[] = ["easy", "medium", "hard"];
export function practicePlan(set: {
  question_count: number;
  question_format?: string;
  mcq_count?: number | null;
  difficulty_mode?: string | null;
  difficulty_level?: string | null;
}) {
  const count = set.question_count;
  if (!Number.isSafeInteger(count) || count < 1 || count > 30) {
    throw Error("Invalid practice question count.");
  }
  const format = set.question_format || "written_only";
  if (!["written_only", "mixed", "mcq_only"].includes(format)) throw Error("Unknown practice format.");
  const mcq = format === "mcq_only"
    ? count
    : format === "written_only"
    ? 0
    : set.mcq_count ?? Math.floor(count / 2);
  if (!Number.isSafeInteger(mcq) || (format === "mixed" && (mcq < 1 || mcq >= count))) {
    throw Error("Choose at least one written and one multiple-choice question for a mixed quiz.");
  }
  const level = (set.difficulty_level || "medium").trim().toLowerCase() as Difficulty;
  // Older sets used "mixed" in the level column and had no progression policy.
  const mode = set.difficulty_mode || (level === ("mixed" as string) ? "legacy" : "fixed");
  if (
    set.difficulty_mode === "legacy" || !["fixed", "increasing", "mixed", "legacy"].includes(mode) ||
    (mode === "fixed" && !levels.includes(level))
  ) {
    throw Error("Unknown practice difficulty.");
  }
  const slots = Array.from({ length: count }, (_, i) => {
    const difficulty = mode === "legacy"
      ? undefined
      : mode === "fixed"
      ? level
      : count === 1
      ? "medium"
      : mode === "increasing"
      ? levels[Math.round(i * 2 / (count - 1))]
      : (["medium", "easy", "hard"] as const)[i % 3];
    return { number: String(i + 1), format: i < mcq ? "mcq" : "written", difficulty };
  });
  return { count, mcq, written: count - mcq, format, mode, slots };
}

export function practiceMedia(topics: readonly string[], notes = "") {
  const text = [...topics, notes].join(" ");
  return {
    include_graphs:
      /\b(?:graphs?|graphing|curves?|plot(?:ting)?|sketch\w*|coordinates?|transformations?|functions?|gradients?|intercepts?|tangents?|parabolas?|charts?|scatter|histograms?|axes|quadratics?|asymptotes?|graphiques?|courbes?|tracer|gr[aá]fic[oa]s?|funciones?|coordenadas?)\b|\bf\(x\)|\by\s*=/iu
        .test(text),
    include_tables:
      /\b(?:tables?|data|datasets?|statistics|tabulate|frequenc(?:y|ies)|measurements|results|tableaux?|données|tablas?|datos|estadística)\b/iu
        .test(text),
  };
}
