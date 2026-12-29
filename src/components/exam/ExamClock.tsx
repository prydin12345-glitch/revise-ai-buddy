/**
 * The clock in the exam top bar. It opens on time left, and one click switches
 * between time left and time spent. An exam with no time limit only has time
 * spent, so there is nothing to switch. Display only.
 */
import { useState } from 'react';
import { Hourglass, Timer } from 'lucide-react';

export function ExamClock({ remaining, elapsed, format }: {
  /** Seconds left, or null when the exam has no time limit. */
  remaining: number | null;
  elapsed: number;
  format: (seconds: number) => string;
}) {
  const [spent, setSpent] = useState(false);
  if (remaining === null) {
    return <div className="exam-bar-timer" role="group" aria-label="Time spent"><Timer aria-hidden /><span>{format(elapsed)}</span></div>;
  }
  const Icon = spent ? Timer : Hourglass;
  return (
    <button type="button" className="exam-bar-timer" onClick={() => setSpent(!spent)}
      aria-label={spent ? `Time spent ${format(elapsed)}. Show time left` : `Time left ${format(remaining)}. Show time spent`}
      data-urgent={remaining <= 60 ? 'final' : remaining < 300 ? 'soon' : undefined}>
      <Icon aria-hidden /><span>{format(spent ? elapsed : remaining)}</span>
    </button>
  );
}
