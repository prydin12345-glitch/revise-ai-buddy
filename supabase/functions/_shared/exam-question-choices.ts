import type { PaperPlan } from './paper-contract-types.ts';

interface StoredChoiceQuestion {
  id: string;
  question_number: string;
  root_question_number: string | number | null;
  marks: number;
}

export function choiceParentIds(value: unknown): value is string[] {
  return Array.isArray(value) && value.length <= 50 && new Set(value).size === value.length &&
    value.every(id => typeof id === 'string' && /^[1-9]\d?$/.test(id));
}

export function validChoiceRevision(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 2_147_483_647;
}

/** Bind every generated row to the server-authored alternative, including all its parts. */
export function choiceQuestionParents(plan: PaperPlan, questions: StoredChoiceQuestion[]): Map<string, string> {
  const byNumber = new Map(plan.parts.map(part => [part.questionNumber, part]));
  const parents = new Map<string, string>();
  for (const question of questions) {
    const part = byNumber.get(question.question_number);
    if (!part || parents.has(question.id) || String(question.root_question_number) !== part.parentId ||
        question.marks !== part.marks) throw new Error('Saved question choices do not match the exam layout.');
    byNumber.delete(question.question_number);
    parents.set(question.id, part.parentId);
  }
  if (byNumber.size) throw new Error('Some saved question choices are missing from the exam.');
  return parents;
}

/** The SQL marking claim owns the eligible IDs. Guard against missing or mismatched snapshots. */
export function eligibleChoiceQuestions(
  plan: PaperPlan,
  questions: StoredChoiceQuestion[],
  selectedQuestionIds: unknown,
  totalMarks: unknown,
): Set<string> {
  const parents = choiceQuestionParents(plan, questions);
  if (totalMarks !== plan.totalMarks || !Array.isArray(selectedQuestionIds) || selectedQuestionIds.length > parents.size ||
      new Set(selectedQuestionIds).size !== selectedQuestionIds.length ||
      selectedQuestionIds.some(id => !parents.has(id))) throw new Error('Question choices could not be locked for marking.');

  const eligible = new Set<string>(selectedQuestionIds);
  const selectedParents = new Set(selectedQuestionIds.map(id => parents.get(id)));
  const optionalParents = new Set(plan.choiceSections?.flatMap(section => section.parentIds));
  if (plan.choiceSections?.some(section => section.parentIds.filter(id => selectedParents.has(id)).length > section.answerCount) ||
      [...parents].some(([id, parent]) => eligible.has(id) !== (!optionalParents.has(parent) || selectedParents.has(parent))))
    throw new Error('Question choices could not be locked for marking.');
  return eligible;
}
