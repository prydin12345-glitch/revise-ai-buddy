import { useId, useState } from "react";
import { languageOptions, normaliseLanguageTag } from "@/lib/curriculum-options";

interface LanguageFieldProps {
  label: string;
  value: string | null | undefined;
  onChange(tag: string): void;
  disabled?: boolean;
}

export function LanguageField({ label, value, onChange, disabled }: LanguageFieldProps) {
  const id = useId();
  const [custom, setCustom] = useState(false);
  const known = languageOptions.some(option => option.id === value);
  const useCustom = custom || (!!value && !known);
  const invalid = !!value && !normaliseLanguageTag(value);
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium">{label}</label>
      <select id={id} className="w-full rounded-md border bg-background p-2 text-sm" disabled={disabled}
        value={useCustom ? "custom" : value || ""}
        onChange={event => {
          const selected = event.target.value;
          setCustom(selected === "custom");
          onChange(selected === "custom" ? "" : selected);
        }}>
        <option value="">No preference</option>
        {languageOptions.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
        <option value="custom">Other language or regional variant</option>
      </select>
      {useCustom && (
        <input aria-label={label + " code"} aria-invalid={invalid} value={value ?? ""}
          className="w-full rounded-md border bg-background p-2 text-sm" maxLength={35}
          disabled={disabled} placeholder="Language tag, e.g. fr-CA"
          onChange={event => onChange(event.target.value)} />
      )}
      {invalid && <p className="text-sm text-destructive">Use a language tag such as fr or es-MX.</p>}
    </div>
  );
}
