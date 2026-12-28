import { ExamRequestError, type ExamAccess } from "./exam-access.ts";
import { hundredths, markingIncrement } from "./marking-rubric.ts";
import { assessedWork, restoreField } from "./math-response.ts";
import { parseResponseEnvelope, responseCompleteness, type PrivateResponseKey, type ResponseDefinition } from "./response-contract.ts";
import { readBiologyEssay, hasBiologyEssayText } from "./biology-essay.ts";
import { formatBiologyEssayKey } from "./biology-essay-marking.ts";

export const canSelfMark = (access: ExamAccess) => access.isOwner || access.isManager || access.gradesReleased;

type Saved = { answer_text?: string; answer_latex?: string; answer_format?: string; table_answers?: unknown };
type Item = { id: string; marks: number; correct_answer?: string | null; options?: unknown; question_number: string };
type Policy = { id: string; marks: number; answerPresent: boolean; scoreIncrement: number };
type Contract = { definition: ResponseDefinition; key: PrivateResponseKey };

function filled(value: unknown, depth = 0): boolean {
  if (depth > 8 || value == null) return false;
  if (typeof value === "object") return Object.values(value).some(v => filled(v, depth + 1));
  return typeof value === "string" ? !!value.trim() : typeof value === "number" || value === true;
}

function present(q: Item, answer?: Saved, contract?: Contract) {
  if (!answer) return false;
  if (contract) {
    if (!answer.answer_text) return false;
    const response = parseResponseEnvelope(JSON.parse(answer.answer_text), contract.definition, q.id);
    return responseCompleteness(contract.definition, response) !== "empty";
  }
  if (filled(answer.table_answers)) return true;
  // An empty final field still has a trailing newline in the split-field format.
  const raw = restoreField(answer.answer_text, answer.answer_latex, answer.answer_format);
  const text = raw.trim();
  if (text.startsWith("drawing:")) return !!text.slice(8).trim();
  if (readBiologyEssay(q).essay) return hasBiologyEssayText(text);
  if (text.startsWith("{")) {
    try {
      const v = JSON.parse(text);
      if (v._type === "graph_plotting") return filled([v.points, v.drawnPaths, v.bestFitLine, v.segments]);
      if (v._type === "graph_transformation") return filled(v.partAnswers);
      if (v._type === "table_grid") return filled([v.answers, v.cells, v.inputs]);
      if (v._type === "graph_interpretation") return Object.values(v.answers ?? {}).some(x => x === false || filled(x));
      if (v._type === "bearings") return filled(v.bearing);
      if (Object.keys(v).every(k => /^blank_\d+$/.test(k))) return filled(v);
    } catch { /* A literal brace in prose is ordinary answer text. */ }
  }
  const work = assessedWork(raw);
  return !!(work.working || work.answer);
}

// Use the same saved increments on both sides of the score picker. A structured
// rubric may subdivide a whole question into fractional units.
export function selfPolicy(q: Item, answer?: Saved, contract?: Contract): Policy {
  let step = hundredths(markingIncrement(q.correct_answer, q.marks));
  for (const unit of contract?.key.units ?? []) {
    let unitStep = hundredths(markingIncrement(unit.rule.kind === "rubric" ? unit.rule.guidance : undefined, unit.marks));
    while (unitStep) [step, unitStep] = [unitStep, step % unitStep];
  }
  return {id:q.id, marks:q.marks, answerPresent:present(q, answer, contract), scoreIncrement:step / 100};
}

// Only called for an authorised, irreversibly submitted script.
export function selfCriteria(q: Item) {
  if (readBiologyEssay(q).essay) return formatBiologyEssayKey(q.correct_answer);
  const raw = String(q.correct_answer ?? "").trim();
  if (raw.startsWith("{")) {
    try {
      const key = JSON.parse(raw);
      const rows = key.answers ?? key.correctAnswers ?? key;
      return Object.entries(rows).map(([label, v]) => label + " — " +
        (Array.isArray(v) ? v.join(", ") : typeof v === "object" ? JSON.stringify(v) : String(v))).join("\n");
    } catch { /* Use the saved text. */ }
  }
  return raw;
}

export function validateSelfMarks(input: unknown, policies: Policy[], complete: boolean, language?: {marks:number; written:boolean}) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new ExamRequestError(400, "Provide your saved marks.");
  const allowed = new Map(policies.map(p => [p.id, p]));
  if (language) allowed.set("__language", {id:"__language", marks:language.marks, scoreIncrement:1, answerPresent:language.written});
  for (const [id, score] of Object.entries(input)) {
    const p = allowed.get(id);
    if (!p) throw new ExamRequestError(400, "Only eligible questions can be self-marked.");
    if (typeof score !== "number" || !Number.isFinite(score) || score < 0 || score > p.marks ||
        Math.round(score * 100) / 100 !== score || hundredths(score) % hundredths(p.scoreIncrement) ||
        (!p.answerPresent && score !== 0))
      throw new ExamRequestError(400, "Check the score range, allowed increments and unanswered questions.");
  }
  if (complete && Object.keys(input).length !== allowed.size)
    throw new ExamRequestError(400, "Award a score for each question before finishing.");
  return input as Record<string,number>;
}
