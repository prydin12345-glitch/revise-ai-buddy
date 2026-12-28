import { useRefreshExamProgress } from "@/hooks/useRefreshExamProgress";
import { useCreditActionId } from "@/hooks/useCreditSummary";
import { CreditQuote } from "@/components/CreditQuote";
import { SavedAnswer } from '@/components/answer/SavedAnswer';
import { restoreField, splitAnswer } from '../../supabase/functions/_shared/math-response';
import { hasMarkingWarning, MarkingFeedback } from "@/components/MarkingFeedback";
import { scrubOptionText } from "@/components/quiz/types";
import { PaperLanguageResult, type LanguageResult } from "@/components/exams/PaperLanguageResult";
import {releasedMcqKeyIndex} from '@/lib/mcq-review-key';
import {OcrUnifiedPaperLabel} from '@/components/exams/OcrUnifiedPaperLabel';
import { LoadError } from "@/components/shared/ListFeedback";
import {ResponseReview} from '@/components/responses/ResponseReview';
import {ResponseResources} from '@/components/responses/ResponseResources';
import type {ResponseQuestionView} from '@/lib/response-view';
import {formatBiologyEssayKey} from '@/lib/biology-essay';
import { PaperSectionHeading } from "@/components/exams/PaperSectionHeading";
import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { useParams, useNavigate, useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Loader2, ArrowLeft, CheckCircle, XCircle, AlertCircle, Clock, Save, MessageCircle, EyeOff, Menu, X, Sparkles, Send, Lightbulb, ArrowDown } from "lucide-react";
import { MathRenderer } from "@/components/MathRenderer";
import { LineChart, isLineChartQuestion } from "@/components/graph/LineChart";
import { FeedbackThreadModal } from "@/components/exam/FeedbackThreadModal";
import { BoxPlotChart, isBoxPlotQuestion } from "@/components/graph/BoxPlotChart";
import { HistogramChart, isHistogramQuestion } from "@/components/graph/HistogramChart";
import { DataTableChart, isDataTableQuestion } from "@/components/graph/DataTableChart";
import {
  BarChart, isBarChartQuestion,
  PieChart, isPieChartQuestion,
  CumulativeFrequencyChart, isCumulativeFrequencyQuestion,
  FrequencyPolygonChart, isFrequencyPolygonQuestion,
  ClimateChart, isClimateChartQuestion,
} from "@/components/graph";
import { FrozenAnswer } from "@/components/exam/FrozenAnswer";
import { parseGraphQuestionData } from "@/components/graph/types";
import { getChartData, getCorrectChartData } from "@/utils/chartData";
import { AssessmentPhysicsFigure } from "@/components/physics/AssessmentPhysicsFigure";
import { usesSavedPhysicsFigure } from "@/lib/physics-assessment-figure";
import { CircuitFigurePanel } from "@/components/circuit";
import { getCircuitConfig } from "@/components/circuit/getCircuitConfig";
import { AssessmentBiologyFigure } from '@/components/biology/AssessmentBiologyFigure';
import { MathsFigurePanel } from "@/components/maths";
import { EconomicsFigurePanel } from "@/components/economics/EconomicsFigurePanel";
import { InsertPanel } from "@/components/insert/InsertPanel";
import { DrawDiagramQuestion, detectDrawQuestion, isDrawingAnswer, getDrawingDataUrl } from "@/components/drawing/DrawDiagramQuestion";
import { useIsMobile } from "@/hooks/use-mobile";
import { 
  TableGridQuestion, 
  parseMarkdownToTableGrid, 
  isTickXTable, 
  extractTextBeforeTable,
  deserializeTableGridAnswers,
  generateCorrectAnswerDisplay,
  TableGridData
} from "@/components/exam/TableGridQuestion";

interface Question extends ResponseQuestionView {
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
}

interface Answer {
  question_id: string;
  answer_text: string;
  answer_latex?: string | null;
  answer_format?: string | null;
  score: number;
  feedback: string;
  is_correct: boolean;
  table_answers?: Record<string, any>;
  markingData?: any;
}

interface Submission {
  marking_method?: "pending" | "ai" | "self" | null;
  marking_started_at?: string;
  marking_error?: string | null;
  language_result?: LanguageResult;
  submitted_at: string;
  total_score: number;
  total_marks: number;
  time_taken_seconds: number;
  status?: string;
}

// ── Helper: resolve MCQ letter to full option text ──────────────────────────
function resolveOptionText(answerText: string | undefined, options: Question["options"]): string | null {
  if (!answerText || !options || !Array.isArray(options) || options.length === 0) return null;

  const trimmed = answerText.trim();
  // Check if the answer is a single letter A-Z
  if (/^[A-Za-z]$/.test(trimmed)) {
    const idx = trimmed.toUpperCase().charCodeAt(0) - 65;
    if (idx >= 0 && idx < options.length) {
      const opt = options[idx];
      const raw = typeof opt === "string" ? opt : (opt as any)?.text ?? null;
      return raw ? scrubOptionText(raw) : null;
    }
  }
  return null;
}

// ── Helper: check if student selected this option ──────────────────────────
function didStudentSelect(answerText: string | undefined, optIndex: number, optText: string): boolean {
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
function isOptionCorrect(correctAnswer: string | undefined, optIndex: number, options: unknown): boolean {
  return releasedMcqKeyIndex(correctAnswer, options) === optIndex;
}

function getOptionLabel(index: number): string {
  return String.fromCharCode(65 + index);
}

// ── Marked-paper helpers ────────────────────────────────────────────────────
type ReviewStatus = 'correct' | 'partial' | 'lost';
function questionStatus(answer: Answer | undefined, marks: number): ReviewStatus {
  if (!answer) return 'lost';
  if (answer.score >= marks) return 'correct';
  if (answer.score === 0) return 'lost';
  return 'partial';
}
type FilterKey = 'all' | 'correct' | 'lost' | 'partial';

const PenTick = ({ className = '' }: { className?: string }) => (
  <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
    <path d="M4 13.5 9 19l11-13" />
  </svg>
);
const PenCross = ({ className = '' }: { className?: string }) => (
  <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
    <path d="M5 5l14 14M19 5 5 19" />
  </svg>
);
const PenHalf = ({ className = '' }: { className?: string }) => (
  <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
    <path d="M5 19 19 5" />
    <path d="M5 13l4 4" />
  </svg>
);

// ── AI Explain Inline Component ─────────────────────────────────────────────
function AIExplainPanel({ question, answer }: { question: Question; answer?: Answer }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [explanation, setExplanation] = useState<string | null>(null);

  const explanationActions = useCreditActionId();
  const handleAsk = async () => {
    if (!query.trim()) return;
    setLoading(true);
    setExplanation(null);
    try {
      const { data, error } = await supabase.functions.invoke("explain-answer", {
        body: {
          actionId: await explanationActions.start(JSON.stringify([question.id,query.trim()])),
          questionText: question.question_text,
          correctAnswer: question.correct_answer,
          studentAnswer: answer?.answer_text,
          studentQuery: query.trim(),
          options: question.options,
        },
      });
      if (error) throw error;
      await explanationActions.complete(JSON.stringify([question.id,query.trim()]));
      setExplanation(data.explanation);
    } catch (err: any) {
      toast({ title: "Error", description: err.message || "Failed to get explanation", variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  if (!open) {
    return (
      <Button size="sm" variant="outline" onClick={() => setOpen(true)} className="gap-1.5">
        <Sparkles className="w-3.5 h-3.5" />
        <span className="hidden sm:inline">Explain</span>
      </Button>
    );
  }

  return (
    <div className="mt-4 p-3 rounded-lg border border-primary/20 bg-primary/5 space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-sm font-semibold flex items-center gap-1.5">
          <Sparkles className="w-4 h-4 text-primary" /> Ask AI
        </span>
        <Button size="icon" variant="ghost" className="h-6 w-6" onClick={() => setOpen(false)}>
          <X className="w-3.5 h-3.5" />
        </Button>
      </div>
      {!explanation && <CreditQuote action="tutoring" busy={loading} />}
      {!explanation && (
        <div className="flex gap-2">
          <Textarea
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="e.g. Why is this the correct answer?"
            className="min-h-[60px] text-sm resize-none"
            rows={2}
          />
          <Button size="icon" onClick={handleAsk} disabled={loading || !query.trim()} className="shrink-0 self-end">
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
          </Button>
        </div>
      )}
      {explanation && (
        <div className="space-y-2">
          <p className="text-sm leading-relaxed">{explanation}</p>
          <Button size="sm" variant="ghost" onClick={() => { setExplanation(null); setQuery(""); }}>
            Ask another question
          </Button>
        </div>
      )}
    </div>
  );
}

const ExamReview = () => {
  const { examId } = useParams();
  const [searchParams] = useSearchParams();
  const linkedQuestion = searchParams.get("q");
  const [loadError, setLoadError] = useState<string | null>(null);
  const navigate = useNavigate();
  const refreshProgress = useRefreshExamProgress();
  const isMobile = useIsMobile();
  const [questions, setQuestions] = useState<Question[]>([]);
  const [answers, setAnswers] = useState<Record<string, Answer>>({});
  const [upgrading, setUpgrading] = useState(false);
  const upgradeInFlight = useRef(false);
  const [submission, setSubmission] = useState<Submission | null>(null);
  const [loading, setLoading] = useState(true);
  const [scoresHidden, setScoresHidden] = useState(false);
  const [paperContext, setPaperContext] = useState<unknown>(null);
  const [insertFigures, setInsertFigures] = useState<any[]>([]);
  const [isTutorAssigned, setIsTutorAssigned] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const questionRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const [feedbackModalOpen, setFeedbackModalOpen] = useState(false);
  const [selectedQuestionForFeedback, setSelectedQuestionForFeedback] = useState<{ id: string; number: string } | null>(null);
  const [filter, setFilter] = useState<FilterKey>('all');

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

      const answersMap: Record<string, Answer> = {};
      (data.existingAnswers || []).forEach((ans: Answer) => {
        answersMap[ans.question_id] = {...ans,answer_text:restoreField(ans.answer_text, ans.answer_latex, ans.answer_format)};
      });
      setAnswers(answersMap);

      const { data: exam } = await supabase
        .from('exams')
        .select('insert_figures, generation_context')
        .eq('id', examId)
        .single();
      setPaperContext(exam?.generation_context ?? null);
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

  const scrollToQuestion = (questionId: string) => {
    questionRefs.current[questionId]?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' });
    if (isMobile) setSidebarOpen(false);
  };

  useEffect(() => {
    if (loading || !linkedQuestion) return;
    const question = questions.find(item => item.question_number === linkedQuestion);
    if (!question) return;
    const frame = requestAnimationFrame(() => questionRefs.current[question.id]?.scrollIntoView({ behavior: 'auto', block: 'center' }));
    return () => cancelAnimationFrame(frame);
  }, [loading, linkedQuestion, questions]);

  const formatTime = (seconds: number) => {
    const hrs = Math.floor(seconds / 3600);
    const mins = Math.floor((seconds % 3600) / 60);
    const secs = seconds % 60;
    return hrs > 0 
      ? `${hrs}h ${mins}m ${secs}s`
      : `${mins}m ${secs}s`;
  };

  const getStatusIcon = (answer?: Answer) => {
    if (scoresHidden) return <EyeOff className="w-5 h-5 text-muted-foreground" />;
    if (!answer) return <XCircle className="w-5 h-5 text-destructive" />;
    if (answer.is_correct) return <CheckCircle className="w-5 h-5 text-green-500" />;
    if (answer.score > 0) return <AlertCircle className="w-5 h-5 text-orange-500" />;
    return <XCircle className="w-5 h-5 text-destructive" />;
  };

  const getStatusColor = (answer?: Answer) => {
    if (scoresHidden) return 'bg-muted text-muted-foreground';
    if (!answer) return 'bg-destructive/10 text-destructive';
    if (answer.is_correct) return 'bg-green-500/10 text-green-600';
    if (answer.score > 0) return 'bg-orange-500/10 text-orange-600';
    return 'bg-destructive/10 text-destructive';
  };

  const handleSaveToDashboard = () => {
    toast({ 
      title: "Results Saved", 
      description: "Your exam results have been saved to your dashboard." 
    });
    setTimeout(() => navigate('/my-exams'), 1000);
  };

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

  const criterion = !scoresHidden && submission?.language_result;
  const percentage = submission && !scoresHidden ? (submission.total_score / submission.total_marks) * 100 : 0;
  const pctTone = percentage >= 75 ? 'text-success' : percentage >= 50 ? 'text-warning' : 'text-danger';
  const countedQuestions = useMemo(() => questions.filter(question => question.countsTowardsResult !== false), [questions]);
  const correctCount = scoresHidden ? 0 : countedQuestions.filter(question => answers[question.id]?.is_correct).length;
  const partialCount = scoresHidden ? 0 : countedQuestions.filter(({ id }) => !answers[id]?.is_correct && answers[id]?.score > 0).length;
  const incorrectCount = scoresHidden ? 0 : countedQuestions.length - correctCount - partialCount;

  // ── Marked-paper filter + topic rollup ──────────────────────────────────
  // NOTE: hooks must run on every render — keep them above any early return.
  const counts = useMemo(() => ({
    all: questions.length,
    correct: correctCount,
    lost: incorrectCount,
    partial: partialCount,
  }), [questions.length, correctCount, incorrectCount, partialCount]);

  const visibleQuestions = useMemo(() => {
    if (scoresHidden || filter === 'all') return questions;
    return countedQuestions.filter((q) => questionStatus(answers[q.id], q.marks) === filter);
  }, [questions, countedQuestions, answers, filter, scoresHidden]);

  const lostByTopic = useMemo(() => {
    if (scoresHidden) return [] as Array<[string, { lost: number; total: number }]>;
    const m = new Map<string, { lost: number; total: number }>();
    countedQuestions.forEach((q) => {
      const tag = (q as any).topic_tag as string | undefined;
      if (!tag) return;
      const a = answers[q.id];
      const lost = Math.max(0, (q.marks ?? 0) - (a?.score ?? 0));
      const entry = m.get(tag) ?? { lost: 0, total: 0 };
      entry.lost += lost;
      entry.total += q.marks ?? 0;
      m.set(tag, entry);
    });
    return Array.from(m.entries()).filter(([, v]) => v.lost > 0).sort((a, b) => b[1].lost - a[1].lost);
  }, [countedQuestions, answers, scoresHidden]);

  const jumpToNextMistake = useCallback(() => {
    const next = countedQuestions.find((q) => {
      const s = questionStatus(answers[q.id], q.marks);
      return s !== 'correct';
    });
    if (!next) return;
    setFilter('all');
    requestAnimationFrame(() => scrollToQuestion(next.id));
  }, [countedQuestions, answers]);

  if (loadError && !submission) return <div className="min-h-screen bg-background p-4 sm:p-8 max-w-2xl mx-auto space-y-4"><Button variant="ghost" onClick={() => navigate('/my-exams')}><ArrowLeft className="h-4 w-4 mr-2" />My Exams</Button><LoadError message={loadError} onRetry={() => void loadReview()} /></div>;

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="h-12 w-12 animate-spin text-primary" />
      </div>
    );
  }

  // ── Sidebar Content (shared between mobile drawer and desktop sidebar) ────
  const sidebarContent = (
    <div className="p-4 lg:p-6 flex flex-col gap-5 h-full bg-[hsl(var(--surface-panel))]">
      {/* Score card (band-coloured percentage in serif) */}
      {scoresHidden ? (
        <div className="rounded-xl border border-border bg-[hsl(var(--surface-panel-2))] p-4 space-y-2">
          <div className="flex items-center gap-2">
            <EyeOff className="w-5 h-5 text-muted-foreground" />
            <span className="font-semibold">Scores Hidden</span>
          </div>
          <p className="text-sm text-muted-foreground">
            Your tutor has not released scores yet. Check back later.
          </p>
        </div>
      ) : (
        <div className="rounded-xl border border-border bg-[hsl(var(--surface-panel-2))] p-4">
          <div className="text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground mb-1">Your score</div>
          <div className="flex items-baseline gap-2">
            <span className={`font-serif text-4xl font-bold leading-none ${pctTone}`}>{Math.round(percentage)}%</span>
            <span className="text-[11px] font-mono text-muted-foreground">
              {submission?.total_score ?? "—"}/{submission?.total_marks}
            </span>
          </div>
          {criterion && <PaperLanguageResult result={criterion} total={submission.total_marks} />}
        </div>
      )}

      {/* Filter chips + Next mistake */}
      {!scoresHidden && (
        <div className="flex items-center gap-1.5 flex-wrap">
          {([
            { key: 'all',     label: 'All',     count: counts.all,     active: 'bg-foreground text-background border-foreground' },
            { key: 'correct', label: 'correct', count: counts.correct, active: 'bg-success text-success-foreground border-success' },
            { key: 'lost',    label: 'lost',    count: counts.lost,    active: 'bg-danger text-danger-foreground border-danger' },
            { key: 'partial', label: 'partial', count: counts.partial, active: 'bg-warning text-warning-foreground border-warning' },
          ] as const).map((chip) => {
            const active = filter === chip.key;
            return (
              <button
                key={chip.key}
                onClick={() => setFilter(chip.key)}
                className={`min-h-10 px-2.5 py-2 rounded-md text-xs font-semibold border transition-all ${
                  active ? chip.active : 'text-muted-foreground bg-transparent border-border hover:bg-[hsl(var(--surface-hover))]'
                }`}
              >
                {chip.label} <span className="font-mono opacity-80">{chip.count}</span>
              </button>
            );
          })}
          <button
            onClick={jumpToNextMistake}
            disabled={counts.lost + counts.partial === 0}
            className="w-full min-h-10 mt-1 inline-flex items-center justify-center gap-1 px-2.5 py-2 rounded-md text-xs font-semibold border border-danger/40 text-danger bg-danger/5 hover:bg-danger/10 transition-all disabled:opacity-40 disabled:cursor-not-allowed"
          >
            Next mistake <ArrowDown className="w-3 h-3" />
          </button>
        </div>
      )}

      {/* Where you lost marks */}
      {!scoresHidden && lostByTopic.length > 0 && (
        <div>
          <div className="text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground mb-2">
            Where you lost marks
          </div>
          <div className="space-y-1.5">
            {lostByTopic.slice(0, 4).map(([topic, v]) => {
              const w = Math.min(100, Math.round((v.lost / Math.max(1, v.total)) * 100));
              return (
                <div key={topic} className="flex items-center gap-2.5">
                  <span className="text-[11px] text-foreground/80 flex-shrink-0 min-w-[90px] max-w-[140px] truncate">{topic}</span>
                  <div className="flex-1 h-1.5 rounded-full bg-[hsl(var(--surface-hover))] overflow-hidden">
                    <div className="h-full bg-danger rounded-full" style={{ width: `${w}%` }} />
                  </div>
                  <span className="text-[11px] font-mono text-danger flex-shrink-0">−{v.lost}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Question navigator grid */}
      <div>
        <h2 className="text-xs font-semibold uppercase tracking-[0.08em] mb-3 text-muted-foreground">Questions</h2>
        <div className="grid grid-cols-4 gap-2">
          {questions.map((q) => {
            const answer = answers[q.id];
            const notSelected = q.countsTowardsResult === false;
            if (scoresHidden || notSelected) {
              return (
                <button
                  key={q.id}
                  onClick={() => scrollToQuestion(q.id)}
                  className="aspect-square rounded-lg flex items-center justify-center font-serif text-sm font-semibold transition-all hover:border-border-strong bg-[hsl(var(--surface-hover))] text-muted-foreground"
                  aria-label={notSelected ? `Question ${q.question_number}: not selected` : undefined}
                >
                  {q.question_number}
                </button>
              );
            }
            const s = questionStatus(answer, q.marks);
            const cls =
              s === 'correct' ? 'bg-success text-success-foreground' :
              s === 'partial' ? 'bg-warning text-warning-foreground' :
                                'bg-danger text-danger-foreground';
            return (
              <button
                key={q.id}
                onClick={() => scrollToQuestion(q.id)}
                className={`aspect-square rounded-lg flex items-center justify-center font-serif text-sm font-semibold transition-all hover:border-border-strong ${cls}`}
                title={answer ? `Score: ${answer.score ?? "—"}/${q.marks}` : 'Not answered'}
                aria-label={`Question ${q.question_number}: ${s}`}
              >
                {q.question_number}
              </button>
            );
          })}
        </div>
      </div>

      {submission && (
        <div className="flex items-center gap-2 text-[11px] text-muted-foreground pt-3 mt-auto border-t border-border">
          <Clock className="w-3.5 h-3.5" />
          <span>Time: {formatTime(submission.time_taken_seconds)}</span>
        </div>
      )}
    </div>
  );


  return (
    <div className="examly-review min-h-screen flex flex-col bg-background">
      {/* Top Bar */}
      <div className="sticky top-0 z-50 border-b border-border bg-card">
        <div className="flex items-center justify-between h-14 px-3 sm:px-6">
          <div className="flex items-center gap-2">
            {isMobile && (
              <Button variant="ghost" size="icon" onClick={() => setSidebarOpen(!sidebarOpen)}>
                <Menu className="w-5 h-5" />
              </Button>
            )}
            <Button variant="ghost" size="sm" onClick={() => navigate('/my-exams')} className="gap-1.5">
              <ArrowLeft className="w-4 h-4" />
              <span className="hidden sm:inline">Back to Exams</span>
            </Button>
          </div>
          <div className="flex items-center gap-3 min-w-0">
            <div className="min-w-0"><h1 className="font-serif text-base sm:text-xl font-bold text-foreground truncate">Exam Review</h1><OcrUnifiedPaperLabel context={paperContext}/></div>
            {!scoresHidden && submission && (
              <span className={`font-serif font-bold text-base sm:text-lg ${pctTone}`}>
                {Math.round(percentage)}%
              </span>
            )}
          </div>
          <Button size="sm" onClick={handleSaveToDashboard} className="gap-1.5">
            <Save className="w-4 h-4" />
            <span className="hidden sm:inline">Save to Dashboard</span>
          </Button>
        </div>
      </div>

      {/* Mobile sidebar overlay */}
      {isMobile && sidebarOpen && (
        <>
          <div className="fixed inset-0 bg-black/50 z-40" onClick={() => setSidebarOpen(false)} />
          <div className="fixed inset-y-0 left-0 w-72 z-50 bg-[hsl(var(--surface-panel))] border-r border-border overflow-y-auto scroll-themed">
            <div className="flex items-center justify-between p-4 border-b border-border">
              <span className="font-serif font-bold text-sm">Overview</span>
              <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => setSidebarOpen(false)}>
                <X className="w-4 h-4" />
              </Button>
            </div>
            {sidebarContent}
          </div>
        </>
      )}

      <div className="flex flex-1">
        {/* Desktop Sidebar */}
        {!isMobile && (
          <div className="w-72 border-r border-border bg-[hsl(var(--surface-panel))] flex-shrink-0 sticky top-14 h-[calc(100vh-3.5rem)] overflow-y-auto scroll-themed">
            {sidebarContent}
          </div>
        )}


        {/* Main Panel */}
        <div className="flex-1 overflow-y-auto scroll-themed">
          <div className="max-w-3xl mx-auto py-4 sm:py-8 px-3 sm:px-6 space-y-5 sm:space-y-6">
            {submission?.marking_method === "self" && (
              <section aria-label="Self-marked result" className="rounded-xl border border-primary/20 bg-primary/5 p-4 space-y-3">
                <div className="flex items-center gap-2 font-semibold text-foreground">
                  <CheckCircle className="size-5 text-primary" aria-hidden /> Self-marked
                </div>
                {submission.status === "marking" && Date.now() - Date.parse(submission.marking_started_at ?? "") < 300_000 ? (
                  <>
                    <p role="status" className="text-sm">AI marking is in progress. Your self-marked score stays saved until it succeeds.</p>
                    <Button variant="outline" onClick={() => void loadReview()}>Check marking status</Button>
                  </>
                ) : (
                  <>
                    {submission.marking_error && <p role="alert" className="text-sm font-medium">AI marking did not finish. Your self-marked result is still saved.</p>}
                    <p className="text-sm leading-relaxed text-muted-foreground">AI marking uses these locked answers and choices. The new result will replace your self-marked score for this attempt. Drawing scores stay self-marked.</p>
                    <CreditQuote action="exam_marking" busy={upgrading} />
                    <Button disabled={upgrading} onClick={() => void requestAiMarking()} className="w-full sm:w-auto gap-2">
                      {upgrading ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
                      {upgrading ? "Marking saved answers…" : "Request AI marking"}
                    </Button>
                  </>
                )}
              </section>
            )}
            {submission?.marking_method === "ai" && (
              <Badge variant="secondary">AI marking · automatic checks where applicable</Badge>
            )}
            {insertFigures.length > 0 && (
              <div className="rounded-xl border border-border bg-[hsl(var(--surface-panel))]">
                <InsertPanel figures={insertFigures} />
              </div>
            )}
            {!scoresHidden && visibleQuestions.length === 0 && (
              <div className="rounded-xl border border-border bg-[hsl(var(--surface-panel-2))] py-10 text-center text-sm text-muted-foreground">
                No questions match this filter.
              </div>
            )}
            {visibleQuestions.map((question, qIdx) => {
              const answer = answers[question.id];
              const notSelected = question.countsTowardsResult === false;
              const subPartMatch = question.question_number.match(/^(\d+)([a-z].*)?$/i);
              const parentNum = subPartMatch?.[1] || question.question_number;
              const subPart = subPartMatch?.[2] || '';
              const isSubPart = !!subPart;
              const prevQ = qIdx > 0 ? visibleQuestions[qIdx - 1] : null;
              const prevParent = prevQ?.question_number.match(/^(\d+)/)?.[1];
              const showParentHeader = isSubPart && parentNum !== prevParent;
              const isMcq = question.question_type === 'mcq' || (question.options && Array.isArray(question.options) && question.options.length > 0);

              const showMarking = !scoresHidden && !notSelected;
              const showKey = showMarking && !hasMarkingWarning(answer?.feedback);
              const s = showMarking ? questionStatus(answer, question.marks) : null;
              const tone =
                s === 'correct' ? 'text-success' :
                s === 'lost'    ? 'text-danger'  :
                s === 'partial' ? 'text-warning' : 'text-muted-foreground';
              const cardBorder =
                s === 'correct' ? 'border-l-success' :
                s === 'lost'    ? 'border-l-danger'  :
                s === 'partial' ? 'border-l-warning' : 'border-l-border';
              const pen =
                s === 'correct' ? <PenTick  className="w-6 h-6 text-success" /> :
                s === 'lost'    ? <PenCross className="w-6 h-6 text-danger" /> :
                s === 'partial' ? <PenHalf  className="w-6 h-6 text-warning" /> : null;

              return (
                <div key={question.id} className={isSubPart ? 'ml-2' : ''}>
                  <PaperSectionHeading context={paperContext} number={question.question_number} previous={prevQ?.question_number} />
                  {showParentHeader && (
                    <h2 className="font-serif text-xl font-bold mb-4 mt-2 text-foreground">Question {parentNum}</h2>
                  )}
                <Card 
                  ref={(el) => questionRefs.current[question.id] = el}
                  className={`p-4 sm:p-6 bg-card border ${cardBorder}`}
                >
                  {/* Marked-paper question header */}
                  <div className="flex items-start gap-3 sm:gap-4 mb-4">
                    {/* Left margin: serif Q number + pen mark */}
                    <div className="flex flex-col items-center gap-1.5 flex-shrink-0 pt-0.5 w-10 sm:w-12">
                      <span className="font-serif font-bold text-base sm:text-lg text-foreground leading-none">
                        {isSubPart ? `(${subPart})` : `Q${question.question_number}`}
                      </span>
                      {pen}
                    </div>

                    {/* Center: marks */}
                    <div className="flex-1 min-w-0 pt-1">
                      <span className="text-[11px] font-mono text-muted-foreground">
                        {question.marks} {question.marks === 1 ? 'mark' : 'marks'}
                      </span>
                      {notSelected && <Badge variant="outline" className="ml-2">Not selected</Badge>}
                    </div>

                    {/* Right margin: teacher score + help button */}
                    <div className="flex items-center gap-2 flex-shrink-0">
                      {isTutorAssigned && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setSelectedQuestionForFeedback({ id: question.id, number: question.question_number });
                            setFeedbackModalOpen(true);
                          }}
                          className="gap-1.5"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          <span className="hidden sm:inline">Ask for Help</span>
                        </Button>
                      )}
                      {showMarking && answer && (
                        <span className={`font-serif font-bold text-base sm:text-lg ${tone}`}>
                          {answer.score ?? "—"}/{question.marks}
                        </span>
                      )}
                    </div>
                  </div>

                  <MathRenderer 
                    content={question.question_text}
                    question={question}
                    latex={(question as any).question_latex}
                    hasMath={(question as any).has_math}
                    className="mb-4 font-serif text-foreground"
                  />


                   <AssessmentPhysicsFigure generationContext={paperContext} question={question} isReview isSubmitted />
                  {question.response_definition ? (
                    notSelected && !answer?.answer_text && !question.response_snapshot?.response
                      ? <ResponseResources resources={question.response_resources} />
                      : <ResponseReview question={question} answerText={answer?.answer_text} solutionsReleased={showMarking} />
                  ) : <>
                   {/* Chart rendering — diagram_config first, options fallback */}
                   {(() => {
                     const chartData = getChartData(question);
                     if (!chartData) return null;
                     return (
                       <>
                         {!isMcq && isBoxPlotQuestion(chartData) && (
                           <BoxPlotChart chartData={chartData} className="mb-4" />
                         )}
                         {!isMcq && isHistogramQuestion(chartData) && (
                           <HistogramChart chartData={chartData} className="mb-4" />
                         )}
                         {isLineChartQuestion(chartData) && <LineChart chartData={chartData} className="mb-4" />}
                          {isDataTableQuestion(chartData) && (
                           <DataTableChart chartData={chartData} className="mb-4" />
                         )}
                         {isBarChartQuestion(chartData) && (
                           <BarChart chartData={chartData} className="mb-4" />
                         )}
                         {isPieChartQuestion(chartData) && (
                           <PieChart chartData={chartData} className="mb-4" />
                         )}
                         {isCumulativeFrequencyQuestion(chartData) && (
                           <CumulativeFrequencyChart chartData={chartData} className="mb-4" />
                         )}
                         {isFrequencyPolygonQuestion(chartData) && (
                           <FrequencyPolygonChart chartData={chartData} className="mb-4" />
                         )}
                         {isClimateChartQuestion(chartData) && (
                           <ClimateChart chartData={chartData} className="mb-4" />
                         )}
                       </>
                     );
                   })()}


                   {/* Circuit diagram panel */}
                   {(() => {
                     const circuitConfig = getCircuitConfig(question, (question as any).subject ?? '', paperContext);
                     if (!circuitConfig) return null;
                     return <CircuitFigurePanel config={circuitConfig} />;
                   })()}

                   {/* Biology diagram panel */}
                   <AssessmentBiologyFigure question={question} solutionsReleased={showKey && !!question.correct_answer} />

                     <MathsFigurePanel
                       questionText={question.question_text ?? ''}
                       subject={(question as any).subject ?? ''}
                       diagramConfig={null}
                       isSubmitted={true}
                       isReview={true}
                     />

                      <EconomicsFigurePanel
                       questionText={question.question_text ?? ''}
                       subject={(question as any).subject ?? ''}
                       diagramConfig={null}
                       isSubmitted={true}
                       isReview={true}
                     />

                    {(() => {
                      const isGraphType =
                        question.question_type === 'graph_plotting' ||
                        question.question_type === 'graph_interpretation' ||
                        question.question_type === 'graph_transformation' ||
                        question.question_type === 'bearings';
                      if (isGraphType) return null;
                      const drawInfo = detectDrawQuestion(
                        question.question_text ?? '',
                        (question as any).subject ?? '',
                        question.question_type,
                      );
                      if (!drawInfo.needsDrawingCanvas || (notSelected && !answer?.answer_text)) return null;
                      const studentUrl = (question as any).user_answer?.workingOut
                        ?? (question as any).workingOut
                        ?? answer?.answer_text
                        ?? '';
                      return (
                        <DrawDiagramQuestion
                          questionText={question.question_text ?? ''}
                          subject={(question as any).subject ?? ''}
                          questionType={question.question_type}
                          totalMarks={question.marks ?? 4}
                          isReview={true}
                          studentDrawingDataUrl={studentUrl}
                        />
                      );
                    })()}

                  {!usesSavedPhysicsFigure(question, paperContext) && question.figure_urls && question.figure_urls.length > 0 && (
                    <div className="grid grid-cols-2 gap-4 mb-4">
                      {question.figure_urls.map((url, idx) => (
                        <img key={idx} src={url} alt={`Figure ${idx + 1}`} className="rounded-lg border" />
                      ))}
                    </div>
                  )}

                  {/* MCQ Options display */}
                  {isMcq && question.options && Array.isArray(question.options) && question.options.length > 0 && (
                    <div className="mb-4 space-y-2">
                      {question.options.map((opt, idx) => {
                        const rawText = typeof opt === "string" ? opt : (opt as any)?.text ?? "";
                        const optText = scrubOptionText(rawText);
                        const label = getOptionLabel(idx);
                        const studentSelected = didStudentSelect(answer?.answer_text, idx, rawText);
                        const isCorrectOpt = isOptionCorrect(question.correct_answer, idx, question.options);

                        let optClass = "p-3 rounded-lg border-2 text-sm flex items-start gap-2 transition-colors ";
                        if (showKey) {
                          if (isCorrectOpt) {
                            optClass += "border-green-500 bg-green-500/10 ";
                          } else if (studentSelected) {
                            optClass += "border-destructive bg-destructive/10 ";
                          } else {
                            optClass += "border-border bg-muted/30 ";
                          }
                        } else {
                          optClass += "border-border bg-muted/30 ";
                        }

                        return (
                          <div key={idx} className={optClass}>
                            <span className="font-semibold shrink-0 w-6">{label})</span>
                            <span className="min-w-0 flex-1"><MathRenderer content={optText} hasMath={!!question.has_math} inline /></span>
                            {showKey && studentSelected && !isCorrectOpt && (
                              <XCircle className="w-4 h-4 text-destructive shrink-0 mt-0.5" />
                            )}
                            {showKey && isCorrectOpt && (
                              <CheckCircle className="w-4 h-4 text-green-500 shrink-0 mt-0.5" />
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  <div className="space-y-4">
                  {/* For non-MCQ, show answer section */}
                  {!isMcq && (!notSelected || answer?.answer_text) && (
                  <div>
                    <div className="text-xs font-semibold uppercase tracking-[0.08em] mb-1.5 text-muted-foreground">{notSelected ? "Saved draft" : "Your response"}</div>
                    <div className={`bg-[hsl(var(--surface-panel-2))] border-l-2 ${
                      s === 'correct' ? 'border-l-success' : s === 'lost' ? 'border-l-danger' : s === 'partial' ? 'border-l-warning' : 'border-l-border'
                    } rounded-r-md px-3 py-2 space-y-3`}>
                      {/* Table grid answer display */}
                      {(() => {
                        const isTableGridQuestion = isTickXTable(question.question_text);
                        if (isTableGridQuestion && answer?.answer_text) {
                          const tableData = parseMarkdownToTableGrid(question.question_text);
                          const studentAnswers = deserializeTableGridAnswers(answer.answer_text);
                          let correctAnswers: Record<string, number[]> | undefined;
                          if (question.correct_answer && showKey) {
                            try {
                              const parsed = JSON.parse(question.correct_answer);
                              correctAnswers = parsed.correctAnswers || parsed;
                            } catch {}
                          }
                          if (tableData && Object.keys(studentAnswers).length > 0) {
                            return (
                              <div>
                                <div className="text-xs font-semibold text-muted-foreground mb-2">Table completed:</div>
                                <TableGridQuestion
                                  tableData={tableData}
                                  questionId={question.id}
                                  answers={studentAnswers}
                                  onAnswerChange={() => {}}
                                  readOnly={true}
                                  showCorrectAnswers={showKey && !!correctAnswers}
                                  correctAnswers={correctAnswers}
                                />
                              </div>
                            );
                          }
                        }
                        return null;
                      })()}

                      {answer?.table_answers && Object.keys(answer.table_answers).length > 0 && !isTickXTable(question.question_text) && (
                        <div className="space-y-2">
                          <div className="text-xs font-semibold text-muted-foreground mb-1">Table Responses:</div>
                          <div className="grid gap-1 text-sm">
                            {Object.entries(answer.table_answers).map(([cellKey, value]) => {
                              const displayValue = value === true ? '✓' : value === false ? '—' : String(value || '');
                              if (!displayValue || displayValue === '—') return null;
                              return (
                                <div key={cellKey} className="flex gap-2">
                                  <span className="text-muted-foreground">{cellKey}:</span>
                                  <span className="font-medium">{displayValue}</span>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {answer?.answer_text ? (
                        isDrawingAnswer(answer.answer_text) ? (
                          <span className="text-muted-foreground italic text-sm">Diagram submitted — see above</span>
                        ) : (() => {
                          try {
                            const parsed = JSON.parse(answer.answer_text);
                            if (parsed._type === 'table_grid') return null;
                            if (parsed._type === 'graph_transformation' || parsed._type === 'graph_interpretation') {
                              return <FrozenAnswer question={question} answer={answer} />;
                            }
                            if (parsed.workingOut || parsed.finalAnswer) {
                              return (
                                <>
                                  {parsed.workingOut && (
                                    <div>
                                      <div className="text-xs font-semibold text-muted-foreground mb-1">Working Out:</div>
                                      <MathRenderer content={parsed.workingOut} hasMath={!!question.has_math} className="font-mono text-sm" />
                                    </div>
                                  )}
                                  {parsed.finalAnswer && (
                                    <div>
                                      <div className="text-xs font-semibold text-muted-foreground mb-1">Final Answer:</div>
                                      <MathRenderer content={parsed.finalAnswer} hasMath={!!question.has_math} className="font-semibold" />
                                    </div>
                                  )}
                                </>
                              );
                            }
                          } catch {}
                          if (answer.answer_text.includes('\\(') || splitAnswer(answer.answer_text)) return <SavedAnswer value={answer.answer_text} download/>;
                          return <MathRenderer content={answer.answer_text} hasMath={!!question.has_math} />;
                        })()
                      ) : !answer?.table_answers || Object.keys(answer.table_answers).length === 0 ? (
                        <span className="text-muted-foreground italic">No answer provided</span>
                      ) : null}
                    </div>
                  </div>
                  )}

                  {/* MCQ redundant text removed — options highlighting is sufficient */}

                  {/* Non-MCQ correct answer */}
                  {!isMcq && showKey && s !== 'correct' && (
                    <div>
                      <div className="text-xs font-semibold uppercase tracking-[0.08em] text-success mb-1.5">Mark scheme</div>
                      <div className="px-3 py-2 rounded-md bg-success/10 border border-success/20">
                        {(() => {
                          if (isTickXTable(question.question_text) && question.correct_answer) {
                            try {
                              const parsed = JSON.parse(question.correct_answer);
                              const correctAnswers = parsed.correctAnswers || parsed;
                              const tableData = parseMarkdownToTableGrid(question.question_text);
                              if (tableData && correctAnswers && typeof correctAnswers === 'object') {
                                const display = generateCorrectAnswerDisplay(tableData, undefined, correctAnswers);
                                if (display) {
                                  return (
                                    <div className="space-y-1 text-sm">
                                      {display.split('\n').map((line, idx) => (
                                        <div key={idx}>{line}</div>
                                      ))}
                                    </div>
                                  );
                                }
                              }
                            } catch {}
                          }
                          return question.correct_answer ? (
                            <MathRenderer content={formatBiologyEssayKey(question.correct_answer)} hasMath={!!question.has_math} />
                          ) : (
                            <span className="text-muted-foreground italic">Not provided</span>
                          );
                        })()}
                       </div>
                     </div>
                   )}

                   {/* Per-part review for graph_transformation */}
                   {(() => {
                     const isTransformation =
                       question.question_type === 'graph_transformation';
                     if (!showMarking || !isTransformation) return null;
                     const graphData = parseGraphQuestionData(
                       question.correct_answer ?? null,
                       (question as any).diagram_config ?? null,
                       question.question_type,
                     );
                     // Pull perPartResults from answer.markingData or feedback marker
                     let perPartResults: any[] = answer?.markingData?.perPartResults || [];
                     if (perPartResults.length === 0 && answer?.feedback) {
                       const m = answer.feedback.match(/<!--MARKING_DATA:(.*?)-->/);
                       if (m) {
                         try {
                           const md = JSON.parse(m[1]);
                           if (Array.isArray(md.perPartResults)) perPartResults = md.perPartResults;
                         } catch {}
                       }
                     }
                     const parts = graphData?.transformationConfig?.parts || [];
                     if (perPartResults.length === 0 && parts.length === 0) return null;
                     return (
                       <div className="mt-4 space-y-2">
                         {perPartResults.length > 0 && (
                           <>
                             <div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                               Part results
                             </div>
                             {perPartResults.map((part: any) => {
                               const earned = part.earned ?? part.marks ?? 0;
                               const max = part.max ?? part.maxMarks ?? 0;
                               const status = part.correct
                                 ? 'correct'
                                 : earned > 0
                                 ? 'partial'
                                 : 'incorrect';
                               const colour =
                                 status === 'correct'
                                   ? 'border-green-500/30 bg-green-500/10'
                                   : status === 'partial'
                                   ? 'border-orange-500/30 bg-orange-500/10'
                                   : 'border-destructive/30 bg-destructive/10';
                               return (
                                 <div
                                   key={part.partId}
                                   className={`rounded-lg border px-3 py-2 ${colour}`}
                                 >
                                   <div className="flex items-center justify-between">
                                     <span className="text-sm font-bold">
                                       Part ({part.partId})
                                     </span>
                                     <Badge variant="outline" className="text-xs">
                                       {earned}/{max} marks
                                     </Badge>
                                   </div>
                                   {part.feedback && (
                                     <div className="mt-1 text-xs text-muted-foreground">
                                       {part.feedback}
                                     </div>
                                   )}
                                 </div>
                               );
                             })}
                           </>
                         )}
                         {showMarking && parts.length > 0 && (
                           <div className="space-y-2">
                             {parts.map((part: any) => {
                               if (part.questionType !== 'sketch') return null;
                               const correctPoints =
                                 part.correctAnswer?.transformedPoints ?? [];
                               if (correctPoints.length === 0) return null;
                               return (
                                 <div
                                   key={part.id}
                                   className="rounded-lg border bg-muted/30 px-3 py-2"
                                 >
                                   <div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground mb-1">
                                     Part ({part.id}) — key points to hit
                                   </div>
                                   <div className="flex flex-wrap gap-1.5">
                                     {correctPoints.map((pt: any, i: number) => (
                                       <span
                                         key={i}
                                         className="rounded border bg-card px-2 py-0.5 font-mono text-xs"
                                       >
                                         ({pt.x}, {pt.y})
                                       </span>
                                     ))}
                                   </div>
                                   {part.correctAnswer?.markingFormula && (
                                     <div className="mt-1 font-mono text-[11px] text-muted-foreground">
                                       Formula: y = {part.correctAnswer.markingFormula}
                                     </div>
                                   )}
                                 </div>
                               );
                             })}
                           </div>
                         )}
                       </div>
                     );
                   })()}

                   {/* Correct chart for "draw a chart" questions — visible only after marking */}
                   {showKey && (() => {
                     const correctChart = getCorrectChartData(question);
                     if (!correctChart) return null;
                     return (
                       <div className="mt-4 p-3 rounded-lg border border-green-500/20 bg-green-500/5">
                         <div className="text-[11px] font-bold uppercase tracking-wider text-green-600 mb-2">
                           Correct chart
                         </div>
                         {isPieChartQuestion(correctChart) && <PieChart chartData={correctChart} />}
                         {isBarChartQuestion(correctChart) && <BarChart chartData={correctChart} />}
                         {isDataTableQuestion(correctChart) && <DataTableChart chartData={correctChart} />}
                         {isHistogramQuestion(correctChart) && <HistogramChart chartData={correctChart} />}
                         {isCumulativeFrequencyQuestion(correctChart) && <CumulativeFrequencyChart chartData={correctChart} />}
                         {isFrequencyPolygonQuestion(correctChart) && <FrequencyPolygonChart chartData={correctChart} />}
                         {isClimateChartQuestion(correctChart) && <ClimateChart chartData={correctChart} />}
                         {isBoxPlotQuestion(correctChart) && <BoxPlotChart chartData={correctChart} />}
                       </div>
                     );
                   })()}

                    {showMarking && answer?.feedback && (
                      <div>
                        <div className="text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground mb-1.5">Examiner's note</div>
                        <div className="border border-dashed border-border rounded-md px-3 py-2 text-sm text-foreground/85 leading-snug flex items-start gap-2">
                          <Sparkles className="w-3.5 h-3.5 text-primary flex-shrink-0 mt-0.5" />
                          <MarkingFeedback text={answer.feedback} />
                        </div>
                      </div>
                    )}

                    {/* MCQ Rationale / Insight Box — review mode only */}
                    {showKey && isMcq && question.rationale && (
                      <div className="border border-dashed border-border rounded-md px-3 py-2 flex items-start gap-2.5">
                        <Lightbulb className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                        <div>
                          <p className="text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground mb-0.5">Quick insight</p>
                          <p className="text-xs leading-relaxed text-foreground/85">{question.rationale}</p>
                        </div>
                      </div>
                    )}

                    {/* AI Explain for non-tutor exams */}
                    {!isTutorAssigned && showKey && (
                      <AIExplainPanel question={question} answer={answer} />
                    )}
                  </div>
                  </>}
                  {/* Bottom padding to prevent cutoff */}
                  <div className="pb-2" />
                </Card>
                </div>
              );
            })}
            {/* Extra bottom padding so last card isn't flush with footer */}
            <div className="pb-8" />
          </div>
        </div>
      </div>

      {selectedQuestionForFeedback && (
        <FeedbackThreadModal
          open={feedbackModalOpen}
          onOpenChange={setFeedbackModalOpen}
          examId={examId!}
          questionId={selectedQuestionForFeedback.id}
          questionNumber={selectedQuestionForFeedback.number}
        />
      )}

      {/* Content Disclaimer Footer */}
      <div className="border-t border-border bg-muted/30 py-3 px-6 text-center">
        <p className="text-xs text-muted-foreground">
          Original AI-generated content for educational practice. Not affiliated with or endorsed by any official examination board.
        </p>
      </div>
    </div>
  );
};

export default ExamReview;
