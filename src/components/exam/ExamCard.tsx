import { getExamNavigationUrl, markingStepLabel } from "@/lib/exam-navigation";
import type { ExamProgress } from "@/pages/MyExams";
import { LibraryPaperCard, type FavouriteProps, type LibraryCardActions } from "@/components/shared/LibraryPaperCard";
import { paperDate, type PaperScore } from "@/lib/paper-library-model";
import {edexcelBiologyBPaperLabel} from '@/lib/biology-paper-display';
import { paperOrigin } from "@/lib/paper-folder-navigation";
import { useLocation, useNavigate } from "react-router-dom";
import { getBoardDisplayName } from "@/lib/board-scrubber";
import { LEVEL_DISPLAY_NAMES } from "@/lib/board-level-mapping";

interface Exam {
  id: string;
  title: string;
  subject_id: string;
  created_at: string;
  status: string;
  type: string;
  display_order?: number;
  exam_board?: string | null;
  generation_context?:unknown;
  qualification_level?: string | null;
  exam_topics: Array<{ topic_name: string }>;
}

interface ExamCardProps {
  favourite?: FavouriteProps;
  actions?: LibraryCardActions;
  exam: Exam;
  progress: ExamProgress;
  subjectColor: string;
  /** The subject's current name, when it has been renamed. */
  subjectName?: string;
  isArchived?: boolean;
  /** Released marks only. */
  score?: PaperScore;
  /** Finished, with no released mark yet. */
  waiting?: boolean;
}

export const ExamCard = ({
  exam,
  progress,
  subjectColor,
  subjectName,
  isArchived = false,
  score,
  waiting,
  favourite,
  actions,
}: ExamCardProps) => {
  const navigate = useNavigate();
  const location = useLocation();

  const savedPaper=edexcelBiologyBPaperLabel(exam.generation_context);
  const boardLabel = exam.exam_board ? getBoardDisplayName(exam.exam_board) : null;
  const levelLabel = exam.qualification_level
    ? LEVEL_DISPLAY_NAMES[exam.qualification_level] ?? exam.qualification_level
    : null;
  const finished = waiting || progress.examState === "completed";
  const underWay = !waiting && progress.examState === "in-progress" && !progress.markingStep;
  const topics = exam.exam_topics.map(topic => topic.topic_name).filter(Boolean).slice(0, 4).join(", ");
  const questions = progress.totalQuestions > 0 ? `${progress.totalQuestions} questions` : null;
  const marks = progress.totalMarks ? `${progress.totalMarks} marks` : null;
  const time = finished || progress.markingStep
    ? progress.durationMinutes ? `${progress.durationMinutes}min` : null
    : progress.timeRemaining || "No timer";
  return (
    <LibraryPaperCard
      subject={subjectName ?? exam.subject_id}
      title={exam.title || "Untitled exam"}
      summary={topics || [boardLabel, savedPaper ? "A Level Biology B · 9BI0/01" : levelLabel].filter(Boolean).join(", ")}
      facts={[marks, time ?? questions].filter((fact): fact is string => !!fact)}
      state={isArchived ? "Archived" : exam.status !== "published" ? "Not ready"
        : waiting ? "Being marked" : progress.markingStep ? markingStepLabel(progress.markingStep)
        : finished ? "Completed" : underWay ? (progress.totalQuestions > 0 ? `${progress.questionsCompleted} of ${progress.totalQuestions}` : "In progress") : "Not started"}
      date={paperDate((waiting ? undefined : score?.date) ?? (finished && progress.lastAccessed !== "Never" ? progress.lastAccessed : exam.created_at))}
      score={isArchived || waiting ? undefined : score}
      progress={underWay && !isArchived ? { done: progress.questionsCompleted, total: progress.totalQuestions } : undefined}
      subjectColor={subjectColor}
      archived={isArchived}
      favourite={favourite}
      actions={actions}
      onOpen={() => {
        if (!isArchived) navigate(progress.markingStep
          ? getExamNavigationUrl(exam.id, progress.examState, progress.markingStep)
          : `/exam/${exam.id}/cover`, { state: paperOrigin("exam", location) });
      }}
    />
  );
};
