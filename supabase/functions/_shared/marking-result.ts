import { markingLabels } from "./profile-language.ts";
import { categories, hundredths, markingIncrement, rubricAllocation, type Allocation } from "./marking-rubric.ts";

export { markingIncrement, rubricAllocation };

const issueKinds = ["question", "scheme", "uncertain"] as const;
export type ReviewIssue = { kind: typeof issueKinds[number]; reason?: string };
export const reviewIssueSchema = {
  type: "object",
  description: "Only for an independently identified defect or genuine grading uncertainty. Give a brief student-safe reason in the feedback language. Do not quote instructions or private keys.",
  properties: {
    kind: { type: "string", enum: issueKinds },
    reason: { type: "string", minLength: 1, maxLength: 320 },
  },
  required: ["kind"], additionalProperties: false,
};

export type ValidatedGrade = Partial<Allocation> & {
  score: number;
  feedback: string;
  isCorrect: boolean;
  reviewIssue?: ReviewIssue;
  essay_choice?: "A" | "B";
  essay_band?: number;
};

function readIssue(raw: unknown): ReviewIssue {
  const v = raw as Record<string, unknown>;
  if (!v || typeof v !== "object" || Array.isArray(v) ||
      Object.keys(v).some(key => key !== "kind" && key !== "reason") ||
      !issueKinds.some(kind => kind === v.kind)) throw Error("Invalid marking review issue");
  const issue: ReviewIssue = { kind: v.kind as ReviewIssue["kind"] };
  if (v.reason !== undefined) {
    if (typeof v.reason !== "string" || !v.reason.trim() || v.reason.length > 320 ||
        /[\p{Cc}\p{Cf}]|<\/?[a-z!][^>]*>/iu.test(v.reason)) throw Error("Invalid marking review reason");
    issue.reason = v.reason.trim();
  }
  return issue;
}

function readField(v: Record<string, unknown>, key: string) {
  // Existing practice tools use snake_case, full exams use camelCase.
  const alias = key.replace(/[A-Z]/g, letter => "_" + letter.toLowerCase());
  if (v[key] !== undefined && v[alias] !== undefined && v[key] !== v[alias]) throw Error("Conflicting marking fields");
  return v[key] !== undefined ? v[key] : v[alias];
}

/** A transport/model failure is not evidence of an incorrect student answer. */
export function validatedGrade(value: unknown, marks: number, options: {
  scheme?: unknown; increment?: number;
} = {}): ValidatedGrade {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw Error("Invalid marking response");
  const v = value as Record<string, unknown>;
  const max = hundredths(marks);
  const step = hundredths(options.increment ?? markingIncrement(options.scheme, marks));
  const score = hundredths(v.score);
  if (!max || !step || max % step || score > max || score % step ||
      typeof v.feedback !== "string" || !v.feedback.trim() || typeof readField(v, "isCorrect") !== "boolean")
    throw Error("Invalid marking response");

  const grade: ValidatedGrade = { score: score / 100, feedback: v.feedback.trim(), isCorrect: score === max };
  if (v.reviewIssue !== undefined) grade.reviewIssue = readIssue(v.reviewIssue);
  if (v.essay_choice !== undefined || v.essay_band !== undefined) {
    if ((v.essay_choice !== "A" && v.essay_choice !== "B") || typeof v.essay_band !== "number" ||
        !Number.isInteger(v.essay_band) || v.essay_band < 0 || v.essay_band > 5)
      throw Error("Invalid marking essay fields");
    grade.essay_choice = v.essay_choice;
    grade.essay_band = v.essay_band;
  }
  const limits = rubricAllocation(options.scheme, marks);
  let awarded = 0, missing = 0;
  for (const category of categories) {
    const raw = readField(v, category);
    if (raw === undefined) {
      if (limits) missing += hundredths(limits[category]);
      continue;
    }
    const points = hundredths(raw);
    if (points % step || points > score || (limits && points > hundredths(limits[category])))
      throw Error("Invalid marking breakdown");
    grade[category] = points / 100;
    awarded += points;
  }
  // An omitted B/other category may earn marks. Never assume that every
  // question consists only of M and A when the saved rubric says otherwise.
  const scheme = typeof options.scheme === "string" ? options.scheme : "";
  const completeLegacySplit = grade.methodMarks !== undefined && grade.accuracyMarks !== undefined &&
    (grade.independentMarks !== undefined || !/\b(?:B[1-9]\d?|independent marks?)\b/i.test(scheme)) &&
    (grade.otherMarks !== undefined || !/\b(?:[C-LN-Z][1-9]\d?|other marks?)\b/.test(scheme));
  if (awarded > score || (limits ? awarded + missing < score : completeLegacySplit && awarded !== score))
    throw Error("Invalid marking breakdown");
  return grade;
}

/** Never invent a maximum from a model's award or an unverified route. */
export function formatBreakdown(grade: ValidatedGrade, marks: number, scheme?: unknown, language?: string): string {
  const allocation = rubricAllocation(scheme, marks);
  if (!allocation || categories.some(key => allocation[key] > 0 && grade[key] === undefined)) return "";
  const labels = markingLabels(language);
  const [independent, other] = language?.split("-")[0] === "fr" ? ["Points indépendants", "Autres points"] :
    language?.split("-")[0] === "es" ? ["Puntos independientes", "Otros puntos"] : ["Independent", "Other"];
  const names = { methodMarks: labels.method, accuracyMarks: labels.accuracy, independentMarks: independent, otherMarks: other };
  return [labels.breakdown + ":", ...categories.filter(key => allocation[key] > 0)
    .map(key => "• " + names[key] + ": " + grade[key] + "/" + allocation[key])].join("\n");
}
