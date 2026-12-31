import { CircleHelp, Flag, Loader2 } from 'lucide-react';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { CreditQuote } from '@/components/CreditQuote';
import { toast } from '@/hooks/use-toast';
import { useCreditActionId } from '@/hooks/useCreditSummary';
import { supabase } from '@/integrations/supabase/client';
import type { Answer, Question } from '@/lib/exam-review-model';

/** An icon that opens a small box under it. Escape or a click elsewhere closes it, so only one is ever open. */
function IconBox({ name, icon, filled, children }: { name: string; icon: ReactNode; filled?: boolean; children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLSpanElement>(null), button = useRef<HTMLButtonElement>(null);
  const id = useId();
  const close = () => { setOpen(false); button.current?.focus(); };

  useEffect(() => {
    if (!open) return;
    root.current?.querySelector('textarea')?.focus();
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') { setOpen(false); button.current?.focus(); } };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape); };
  }, [open]);

  return (
    <span ref={root}>
      <button ref={button} type="button" className="rv-icon rv-tip" data-tip={name} aria-label={name} aria-expanded={open} aria-controls={open ? id : undefined} data-filled={filled || undefined} onClick={() => setOpen(!open)}>{icon}</button>
      {open && <div id={id} className="rv-box" role="dialog" aria-label={name}>{children(close)}</div>}
    </span>
  );
}

/** Asks for an explanation of one question. The question, answer and mark scheme go with it. */
export function ExplainButton({ question, answer }: { question: Question; answer?: Answer }) {
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [explanation, setExplanation] = useState<string | null>(null);
  const field = useId();

  const explanationActions = useCreditActionId();
  const handleAsk = async () => {
    if (!query.trim()) return;
    setLoading(true);
    setExplanation(null);
    try {
      const { data, error } = await supabase.functions.invoke('explain-answer', {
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
      toast({ title: 'Error', description: err.message || 'Failed to get explanation', variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  };

  return (
    <IconBox name="Explain this to me" icon={<CircleHelp aria-hidden="true" />}>
      {close => explanation ? <>
        <p className="rv-told" role="status">{explanation}</p>
        <div><button type="button" className="rv-quiet" onClick={() => { setExplanation(null); setQuery(''); }}>Ask another question</button><button type="button" className="rv-quiet" onClick={close}>Close</button></div>
      </> : <>
        <label htmlFor={field}>Explain this to me</label>
        <textarea id={field} rows={3} value={query} placeholder="What don’t you understand?" onChange={event => setQuery(event.target.value)} />
        <CreditQuote action="tutoring" busy={loading} />
        <div>
          <button type="button" className="rv-go" onClick={handleAsk} disabled={loading || !query.trim()}>{loading && <Loader2 className="animate-spin" aria-hidden="true" />}Ask</button>
          <button type="button" className="rv-quiet" onClick={close}>Close</button>
        </div>
      </>}
    </IconBox>
  );
}

/** Reports about marks, kept as drafts until the student leaves the page. See docs/exam-review.md. */
export interface MarkReports {
  /** The student's note for each reported question, by question id. */ notes: Record<string, string>;
  allowed?: (id:string) => boolean;
  opened?: (id:string) => boolean;
  save: (questionId: string, note: string) => void;
  undo: (questionId: string) => void;
}

export function ReportButton({ questionId, reports }: { questionId: string; reports: MarkReports }) {
  if (reports.allowed && !reports.allowed(questionId)) return null;
  if (reports.opened?.(questionId)) return <button type="button" className="rv-icon rv-tip" data-filled
    aria-label="Report opened" data-tip="Report opened" disabled><Flag aria-hidden="true" /></button>;
  const saved = reports.notes[questionId], reported = saved !== undefined;
  return (
    <IconBox name={reported ? 'Reported. Change or undo' : 'Marked wrong?'} icon={<Flag aria-hidden="true" />} filled={reported}>
      {close => <ReportForm saved={saved} onSave={note => { reports.save(questionId, note); close(); }} onUndo={() => { if (reported) reports.undo(questionId); close(); }} />}
    </IconBox>
  );
}

function ReportForm({ saved, onSave, onUndo }: { saved?: string; onSave: (note: string) => void; onUndo: () => void }) {
  const [note, setNote] = useState(saved ?? '');
  const field = useId(), reported = saved !== undefined;
  return <>
    <label htmlFor={field}>{reported ? 'You reported this mark' : 'Marked wrong?'}</label>
    <textarea id={field} rows={3} maxLength={4000} value={note} placeholder="What looks wrong?" onChange={event => setNote(event.target.value)} />
    <p>Sent when you leave this page. Your mark stays the same while it’s checked.</p>
    <div><button type="button" className="rv-go" onClick={() => onSave(note.trim())}>{reported ? 'Save' : 'Report'}</button><button type="button" className="rv-quiet" onClick={onUndo}>{reported ? 'Undo report' : 'Cancel'}</button></div>
  </>;
}

