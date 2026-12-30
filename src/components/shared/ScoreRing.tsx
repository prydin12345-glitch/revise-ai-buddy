/** A score circled by hand, as a teacher would. Its size and place come from the class. */
export function ScoreRing({ percent, className }: { percent: number; className: string }) {
  return (
    <span className={className}>
      <svg viewBox="0 0 70 52" preserveAspectRatio="none" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M50 7C35 1 12 5 6 19c-6 15 10 27 31 27 20 0 31-11 28-24C62 9 43 3 24 8" /></svg>
      {percent}%
    </span>
  );
}
