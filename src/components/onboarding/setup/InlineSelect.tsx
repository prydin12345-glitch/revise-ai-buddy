import type { ReactNode } from "react";

interface InlineSelectProps {
  label: string;
  value: string;
  /** What is shown now. It sets the width, so the sentence around it reads naturally. */
  shown: string;
  onChange(value: string): void;
  children: ReactNode;
}

/** A drop-down that sits inside a sentence. */
export function InlineSelect({ label, value, shown, onChange, children }: InlineSelectProps) {
  return (
    <span className="setup-inline">
      <span aria-hidden="true">{shown}</span>
      <select aria-label={label} value={value} onChange={event => onChange(event.target.value)}>{children}</select>
    </span>
  );
}
