/**
 * Shared exam navigation utilities
 * Used by /dashboard, /my-exams, and other pages for consistent navigation
 */

export type ExamState = 'not-started' | 'in-progress' | 'completed' | 'graded';

export interface ExamSubmissionStatus {
  status: string | null;
  marking_method?: string | null;
  hasAnswers?: boolean;
}

export type MarkingStep = 'pending' | 'self' | 'upgrading';

// 'submitted' also occurs on historical finished exams. Only the new,
// explicitly frozen attempts have a method and a remaining marking step.
export function getMarkingStep(submission?: ExamSubmissionStatus | null): MarkingStep | undefined {
  // A later AI review is in flight on an existing, locked self grade.
  // Its retry action belongs to Review, not the initial AI submission.
  if (submission?.status === 'marking' && submission.marking_method === 'self') return 'upgrading';
  if (submission?.status !== 'submitted') return;
  const method = submission.marking_method;
  if (method === 'self' || method === 'pending') return method;
}

export const markingStepLabel = (step: MarkingStep) =>
  step === 'upgrading' ? 'Check AI marking' : step === 'self' ? 'Resume self-marking' : 'Choose marking method';

export const markingStepShortLabel = (step: MarkingStep) =>
  step === 'upgrading' ? 'AI marking' : step === 'self' ? 'Self-marking' : 'Choose marking';

/**
 * Determine the state of an exam based on submission status
 */
export function getExamState(submission?: ExamSubmissionStatus | null): ExamState {
  if (!submission) return 'not-started';
  
  if (getMarkingStep(submission)) return 'in-progress';
  switch (submission.status) {
    case 'marking':
    case 'marking_failed':
    case 'in_progress':
      return 'in-progress';
    case 'submitted':
    case 'completed':
    case 'graded':
      return 'completed';
    default:
      return submission.hasAnswers ? 'in-progress' : 'not-started';
  }
}

/**
 * Get the URL to navigate to for a given exam based on its state
 */
export function getExamNavigationUrl(examId: string, state: ExamState, step?: MarkingStep): string {
  if (step === 'upgrading') return `/exam/${examId}/review`;
  if (step === 'self') return `/exam/${examId}/self-mark`;
  if (step === 'pending') return `/exam/${examId}/live?mode=student`;
  switch (state) {
    case 'in-progress':
      return `/exam/${examId}/in-progress?mode=student`;
    case 'completed':
    case 'graded':
      return `/exam/${examId}/review`;
    case 'not-started':
    default:
      // Use /in-progress for starting exams - /take is not a valid route
      return `/exam/${examId}/in-progress?mode=student`;
  }
}

/**
 * Get button configuration for an exam based on its state
 */
export function getExamButtonConfig(examId: string, state: ExamState, step?: MarkingStep): {
  label: string;
  url: string;
  variant: 'default' | 'outline' | 'secondary';
  canNavigate: boolean;
} {
  switch (state) {
    case 'in-progress':
      return {
        label: step ? markingStepLabel(step) : 'Continue',
        url: getExamNavigationUrl(examId, state, step),
        variant: 'default',
        canNavigate: true,
      };
    case 'completed':
    case 'graded':
      return {
        label: 'Review',
        url: getExamNavigationUrl(examId, state),
        variant: 'outline',
        canNavigate: true,
      };
    case 'not-started':
    default:
      return {
        label: 'Start',
        url: getExamNavigationUrl(examId, state),
        variant: 'default',
        canNavigate: true,
      };
  }
}
