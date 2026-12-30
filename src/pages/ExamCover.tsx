import { getExamButtonConfig, getExamState, getMarkingStep, type ExamState, type MarkingStep } from "@/lib/exam-navigation";
import { useLibraryItemActions } from "@/hooks/use-library-item-actions";
import { LibraryDeleteDialog } from "@/components/shared/LibraryDeleteDialog";
import {edexcelBiologyBPaperLabel} from '@/lib/biology-paper-display';
import { hasAppHistory } from "@/lib/workspace-navigation";
import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { DashboardLayout } from "@/components/dashboard/DashboardLayout";
import { coverChoices } from "@/lib/exam-cover-choices";
import { PaperPage } from "@/components/exam/PaperPage";
import { useSubjectProfileStats } from "@/hooks/useSubjectProfileStats";
import { libraryScores, paperFolders } from "@/lib/paper-library-model";
import { examPageWords } from "@/lib/paper-page-model";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { StudentPDFDownloadModal } from "@/components/student/StudentPDFDownloadModal";
import { useStudentPDF } from "@/hooks/useStudentPDF";
import { useUserSubjects } from "@/hooks/useUserSubjects";
import { supabase } from "@/integrations/supabase/exam-metadata-client";
import { toast } from "@/hooks/use-toast";
import { getBoardDisplayName } from "@/lib/board-scrubber";
import { LEVEL_DISPLAY_NAMES } from "@/lib/board-level-mapping";

interface Exam {
  generation_context?: { profile_template?: unknown } | null;
  id: string;
  user_id?: string;
  title: string;
  subject_id: string;
  created_at: string;
  status: string;
  type: string;
  exam_board?: string | null;
  qualification_level?: string | null;
  exam_topics: Array<{ topic_name: string }>;
}

interface ExamCoverProgress {
  totalQuestions: number;
  questionsCompleted: number;
  percentComplete: number;
  timerEnabled: boolean;
  durationMinutes: number;
  timeRemainingLabel: string;
  lastAccessed: string;
  examState: ExamState;
  markingStep?: MarkingStep;
}

const ExamCover = () => {
  const { examId } = useParams<{ examId: string }>();
  const navigate = useNavigate();
  const { subjects, isLoading: subjectsLoading } = useUserSubjects();
  const { data: stats } = useSubjectProfileStats();
  const { generateStudentPDF } = useStudentPDF();

  const [loading, setLoading] = useState(true);
  const [exam, setExam] = useState<Exam | null>(null);
  const [progress, setProgress] = useState<ExamCoverProgress>({
    totalQuestions: 0,
    questionsCompleted: 0,
    percentComplete: 0,
    timerEnabled: false,
    durationMinutes: 0,
    timeRemainingLabel: "No timer",
    lastAccessed: "Never",
    examState: "not-started",
  });
  const [isFavourite, setIsFavourite] = useState(false);

  // Dialog state
  const [editOpen, setEditOpen] = useState(false);
  const itemActions = useLibraryItemActions("exam");
  const [pdfOpen, setPdfOpen] = useState(false);
  const [editForm, setEditForm] = useState({ title: "", subject_id: "", created_at: "" });

  useEffect(() => {
    if (!examId) return;
    let cancelled = false;

    (async () => {
      setLoading(true);
      try {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (!user) {
          navigate("/auth");
          return;
        }

        const [
          { data: examData, error: examErr },
          { data: questions },
          { data: timer },
          { data: submission, error: submissionError },
          { data: answers },
          { data: fav },
        ] = await Promise.all([
          supabase
            .from("exams")
            .select("*, exam_topics(topic_name)")
            .eq("id", examId)
            .maybeSingle(),
          supabase.from("exam_question_metadata").select("id").eq("exam_id", examId),
          supabase
            .from("exam_timer")
            .select("enabled, duration_minutes")
            .eq("exam_id", examId)
            .maybeSingle(),
          supabase
            .from("exam_submission_metadata")
            .select("status, marking_method, time_remaining_seconds, last_accessed_at, exam_started_at")
            .eq("exam_id", examId)
            .eq("student_id", user.id)
            .maybeSingle(),
          supabase
            .from("student_answers")
            .select("id")
            .eq("exam_id", examId)
            .eq("student_id", user.id),
          supabase
            .from("favourite_exams")
            .select("exam_id")
            .eq("exam_id", examId)
            .eq("user_id", user.id)
            .maybeSingle(),
        ]);

        if (cancelled) return;
        if (examErr) throw examErr;
        if (submissionError) throw submissionError;
        if (!examData) {
          toast({ title: "Not found", description: "Exam not found", variant: "destructive" });
          navigate("/my-exams");
          return;
        }

        setExam(examData as Exam);
        setIsFavourite(!!fav);
        setEditForm({
          title: examData.title,
          subject_id: examData.subject_id,
          created_at: new Date(examData.created_at).toISOString().split("T")[0],
        });

        const totalQuestions = questions?.length ?? 0;
        const questionsCompleted = answers?.length ?? 0;
        const percentComplete =
          totalQuestions > 0 ? (questionsCompleted / totalQuestions) * 100 : 0;

        const markingStep = getMarkingStep(submission);
        const state = examData.status === 'published'
          ? getExamState({ status: submission?.status ?? null, marking_method: submission?.marking_method, hasAnswers: questionsCompleted > 0 })
          : 'not-started';

        let timeRemainingLabel = "No timer";
        if (markingStep) {
          timeRemainingLabel = "Locked";
        } else if (state === "completed") {
          timeRemainingLabel = "Completed";
        } else if (timer?.enabled) {
          const seconds =
            submission?.time_remaining_seconds ?? (timer.duration_minutes ?? 0) * 60;
          const hours = Math.floor(seconds / 3600);
          const minutes = Math.floor((seconds % 3600) / 60);
          timeRemainingLabel = hours > 0 ? `${hours}hr ${minutes}min` : `${minutes}min`;
        }

        let lastAccessed = "Never";
        if (submission?.last_accessed_at) {
          lastAccessed = new Date(submission.last_accessed_at).toLocaleDateString("en-GB");
        } else if (submission?.exam_started_at) {
          lastAccessed = new Date(submission.exam_started_at).toLocaleDateString("en-GB");
        }

        setProgress({
          totalQuestions,
          questionsCompleted,
          percentComplete,
          timerEnabled: !!timer?.enabled,
          durationMinutes: timer?.duration_minutes ?? 0,
          timeRemainingLabel,
          lastAccessed,
          examState: state,
          markingStep,
        });
      } catch (err: any) {
        toast({ title: "Load failed", description: err.message, variant: "destructive" });
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [examId, navigate]);

  const goBack = () => {
    if (hasAppHistory()) navigate(-1);
    else navigate("/my-exams");
  };

  const action = getExamButtonConfig(exam?.id ?? '', progress.examState, progress.markingStep);
  const continueRoute = () => {
    if (exam) navigate(progress.examState === 'not-started' ? `/exam/${exam.id}/preview` : action.url);
  };

  const handleToggleFavourite = async () => {
    if (!exam) return;
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return;
      if (isFavourite) {
        await supabase
          .from("favourite_exams")
          .delete()
          .eq("user_id", user.id)
          .eq("exam_id", exam.id);
        setIsFavourite(false);
      } else {
        await supabase
          .from("favourite_exams")
          .insert({ user_id: user.id, exam_id: exam.id });
        setIsFavourite(true);
      }
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    }
  };

  const handleSaveEdit = async () => {
    if (!exam) return;
    try {
      const { error } = await supabase
        .from("exams")
        .update({
          title: editForm.title,
          subject_id: editForm.subject_id,
          created_at: editForm.created_at || exam.created_at,
        })
        .eq("id", exam.id);
      if (error) throw error;
      toast({ title: "Success", description: "Exam updated successfully" });
      setEditOpen(false);
      setExam({ ...exam, ...editForm, created_at: editForm.created_at || exam.created_at });
    } catch (err: any) {
      toast({ title: "Update failed", description: err.message, variant: "destructive" });
    }
  };

  const handlePDFDownload = async () => {
    if (!exam) return;
    await generateStudentPDF({ contentType: "exam", contentId: exam.id });
  };

  // The same folder rules as the library, so the paper keeps its subject's name and colour.
  const folder = exam && !subjectsLoading ? paperFolders([{ id: exam.id, subject: exam.subject_id, title: exam.title, stage: "todo" }], subjects, false).find(item => item.papers.length) : undefined;
  const { scores, waiting } = libraryScores(stats, "exam");

  return (
    <DashboardLayout>
      <PaperPage
        paper={loading || !exam || !folder ? null : {
          title: exam.title || "Untitled exam",
          subject: folder.name, colour: folder.colour, art: folder.art,
          level: [exam.qualification_level && (LEVEL_DISPLAY_NAMES[exam.qualification_level] ?? exam.qualification_level), exam.exam_board && `${getBoardDisplayName(exam.exam_board)} style`].filter((text): text is string => !!text),
          paperLabel: edexcelBiologyBPaperLabel(exam.generation_context),
          topics: exam.exam_topics.map((t) => t.topic_name),
          starred: isFavourite,
          words: examPageWords({
            status: exam.status, createdAt: exam.created_at,
            state: progress.examState, markingStep: progress.markingStep,
            questions: progress.totalQuestions, answered: progress.questionsCompleted,
            timed: progress.timerEnabled, minutes: progress.durationMinutes, timeLabel: progress.timeRemainingLabel, lastOpened: progress.lastAccessed,
            choices: coverChoices(exam.generation_context?.profile_template),
            score: scores.get(exam.id), waiting: waiting.has(exam.id),
          }),
        }}
        backLabel="Practice library"
        onBack={goBack}
        onStart={continueRoute}
        onStar={handleToggleFavourite}
        onPdf={() => setPdfOpen(true)}
        onEdit={() => setEditOpen(true)}
        onDelete={() => { if (exam) itemActions.requestDelete(exam); }}
      />

      {!loading && exam && <>
        {/* Edit dialog */}
        <Dialog open={editOpen} onOpenChange={setEditOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Edit Exam</DialogTitle>
              <DialogDescription>Update the exam details below</DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-4">
              <div className="space-y-2">
                <Label htmlFor="title">Exam Title</Label>
                <Input
                  id="title"
                  value={editForm.title}
                  onChange={(e) => setEditForm({ ...editForm, title: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="subject">Subject</Label>
                <Select
                  value={editForm.subject_id}
                  onValueChange={(value) =>
                    setEditForm({ ...editForm, subject_id: value })
                  }
                >
                  <SelectTrigger id="subject">
                    <SelectValue placeholder="Select subject" />
                  </SelectTrigger>
                  <SelectContent>
                    {subjects.map((subject) => (
                      <SelectItem key={subject.id} value={subject.subject_name}>
                        <div className="flex items-center gap-2">
                          <div
                            className="w-3 h-3 rounded-full"
                            style={{ backgroundColor: subject.subject_color }}
                          />
                          {subject.subject_name}
                        </div>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="date">Date (Optional)</Label>
                <Input
                  id="date"
                  type="date"
                  value={editForm.created_at}
                  onChange={(e) =>
                    setEditForm({ ...editForm, created_at: e.target.value })
                  }
                />
              </div>
            </div>
            <DialogFooter className="gap-2 sm:gap-0">
              <Button variant="outline" onClick={() => setEditOpen(false)}>
                Cancel
              </Button>
              <Button onClick={handleSaveEdit}>Save Changes</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Delete dialog */}
        <LibraryDeleteDialog title={itemActions.deleteItem?.title} pending={!!itemActions.deleteItem && itemActions.pending.has(itemActions.deleteItem.id)} error={itemActions.deleteError} onCancel={itemActions.closeDelete} onConfirm={() => { void itemActions.confirmDelete().then(deleted => { if (deleted) navigate("/my-exams"); }); }} />

        {/* PDF download */}
        <StudentPDFDownloadModal
          open={pdfOpen}
          onOpenChange={setPdfOpen}
          contentType="exam"
          contentId={exam.id}
          contentTitle={exam.title}
          onDownload={handlePDFDownload}
        />
      </>}
    </DashboardLayout>
  );
};

export default ExamCover;
