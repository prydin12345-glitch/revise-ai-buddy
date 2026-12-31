import { LibraryPaperCard, type FavouriteProps, type LibraryCardActions } from "@/components/shared/LibraryPaperCard";
import { paperDate, type PaperScore } from "@/lib/paper-library-model";
import { paperOrigin } from "@/lib/paper-folder-navigation";
import { useLocation, useNavigate } from "react-router-dom";
import { getBoardDisplayName } from "@/lib/board-scrubber";
import { LEVEL_DISPLAY_NAMES } from "@/lib/board-level-mapping";

interface PracticeSetProgress {
  questions_attempted: number;
  last_accessed_at: string;
  completed_at?: string;
  time_spent_seconds: number;
}

interface PracticeSet {
  id: string;
  set_name: string;
  subject_id: string;
  subtopics: string[];
  difficulty_mode: string;
  difficulty_level: string;
  question_count: number;
  created_at: string;
  educational_tier?: string;
  exam_board?: string;
  status?: string;
}

interface PracticeSetCardProps {
  favourite?: FavouriteProps;
  actions?: LibraryCardActions;
  totalMarks?: number | null;
  set: PracticeSet;
  progress: PracticeSetProgress;
  subjectColor: string;
  /** The subject's current name, when it has been renamed. */
  subjectName?: string;
  score?: PaperScore;
}

export const PracticeSetCard = ({ set, progress, subjectColor, subjectName, favourite, actions, totalMarks, score }: PracticeSetCardProps) => {
  const navigate = useNavigate();
  const location = useLocation();

  const isCompleted = !!progress.completed_at, isArchived = set.status === "archived";
  const underWay = !isCompleted && progress.questions_attempted > 0;

  const boardLabel = set.exam_board ? getBoardDisplayName(set.exam_board) : null;
  const levelLabel = set.educational_tier
    ? LEVEL_DISPLAY_NAMES[set.educational_tier] ?? set.educational_tier
    : null;
  const estimatedTime = set.question_count * 2;

  return (
    <LibraryPaperCard
      subject={subjectName ?? set.subject_id}
      title={set.set_name || "Untitled quiz"}
      summary={(set.subtopics ?? []).filter(Boolean).slice(0, 4).join(", ") || [boardLabel, levelLabel].filter(Boolean).join(", ")}
      facts={[totalMarks ? `${totalMarks} marks` : `${set.question_count} questions`, `~${estimatedTime} min`]}
      state={isArchived ? "Archived" : isCompleted ? "Completed" : underWay ? `${progress.questions_attempted} of ${set.question_count}` : "Not started"}
      date={paperDate(isCompleted ? score?.date ?? progress.completed_at : set.created_at)}
      score={isArchived ? undefined : score}
      progress={underWay && !isArchived ? { done: progress.questions_attempted, total: set.question_count } : undefined}
      subjectColor={subjectColor}
      favourite={favourite}
      archived={isArchived}
      actions={actions}
      onOpen={() => { if (!isArchived) navigate(`/quizzes/${set.id}/cover`, { state: paperOrigin("quiz", location) }); }}
    />
  );
};
