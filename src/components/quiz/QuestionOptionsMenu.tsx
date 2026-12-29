import { CreditQuote } from "@/components/CreditQuote";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { MoreVertical, Eye, EyeOff, Flag, Save, ChevronLeft, Send, RotateCcw, RefreshCw, ListRestart, Compass } from "lucide-react";

interface QuestionOptionsMenuProps {
  mode: "practice" | "exam";
  hideNavigation: boolean;
  onToggleNavigation: () => void;
  isFlagged: boolean;
  onToggleFlag: () => void;
  onShowSolution?: () => void;
  solutionVisible?: boolean;
  onQuitAndSave: () => void;
  onSubmitAll: () => void;
  disabled?: boolean;
  isReadOnly?: boolean;
  /** The exam top bar already has Save and quit, and Submit on wider screens.
   * Leaves Submit here on phones, where the bar has no room for it. */
  exitInTopBar?: boolean;
  // Protractor toggle
  showProtractor?: boolean;
  onToggleProtractor?: () => void;
  // New retry props
  onRetryQuestion?: () => void;
  onRegenerateQuestion?: () => void;
  onRetryEntireSet?: () => void;
  isRetrying?: boolean;
  isRegenerating?: boolean;
}

export const QuestionOptionsMenu = ({
  mode,
  hideNavigation,
  onToggleNavigation,
  isFlagged,
  onToggleFlag,
  onShowSolution,
  solutionVisible = false,
  onQuitAndSave,
  onSubmitAll,
  disabled = false,
  isReadOnly = false,
  exitInTopBar = false,
  showProtractor = false,
  onToggleProtractor,
  onRetryQuestion,
  onRegenerateQuestion,
  onRetryEntireSet,
  isRetrying = false,
  isRegenerating = false,
}: QuestionOptionsMenuProps) => {
  if (isReadOnly) {
    return null;
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label="Question options">
          <MoreVertical className="w-4 h-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56 bg-popover z-50">
        <DropdownMenuLabel>
          {mode === "practice" ? "Quiz Options" : "Exam Options"}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />

        {/* Navigation toggle - both modes */}
        <DropdownMenuItem onClick={onToggleNavigation} className="cursor-pointer">
          {hideNavigation ? <Eye className="w-4 h-4 mr-2" /> : <EyeOff className="w-4 h-4 mr-2" />}
          {hideNavigation ? "Show Navigation" : "Hide Navigation"}
        </DropdownMenuItem>

        {/* Protractor toggle - both modes for graph questions */}
        {onToggleProtractor && (
          <DropdownMenuItem onClick={onToggleProtractor} className="cursor-pointer">
            <Compass className="w-4 h-4 mr-2" />
            {showProtractor ? "Hide Protractor" : "Show Protractor"}
          </DropdownMenuItem>
        )}

        {/* Flag Question - both modes */}
        <DropdownMenuItem onClick={onToggleFlag} className="cursor-pointer">
          <Flag className="w-4 h-4 mr-2" />
          {isFlagged ? "Unflag Question" : "Flag Question"}
        </DropdownMenuItem>

        {/* Show Solution - Practice only */}
        {mode === "practice" && onShowSolution && (
          <DropdownMenuItem onClick={onShowSolution} className="cursor-pointer">
            {solutionVisible ? <EyeOff className="w-4 h-4 mr-2" /> : <Eye className="w-4 h-4 mr-2" />}
            {solutionVisible ? "Hide Solution" : "Show Solution"}
          </DropdownMenuItem>
        )}

        {/* Retry Options - Practice only */}
        {mode === "practice" && (onRetryQuestion || onRegenerateQuestion || onRetryEntireSet) && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel className="text-xs text-muted-foreground">Retry Options</DropdownMenuLabel>
            
            <DropdownMenuItem 
              onClick={onRetryQuestion} 
              disabled={isRetrying || !onRetryQuestion}
              className="cursor-pointer"
            >
              <RotateCcw className={`w-4 h-4 mr-2 ${isRetrying ? 'animate-spin' : ''}`} />
              Retry Question
            </DropdownMenuItem>
            
            {onRegenerateQuestion && <CreditQuote action="practice_generation" className="px-2 pt-1" />}
            <DropdownMenuItem 
              onClick={onRegenerateQuestion}
              disabled={isRegenerating || !onRegenerateQuestion}
              className="cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 mr-2 ${isRegenerating ? 'animate-spin' : ''}`} />
              Regenerate Question
            </DropdownMenuItem>
            
            <DropdownMenuItem 
              onClick={onRetryEntireSet}
              disabled={!onRetryEntireSet}
              className="cursor-pointer text-orange-600 dark:text-orange-400"
            >
              <ListRestart className="w-4 h-4 mr-2" />
              Retry Entire Set
            </DropdownMenuItem>
          </>
        )}

        {!exitInTopBar && <>
          <DropdownMenuSeparator />

          {/* Quit - different labels for each mode */}
          {mode === "practice" ? (
            <DropdownMenuItem onClick={onQuitAndSave} className="cursor-pointer">
              <Save className="w-4 h-4 mr-2" />
              Quit & Save
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem onClick={onQuitAndSave} className="cursor-pointer">
              <ChevronLeft className="w-4 h-4 mr-2" />
              Quit Exam
            </DropdownMenuItem>
          )}
        </>}

        <DropdownMenuSeparator className={exitInTopBar ? "sm:hidden" : undefined} />

        {/* Submit - different labels for each mode */}
        <DropdownMenuItem 
          onClick={onSubmitAll}
          className={`cursor-pointer text-destructive focus:text-destructive ${exitInTopBar ? "sm:hidden" : ""}`}
        >
          <Send className="w-4 h-4 mr-2" />
          {mode === "practice" ? "Submit All" : "Submit Exam"}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};
