import { Label } from "@/components/ui/label";
import {
  difficultyModes, difficultyPreference, type DifficultyMode,
} from "../../../supabase/functions/_shared/difficulty-preference";

const labels: Record<DifficultyMode, string> = {
  ascending: "Build up across the paper",
  section_ascending: "Build up within each section",
  descending: "Start with the hardest questions",
  mixed: "Mix easier and harder questions",
  flat: "Keep a similar level throughout",
};

interface Props {
  value: DifficultyMode | null;
  onChange: (value: DifficultyMode | null) => void;
  saved?: string | null;
  required?: DifficultyMode;
}

export function DifficultyProgression({ value, onChange, saved, required }: Props) {
  const savedMode = difficultyPreference(saved);
  // Old profiles always stored ascending, even on independent or optional papers.
  const automatic = savedMode && savedMode !== "ascending" ? `Profile default — ${labels[savedMode]}` : "Follow the paper design";
  return (
    <div className="mb-6 space-y-2">
      <Label htmlFor="difficulty-progression" className="text-base font-semibold">Difficulty progression</Label>
      <select id="difficulty-progression" aria-describedby="progression-note"
        className="h-11 w-full rounded-md border border-border bg-background px-3 text-sm"
        value={required ?? value ?? ""} disabled={!!required}
        onChange={event => onChange(difficultyPreference(event.target.value) ?? null)}>
        <option value="">{automatic}</option>
        {difficultyModes.map(mode => <option key={mode} value={mode}>{labels[mode]}</option>)}
      </select>
      <p id="progression-note" className="text-sm text-muted-foreground">
        {required ? "The assessment instructions set this pattern." :
          "Applies to this exam only. The paper’s rules still apply and optional questions stay comparable."}
      </p>
    </div>
  );
}
