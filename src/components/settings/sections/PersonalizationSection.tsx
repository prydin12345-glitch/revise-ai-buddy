import { incompatibleBoard } from "@/lib/board-level-mapping";
import { useWorkspaceQueryScope } from "@/hooks/use-workspace-query-client";
import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { StudyDefaultsFields } from "@/components/profiles/StudyDefaultsFields";
import { Button } from "@/components/ui/button";
import { saveStudyDefaults } from "@/lib/save-study-defaults";
import { studyDefaults, studyPreferenceValues, validStudyDefaults, type StudyDefaults } from "@/lib/study-defaults";
import { ExamBoardList } from "@/components/settings/ExamBoardList";
import { SettingsCard } from "@/components/settings/SettingsCard";
import { SettingRow } from "@/components/settings/SettingRow";

export const PersonalizationSection = () => {
  const {client} = useWorkspaceQueryScope();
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
      const region = studyPreferenceValues(draft).curriculum_region;
      let clear: {id:string; exam_board:string}[] = [];
      if (region !== studyPreferenceValues(saved).curriculum_region) {
        const {data:{user}} = await supabase.auth.getUser();
        if (!user) throw Error("Please sign in again.");
        const {data,error} = await supabase.from("user_subjects")
          .select("id,subject_name,exam_board").eq("user_id",user.id).order("subject_name");
        if (error) throw error;
        const affected = (data ?? []).filter(row => incompatibleBoard(row.exam_board,region));
        if (affected.length && !window.confirm(
          "Clear the following exam boards for the new curriculum?\n\n" +
          affected.map(row => row.subject_name + " (" + row.exam_board + ")").join("\n") +
          "\n\nYour saved exam profiles and attempts will stay unchanged."
        )) return;
        clear = affected.map(row=>({id:row.id,exam_board:row.exam_board!}));
      }
      await saveStudyDefaults(draft, draft.residence !== saved.residence || draft.customResidence !== saved.customResidence, clear);
      if (clear.length) await client.invalidateQueries({queryKey:["workspace-subjects"]});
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
          <ExamBoardList key={saved.region+saved.customRegion} curriculumRegion={studyPreferenceValues(saved).curriculum_region} />
        </SettingRow>
      </SettingsCard>
    </div>
  );
};
