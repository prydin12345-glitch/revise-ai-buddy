import { useLaunch } from "@/launch";
import {launchBoards, launchLevels} from "@/lib/launch-options";
import { useEffect, useId, useMemo, useState, type CSSProperties, type PointerEvent } from "react";
import { Eye, EyeOff } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { SubjectPicture, SubjectTint } from "@/components/dashboard/home/SubjectPicture";
import { supabase } from "@/integrations/supabase/client";
import { getRegionBoards, incompatibleBoard } from "@/lib/board-level-mapping";
import { useDarkMode } from "@/hooks/use-dark-mode";
import { useUserPreferences } from "@/hooks/useUserPreferences";
import { inkOn, TOO_CLOSE, wheelDistance, wheelHex, wheelName, wheelPointAt, wheelPointFor, wheelPosition, type WheelPoint } from "@/lib/setup-colours";
import { matchedArtId, NO_ART, SUBJECT_ART } from "@/lib/subject-art";
import { subjectLetters } from "@/lib/subject-letters";
import { subjectLook } from "@/lib/subject-look";
import { toast } from "sonner";
import "@/styles/student-home.css";
import "@/styles/edit-subject.css";

interface EditSubjectModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  subject: {
    id: string;
    subject_name: string;
    exam_board?: string | null;
    subject_color?: string | null;
    subject_icon?: string | null;
  };
  /** The student's other subjects, so two subjects never look the same. */
  others?: { name: string; colour: string }[];
  onSaved: (renamed?: string) => void;
}

/** Strength 1 sits this far from the centre of the wheel. */
const REACH = 0.86;
const at = (point: WheelPoint) => { const { x, y } = wheelPosition(point); return { left: `${50 + x * REACH * 50}%`, top: `${50 + y * REACH * 50}%` }; };

export const EditSubjectModal = ({ open, onOpenChange, subject, others = [], onSaved }: EditSubjectModalProps) => {
  const { preferences } = useUserPreferences();
  const dark = useDarkMode();
  const tint = `edit-tint-${useId().replace(/[^a-z0-9]/gi, "")}`;
  const access = useLaunch();
  const boards = access.curriculum ? getRegionBoards(preferences?.curriculum_region) : launchBoards(subject.subject_name,(subject as any).educational_tier);
  const [name, setName] = useState(subject.subject_name);
  const [custom, setCustom] = useState("");
  const [board, setBoard] = useState<string>("");
  const [colour, setColour] = useState<string>("#3B82F6");
  const [point, setPoint] = useState<WheelPoint>(() => wheelPointFor("#3B82F6"));
  const [picture, setPicture] = useState<string | null>(null);
  const [showOthers, setShowOthers] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setName(subject.subject_name);
      const available = incompatibleBoard(subject.exam_board, preferences?.curriculum_region) ? "" : subject.exam_board || "";
      const known = getRegionBoards(preferences?.curriculum_region).some(b => b.id === available);
      setBoard(access.curriculum ? (available && !known ? "other" : available) : subject.exam_board ?? "");
      setCustom(known ? "" : available);
      setColour(subject.subject_color || "#3B82F6");
      setPoint(wheelPointFor(subject.subject_color || "#3B82F6"));
      setPicture(subject.subject_icon ?? null);
    }
  }, [open, subject, preferences?.curriculum_region]);

  const handleSave = async () => {
    if (!board && incompatibleBoard(subject.exam_board, preferences?.curriculum_region) &&
        !window.confirm("Clear the previous exam board for this subject?")) return;
    setSaving(true);
    const nextBoard = (board === "other" ? custom.trim() : board) || null;
    const renamed = name.trim() !== subject.subject_name;
    const {error} = renamed
      ? await supabase.rpc("rename_home_subject", {
          p_id:subject.id, p_old:subject.subject_name, p_name:name.trim(),
          p_colour:colour, p_icon:picture, p_board:nextBoard,
        })
      : await supabase.from("user_subjects").update({
          exam_board:nextBoard, subject_color:colour, subject_icon:picture,
        }).eq("id", subject.id);
    setSaving(false);
    if (error) {
      toast.error(error.message?.includes("already in use") ? "That subject name is already in use." : "Couldn’t save changes. Check the name and colour and try again.");
      return;
    }
    toast.success("Subject updated");
    onOpenChange(false);
    onSaved(renamed ? name.trim() : undefined);
  };

  const pick = (next: WheelPoint) => { setPoint(next); setColour(wheelHex(next)); };
  const drag = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    pick(wheelPointAt((((event.clientX - box.left) / box.width) * 2 - 1) / REACH, (((event.clientY - box.top) / box.height) * 2 - 1) / REACH));
  };
  const placed = useMemo(() => others.map(other => ({ ...other, point: wheelPointFor(other.colour) })), [others]);
  const letters = useMemo(() => subjectLetters([subject.subject_name, ...others.map(other => other.name)]), [subject.subject_name, others]);
  const near = placed.find(other => wheelDistance(other.point, wheelPointFor(colour)) < TOO_CLOSE);
  // A clash that was already saved is pointed out, but does not stop the exam board or picture being changed.
  const blocked = !name.trim() || /[/%]/.test(name) || !!near && colour !== (subject.subject_color || "#3B82F6");

  const look = subjectLook(colour, dark);
  const own = SUBJECT_ART.some(art => art.id === picture) ? picture : null;
  const shown = picture === NO_ART ? NO_ART : own ?? matchedArtId(subject.subject_name);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="student-home es-dialog" style={{ "--sh-ink": look.ink, "--sh-glow": look.glow, "--sh-base": look.base } as CSSProperties}>
        <SubjectTint id={tint} look={look} />
        <div className="es-main">
          <DialogTitle className="es-title">Edit {subject.subject_name}</DialogTitle>
          <DialogDescription className="sr-only">Change the exam board, colour and picture for this subject.</DialogDescription>
          <div className="es-preview" aria-hidden="true">
            <SubjectPicture name={subject.subject_name} saved={shown} tint={tint} size="large" />
            <span><b>{subject.subject_name}</b><strong>Paper 1</strong></span>
          </div>

          <label className="es-field">Subject name
            <input readOnly={!access.curriculum} className="es-input" value={name} maxLength={120} onChange={event => setName(event.target.value)} />
          </label>
          <label className="es-field">Exam board
            <select value={board} onChange={(e) => setBoard(e.target.value)}>
              <option value="">No board set</option>
              {!access.curriculum && board && !boards.some(b=>b.id===board) && <option disabled value={board}>Legacy board (unavailable)</option>}
              {boards.map((b) => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </select>
          </label>
          {access.curriculum && board === "other" && <input className="es-input" aria-label="Custom exam authority" placeholder="Name of the exam board" value={custom} maxLength={180} onChange={event => setCustom(event.target.value)} />}
          <p className="es-note">This only changes new exams and quizzes. Your history stays the same.</p>

          <div className="es-row">
            <h3>Colour: {wheelName(point)}</h3>
            {others.length > 0 && <button type="button" className="es-eye" aria-pressed={showOthers} onClick={() => setShowOthers(!showOthers)}>{showOthers ? <Eye aria-hidden="true" /> : <EyeOff aria-hidden="true" />}Other subjects</button>}
          </div>
          <div className="es-colour">
            <div className="es-wheel" onPointerDown={event => { event.currentTarget.setPointerCapture?.(event.pointerId); drag(event); }} onPointerMove={event => { if (event.buttons) drag(event); }}>
              {showOthers && placed.map(other => <span key={other.name} aria-hidden="true" style={{ ...at(other.point), background: other.colour, color: inkOn(other.colour) }}>{letters.get(other.name)}</span>)}
              <span className="is-mine" aria-hidden="true" style={{ ...at(point), background: colour, color: inkOn(colour) }}>{letters.get(subject.subject_name)}</span>
            </div>
            <div>
              <label htmlFor={`${tint}-hue`}>Colour</label>
              <input id={`${tint}-hue`} className="es-slider is-hue" type="range" min={0} max={359} value={point.hue} aria-valuetext={wheelName(point)} onChange={event => pick({ ...point, hue: Number(event.target.value) })} />
              <label htmlFor={`${tint}-strength`}>Strength</label>
              <input id={`${tint}-strength`} className="es-slider" type="range" min={0} max={100} value={Math.round(point.strength * 100)} onChange={event => pick({ ...point, strength: Number(event.target.value) / 100 })}
                style={{ background: `linear-gradient(90deg, ${wheelHex({ ...point, strength: 0 })}, ${wheelHex({ ...point, strength: 1 })})` }} />
            </div>
          </div>
          <p role="status" className="es-tip" data-error={blocked || undefined}>
            {near ? `${near.name} already uses a colour like this. Move the big letter further away${blocked ? " to save" : ""}.`
              : showOthers && others.length ? "Drag the big letter to change the colour. The small ones are your other subjects." : "Drag the big letter around the wheel to change the colour."}
          </p>
        </div>

        <div className="es-pictures">
          <div className="es-row"><h2>Picture</h2><span role="status">{shown === NO_ART ? "No picture" : own ? `You chose ${SUBJECT_ART.find(art => art.id === own)!.name}` : "Picked from the subject name"}</span></div>
          <div className="es-grid" role="group" aria-label="Picture">
            {SUBJECT_ART.map(art => (
              <button key={art.id} type="button" aria-pressed={shown === art.id} onClick={() => setPicture(art.id)}>
                <i><img src={art.small} alt="" loading="lazy" style={{ filter: `url(#${tint})` }} /></i><span>{art.name}</span>
              </button>
            ))}
          </div>
          <button type="button" className="sh-link" aria-pressed={shown === NO_ART} onClick={() => setPicture(NO_ART)}>No picture, just the colour</button>
        </div>
        <div className="es-actions">
          <button type="button" className="sh-go" aria-disabled={blocked} disabled={saving} onClick={() => { if (!blocked) void handleSave(); }}>{saving ? "Saving…" : "Save"}</button>
          <button type="button" className="sh-quiet" onClick={() => onOpenChange(false)}>Cancel</button>
        </div>
      </DialogContent>
    </Dialog>
  );
};
