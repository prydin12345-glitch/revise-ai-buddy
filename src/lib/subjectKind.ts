/**
 * Quantitative subjects get the Working/Final-answer split and the maths
 * keypad. Everything else (English, History, RS, Geography prose, etc.)
 * gets a single, unified writing workspace — a 5-mark English question is
 * one continuous piece of writing, not "working" plus a one-line answer.
 */
export const isQuantitativeSubject = (s?: string | null): boolean =>
  /math|physic|chemist|engineer|electric|electronic|comput(er|ing)|statist|account|econom/i.test(s || "");

export function supportsMathsInput(subject: string | null | undefined, question: {
  has_math?: boolean; question_type?: string; question_latex?: string;
}) {
  return isQuantitativeSubject(subject) || !!question.has_math || !!question.question_latex ||
    question.question_type === 'calculation' || question.question_type === 'numerical';
}

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
function readableName(value: unknown): string | undefined {
  if (typeof value !== "string") return;
  const name = value.trim();
  return name && !uuid.test(name) ? name : undefined;
}

/** Practice sets historically stored the display name in subject_id.
 * Prefer the saved identity and only query the catalogue for an unresolved UUID. */
export async function resolvePracticeSubjectName(
  set: { subject_id: string; subject_name?: unknown; subject?: unknown; generation_context?: unknown },
  lookup: (id: string) => Promise<string | null | undefined>,
): Promise<string> {
  const context = set.generation_context;
  const name = readableName(set.subject_name) ?? readableName(set.subject) ?? readableName(set.subject_id);
  if (name) return name;
  if (context && typeof context === "object" && "subject_name" in context) {
    const saved = readableName(context.subject_name);
    if (saved) return saved;
  }
  const id = set.subject_id?.trim();
  if (!id || !uuid.test(id)) return "";
  try {
    return readableName(await lookup(id)) ?? "";
  } catch {
    // A missing or offline catalogue must not block sitting a saved quiz.
    return "";
  }
}
