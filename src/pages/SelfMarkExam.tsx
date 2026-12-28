import { useRefreshExamProgress } from "@/hooks/useRefreshExamProgress";
import { useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ArrowRight, BookOpen, CheckCircle2, Cloud, Loader2, LockKeyhole, PenLine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { MathRenderer } from "@/components/MathRenderer";
import { FrozenAnswer, type FrozenQuestion, type FrozenResponse } from "@/components/exam/FrozenAnswer";
import { comprehensionInsertFigures } from "@/lib/biology-comprehension";
import { QuestionSources, ReviewBooklet } from "@/components/exam/QuestionSources";
import { responseKeyLines } from "@/lib/response-view";
import { supabase } from "@/integrations/supabase/client";

type Scores = Record<string, number>;
type Part = FrozenQuestion & {
  question_number: string;
  marks: number;
  answerPresent: boolean;
  selfCriteria: string;
  scoreIncrement: number;
  has_math?: boolean;
  question_latex?: string;
  figure_urls?: string[];
};
type Paper = {
  questions: Part[];
  insertFigures?: unknown[];
  existingAnswers: (FrozenResponse & { question_id: string })[];
  selfTotalMarks: number;
  languageMarks?: number;
  writtenLanguageEvidence?: boolean;
  submission: { status: string; marking_method: string; self_mark_revision: number; self_marks: Scores };
};

function Award({ label, maximum, step, value, onAward }: {
  label: string; maximum: number; step: number; value?: number; onAward: (score: number) => void;
}) {
  // Build the permitted list from whole hundredths, never floating point increments.
  const count = Math.round(maximum * 100) / Math.round(step * 100);
  const score = (n: number) => n * Math.round(step * 100) / 100;
  const shortcut = (n: number, text: string) => (
    <Button type="button" key={n} aria-pressed={value === n} aria-label={label + " · " + n + " marks"}
      variant={value === n ? "default" : "outline"} className="min-h-11 min-w-11 tabular-nums"
      onClick={() => onAward(n)}>{text}</Button>
  );
  return <div role="group" aria-label={"Award marks for " + label} className="flex flex-wrap items-center gap-2">
    <span className="mr-auto w-full text-sm font-medium sm:w-auto">Award marks</span>
    {count <= 7 ? Array.from({ length: count + 1 }, (_, i) => shortcut(score(i), String(score(i)))) : <>
      {shortcut(0, "Zero")}
      <select value={value ?? ""} aria-label={"Marks for " + label}
        className="h-11 rounded-md border border-input bg-background px-2 text-sm"
        onChange={event => onAward(Number(event.target.value))}>
        <option value="" disabled>Choose marks</option>
        {Array.from({ length: count + 1 }, (_, i) => <option key={i} value={score(i)}>{score(i)} / {maximum}</option>)}
      </select>
      {shortcut(maximum, "Full marks")}
    </>}
  </div>;
}

function Criteria({ question }: { question: Part }) {
  if (question.response_definition && question.response_key) {
    return <ul className="space-y-2">{responseKeyLines(question.response_definition, question.response_key).map((line, i) =>
      <li key={i}><MathRenderer content={line} /></li>)}</ul>;
  }
  return question.selfCriteria
    ? <MathRenderer content={question.selfCriteria} hasMath={question.has_math} />
    : <p className="text-sm text-muted-foreground">No marking criteria were supplied for this question.</p>;
}

function markingUnits(paper: Paper) {
  const units = paper.questions.map(q => ({ id: q.id, blank: !q.answerPresent }));
  if (paper.languageMarks) units.push({
    id: "__language", blank: !(paper.writtenLanguageEvidence ?? paper.questions.some(q => q.answerPresent && q.question_type !== "mcq")),
  });
  return units;
}

function MarkingSheet({ paper, examId, reload }: { paper: Paper; examId: string; reload: () => void }) {
  const navigate = useNavigate();
  const refreshProgress = useRefreshExamProgress();
  const units = markingUnits(paper);
  const answers = new Map(paper.existingAnswers.map(answer => [answer.question_id, answer]));
  const [scores, setScores] = useState<Scores>(() => ({
    ...paper.submission.self_marks,
    ...Object.fromEntries(units.filter(unit => unit.blank).map(unit => [unit.id, 0])),
  }));
  const [saving, setSaving] = useState(false);
  const [closing, setClosing] = useState(false);
  const [problem, setProblem] = useState<"save" | "conflict" | "finish" | null>(null);
  const revision = useRef(paper.submission.self_mark_revision);
  const desired = useRef(scores);
  const saved = useRef(units.every(unit => !unit.blank || paper.submission.self_marks[unit.id] === 0)
    ? scores : paper.submission.self_marks);
  const inflight = useRef<Promise<boolean> | null>(null);
  const writing = useRef<Scores | null>(null);
  const closingRef = useRef(false);
  const total = paper.selfTotalMarks;
  const language = paper.languageMarks ?? 0;
  const completed = units.filter(u => scores[u.id] !== undefined).length;
  const rawCents = paper.questions.reduce((sum, q) => sum + Math.round((scores[q.id] ?? 0) * 100), 0);
  const weightedCents = language ? Math.round(rawCents * (total - language) / total) : rawCents;
  const currentScore = (weightedCents + (scores.__language ?? 0) * 100) / 100;
  const blocked = problem === "conflict";

  useEffect(() => {
    if (!saving && problem !== "save") return;
    const guard = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, [saving, problem]);

  // Send at most one snapshot at a time. If an acknowledgement was lost, replay
  // that exact snapshot before sending later edits with the next revision.
  function flush(): Promise<boolean> {
    if (inflight.current) return inflight.current;
    setProblem(null);
    setSaving(true);
    async function drain() {
      while (desired.current !== saved.current) {
        const marks = writing.current ?? desired.current;
        writing.current = marks;
        const { data, error } = await supabase.functions.invoke("submit-exam", {
          body: { examId, method: "save_self", revision: revision.current, marks },
        });
        if (error?.context?.status === 409 || data?.conflict) {
          setProblem("conflict");
          return false;
        }
        if (error || !data?.success || !Number.isInteger(data.revision)) throw Error("Save failed");
        revision.current = data.revision;
        saved.current = marks;
        writing.current = null;
      }
      return true;
    }
    inflight.current = drain().catch(() => {
      setProblem("save");
      return false;
    }).finally(() => {
      inflight.current = null;
      setSaving(false);
    });
    return inflight.current;
  }

  const award = (id: string, value: number) => {
    if (closingRef.current || blocked || desired.current[id] === value) return;
    desired.current = { ...desired.current, [id]: value };
    setScores(desired.current);
    void flush();
  };

  async function leave(finish: boolean) {
    if (closingRef.current || blocked || (finish && completed !== units.length)) return;
    closingRef.current = true;
    setClosing(true);
    try {
      if (!await flush()) return;
      if (!finish) {
        await refreshProgress();
        return navigate("/my-exams");
      }
      const { data, error } = await supabase.functions.invoke("submit-exam", {
        body: { examId, method: "finish_self", revision: revision.current },
      });
      if (error?.context?.status === 409) return setProblem("conflict");
      if (error || !data?.success) throw Error("Finish failed");
      await refreshProgress();
      navigate("/exam/" + examId + "/review", {replace: true});
    } catch {
      setProblem("finish");
    } finally {
      setClosing(false);
      closingRef.current = false;
    }
  }

  return <div className="examly-assessment min-h-dvh bg-muted/30">
    <header className="sticky top-0 z-20 border-b bg-card">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 sm:px-8">
        <span className="hidden rounded-lg bg-primary px-2.5 py-1 font-semibold text-primary-foreground sm:block">E</span>
        <div className="mr-auto">
          <h1 className="text-xl font-semibold tracking-tight">Self-marking</h1>
          <p className="text-xs text-muted-foreground">{completed} of {units.length} marked</p>
        </div>
        <div className="text-right">
          <p className="font-semibold tabular-nums" aria-live="polite">{currentScore} / {total}</p>
          <p className="text-xs text-muted-foreground">Running total</p>
        </div>
        <Button variant="outline" className="min-h-11" disabled={closing || blocked} onClick={() => void leave(false)}>Save and exit</Button>
        <progress className="h-1 w-full accent-primary" value={completed} max={units.length || 1} aria-label="Self-marking progress" />
        {problem && <div role="alert" className="flex w-full flex-wrap items-center justify-between gap-2 text-sm text-destructive">
          <span>{blocked ? "Marks changed in another session. Reload the latest saved marks."
            : problem === "save" ? "Your latest marks haven’t saved. Keep this page open and retry."
              : "Could not confirm the result. Check your saved submission before retrying."}</span>
          <Button size="sm" variant="outline" onClick={problem === "save" ? () => void flush() : reload}>
            {problem === "save" ? "Retry saving" : "Reload saved marks"}
          </Button>
        </div>}
      </div>
    </header>
    <main className="mx-auto w-full max-w-5xl space-y-5 px-4 py-6 sm:px-8">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
        <span className="inline-flex items-center gap-2"><LockKeyhole size={15} />Submitted answers are locked · 0 credits</span>
        {!problem && <span role="status" className="inline-flex items-center gap-2">
          {saving ? <><Loader2 size={16} className="animate-spin" /> Saving marks…</> : <><Cloud size={16} /> {revision.current > 0 ? "Marks saved" : "Ready to mark"}</>}
        </span>}
      </div>
      <p className="text-sm">Compare each response with the mark scheme. You can change your marks until you finish. Unanswered questions receive zero.</p>
      <ReviewBooklet figures={[...(paper.insertFigures ?? []), ...comprehensionInsertFigures(paper.questions)]} />
      {!paper.questions.length && <p className="rounded-xl border bg-card p-5">No optional questions were selected. Your result will be zero out of {total}.</p>}
      <fieldset className="min-w-0 space-y-5" disabled={closing || blocked}>
        <legend className="sr-only">Question marks</legend>
        {paper.questions.map(q => {
          const label = "Q" + q.question_number;
          return <article key={q.id} aria-label={label} className="overflow-hidden rounded-xl border bg-card shadow-sm [overflow-wrap:anywhere]">
            <div className="space-y-3 p-4 sm:p-6">
              <div className="flex items-center gap-3 text-sm">
                <h2 className="text-lg font-bold">{label}</h2>
                <span className="text-muted-foreground">{q.marks} {q.marks === 1 ? "mark" : "marks"}</span>
                <span className="ml-auto inline-flex items-center gap-1.5 rounded-md bg-muted px-2 py-1 font-medium tabular-nums">
                  {scores[q.id] != null && <CheckCircle2 size={15} className="text-emerald-600" />}
                  {scores[q.id] ?? "—"} / {q.marks}
                </span>
              </div>
              <div className="max-w-full space-y-3 overflow-x-auto">
                <MathRenderer question={q} content={q.question_text} hasMath={q.has_math} latex={q.question_latex} />
                <QuestionSources question={q} />
              </div>
            </div>
            <div className="grid border-y md:grid-cols-2 md:divide-x">
              <section className="min-w-0 space-y-3 p-4 sm:p-6">
                <h3 className="flex items-center gap-2 text-sm font-semibold"><PenLine size={16} />Your answer</h3>
                {q.answerPresent ? <FrozenAnswer question={q} answer={answers.get(q.id)} /> :
                  <p className="text-sm text-muted-foreground">Unanswered · 0 marks</p>}
              </section>
              <section className="min-w-0 space-y-3 overflow-x-auto border-t bg-primary/[0.035] p-4 sm:p-6 md:border-t-0">
                <h3 className="flex items-center gap-2 text-sm font-semibold text-primary"><BookOpen size={16} />Mark scheme</h3>
                <Criteria question={q} />
              </section>
            </div>
            {q.answerPresent && <div className="p-4"><Award label={label} maximum={q.marks} step={q.scoreIncrement}
              value={scores[q.id]} onAward={mark => award(q.id, mark)} /></div>}
          </article>;
        })}
        {language > 0 && <article className="space-y-3 rounded-xl border bg-card p-5 shadow-sm">
          <h2 className="text-lg font-semibold">Language quality across the paper</h2>
          <p className="text-sm">Judge the clarity and accuracy of the written language once. The question marks are weighted to {total - language} before adding up to {language} language marks.</p>
          <p className="text-sm font-medium tabular-nums">Questions {rawCents / 100} / {total} · Weighted {weightedCents / 100} / {total - language}</p>
          {units.find(u => u.id === "__language")?.blank ? <p>No written responses · 0 marks</p> :
            <Award label="Language quality" maximum={language} step={1} value={scores.__language} onAward={value => award("__language", value)} />}
        </article>}
      </fieldset>
      <footer className="flex flex-wrap items-center justify-between gap-4 rounded-xl border bg-card p-5">
        <div>
          <h2 className="font-semibold tabular-nums">Total {currentScore} / {total}</h2>
          <p className="text-sm text-muted-foreground">{completed < units.length ? "Choose a score for each remaining response." : "This result will be recorded as self-marked."}</p>
        </div>
        <Button className="min-h-11 w-full gap-2 sm:w-auto" onClick={() => void leave(true)}
          disabled={completed !== units.length || closing || blocked}>
          {closing ? "Saving…" : "Finish self-marking"} <ArrowRight size={16} />
        </Button>
      </footer>
    </main>
  </div>;
}

function LoadSheet({ examId }: { examId: string }) {
  const navigate = useNavigate();
  const [paper, setPaper] = useState<Paper | null>(null);
  const [error, setError] = useState(false);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let active = true;
    setPaper(null);
    setError(false);
    async function load() {
      const { data, error } = await supabase.functions.invoke<Paper>("get-exam-questions", {body:{ examId, selfMarking:true }});
      if (!active) return;
      if (error || !data?.submission) throw Error("Loading failed");
      const s = data.submission;
      if (s.status === "graded" || s.status === "marking") return navigate("/exam/" + examId + "/review", {replace:true});
      if (s.marking_method !== "self" || s.status !== "submitted") return navigate("/exam/" + examId + "/live", {replace:true});
      setPaper(data);
    }
    void load().catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [examId, navigate, reload]);

  if (paper) return <MarkingSheet paper={paper} examId={examId} reload={() => setReload(i => i + 1)} />;
  return <main className="mx-auto flex min-h-dvh max-w-lg flex-col items-center justify-center gap-4 p-6 text-center">
    {error ? <>
      <h1 className="text-xl font-semibold">Could not open self-marking</h1>
      <p>Check your connection and return to the exam to confirm its submission status.</p>
      <Button onClick={() => setReload(i => i + 1)}>Try again</Button>
      <Button variant="outline" onClick={() => navigate("/exam/" + examId + "/live")}>Return to exam</Button>
    </> : <p role="status">Loading your submission…</p>}
  </main>;
}

export default function SelfMarkExam() {
  const { examId } = useParams();
  return <LoadSheet key={examId} examId={examId!} />;
}
