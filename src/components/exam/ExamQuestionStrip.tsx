/**
 * The row of question numbers under the exam top bar. Each number carries one
 * segment per part: green once answered, orange when there is working but no
 * final answer, grey when empty. Display only: the page decides what happens
 * when a number is chosen.
 */
import { useLayoutEffect, useRef } from 'react';
import { Flag } from 'lucide-react';
import { describeProgress, type PartState } from '@/lib/exam-presentation';

export interface StripQuestion {
  id: string;
  /** Shown on the button, e.g. "5". */
  number: string;
  parts: PartState[];
  flagged: boolean;
}

export function ExamQuestionStrip({ questions, current, onSelect }: {
  questions: StripQuestion[];
  current: number;
  onSelect: (index: number) => void;
}) {
  const strip = useRef<HTMLElement>(null);
  const shown = useRef(current);

  useLayoutEffect(() => {
    // Keep the open question in view without moving the page itself.
    const row = strip.current;
    const button = row?.children[current] as HTMLElement | undefined;
    if (row && button) row.scrollLeft = button.offsetLeft - (row.clientWidth - button.offsetWidth) / 2;
    if (shown.current === current) return;
    shown.current = current;
    // A new question starts at its top, not part-way down.
    document.documentElement.scrollTop = 0;
  }, [current]);

  return (
    <nav ref={strip} aria-label="Exam questions" className="exam-strip">
      {questions.map((q, index) => (
        <button
          key={q.id + ':' + index}
          type="button"
          aria-current={index === current ? 'true' : undefined}
          aria-label={`Go to question ${q.number}, ${describeProgress(q.parts)}${q.flagged ? ', flagged' : ''}`}
          onClick={() => { if (index !== current) onSelect(index); }}
        >
          <span className="exam-strip-number">
            {q.number}
            {q.flagged && <Flag aria-hidden className="h-3 w-3" fill="currentColor" />}
          </span>
          <span aria-hidden className="exam-strip-parts">
            {q.parts.map((state, i) => <span key={i} data-state={state} />)}
          </span>
        </button>
      ))}
    </nav>
  );
}
