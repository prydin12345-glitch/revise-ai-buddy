import React from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Clock, Menu, Flag } from "lucide-react";
import { QuestionOptionsMenu } from "@/components/quiz/QuestionOptionsMenu";

interface PracticeQuizHeaderProps {
  quizTitle: string;
  currentQuestionNumber: string;
  isFlagged: boolean;
  isReviewMode: boolean;
  elapsedLabel: string;
  paperLabel?: React.ReactNode;
  figuresButton?: React.ReactNode;
  answeredCount: number;
  totalQuestions: number;
  sidebarOpen: boolean;
  setSidebarOpen: (open: boolean) => void;
  hideNavigation: boolean;
  toggleHideNavigation: () => void;
  toggleFlag: () => void;
  workedSolutionVisible: boolean;
  onToggleSolution?: () => void;
  onQuitAndSave: () => void;
  onSubmitAll: () => void;
  isSubmitted: boolean;
  showProtractor: boolean;
  onToggleProtractor: () => void;
  onRetryQuestion?: () => void;
  onRegenerateQuestion?: () => void;
  onRetryEntireSet?: () => void;
  isRetrying: boolean;
  isRegenerating: boolean;
}

const PracticeQuizHeader: React.FC<PracticeQuizHeaderProps> = ({
  quizTitle,
  currentQuestionNumber,
  isFlagged,
  isReviewMode,
  elapsedLabel,
  paperLabel,
  figuresButton,
  answeredCount,
  totalQuestions,
  sidebarOpen,
  setSidebarOpen,
  hideNavigation,
  toggleHideNavigation,
  toggleFlag,
  workedSolutionVisible,
  onToggleSolution,
  onQuitAndSave,
  onSubmitAll,
  isSubmitted,
  showProtractor,
  onToggleProtractor,
  onRetryQuestion,
  onRegenerateQuestion,
  onRetryEntireSet,
  isRetrying,
  isRegenerating,
}) => {
  return (
    <>
      <header className={`answer-page-header sticky top-0 z-50 border-b bg-card/95 backdrop-blur transition-transform duration-300 ${hideNavigation ? '-translate-y-full' : 'translate-y-0'}`}>
        <div className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 px-3 py-1 sm:min-h-14 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:px-4 lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] lg:px-6">
          <div className="col-span-2 flex min-w-0 items-center gap-3 sm:col-span-1">
            <Button variant="ghost" size="icon" aria-label="Toggle question navigation" onClick={() => setSidebarOpen(!sidebarOpen)} className="lg:hidden flex-shrink-0">
              <Menu className="h-5 w-5" />
            </Button>
            <div className="min-w-0 flex-1">
              <h1 className="min-w-0 truncate text-base font-semibold lg:text-lg" title={quizTitle}>{quizTitle}</h1>
              {paperLabel}
            </div>
            {figuresButton}
          </div>

          <div className="flex min-w-0 items-center gap-4">
            <Badge variant="outline" className="min-w-0 px-3 py-1.5 text-sm lg:text-base">
              <span className="truncate">Question {currentQuestionNumber}</span>
            </Badge>
            {isFlagged && (
              <Badge className="gap-1 bg-yellow-500 hover:bg-yellow-600 hidden sm:flex">
                <Flag className="w-3 h-3" />Flagged
              </Badge>
            )}
          </div>

          <div className="flex items-center justify-self-end gap-2 lg:gap-3">
            {isReviewMode && (
              <Badge variant="secondary" className="bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200">
                Review Mode
              </Badge>
            )}
            {!isReviewMode && (
              <div role="timer" aria-label="Elapsed time" className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-muted text-sm">
                <Clock className="w-4 h-4" />
                <span className="font-mono">{elapsedLabel}</span>
              </div>
            )}
            {!isReviewMode && (
              <QuestionOptionsMenu
                mode="practice"
                hideNavigation={hideNavigation}
                onToggleNavigation={toggleHideNavigation}
                isFlagged={isFlagged}
                onToggleFlag={toggleFlag}
                onShowSolution={onToggleSolution}
                solutionVisible={workedSolutionVisible}
                onQuitAndSave={onQuitAndSave}
                onSubmitAll={onSubmitAll}
                disabled={isSubmitted}
                showProtractor={showProtractor}
                onToggleProtractor={onToggleProtractor}
                onRetryQuestion={onRetryQuestion}
                onRegenerateQuestion={onRegenerateQuestion}
                onRetryEntireSet={onRetryEntireSet}
                isRetrying={isRetrying}
                isRegenerating={isRegenerating}
              />
            )}
          </div>
        </div>

        <div className="px-4 lg:px-6 pb-2">
          <Progress value={(answeredCount / totalQuestions) * 100} className="h-2" />
        </div>
      </header>

      {hideNavigation && (
        <Button variant="ghost" size="icon" aria-label="Show navigation" className="fixed top-4 left-4 z-[60] bg-card shadow-lg" onClick={toggleHideNavigation}>
          <Menu className="w-5 h-5" />
        </Button>
      )}
    </>
  );
};

export default PracticeQuizHeader;
