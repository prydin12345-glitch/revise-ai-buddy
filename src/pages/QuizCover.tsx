import { useLibraryItemActions } from "@/hooks/use-library-item-actions";
import { LibraryDeleteDialog } from "@/components/shared/LibraryDeleteDialog";
import { usePaperCover } from "@/hooks/use-paper-cover";
import { loadLibraryQuestionMetadata } from "@/lib/library-question-metadata";
import { sumLibraryMarks } from "@/lib/library-item-cache";
import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { DashboardLayout } from "@/components/dashboard/DashboardLayout";
import { PaperPage } from "@/components/exam/PaperPage";
import { useSubjectProfileStats } from "@/hooks/useSubjectProfileStats";
import { libraryScores, paperFolders } from "@/lib/paper-library-model";
import { quizPageWords } from "@/lib/paper-page-model";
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
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { getBoardDisplayName } from "@/lib/board-scrubber";
import { LEVEL_DISPLAY_NAMES } from "@/lib/board-level-mapping";

interface PracticeSet {
  id: string;
  user_id?: string;
  set_name: string;
  status: string;
  subject_id: string;
  subtopics: string[];
  difficulty_mode: string;
  difficulty_level: string;
  question_count: number;
  created_at: string;
  educational_tier?: string;
  exam_board?: string;
}

type QuizState = "not-started" | "in-progress" | "completed";

const QuizCover = () => {
  const { setId } = useParams<{ setId: string }>();
  const navigate = useNavigate();
  const { subjects, isLoading: subjectsLoading } = useUserSubjects();
  const { data: stats } = useSubjectProfileStats();
  const { generateStudentPDF } = useStudentPDF();

  const [loading, setLoading] = useState(true);
  const [set, setSet] = useState<PracticeSet | null>(null);
  const [totalMarks, setTotalMarks] = useState<number | null>(null);
  const [questionsAttempted, setQuestionsAttempted] = useState(0);
  const [completedAt, setCompletedAt] = useState<string | null>(null);
  const [lastAccessed, setLastAccessed] = useState<string>("Never");
  const [timeSpentSec, setTimeSpentSec] = useState(0);
  // The same folder rules as the library, so the paper keeps its subject's name and colour.
  const folder = set && !subjectsLoading ? paperFolders([{ id: set.id, subject: set.subject_id, title: set.set_name, stage: "todo" }], subjects, false).find(item => item.papers.length) : undefined;
  const cover = usePaperCover("quiz", set, folder?.name);
  const { setStars } = cover;
  const [starUnavailable, setStarUnavailable] = useState(false);

  const [editOpen, setEditOpen] = useState(false);
  const itemActions = useLibraryItemActions("quiz");
  const [pdfOpen, setPdfOpen] = useState(false);
  const [editForm, setEditForm] = useState({ set_name: "", subject_id: "", created_at: "" });

  useEffect(() => {
    if (!setId) return;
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
          { data: setData, error: setErr },
          questions,
          { data: prog, error: progressError },
          { data: fav, error: favouriteError },
        ] = await Promise.all([
          supabase.from("practice_question_sets").select("*").eq("id", setId).maybeSingle(),
          loadLibraryQuestionMetadata("quiz", [setId]).catch(() => []),
          supabase
            .from("practice_set_progress")
            .select("*")
            .eq("set_id", setId)
            .eq("user_id", user.id)
            .maybeSingle(),
          supabase
            .from("favourite_practice_sets")
            .select("set_id")
            .eq("set_id", setId)
            .eq("user_id", user.id)
            .maybeSingle(),
        ]);

        if (cancelled) return;
        setStarUnavailable(!!favouriteError);
        if (favouriteError) toast({ title: "Couldn’t load your star", description: "Refresh to try again.", variant: "destructive" });
        if (setErr) throw setErr;
        if (progressError) throw progressError;
        if (!setData) {
          toast({ title: "Not found", description: "Quiz not found", variant: "destructive" });
          navigate("/quizzes");
          return;
        }

        setSet(setData as PracticeSet);
        setStars(new Set(fav ? [setId] : []));
        setEditForm({
          set_name: setData.set_name,
          subject_id: setData.subject_id,
          created_at: new Date(setData.created_at).toISOString().split("T")[0],
        });

        setTotalMarks(questions.length === setData.question_count ? sumLibraryMarks(questions) : null);
        setQuestionsAttempted(prog?.questions_attempted || 0);
        setCompletedAt(prog?.completed_at || null);
        setTimeSpentSec(prog?.time_spent_seconds || 0);
        setLastAccessed(prog?.last_accessed_at || "Never");
      } catch (err: any) {
        toast({ title: "Load failed", description: err.message, variant: "destructive" });
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [setId, navigate, setStars]);

  const totalQuestions = set?.question_count ?? 0;

  const quizState: QuizState = completedAt
    ? "completed"
    : questionsAttempted > 0
    ? "in-progress"
    : "not-started";

  const continueRoute = () => {
    if (!set) return;
    if (quizState === "completed") {
      navigate(`/practice-questions/${set.id}/preview`);
    } else {
      navigate(`/practice-questions/${set.id}/take`);
    }
  };

  const handleSaveEdit = async () => {
    if (!set || !cover.owned || !cover.ownerId) return;
    try {
      const changes = { ...editForm, created_at: editForm.created_at || set.created_at };
      const { data, error } = await supabase.from("practice_question_sets").update(changes)
        .eq("id", set.id).eq("user_id", cover.ownerId).select("id").single();
      if (error) throw error;
      if (data?.id !== set.id) throw new Error("This paper could not be updated.");
      setSet({ ...set, ...changes });
      await cover.edited(changes);
      toast({ title: "Success", description: "Quiz updated successfully" });
      setEditOpen(false);
    } catch (err: any) {
      toast({ title: "Update failed", description: err.message, variant: "destructive" });
    }
  };

  const handlePDFDownload = async () => {
    if (!set) return;
    await generateStudentPDF({ contentType: "practice", contentId: set.id });
  };

  return (
    <DashboardLayout>
      <PaperPage
        paper={loading || !set || set.id !== setId || !folder ? null : {
          title: set.set_name || "Untitled quiz",
          subject: folder.name, colour: folder.colour, art: folder.art,
          level: [set.educational_tier && (LEVEL_DISPLAY_NAMES[set.educational_tier] ?? set.educational_tier), set.exam_board && `${getBoardDisplayName(set.exam_board)} style`].filter((text): text is string => !!text),
          topics: set.subtopics || [],
          owned: cover.owned, starred: cover.starred, starPending: starUnavailable || cover.starPending,
          words: quizPageWords({
            createdAt: set.created_at, state: quizState, totalMarks, owned: cover.owned,
            questions: totalQuestions, answered: questionsAttempted,
            difficulty: set.difficulty_level || set.difficulty_mode || "Medium",
            completedAt, secondsSpent: timeSpentSec, lastOpened: lastAccessed,
            score: completedAt ? libraryScores(stats, "quiz").scores.get(set.id) : undefined,
          }),
        }}
        backLabel="Practice library"
        onBack={cover.back}
        onStart={continueRoute}
        onStar={cover.toggleStar}
        onPdf={button => { cover.remember(button); setPdfOpen(true); }}
        onEdit={button => { if (cover.owned) { cover.remember(button); setEditOpen(true); } }}
        onDelete={() => { if (cover.owned && set) itemActions.requestDelete({ ...set, title: set.set_name }); }}
      />

      {!loading && set && <>
        {/* Edit Dialog */}
        <Dialog open={cover.owned && editOpen} onOpenChange={setEditOpen}>
          <DialogContent onCloseAutoFocus={cover.restoreFocus}>
            <DialogHeader>
              <DialogTitle>Edit Quiz</DialogTitle>
              <DialogDescription>Update the quiz details below</DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-4">
              <div className="space-y-2">
                <Label htmlFor="set_name">Quiz Title</Label>
                <Input
                  id="set_name"
                  value={editForm.set_name}
                  onChange={(e) => setEditForm({ ...editForm, set_name: e.target.value })}
                  placeholder="Enter quiz title"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="subject">Subject</Label>
                <Select
                  value={editForm.subject_id}
                  onValueChange={(value) => setEditForm({ ...editForm, subject_id: value })}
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
                  onChange={(e) => setEditForm({ ...editForm, created_at: e.target.value })}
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

        {/* Delete Dialog */}
        <LibraryDeleteDialog title={itemActions.deleteItem?.title} pending={!!itemActions.deleteItem && itemActions.pending.has(itemActions.deleteItem.id)} error={itemActions.deleteError} onCancel={itemActions.closeDelete} onConfirm={() => { void itemActions.confirmDelete().then(deleted => { if (deleted) cover.back(); }); }} />

        {/* PDF Download Modal */}
        <StudentPDFDownloadModal
          open={pdfOpen}
          onOpenChange={setPdfOpen}
          onCloseAutoFocus={cover.restoreFocus}
          contentType="practice"
          contentId={set.id}
          contentTitle={set.set_name}
          onDownload={handlePDFDownload}
        />
      </>}
    </DashboardLayout>
  );
};

export default QuizCover;
