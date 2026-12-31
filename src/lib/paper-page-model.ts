/** The words on the page that opens when a student picks a paper. Pure functions over data the pages already load. */
import type { CoverChoices } from './exam-cover-choices';
import { markingStepLabel, type ExamState, type MarkingStep } from './exam-navigation';
import { paperDate, progressBlocks, type PaperScore } from './paper-library-model';

export interface PaperFact { value: string; label: string }
export interface PaperRule { title?: string; text: string }
export interface PaperPageWords {
  facts: PaperFact[];
  /** Empty once the paper is finished. */ rules: PaperRule[]; rulesTitle: string;
  headline: string; note: string;
  /** The main button, or null when the paper cannot be opened. */ action: string | null;
  blocks?: boolean[];
  score?: PaperScore;
}

const tidy = (value: number) => Number(value.toFixed(1));
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

/** "Made yesterday", "Finished 6 days ago", "Made on 3 Dec". Empty when there is no usable date. */
export function paperWhen(word: string, value: string | null | undefined, now?: Date): string {
  const date = paperDate(value, now);
  // Some older quizzes were saved with an empty 1970 date.
  if (!date || new Date(value ?? '').getTime() < 86_400_000) return '';
  return `${word} ${/^(Today|Yesterday)$/.test(date) ? date.toLowerCase() : /ago$/.test(date) ? date : `on ${date}`}`;
}

export function spokenMinutes(total: number): string {
  const hours = Math.floor(total / 60), minutes = Math.round(total % 60);
  return [hours && plural(hours, 'hour'), (minutes || !hours) && plural(minutes, 'minute')].filter(Boolean).join(' ');
}

/** Turns the pages' "1hr 15min" label into words. Anything else, such as "No timer", has no time to show. */
export function timeLeft(label: string): string {
  const match = /^(?:(\d+)hr )?(\d+)min$/.exec(label);
  if (!match) return '';
  const minutes = Number(match[1] ?? 0) * 60 + Number(match[2]);
  return minutes > 0 ? `${spokenMinutes(minutes)} left` : '';
}

const scoreWords = (score: PaperScore, finished: string) => ({ headline: `${tidy(score.earned)} of ${tidy(score.total)} marks`, note: paperWhen('Finished', score.date) || finished, score });

interface PaperInputs {
  owned: boolean;
  totalMarks?: number | null;
}

export interface ExamPageInput extends PaperInputs {
  submissionStatus?: string | null;
  status: string; createdAt: string;
  state: ExamState; markingStep?: MarkingStep;
  questions: number; answered: number;
  timed: boolean; minutes: number; timeLabel: string; lastOpened: string;
  choices: CoverChoices;
  score?: PaperScore;
  /** The submission reports active marking. */ waiting: boolean;
}

export function examPageWords(exam: ExamPageInput): PaperPageWords {
  const { choices, markingStep, score } = exam;
  const layout = choices === 'unverified' ? null : choices;
  // Never sum all printed alternatives when the choice plan cannot be verified.
  const marks = layout?.marks ?? score?.total ?? (!choices ? exam.totalMarks : null);
  const failed = exam.submissionStatus === 'marking_failed';
  const waiting = exam.waiting && !markingStep;
  const facts: PaperFact[] = [
    ...(layout ? [{ value: `${layout.required} of ${layout.offered}`, label: 'questions' }]
      : !choices && exam.questions ? [{ value: String(exam.questions), label: exam.questions === 1 ? 'question' : 'questions' }] : []),
    ...(marks ? [{ value: String(tidy(marks)), label: marks === 1 ? 'mark' : 'marks' }] : []),
    ...(!exam.timed ? [{ value: 'No', label: 'time limit' }]
      : exam.minutes ? [{ value: String(exam.minutes), label: exam.minutes === 1 ? 'minute' : 'minutes' }] : []),
  ];
  const open = !failed && !waiting && !markingStep && (exam.state === 'not-started' || exam.state === 'in-progress');
  const words: PaperPageWords = {
    facts,
    rulesTitle: exam.state === 'not-started' ? 'Before you start' : 'Instructions',
    rules: !open ? [] : [
      ...(layout ? layout.sections.map(section => ({ title: section.title, text: `${section.instruction} (${plural(section.marks, 'mark')})` }))
        : [{ text: choices ? 'Check the question choices in the paper before you start.' : 'Answer all the questions.' }]),
      { text: 'Show your working, as it can earn marks.' },
      ...(exam.timed && exam.minutes ? [{ text: `You have ${spokenMinutes(exam.minutes)}.` }] : []),
    ],
    headline: 'Not started', note: paperWhen(exam.owned ? 'Made' : 'Set', exam.createdAt), action: 'Start exam',
  };

  if (markingStep) return { ...words, headline: 'Handed in', note: 'Your answers are locked.', action: markingStepLabel(markingStep) };
  if (exam.status !== 'published') return { ...words, action: null,
    ...(exam.status === 'archived' ? { headline: 'In your archive', note: 'Restore it from the library to use it.' } : { headline: 'Not ready yet', note: 'This exam is still being made.' }) };
  if (failed) return { ...words, headline: 'Marking stopped', note: 'Your answers are saved.', action: 'Try again' };
  if (waiting) return { ...words, headline: 'Being marked', note: 'Your answers are saved.', action: exam.state === 'in-progress' ? 'Check marking' : 'See your answers' };
  if (exam.state === 'completed' || exam.state === 'graded') return { ...words, action: score ? 'See results' : 'See your answers',
    ...(score ? scoreWords(score, '') : { headline: 'Finished', note: paperWhen('Last opened', exam.lastOpened) }) };
  if (exam.state === 'in-progress') {
    // Saved answers on a choice paper count parts, including parts the student may not hand in, so they are not out of anything.
    const counted = !choices && exam.questions > 0;
    return { ...words, action: 'Carry on', note: timeLeft(exam.timeLabel) || paperWhen('Last opened', exam.lastOpened),
      headline: counted ? `${Math.min(exam.answered, exam.questions)} of ${plural(exam.questions, 'question')}` : exam.answered ? `${plural(exam.answered, 'answer')} saved` : 'Started',
      ...(counted && { blocks: progressBlocks(exam.answered, exam.questions) }) };
  }
  return words;
}

export interface QuizPageInput extends PaperInputs {
  createdAt: string; state: 'not-started' | 'in-progress' | 'completed';
  questions: number; answered: number; difficulty: string;
  completedAt: string | null; secondsSpent: number; lastOpened: string;
  score?: PaperScore;
}

export function quizPageWords(quiz: QuizPageInput): PaperPageWords {
  const marks = quiz.score?.total ?? quiz.totalMarks;
  const { score } = quiz, difficulty = quiz.difficulty.replace(/_/g, ' ');
  const words: PaperPageWords = {
    facts: [
      ...(quiz.questions ? [{ value: String(quiz.questions), label: quiz.questions === 1 ? 'question' : 'questions' }] : []),
      // Keep the three existing columns. Use the rough duration only when marks are unavailable.
      ...(marks ? [{ value: String(tidy(marks)), label: marks === 1 ? 'mark' : 'marks' }]
        : quiz.questions ? [{ value: `About ${quiz.questions * 2}`, label: 'minutes' }] : []),
      { value: difficulty.charAt(0).toUpperCase() + difficulty.slice(1), label: 'difficulty' },
    ],
    rulesTitle: quiz.state === 'not-started' ? 'Before you start' : 'Instructions',
    rules: quiz.state === 'completed' ? [] : [{ text: 'You get feedback on your answers.' }, { text: 'There is no time limit.' }, { text: 'You can do it again whenever you like.' }],
    headline: 'Not started', note: paperWhen(quiz.owned ? 'Made' : 'Set', quiz.createdAt), action: 'Start quiz',
  };
  if (quiz.state === 'completed') return { ...words, action: 'See your answers',
    ...(score ? scoreWords(score, paperWhen('Finished', quiz.completedAt)) : { headline: 'Finished', note: paperWhen('Finished', quiz.completedAt).replace(/^Finished (.)/, (_, first: string) => first.toUpperCase()) }) };
  if (quiz.state === 'in-progress') return { ...words, action: 'Carry on', blocks: progressBlocks(quiz.answered, quiz.questions),
    headline: `${Math.min(quiz.answered, quiz.questions)} of ${plural(quiz.questions, 'question')}`,
    note: quiz.secondsSpent >= 60 ? `${spokenMinutes(Math.floor(quiz.secondsSpent / 60))} so far` : paperWhen('Last opened', quiz.lastOpened) };
  return words;
}
