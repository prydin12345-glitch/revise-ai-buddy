import { useLaunch } from "@/launch";
import {launchBoards, launchLevels} from "@/lib/launch-options";
import { useId } from "react";
import { countryOptions, curriculumOptions } from "@/lib/curriculum-options";
import { authorityOptions, changeStudyDefaults, CUSTOM, NO_AUTHORITY, qualificationOptions, type StudyDefaults } from "@/lib/study-defaults";
import { LanguageField } from "./LanguageField";

type Choice = "residence" | "region" | "board" | "level";

interface Props {
  value: StudyDefaults;
  onChange(next: StudyDefaults): void;
  disabled?: boolean;
  onResidenceChange?(): void;
}

export function StudyDefaultsFields({ value, onChange, disabled, onResidenceChange }: Props) {
  const id = useId();
  const access = useLaunch();
  function field(key: Choice, custom: keyof StudyDefaults, label: string, options: { id: string; label: string }[], placeholder: string) {
    const restricted = !access.curriculum && key !== "residence";
    if (restricted) options = key === "region" ? [{id:"GB",label:"United Kingdom"}] : key === "level"
      ? launchLevels.filter(l=> !value.board || !launchBoards().some(b=>b.id===value.board) || launchBoards(undefined,l.id).some(b=>b.id===value.board))
      : launchBoards(undefined,value.level).map(b=>({id:b.id,label:b.name}));
    const change = (patch: Partial<StudyDefaults>) => {
      if (key === "residence") onResidenceChange?.();
      onChange(changeStudyDefaults(value, patch));
    };
    return (
      <div className="space-y-1.5">
        <label className="block text-sm font-medium" htmlFor={id + key}>{label}</label>
        <select id={id + key} value={restricted && key==="board" && value.board===NO_AUTHORITY ? "" : value[key]} className="w-full rounded-md border bg-background p-2 text-sm"
          onChange={event => change({ [key]: event.target.value })}>
          <option value="">{placeholder}</option>
          {!restricted && key === "board" && <option value={NO_AUTHORITY}>No separate exam authority</option>}
          {options.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
          {!restricted && <option value={CUSTOM}>Other / enter your own</option>}
          {restricted && value[key] && value[key] !== NO_AUTHORITY && !options.some(o=>o.id===value[key]) && <option disabled value={value[key]}>Previous setting (unavailable)</option>}
        </select>
        {!restricted && value[key] === CUSTOM && (
          <input className="w-full rounded-md border bg-background p-2 text-sm" maxLength={180}
            aria-label={"Custom " + label.toLowerCase()} placeholder={"Enter " + label.toLowerCase()}
            value={value[custom]} onChange={event => change({ [custom]: event.target.value })} />
        )}
      </div>
    );
  }
  return (
    <fieldset disabled={disabled} className="min-w-0 space-y-4">
      {field("residence", "customResidence", "Country of residence", countryOptions, "Optional")}
      {field("region", "customRegion", "Curriculum country or system", curriculumOptions, "Choose a curriculum")}
      <p className="text-xs text-muted-foreground">Choose the curriculum you study wherever you live. Changing it clears incompatible defaults for future profiles.</p>
      {field("board", "customBoard", access.curriculum ? "Exam authority or institution" : "Exam authority", authorityOptions(value), "Choose an authority")}
      {field("level", "customLevel", "Qualification or level", qualificationOptions(value), "Choose a qualification")}
      {access.curriculum ? <LanguageField label="Preferred exam language" value={value.language}
        onChange={language => onChange({ ...value, language })} /> : <p>UK practice uses English instructions. Language subjects can include tasks in the language studied.</p>}
    </fieldset>
  );
}
