import { useLaunch } from "@/launch";
import { ChevronDown, CheckCircle, FileText, Loader2, PanelLeft, Sparkles, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { CreditQuote } from "@/components/CreditQuote";
import { SubjectPicture, SubjectTint } from "@/components/dashboard/home/SubjectPicture";
import { FeedbackThreadModal } from "@/components/exam/FeedbackThreadModal";
import { OcrUnifiedPaperLabel } from "@/components/exams/OcrUnifiedPaperLabel";
import { InsertPanel } from "@/components/insert/InsertPanel";
import { MarkedQuestion } from "@/components/review/MarkedQuestion";
import { useMarkReports } from '@/hooks/use-mark-reports';
import { QuestionGrid, QuestionStrip, ReviewSummary } from "@/components/review/ReviewSummary";
import { LoadError } from "@/components/shared/ListFeedback";
import { Sheet, SheetClose, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { useDarkMode } from "@/hooks/use-dark-mode";
import { useMediaQuery } from "@/hooks/use-media-query";
import { toast } from "@/hooks/use-toast";
import { useRefreshExamProgress } from "@/hooks/useRefreshExamProgress";
import { useUserSubjects } from "@/hooks/useUserSubjects";
import { supabase } from "@/integrations/supabase/client";
import { filterItems, reviewItems, scorePercent, type Answer, type Question, type ReviewFilter, type Submission } from "@/lib/exam-review-model";
import { paperFolderPath } from "@/lib/paper-folder-navigation";
import { paperFolders } from "@/lib/paper-library-model";
import { subjectLook, type SubjectLook } from "@/lib/subject-look";
import { restoreField } from '../../supabase/functions/_shared/math-response';
import "@/styles/marked-paper.css";

/** Phones, and iPads held upright. */
const ONE_AT_A_TIME = "(max-width: 1000px), (max-width: 1100px) and (orientation: portrait)";
const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const ExamReview = () => {
  const access = useLaunch();
  const { examId } = useParams();
  const [searchParams] = useSearchParams();
  const linkedQuestion = searchParams.get("q");
  const [loadError, setLoadError] = useState<string | null>(null);
  const navigate = useNavigate();
  const refreshProgress = useRefreshExamProgress();
  const oneAtATime = useMediaQuery(ONE_AT_A_TIME);
  const dark = useDarkMode();
  const { subjects, isLoading: subjectsLoading } = useUserSubjects();
  const [questions, setQuestions] = useState<Question[]>([]);
  const [answers, setAnswers] = useState<Record<string, Answer>>({});
  const [upgrading, setUpgrading] = useState(false);
  const upgradeInFlight = useRef(false);
  const [submission, setSubmission] = useState<Submission | null>(null);
  const [review, setReview] = useState<{exam:string;version:string}>();
  const reports = useMarkReports(examId, review?.exam === examId ? review?.version : undefined);
  const [loading, setLoading] = useState(true);
  const [scoresHidden, setScoresHidden] = useState(false);
  const [paperContext, setPaperContext] = useState<unknown>(null);
  const [insertFigures, setInsertFigures] = useState<any[]>([]);
  const [isTutorAssigned, setIsTutorAssigned] = useState(false);
  const [paper, setPaper] = useState<{ title: string; subject: string } | null>(null);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [folded, setFolded] = useState(false);
  const [current, setCurrent] = useState<string>();
  /** A question to bring into view once it is on the page. */ const [wanted, setWanted] = useState<{ id: string; smooth: boolean } | null>(null);
  const questionRefs = useRef<Record<string, HTMLElement | null>>({});
  const pageTop = useRef<HTMLElement>(null);
  const [feedbackModalOpen, setFeedbackModalOpen] = useState(false);
  const [selectedQuestionForFeedback, setSelectedQuestionForFeedback] = useState<{ id: string; number: string } | null>(null);
  const [filter, setFilter] = useState<ReviewFilter>('all');

  useEffect(() => {
    loadReview();
  }, [examId]);

  const loadReview = async () => {
    setLoadError(null);
    setLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke('get-exam-questions', {
        body: { examId }
      });

      if (error) throw error;

      const submissionStatus: string | undefined = data.submission?.status;

      if (submissionStatus === 'submitted' && data.submission.marking_method) {
        navigate('/exam/' + examId + (data.submission.marking_method === 'self' ? '/self-mark' : '/live?mode=student'), { replace:true });
        return;
      }
      const upgradingSelf = submissionStatus === 'marking' && data.submission.marking_method === 'self';
      if (!data.submission || (submissionStatus !== 'graded' && !upgradingSelf)) {
        if (submissionStatus === 'marking_failed') {
          toast({
            title: "Marking didn't finish",
            description: "We couldn't finish marking this paper. You can retry the submission from the exam page.",
            variant: "destructive",
          });
        } else {
          toast({ title: "Not Submitted", description: "This exam hasn't been submitted yet.", variant: "destructive" });
        }
        navigate(`/exam/${examId}/in-progress`);
        return;
      }

      setQuestions(data.questions || []);
      setSubmission(data.submission);
      setReview(examId && !data.scoresHidden && data.markReviewVersion && data.submission.marking_method !== 'self'
        ? {exam:examId,version:data.markReviewVersion} : undefined);

      const answersMap: Record<string, Answer> = {};
      (data.existingAnswers || []).forEach((ans: Answer) => {
        answersMap[ans.question_id] = {...ans,answer_text:restoreField(ans.answer_text, ans.answer_latex, ans.answer_format)};
      });
      setAnswers(answersMap);

      const { data: exam } = await supabase
        .from('exams')
        .select('insert_figures, generation_context, title, subject_id')
        .eq('id', examId)
        .single();
      setPaperContext(exam?.generation_context ?? null);
      setPaper(exam ? { title: exam.title ?? '', subject: exam.subject_id ?? '' } : null);
      setInsertFigures(Array.isArray((exam as any)?.insert_figures) ? (exam as any).insert_figures : []);

      setScoresHidden(data.scoresHidden === true);
      setIsTutorAssigned(data.isAssigned === true);

    } catch (error: any) {
      setLoadError("Couldn’t open this paper. It may be unavailable, deleted or inaccessible to your account. Retry or return to My Exams.");
      toast({ title: "Error", description: error.message, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  const items = useMemo(() => reviewItems(questions, answers, scoresHidden), [questions, answers, scoresHidden]);
  const matching = useMemo(() => scoresHidden ? items : filterItems(items, filter), [items, filter, scoresHidden]);
  // One at a time: the chosen question with all its parts, or the first one that matches the filter.
  const group = (matching.find(item => item.question.id === current) ?? matching[0])?.group;
  const visible = useMemo(() => oneAtATime ? matching.filter(item => item.group === group) : matching, [oneAtATime, matching, group]);

  const goTo = useCallback((questionId: string) => {
    if (!matching.some(item => item.question.id === questionId)) setFilter('all');
    setSummaryOpen(false);
    setCurrent(questionId);
    setWanted({ id: questionId, smooth: !oneAtATime });
  }, [matching, oneAtATime]);

  const openGroup = (questionId: string) => {
    setCurrent(questionId);
    // Start the next question at its top, unless the strip has not reached the top of the screen yet.
    const top = pageTop.current?.getBoundingClientRect().top ?? 0;
    if (top < 0) window.scrollBy({ top });
  };

  useEffect(() => {
    if (loading || !linkedQuestion) return;
    const question = questions.find(item => item.question_number === linkedQuestion);
    if (!question) return;
    setCurrent(question.id);
    setWanted({ id: question.id, smooth: false });
  }, [loading, linkedQuestion, questions]);

  useEffect(() => {
    if (!wanted) return;
    // A frame later, so the question is on the page and the summary has let go of the scroll.
    const frame = requestAnimationFrame(() => {
      questionRefs.current[wanted.id]?.scrollIntoView({ behavior: wanted.smooth && !still() ? 'smooth' : 'auto', block: 'start' });
    });
    return () => cancelAnimationFrame(frame);
  }, [wanted]);

  // Long scroll: the summary follows the question being read, but stays on one the student just chose until they scroll.
  useEffect(() => {
    if (oneAtATime || loading) return;
    let chosen = !!wanted || !!linkedQuestion, frame = 0;
    const release = () => { chosen = false; };
    const follow = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (chosen) return;
        const line = window.innerHeight * 0.35;
        const reading = visible.filter(item => (questionRefs.current[item.question.id]?.getBoundingClientRect().top ?? Infinity) <= line).at(-1) ?? visible[0];
        if (reading) setCurrent(reading.question.id);
      });
    };
    follow();
    const inputs = ['wheel', 'touchmove', 'keydown', 'pointerdown'] as const;
    inputs.forEach(name => window.addEventListener(name, release, { passive: true }));
    window.addEventListener('scroll', follow, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      inputs.forEach(name => window.removeEventListener(name, release));
      window.removeEventListener('scroll', follow);
    };
  }, [oneAtATime, loading, visible, wanted, linkedQuestion]);

  const register = useCallback((id: string, element: HTMLElement | null) => { questionRefs.current[id] = element; }, []);
  const askTeacher = useCallback((question: Question) => {
    setSelectedQuestionForFeedback({ id: question.id, number: question.question_number });
    setFeedbackModalOpen(true);
  }, []);

  const requestAiMarking = async () => {
    if (upgradeInFlight.current || submission?.marking_method !== 'self') return;
    upgradeInFlight.current = true;
    setUpgrading(true);
    try {
      const {data, error} = await supabase.functions.invoke('submit-exam', {body:{examId, method:'upgrade'}});
      if (error || !data?.success) throw new Error('Upgrade not confirmed');
      setFilter('all');
    } catch {
      toast({title:'AI marking could not be confirmed', description:'Checking your saved result. Your submitted answers are locked.'});
    } finally {
      await refreshProgress();
      await loadReview();
      upgradeInFlight.current = false;
      setUpgrading(false);
    }
  };

  // The same folder rules as the library, so the paper keeps its subject's name and colour.
  const folder = paper?.subject && !subjectsLoading ? paperFolders([{ id: examId ?? '', subject: paper.subject, title: paper.title, stage: 'marked' }], subjects, false).find(item => item.papers.length) : undefined;
  const look = useMemo(() => subjectLook(folder?.colour ?? '#2471D5', dark), [folder?.colour, dark]);
  const style = { '--glow': look.glow, '--base': look.base, '--subject-ink': look.ink } as CSSProperties;
  const back = () => navigate(paperFolderPath('exam', folder?.name));
  const backName = folder ? `Back to your ${folder.name} folder` : 'Back to My Exams';

  if (loadError && !submission) return (
    <div className="rv" style={style}><main className="rv-alone">
      <FolderButton look={look} name={backName} onClick={back} />
      <LoadError message={loadError} onRetry={() => void loadReview()} />
    </main></div>
  );

  if (loading) return (
    <div className="rv" style={style}><main className="rv-alone is-loading" role="status">
      <Loader2 className="animate-spin" aria-hidden="true" /><span className="sr-only">Opening your marked paper…</span>
    </main></div>
  );

  const summary = <ReviewSummary items={items} current={current} filter={filter} onFilter={setFilter} onGo={goTo} submission={submission} scoresHidden={scoresHidden} />;

  return (
    <div className="examly-review rv" style={style} data-one={oneAtATime || undefined} data-folded={folded || undefined}>
      {!oneAtATime && (
        <aside className="rv-side" aria-label="Summary">
          <button type="button" className="rv-fold" aria-label="Summary" aria-expanded={!folded} onClick={() => setFolded(!folded)}><PanelLeft aria-hidden="true" /><span>Summary</span></button>
          {folded ? <>{!scoresHidden && <strong className="rv-small">{scorePercent(submission)}</strong>}<QuestionGrid rail items={items} current={current} onGo={goTo} /></> : summary}
        </aside>
      )}

      <div className="rv-page">
        <header className="rv-top">
          <SubjectTint id="review-tint" look={look} />
          {folder && <SubjectPicture name={folder.name} saved={folder.art} tint="review-tint" size="large" className="rv-scene" />}
          <div className="rv-wrap">
            <div><h1 data-long={(paper?.title.length ?? 0) > 34 || undefined}>{paper?.title || 'Exam review'}</h1><OcrUnifiedPaperLabel context={paperContext} /></div>
            <FolderButton look={look} name={backName} onClick={back} />
          </div>
        </header>
        <span ref={pageTop} aria-hidden="true" />
        {oneAtATime && <QuestionStrip items={matching} group={group} onGroup={openGroup} onSummary={() => setSummaryOpen(true)} submission={submission} scoresHidden={scoresHidden} />}

        <main className="rv-wrap">
          {submission?.marking_method === "self" && (
            <section aria-label="Self-marked result" className="rv-self">
              <h2><CheckCircle aria-hidden="true" /> Self-marked</h2>
              {submission.status === "marking" && Date.now() - Date.parse(submission.marking_started_at ?? "") < 300_000 ? (
                <>
                  <p role="status">AI marking is in progress. Your self-marked score stays saved until it succeeds.</p>
                  <button type="button" className="rv-quiet is-lined" onClick={() => void loadReview()}>Check marking status</button>
                </>
              ) : (
                <>
                  {submission.marking_error && <p role="alert"><b>AI marking did not finish. Your self-marked result is still saved.</b></p>}
                  <p>AI marking uses these locked answers and choices. The new result will replace your self-marked score for this attempt. Drawing scores stay self-marked.</p>
                  <CreditQuote action="exam_marking" busy={upgrading} />
                  <button type="button" className="rv-go" disabled={upgrading} onClick={() => void requestAiMarking()}>
                    {upgrading ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Sparkles aria-hidden="true" />}
                    {upgrading ? "Marking saved answers…" : "Request AI marking"}
                  </button>
                </>
              )}
            </section>
          )}
          {insertFigures.length > 0 && (
            <details className="rv-insert">
              <summary><FileText aria-hidden="true" /><span>Resource insert</span><ChevronDown aria-hidden="true" /></summary>
              <InsertPanel figures={insertFigures} />
            </details>
          )}
          {visible.length === 0 && <p className="rv-empty" role="status">No questions match this filter.</p>}
          {visible.map((item, index) => (
            <MarkedQuestion key={item.question.id} item={item} previous={visible[index - 1]?.question.question_number} paperContext={paperContext} scoresHidden={scoresHidden} onAskTeacher={access.classes && isTutorAssigned ? askTeacher : undefined} reports={reports} register={register} />
          ))}
        </main>

        {/* Content Disclaimer Footer */}
        <footer className="rv-foot">Original AI-generated content for educational practice. Not affiliated with or endorsed by any official examination board.</footer>
      </div>

      <Sheet open={oneAtATime && summaryOpen} onOpenChange={setSummaryOpen}>
        <SheetContent side="bottom" hideCloseButton aria-describedby={undefined} className="rv rv-drawer" style={style} onCloseAutoFocus={event => { if (wanted) event.preventDefault(); }}>
          <header><SheetTitle>Summary</SheetTitle><SheetClose aria-label="Close summary"><X aria-hidden="true" /></SheetClose></header>
          {summary}
        </SheetContent>
      </Sheet>

      {access.classes && selectedQuestionForFeedback && (
        <FeedbackThreadModal
          open={feedbackModalOpen}
          onOpenChange={setFeedbackModalOpen}
          examId={examId!}
          questionId={selectedQuestionForFeedback.id}
          questionNumber={selectedQuestionForFeedback.number}
        />
      )}
    </div>
  );
};

/** The subject's folder, which this paper goes back into. */
function FolderButton({ look, name, onClick }: { look: SubjectLook; name: string; onClick: () => void }) {
  const { edge, lift, shine } = look.folder, dark = useDarkMode();
  return (
    <button type="button" className="rv-folder" aria-label={name} title={name} onClick={onClick}>
      <svg viewBox="0 0 34 28" aria-hidden="true">
        <path d="M2 5.5A2.5 2.5 0 0 1 4.5 3h7.200c.8 0 1.5.3 2 .9L15.5 6h14A2.5 2.5 0 0 1 32 8.5V23a2.5 2.5 0 0 1-2.5 2.5h-25A2.5 2.5 0 0 1 2 23z" fill={dark ? edge : shine} />
        <path d="M6 8.5h22v9H6z" className="rv-leaf" />
        <path d="M2 13.5A2.5 2.5 0 0 1 4.5 11h25a2.5 2.5 0 0 1 2.5 2.5V23a2.5 2.5 0 0 1-2.5 2.5h-25A2.5 2.5 0 0 1 2 23z" fill={dark ? shine : lift} />
      </svg>
    </button>
  );
}

export default ExamReview;
