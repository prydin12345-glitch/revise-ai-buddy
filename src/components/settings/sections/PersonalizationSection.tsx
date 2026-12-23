import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { StudyDefaultsFields } from "@/components/profiles/StudyDefaultsFields";
import { Button } from "@/components/ui/button";
import { saveStudyDefaults } from "@/lib/save-study-defaults";
import { studyDefaults, validStudyDefaults, type StudyDefaults } from "@/lib/study-defaults";
import { ExamBoardList } from "@/components/settings/ExamBoardList";
import { SettingsCard } from "@/components/settings/SettingsCard";
import { SettingRow } from "@/components/settings/SettingRow";

export const PersonalizationSection = () => {
  const [draft, setDraft] = useState<StudyDefaults>();
  const [saved, setSaved] = useState<StudyDefaults>();
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    let active = true;
    async function load() {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Please sign in again.");
      const [preferences, profile] = await Promise.all([
        supabase.from("user_preferences")
          .select("curriculum_region, preferred_exam_board, preferred_educational_level, language")
          .eq("user_id", user.id).maybeSingle(),
        supabase.from("user_profiles").select("country").eq("id", user.id).maybeSingle(),
      ]);
      if (preferences.error || profile.error) throw preferences.error || profile.error;
      if (active) {
        const values = studyDefaults(preferences.data, profile.data?.country);
        setSaved(values);
        setDraft(values);
      }
    }
    load().catch(() => { if (active) setLoadError(true); });
    return () => { active = false; };
  }, []);

  if (loadError) return <p role="alert">Your study preferences could not be loaded. Please reload Settings.</p>;
  if (!draft || !saved) return <Loader2 className="mx-auto my-6 h-6 w-6 animate-spin text-muted-foreground" />;

  async function save() {
    setSaving(true);
    try {
      await saveStudyDefaults(draft, draft.residence !== saved.residence || draft.customResidence !== saved.customResidence);
      setSaved(draft);
      toast.success("Study preferences saved");
    } catch {
      toast.error("We couldn’t save all your changes. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <SettingsCard title="Study preferences" description="These defaults apply to new profiles. Your saved profiles keep their current settings.">
        <div className="space-y-4 p-4">
          <StudyDefaultsFields value={draft} disabled={saving} onChange={setDraft} />
          <Button disabled={draft === saved || saving || !validStudyDefaults(draft, false)} onClick={save}>
            {saving ? "Saving…" : "Save study preferences"}
          </Button>
        </div>
      </SettingsCard>
      <SettingsCard title="Exam authorities" description="Each subject can have its own authority for future profiles.">
        <SettingRow label="Authorities by subject" fullWidth>
          <ExamBoardList curriculumRegion={saved.region} />
        </SettingRow>
      </SettingsCard>
    </div>
  );
};
