/** What the marked paper shows. Pure functions over data the page already loads. */
import { scrubOptionText } from '@/components/quiz/types';
import { isTickXTable } from '@/components/exam/TableGridQuestion';
import type { LanguageResult } from '@/components/exams/PaperLanguageResult';
import { releasedMcqKeyIndex } from '@/lib/mcq-review-key';
import type { ResponseQuestionView } from '@/lib/response-view';

export interface Question extends ResponseQuestionView {
  id: string;
  question_number: string;
  question_type: string;
  question_text: string;
  marks: number;
  countsTowardsResult?: boolean;
  options?: { text: string }[] | string[];
  figure_urls?: string[];
  correct_answer?: string;
  has_math?: boolean;
  question_latex?: string;
  rationale?: string;
  topic_tag?: string;
}

export interface Answer {
  question_id: string;
  answer_text: string;
  answer_latex?: string | null;
  answer_format?: string | null;
  score: number;
  feedback: string;
  is_correct: boolean;
  /** Set by the student while sitting the exam. */ is_flagged?: boolean | null;
  table_answers?: Record<string, any>;
  markingData?: any;
  /** Marks for each mark scheme point. Present only for validated, released allocations. */ mark_points?: unknown;
}

export interface Submission {
  marking_method?: 'pending' | 'ai' | 'self' | null;
  marking_started_at?: string;
  marking_error?: string | null;
  language_result?: LanguageResult;
  submitted_at: string;
  total_score: number;
  total_marks: number;
  time_taken_seconds: number;
  status?: string;
}

// ── Helper: check if student selected this option ──────────────────────────
export function didStudentSelect(answerText: string | undefined, optIndex: number, optText: string): boolean {
  if (!answerText) return false;
  const trimmed = answerText.trim();
  const label = getOptionLabel(optIndex);
  // Match by letter
  if (trimmed.toUpperCase() === label) return true;
  // Match by scrubbed text
  if (scrubOptionText(trimmed) === scrubOptionText(optText)) return true;
  return false;
}

// ── Helper: check if this option is the correct answer ─────────────────────
export function isOptionCorrect(correctAnswer: string | undefined, optIndex: number, options: unknown): boolean {
  return releasedMcqKeyIndex(correctAnswer, options) === optIndex;
}

export function getOptionLabel(index: number): string {
  return String.fromCharCode(65 + index);
}

export const isChoiceQuestion = (question: Question) => question.question_type === 'mcq' || (Array.isArray(question.options) && question.options.length > 0);

export type ReviewStatus = 'correct' | 'partial' | 'lost';
export function questionStatus(answer: Answer | undefined, marks: number): ReviewStatus {
  if (!answer) return 'lost';
  if (answer.score >= marks) return 'correct';
  if (answer.score === 0) return 'lost';
  return 'partial';
}

export type ReviewFilter = 'all' | 'lost' | 'full' | 'flagged';
export const REVIEW_FILTERS: Record<ReviewFilter, string> = { all: 'All questions', lost: 'Lost marks', full: 'Full marks', flagged: 'Flagged' };

/** One question or part, as the summary and the page both see it. */
export interface ReviewItem {
  question: Question;
  answer?: Answer;
  /** "2(b)" */ label: string;
  /** "2", shared by every part of question 2. */ group: string;
  selected: boolean;
  flagged: boolean;
  /** Null while scores are hidden, for questions the student did not choose, and for answers saved without a score. */ status: ReviewStatus | null;
}

/** "2b" and "2(b)" both read as "2(b)"; "2bii" as "2(b)(ii)". Anything unusual is left as it was saved. */
export function questionLabel(number: string): string {
  const match = /^(\d+)([a-z])((?:x|ix|iv|v?i{0,3}))$/i.exec(number.trim());
  return match ? `${match[1]}(${match[2]})${match[3] ? `(${match[3]})` : ''}` : number;
}

export function reviewItems(questions: Question[], answers: Record<string, Answer>, scoresHidden: boolean): ReviewItem[] {
  return questions.map(question => {
    const answer = answers[question.id], selected = question.countsTowardsResult !== false;
    return {
      question, answer, selected,
      label: questionLabel(question.question_number),
      group: /^(\d+)/.exec(question.question_number)?.[1] ?? question.question_number,
      flagged: answer?.is_flagged === true,
      status: scoresHidden || !selected || (answer && typeof answer.score !== 'number') ? null : questionStatus(answer, question.marks),
    };
  });
}

export function filterItems(items: ReviewItem[], filter: ReviewFilter): ReviewItem[] {
  if (filter === 'all') return items;
  if (filter === 'flagged') return items.filter(item => item.flagged);
  return items.filter(item => item.status && (item.status === 'correct') === (filter === 'full'));
}

export interface LostTopic { topic: string; lost: number; first: string }
/** Topics that cost marks, most first, with the first question to look at. */
export function lostTopics(items: ReviewItem[]): LostTopic[] {
  const topics = new Map<string, LostTopic>();
  for (const { question, answer, status } of items) {
    if (!question.topic_tag || !status) continue;
    const lost = Math.max(0, (question.marks ?? 0) - (answer?.score ?? 0));
    if (!lost) continue;
    const entry = topics.get(question.topic_tag);
    if (entry) entry.lost += lost;
    else topics.set(question.topic_tag, { topic: question.topic_tag, lost, first: question.id });
  }
  return [...topics.values()].sort((a, b) => b.lost - a.lost);
}

export const tidyMarks = (value: number) => String(Number(value.toFixed(2)));

export function scorePercent(submission: Submission | null): string {
  const percent = submission ? Math.round(submission.total_score / submission.total_marks * 100) : NaN;
  return Number.isFinite(percent) ? `${percent}%` : '—';
}
export const scoreOutOf = (submission: Submission | null) => `${submission?.total_score ?? '—'}/${submission?.total_marks ?? '—'}`;

/** Graph questions keep their key as data for the marking code. It is not a mark scheme anyone can read. */
export function hasReadableKey(question: Question): boolean {
  if (isTickXTable(question.question_text)) return true;
  try { return typeof JSON.parse(question.correct_answer ?? '') !== 'object'; } catch { return true; }
}
