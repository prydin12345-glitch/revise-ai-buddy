import { useState } from "react";
import { StudyDefaultsFields } from "@/components/profiles/StudyDefaultsFields";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { saveStudyDefaults } from "@/lib/save-study-defaults";
import { studyDefaults, validStudyDefaults, type StudyDefaults } from "@/lib/study-defaults";

interface ProfileSetupStepProps {
  onComplete(data: StudyDefaults): void;
  onBack?: () => void;
  initialValues?: StudyDefaults | null;
}

export default function ProfileSetupStep({ onComplete, onBack, initialValues }: ProfileSetupStepProps) {
  const [draft, setDraft] = useState(() => initialValues ?? studyDefaults());
  const [residenceChanged, setResidenceChanged] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function save() {
    setSaving(true);
    setError("");
    try {
      const userId = await saveStudyDefaults(draft, residenceChanged);
      const { error: statusError } = await supabase.from("user_onboarding_status").upsert(
        { user_id: userId, role: "student", profile_completed: true, last_step: "profile" },
        { onConflict: "user_id,role" },
      );
      if (statusError) throw statusError;
      onComplete(draft);
    } catch {
      setError("We couldn’t save your study profile. Try again or skip this step.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-5">
      <header>
        <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-primary">Step 2 of 3</p>
        <h1 className="text-2xl font-bold tracking-tight">Set up your study profile</h1>
        <p className="mt-1 text-sm text-muted-foreground">These are defaults. You can choose a different curriculum and language for each exam profile.</p>
      </header>
      <StudyDefaultsFields value={draft} onChange={setDraft} disabled={saving}
        onResidenceChange={() => setResidenceChanged(true)} />
      {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
      <div className="flex gap-2">
        {onBack && <Button variant="outline" disabled={saving} onClick={onBack}>Back</Button>}
        <Button className="flex-1" disabled={saving || !validStudyDefaults(draft, true)} onClick={save}>
          {saving ? "Saving…" : "Continue"}
        </Button>
      </div>
      <Button className="w-full" variant="ghost" disabled={saving} onClick={() => onComplete(draft)}>
        Skip for now
      </Button>
    </div>
  );
}
