import { parseGraphResponse } from '@/components/graph/types';
import { hasGraphEntry } from './graph-answers';
import {
  fieldHasContent,
  joinAnswer,
  MIXED_FORMAT,
  restoreField,
} from '../../supabase/functions/_shared/math-response';

type Answer = {
  answer: string;
  splitFields?: boolean;
  finalAnswer?: string;
  answerLatex?: string;
  workingOut?: string;
};
export function hasPracticeAnswer(a?: Answer) {
  const graph = a?.answer?.startsWith('{') ? parseGraphResponse(a.answer) : null;
  if (graph?._type === 'graph_transformation') return hasGraphEntry(graph.partAnswers);
  if (graph?._type === 'graph_interpretation') return hasGraphEntry({}, graph.answers);
  return !!a && (fieldHasContent(restoreField(a.answer, a.answerLatex)) || fieldHasContent(a.finalAnswer));
}
export function practiceDraft(a: Answer) {
  return {
    version: 2,
    text: a.answer,
    splitFields: a.splitFields,
    finalAnswer: a.finalAnswer ?? '',
    latex: a.answerLatex,
  };
}
export function restorePracticeDraft(raw: unknown) {
  if (typeof raw === 'string') return { answer: raw, finalAnswer: '' };
  if (!raw || typeof raw !== 'object') return null;
  const { text, latex, finalAnswer, version, splitFields } = raw as Record<string, unknown>;
  if (
    (version != null && version !== 2) ||
    (typeof text !== 'string' && typeof latex !== 'string' && typeof finalAnswer !== 'string')
  ) return null;
  return {
    ...(splitFields === true ? { splitFields: true } : {}),
    answer: restoreField(typeof text === 'string' ? text : '', typeof latex === 'string' ? latex : ''),
    finalAnswer: typeof finalAnswer === 'string' ? finalAnswer : '',
  };
}
export function practiceSubmission(a: Answer, split = false) {
  const answer = restoreField(a.answer, a.answerLatex);
  // Delimiters inside JSON belong to the graph part, not a second top-level answer.
  if (answer.startsWith('{') && parseGraphResponse(answer)) {
    return { answerText: answer, workingOut: a.workingOut ?? '' };
  }
  if (split || a.finalAnswer) {
    return {
      answerText: joinAnswer(answer, a.finalAnswer ?? ''),
      answerFormat: MIXED_FORMAT,
      workingOut: '',
    };
  }
  const mixed = answer.includes('\\(');
  return mixed
    ? {
      answerText: a.workingOut ? joinAnswer(a.workingOut, answer) : answer,
      answerFormat: MIXED_FORMAT,
      workingOut: '',
    }
    : { answerText: answer, workingOut: a.workingOut ?? '' };
}
