import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, ArrowRight, CheckCircle2, Circle, Clock, Lock, Pencil, PenLine, Sparkles } from 'lucide-react';
import type { FrozenQuestion } from '@/components/exam/FrozenAnswer';
import { QuestionSources } from '@/components/exam/QuestionSources';
import { CreditQuote } from '@/components/CreditQuote';
import { MathRenderer } from '@/components/MathRenderer';
import { Button } from '@/components/ui/button';

type Part = FrozenQuestion & {
  id: string;
  question_number: string;
  question_text: string;
  marks: number;
};

function SubmissionHeader({ title, time }: { title: string; time?: string }) {
  return (
    <header className="sticky top-0 z-20 border-b bg-card">
      <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3 sm:px-8">
        <span className="hidden shrink-0 rounded-lg bg-primary px-2.5 py-1 font-semibold text-primary-foreground sm:block">E</span>
        <span className="min-w-0 flex-1 truncate text-sm font-semibold">{title}</span>
        {time && <span className="inline-flex shrink-0 items-center gap-2 rounded-lg bg-muted px-3 py-2 text-sm font-semibold tabular-nums" role="timer">
          <Clock className="h-4 w-4" aria-hidden />{time}
        </span>}
      </div>
    </header>
  );
}

type ReviewProps<T extends Part> = {
  title: string;
  time?: string;
  questions: T[];
  totalMarks: number;
  summary?: ReactNode;
  answered: (question: T) => boolean;
  renderAnswer: (question: T) => ReactNode;
  onEdit: (question: T) => void;
  onBack: () => void;
  onReady: () => void;
  disabled: boolean;
};

export function ExamSubmissionReview<T extends Part>(props: ReviewProps<T>) {
  const { questions, totalMarks, answered, renderAnswer } = props;
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    heading.current?.scrollIntoView({ block: 'start' });
  }, []);
  const count = questions.filter(answered).length;
  return (
    <div className="examly-assessment flex min-h-dvh flex-col bg-muted/30">
      <SubmissionHeader title={props.title} time={props.time} />
      <main aria-labelledby="review-heading" className="mx-auto w-full max-w-5xl flex-1 space-y-5 px-4 py-6 sm:px-8">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 ref={heading} tabIndex={-1} id="review-heading" className="scroll-mt-24 text-2xl font-bold tracking-tight outline-none sm:text-3xl">Review your answers</h1>
            <p className="mt-1 text-sm text-muted-foreground">You can still edit your work.{props.time && ' Your timer is running.'}</p>
          </div>
          <div className="rounded-lg border bg-card px-3 py-2 text-sm font-medium tabular-nums">
            {count} of {questions.length} answered · {totalMarks} marks
          </div>
        </div>
        {props.summary}
        {questions.map(question => {
          const hasAnswer = answered(question);
          return (
            <article key={question.id} aria-labelledby={'review-' + question.id} className="rounded-xl border bg-card shadow-sm">
              <header className="flex flex-wrap items-center gap-2 border-b px-4 py-3 sm:gap-4 sm:px-6">
                <h2 id={'review-' + question.id} className="font-bold">Q{question.question_number}</h2>
                <span className="text-sm text-muted-foreground">{question.marks} {question.marks === 1 ? 'mark' : 'marks'}</span>
                <span className={'inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium ' +
                  (hasAnswer ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : 'bg-orange-500/10 text-orange-800 dark:text-orange-300')}>
                  {hasAnswer ? <CheckCircle2 size={14} aria-hidden /> : <Circle size={14} aria-hidden />}
                  {hasAnswer ? 'Answered' : 'Unanswered'}
                </span>
                <Button type="button" variant="outline" size="sm" className="ml-auto" onClick={() => props.onEdit(question)}
                  aria-label={'Edit question ' + question.question_number}><Pencil className="mr-1.5 h-3.5 w-3.5" />Edit</Button>
              </header>
              <div className="space-y-4 p-4 [overflow-wrap:anywhere] sm:p-6">
                <div className="overflow-x-auto text-sm"><MathRenderer content={question.question_text} /></div>
                <QuestionSources question={question} />
                <div className="space-y-2 overflow-x-auto rounded-lg bg-muted/40 p-4">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Your answer</h3>
                  {hasAnswer ? renderAnswer(question) : <p className="text-sm text-muted-foreground">No response entered.</p>}
                </div>
              </div>
            </article>
          );
        })}
      </main>
      <footer className="sticky bottom-0 z-20 border-t bg-card pb-[env(safe-area-inset-bottom)]">
        <div className="mx-auto flex max-w-5xl flex-wrap justify-between gap-2 px-4 py-3 sm:px-8">
          <Button variant="outline" onClick={props.onBack}><ArrowLeft className="mr-1 h-4 w-4" />Back to exam</Button>
          <Button onClick={props.onReady} disabled={props.disabled}>Ready to submit<ArrowRight className="ml-1 h-4 w-4" /></Button>
        </div>
      </footer>
    </div>
  );
}

type MethodProps = {
  title: string;
  time?: string;
  locked: boolean;
  canSelfMark: boolean;
  includesDrawings: boolean;
  onChoose: (method: 'ai' | 'self') => void;
  onBack: () => void;
  disabled: boolean;
};

export function MarkingMethodPicker(props: MethodProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    heading.current?.scrollIntoView({ block: 'start' });
  }, []);
  return (
    <div className="min-h-dvh bg-muted/30">
      <SubmissionHeader title={props.title} time={props.time} />
      <main className="mx-auto max-w-3xl space-y-5 px-4 py-6 sm:px-8 sm:py-12">
        <h1 ref={heading} tabIndex={-1} className="scroll-mt-24 text-2xl font-bold tracking-tight outline-none sm:text-3xl">Choose how to mark your exam</h1>
        <p className="flex items-start gap-2 text-sm text-muted-foreground"><Lock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          {props.locked ? 'Your answers are locked. No marking credits have been used.'
            : 'Choosing a method submits your exam. You cannot edit answers or change question choices afterwards.'}
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          <section className="flex min-w-0 flex-col gap-3 rounded-xl border bg-card p-5 shadow-sm">
            <Sparkles className="text-primary" aria-hidden />
            <h2 className="text-lg font-bold">AI marking</h2>
            <p className="text-sm text-muted-foreground">Get marks and feedback on your answers.{props.includesDrawings && ' You’ll score your saved diagrams after submission.'}</p>
            <CreditQuote action="exam_marking" />
            <Button className="mt-auto" disabled={props.disabled} onClick={() => props.onChoose('ai')}>Choose AI marking</Button>
          </section>
          <section className="flex min-w-0 flex-col gap-3 rounded-xl border bg-card p-5 shadow-sm">
            <PenLine className="text-primary" aria-hidden />
            <h2 className="text-lg font-bold">Self-marking</h2>
            <p className="text-sm text-muted-foreground">{props.canSelfMark
              ? 'Compare your answers with the mark scheme. You can save your marks and finish later.'
              : 'Your tutor has not released the marking criteria for this exam.'}</p>
            <p className="text-sm font-medium">0 credits</p>
            <Button variant="outline" className="mt-auto" disabled={props.disabled || !props.canSelfMark}
              onClick={() => props.onChoose('self')}>Choose self-marking</Button>
          </section>
        </div>
        <Button variant="ghost" onClick={props.onBack}><ArrowLeft className="mr-2 h-4 w-4" />{props.locked ? 'Back to my exams' : 'Back to review'}</Button>
      </main>
    </div>
  );
}

// The existing AI marking route accepts a self-score for saved drawings.
// This screen is only mounted after the server has locked the whole submission.
export type FrozenDrawing = Part & { image: string; criteria?: string; increment?: number };
export function DrawingScores({ drawings, onBack, onComplete }: {
  drawings: FrozenDrawing[];
  onBack: () => void;
  onComplete: (scores: Record<string, number>) => void;
}) {
  const [scores, setScores] = useState<Record<string, number>>({});
  return (
    <main className="mx-auto max-w-3xl space-y-5 p-4 sm:p-8">
      <h1 className="text-2xl font-bold">Score your submitted drawings</h1>
      <p className="text-sm text-muted-foreground">Your answers are locked. Score each drawing before marking the rest of your exam.</p>
      {drawings.map(q => (
        <section className="space-y-3 rounded-xl border bg-card p-5" key={q.id}>
          <h2 className="font-bold">Question {q.question_number}</h2>
          <MathRenderer content={q.question_text} />
          <img src={q.image} className="max-w-full rounded-lg border bg-white" alt={'Your drawing for question ' + q.question_number} />
          {q.criteria && <div className="rounded-lg bg-muted p-3"><MathRenderer content={q.criteria} /></div>}
          <label className="flex items-center justify-between gap-2 text-sm">Marks out of {q.marks}
            <select className="rounded-md border bg-card px-3 py-2" value={scores[q.id] ?? ''}
              onChange={e => setScores(prev => ({ ...prev, [q.id]: Number(e.target.value) }))}>
              <option value="" disabled>Choose marks</option>
              {Array.from({ length: Math.round(q.marks / (q.increment ?? 1)) + 1 }, (_, i) => {
                const mark = Number((i * (q.increment ?? 1)).toFixed(2));
                return <option key={i} value={mark}>{mark}</option>;
              })}
            </select>
          </label>
        </section>
      ))}
      <CreditQuote action="exam_marking" />
      <div className="flex flex-wrap justify-between gap-3">
        <Button variant="outline" onClick={onBack}>Back</Button>
        <Button disabled={drawings.some(q => scores[q.id] === undefined)} onClick={() => onComplete(scores)}>Continue with AI marking</Button>
      </div>
    </main>
  );
}
