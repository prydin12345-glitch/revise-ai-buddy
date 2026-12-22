import { useRef, useState, type ReactNode } from "react";
import { ArrowRight, Check, ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ExamChoiceSection } from "@/hooks/useExamQuestionChoices";

interface Part {
  id: string;
  question_number: string;
  marks: number;
  topic_tag?: string | null;
}

interface Props<Q extends Part> {
  groups: { id: string; questions: Q[] }[];
  sections: ExamChoiceSection[];
  selected: Set<string>;
  route: string[];
  current?: string;
  returning: boolean;
  readOnly: boolean;
  locked: boolean;
  saving: boolean;
  hasDraft: (question: Q) => boolean;
  select: (id: string, replace?: string) => boolean;
  remove: (id: string) => boolean;
  goTo: (id: string) => void;
  renderPart: (question: Q) => ReactNode;
  insert?: ReactNode;
}

const countLabel = (n: number) => ["zero", "one", "two", "three", "four", "five", "six"][n] ?? String(n);
const marksLabel = (n: number) => `${n} ${n === 1 ? "mark" : "marks"}`;

function partLabel(part: Part, parent: string, i: number) {
  const number = part.question_number;
  const suffix = number.startsWith(parent) ? number.slice(parent.length).trim() : number;
  if (!suffix) return `(${String.fromCharCode(97 + i)})`;
  return /^[a-z]$/i.test(suffix) ? `(${suffix})` : suffix;
}

/** A preview has its own cursor. Only the explicit footer actions can edit the route. */
export function ExamChoicesScreen<Q extends Part>({
  groups, sections, selected, route, current, returning, readOnly, locked, saving,
  hasDraft, select, remove, goTo, renderPart, insert,
}: Props<Q>) {
  const [preview, setPreview] = useState(() =>
    sections.some(s => s.parentIds.includes(current ?? "")) ? current! : sections[0].parentIds[0]);
  const [partIndex, setPartIndex] = useState(0);
  const [previous, setPrevious] = useState<string>();
  const previewHeading = useRef<HTMLHeadingElement>(null);
  const optionButtons = useRef(new Map<string, HTMLButtonElement>());
  const options = new Map(groups.map(({ id, questions }) => [id, {
    questions,
    topic: questions.find(q => q.topic_tag?.trim())?.topic_tag?.trim(),
    marks: questions.reduce((n, q) => n + q.marks, 0),
    draft: questions.some(hasDraft),
  }]));
  const section = sections.find(s => s.parentIds.includes(preview)) ?? sections[0];
  const chosen = section.parentIds.filter(id => selected.has(id));
  const full = chosen.length === section.answerCount;
  const isSelected = selected.has(preview);
  const option = options.get(preview);
  const part = option?.questions[partIndex];
  const replaced = !isSelected && full && section.answerCount === 1 ? chosen[0] : undefined;
  const compulsory = route.filter(id => !selected.has(id));
  const back = current && route.includes(current) ? current : route[0];
  const browse = (id: string, index = 0) => {
    setPreview(id);
    setPartIndex(index);
    requestAnimationFrame(() => {
      previewHeading.current?.focus({ preventScroll: true });
      previewHeading.current?.scrollIntoView({ block: window.innerWidth < 1024 ? "start" : "nearest" });
    });
  };
  const choose = (outgoing?: string) => {
    if (select(preview, outgoing)) setPrevious(outgoing);
  };
  const returnToOptions = () => optionButtons.current.get(preview)?.focus();
  const draftNotice = previous && !selected.has(previous) && options.get(previous)?.draft && !saving && !locked;
  return (
    <main className="flex flex-1 flex-col bg-card">
      <div className="mx-auto w-full max-w-7xl flex-1 px-4 py-5 sm:px-7 lg:px-10 lg:py-7">
        <p className="text-xs font-bold uppercase tracking-wide text-primary">{returning ? "Mid-exam" : "Read and choose"}</p>
        <h2 tabIndex={-1} id="exam-choices-heading" className="scroll-mt-32 outline-none mt-2 text-2xl font-bold tracking-tight sm:text-3xl">
          {returning ? "View or change your choices" : "Read the options before you choose"}
        </h2>
        <p className="mt-2 text-sm text-muted-foreground sm:text-base">
          Opening a question does not select it. You can read each part and check the figures.
        </p>
        <div className="mt-6 grid items-start gap-5 lg:grid-cols-[minmax(19rem,1fr)_2fr] lg:gap-8">
          <div className="min-w-0 space-y-4">
            {sections.map(s => (
              <section key={s.id} aria-label={`${s.title} question choices`}>
                <div className="mb-2 flex flex-wrap items-baseline justify-between gap-1">
                  <h3 className="text-lg font-bold">{s.title}</h3>
                  <span className="text-xs text-muted-foreground">
                    Choose {countLabel(s.answerCount)} · {s.parentIds.filter(id => selected.has(id)).length} of {s.answerCount} selected
                  </span>
                </div>
                <div className={`grid gap-2 ${s.parentIds.length === 2 ? "min-[375px]:grid-cols-2" : ""}`}>
                  {s.parentIds.map(id => {
                    const item = options.get(id);
                    const open = preview === id;
                    return (
                      <button key={id} type="button" aria-label={`View Question ${id}${item?.topic ? ", " + item.topic : ""}`}
                        aria-current={open ? "true" : undefined} aria-controls="option-preview" aria-describedby={`choice-status-${id}`}
                        ref={node => { if (node) optionButtons.current.set(id, node); else optionButtons.current.delete(id); }}
                        onClick={() => browse(id)}
                        className={`flex min-w-0 flex-wrap items-start gap-x-2 gap-y-1 rounded-xl border px-3 py-2 text-left text-sm focus-visible:outline-offset-2 ${open ? "border-primary bg-primary/10 ring-1 ring-primary" : "bg-card hover:bg-muted/50"}`}>
                        <span className="font-bold text-primary">Q{id}</span>
                        <span className={s.parentIds.length === 2 ? "order-last w-full" : "min-w-0 flex-1"}>
                          <span className="block break-words font-semibold">{item?.topic || `Question ${id}`}</span>
                          <span id={`choice-status-${id}`} className="mt-0.5 block text-xs leading-5 text-muted-foreground">
                            {item ? marksLabel(item.marks) : "Unavailable"} · {selected.has(id)
                              ? <span className="font-semibold text-primary"><Check className="inline h-3 w-3" /> Selected</span> : "Not selected"}
                            {item?.draft && " · Draft saved"}{open && " · Preview open"}
                          </span>
                        </span>
                        <span className="ml-auto inline-flex items-center text-xs font-semibold text-primary">View<ChevronRight className="h-4 w-4" /></span>
                      </button>
                    );
                  })}
                </div>
              </section>
            ))}
            <nav aria-label="Current exam route" className="rounded-xl border bg-muted/40 px-3 py-2">
              <h3 className="text-sm font-semibold text-muted-foreground">Currently answering</h3>
              <div className="flex flex-wrap items-center gap-1 font-bold">
                {route.map((id, i) => <span key={id} className="inline-flex items-center gap-1">
                  {i > 0 && <ArrowRight className="h-4 w-4" />}
                  <button disabled={saving || locked} onClick={() => goTo(id)} aria-label={`${readOnly ? 'View' : 'Answer'} Question ${id}`}
                    className="min-h-11 min-w-11 rounded-md hover:bg-muted hover:text-primary">Q{id}</button>
                </span>)}
              </div>
              {!route.length && <p className="text-xs text-muted-foreground">Choose a question to start answering.</p>}
              {compulsory.length > 0 && <p className="text-xs text-muted-foreground">
                Compulsory · {compulsory.map(id => "Q" + id).join(", ")}
              </p>}
            </nav>
          </div>
          <section id="option-preview" aria-label="Read-only question preview"
            onKeyDown={e => { if (e.key === "Escape") returnToOptions(); }}
            className="min-w-0 rounded-xl border bg-card p-4 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="rounded-md bg-primary/10 px-3 py-1 font-bold uppercase text-primary">Read only</span>
              <span className="text-muted-foreground">{section.title} · {option && marksLabel(option.marks)} · {isSelected ? "Selected" : "Not selected"}</span>
            </div>
            <h3 ref={previewHeading} tabIndex={-1} className="mt-3 scroll-mt-32 text-xl font-bold tracking-tight outline-none sm:text-2xl">
              Q{preview} {option?.topic}
            </h3>
            {option && part ? <>
              <p className="mt-1 text-sm text-muted-foreground">Full question · {countLabel(option.questions.length)} {option.questions.length === 1 ? "part" : "parts"}</p>
              {option.questions.length > 1 && <div role="group" aria-label="Question parts" className="mt-4 flex flex-wrap gap-2">
                {option.questions.map((q, i) => <Button key={q.id} variant="outline" aria-pressed={i === partIndex}
                  className={i === partIndex ? "border-primary bg-primary/10 text-primary" : ""}
                  onClick={() => browse(preview, i)}>{partLabel(q, preview, i)}</Button>)}
              </div>}
              <div className="mt-4 overflow-x-auto border-t pt-4" key={part.id}>
                <p className="mb-3 text-sm font-bold text-primary">Q{part.question_number} · {marksLabel(part.marks)}</p>
                {renderPart(part)}
              </div>
              {insert && <details className="mt-4 rounded-lg border p-3">
                <summary className="cursor-pointer font-semibold text-primary">View insert and figures</summary>
                {insert}
              </details>}
              <div className="mt-5 flex flex-wrap justify-between">
                {partIndex > 0 && <Button variant="link" className="px-0" onClick={() => browse(preview, partIndex - 1)}><ChevronLeft />Previous part</Button>}
                {partIndex + 1 < option.questions.length && <Button variant="link" className="ml-auto px-0" onClick={() => browse(preview, partIndex + 1)}>Next part<ChevronRight /></Button>}
              </div>
            </> : <p role="alert">This question is unavailable. Reopen the paper to try again.</p>}
            <Button variant="link" className="px-0 lg:sr-only lg:focus:not-sr-only" onClick={returnToOptions}>Back to options</Button>
          </section>
        </div>
      </div>
      <div className="sticky bottom-0 z-20 max-h-[35dvh] overflow-y-auto border-t bg-card">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-2 px-3 py-2.5 sm:gap-4 sm:px-7 lg:px-10 lg:py-4 [&_button]:max-sm:px-2 [&_button]:max-sm:text-xs">
          {back && <Button variant="outline" disabled={saving || locked} onClick={() => goTo(back)}>
            {returning ? "Back to my exam" : `Go to Q${back}`}
          </Button>}
          <div role="status" className="order-first w-full text-xs text-muted-foreground sm:order-none sm:ml-auto sm:w-auto sm:max-w-sm sm:text-right sm:text-sm">
            {saving ? "Saving choices…" : draftNotice ? `Your Q${previous} draft is saved. It won’t be marked unless you switch back.`
              : replaced && options.get(replaced)?.draft ? `Your Q${replaced} draft will stay saved. It won’t be marked unless you switch back.`
              : `${section.title} · ${chosen.length ? chosen.map(id => "Q" + id).join(", ") + " selected" : "No choice yet"}`}
          </div>
          {readOnly ? null : isSelected ? <>
            <Button variant="ghost" disabled={locked} onClick={() => { if (remove(preview)) setPrevious(preview); }}>Deselect Q{preview}</Button>
            <Button disabled={saving || locked} onClick={() => goTo(preview)}>Answer Q{preview}</Button>
          </> : full && !replaced ? (
            <div role="group" aria-label={`Choose which question to replace with Question ${preview}`}
              className="flex max-h-36 flex-wrap gap-2 overflow-auto">
              {chosen.map(id => <Button key={id} disabled={locked || !part} onClick={() => choose(id)}>
                Replace Q{id} with Q{preview}
              </Button>)}
            </div>
          ) : <Button disabled={locked || !part} onClick={() => choose(replaced)}>
            {replaced ? "Switch to" : "Choose"} Question {preview}
          </Button>}
        </div>
      </div>
    </main>
  );
}
