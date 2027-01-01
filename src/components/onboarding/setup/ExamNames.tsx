import { useLaunch } from "@/launch";
import {launchBoards, launchLevels} from "@/lib/launch-options";
/** Step 2: the exam board, level and exam names for each subject. */
import { useState } from "react";
import { X } from "lucide-react";
import {
  boardChoices, chooseBoard, chooseRegion, editSubject, levelChoices, levelName, regionName, type SetupDraft,
} from "@/lib/account-setup";
import { curriculumOptions, languageOptions } from "@/lib/curriculum-options";
import { CUSTOM, NO_AUTHORITY } from "@/lib/study-defaults";
import { InlineSelect } from "./InlineSelect";

interface ExamNamesProps {
  draft: SetupDraft;
  letters: Map<string, string>;
  /** Which subject is open. */
  at: number;
  saving: boolean;
  error: string;
  onChange(draft: SetupDraft): void;
  onMove(at: number): void;
  onBack(): void;
  onSkip(): void;
  onContinue(): void;
}

export function ExamNames({ draft, letters, at, saving, error, onChange, onMove, onBack, onSkip, onContinue }: ExamNamesProps) {
  const access = useLaunch();
  const [typing, setTyping] = useState<Record<string, string>>({});
  const [cleared, setCleared] = useState("");
  const subject = draft.subjects[Math.min(at, draft.subjects.length - 1)];
  if (!subject) return null;
  const { name } = subject;
  const next = draft.subjects[at + 1];
  const total = draft.subjects.reduce((sum, item) => sum + item.exams.length, 0);
  const boards = boardChoices(draft.region);
  const country = regionName(draft);
  const language = languageOptions.find(option => option.id === draft.language)?.label ?? "the usual language";
  const edit = (patch: Partial<typeof subject>) => onChange(editSubject(draft, name, patch));

  const changeRegion = (region: string) => {
    const result = chooseRegion(draft, region);
    onChange(result.draft);
    const where = regionName(result.draft);
    setCleared(result.cleared.length
      ? `${result.cleared.join(" and ")} ${result.cleared.length > 1 ? "are" : "is"} not used ${where ? `with the ${where} curriculum` : "there"}, so choose a new exam board for those subjects.` : "");
  };
  const typed = typing[name] ?? "";
  const addExam = () => {
    let exam = typed.trim();
    for (let n = subject.exams.length + 1; !exam || (!typed.trim() && subject.exams.includes(exam)); n += 1) exam = `Paper ${n}`;
    if (!subject.exams.includes(exam)) edit({ exams: [...subject.exams, exam] });
    setTyping({ ...typing, [name]: "" });
  };
  const level = levelName(subject);

  if (!access.curriculum) {
    const available = launchBoards(name,subject.level);
    return <>
      <h1 className="setup-say">Choose your UK revision level</h1>
      <div className="setup-desk">
        <div className="setup-tabs">{draft.subjects.map((s,i)=><button key={s.name} aria-pressed={i===at} onClick={()=>onMove(i)}>{s.name}</button>)}</div>
        <div className="setup-work"><h2>{name}</h2>
          <label className="join-label">Level<select className="join-input" value={subject.level} onChange={e=>edit({level:e.target.value,board:""})}>
            <option value="">Choose a level</option>{launchLevels.map(l=><option key={l.id} value={l.id}>{l.label}</option>)}</select></label>
          {!!available.length && subject.level && <label className="join-label">Exam board<select className="join-input" value={subject.board} onChange={e=>edit({board:e.target.value})}>
            <option value="">Topic practice only</option>{available.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></label>}
          <p className="setup-quiet">{available.length ? "Build a profile for a supported paper in My Subjects after setup." : "Topic quizzes are available. No reviewed mock paper is available for this subject and level yet."}</p>
        </div>
      </div>
      {error && <p role="alert">{error}</p>}
      <div className="setup-foot"><button className="join-button" onClick={()=>at ? onMove(at-1) : onBack()}>Back</button>
        <button className="join-button join-main-button" disabled={saving || !subject.level} onClick={()=>next ? onMove(at+1) : onContinue()}>{next ? "Next subject" : "Continue"}</button></div>
    </>;
  }
  return (
    <>
      <h1 className="setup-say">I am preparing for <b>{total ? `${total} exam${total > 1 ? "s" : ""}.` : "…"}</b></h1>
      <div className="setup-line">
        My curriculum is{" "}
        <InlineSelect label="Curriculum you follow" value={draft.region} onChange={changeRegion}
          shown={draft.region === CUSTOM ? "something else" : country || "choose a country"}>
          <option value="">choose a country</option>
          {curriculumOptions.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
          <option value={CUSTOM}>something else</option>
        </InlineSelect>{" "}
        and I want my exams in{" "}
        <span className="setup-keep">
          <InlineSelect label="Language for your exams" value={draft.language} shown={language} onChange={value => onChange({ ...draft, language: value })}>
            <option value="">the usual language</option>
            {languageOptions.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
          </InlineSelect>.
        </span>
      </div>
      {draft.region === CUSTOM && (
        <div className="setup-custom">
          <label className="join-label" htmlFor="custom-curriculum">Name of your curriculum</label>
          <input id="custom-curriculum" className="join-input" maxLength={180} value={draft.customRegion} onChange={event => onChange({ ...draft, customRegion: event.target.value })} />
        </div>
      )}
      {cleared && <p className="setup-message" role="status">{cleared}</p>}

      <div className="setup-desk">
        <div className="setup-tabs" role="group" aria-label="Your subjects">
          {draft.subjects.map((item, i) => (
            <button key={item.name} type="button" aria-pressed={item === subject} onClick={() => onMove(i)}>
              <span className="setup-tile" aria-hidden="true">{letters.get(item.name)}</span>
              <span><b>{item.name}</b><small>{item.exams.length ? `${item.exams.length} exam${item.exams.length > 1 ? "s" : ""}` : "No exams yet"}</small></span>
            </button>
          ))}
        </div>
        <div className="setup-work">
          <h2>{name}</h2>
          <div className="join-pair">
            <div>
              <label className="join-label" htmlFor="exam-board">Exam board</label>
              <select id="exam-board" className="join-input" value={subject.board} onChange={event => edit(chooseBoard(subject, event.target.value))}>
                <option value="">Choose an exam board</option>
                {boards.local.length > 0 && <optgroup label={country}>{boards.local.map(board => <option key={board.id} value={board.id}>{board.label}</option>)}</optgroup>}
                <optgroup label="Used in many countries">{boards.worldwide.map(board => <option key={board.id} value={board.id}>{board.label}</option>)}</optgroup>
                <optgroup label="Something else">
                  <option value={NO_AUTHORITY}>No exam board</option>
                  <option value={CUSTOM}>Type my own</option>
                </optgroup>
              </select>
            </div>
            <div>
              <label className="join-label" htmlFor="exam-level">Level</label>
              <select id="exam-level" className="join-input" value={subject.level} onChange={event => edit({ level: event.target.value, customLevel: "" })}>
                <option value="">Choose a level</option>
                {levelChoices(subject.board).map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
                <option value={CUSTOM}>Type my own</option>
              </select>
            </div>
            {subject.board === CUSTOM && (
              <div>
                <label className="join-label" htmlFor="custom-board">Name of your exam board or institution</label>
                <input id="custom-board" className="join-input" maxLength={180} value={subject.customBoard} onChange={event => edit({ customBoard: event.target.value })} />
              </div>
            )}
            {subject.level === CUSTOM && (
              <div>
                <label className="join-label" htmlFor="custom-level">Name of your level or course</label>
                <input id="custom-level" className="join-input" maxLength={180} value={subject.customLevel} onChange={event => edit({ customLevel: event.target.value })} />
              </div>
            )}
          </div>
          <h3>Your {name} exams</h3>
          <p className="setup-quiet">Each one becomes an exam profile. Just name it for now, and fill in the rest later.</p>
          <div className="setup-papers">
            {subject.exams.map(exam => (
              <article key={exam} className="setup-paper">
                <div className="setup-paper-top">
                  <span>{level || "Level not set"}</span>
                  <button type="button" aria-label={`Remove ${exam} from ${name}`} onClick={() => edit({ exams: subject.exams.filter(item => item !== exam) })}><X aria-hidden="true" /></button>
                </div>
                <p className="setup-paper-name">{exam}</p>
                <div className="setup-paper-lines"><span>Topics</span><span>Timing</span><span>Questions</span></div>
              </article>
            ))}
            <div className="setup-paper" data-blank="true">
              <label htmlFor="exam-name" className="setup-paper-top">{subject.exams.length ? "Another exam" : "First exam"}</label>
              <input id="exam-name" className="setup-paper-name" aria-label={`Name of your next ${name} exam`} placeholder={`Paper ${subject.exams.length + 1}`} maxLength={120}
                value={typed} onChange={event => setTyping({ ...typing, [name]: event.target.value })}
                onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); addExam(); } }} />
              <button type="button" className="join-button join-wide" onClick={addExam}>Add exam</button>
            </div>
          </div>
        </div>
      </div>
      {error && <p className="join-note" data-error="true" role="alert">{error}</p>}
      <div className="setup-foot">
        <button type="button" className="join-button" disabled={saving} onClick={() => at > 0 ? onMove(at - 1) : onBack()}>Back</button>
        <button type="button" className="join-button join-quiet" disabled={saving} onClick={onSkip}>Skip for now</button>
        <button type="button" className="join-button join-main-button" disabled={saving} onClick={() => next ? onMove(at + 1) : onContinue()}>
          {saving ? "Saving…" : next ? `Next: ${next.name}` : "Continue"}
        </button>
      </div>
    </>
  );
}
