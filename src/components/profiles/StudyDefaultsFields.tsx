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
  function field(key: Choice, custom: keyof StudyDefaults, label: string, options: { id: string; label: string }[], placeholder: string) {
    const change = (patch: Partial<StudyDefaults>) => {
      if (key === "residence") onResidenceChange?.();
      onChange(changeStudyDefaults(value, patch));
    };
    return (
      <div className="space-y-1.5">
        <label className="block text-sm font-medium" htmlFor={id + key}>{label}</label>
        <select id={id + key} value={value[key]} className="w-full rounded-md border bg-background p-2 text-sm"
          onChange={event => change({ [key]: event.target.value })}>
          <option value="">{placeholder}</option>
          {key === "board" && <option value={NO_AUTHORITY}>No separate exam authority</option>}
          {options.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
          <option value={CUSTOM}>Other / enter your own</option>
        </select>
        {value[key] === CUSTOM && (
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
      {field("board", "customBoard", "Exam authority or institution", authorityOptions(value), "Choose an authority")}
      {field("level", "customLevel", "Qualification or level", qualificationOptions(value), "Choose a qualification")}
      <LanguageField label="Preferred exam language" value={value.language}
        onChange={language => onChange({ ...value, language })} />
    </fieldset>
  );
}
