import { useId, type ReactNode } from "react";
import { Check, ChevronDown, FileText } from "lucide-react";
import { cn } from "@/lib/utils";

const STEPS = [
  { id: "syllabus", label: "Syllabus" },
  { id: "assessment", label: "Assessment" },
  { id: "read", label: "Read" },
  { id: "review", label: "Review" },
] as const;

export type AssessmentProfileStep = (typeof STEPS)[number]["id"];

interface RailProps {
  step: AssessmentProfileStep;
  onStepChange?: (step: AssessmentProfileStep) => void;
  disabled?: boolean;
  className?: string;
}

export function AssessmentProfileWizardRail({
  step,
  onStepChange,
  disabled,
  className,
}: RailProps) {
  const activeIndex = STEPS.findIndex(({ id }) => id === step);

  return (
    <nav aria-label="Profile build progress" className={cn("shrink-0", className)}>
      <ol className="grid grid-cols-4 divide-x divide-border rounded-xl border border-border bg-card">
        {STEPS.map(({ id, label }, index) => {
          const current = id === step;
          const complete = index < activeIndex;
          const content = (
            <>
              <span
                aria-hidden="true"
                className={cn(
                  "grid size-5 shrink-0 place-items-center rounded-full bg-muted text-[10px] font-semibold sm:size-6 sm:text-xs",
                  complete && "bg-primary/10 text-primary",
                  current && "bg-primary text-primary-foreground",
                )}
              >
                {complete ? <Check className="size-3" /> : index + 1}
              </span>
              <span className="min-w-0">{label}</span>
            </>
          );
          const itemClass = cn(
            "flex min-h-12 w-full flex-col items-center justify-center gap-1 px-1.5 py-2 text-center text-[10px] font-medium sm:min-h-14 sm:flex-row sm:gap-2 sm:px-2.5 sm:text-xs",
            index === 0 && "rounded-l-xl",
            index === STEPS.length - 1 && "rounded-r-xl",
            current ? "bg-primary/10 text-foreground" : "text-muted-foreground",
          );

          return (
            <li key={id} className="min-w-0" aria-current={current ? "step" : undefined}>
              {complete && onStepChange ? (
                <button
                  type="button"
                  aria-label={`Back to ${label}`}
                  disabled={disabled}
                  onClick={() => onStepChange(id)}
                  className={cn(
                    itemClass,
                    "transition-colors hover:bg-muted focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none",
                  )}
                >
                  {content}
                </button>
              ) : (
                <span className={itemClass}>{content}</span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

export function AssessmentProfileWizard({
  children,
  summary,
  className,
  ...rail
}: RailProps & { children: ReactNode; summary?: ReactNode }) {
  return (
    <div className={cn("min-w-0 space-y-4", className)}>
      <AssessmentProfileWizardRail {...rail} />
      <div className={cn(
        "grid min-w-0 gap-4",
        summary && "lg:grid-cols-[minmax(0,1fr)_minmax(9rem,28%)] lg:items-start",
      )}>
        <div className="min-w-0">{children}</div>
        {summary}
      </div>
    </div>
  );
}

export function AssessmentProfileStepHeading({
  title,
  description,
  id,
}: {
  title: string;
  description?: ReactNode;
  id?: string;
}) {
  return (
    <div className="space-y-1.5">
      <h2 id={id} tabIndex={-1} className="text-xl font-semibold tracking-tight sm:text-2xl">
        {title}
      </h2>
      {description && <p className="text-sm leading-relaxed text-muted-foreground">{description}</p>}
    </div>
  );
}

export interface AssessmentProfileChoice {
  id: string;
  label: string;
  code?: string | null;
  detail?: string | null;
  group?: string;
  disabled?: boolean;
}

export function AssessmentProfileChoices({
  options,
  selectedId,
  onSelect,
  disabled,
  label = "Choose an assessment",
}: {
  options: readonly AssessmentProfileChoice[];
  selectedId?: string | null;
  onSelect: (id: string) => void;
  disabled?: boolean;
  label?: string;
}) {
  const group = useId();
  const optionLabel = (option: AssessmentProfileChoice) =>
    [option.label, option.detail].filter(Boolean).join(" · ");

  if (options.length > 8) {
    const groups = new Map<string, AssessmentProfileChoice[]>();
    for (const option of options) {
      const title = option.group ?? "";
      const choices = groups.get(title) ?? [];
      choices.push(option);
      groups.set(title, choices);
    }
    const selectOptions = (choices: AssessmentProfileChoice[]) => choices.map(option => (
      <option key={option.id} value={option.id} disabled={option.disabled}>{optionLabel(option)}</option>
    ));
    return <div className="grid min-w-0 gap-1.5">
      <label htmlFor={group} className="text-sm font-medium">{label}</label>
      <select id={group} value={selectedId ?? ""} onChange={event => onSelect(event.target.value)} disabled={disabled}
        className="h-11 w-full min-w-0 rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <option value="" disabled>Select an assessment</option>
        {[...groups].map(([title, choices]) => title
          ? <optgroup key={title} label={title}>{selectOptions(choices)}</optgroup>
          : selectOptions(choices))}
      </select>
    </div>;
  }

  return (
    <fieldset disabled={disabled} className="grid min-w-0 gap-2">
      <legend className="sr-only">{label}</legend>
      {options.map((option) => {
        const selected = option.id === selectedId;
        return (
          <label
            key={option.id}
            className={cn(
              "flex min-h-12 cursor-pointer items-center gap-3 rounded-lg border border-border bg-card px-3 py-2.5 transition-colors hover:border-primary/60 focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2 focus-within:ring-offset-background",
              selected && "border-primary/70 bg-primary/[0.06]",
              (disabled || option.disabled) && "pointer-events-none opacity-70",
            )}
          >
            <input
              type="radio"
              name={group}
              value={option.id}
              checked={selected}
              disabled={option.disabled}
              onChange={() => onSelect(option.id)}
              className="size-4 shrink-0 accent-primary focus-visible:outline-none"
            />
            <span className="min-w-0">
              <span className="block break-words text-sm font-semibold leading-snug">{option.label}</span>
              {(option.code || option.detail) && (
                <span className="mt-1 block break-words text-xs text-muted-foreground">
                  {[option.code, option.detail].filter(Boolean).join(" · ")}
                </span>
              )}
            </span>
          </label>
        );
      })}
    </fieldset>
  );
}

export function AssessmentProfileOptionalDetails({
  children,
  title = "Edit assessment details",
}: {
  children: ReactNode;
  title?: string;
}) {
  return (
    <details className="group rounded-lg border border-border bg-card">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-3 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
        {title}
        <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180 motion-reduce:transition-none" />
      </summary>
      <div className="min-w-0 space-y-3 border-t border-border p-3">{children}</div>
    </details>
  );
}

export function AssessmentProfileReadScope({
  assessment,
  source,
  description,
}: {
  assessment: string;
  source?: string;
  description?: ReactNode;
}) {
  return (
    <div className="flex min-w-0 gap-3 rounded-lg border border-primary/20 bg-primary/[0.06] p-3">
      <FileText aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-primary" />
      <div className="min-w-0 space-y-1">
        <p className="break-words text-sm font-semibold">{assessment}</p>
        {source && <p className="break-words text-xs text-muted-foreground">{source}</p>}
        {description && <p className="text-sm leading-relaxed text-muted-foreground">{description}</p>}
      </div>
    </div>
  );
}

export function AssessmentProfileSummary({
  rows,
}: {
  rows: readonly { label: string; value: ReactNode }[];
}) {
  return (
    <aside aria-label="Build summary" className="min-w-0 rounded-xl border border-border bg-card p-3.5">
      <h3 className="text-sm font-semibold">Build summary</h3>
      <dl className="mt-2 grid grid-cols-2 gap-x-3 divide-y-0 lg:grid-cols-1 lg:divide-y lg:divide-border">
        {rows.map(({ label, value }) => (
          <div key={label} className="min-w-0 py-1.5">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="break-words text-sm font-medium">{value}</dd>
          </div>
        ))}
      </dl>
    </aside>
  );
}
