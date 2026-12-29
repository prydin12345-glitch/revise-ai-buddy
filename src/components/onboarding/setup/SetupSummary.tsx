/** Step 3: everything chosen so far, with a colour for each subject. */
import { useRef, useState } from "react";
import { boardName, editSubject, levelName, regionName, type SetupDraft } from "@/lib/account-setup";
import { languageOptions } from "@/lib/curriculum-options";
import { inkOn, wheelHex } from "@/lib/setup-colours";
import { SubjectColourWheel } from "./SubjectColourWheel";

interface SetupSummaryProps {
  draft: SetupDraft;
  letters: Map<string, string>;
  person: { name: string; email: string };
  saving: boolean;
  onChange(draft: SetupDraft): void;
  onEdit(at: number): void;
  onBack(): void;
  onFinish(): void;
}

export function SetupSummary({ draft, letters, person, saving, onChange, onEdit, onBack, onFinish }: SetupSummaryProps) {
  const [current, setCurrent] = useState(draft.subjects[0]?.name ?? "");
  const wheel = useRef<HTMLElement>(null);
  const pick = (name: string) => {
    setCurrent(name);
    if (!window.matchMedia("(max-width: 1000px)").matches) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    wheel.current?.scrollIntoView?.({ block: "start", behavior: still ? "auto" : "smooth" });
  };
  const facts = [
    ["Name", person.name], ["Email", person.email], ["Curriculum", regionName(draft) || "Not chosen yet"],
    ["Exam language", languageOptions.find(option => option.id === draft.language)?.label ?? "The usual language"],
  ].filter(([, value]) => value);

  return (
    <>
      <h1 className="setup-say">You are ready to start.</h1>
      <p className="setup-intro">Check everything looks right, and give each subject its own colour. You will see it across Examly.</p>
      <div className="setup-paint">
        <section ref={wheel} aria-label="Subject colours">
          <SubjectColourWheel subjects={draft.subjects} letters={letters} current={current} onPick={setCurrent}
            onChange={(name, colour) => onChange(editSubject(draft, name, { colour }))} />
        </section>
        <div>
          <div className="setup-cards">
            {draft.subjects.map((subject, i) => {
              const hex = wheelHex(subject.colour);
              return (
                <section key={subject.name} className="setup-card" data-on={subject.name === current} aria-label={subject.name}>
                  <div className="setup-card-band" style={{ background: hex }} />
                  <div className="setup-card-title">
                    <span className="setup-tile" aria-hidden="true" style={{ background: hex, color: inkOn(hex) }}>{letters.get(subject.name)}</span>
                    <h2>{subject.name}</h2>
                  </div>
                  <p className="setup-quiet">{levelName(subject) || "No level yet"}<br />{boardName(subject) || "No exam board yet"}</p>
                  <ul>
                    {subject.exams.map(exam => <li key={exam}>{exam}</li>)}
                    {!subject.exams.length && <li className="setup-quiet">No exams named yet</li>}
                  </ul>
                  <div className="setup-card-end">
                    <button type="button" className="join-link" onClick={() => pick(subject.name)}>Change colour<span className="sr-only"> of {subject.name}</span></button>
                    <button type="button" className="join-link" onClick={() => onEdit(i)}>Edit<span className="sr-only"> {subject.name}</span></button>
                  </div>
                </section>
              );
            })}
          </div>
          <dl className="setup-facts">{facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
        </div>
      </div>
      <div className="setup-foot">
        <button type="button" className="join-button" disabled={saving} onClick={onBack}>Back</button>
        <button type="button" className="join-button join-main-button" disabled={saving} onClick={onFinish}>{saving ? "Saving…" : "Go to Examly"}</button>
      </div>
    </>
  );
}
